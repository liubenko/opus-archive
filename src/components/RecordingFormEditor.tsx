"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  Clock,
  Loader2,
  Search,
  Sparkles,
  UserPlus,
  Wand2,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { extractYouTubeId } from "@/lib/streaming";

export interface MovementTimestampTarget {
  id: number;
  movement_number: number;
  label: string | null;
  title: string;
  duration_seconds: number | null;
}

export interface LinkedPerformerSummary {
  id: number;
  slug: string;
  name: string;
  performer_type: string;
  instrument_or_role: string | null;
  avatar_url: string | null;
}

export interface LinkedRecordingCredit {
  billing_role: "soloist" | "conductor" | "orchestra" | "ensemble";
  performer: LinkedPerformerSummary;
}

interface UnmatchedArtistSuggestion {
  billing_role: "soloist" | "conductor" | "orchestra" | "ensemble";
  extracted_name: string;
}

interface ItunesCandidate {
  collectionId: number;
  artistName: string;
  collectionName: string;
  collectionViewUrl: string;
  releaseDate?: string;
}

export interface RecordingEditorPayload {
  performers_text: string;
  conductor: string | null;
  orchestra_or_ensemble: string | null;
  recording_year: number | null;
  label: string | null;
  duration_seconds: number | null;
  is_reference: boolean;
  youtube_url: string | null;
  spotify_url: string | null;
  apple_music_url: string | null;
  notes: string | null;
  movement_timestamps: Record<string, number> | null;
  linkedCredits: LinkedRecordingCredit[];
}

interface RecordingFormEditorProps {
  mode: "add" | "edit";
  recordingId?: number;
  workTitle: string;
  composerName?: string | null;
  movements: MovementTimestampTarget[];
  initialValues?: {
    performers_text: string;
    conductor: string;
    orchestra_or_ensemble: string;
    recording_year: string;
    label: string;
    duration_mmss: string;
    is_reference: boolean;
    youtube_url: string;
    spotify_url: string;
    apple_music_url: string;
    notes: string;
    movement_timestamps: Record<string, number>;
    linkedCredits: LinkedRecordingCredit[];
  };
  getLivePlaybackSeconds?: () => number | null;
  onSave: (payload: RecordingEditorPayload) => Promise<string | null>;
  onCancel: () => void;
}

function formatSecToMmss(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds < 0) return "";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function parseMmssToSec(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const parts = t.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return Math.round(parts[0]);
  return null;
}

const ROLE_LABELS: Record<string, string> = {
  soloist: "Soloist",
  conductor: "Conductor",
  orchestra: "Orchestra",
  ensemble: "Ensemble",
};

export function RecordingFormEditor({
  mode,
  recordingId,
  workTitle,
  composerName,
  movements,
  initialValues,
  getLivePlaybackSeconds,
  onSave,
  onCancel,
}: RecordingFormEditorProps) {
  const [performersText, setPerformersText] = useState(
    initialValues?.performers_text ?? ""
  );
  const [conductor, setConductor] = useState(initialValues?.conductor ?? "");
  const [orchestra, setOrchestra] = useState(
    initialValues?.orchestra_or_ensemble ?? ""
  );
  const [recordingYear, setRecordingYear] = useState(
    initialValues?.recording_year ?? ""
  );
  const [label, setLabel] = useState(initialValues?.label ?? "");
  const [durationMmss, setDurationMmss] = useState(
    initialValues?.duration_mmss ?? ""
  );
  const [isReference, setIsReference] = useState(
    initialValues?.is_reference ?? true
  );
  const [youtubeUrl, setYoutubeUrl] = useState(
    initialValues?.youtube_url ?? ""
  );
  const [appleMusicUrl, setAppleMusicUrl] = useState(
    initialValues?.apple_music_url ?? ""
  );
  const [spotifyUrl, setSpotifyUrl] = useState(
    initialValues?.spotify_url ?? ""
  );
  const [notes, setNotes] = useState(initialValues?.notes ?? "");

  const [tsInputs, setTsInputs] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    const existing = initialValues?.movement_timestamps ?? {};
    for (const [k, v] of Object.entries(existing)) {
      map[k] = formatSecToMmss(v);
    }
    return map;
  });

  const [linkedCredits, setLinkedCredits] = useState<LinkedRecordingCredit[]>(
    initialValues?.linkedCredits ?? []
  );
  const [unmatchedSuggestions, setUnmatchedSuggestions] = useState<
    UnmatchedArtistSuggestion[]
  >([]);

  const [inspectingYt, setInspectingYt] = useState(false);
  const [ytStatusNote, setYtStatusNote] = useState<string | null>(null);
  const [creatingArtistKey, setCreatingArtistKey] = useState<string | null>(
    null
  );
  const [searchingItunes, setSearchingItunes] = useState(false);
  const [itunesMatches, setItunesMatches] = useState<ItunesCandidate[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const ytVideoId = extractYouTubeId(youtubeUrl);

  async function runYouTubeInspect(urlOverride?: string) {
    const targetUrl = (urlOverride ?? youtubeUrl).trim();
    if (!extractYouTubeId(targetUrl)) {
      setYtStatusNote("Enter a valid YouTube URL first.");
      return;
    }
    setInspectingYt(true);
    setYtStatusNote(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v1/recordings/inspect-youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          youtubeUrl: targetUrl,
          workTitle,
          composerName,
          movements: movements.map((m) => ({
            movement_number: m.movement_number,
            label: m.label,
            title: m.title,
          })),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        performers_text?: string;
        conductor?: string | null;
        orchestra?: string | null;
        recording_year?: number | null;
        duration_seconds?: number | null;
        label?: string | null;
        notes?: string | null;
        movement_timestamps?: Record<string, number>;
        matchedPerformers?: Array<{
          billing_role: "soloist" | "conductor" | "orchestra";
          extracted_name: string;
          performer: LinkedPerformerSummary | null;
        }>;
      };

      if (!res.ok) {
        setYtStatusNote(json.error || "Could not inspect YouTube video.");
        return;
      }

      if (json.performers_text) setPerformersText(json.performers_text);
      if (json.conductor) setConductor(json.conductor);
      if (json.orchestra) setOrchestra(json.orchestra);
      if (json.recording_year) setRecordingYear(String(json.recording_year));
      if (json.duration_seconds) {
        setDurationMmss(formatSecToMmss(json.duration_seconds));
      }
      if (json.label) setLabel(json.label);
      if (json.notes) setNotes(json.notes);

      const tsEntries = Object.entries(json.movement_timestamps ?? {});
      if (tsEntries.length > 0) {
        setTsInputs((prev) => {
          const next = { ...prev };
          for (const [k, v] of tsEntries) {
            next[k] = formatSecToMmss(v);
          }
          return next;
        });
      }

      const nextMatched: LinkedRecordingCredit[] = [...linkedCredits];
      const nextUnmatched: UnmatchedArtistSuggestion[] = [];
      for (const item of json.matchedPerformers ?? []) {
        if (item.performer) {
          const dup = nextMatched.some(
            (c) =>
              c.performer.id === item.performer!.id &&
              c.billing_role === item.billing_role
          );
          if (!dup) {
            nextMatched.push({
              billing_role: item.billing_role,
              performer: item.performer,
            });
          }
        } else {
          const alreadyLinkedName = nextMatched.some(
            (c) =>
              c.performer.name.toLowerCase() ===
              item.extracted_name.toLowerCase()
          );
          if (!alreadyLinkedName) {
            nextUnmatched.push({
              billing_role: item.billing_role,
              extracted_name: item.extracted_name,
            });
          }
        }
      }
      setLinkedCredits(nextMatched);
      setUnmatchedSuggestions(nextUnmatched);

      const summaryParts: string[] = [];
      if (json.performers_text) summaryParts.push("artists");
      if (tsEntries.length > 0)
        summaryParts.push(`${tsEntries.length} movement chapters`);
      setYtStatusNote(
        summaryParts.length > 0
          ? `Auto-filled ${summaryParts.join(" & ")} from YouTube.`
          : "Video loaded — you can adjust metadata and chapters below."
      );
    } catch {
      setYtStatusNote("Network error while inspecting YouTube.");
    } finally {
      setInspectingYt(false);
    }
  }

  async function handleCreateAndLinkArtist(
    name: string,
    billingRole: "soloist" | "conductor" | "orchestra" | "ensemble"
  ) {
    const key = `${billingRole}:${name}`;
    setCreatingArtistKey(key);
    setErrorMsg(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setErrorMsg("Admin session expired.");
        return;
      }
      const res = await fetch("/api/admin/create-performer-from-recording", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          name,
          billingRole,
          recordingId,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        performer?: LinkedPerformerSummary;
      };
      if (!res.ok || !json.performer) {
        setErrorMsg(json.error || "Could not create artist profile.");
        return;
      }
      setLinkedCredits((prev) => {
        if (
          prev.some(
            (c) =>
              c.performer.id === json.performer!.id &&
              c.billing_role === billingRole
          )
        ) {
          return prev;
        }
        return [...prev, { billing_role: billingRole, performer: json.performer! }];
      });
      setUnmatchedSuggestions((prev) =>
        prev.filter(
          (u) =>
            !(
              u.billing_role === billingRole &&
              u.extracted_name.toLowerCase() === name.toLowerCase()
            )
        )
      );
    } finally {
      setCreatingArtistKey(null);
    }
  }

  async function handleSearchAppleMusic() {
    setSearchingItunes(true);
    setItunesMatches([]);
    try {
      const q = encodeURIComponent(
        [composerName, workTitle, performersText].filter(Boolean).join(" ")
      );
      const res = await fetch(
        `https://itunes.apple.com/search?term=${q}&media=music&entity=album&limit=5`
      );
      if (!res.ok) return;
      const json = (await res.json()) as { results?: ItunesCandidate[] };
      setItunesMatches(
        (json.results ?? []).filter((r) => Boolean(r.collectionViewUrl))
      );
    } finally {
      setSearchingItunes(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!performersText.trim()) {
      setErrorMsg("Performers / Soloist title is required.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const yearNum = recordingYear.trim()
        ? parseInt(recordingYear.trim(), 10)
        : null;
      const parsedTs: Record<string, number> = {};
      for (const [k, raw] of Object.entries(tsInputs)) {
        const sec = parseMmssToSec(raw);
        if (sec !== null && sec >= 0) {
          parsedTs[k] = sec;
        }
      }

      const err = await onSave({
        performers_text: performersText.trim(),
        conductor: conductor.trim() || null,
        orchestra_or_ensemble: orchestra.trim() || null,
        recording_year: Number.isFinite(yearNum) ? yearNum : null,
        label: label.trim() || null,
        duration_seconds: parseMmssToSec(durationMmss),
        is_reference: isReference,
        youtube_url: youtubeUrl.trim() || null,
        spotify_url: spotifyUrl.trim() || null,
        apple_music_url: appleMusicUrl.trim() || null,
        notes: notes.trim() || null,
        movement_timestamps:
          Object.keys(parsedTs).length > 0 ? parsedTs : null,
        linkedCredits,
      });
      if (err) setErrorMsg(err);
    } finally {
      setSaving(false);
    }
  }

  // Also detect conductor/orchestra typed in form that aren't linked yet
  const manualUnlinked: UnmatchedArtistSuggestion[] = [
    ...unmatchedSuggestions,
  ];
  const checkManual = (
    val: string,
    role: "conductor" | "orchestra"
  ) => {
    const trimmed = val.trim();
    if (trimmed.length < 3) return;
    const isLinked = linkedCredits.some(
      (c) =>
        c.billing_role === role ||
        c.performer.name.toLowerCase() === trimmed.toLowerCase()
    );
    const isSuggested = manualUnlinked.some(
      (u) => u.extracted_name.toLowerCase() === trimmed.toLowerCase()
    );
    if (!isLinked && !isSuggested) {
      manualUnlinked.push({ billing_role: role, extracted_name: trimmed });
    }
  };
  checkManual(conductor, "conductor");
  checkManual(orchestra, "orchestra");

  return (
    <form
      onSubmit={handleSubmit}
      className="p-4 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-amber-300/70 dark:border-amber-800/70 space-y-3.5"
    >
      {/* Form Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
          {mode === "add"
            ? "Add Reference Recording"
            : "Edit Recording, World Stage Artists & Chapters"}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSearchAppleMusic}
            disabled={searchingItunes}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-50 dark:bg-pink-950/40 border border-pink-200 dark:border-pink-800 text-[11px] font-semibold text-pink-700 dark:text-pink-300 hover:bg-pink-100/80 cursor-pointer"
          >
            {searchingItunes ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Search className="w-3 h-3" />
            )}
            Apple Music
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Step 1: Smart YouTube Auto-Fill Bar + Live Thumbnail Preview */}
      <div className="p-3 rounded-xl bg-white dark:bg-[#191714] border border-stone-200/90 dark:border-stone-800 space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            autoFocus={mode === "add"}
            placeholder="Paste YouTube URL to auto-fill Soloist, Conductor, Orchestra & Chapters..."
            value={youtubeUrl}
            onChange={(e) => {
              const val = e.target.value;
              setYoutubeUrl(val);
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text").trim();
              if (mode === "add" && extractYouTubeId(pasted)) {
                setTimeout(() => runYouTubeInspect(pasted), 40);
              }
            }}
            className="flex-1 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
          />
          <button
            type="button"
            disabled={inspectingYt || !ytVideoId}
            onClick={() => runYouTubeInspect()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 disabled:opacity-45 cursor-pointer shrink-0"
          >
            {inspectingYt ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wand2 className="w-3.5 h-3.5" />
            )}
            {inspectingYt ? "Inspecting..." : "Auto-Fill from YouTube"}
          </button>
        </div>

        {(ytVideoId || ytStatusNote) && (
          <div className="flex items-center gap-3">
            {ytVideoId && (
              <img
                src={`https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg`}
                alt="YouTube video preview"
                className="w-24 aspect-video rounded-lg object-cover border border-stone-200 dark:border-stone-700 shrink-0"
              />
            )}
            <div className="min-w-0 text-[11px] text-stone-500 dark:text-stone-400 space-y-0.5">
              {ytStatusNote ? (
                <p className="text-[#9a7432] dark:text-[#e5c27b] font-medium">
                  {ytStatusNote}
                </p>
              ) : (
                <p>
                  YouTube preview ready. Click{" "}
                  <strong>Auto-Fill from YouTube</strong> to extract artists
                  and movement chapters.
                </p>
              )}
              {durationMmss && (
                <p className="font-mono text-[10px]">Length: {durationMmss}</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Apple Music Search Matches */}
      {itunesMatches.length > 0 && (
        <div className="rounded-xl border border-pink-200/80 dark:border-pink-900/60 bg-white dark:bg-[#191714] divide-y divide-stone-100 dark:divide-stone-800 max-h-40 overflow-y-auto">
          {itunesMatches.map((m) => (
            <button
              key={m.collectionId}
              type="button"
              onClick={() => {
                const yr = m.releaseDate
                  ? new Date(m.releaseDate).getUTCFullYear()
                  : "";
                setPerformersText((p) => p || m.artistName);
                setRecordingYear((y) => y || String(yr));
                setAppleMusicUrl(m.collectionViewUrl);
                setNotes((n) => n || m.collectionName);
                setItunesMatches([]);
              }}
              className="w-full text-left px-3 py-2 hover:bg-pink-50/50 dark:hover:bg-pink-950/30 text-xs cursor-pointer"
            >
              <span className="font-semibold text-stone-900 dark:text-stone-100 block truncate">
                {m.collectionName}
              </span>
              <span className="text-[11px] text-stone-500">
                {m.artistName}
                {m.releaseDate
                  ? ` · ${new Date(m.releaseDate).getUTCFullYear()}`
                  : ""}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* World Stage Artist Links (Matched Avatars + 1-Click Create & Enrich) */}
      {(linkedCredits.length > 0 || manualUnlinked.length > 0) && (
        <div className="p-3 rounded-xl bg-white dark:bg-[#191714] border border-stone-200/80 dark:border-stone-800 space-y-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
            World Stage Artist Profiles (Avatars &amp; Links)
          </span>

          <div className="flex flex-wrap gap-1.5">
            {linkedCredits.map((credit) => (
              <div
                key={`${credit.billing_role}-${credit.performer.id}`}
                className="inline-flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-full bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-xs"
              >
                {credit.performer.avatar_url ? (
                  <img
                    src={credit.performer.avatar_url}
                    alt={credit.performer.name}
                    className="w-5 h-5 rounded-full object-cover"
                  />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-[9px] font-bold flex items-center justify-center">
                    {credit.performer.name.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <Link
                  href={`/stage/artists/${credit.performer.slug}`}
                  target="_blank"
                  className="font-medium text-emerald-900 dark:text-emerald-200 hover:underline"
                >
                  {credit.performer.name}
                </Link>
                <span className="text-[10px] text-emerald-700/70 dark:text-emerald-300/70">
                  ({ROLE_LABELS[credit.billing_role] ?? credit.billing_role})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setLinkedCredits((prev) =>
                      prev.filter(
                        (c) =>
                          !(
                            c.performer.id === credit.performer.id &&
                            c.billing_role === credit.billing_role
                          )
                      )
                    )
                  }
                  className="text-emerald-700/60 hover:text-red-500 cursor-pointer"
                  title="Unlink artist"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            {manualUnlinked.map((sug) => {
              const key = `${sug.billing_role}:${sug.extracted_name}`;
              const busy = creatingArtistKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    handleCreateAndLinkArtist(
                      sug.extracted_name,
                      sug.billing_role
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-dashed border-amber-400/70 dark:border-amber-700/80 bg-amber-50/60 dark:bg-amber-950/30 text-[11px] font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-900/50 cursor-pointer disabled:opacity-50"
                  title="Fetch Wikimedia portrait & bio and create World Stage profile"
                >
                  {busy ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <UserPlus className="w-3 h-3" />
                  )}
                  <span>
                    {busy ? "Creating..." : `+ Create & Enrich ${sug.extracted_name}`}
                  </span>
                  <span className="text-[10px] opacity-70">
                    ({ROLE_LABELS[sug.billing_role]})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Core Metadata Inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <input
          type="text"
          required
          placeholder="Soloist(s) / Performers * (e.g. Hilary Hahn · Paavo Järvi · Frankfurt Radio Symphony)"
          value={performersText}
          onChange={(e) => setPerformersText(e.target.value)}
          className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
        />
        <input
          type="text"
          placeholder="Conductor (optional)"
          value={conductor}
          onChange={(e) => setConductor(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
        />
        <input
          type="text"
          placeholder="Orchestra / Ensemble (optional)"
          value={orchestra}
          onChange={(e) => setOrchestra(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
        />
        <input
          type="text"
          placeholder="Label / Hall (e.g. Deutsche Grammophon)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            placeholder="Year (e.g. 2014)"
            value={recordingYear}
            onChange={(e) => setRecordingYear(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
          />
          <input
            type="text"
            placeholder="Length (mm:ss)"
            value={durationMmss}
            onChange={(e) => setDurationMmss(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
          />
        </div>
        <input
          type="url"
          placeholder="Apple Music Album/Track URL (optional)"
          value={appleMusicUrl}
          onChange={(e) => setAppleMusicUrl(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
        />
        <input
          type="url"
          placeholder="Spotify Album/Track URL (optional)"
          value={spotifyUrl}
          onChange={(e) => setSpotifyUrl(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
        />
        <input
          type="text"
          placeholder="Brief note (e.g. Live at Alte Oper Frankfurt)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
        />
      </div>

      {/* Per-Recording Movement Chapter Timestamps Editor */}
      {movements.length > 0 && (
        <div className="p-3 rounded-xl bg-white dark:bg-[#191714] border border-stone-200/80 dark:border-stone-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1">
              <Clock className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
              Exact Movement Start Timestamps (mm:ss)
            </span>
            <span className="text-[10px] text-stone-400">
              Matched to this work&apos;s {movements.length} movements
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {movements.map((mov) => {
              const key = String(mov.movement_number);
              const val = tsInputs[key] ?? "";
              return (
                <div
                  key={mov.id}
                  className="flex items-center gap-2 p-1.5 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800"
                >
                  <span className="font-serif font-bold text-xs text-[#9a7432] dark:text-[#d4af6a] w-7 text-center shrink-0">
                    {mov.label || `${mov.movement_number}.`}
                  </span>
                  <span className="text-[11px] text-stone-700 dark:text-stone-300 truncate flex-1">
                    {mov.title}
                  </span>
                  <input
                    type="text"
                    value={val}
                    onChange={(e) =>
                      setTsInputs((prev) => ({
                        ...prev,
                        [key]: e.target.value,
                      }))
                    }
                    placeholder="mm:ss"
                    className="w-16 px-2 py-1 rounded-md bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 font-mono text-[11px] text-stone-900 dark:text-stone-100 text-center shrink-0"
                  />
                  {getLivePlaybackSeconds && (
                    <button
                      type="button"
                      onClick={() => {
                        const live = getLivePlaybackSeconds();
                        if (live !== null && live >= 0) {
                          setTsInputs((prev) => ({
                            ...prev,
                            [key]: formatSecToMmss(live),
                          }));
                        }
                      }}
                      className="px-1.5 py-1 rounded-md border border-stone-200 dark:border-stone-700 text-[10px] font-medium text-stone-500 hover:border-[#d4af6a] hover:text-[#9a7432] dark:hover:text-[#d4af6a] cursor-pointer shrink-0"
                      title="Capture current live YouTube playback time"
                    >
                      Live
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <label className="inline-flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300 cursor-pointer">
          <input
            type="checkbox"
            checked={isReference}
            onChange={(e) => setIsReference(e.target.checked)}
          />
          Mark as Benchmark Reference Recording
        </label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs text-stone-600 dark:text-stone-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            {mode === "add" ? "Save Recording" : "Save Changes"}
          </button>
        </div>
      </div>
    </form>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Headphones,
  Play,
  ExternalLink,
  Sparkles,
  Heart,
  Disc3,
  Plus,
  Trash2,
  Loader2,
  Check,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { WorkRecording } from "@/types/database";

interface WorkListeningPanelProps {
  workId: number;
  title: string;
  composerName?: string | null;
  catalogDisplay?: string | null;
  youtubeUrl?: string | null;
  spotifyUrl?: string | null;
  appleMusicUrl?: string | null;
  recordingNotes?: string | null;
  initialRecordings?: WorkRecording[];
}

function formatRecordingDuration(seconds: number | null): string | null {
  if (!seconds || seconds <= 0) return null;
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function parseDurationInputToSec(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const parts = t.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return Math.round(parts[0] * 60);
  return null;
}

function extractYouTubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) return m[1];
  }
  return null;
}

export function WorkListeningPanel({
  workId,
  title,
  composerName,
  catalogDisplay,
  youtubeUrl,
  spotifyUrl,
  appleMusicUrl,
  recordingNotes,
  initialRecordings = [],
}: WorkListeningPanelProps) {
  const router = useRouter();
  const [showPlayer, setShowPlayer] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [voteCount, setVoteCount] = useState(0);
  const [liked, setLiked] = useState(false);

  const [recordings, setRecordings] = useState<WorkRecording[]>(initialRecordings);
  const [addingRec, setAddingRec] = useState(false);
  const [savingRec, setSavingRec] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [recForm, setRecForm] = useState({
    performers_text: "",
    conductor: "",
    orchestra_or_ensemble: "",
    recording_year: "",
    label: "",
    duration_mmss: "",
    is_reference: true,
    youtube_url: "",
    spotify_url: "",
    apple_music_url: "",
    notes: "",
  });

  useEffect(() => {
    setRecordings(initialRecordings);
  }, [initialRecordings]);

  const searchQuery = [composerName, title, catalogDisplay]
    .filter(Boolean)
    .join(" ");
  const encodedQuery = encodeURIComponent(searchQuery);

  const ytId = extractYouTubeId(youtubeUrl);
  const ytHref =
    youtubeUrl ||
    `https://www.youtube.com/results?search_query=${encodedQuery}`;
  const spotifyHref =
    spotifyUrl || `https://open.spotify.com/search/${encodedQuery}`;
  const appleHref =
    appleMusicUrl || `https://music.apple.com/search?term=${encodedQuery}`;

  const hasCurated = Boolean(youtubeUrl || spotifyUrl || appleMusicUrl);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      supabase.auth.getUser(),
      supabase
        .from("work_edition_votes")
        .select("user_id")
        .eq("work_id", workId)
        .eq("item_type", "recording")
        .eq("item_key", "curated"),
    ]).then(([authRes, votesRes]) => {
      if (cancelled) return;
      const user = authRes.data.user;
      const uid = user?.id ?? null;
      setUserId(uid);
      setIsAdmin(user?.app_metadata?.role === "admin");
      const rows = votesRes.data ?? [];
      setVoteCount(rows.length);
      setLiked(Boolean(uid && rows.some((r) => r.user_id === uid)));
    });
    return () => {
      cancelled = true;
    };
  }, [workId]);

  async function handleToggleRecordingLike() {
    if (!userId) {
      window.location.href = "/studio";
      return;
    }
    if (liked) {
      await supabase
        .from("work_edition_votes")
        .delete()
        .eq("work_id", workId)
        .eq("user_id", userId)
        .eq("item_type", "recording")
        .eq("item_key", "curated");
      setLiked(false);
      setVoteCount((c) => Math.max(0, c - 1));
    } else {
      await supabase.from("work_edition_votes").insert({
        work_id: workId,
        user_id: userId,
        item_type: "recording",
        item_key: "curated",
      });
      setLiked(true);
      setVoteCount((c) => c + 1);
    }
  }

  async function handleAddRecording(e: React.FormEvent) {
    e.preventDefault();
    if (!recForm.performers_text.trim()) return;
    setSavingRec(true);
    setRecError(null);
    try {
      const yearNum = recForm.recording_year.trim()
        ? parseInt(recForm.recording_year.trim(), 10)
        : null;
      const { data, error } = await supabase
        .from("work_recordings")
        .insert({
          work_id: workId,
          performers_text: recForm.performers_text.trim(),
          conductor: recForm.conductor.trim() || null,
          orchestra_or_ensemble: recForm.orchestra_or_ensemble.trim() || null,
          recording_year: Number.isFinite(yearNum) ? yearNum : null,
          label: recForm.label.trim() || null,
          duration_seconds: parseDurationInputToSec(recForm.duration_mmss),
          is_reference: recForm.is_reference,
          youtube_url: recForm.youtube_url.trim() || null,
          spotify_url: recForm.spotify_url.trim() || null,
          apple_music_url: recForm.apple_music_url.trim() || null,
          notes: recForm.notes.trim() || null,
        })
        .select("*")
        .single();
      if (error) {
        setRecError(error.message);
        return;
      }
      if (data) {
        setRecordings((prev) => [data as WorkRecording, ...prev]);
      }
      setRecForm({
        performers_text: "",
        conductor: "",
        orchestra_or_ensemble: "",
        recording_year: "",
        label: "",
        duration_mmss: "",
        is_reference: true,
        youtube_url: "",
        spotify_url: "",
        apple_music_url: "",
        notes: "",
      });
      setAddingRec(false);
      router.refresh();
    } finally {
      setSavingRec(false);
    }
  }

  async function handleDeleteRecording(id: number) {
    const { error } = await supabase.from("work_recordings").delete().eq("id", id);
    if (!error) {
      setRecordings((prev) => prev.filter((r) => r.id !== id));
      router.refresh();
    }
  }

  return (
    <section className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
          <Headphones className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
          Listen &amp; Reference Recordings
        </h2>
        <div className="flex items-center gap-2">
          {isAdmin && !addingRec && (
            <button
              type="button"
              onClick={() => setAddingRec(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-medium text-stone-700 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Add Recording
            </button>
          )}
          {(hasCurated || recordings.length > 0) && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/70">
              <Sparkles className="w-2.5 h-2.5" />
              Curated Reference
            </span>
          )}
          <button
            type="button"
            onClick={handleToggleRecordingLike}
            title={
              userId
                ? "Bookmark / upvote this work's recordings"
                : "Sign in to upvote"
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
              liked
                ? "bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
                : "border-stone-200 dark:border-stone-800 text-stone-500 dark:text-stone-400 hover:border-stone-400"
            }`}
          >
            <Heart className={`w-3 h-3 ${liked ? "fill-current" : ""}`} />
            {voteCount > 0 ? voteCount : "Save"}
          </button>
        </div>
      </div>

      {recordingNotes && (
        <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-300 bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800/70 rounded-xl px-3.5 py-2.5">
          <strong className="text-stone-900 dark:text-stone-100">
            Recommended Recording:
          </strong>{" "}
          {recordingNotes}
        </p>
      )}

      {ytId && (
        <div className="rounded-xl overflow-hidden border border-stone-200 dark:border-stone-800 bg-black">
          {showPlayer ? (
            <div className="aspect-video w-full">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1`}
                title={`${title} — Reference Recording`}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowPlayer(true)}
              className="w-full py-8 px-4 flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1a1816] to-[#2c251d] text-[#f3efe6] hover:opacity-95 transition-opacity cursor-pointer"
            >
              <span className="w-12 h-12 rounded-full bg-[#d4af6a] text-[#11100e] flex items-center justify-center shadow-md">
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </span>
              <span className="text-sm font-semibold">
                Play Curated Reference Recording on YouTube
              </span>
              {recordingNotes && (
                <span className="text-xs text-stone-300 max-w-md text-center">
                  {recordingNotes}
                </span>
              )}
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <a
          href={ytHref}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-red-400/60 dark:hover:border-red-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors"
        >
          <span className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-500" />
            {youtubeUrl ? "Watch on YouTube" : "Search YouTube"}
          </span>
          <ExternalLink className="w-3.5 h-3.5 opacity-60" />
        </a>

        <a
          href={spotifyHref}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-emerald-400/60 dark:hover:border-emerald-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors"
        >
          <span className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            {spotifyUrl ? "Open on Spotify" : "Search Spotify"}
          </span>
          <ExternalLink className="w-3.5 h-3.5 opacity-60" />
        </a>

        <a
          href={appleHref}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-pink-400/60 dark:hover:border-pink-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors"
        >
          <span className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-pink-500" />
            {appleMusicUrl ? "Open Apple Music" : "Search Apple Music"}
          </span>
          <ExternalLink className="w-3.5 h-3.5 opacity-60" />
        </a>
      </div>

      {/* Structured Benchmark Recordings List */}
      {recordings.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-stone-100 dark:border-stone-800/80">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1.5">
            <Disc3 className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            Cataloged Recordings ({recordings.length})
          </span>
          <div className="grid grid-cols-1 gap-2.5">
            {recordings.map((rec) => {
              const dur = formatRecordingDuration(rec.duration_seconds);
              return (
                <div
                  key={rec.id}
                  className="p-3.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-stone-900 dark:text-[#f3efe6]">
                        {rec.performers_text}
                      </span>
                      {rec.is_reference && (
                        <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/70">
                          Reference
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {[
                        rec.conductor ? `cond. ${rec.conductor}` : null,
                        rec.orchestra_or_ensemble,
                        rec.label,
                        rec.recording_year ? String(rec.recording_year) : null,
                        dur,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {rec.notes && (
                      <p className="text-xs text-stone-600 dark:text-stone-300 italic">
                        {rec.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {rec.youtube_url && (
                      <a
                        href={rec.youtube_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:border-red-400"
                      >
                        YouTube
                      </a>
                    )}
                    {rec.spotify_url && (
                      <a
                        href={rec.spotify_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:border-emerald-400"
                      >
                        Spotify
                      </a>
                    )}
                    {rec.apple_music_url && (
                      <a
                        href={rec.apple_music_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:border-pink-400"
                      >
                        Apple
                      </a>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRecording(rec.id)}
                        title="Remove recording"
                        className="p-1.5 rounded-lg text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Admin Add Recording Form */}
      {isAdmin && addingRec && (
        <form
          onSubmit={handleAddRecording}
          className="p-4 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-amber-300/70 dark:border-amber-800/70 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
              Add Reference Recording
            </span>
            <button
              type="button"
              onClick={() => setAddingRec(false)}
              className="p-1 rounded-lg text-stone-400 hover:text-stone-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              placeholder="Soloist(s) / Performers * (e.g. Martha Argerich, piano)"
              value={recForm.performers_text}
              onChange={(e) =>
                setRecForm((f) => ({ ...f, performers_text: e.target.value }))
              }
              className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
            />
            <input
              type="text"
              placeholder="Conductor (optional)"
              value={recForm.conductor}
              onChange={(e) =>
                setRecForm((f) => ({ ...f, conductor: e.target.value }))
              }
              className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
            />
            <input
              type="text"
              placeholder="Orchestra / Ensemble (optional)"
              value={recForm.orchestra_or_ensemble}
              onChange={(e) =>
                setRecForm((f) => ({
                  ...f,
                  orchestra_or_ensemble: e.target.value,
                }))
              }
              className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
            />
            <input
              type="text"
              placeholder="Label (e.g. Deutsche Grammophon)"
              value={recForm.label}
              onChange={(e) =>
                setRecForm((f) => ({ ...f, label: e.target.value }))
              }
              className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                placeholder="Year (e.g. 1994)"
                value={recForm.recording_year}
                onChange={(e) =>
                  setRecForm((f) => ({ ...f, recording_year: e.target.value }))
                }
                className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
              />
              <input
                type="text"
                placeholder="Length (mm:ss)"
                value={recForm.duration_mmss}
                onChange={(e) =>
                  setRecForm((f) => ({ ...f, duration_mmss: e.target.value }))
                }
                className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
              />
            </div>
            <input
              type="url"
              placeholder="YouTube URL (optional)"
              value={recForm.youtube_url}
              onChange={(e) =>
                setRecForm((f) => ({ ...f, youtube_url: e.target.value }))
              }
              className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
            />
            <input
              type="url"
              placeholder="Spotify URL (optional)"
              value={recForm.spotify_url}
              onChange={(e) =>
                setRecForm((f) => ({ ...f, spotify_url: e.target.value }))
              }
              className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
            />
            <input
              type="text"
              placeholder="Brief note (e.g. Live at Berlin Philharmonie)"
              value={recForm.notes}
              onChange={(e) =>
                setRecForm((f) => ({ ...f, notes: e.target.value }))
              }
              className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs text-stone-900 dark:text-stone-100"
            />
          </div>
          {recError && (
            <p className="text-xs text-red-600 dark:text-red-400">{recError}</p>
          )}
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300 cursor-pointer">
              <input
                type="checkbox"
                checked={recForm.is_reference}
                onChange={(e) =>
                  setRecForm((f) => ({ ...f, is_reference: e.target.checked }))
                }
              />
              Mark as Benchmark Reference Recording
            </label>
            <button
              type="submit"
              disabled={savingRec}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
            >
              {savingRec ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              Save Recording
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

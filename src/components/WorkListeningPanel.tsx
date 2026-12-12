"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Headphones,
  Play,
  Pause,
  ExternalLink,
  Sparkles,
  Heart,
  Disc3,
  Plus,
  Trash2,
  Loader2,
  Check,
  X,
  Search,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { WorkRecording } from "@/types/database";
import {
  extractYouTubeId,
  toAppleMusicEmbedUrl,
  toSpotifyEmbedUrl,
  type StreamingPlatform,
} from "@/lib/streaming";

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

interface ActivePlayerTarget {
  id: string; // "work-default" or `rec-${id}`
  label: string;
  subtitle?: string | null;
  youtubeUrl?: string | null;
  appleMusicUrl?: string | null;
  spotifyUrl?: string | null;
  platform: StreamingPlatform;
  autoPlay?: boolean;
  startSeconds?: number;
  movementHint?: string | null;
}

export interface OpusListenMovementDetail {
  workId: number;
  label: string;
  title: string;
  startSeconds: number;
}

interface ItunesCandidate {
  collectionId: number;
  artistName: string;
  collectionName: string;
  collectionViewUrl: string;
  releaseDate?: string;
  trackTimeMillis?: number;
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

function firstAvailablePlatform(
  yt?: string | null,
  apple?: string | null,
  spotify?: string | null
): StreamingPlatform | null {
  if (extractYouTubeId(yt)) return "youtube";
  if (toAppleMusicEmbedUrl(apple)) return "apple";
  if (toSpotifyEmbedUrl(spotify)) return "spotify";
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
  const [userId, setUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [voteCount, setVoteCount] = useState(0);
  const [liked, setLiked] = useState(false);

  const [recordings, setRecordings] = useState<WorkRecording[]>(initialRecordings);
  const [activePlayer, setActivePlayer] = useState<ActivePlayerTarget | null>(
    null
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const activePlayerRef = useRef<ActivePlayerTarget | null>(null);
  const recordingsRef = useRef<WorkRecording[]>(initialRecordings);

  useEffect(() => {
    activePlayerRef.current = activePlayer;
  }, [activePlayer]);

  useEffect(() => {
    recordingsRef.current = recordings;
  }, [recordings]);

  const sendYtCommand = (
    func: "playVideo" | "pauseVideo" | "seekTo",
    args: unknown[] = []
  ) => {
    const win = ytIframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "*"
    );
  };

  // Listen for direct movement jump events dispatched by WorkMovementsSection
  useEffect(() => {
    function onListenMovement(e: Event) {
      const detail = (e as CustomEvent<OpusListenMovementDetail>).detail;
      if (!detail || detail.workId !== workId) return;

      sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });

      const startSec = Math.max(0, Math.round(detail.startSeconds || 0));
      const tsLabel = startSec > 0 ? formatRecordingDuration(startSec) : "0:00";
      const hint = `${detail.label} ${detail.title}${tsLabel ? ` · ~${tsLabel}` : ""}`;

      const current = activePlayerRef.current;
      if (
        current &&
        current.platform === "youtube" &&
        extractYouTubeId(current.youtubeUrl)
      ) {
        sendYtCommand("seekTo", [startSec, true]);
        sendYtCommand("playVideo");
        setActivePlayer((prev) =>
          prev ? { ...prev, movementHint: hint } : prev
        );
        setIsPlaying(true);
        return;
      }

      const ytRec = recordingsRef.current.find((r) =>
        Boolean(extractYouTubeId(r.youtube_url))
      );
      if (ytRec) {
        setActivePlayer({
          id: `rec-${ytRec.id}`,
          label: ytRec.performers_text,
          subtitle: [
            ytRec.conductor ? `cond. ${ytRec.conductor}` : null,
            ytRec.orchestra_or_ensemble,
            ytRec.recording_year ? String(ytRec.recording_year) : null,
          ]
            .filter(Boolean)
            .join(" · "),
          youtubeUrl: ytRec.youtube_url,
          appleMusicUrl: ytRec.apple_music_url,
          spotifyUrl: ytRec.spotify_url,
          platform: "youtube",
          autoPlay: true,
          startSeconds: startSec,
          movementHint: hint,
        });
        setIsPlaying(true);
        return;
      }

      if (extractYouTubeId(youtubeUrl)) {
        setActivePlayer({
          id: "work-default",
          label: `${title} — Curated Reference`,
          subtitle: recordingNotes || composerName || undefined,
          youtubeUrl,
          appleMusicUrl,
          spotifyUrl,
          platform: "youtube",
          autoPlay: true,
          startSeconds: startSec,
          movementHint: hint,
        });
        setIsPlaying(true);
      }
    }

    window.addEventListener("opus:listen-movement", onListenMovement);
    return () =>
      window.removeEventListener("opus:listen-movement", onListenMovement);
  }, [workId, youtubeUrl, appleMusicUrl, spotifyUrl, title, recordingNotes, composerName]);

  // Sync Play/Pause button state with YouTube iframe events (e.g. if user clicks inside video)
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (
        typeof e.origin !== "string" ||
        (!e.origin.includes("youtube.com") &&
          !e.origin.includes("youtube-nocookie.com"))
      ) {
        return;
      }
      try {
        const data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (
          data &&
          data.event === "infoDelivery" &&
          typeof data.info?.playerState === "number"
        ) {
          const st = data.info.playerState;
          if (st === 1 || st === 3) setIsPlaying(true);
          else if (st === 2 || st === 0 || st === -1) setIsPlaying(false);
        }
      } catch {
        // Ignore non-JSON postMessage payloads
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const [addingRec, setAddingRec] = useState(false);
  const [savingRec, setSavingRec] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [searchingItunes, setSearchingItunes] = useState(false);
  const [itunesMatches, setItunesMatches] = useState<ItunesCandidate[]>([]);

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

  const workDefaultPlatform = firstAvailablePlatform(
    youtubeUrl,
    appleMusicUrl,
    spotifyUrl
  );

  const ytHref =
    youtubeUrl ||
    `https://www.youtube.com/results?search_query=${encodedQuery}`;
  const workYtId = extractYouTubeId(youtubeUrl);
  const ytMusicHref = workYtId
    ? `https://music.youtube.com/watch?v=${workYtId}`
    : `https://music.youtube.com/search?q=${encodedQuery}`;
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

  async function handleSearchAppleMusic() {
    setSearchingItunes(true);
    setItunesMatches([]);
    try {
      const q = encodeURIComponent([composerName, title].filter(Boolean).join(" "));
      const res = await fetch(
        `https://itunes.apple.com/search?term=${q}&media=music&entity=album&limit=5`
      );
      if (!res.ok) return;
      const json = (await res.json()) as { results?: ItunesCandidate[] };
      setItunesMatches(
        (json.results ?? []).filter((r) => Boolean(r.collectionViewUrl))
      );
    } catch {
      // ignore network error
    } finally {
      setSearchingItunes(false);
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
      setItunesMatches([]);
      setAddingRec(false);
      router.refresh();
    } finally {
      setSavingRec(false);
    }
  }

  async function handleDeleteRecording(id: number) {
    const { error } = await supabase
      .from("work_recordings")
      .delete()
      .eq("id", id);
    if (!error) {
      setRecordings((prev) => prev.filter((r) => r.id !== id));
      if (activePlayer?.id === `rec-${id}`) setActivePlayer(null);
      router.refresh();
    }
  }

  const openRecordingInPlayer = (
    rec: WorkRecording,
    preferredPlatform?: StreamingPlatform,
    options?: { toggleIfActive?: boolean }
  ) => {
    const targetId = `rec-${rec.id}`;
    const plat =
      preferredPlatform ??
      firstAvailablePlatform(
        rec.youtube_url,
        rec.apple_music_url,
        rec.spotify_url
      );
    if (!plat) return;

    // If this exact recording is already active and the user clicked its Play/Pause button:
    if (
      options?.toggleIfActive &&
      activePlayer?.id === targetId &&
      (!preferredPlatform || activePlayer.platform === preferredPlatform)
    ) {
      if (activePlayer.platform === "youtube") {
        if (isPlaying) {
          sendYtCommand("pauseVideo");
          setIsPlaying(false);
        } else {
          sendYtCommand("playVideo");
          setIsPlaying(true);
        }
      } else {
        // Apple Music / Spotify iframes don't expose cross-origin pause; close player to stop playback
        setActivePlayer(null);
        setIsPlaying(false);
      }
      return;
    }

    setActivePlayer({
      id: targetId,
      label: rec.performers_text,
      subtitle: [
        rec.conductor ? `cond. ${rec.conductor}` : null,
        rec.orchestra_or_ensemble,
        rec.recording_year ? String(rec.recording_year) : null,
      ]
        .filter(Boolean)
        .join(" · "),
      youtubeUrl: rec.youtube_url,
      appleMusicUrl: rec.apple_music_url,
      spotifyUrl: rec.spotify_url,
      platform: plat,
      autoPlay: true,
    });
    setIsPlaying(plat === "youtube");
  };

  const openWorkDefaultInPlayer = (preferredPlatform?: StreamingPlatform) => {
    const plat = preferredPlatform ?? workDefaultPlatform;
    if (!plat) return;
    setActivePlayer({
      id: "work-default",
      label: `${title} — Curated Reference`,
      subtitle: recordingNotes || composerName || undefined,
      youtubeUrl,
      appleMusicUrl,
      spotifyUrl,
      platform: plat,
      autoPlay: true,
    });
    setIsPlaying(plat === "youtube");
  };

  // Resolve current embed for the active inline player
  const activeYtId = activePlayer
    ? extractYouTubeId(activePlayer.youtubeUrl)
    : null;
  const activeApple = activePlayer
    ? toAppleMusicEmbedUrl(activePlayer.appleMusicUrl)
    : null;
  const activeSpotify = activePlayer
    ? toSpotifyEmbedUrl(activePlayer.spotifyUrl)
    : null;

  return (
    <section
      ref={sectionRef}
      id="listening-section"
      className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-6 space-y-4 scroll-mt-24"
    >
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

      {/* Unified Multi-Platform Inline Site Player (YouTube | Apple Music | Spotify) */}
      {activePlayer ? (
        <div className="rounded-2xl overflow-hidden border border-stone-200 dark:border-stone-800 bg-[#1a1816] text-[#f3efe6] shadow-md">
          {/* Player Header & Platform Switcher Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-stone-800">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#f3efe6] truncate">
                {activePlayer.label}
              </p>
              {activePlayer.subtitle && (
                <p className="text-[11px] text-stone-400 truncate">
                  {activePlayer.subtitle}
                </p>
              )}
              {activePlayer.movementHint && (
                <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-[10px] font-medium text-[#e5c27b]">
                  <Play className="w-2.5 h-2.5 fill-current" />
                  {activePlayer.movementHint}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {activeYtId && (
                <button
                  type="button"
                  onClick={() => {
                    setActivePlayer((p) =>
                      p ? { ...p, platform: "youtube", autoPlay: true } : null
                    );
                    setIsPlaying(true);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    activePlayer.platform === "youtube"
                      ? "bg-red-600 text-white"
                      : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                  }`}
                >
                  YouTube
                </button>
              )}
              {activeApple && (
                <button
                  type="button"
                  onClick={() => {
                    setActivePlayer((p) =>
                      p ? { ...p, platform: "apple", autoPlay: false } : null
                    );
                    setIsPlaying(false);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    activePlayer.platform === "apple"
                      ? "bg-pink-600 text-white"
                      : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                  }`}
                >
                  Apple Music
                </button>
              )}
              {activeSpotify && (
                <button
                  type="button"
                  onClick={() => {
                    setActivePlayer((p) =>
                      p ? { ...p, platform: "spotify", autoPlay: false } : null
                    );
                    setIsPlaying(false);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    activePlayer.platform === "spotify"
                      ? "bg-emerald-600 text-white"
                      : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                  }`}
                >
                  Spotify
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActivePlayer(null);
                  setIsPlaying(false);
                }}
                className="p-1 rounded-lg text-stone-400 hover:text-white cursor-pointer ml-1"
                title="Close player"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Embedded Player Frame */}
          {activePlayer.platform === "youtube" && activeYtId && (
            <div className="aspect-video w-full bg-black">
              <iframe
                ref={ytIframeRef}
                key={`yt-${activeYtId}`}
                src={`https://www.youtube-nocookie.com/embed/${activeYtId}?rel=0&enablejsapi=1${
                  activePlayer.autoPlay ? "&autoplay=1" : ""
                }${
                  activePlayer.startSeconds && activePlayer.startSeconds > 0
                    ? `&start=${activePlayer.startSeconds}`
                    : ""
                }`}
                onLoad={() => {
                  ytIframeRef.current?.contentWindow?.postMessage(
                    JSON.stringify({ event: "listening" }),
                    "*"
                  );
                }}
                title={`${activePlayer.label} — YouTube`}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}

          {activePlayer.platform === "apple" && activeApple && (
            <div className="bg-white dark:bg-[#141210]">
              <iframe
                key={`apple-${activeApple.embedUrl}`}
                allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
                frameBorder="0"
                height={activeApple.isTrack ? 175 : 420}
                style={{ width: "100%", overflow: "hidden", background: "transparent" }}
                sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
                src={activeApple.embedUrl}
                title={`${activePlayer.label} — Apple Music`}
              />
            </div>
          )}

          {activePlayer.platform === "spotify" && activeSpotify && (
            <div className="bg-[#121212]">
              <iframe
                key={`sp-${activeSpotify.embedUrl}`}
                src={activeSpotify.embedUrl}
                width="100%"
                height={activeSpotify.isTrack ? 152 : 352}
                frameBorder="0"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                loading="lazy"
                title={`${activePlayer.label} — Spotify`}
              />
            </div>
          )}
        </div>
      ) : workDefaultPlatform ? (
        <button
          type="button"
          onClick={() => openWorkDefaultInPlayer()}
          className="w-full py-7 px-4 rounded-xl flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1a1816] to-[#2c251d] text-[#f3efe6] hover:opacity-95 transition-opacity cursor-pointer border border-stone-800"
        >
          <span className="w-12 h-12 rounded-full bg-[#d4af6a] text-[#11100e] flex items-center justify-center shadow-md">
            <Play className="w-5 h-5 fill-current ml-0.5" />
          </span>
          <span className="text-sm font-semibold">
            Play Curated Reference Recording on Opus Archive
          </span>
          {recordingNotes && (
            <span className="text-xs text-stone-300 max-w-md text-center">
              {recordingNotes}
            </span>
          )}
        </button>
      ) : null}

      {/* Quick Platform Buttons (play inline if curated embed exists, or search externally) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {workYtId ? (
          <button
            type="button"
            onClick={() => openWorkDefaultInPlayer("youtube")}
            className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-red-400/60 dark:hover:border-red-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              Play on YouTube
            </span>
            <Play className="w-3.5 h-3.5 opacity-70" />
          </button>
        ) : (
          <a
            href={ytHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-red-400/60 dark:hover:border-red-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors"
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              Search YouTube
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-60" />
          </a>
        )}

        <a
          href={ytMusicHref}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-rose-500/60 dark:hover:border-rose-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors"
        >
          <span className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-rose-600" />
            {workYtId ? "Open YT Music" : "Search YT Music"}
          </span>
          <ExternalLink className="w-3.5 h-3.5 opacity-60" />
        </a>

        {toSpotifyEmbedUrl(spotifyUrl) ? (
          <button
            type="button"
            onClick={() => openWorkDefaultInPlayer("spotify")}
            className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-emerald-400/60 dark:hover:border-emerald-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Play on Spotify
            </span>
            <Play className="w-3.5 h-3.5 opacity-70" />
          </button>
        ) : (
          <a
            href={spotifyHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-emerald-400/60 dark:hover:border-emerald-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors"
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Search Spotify
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-60" />
          </a>
        )}

        {toAppleMusicEmbedUrl(appleMusicUrl) ? (
          <button
            type="button"
            onClick={() => openWorkDefaultInPlayer("apple")}
            className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-pink-400/60 dark:hover:border-pink-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-pink-500" />
              Play Apple Music
            </span>
            <Play className="w-3.5 h-3.5 opacity-70" />
          </button>
        ) : (
          <a
            href={appleHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] hover:border-pink-400/60 dark:hover:border-pink-500/50 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors"
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-pink-500" />
              Search Apple Music
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-60" />
          </a>
        )}
      </div>

      {/* Structured Benchmark Recordings List with Inline Play Buttons */}
      {recordings.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-stone-100 dark:border-stone-800/80">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1.5">
            <Disc3 className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            Cataloged Recordings ({recordings.length}) — Click Any Service to Play Inline
          </span>
          <div className="grid grid-cols-1 gap-2.5">
            {recordings.map((rec) => {
              const dur = formatRecordingDuration(rec.duration_seconds);
              const isCurrent = activePlayer?.id === `rec-${rec.id}`;
              const recYtId = extractYouTubeId(rec.youtube_url);
              const hasYt = Boolean(recYtId);
              const hasApple = Boolean(toAppleMusicEmbedUrl(rec.apple_music_url));
              const hasSpotify = Boolean(toSpotifyEmbedUrl(rec.spotify_url));
              const canPlayInline = hasYt || hasApple || hasSpotify;

              return (
                <div
                  key={rec.id}
                  className={`p-4 rounded-xl border transition-all flex flex-col gap-3 ${
                    isCurrent
                      ? "bg-amber-50/70 dark:bg-amber-950/30 border-[#9a7432] dark:border-[#d4af6a]"
                      : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200/80 dark:border-stone-800/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      {canPlayInline && (
                        <button
                          type="button"
                          onClick={() =>
                            openRecordingInPlayer(rec, undefined, {
                              toggleIfActive: true,
                            })
                          }
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-colors cursor-pointer ${
                            isCurrent
                              ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                              : "bg-[#1a1816] dark:bg-stone-800 text-[#d4af6a] hover:bg-[#9a7432] hover:text-white"
                          }`}
                          title={
                            isCurrent && isPlaying
                              ? "Pause playback"
                              : isCurrent
                                ? "Resume playback"
                                : "Play inline"
                          }
                          aria-label={
                            isCurrent && isPlaying
                              ? "Pause playback"
                              : isCurrent
                                ? "Resume playback"
                                : "Play inline"
                          }
                        >
                          {isCurrent && isPlaying ? (
                            <Pause className="w-4 h-4 fill-current" />
                          ) : (
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          )}
                        </button>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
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
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRecording(rec.id)}
                        title="Remove recording"
                        className="p-1.5 rounded-lg text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div
                    className={`flex flex-wrap items-center gap-1.5 ${
                      canPlayInline ? "sm:pl-12" : ""
                    }`}
                  >
                    {hasYt && (
                      <button
                        type="button"
                        onClick={() => openRecordingInPlayer(rec, "youtube")}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                          isCurrent && activePlayer?.platform === "youtube"
                            ? "bg-red-600 text-white border-transparent"
                            : "border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:border-red-400"
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                        YouTube
                      </button>
                    )}
                    {recYtId && (
                      <a
                        href={`https://music.youtube.com/watch?v=${recYtId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open this recording in YouTube Music"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:border-rose-500 transition-colors"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                        YT Music
                        <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                      </a>
                    )}
                    {hasApple && (
                      <button
                        type="button"
                        onClick={() => openRecordingInPlayer(rec, "apple")}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                          isCurrent && activePlayer?.platform === "apple"
                            ? "bg-pink-600 text-white border-transparent"
                            : "border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:border-pink-400"
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-pink-500" />
                        Apple Music
                      </button>
                    )}
                    {hasSpotify && (
                      <button
                        type="button"
                        onClick={() => openRecordingInPlayer(rec, "spotify")}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                          isCurrent && activePlayer?.platform === "spotify"
                            ? "bg-emerald-600 text-white border-transparent"
                            : "border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:border-emerald-400"
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        Spotify
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Admin Add Recording Form (with 1-click Auto-Find on Apple Music!) */}
      {isAdmin && addingRec && (
        <form
          onSubmit={handleAddRecording}
          className="p-4 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-amber-300/70 dark:border-amber-800/70 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
              Add Reference Recording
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
                Auto-Find on Apple Music
              </button>
              <button
                type="button"
                onClick={() => setAddingRec(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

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
                    setRecForm((f) => ({
                      ...f,
                      performers_text: f.performers_text || m.artistName,
                      recording_year: f.recording_year || String(yr),
                      apple_music_url: m.collectionViewUrl,
                      notes: f.notes || m.collectionName,
                    }));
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              placeholder="Soloist(s) / Performers * (e.g. Berliner Philharmoniker · Karajan)"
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
                placeholder="Year (e.g. 1963)"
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
              placeholder="Apple Music Album/Track URL (optional)"
              value={recForm.apple_music_url}
              onChange={(e) =>
                setRecForm((f) => ({ ...f, apple_music_url: e.target.value }))
              }
              className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
            />
            <input
              type="url"
              placeholder="Spotify Album/Track URL (optional)"
              value={recForm.spotify_url}
              onChange={(e) =>
                setRecForm((f) => ({ ...f, spotify_url: e.target.value }))
              }
              className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-mono text-stone-900 dark:text-stone-100"
            />
            <input
              type="text"
              placeholder="Brief note (e.g. Iconic 1963 DG stereo cycle)"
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

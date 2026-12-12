"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  Check,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  RotateCw,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  extractYouTubeId,
  toAppleMusicEmbedUrl,
  toSpotifyEmbedUrl,
} from "@/lib/streaming";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function SitePlayerDock() {
  const {
    track,
    isPlaying,
    currentTimeSeconds,
    durationSeconds,
    videoExpanded,
    setVideoExpanded,
    chapters,
    activeChapter,
    activeLandmark,
    registerYouTubeIframe,
    togglePlay,
    seekTo,
    nudge,
    switchPlatform,
    jumpToMovement,
    jumpToLandmark,
    stampLandmarkTime,
    addQuickLandmark,
    closePlayer,
    initialStartSeconds,
    initialAutoPlay,
  } = useGlobalPlayer();

  const [stripMode, setStripMode] = useState<"movements" | "landmarks">(
    "movements"
  );
  const [tapSyncOpen, setTapSyncOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [justStampedId, setJustStampedId] = useState<number | null>(null);

  // Quick add rehearsal letter / section form inside Tap-to-Sync popover
  const [newMark, setNewMark] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newType, setNewType] = useState<
    "rehearsal" | "section" | "theme" | "cadenza" | "coda"
  >("rehearsal");
  const [addingLm, setAddingLm] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSignedIn(Boolean(session?.user));
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_ev, session) => {
      setSignedIn(Boolean(session?.user));
    });
    return () => subscription.unsubscribe();
  }, []);

  if (!track) return null;

  const ytId = extractYouTubeId(track.youtubeUrl);
  const appleEmbed = toAppleMusicEmbedUrl(track.appleMusicUrl);
  const spotifyEmbed = toSpotifyEmbedUrl(track.spotifyUrl);

  const progressPct =
    durationSeconds > 0
      ? Math.min(100, Math.max(0, (currentTimeSeconds / durationSeconds) * 100))
      : 0;

  const timedLandmarks = track.landmarks
    .map((lm) => ({
      lm,
      sec: track.recordingLandmarkTimes[lm.id],
    }))
    .filter(
      (x): x is { lm: (typeof track.landmarks)[number]; sec: number } =>
        typeof x.sec === "number"
    )
    .sort((a, b) => a.sec - b.sec);

  async function handleTapStamp(landmarkId: number) {
    const ok = await stampLandmarkTime(landmarkId, currentTimeSeconds);
    if (ok) {
      setJustStampedId(landmarkId);
      setTimeout(() => {
        setJustStampedId((cur) => (cur === landmarkId ? null : cur));
      }, 1500);
    }
  }

  async function handleQuickAddLandmark(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabel.trim() && !newMark.trim()) return;
    setAddingLm(true);
    try {
      const label = newLabel.trim() || `Rehearsal ${newMark.trim()}`;
      const created = await addQuickLandmark({
        movementId: activeChapter?.movementId ?? null,
        landmarkType: newType,
        rehearsalMark: newMark.trim() || null,
        label,
        timestampSeconds: currentTimeSeconds,
      });
      if (created) {
        setNewMark("");
        setNewLabel("");
        setStripMode("landmarks");
      }
    } finally {
      setAddingLm(false);
    }
  }

  return (
    <div className="fixed bottom-0 inset-x-0 z-[60] pointer-events-none print:hidden">
      {/* Right-Corner Floating Video / Embed Popout (YouTube ToS requires visible video frame while playing) */}
      <div className="max-w-7xl mx-auto px-4 flex justify-end items-end gap-3 mb-2">
        {/* Tap-to-Sync Live Stamping Popover */}
        {tapSyncOpen && track.platform === "youtube" && (
          <div className="pointer-events-auto w-80 sm:w-96 max-h-[60vh] flex flex-col rounded-2xl bg-[#181613]/95 backdrop-blur-xl border border-[#d4af6a]/35 text-[#f3efe6] shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-800 flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-semibold text-[#d4af6a] flex items-center gap-1">
                  <Radio className="w-3 h-3 animate-pulse" />
                  Tap-to-Sync · Live at {formatClock(currentTimeSeconds)}
                </span>
                <p className="text-[11px] text-stone-400">
                  Tap any rehearsal letter or section on the beat to stamp its
                  exact timestamp.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTapSyncOpen(false)}
                className="p-1 rounded text-stone-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {!signedIn ? (
              <div className="p-4 text-xs text-stone-300 space-y-2">
                <p>Sign in to stamp live rehearsal timestamps.</p>
                <Link
                  href="/studio"
                  className="inline-block px-3 py-1.5 rounded-lg bg-[#d4af6a] text-[#11100e] font-semibold"
                >
                  Sign In to My Studio
                </Link>
              </div>
            ) : !track.recordingId ? (
              <div className="p-4 text-xs text-stone-400">
                Save this video as a cataloged recording on the work page to
                persist per-recording landmark timestamps.
              </div>
            ) : (
              <div className="p-3 space-y-3 overflow-y-auto">
                {/* Quick Create & Stamp New Landmark */}
                <form
                  onSubmit={handleQuickAddLandmark}
                  className="p-2.5 rounded-xl bg-black/35 border border-stone-800 space-y-2"
                >
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-stone-400 block">
                    Add &amp; Stamp New Mark at {formatClock(currentTimeSeconds)}
                  </span>
                  <div className="grid grid-cols-12 gap-1.5">
                    <input
                      type="text"
                      value={newMark}
                      onChange={(e) => setNewMark(e.target.value)}
                      placeholder="A / 1"
                      title="Rehearsal letter or number"
                      className="col-span-3 px-2 py-1 rounded-lg bg-[#141210] border border-stone-700 text-xs font-serif text-center text-white"
                    />
                    <input
                      type="text"
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value)}
                      placeholder="Section (e.g. Second Theme)"
                      className="col-span-6 px-2 py-1 rounded-lg bg-[#141210] border border-stone-700 text-xs text-white"
                    />
                    <select
                      value={newType}
                      onChange={(e) =>
                        setNewType(
                          e.target.value as
                            | "rehearsal"
                            | "section"
                            | "theme"
                            | "cadenza"
                            | "coda"
                        )
                      }
                      className="col-span-3 px-1.5 py-1 rounded-lg bg-[#141210] border border-stone-700 text-[11px] text-stone-200"
                    >
                      <option value="rehearsal">Letter</option>
                      <option value="section">Section</option>
                      <option value="theme">Theme</option>
                      <option value="cadenza">Cadenza</option>
                      <option value="coda">Coda</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={addingLm || (!newLabel.trim() && !newMark.trim())}
                    className="w-full inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#d4af6a] text-[#11100e] text-xs font-semibold hover:opacity-90 disabled:opacity-45 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Stamp at {formatClock(currentTimeSeconds)}
                  </button>
                </form>

                {/* Existing Work Landmarks List (1-tap stamp) */}
                {track.landmarks.length > 0 && (
                  <div className="space-y-1">
                    {track.landmarks.map((lm) => {
                      const sec = track.recordingLandmarkTimes[lm.id];
                      const stamped = justStampedId === lm.id;
                      return (
                        <div
                          key={lm.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-stone-900/70 border border-stone-800/80"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {lm.rehearsal_mark && (
                              <span className="inline-flex items-center justify-center min-w-[1.35rem] h-5 px-1 rounded bg-[#d4af6a] text-[#11100e] font-serif font-bold text-[11px] shrink-0">
                                {lm.rehearsal_mark}
                              </span>
                            )}
                            <span className="text-xs text-stone-200 truncate">
                              {lm.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {typeof sec === "number" && (
                              <button
                                type="button"
                                onClick={() => seekTo(sec, true)}
                                className="font-mono text-[10px] text-emerald-300 hover:underline cursor-pointer"
                                title="Jump to stamped time"
                              >
                                {formatClock(sec)}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleTapStamp(lm.id)}
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                                stamped
                                  ? "bg-emerald-500 text-white"
                                  : "bg-amber-500/20 border border-amber-400/40 text-[#e5c27b] hover:bg-amber-500/35"
                              }`}
                            >
                              {stamped ? (
                                <span className="inline-flex items-center gap-0.5">
                                  <Check className="w-2.5 h-2.5" /> Saved
                                </span>
                              ) : (
                                "Tap Now"
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Persistent Visible Media Frame (YouTube PiP / Apple Music / Spotify) */}
        <div
          className={`pointer-events-auto rounded-2xl overflow-hidden border border-stone-700/90 bg-[#141210] shadow-2xl transition-all duration-200 ${
            track.platform === "youtube"
              ? videoExpanded
                ? "w-[360px] sm:w-[440px]"
                : "w-56 sm:w-64"
              : "w-80 sm:w-96"
          }`}
        >
          {track.platform === "youtube" && ytId && (
            <div className="aspect-video w-full bg-black relative">
              <iframe
                ref={registerYouTubeIframe}
                key={`dock-yt-${ytId}`}
                src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0&enablejsapi=1${
                  initialAutoPlay ? "&autoplay=1" : ""
                }${
                  initialStartSeconds > 0
                    ? `&start=${initialStartSeconds}`
                    : ""
                }`}
                onLoad={(e) => {
                  const win = e.currentTarget.contentWindow;
                  const register = () => {
                    win?.postMessage(
                      JSON.stringify({
                        event: "listening",
                        id: 1,
                        channel: "widget",
                      }),
                      "*"
                    );
                  };
                  register();
                  setTimeout(register, 450);
                }}
                title={`${track.label} — YouTube`}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}

          {track.platform === "apple" && appleEmbed && (
            <iframe
              key={`dock-apple-${appleEmbed.embedUrl}`}
              allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
              frameBorder="0"
              height={175}
              style={{ width: "100%", overflow: "hidden", background: "transparent" }}
              sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
              src={appleEmbed.embedUrl}
              title={`${track.label} — Apple Music`}
            />
          )}

          {track.platform === "spotify" && spotifyEmbed && (
            <iframe
              key={`dock-sp-${spotifyEmbed.embedUrl}`}
              src={spotifyEmbed.embedUrl}
              width="100%"
              height={152}
              frameBorder="0"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
              title={`${track.label} — Spotify`}
            />
          )}
        </div>
      </div>

      {/* Fixed Bottom Concert-Hall Transport Dock */}
      <div className="pointer-events-auto bg-[#161411]/95 backdrop-blur-xl border-t border-stone-800 text-[#f3efe6] shadow-[0_-8px_30px_rgba(0,0,0,0.45)]">
        {/* Live Running Timeline Scrubber with Movement & Rehearsal Landmark Pins */}
        {track.platform === "youtube" && durationSeconds > 0 && (
          <div
            role="slider"
            aria-label="Playback timeline"
            aria-valuemin={0}
            aria-valuemax={durationSeconds}
            aria-valuenow={currentTimeSeconds}
            tabIndex={0}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(
                1,
                Math.max(0, (e.clientX - rect.left) / rect.width)
              );
              seekTo(Math.round(ratio * durationSeconds), true);
            }}
            className="relative h-2.5 bg-stone-900 hover:h-3.5 transition-all cursor-pointer group"
          >
            {/* Gold progress fill */}
            <div
              className="h-full bg-gradient-to-r from-[#9a7432] to-[#e5c27b] transition-[width] duration-200"
              style={{ width: `${progressPct}%` }}
            />

            {/* Movement boundary ticks */}
            {chapters.map((ch) => {
              if (ch.startSeconds <= 0) return null;
              const leftPct = (ch.startSeconds / durationSeconds) * 100;
              if (leftPct >= 100) return null;
              return (
                <span
                  key={`tick-m-${ch.movementNumber}`}
                  style={{ left: `${leftPct}%` }}
                  title={`${ch.label} ${ch.title} (${formatClock(ch.startSeconds)})`}
                  className="absolute top-0 bottom-0 w-0.5 bg-white/55 pointer-events-none"
                />
              );
            })}

            {/* Rehearsal Letter & Section pins */}
            {timedLandmarks.map(({ lm, sec }) => {
              const leftPct = (sec / durationSeconds) * 100;
              if (leftPct < 0 || leftPct > 100) return null;
              const isAct = activeLandmark?.id === lm.id;
              return (
                <button
                  key={`pin-${lm.id}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    seekTo(sec, true);
                  }}
                  style={{ left: `${leftPct}%` }}
                  title={`${lm.rehearsal_mark ? `[${lm.rehearsal_mark}] ` : ""}${
                    lm.label
                  } · ${formatClock(sec)}`}
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full transition-transform cursor-pointer ${
                    isAct
                      ? "w-3 h-3 bg-emerald-400 ring-2 ring-white scale-110"
                      : "w-2 h-2 bg-[#f3dfae] hover:scale-150"
                  }`}
                />
              );
            })}
          </div>
        )}

        {/* Main Controls + Work/Movement Readout */}
        <div className="max-w-7xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          {/* Left: Transport + Work/Movement/Landmark Live Readout */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {track.platform === "youtube" && ytId && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => nudge(-15)}
                  className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 cursor-pointer"
                  title="Back 15s"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  className="w-9 h-9 rounded-full bg-[#d4af6a] text-[#11100e] flex items-center justify-center hover:opacity-90 cursor-pointer shrink-0 shadow-sm"
                  aria-label={isPlaying ? "Pause" : "Play"}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => nudge(15)}
                  className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 cursor-pointer"
                  title="Forward 15s"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/works/${track.workSlug}`}
                  className="font-serif text-xs sm:text-sm font-bold text-[#f3efe6] hover:text-[#d4af6a] truncate transition-colors"
                >
                  {track.workTitle}
                </Link>
                {activeChapter && track.platform === "youtube" && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-medium text-emerald-300 shrink-0">
                    {activeChapter.label} {activeChapter.title}
                  </span>
                )}
                {activeLandmark && track.platform === "youtube" && (
                  <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#d4af6a]/20 border border-[#d4af6a]/45 text-[10px] font-semibold text-[#f3dfae] shrink-0">
                    {activeLandmark.rehearsal_mark
                      ? `[${activeLandmark.rehearsal_mark}] `
                      : ""}
                    {activeLandmark.label}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-stone-400 truncate">
                <span className="truncate">{track.label}</span>
                {track.platform === "youtube" && durationSeconds > 0 && (
                  <span className="font-mono text-[10px] text-stone-300 shrink-0">
                    · {formatClock(currentTimeSeconds)} /{" "}
                    {formatClock(durationSeconds)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Tap-to-Sync, Platform Tabs, Video Size, Close */}
          <div className="flex items-center gap-1.5 shrink-0">
            {track.platform === "youtube" && ytId && (
              <button
                type="button"
                onClick={() => setTapSyncOpen((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                  tapSyncOpen
                    ? "bg-[#d4af6a] text-[#11100e] border-transparent"
                    : "border-stone-700 text-stone-300 hover:border-[#d4af6a] hover:text-[#e5c27b]"
                }`}
                title="Stamp rehearsal letters & sections live while listening"
              >
                <Bookmark className="w-3 h-3" />
                <span className="hidden sm:inline">Tap-to-Sync</span>
              </button>
            )}

            {ytId && (
              <button
                type="button"
                onClick={() => switchPlatform("youtube")}
                className={`px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                  track.platform === "youtube"
                    ? "bg-red-600 text-white"
                    : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                }`}
              >
                YT
              </button>
            )}
            {appleEmbed && (
              <button
                type="button"
                onClick={() => switchPlatform("apple")}
                className={`px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                  track.platform === "apple"
                    ? "bg-pink-600 text-white"
                    : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                }`}
              >
                Apple
              </button>
            )}
            {spotifyEmbed && (
              <button
                type="button"
                onClick={() => switchPlatform("spotify")}
                className={`px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                  track.platform === "spotify"
                    ? "bg-emerald-600 text-white"
                    : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                }`}
              >
                Spotify
              </button>
            )}

            {track.platform === "youtube" && ytId && (
              <button
                type="button"
                onClick={() => setVideoExpanded(!videoExpanded)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 cursor-pointer"
                title={videoExpanded ? "Compact video" : "Expand video"}
              >
                {videoExpanded ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={closePlayer}
              className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 cursor-pointer"
              title="Close player"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Interactive Movements / Rehearsal Marks & Form Sections Strip */}
        {track.platform === "youtube" &&
          ytId &&
          (chapters.length >= 2 || timedLandmarks.length > 0) && (
            <div className="border-t border-stone-800/80 bg-[#11100e]/90">
              <div className="max-w-7xl mx-auto px-4 py-1.5 flex items-center gap-2 overflow-x-auto">
                {chapters.length >= 2 && timedLandmarks.length > 0 && (
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-900 border border-stone-800 shrink-0">
                    <button
                      type="button"
                      onClick={() => setStripMode("movements")}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                        stripMode === "movements"
                          ? "bg-[#d4af6a] text-[#11100e]"
                          : "text-stone-400 hover:text-white"
                      }`}
                    >
                      Movements
                    </button>
                    <button
                      type="button"
                      onClick={() => setStripMode("landmarks")}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                        stripMode === "landmarks"
                          ? "bg-[#d4af6a] text-[#11100e]"
                          : "text-stone-400 hover:text-white"
                      }`}
                    >
                      Letters &amp; Sections ({timedLandmarks.length})
                    </button>
                  </div>
                )}

                {stripMode === "movements" && chapters.length >= 2
                  ? chapters.map((ch) => {
                      const isAct =
                        activeChapter?.movementNumber === ch.movementNumber;
                      const ts = formatClock(ch.startSeconds);
                      return (
                        <button
                          key={`dock-ch-${ch.movementNumber}`}
                          type="button"
                          onClick={() => jumpToMovement(ch.movementNumber)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-medium whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                            isAct
                              ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                              : "bg-stone-900/70 border-stone-800 text-stone-300 hover:border-stone-600 hover:text-white"
                          }`}
                        >
                          <span className="font-serif font-bold text-[#d4af6a]">
                            {ch.label}
                          </span>
                          <span className="max-w-[130px] truncate">
                            {ch.title}
                          </span>
                          <span className="font-mono text-[10px] opacity-70">
                            {ch.isExact ? ts : `~${ts}`}
                          </span>
                        </button>
                      );
                    })
                  : timedLandmarks.map(({ lm, sec }) => {
                      const isAct = activeLandmark?.id === lm.id;
                      return (
                        <button
                          key={`dock-lm-${lm.id}`}
                          type="button"
                          onClick={() => jumpToLandmark(lm.id)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-medium whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                            isAct
                              ? "bg-[#d4af6a]/25 border-[#d4af6a] text-[#f8e7bf]"
                              : "bg-stone-900/70 border-stone-800 text-stone-300 hover:border-stone-600 hover:text-white"
                          }`}
                        >
                          {lm.rehearsal_mark && (
                            <span className="inline-flex items-center justify-center min-w-[1.2rem] h-4 px-1 rounded bg-[#d4af6a] text-[#11100e] font-serif font-bold text-[10px]">
                              {lm.rehearsal_mark}
                            </span>
                          )}
                          <span>{lm.label}</span>
                          <span className="font-mono text-[10px] opacity-70">
                            {formatClock(sec)}
                          </span>
                        </button>
                      );
                    })}
              </div>
            </div>
          )}
      </div>
    </div>
  );
}

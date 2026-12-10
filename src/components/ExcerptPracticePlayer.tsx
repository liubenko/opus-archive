"use client";

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Repeat,
  SkipBack,
  SkipForward,
  Gauge,
  ExternalLink,
  Music2,
} from "lucide-react";
import {
  extractYouTubeId,
  formatClockTime,
  toAppleMusicEmbedUrl,
  toSpotifyEmbedUrl,
  type StreamingPlatform,
} from "@/lib/streaming";
import type { ExcerptYoutubeClip } from "@/lib/excerpts";

interface YTPlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setPlaybackRate: (rate: number) => void;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementId: string | HTMLElement,
        options: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayer }) => void;
            onStateChange?: (e: { data: number; target: YTPlayer }) => void;
          };
        }
      ) => YTPlayer;
      PlayerState?: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeAPI(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const existing = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existing) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.async = true;
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
}

const SPEED_OPTIONS = [0.5, 0.75, 0.85, 1, 1.15, 1.25] as const;

export interface ExcerptPracticePlayerHandle {
  togglePlay: () => void;
}

interface ExcerptPracticePlayerProps {
  clip: ExcerptYoutubeClip & {
    apple_music_url?: string;
    spotify_url?: string;
  };
  autoPlayOnLoad?: boolean;
  onPlayingChange?: (playing: boolean) => void;
}

export const ExcerptPracticePlayer = forwardRef<
  ExcerptPracticePlayerHandle,
  ExcerptPracticePlayerProps
>(function ExcerptPracticePlayer(
  { clip, autoPlayOnLoad = false, onPlayingChange },
  ref
) {
  const hostId = useId().replace(/:/g, "");
  const playerRef = useRef<YTPlayer | null>(null);
  const pollRef = useRef<number | null>(null);

  const ytId = extractYouTubeId(clip.url);
  const appleEmbed = toAppleMusicEmbedUrl(clip.apple_music_url);
  const spotifyEmbed = toSpotifyEmbedUrl(clip.spotify_url);

  const availablePlatforms: StreamingPlatform[] = [
    ...(ytId ? (["youtube"] as const) : []),
    ...(appleEmbed ? (["apple"] as const) : []),
    ...(spotifyEmbed ? (["spotify"] as const) : []),
  ];

  const [platform, setPlatform] = useState<StreamingPlatform>(
    availablePlatforms[0] ?? "youtube"
  );

  // Sync platform when clip changes
  useEffect(() => {
    const next: StreamingPlatform = ytId
      ? "youtube"
      : appleEmbed
        ? "apple"
        : spotifyEmbed
          ? "spotify"
          : "youtube";
    setPlatform(next);
  }, [clip.url, ytId, appleEmbed, spotifyEmbed]);

  const defaultStart = clip.start_sec ?? 0;
  const defaultEnd = clip.end_sec ?? null;

  const [ready, setReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(defaultStart);
  const [duration, setDuration] = useState<number>(
    defaultEnd ? defaultEnd + 30 : 300
  );
  const [speed, setSpeed] = useState<number>(1);

  // A-B Loop state (defaults to the excerpt's exact start_sec -> end_sec!)
  const [loopEnabled, setLoopEnabled] = useState<boolean>(
    Boolean(defaultEnd && defaultEnd > defaultStart)
  );
  const [loopA, setLoopA] = useState<number>(defaultStart);
  const [loopB, setLoopB] = useState<number | null>(defaultEnd);

  // Notify parent when playing state changes
  const onPlayingChangeRef = useRef(onPlayingChange);
  useEffect(() => {
    onPlayingChangeRef.current = onPlayingChange;
  }, [onPlayingChange]);

  useEffect(() => {
    onPlayingChangeRef.current?.(isPlaying);
  }, [isPlaying]);

  // Reset loop boundaries when clip changes
  useEffect(() => {
    setLoopA(clip.start_sec ?? 0);
    setLoopB(clip.end_sec ?? null);
    setLoopEnabled(Boolean(clip.end_sec && clip.end_sec > (clip.start_sec ?? 0)));
    setCurrentTime(clip.start_sec ?? 0);
    setSpeed(1);
    setIsPlaying(false);
    setReady(false);
  }, [clip.url, clip.start_sec, clip.end_sec]);

  // Keep latest loop state in refs for smooth 120ms A-B polling
  const loopStateRef = useRef({ loopEnabled, loopA, loopB });
  useEffect(() => {
    loopStateRef.current = { loopEnabled, loopA, loopB };
  }, [loopEnabled, loopA, loopB]);

  // Mount YouTube IFrame Player API
  useEffect(() => {
    if (platform !== "youtube" || !ytId) return;
    let cancelled = false;

    async function init() {
      await loadYouTubeIframeAPI();
      if (cancelled || !window.YT?.Player) return;

      const el = document.getElementById(`yt-player-${hostId}`);
      if (!el) return;

      // Clear any previous instance
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }

      const player = new window.YT.Player(`yt-player-${hostId}`, {
        videoId: ytId!,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          start: Math.floor(defaultStart),
          autoplay: autoPlayOnLoad ? 1 : 0,
          playsinline: 1,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            setReady(true);
            const dur = e.target.getDuration?.() ?? 0;
            if (dur > 0) setDuration(dur);
            if (autoPlayOnLoad) {
              e.target.playVideo();
            }
          },
          onStateChange: (e) => {
            if (cancelled) return;
            const playing = e.data === 1 || e.data === 3;
            setIsPlaying(playing);
            // If video ends while loop enabled, jump back to A
            if (e.data === 0 && loopStateRef.current.loopEnabled) {
              e.target.seekTo(loopStateRef.current.loopA, true);
              e.target.playVideo();
            }
          },
        },
      });

      playerRef.current = player;

      // Poll currentTime for scrubber + seamless A-B looping
      pollRef.current = window.setInterval(() => {
        const p = playerRef.current;
        if (!p || typeof p.getCurrentTime !== "function") return;
        const t = p.getCurrentTime();
        if (Number.isFinite(t)) {
          setCurrentTime(t);
          const d = p.getDuration?.();
          if (d && d > 0) setDuration(d);

          const { loopEnabled: on, loopA: a, loopB: b } = loopStateRef.current;
          if (on && b !== null && b > a && p.getPlayerState?.() === 1) {
            if (t >= b - 0.15) {
              p.seekTo(a, true);
            }
          }
        }
      }, 140);
    }

    init();

    return () => {
      cancelled = true;
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
  }, [ytId, platform, hostId, defaultStart, autoPlayOnLoad]);

  const togglePlay = () => {
    const p = playerRef.current;
    if (!p) return;
    if (isPlaying) {
      p.pauseVideo();
    } else {
      if (loopB !== null && currentTime >= loopB - 0.2) {
        p.seekTo(loopA, true);
      }
      p.playVideo();
    }
  };

  useImperativeHandle(ref, () => ({
    togglePlay,
  }));

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, Math.min(duration || 3600, sec));
    playerRef.current?.seekTo(clamped, true);
    setCurrentTime(clamped);
  };

  const changeSpeed = (rate: number) => {
    setSpeed(rate);
    playerRef.current?.setPlaybackRate(rate);
  };

  // Determine window for the excerpt scrubber bar
  const windowStart = Math.max(0, Math.min(loopA, defaultStart));
  const windowEnd =
    loopB !== null && loopB > windowStart
      ? loopB
      : defaultEnd !== null && defaultEnd > windowStart
        ? defaultEnd
        : duration;
  const windowSpan = Math.max(1, windowEnd - windowStart);
  const progressPct = Math.max(
    0,
    Math.min(100, ((currentTime - windowStart) / windowSpan) * 100)
  );

  return (
    <div className="space-y-3">
      {/* Platform Switcher Tabs (shown when multiple platforms are attached to this clip) */}
      {availablePlatforms.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {ytId && (
            <button
              type="button"
              onClick={() => setPlatform("youtube")}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                platform === "youtube"
                  ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                  : "bg-[#faf8f4] dark:bg-[#141210] text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-800"
              }`}
            >
              YouTube (A–B Loop &amp; Speed)
            </button>
          )}
          {appleEmbed && (
            <button
              type="button"
              onClick={() => setPlatform("apple")}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                platform === "apple"
                  ? "bg-pink-600 text-white border-transparent"
                  : "bg-[#faf8f4] dark:bg-[#141210] text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-800"
              }`}
            >
              Apple Music
            </button>
          )}
          {spotifyEmbed && (
            <button
              type="button"
              onClick={() => setPlatform("spotify")}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                platform === "spotify"
                  ? "bg-emerald-600 text-white border-transparent"
                  : "bg-[#faf8f4] dark:bg-[#141210] text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-800"
              }`}
            >
              Spotify
            </button>
          )}
        </div>
      )}

      {/* Platform Embed Area */}
      {platform === "youtube" && ytId ? (
        <div className="rounded-2xl overflow-hidden border border-stone-200 dark:border-stone-800 bg-[#141210] shadow-sm">
          {/* Compliant visible YouTube IFrame host */}
          <div className="aspect-video w-full bg-black">
            <div id={`yt-player-${hostId}`} className="w-full h-full" />
          </div>

          {/* Custom Opus Archive Practice Transport Bar */}
          <div className="p-3.5 bg-[#1a1816] text-[#f3efe6] space-y-3 border-t border-stone-800">
            {/* Scrubber & Time Readout */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-stone-400">
                <span className="text-[#d4af6a] font-semibold">
                  {formatClockTime(currentTime)}
                </span>
                <span className="text-[10px] text-stone-400">
                  Excerpt Window: {formatClockTime(loopA)}
                  {loopB !== null ? ` – ${formatClockTime(loopB)}` : ""}
                </span>
                <span>{formatClockTime(windowEnd)}</span>
              </div>
              <div
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(
                    0,
                    Math.min(1, (e.clientX - rect.left) / rect.width)
                  );
                  seekTo(windowStart + ratio * windowSpan);
                }}
                className="relative h-2 rounded-full bg-stone-800 cursor-pointer overflow-hidden group"
                title="Click to jump within excerpt window"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-[#d4af6a] rounded-full transition-[width] duration-100"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Transport, A-B Loop & Speed Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Play / Jump / -5s / +5s */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!ready}
                  onClick={togglePlay}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#d4af6a] hover:bg-[#e3c385] text-[#11100e] text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5 fill-current" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Play Excerpt
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => seekTo(loopA)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-[11px] font-semibold text-stone-200 cursor-pointer"
                  title={`Jump back to start (${formatClockTime(loopA)})`}
                >
                  <RotateCcw className="w-3 h-3" />
                  Start
                </button>

                <button
                  type="button"
                  onClick={() => seekTo(currentTime - 5)}
                  className="p-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-300 cursor-pointer"
                  title="Back 5 seconds"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => seekTo(currentTime + 5)}
                  className="p-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-300 cursor-pointer"
                  title="Forward 5 seconds"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* A–B Loop Controls */}
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLoopEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                    loopEnabled
                      ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                      : "bg-stone-800 border-stone-700 text-stone-400 hover:text-stone-200"
                  }`}
                  title="Auto-loop between A and B timestamps"
                >
                  <Repeat className="w-3 h-3" />
                  Loop A–B
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const t = Math.floor(currentTime);
                    setLoopA(t);
                    if (loopB !== null && loopB <= t) setLoopB(t + 15);
                  }}
                  className="px-2 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-[10px] font-mono text-stone-200 cursor-pointer"
                  title="Set loop point A to current time"
                >
                  A: {formatClockTime(loopA)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const t = Math.max(loopA + 2, Math.floor(currentTime));
                    setLoopB(t);
                    setLoopEnabled(true);
                  }}
                  className="px-2 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-[10px] font-mono text-stone-200 cursor-pointer"
                  title="Set loop point B to current time"
                >
                  B: {loopB !== null ? formatClockTime(loopB) : "End"}
                </button>
              </div>

              {/* Practice Speed Control */}
              <div className="flex items-center gap-1">
                <Gauge className="w-3.5 h-3.5 text-stone-400 mr-0.5" />
                {SPEED_OPTIONS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => changeSpeed(rate)}
                    className={`px-1.5 py-1 rounded-md font-mono text-[10px] font-semibold cursor-pointer ${
                      speed === rate
                        ? "bg-[#d4af6a] text-[#11100e]"
                        : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                    }`}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : platform === "apple" && appleEmbed ? (
        <div className="rounded-2xl overflow-hidden border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#141210]">
          <iframe
            allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
            frameBorder="0"
            height={appleEmbed.isTrack ? 175 : 420}
            style={{ width: "100%", overflow: "hidden", background: "transparent" }}
            sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
            src={appleEmbed.embedUrl}
            title={`${clip.title} — Apple Music`}
          />
        </div>
      ) : platform === "spotify" && spotifyEmbed ? (
        <div className="rounded-2xl overflow-hidden border border-stone-200 dark:border-stone-800 bg-[#121212]">
          <iframe
            src={spotifyEmbed.embedUrl}
            width="100%"
            height={spotifyEmbed.isTrack ? 152 : 352}
            frameBorder="0"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
            title={`${clip.title} — Spotify`}
          />
        </div>
      ) : (
        <div className="p-8 rounded-2xl bg-stone-100 dark:bg-stone-900 flex flex-col items-center justify-center gap-2 text-xs text-stone-500">
          <Music2 className="w-6 h-6 text-stone-400" />
          <span>External streaming clip</span>
          <a
            href={clip.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#9a7432] dark:text-[#d4af6a] font-semibold hover:underline"
          >
            Open Clip <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}
    </div>
  );
});

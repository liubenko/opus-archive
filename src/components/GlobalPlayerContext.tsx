"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "@/lib/supabase";
import { extractYouTubeId, type StreamingPlatform } from "@/lib/streaming";
import type { WorkLandmark } from "@/types/database";

export interface GlobalPlayerMovement {
  id: number;
  movement_number: number;
  label: string | null;
  title: string;
  duration_seconds: number | null;
}

export interface GlobalPlayerTrack {
  id: string; // "work-default" or `rec-${id}`
  workId: number;
  workSlug: string;
  workTitle: string;
  composerName?: string | null;
  recordingId?: number;
  label: string;
  subtitle?: string | null;
  youtubeUrl?: string | null;
  appleMusicUrl?: string | null;
  spotifyUrl?: string | null;
  platform: StreamingPlatform;
  durationSeconds?: number | null;
  movements: GlobalPlayerMovement[];
  movementTimestamps: Record<string, number>;
  landmarks: WorkLandmark[];
  recordingLandmarkTimes: Record<number, number>; // landmark_id -> timestamp_seconds
}

export interface ResolvedChapter {
  movementId: number;
  movementNumber: number;
  label: string;
  title: string;
  startSeconds: number;
  isExact: boolean;
}

interface GlobalPlayerContextValue {
  track: GlobalPlayerTrack | null;
  isPlaying: boolean;
  currentTimeSeconds: number;
  durationSeconds: number;
  videoExpanded: boolean;
  setVideoExpanded: (v: boolean) => void;
  chapters: ResolvedChapter[];
  activeChapter: ResolvedChapter | null;
  activeLandmark: WorkLandmark | null;
  registerYouTubeIframe: (iframe: HTMLIFrameElement | null) => void;
  playTrack: (
    nextTrack: GlobalPlayerTrack,
    options?: { startSeconds?: number; autoPlay?: boolean }
  ) => void;
  togglePlay: () => void;
  /** Play or pause explicitly (YouTube); no-op for other platforms */
  setPlaying: (play: boolean) => void;
  seekTo: (seconds: number, autoPlay?: boolean) => void;
  nudge: (deltaSeconds: number) => void;
  switchPlatform: (platform: StreamingPlatform) => void;
  jumpToMovement: (movementNumber: number) => void;
  jumpToLandmark: (landmarkId: number) => void;
  stampLandmarkTime: (
    landmarkId: number,
    seconds?: number
  ) => Promise<boolean>;
  addQuickLandmark: (input: {
    movementId: number | null;
    landmarkType: "rehearsal" | "section" | "cadenza" | "theme" | "coda";
    rehearsalMark?: string | null;
    label: string;
    measureNumber?: number | null;
    timestampSeconds?: number | null;
  }) => Promise<WorkLandmark | null>;
  syncTrackLandmarks: (
    workId: number,
    landmarks: WorkLandmark[],
    recordingLandmarkTimes?: Record<number, number>
  ) => void;
  closePlayer: () => void;
  /**
   * Playback position with sub-second precision: the last time YouTube reported,
   * advanced by the wall clock while playing. For playheads that move within a second.
   */
  getPlaybackTime: () => number;
  /** YouTube playback speed (1 = normal). Used for slowed-down bar tapping. */
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;
  initialStartSeconds: number;
  initialAutoPlay: boolean;
  /**
   * Inline video slots on the current page, keyed by YouTube video id. When the
   * playing video has a visible slot, the dock's single iframe docks into it
   * instead of floating as a picture-in-picture (the iframe is never re-mounted).
   */
  videoAnchors: Record<string, HTMLElement>;
  registerVideoAnchor: (youtubeId: string, el: HTMLElement | null) => void;
  /**
   * A floating slot inside an open full-screen viewer (the score viewer). While
   * set, the YouTube frame sits over it, above the viewer, instead of the corner.
   */
  viewerVideoSlot: HTMLElement | null;
  setViewerVideoSlot: (el: HTMLElement | null) => void;
  /**
   * A work page's recording list can start one of its recordings by id (with
   * the full track details it holds). The score viewer uses this to start the
   * recording that has bar timings when a bar is clicked.
   */
  registerRecordingLauncher: (
    workId: number,
    launch: RecordingLauncher | null
  ) => void;
  /** `autoPlay: false` loads it and waits at `startSeconds` */
  launchRecording: (workId: number, recordingId: number, startSeconds?: number, autoPlay?: boolean) => boolean;
  /** Shrinks the dock to one slim row (while the score viewer is open). */
  dockCompact: boolean;
  setDockCompact: (compact: boolean) => void;
}

type RecordingLauncher = (recordingId: number, startSeconds?: number, autoPlay?: boolean) => boolean;

const GlobalPlayerContext = createContext<GlobalPlayerContextValue | null>(null);

const PLAYER_STORAGE_KEY = "opus_global_player_state_v1";
const PLAYER_STATE_MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours

interface PersistedPlayerState {
  track: GlobalPlayerTrack;
  currentTimeSeconds: number;
  reportedDuration: number;
  wasPlaying: boolean;
  videoExpanded: boolean;
  savedAt: number;
}

export function GlobalPlayerProvider({ children }: { children: ReactNode }) {
  const [track, setTrack] = useState<GlobalPlayerTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSeconds, setCurrentTimeSeconds] = useState(0);
  const [reportedDuration, setReportedDuration] = useState(0);
  const [videoExpanded, setVideoExpanded] = useState(false);
  const [videoAnchors, setVideoAnchors] = useState<Record<string, HTMLElement>>({});
  const [viewerVideoSlot, setViewerVideoSlot] = useState<HTMLElement | null>(null);
  const [dockCompact, setDockCompact] = useState(false);
  const launchersRef = useRef(new Map<number, RecordingLauncher>());
  const registerRecordingLauncher = useCallback(
    (workId: number, launch: RecordingLauncher | null) => {
      if (launch) launchersRef.current.set(workId, launch);
      else launchersRef.current.delete(workId);
    },
    []
  );
  const launchRecording = useCallback(
    (workId: number, recordingId: number, startSeconds?: number, autoPlay?: boolean) =>
      launchersRef.current.get(workId)?.(recordingId, startSeconds, autoPlay) ?? false,
    []
  );
  const registerVideoAnchor = useCallback((youtubeId: string, el: HTMLElement | null) => {
    setVideoAnchors((prev) => {
      if (el) {
        if (prev[youtubeId] === el) return prev;
        return { ...prev, [youtubeId]: el };
      }
      if (!(youtubeId in prev)) return prev;
      const next = { ...prev };
      delete next[youtubeId];
      return next;
    });
  }, []);
  const [initialStartSeconds, setInitialStartSeconds] = useState(0);
  const [initialAutoPlay, setInitialAutoPlay] = useState(true);

  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const currentTimeRef = useRef<number>(0);
  const currentTimeStampRef = useRef<number>(0);
  const playbackRateRef = useRef<number>(1);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const trackRef = useRef<GlobalPlayerTrack | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const reportedDurationRef = useRef<number>(0);
  const videoExpandedRef = useRef<boolean>(false);
  const hydratedRef = useRef<boolean>(false);

  useEffect(() => {
    trackRef.current = track;
  }, [track]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    reportedDurationRef.current = reportedDuration;
  }, [reportedDuration]);

  useEffect(() => {
    videoExpandedRef.current = videoExpanded;
  }, [videoExpanded]);

  // Rehydrate player state after page refresh (client-only to avoid SSR mismatch)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PLAYER_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<PersistedPlayerState>;
        if (
          saved &&
          saved.track &&
          typeof saved.track.workId === "number" &&
          typeof saved.savedAt === "number" &&
          Date.now() - saved.savedAt < PLAYER_STATE_MAX_AGE_MS
        ) {
          const resumeSec = Math.max(0, Math.floor(saved.currentTimeSeconds ?? 0));
          const resumePlay = Boolean(saved.wasPlaying);
          trackRef.current = saved.track;
          currentTimeRef.current = resumeSec;
          isPlayingRef.current = resumePlay;
          setTrack(saved.track);
          setReportedDuration(saved.reportedDuration ?? saved.track.durationSeconds ?? 0);
          setVideoExpanded(Boolean(saved.videoExpanded));
          setInitialStartSeconds(resumeSec);
          setInitialAutoPlay(resumePlay);
          setCurrentTimeSeconds(resumeSec);
          setIsPlaying(resumePlay);
        }
      }
    } catch {
      // ignore corrupted storage
    } finally {
      hydratedRef.current = true;
    }
  }, []);

  const persistNow = useCallback(() => {
    if (!hydratedRef.current) return;
    try {
      const curTrack = trackRef.current;
      if (!curTrack) {
        window.localStorage.removeItem(PLAYER_STORAGE_KEY);
        return;
      }
      const payload: PersistedPlayerState = {
        track: curTrack,
        currentTimeSeconds: Math.max(0, Math.floor(currentTimeRef.current)),
        reportedDuration: reportedDurationRef.current,
        wasPlaying: isPlayingRef.current,
        videoExpanded: videoExpandedRef.current,
        savedAt: Date.now(),
      };
      window.localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota/private-mode errors
    }
  }, []);

  useEffect(() => {
    persistNow();
  }, [track, isPlaying, currentTimeSeconds, reportedDuration, videoExpanded, persistNow]);

  useEffect(() => {
    window.addEventListener("pagehide", persistNow);
    window.addEventListener("beforeunload", persistNow);
    return () => {
      window.removeEventListener("pagehide", persistNow);
      window.removeEventListener("beforeunload", persistNow);
    };
  }, [persistNow]);

  const registerYouTubeIframe = useCallback(
    (iframe: HTMLIFrameElement | null) => {
      ytIframeRef.current = iframe;
    },
    []
  );

  const sendYtCommand = useCallback(
    (func: "playVideo" | "pauseVideo" | "seekTo" | "setPlaybackRate", args: unknown[] = []) => {
      const win = ytIframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(
        JSON.stringify({ event: "command", func, args }),
        "*"
      );
    },
    []
  );

  // Listen to YouTube postMessage stream for real-time currentTime, duration, and playerState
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
        if (data && data.event === "infoDelivery" && data.info) {
          if (typeof data.info.playerState === "number") {
            const st = data.info.playerState;
            if (st === 1 || st === 3) setIsPlaying(true);
            else if (st === 2 || st === 0 || st === -1) setIsPlaying(false);
          }
          if (typeof data.info.playbackRate === "number" && data.info.playbackRate > 0) {
            playbackRateRef.current = data.info.playbackRate;
            setPlaybackRateState(data.info.playbackRate);
          }
          if (typeof data.info.currentTime === "number") {
            currentTimeRef.current = data.info.currentTime;
            currentTimeStampRef.current = performance.now();
            setCurrentTimeSeconds(Math.floor(data.info.currentTime));
          }
          if (
            typeof data.info.duration === "number" &&
            data.info.duration > 0
          ) {
            setReportedDuration(Math.floor(data.info.duration));
          }
        }
      } catch {
        // ignore non-JSON messages
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const chapters = useMemo<ResolvedChapter[]>(() => {
    if (!track) return [];
    let running = 0;
    return track.movements.map((m) => {
      const key = String(m.movement_number);
      const hasExact = typeof track.movementTimestamps[key] === "number";
      const startSeconds = hasExact ? track.movementTimestamps[key] : running;
      running += m.duration_seconds ?? 0;
      const cleanLabel = m.label || `${m.movement_number}.`;
      const cleanTitle = m.title
        .trim()
        .replace(
          new RegExp(
            `^${cleanLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`,
            "i"
          ),
          ""
        );
      return {
        movementId: m.id,
        movementNumber: m.movement_number,
        label: cleanLabel,
        title: cleanTitle,
        startSeconds,
        isExact: hasExact,
      };
    });
  }, [track]);

  const activeChapter = useMemo<ResolvedChapter | null>(() => {
    if (chapters.length === 0) return null;
    let current = chapters[0];
    for (const ch of chapters) {
      if (currentTimeSeconds + 1 >= ch.startSeconds) {
        current = ch;
      }
    }
    return current;
  }, [chapters, currentTimeSeconds]);

  const activeLandmark = useMemo<WorkLandmark | null>(() => {
    if (!track || track.landmarks.length === 0) return null;
    const timed = track.landmarks
      .map((lm) => ({
        lm,
        sec: track.recordingLandmarkTimes[lm.id],
      }))
      .filter(
        (x): x is { lm: WorkLandmark; sec: number } => typeof x.sec === "number"
      )
      .sort((a, b) => a.sec - b.sec);
    if (timed.length === 0) return null;
    let active: WorkLandmark | null = null;
    for (const item of timed) {
      if (currentTimeSeconds + 1 >= item.sec) {
        active = item.lm;
      }
    }
    return active;
  }, [track, currentTimeSeconds]);

  const durationSeconds = useMemo(() => {
    if (reportedDuration > 0) return reportedDuration;
    if (track?.durationSeconds && track.durationSeconds > 0) {
      return track.durationSeconds;
    }
    const movSum = (track?.movements ?? []).reduce(
      (s, m) => s + (m.duration_seconds ?? 0),
      0
    );
    return movSum;
  }, [reportedDuration, track]);

  const seekTo = useCallback(
    (seconds: number, autoPlay = true) => {
      // Keep fractions: bar-accurate seeking needs better than whole seconds
      const target = Math.max(0, Math.round(seconds * 1000) / 1000);
      currentTimeRef.current = target;
      currentTimeStampRef.current = performance.now();
      setCurrentTimeSeconds(Math.floor(target));
      sendYtCommand("seekTo", [target, true]);
      if (autoPlay) {
        sendYtCommand("playVideo");
        setIsPlaying(true);
      }
    },
    [sendYtCommand]
  );

  const playTrack = useCallback(
    (
      nextTrack: GlobalPlayerTrack,
      options?: { startSeconds?: number; autoPlay?: boolean }
    ) => {
      const startSec = Math.max(0, Math.floor(options?.startSeconds ?? 0));
      const auto = options?.autoPlay ?? true;
      const cur = trackRef.current;

      const sameYt =
        cur &&
        cur.id === nextTrack.id &&
        cur.workId === nextTrack.workId &&
        cur.platform === "youtube" &&
        nextTrack.platform === "youtube" &&
        extractYouTubeId(cur.youtubeUrl) ===
          extractYouTubeId(nextTrack.youtubeUrl);

      if (sameYt) {
        setTrack(nextTrack);
        if (options?.startSeconds !== undefined) {
          seekTo(startSec, auto);
        } else if (auto) {
          sendYtCommand("playVideo");
          setIsPlaying(true);
        }
        return;
      }

      setReportedDuration(nextTrack.durationSeconds ?? 0);
      setInitialStartSeconds(startSec);
      setInitialAutoPlay(auto);
      currentTimeRef.current = startSec;
      currentTimeStampRef.current = performance.now();
      setCurrentTimeSeconds(startSec);
      setTrack(nextTrack);
      setIsPlaying(nextTrack.platform === "youtube" && auto);
    },
    [seekTo, sendYtCommand]
  );

  const togglePlay = useCallback(() => {
    const cur = trackRef.current;
    if (!cur) return;
    if (cur.platform === "youtube") {
      if (isPlaying) {
        sendYtCommand("pauseVideo");
        setIsPlaying(false);
      } else {
        sendYtCommand("playVideo");
        setIsPlaying(true);
      }
    } else {
      setTrack(null);
      setIsPlaying(false);
    }
  }, [isPlaying, sendYtCommand]);

  const setPlaying = useCallback(
    (play: boolean) => {
      const cur = trackRef.current;
      if (!cur || cur.platform !== "youtube") return;
      sendYtCommand(play ? "playVideo" : "pauseVideo");
      setIsPlaying(play);
    },
    [sendYtCommand]
  );

  const nudge = useCallback(
    (deltaSeconds: number) => {
      seekTo(currentTimeRef.current + deltaSeconds, true);
    },
    [seekTo]
  );

  const switchPlatform = useCallback((platform: StreamingPlatform) => {
    setTrack((prev) => (prev ? { ...prev, platform } : null));
    setIsPlaying(platform === "youtube");
  }, []);

  const jumpToMovement = useCallback(
    (movementNumber: number) => {
      const ch = chapters.find((c) => c.movementNumber === movementNumber);
      if (!ch) return;
      seekTo(ch.startSeconds, true);
    },
    [chapters, seekTo]
  );

  const jumpToLandmark = useCallback(
    (landmarkId: number) => {
      const cur = trackRef.current;
      if (!cur) return;
      const sec = cur.recordingLandmarkTimes[landmarkId];
      if (typeof sec === "number") {
        seekTo(sec, true);
      }
    },
    [seekTo]
  );

  const stampLandmarkTime = useCallback(
    async (landmarkId: number, seconds?: number): Promise<boolean> => {
      const cur = trackRef.current;
      if (!cur?.recordingId) return false;
      const targetSec = Math.max(
        0,
        Math.floor(seconds ?? currentTimeRef.current)
      );
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) return false;

      const { error } = await supabase.from("recording_landmark_times").upsert(
        {
          recording_id: cur.recordingId,
          landmark_id: landmarkId,
          timestamp_seconds: targetSec,
          updated_by: session.user.id,
        },
        { onConflict: "recording_id,landmark_id" }
      );
      if (error) return false;

      setTrack((prev) =>
        prev
          ? {
              ...prev,
              recordingLandmarkTimes: {
                ...prev.recordingLandmarkTimes,
                [landmarkId]: targetSec,
              },
            }
          : null
      );
      return true;
    },
    []
  );

  const addQuickLandmark = useCallback(
    async (input: {
      movementId: number | null;
      landmarkType: "rehearsal" | "section" | "cadenza" | "theme" | "coda";
      rehearsalMark?: string | null;
      label: string;
      measureNumber?: number | null;
      timestampSeconds?: number | null;
    }): Promise<WorkLandmark | null> => {
      const cur = trackRef.current;
      if (!cur) return null;
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) return null;

      const { data: inserted, error } = await supabase
        .from("work_landmarks")
        .insert({
          work_id: cur.workId,
          movement_id: input.movementId,
          landmark_type: input.landmarkType,
          rehearsal_mark: input.rehearsalMark?.trim() || null,
          label: input.label.trim(),
          measure_number: input.measureNumber ?? null,
          sort_order: cur.landmarks.length + 1,
          created_by: session.user.id,
        })
        .select("*")
        .single();

      if (error || !inserted) return null;
      const lm = inserted as WorkLandmark;

      let stampedSec: number | undefined;
      if (
        cur.recordingId &&
        typeof input.timestampSeconds === "number" &&
        input.timestampSeconds >= 0
      ) {
        stampedSec = Math.floor(input.timestampSeconds);
        await supabase.from("recording_landmark_times").upsert(
          {
            recording_id: cur.recordingId,
            landmark_id: lm.id,
            timestamp_seconds: stampedSec,
            updated_by: session.user.id,
          },
          { onConflict: "recording_id,landmark_id" }
        );
      }

      setTrack((prev) =>
        prev
          ? {
              ...prev,
              landmarks: [...prev.landmarks, lm],
              recordingLandmarkTimes:
                stampedSec !== undefined
                  ? { ...prev.recordingLandmarkTimes, [lm.id]: stampedSec }
                  : prev.recordingLandmarkTimes,
            }
          : null
      );
      return lm;
    },
    []
  );

  const syncTrackLandmarks = useCallback(
    (
      workId: number,
      landmarks: WorkLandmark[],
      recordingLandmarkTimes?: Record<number, number>
    ) => {
      setTrack((prev) => {
        if (!prev || prev.workId !== workId) return prev;
        return {
          ...prev,
          landmarks,
          recordingLandmarkTimes:
            recordingLandmarkTimes ?? prev.recordingLandmarkTimes,
        };
      });
    },
    []
  );

  const closePlayer = useCallback(() => {
    trackRef.current = null;
    isPlayingRef.current = false;
    currentTimeRef.current = 0;
    setTrack(null);
    setIsPlaying(false);
    setCurrentTimeSeconds(0);
    try {
      window.localStorage.removeItem(PLAYER_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const getPlaybackTime = useCallback(() => {
    const base = currentTimeRef.current;
    if (!isPlayingRef.current || !currentTimeStampRef.current) return base;
    const elapsed =
      ((performance.now() - currentTimeStampRef.current) / 1000) * playbackRateRef.current;
    // YouTube reports several times a second; never run far ahead of it
    return base + Math.min(Math.max(0, elapsed), 1.5);
  }, []);

  const setPlaybackRate = useCallback(
    (rate: number) => {
      // Re-base the clock so extrapolation switches speed cleanly
      const now = getPlaybackTime();
      currentTimeRef.current = now;
      currentTimeStampRef.current = performance.now();
      playbackRateRef.current = rate;
      setPlaybackRateState(rate);
      sendYtCommand("setPlaybackRate", [rate]);
    },
    [getPlaybackTime, sendYtCommand]
  );

  return (
    <GlobalPlayerContext.Provider
      value={{
        videoAnchors,
        registerVideoAnchor,
        viewerVideoSlot,
        setViewerVideoSlot,
        dockCompact,
        setDockCompact,
        registerRecordingLauncher,
        launchRecording,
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
        playTrack,
        togglePlay,
        setPlaying,
        seekTo,
        nudge,
        switchPlatform,
        jumpToMovement,
        jumpToLandmark,
        stampLandmarkTime,
        addQuickLandmark,
        syncTrackLandmarks,
        closePlayer,
        getPlaybackTime,
        playbackRate,
        setPlaybackRate,
        initialStartSeconds,
        initialAutoPlay,
      }}
    >
      {children}
    </GlobalPlayerContext.Provider>
  );
}

export function useGlobalPlayer() {
  const ctx = useContext(GlobalPlayerContext);
  if (!ctx) {
    throw new Error("useGlobalPlayer must be used within GlobalPlayerProvider");
  }
  return ctx;
}

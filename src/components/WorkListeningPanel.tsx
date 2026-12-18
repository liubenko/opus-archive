"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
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
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { WorkLandmark, WorkRecording } from "@/types/database";
import {
  extractYouTubeId,
  toAppleMusicEmbedUrl,
  toSpotifyEmbedUrl,
  type StreamingPlatform,
} from "@/lib/streaming";
import { InlineVideoStage } from "@/components/InlineVideoStage";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";
import {
  RecordingFormEditor,
  type LinkedPerformerSummary,
  type LinkedRecordingCredit,
  type MovementTimestampTarget,
  type RecordingEditorPayload,
} from "@/components/RecordingFormEditor";

export interface WorkRecordingPerformerJoin {
  id: number;
  billing_role: string;
  display_order: number;
  performers: LinkedPerformerSummary | null;
}

export type WorkRecordingWithPerformers = WorkRecording & {
  work_recording_performers?: WorkRecordingPerformerJoin[];
};

interface WorkListeningPanelProps {
  workId: number;
  workSlug?: string;
  title: string;
  composerName?: string | null;
  catalogDisplay?: string | null;
  youtubeUrl?: string | null;
  spotifyUrl?: string | null;
  appleMusicUrl?: string | null;
  recordingNotes?: string | null;
  movements?: MovementTimestampTarget[];
  initialRecordings?: WorkRecordingWithPerformers[];
  initialLandmarks?: WorkLandmark[];
  recordingLandmarkTimesByRecId?: Record<number, Record<number, number>>;
}

interface ActivePlayerTarget {
  id: string; // "work-default" or `rec-${id}`
  recordingId?: number;
  label: string;
  subtitle?: string | null;
  youtubeUrl?: string | null;
  appleMusicUrl?: string | null;
  spotifyUrl?: string | null;
  platform: StreamingPlatform;
  autoPlay?: boolean;
  startSeconds?: number;
  movementHint?: string | null;
  movementNumber?: number;
  movementLabelTitle?: string;
  isExactTimestamp?: boolean;
}

export interface OpusListenMovementDetail {
  workId: number;
  movementNumber: number;
  label: string;
  title: string;
  startSeconds: number;
}

function parseMovementTimestamps(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      out[k] = Math.floor(v);
    }
  }
  return out;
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
  workSlug,
  title,
  composerName,
  catalogDisplay,
  youtubeUrl,
  spotifyUrl,
  appleMusicUrl,
  recordingNotes,
  movements = [],
  initialRecordings = [],
  initialLandmarks = [],
  recordingLandmarkTimesByRecId = {},
}: WorkListeningPanelProps) {
  const router = useRouter();
  const globalPlayer = useGlobalPlayer();
  const [userId, setUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [voteCount, setVoteCount] = useState(0);
  const [liked, setLiked] = useState(false);

  const [recordings, setRecordings] =
    useState<WorkRecordingWithPerformers[]>(initialRecordings);
  const [activePlayer, setActivePlayer] = useState<ActivePlayerTarget | null>(
    null
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [liveYtSeconds, setLiveYtSeconds] = useState<number>(0);
  const [pinningTs, setPinningTs] = useState(false);
  const [pinnedFeedback, setPinnedFeedback] = useState<string | null>(null);
  const [syncingChaptersId, setSyncingChaptersId] = useState<number | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const ytCurrentTimeRef = useRef<number>(0);
  const sectionRef = useRef<HTMLElement | null>(null);
  const activePlayerRef = useRef<ActivePlayerTarget | null>(null);
  const recordingsRef =
    useRef<WorkRecordingWithPerformers[]>(initialRecordings);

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

  const nudgeYtPlayback = (deltaSec: number) => {
    const base = ytCurrentTimeRef.current || activePlayerRef.current?.startSeconds || 0;
    const nextSec = Math.max(0, Math.round(base + deltaSec));
    ytCurrentTimeRef.current = nextSec;
    setLiveYtSeconds(nextSec);
    sendYtCommand("seekTo", [nextSec, true]);
    sendYtCommand("playVideo");
    setIsPlaying(true);
  };

  const handlePinCurrentTimestamp = async () => {
    const cur = activePlayerRef.current;
    if (!isAdmin || !cur?.recordingId || !cur.movementNumber) return;
    const rec = recordingsRef.current.find((r) => r.id === cur.recordingId);
    if (!rec) return;
    const pinnedSec = Math.max(
      0,
      Math.round(ytCurrentTimeRef.current || cur.startSeconds || 0)
    );
    setPinningTs(true);
    try {
      const existing = parseMovementTimestamps(rec.movement_timestamps);
      const updatedMap = { ...existing, [String(cur.movementNumber)]: pinnedSec };
      const { error } = await supabase
        .from("work_recordings")
        .update({ movement_timestamps: updatedMap })
        .eq("id", rec.id);
      if (!error) {
        setRecordings((prev) =>
          prev.map((r) =>
            r.id === rec.id ? { ...r, movement_timestamps: updatedMap } : r
          )
        );
        const ts = formatRecordingDuration(pinnedSec) || "0:00";
        setActivePlayer((prev) =>
          prev
            ? {
                ...prev,
                isExactTimestamp: true,
                movementHint: prev.movementLabelTitle
                  ? `${prev.movementLabelTitle} · ${ts}`
                  : prev.movementHint,
              }
            : prev
        );
        setPinnedFeedback(`Saved ${ts}`);
        setTimeout(() => setPinnedFeedback(null), 2400);
      }
    } finally {
      setPinningTs(false);
    }
  };

  const handleSyncRecordingChapters = async (rec: WorkRecording) => {
    if (!rec.youtube_url) return;
    setSyncingChaptersId(rec.id);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch("/api/v1/recordings/chapters", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : {}),
        },
        body: JSON.stringify({
          youtubeUrl: rec.youtube_url,
          recordingId: rec.id,
        }),
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        movement_timestamps?: Record<string, number>;
      };
      if (
        json.movement_timestamps &&
        Object.keys(json.movement_timestamps).length >= 2
      ) {
        setRecordings((prev) =>
          prev.map((r) =>
            r.id === rec.id
              ? { ...r, movement_timestamps: json.movement_timestamps! }
              : r
          )
        );
      }
    } finally {
      setSyncingChaptersId(null);
    }
  };

  // Listen for direct movement jump events dispatched by WorkMovementsSection -> play in persistent SitePlayerDock!
  useEffect(() => {
    function onListenMovement(e: Event) {
      const detail = (e as CustomEvent<OpusListenMovementDetail>).detail;
      if (!detail || detail.workId !== workId) return;

      const estimatedSec = Math.max(0, Math.round(detail.startSeconds || 0));
      const movKey = String(detail.movementNumber);

      // If this work is already loaded in the persistent SitePlayerDock on YouTube, seek right there without jumping scroll!
      if (
        globalPlayer.track &&
        globalPlayer.track.workId === workId &&
        globalPlayer.track.platform === "youtube" &&
        extractYouTubeId(globalPlayer.track.youtubeUrl)
      ) {
        const tsMap = globalPlayer.track.movementTimestamps;
        const jumpSec =
          typeof tsMap[movKey] === "number" ? tsMap[movKey] : estimatedSec;
        globalPlayer.seekTo(jumpSec, true);
        return;
      }

      // Prefer a YouTube recording that already has exact chapter timestamps for this movement
      const ytRec =
        recordingsRef.current.find((r) => {
          if (!extractYouTubeId(r.youtube_url)) return false;
          const map = parseMovementTimestamps(r.movement_timestamps);
          return typeof map[movKey] === "number";
        }) ??
        recordingsRef.current.find((r) => Boolean(extractYouTubeId(r.youtube_url)));

      if (ytRec) {
        const tsMap = parseMovementTimestamps(ytRec.movement_timestamps);
        const jumpSec =
          typeof tsMap[movKey] === "number" ? tsMap[movKey] : estimatedSec;
        globalPlayer.playTrack(
          {
            id: `rec-${ytRec.id}`,
            workId,
            workSlug: workSlug || String(workId),
            workTitle: title,
            composerName,
            recordingId: ytRec.id,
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
            durationSeconds: ytRec.duration_seconds,
            movements,
            movementTimestamps: tsMap,
            landmarks: initialLandmarks,
            recordingLandmarkTimes:
              recordingLandmarkTimesByRecId[ytRec.id] ?? {},
          },
          { startSeconds: jumpSec, autoPlay: true }
        );
        return;
      }

      if (extractYouTubeId(youtubeUrl)) {
        globalPlayer.playTrack(
          {
            id: "work-default",
            workId,
            workSlug: workSlug || String(workId),
            workTitle: title,
            composerName,
            label: `${title} — Curated Reference`,
            subtitle: recordingNotes || composerName || undefined,
            youtubeUrl,
            appleMusicUrl,
            spotifyUrl,
            platform: "youtube",
            movements,
            movementTimestamps: {},
            landmarks: initialLandmarks,
            recordingLandmarkTimes: {},
          },
          { startSeconds: estimatedSec, autoPlay: true }
        );
      }
    }

    window.addEventListener("opus:listen-movement", onListenMovement);
    return () =>
      window.removeEventListener("opus:listen-movement", onListenMovement);
  }, [
    workId,
    workSlug,
    youtubeUrl,
    appleMusicUrl,
    spotifyUrl,
    title,
    recordingNotes,
    composerName,
    movements,
    initialLandmarks,
    recordingLandmarkTimesByRecId,
    globalPlayer,
  ]);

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
        if (data && data.event === "infoDelivery" && data.info) {
          if (typeof data.info.playerState === "number") {
            const st = data.info.playerState;
            if (st === 1 || st === 3) setIsPlaying(true);
            else if (st === 2 || st === 0 || st === -1) setIsPlaying(false);
          }
          if (typeof data.info.currentTime === "number") {
            ytCurrentTimeRef.current = data.info.currentTime;
            setLiveYtSeconds(Math.floor(data.info.currentTime));
          }
        }
      } catch {
        // Ignore non-JSON postMessage payloads
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const [addingRec, setAddingRec] = useState(false);
  const [editingRecId, setEditingRecId] = useState<number | null>(null);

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

  async function syncRecordingPerformers(
    recordingId: number,
    credits: LinkedRecordingCredit[]
  ): Promise<WorkRecordingPerformerJoin[]> {
    await supabase
      .from("work_recording_performers")
      .delete()
      .eq("recording_id", recordingId);

    if (credits.length === 0) return [];
    const rows = credits.map((c, idx) => ({
      recording_id: recordingId,
      performer_id: c.performer.id,
      billing_role: c.billing_role,
      display_order:
        c.billing_role === "soloist"
          ? 1 + idx
          : c.billing_role === "conductor"
            ? 20 + idx
            : 40 + idx,
    }));
    const { data } = await supabase
      .from("work_recording_performers")
      .insert(rows)
      .select(
        "id, billing_role, display_order, performers(id, slug, name, performer_type, instrument_or_role, avatar_url)"
      );
    return (data ?? []) as unknown as WorkRecordingPerformerJoin[];
  }

  async function handleCreateRecording(
    payload: RecordingEditorPayload
  ): Promise<string | null> {
    const { data, error } = await supabase
      .from("work_recordings")
      .insert({
        work_id: workId,
        performers_text: payload.performers_text,
        conductor: payload.conductor,
        orchestra_or_ensemble: payload.orchestra_or_ensemble,
        recording_year: payload.recording_year,
        label: payload.label,
        duration_seconds: payload.duration_seconds,
        is_reference: payload.is_reference,
        youtube_url: payload.youtube_url,
        spotify_url: payload.spotify_url,
        apple_music_url: payload.apple_music_url,
        notes: payload.notes,
        movement_timestamps: payload.movement_timestamps,
      })
      .select("*")
      .single();

    if (error || !data) {
      return error?.message || "Could not save recording.";
    }

    const joins = await syncRecordingPerformers(data.id, payload.linkedCredits);
    const enriched: WorkRecordingWithPerformers = {
      ...(data as WorkRecording),
      work_recording_performers: joins,
    };
    setRecordings((prev) => [enriched, ...prev]);
    setAddingRec(false);
    router.refresh();
    return null;
  }

  async function handleUpdateRecording(
    recId: number,
    payload: RecordingEditorPayload
  ): Promise<string | null> {
    const { data, error } = await supabase
      .from("work_recordings")
      .update({
        performers_text: payload.performers_text,
        conductor: payload.conductor,
        orchestra_or_ensemble: payload.orchestra_or_ensemble,
        recording_year: payload.recording_year,
        label: payload.label,
        duration_seconds: payload.duration_seconds,
        is_reference: payload.is_reference,
        youtube_url: payload.youtube_url,
        spotify_url: payload.spotify_url,
        apple_music_url: payload.apple_music_url,
        notes: payload.notes,
        movement_timestamps: payload.movement_timestamps,
      })
      .eq("id", recId)
      .select("*")
      .single();

    if (error || !data) {
      return error?.message || "Could not update recording.";
    }

    const joins = await syncRecordingPerformers(recId, payload.linkedCredits);
    const updated: WorkRecordingWithPerformers = {
      ...(data as WorkRecording),
      work_recording_performers: joins,
    };
    setRecordings((prev) => prev.map((r) => (r.id === recId ? updated : r)));
    setEditingRecId(null);
    router.refresh();
    return null;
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
    options?: { toggleIfActive?: boolean; startSeconds?: number; autoPlay?: boolean }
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

    // If this exact recording is already playing in the SitePlayerDock, toggle Play/Pause!
    if (
      options?.toggleIfActive &&
      globalPlayer.track?.id === targetId &&
      globalPlayer.track?.workId === workId &&
      (!preferredPlatform || globalPlayer.track.platform === preferredPlatform)
    ) {
      globalPlayer.togglePlay();
      return;
    }

    const tsMap = parseMovementTimestamps(rec.movement_timestamps);
    globalPlayer.playTrack(
      {
        id: targetId,
        workId,
        workSlug: workSlug || String(workId),
        workTitle: title,
        composerName,
        recordingId: rec.id,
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
        durationSeconds: rec.duration_seconds,
        movements,
        movementTimestamps: tsMap,
        landmarks: initialLandmarks,
        recordingLandmarkTimes: recordingLandmarkTimesByRecId[rec.id] ?? {},
      },
      { startSeconds: Math.max(0, Math.floor(options?.startSeconds ?? 0)), autoPlay: options?.autoPlay ?? true }
    );
  };

  // Let the score viewer start one of these recordings (click a bar to play)
  const launchRef = useRef<(recordingId: number, startSeconds?: number, autoPlay?: boolean) => boolean>(() => false);
  launchRef.current = (recordingId, startSeconds, autoPlay) => {
    const rec = recordings.find((r) => r.id === recordingId);
    if (!rec) return false;
    openRecordingInPlayer(rec, rec.youtube_url ? "youtube" : undefined, { startSeconds, autoPlay });
    return true;
  };
  const { registerRecordingLauncher } = globalPlayer;
  useEffect(() => {
    registerRecordingLauncher(workId, (id, start, auto) => launchRef.current(id, start, auto));
    return () => registerRecordingLauncher(workId, null);
  }, [workId, registerRecordingLauncher]);

  const openWorkDefaultInPlayer = (preferredPlatform?: StreamingPlatform) => {
    const plat = preferredPlatform ?? workDefaultPlatform;
    if (!plat) return;
    globalPlayer.playTrack(
      {
        id: "work-default",
        workId,
        workSlug: workSlug || String(workId),
        workTitle: title,
        composerName,
        label: `${title} — Curated Reference`,
        subtitle: recordingNotes || composerName || undefined,
        youtubeUrl,
        appleMusicUrl,
        spotifyUrl,
        platform: plat,
        movements,
        movementTimestamps: {},
        landmarks: initialLandmarks,
        recordingLandmarkTimes: {},
      },
      { startSeconds: 0, autoPlay: true }
    );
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

  // Build live movement chapter list for the active YouTube player (exact recording chapters or cumulative estimates)
  const activeRecordingObj = activePlayer?.recordingId
    ? recordings.find((r) => r.id === activePlayer.recordingId) ?? null
    : null;
  const activeRecTsMap = parseMovementTimestamps(
    activeRecordingObj?.movement_timestamps
  );
  const activeMovementChapters = (() => {
    let running = 0;
    return movements.map((m) => {
      const movKey = String(m.movement_number);
      const hasExact = typeof activeRecTsMap[movKey] === "number";
      const startSeconds = hasExact ? activeRecTsMap[movKey] : running;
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
        movementNumber: m.movement_number,
        label: cleanLabel,
        title: cleanTitle,
        startSeconds,
        isExact: hasExact,
      };
    });
  })();

  // Continuously track whichever movement matches live YouTube currentTime
  const liveActiveChapter = (() => {
    if (
      activePlayer?.platform !== "youtube" ||
      !activeYtId ||
      activeMovementChapters.length === 0
    ) {
      return null;
    }
    let current = activeMovementChapters[0];
    for (const ch of activeMovementChapters) {
      if (liveYtSeconds + 1 >= ch.startSeconds) {
        current = ch;
      }
    }
    return current;
  })();

  const jumpActivePlayerToChapter = (ch: {
    movementNumber: number;
    label: string;
    title: string;
    startSeconds: number;
    isExact: boolean;
  }) => {
    ytCurrentTimeRef.current = ch.startSeconds;
    setLiveYtSeconds(ch.startSeconds);
    sendYtCommand("seekTo", [ch.startSeconds, true]);
    sendYtCommand("playVideo");
    setIsPlaying(true);
    setActivePlayer((prev) =>
      prev
        ? {
            ...prev,
            movementNumber: ch.movementNumber,
            movementLabelTitle: `${ch.label} ${ch.title}`.trim(),
            isExactTimestamp: ch.isExact,
            movementHint: `${ch.label} ${ch.title} · ${
              formatRecordingDuration(ch.startSeconds) || "0:00"
            }${ch.isExact ? "" : " est."}`,
          }
        : prev
    );
  };

  // With curated recordings on the page, external search becomes a quiet footer.
  const compactPlatforms = recordings.length > 0;
  const platformBtnCls = (accent: string) =>
    compactPlatforms
      ? "inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors cursor-pointer"
      : `flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] ${accent} text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors`;
  const platformButtons = (
    <>
      <div
        className={
          compactPlatforms
            ? "flex flex-wrap items-center gap-x-5 gap-y-2 pt-3 border-t border-stone-100 dark:border-stone-800/80"
            : "grid grid-cols-2 sm:grid-cols-4 gap-2.5"
        }
      >
        {compactPlatforms && (
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500">
            More recordings on
          </span>
        )}
        {workYtId ? (
          <button
            type="button"
            onClick={() => openWorkDefaultInPlayer("youtube")}
            className={platformBtnCls("hover:border-red-400/60 dark:hover:border-red-500/50 cursor-pointer")}
          >
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              Play on YouTube
            </span>
            <Play className={compactPlatforms ? "w-3 h-3 opacity-60" : "w-3.5 h-3.5 opacity-70"} />
          </button>
        ) : (
          <a
            href={ytHref}
            target="_blank"
            rel="noopener noreferrer"
            className={platformBtnCls("hover:border-red-400/60 dark:hover:border-red-500/50")}
          >
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              Search YouTube
            </span>
            <ExternalLink className={compactPlatforms ? "w-3 h-3 opacity-50" : "w-3.5 h-3.5 opacity-60"} />
          </a>
        )}

        <a
          href={ytMusicHref}
          target="_blank"
          rel="noopener noreferrer"
          className={platformBtnCls("hover:border-rose-500/60 dark:hover:border-rose-500/50")}
        >
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-600" />
            {workYtId ? "Open YT Music" : "Search YT Music"}
          </span>
          <ExternalLink className={compactPlatforms ? "w-3 h-3 opacity-50" : "w-3.5 h-3.5 opacity-60"} />
        </a>

        {toSpotifyEmbedUrl(spotifyUrl) ? (
          <button
            type="button"
            onClick={() => openWorkDefaultInPlayer("spotify")}
            className={platformBtnCls("hover:border-emerald-400/60 dark:hover:border-emerald-500/50 cursor-pointer")}
          >
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Play on Spotify
            </span>
            <Play className={compactPlatforms ? "w-3 h-3 opacity-60" : "w-3.5 h-3.5 opacity-70"} />
          </button>
        ) : (
          <a
            href={spotifyHref}
            target="_blank"
            rel="noopener noreferrer"
            className={platformBtnCls("hover:border-emerald-400/60 dark:hover:border-emerald-500/50")}
          >
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Search Spotify
            </span>
            <ExternalLink className={compactPlatforms ? "w-3 h-3 opacity-50" : "w-3.5 h-3.5 opacity-60"} />
          </a>
        )}

        {toAppleMusicEmbedUrl(appleMusicUrl) ? (
          <button
            type="button"
            onClick={() => openWorkDefaultInPlayer("apple")}
            className={platformBtnCls("hover:border-pink-400/60 dark:hover:border-pink-500/50 cursor-pointer")}
          >
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-pink-500" />
              Play Apple Music
            </span>
            <Play className={compactPlatforms ? "w-3 h-3 opacity-60" : "w-3.5 h-3.5 opacity-70"} />
          </button>
        ) : (
          <a
            href={appleHref}
            target="_blank"
            rel="noopener noreferrer"
            className={platformBtnCls("hover:border-pink-400/60 dark:hover:border-pink-500/50")}
          >
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-pink-500" />
              Search Apple Music
            </span>
            <ExternalLink className={compactPlatforms ? "w-3 h-3 opacity-50" : "w-3.5 h-3.5 opacity-60"} />
          </a>
        )}
      </div>
    </>
  );

  return (
    <section
      ref={sectionRef}
      id="listening-section"
      className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 scroll-mt-32"
    >
      <div className="px-5 sm:px-6 py-4 border-b border-stone-200/80 dark:border-stone-800/80 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
          <Headphones className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
          Listen &amp; Reference Recordings
        </h2>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setAddingRec((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                addingRec
                  ? "border-amber-400/70 bg-amber-50 dark:bg-amber-950/50 text-[#9a7432] dark:text-[#e5c27b]"
                  : "border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-stone-700 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
              }`}
            >
              {addingRec ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
              {addingRec ? "Close Form" : "Add Recording"}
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

      <div className="p-5 sm:p-6 space-y-4">
      {/* Admin Add Recording Form (opens directly beneath header with YouTube Auto-Fill & World Stage linking) */}
      {isAdmin && addingRec && (
        <RecordingFormEditor
          mode="add"
          workTitle={title}
          composerName={composerName}
          movements={movements}
          onSave={handleCreateRecording}
          onCancel={() => setAddingRec(false)}
        />
      )}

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
              {activePlayer.platform === "youtube" &&
                activeYtId &&
                (liveActiveChapter || activePlayer.movementHint) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                        (liveActiveChapter?.isExact ?? activePlayer.isExactTimestamp)
                          ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300"
                          : "bg-amber-500/15 border-amber-400/30 text-[#e5c27b]"
                      }`}
                    >
                      <Play className="w-2.5 h-2.5 fill-current" />
                      {liveActiveChapter
                        ? `${liveActiveChapter.label} ${liveActiveChapter.title} · ${
                            formatRecordingDuration(liveYtSeconds) || "0:00"
                          }${liveActiveChapter.isExact ? "" : " est."}`
                        : activePlayer.movementHint}
                    </span>

                    <button
                      type="button"
                      onClick={() => nudgeYtPlayback(-15)}
                      className="px-1.5 py-0.5 rounded bg-stone-800 hover:bg-stone-700 text-[10px] font-mono text-stone-300 hover:text-white cursor-pointer transition-colors"
                      title="Nudge back 15 seconds"
                    >
                      -15s
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeYtPlayback(15)}
                      className="px-1.5 py-0.5 rounded bg-stone-800 hover:bg-stone-700 text-[10px] font-mono text-stone-300 hover:text-white cursor-pointer transition-colors"
                      title="Nudge forward 15 seconds"
                    >
                      +15s
                    </button>
                    {isAdmin &&
                      activePlayer.recordingId &&
                      (liveActiveChapter?.movementNumber ??
                        activePlayer.movementNumber) && (
                        <button
                          type="button"
                          disabled={pinningTs}
                          onClick={() => {
                            const movNum =
                              liveActiveChapter?.movementNumber ??
                              activePlayer.movementNumber;
                            if (movNum && activePlayerRef.current) {
                              activePlayerRef.current = {
                                ...activePlayerRef.current,
                                movementNumber: movNum,
                              };
                            }
                            handlePinCurrentTimestamp();
                          }}
                          className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-[10px] font-semibold text-[#e5c27b] cursor-pointer transition-colors disabled:opacity-50"
                          title="Save current playback timestamp as exact start for this movement"
                        >
                          {pinningTs
                            ? "Saving..."
                            : pinnedFeedback || "Pin exact start"}
                        </button>
                      )}
                  </div>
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

          {/* Interactive Movement Chapter Switcher Strip */}
          {activePlayer.platform === "youtube" &&
            activeYtId &&
            activeMovementChapters.length >= 2 && (
              <div className="px-4 py-2 border-b border-stone-800/90 bg-[#141210] flex items-center gap-1.5 overflow-x-auto">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-stone-500 shrink-0 mr-1">
                  Movements:
                </span>
                {activeMovementChapters.map((ch) => {
                  const isActiveCh =
                    liveActiveChapter?.movementNumber === ch.movementNumber;
                  const ts = formatRecordingDuration(ch.startSeconds) || "0:00";
                  return (
                    <button
                      key={ch.movementNumber}
                      type="button"
                      onClick={() => jumpActivePlayerToChapter(ch)}
                      title={`Jump to ${ch.label} ${ch.title} (${
                        ch.isExact ? ts : `~${ts} est.`
                      })`}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 border ${
                        isActiveCh
                          ? ch.isExact
                            ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                            : "bg-[#d4af6a]/20 border-[#d4af6a]/60 text-[#f3dfae]"
                          : "bg-stone-900/70 border-stone-800 text-stone-300 hover:border-stone-600 hover:text-white"
                      }`}
                    >
                      <span className="font-serif font-bold text-[#d4af6a]">
                        {ch.label}
                      </span>
                      <span className="max-w-[140px] truncate">{ch.title}</span>
                      <span className="font-mono text-[10px] opacity-70">
                        {ch.isExact ? ts : `~${ts}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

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
                  const register = () => {
                    ytIframeRef.current?.contentWindow?.postMessage(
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

      {!compactPlatforms && platformButtons}

      {/* Structured Benchmark Recordings List with Inline Play Buttons */}
      {recordings.length > 0 && (
        <div className="space-y-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1.5">
            <Disc3 className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            Curated recordings
            <span className="font-mono text-stone-400/80">{recordings.length}</span>
          </span>
          <div className="grid grid-cols-1 gap-2.5">
            {recordings.map((rec) => {
              const dur = formatRecordingDuration(rec.duration_seconds);
              const isCurrent =
                globalPlayer.track?.id === `rec-${rec.id}` &&
                globalPlayer.track?.workId === workId;
              const isRecPlaying = isCurrent && globalPlayer.isPlaying;
              const recYtId = extractYouTubeId(rec.youtube_url);
              const hasYt = Boolean(recYtId);
              // Playing on YouTube: the card opens a full-width stage the video docks into.
              const showStage =
                isCurrent && globalPlayer.track?.platform === "youtube" && Boolean(recYtId);
              const hasApple = Boolean(toAppleMusicEmbedUrl(rec.apple_music_url));
              const hasSpotify = Boolean(toSpotifyEmbedUrl(rec.spotify_url));
              const canPlayInline = hasYt || hasApple || hasSpotify;
              const isEditingThis = editingRecId === rec.id;
              const tsMap = parseMovementTimestamps(rec.movement_timestamps);
              const linkedArtists = (rec.work_recording_performers ?? [])
                .filter((j) => Boolean(j.performers))
                .sort((a, b) => a.display_order - b.display_order);

              return (
                <div
                  key={rec.id}
                  className={`p-4 rounded-xl border transition-all flex flex-col gap-3 ${
                    isCurrent
                      ? "bg-amber-50/70 dark:bg-amber-950/30 border-[#9a7432] dark:border-[#d4af6a]"
                      : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200/80 dark:border-stone-800/80"
                  }`}
                >
                  {showStage && recYtId && (
                    <InlineVideoStage youtubeId={recYtId} label={rec.performers_text} />
                  )}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-col sm:flex-row items-start gap-3.5 min-w-0 flex-1">
                      {/* YouTube Thumbnail Preview (clickable to play/pause inline) or Play Medallion */}
                      {showStage ? null : recYtId ? (
                        <button
                          type="button"
                          onClick={() =>
                            openRecordingInPlayer(rec, "youtube", {
                              toggleIfActive: true,
                            })
                          }
                          title={
                            isRecPlaying
                              ? "Pause playback"
                              : isCurrent
                                ? "Resume playback"
                                : "Play inline"
                          }
                          aria-label={
                            isRecPlaying
                              ? "Pause playback"
                              : "Play inline"
                          }
                          className={`group relative w-full sm:w-36 aspect-video rounded-xl overflow-hidden bg-black shrink-0 border transition-all cursor-pointer ${
                            isCurrent
                              ? "border-[#9a7432] dark:border-[#d4af6a] ring-2 ring-[#d4af6a]/30"
                              : "border-stone-200/80 dark:border-stone-800 hover:border-[#d4af6a]/80"
                          }`}
                        >
                          <img
                            src={`https://i.ytimg.com/vi/${recYtId}/hqdefault.jpg`}
                            alt={rec.performers_text}
                            loading="lazy"
                            className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-200"
                          />
                          <span className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors flex items-center justify-center">
                            <span
                              className={`w-9 h-9 rounded-full flex items-center justify-center shadow-lg transition-transform group-hover:scale-105 ${
                                isCurrent
                                  ? "bg-[#d4af6a] text-[#11100e]"
                                  : "bg-[#1a1816]/90 text-[#f3efe6] border border-white/25"
                              }`}
                            >
                              {isRecPlaying ? (
                                <Pause className="w-4 h-4 fill-current" />
                              ) : (
                                <Play className="w-4 h-4 fill-current ml-0.5" />
                              )}
                            </span>
                          </span>
                          {dur && (
                            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white">
                              {dur}
                            </span>
                          )}
                        </button>
                      ) : canPlayInline ? (
                        <button
                          type="button"
                          onClick={() =>
                            openRecordingInPlayer(rec, undefined, {
                              toggleIfActive: true,
                            })
                          }
                          className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-colors cursor-pointer ${
                            isCurrent
                              ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                              : "bg-[#1a1816] dark:bg-stone-800 text-[#d4af6a] hover:bg-[#9a7432] hover:text-white"
                          }`}
                          title={
                            isRecPlaying
                              ? "Pause playback"
                              : isCurrent
                                ? "Resume playback"
                                : "Play inline"
                          }
                          aria-label={
                            isRecPlaying
                              ? "Pause playback"
                              : "Play inline"
                          }
                        >
                          {isRecPlaying ? (
                            <Pause className="w-4 h-4 fill-current" />
                          ) : (
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          )}
                        </button>
                      ) : null}

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-stone-900 dark:text-[#f3efe6]">
                            {rec.performers_text}
                          </span>
                          {rec.is_reference && (
                            <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/70">
                              Reference
                            </span>
                          )}
                          {Object.keys(tsMap).length >= 2 ? (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60">
                              Exact Chapters ({Object.keys(tsMap).length})
                            </span>
                          ) : (
                            isAdmin &&
                            hasYt && (
                              <button
                                type="button"
                                disabled={syncingChaptersId === rec.id}
                                onClick={() => handleSyncRecordingChapters(rec)}
                                className="text-[10px] font-medium px-2 py-0.5 rounded-full border border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400 hover:border-[#d4af6a] hover:text-[#9a7432] dark:hover:text-[#d4af6a] cursor-pointer transition-colors"
                                title="Parse exact movement timestamps from YouTube chapters"
                              >
                                {syncingChaptersId === rec.id
                                  ? "Syncing..."
                                  : "Sync Chapters"}
                              </button>
                            )
                          )}
                        </div>

                        <p className="text-xs text-stone-500 dark:text-stone-400">
                          {[
                            rec.conductor ? `cond. ${rec.conductor}` : null,
                            rec.orchestra_or_ensemble,
                            rec.label,
                            rec.recording_year ? String(rec.recording_year) : null,
                            !recYtId ? dur : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>

                        {rec.notes && (
                          <p className="text-xs text-stone-600 dark:text-stone-300 italic">
                            {rec.notes}
                          </p>
                        )}

                        {/* Linked World Stage Artist Avatars & Profile Links */}
                        {linkedArtists.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {linkedArtists.map((join) => {
                              const p = join.performers!;
                              return (
                                <Link
                                  key={join.id}
                                  href={`/stage/artists/${p.slug}`}
                                  title={`View ${p.name} on World Stage (${p.instrument_or_role || join.billing_role})`}
                                  className="group inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-white dark:bg-[#1c1915] border border-stone-200/90 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors"
                                >
                                  {p.avatar_url ? (
                                    <img
                                      src={p.avatar_url}
                                      alt={p.name}
                                      loading="lazy"
                                      className="w-5 h-5 rounded-full object-cover shrink-0"
                                    />
                                  ) : (
                                    <span className="w-5 h-5 rounded-full bg-[#1a1816] dark:bg-[#d4af6a] text-[#f3efe6] dark:text-[#11100e] text-[9px] font-bold flex items-center justify-center shrink-0">
                                      {p.name.slice(0, 2).toUpperCase()}
                                    </span>
                                  )}
                                  <span className="text-[11px] font-medium text-stone-800 dark:text-stone-200 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors">
                                    {p.name}
                                  </span>
                                  <span className="text-[9px] uppercase tracking-wider text-stone-400">
                                    {join.billing_role}
                                  </span>
                                </Link>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingRecId((cur) =>
                              cur === rec.id ? null : rec.id
                            )
                          }
                          title="Edit recording metadata, World Stage artists & movement timestamps"
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                            isEditingThis
                              ? "bg-amber-50 dark:bg-amber-950/60 border-amber-400/70 text-[#9a7432] dark:text-[#e5c27b]"
                              : "border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400 hover:border-[#d4af6a] hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
                          }`}
                        >
                          <Pencil className="w-3 h-3" />
                          <span className="hidden sm:inline">
                            {isEditingThis ? "Close" : "Edit"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRecording(rec.id)}
                          title="Remove recording"
                          className="p-1.5 rounded-lg text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Inline Admin Edit & Movement Chapter Timestamp Editor */}
                  {isAdmin && isEditingThis && (
                    <RecordingFormEditor
                      mode="edit"
                      recordingId={rec.id}
                      workTitle={title}
                      composerName={composerName}
                      movements={movements}
                      initialValues={{
                        performers_text: rec.performers_text,
                        conductor: rec.conductor ?? "",
                        orchestra_or_ensemble: rec.orchestra_or_ensemble ?? "",
                        recording_year: rec.recording_year
                          ? String(rec.recording_year)
                          : "",
                        label: rec.label ?? "",
                        duration_mmss: dur ?? "",
                        is_reference: rec.is_reference,
                        youtube_url: rec.youtube_url ?? "",
                        spotify_url: rec.spotify_url ?? "",
                        apple_music_url: rec.apple_music_url ?? "",
                        notes: rec.notes ?? "",
                        movement_timestamps: tsMap,
                        linkedCredits: linkedArtists.map((j) => ({
                          billing_role: j.billing_role as
                            | "soloist"
                            | "conductor"
                            | "orchestra"
                            | "ensemble",
                          performer: j.performers!,
                        })),
                      }}
                      getLivePlaybackSeconds={
                        isCurrent
                          ? () => Math.floor(globalPlayer.currentTimeSeconds || 0)
                          : undefined
                      }
                      onSave={(payload) =>
                        handleUpdateRecording(rec.id, payload)
                      }
                      onCancel={() => setEditingRecId(null)}
                    />
                  )}

                  <div
                    className={`flex flex-wrap items-center gap-1.5 ${
                      recYtId ? "sm:pl-[9.875rem]" : canPlayInline ? "sm:pl-13" : ""
                    }`}
                  >
                    {hasYt && (
                      <button
                        type="button"
                        onClick={() => openRecordingInPlayer(rec, "youtube")}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                          isCurrent && globalPlayer.track?.platform === "youtube"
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
                          isCurrent && globalPlayer.track?.platform === "apple"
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
                          isCurrent && globalPlayer.track?.platform === "spotify"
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
      {compactPlatforms && platformButtons}
      </div>
    </section>
  );
}

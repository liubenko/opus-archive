"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Heart,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  Minimize2,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Send,
  Timer,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  extractYouTubeId,
  toAppleMusicEmbedUrl,
  toSpotifyEmbedUrl,
} from "@/lib/streaming";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";
import type {
  EnrichedReflection,
  ReflectionCategory,
  WorkLandmark,
} from "@/types/database";
import {
  dispatchReflectionsChanged,
  getReflectionCategoryMeta,
  REFLECTION_CATEGORIES,
} from "@/lib/reflections";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

type NoteMode = "off" | "subtle" | "lively";

const NOTE_MODE_META: Record<NoteMode, { label: string; gapMs: number }> = {
  off: { label: "Comments off", gapMs: Infinity },
  subtle: { label: "Subtle — one comment every ~45s at most", gapMs: 45000 },
  lively: { label: "Lively — one comment every ~15s at most", gapMs: 15000 },
};

/** Muted concert-hall palette — one hue per movement. */
const MOVEMENT_COLORS = [
  "#d4af6a", // gold
  "#7fb4a8", // verdigris
  "#c98a8a", // rose
  "#8f9fd6", // slate blue
  "#b9a76a", // olive
  "#a98bc7", // violet
  "#7aa6c2", // steel
  "#c79a6b", // copper
];

const HEAT_BINS = 100;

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

/** A landmark is a "section" (tier 2) unless it is a bare rehearsal letter. */
function isSectionLandmark(lm: WorkLandmark): boolean {
  if (lm.landmark_type !== "rehearsal") return true;
  const label = lm.label.trim();
  if (!label) return false;
  if (/^rehearsal\s/i.test(label)) return false;
  if (lm.rehearsal_mark && label === lm.rehearsal_mark) return false;
  return true;
}

interface TimedLandmark {
  lm: WorkLandmark;
  sec: number;
  isSection: boolean;
}

interface Segment {
  key: string;
  movementId: number | null;
  movementNumber: number | null;
  label: string;
  title: string;
  start: number;
  end: number;
  color: string;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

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
    registerYouTubeIframe,
    togglePlay,
    seekTo,
    nudge,
    switchPlatform,
    jumpToMovement,
    stampLandmarkTime,
    addQuickLandmark,
    closePlayer,
    initialStartSeconds,
    initialAutoPlay,
    videoAnchors,
    viewerVideoSlot,
    dockCompact,
  } = useGlobalPlayer();

  /* ---------- Docked video: inline stage <-> corner mini-player ---------- */
  // One iframe, never re-mounted: it is positioned over the page's inline stage
  // while that stage is on screen, and over the corner slot above the dock otherwise.
  const frameRef = useRef<HTMLDivElement>(null);
  const pipSlotRef = useRef<HTMLDivElement>(null);
  const dockRootRef = useRef<HTMLDivElement>(null);
  const currentYtId =
    track?.platform === "youtube" ? extractYouTubeId(track.youtubeUrl) : null;
  const anchorEl = currentYtId ? videoAnchors[currentYtId] ?? null : null;
  const [docked, setDocked] = useState(false);

  // Decide inline vs. corner from how much of the stage is visible between
  // the sticky page chrome (top) and the dock (bottom), with hysteresis.
  useEffect(() => {
    if (!anchorEl) {
      setDocked(false);
      return;
    }
    let frame = 0;
    const evaluate = () => {
      frame = 0;
      const r = anchorEl.getBoundingClientRect();
      const top = 112; // site navbar + section bar
      const dockTop = dockRootRef.current?.querySelector<HTMLElement>("[data-dock-bar]")
        ?.getBoundingClientRect().top ?? window.innerHeight;
      const visible = Math.max(0, Math.min(r.bottom, dockTop) - Math.max(r.top, top));
      const ratio = r.height > 0 ? visible / r.height : 0;
      setDocked((prev) => (prev ? ratio > 0.35 : ratio > 0.6));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(evaluate);
    };
    evaluate();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [anchorEl]);

  const placeFrame = useCallback(
    (animate: boolean) => {
      const el = frameRef.current;
      const target = viewerVideoSlot ?? (docked && anchorEl ? anchorEl : pipSlotRef.current);
      if (!el || !target) return;
      const first = el.getBoundingClientRect();
      const r = target.getBoundingClientRect();
      if (viewerVideoSlot) {
        // Over a full-screen viewer: above it (the viewer is z-50, the dock z-60)
        el.style.position = "fixed";
        el.style.top = `${r.top}px`;
        el.style.left = `${r.left}px`;
        el.style.zIndex = "61";
        el.style.borderRadius = getComputedStyle(viewerVideoSlot).borderRadius;
      } else if (docked && anchorEl) {
        // Absolute in document coordinates: scrolls natively with the page, no lag.
        el.style.position = "absolute";
        el.style.top = `${r.top + window.scrollY}px`;
        el.style.left = `${r.left + window.scrollX}px`;
        el.style.zIndex = "20"; // below site navbar / section bar / modals
        el.style.borderRadius = getComputedStyle(anchorEl).borderRadius;
      } else {
        el.style.position = "fixed";
        el.style.top = `${r.top}px`;
        el.style.left = `${r.left}px`;
        el.style.zIndex = "61";
        el.style.borderRadius = "12px";
      }
      el.style.width = `${r.width}px`;
      el.style.height = `${r.height}px`;
      el.style.visibility = r.width > 0 ? "visible" : "hidden";

      const last = el.getBoundingClientRect();
      const moved =
        Math.abs(first.left - last.left) > 2 ||
        Math.abs(first.top - last.top) > 2 ||
        Math.abs(first.width - last.width) > 2;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (animate && moved && first.width > 0 && last.width > 0 && !reduce) {
        // FLIP: start from the old box, glide into the new one.
        el.getAnimations().forEach((a) => a.cancel());
        el.animate(
          [
            {
              transformOrigin: "top left",
              transform: `translate(${first.left - last.left}px, ${first.top - last.top}px) scale(${
                first.width / last.width
              }, ${first.height / last.height})`,
            },
            { transformOrigin: "top left", transform: "none" },
          ],
          { duration: 560, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
      }
    },
    [docked, anchorEl, viewerVideoSlot]
  );

  // Fly between modes.
  useLayoutEffect(() => {
    placeFrame(true);
  }, [placeFrame, currentYtId, videoExpanded]);

  // A viewer slot can be dragged or slide out of the way: follow it every frame.
  useEffect(() => {
    if (!viewerVideoSlot || !currentYtId) return;
    let raf = 0;
    let last = "";
    const tick = () => {
      const r = viewerVideoSlot.getBoundingClientRect();
      const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
      if (key !== last) {
        last = key;
        placeFrame(false);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [viewerVideoSlot, currentYtId, placeFrame]);

  // Keep the frame glued to its target when layout around it changes.
  useEffect(() => {
    if (!currentYtId) return;
    const ro = new ResizeObserver(() => placeFrame(false));
    if (pipSlotRef.current) ro.observe(pipSlotRef.current);
    if (dockRootRef.current) ro.observe(dockRootRef.current);
    if (anchorEl) ro.observe(anchorEl);
    ro.observe(document.body);
    const onResize = () => placeFrame(false);
    window.addEventListener("resize", onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [placeFrame, currentYtId, anchorEl]);

  // Auth
  const [signedIn, setSignedIn] = useState(false);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  // Layout
  const [panelOpen, setPanelOpen] = useState(false);
  // In compact mode (score viewer open) the full dock opens only on request
  const [compactOpen, setCompactOpen] = useState(false);
  useEffect(() => {
    if (!dockCompact) setCompactOpen(false);
  }, [dockCompact]);
  const [mobileTab, setMobileTab] = useState<"structure" | "notes">("structure");
  const [moreOpen, setMoreOpen] = useState(false);
  const [hover, setHover] = useState<{ pct: number; sec: number } | null>(null);

  // Sync (tap-to-time landmarks)
  const [syncMode, setSyncMode] = useState(false);
  const [justStampedId, setJustStampedId] = useState<number | null>(null);
  const [newMark, setNewMark] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [addingLm, setAddingLm] = useState(false);

  // Reflections
  const [reflections, setReflections] = useState<EnrichedReflection[]>([]);
  const [noteMode, setNoteMode] = useState<NoteMode>("subtle");
  const [bubble, setBubble] = useState<{
    ref: EnrichedReflection;
    more: number;
    phase: "pop" | "open" | "minimize" | "out";
    openedAt: number;
  } | null>(null);
  const bubbleHoverRef = useRef(false);
  const lastBubbleWallRef = useRef(0);
  const prevTimeRef = useRef(0);
  const [notesFilter, setNotesFilter] = useState<ReflectionCategory | "all">("all");
  const [notesSort, setNotesSort] = useState<"time" | "top">("time");
  const [notesRange, setNotesRange] = useState<[number, number] | null>(null);
  const [highlightNoteId, setHighlightNoteId] = useState<number | null>(null);
  const [expandedNoteId, setExpandedNoteId] = useState<number | null>(null);

  // Composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerTs, setComposerTs] = useState(0);
  const [composerCat, setComposerCat] = useState<ReflectionCategory>("listening");
  const [composerBody, setComposerBody] = useState("");
  const [composerSaving, setComposerSaving] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  /* ---------------- Auth & persisted prefs ---------------- */

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSignedIn(Boolean(session?.user));
      setAccessToken(session?.access_token ?? null);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_ev, session) => {
      setSignedIn(Boolean(session?.user));
      setAccessToken(session?.access_token ?? null);
    });
    try {
      const saved = window.localStorage.getItem("opus_player_note_mode");
      if (saved === "off" || saved === "subtle" || saved === "lively") {
        setNoteMode(saved);
      }
    } catch {
      // ignore
    }
    return () => subscription.unsubscribe();
  }, []);

  function cycleNoteMode() {
    const next: NoteMode =
      noteMode === "subtle" ? "lively" : noteMode === "lively" ? "off" : "subtle";
    setNoteMode(next);
    setBubble(null);
    try {
      window.localStorage.setItem("opus_player_note_mode", next);
    } catch {
      // ignore
    }
  }

  /* ---------------- Load reflections ---------------- */

  const loadReflections = useCallback(async () => {
    if (!track) {
      setReflections([]);
      return;
    }
    const params = new URLSearchParams({ work_id: String(track.workId) });
    if (track.recordingId) params.set("recording_id", String(track.recordingId));
    try {
      const res = await fetch(`/api/v1/reflections?${params.toString()}`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!res.ok) return;
      const data = (await res.json()) as { reflections?: EnrichedReflection[] };
      if (Array.isArray(data.reflections)) setReflections(data.reflections);
    } catch {
      // non-fatal
    }
  }, [track, accessToken]);

  useEffect(() => {
    void loadReflections();
  }, [loadReflections]);

  useEffect(() => {
    if (!track) return;
    const onChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ workId?: number }>).detail;
      if (!detail?.workId || detail.workId === track.workId) void loadReflections();
    };
    window.addEventListener("opus:reflections-changed", onChanged);
    return () => window.removeEventListener("opus:reflections-changed", onChanged);
  }, [track, loadReflections]);

  /* ---------------- Structure model ---------------- */

  const dur = durationSeconds;

  const segments = useMemo<Segment[]>(() => {
    if (!track || dur <= 0) return [];
    const sorted = [...chapters].sort((a, b) => a.startSeconds - b.startSeconds);
    if (sorted.length === 0) {
      return [
        {
          key: "whole",
          movementId: null,
          movementNumber: null,
          label: "",
          title: track.workTitle,
          start: 0,
          end: dur,
          color: MOVEMENT_COLORS[0],
        },
      ];
    }
    return sorted.map((ch, i) => ({
      key: `mv-${ch.movementNumber}`,
      movementId: ch.movementId,
      movementNumber: ch.movementNumber,
      label: ch.label,
      title: ch.title,
      start: Math.max(0, Math.min(dur, ch.startSeconds)),
      end: i < sorted.length - 1 ? Math.min(dur, sorted[i + 1].startSeconds) : dur,
      color: MOVEMENT_COLORS[i % MOVEMENT_COLORS.length],
    }));
  }, [track, chapters, dur]);

  const colorByMovementId = useMemo(() => {
    const map = new Map<number, string>();
    segments.forEach((s) => {
      if (s.movementId !== null) map.set(s.movementId, s.color);
    });
    return map;
  }, [segments]);

  const timedLandmarks = useMemo<TimedLandmark[]>(() => {
    if (!track) return [];
    return track.landmarks
      .map((lm) => ({
        lm,
        sec: track.recordingLandmarkTimes[lm.id],
        isSection: isSectionLandmark(lm),
      }))
      .filter((x): x is TimedLandmark => typeof x.sec === "number")
      .sort((a, b) => a.sec - b.sec);
  }, [track]);

  const sectionMarks = useMemo(
    () => timedLandmarks.filter((t) => t.isSection),
    [timedLandmarks]
  );
  const letterMarks = useMemo(
    () => timedLandmarks.filter((t) => Boolean(t.lm.rehearsal_mark)),
    [timedLandmarks]
  );

  const infoAt = useCallback(
    (
      sec: number
    ): { seg: Segment | null; section: TimedLandmark | null; letter: TimedLandmark | null } => {
      const seg =
        [...segments].reverse().find((s) => sec + 0.5 >= s.start) ?? segments[0] ?? null;
      const passedSections = sectionMarks.filter((s) => sec + 0.5 >= s.sec);
      let section: TimedLandmark | null =
        passedSections.length > 0 ? passedSections[passedSections.length - 1] : null;
      if (section !== null && seg !== null && section.sec < seg.start) section = null;
      const passedLetters = letterMarks.filter((l) => sec + 0.5 >= l.sec);
      const letter: TimedLandmark | null =
        passedLetters.length > 0 ? passedLetters[passedLetters.length - 1] : null;
      return { seg, section, letter };
    },
    [segments, sectionMarks, letterMarks]
  );

  const live = infoAt(currentTimeSeconds);

  /* ---------------- Comment density + organic surfacing ---------------- */

  const heat = useMemo(() => {
    const bins = new Array<number>(HEAT_BINS).fill(0);
    if (dur <= 0) return { bins, max: 0 };
    for (const r of reflections) {
      const idx = Math.min(HEAT_BINS - 1, Math.floor((r.timestamp_seconds / dur) * HEAT_BINS));
      if (idx >= 0) bins[idx] += 1;
    }
    return { bins, max: Math.max(0, ...bins) };
  }, [reflections, dur]);

  // Only forward, continuous playback crossings surface a comment; seeks never do.
  useEffect(() => {
    const prev = prevTimeRef.current;
    prevTimeRef.current = currentTimeSeconds;
    if (noteMode === "off" || !isPlaying || composerOpen || reflections.length === 0) return;
    const delta = currentTimeSeconds - prev;
    if (delta <= 0 || delta > 2.5) return;
    const crossed = reflections.some(
      (r) => r.timestamp_seconds > prev && r.timestamp_seconds <= currentTimeSeconds
    );
    if (!crossed) return;
    const now = Date.now();
    if (now - lastBubbleWallRef.current < NOTE_MODE_META[noteMode].gapMs) return;

    // Cluster nearby notes and surface the single most-appreciated one
    const cluster = reflections.filter(
      (r) => Math.abs(r.timestamp_seconds - currentTimeSeconds) <= 8
    );
    if (cluster.length === 0) return;
    const best = [...cluster].sort(
      (a, b) =>
        b.like_count * 3 +
        (b.replies?.length ?? 0) * 2 -
        (a.like_count * 3 + (a.replies?.length ?? 0) * 2)
    )[0];
    lastBubbleWallRef.current = now;
    setBubble({ ref: best, more: cluster.length - 1, phase: "pop", openedAt: now });
  }, [currentTimeSeconds, isPlaying, noteMode, composerOpen, reflections]);

  // Lifecycle: avatar pop (340ms) -> comic bubble open (~6.2s, paused on hover) -> minimize to avatar (340ms) -> fade out (280ms)
  useEffect(() => {
    if (!bubble) return;
    if (bubble.phase === "pop") {
      const t = window.setTimeout(() => {
        setBubble((b) =>
          b && b.phase === "pop" ? { ...b, phase: "open", openedAt: Date.now() } : b
        );
      }, 340);
      return () => window.clearTimeout(t);
    }
    if (bubble.phase === "open") {
      const id = window.setInterval(() => {
        if (!bubbleHoverRef.current && Date.now() - bubble.openedAt > 6200) {
          setBubble((b) => (b && b.phase === "open" ? { ...b, phase: "minimize" } : b));
        }
      }, 250);
      return () => window.clearInterval(id);
    }
    if (bubble.phase === "minimize") {
      const t = window.setTimeout(() => {
        setBubble((b) => (b && b.phase === "minimize" ? { ...b, phase: "out" } : b));
      }, 360);
      return () => window.clearTimeout(t);
    }
    if (bubble.phase === "out") {
      const t = window.setTimeout(() => setBubble(null), 280);
      return () => window.clearTimeout(t);
    }
  }, [bubble?.phase, bubble?.ref.id, bubble?.openedAt]);

  /* ---------------- Actions ---------------- */

  function openNotesAt(range: [number, number] | null, focusId: number | null = null) {
    setPanelOpen(true);
    setMobileTab("notes");
    setNotesRange(range);
    setHighlightNoteId(focusId);
    if (focusId) setExpandedNoteId(focusId);
  }

  function openComposer() {
    setComposerTs(Math.floor(currentTimeSeconds));
    setComposerError(null);
    setComposerOpen(true);
    setPanelOpen(true);
    setMobileTab("notes");
    setNotesRange(null);
  }

  async function handleToggleLike(reflectionId: number) {
    if (!accessToken) return;
    try {
      const res = await fetch(`/api/v1/reflections/${reflectionId}/like`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { liked: boolean; likeCount: number };
      setReflections((prev) =>
        prev.map((r) =>
          r.id === reflectionId
            ? { ...r, liked_by_me: data.liked, like_count: data.likeCount }
            : r
        )
      );
      setBubble((b) =>
        b && b.ref.id === reflectionId
          ? { ...b, ref: { ...b.ref, liked_by_me: data.liked, like_count: data.likeCount } }
          : b
      );
    } catch {
      // ignore
    }
  }

  async function handleSubmitNote(e: React.FormEvent) {
    e.preventDefault();
    if (!track || !accessToken) return;
    const text = composerBody.trim();
    if (text.length < 2) return;
    setComposerSaving(true);
    setComposerError(null);
    try {
      const seg = infoAt(composerTs).seg;
      const res = await fetch("/api/v1/reflections", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          work_id: track.workId,
          recording_id: track.recordingId ?? null,
          movement_id: seg?.movementId ?? null,
          timestamp_seconds: Math.max(0, Math.floor(composerTs)),
          category: composerCat,
          body: text,
        }),
      });
      const data = (await res.json()) as { reflection?: EnrichedReflection; error?: string };
      if (!res.ok || !data.reflection) {
        setComposerError(data.error || "Could not post comment.");
        return;
      }
      setReflections((prev) =>
        [...prev, data.reflection!].sort((a, b) => a.timestamp_seconds - b.timestamp_seconds)
      );
      setHighlightNoteId(data.reflection.id);
      setComposerBody("");
      setComposerOpen(false);
      dispatchReflectionsChanged(track.workId);
    } catch {
      setComposerError("Network error while saving.");
    } finally {
      setComposerSaving(false);
    }
  }

  async function handleTapStamp(landmarkId: number) {
    const ok = await stampLandmarkTime(landmarkId, currentTimeSeconds);
    if (ok) {
      setJustStampedId(landmarkId);
      window.setTimeout(() => {
        setJustStampedId((cur) => (cur === landmarkId ? null : cur));
      }, 1400);
    }
  }

  async function handleQuickAddLandmark(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabel.trim() && !newMark.trim()) return;
    setAddingLm(true);
    try {
      const mark = newMark.trim() || null;
      const created = await addQuickLandmark({
        movementId: live.seg?.movementId ?? activeChapter?.movementId ?? null,
        landmarkType: mark && !newLabel.trim() ? "rehearsal" : "section",
        rehearsalMark: mark,
        label: newLabel.trim() || `Rehearsal ${mark}`,
        timestampSeconds: currentTimeSeconds,
      });
      if (created) {
        setNewMark("");
        setNewLabel("");
      }
    } finally {
      setAddingLm(false);
    }
  }

  /* ---------------- Derived notes list ---------------- */

  const visibleNotes = useMemo(() => {
    let list = reflections;
    if (notesFilter !== "all") list = list.filter((r) => r.category === notesFilter);
    if (notesRange) {
      list = list.filter(
        (r) => r.timestamp_seconds >= notesRange[0] && r.timestamp_seconds <= notesRange[1]
      );
    }
    const sorted = [...list];
    if (notesSort === "top") {
      sorted.sort((a, b) => b.like_count - a.like_count || a.timestamp_seconds - b.timestamp_seconds);
    } else {
      sorted.sort((a, b) => a.timestamp_seconds - b.timestamp_seconds);
    }
    return sorted;
  }, [reflections, notesFilter, notesRange, notesSort]);

  const [notesLimit, setNotesLimit] = useState(60);
  useEffect(() => setNotesLimit(60), [notesFilter, notesRange, notesSort]);

  /* ---------------- Render ---------------- */

  if (!track) return null;

  const ytId = extractYouTubeId(track.youtubeUrl);
  const appleEmbed = toAppleMusicEmbedUrl(track.appleMusicUrl);
  const spotifyEmbed = toSpotifyEmbedUrl(track.spotifyUrl);
  const isYt = track.platform === "youtube" && Boolean(ytId);
  const hasTimeline = isYt && dur > 0 && segments.length > 0;
  const progressPct = dur > 0 ? Math.min(100, Math.max(0, (currentTimeSeconds / dur) * 100)) : 0;
  const pct = (sec: number) => Math.min(100, Math.max(0, (sec / dur) * 100));
  const canSync = signedIn && Boolean(track.recordingId);
  const hoverInfo = hover ? infoAt(hover.sec) : null;
  const hoverBinCount = hover ? heat.bins[Math.min(HEAT_BINS - 1, Math.floor((hover.sec / dur) * HEAT_BINS))] ?? 0 : 0;

  const untimedByMovement = new Map<number | "none", WorkLandmark[]>();
  for (const lm of track.landmarks) {
    if (typeof track.recordingLandmarkTimes[lm.id] === "number") continue;
    const key = lm.movement_id ?? "none";
    untimedByMovement.set(key, [...(untimedByMovement.get(key) ?? []), lm]);
  }

  return (
    <>
    {/* ======= YouTube frame: docks into the page's inline stage or floats in the corner.
        Always visibly rendered while playing (YouTube ToS). ======= */}
    {isYt && ytId && (
      <div
        ref={frameRef}
        className={`invisible fixed left-0 top-0 w-0 h-0 overflow-hidden bg-black pointer-events-auto print:hidden transition-[box-shadow] duration-500 ${
          docked
            ? "shadow-[0_20px_60px_-20px_rgba(0,0,0,0.6)] ring-1 ring-[#d4af6a]/40"
            : "shadow-2xl ring-1 ring-white/10"
        }`}
      >
              <iframe
                ref={registerYouTubeIframe}
                key={`dock-yt-${ytId}`}
                src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0&enablejsapi=1${
                  initialAutoPlay ? "&autoplay=1" : ""
                }${initialStartSeconds > 0 ? `&start=${initialStartSeconds}` : ""}`}
                onLoad={(e) => {
                  const win = e.currentTarget.contentWindow;
                  const register = () =>
                    win?.postMessage(
                      JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
                      "*"
                    );
                  register();
                  window.setTimeout(register, 450);
                }}
                title={`${track.label} — YouTube`}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
      </div>
    )}
    <div ref={dockRootRef} className="fixed bottom-0 inset-x-0 z-[60] pointer-events-none print:hidden">
      {/* Corner slot: where the YouTube frame sits when it is not docked inline */}
      <div className="max-w-7xl mx-auto px-4 flex justify-end mb-2">
        {isYt && ytId ? (
          <div
            ref={pipSlotRef}
            aria-hidden
            className={`aspect-video transition-[width] duration-300 ${
              docked || viewerVideoSlot ? "w-0" : videoExpanded ? "w-[360px] sm:w-[440px]" : "w-48 sm:w-56"
            }`}
          />
        ) : (
        <div className="pointer-events-auto rounded-xl overflow-hidden ring-1 ring-white/10 bg-black shadow-2xl transition-all duration-300 w-80 sm:w-96">
          {track.platform === "apple" && appleEmbed && (
            <iframe
              key={`dock-apple-${appleEmbed.embedUrl}`}
              allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
              height={175}
              style={{ width: "100%", overflow: "hidden", background: "transparent", border: 0 }}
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
              style={{ border: 0 }}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
              title={`${track.label} — Spotify`}
            />
          )}
        </div>
        )}
      </div>

      {/* ======= Dock ======= */}
      <div
        data-dock-bar
        className={`pointer-events-auto text-[#f3efe6] ${
          dockCompact && !compactOpen
            ? ""
            : "bg-[#12110f]/95 backdrop-blur-xl border-t border-white/[0.06] shadow-[0_-10px_40px_rgba(0,0,0,0.5)]"
        }`}
      >
        {dockCompact && !compactOpen ? (
          <HairlineDock
            isYt={isYt}
            isPlaying={isPlaying}
            onTogglePlay={togglePlay}
            trackLabel={track.label}
            segments={hasTimeline ? segments : []}
            infoAt={infoAt}
            time={currentTimeSeconds}
            dur={dur}
            onSeek={(sec) => seekTo(sec, true)}
            onExpand={() => setCompactOpen(true)}
          />
        ) : (
        <>
        {/* ---------- Expanded panel: Structure + Comments ---------- */}
        {panelOpen && (
          <div className="border-b border-white/[0.06]">
            <div className="max-w-7xl mx-auto px-4">
              {/* Mobile tabs */}
              <div className="lg:hidden flex gap-4 pt-3 text-xs">
                {(["structure", "notes"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setMobileTab(t)}
                    className={`pb-1.5 border-b-2 cursor-pointer ${
                      mobileTab === t
                        ? "border-[#d4af6a] text-[#f3efe6]"
                        : "border-transparent text-stone-500"
                    }`}
                  >
                    {t === "structure" ? "Structure" : `Comments (${reflections.length})`}
                  </button>
                ))}
              </div>

              <div className="lg:grid lg:grid-cols-2 lg:gap-8 max-h-[46vh]">
                {/* ===== Structure ===== */}
                <section
                  className={`${mobileTab === "structure" ? "block" : "hidden"} lg:block py-3 overflow-y-auto max-h-[42vh] pr-1`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-[10px] uppercase tracking-[0.14em] text-stone-500">
                      Structure
                    </h3>
                    {isYt && (
                      <button
                        type="button"
                        onClick={() => setSyncMode((v) => !v)}
                        className={`inline-flex items-center gap-1 text-[11px] cursor-pointer ${
                          syncMode ? "text-[#d4af6a]" : "text-stone-500 hover:text-stone-300"
                        }`}
                        title="Tap landmarks on the beat to time them for this recording"
                      >
                        <Timer className="w-3 h-3" />
                        {syncMode ? "Done syncing" : "Sync timings"}
                      </button>
                    )}
                  </div>

                  {syncMode && !canSync && (
                    <p className="mb-2 text-[11px] text-stone-500">
                      {signedIn
                        ? "Save this video as a cataloged recording to time its landmarks."
                        : "Sign in to time landmarks for this recording."}
                    </p>
                  )}

                  {syncMode && canSync && (
                    <form onSubmit={handleQuickAddLandmark} className="mb-3 flex items-center gap-1.5">
                      <input
                        value={newMark}
                        onChange={(e) => setNewMark(e.target.value)}
                        placeholder="A"
                        className="w-10 px-1.5 py-1 rounded-md bg-white/[0.04] border border-white/10 text-xs text-center font-serif"
                      />
                      <input
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                        placeholder="New section or letter"
                        className="flex-1 min-w-0 px-2 py-1 rounded-md bg-white/[0.04] border border-white/10 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={addingLm || (!newLabel.trim() && !newMark.trim())}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#d4af6a] text-[#11100e] text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        {formatClock(currentTimeSeconds)}
                      </button>
                    </form>
                  )}

                  <ol className="space-y-1">
                    {segments.map((seg) => {
                      const isActiveSeg = live.seg?.key === seg.key;
                      const inner = timedLandmarks.filter(
                        (t) =>
                          seg.movementId === null
                            ? true
                            : t.lm.movement_id === seg.movementId ||
                              (t.lm.movement_id === null && t.sec >= seg.start && t.sec < seg.end)
                      );
                      const untimed =
                        seg.movementId !== null ? untimedByMovement.get(seg.movementId) ?? [] : [];
                      return (
                        <li key={seg.key}>
                          <button
                            type="button"
                            onClick={() =>
                              seg.movementNumber !== null
                                ? jumpToMovement(seg.movementNumber)
                                : seekTo(0, true)
                            }
                            className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left cursor-pointer transition-colors ${
                              isActiveSeg ? "bg-white/[0.06]" : "hover:bg-white/[0.03]"
                            }`}
                          >
                            <span
                              className="w-1 self-stretch rounded-full"
                              style={{ backgroundColor: seg.color, opacity: isActiveSeg ? 1 : 0.55 }}
                            />
                            {seg.label && (
                              <span
                                className="font-serif font-bold text-sm w-7 shrink-0"
                                style={{ color: seg.color }}
                              >
                                {seg.label}
                              </span>
                            )}
                            <span
                              className={`flex-1 truncate text-[13px] ${
                                isActiveSeg ? "text-[#f3efe6] font-medium" : "text-stone-300"
                              }`}
                            >
                              {seg.title}
                            </span>
                            <span className="font-mono text-[11px] text-stone-500">
                              {formatClock(seg.start)}
                            </span>
                          </button>

                          {(inner.length > 0 || (syncMode && untimed.length > 0)) && (
                            <ul className="ml-[22px] pl-3 border-l border-white/[0.06] mt-0.5 mb-1 space-y-px">
                              {inner.map((t) => {
                                const isActiveLm =
                                  live.section?.lm.id === t.lm.id || live.letter?.lm.id === t.lm.id;
                                return (
                                  <li key={t.lm.id} className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => seekTo(t.sec, true)}
                                      className={`flex-1 flex items-center gap-2 px-1.5 py-1 rounded-md text-left cursor-pointer ${
                                        isActiveLm ? "bg-white/[0.05]" : "hover:bg-white/[0.03]"
                                      }`}
                                    >
                                      {t.lm.rehearsal_mark ? (
                                        <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-[4px] border border-stone-500/70 font-serif font-bold text-[10px] text-stone-200">
                                          {t.lm.rehearsal_mark}
                                        </span>
                                      ) : (
                                        <span className="w-[18px] flex justify-center">
                                          <span className="w-1 h-1 rounded-full bg-stone-500" />
                                        </span>
                                      )}
                                      <span
                                        className={`flex-1 truncate text-xs ${
                                          t.isSection ? "text-stone-300" : "text-stone-500"
                                        } ${isActiveLm ? "!text-[#f3efe6]" : ""}`}
                                      >
                                        {t.isSection ? t.lm.label : `Letter ${t.lm.rehearsal_mark}`}
                                      </span>
                                      <span className="font-mono text-[10.5px] text-stone-600">
                                        {formatClock(t.sec)}
                                      </span>
                                    </button>
                                    {syncMode && canSync && (
                                      <TapButton
                                        stamped={justStampedId === t.lm.id}
                                        onTap={() => void handleTapStamp(t.lm.id)}
                                      />
                                    )}
                                  </li>
                                );
                              })}
                              {syncMode &&
                                canSync &&
                                untimed.map((lm) => (
                                  <li key={`u-${lm.id}`} className="flex items-center gap-1.5 opacity-70">
                                    <span className="flex-1 flex items-center gap-2 px-1.5 py-1 text-xs text-stone-500 truncate">
                                      {lm.rehearsal_mark && (
                                        <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-[4px] border border-dashed border-stone-600 font-serif text-[10px]">
                                          {lm.rehearsal_mark}
                                        </span>
                                      )}
                                      {lm.label} · untimed
                                    </span>
                                    <TapButton
                                      stamped={justStampedId === lm.id}
                                      onTap={() => void handleTapStamp(lm.id)}
                                    />
                                  </li>
                                ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                    {segments.length === 0 && (
                      <li className="text-xs text-stone-500">
                        Structure appears once the recording starts.
                      </li>
                    )}
                  </ol>
                </section>

                {/* ===== Comments ===== */}
                <section
                  className={`${mobileTab === "notes" ? "block" : "hidden"} lg:block py-3 overflow-y-auto max-h-[42vh] pr-1`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="text-[10px] uppercase tracking-[0.14em] text-stone-500">
                      Comments · {reflections.length}
                    </h3>
                    <div className="flex items-center gap-3 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setNotesSort((s) => (s === "time" ? "top" : "time"))}
                        className="text-stone-500 hover:text-stone-300 cursor-pointer"
                      >
                        {notesSort === "time" ? "By time" : "Most liked"}
                      </button>
                      {isYt && (
                        <button
                          type="button"
                          onClick={() => (composerOpen ? setComposerOpen(false) : openComposer())}
                          className="inline-flex items-center gap-1 text-[#d4af6a] hover:text-[#e8c987] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          Add at {formatClock(currentTimeSeconds)}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Category filter */}
                  <div className="flex flex-wrap items-center gap-1 mb-2">
                    <FilterChip active={notesFilter === "all"} onClick={() => setNotesFilter("all")}>
                      All
                    </FilterChip>
                    {REFLECTION_CATEGORIES.map((c) => (
                      <FilterChip
                        key={c.id}
                        active={notesFilter === c.id}
                        onClick={() => setNotesFilter(c.id)}
                        dot={c.dotColor}
                      >
                        {c.shortLabel}
                      </FilterChip>
                    ))}
                  </div>

                  {notesRange && (
                    <div className="mb-2 flex items-center justify-between text-[11px] text-stone-400 px-2 py-1 rounded-md bg-white/[0.03]">
                      <span>
                        Around {formatClock(notesRange[0])} – {formatClock(notesRange[1])}
                      </span>
                      <button
                        type="button"
                        onClick={() => setNotesRange(null)}
                        className="text-stone-500 hover:text-stone-200 cursor-pointer"
                      >
                        Show all
                      </button>
                    </div>
                  )}

                  {/* Composer */}
                  {composerOpen && (
                    <div className="mb-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.08]">
                      {!signedIn ? (
                        <div className="flex items-center justify-between gap-2 text-xs text-stone-400">
                          <span>Sign in to leave a comment on the timeline.</span>
                          <Link
                            href="/studio"
                            className="px-2.5 py-1 rounded-md bg-[#d4af6a] text-[#11100e] font-semibold"
                          >
                            Sign in
                          </Link>
                        </div>
                      ) : (
                        <form onSubmit={handleSubmitNote} className="space-y-2">
                          <div className="flex items-center gap-2 text-[11px] text-stone-400">
                            <button
                              type="button"
                              onClick={() => setComposerTs((t) => Math.max(0, t - 5))}
                              className="px-1.5 rounded hover:bg-white/10 cursor-pointer"
                            >
                              −5s
                            </button>
                            <span className="font-mono text-[#f3dfae]">{formatClock(composerTs)}</span>
                            <button
                              type="button"
                              onClick={() => setComposerTs((t) => t + 5)}
                              className="px-1.5 rounded hover:bg-white/10 cursor-pointer"
                            >
                              +5s
                            </button>
                            <span className="truncate text-stone-500">
                              {(() => {
                                const i = infoAt(composerTs);
                                return [
                                  i.seg?.label,
                                  i.seg?.title,
                                  i.section ? `· ${i.section.lm.label}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(" ");
                              })()}
                            </span>
                          </div>
                          <textarea
                            rows={2}
                            autoFocus
                            value={composerBody}
                            onChange={(e) => setComposerBody(e.target.value)}
                            placeholder="What do you hear at this moment?"
                            className="w-full px-2.5 py-2 rounded-lg bg-black/30 border border-white/10 text-xs resize-none focus:outline-none focus:border-[#d4af6a]/60"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1">
                              {REFLECTION_CATEGORIES.map((c) => (
                                <FilterChip
                                  key={c.id}
                                  active={composerCat === c.id}
                                  onClick={() => setComposerCat(c.id)}
                                  dot={c.dotColor}
                                >
                                  {c.shortLabel}
                                </FilterChip>
                              ))}
                            </div>
                            <button
                              type="submit"
                              disabled={composerSaving || composerBody.trim().length < 2}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#d4af6a] text-[#11100e] text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                            >
                              <Send className="w-3 h-3" />
                              Post
                            </button>
                          </div>
                          {composerError && (
                            <p className="text-[11px] text-rose-400">{composerError}</p>
                          )}
                        </form>
                      )}
                    </div>
                  )}

                  {/* List */}
                  {visibleNotes.length === 0 ? (
                    <p className="text-xs text-stone-500 py-4">
                      No comments here yet.
                    </p>
                  ) : (
                    <ul className="space-y-px">
                      {visibleNotes.slice(0, notesLimit).map((r) => {
                        const meta = getReflectionCategoryMeta(r.category);
                        const isOpen = expandedNoteId === r.id;
                        return (
                          <li
                            key={r.id}
                            className={`group flex gap-2.5 px-2 py-1.5 rounded-lg transition-colors ${
                              highlightNoteId === r.id ? "bg-[#d4af6a]/[0.08]" : "hover:bg-white/[0.03]"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => seekTo(r.timestamp_seconds, true)}
                              className="font-mono text-[11px] text-stone-500 hover:text-[#d4af6a] pt-px w-10 text-left shrink-0 cursor-pointer"
                              title="Jump to this moment"
                            >
                              {formatClock(r.timestamp_seconds)}
                            </button>
                            <div className="flex-1 min-w-0">
                              <button
                                type="button"
                                onClick={() => setExpandedNoteId(isOpen ? null : r.id)}
                                className={`text-left text-xs text-stone-200 leading-relaxed cursor-pointer ${
                                  isOpen ? "" : "line-clamp-2"
                                }`}
                              >
                                {r.body}
                              </button>
                              <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-stone-500">
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: meta.dotColor }}
                                  title={meta.label}
                                />
                                {r.author.handle ? (
                                  <Link
                                    href={`/musicians/${r.author.handle}`}
                                    className="hover:text-stone-300"
                                  >
                                    {r.author.display_name}
                                  </Link>
                                ) : (
                                  <span>{r.author.display_name}</span>
                                )}
                                {r.instrument_tag && <span>· {r.instrument_tag}</span>}
                                {(r.replies?.length ?? 0) > 0 && (
                                  <span>· {r.replies!.length} repl{r.replies!.length === 1 ? "y" : "ies"}</span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!signedIn}
                              onClick={() => void handleToggleLike(r.id)}
                              className={`self-start inline-flex items-center gap-0.5 text-[10.5px] pt-px cursor-pointer disabled:cursor-default ${
                                r.liked_by_me ? "text-rose-400" : "text-stone-600 hover:text-stone-300"
                              }`}
                            >
                              <Heart className={`w-3 h-3 ${r.liked_by_me ? "fill-current" : ""}`} />
                              {r.like_count > 0 && r.like_count}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {visibleNotes.length > notesLimit && (
                    <button
                      type="button"
                      onClick={() => setNotesLimit((n) => n + 60)}
                      className="mt-2 text-[11px] text-stone-500 hover:text-stone-300 cursor-pointer"
                    >
                      Show more ({visibleNotes.length - notesLimit})
                    </button>
                  )}
                </section>
              </div>
            </div>
          </div>
        )}

        {/* ---------- Hierarchical timeline ---------- */}
        {hasTimeline && (
          <div className="max-w-7xl mx-auto px-4 pt-2.5">
            <div
              className="relative select-none"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                setHover({ pct: ratio * 100, sec: ratio * dur });
              }}
              onMouseLeave={() => setHover(null)}
            >
              {/* Organic Avatar -> Comic Speech Bubble -> Minimize -> Fade Out (one at a time, nothing on timeline by default) */}
              {bubble && noteMode !== "off" && (() => {
                const posPct = Math.min(88, Math.max(12, pct(bubble.ref.timestamp_seconds)));
                const catMeta = getReflectionCategoryMeta(bubble.ref.category);
                const isOpen = bubble.phase === "open";
                const isOut = bubble.phase === "out";
                const initials = bubble.ref.author.display_name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w.charAt(0).toUpperCase())
                  .join("");
                return (
                  <div
                    key={`comic-${bubble.ref.id}`}
                    className="absolute bottom-full mb-2.5 z-30 -translate-x-1/2 flex flex-col items-center pointer-events-auto"
                    style={{ left: `${posPct}%` }}
                    onMouseEnter={() => {
                      bubbleHoverRef.current = true;
                      if (bubble.phase === "minimize") {
                        setBubble((b) =>
                          b ? { ...b, phase: "open", openedAt: Date.now() } : b
                        );
                      }
                    }}
                    onMouseLeave={() => {
                      bubbleHoverRef.current = false;
                    }}
                  >
                    {/* Comic Speech Bubble (expands from avatar, minimizes back into avatar) */}
                    <div
                      className={`origin-bottom transition-all duration-300 ease-out mb-2 ${
                        isOpen
                          ? "opacity-100 scale-100 translate-y-0 pointer-events-auto"
                          : "opacity-0 scale-50 translate-y-3 pointer-events-none"
                      }`}
                    >
                      <div className="relative w-64 sm:w-72 rounded-2xl bg-[#1e1b17]/95 backdrop-blur-md ring-1 ring-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.55)] px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2 mb-1 text-[10px]">
                          <span className="font-semibold text-stone-200 truncate">
                            {bubble.ref.author.display_name}
                          </span>
                          <span className="inline-flex items-center gap-1 text-stone-400 shrink-0">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: catMeta.dotColor }}
                            />
                            {catMeta.shortLabel}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openNotesAt(
                              [
                                bubble.ref.timestamp_seconds - 8,
                                bubble.ref.timestamp_seconds + 8,
                              ],
                              bubble.ref.id
                            )
                          }
                          className="block w-full text-left text-[12px] leading-snug text-[#f3efe6] line-clamp-3 hover:line-clamp-none cursor-pointer"
                        >
                          {bubble.ref.body}
                        </button>
                        <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-stone-500">
                          <span>
                            {formatClock(bubble.ref.timestamp_seconds)}
                            {bubble.more > 0 && ` · +${bubble.more} more`}
                          </span>
                          <button
                            type="button"
                            disabled={!signedIn}
                            onClick={() => void handleToggleLike(bubble.ref.id)}
                            className={`inline-flex items-center gap-1 cursor-pointer disabled:cursor-default ${
                              bubble.ref.liked_by_me
                                ? "text-rose-400"
                                : "hover:text-stone-200"
                            }`}
                          >
                            <Heart
                              className={`w-3 h-3 ${
                                bubble.ref.liked_by_me ? "fill-current" : ""
                              }`}
                            />
                            {bubble.ref.like_count}
                          </button>
                        </div>
                        {/* Comic speech-bubble pointer tail */}
                        <span
                          aria-hidden="true"
                          className="absolute left-1/2 -bottom-[5px] -translate-x-1/2 w-2.5 h-2.5 rotate-45 bg-[#1e1b17] border-r border-b border-white/15"
                        />
                      </div>
                    </div>

                    {/* Pop-up Musician Avatar */}
                    <button
                      type="button"
                      onClick={() =>
                        openNotesAt(
                          [
                            bubble.ref.timestamp_seconds - 8,
                            bubble.ref.timestamp_seconds + 8,
                          ],
                          bubble.ref.id
                        )
                      }
                      title={`${bubble.ref.author.display_name} at ${formatClock(
                        bubble.ref.timestamp_seconds
                      )}`}
                      className={`w-8 h-8 rounded-full overflow-hidden flex items-center justify-center bg-[#1e1b17] shadow-lg ring-2 cursor-pointer transition-transform hover:scale-110 ${
                        isOut ? "opus-avatar-out" : "opus-avatar-pop"
                      }`}
                      style={{ boxShadow: `0 0 0 2px ${catMeta.dotColor}, 0 6px 16px rgba(0,0,0,0.5)` }}
                    >
                      {bubble.ref.author.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={bubble.ref.author.avatar_url}
                          alt={bubble.ref.author.display_name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span
                          className="text-[11px] font-bold tracking-tight"
                          style={{ color: catMeta.dotColor }}
                        >
                          {initials || "♪"}
                        </span>
                      )}
                    </button>
                  </div>
                );
              })()}

              {/* Hover tooltip */}
              {hover && hoverInfo && !bubble && (
                <div
                  className="absolute bottom-full mb-2 z-20 -translate-x-1/2 pointer-events-none whitespace-nowrap rounded-md bg-black/85 ring-1 ring-white/10 px-2 py-1 text-[10.5px] text-stone-300"
                  style={{ left: `${Math.min(94, Math.max(6, hover.pct))}%` }}
                >
                  <span className="font-mono text-[#f3dfae]">{formatClock(hover.sec)}</span>
                  {hoverInfo.seg && (
                    <span style={{ color: hoverInfo.seg.color }}>
                      {" "}· {hoverInfo.seg.label} {hoverInfo.seg.title}
                    </span>
                  )}
                  {hoverInfo.section && <span> · {hoverInfo.section.lm.label}</span>}
                  {hoverInfo.letter && <span> · [{hoverInfo.letter.lm.rehearsal_mark}]</span>}
                  {hoverBinCount > 0 && noteMode !== "off" && (
                    <span className="text-stone-500"> · {hoverBinCount} comment{hoverBinCount === 1 ? "" : "s"}</span>
                  )}
                </div>
              )}

              {/* Tier 1 — Movements (colored bands, primary) */}
              <div
                role="slider"
                aria-label="Playback position"
                aria-valuemin={0}
                aria-valuemax={dur}
                aria-valuenow={currentTimeSeconds}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") nudge(5);
                  if (e.key === "ArrowLeft") nudge(-5);
                }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                  seekTo(Math.round(ratio * dur), true);
                }}
                className="relative h-5 rounded-md overflow-hidden cursor-pointer bg-white/[0.03]"
              >
                {/* base (unplayed) */}
                {segments.map((s) => (
                  <div
                    key={`b-${s.key}`}
                    className="absolute inset-y-0 border-r border-[#12110f]"
                    style={{
                      left: `${pct(s.start)}%`,
                      width: `${pct(s.end) - pct(s.start)}%`,
                      backgroundColor: s.color,
                      opacity: live.seg?.key === s.key ? 0.28 : 0.16,
                    }}
                  />
                ))}
                {/* played */}
                <div
                  className="absolute inset-0 transition-[clip-path] duration-300 ease-linear"
                  style={{ clipPath: `inset(0 ${100 - progressPct}% 0 0)` }}
                >
                  {segments.map((s) => (
                    <div
                      key={`p-${s.key}`}
                      className="absolute inset-y-0 border-r border-[#12110f]"
                      style={{
                        left: `${pct(s.start)}%`,
                        width: `${pct(s.end) - pct(s.start)}%`,
                        backgroundColor: s.color,
                        opacity: 0.85,
                      }}
                    />
                  ))}
                </div>
                {/* labels */}
                {segments.map((s) => {
                  const w = pct(s.end) - pct(s.start);
                  if (w < 6) return null;
                  return (
                    <span
                      key={`l-${s.key}`}
                      className="absolute inset-y-0 flex items-center px-2 text-[10.5px] font-medium text-white/90 mix-blend-luminosity pointer-events-none truncate"
                      style={{ left: `${pct(s.start)}%`, width: `${w}%` }}
                    >
                      {s.label && <span className="font-serif font-bold mr-1">{s.label}</span>}
                      <span className="truncate opacity-90">{s.title}</span>
                    </span>
                  );
                })}
                {/* playhead */}
                <span
                  className="absolute top-0 bottom-0 w-[2px] bg-white shadow-[0_0_6px_rgba(255,255,255,0.7)] pointer-events-none"
                  style={{ left: `calc(${progressPct}% - 1px)` }}
                />
              </div>

              {/* Tier 2 — Sections */}
              {sectionMarks.length > 0 && (
                <div className="relative h-4 mt-1">
                  {sectionMarks.map((t, i) => {
                    const left = pct(t.sec);
                    const next = sectionMarks[i + 1];
                    const room = (next ? pct(next.sec) : 100) - left;
                    const isActive = live.section?.lm.id === t.lm.id;
                    const color =
                      (t.lm.movement_id && colorByMovementId.get(t.lm.movement_id)) || "#a8a29e";
                    return (
                      <button
                        key={`s-${t.lm.id}`}
                        type="button"
                        onClick={() => seekTo(t.sec, true)}
                        title={`${t.lm.label} · ${formatClock(t.sec)}`}
                        className="absolute top-0 h-full flex items-center gap-1 cursor-pointer group/sec"
                        style={{ left: `${left}%`, maxWidth: `${Math.max(1, room)}%` }}
                      >
                        <span
                          className="w-px h-full shrink-0"
                          style={{ backgroundColor: color, opacity: isActive ? 1 : 0.5 }}
                        />
                        {room > 7 && (
                          <span
                            className={`hidden sm:block truncate text-[10px] leading-none ${
                              isActive ? "text-stone-100" : "text-stone-500 group-hover/sec:text-stone-300"
                            }`}
                          >
                            {t.lm.label}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Tier 3 — Rehearsal letters / numbers */}
              {letterMarks.length > 0 && (
                <div className="relative h-4 mt-0.5">
                  {letterMarks.map((t) => {
                    const isActive = live.letter?.lm.id === t.lm.id;
                    return (
                      <button
                        key={`r-${t.lm.id}`}
                        type="button"
                        onClick={() => seekTo(t.sec, true)}
                        title={`[${t.lm.rehearsal_mark}] ${t.lm.label} · ${formatClock(t.sec)}`}
                        className={`absolute top-0 -translate-x-1/2 h-[14px] min-w-[14px] px-[3px] rounded-[3px] border font-serif font-bold text-[9px] leading-[12px] text-center cursor-pointer transition-colors ${
                          isActive
                            ? "border-stone-200 bg-stone-100 text-[#11100e]"
                            : "border-stone-600 text-stone-400 hover:border-stone-300 hover:text-stone-200"
                        }`}
                        style={{ left: `${pct(t.sec)}%` }}
                      >
                        {t.lm.rehearsal_mark}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ---------- Transport row ---------- */}
        <div className="max-w-7xl mx-auto px-4 py-2 flex items-center gap-3">
          {isYt && (
            <div className="flex items-center gap-0.5 shrink-0">
              <IconBtn title="Back 15s" onClick={() => nudge(-15)}>
                <RotateCcw className="w-3.5 h-3.5" />
              </IconBtn>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="w-9 h-9 rounded-full bg-[#f3efe6] text-[#11100e] flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <IconBtn title="Forward 15s" onClick={() => nudge(15)}>
                <RotateCw className="w-3.5 h-3.5" />
              </IconBtn>
            </div>
          )}

          {/* Now playing readout */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[13px] min-w-0">
              {live.seg && isYt ? (
                <>
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: live.seg.color }} />
                  {live.seg.label && (
                    <span className="font-serif font-bold shrink-0" style={{ color: live.seg.color }}>
                      {live.seg.label}
                    </span>
                  )}
                  <span className="truncate text-[#f3efe6]">{live.seg.title}</span>
                  {live.section && (
                    <span className="hidden md:inline truncate text-stone-400">
                      <span className="text-stone-600 mx-1">›</span>
                      {live.section.lm.label}
                    </span>
                  )}
                  {live.letter && (
                    <span className="hidden md:inline-flex items-center justify-center min-w-[16px] h-4 px-1 ml-1 rounded-[3px] border border-stone-500 font-serif font-bold text-[9.5px] text-stone-300 shrink-0">
                      {live.letter.lm.rehearsal_mark}
                    </span>
                  )}
                </>
              ) : (
                <span className="truncate text-[#f3efe6]">{track.label}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-stone-500 min-w-0">
              <Link href={`/works/${track.workSlug}`} className="truncate hover:text-stone-300">
                {track.composerName ? `${track.composerName} · ` : ""}
                {track.workTitle}
              </Link>
              <span className="hidden sm:inline truncate">· {track.label}</span>
            </div>
          </div>

          {isYt && dur > 0 && (
            <span className="hidden sm:block font-mono text-[11px] text-stone-400 tabular-nums shrink-0">
              {formatClock(currentTimeSeconds)} <span className="text-stone-600">/ {formatClock(dur)}</span>
            </span>
          )}

          {/* Actions */}
          <div className="flex items-center gap-0.5 shrink-0">
            {isYt && (
              <>
                <IconBtn
                  title={NOTE_MODE_META[noteMode].label}
                  onClick={cycleNoteMode}
                  active={noteMode !== "off"}
                >
                  <span className="relative">
                    <MessageSquare className="w-4 h-4" />
                    {noteMode === "off" && (
                      <span className="absolute inset-0 flex items-center justify-center">
                        <span className="block w-5 h-px bg-current rotate-45" />
                      </span>
                    )}
                    {noteMode === "lively" && (
                      <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#d4af6a]" />
                    )}
                  </span>
                </IconBtn>
                <IconBtn title="Comment at this moment" onClick={openComposer}>
                  <MessageSquarePlus className="w-4 h-4" />
                </IconBtn>
              </>
            )}

            <IconBtn
              title={panelOpen ? "Hide structure & comments" : "Show structure & comments"}
              onClick={() => setPanelOpen((v) => !v)}
              active={panelOpen}
            >
              {panelOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            </IconBtn>

            {/* More menu */}
            <div className="relative">
              <IconBtn title="More" onClick={() => setMoreOpen((v) => !v)} active={moreOpen}>
                <MoreHorizontal className="w-4 h-4" />
              </IconBtn>
              {moreOpen && (
                <div
                  className="absolute right-0 bottom-full mb-2 w-52 rounded-xl bg-[#1c1a17] ring-1 ring-white/10 shadow-2xl p-1.5 text-xs"
                  onMouseLeave={() => setMoreOpen(false)}
                >
                  <p className="px-2 pt-1 pb-1.5 text-[10px] uppercase tracking-[0.14em] text-stone-500">
                    Listen on
                  </p>
                  {ytId && (
                    <MenuItem active={track.platform === "youtube"} onClick={() => switchPlatform("youtube")}>
                      YouTube
                    </MenuItem>
                  )}
                  {appleEmbed && (
                    <MenuItem active={track.platform === "apple"} onClick={() => switchPlatform("apple")}>
                      Apple Music
                    </MenuItem>
                  )}
                  {spotifyEmbed && (
                    <MenuItem active={track.platform === "spotify"} onClick={() => switchPlatform("spotify")}>
                      Spotify
                    </MenuItem>
                  )}
                  {isYt && (
                    <>
                      <div className="my-1 h-px bg-white/[0.06]" />
                      <MenuItem onClick={() => setVideoExpanded(!videoExpanded)}>
                        <span className="inline-flex items-center gap-2">
                          {videoExpanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                          {videoExpanded ? "Smaller video" : "Larger video"}
                        </span>
                      </MenuItem>
                      <MenuItem
                        onClick={() => {
                          setPanelOpen(true);
                          setMobileTab("structure");
                          setSyncMode(true);
                          setMoreOpen(false);
                        }}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Timer className="w-3 h-3" />
                          Sync landmark timings
                        </span>
                      </MenuItem>
                    </>
                  )}
                </div>
              )}
            </div>

            {dockCompact && (
              <IconBtn title="Back to the slim player" onClick={() => setCompactOpen(false)}>
                <Minimize2 className="w-4 h-4" />
              </IconBtn>
            )}

            <IconBtn title="Close player" onClick={closePlayer}>
              <X className="w-4 h-4" />
            </IconBtn>
          </div>
        </div>
        </>
        )}
      </div>
    </div>
    </>
  );
}

/**
 * The dock while the score viewer is open: a hairline timeline along the
 * bottom edge with a small play button. Hover (or tap) reveals what's playing
 * and, under the cursor, where that point of the timeline is.
 */
function HairlineDock({
  isYt,
  isPlaying,
  onTogglePlay,
  trackLabel,
  segments,
  infoAt,
  time,
  dur,
  onSeek,
  onExpand,
}: {
  isYt: boolean;
  isPlaying: boolean;
  onTogglePlay: () => void;
  trackLabel: string;
  segments: Segment[];
  infoAt: (sec: number) => { seg: Segment | null; section: TimedLandmark | null; letter: TimedLandmark | null };
  time: number;
  dur: number;
  onSeek: (sec: number) => void;
  onExpand: () => void;
}) {
  const [peek, setPeek] = useState(false);
  const [hover, setHover] = useState<{ x: number; sec: number } | null>(null);
  useEffect(() => {
    if (!peek) return;
    const t = window.setTimeout(() => setPeek(false), 4000);
    return () => window.clearTimeout(t);
  }, [peek]);
  const progress = dur > 0 ? Math.min(1, Math.max(0, time / dur)) : 0;
  const now = infoAt(time);
  const at = hover ? infoAt(hover.sec) : null;
  const color = now.seg?.color ?? "#d4af6a";
  const describe = (i: ReturnType<typeof infoAt>) =>
    [
      i.seg ? `${i.seg.label ? `${i.seg.label} ` : ""}${i.seg.title}` : null,
      i.section ? i.section.lm.label : null,
      i.letter?.lm.rehearsal_mark ? `[${i.letter.lm.rehearsal_mark}]` : null,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div
      className="group relative h-9"
      data-peek={peek || undefined}
    >
      {/* Details: fade in on hover, focus or tap */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-full flex justify-start pl-2.5 pr-3 pb-1 opacity-0 translate-y-1 transition-[opacity,transform] duration-200 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:translate-y-0 group-data-[peek]:opacity-100 group-data-[peek]:translate-y-0 ${
          hover ? "!opacity-0" : ""
        }`}
      >
        <div className="max-w-[min(640px,100%)] flex items-center gap-2 rounded-full bg-[#12110f]/92 backdrop-blur-md ring-1 ring-white/[0.08] px-3 py-1 text-[11.5px] shadow-xl">
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
          <span className="truncate text-stone-200">{describe(now) || trackLabel}</span>
          <span className="hidden sm:inline truncate text-stone-500">{trackLabel}</span>
          {isYt && dur > 0 && (
            <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-stone-400">
              {formatClock(time)} <span className="text-stone-600">/ {formatClock(dur)}</span>
            </span>
          )}
        </div>
      </div>

      {/* Quiet fade so the controls read over the score */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 to-transparent" />

      <div className="relative h-full flex items-center gap-2.5 pl-2.5 pr-1.5">
        {isYt && (
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? "Pause" : "Play"}
            className="w-6 h-6 shrink-0 rounded-full bg-[#f3efe6]/90 hover:bg-[#f3efe6] text-[#11100e] flex items-center justify-center shadow-md cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-px" />}
          </button>
        )}

        {isYt && dur > 0 ? (
          <div
            role="slider"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(dur)}
            aria-valuenow={Math.round(time)}
            aria-valuetext={`${formatClock(time)}${describe(now) ? ` · ${describe(now)}` : ""}`}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") onSeek(Math.min(dur, time + 5));
              if (e.key === "ArrowLeft") onSeek(Math.max(0, time - 5));
            }}
            onMouseLeave={() => setHover(null)}
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
              setHover({ x: ratio, sec: ratio * dur });
            }}
            onClick={(e) => {
              // First tap on a touch screen only reveals the details
              if (!peek && e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === "touch") {
                setPeek(true);
                return;
              }
              const r = e.currentTarget.getBoundingClientRect();
              onSeek(Math.round(((e.clientX - r.left) / r.width) * dur));
            }}
            className="relative flex-1 min-w-0 h-full flex items-center cursor-pointer"
          >
            <div className="relative w-full h-[3px] group-hover:h-[5px] rounded-full overflow-hidden bg-white/[0.12] transition-[height] duration-150">
              {segments.map((sg) => (
                <div
                  key={sg.key}
                  className="absolute inset-y-0 opacity-45"
                  style={{ left: `${(sg.start / dur) * 100}%`, width: `${((sg.end - sg.start) / dur) * 100}%`, backgroundColor: sg.color }}
                />
              ))}
              <div className="absolute inset-y-0 left-0 bg-[#f3efe6]/85" style={{ width: `${progress * 100}%` }} />
            </div>
            {hover && at && (
              <div
                className="pointer-events-none absolute bottom-full mb-1 whitespace-nowrap rounded-md bg-[#1c1a17]/95 ring-1 ring-white/10 px-2 py-1 text-[10.5px] shadow-xl"
                style={{
                  left: `${hover.x * 100}%`,
                  transform: `translateX(${hover.x < 0.15 ? "0" : hover.x > 0.85 ? "-100%" : "-50%"})`,
                }}
              >
                <span className="font-mono tabular-nums text-[#e3c27d]">{formatClock(hover.sec)}</span>
                {describe(at) && <span className="ml-1.5 text-stone-300">{describe(at)}</span>}
              </div>
            )}
          </div>
        ) : (
          <span className="flex-1 min-w-0 truncate text-[11px] text-stone-400">{trackLabel}</span>
        )}

        <button
          type="button"
          onClick={onExpand}
          title="Show the full player"
          aria-label="Show the full player"
          className="w-6 h-6 shrink-0 rounded-full text-stone-400 hover:text-stone-100 hover:bg-white/10 flex items-center justify-center opacity-60 group-hover:opacity-100 cursor-pointer"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Small primitives                                                    */
/* ------------------------------------------------------------------ */

function IconBtn({
  children,
  title,
  onClick,
  active = false,
}: {
  children: React.ReactNode;
  title: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`p-2 rounded-lg transition-colors cursor-pointer ${
        active ? "text-[#f3efe6] bg-white/[0.06]" : "text-stone-400 hover:text-[#f3efe6] hover:bg-white/[0.05]"
      }`}
    >
      {children}
    </button>
  );
}

function FilterChip({
  children,
  active,
  onClick,
  dot,
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
  dot?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] cursor-pointer transition-colors ${
        active ? "bg-white/[0.1] text-[#f3efe6]" : "text-stone-500 hover:text-stone-300"
      }`}
    >
      {dot && <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: dot }} />}
      {children}
    </button>
  );
}

function MenuItem({
  children,
  onClick,
  active = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-left text-stone-300 hover:bg-white/[0.05] cursor-pointer"
    >
      {children}
      {active && <Check className="w-3 h-3 text-[#d4af6a]" />}
    </button>
  );
}

function TapButton({ stamped, onTap }: { stamped: boolean; onTap: () => void }) {
  return (
    <button
      type="button"
      onClick={onTap}
      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 cursor-pointer transition-colors ${
        stamped ? "bg-emerald-500 text-white" : "bg-[#d4af6a]/15 text-[#e5c27b] hover:bg-[#d4af6a]/30"
      }`}
    >
      {stamped ? "Saved" : "Tap"}
    </button>
  );
}

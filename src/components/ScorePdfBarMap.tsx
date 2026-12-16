"use client";

/**
 * Bar map for the PDF score viewer: where each bar of a movement sits on the
 * PDF, kept in step with a MusicXML measure list (repeats, endings and holds
 * included), plus bar timings for the playing recording. Gives the viewer a
 * bar-by-bar playhead, click-a-bar seeking and page turns that follow the music.
 *
 * Admins build the map (find barlines, fix boxes, pin printed numbers, mark
 * repeats and pauses) and sync it to a recording (tap downbeats, slow the
 * recording down, drag bar edges on a timing strip); everyone else sees the result.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  ChevronDown,
  FileMusic,
  Keyboard,
  ListMusic,
  Loader2,
  Minus,
  MoreHorizontal,
  Pause,
  PenLine,
  Pin,
  Play,
  Plus,
  Redo2,
  ScanLine,
  Scissors,
  Timer,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { partLabel } from "@/lib/score-parts";
import { supabase } from "@/lib/supabase";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";
import { analyzePdfPageNotation } from "@/lib/pdf-note-snap";
import { analyzeAudioFile, estimateOffset, nearestOnset, type LocalAudioAnalysis } from "@/lib/local-audio";
import {
  normalizeRests,
  restGroup,
  splitRest,
  barAtTime,
  barBoxesFromNotation,
  buildBarTimeline,
  fitToAnchors,
  makeJoinTest,
  measuresFromCount,
  measuresFromMusicXml,
  mergeBoxes,
  passLabel,
  positionOf,
  readMusicXmlFile,
  removeTap,
  repeatSections,
  splitBox,
  timeAtBar,
  upsertTap,
  COUNTED_SOURCE,
  OPEN_COUNT_SOURCE,
  resizeMeasures,
  type BarBox,
  type BarMeasure,
  type BarSyncPoint,
  type BarTimeline,
  type RecordingBarSyncRow,
  type ScoreBarMapRow,
} from "@/lib/score-bar-map";
import { glyphTemplates } from "@/lib/pdf-printed-marks";
import { countRestBars, cutRests, putRestsIn } from "@/lib/score-rests";

interface BarMapPdfPage {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: {
    canvas: HTMLCanvasElement;
    canvasContext?: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }) => { promise: Promise<void> };
}
interface BarMapPdfDoc {
  numPages: number;
  getPage: (n: number) => Promise<BarMapPdfPage>;
}

interface Draft {
  movement: number;
  measures: BarMeasure[];
  source: string | null;
  /** Every candidate bar box in reading order across the PDF */
  boxes: BarBox[];
  /** Index in `boxes` where the movement's first measure starts */
  start: number;
  /** Counting on the page: the list covers every box until the last bar is marked */
  open?: boolean;
  dirty: boolean;
}

/** While the count is open, the list is as long as the boxes from bar 1 on. */
function fitOpenCount(d: Draft | null): Draft | null {
  if (!d?.open) return d;
  const measures = resizeMeasures(d.measures, d.boxes.length - d.start);
  return measures === d.measures ? d : { ...d, measures, open: measures.length > 0 };
}

const countOf = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const listOf = (v: number[]) => (v.length < 2 ? v.join("") : `${v.slice(0, -1).join(", ")} and ${v[v.length - 1]}`);
const isCounted = (d: Draft) => d.source === COUNTED_SOURCE || d.source === OPEN_COUNT_SOURCE;

interface SyncSession {
  taps: BarSyncPoint[];
  /** Repeats this recording leaves out (keys from repeatSections) */
  skip: string[];
  /** Play positions tapped in this session, newest last (for undo) */
  history: number[];
  dirty: boolean;
}

// ---------------------------------------------------------------------------
// Highlight settings (per person, kept in this browser)

export type HighlightStyle = "line" | "underline" | "wash" | "line-wash" | "box";
export interface HighlightSettings {
  style: HighlightStyle;
  tone: "gold" | "ink";
  /** 0.2 – 1 */
  strength: number;
  /** Line thickness in px, 1 – 4 */
  thickness: number;
  /** The line glides through the bar with the music */
  glide: boolean;
  showNumber: boolean;
}
const DEFAULT_HIGHLIGHT: HighlightSettings = {
  style: "line",
  tone: "gold",
  strength: 0.6,
  thickness: 2,
  glide: true,
  showNumber: true,
};
const HIGHLIGHT_KEY = "opus_bar_highlight_v1";
/** Brand gold and stone-700 ink, as rgb triplets for alpha mixing */
const TONE_RGB: Record<HighlightSettings["tone"], string> = {
  gold: "212,175,106",
  ink: "68,64,60",
};

function useHighlightSettings() {
  const [settings, setSettings] = useState<HighlightSettings>(DEFAULT_HIGHLIGHT);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(HIGHLIGHT_KEY);
      if (raw) setSettings({ ...DEFAULT_HIGHLIGHT, ...(JSON.parse(raw) as Partial<HighlightSettings>) });
    } catch {
      // ignore
    }
  }, []);
  const update = useCallback((patch: Partial<HighlightSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(HIGHLIGHT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);
  return [settings, update] as const;
}

function sameLine(a: BarBox, b: BarBox) {
  if (a.p !== b.p) return false;
  const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return overlap > 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r4 = (v: number) => Math.round(v * 10000) / 10000;

export interface UseScorePdfBarMapOptions {
  workId: number;
  scoreFileId: number | null;
  partName: string | null;
  isAdmin: boolean;
  userId: string | null;
  pdfDoc: BarMapPdfDoc | null;
  numPages: number;
  currentPage: number;
  pageOffset: number;
  autoFollow: boolean;
  setCurrentPage: (page: number) => void;
  toast: (message: string) => void;
}

export function useScorePdfBarMap(opts: UseScorePdfBarMapOptions) {
  const {
    workId,
    scoreFileId,
    partName,
    isAdmin,
    userId,
    pdfDoc,
    numPages,
    currentPage,
    pageOffset,
    autoFollow,
    setCurrentPage,
    toast,
  } = opts;
  const player = useGlobalPlayer();
  const playingThisWork = player.track?.workId === workId;
  const recordingId = playingThisWork ? (player.track?.recordingId ?? null) : null;

  const [highlight, setHighlight] = useHighlightSettings();
  const [maps, setMaps] = useState<Record<number, ScoreBarMapRow>>({});
  const [syncs, setSyncs] = useState<Record<number, RecordingBarSyncRow>>({});
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [followBars, setFollowBars] = useState(false);
  const [movement, setMovement] = useState(1);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const setDraft = useCallback((next: Draft | null | ((d: Draft | null) => Draft | null)) => {
    setDraftState((d) => fitOpenCount(typeof next === "function" ? next(d) : next));
  }, []);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [splitArmed, setSplitArmed] = useState(false);
  const [detecting, setDetecting] = useState<{ done: number; total: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [sync, setSync] = useState<SyncSession | null>(null);
  const [cursor, setCursorState] = useState(0);
  // Taps can come faster than renders: read and move the cursor through a ref
  const cursorRef = useRef(0);
  const setCursor = useCallback((next: number | ((c: number) => number)) => {
    const value = typeof next === "function" ? next(cursorRef.current) : next;
    cursorRef.current = value;
    setCursorState(value);
  }, []);
  const [active, setActive] = useState<{ pos: number; index: number; k: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workMovements, setWorkMovements] = useState<{ number: number; label: string }[]>([]);
  const [deleteAsk, setDeleteAsk] = useState(false);

  // ---- A local copy of the recording, for the sync editor only (never uploaded) ----
  const [localAudio, setLocalAudio] = useState<(LocalAudioAnalysis & { offset: number; how: string }) | null>(null);
  const [localLoading, setLocalLoading] = useState(false);
  const [useLocal, setUseLocal] = useState(true);
  const [localPlaying, setLocalPlaying] = useState(false);
  const [localRate, setLocalRate] = useState(1);
  const [snapToAttacks, setSnapToAttacks] = useState(true);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const offsetRef = useRef(0);
  const localActive = Boolean(sync && localAudio && useLocal);
  const localActiveRef = useRef(false);
  localActiveRef.current = localActive;
  const clockPlaying = localActive ? localPlaying : player.isPlaying;
  const clockPlayingRef = useRef(false);
  clockPlayingRef.current = clockPlaying;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("work_movements")
        .select("movement_number, title")
        .eq("work_id", workId)
        .order("movement_number");
      if (cancelled || !data) return;
      setWorkMovements(
        data.map((m) => ({ number: m.movement_number, label: `${m.movement_number}. ${m.title}` }))
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [workId]);

  // ---- Load saved maps for this PDF and syncs for the playing recording ----
  useEffect(() => {
    let cancelled = false;
    setMaps({});
    setDraft(null);
    setEditing(false);
    if (!scoreFileId) return;
    (async () => {
      const { data, error: err } = await supabase
        .from("score_file_bar_maps" as never)
        .select("id, score_file_id, movement_number, measures, bars, musicxml_source")
        .eq("score_file_id", scoreFileId);
      if (cancelled) return;
      if (err) {
        setUnavailable(
          /relation|does not exist|schema cache/i.test(err.message)
            ? "Bar maps aren't set up in the database yet."
            : err.message
        );
        return;
      }
      setUnavailable(null);
      const next: Record<number, ScoreBarMapRow> = {};
      for (const row of (data ?? []) as unknown as ScoreBarMapRow[]) next[row.movement_number] = row;
      setMaps(next);
      const first = Object.keys(next).map(Number).sort((a, b) => a - b)[0];
      if (first) setMovement(first);
    })();
    return () => {
      cancelled = true;
    };
  }, [scoreFileId]);

  useEffect(() => {
    let cancelled = false;
    setSyncs({});
    setSync(null);
    if (!recordingId) return;
    (async () => {
      // "*" so this keeps working before the settings column exists
      const { data, error: err } = await supabase
        .from("recording_bar_syncs" as never)
        .select("*")
        .eq("recording_id", recordingId);
      if (cancelled || err) return;
      const next: Record<number, RecordingBarSyncRow> = {};
      for (const row of (data ?? []) as unknown as RecordingBarSyncRow[]) next[row.movement_number] = row;
      setSyncs(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [recordingId]);

  // ---- The movement in view: the playing chapter when following, else the picker ----
  const playingMovement =
    playingThisWork && player.activeChapter ? player.activeChapter.movementNumber : null;
  // A movement picked by hand while another one plays holds until the music
  // moves on to the next movement
  const [manualPick, setManualPick] = useState<{ movement: number; whilePlaying: number } | null>(null);
  const followPlaying =
    !editing && !sync && playingMovement !== null && Boolean(maps[playingMovement]) &&
    !(manualPick && manualPick.whilePlaying === playingMovement);
  const shownMovement = followPlaying && playingMovement !== null ? playingMovement : movement;
  const pickMovement = useCallback(
    (n: number) => {
      setMovement(n);
      setManualPick(playingMovement !== null ? { movement: n, whilePlaying: playingMovement } : null);
    },
    [playingMovement]
  );

  const savedMap = maps[shownMovement] ?? null;
  const liveMeasures = useMemo(
    () => (editing && draft ? draft.measures : (savedMap?.measures ?? [])),
    [editing, draft, savedMap]
  );
  const liveBars = useMemo<BarBox[]>(() => {
    if (editing && draft) return draft.boxes.slice(draft.start, draft.start + draft.measures.length);
    return savedMap?.bars ?? [];
  }, [editing, draft, savedMap]);

  const movementSpan = useMemo(() => {
    if (!playingThisWork) return null;
    const chapters = player.chapters;
    const i = chapters.findIndex((c) => c.movementNumber === shownMovement);
    if (i < 0) return null;
    const end = chapters[i + 1]?.startSeconds ?? player.durationSeconds;
    return end > chapters[i].startSeconds ? { start: chapters[i].startSeconds, end } : null;
  }, [playingThisWork, player.chapters, player.durationSeconds, shownMovement]);

  const savedSync = syncs[shownMovement] ?? null;
  const syncPoints = sync?.taps ?? savedSync?.points ?? null;
  const skipRepeats = useMemo(
    () => sync?.skip ?? savedSync?.settings?.skipRepeats ?? [],
    [sync, savedSync]
  );
  const timeline = useMemo(
    () => buildBarTimeline(liveMeasures, syncPoints, movementSpan, skipRepeats),
    [liveMeasures, syncPoints, movementSpan, skipRepeats]
  );
  const repeats = useMemo(() => repeatSections(liveMeasures), [liveMeasures]);

  // ---- One clock for YouTube or the local file ----
  const ytTime = player.getPlaybackTime;
  const getTime = useCallback(() => {
    const el = audioElRef.current;
    if (localActiveRef.current && el) return el.currentTime + offsetRef.current;
    return ytTime();
  }, [ytTime]);
  const setClockPlaying = useCallback(
    (play: boolean) => {
      const el = audioElRef.current;
      if (localActiveRef.current && el) {
        if (play) void el.play().catch(() => setLocalPlaying(false));
        else el.pause();
        setLocalPlaying(play);
        return;
      }
      player.setPlaying(play);
    },
    [player]
  );
  const seekClock = useCallback(
    (sec: number, play?: boolean) => {
      const el = audioElRef.current;
      if (localActiveRef.current && el) {
        el.currentTime = clamp(sec - offsetRef.current, 0, Number.isFinite(el.duration) ? el.duration : 1e9);
        if (play) {
          void el.play().catch(() => setLocalPlaying(false));
          setLocalPlaying(true);
        }
        return;
      }
      player.seekTo(Math.max(0, sec), play);
    },
    [player]
  );
  const setClockRate = useCallback(
    (rate: number) => {
      const el = audioElRef.current;
      if (localActiveRef.current && el) {
        el.playbackRate = rate;
        setLocalRate(rate);
        return;
      }
      player.setPlaybackRate(rate);
    },
    [player]
  );

  // Hand playback over when the local file takes over the clock, and back
  const prevLocalActive = useRef(false);
  useEffect(() => {
    const el = audioElRef.current;
    if (localActive && !prevLocalActive.current && el) {
      const t = ytTime();
      if (player.isPlaying) player.setPlaying(false);
      el.currentTime = clamp(t - offsetRef.current, 0, Number.isFinite(el.duration) ? el.duration : 1e9);
      el.playbackRate = localRate;
    } else if (!localActive && prevLocalActive.current && el) {
      el.pause();
      player.seekTo(Math.max(0, el.currentTime + offsetRef.current), false);
    }
    prevLocalActive.current = localActive;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localActive]);

  useEffect(
    () => () => {
      audioElRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    },
    []
  );

  // Local file playing: tick the clock so the playhead moves
  const [, setLocalTick] = useState(0);
  useEffect(() => {
    if (!localActive || !localPlaying) return;
    const id = window.setInterval(() => setLocalTick((t) => t + 1), 250);
    return () => window.clearInterval(id);
  }, [localActive, localPlaying]);

  // ---- Bar-by-bar playhead ----
  useEffect(() => {
    if (!timeline || !playingThisWork) {
      setActive(null);
      return;
    }
    const update = () => {
      const hit = barAtTime(timeline, getTime());
      setActive((prev) =>
        prev?.pos === hit?.pos ? prev : hit ? { pos: hit.pos, index: hit.index, k: hit.k } : null
      );
    };
    update();
    if (!clockPlaying) return;
    const id = window.setInterval(update, 80);
    return () => window.clearInterval(id);
  }, [timeline, playingThisWork, clockPlaying, player.currentTimeSeconds, getTime]);
  const activeBar = active?.index ?? null;

  // Turn the page when the sounding bar is on another one
  const lastTurnRef = useRef<number | null>(null);
  useEffect(() => {
    if (!autoFollow || !clockPlaying || activeBar === null || editing) return;
    const box = liveBars[activeBar];
    if (!box) return;
    const target = box.p - pageOffset;
    if (target === currentPage || target < 1 || (numPages && target > numPages)) return;
    if (lastTurnRef.current === active?.pos) return;
    lastTurnRef.current = active?.pos ?? null;
    setCurrentPage(target);
  }, [autoFollow, clockPlaying, activeBar, active, liveBars, pageOffset, currentPage, numPages, editing, setCurrentPage]);

  const goToBarPage = useCallback(
    (index: number) => {
      const box = liveBars[index];
      if (!box) return;
      const target = box.p - pageOffset;
      if (target >= 1 && (!numPages || target <= numPages) && target !== currentPage) setCurrentPage(target);
    },
    [liveBars, pageOffset, numPages, currentPage, setCurrentPage]
  );

  /**
   * Nothing of this work is playing: start the recording with the most bar
   * timings for this movement, right at the clicked bar.
   */
  const startSyncedRecording = useCallback(
    async (index: number, label: string) => {
      const measures = maps[shownMovement]?.measures ?? [];
      const { data: recs } = await supabase.from("work_recordings").select("id").eq("work_id", workId);
      const ids = ((recs ?? []) as { id: number }[]).map((r) => r.id);
      const { data: rows } = ids.length
        ? await supabase
            .from("recording_bar_syncs" as never)
            .select("*")
            .in("recording_id", ids)
            .eq("movement_number", shownMovement)
        : { data: [] };
      const best = ((rows ?? []) as unknown as RecordingBarSyncRow[])
        .filter((r) => Array.isArray(r.points) && r.points.length > 0)
        .sort((a, b) => b.points.length - a.points.length)[0];
      if (!best) {
        toast("No recording of this movement has bar timings yet, so it can't start from a bar.");
        return;
      }
      const tl = buildBarTimeline(measures, best.points, null, best.settings?.skipRepeats ?? []);
      const t = tl ? timeAtBar(tl, index, 0) : null;
      // A second or two early, so the bar isn't clipped
      const start = t === null ? 0 : Math.max(0, t - 1);
      if (!player.launchRecording(workId, best.recording_id, start)) {
        toast(`Open the work page's Listen section to play from bar ${label}.`);
      }
    },
    [maps, shownMovement, workId, player, toast]
  );

  const seekToBar = useCallback(
    (index: number) => {
      const label = liveMeasures[index]?.n ?? String(index + 1);
      if (!playingThisWork) {
        void startSyncedRecording(index, label);
        return;
      }
      const t = timeline ? timeAtBar(timeline, index, getTime()) : null;
      if (t === null) {
        toast("This recording has no timing for that bar yet.");
        return;
      }
      seekClock(Math.max(0, t), true);
    },
    [liveMeasures, playingThisWork, timeline, seekClock, toast, getTime, startSyncedRecording]
  );

  // ---- Admin: building the map ----
  const beginEdit = useCallback(() => {
    const saved = maps[movement];
    setDraft({
      movement,
      measures: saved?.measures ? saved.measures.map((m) => ({ ...m })) : [],
      source: saved?.musicxml_source ?? null,
      boxes: saved?.bars ? saved.bars.map((b) => ({ ...b })) : [],
      start: 0,
      open: saved?.musicxml_source === OPEN_COUNT_SOURCE,
      dirty: false,
    });
    setEditing(true);
    setSelected(null);
    setError(null);
    if (saved) return;
    // Another part of this work has the movement mapped: its bars have the same numbers and repeats
    void (async () => {
      const { data } = await supabase
        .from("score_file_bar_maps" as never)
        .select("measures, musicxml_source, score_files!inner(work_id, part_name, imslp_filename)")
        .eq("score_files.work_id", workId)
        .eq("movement_number", movement)
        .limit(10);
      type PartRow = {
        measures: BarMeasure[];
        musicxml_source: string | null;
        score_files: { part_name: string | null; imslp_filename: string | null };
      };
      // A part still being counted doesn't know its last bar yet
      const row = ((data ?? []) as unknown as PartRow[]).find((x) => x.musicxml_source !== OPEN_COUNT_SOURCE);
      if (!row?.measures?.length) return;
      setDraft((d) =>
        d && d.movement === movement && d.measures.length === 0
          ? { ...d, measures: row.measures.map((m) => ({ ...m })), source: row.musicxml_source }
          : d
      );
      toast(`Using the bar list of ${partLabel(row.score_files)}: ${row.measures.length} bars. Find bars places them on this part.`);
    })();
  }, [maps, movement, workId, toast]);

  const cancelEdit = useCallback(() => {
    setEditing(false);
    setDraft(null);
    setSelected(null);
    setSplitArmed(false);
  }, []);

  const loadMusicXml = useCallback(
    async (file: File) => {
      setError(null);
      try {
        const xml = await readMusicXmlFile(file);
        const { measures, partName: used } = measuresFromMusicXml(xml, partName);
        setDraft((d) =>
          d
            ? {
                ...d,
                measures,
                source: `${file.name}${used ? ` (${used})` : ""}`,
                open: false,
                dirty: true,
              }
            : d
        );
        const reps = repeatSections(measures).length;
        toast(
          `Loaded ${measures.length} bars from ${file.name}${used ? ` · ${used}` : ""}${
            reps ? ` · ${reps} repeat${reps > 1 ? "s" : ""}` : ""
          }.`
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not read that file.");
      }
    },
    [partName, toast]
  );

  const setBarCount = useCallback((count: number) => {
    if (!Number.isFinite(count) || count < 1) return;
    setDraft((d) =>
      d
        ? {
            ...d,
            // Correcting a count keeps the repeats already marked
            measures: isCounted(d) ? resizeMeasures(d.measures, count) : measuresFromCount(count),
            source: COUNTED_SOURCE,
            open: false,
            dirty: true,
          }
        : d
    );
  }, [setDraft]);

  const hasList = Boolean(draft?.measures.length);
  /** Reads the PDF page by page: the bars printed on each, and how many bars each one holds. */
  const scanPages = useCallback(
    async (boxesOf: (found: BarBox[], page: number) => BarBox[]) => {
      if (!pdfDoc) return null;
      const total = pdfDoc.numPages;
      const boxes: BarBox[] = [];
      const counts: (number | null)[] = [];
      setDetecting({ done: 0, total });
      try {
        for (let i = 1; i <= total; i++) {
          const page = await pdfDoc.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: 1600 / Math.max(1, base.width) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          const notation = analyzePdfPageNotation(canvas);
          const own = boxesOf(
            barBoxesFromNotation(
              notation,
              i + pageOffset,
              canvas.height / canvas.width,
              makeJoinTest(pixels, canvas.width, canvas.height)
            ),
            i + pageOffset
          );
          const ink = new Uint8Array(canvas.width * canvas.height);
          for (let k = 0; k < ink.length; k++) {
            if (pixels[k * 4] * 0.299 + pixels[k * 4 + 1] * 0.587 + pixels[k * 4 + 2] * 0.114 < 192) ink[k] = 1;
          }
          const templates = glyphTemplates((w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h }));
          counts.push(
            ...countRestBars(own, { ink, width: canvas.width, height: canvas.height }, notation.staves, notation.notes, templates)
          );
          boxes.push(...own);
          setDetecting({ done: i, total });
          // Let the page breathe between scans
          await new Promise((r) => setTimeout(r, 0));
        }
      } finally {
        setDetecting(null);
      }
      const rests = counts.filter((c) => c !== null && c > 1).length;
      const pages = [...new Set(boxes.filter((_, i) => counts[i] === null).map((b) => b.p - pageOffset))];
      return { boxes, counts, rests, total, unread: pages.length ? ` A long rest on page ${listOf(pages)} has a number I can't read: click it and set its bars.` : "" };
    },
    [pdfDoc, pageOffset]
  );

  const detectBars = useCallback(async () => {
    setError(null);
    const scan = await scanPages((b) => b);
    if (!scan) return;
    const found = cutRests(scan.boxes, scan.counts);
    // Keep the start on the same page and line if one was chosen
    setDraft((d) => {
      if (!d) return d;
      const old = d.boxes[d.start];
      let start = 0;
      if (old) {
        const near = found.findIndex(
          (b) => b.p === old.p && Math.abs(b.y0 - old.y0) < 0.02 && b.x1 > old.x0 + 0.005
        );
        if (near >= 0) start = near;
      }
      return { ...d, boxes: found, start, dirty: true };
    });
    setSelected(null);
    toast(
      `Found ${found.length} bars on ${scan.total} pages${scan.rests ? `, with ${countOf(scan.rests, "long rest")} counted` : ""}.${scan.unread} ${
        hasList
          ? "Click the first box of a line and pin the bar number printed there."
          : "Click the movement's first bar and pin it as 1."
      }`
    );
  }, [scanPages, toast, hasList, setDraft]);

  /** Counts the long rests in bars that are already mapped, and leaves everything else as it is. */
  const detectRests = useCallback(async () => {
    if (!draft?.boxes.length) return;
    setError(null);
    const before = draft.boxes;
    const counts: (number | null)[] = before.map(() => 1);
    const scan = await scanPages((_, page) => before.filter((b) => b.p === page));
    if (!scan) return;
    scan.boxes.forEach((b, i) => (counts[before.indexOf(b)] = scan.counts[i]));
    if (scan.rests) {
      setDraft((d) =>
        // Edited while the pages were read: those counts are for other boxes
        d && d.boxes === before ? { ...d, ...putRestsIn(d.boxes, d.start, d.measures, counts, isCounted(d)), dirty: true } : d
      );
      setSelected(null);
    }
    toast(
      (scan.rests ? `Counted ${countOf(scan.rests, "long rest")}. The bars after them are renumbered.` : "No more long rests found.") + scan.unread
    );
  }, [draft, scanPages, setDraft, toast]);

  const editBoxes = useCallback((fn: (boxes: BarBox[], start: number) => { boxes: BarBox[]; start: number } | null) => {
    setDraft((d) => {
      if (!d) return d;
      const r = fn([...d.boxes], d.start);
      return r ? { ...d, boxes: normalizeRests(r.boxes), start: r.start, dirty: true } : d;
    });
  }, []);

  /** Pin the selected box to a bar number (as printed at a line start) and refit. */
  const pinSelected = useCallback(
    (label: string) => {
      if (selected === null || !draft) return;
      const wanted = label.trim();
      const counting = draft.open || !draft.measures.length;
      let measures = draft.measures;
      let index = measures.findIndex((m) => m.n === wanted);
      if (index < 0 && counting && /^\d{1,4}$/.test(wanted)) {
        // No list yet, or a number past its end: count on from what is there
        if (!measures.length) measures = measuresFromCount(1, wanted === "0" ? 0 : 1);
        const add = Number(wanted) - parseInt(measures[measures.length - 1].n, 10);
        if (add > 0) measures = resizeMeasures(measures, measures.length + add);
        index = measures.findIndex((m) => m.n === String(Number(wanted)));
      }
      if (index < 0) {
        setError(
          counting
            ? "Type the bar's number, for example 1."
            : `This movement's bar list ends at bar ${measures[measures.length - 1].n}, so there is no bar ${wanted}.`
        );
        return;
      }
      const pinnedBefore = draft.boxes.some((b, i) => i < selected && typeof b.a === "number" && b.a < index);
      if (counting && !pinnedBefore && selected < index) {
        setError(`Only ${selected} bars come before this one. Pin the movement's first bar as 1, then pin bar ${wanted}.`);
        return;
      }
      setError(null);
      const pinned = draft.boxes.map((b, i) => {
        if (i === selected) return { ...b, a: index };
        if (b.a === index) return { ...b, a: undefined };
        return b;
      });
      const fitted = fitToAnchors(pinned, draft.start);
      setDraft({
        ...draft,
        ...(counting ? { measures, open: true, source: OPEN_COUNT_SOURCE } : {}),
        boxes: fitted.boxes,
        start: fitted.start,
        dirty: true,
      });
      // Fitting moves boxes around: keep the pinned one selected
      setSelected(fitted.boxes.findIndex((b) => b.a === index));
    },
    [selected, draft, setDraft]
  );

  /** The movement ends on the selected bar; pressed again on the last bar, the count opens again. */
  const toggleLastBar = useCallback(() => {
    if (selected === null || !draft || !isCounted(draft)) return;
    const end = (restGroup(draft.boxes, selected)?.[1] ?? selected) - draft.start;
    if (end < 0) return;
    setError(null);
    if (!draft.open && end === draft.measures.length - 1) {
      setDraft({ ...draft, open: true, source: OPEN_COUNT_SOURCE, dirty: true });
      return;
    }
    const measures = resizeMeasures(draft.measures, end + 1);
    setDraft({ ...draft, measures, open: false, source: COUNTED_SOURCE, dirty: true });
    toast(`The movement ends at bar ${measures[end].n}.`);
  }, [selected, draft, setDraft, toast]);

  const unpinSelected = useCallback(() => {
    if (selected === null) return;
    editBoxes((boxes, start) => {
      boxes[selected] = { ...boxes[selected], a: undefined };
      return fitToAnchors(boxes, start);
    });
  }, [selected, editBoxes]);

  const markStart = useCallback(() => {
    if (draft) pinSelected(draft.measures[0]?.n ?? "1");
  }, [draft, pinSelected]);

  const mergeSelected = useCallback(() => {
    if (selected === null) return;
    editBoxes((boxes, start) => {
      const merged = boxes[selected + 1] ? mergeBoxes(boxes[selected], boxes[selected + 1]) : null;
      if (!merged) return null;
      boxes.splice(selected, 2, merged);
      return { boxes, start: selected < start ? start - 1 : start };
    });
  }, [selected, editBoxes]);

  const removeSelected = useCallback(() => {
    if (selected === null) return;
    editBoxes((boxes, start) => {
      boxes.splice(selected, 1);
      return { boxes, start: selected < start ? start - 1 : Math.min(start, Math.max(0, boxes.length - 1)) };
    });
    setSelected((s) => (s === null ? s : Math.max(0, s - 1)));
  }, [selected, editBoxes]);

  /** A false barline: fold the selected box into a neighbour, or drop it. */
  const deleteSelected = useCallback(
    (mode: "before" | "after" | "remove") => {
      if (selected === null || !draft) return;
      const sel = selected;
      const boxes = [...draft.boxes];
      let start = draft.start;
      let nextSel: number | null = sel;
      if (mode === "before") {
        const merged = sel > 0 ? mergeBoxes(boxes[sel - 1], boxes[sel]) : null;
        if (!merged) {
          setError("The bar before is on another line. Join it to the bar after or remove it.");
          return;
        }
        if (typeof boxes[sel - 1].a !== "number" && typeof boxes[sel].a === "number") merged.a = undefined;
        boxes.splice(sel - 1, 2, merged);
        if (sel <= start) start = Math.max(0, start - 1);
        nextSel = sel - 1;
      } else if (mode === "after") {
        const merged = boxes[sel + 1] ? mergeBoxes(boxes[sel], boxes[sel + 1]) : null;
        if (!merged) {
          setError("The bar after is on another line. Join it to the bar before or remove it.");
          return;
        }
        boxes.splice(sel, 2, merged);
        if (sel + 1 <= start) start = Math.max(0, start - 1);
      } else {
        boxes.splice(sel, 1);
        if (sel < start) start -= 1;
        start = Math.min(start, Math.max(0, boxes.length - 1));
        nextSel = boxes.length ? Math.min(sel, boxes.length - 1) : null;
      }
      setError(null);
      setDraft({ ...draft, boxes, start, dirty: true });
      setSelected(nextSel);
      setDeleteAsk(false);
    },
    [selected, draft]
  );

  /**
   * Joins box `index` with the box after it (a dragged edge pulled across a
   * false barline). The earlier box keeps its pin; later bars renumber.
   */
  const mergePair = useCallback(
    (index: number) => {
      if (!draft) return false;
      const a = draft.boxes[index];
      const b = draft.boxes[index + 1];
      const merged = a && b ? mergeBoxes(a, b) : null;
      if (!merged) return false;
      const boxes = [...draft.boxes];
      boxes.splice(index, 2, merged);
      let start = draft.start;
      if (index + 1 <= start) start = Math.max(0, start - 1);
      setError(null);
      setDraft({ ...draft, boxes, start, dirty: true });
      setSelected(index);
      setDeleteAsk(false);
      return true;
    },
    [draft]
  );

  const splitAt = useCallback(
    (index: number, x: number) => {
      editBoxes((boxes, start) => {
        const parts = boxes[index] ? splitBox(boxes[index], x) : null;
        if (!parts) return null;
        parts[1].a = undefined;
        boxes.splice(index, 1, parts[0], parts[1]);
        return { boxes, start: index < start ? start + 1 : start };
      });
      setSplitArmed(false);
    },
    [editBoxes]
  );

  /**
   * A multi-bar rest: the selected printed box (or the rest it is part of)
   * becomes n bars, cut into n equal slices. n = 1 turns it back into one bar.
   */
  const setRestBars = useCallback(
    (n: number) => {
      if (selected === null || !draft?.boxes[selected]) return;
      const count = Math.max(1, Math.min(200, Math.round(n)));
      const group = restGroup(draft.boxes, selected) ?? [selected, selected];
      const [from, to] = group;
      editBoxes((boxes, start) => {
        const whole = boxes.slice(from, to + 1).reduce<BarBox | null>(
          (acc, b) => (acc ? { ...acc, x1: Math.max(acc.x1, b.x1), x0: Math.min(acc.x0, b.x0) } : { ...b }),
          null
        );
        if (!whole) return null;
        const { r: _r, ri: _ri, ...one } = whole;
        void _r;
        void _ri;
        const next = count > 1 ? splitRest(whole, count) : [one];
        boxes.splice(from, to - from + 1, ...next);
        const delta = next.length - (to - from + 1);
        // Boxes before the movement's first bar shift where it starts
        const shifted = to < start ? start + delta : start;
        // With pinned bar numbers around, refit so the lines still add up
        // (the boxes once squeezed in to make up for the rest merge away)
        return boxes.some((b) => typeof b.a === "number") ? fitToAnchors(boxes, shifted) : { boxes, start: shifted };
      });
      setSelected(from);
    },
    [selected, draft, editBoxes]
  );

  /** A missing bar: halve the selected box and keep the new right half selected. */
  const insertAfterSelected = useCallback(() => {
    if (selected === null || !draft?.boxes[selected]) return;
    const b = draft.boxes[selected];
    splitAt(selected, (b.x0 + b.x1) / 2);
    setSelected(selected + 1);
  }, [selected, draft, splitAt]);

  const addBoxOnPage = useCallback(
    (box: BarBox) => {
      // Reading order: page, then line (top edge), then left to right
      const before = (a: BarBox, b: BarBox) =>
        a.p !== b.p ? a.p < b.p : Math.abs(a.y0 - b.y0) > 0.02 ? a.y0 < b.y0 : a.x0 < b.x0;
      const boxes = draft?.boxes ?? [];
      const at = boxes.findIndex((b) => before(box, b));
      const index = at < 0 ? boxes.length : at;
      editBoxes((list, start) => {
        list.splice(index, 0, box);
        return { boxes: list, start: index <= start && list.length > 1 ? start + 1 : start };
      });
      setSelected(index);
    },
    [draft, editBoxes]
  );

  /**
   * Moves one edge of a box. A barline shared with the neighbouring bar moves
   * both bars; the top or bottom edge moves the whole line.
   */
  const moveEdge = useCallback(
    (index: number, edge: "left" | "right" | "top" | "bottom", value: number) => {
      editBoxes((boxes, start) => {
        const b = boxes[index];
        if (!b) return null;
        const minW = 0.006;
        if (edge === "right") {
          const next = boxes[index + 1];
          const shared = next && sameLine(b, next) && Math.abs(next.x0 - b.x1) < 0.004;
          const v = clamp(value, b.x0 + minW, shared ? next.x1 - minW : 0.999);
          boxes[index] = { ...b, x1: r4(v) };
          if (shared) boxes[index + 1] = { ...next, x0: r4(v) };
        } else if (edge === "left") {
          const prev = boxes[index - 1];
          const shared = prev && sameLine(prev, b) && Math.abs(prev.x1 - b.x0) < 0.004;
          const v = clamp(value, shared ? prev.x0 + minW : 0.001, b.x1 - minW);
          boxes[index] = { ...b, x0: r4(v) };
          if (shared) boxes[index - 1] = { ...prev, x1: r4(v) };
        } else {
          const lineIdx = boxes.map((x, i) => (sameLine(x, b) ? i : -1)).filter((i) => i >= 0);
          for (const i of lineIdx) {
            const x = boxes[i];
            boxes[i] =
              edge === "top"
                ? { ...x, y0: r4(clamp(value, 0, x.y1 - 0.01)) }
                : { ...x, y1: r4(clamp(value, x.y0 + 0.01, 1)) };
          }
        }
        return { boxes, start };
      });
    },
    [editBoxes]
  );

  const selectStep = useCallback(
    (delta: number) => {
      if (!draft?.boxes.length) return;
      const next = clamp((selected ?? (delta > 0 ? -1 : draft.boxes.length)) + delta, 0, draft.boxes.length - 1);
      setSelected(next);
      setSplitArmed(false);
      const b = draft.boxes[next];
      const target = b.p - pageOffset;
      if (target !== currentPage && target >= 1 && (!numPages || target <= numPages)) setCurrentPage(target);
    },
    [draft, selected, pageOffset, currentPage, numPages, setCurrentPage]
  );

  /** Edits the measure under a box: its label, repeat signs, ending and hold. */
  const updateMeasure = useCallback(
    (barIndex: number, patch: Partial<BarMeasure>) => {
      setDraft((d) => {
        if (!d || !d.measures[barIndex]) return d;
        if (patch.n !== undefined) {
          const n = patch.n.trim();
          if (!n) return d;
          if (d.measures.some((m, i) => i !== barIndex && m.n === n)) {
            setError(`Another bar is already numbered ${n}.`);
            return d;
          }
          patch = { ...patch, n };
        }
        setError(null);
        const measures = [...d.measures];
        const next: BarMeasure = { ...measures[barIndex], ...patch };
        for (const key of ["rs", "re", "e", "hold"] as const) {
          const v = next[key];
          if (v === undefined || v === false || v === 0 || (Array.isArray(v) && !v.length)) delete next[key];
        }
        measures[barIndex] = next;
        return { ...d, measures, dirty: true };
      });
    },
    []
  );

  const saveMap = useCallback(async () => {
    if (!draft || !scoreFileId) return;
    const bars = draft.boxes.slice(draft.start, draft.start + draft.measures.length).map((b) => {
      const { a: _pin, ...rest } = b;
      void _pin;
      return rest;
    });
    if (!draft.measures.length) {
      setError("Pin the movement's first bar as 1 first.");
      return;
    }
    setSaving(true);
    setError(null);
    const row = {
      score_file_id: scoreFileId,
      movement_number: draft.movement,
      measures: draft.measures,
      bars,
      musicxml_source: draft.source,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    };
    const { data, error: err } = await supabase
      .from("score_file_bar_maps" as never)
      .upsert(row as never, { onConflict: "score_file_id,movement_number" })
      .select("id, score_file_id, movement_number, measures, bars, musicxml_source")
      .single();
    setSaving(false);
    if (err || !data) {
      setError(
        /permission|row-level/i.test(err?.message ?? "")
          ? "Saving needs an admin sign-in."
          : (err?.message ?? "Could not save the bar map.")
      );
      return;
    }
    setMaps((m) => ({ ...m, [draft.movement]: data as unknown as ScoreBarMapRow }));
    setDraft((d) => (d ? { ...d, dirty: false } : d));
    toast(
      draft.open
        ? "Saved. Mark the movement's last bar when you get there."
        : bars.length < draft.measures.length
        ? `Saved ${bars.length} of ${draft.measures.length} bars. The rest still need placing.`
        : `Saved all ${bars.length} bars of movement ${draft.movement}.`
    );
  }, [draft, scoreFileId, userId, toast]);

  // ---- Admin: syncing bars to the recording ----
  const order = timeline?.order ?? null;

  /** The bar a new sync starts on: the sounding bar, else the first bar on this page. */
  const firstBarOnPage = useMemo(() => {
    const i = liveBars.findIndex((b) => b.p - pageOffset === currentPage);
    return i >= 0 ? i : 0;
  }, [liveBars, pageOffset, currentPage]);

  const startSync = useCallback(
    (fromBar?: number, pass = 1) => {
      if (!recordingId) {
        toast("Play one of this work's recordings in the player first.");
        return;
      }
      setSync({
        taps: savedSync?.points ? [...savedSync.points] : [],
        skip: [...(savedSync?.settings?.skipRepeats ?? [])],
        history: [],
        dirty: false,
      });
      let pos = fromBar === undefined ? (active?.pos ?? -1) : -1;
      if (pos < 0 && order) pos = positionOf(order, fromBar ?? firstBarOnPage, pass);
      pos = Math.max(0, pos);
      setCursor(pos);
      setFollowBars(true);
      setPanelOpen(false);
      if (fromBar !== undefined && order?.[pos] && timeline) {
        goToBarPage(order[pos].i);
        player.seekTo(Math.max(0, timeline.starts[pos] - 3), false);
      }
    },
    [recordingId, savedSync, active, order, firstBarOnPage, timeline, setCursor, goToBarPage, player, toast]
  );

  // Hold Alt to tap or drag without snapping to the nearest attack
  const altRef = useRef(false);
  useEffect(() => {
    if (!sync) return;
    const on = (e: KeyboardEvent) => {
      altRef.current = e.altKey;
    };
    window.addEventListener("keydown", on, true);
    window.addEventListener("keyup", on, true);
    return () => {
      window.removeEventListener("keydown", on, true);
      window.removeEventListener("keyup", on, true);
    };
  }, [sync]);

  const snapTime = useCallback(
    (sec: number, bypass?: boolean) => {
      if (bypass || !snapToAttacks || !localAudio) return sec;
      const o = nearestOnset(localAudio.onsets, sec - offsetRef.current);
      return o === null ? sec : Math.round((o + offsetRef.current) * 1000) / 1000;
    },
    [snapToAttacks, localAudio]
  );

  /** Marks the cursor bar's downbeat at the playhead (playing or paused). */
  const tapNow = useCallback(() => {
    if (!sync || !order) return;
    const pos = cursorRef.current;
    if (pos >= order.length) return;
    const sec = snapTime(getTime(), altRef.current);
    setSync((s) =>
      s
        ? {
            ...s,
            taps: upsertTap(s.taps, liveMeasures, order, pos, sec),
            history: [...s.history, pos],
            dirty: true,
          }
        : s
    );
    setCursor(pos + 1);
  }, [sync, order, snapTime, getTime, liveMeasures, setCursor]);

  // The big button and Space: press taps (or starts playback), holding pauses until let go
  const holdTimerRef = useRef<number | null>(null);
  const heldPausedRef = useRef(false);
  const pressTap = useCallback(() => {
    if (!clockPlayingRef.current) {
      setClockPlaying(true);
      return;
    }
    tapNow();
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      heldPausedRef.current = true;
      setClockPlaying(false);
    }, 450);
  }, [tapNow, setClockPlaying]);
  const releaseTap = useCallback(() => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (heldPausedRef.current) {
      heldPausedRef.current = false;
      setClockPlaying(true);
    }
  }, [setClockPlaying]);

  const togglePlayback = useCallback(() => setClockPlaying(!clockPlayingRef.current), [setClockPlaying]);

  // Scrubbing: short snippets of sound at the scrub position
  const snippetTimerRef = useRef<number | null>(null);
  const lastSnippetRef = useRef(0);
  const playSnippet = useCallback(
    (sec: number) => {
      if (clockPlayingRef.current && !snippetTimerRef.current) {
        seekClock(sec);
        return;
      }
      const local = Boolean(localActiveRef.current && audioElRef.current);
      const now = performance.now();
      if (now - lastSnippetRef.current < (local ? 45 : 220)) return;
      lastSnippetRef.current = now;
      if (snippetTimerRef.current) window.clearTimeout(snippetTimerRef.current);
      seekClock(sec, true);
      snippetTimerRef.current = window.setTimeout(
        () => {
          snippetTimerRef.current = null;
          setClockPlaying(false);
        },
        local ? 110 : 200
      );
    },
    [seekClock, setClockPlaying]
  );

  /** Moves the playhead a little while paused, with a snippet to hear where it is. */
  const nudgeTime = useCallback(
    (delta: number) => {
      const t = Math.max(0, getTime() + delta);
      if (clockPlayingRef.current) seekClock(t);
      else playSnippet(t);
    },
    [getTime, seekClock, playSnippet]
  );

  // ---- Local audio ----
  const loadLocalAudio = useCallback(
    async (file: File) => {
      setLocalLoading(true);
      try {
        const a = await analyzeAudioFile(file);
        const est = estimateOffset(a, {
          recordingDuration: player.durationSeconds || null,
          movementSpan,
          taps: sync?.taps.map((t) => t.sec) ?? savedSync?.points.map((t) => t.sec) ?? [],
        });
        if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
        let el = audioElRef.current;
        if (!el) {
          el = new Audio();
          el.preload = "auto";
          el.preservesPitch = true;
          // Events can arrive after a quick play-then-pause (scrub snippets): trust `paused`
          const sync = () => setLocalPlaying(!el!.paused);
          el.addEventListener("play", sync);
          el.addEventListener("pause", sync);
          el.addEventListener("ended", sync);
          audioElRef.current = el;
        }
        const url = URL.createObjectURL(file);
        audioUrlRef.current = url;
        el.src = url;
        offsetRef.current = est.offset;
        setLocalAudio({ ...a, offset: est.offset, how: est.how });
        setUseLocal(true);
        toast(
          est.how === "taps"
            ? "Audio loaded and lined up with your taps."
            : est.how === "whole"
              ? "Audio loaded. It's the same length as the video, so it starts at 0:00."
              : est.how === "movement"
                ? "Audio loaded as this movement. Check the line-up by ear and nudge it if needed."
                : "Audio loaded. Its length doesn't match the video: check the line-up and nudge it."
        );
      } catch {
        toast("This browser couldn't read that audio file. Try an mp3, m4a or wav.");
      } finally {
        setLocalLoading(false);
      }
    },
    [player.durationSeconds, movementSpan, sync, savedSync, toast]
  );

  const setLocalOffset = useCallback((offset: number) => {
    const v = Math.round(offset * 1000) / 1000;
    const el = audioElRef.current;
    // Keep the same moment of the recording under the playhead
    if (el && localActiveRef.current) {
      const t = el.currentTime + offsetRef.current;
      el.currentTime = Math.max(0, t - v);
    }
    offsetRef.current = v;
    setLocalAudio((l) => (l ? { ...l, offset: v, how: "manual" } : l));
  }, []);

  const realignLocal = useCallback(() => {
    if (!localAudio) return;
    const taps = sync?.taps.map((t) => t.sec) ?? [];
    const est = estimateOffset(localAudio, { taps });
    if (est.how !== "taps") {
      toast("Tap at least 4 bars first, then the audio can be lined up with them.");
      return;
    }
    setLocalOffset(est.offset);
    setLocalAudio((l) => (l ? { ...l, how: "taps" } : l));
    toast("Lined up with your taps.");
  }, [localAudio, sync, setLocalOffset, toast]);

  const unloadLocal = useCallback(() => {
    setUseLocal(false);
    audioElRef.current?.pause();
    setLocalAudio(null);
  }, []);

  const undoTap = useCallback(() => {
    if (!sync || !order || !sync.history.length) return;
    const pos = sync.history[sync.history.length - 1];
    setSync((s) =>
      s
        ? {
            ...s,
            taps: removeTap(s.taps, liveMeasures, order, pos),
            history: s.history.slice(0, -1),
            dirty: true,
          }
        : s
    );
    setCursor(pos);
  }, [sync, order, liveMeasures, setCursor]);

  /** Re-tap from a bar: move the cursor there and play from a little before it. */
  const redoFrom = useCallback(
    (pos: number) => {
      if (!order || !timeline || pos < 0 || pos >= order.length) return;
      setCursor(pos);
      goToBarPage(order[pos].i);
      seekClock(Math.max(0, timeline.starts[pos] - 3), true);
    },
    [order, timeline, setCursor, goToBarPage, seekClock]
  );

  const setAnchor = useCallback(
    (pos: number, sec: number, noSnap?: boolean) => {
      if (!order) return;
      const t = snapTime(sec, noSnap);
      setSync((s) => (s ? { ...s, taps: upsertTap(s.taps, liveMeasures, order, pos, t), dirty: true } : s));
    },
    [order, liveMeasures, snapTime]
  );

  const removeAnchor = useCallback(
    (pos: number) => {
      if (!order) return;
      setSync((s) => (s ? { ...s, taps: removeTap(s.taps, liveMeasures, order, pos), dirty: true } : s));
    },
    [order, liveMeasures]
  );

  const shiftAll = useCallback((delta: number) => {
    setSync((s) =>
      s
        ? {
            ...s,
            taps: s.taps.map((t) => ({ ...t, sec: Math.max(0, Math.round((t.sec + delta) * 1000) / 1000) })),
            dirty: true,
          }
        : s
    );
  }, []);

  const toggleSkip = useCallback((key: string) => {
    setSync((s) =>
      s
        ? {
            ...s,
            skip: s.skip.includes(key) ? s.skip.filter((k) => k !== key) : [...s.skip, key],
            dirty: true,
          }
        : s
    );
  }, []);

  const cancelSync = useCallback(() => {
    setSync(null);
    if (player.playbackRate !== 1) player.setPlaybackRate(1);
  }, [player]);

  const saveSync = useCallback(async () => {
    if (!recordingId || !sync) return;
    setSaving(true);
    const { data, error: err } = await supabase
      .from("recording_bar_syncs" as never)
      .upsert(
        {
          recording_id: recordingId,
          movement_number: shownMovement,
          points: sync.taps,
          settings: { skipRepeats: sync.skip },
          updated_by: userId,
          updated_at: new Date().toISOString(),
        } as never,
        { onConflict: "recording_id,movement_number" }
      )
      .select("*")
      .single();
    setSaving(false);
    if (err || !data) {
      toast(
        /permission|row-level/i.test(err?.message ?? "")
          ? "Saving timings needs an admin sign-in."
          : /settings/i.test(err?.message ?? "")
            ? "The database needs the new settings column before timings can be saved."
            : (err?.message ?? "Could not save the bar timings.")
      );
      return;
    }
    setSyncs((s) => ({ ...s, [shownMovement]: data as unknown as RecordingBarSyncRow }));
    setSync(null);
    if (player.playbackRate !== 1) player.setPlaybackRate(1);
    toast(`Saved ${sync.taps.length} bar timings for this recording.`);
  }, [recordingId, sync, shownMovement, userId, toast, player]);

  // Keys while syncing: Space/B taps, Backspace undoes. Captured before the viewer's own shortcuts.
  useEffect(() => {
    if (!sync) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.code === "Space" || e.key === "b" || e.key === "B") {
        stop();
        if (!e.repeat) pressTap();
      } else if (e.key === "p" || e.key === "P" || e.key === "Enter") {
        stop();
        if (!e.repeat) togglePlayback();
      } else if (e.key === "t" || e.key === "T") {
        stop();
        if (!e.repeat) tapNow();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        stop();
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        const step = clockPlayingRef.current ? (e.shiftKey ? 5 : 2) : e.shiftKey ? 0.5 : 0.05;
        nudgeTime(dir * step);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        undoTap();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        toast("Save or cancel the bar timings first.");
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === "b" || e.key === "B") releaseTap();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [sync, tapNow, pressTap, releaseTap, togglePlayback, nudgeTime, undoTap, toast]);

  // Keys while editing boxes: arrows move edges, Tab walks boxes, Delete removes
  useEffect(() => {
    if (!editing || !draft) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        selectStep(e.shiftKey ? -1 : 1);
        return;
      }
      if (selected === null || !draft.boxes[selected]) return;
      if (deleteAsk) {
        const choice =
          e.key === "ArrowLeft" ? "before" : e.key === "ArrowRight" ? "after" : e.key === "Delete" || e.key === "Backspace" ? "remove" : null;
        if (choice || e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (choice) deleteSelected(choice);
          else setDeleteAsk(false);
        }
        return;
      }
      const b = draft.boxes[selected];
      const step = e.shiftKey ? 0.01 : 0.002;
      let handled = true;
      if (e.key === "ArrowRight") moveEdge(selected, e.altKey ? "left" : "right", (e.altKey ? b.x0 : b.x1) + step);
      else if (e.key === "ArrowLeft") moveEdge(selected, e.altKey ? "left" : "right", (e.altKey ? b.x0 : b.x1) - step);
      else if (e.key === "ArrowUp") moveEdge(selected, e.altKey ? "bottom" : "top", (e.altKey ? b.y1 : b.y0) - step);
      else if (e.key === "ArrowDown") moveEdge(selected, e.altKey ? "bottom" : "top", (e.altKey ? b.y1 : b.y0) + step);
      else if (e.key === "Delete" || e.key === "Backspace") setDeleteAsk(true);
      else if (e.key === "Escape") setSelected(null);
      else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [editing, draft, selected, deleteAsk, selectStep, moveEdge, deleteSelected]);

  // A new selection closes the delete question
  useEffect(() => setDeleteAsk(false), [selected, editing]);

  const cursorStep = order?.[cursor] ?? null;

  return {
    available: Boolean(scoreFileId),
    unavailable,
    isAdmin,
    panelOpen,
    setPanelOpen,
    followBars,
    setFollowBars,
    highlight,
    setHighlight,
    movement,
    setMovement: pickMovement,
    setRestBars,
    shownMovement,
    maps,
    hasMap: Boolean(savedMap && savedMap.bars.length),
    measures: liveMeasures,
    bars: liveBars,
    repeats,
    draft,
    editing,
    beginEdit,
    cancelEdit,
    loadMusicXml,
    setBarCount,
    detectBars,
    detectRests,
    detecting,
    selected,
    setSelected,
    splitArmed,
    setSplitArmed,
    splitAt,
    markStart,
    toggleLastBar,
    pinSelected,
    unpinSelected,
    mergeSelected,
    removeSelected,
    deleteSelected,
    mergePair,
    deleteAsk,
    setDeleteAsk,
    insertAfterSelected,
    addBoxOnPage,
    moveEdge,
    updateMeasure,
    saveMap,
    saving,
    error,
    timeline,
    getTime,
    synced: Boolean(timeline?.synced),
    hasRecording: Boolean(recordingId),
    playingThisWork,
    isPlaying: clockPlaying,
    playbackRate: localActive ? localRate : player.playbackRate,
    setPlaybackRate: setClockRate,
    seekTime: seekClock,
    togglePlayback,
    playSnippet,
    nudgeTime,
    active,
    activeBar,
    seekToBar,
    sync,
    cursor,
    cursorStep,
    startSync,
    firstBarOnPage,
    tapNow,
    pressTap,
    releaseTap,
    undoTap,
    redoFrom,
    setAnchor,
    removeAnchor,
    shiftAll,
    toggleSkip,
    skipRepeats,
    cancelSync,
    saveSync,
    localAudio,
    localLoading,
    localActive,
    useLocal,
    setUseLocal,
    loadLocalAudio,
    setLocalOffset,
    realignLocal,
    unloadLocal,
    snapToAttacks,
    setSnapToAttacks,
    pageOffset,
    movementOptions: workMovements,
  };
}

export type ScorePdfBarMapState = ReturnType<typeof useScorePdfBarMap>;

// ---------------------------------------------------------------------------
// The playing bar, drawn in the reader's chosen style

const rgba = (rgb: string, a: number) => `rgba(${rgb},${clamp(a, 0, 1).toFixed(3)})`;

function PlayheadMark({
  box,
  label,
  pass,
  settings,
  getFrac,
}: {
  box: { x0: number; x1: number; y0: number; y1: number };
  label: string | null;
  pass?: string;
  settings: HighlightSettings;
  getFrac: () => number;
}) {
  const lineRef = useRef<HTMLDivElement | null>(null);
  const { style, strength: a, thickness } = settings;
  const rgb = TONE_RGB[settings.tone];
  const hasLine = style === "line" || style === "line-wash";
  const hasWash = style === "wash" || style === "line-wash";

  useEffect(() => {
    const el = lineRef.current;
    if (!el || !hasLine) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!settings.glide || reduce) {
      el.style.left = "0%";
      return;
    }
    let raf = 0;
    const loop = () => {
      el.style.left = `${(getFrac() * 100).toFixed(2)}%`;
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [hasLine, settings.glide, getFrac]);

  return (
    <div
      className="opus-bar-mark pointer-events-none absolute"
      style={{
        left: `${box.x0 * 100}%`,
        top: `${box.y0 * 100}%`,
        width: `${(box.x1 - box.x0) * 100}%`,
        height: `${(box.y1 - box.y0) * 100}%`,
      }}
    >
      {hasWash && (
        <div className="absolute inset-0 rounded-[3px]" style={{ background: rgba(rgb, a * 0.2) }} />
      )}
      {style === "box" && (
        <div
          className="absolute inset-0 rounded-[3px]"
          style={{ background: rgba(rgb, a * 0.07), boxShadow: `inset 0 0 0 1px ${rgba(rgb, a * 0.75)}` }}
        />
      )}
      {style === "underline" && (
        <div
          className="absolute left-[2%] right-[2%] rounded-full"
          style={{ bottom: 2, height: thickness, background: rgba(rgb, a * 0.95) }}
        />
      )}
      {hasLine && (
        <div
          ref={lineRef}
          className="absolute rounded-full"
          style={{
            top: "8%",
            bottom: "8%",
            left: "0%",
            width: thickness,
            transform: "translateX(-50%)",
            background: rgba(rgb, a),
            boxShadow: `0 0 ${3 + thickness * 2}px ${rgba(rgb, a * 0.45)}`,
          }}
        />
      )}
      {settings.showNumber && label && (
        <span
          className="absolute -top-[13px] left-0 font-mono text-[9px] leading-[12px] tracking-tight"
          style={{ color: rgba(rgb, Math.min(1, a + 0.3)) }}
        >
          {label}
          {pass && <span className="ml-1 opacity-70">{pass}</span>}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page overlay

export function BarMapPageOverlay({
  state,
  canonicalPage,
  pick,
}: {
  state: ScorePdfBarMapState;
  canonicalPage: number;
  /** Comparing parts: a click chooses the bar, and the bars on show are tinted */
  pick?: { onPick: (bar: number) => void; from: number; to: number } | null;
}) {
  const { editing, draft, bars, measures, active, followBars, sync, cursorStep, timeline, getTime } = state;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const [dragBox, setDragBox] = useState<BarBox | null>(null);
  const edgeDragRef = useRef<{
    index: number;
    edge: "left" | "right" | "top" | "bottom";
    self: BarBox;
    /** The bar on the other side of the dragged barline, if the two can be joined. */
    neighbour: { index: number; box: BarBox } | null;
  } | null>(null);
  const [mergePreview, setMergePreview] = useState<MergeView | null>(null);
  const mergePreviewRef = useRef<MergeView | null>(null);
  const [settle, setSettle] = useState<(MergeView & { id: number }) | null>(null);
  const setPreview = (v: MergeView | null) => {
    mergePreviewRef.current = v;
    setMergePreview(v);
  };

  const picking = pick && !editing && !sync ? pick : null;
  const interactive = editing || followBars || Boolean(sync) || Boolean(picking);

  // In edit mode show every candidate; otherwise only the movement's bars
  const shown = useMemo(() => {
    if (editing && draft) {
      const out: { box: BarBox; index: number; bar: number | null }[] = [];
      draft.boxes.forEach((box, index) => {
        if (box.p !== canonicalPage) return;
        const bar = index - draft.start;
        out.push({ box, index, bar: bar >= 0 && bar < draft.measures.length ? bar : null });
      });
      return out;
    }
    return bars
      .map((box, bar) => ({ box, index: bar, bar: bar as number | null }))
      .filter((b) => b.box.p === canonicalPage);
  }, [editing, draft, bars, canonicalPage]);

  const activePos = active?.pos ?? null;
  const getFrac = useCallback(() => {
    if (!timeline || activePos === null) return 0;
    const hit = barAtTime(timeline, getTime());
    if (!hit) return 0;
    return hit.pos === activePos ? hit.frac : hit.pos > activePos ? 1 : 0;
  }, [timeline, activePos, getTime]);

  if (!shown.length && !editing) return null;

  const pointFrom = (e: { clientX: number; clientY: number }) => {
    const r = rootRef.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return { x: 0, y: 0 };
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const markers = (m: BarMeasure | undefined) => {
    if (!m) return "";
    return `${m.rs ? "‖: " : ""}${m.n}${m.re ? " :‖" : ""}${m.e ? ` ${m.e.join(",")}.` : ""}${m.hold ? " 𝄐" : ""}`;
  };

  const selectedBox =
    editing && draft && state.selected !== null ? draft.boxes[state.selected] : null;

  return (
    <div
      ref={rootRef}
      className={`absolute inset-0 z-[25] ${interactive ? "" : "pointer-events-none"} ${
        editing ? "cursor-crosshair" : ""
      }`}
      onPointerDown={(e) => {
        if (!editing || e.target !== e.currentTarget) return;
        dragRef.current = pointFrom(e);
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        const p = pointFrom(e);
        const s0 = dragRef.current;
        setDragBox({
          p: canonicalPage,
          x0: Math.min(s0.x, p.x),
          x1: Math.max(s0.x, p.x),
          y0: Math.min(s0.y, p.y),
          y1: Math.max(s0.y, p.y),
        });
      }}
      onPointerUp={() => {
        const box = dragBox;
        dragRef.current = null;
        setDragBox(null);
        if (box && box.x1 - box.x0 > 0.02 && box.y1 - box.y0 > 0.01) {
          state.addBoxOnPage({ p: box.p, x0: r4(box.x0), x1: r4(box.x1), y0: r4(box.y0), y1: r4(box.y1) });
        }
      }}
    >
      {shown.map(({ box, index, bar }) => {
        const style: React.CSSProperties = {
          left: `${box.x0 * 100}%`,
          top: `${box.y0 * 100}%`,
          width: `${(box.x1 - box.x0) * 100}%`,
          height: `${(box.y1 - box.y0) * 100}%`,
        };
        if (editing) {
          const isSelected = state.selected === index;
          const inMovement = bar !== null;
          const m = bar !== null ? measures[bar] : undefined;
          const rest = draft ? restGroup(draft.boxes, index) : null;
          const restFirst = rest ? index === rest[0] : false;
          const restLast = rest ? index === rest[1] : false;
          const restEndBar = rest && draft ? draft.measures[rest[1] - draft.start]?.n : undefined;
          // A multi-bar rest shows one label, "61–64", on its first slice
          const label =
            bar === null || (rest && !restFirst)
              ? null
              : rest && restEndBar
                ? `${m?.n ?? bar + 1}–${restEndBar}`
                : markers(m) || String(bar + 1);
          const restStyle: React.CSSProperties = rest
            ? {
                borderLeftStyle: restFirst ? "solid" : "dotted",
                borderRightStyle: restLast ? "solid" : "dotted",
                borderTopLeftRadius: restFirst ? undefined : 0,
                borderBottomLeftRadius: restFirst ? undefined : 0,
                borderTopRightRadius: restLast ? undefined : 0,
                borderBottomRightRadius: restLast ? undefined : 0,
              }
            : {};
          return (
            <button
              key={`e-${index}`}
              type="button"
              style={{ ...style, ...restStyle }}
              onClick={(e) => {
                e.stopPropagation();
                if (state.splitArmed && state.selected === index) {
                  const r = e.currentTarget.getBoundingClientRect();
                  const frac = (e.clientX - r.left) / r.width;
                  state.splitAt(index, box.x0 + frac * (box.x1 - box.x0));
                  return;
                }
                state.setSelected(index);
                state.setSplitArmed(false);
              }}
              title={
                inMovement
                  ? `Bar ${m?.n ?? ""}${rest ? ` (multi-bar rest of ${rest[1] - rest[0] + 1})` : ""}${typeof box.a === "number" ? " (pinned)" : ""}`
                  : draft?.measures.length
                    ? "Not part of this movement"
                    : "No number yet. Pin the movement's first bar as 1"
              }
              className={`absolute rounded-[3px] border transition-colors ${
                isSelected
                  ? "border-[#d4af6a] bg-[#d4af6a]/15"
                  : inMovement
                    ? "border-[#d4af6a]/55 bg-[#d4af6a]/[0.04] hover:bg-[#d4af6a]/12"
                    : "border-dashed border-stone-400/70 bg-stone-500/[0.04] hover:bg-stone-500/10"
              } ${state.splitArmed && isSelected ? "cursor-col-resize" : "cursor-pointer"}`}
            >
              {label && (
                <span
                  className={`pointer-events-none absolute -top-[15px] left-0 whitespace-nowrap rounded-sm px-1 font-mono text-[9px] leading-[13px] ${
                    typeof box.a === "number"
                      ? "bg-[#d4af6a] text-[#1a1714]"
                      : "bg-[#1a1714]/85 text-[#e3c27d]"
                  }`}
                >
                  {label}
                </span>
              )}
            </button>
          );
        }
        const label = bar !== null ? (measures[bar]?.n ?? String(bar + 1)) : null;
        const isCursor = Boolean(sync) && bar !== null && cursorStep?.i === bar;
        const clickable = (followBars || Boolean(sync) || Boolean(picking)) && bar !== null;
        const compared = Boolean(picking && bar !== null && bar >= picking.from && bar <= picking.to);
        return (
          <div
            key={`b-${index}`}
            style={style}
            onClick={
              clickable
                ? (e) => {
                    e.stopPropagation();
                    if (picking) {
                      picking.onPick(bar as number);
                      return;
                    }
                    if (sync && timeline) {
                      const now = getTime();
                      let best = -1;
                      timeline.order.forEach((st, p) => {
                        if (st.i !== bar) return;
                        if (best < 0 || Math.abs(timeline.starts[p] - now) < Math.abs(timeline.starts[best] - now)) best = p;
                      });
                      if (best >= 0) state.redoFrom(best);
                    } else if (bar !== null) {
                      state.seekToBar(bar);
                    }
                  }
                : undefined
            }
            title={
              clickable && label
                ? sync
                  ? `Re-tap from bar ${label}`
                  : picking
                    ? `Compare bar ${label}`
                    : `Play from bar ${label}`
                : undefined
            }
            className={`absolute rounded-[3px] ${
              clickable ? "cursor-pointer hover:bg-[#d4af6a]/[0.07]" : ""
            } ${compared ? "bg-[#d4af6a]/15" : ""} ${isCursor ? "outline-1 outline-dashed outline-[#d4af6a]/70 outline-offset-0" : ""}`}
          />
        );
      })}

      {!editing && active && bars[active.index]?.p === canonicalPage && (
        <PlayheadMark
          key={active.pos}
          box={bars[active.index]}
          label={measures[active.index]?.n ?? null}
          pass={passLabel(active.k)}
          settings={state.highlight}
          getFrac={getFrac}
        />
      )}

      {selectedBox && selectedBox.p === canonicalPage && state.selected !== null && (
        <EdgeHandles
          box={mergePreview?.merged ?? selectedBox}
          onStart={(edge) => {
            const index = state.selected as number;
            const boxes = draft?.boxes ?? [];
            const self = boxes[index];
            const ni = edge === "right" ? index + 1 : edge === "left" ? index - 1 : -1;
            const nb = boxes[ni];
            const joinable =
              nb && sameLine(self, nb) && (edge === "right" ? mergeBoxes(self, nb) : mergeBoxes(nb, self));
            edgeDragRef.current = { index, edge, self, neighbour: joinable ? { index: ni, box: nb } : null };
          }}
          onMove={(e) => {
            const d = edgeDragRef.current;
            if (!d) return;
            const p = pointFrom(e);
            if (d.neighbour) {
              // Past the middle of the next bar: offer to swallow it instead of moving the barline
              const nb = d.neighbour.box;
              const mid = (nb.x0 + nb.x1) / 2;
              if (d.edge === "right" ? p.x > mid : p.x < mid) {
                if (!mergePreviewRef.current) {
                  state.moveEdge(d.index, d.edge, d.edge === "right" ? d.self.x1 : d.self.x0);
                  const [a, b] = d.edge === "right" ? [d.self, nb] : [nb, d.self];
                  setPreview({
                    keep: Math.min(d.index, d.neighbour.index),
                    from: d.self,
                    absorbed: nb,
                    seam: d.edge === "right" ? d.self.x1 : d.self.x0,
                    merged: mergeBoxes(a, b) as BarBox,
                  });
                }
                return;
              }
            }
            if (mergePreviewRef.current) setPreview(null);
            state.moveEdge(d.index, d.edge, d.edge === "left" || d.edge === "right" ? p.x : p.y);
          }}
          onEnd={() => {
            const view = mergePreviewRef.current;
            edgeDragRef.current = null;
            setPreview(null);
            if (view && state.mergePair(view.keep)) setSettle({ ...view, id: Date.now() });
          }}
        />
      )}

      {mergePreview && mergePreview.merged.p === canonicalPage && <MergePreview view={mergePreview} />}
      {settle && settle.merged.p === canonicalPage && (
        <MergeSettle key={settle.id} view={settle} onDone={() => setSettle(null)} />
      )}

      {selectedBox && selectedBox.p === canonicalPage && !state.deleteAsk && !mergePreview && draft && state.selected !== null && (
        <BarToolbar key={`tb-${state.selected}`} state={state} box={selectedBox} index={state.selected} />
      )}

      {selectedBox && selectedBox.p === canonicalPage && state.deleteAsk && (
        <DeleteChoice
          box={selectedBox}
          canJoinBefore={Boolean(
            draft && state.selected !== null && state.selected > 0 && mergeBoxes(draft.boxes[state.selected - 1], selectedBox)
          )}
          canJoinAfter={Boolean(
            draft && state.selected !== null && draft.boxes[state.selected + 1] && mergeBoxes(selectedBox, draft.boxes[state.selected + 1])
          )}
          onChoose={state.deleteSelected}
          onCancel={() => state.setDeleteAsk(false)}
        />
      )}

      {dragBox && (
        <div
          className="pointer-events-none absolute rounded-[3px] border border-dashed border-[#d4af6a]"
          style={{
            left: `${dragBox.x0 * 100}%`,
            top: `${dragBox.y0 * 100}%`,
            width: `${(dragBox.x1 - dragBox.x0) * 100}%`,
            height: `${(dragBox.y1 - dragBox.y0) * 100}%`,
          }}
        />
      )}
    </div>
  );
}

type MergeView = {
  /** Index of the earlier box; it absorbs the later one. */
  keep: number;
  /** The dragged box before the drag. */
  from: BarBox;
  absorbed: BarBox;
  /** The false barline between them. */
  seam: number;
  merged: BarBox;
};

const pct = (v: number) => `${v * 100}%`;

/** While dragging: the bar about to be swallowed fills with gold and its barline turns dashed. */
function MergePreview({ view }: { view: MergeView }) {
  const { absorbed, merged, seam } = view;
  return (
    <>
      <div
        className="pointer-events-none absolute rounded-[3px] border-[1.5px] border-[#d4af6a] shadow-[0_0_0_3px_rgba(212,175,106,0.18)]"
        style={{ left: pct(merged.x0), top: pct(merged.y0), width: pct(merged.x1 - merged.x0), height: pct(merged.y1 - merged.y0) }}
      />
      <div
        className="pointer-events-none absolute rounded-[3px] bg-[#d4af6a]/25"
        style={{ left: pct(absorbed.x0), top: pct(absorbed.y0), width: pct(absorbed.x1 - absorbed.x0), height: pct(absorbed.y1 - absorbed.y0) }}
      />
      <div
        className="pointer-events-none absolute border-l-[1.5px] border-dashed border-[#d4af6a]/70"
        style={{ left: pct(seam), top: pct(merged.y0), height: pct(merged.y1 - merged.y0), transform: "translateX(-50%)" }}
      />
      <span className="sr-only" role="status">
        Release to join these two bars
      </span>
    </>
  );
}

/** After release: the dragged bar eases out to its new width and the false barline fades away. */
function MergeSettle({ view, onDone }: { view: MergeView; onDone: () => void }) {
  const fillRef = useRef<HTMLDivElement | null>(null);
  const seamRef = useRef<HTMLDivElement | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const fill = fillRef.current;
    const seam = seamRef.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!fill || !seam || reduce || typeof fill.animate !== "function") {
      doneRef.current();
      return;
    }
    const { from, merged } = view;
    const ease = "cubic-bezier(0.22, 1, 0.36, 1)";
    fill.animate(
      [
        { left: pct(from.x0), width: pct(from.x1 - from.x0), opacity: 1 },
        { left: pct(merged.x0), width: pct(merged.x1 - merged.x0), opacity: 1, offset: 0.65 },
        { left: pct(merged.x0), width: pct(merged.x1 - merged.x0), opacity: 0 },
      ],
      { duration: 320, easing: ease, fill: "forwards" }
    );
    const anim = seam.animate([{ opacity: 0.7 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" });
    const t = window.setTimeout(() => doneRef.current(), 340);
    return () => {
      window.clearTimeout(t);
      anim.cancel();
    };
  }, [view]);
  const { merged, seam } = view;
  return (
    <>
      <div
        ref={fillRef}
        className="pointer-events-none absolute rounded-[3px] bg-[#d4af6a]/25"
        style={{ left: pct(merged.x0), top: pct(merged.y0), width: pct(merged.x1 - merged.x0), height: pct(merged.y1 - merged.y0), opacity: 0 }}
      />
      <div
        ref={seamRef}
        className="pointer-events-none absolute border-l-[1.5px] border-dashed border-[#d4af6a]"
        style={{ left: pct(seam), top: pct(merged.y0), height: pct(merged.y1 - merged.y0), transform: "translateX(-50%)", opacity: 0 }}
      />
    </>
  );
}

/**
 * Floats over the selected bar while editing: everything you can do to one
 * bar, so the side panel isn't needed for per-bar work.
 */
function BarToolbar({ state: s, box, index }: { state: ScorePdfBarMapState; box: BarBox; index: number }) {
  const draft = s.draft;
  const [more, setMore] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);
  // Slide left when the tools would run off the right edge of the page
  useLayoutEffect(() => {
    const el = barRef.current;
    const page = el?.offsetParent as HTMLElement | null;
    if (!el || !page) return;
    const fit = () => {
      const left = box.x0 > 0.55 ? box.x1 * page.clientWidth - el.offsetWidth : box.x0 * page.clientWidth;
      const max = page.clientWidth - el.offsetWidth - 4;
      el.style.transform = `translateX(${Math.round(Math.max(4, Math.min(left, max)) - left)}px)`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    ro.observe(page);
    return () => ro.disconnect();
  }, [box.x0, box.x1]);
  if (!draft) return null;
  const bar = index - draft.start;
  const m = bar >= 0 && bar < draft.measures.length ? draft.measures[bar] : null;
  const pinned = typeof box.a === "number";
  const rest = restGroup(draft.boxes, index);
  const restCount = rest ? rest[1] - rest[0] + 1 : 1;
  const hold = m?.hold ?? 0;
  const ending = m?.e?.join(",") ?? "";
  const above = box.y0 > 0.14;
  const anchorRight = box.x0 > 0.55;
  // Counted on the page, so the last bar is marked here. A MusicXML list already ends where it should
  const canEnd = isCounted(draft) && bar >= 0;
  const endBar = (rest ? rest[1] : index) - draft.start;
  const isLast = !draft.open && endBar === draft.measures.length - 1;
  const lastBar = (
    <button
      type="button"
      title={isLast ? "The movement ends here. Click to go on counting" : "The movement ends with this bar"}
      aria-pressed={isLast}
      onClick={s.toggleLastBar}
      className={`h-7 whitespace-nowrap rounded-md px-2 transition-colors cursor-pointer ${
        isLast ? "bg-[#d4af6a]/20 text-[#e3c27d]" : "text-stone-300 hover:bg-white/[0.07] hover:text-stone-50"
      }`}
    >
      Last bar
    </button>
  );
  const style: React.CSSProperties = {
    ...(anchorRight ? { right: `${(1 - box.x1) * 100}%` } : { left: `${box.x0 * 100}%` }),
    ...(above ? { bottom: `calc(${(1 - box.y0) * 100}% + 20px)` } : { top: `calc(${box.y1 * 100}% + 8px)` }),
  };
  const sep = <span className="mx-0.5 h-4 w-px shrink-0 bg-stone-700/80" aria-hidden />;

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label={m ? `Bar ${m.n}` : "Box outside this movement"}
      className="opus-bar-toolbar absolute z-[4] flex w-max max-w-[min(560px,96%)] flex-col gap-1 rounded-xl border border-stone-700/90 bg-stone-950/95 p-1 text-[11px] text-stone-200 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] backdrop-blur-md"
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Row 1: which bar, and the box itself */}
      <div className="flex flex-wrap items-center gap-0.5">
        <PinField
          key={`pin-${index}-${box.a ?? ""}-${m?.n ?? ""}`}
          current={m?.n ?? ""}
          suggested={draft.measures.length ? "" : "1"}
          pinned={pinned}
          onPin={s.pinSelected}
          onUnpin={s.unpinSelected}
        />
        {sep}
        <RestStepper count={restCount} onChange={s.setRestBars} />
        {sep}
        <ToolIcon
          label={s.splitArmed ? "Click in the box where to split" : "Split this box in two"}
          active={s.splitArmed}
          onClick={() => s.setSplitArmed(!s.splitArmed)}
        >
          <Scissors className="w-3.5 h-3.5" />
        </ToolIcon>
        <ToolIcon label="Add a bar after (halves this box)" onClick={s.insertAfterSelected}>
          <Plus className="w-3.5 h-3.5" />
        </ToolIcon>
        <ToolIcon label="Delete this box… (⌫)" onClick={() => s.setDeleteAsk(true)}>
          <Trash2 className="w-3.5 h-3.5" />
        </ToolIcon>
        <div className="relative">
          <ToolIcon label="More" active={more} onClick={() => setMore((v) => !v)}>
            <MoreHorizontal className="w-3.5 h-3.5" />
          </ToolIcon>
          {more && (
            <div className="absolute right-0 top-full z-10 mt-1 w-52 rounded-lg border border-stone-700 bg-stone-950 p-1 shadow-xl">
              <button
                type="button"
                onClick={() => {
                  s.markStart();
                  setMore(false);
                }}
                className="w-full rounded-md px-2 py-1.5 text-left text-stone-200 hover:bg-white/5 cursor-pointer"
              >
                Movement starts here
              </button>
              {m && bar >= 0 && (
                <RenameField
                  key={`rn-${bar}`}
                  current={m.n}
                  onRename={(n) => {
                    s.updateMeasure(bar, { n });
                    setMore(false);
                  }}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Row 2: how the bar is played */}
      {m && bar >= 0 && (
        <div className="flex flex-wrap items-center gap-0.5 border-t border-stone-800/80 pt-1">
          <ToolText label="Repeat starts here" active={Boolean(m.rs)} onClick={() => s.updateMeasure(bar, { rs: !m.rs })}>
            ‖:
          </ToolText>
          <ToolText
            label="Repeat ends here"
            active={Boolean(m.re)}
            onClick={() => s.updateMeasure(bar, { re: m.re ? undefined : 2 })}
          >
            :‖
          </ToolText>
          {sep}
          <ToolText
            label="1st ending"
            active={ending === "1"}
            onClick={() => s.updateMeasure(bar, { e: ending === "1" ? undefined : [1] })}
          >
            1.
          </ToolText>
          <ToolText
            label="2nd ending"
            active={ending === "2"}
            onClick={() => s.updateMeasure(bar, { e: ending === "2" ? undefined : [2] })}
          >
            2.
          </ToolText>
          {sep}
          <span className="pl-1 pr-0.5 text-[13px] leading-none text-stone-400" title="Pause: a fermata or rest that holds the music, in beats (used until timings are tapped)">
            𝄐
          </span>
          <ToolIcon
            label="Shorter pause"
            disabled={!hold}
            onClick={() => s.updateMeasure(bar, { hold: Math.max(0, hold - 1) || undefined })}
          >
            <Minus className="w-3 h-3" />
          </ToolIcon>
          <span className={`min-w-[2.2rem] text-center font-mono text-[10.5px] ${hold ? "text-[#e3c27d]" : "text-stone-500"}`}>
            {hold ? `+${hold}` : "none"}
          </span>
          <ToolIcon label="Longer pause" onClick={() => s.updateMeasure(bar, { hold: hold + 1 })}>
            <Plus className="w-3 h-3" />
          </ToolIcon>
          {canEnd && (
            <>
              {sep}
              {lastBar}
            </>
          )}
        </div>
      )}
      {!m && canEnd && <div className="flex items-center border-t border-stone-800/80 pt-1">{lastBar}</div>}
    </div>
  );
}

function ToolIcon({
  label,
  onClick,
  active,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-7 min-w-7 items-center justify-center rounded-md px-1 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
        active ? "bg-[#d4af6a]/20 text-[#e3c27d]" : "text-stone-300 hover:bg-white/[0.07] hover:text-stone-50"
      }`}
    >
      {children}
    </button>
  );
}

function ToolText({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`h-7 min-w-8 rounded-md px-1.5 font-serif text-[13px] leading-none transition-colors cursor-pointer ${
        active ? "bg-[#d4af6a]/20 text-[#e3c27d]" : "text-stone-300 hover:bg-white/[0.07] hover:text-stone-50"
      }`}
    >
      {children}
    </button>
  );
}

/** "Bar [61] 📌": type the number printed at a line start and pin it; the line refits. */
function PinField({
  current,
  suggested,
  pinned,
  onPin,
  onUnpin,
}: {
  current: string;
  /** Filled in when the box has no number */
  suggested: string;
  pinned: boolean;
  onPin: (label: string) => void;
  onUnpin: () => void;
}) {
  const [value, setValue] = useState(current || suggested);
  const changed = value.trim() !== "" && value.trim() !== current;
  return (
    <form
      className="flex h-7 items-center gap-1 pl-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onPin(value);
      }}
    >
      <span className="text-stone-500">Bar</span>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        inputMode="numeric"
        aria-label="Bar number printed here"
        title="Type the number printed at the start of the line and press Enter to pin it"
        className="h-6 w-11 rounded-md border border-stone-700 bg-stone-900 px-1.5 font-mono text-[11px] text-stone-100 outline-none focus:border-[#d4af6a]/70"
      />
      <button
        type={pinned && !changed ? "button" : "submit"}
        onClick={pinned && !changed ? onUnpin : undefined}
        title={
          pinned && !changed
            ? "Pinned to the printed number. Click to unpin"
            : "Pin: this box is the printed bar number (the line refits)"
        }
        aria-label={pinned && !changed ? "Unpin" : "Pin"}
        className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
          pinned && !changed
            ? "bg-[#d4af6a] text-stone-950 hover:bg-[#e3c27d]"
            : changed
              ? "border border-[#d4af6a]/70 text-[#e3c27d] hover:bg-[#d4af6a]/15"
              : "text-stone-500 hover:bg-white/[0.07] hover:text-stone-200"
        }`}
      >
        <Pin className="w-3 h-3" />
      </button>
    </form>
  );
}

/** "Rest × [1]": how many bars this printed box holds (multi-bar rests). */
function RestStepper({ count, onChange }: { count: number; onChange: (n: number) => void }) {
  return (
    <div
      className="flex h-7 items-center gap-0.5 pl-1"
      title="Bars in this box: more than 1 for a multi-bar rest (a number over one long rest)"
    >
      <span className={count > 1 ? "text-[#e3c27d]" : "text-stone-500"}>Bars</span>
      <ToolIcon label="One bar fewer in this box" disabled={count <= 1} onClick={() => onChange(count - 1)}>
        <Minus className="w-3 h-3" />
      </ToolIcon>
      <span className={`w-4 text-center font-mono ${count > 1 ? "text-[#e3c27d]" : "text-stone-300"}`}>{count}</span>
      <ToolIcon label="One bar more in this box" onClick={() => onChange(count + 1)}>
        <Plus className="w-3 h-3" />
      </ToolIcon>
    </div>
  );
}

function RenameField({ current, onRename }: { current: string; onRename: (n: string) => void }) {
  const [value, setValue] = useState(current);
  return (
    <form
      className="flex items-center gap-1.5 px-2 py-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim() && value.trim() !== current) onRename(value.trim());
      }}
    >
      <span className="text-stone-400">Rename to</span>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label="New bar number"
        className="h-6 w-14 rounded-md border border-stone-700 bg-stone-900 px-1.5 font-mono text-[11px] text-stone-100 outline-none focus:border-[#d4af6a]/70"
      />
      <button type="submit" className="text-[#e3c27d] hover:underline cursor-pointer">
        OK
      </button>
    </form>
  );
}

function DeleteChoice({
  box,
  canJoinBefore,
  canJoinAfter,
  onChoose,
  onCancel,
}: {
  box: BarBox;
  canJoinBefore: boolean;
  canJoinAfter: boolean;
  onChoose: (mode: "before" | "after" | "remove") => void;
  onCancel: () => void;
}) {
  const below = box.y1 < 0.8;
  return (
    <div
      role="dialog"
      aria-label="Delete this bar"
      className="absolute z-[3] flex -translate-x-1/2 items-center gap-1 rounded-lg border border-stone-700 bg-stone-950/95 p-1 text-[10.5px] shadow-xl"
      style={{
        left: `${((box.x0 + box.x1) / 2) * 100}%`,
        top: below ? `calc(${box.y1 * 100}% + 6px)` : undefined,
        bottom: below ? undefined : `calc(${(1 - box.y0) * 100}% + 18px)`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <ChoiceButton disabled={!canJoinBefore} onClick={() => onChoose("before")} hint="←">
        Join to bar before
      </ChoiceButton>
      <ChoiceButton disabled={!canJoinAfter} onClick={() => onChoose("after")} hint="→">
        Join to bar after
      </ChoiceButton>
      <ChoiceButton onClick={() => onChoose("remove")} hint="⌫">
        Remove box
      </ChoiceButton>
      <button
        type="button"
        onClick={onCancel}
        className="rounded p-1 text-stone-500 hover:text-stone-200 cursor-pointer"
        aria-label="Keep this bar"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

function ChoiceButton({
  children,
  hint,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  hint: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-stone-200 hover:bg-[#d4af6a]/15 hover:text-[#e3c27d] disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed"
    >
      {children}
      <span className="font-mono text-[9.5px] text-stone-500">{hint}</span>
    </button>
  );
}

function EdgeHandles({
  box,
  onStart,
  onMove,
  onEnd,
}: {
  box: BarBox;
  onStart: (edge: "left" | "right" | "top" | "bottom") => void;
  onMove: (e: React.PointerEvent) => void;
  onEnd: () => void;
}) {
  const handle = (edge: "left" | "right" | "top" | "bottom") => {
    const vertical = edge === "left" || edge === "right";
    const pos: React.CSSProperties = vertical
      ? {
          left: `${(edge === "left" ? box.x0 : box.x1) * 100}%`,
          top: `${box.y0 * 100}%`,
          height: `${(box.y1 - box.y0) * 100}%`,
          width: 12,
          transform: "translateX(-50%)",
        }
      : {
          top: `${(edge === "top" ? box.y0 : box.y1) * 100}%`,
          left: `${box.x0 * 100}%`,
          width: `${(box.x1 - box.x0) * 100}%`,
          height: 12,
          transform: "translateY(-50%)",
        };
    return (
      <div
        key={edge}
        role="slider"
        aria-label={`Move the ${edge} edge`}
        aria-valuenow={Math.round((edge === "left" ? box.x0 : edge === "right" ? box.x1 : edge === "top" ? box.y0 : box.y1) * 1000)}
        className={`group absolute z-[2] flex items-center justify-center ${vertical ? "cursor-ew-resize" : "cursor-ns-resize"}`}
        style={pos}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          onStart(edge);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) onMove(e);
        }}
        onPointerUp={(e) => {
          e.currentTarget.releasePointerCapture(e.pointerId);
          onEnd();
        }}
      >
        <span
          className={`rounded-full bg-[#d4af6a] shadow-[0_0_0_2px_rgba(18,17,15,0.5)] transition-transform group-hover:scale-125 ${
            vertical ? "h-5 w-[3px]" : "h-[3px] w-5"
          }`}
        />
      </div>
    );
  };
  return <>{(["left", "right", "top", "bottom"] as const).map(handle)}</>;
}

// ---------------------------------------------------------------------------
// Highlight settings with a live preview

const STYLE_OPTIONS: { id: HighlightStyle; label: string }[] = [
  { id: "line", label: "Line" },
  { id: "underline", label: "Underline" },
  { id: "wash", label: "Tint" },
  { id: "line-wash", label: "Line + tint" },
  { id: "box", label: "Frame" },
];

function StyleGlyph({ id }: { id: HighlightStyle }) {
  const gold = "#d4af6a";
  return (
    <svg viewBox="0 0 36 18" className="h-[18px] w-9" aria-hidden>
      {[3, 6, 9, 12, 15].map((y) => (
        <line key={y} x1="1" x2="35" y1={y} y2={y} stroke="currentColor" strokeOpacity="0.35" strokeWidth="0.6" />
      ))}
      <line x1="12" x2="12" y1="3" y2="15" stroke="currentColor" strokeOpacity="0.45" strokeWidth="0.7" />
      <line x1="24" x2="24" y1="3" y2="15" stroke="currentColor" strokeOpacity="0.45" strokeWidth="0.7" />
      {(id === "wash" || id === "line-wash") && <rect x="12" y="1" width="12" height="16" rx="1.5" fill={gold} fillOpacity="0.22" />}
      {id === "box" && <rect x="12.5" y="1.5" width="11" height="15" rx="1.5" fill="none" stroke={gold} strokeWidth="0.9" />}
      {id === "underline" && <line x1="13" x2="23" y1="17" y2="17" stroke={gold} strokeWidth="1.6" strokeLinecap="round" />}
      {(id === "line" || id === "line-wash") && <line x1="17" x2="17" y1="2" y2="16" stroke={gold} strokeWidth="1.6" strokeLinecap="round" />}
    </svg>
  );
}

function HighlightPreview({ settings }: { settings: HighlightSettings }) {
  const [bar, setBar] = useState(0);
  const startRef = useRef(0);
  const SECONDS = 1.4;
  useEffect(() => {
    startRef.current = performance.now();
    const id = window.setInterval(() => {
      const t = (performance.now() - startRef.current) / 1000;
      setBar(Math.floor(t / SECONDS) % 3);
    }, 100);
    return () => window.clearInterval(id);
  }, []);
  const getFrac = useCallback(() => {
    const t = (performance.now() - startRef.current) / 1000;
    return (t % SECONDS) / SECONDS;
  }, []);
  const edges = [0.04, 0.36, 0.68, 0.96];
  return (
    <div className="relative h-[58px] overflow-hidden rounded-md bg-[#f3efe6] px-2 pt-4">
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="absolute inset-x-0 top-[16px] h-[30px] w-full" aria-hidden>
        {[4, 9.5, 15, 20.5, 26].map((y) => (
          <line key={y} x1="4" x2="96" y1={y} y2={y} stroke="#44403c" strokeOpacity="0.55" strokeWidth="0.35" vectorEffect="non-scaling-stroke" />
        ))}
        {edges.map((x) => (
          <line key={x} x1={x * 100} x2={x * 100} y1="4" y2="26" stroke="#44403c" strokeOpacity="0.7" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
        ))}
        {[0.12, 0.22, 0.3, 0.44, 0.54, 0.62, 0.76, 0.86].map((x, i) => (
          <ellipse key={x} cx={x * 100} cy={i % 2 ? 12 : 17} rx="1.6" ry="2.2" fill="#292524" />
        ))}
      </svg>
      <PlayheadMark
        key={bar}
        box={{ x0: edges[bar], x1: edges[bar + 1], y0: 0.22, y1: 0.86 }}
        label={String(23 + bar)}
        settings={settings}
        getFrac={getFrac}
      />
    </div>
  );
}

function HighlightSettingsPanel({
  settings,
  onChange,
}: {
  settings: HighlightSettings;
  onChange: (patch: Partial<HighlightSettings>) => void;
}) {
  const hasLine = settings.style === "line" || settings.style === "line-wash" || settings.style === "underline";
  return (
    <div className="space-y-2.5">
      <HighlightPreview settings={settings} />
      <div className="flex items-center justify-between gap-2 text-[11px] text-stone-400">
        <span>Colour</span>
        <Segmented
          value={settings.tone}
          options={[
            { value: "gold", label: "Gold" },
            { value: "ink", label: "Ink" },
          ]}
          onChange={(v) => onChange({ tone: v as HighlightSettings["tone"] })}
        />
      </div>
      <Slider
        label="Strength"
        min={0.2}
        max={1}
        step={0.05}
        value={settings.strength}
        display={`${Math.round(settings.strength * 100)}%`}
        onChange={(v) => onChange({ strength: v })}
      />
      {hasLine && (
        <Slider
          label="Thickness"
          min={1}
          max={4}
          step={0.5}
          value={settings.thickness}
          display={`${settings.thickness}px`}
          onChange={(v) => onChange({ thickness: v })}
        />
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-stone-300">
        {(settings.style === "line" || settings.style === "line-wash") && (
          <Toggle label="Glide with the music" checked={settings.glide} onChange={(v) => onChange({ glide: v })} />
        )}
        <Toggle label="Bar number" checked={settings.showNumber} onChange={(v) => onChange({ showNumber: v })} />
      </div>
    </div>
  );
}

function Segmented({
  value,
  options,
  onChange,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="inline-flex rounded-md border border-stone-700 p-0.5" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded px-2 py-0.5 text-[10.5px] transition cursor-pointer ${
            value === o.value ? "bg-[#d4af6a] text-stone-950" : "text-stone-400 hover:text-stone-200"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  display,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-[11px] text-stone-400">
      <span className="w-16 shrink-0">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1 flex-1 cursor-pointer accent-[#d4af6a]"
      />
      <span className="w-9 text-right font-mono text-[10px] text-stone-300">{display}</span>
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3 w-3 cursor-pointer accent-[#d4af6a]"
      />
      {label}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Toolbar button + panel

export function BarMapControl({ state }: { state: ScorePdfBarMapState }) {
  const [showLook, setShowLook] = useState(false);
  const s = state;
  if (!s.isAdmin && (!s.available || s.unavailable || !s.hasMap)) return null;

  const placed = s.bars.length;
  const total = s.measures.length;
  const draft = s.draft;
  const options = s.movementOptions.length
    ? s.movementOptions
    : [1, 2, 3, 4].map((n) => ({ number: n, label: `Movement ${n}` }));
  return (
    <div className="relative shrink-0">
      <div className="h-8 inline-flex items-stretch rounded-lg border border-stone-800 bg-stone-900/60 text-[11px]">
        <button
          type="button"
          onClick={() => s.setPanelOpen(!s.panelOpen)}
          className={`inline-flex items-center gap-1 px-2 font-medium transition cursor-pointer ${
            s.panelOpen ? "text-[#e3c27d]" : "text-stone-300 hover:text-[#e3c27d]"
          }`}
          aria-expanded={s.panelOpen}
        >
          <ListMusic className="w-3.5 h-3.5 sm:w-3 sm:h-3" aria-hidden />
          <span className="sr-only sm:not-sr-only">Bars</span>
          {s.hasMap && s.active && (
            <span className="font-mono text-[10px] text-[#e3c27d]">{s.measures[s.active.index]?.n}</span>
          )}
        </button>
        {s.hasMap && (
          <button
            type="button"
            role="switch"
            aria-checked={s.followBars}
            onClick={() => s.setFollowBars(!s.followBars)}
            title="Click a bar to play from there"
            aria-label="Click a bar to play from there"
            className={`inline-flex items-center gap-1 border-l border-stone-800 px-2 rounded-r-lg transition cursor-pointer ${
              s.followBars ? "bg-[#d4af6a] text-stone-950" : "text-stone-400 hover:text-stone-200"
            }`}
          >
            <Play className="w-3 h-3" />
            <span className="hidden lg:inline">Click to play</span>
          </button>
        )}
      </div>

      {s.panelOpen && (
        <div className="absolute right-0 top-full z-50 mt-1.5 max-h-[min(74vh,680px)] w-[21rem] max-sm:fixed max-sm:inset-x-2 max-sm:top-12 max-sm:w-auto overflow-y-auto rounded-xl border border-stone-700/90 bg-stone-950 text-left shadow-2xl">
          {/* Movement tabs + close */}
          <div className="flex items-center gap-1 border-b border-stone-800/80 px-2 pt-2">
            <div
              role="tablist"
              aria-label="Movement"
              className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto [scrollbar-width:none]"
            >
              {options.map((o) => {
                const current = (s.editing ? (draft?.movement ?? s.movement) : s.shownMovement) === o.number;
                const locked = s.editing || Boolean(s.sync);
                return (
                  <button
                    key={o.number}
                    type="button"
                    role="tab"
                    aria-selected={current}
                    disabled={locked && !current}
                    title={movementTitle(o.label)}
                    onClick={() => s.setMovement(o.number)}
                    className={`relative shrink-0 rounded-t-md px-2.5 pb-2 pt-1 font-serif text-[13px] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-35 ${
                      current ? "text-[#f3efe6]" : "text-stone-500 hover:text-stone-200"
                    }`}
                  >
                    {toRoman(o.number)}
                    {s.maps[o.number] && (
                      <span
                        aria-label="mapped"
                        className={`absolute right-1 top-1 h-1 w-1 rounded-full ${current ? "bg-[#d4af6a]" : "bg-stone-500"}`}
                      />
                    )}
                    {current && <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[#d4af6a]" />}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => s.setPanelOpen(false)}
              className="mb-1.5 rounded-md p-1 text-stone-500 hover:bg-white/5 hover:text-stone-200 cursor-pointer"
              aria-label="Close bar map"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-3">
          {s.unavailable && (
            <p className="mb-2 rounded-md border border-amber-700/50 bg-amber-950/30 px-2 py-1.5 text-[11px] leading-relaxed text-amber-200/90">
              {s.unavailable} You can map bars, but saving will fail until the tables exist.
            </p>
          )}
          {!s.available ? (
            <p className="text-[11.5px] leading-relaxed text-stone-400">
              Bar maps attach to a registered edition. Match this PDF to the Opus registry first.
            </p>
          ) : (
            <>
              {!s.editing && (
                <div>
                  <h3 className="font-serif text-[15px] leading-snug text-[#f3efe6]">
                    {movementTitle(
                      options.find((o) => o.number === s.shownMovement)?.label ?? `Movement ${s.shownMovement}`
                    )}
                  </h3>
                  {s.hasMap ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-400">
                      <span className="font-mono tabular-nums">
                        {placed === total ? total : `${placed}/${total}`} bars
                        {s.repeats.length ? ` · ${s.repeats.length} repeat${s.repeats.length > 1 ? "s" : ""}` : ""}
                      </span>
                      <SyncStatus state={s} />
                    </div>
                  ) : (
                    <p className="mt-1 text-[11px] text-stone-500">Not mapped on this edition yet.</p>
                  )}
                </div>
              )}

              {s.hasMap && !s.editing && (
                <section className="mt-3.5" aria-labelledby="bar-map-look">
                  <div className="mb-1.5 flex items-center justify-between">
                    <h4 id="bar-map-look" className="text-[10px] font-medium uppercase tracking-[0.12em] text-stone-500">
                      Highlight
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowLook((v) => !v)}
                      aria-expanded={showLook}
                      className="inline-flex items-center gap-0.5 text-[10.5px] text-stone-500 hover:text-stone-200 cursor-pointer"
                    >
                      {showLook ? "Less" : "Fine-tune"}
                      <ChevronDown
                        className={`w-3 h-3 transition-transform motion-reduce:transition-none ${showLook ? "rotate-180" : ""}`}
                      />
                    </button>
                  </div>
                  <StylePicker settings={s.highlight} onChange={s.setHighlight} />
                  {showLook && (
                    <div className="mt-2.5">
                      <HighlightSettingsPanel settings={s.highlight} onChange={s.setHighlight} />
                    </div>
                  )}
                </section>
              )}

              {s.isAdmin && !s.editing && !s.sync && (
                <section className="mt-3.5 border-t border-stone-800/80 pt-3" aria-labelledby="bar-map-admin">
                  <h4 id="bar-map-admin" className="mb-2 text-[10px] font-medium uppercase tracking-[0.12em] text-stone-500">
                    Admin
                  </h4>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PanelButton
                      onClick={() => {
                        s.beginEdit();
                        s.setPanelOpen(false);
                      }}
                    >
                      <PenLine className="w-3 h-3" aria-hidden />
                      {s.hasMap ? "Edit bars" : "Map bars"}
                    </PanelButton>
                    {s.hasMap && <SyncStart state={s} />}
                  </div>
                </section>
              )}

              {s.sync && (
                <p className="mt-2 rounded-md border border-[#d4af6a]/30 bg-[#d4af6a]/[0.06] px-2 py-1.5 text-[11px] leading-relaxed text-stone-300">
                  Syncing to the recording. The tap button and the timing strip are just below the toolbar.
                </p>
              )}

              {s.editing && (
                <p className="text-[11.5px] leading-relaxed text-stone-400">
                  Editing bars on the page. Click a bar for its tools; the edit bar under the top bar has Find bars,
                  MusicXML and Save.
                </p>
              )}
            </>
          )}
          </div>
        </div>
      )}
    </div>
  );
}

function movementTitle(label: string) {
  return label.replace(/^\s*\d+[.)]\s*/, "");
}

function toRoman(n: number) {
  if (n < 1 || n > 39) return String(n);
  const tens = ["", "X", "XX", "XXX"][Math.floor(n / 10)];
  const ones = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][n % 10];
  return tens + ones;
}

function SyncStatus({ state: s }: { state: ScorePdfBarMapState }) {
  const [dot, text, hint] = !s.playingThisWork
    ? ["bg-stone-600", "Not playing", "Click a bar to start the recording there."]
    : s.synced
      ? ["bg-emerald-400", "Synced to this recording", "Bar timings were tapped for this recording."]
      : [
          "bg-amber-400",
          "Estimated timing",
          "Spread over the movement's length; sync the recording for bar accuracy.",
        ];
  return (
    <span className="inline-flex items-center gap-1.5" title={hint}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden />
      {text}
    </span>
  );
}

function StylePicker({
  settings,
  onChange,
}: {
  settings: HighlightSettings;
  onChange: (patch: Partial<HighlightSettings>) => void;
}) {
  return (
    <div className="grid grid-cols-5 gap-1" role="radiogroup" aria-label="Highlight style">
      {STYLE_OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={settings.style === o.id}
          onClick={() => onChange({ style: o.id })}
          className={`flex flex-col items-center gap-0.5 rounded-md border px-0.5 py-1.5 text-[9.5px] leading-tight transition-colors cursor-pointer ${
            settings.style === o.id
              ? "border-[#d4af6a]/70 bg-[#d4af6a]/10 text-[#e3c27d]"
              : "border-stone-800 text-stone-400 hover:border-stone-600 hover:text-stone-200"
          }`}
        >
          <StyleGlyph id={o.id} />
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SyncStart({ state }: { state: ScorePdfBarMapState }) {
  const s = state;
  const [label, setLabel] = useState("");
  const index = label.trim() ? s.measures.findIndex((m) => m.n === label.trim()) : -1;
  const passes = s.timeline && index >= 0 ? s.timeline.order.filter((o) => o.i === index).length : 0;
  const [pass, setPass] = useState(1);
  const fallback = s.measures[s.firstBarOnPage]?.n ?? "1";
  return (
    <form
      aria-label="Sync bar timings to the recording"
      className="inline-flex h-[26px] items-stretch rounded-md border border-stone-700 bg-stone-900 text-[11px] focus-within:border-[#d4af6a]/60"
      onSubmit={(e) => {
        e.preventDefault();
        if (label.trim() && index < 0) return;
        s.startSync(index >= 0 ? index : s.firstBarOnPage, Math.min(pass, Math.max(1, passes)));
      }}
    >
      <button
        type="submit"
        disabled={!s.hasRecording || (Boolean(label.trim()) && index < 0)}
        title={s.hasRecording ? "Tap along with the recording to time each bar" : "Play one of this work's recordings first"}
        className="inline-flex items-center gap-1 rounded-l-md px-2.5 text-stone-200 hover:text-[#e3c27d] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
      >
        <Timer className="w-3 h-3" aria-hidden />
        Sync timings
      </button>
      <label className="flex items-center gap-1 border-l border-stone-700/80 pl-2 pr-1 text-stone-500">
        bar
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={fallback}
          inputMode="numeric"
          aria-label="Bar to start syncing from"
          className={`w-9 bg-transparent font-mono text-[11px] text-stone-200 placeholder:text-stone-500 outline-none ${
            label.trim() && index < 0 ? "text-red-300" : ""
          }`}
        />
      </label>
      {passes > 1 && (
        <select
          value={pass}
          onChange={(e) => setPass(Number(e.target.value))}
          aria-label="Which time through"
          className="border-l border-stone-700/80 bg-transparent px-1 text-[11px] text-stone-200 outline-none"
        >
          {Array.from({ length: passes }, (_, i) => (
            <option key={i} value={i + 1}>
              {i === 0 ? "1st time" : passLabel(i + 1)}
            </option>
          ))}
        </select>
      )}
    </form>
  );
}


// ---------------------------------------------------------------------------
// Sync dock: tap the downbeats, then fix them on a timing strip

const fmtTime = (sec: number) => {
  const s0 = Math.max(0, sec);
  const m = Math.floor(s0 / 60);
  const s1 = s0 - m * 60;
  return `${m}:${s1 < 10 ? "0" : ""}${s1.toFixed(1)}`;
};

/**
 * While editing bars: one slim bar under the viewer's top bar with the
 * movement-wide tools. Per-bar work happens on the page (BarToolbar).
 */
export function BarMapEditDock({ state }: { state: ScorePdfBarMapState }) {
  const s = state;
  const draft = s.draft;
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [countInput, setCountInput] = useState("");
  const [sheet, setSheet] = useState<"setup" | "keys" | null>(null);
  const noBars = Boolean(draft && !draft.measures.length);
  useEffect(() => {
    if (noBars) setSheet("setup");
  }, [noBars]);
  const open = Boolean(draft?.open);
  // Pinning bar 1 started the count: give the page its room back
  useEffect(() => {
    if (open) setSheet(null);
  }, [open]);
  const commitCount = () => {
    if (countInput) s.setBarCount(Number(countInput));
    setCountInput("");
  };
  if (!s.editing || !draft) return null;
  const placed = Math.max(0, Math.min(draft.measures.length, draft.boxes.length - draft.start));
  const total = draft.measures.length;
  const title =
    s.movementOptions.find((o) => o.number === draft.movement)?.label.replace(/^\s*\d+[.)]\s*/, "") ??
    `Movement ${draft.movement}`;
  const reps = repeatSections(draft.measures);

  return (
    <div className="relative z-20 shrink-0 border-b border-stone-800 bg-[#14120f] px-3 py-1.5 text-[11px] text-stone-300">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#e3c27d]">
          <PenLine className="w-3 h-3" aria-hidden />
          Editing bars
        </span>
        <span className="min-w-0 truncate font-serif text-[12.5px] text-stone-100">
          {toRoman(draft.movement)}. {title}
        </span>
        <span
          className={`font-mono tabular-nums ${total && placed === total && !draft.open ? "text-stone-400" : "text-amber-300/90"}`}
          title={
            draft.open
              ? "Click the movement's last bar and press Last bar to finish the count"
              : "Boxes placed for the movement's bars"
          }
        >
          {draft.open ? "last bar not marked" : total ? `${placed}/${total}` : "not numbered yet"}
        </span>

        <span className="flex-1" />

        <DockButton onClick={() => void s.detectBars()} disabled={Boolean(s.detecting)}>
          {s.detecting ? <Loader2 className="w-3 h-3 animate-spin" /> : <ScanLine className="w-3 h-3" />}
          {s.detecting
            ? `Page ${s.detecting.done}/${s.detecting.total}`
            : draft.boxes.length
              ? "Find bars again"
              : "Find bars"}
        </DockButton>
        {draft.boxes.length > 0 && (
          <DockButton
            onClick={() => void s.detectRests()}
            disabled={Boolean(s.detecting)}
            label="Counts the long rests with a number over them and keeps your other corrections"
          >
            Count long rests
          </DockButton>
        )}
        <DockButton active={sheet === "setup"} onClick={() => setSheet(sheet === "setup" ? null : "setup")}>
          <FileMusic className="w-3 h-3" />
          Bar list
        </DockButton>
        <DockButton
          active={sheet === "keys"}
          onClick={() => setSheet(sheet === "keys" ? null : "keys")}
          label="Keys and mouse"
        >
          <Keyboard className="w-3 h-3" />
        </DockButton>
        <span className="mx-0.5 h-4 w-px bg-stone-700/80" aria-hidden />
        <button
          type="button"
          onClick={s.cancelEdit}
          className="h-7 rounded-md px-2.5 text-stone-300 hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer"
        >
          {draft.dirty ? "Discard" : "Done"}
        </button>
        <button
          type="button"
          onClick={() => void s.saveMap()}
          disabled={s.saving || !draft.measures.length || !draft.dirty}
          className="h-7 rounded-md bg-[#d4af6a] px-3 font-medium text-stone-950 hover:bg-[#e3c27d] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          {s.saving ? "Saving…" : "Save"}
        </button>
      </div>

      {s.error && <p className="mt-1 text-[11px] text-red-300">{s.error}</p>}

      {sheet === "setup" && (
        <div className="mt-2 grid gap-3 border-t border-stone-800 pt-2 sm:grid-cols-2">
          <div>
            <p className="text-stone-200">Bars in this movement</p>
            <p className="mt-0.5 text-stone-500">
              {draft.open
                ? "Click the movement's last bar and press Last bar to finish the count."
                : total
                  ? `${total} bars · ${draft.source ?? "typed in"}`
                  : draft.boxes.length
                    ? "Click the first bar on the page and pin it as 1. Or load a MusicXML file, or type the number of bars."
                    : "Press Find bars, then click the first bar and pin it as 1. Or load a MusicXML file, or type the number of bars."}
            </p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <DockButton onClick={() => fileRef.current?.click()}>Load MusicXML</DockButton>
              <input
                ref={fileRef}
                type="file"
                accept=".musicxml,.xml,.mxl"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void s.loadMusicXml(f);
                  e.target.value = "";
                }}
              />
              <span className="text-stone-600">or</span>
              <input
                inputMode="numeric"
                value={countInput}
                onChange={(e) => setCountInput(e.target.value.replace(/\D/g, ""))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitCount();
                }}
                onBlur={commitCount}
                placeholder="Bars"
                aria-label="Bar count"
                className="h-7 w-16 rounded-md border border-stone-700 bg-stone-900 px-1.5 text-stone-200 outline-none focus:border-[#d4af6a]/70"
              />
            </div>
          </div>
          <div>
            <p className="text-stone-200">Repeats</p>
            <p className="mt-0.5 text-stone-500">
              {reps.length
                ? reps.map((r) => `Bars ${r.from}–${r.to}${r.times > 2 ? ` ×${r.times}` : ""}`).join(" · ")
                : "None. Click a bar and use ‖: or :‖ to mark one."}
            </p>
            <p className="mt-1 text-[10.5px] text-stone-600">Each recording can leave a repeat out when you sync it.</p>
          </div>
        </div>
      )}

      {sheet === "keys" && (
        <div className="mt-2 grid gap-x-6 gap-y-1 border-t border-stone-800 pt-2 text-[10.5px] text-stone-400 sm:grid-cols-2">
          <p><b className="font-medium text-stone-200">Click a bar</b> for its tools: pin the printed number, bars in a multi-bar rest, split, add, delete, repeats, endings, pause.</p>
          <p><b className="font-medium text-stone-200">Drag a gold handle</b> to move an edge; past the middle of the next bar it joins the two.</p>
          <p><b className="font-medium text-stone-200">Drag on empty paper</b> to add a bar.</p>
          <p>
            <Kbd>←</Kbd><Kbd>→</Kbd> right edge · <Kbd>⌥</Kbd>+arrows left/bottom · <Kbd>↑</Kbd><Kbd>↓</Kbd> top ·{" "}
            <Kbd>⇧</Kbd> bigger steps · <Kbd>Tab</Kbd> next bar
          </p>
          <p>
            <Kbd>⌫</Kbd> delete, then <Kbd>←</Kbd> join before · <Kbd>→</Kbd> join after · <Kbd>⌫</Kbd> remove
          </p>
        </div>
      )}
    </div>
  );
}

function DockButton({
  children,
  onClick,
  disabled,
  active,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`inline-flex h-7 items-center gap-1 rounded-md px-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
        active ? "bg-white/[0.08] text-stone-50" : "text-stone-300 hover:bg-white/[0.06] hover:text-stone-100"
      }`}
    >
      {children}
    </button>
  );
}

export function BarMapSyncDock({ state }: { state: ScorePdfBarMapState }) {
  const s = state;
  const [redoLabel, setRedoLabel] = useState("");
  const [redoPass, setRedoPass] = useState(1);
  if (!s.sync) return null;
  const tl = s.timeline;
  const step = s.cursorStep;
  const nextLabel = step ? s.measures[step.i]?.n : null;
  const done = !step;
  const redoIndex = s.measures.findIndex((m) => m.n === redoLabel.trim());
  const passes = tl && redoIndex >= 0 ? tl.order.filter((o) => o.i === redoIndex).length : 0;

  return (
    <div className="relative z-20 shrink-0 border-b border-stone-800 bg-[#14120f] px-3 pb-2.5 pt-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            s.pressTap();
          }}
          onPointerUp={s.releaseTap}
          onPointerCancel={s.releaseTap}
          onKeyDown={(e) => e.preventDefault()}
          disabled={done}
          className="group flex h-12 min-w-[9.5rem] flex-col items-start justify-center rounded-lg bg-[#d4af6a] px-3.5 text-left text-stone-950 shadow-[0_6px_18px_rgba(212,175,106,0.18)] transition active:scale-[0.98] disabled:opacity-40 cursor-pointer"
        >
          <span className="text-[10px] font-semibold uppercase tracking-wider opacity-70">
            {s.isPlaying ? "Tap on the downbeat" : "Press to play"}
          </span>
          <span className="font-serif text-[15px] font-semibold leading-tight">
            {done ? "All bars timed" : `Bar ${nextLabel}`}
            {step && step.k > 1 && (
              <span className="ml-1 font-sans text-[10.5px] font-medium opacity-75">{passLabel(step.k)}</span>
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={s.togglePlayback}
          aria-label={s.isPlaying ? "Pause" : "Play"}
          title="Pause or play (P or Enter)"
          className="flex h-12 w-10 items-center justify-center rounded-lg border border-stone-700 text-stone-200 hover:border-[#d4af6a]/70 hover:text-[#e3c27d] cursor-pointer"
        >
          {s.isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>

        {!s.isPlaying && !done && (
          <button
            type="button"
            onClick={s.tapNow}
            title="Mark the downbeat at the playhead (T)"
            className="rounded-md border border-[#d4af6a]/60 bg-[#d4af6a]/10 px-2 py-1 text-[11px] text-[#e3c27d] hover:bg-[#d4af6a]/20 cursor-pointer"
          >
            Set bar {nextLabel} here
          </button>
        )}

        <div className="min-w-[12rem] text-[10.5px] leading-relaxed text-stone-400">
          <div>
            <Kbd>Space</Kbd> tap · hold to pause · <Kbd>P</Kbd> pause · <Kbd>⌫</Kbd> undo
          </div>
          <div className="text-stone-500">
            {s.isPlaying ? (
              <>
                <Kbd>←</Kbd>
                <Kbd>→</Kbd> skip 2 s ·{" "}
              </>
            ) : (
              <>
                <Kbd>←</Kbd>
                <Kbd>→</Kbd> step 50 ms (<Kbd>⇧</Kbd> 0.5 s) · <Kbd>T</Kbd> set here ·{" "}
              </>
            )}
            {s.sync.taps.length} bar{s.sync.taps.length === 1 ? "" : "s"} timed
          </div>
        </div>

        <button
          type="button"
          onClick={s.undoTap}
          disabled={!s.sync.history.length}
          className="inline-flex items-center gap-1 rounded-md border border-stone-700 px-2 py-1 text-[11px] text-stone-300 hover:text-stone-100 disabled:opacity-35 cursor-pointer"
        >
          <Undo2 className="h-3 w-3" /> Undo
        </button>

        <form
          className="flex items-center gap-1 text-[11px] text-stone-400"
          onSubmit={(e) => {
            e.preventDefault();
            if (!tl || redoIndex < 0) return;
            const pos = positionOf(tl.order, redoIndex, Math.min(redoPass, Math.max(1, passes)));
            if (pos >= 0) s.redoFrom(pos);
          }}
        >
          <span>Start from bar</span>
          <input
            value={redoLabel}
            onChange={(e) => setRedoLabel(e.target.value)}
            inputMode="numeric"
            aria-label="Bar to re-tap from"
            className="w-12 rounded-md border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-[11px] text-stone-200"
          />
          {passes > 1 && (
            <select
              value={redoPass}
              onChange={(e) => setRedoPass(Number(e.target.value))}
              aria-label="Which time through"
              className="rounded-md border border-stone-700 bg-stone-900 px-1 py-0.5 text-[11px] text-stone-200"
            >
              {Array.from({ length: passes }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i === 0 ? "1st time" : passLabel(i + 1)}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            disabled={redoIndex < 0}
            className="inline-flex items-center gap-1 rounded-md border border-stone-700 px-1.5 py-0.5 text-stone-300 hover:text-stone-100 disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="h-3 w-3" /> Go
          </button>
        </form>

        <div className="flex items-center gap-1.5 text-[11px] text-stone-400">
          <span>Speed</span>
          <Segmented
            value={String(s.playbackRate)}
            options={(s.localActive ? [0.1, 0.25, 0.5, 0.75, 1] : [0.25, 0.5, 0.75, 1]).map((r) => ({
              value: String(r),
              label: `${r}×`,
            }))}
            onChange={(v) => s.setPlaybackRate(Number(v))}
          />
        </div>

        <div className="flex items-center gap-1 text-[11px] text-stone-400">
          <span>All taps</span>
          <button
            type="button"
            onClick={() => s.shiftAll(-0.05)}
            className="rounded-md border border-stone-700 px-1.5 py-0.5 font-mono text-[10.5px] text-stone-300 hover:text-stone-100 cursor-pointer"
            title="Move every tap 50 ms earlier"
          >
            −50ms
          </button>
          <button
            type="button"
            onClick={() => s.shiftAll(0.05)}
            className="rounded-md border border-stone-700 px-1.5 py-0.5 font-mono text-[10.5px] text-stone-300 hover:text-stone-100 cursor-pointer"
            title="Move every tap 50 ms later"
          >
            +50ms
          </button>
        </div>

        {s.repeats.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-400">
            {s.repeats.map((r) => (
              <Toggle
                key={r.key}
                label={`Repeat ${r.from}–${r.to} played`}
                checked={!s.sync!.skip.includes(r.key)}
                onChange={() => s.toggleSkip(r.key)}
              />
            ))}
          </div>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void s.saveSync()}
            disabled={s.saving || !s.sync.dirty}
            className="rounded-md bg-[#d4af6a] px-3 py-1 text-[11px] font-medium text-stone-950 disabled:opacity-40 cursor-pointer"
          >
            {s.saving ? "Saving…" : `Save ${s.sync.taps.length} timings`}
          </button>
          <button
            type="button"
            onClick={s.cancelSync}
            className="rounded-md border border-stone-700 px-3 py-1 text-[11px] text-stone-300 hover:text-stone-100 cursor-pointer"
          >
            {s.sync.dirty ? "Discard" : "Close"}
          </button>
        </div>
      </div>
      <LocalAudioRow state={s} />
      {tl && <TimingStrip state={s} timeline={tl} />}
    </div>
  );
}

function LocalAudioRow({ state }: { state: ScorePdfBarMapState }) {
  const s = state;
  const fileRef = useRef<HTMLInputElement | null>(null);
  const a = s.localAudio;
  const nudge = (d: number) => a && s.setLocalOffset(a.offset + d);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-stone-400">
      <input
        ref={fileRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg,.aac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void s.loadLocalAudio(f);
          e.target.value = "";
        }}
      />
      {!a ? (
        <>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={s.localLoading}
            className="inline-flex items-center gap-1.5 rounded-md border border-stone-700 px-2 py-1 text-stone-200 hover:border-[#d4af6a]/70 disabled:opacity-50 cursor-pointer"
          >
            {s.localLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <AudioLines className="h-3 w-3" />}
            {s.localLoading ? "Reading the audio…" : "Load audio file"}
          </button>
          <span className="text-stone-500">
            Your own copy of this recording: shows the waveform, snaps taps to attacks, plays down to 0.1×. Stays in this browser.
          </span>
        </>
      ) : (
        <>
          <span className="inline-flex max-w-[14rem] items-center gap-1.5 truncate text-stone-300" title={a.name}>
            <AudioLines className="h-3 w-3 shrink-0 text-[#d4af6a]" />
            <span className="truncate">{a.name}</span>
          </span>
          <Toggle label="Play from this file" checked={s.useLocal} onChange={s.setUseLocal} />
          <Toggle label="Snap taps to attacks (⌥ off)" checked={s.snapToAttacks} onChange={s.setSnapToAttacks} />
          <span className="inline-flex items-center gap-1">
            <span title="Where the file starts in the video">Line-up</span>
            <span className="w-16 text-center font-mono text-[10.5px] text-stone-200">
              {a.offset >= 0 ? "+" : "−"}
              {Math.abs(a.offset).toFixed(3)}s
            </span>
            {[-0.1, -0.01, 0.01, 0.1].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => nudge(d)}
                className="rounded border border-stone-700 px-1 font-mono text-[10px] text-stone-300 hover:text-stone-100 cursor-pointer"
              >
                {d > 0 ? "+" : "−"}
                {Math.abs(d) * 1000}
              </button>
            ))}
            <button
              type="button"
              onClick={s.realignLocal}
              className="ml-1 rounded border border-stone-700 px-1.5 text-[10.5px] text-stone-300 hover:text-stone-100 cursor-pointer"
              title="Find the line-up that puts your taps on note attacks"
            >
              Line up with taps
            </button>
          </span>
          <button
            type="button"
            onClick={s.unloadLocal}
            className="text-stone-500 hover:text-stone-200 cursor-pointer"
          >
            Remove file
          </button>
        </>
      )}
    </div>
  );
}

function TimingStrip({ state, timeline }: { state: ScorePdfBarMapState; timeline: BarTimeline }) {
  const s = state;
  const [len, setLen] = useState(16);
  const [follow, setFollow] = useState(true);
  const [manualStart, setManualStart] = useState(0);
  const [, setTick] = useState(0);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const waveRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ pos: number; lo: number; hi: number } | null>(null);
  const scrubRef = useRef(false);
  const getTime = s.getTime;
  const audio = s.localAudio;
  const WAVE_H = 44;
  const top = audio ? WAVE_H + 4 : 4;

  // Re-render a few times a second so bars scroll in; the motion itself runs on rAF
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 400);
    return () => window.clearInterval(id);
  }, []);

  const windowStart = useCallback(
    () => (follow ? getTime() - len * 0.3 : manualStart),
    [follow, getTime, len, manualStart]
  );
  const base = windowStart();

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const start = windowStart();
      if (layerRef.current) layerRef.current.style.transform = `translateX(${(-(start - base) / len) * 100}%)`;
      if (playheadRef.current) playheadRef.current.style.left = `${((getTime() - start) / len) * 100}%`;
      if (audio && waveRef.current) drawWave(waveRef.current, audio, start, len);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [windowStart, base, len, getTime, audio]);

  const { order, starts } = timeline;
  const measures = s.measures;
  const tappedPos = useMemo(() => {
    const keyPos = new Map<string, number>();
    order.forEach((st, p) => keyPos.set(`${measures[st.i]?.n}|${st.k}`, p));
    const out = new Map<number, number>();
    for (const t of s.sync?.taps ?? []) {
      const p = keyPos.get(`${t.m}|${t.k ?? 1}`);
      if (p !== undefined) out.set(p, t.sec);
    }
    return out;
  }, [order, measures, s.sync]);

  const from = base - len * 0.4;
  const to = base + len * 1.6;
  const visible: number[] = [];
  for (let p = 0; p < order.length; p++) {
    if (starts[p + 1] < from) continue;
    if (starts[p] > to) break;
    visible.push(p);
  }
  const pct = (sec: number) => `${((sec - base) / len) * 100}%`;
  const tickStep = len <= 8 ? 1 : len <= 20 ? 2 : len <= 45 ? 5 : 10;
  const ticks: number[] = [];
  for (let t = Math.ceil(from / tickStep) * tickStep; t <= to; t += tickStep) ticks.push(t);

  const secAt = (clientX: number) => {
    const r = areaRef.current?.getBoundingClientRect();
    if (!r) return 0;
    return windowStart() + ((clientX - r.left) / r.width) * len;
  };

  const tappedSorted = [...tappedPos.entries()].sort((a, b) => a[0] - b[0]);
  const neighbours = (pos: number) => {
    let lo = -Infinity;
    let hi = Infinity;
    for (const [p, sec] of tappedSorted) {
      if (p < pos) lo = sec;
      else if (p > pos) {
        hi = sec;
        break;
      }
    }
    return { lo: lo + 0.05, hi: hi - 0.05 };
  };

  return (
    <div className="mt-2 flex items-stretch gap-2">
      <div
        ref={areaRef}
        className="relative flex-1 select-none overflow-hidden rounded-md border border-stone-800 bg-stone-950"
        style={{ height: audio ? 52 + WAVE_H : 52 }}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            setLen((l) => clamp(l * Math.exp(e.deltaY * 0.002), 4, 90));
          } else {
            const start = windowStart();
            setFollow(false);
            setManualStart(start + ((e.deltaX || e.deltaY) / 600) * len);
          }
        }}
      >
        <div ref={layerRef} className="absolute inset-0 will-change-transform">
          {visible.map((p) => {
            const st = order[p];
            const isActive = s.active?.pos === p;
            const isCursor = s.cursor === p;
            const left = pct(starts[p]);
            const width = `${((starts[p + 1] - starts[p]) / len) * 100}%`;
            return (
              <button
                key={`blk-${p}`}
                type="button"
                onClick={() => s.seekTime(Math.max(0, starts[p]), true)}
                title={`Bar ${measures[st.i]?.n}${st.k > 1 ? ` (${passLabel(st.k)})` : ""} · ${fmtTime(starts[p])} · click to play from here`}
                className={`absolute h-[30px] overflow-hidden border-l border-transparent px-1 text-left font-mono text-[10px] leading-[30px] transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#d4af6a]/25 text-[#f3efe6]"
                    : p % 2
                      ? "bg-stone-800/45 text-stone-400 hover:bg-stone-700/50"
                      : "bg-stone-800/25 text-stone-400 hover:bg-stone-700/50"
                } ${isCursor ? "outline-1 outline-dashed outline-[#d4af6a]/70 -outline-offset-1" : ""}`}
                style={{ left, width, top }}
              >
                {measures[st.i]?.n}
                {st.k > 1 && <sup className="ml-px text-[8px] text-[#e3c27d]">{st.k}</sup>}
              </button>
            );
          })}
          {visible.map((p) => {
            const tapped = tappedPos.has(p);
            return (
              <div
                key={`edge-${p}`}
                role="slider"
                aria-label={`Downbeat of bar ${measures[order[p].i]?.n}`}
                aria-valuenow={Math.round(starts[p] * 100) / 100}
                title={
                  tapped
                    ? "Drag to move this downbeat · double-click to let it follow its neighbours again"
                    : "Drag to fix this downbeat"
                }
                className="group absolute top-0 z-[1] flex w-3 -translate-x-1/2 cursor-ew-resize justify-center"
                style={{ left: pct(starts[p]), height: top + 34 }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const start = windowStart();
                  setFollow(false);
                  setManualStart(start);
                  const { lo, hi } = neighbours(p);
                  dragRef.current = { pos: p, lo, hi };
                }}
                onPointerMove={(e) => {
                  const d = dragRef.current;
                  if (!d || d.pos !== p) return;
                  s.setAnchor(p, clamp(secAt(e.clientX), d.lo, d.hi), e.altKey);
                }}
                onPointerUp={(e) => {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                  dragRef.current = null;
                }}
                onDoubleClick={() => tapped && s.removeAnchor(p)}
              >
                <span
                  className={`h-full transition-colors ${
                    tapped
                      ? "w-[2px] bg-[#d4af6a]"
                      : "w-px bg-stone-600 group-hover:bg-stone-300"
                  }`}
                />
                {tapped && <span className="absolute -top-0.5 h-1.5 w-1.5 rounded-full bg-[#d4af6a]" />}
              </div>
            );
          })}
          {ticks.map((t) => (
            <span
              key={`t-${t}`}
              className="pointer-events-none absolute bottom-0.5 -translate-x-1/2 font-mono text-[8.5px] text-stone-600"
              style={{ left: pct(t) }}
            >
              {fmtTime(t).replace(/\.0$/, "")}
            </span>
          ))}
        </div>
        {audio && (
          <canvas
            ref={waveRef}
            className="absolute inset-x-0 top-0 cursor-ew-resize"
            style={{ height: WAVE_H, width: "100%" }}
            title="Drag to scrub and hear the music"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              scrubRef.current = true;
              setManualStart(windowStart());
              setFollow(false);
              s.playSnippet(secAt(e.clientX));
            }}
            onPointerMove={(e) => scrubRef.current && s.playSnippet(secAt(e.clientX))}
            onPointerUp={() => (scrubRef.current = false)}
            onPointerCancel={() => (scrubRef.current = false)}
          />
        )}
        {/* Time ruler: drag it to scrub */}
        <div
          className="absolute inset-x-0 bottom-0 z-[1] h-[14px] cursor-ew-resize"
          title="Drag to scrub and hear the music"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            scrubRef.current = true;
            setManualStart(windowStart());
            setFollow(false);
            s.playSnippet(secAt(e.clientX));
          }}
          onPointerMove={(e) => scrubRef.current && s.playSnippet(secAt(e.clientX))}
          onPointerUp={() => (scrubRef.current = false)}
          onPointerCancel={() => (scrubRef.current = false)}
        />
        <div
          ref={playheadRef}
          className="pointer-events-none absolute inset-y-0 z-[2] w-px bg-[#f3efe6]/80"
          style={{ left: "30%" }}
        />
      </div>
      <div className="flex flex-col justify-between gap-1">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setLen((l) => clamp(l * 1.5, 4, 90))}
            className="rounded border border-stone-700 p-1 text-stone-400 hover:text-stone-100 cursor-pointer"
            aria-label="Show more time"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setLen((l) => clamp(l / 1.5, 4, 90))}
            className="rounded border border-stone-700 p-1 text-stone-400 hover:text-stone-100 cursor-pointer"
            aria-label="Zoom in"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setFollow(true)}
          aria-pressed={follow}
          className={`rounded border px-1.5 py-0.5 text-[10px] transition cursor-pointer ${
            follow ? "border-[#d4af6a]/70 text-[#e3c27d]" : "border-stone-700 text-stone-400 hover:text-stone-100"
          }`}
        >
          Follow
        </button>
      </div>
    </div>
  );
}

function drawWave(
  canvas: HTMLCanvasElement,
  audio: NonNullable<ScorePdfBarMapState["localAudio"]>,
  start: number,
  len: number
) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const mid = h / 2;
  const { peaks, binRate, offset, onsets } = audio;
  const secPerPx = len / w;
  ctx.fillStyle = "rgba(168,162,158,0.55)"; // stone-400
  for (let x = 0; x < w; x++) {
    const t0 = start + x * secPerPx - offset;
    const b0 = Math.floor(t0 * binRate);
    const b1 = Math.max(b0 + 1, Math.floor((t0 + secPerPx) * binRate));
    if (b1 <= 0 || b0 >= peaks.length) continue;
    let m = 0;
    for (let b = Math.max(0, b0); b < Math.min(peaks.length, b1); b++) if (peaks[b] > m) m = peaks[b];
    const amp = Math.sqrt(m) * (mid - 2);
    ctx.fillRect(x, mid - amp, 1, amp * 2 || 1);
  }
  // Note attacks
  const from = start - offset;
  const to = from + len;
  for (const o of onsets) {
    if (o.t < from) continue;
    if (o.t > to) break;
    const x = Math.round(((o.t - from) / len) * w);
    ctx.fillStyle = `rgba(212,175,106,${(0.25 + o.s * 0.6).toFixed(2)})`;
    ctx.fillRect(x, 0, Math.max(1, dpr), h * (0.25 + o.s * 0.35));
  }
}

// ---------------------------------------------------------------------------
// Small pieces

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mx-px rounded bg-stone-800 px-1 font-mono text-[9.5px] text-stone-300">{children}</kbd>
  );
}

function PanelButton({
  children,
  onClick,
  disabled,
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="inline-flex h-[26px] items-center gap-1 rounded-md border border-stone-700 bg-stone-900 px-2.5 text-[11px] text-stone-200 hover:border-[#d4af6a]/70 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
    >
      {children}
    </button>
  );
}



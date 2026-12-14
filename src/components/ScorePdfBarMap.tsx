"use client";

/**
 * Bar map for the PDF score viewer: where each bar of a movement sits on the
 * PDF, kept in step with a MusicXML measure list, plus tapped bar times for the
 * playing recording. Gives the viewer a bar-by-bar playhead, click-a-bar
 * seeking and page turns that follow the music.
 *
 * Admins build the map (find barlines on every page, fix them, choose where the
 * movement starts) and tap bar downbeats against a recording; everyone else
 * sees the result.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ListMusic, Loader2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";
import { analyzePdfPageNotation } from "@/lib/pdf-note-snap";
import {
  barAtTime,
  barBoxesFromNotation,
  buildBarTimeline,
  fitToAnchors,
  makeJoinTest,
  measuresFromCount,
  measuresFromMusicXml,
  mergeBoxes,
  readMusicXmlFile,
  splitBox,
  timeAtBar,
  type BarBox,
  type BarMeasure,
  type BarSyncPoint,
  type RecordingBarSyncRow,
  type ScoreBarMapRow,
} from "@/lib/score-bar-map";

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
  dirty: boolean;
}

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

  const [maps, setMaps] = useState<Record<number, ScoreBarMapRow>>({});
  const [syncs, setSyncs] = useState<Record<number, RecordingBarSyncRow>>({});
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [followBars, setFollowBars] = useState(false);
  const [movement, setMovement] = useState(1);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [splitArmed, setSplitArmed] = useState(false);
  const [detecting, setDetecting] = useState<{ done: number; total: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [tapping, setTapping] = useState(false);
  const [tapCursor, setTapCursorState] = useState(0);
  // Taps can come faster than renders: read and move the cursor through a ref
  const tapCursorRef = useRef(0);
  const setTapCursor = useCallback((next: number | ((c: number) => number)) => {
    const value = typeof next === "function" ? next(tapCursorRef.current) : next;
    tapCursorRef.current = value;
    setTapCursorState(value);
  }, []);
  const [taps, setTaps] = useState<BarSyncPoint[] | null>(null);
  const [activeBar, setActiveBar] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workMovements, setWorkMovements] = useState<{ number: number; label: string }[]>([]);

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
    if (!recordingId) return;
    (async () => {
      const { data, error: err } = await supabase
        .from("recording_bar_syncs" as never)
        .select("id, recording_id, movement_number, points")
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
  const shownMovement =
    !editing && playingMovement !== null && maps[playingMovement] ? playingMovement : movement;

  const savedMap = maps[shownMovement] ?? null;
  const liveMeasures = editing && draft ? draft.measures : (savedMap?.measures ?? []);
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

  const syncPoints = taps ?? syncs[shownMovement]?.points ?? null;
  const timeline = useMemo(
    () => buildBarTimeline(liveMeasures, syncPoints, movementSpan),
    [liveMeasures, syncPoints, movementSpan]
  );

  // ---- Bar-by-bar playhead ----
  const getTime = player.getPlaybackTime;
  useEffect(() => {
    if (!timeline || !playingThisWork) {
      setActiveBar(null);
      return;
    }
    const update = () => {
      const idx = barAtTime(timeline, getTime());
      setActiveBar((prev) => (prev === idx ? prev : idx));
    };
    update();
    if (!player.isPlaying) return;
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [timeline, playingThisWork, player.isPlaying, player.currentTimeSeconds, getTime]);

  // Turn the page when the sounding bar is on another one
  const lastTurnRef = useRef<number | null>(null);
  useEffect(() => {
    if (!autoFollow || !player.isPlaying || activeBar === null || editing || tapping) return;
    const box = liveBars[activeBar];
    if (!box) return;
    const target = box.p - pageOffset;
    if (target === currentPage || target < 1 || (numPages && target > numPages)) return;
    if (lastTurnRef.current === activeBar) return;
    lastTurnRef.current = activeBar;
    setCurrentPage(target);
  }, [autoFollow, player.isPlaying, activeBar, liveBars, pageOffset, currentPage, numPages, editing, tapping, setCurrentPage]);

  const seekToBar = useCallback(
    (index: number) => {
      const label = liveMeasures[index]?.n ?? String(index + 1);
      if (!playingThisWork) {
        toast(`Play a recording of this work to jump to bar ${label}.`);
        return;
      }
      const t = timeline ? timeAtBar(timeline, index) : null;
      if (t === null) {
        toast("This recording has no timing for that bar yet.");
        return;
      }
      player.seekTo(Math.max(0, t), true);
      setActiveBar(index);
    },
    [liveMeasures, playingThisWork, timeline, player, toast]
  );

  // ---- Admin: building the map ----
  const beginEdit = useCallback(() => {
    const saved = maps[movement];
    setDraft({
      movement,
      measures: saved?.measures ?? [],
      source: saved?.musicxml_source ?? null,
      boxes: saved?.bars ? [...saved.bars] : [],
      start: 0,
      dirty: false,
    });
    setEditing(true);
    setSelected(null);
    setError(null);
  }, [maps, movement]);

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
                dirty: true,
              }
            : d
        );
        toast(`Loaded ${measures.length} bars from ${file.name}${used ? ` · ${used}` : ""}.`);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not read that file.");
      }
    },
    [partName, toast]
  );

  const setBarCount = useCallback((count: number) => {
    if (!Number.isFinite(count) || count < 1) return;
    setDraft((d) =>
      d ? { ...d, measures: measuresFromCount(count), source: "Bar count", dirty: true } : d
    );
  }, []);

  const detectBars = useCallback(async () => {
    if (!pdfDoc) return;
    setError(null);
    const total = pdfDoc.numPages;
    const found: BarBox[] = [];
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
        found.push(
          ...barBoxesFromNotation(
            analyzePdfPageNotation(canvas),
            i + pageOffset,
            canvas.height / canvas.width,
            makeJoinTest(pixels, canvas.width, canvas.height)
          )
        );
        setDetecting({ done: i, total });
        // Let the page breathe between scans
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      setDetecting(null);
    }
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
    toast(`Found ${found.length} bars on ${total} pages. Click the first box of a line and pin the bar number printed there.`);
  }, [pdfDoc, pageOffset, toast]);

  const editBoxes = useCallback((fn: (boxes: BarBox[], start: number) => { boxes: BarBox[]; start: number } | null) => {
    setDraft((d) => {
      if (!d) return d;
      const r = fn([...d.boxes], d.start);
      return r ? { ...d, boxes: r.boxes, start: r.start, dirty: true } : d;
    });
  }, []);

  /** Pin the selected box to a bar number (as printed at a line start) and refit. */
  const pinSelected = useCallback(
    (label: string) => {
      if (selected === null || !draft) return;
      const index = draft.measures.findIndex((m) => m.n === label.trim());
      if (index < 0) {
        setError(`Bar ${label.trim()} isn't in this movement's bar list.`);
        return;
      }
      setError(null);
      const pinned = draft.boxes.map((b, i) => {
        if (i === selected) return { ...b, a: index };
        if (b.a === index) return { ...b, a: undefined };
        return b;
      });
      const fitted = fitToAnchors(pinned, draft.start);
      setDraft({ ...draft, boxes: fitted.boxes, start: fitted.start, dirty: true });
      // Fitting moves boxes around: keep the pinned one selected
      setSelected(fitted.boxes.findIndex((b) => b.a === index));
    },
    [selected, draft]
  );

  const unpinSelected = useCallback(() => {
    if (selected === null) return;
    editBoxes((boxes, start) => {
      boxes[selected] = { ...boxes[selected], a: undefined };
      return fitToAnchors(boxes, start);
    });
  }, [selected, editBoxes]);

  const markStart = useCallback(() => {
    if (!draft?.measures.length) {
      if (selected !== null) editBoxes((boxes) => ({ boxes, start: selected }));
      return;
    }
    pinSelected(draft.measures[0].n);
  }, [draft, selected, editBoxes, pinSelected]);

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

  const splitAt = useCallback(
    (index: number, x: number) => {
      editBoxes((boxes, start) => {
        const parts = boxes[index] ? splitBox(boxes[index], x) : null;
        if (!parts) return null;
        boxes.splice(index, 1, parts[0], parts[1]);
        return { boxes, start: index < start ? start + 1 : start };
      });
      setSplitArmed(false);
    },
    [editBoxes]
  );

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

  const saveMap = useCallback(async () => {
    if (!draft || !scoreFileId) return;
    const bars = draft.boxes.slice(draft.start, draft.start + draft.measures.length);
    if (!draft.measures.length) {
      setError("Load the movement's MusicXML or enter its bar count first.");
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
      setError(err?.message ?? "Could not save the bar map.");
      return;
    }
    setMaps((m) => ({ ...m, [draft.movement]: data as unknown as ScoreBarMapRow }));
    setDraft((d) => (d ? { ...d, dirty: false } : d));
    toast(
      bars.length < draft.measures.length
        ? `Saved ${bars.length} of ${draft.measures.length} bars. The rest still need placing.`
        : `Saved all ${bars.length} bars of movement ${draft.movement}.`
    );
  }, [draft, scoreFileId, userId, toast]);

  // ---- Admin: tapping bar downbeats against the recording ----
  const startTapping = useCallback(
    (fromIndex: number) => {
      if (!recordingId) {
        toast("Play one of this work's recordings in the player first.");
        return;
      }
      setTaps(syncs[shownMovement]?.points ? [...syncs[shownMovement].points] : []);
      setTapCursor(Math.max(0, fromIndex));
      setTapping(true);
      setFollowBars(true);
    },
    [recordingId, syncs, shownMovement, toast, setTapCursor]
  );

  const tap = useCallback(() => {
    const m = liveMeasures[tapCursorRef.current];
    if (!m) return;
    const sec = Math.round(getTime() * 100) / 100;
    setTaps((prev) => {
      const kept = (prev ?? []).filter((p) => p.m !== m.n);
      return [...kept, { m: m.n, sec }].sort((a, b) => a.sec - b.sec);
    });
    setTapCursor((c) => c + 1);
  }, [liveMeasures, getTime, setTapCursor]);

  const undoTap = useCallback(() => {
    setTaps((prev) => (prev && prev.length ? prev.slice(0, -1) : prev));
    setTapCursor((c) => Math.max(0, c - 1));
  }, [setTapCursor]);

  const stopTapping = useCallback(() => {
    setTapping(false);
    setTaps(null);
  }, []);

  const saveTaps = useCallback(async () => {
    if (!recordingId || !taps) return;
    setSaving(true);
    const { data, error: err } = await supabase
      .from("recording_bar_syncs" as never)
      .upsert(
        {
          recording_id: recordingId,
          movement_number: shownMovement,
          points: taps,
          updated_by: userId,
          updated_at: new Date().toISOString(),
        } as never,
        { onConflict: "recording_id,movement_number" }
      )
      .select("id, recording_id, movement_number, points")
      .single();
    setSaving(false);
    if (err || !data) {
      toast(err?.message ?? "Could not save the bar timings.");
      return;
    }
    setSyncs((s) => ({ ...s, [shownMovement]: data as unknown as RecordingBarSyncRow }));
    setTapping(false);
    setTaps(null);
    toast(`Saved ${taps.length} bar timings for this recording.`);
  }, [recordingId, taps, shownMovement, userId, toast]);

  useEffect(() => {
    if (!tapping) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.code === "Space" || e.key === "b" || e.key === "B") {
        e.preventDefault();
        tap();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        undoTap();
      } else if (e.key === "Escape") {
        stopTapping();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tapping, tap, undoTap, stopTapping]);

  return {
    available: Boolean(scoreFileId),
    unavailable,
    isAdmin,
    panelOpen,
    setPanelOpen,
    followBars,
    setFollowBars,
    movement,
    setMovement,
    shownMovement,
    maps,
    hasMap: Boolean(savedMap && savedMap.bars.length),
    measures: liveMeasures,
    bars: liveBars,
    draft,
    editing,
    beginEdit,
    cancelEdit,
    loadMusicXml,
    setBarCount,
    detectBars,
    detecting,
    selected,
    setSelected,
    splitArmed,
    setSplitArmed,
    splitAt,
    markStart,
    pinSelected,
    unpinSelected,
    mergeSelected,
    removeSelected,
    addBoxOnPage,
    saveMap,
    saving,
    error,
    timeline,
    synced: Boolean(timeline?.synced),
    hasRecording: Boolean(recordingId),
    playingThisWork,
    activeBar,
    seekToBar,
    tapping,
    tapCursor,
    taps,
    startTapping,
    tap,
    undoTap,
    stopTapping,
    saveTaps,
    pageOffset,
    movementOptions: workMovements,
  };
}

export type ScorePdfBarMapState = ReturnType<typeof useScorePdfBarMap>;

// ---------------------------------------------------------------------------
// Page overlay

const GOLD = "#d4af6a";

export function BarMapPageOverlay({
  state,
  canonicalPage,
}: {
  state: ScorePdfBarMapState;
  canonicalPage: number;
}) {
  const { editing, draft, bars, measures, activeBar, followBars, tapping, tapCursor } = state;
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const [dragBox, setDragBox] = useState<BarBox | null>(null);

  const interactive = editing || followBars || tapping;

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

  if (!shown.length && !editing) return null;

  const pointFrom = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  return (
    <div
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
        const s = dragRef.current;
        setDragBox({
          p: canonicalPage,
          x0: Math.min(s.x, p.x),
          x1: Math.max(s.x, p.x),
          y0: Math.min(s.y, p.y),
          y1: Math.max(s.y, p.y),
        });
      }}
      onPointerUp={() => {
        const box = dragBox;
        dragRef.current = null;
        setDragBox(null);
        if (box && box.x1 - box.x0 > 0.02 && box.y1 - box.y0 > 0.01) {
          const r = (v: number) => Math.round(v * 10000) / 10000;
          state.addBoxOnPage({ p: box.p, x0: r(box.x0), x1: r(box.x1), y0: r(box.y0), y1: r(box.y1) });
        }
      }}
    >
      {shown.map(({ box, index, bar }) => {
        const isActive = !editing && bar !== null && bar === (tapping ? tapCursor : activeBar);
        const isSelected = editing && state.selected === index;
        const inMovement = bar !== null;
        const label = bar !== null ? (measures[bar]?.n ?? String(bar + 1)) : null;
        const style: React.CSSProperties = {
          left: `${box.x0 * 100}%`,
          top: `${box.y0 * 100}%`,
          width: `${(box.x1 - box.x0) * 100}%`,
          height: `${(box.y1 - box.y0) * 100}%`,
        };
        if (editing) {
          return (
            <button
              key={`e-${index}`}
              type="button"
              style={style}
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
              title={label ? `Bar ${label}${typeof box.a === "number" ? " (pinned)" : ""}` : "Not part of this movement"}
              className={`absolute rounded-[3px] border transition-colors ${
                isSelected
                  ? "border-[#d4af6a] bg-[#d4af6a]/20"
                  : inMovement
                    ? "border-[#d4af6a]/70 bg-[#d4af6a]/[0.06] hover:bg-[#d4af6a]/15"
                    : "border-dashed border-stone-400/70 bg-stone-500/[0.04] hover:bg-stone-500/10"
              } ${state.splitArmed && isSelected ? "cursor-col-resize" : "cursor-pointer"}`}
            >
              {label && (
                <span
                  className={`pointer-events-none absolute -top-[15px] left-0 rounded-sm px-1 font-mono text-[9px] leading-[13px] ${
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
        return (
          <div
            key={`b-${index}`}
            style={style}
            onClick={
              followBars && bar !== null && !tapping
                ? (e) => {
                    e.stopPropagation();
                    state.seekToBar(bar);
                  }
                : undefined
            }
            title={followBars && label ? `Play from bar ${label}` : undefined}
            className={`absolute rounded-[3px] ${
              isActive ? "opus-bar-active" : ""
            } ${followBars && !tapping ? "cursor-pointer hover:bg-[#d4af6a]/10" : ""}`}
          >
            {isActive && (
              <span
                className="pointer-events-none absolute -top-[15px] left-0 rounded-sm px-1 font-mono text-[9px] leading-[13px] text-[#1a1714]"
                style={{ background: GOLD }}
              >
                {label}
              </span>
            )}
          </div>
        );
      })}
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

// ---------------------------------------------------------------------------
// Toolbar button + panel

export function BarMapControl({ state }: { state: ScorePdfBarMapState }) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [countInput, setCountInput] = useState("");
  const s = state;
  if (!s.isAdmin && (!s.available || s.unavailable || !s.hasMap)) return null;

  const placed = s.bars.length;
  const total = s.measures.length;
  const draft = s.draft;
  const draftPlaced = draft
    ? Math.max(0, Math.min(draft.measures.length, draft.boxes.length - draft.start))
    : 0;
  const options = s.movementOptions.length
    ? s.movementOptions
    : [1, 2, 3, 4].map((n) => ({ number: n, label: `Movement ${n}` }));

  return (
    <div className="relative shrink-0">
      <div className="inline-flex items-stretch rounded-md border border-stone-700 bg-stone-900 text-[11px]">
        <button
          type="button"
          onClick={() => s.setPanelOpen(!s.panelOpen)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 font-medium transition cursor-pointer ${
            s.panelOpen ? "text-[#e3c27d]" : "text-stone-300 hover:text-[#e3c27d]"
          }`}
          aria-expanded={s.panelOpen}
        >
          <ListMusic className="w-3 h-3" />
          <span>Bars</span>
          {s.hasMap && s.activeBar !== null && (
            <span className="font-mono text-[10px] text-[#e3c27d]">
              {s.measures[s.activeBar]?.n}
            </span>
          )}
        </button>
        {s.hasMap && (
          <button
            type="button"
            role="switch"
            aria-checked={s.followBars}
            onClick={() => s.setFollowBars(!s.followBars)}
            title="Click a bar to play from there"
            className={`border-l border-stone-700 px-2 py-1 transition cursor-pointer ${
              s.followBars ? "bg-[#d4af6a] text-stone-950" : "text-stone-400 hover:text-stone-200"
            }`}
          >
            Click to play
          </button>
        )}
      </div>

      {s.panelOpen && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-80 rounded-xl border border-stone-700/90 bg-stone-950 p-3 text-left shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#d4af6a]">
              Bar map
            </span>
            <button
              type="button"
              onClick={() => s.setPanelOpen(false)}
              className="rounded p-0.5 text-stone-500 hover:text-stone-200 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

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
              <label className="mb-2 flex items-center justify-between gap-2 text-[11.5px] text-stone-300">
                <span>Movement</span>
                <select
                  value={s.editing ? (draft?.movement ?? s.movement) : s.shownMovement}
                  disabled={s.editing}
                  onChange={(e) => s.setMovement(Number(e.target.value))}
                  className="max-w-[190px] rounded-md border border-stone-700 bg-stone-900 px-1.5 py-1 text-[11.5px] text-stone-200"
                >
                  {options.map((o) => (
                    <option key={o.number} value={o.number}>
                      {o.label}
                      {s.maps[o.number] ? " ✓" : ""}
                    </option>
                  ))}
                </select>
              </label>

              {!s.editing && (
                <p className="text-[11.5px] leading-relaxed text-stone-400">
                  {s.hasMap ? (
                    <>
                      {placed} of {total} bars placed.{" "}
                      {!s.playingThisWork
                        ? "Play a recording of this work to follow along."
                        : s.synced
                          ? "Following bars synced to this recording."
                          : "Following an estimate from the movement's length, so it can drift."}
                    </>
                  ) : (
                    "This movement isn't mapped on this edition yet."
                  )}
                </p>
              )}

              {s.isAdmin && !s.editing && !s.tapping && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={s.beginEdit}
                    className="rounded-md border border-stone-700 bg-stone-900 px-2.5 py-1 text-[11px] text-stone-200 hover:border-[#d4af6a]/70 cursor-pointer"
                  >
                    {s.hasMap ? "Edit bars" : "Map bars"}
                  </button>
                  {s.hasMap && (
                    <button
                      type="button"
                      onClick={() => s.startTapping(s.activeBar ?? 0)}
                      disabled={!s.hasRecording}
                      title={s.hasRecording ? undefined : "Play one of this work's recordings first"}
                      className="rounded-md border border-stone-700 bg-stone-900 px-2.5 py-1 text-[11px] text-stone-200 hover:border-[#d4af6a]/70 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Tap bar timings
                    </button>
                  )}
                </div>
              )}

              {s.tapping && (
                <div className="mt-2 rounded-lg border border-[#d4af6a]/40 bg-[#d4af6a]/[0.06] p-2.5">
                  <p className="text-[11.5px] leading-relaxed text-stone-200">
                    Press <kbd className="rounded bg-stone-800 px-1 font-mono text-[10px]">Space</kbd> on the
                    downbeat of bar{" "}
                    <span className="font-mono text-[#e3c27d]">{s.measures[s.tapCursor]?.n ?? "–"}</span>.{" "}
                    <kbd className="rounded bg-stone-800 px-1 font-mono text-[10px]">⌫</kbd> undoes.
                    Tap every bar, or just a few: the bars between taps are spread evenly.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={s.saveTaps}
                      disabled={!s.taps?.length || s.saving}
                      className="rounded-md bg-[#d4af6a] px-2.5 py-1 text-[11px] font-medium text-stone-950 disabled:opacity-40 cursor-pointer"
                    >
                      Save {s.taps?.length ?? 0} timings
                    </button>
                    <button
                      type="button"
                      onClick={s.stopTapping}
                      className="rounded-md border border-stone-700 px-2.5 py-1 text-[11px] text-stone-300 hover:text-stone-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {s.editing && draft && (
                <div className="space-y-2.5">
                  <div className="rounded-lg border border-stone-800 p-2.5">
                    <p className="text-[11px] font-medium text-stone-300">1. Bars in this movement</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-stone-500">
                      {draft.measures.length
                        ? `${draft.measures.length} bars · ${draft.source ?? ""}`
                        : "Load its MusicXML (.musicxml or .mxl) or type the bar count."}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="rounded-md border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-200 hover:border-[#d4af6a]/70 cursor-pointer"
                      >
                        Load MusicXML
                      </button>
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
                      <span className="text-[11px] text-stone-600">or</span>
                      <input
                        inputMode="numeric"
                        value={countInput}
                        onChange={(e) => setCountInput(e.target.value.replace(/\D/g, ""))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") s.setBarCount(Number(countInput));
                        }}
                        onBlur={() => countInput && s.setBarCount(Number(countInput))}
                        placeholder="Bars"
                        aria-label="Bar count"
                        className="w-16 rounded-md border border-stone-700 bg-stone-900 px-1.5 py-1 text-[11px] text-stone-200"
                      />
                    </div>
                  </div>

                  <div className="rounded-lg border border-stone-800 p-2.5">
                    <p className="text-[11px] font-medium text-stone-300">2. Find and fix bars on the PDF</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-stone-500">
                      {draft.boxes.length
                        ? `${draftPlaced} of ${draft.measures.length || "?"} bars placed. Click the first box of a line and pin the bar number printed there: the line is then fitted to the right number of bars. Drag on empty paper to add a box.`
                        : "Reads the barlines on every page."}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void s.detectBars()}
                        disabled={Boolean(s.detecting)}
                        className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-200 hover:border-[#d4af6a]/70 disabled:opacity-60 cursor-pointer"
                      >
                        {s.detecting && <Loader2 className="w-3 h-3 animate-spin" />}
                        {s.detecting
                          ? `Reading page ${s.detecting.done} of ${s.detecting.total}`
                          : draft.boxes.length
                            ? "Find bars again"
                            : "Find bars on all pages"}
                      </button>
                    </div>
                    {s.selected !== null && draft.boxes[s.selected] && (
                      <div className="mt-2 flex flex-wrap gap-1.5 border-t border-stone-800 pt-2">
                        <span className="w-full text-[10.5px] text-stone-500">
                          Selected box{" "}
                          {s.selected - draft.start >= 0 && s.selected - draft.start < draft.measures.length
                            ? `· bar ${draft.measures[s.selected - draft.start]?.n}`
                            : "· outside the movement"}
                        </span>
                        <PinInput
                          key={s.selected}
                          initial={
                            typeof draft.boxes[s.selected].a === "number"
                              ? (draft.measures[draft.boxes[s.selected].a as number]?.n ?? "")
                              : ""
                          }
                          onPin={s.pinSelected}
                          onUnpin={
                            typeof draft.boxes[s.selected].a === "number" ? s.unpinSelected : undefined
                          }
                        />
                        <ActionButton onClick={s.markStart}>Movement starts here</ActionButton>
                        <ActionButton onClick={() => s.setSplitArmed(!s.splitArmed)} active={s.splitArmed}>
                          {s.splitArmed ? "Click where to split" : "Split"}
                        </ActionButton>
                        <ActionButton onClick={s.mergeSelected}>Merge with next</ActionButton>
                        <ActionButton onClick={s.removeSelected}>Not a bar</ActionButton>
                      </div>
                    )}
                  </div>

                  {s.error && <p className="text-[11px] text-red-300">{s.error}</p>}

                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void s.saveMap()}
                      disabled={s.saving || !draft.measures.length}
                      className="rounded-md bg-[#d4af6a] px-3 py-1 text-[11px] font-medium text-stone-950 disabled:opacity-40 cursor-pointer"
                    >
                      {s.saving ? "Saving…" : "Save bar map"}
                    </button>
                    <button
                      type="button"
                      onClick={s.cancelEdit}
                      className="rounded-md border border-stone-700 px-3 py-1 text-[11px] text-stone-300 hover:text-stone-100 cursor-pointer"
                    >
                      {draft.dirty ? "Discard" : "Done"}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function PinInput({
  initial,
  onPin,
  onUnpin,
}: {
  initial: string;
  onPin: (label: string) => void;
  onUnpin?: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      className="flex w-full items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onPin(value);
      }}
    >
      <label className="text-[10.5px] text-stone-400" htmlFor="bar-pin-input">
        Printed bar number
      </label>
      <input
        id="bar-pin-input"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        inputMode="numeric"
        className="w-14 rounded-md border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-[11px] text-stone-200"
      />
      <button
        type="submit"
        className="rounded-md border border-[#d4af6a]/60 bg-[#d4af6a]/10 px-2 py-0.5 text-[10.5px] text-[#e3c27d] hover:bg-[#d4af6a]/20 cursor-pointer"
      >
        Pin
      </button>
      {onUnpin && (
        <button
          type="button"
          onClick={onUnpin}
          className="text-[10.5px] text-stone-500 hover:text-stone-300 cursor-pointer"
        >
          Unpin
        </button>
      )}
    </form>
  );
}

function ActionButton({
  children,
  onClick,
  active,
}: {
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md border px-2 py-0.5 text-[10.5px] transition cursor-pointer ${
        active
          ? "border-[#d4af6a] bg-[#d4af6a]/15 text-[#e3c27d]"
          : "border-stone-700 bg-stone-900 text-stone-300 hover:border-[#d4af6a]/60"
      }`}
    >
      {children}
    </button>
  );
}

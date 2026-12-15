"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrushCleaning, Loader2, X } from "lucide-react";
import { analyzePdfPageNotation } from "@/lib/pdf-note-snap";
import {
  detectPrintedMarks,
  glyphTemplates,
  type PrintedInk,
  type PrintedMark,
  type PrintedMarkKind,
} from "@/lib/pdf-printed-marks";

/**
 * "Clean up": takes editorial markings printed in a PDF off the page. The detector proposes,
 * the reader chooses by kind or by clicking single marks (Auto), or starts from nothing and
 * picks every mark by hand (By hand), and the result is stored as ordinary Mask marks on the layer being edited, so it undoes, saves and exports like any other.
 */

interface PdfPageLike {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: never) => { promise: Promise<void> };
}
interface PdfDocLike {
  numPages: number;
  getPage: (n: number) => Promise<unknown>;
}

interface CleanPage extends PrintedInk {
  paper: string;
  ink: string;
}

const KINDS: { kind: PrintedMarkKind; label: string; hint: string }[] = [
  { kind: "slur", label: "Slurs", hint: "Slurs and phrase marks" },
  { kind: "fingering", label: "Fingerings", hint: "Finger numbers above or below a note" },
  { kind: "bowing", label: "Bowings", hint: "Down-bow and up-bow signs" },
  { kind: "string", label: "Strings", hint: "String numbers: I, II, III, IV" },
  { kind: "tie", label: "Ties", hint: "Ties hold a note over: removing one changes the rhythm" },
  { kind: "number", label: "Other numbers", hint: "Bar counts, rests and tuplets" },
];
const DEFAULT_KINDS: PrintedMarkKind[] = ["slur", "fingering", "bowing", "string"];

export type CleanupMode = "auto" | "hand";
const MODE_KEY = "opus_cleanup_mode_v1";
/** Where a mark sits, whatever kind it was filed under */
const spot = (m: { id: string }) => m.id.slice(m.id.indexOf("-"));

const hex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

async function readPage(doc: PdfDocLike, pageNumber: number): Promise<CleanPage> {
  const page = (await doc.getPage(pageNumber)) as PdfPageLike;
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 2400 / Math.max(1, base.width) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser can't read the page image.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport } as never).promise;

  const W = canvas.width;
  const H = canvas.height;
  const px = ctx.getImageData(0, 0, W, H).data;
  const lum = (i: number) => px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;

  // Paper and ink colours, so a mask disappears into a yellowed scan too
  const histogram = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4 * 13) histogram[Math.round(lum(i))]++;
  let paperLum = 255;
  for (let v = 254; v > 110; v--) if (histogram[v] > histogram[paperLum]) paperLum = v;
  const mean = (lo: number, hi: number) => {
    const s = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < px.length; i += 4 * 13) {
      const l = lum(i);
      if (l < lo || l > hi) continue;
      s[0] += px[i];
      s[1] += px[i + 1];
      s[2] += px[i + 2];
      n++;
    }
    return n ? hex(s[0] / n, s[1] / n, s[2] / n) : null;
  };
  const paper = (paperLum >= 253 ? null : mean(paperLum - 4, paperLum + 4)) ?? "#ffffff";
  const inkColor = mean(0, paperLum * 0.3) ?? "#000000";

  const cut = paperLum * 0.69;
  const ink = new Uint8Array(W * H);
  for (let i = 0; i < ink.length; i++) if (lum(i * 4) < cut) ink[i] = 1;

  const makeCanvas = (w: number, h: number) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  };
  const found = detectPrintedMarks(ink, W, H, analyzePdfPageNotation(canvas), glyphTemplates(makeCanvas));
  canvas.width = 0;
  return { ...found, paper, ink: inkColor };
}

export interface CleanupMark extends PrintedMark {
  paper: string;
  ink: string;
}

export function usePrintedCleanup({
  pdfDoc,
  currentPage,
  removedIds,
  onRemove,
  onError,
}: {
  pdfDoc: PdfDocLike | null;
  currentPage: number;
  /** Detector ids already taken off a given PDF page */
  removedIds: (page: number) => Set<string>;
  onRemove: (pages: Map<number, CleanupMark[]>) => void;
  onError: (message: string) => void;
}) {
  const [active, setActive] = useState(false);
  const [kinds, setKinds] = useState<Set<PrintedMarkKind>>(() => new Set(DEFAULT_KINDS));
  const [pages, setPages] = useState<Record<number, CleanPage>>({});
  /** Marks that go against their kind's switch, and signs picked by hand, per page */
  const [flipped, setFlipped] = useState<Record<number, Set<string>>>({});
  const [picked, setPicked] = useState<Record<number, PrintedMark[]>>({});
  /** By hand: the marks the reader has clicked, per page. Auto's choices are left alone meanwhile. */
  const [hand, setHand] = useState<Record<number, PrintedMark[]>>({});
  const [mode, setModeState] = useState<CleanupMode>("auto");
  useEffect(() => {
    try {
      if (localStorage.getItem(MODE_KEY) === "hand") setModeState("hand");
    } catch {
      // Storage can be blocked: the tool then opens in Auto
    }
  }, []);
  const setMode = (next: CleanupMode) => {
    setModeState(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // Not remembered, that's all
    }
  };
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const cancelRef = useRef(false);

  useEffect(() => {
    setPages({});
    setFlipped({});
    setPicked({});
    setHand({});
    setActive(false);
    cancelRef.current = true;
    setProgress(null);
  }, [pdfDoc]);

  const page = pages[currentPage];
  useEffect(() => {
    if (!active || !pdfDoc || page) return;
    let stale = false;
    readPage(pdfDoc, currentPage)
      .then((p) => {
        if (!stale) setPages((prev) => ({ ...prev, [currentPage]: p }));
      })
      .catch((err) => {
        if (stale) return;
        setActive(false);
        onError(`Couldn't read this page: ${err instanceof Error ? err.message : "unknown error"}`);
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, pdfDoc, currentPage, page]);

  // Escape leaves the tool, not the viewer
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      cancelRef.current = true;
      setActive(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active]);

  const removed = active ? removedIds(currentPage) : null;
  const marks = useMemo(
    () => (page && removed ? [...page.marks, ...(picked[currentPage] ?? [])].filter((m) => !removed.has(m.id)) : []),
    // The set is rebuilt on every render; its size is enough to notice a change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, picked, currentPage, removed?.size]
  );
  const isChosen = useCallback(
    (m: PrintedMark, p: number) =>
      m.kind === "picked" || kinds.has(m.kind) !== Boolean(flipped[p]?.has(m.id)),
    [kinds, flipped]
  );
  const handHere = hand[currentPage] ?? [];
  const chosen = mode === "hand" ? handHere : marks.filter((m) => isChosen(m, currentPage));
  const handTotal = Object.values(hand).reduce((n, list) => n + list.length, 0);

  const toggleMark = (m: PrintedMark) => {
    if (mode === "hand") {
      setHand((prev) => {
        const list = prev[currentPage] ?? [];
        const without = list.filter((q) => spot(q) !== spot(m));
        return { ...prev, [currentPage]: without.length < list.length ? without : [...list, m] };
      });
      return;
    }
    if (m.kind === "picked") {
      setPicked((prev) => ({ ...prev, [currentPage]: (prev[currentPage] ?? []).filter((q) => q.id !== m.id) }));
      return;
    }
    setFlipped((prev) => {
      const next = new Set(prev[currentPage] ?? []);
      if (next.has(m.id)) next.delete(m.id);
      else next.add(m.id);
      return { ...prev, [currentPage]: next };
    });
  };

  /** The sign under a point: one already found there, or else the printed ink itself. */
  const signAt = (nx: number, ny: number): PrintedMark | null => {
    const m = page?.pickAt(nx, ny);
    if (!m) return null;
    if (removed && [...removed].some((id) => spot({ id }) === spot(m))) return null;
    const near = (q: PrintedMark) => Math.abs(q.x - m.x) < 0.002 && Math.abs(q.y - m.y) < 0.002;
    return (mode === "hand" ? handHere : []).find(near) ?? marks.find(near) ?? m;
  };

  const pick = (nx: number, ny: number) => {
    const m = signAt(nx, ny);
    if (!m) return;
    if (mode === "hand" || marks.includes(m)) toggleMark(m);
    else setPicked((prev) => ({ ...prev, [currentPage]: [...(prev[currentPage] ?? []), m] }));
  };

  const toggleKind = (kind: PrintedMarkKind) => {
    setKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
    // The switch speaks for the whole kind on this page
    const ids = new Set((page?.marks ?? []).filter((m) => m.kind === kind).map((m) => m.id));
    setFlipped((prev) => ({
      ...prev,
      [currentPage]: new Set([...(prev[currentPage] ?? [])].filter((id) => !ids.has(id))),
    }));
  };

  const dress = (list: PrintedMark[], p: CleanPage): CleanupMark[] =>
    list.map((m) => ({ ...m, paper: p.paper, ink: p.ink }));

  const removeHere = () => {
    if (mode === "hand") {
      const out = new Map<number, CleanupMark[]>();
      for (const [n, list] of Object.entries(hand)) {
        const p = pages[Number(n)];
        if (p && list.length > 0) out.set(Number(n), dress(list, p));
      }
      if (out.size === 0) return;
      onRemove(out);
      setHand({});
      return;
    }
    if (!page || chosen.length === 0) return;
    onRemove(new Map([[currentPage, dress(chosen, page)]]));
    setPicked((prev) => ({ ...prev, [currentPage]: [] }));
  };

  const removeEverywhere = async () => {
    if (!pdfDoc || progress) return;
    cancelRef.current = false;
    const total = pdfDoc.numPages;
    const out = new Map<number, CleanupMark[]>();
    setProgress({ done: 0, total });
    try {
      for (let n = 1; n <= total; n++) {
        const p = pages[n] ?? (await readPage(pdfDoc, n));
        if (cancelRef.current) return;
        const gone = removedIds(n);
        const list = [...p.marks, ...(picked[n] ?? [])].filter((m) => !gone.has(m.id) && isChosen(m, n));
        if (list.length > 0) out.set(n, dress(list, p));
        setProgress({ done: n, total });
        // Let the page breathe between scans
        await new Promise((r) => setTimeout(r, 0));
      }
      onRemove(out);
      setPicked({});
    } catch (err) {
      onError(`Couldn't read every page: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setProgress(null);
    }
  };

  return {
    active,
    setActive,
    reading: active && !page,
    mode,
    setMode,
    marks,
    chosen,
    handTotal,
    clearHand: () => setHand({}),
    signAt,
    kinds,
    toggleKind,
    toggleMark,
    isChosen: (m: PrintedMark) =>
      mode === "hand" ? handHere.some((q) => spot(q) === spot(m)) : isChosen(m, currentPage),
    pick,
    removeHere,
    removeEverywhere,
    progress,
    cancel: () => {
      cancelRef.current = true;
    },
    numPages: pdfDoc?.numPages ?? 0,
  };
}

export type PrintedCleanupState = ReturnType<typeof usePrintedCleanup>;

/** Writes mask path data (thousandths of the box) out in overlay coordinates. */
export function placeMaskPath(d: string, x: number, y: number, w: number, h: number): string {
  return d.replace(
    /(-?\d+) (-?\d+)/g,
    (_, a: string, b: string) => `${(x + (Number(a) / 1000) * w).toFixed(2)} ${(y + (Number(b) / 1000) * h).toFixed(2)}`
  );
}

/**
 * The marks, drawn over the page. Auto: red goes, a thin grey outline stays. By hand: the page is
 * left clean, the sign under the pointer lights up in gold, and what has been clicked is red.
 */
export function CleanupOverlay({ state, W, H }: { state: PrintedCleanupState; W: number; H: number }) {
  const [hover, setHover] = useState<PrintedMark | null>(null);
  const hand = state.mode === "hand";
  const shown = hand ? state.chosen : state.marks;
  const place = useCallback(
    (m: PrintedMark) => placeMaskPath(m.mask, m.x * W, m.y * H, (m.x2 - m.x) * W, (m.y2 - m.y) * H),
    [W, H]
  );
  const shapes = useMemo(() => shown.map((m) => ({ m, d: place(m) })), [shown, place]);
  // A removed mark, another page or another mode leaves nothing under the pointer
  useEffect(() => setHover(null), [state.mode, state.marks]);
  if (!state.active) return null;

  const at = (e: React.MouseEvent<SVGRectElement>): [number, number] | null => {
    const svg = e.currentTarget.ownerSVGElement;
    if (!svg || state.progress) return null;
    const r = svg.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };

  return (
    <g onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <rect
        width={W}
        height={H}
        fill="transparent"
        style={{ cursor: hover ? "pointer" : "default" }}
        onPointerMove={(e) => {
          if (e.pointerType === "touch") return;
          const p = at(e);
          const next = p ? state.signAt(p[0], p[1]) : null;
          if (next?.id !== hover?.id) setHover(next);
        }}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const p = at(e);
          if (p) state.pick(p[0], p[1]);
        }}
      />
      {shapes.map(({ m, d }) => {
        const on = hand || state.isChosen(m);
        return (
          <g
            key={m.id}
            className="group"
            style={{ cursor: "pointer" }}
            onClick={() => {
              if (!state.progress) state.toggleMark(m);
            }}
          >
            <title>{on ? "Will be removed. Click to keep it." : "Stays. Click to remove it."}</title>
            <path d={d} fill="transparent" stroke="transparent" strokeWidth={9} />
            <path
              d={d}
              fill={on ? "#dc2626" : "#78716c"}
              fillOpacity={on ? 0.82 : 0.12}
              stroke={on ? "#dc2626" : "#78716c"}
              strokeOpacity={on ? 0.9 : 0.75}
              strokeWidth={on ? 0.8 : 0.6}
              strokeLinejoin="round"
            />
          </g>
        );
      })}
      {hover && !shown.some((m) => m.id === hover.id) && (
        <path
          d={place(hover)}
          fill="#d4af6a"
          fillOpacity={0.6}
          stroke="#8a6a2c"
          strokeWidth={0.8}
          strokeLinejoin="round"
          pointerEvents="none"
        />
      )}
    </g>
  );
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af6a]/70";

/** Takes the place of the markup toolbar while cleaning up. */
export function CleanupBar({ state, layerName }: { state: PrintedCleanupState; layerName: string }) {
  const counts = new Map<PrintedMarkKind, number>();
  for (const m of state.marks) counts.set(m.kind, (counts.get(m.kind) ?? 0) + 1);
  const hand = state.mode === "hand";
  const n = hand ? state.handTotal : state.chosen.length;
  const busy = Boolean(state.progress);

  return (
    <div
      role="toolbar"
      aria-label="Clean up printed markings"
      className="opus-bar-toolbar max-w-full rounded-2xl border border-stone-700 bg-[#1c1915]/95 px-2.5 py-1.5 text-[12px] text-stone-300 shadow-xl"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5 pl-0.5 font-medium text-[#e3c27d]">
          {state.reading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
          ) : (
            <BrushCleaning className="w-3.5 h-3.5" aria-hidden />
          )}
          {state.reading ? "Reading the page…" : "Clean up"}
        </span>

        <div role="group" aria-label="How to choose marks" className="inline-flex rounded-md border border-stone-700 p-0.5">
          {(
            [
              ["auto", "Auto", "Start from the marks found on the page"],
              ["hand", "By hand", "Start with nothing selected and click each mark yourself"],
            ] as const
          ).map(([key, label, hint]) => (
            <button
              key={key}
              type="button"
              aria-pressed={state.mode === key}
              disabled={busy}
              title={hint}
              onClick={() => state.setMode(key)}
              className={`h-6 rounded px-2 cursor-pointer disabled:opacity-50 disabled:cursor-default ${FOCUS} ${
                state.mode === key ? "bg-[#d4af6a]/20 text-[#e3c27d]" : "text-stone-400 hover:text-stone-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {!hand && <div className="flex flex-wrap items-center gap-1">
          {KINDS.map(({ kind, label, hint }) => {
            const count = counts.get(kind) ?? 0;
            const on = state.kinds.has(kind);
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={on}
                disabled={busy}
                title={hint}
                onClick={() => state.toggleKind(kind)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 cursor-pointer disabled:opacity-50 disabled:cursor-default ${FOCUS} ${
                  on
                    ? "border-red-400/50 bg-red-500/15 text-red-100"
                    : "border-stone-700 text-stone-400 hover:bg-white/[0.06] hover:text-stone-200"
                }`}
              >
                {label}
                {!state.reading && <span className="font-mono text-[11px] tabular-nums opacity-75">{count}</span>}
              </button>
            );
          })}
        </div>}

        <span className="hidden sm:block h-4 w-px bg-stone-700/80" aria-hidden />

        {busy && state.progress ? (
          <>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d4af6a]" aria-hidden />
              Page {state.progress.done} of {state.progress.total}
            </span>
            <button
              type="button"
              onClick={state.cancel}
              className={`h-7 rounded-md px-2.5 hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer ${FOCUS}`}
            >
              Stop
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={state.removeHere}
              disabled={n === 0}
              title={`Cover the red marks on ${layerName}. The PDF file itself doesn't change.`}
              className={`h-7 rounded-md bg-[#d4af6a] px-3 font-semibold text-[#161411] tabular-nums hover:bg-[#e3c27d] disabled:opacity-40 cursor-pointer disabled:cursor-default ${FOCUS}`}
            >
              {n === 0 ? "Remove" : `Remove ${n}`}
            </button>
            {hand && (
              <button
                type="button"
                onClick={state.clearHand}
                disabled={n === 0}
                className={`h-7 rounded-md border border-stone-700 px-2.5 hover:bg-white/[0.06] hover:text-stone-100 disabled:opacity-40 cursor-pointer disabled:cursor-default ${FOCUS}`}
              >
                Deselect all
              </button>
            )}
            {!hand && state.numPages > 1 && (
              <button
                type="button"
                onClick={() => void state.removeEverywhere()}
                disabled={state.reading}
                title={`Find and remove the same kinds on all ${state.numPages} pages`}
                className={`h-7 rounded-md border border-stone-700 px-2.5 hover:bg-white/[0.06] hover:text-stone-100 disabled:opacity-40 cursor-pointer disabled:cursor-default ${FOCUS}`}
              >
                All {state.numPages} pages
              </button>
            )}
            <button
              type="button"
              onClick={() => state.setActive(false)}
              title="Close (Esc)"
              aria-label="Close clean up"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer ${FOCUS}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
      <p className="px-0.5 pt-1 text-[11px] leading-snug text-stone-400">
        {hand
          ? "Click each mark you want gone; click again to keep it. Barlines, stems and notes can't be picked."
          : "Red comes off. Click a mark to keep it, or any other sign to add it."}
      </p>
    </div>
  );
}

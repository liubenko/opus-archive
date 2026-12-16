"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { shortDate } from "@/components/ScorePdfLayerTools";
import type { PageFit } from "@/components/ScorePdfPencil";
import { findCachedPdfInLocalVault, savePdfToLocalVault } from "@/lib/pdf-local-vault";
import { readPdfFit } from "@/lib/pdf-fit";
import { restGroup, type BarBox, type BarMeasure, type ScoreBarMapRow } from "@/lib/score-bar-map";
import { supabase } from "@/lib/supabase";

/**
 * The same bars of every part under each other, cut out of their own PDF pages with the bowings on
 * them. Bars are found by their number, so each part needs a bar map for the movement. The PDFs come
 * from this browser; nothing is uploaded.
 */

interface PdfDocLike {
  numPages: number;
  getPage: (n: number) => Promise<unknown>;
}
interface PdfPageLike {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: never) => { promise: Promise<void> };
}

export interface ComparePart {
  fileId: number;
  label: string;
  imslpFileId: string | null;
  fileName: string | null;
  sha256: string | null;
  pageCount: number | null;
  /** The layer drawn on it, and when each listed page was last photographed */
  layerId: number | null;
  photographed: Record<number, string>;
  /** Listed even before its bars are mapped */
  wanted: boolean;
}

/** Part of a page, in 0..1 */
export interface Crop {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A mark on the page: its box (0..1) and whether it is a bowing */
export interface MarkSpot extends Crop {
  bow: boolean;
}

export type PlacePoint = (x: number, y: number) => [number, number];

/** One PDF that can be cut up: which of its pages is a listed page, and how they line up */
interface Source {
  doc: PdfDocLike;
  offset: number;
  fitOf: (page: number) => PageFit | undefined;
}
interface PageImage {
  url: string;
  /** Page height / width */
  aspect: number;
}

/** The bars on show, for the page overlay */
export interface CompareView {
  movement: number;
  /** Measure number of the first bar shown */
  at: string;
  count: number;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af6a]/70";
const QUIET = `inline-flex h-9 sm:h-7 items-center rounded-md border border-stone-700 px-2.5 text-stone-200 hover:bg-white/[0.06] cursor-pointer ${FOCUS}`;
const ICON = `inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-stone-100 disabled:opacity-30 cursor-pointer disabled:cursor-default ${FOCUS}`;
/** Screen pixels between two staff lines */
const SPACE = 7;
/** A detected bar box is nine staff spaces high: the staff and 2.5 on either side */
const BOX_SPACES = 9;

interface OpenedPdf {
  doc: PdfDocLike;
  /** Frees the document and its worker. Never throws. */
  release: () => void;
}

async function openPdf(file: File): Promise<OpenedPdf> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    useSystemFonts: true,
    wasmUrl: "/pdfjs-wasm/",
  });
  return {
    doc: (await task.promise) as unknown as PdfDocLike,
    release: () => void Promise.resolve(task.destroy()).catch(() => {}),
  };
}

async function pageImage(doc: PdfDocLike, n: number): Promise<PageImage> {
  const page = (await doc.getPage(n)) as PdfPageLike;
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 2000 / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = 2000;
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw the page.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport } as never).promise;
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  canvas.width = 0;
  if (!blob) throw new Error("This browser can't draw the page.");
  return { url: URL.createObjectURL(blob), aspect: viewport.height / viewport.width };
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

interface Cell {
  box: BarBox;
  /** Counted in a rest of several bars, which has no music to show */
  rest: boolean;
  /** Top and bottom line of its staff */
  top: number;
  bottom: number;
  /** Bottom line of the staff above and top line of the staff below, when there is one */
  over: number | null;
  under: number | null;
}

/** `space` is the height of a staff space, as a share of the page */
function cellOf(map: ScoreBarMapRow, all: BarBox[], i: number, space: number): Cell | null {
  const box = map.bars[i];
  if (!box) return null;
  const middle = (b: BarBox) => (b.y0 + b.y1) / 2;
  const mid = middle(box);
  let over: number | null = null;
  let under: number | null = null;
  for (const b of all) {
    if (b.p !== box.p || Math.abs(middle(b) - mid) < space * 4) continue;
    if (middle(b) < mid) over = Math.max(over ?? 0, middle(b) + space * 2);
    else under = Math.min(under ?? 1, middle(b) - space * 2);
  }
  return { box, rest: restGroup(map.bars, i) !== null, top: mid - space * 2, bottom: mid + space * 2, over, under };
}

/**
 * Whose mark it is, when it sits between two lines of music. Bowings are written above their staff, so
 * only one right under the upper staff belongs to that one.
 */
function ownsMark(c: Cell, spot: MarkSpot): boolean {
  const y = (spot.y0 + spot.y1) / 2;
  const share = spot.bow ? 0.2 : 0.4;
  return (c.over === null || y >= c.over + (c.top - c.over) * share) && (c.under === null || y < c.bottom + (c.under - c.bottom) * share);
}

/** Staff spaces to show above and below the staff: the paper up to the next line, and every mark in full */
function roomFor(c: Cell, spots: MarkSpot[], space: number): { above: number; below: number } {
  const gapOver = c.over === null ? 6 : (c.top - c.over) / space;
  const gapUnder = c.under === null ? 6 : (c.under - c.bottom) / space;
  let above = Math.max(2.5, Math.min(5, gapOver * 0.85));
  let below = Math.max(2.5, Math.min(4, gapUnder * 0.6));
  for (const m of spots) {
    if (m.x1 < c.box.x0 || m.x0 > c.box.x1 || !ownsMark(c, m)) continue;
    above = Math.max(above, (c.top - m.y0) / space + 0.6);
    below = Math.max(below, (m.y1 - c.bottom) / space + 0.6);
  }
  return { above: Math.min(11, above), below: Math.min(9, below) };
}

export function ComparePanel({
  workId,
  parts: files,
  openFileId,
  openSource,
  openMaps,
  openName,
  movements,
  view,
  onView,
  playingBar,
  marksOn,
  drawMarks,
  isAdmin,
  onMapOpenPart,
  onOpenPart,
  onOpenOther,
  onClose,
}: {
  workId: number;
  parts: ComparePart[];
  openFileId: number | null;
  /** The PDF in the viewer */
  openSource: Source | null;
  /** Its bar maps as the viewer has them now */
  openMaps: Record<number, ScoreBarMapRow>;
  openName: string;
  movements: { number: number; label: string }[];
  view: CompareView;
  onView: (view: CompareView) => void;
  /** Measure number that is sounding */
  playingBar: string | null;
  /** Where the marks of a part's layer are on one listed page, in a 1000-wide page */
  marksOn: (layerId: number, page: number, place: PlacePoint, height: number) => MarkSpot[];
  /** The ones that belong in a cut-out */
  drawMarks: (layerId: number, page: number, place: PlacePoint, height: number, crop: Crop, own: (spot: MarkSpot) => boolean) => React.ReactNode;
  isAdmin: boolean;
  onMapOpenPart: () => void;
  onOpenPart: (fileId: number) => void;
  onOpenOther: () => void;
  onClose: () => void;
}) {
  const [maps, setMaps] = useState<Record<number, Record<number, ScoreBarMapRow>> | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [sources, setSources] = useState<Record<number, Source | "missing">>({});
  const [images, setImages] = useState<Record<string, PageImage>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const alive = useRef(true);
  const asked = useRef(new Set<string>());
  const docs = useRef<OpenedPdf[]>([]);
  const urls = useRef<string[]>([]);

  useEffect(() => {
    alive.current = true;
    const opened = docs.current;
    const made = urls.current;
    const requests = asked.current;
    return () => {
      alive.current = false;
      for (const d of opened) d.release();
      for (const u of made) URL.revokeObjectURL(u);
      opened.length = 0;
      made.length = 0;
      requests.clear();
    };
  }, []);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // ---- Bar maps of every part ----
  const ids = files.map((p) => p.fileId).join(",");
  useEffect(() => {
    if (!ids) {
      setMaps({});
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase
        .from("score_file_bar_maps" as never)
        .select("id, score_file_id, movement_number, measures, bars, musicxml_source")
        .in("score_file_id", ids.split(",").map(Number));
      if (cancelled) return;
      setMapError(error ? error.message : null);
      const next: Record<number, Record<number, ScoreBarMapRow>> = {};
      for (const row of (data ?? []) as unknown as ScoreBarMapRow[]) (next[row.score_file_id] ??= {})[row.movement_number] = row;
      setMaps(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [ids]);
  const mapsOf = useCallback(
    (fileId: number) => (fileId === openFileId ? openMaps : (maps?.[fileId] ?? {})),
    [maps, openFileId, openMaps]
  );

  /** The parts worth a row: opened, written in, or with mapped bars */
  const parts = useMemo(
    () => files.filter((p) => p.wanted || Object.keys(mapsOf(p.fileId)).length > 0),
    [files, mapsOf]
  );

  // ---- The bars on show ----
  const mapped = useMemo(
    () => [...new Set(parts.flatMap((p) => Object.keys(mapsOf(p.fileId)).map(Number)))].sort((a, b) => a - b),
    [parts, mapsOf]
  );
  const movement = mapped.length === 0 || mapped.includes(view.movement) ? view.movement : mapped[0];
  const lead: BarMeasure[] = useMemo(() => {
    const open = openFileId !== null ? mapsOf(openFileId)[movement] : undefined;
    const any = open ?? parts.map((p) => mapsOf(p.fileId)[movement]).find(Boolean);
    return any?.measures ?? [];
  }, [parts, mapsOf, movement, openFileId]);

  const wide = width >= 640;
  const room = Math.max(0, width - (wide ? 136 : 24));
  const count = Math.max(1, Math.min(8, Math.floor(room / 145)));
  const found = lead.findIndex((m) => m.n === view.at);
  const first = Math.max(0, Math.min(found < 0 ? 0 : found, Math.max(0, lead.length - 1)));
  const bars = lead.slice(first, first + count).map((m) => m.n);
  const go = (i: number) => {
    const m = lead[Math.max(0, Math.min(lead.length - 1, i))];
    if (m) onView({ movement, at: m.n, count });
  };
  useEffect(() => {
    if (lead.length && (view.count !== count || view.movement !== movement || found < 0)) go(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead, count, movement]);
  // Keep up with the music
  useEffect(() => {
    if (playingBar === null || bars.includes(playingBar)) return;
    const i = lead.findIndex((m) => m.n === playingBar);
    if (i >= 0) go(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingBar]);

  // ---- The PDFs ----
  const shownParts = useMemo(() => parts.filter((p) => mapsOf(p.fileId)[movement]?.bars.length), [parts, mapsOf, movement]);
  const addSource = useCallback(async (part: ComparePart, file: File) => {
    const opened = await openPdf(file);
    if (!alive.current) {
      opened.release();
      return;
    }
    docs.current.push(opened);
    const fit = readPdfFit(part.fileId, file);
    setSources((prev) => ({
      ...prev,
      [part.fileId]: {
        doc: opened.doc,
        offset: fit?.offset ?? 0,
        fitOf: (page) => fit?.pages.find((m) => m.clientPage === page)?.transform,
      },
    }));
  }, []);
  useEffect(() => {
    for (const part of shownParts) {
      const key = `pdf:${part.fileId}`;
      if (part.fileId === openFileId || asked.current.has(key)) continue;
      asked.current.add(key);
      void (async () => {
        try {
          const file = await findCachedPdfInLocalVault({
            scoreFileId: part.fileId,
            imslpFileId: part.imslpFileId,
            sha256: part.sha256,
            fileName: part.fileName,
          });
          if (file) await addSource(part, file);
          else if (alive.current) setSources((prev) => ({ ...prev, [part.fileId]: "missing" }));
        } catch {
          if (alive.current) setSources((prev) => ({ ...prev, [part.fileId]: "missing" }));
        }
      })();
    }
  }, [shownParts, openFileId, addSource]);

  const pickFor = async (part: ComparePart, file: File) => {
    setProblem(null);
    try {
      const own = file.name.match(/IMSLP\d{4,}/i)?.[0].toUpperCase();
      const opened = await openPdf(file);
      const pages = opened.doc.numPages;
      opened.release();
      if ((own && part.imslpFileId && own !== part.imslpFileId.toUpperCase()) || (part.pageCount && part.pageCount !== pages)) {
        setProblem(`${file.name} isn't the ${part.label} PDF these bars were mapped on.`);
        return;
      }
      await savePdfToLocalVault(file, { workId, scoreFileId: part.fileId, imslpFileId: part.imslpFileId, imslpFilename: part.fileName });
      await addSource(part, file);
    } catch {
      setProblem(`Couldn't open ${file.name}.`);
    }
  };

  const sourceOf = (fileId: number) => (fileId === openFileId ? openSource : sources[fileId]);

  // ---- What each row shows ----
  const rows = parts.map((part) => {
    const map = mapsOf(part.fileId)[movement];
    if (!map?.bars.length) return { part, cells: null, space: 0 };
    const all = Object.values(mapsOf(part.fileId)).flatMap((m) => m.bars);
    // Height of a staff space, as a share of the page
    const space = median(map.bars.map((b) => b.y1 - b.y0)) / BOX_SPACES;
    const cells = bars.map((n) => {
      const i = map.measures.findIndex((m) => m.n === n);
      return i < 0 ? null : cellOf(map, all, i, space);
    });
    return { part, cells, space };
  });

  const wanted = rows.flatMap(({ part, cells }) => {
    const src = sourceOf(part.fileId);
    if (!cells || !src || src === "missing") return [];
    return cells.flatMap((c) => (c && !c.rest ? [{ part, src, page: c.box.p - src.offset }] : []));
  });
  const wantedKey = wanted.map((w) => `${w.part.fileId}:${w.page}`).join(",");
  useEffect(() => {
    for (const { part, src, page } of wanted) {
      const key = `${part.fileId}:${page}`;
      if (asked.current.has(key) || page < 1 || page > src.doc.numPages) continue;
      asked.current.add(key);
      pageImage(src.doc, page)
        .then((img) => {
          if (!alive.current) {
            URL.revokeObjectURL(img.url);
            return;
          }
          urls.current.push(img.url);
          setImages((prev) => ({ ...prev, [key]: img }));
        })
        .catch(() => asked.current.delete(key));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedKey]);

  /** Page width on screen, so that every part's staff comes out equally tall */
  const pageWidth = (aspect: number, space: number) => SPACE / Math.max(0.001, space * aspect);
  const laid = rows.map(({ part, cells, space }) => {
    const src = sourceOf(part.fileId);
    return {
      part,
      space,
      src,
      cells:
        cells?.map((c) => {
          if (!c || !src || src === "missing") return c && { ...c, page: 0, img: undefined, w: 64 };
          const page = c.box.p - src.offset;
          const img = images[`${part.fileId}:${page}`];
          const w = c.rest || !img ? 64 : (c.box.x1 - c.box.x0) * pageWidth(img.aspect, space);
          return { ...c, page, img, w };
        }) ?? null,
    };
  });
  const columns = bars.map((_, i) => Math.max(40, ...laid.map((r) => r.cells?.[i]?.w ?? 0)));
  const total = columns.reduce((a, b) => a + b, 0);
  const zoom = Math.max(0.7, Math.min(1.5, room / Math.max(1, total)));

  const waiting = maps === null;
  const label = `${bars[0] ?? ""}${bars.length > 1 ? `–${bars[bars.length - 1]}` : ""}`;

  return (
    <section
      aria-label="Compare parts"
      className="flex max-h-[58%] shrink-0 flex-col border-t border-stone-700 bg-[#151310] text-xs text-stone-300"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-stone-800 px-2.5 py-1.5">
        <h2 className="mr-1 font-serif text-[15px] text-[#f3efe6]">Compare parts</h2>
        {mapped.length > 1 && (
          <select
            aria-label="Movement"
            value={movement}
            onChange={(e) => onView({ movement: Number(e.target.value), at: "1", count })}
            className={`h-9 sm:h-7 max-w-44 rounded-md border border-stone-700 bg-stone-900 px-1.5 text-stone-200 cursor-pointer ${FOCUS}`}
          >
            {mapped.map((n) => (
              <option key={n} value={n}>
                {movements.find((m) => m.number === n)?.label ?? `Movement ${n}`}
              </option>
            ))}
          </select>
        )}
        {lead.length > 0 && (
          <div className="inline-flex items-center">
            <button type="button" aria-label="Earlier bars" disabled={first === 0} onClick={() => go(first - count)} className={ICON}>
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const i = lead.findIndex((m) => m.n === (typed ?? "").trim());
                if (i >= 0) go(i);
                setTyped(null);
              }}
            >
              <label className="inline-flex items-center gap-1.5">
                Bars
                <input
                  value={typed ?? label}
                  inputMode="numeric"
                  aria-label="Bars shown. Type a bar number to go there"
                  onFocus={(e) => {
                    setTyped(bars[0] ?? "");
                    const el = e.currentTarget;
                    requestAnimationFrame(() => el.select());
                  }}
                  onBlur={() => setTyped(null)}
                  onChange={(e) => setTyped(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape") e.currentTarget.blur();
                  }}
                  className={`h-9 sm:h-7 w-[5.5rem] rounded-md border border-stone-700 bg-stone-900 px-2 text-center tabular-nums text-stone-100 ${FOCUS}`}
                />
              </label>
            </form>
            <button
              type="button"
              aria-label="Later bars"
              disabled={first + count >= lead.length}
              onClick={() => go(first + count)}
              className={ICON}
            >
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )}
        {openFileId !== null && Boolean(openMaps[movement]) && (
          <span className="hidden text-[11px] text-stone-400 md:inline">Click a bar on the page to see it here</span>
        )}
        <button type="button" aria-label="Close comparison" onClick={onClose} className={`${ICON} ml-auto`}>
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div ref={bodyRef} className="min-h-0 overflow-auto px-3 py-2">
        {waiting ? (
          <p role="status" className="flex items-center gap-2 py-3 text-stone-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
            Looking up the bars
          </p>
        ) : (
          <>
            {(problem || mapError) && <p className="pb-2 text-amber-200">{problem ?? `Couldn't read the bar maps: ${mapError}`}</p>}
            {shownParts.length > 0 && (
              <div className="flex">
                {wide && <div className="w-28 shrink-0" />}
                {bars.map((n, i) => (
                  <div
                    key={n}
                    style={{ width: columns[i] * zoom }}
                    className={`shrink-0 pb-1 pl-1 text-[11px] tabular-nums ${n === playingBar ? "font-semibold text-[#e3c27d]" : "text-stone-400"}`}
                  >
                    {n}
                  </div>
                ))}
              </div>
            )}
            <ul className="space-y-2">
              {laid.map(({ part, cells, space, src }) => {
                const isOpen = part.fileId === openFileId;
                const placeOn = (p: number): PlacePoint => {
                  const fit = src && src !== "missing" ? src.fitOf(p) : undefined;
                  return (x, y) => (fit ? [x * fit.scaleX + fit.offsetX, y * fit.scaleY + fit.offsetY] : [x, y]);
                };
                // The bars of a row share one height: what the fullest of them needs
                const rooms = (cells ?? []).flatMap((c) =>
                  c && !c.rest && c.img
                    ? [roomFor(c, part.layerId === null ? [] : marksOn(part.layerId, c.box.p, placeOn(c.page), 1000 * c.img.aspect), space)]
                    : []
                );
                const above = Math.max(2.5, ...rooms.map((r) => r.above)) * space;
                const below = Math.max(2.5, ...rooms.map((r) => r.below)) * space;
                // Nothing but rests needs no room
                const silent = Boolean(cells?.every((c) => !c || c.rest));
                const page = cells?.find((c) => c && !c.rest)?.box.p;
                const photo = page === undefined ? undefined : part.photographed[page];
                const tall = silent ? 28 : ((4 * space + above + below) / Math.max(0.0001, space)) * SPACE * zoom;
                return (
                  <li key={part.fileId} className={wide ? "flex items-center" : ""}>
                    <div className={wide ? "w-28 shrink-0 pr-2" : "flex items-baseline gap-2 pb-1"}>
                      {isOpen ? (
                        <div className="font-medium text-[#e3c27d]">{part.label}</div>
                      ) : (
                        <button
                          type="button"
                          title={`Open the ${part.label} part`}
                          onClick={() => onOpenPart(part.fileId)}
                          className={`rounded text-left font-medium text-stone-100 hover:text-[#e3c27d] hover:underline cursor-pointer ${FOCUS}`}
                        >
                          {part.label}
                        </button>
                      )}
                      <div className="text-[11px] text-stone-400">
                        {page === undefined ? "" : photo ? shortDate(photo) : `Page ${page} has no photo`}
                      </div>
                    </div>

                    {!cells ? (
                      <div className="flex flex-wrap items-center gap-2 py-2 text-stone-400">
                        The bars of this part aren&apos;t mapped{mapped.length ? " for this movement" : ""} yet.
                        {isAdmin && (
                          <button type="button" onClick={isOpen ? onMapOpenPart : () => onOpenPart(part.fileId)} className={QUIET}>
                            {isOpen ? "Map bars" : `Open ${part.label} to map them`}
                          </button>
                        )}
                      </div>
                    ) : src === "missing" ? (
                      <div className="flex flex-wrap items-center gap-2 py-2 text-stone-400">
                        This PDF isn&apos;t on this device.
                        <label className={`${QUIET} relative focus-within:ring-2 focus-within:ring-[#d4af6a]/70`}>
                          Choose the PDF
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            aria-label={`Choose the ${part.label} PDF`}
                            className="absolute inset-0 w-full cursor-pointer opacity-0"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f) void pickFor(part, f);
                            }}
                          />
                        </label>
                      </div>
                    ) : (
                      <div className="flex shrink-0 overflow-hidden rounded-sm bg-white" style={{ height: tall }}>
                        {cells.map((c, i) => {
                          const style = { width: columns[i] * zoom, height: tall };
                          if (c?.rest) {
                            // One label for the bars of rest next to each other
                            if (cells[i - 1]?.rest) return null;
                            const end = cells.findIndex((x, k) => k > i && !x?.rest);
                            const wide = columns.slice(i, end < 0 ? undefined : end).reduce((a, b) => a + b, 0) * zoom;
                            return (
                              <div key={bars[i]} style={{ width: wide, height: tall }} className="flex shrink-0 items-center justify-center text-[11px] text-stone-500">
                                Rest
                              </div>
                            );
                          }
                          if (!c || !c.img || !src)
                            return (
                              <div key={bars[i]} style={style} className="flex shrink-0 items-center justify-center text-[11px] text-stone-500">
                                {!c ? "No such bar" : <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-label="Loading" />}
                              </div>
                            );
                          const place = placeOn(c.page);
                          const H = 1000 * c.img.aspect;
                          // Every bar gets the same height around its staff, however its box was drawn
                          const crop: Crop = { x0: c.box.x0, x1: c.box.x1, y0: c.top - above, y1: c.bottom + below };
                          // Print of the next lines of music steps back, so it isn't read as this bar's
                          const upTo = c.over === null ? crop.y0 : c.over + (c.top - c.over) * 0.15;
                          const downFrom = c.under === null ? crop.y1 : c.bottom + (c.under - c.bottom) * 0.65;
                          return (
                            <div key={bars[i]} style={style} className="shrink-0">
                              <svg
                                role="img"
                                aria-label={`${part.label}, bar ${bars[i]}`}
                                viewBox={`${crop.x0 * 1000} ${crop.y0 * H} ${(crop.x1 - crop.x0) * 1000} ${(crop.y1 - crop.y0) * H}`}
                                width={c.w * zoom}
                                height={tall}
                                preserveAspectRatio="xMinYMid meet"
                              >
                                <image href={c.img.url} x={0} y={0} width={1000} height={H} preserveAspectRatio="none" />
                                {[
                                  [crop.y0, upTo],
                                  [downFrom, crop.y1],
                                ].map(([a, b], k) =>
                                  b > a ? <rect key={k} x={crop.x0 * 1000} y={a * H} width={(crop.x1 - crop.x0) * 1000} height={(b - a) * H} fill="#fff" fillOpacity={0.75} /> : null
                                )}
                                {part.layerId !== null && drawMarks(part.layerId, c.box.p, place, H, crop, (spot) => ownsMark(c, spot))}
                              </svg>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {parts.length < 2 && (
              <div className="flex flex-wrap items-center gap-2 pt-3 text-stone-400">
                Only {parts[0]?.label ?? openName} is here so far. Open another part, add a photo of it, and it appears underneath.
                <button type="button" onClick={onOpenOther} className={QUIET}>
                  Open another part
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

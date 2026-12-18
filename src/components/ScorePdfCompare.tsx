"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, History, Loader2, X, ZoomIn, ZoomOut } from "lucide-react";
import { toRoman } from "@/components/ScorePdfBarMap";
import { shortDate } from "@/components/ScorePdfLayerTools";
import { VButton, VFOCUS, VIcon, VSegmented, WELL } from "@/components/ScoreViewerUi";
import type { PageFit } from "@/components/ScorePdfPencil";
import { findScore } from "@/lib/find-score";
import { savePdfToLocalVault } from "@/lib/pdf-local-vault";
import { notationInEdition, readPdfFit } from "@/lib/pdf-fit";
import { analyzePdfPageNotation, type PageNotationMap } from "@/lib/pdf-note-snap";
import { restGroup, type BarBox, type BarMeasure, type ScoreBarMapRow } from "@/lib/score-bar-map";
import { supabase } from "@/lib/supabase";

/**
 * The same bars of every part under each other, cut out of their own PDF pages with the bowings on
 * them. Bars are found by their number, so each part needs a bar map for the movement. The PDFs come
 * from this browser; nothing is uploaded. While annotating, every row takes the same tools as the page:
 * the viewer owns the tools and the marks, a row only says where on which page the pen is (`CompareDesk`).
 */

interface PdfDocLike {
  numPages: number;
  getPage: (n: number) => Promise<unknown>;
}
interface PdfPageLike {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: never) => { promise: Promise<void> };
}

/** A stored layer, one that is made when it is saved (negative), or the scratch layer */
export type LayerKey = number | "scratch";

export interface ComparePart {
  fileId: number;
  label: string;
  imslpFileId: string | null;
  fileName: string | null;
  sha256: string | null;
  pageCount: number | null;
  /** The layers drawn on it, the one that is written on, and when each listed page was last photographed */
  layerKeys: LayerKey[];
  editKey: LayerKey;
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
  /** Middle of the line it was written on, when that is known */
  home?: number;
}

export type PlacePoint = (x: number, y: number) => [number, number];

/** One line of music in a row, as a place to write on. Positions are the edition's (0..1), like the marks */
export interface CompareDesk {
  fileId: number;
  /** Listed page */
  page: number;
  /** Middle of the line on this copy of the page */
  mid: number;
  notation: PageNotationMap | null;
  canvas: HTMLCanvasElement | null;
  /** Page width / height, and its height when it is 1000 wide */
  aspect: number;
  height: number;
  place: PlacePoint;
  /** The spot under the pen. Stays on this line, also between two bars and past its end */
  at: (clientX: number, clientY: number) => [number, number];
  toScreen: (x: number, y: number) => [number, number] | null;
}

/** The tool in hand */
export interface ComparePen {
  cursor: string;
  /** Set while it is on the paper */
  down: { readonly current: unknown };
  onDown: (e: React.PointerEvent<SVGSVGElement>, desk: CompareDesk) => void;
  onMove: (e: React.PointerEvent<SVGSVGElement>, desk: CompareDesk) => void;
  onUp: () => void;
  onCancel: () => void;
  onLeave: () => void;
  drafts: (desk: CompareDesk, place: PlacePoint, height: number) => React.ReactNode;
  /** `spot` gives percentages of the picture, null outside it */
  floats: (desk: CompareDesk, spot: (x: number, y: number) => { left: number; top: number } | null) => React.ReactNode;
}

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
  if (spot.home !== undefined) return Math.abs(spot.home - (c.top + c.bottom) / 2) < c.bottom - c.top;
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

/** A page picture as note finding wants it, then small: only good for telling ink from paper */
async function readNotation(img: PageImage): Promise<{ map: PageNotationMap; canvas: HTMLCanvasElement }> {
  const el = new Image();
  el.src = img.url;
  await el.decode();
  const draw = (width: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = Math.round(width * img.aspect);
    canvas.getContext("2d", { willReadFrequently: true })?.drawImage(el, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
  const large = draw(1800);
  const map = analyzePdfPageNotation(large);
  large.width = 0;
  // Its notes must not be taken for those the viewer found on the same page
  return { map: { ...map, notes: map.notes.map((n) => ({ ...n, id: `row:${n.id}` })) }, canvas: draw(1000) };
}

/** The bar maps of some parts by file and movement, read once `on` */
export function usePartMaps(ids: string, on: boolean): { maps: Record<number, Record<number, ScoreBarMapRow>> | null; error: string | null } {
  const [found, setFound] = useState<{ ids: string; maps: Record<number, Record<number, ScoreBarMapRow>>; error: string | null } | null>(null);
  useEffect(() => {
    if (!on || found?.ids === ids) return;
    if (!ids) {
      setFound({ ids, maps: {}, error: null });
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase
        .from("score_file_bar_maps" as never)
        .select("id, score_file_id, movement_number, measures, bars, musicxml_source")
        .in("score_file_id", ids.split(",").map(Number));
      if (cancelled) return;
      const maps: Record<number, Record<number, ScoreBarMapRow>> = {};
      for (const row of (data ?? []) as unknown as ScoreBarMapRow[]) (maps[row.score_file_id] ??= {})[row.movement_number] = row;
      setFound({ ids, maps, error: error ? error.message : null });
    })();
    return () => {
      cancelled = true;
    };
  }, [ids, on, found]);
  return { maps: found?.maps ?? null, error: found?.error ?? null };
}

interface FoundBar {
  movement: number;
  /** As it is numbered, and its place among the bars of the movement */
  n: string;
  i: number;
}
const finders = new WeakMap<object, (page: number, spot: MarkSpot) => FoundBar | null>();
/** Finds the bar a mark belongs to, the way the rows of Compare do. `maps`: one part, by movement */
export function barFinder(maps: Record<number, ScoreBarMapRow>) {
  const had = finders.get(maps);
  if (had) return had;
  const rows = Object.values(maps);
  const all = rows.flatMap((m) => m.bars);
  const cells = rows.flatMap((map) => {
    if (!map.bars.length) return [];
    const space = median(map.bars.map((b) => b.y1 - b.y0)) / BOX_SPACES;
    return map.bars.flatMap((_, i) => {
      const cell = cellOf(map, all, i, space);
      const n = map.measures[i]?.n;
      return cell && n !== undefined ? [{ cell, movement: map.movement_number, n, i }] : [];
    });
  });
  const find = (page: number, spot: MarkSpot): FoundBar | null => {
    const x = (spot.x0 + spot.x1) / 2;
    const line = cells.filter((c) => c.cell.box.p === page && ownsMark(c.cell, spot));
    const off = (c: (typeof cells)[number]) => Math.max(c.cell.box.x0 - x, x - c.cell.box.x1, 0);
    const up = (c: (typeof cells)[number]) => Math.abs((c.cell.top + c.cell.bottom) / 2 - (spot.y0 + spot.y1) / 2);
    const best = line.sort((a, b) => off(a) - off(b) || up(a) - up(b))[0];
    return best && off(best) < 0.08 ? { movement: best.movement, n: best.n, i: best.i } : null;
  };
  finders.set(maps, find);
  return find;
}

export function ComparePanel({
  workId,
  maps,
  mapError,
  history,
  rowsRef,
  parts: files,
  openFileId,
  openSource,
  openMaps,
  openName,
  movements,
  view,
  onView,
  playingBar,
  follow,
  pen,
  marksOn,
  drawMarks,
  isAdmin,
  onMapOpenPart,
  onOpenPart,
  onOpenOther,
  onClose,
}: {
  workId: number;
  /** Bar maps by part and movement; null while they are looked up */
  maps: Record<number, Record<number, ScoreBarMapRow>> | null;
  mapError: string | null;
  /** The history of the parts: whether there is any, and its strip when it is open */
  history: { strip: React.ReactNode; news: number; onToggle: () => void } | null;
  /** The rows, for changes to come in on */
  rowsRef: React.RefObject<HTMLDivElement | null>;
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
  /** Keep the sounding bar in view */
  follow: boolean;
  /** Set while annotating */
  pen: ComparePen | null;
  /** Where the marks of a part's layers are on one listed page, in a 1000-wide page */
  marksOn: (layers: LayerKey[], page: number, place: PlacePoint, height: number) => MarkSpot[];
  /** The ones that belong in a cut-out */
  drawMarks: (
    layers: LayerKey[],
    page: number,
    place: PlacePoint,
    height: number,
    crop: Crop,
    own: (spot: MarkSpot) => boolean,
    desk: CompareDesk | null
  ) => React.ReactNode;
  isAdmin: boolean;
  onMapOpenPart: () => void;
  onOpenPart: (fileId: number) => void;
  onOpenOther: () => void;
  onClose: () => void;
}) {
  const [sources, setSources] = useState<Record<number, Source | "missing">>({});
  const [images, setImages] = useState<Record<string, PageImage>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  /** Bars left out so that the others are larger */
  const [fewer, setFewer] = useState(0);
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
  const fitting = Math.max(1, Math.min(8, Math.floor(room / 145)));
  const count = Math.max(1, Math.min(fitting, fitting - fewer));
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
    if (!follow || playingBar === null || bars.includes(playingBar)) return;
    const i = lead.findIndex((m) => m.n === playingBar);
    if (i >= 0) go(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingBar, follow]);

  // ---- The PDFs ----
  const shownParts = useMemo(() => parts.filter((p) => mapsOf(p.fileId)[movement]?.bars.length), [parts, mapsOf, movement]);
  /** Checks a PDF that wasn't saved yet before it is used */
  const pickRef = useRef<(part: ComparePart, file: File) => Promise<void>>(async () => {});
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
          const found = await findScore({
            scoreFileId: part.fileId,
            imslpFileId: part.imslpFileId,
            sha256: part.sha256,
            fileName: part.fileName,
            workId,
          });
          if (found?.from === "saved") await addSource(part, found.file);
          else if (alive.current) {
            setSources((prev) => ({ ...prev, [part.fileId]: "missing" }));
            if (found) await pickRef.current(part, found.file);
          }
        } catch {
          if (alive.current) setSources((prev) => ({ ...prev, [part.fileId]: "missing" }));
        }
      })();
    }
  }, [shownParts, openFileId, addSource, workId]);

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
      await savePdfToLocalVault(file, { workId, scoreFileId: part.fileId, imslpFileId: part.imslpFileId, imslpFilename: part.fileName, label: part.label });
      await addSource(part, file);
    } catch {
      setProblem(`Couldn't open ${file.name}.`);
    }
  };
  pickRef.current = pickFor;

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

  // ---- Notes for the tools to hold on to, looked for once somebody writes ----
  const [notations, setNotations] = useState<Record<string, { map: PageNotationMap | null; canvas: HTMLCanvasElement | null }>>({});
  const unread = pen ? wanted.map((w) => `${w.part.fileId}:${w.page}`).find((k) => images[k] && !notations[k]) : undefined;
  const penDown = pen?.down;
  useEffect(() => {
    if (!unread) return;
    let off = false;
    let timer = 0;
    const read = async () => {
      // It takes a moment of full attention: never in the middle of a stroke
      if (penDown?.current) {
        timer = window.setTimeout(() => void read(), 250);
        return;
      }
      const found = await readNotation(images[unread]).catch(() => ({ map: null, canvas: null }));
      if (!off) setNotations((prev) => ({ ...prev, [unread]: found }));
    };
    timer = window.setTimeout(() => void read(), 120);
    return () => {
      off = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);
  /** The room each row had when the pen went down: rows don't grow under it */
  const heldRooms = useRef<Record<number, { above: number; below: number }>>({});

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
  const zoom = Math.max(0.7, Math.min(fewer > 0 && fitting > 1 ? 2.4 : 1.5, room / Math.max(1, total)));

  const waiting = maps === null;
  const label = `${bars[0] ?? ""}${bars.length > 1 ? `–${bars[bars.length - 1]}` : ""}`;

  return (
    <section
      aria-label="Compare parts"
      className={`opus-viewer-dock mb-3 flex shrink-0 flex-col overflow-hidden rounded-3xl bg-[#1c1915] text-[13px] text-stone-300 max-sm:mx-2 max-sm:mb-2 sm:mr-3 ${
        history?.strip ? "max-h-[70%]" : "max-h-[58%]"
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pb-2 pt-2.5 max-sm:gap-x-1.5">
        <h2 className="font-serif text-lg text-[#f3efe6]">
          Compare<span className="max-sm:sr-only"> parts</span>
        </h2>
        {mapped.length > 1 && (
          <VSegmented
            label="Movement"
            value={String(movement)}
            options={mapped.map((n) => ({
              value: String(n),
              label: toRoman(n),
              name: movements.find((m) => m.number === n)?.label ?? `Movement ${n}`,
            }))}
            onChange={(v) => onView({ movement: Number(v), at: "1", count })}
          />
        )}
        {lead.length > 0 && (
          <div className={`inline-flex items-center rounded-full p-[3px] ${WELL}`}>
            <VIcon label="Earlier bars" disabled={first === 0} onClick={() => go(first - count)} className="!h-[30px] !w-[30px]">
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </VIcon>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const i = lead.findIndex((m) => m.n === (typed ?? "").trim());
                if (i >= 0) go(i);
                setTyped(null);
              }}
            >
              <label className="inline-flex items-center gap-1.5 text-xs text-stone-400">
                <span className="max-sm:sr-only">Bars</span>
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
                  className={`h-[30px] w-[4.75rem] rounded-full bg-transparent text-center text-[13px] font-semibold tabular-nums text-[#f3efe6] ${VFOCUS}`}
                />
              </label>
            </form>
            <VIcon label="Later bars" disabled={first + count >= lead.length} onClick={() => go(first + count)} className="!h-[30px] !w-[30px]">
              <ChevronRight className="h-4 w-4" aria-hidden />
            </VIcon>
          </div>
        )}
        {lead.length > 0 && fitting > 1 && (
          <div className="flex items-center max-sm:hidden">
            <VIcon label="Smaller, more bars" disabled={count >= fitting} onClick={() => setFewer(fitting - count - 1)}>
              <ZoomOut className="h-4 w-4" aria-hidden />
            </VIcon>
            <VIcon label="Larger, fewer bars" disabled={count <= 1} onClick={() => setFewer(fitting - count + 1)}>
              <ZoomIn className="h-4 w-4" aria-hidden />
            </VIcon>
          </div>
        )}
        {(pen ? shownParts.length > 0 : openFileId !== null && Boolean(openMaps[movement])) && (
          <span className="hidden text-xs text-stone-400 lg:inline">
            {pen ? "Write on any of the parts" : "Click a bar on the page to see it here"}
          </span>
        )}
        {history && (
          <VButton
            size="sm"
            active={Boolean(history.strip)}
            onClick={history.onToggle}
            title="What changed in each part, and when"
            aria-label="History"
            className="ml-auto"
          >
            <History className="h-4 w-4" aria-hidden />
            <span className="max-sm:sr-only">History</span>
            {history.news > 0 && !history.strip && (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#d4af6a] px-1 text-[11px] font-semibold leading-none tabular-nums text-[#161411]">
                {history.news}
              </span>
            )}
          </VButton>
        )}
        <VIcon label="Close comparison" onClick={onClose} className={history ? "" : "ml-auto"}>
          <X className="h-4 w-4" aria-hidden />
        </VIcon>
      </div>

      <div ref={bodyRef} className="min-h-0 overflow-auto px-4 pb-4">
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
                    className={`shrink-0 pb-1 pl-1 text-xs tabular-nums ${n === playingBar ? "font-semibold text-[#e3c27d]" : "text-stone-400"}`}
                  >
                    {n}
                  </div>
                ))}
              </div>
            )}
            <div ref={rowsRef} className="relative">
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
                    ? [roomFor(c, marksOn(part.layerKeys, c.box.p, placeOn(c.page), 1000 * c.img.aspect), space)]
                    : []
                );
                const held = pen?.down.current ? heldRooms.current[part.fileId] : undefined;
                const room = held ?? {
                  // Paper to write on
                  above: Math.max(pen ? 6 : 2.5, ...rooms.map((r) => r.above)),
                  below: Math.max(pen ? 4 : 2.5, ...rooms.map((r) => r.below)),
                };
                heldRooms.current[part.fileId] = room;
                const above = room.above * space;
                const below = room.below * space;
                // Nothing but rests needs no room
                const silent = Boolean(cells?.every((c) => !c || c.rest));
                const page = cells?.find((c) => c && !c.rest)?.box.p;
                const photo = page === undefined ? undefined : part.photographed[page];
                /** The line a bar is on: its neighbours on the same one */
                const lineOf = (c: Cell & { page: number }) => {
                  const k = (cells ?? []).findIndex(
                    (x) => x && !x.rest && x.page === c.page && Math.abs(x.top - c.top) < c.bottom - c.top
                  );
                  return `${part.fileId}:${c.page}:${bars[k]}`;
                };
                const deskOf = (c: Cell & { page: number }, aspect: number): CompareDesk => {
                  const fit = src && src !== "missing" ? src.fitOf(c.page) : undefined;
                  const place = placeOn(c.page);
                  const H = 1000 * aspect;
                  const found = notations[`${part.fileId}:${c.page}`];
                  const line = lineOf(c);
                  // Read off the screen each time, so it holds while the panel scrolls or a row changes
                  const pieces = () =>
                    [...(bodyRef.current?.querySelectorAll<SVGSVGElement>("svg[data-line]") ?? [])]
                      .filter((el) => el.dataset.line === line)
                      .map((el) => ({ box: el.getBoundingClientRect(), view: el.viewBox.baseVal }));
                  const round = (v: number) => Number(Math.max(0, Math.min(1, v)).toFixed(4));
                  return {
                    fileId: part.fileId,
                    page: c.box.p,
                    mid: (c.top + c.bottom) / 2,
                    notation: notationInEdition(found?.map ?? null, fit),
                    canvas: found?.canvas ?? null,
                    aspect: 1 / aspect,
                    height: H,
                    place,
                    at: (clientX, clientY) => {
                      const off = (r: DOMRect) => Math.max(r.left - clientX, clientX - r.right, 0);
                      const piece = pieces().sort((a, b) => off(a.box) - off(b.box))[0];
                      if (!piece) return [0, 0];
                      const share = (v: number, from: number, size: number) => Math.max(0, Math.min(1, (v - from) / Math.max(1, size)));
                      const x = (piece.view.x + share(clientX, piece.box.left, piece.box.width) * piece.view.width) / 1000;
                      const y = (piece.view.y + share(clientY, piece.box.top, piece.box.height) * piece.view.height) / H;
                      return fit
                        ? [round((x - fit.offsetX) / fit.scaleX), round((y - fit.offsetY) / fit.scaleY)]
                        : [round(x), round(y)];
                    },
                    toScreen: (nx, ny) => {
                      const [px, py] = place(nx, ny);
                      const away = (v: SVGRect) => Math.max(v.x - px * 1000, px * 1000 - v.x - v.width, 0);
                      const piece = pieces().sort((a, b) => away(a.view) - away(b.view))[0];
                      if (!piece) return null;
                      return [
                        piece.box.left + ((px * 1000 - piece.view.x) / piece.view.width) * piece.box.width,
                        piece.box.top + ((py * H - piece.view.y) / piece.view.height) * piece.box.height,
                      ];
                    },
                  };
                };
                const tall = silent ? 28 : ((4 * space + above + below) / Math.max(0.0001, space)) * SPACE * zoom;
                return (
                  <li key={part.fileId} className={wide ? "flex items-center" : ""}>
                    <div className={wide ? "w-28 shrink-0 pr-2" : "flex items-baseline gap-2 pb-1"}>
                      {isOpen ? (
                        <div className="font-medium text-[#f3efe6]">{part.label}</div>
                      ) : (
                        <button
                          type="button"
                          title={`Open the ${part.label} part`}
                          onClick={() => onOpenPart(part.fileId)}
                          className={`rounded text-left font-medium text-stone-100 underline decoration-white/25 underline-offset-4 hover:decoration-[#d4af6a] cursor-pointer ${VFOCUS}`}
                        >
                          {part.label}
                        </button>
                      )}
                      <div className="text-xs text-stone-400">
                        {page === undefined ? "" : photo ? shortDate(photo) : Object.keys(part.photographed).length ? `Page ${page} has no photo` : ""}
                      </div>
                    </div>

                    {!cells ? (
                      <div className="flex flex-wrap items-center gap-2 py-2 text-stone-400">
                        The bars of this part aren&apos;t mapped{mapped.length ? " for this movement" : ""} yet.
                        {isAdmin && (
                          <VButton size="sm" kind="soft" onClick={isOpen ? onMapOpenPart : () => onOpenPart(part.fileId)}>
                            {isOpen ? "Map bars" : `Open ${part.label} to map them`}
                          </VButton>
                        )}
                      </div>
                    ) : src === "missing" ? (
                      <div className="flex flex-wrap items-center gap-2 py-2 text-stone-400">
                        This PDF isn&apos;t on this device.
                        <label className={`relative inline-flex h-8 items-center rounded-full bg-white/[0.07] px-3 text-xs font-medium text-stone-100 hover:bg-white/[0.12] focus-within:ring-2 focus-within:ring-[#d4af6a]/80`}>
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
                              <div key={bars[i]} style={{ width: wide, height: tall }} className="flex shrink-0 items-center justify-center text-xs text-stone-500">
                                Rest
                              </div>
                            );
                          }
                          if (!c || !c.img || !src)
                            return (
                              <div key={bars[i]} style={style} className="flex shrink-0 items-center justify-center text-xs text-stone-500">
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
                          const desk = pen ? deskOf(c, c.img.aspect) : null;
                          return (
                            <div key={bars[i]} style={style} className="shrink-0">
                              <div className="relative" style={{ width: c.w * zoom, height: tall }}>
                                <svg
                                  role="img"
                                  aria-label={`${part.label}, bar ${bars[i]}`}
                                  viewBox={`${crop.x0 * 1000} ${crop.y0 * H} ${(crop.x1 - crop.x0) * 1000} ${(crop.y1 - crop.y0) * H}`}
                                  width={c.w * zoom}
                                  height={tall}
                                  preserveAspectRatio="xMinYMid meet"
                                  data-line={lineOf(c)}
                                  className={`block select-none ${pen ? "touch-none" : ""}`}
                                  style={{ cursor: pen?.cursor }}
                                  onPointerDown={pen && desk ? (e) => pen.onDown(e, desk) : undefined}
                                  onPointerMove={pen && desk ? (e) => pen.onMove(e, desk) : undefined}
                                  onPointerUp={pen?.onUp}
                                  onPointerCancel={pen?.onCancel}
                                  onPointerLeave={pen?.onLeave}
                                >
                                  <g className="pointer-events-none">
                                    <image href={c.img.url} x={0} y={0} width={1000} height={H} preserveAspectRatio="none" />
                                    {[
                                      [crop.y0, upTo],
                                      [downFrom, crop.y1],
                                    ].map(([a, b], k) =>
                                      b > a ? <rect key={k} x={crop.x0 * 1000} y={a * H} width={(crop.x1 - crop.x0) * 1000} height={(b - a) * H} fill="#fff" fillOpacity={0.75} /> : null
                                    )}
                                  </g>
                                  {drawMarks(part.layerKeys, c.box.p, place, H, crop, (spot) => ownsMark(c, spot), desk)}
                                  {pen && desk && pen.drafts(desk, place, H)}
                                </svg>
                                {pen &&
                                  desk &&
                                  pen.floats(desk, (nx, ny) => {
                                    const [px, py] = place(nx, ny);
                                    const left = ((px - crop.x0) / (crop.x1 - crop.x0)) * 100;
                                    const top = ((py - crop.y0) / (crop.y1 - crop.y0)) * 100;
                                    return left >= 0 && left <= 100 && top >= 0 && top <= 100 ? { left, top } : null;
                                  })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            </div>
            {parts.length < 2 && (
              <div className="flex flex-wrap items-center gap-2 pt-3 text-stone-400">
                Only {parts[0]?.label ?? openName} is here so far. Open another part, add a photo of it, and it appears underneath.
                <VButton size="sm" kind="soft" onClick={onOpenOther}>
                  Open another part
                </VButton>
              </div>
            )}
          </>
        )}
      </div>
      {history?.strip && <div className="shrink-0 border-t border-white/[0.08] pb-1.5 pt-1">{history.strip}</div>}
    </section>
  );
}

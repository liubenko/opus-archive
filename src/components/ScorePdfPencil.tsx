"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Image as ImageIcon, Loader2, X } from "lucide-react";
import { placeMaskPath } from "@/components/ScorePdfCleanup";
import { ADDED, ChangeCount, ERASED, InkPicker, shortDate } from "@/components/ScorePdfLayerTools";
import {
  composePage,
  countSigns,
  inkOf,
  PENCIL_INK,
  PENCIL_RED,
  reviewPhoto,
  shown,
  signOf,
  stays,
  type PhotoReview,
  type ReviewChoices,
  type ReviewItem,
} from "@/lib/pencil-history";
import { PAGE_WIDTH, PHOTO_MAX, SURE_MATCH, type PencilTrace } from "@/lib/pencil-photo";
import type { PencilReplies, PencilRequest, PencilResponse } from "@/lib/pencil-photo.worker";
import type { BowSign } from "@/lib/pencil-signs";
import { photoDate } from "@/lib/photo-date";
import type { OverlayMark } from "@/lib/score-backbone";

/**
 * "Pencil from a photo": a photo of a marked paper part, matched to its page in the open PDF, with
 * the print taken away so only the handwriting is left. Bowings and slurs it recognises can become
 * printed signs, and a page photographed before is compared with its last photo. The reader checks it
 * all here, then it is stored as ordinary marks on a layer. The photo stays on the device.
 */

interface PdfPageLike {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: never) => { promise: Promise<void> };
}
interface PdfDocLike {
  numPages: number;
  getPage: (n: number) => Promise<unknown>;
}

/** A match this strong after trying every page is still well above chance */
const LIKELY_MATCH = 25;

interface PencilSheet {
  /** Everything lifted from the photo, in the layer's page coordinates */
  fresh: OverlayMark[];
  trace: PencilTrace;
  /** Page height / width */
  aspect: number;
  photoUrl: string;
  /** When the photo was taken (ISO) */
  taken: string;
  /** Marks the reader switched: left out, brought back, gone, still there */
  flipped: ReadonlySet<string>;
  /** Signs the reader corrected */
  signs: ReadonlyMap<string, BowSign | null>;
}

/** Where the pencil goes */
export type PencilTarget = number | "new" | "scratch";

export interface PageFit {
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
}

const NO_MARKS: OverlayMark[] = [];
const NOTHING: ReadonlyMap<number, OverlayMark[]> = new Map();

async function photoPixels(file: File) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`This browser can't open ${file.name}. Save the photo as JPEG and try again.`);
  }
  const k = Math.min(1, PHOTO_MAX / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * k);
  const h = Math.round(bitmap.height * k);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser can't read the photo.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, w, h);
  canvas.width = 0;
  return { data: data as Uint8ClampedArray<ArrayBuffer>, w, h };
}

async function pagePixels(doc: PdfDocLike, n: number, width: number) {
  const page = (await doc.getPage(n)) as PdfPageLike;
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / Math.max(1, base.width) });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser can't read the page image.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport } as never).promise;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const out = { data: data as Uint8ClampedArray<ArrayBuffer>, w: canvas.width, h: canvas.height };
  canvas.width = 0;
  return out;
}

async function asUrl(flat: { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number }): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = flat.w;
  canvas.height = flat.h;
  canvas.getContext("2d")?.putImageData(new ImageData(flat.data, flat.w, flat.h), 0, 0);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  canvas.width = 0;
  return blob ? URL.createObjectURL(blob) : "";
}

class PencilWorker {
  private worker = new Worker(new URL("../lib/pencil-photo.worker.ts", import.meta.url), { type: "module" });
  private waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
  private next = 1;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<PencilResponse>) => {
      const w = this.waiting.get(e.data.id);
      this.waiting.delete(e.data.id);
      if (e.data.error) w?.reject(new Error(e.data.error));
      else w?.resolve(e.data.result as never);
    };
    this.worker.onerror = () => this.fail("The photo reader stopped. Try again.");
  }
  ask<K extends keyof PencilReplies>(
    req: Omit<Extract<PencilRequest, { op: K }>, "id">,
    transfer: Transferable[] = []
  ): Promise<PencilReplies[K]> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (v: never) => void, reject });
      this.worker.postMessage({ ...req, id }, transfer);
    });
  }
  fail(message: string) {
    for (const w of this.waiting.values()) w.reject(new Error(message));
    this.waiting.clear();
  }
  stop() {
    this.worker.terminate();
    this.fail("stopped");
  }
}

export function usePencilPhoto({
  pdfDoc,
  currentPage,
  goToPage,
  onMessage,
  defaultTarget,
  savedMarks,
  fitOf,
}: {
  pdfDoc: PdfDocLike | null;
  currentPage: number;
  goToPage: (page: number) => void;
  onMessage: (message: string) => void;
  defaultTarget: PencilTarget;
  /** What the target already holds on an open PDF page */
  savedMarks: (target: PencilTarget, page: number) => OverlayMark[];
  /** Layer coordinates to this PDF's page, if they differ */
  fitOf: (page: number) => PageFit | undefined;
}) {
  const [sheets, setSheets] = useState<Record<number, PencilSheet>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [showPhoto, setShowPhoto] = useState(false);
  const [picked, setTarget] = useState<PencilTarget | null>(null);
  const [printChoice, setPrint] = useState<boolean | null>(null);
  /** The pages as they were before this photo was saved on them: what it is compared with, and what undo puts back */
  const [before, setBefore] = useState<ReadonlyMap<number, OverlayMark[]>>(NOTHING);
  /** The layer these marks are saved on */
  const [savedTo, setSavedTo] = useState<number | null>(null);
  const workerRef = useRef<PencilWorker | null>(null);
  const runRef = useRef(0);
  const reviews = useRef(new Map<number, { fresh: OverlayMark[]; taken: string; saved: OverlayMark[]; review: PhotoReview }>());
  const sheetsRef = useRef(sheets);
  sheetsRef.current = sheets;

  const stop = useCallback(() => {
    runRef.current++;
    workerRef.current?.stop();
    workerRef.current = null;
    setBusy(null);
  }, []);
  const close = useCallback(() => {
    stop();
    for (const s of Object.values(sheetsRef.current)) if (s.photoUrl) URL.revokeObjectURL(s.photoUrl);
    setSheets({});
    setShowPhoto(false);
    setTarget(null);
    setPrint(null);
    setBefore(NOTHING);
    setSavedTo(null);
    reviews.current.clear();
  }, [stop]);
  // Another score: nothing here belongs to it
  useEffect(() => close, [pdfDoc, close]);

  const pages = useMemo(() => Object.keys(sheets).map(Number).sort((a, b) => a - b), [sheets]);
  const active = busy !== null || pages.length > 0;

  // Escape stops the search, never the viewer underneath: that would throw the checked pencil away
  const idle = busy === null;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (!idle) stop();
      else setShowPhoto(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, idle, stop]);

  const addPhotos = async (files: File[]) => {
    const photos = files.filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|hei[cf])$/i.test(f.name));
    if (!pdfDoc || photos.length === 0 || busy) return;
    const run = ++runRef.current;
    const gone = () => runRef.current !== run;
    const total = pdfDoc.numPages;
    const found: number[] = [];
    const missed: string[] = [];
    let problem = "";
    let guess = currentPage;
    setBusy("Reading the photo");
    try {
      const worker = (workerRef.current ??= new PencilWorker());
      for (let i = 0; i < photos.length; i++) {
        const which = photos.length > 1 ? `Photo ${i + 1} of ${photos.length}: ` : "";
        setBusy(`${which}reading the photo`);
        let image;
        try {
          image = await photoPixels(photos[i]);
        } catch (err) {
          problem = err instanceof Error ? err.message : "Couldn't open the photo.";
          missed.push(photos[i].name);
          continue;
        }
        await worker.ask<"photo">({ op: "photo", image }, [image.data.buffer]);
        if (gone()) return;

        // The open page first (or the one after the last photo), then outwards from there
        const order = Array.from({ length: total }, (_, k) => k + 1).sort(
          (a, b) => Math.abs(a - guess) - Math.abs(b - guess) || b - a
        );
        let best = { page: 0, n: 0 };
        search: for (const sideways of [false, true]) {
          for (let k = 0; k < order.length; k++) {
            const page = order[k];
            setBusy(`${which}${k === 0 ? "finding the page" : `trying page ${page} of ${total}`}`);
            const known = await worker.ask<"knows">({ op: "knows", page });
            const pixels = known ? null : await pagePixels(pdfDoc, page, 1200);
            const n = await worker.ask<"match">(
              { op: "match", page, image: pixels, sideways },
              pixels ? [pixels.data.buffer] : []
            );
            if (gone()) return;
            if (n > best.n) best = { page, n };
            if (n >= SURE_MATCH) break search;
          }
          if (best.n >= LIKELY_MATCH) break;
        }
        if (best.n < LIKELY_MATCH) {
          missed.push(photos[i].name);
          continue;
        }

        setBusy(`${which}lifting the pencil off page ${best.page}`);
        const pixels = await pagePixels(pdfDoc, best.page, PAGE_WIDTH);
        const out = await worker.ask<"extract">({ op: "extract", page: best.page, image: pixels }, [pixels.data.buffer]);
        if (gone()) return;
        if (!out) {
          missed.push(photos[i].name);
          continue;
        }
        const photoUrl = await asUrl(out.flat);
        if (gone()) {
          URL.revokeObjectURL(photoUrl);
          return;
        }
        const when = (await photoDate(photos[i]).catch(() => null)) ?? new Date(photos[i].lastModified || Date.now());
        const taken = when.toISOString();
        const fit = fitOf(best.page);
        const ux = (v: number) => Number((fit ? (v - fit.offsetX) / fit.scaleX : v).toFixed(5));
        const uy = (v: number) => Number((fit ? (v - fit.offsetY) / fit.scaleY : v).toFixed(5));
        const fresh = out.marks.map(
          ({ sign, ...m }): OverlayMark => ({
            id: `pencil:${m.id}@${when.getTime().toString(36)}`,
            type: "pencil",
            x: ux(m.x),
            y: uy(m.y),
            x2: ux(m.x2),
            y2: uy(m.y2),
            mask: m.mask,
            color: m.red ? PENCIL_RED : PENCIL_INK,
            takenOn: taken,
            ...(sign
              ? {
                  printed: {
                    type: sign.type,
                    x: ux(sign.x),
                    y: uy(sign.y),
                    ...(sign.x2 !== undefined && sign.y2 !== undefined
                      ? { x2: ux(sign.x2), y2: uy(sign.y2), curveHeight: Number(((sign.curveHeight ?? 0) / (fit?.scaleY ?? 1)).toFixed(5)) }
                      : {}),
                  },
                }
              : {}),
          })
        );
        const old = sheetsRef.current[best.page]?.photoUrl;
        if (old) URL.revokeObjectURL(old);
        setSheets((prev) => ({
          ...prev,
          [best.page]: {
            fresh,
            trace: out.trace,
            aspect: out.flat.h / out.flat.w,
            photoUrl,
            taken,
            flipped: new Set(),
            signs: new Map(),
          },
        }));
        found.push(best.page);
        guess = Math.min(total, best.page + 1);
        if (found.length === 1) goToPage(best.page);
      }
      if (missed.length > 0) {
        onMessage(
          problem ||
            (missed.length === 1 && photos.length === 1
              ? "This photo doesn't match any page of the open PDF. Check that it's the same part and edition, and that the whole page is in the picture."
              : `${missed.length} of ${photos.length} photos didn't match a page of the open PDF: ${missed.join(", ")}.`)
        );
      }
    } catch (err) {
      if (!gone()) onMessage(`Couldn't read the photo: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      if (!gone()) setBusy(null);
    }
  };

  const change = (patch: (s: PencilSheet) => Partial<PencilSheet>) =>
    setSheets((prev) => {
      const s = prev[currentPage];
      return s ? { ...prev, [currentPage]: { ...s, ...patch(s) } } : prev;
    });
  /** Switch a mark to its other state, or (`to`) set whether it has been switched */
  const flip = (id: string, to?: boolean) =>
    change((s) => {
      if (to !== undefined && s.flipped.has(id) === to) return {};
      const flipped = new Set(s.flipped);
      if (!flipped.delete(id)) flipped.add(id);
      return { flipped };
    });
  const setSign = (id: string, sign: BowSign | null) => change((s) => ({ signs: new Map(s.signs).set(id, sign) }));
  /** For a photo whose date is wrong: it shows the part as it is today */
  const dateToday = () => change(() => ({ taken: new Date().toISOString() }));

  const target = picked ?? defaultTarget;
  const savedOn = (page: number) => before.get(page) ?? (pages.length ? savedMarks(target, page) : NO_MARKS);
  const reviewOf = (page: number): PhotoReview => {
    const { fresh, trace, aspect, taken } = sheets[page];
    const now = savedOn(page);
    const saved = now.length ? now : NO_MARKS;
    const had = reviews.current.get(page);
    if (had && had.fresh === fresh && had.taken === taken && had.saved === saved) return had.review;
    const fit = fitOf(page);
    const review = reviewPhoto({
      fresh,
      saved,
      trace,
      aspect,
      taken,
      toPhoto: fit && ((x, y) => [x * fit.scaleX + fit.offsetX, y * fit.scaleY + fit.offsetY]),
    });
    reviews.current.set(page, { fresh, taken, saved, review });
    return review;
  };
  // A layer that already shows printed signs goes on doing so
  const print = printChoice ?? pages.some((p) => savedOn(p).some((m) => m.written));
  const choicesOf = (page: number): ReviewChoices => ({ flipped: sheets[page].flipped, signs: sheets[page].signs, print });

  /** A new object whenever there is something new to save */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const version = useMemo(() => ({}), [sheets, print]);

  const all = pages.map((page) => {
    const review = reviewOf(page);
    const choices = choicesOf(page);
    const on = review.items.filter((i) => stays(i, choices));
    return {
      page,
      review,
      choices,
      aspect: sheets[page].aspect,
      on: on.length,
      signs: on.map((i) => {
        const said = choices.signs.get(i.id);
        return said === undefined ? signOf(i.mark) : said;
      }),
      added: on.filter((i) => i.fresh && review.since).length,
      erased: review.items.filter((i) => !i.fresh && !stays(i, choices)).length,
    };
  });

  return {
    active,
    busy,
    pages,
    sheet: sheets[currentPage] as PencilSheet | undefined,
    /** The open page, compared with what the target holds */
    here: all.find((a) => a.page === currentPage),
    currentPage,
    goToPage,
    showPhoto,
    setShowPhoto,
    addPhotos,
    flip,
    setSign,
    dateToday,
    target,
    setTarget,
    print,
    setPrint,
    signs: countSigns(all.flatMap((a) => a.signs)),
    added: all.reduce((n, a) => n + a.added, 0),
    erased: all.reduce((n, a) => n + a.erased, 0),
    kept: all.reduce((n, a) => n + a.on, 0),
    /** Pages photographed before their last saved photo: these can't be saved as they are */
    older: all.filter((a) => a.review.older).map((a) => a.page),
    /** Pages with an earlier photo to compare with */
    compared: all.filter((a) => a.review.since).length,
    /** The pages to store, by open PDF page. One dated before its last saved photo waits for a decision. */
    compose: () =>
      new Map(
        all.filter((a) => !a.review.older).map((a) => [a.page, composePage(savedOn(a.page), a.review, a.choices, a.aspect)])
      ),
    version,
    savedTo,
    /** Call with what was just stored: later corrections are still compared with the pages from before */
    markSaved: (layerId: number, stored: Iterable<number>) => {
      const old = new Map(before);
      for (const p of stored) if (!old.has(p)) old.set(p, savedOn(p));
      setBefore(old);
      setTarget(layerId);
      setSavedTo(layerId);
    },
    before,
    /** After the saved marks were taken off their layer again */
    forget: (next: PencilTarget | null = null) => {
      setBefore(NOTHING);
      setSavedTo(null);
      setTarget(next);
    },
    stop,
    close,
  };
}

export type PencilPhotoState = ReturnType<typeof usePencilPhoto>;

/** The bow signs and slur as small icons */
function SignIcon({ sign }: { sign: BowSign }) {
  const d = { down_bow: "M4 13V4h8v9", up_bow: "M4 3l4 10 4-10", slur: "M2 11c3-6 9-6 12 0" }[sign];
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
      {sign === "down_bow" && <path d="M4 5h8" strokeWidth={3} strokeLinecap="butt" />}
    </svg>
  );
}
const SIGNS: { sign: BowSign; name: string }[] = [
  { sign: "down_bow", name: "Down-bow" },
  { sign: "up_bow", name: "Up-bow" },
  { sign: "slur", name: "Slur" },
];

/**
 * The lifted pencil over the page. As handwriting, tapping a mark takes it off or brings it back, and
 * dragging takes off all it touches. With printed signs showing, tapping one asks what it should be.
 */
export function PencilOverlay({
  state,
  W,
  H,
  place,
  draw,
  ink,
}: {
  state: PencilPhotoState;
  W: number;
  H: number;
  /** Layer coordinates to this page, 0..1 */
  place: (x: number, y: number) => [number, number];
  /** A printed sign as the viewer draws it */
  draw: (mark: OverlayMark, color: string) => React.ReactNode;
  /** The layer's colour; null = as written */
  ink: string | null;
}) {
  const { here, flip } = state;
  const brush = useRef<boolean | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => setAsking(null), [state.currentPage, state.print, state.target]);
  const { review, choices, aspect } = here ?? {};
  const drawn = useMemo(
    () =>
      (review?.items ?? []).flatMap((item) => {
        const hand = inkOf(item.mark);
        if (!hand || !choices || !aspect) return [];
        const [x, y] = place(hand.x, hand.y);
        const [x2, y2] = place(hand.x2, hand.y2);
        return [{ item, d: placeMaskPath(hand.mask, x * W, y * H, (x2 - x) * W, (y2 - y) * H), box: { x, y, x2, y2 } }];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [review, aspect, W, H, place]
  );
  if (!state.active) return null;
  const idAt = (e: React.PointerEvent) =>
    (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<SVGElement>("[data-pencil]")?.dataset.pencil;
  const asked = drawn.find((d) => d.item.id === asking);

  const tap = (item: ReviewItem, on: boolean) => {
    if (!on || !state.print || choices?.flipped.has(item.id)) {
      setAsking(null);
      flip(item.id);
    } else setAsking(item.id);
  };
  const hint = (item: ReviewItem, on: boolean) => {
    if (item.state === "erased") return on ? "Still on the paper. Click if it was erased." : "Not in the new photo. Click if it is still there.";
    if (!on) return item.fresh ? "Left out. Click to bring it back." : "Marked as erased. Click to bring it back.";
    if (state.print) return "Click to change this sign or leave it out.";
    return item.fresh ? "Click to leave this out." : "Click if this was erased.";
  };

  return (
    <div
      className="absolute inset-0 z-20"
      onClick={(e) => {
        e.stopPropagation();
        setAsking(null);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.pointerType !== "touch" && e.button === 0) brush.current = true;
      }}
      onPointerMove={(e) => {
        // A finger scrolls the page; a mouse or pencil can wipe across several marks
        if (!brush.current || e.pointerType === "touch") return;
        if (e.buttons === 0) {
          brush.current = null;
          return;
        }
        const id = idAt(e);
        const item = id && Math.hypot(e.movementX, e.movementY) > 0 && review?.items.find((i) => i.id === id);
        // Only what the photo added: wiping must not mark older pencil as erased
        if (item && item.fresh) flip(item.id, !item.leftOut);
      }}
      onPointerUp={() => {
        brush.current = null;
      }}
    >
      {state.sheet && state.showPhoto && state.sheet.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={state.sheet.photoUrl} alt="Your photo, flattened onto this page" draggable={false} className="absolute inset-0 h-full w-full" />
      )}
      {choices && aspect && (
        <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full select-none">
          {drawn.map(({ item, d, box }) => {
            const on = stays(item, choices);
            const mark = shown(item, choices, aspect);
            const gone = !on && !item.fresh;
            const color = item.state === "added" ? ADDED : (ink ?? item.mark.color ?? PENCIL_INK);
            const sign = on && Boolean(mark.written);
            const line = gone ? ERASED : on ? color : "#78716c";
            return (
              <g
                key={item.id}
                data-pencil={item.id}
                data-state={on ? item.state : gone ? "erased" : "out"}
                style={{ cursor: "pointer" }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.dataset.was = on ? "on" : "off";
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  // Already wiped by the drag that ends here
                  if (e.currentTarget.dataset.was === (on ? "on" : "off")) tap(item, on);
                }}
              >
                <title>{hint(item, on)}</title>
                <path d={d} fill="transparent" stroke="transparent" strokeWidth={10} />
                <path
                  d={d}
                  fill={line}
                  fillOpacity={gone ? 0.16 : !on ? 0.08 : sign ? 0.2 : state.showPhoto ? 0.35 : 0.95}
                  stroke={line}
                  strokeOpacity={gone ? 0.9 : !on ? 0.7 : state.showPhoto && !sign ? 0.9 : 0}
                  strokeWidth={gone ? 1.1 : 0.6}
                  strokeDasharray={on ? undefined : "2 1.5"}
                  strokeLinejoin="round"
                />
                {sign && <g className="pointer-events-none">{draw(mark, color)}</g>}
                {asking === item.id && (
                  <rect
                    x={box.x * W - 5}
                    y={box.y * H - 5}
                    width={(box.x2 - box.x) * W + 10}
                    height={(box.y2 - box.y) * H + 10}
                    rx={4}
                    fill="none"
                    stroke="#9a7432"
                    strokeWidth={1.5}
                    className="pointer-events-none"
                  />
                )}
              </g>
            );
          })}
        </svg>
      )}
      {asked && (
        <SignMenu
          key={asked.item.id}
          box={asked.box}
          now={choices?.signs.has(asked.item.id) ? (choices.signs.get(asked.item.id) ?? null) : signOf(asked.item.mark)}
          fresh={asked.item.fresh}
          onSign={(sign) => {
            state.setSign(asked.item.id, sign);
            setAsking(null);
          }}
          onRemove={() => {
            flip(asked.item.id);
            setAsking(null);
          }}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}

function SignMenu({
  box,
  now,
  fresh,
  onSign,
  onRemove,
  onClose,
}: {
  box: { x: number; y: number; x2: number; y2: number };
  now: BowSign | null;
  fresh: boolean;
  onSign: (sign: BowSign | null) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const mid = (box.x + box.x2) / 2;
  const below = box.y < 0.12;
  const button = (on: boolean) =>
    `inline-flex h-9 sm:h-8 min-w-9 sm:min-w-8 items-center justify-center rounded-md px-2 cursor-pointer ${FOCUS} ${
      on ? "bg-[#d4af6a]/20 text-[#e3c27d]" : "text-stone-300 hover:bg-white/[0.06] hover:text-stone-100"
    }`;
  return (
    <div
      ref={ref}
      role="group"
      aria-label="What this mark is"
      className="absolute z-10 flex w-max items-center gap-0.5 rounded-lg border border-stone-700 bg-[#1c1915] p-1 text-xs shadow-xl"
      style={{
        left: `${mid * 100}%`,
        top: `${(below ? box.y2 : box.y) * 100}%`,
        // Towards the middle of the page near its edges
        transform: `translate(${-Math.max(8, Math.min(92, mid * 100))}%, ${below ? "8px" : "calc(-100% - 8px)"})`,
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {SIGNS.map(({ sign, name }) => (
        <button key={sign} type="button" title={name} aria-label={name} aria-pressed={now === sign} onClick={() => onSign(sign)} className={button(now === sign)}>
          <SignIcon sign={sign} />
        </button>
      ))}
      <button type="button" aria-pressed={now === null} onClick={() => onSign(null)} className={button(now === null)}>
        Pencil
      </button>
      <span className="mx-0.5 h-4 w-px bg-stone-700/80" aria-hidden />
      <button type="button" onClick={onRemove} className={button(false)}>
        {fresh ? "Leave out" : "Erased"}
      </button>
    </div>
  );
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af6a]/70";
const QUIET = `inline-flex h-8 sm:h-7 items-center gap-1.5 rounded-md border border-stone-700 px-2.5 hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer disabled:opacity-40 disabled:cursor-default ${FOCUS}`;

export function PencilBar({
  state,
  layers,
  defaultTitle,
  signedOut,
  cannotSave,
  note,
  saving,
  failed,
  ink,
  onInk,
  onKeepForNow,
  onRetry,
  onMove,
  onUndo,
  onDone,
  onAddPhotos,
}: {
  state: PencilPhotoState;
  /** The reader's own layers for this part */
  layers: { id: number; title: string }[];
  defaultTitle: string;
  signedOut: boolean;
  /** Why this can't be stored on a layer (signed out, unknown edition), if it can't */
  cannotSave: string | null;
  /** Something else saving will do */
  note: string | null;
  saving: boolean;
  /** Why the last save didn't work */
  failed: string | null;
  /** The colour of the chosen layer; null = as written */
  ink: string | null;
  onInk: (color: string | null) => void;
  onKeepForNow: () => void;
  onRetry: () => void;
  /** Keep the marks on another layer */
  onMove: (target: PencilTarget) => void;
  onUndo: () => void;
  onDone: () => void;
  onAddPhotos: () => void;
}) {
  const [inks, setInks] = useState(false);
  const { sheet, here, busy, pages, currentPage, kept, target, print, signs, older, savedTo } = state;
  const review = here?.review;
  const compared = Boolean(review?.since);
  const layerName = layers.find((l) => l.id === savedTo)?.title ?? defaultTitle;

  return (
    <div
      role="toolbar"
      aria-label="Pencil from a photo"
      className="max-w-full rounded-xl bg-[#1c1915]/95 border border-stone-700 px-2.5 py-2 text-xs text-stone-300 shadow-xl"
    >
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5">
          {busy ? (
            <>
              <span className="inline-flex items-center gap-2 pr-1" role="status">
                <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none text-[#d4af6a]" aria-hidden />
                <span className="first-letter:uppercase tabular-nums">{busy}…</span>
              </span>
              <button type="button" onClick={pages.length ? state.stop : state.close} className={QUIET}>
                Stop
              </button>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1" role="group" aria-label="Pages with pencil">
                {pages.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={p === currentPage}
                    onClick={() => state.goToPage(p)}
                    className={`h-8 sm:h-7 rounded-md px-2 tabular-nums cursor-pointer ${FOCUS} ${
                      p === currentPage ? "bg-[#d4af6a]/20 text-[#e3c27d]" : "text-stone-400 hover:text-stone-100"
                    }`}
                  >
                    {pages.length > 4 ? p : `Page ${p}`}
                  </button>
                ))}
              </span>
              <button
                type="button"
                aria-pressed={state.showPhoto}
                disabled={!sheet}
                onClick={() => state.setShowPhoto(!state.showPhoto)}
                title="Compare with your photo"
                className={`${QUIET} ${state.showPhoto ? "bg-[#d4af6a]/20 text-[#e3c27d] border-[#d4af6a]/40" : ""}`}
              >
                <ImageIcon className="w-3.5 h-3.5" aria-hidden />
                Photo
              </button>
              <button type="button" onClick={onAddPhotos} className={QUIET}>
                <Camera className="w-3.5 h-3.5" aria-hidden />
                Add photo
              </button>

              <span className="hidden sm:block h-4 w-px bg-stone-700/80" aria-hidden />

              {cannotSave ? (
                <>
                  {signedOut && (
                    <a
                      href="/studio"
                      target="_blank"
                      rel="noreferrer"
                      className={`inline-flex items-center h-8 sm:h-7 rounded-md bg-[#d4af6a] px-3 font-semibold text-[#161411] hover:bg-[#e3c27d] ${FOCUS}`}
                    >
                      Sign in to save
                    </a>
                  )}
                  <button type="button" disabled={kept === 0 || older.length > 0} onClick={onKeepForNow} className={QUIET}>
                    Keep until I close
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    aria-expanded={inks}
                    onClick={() => setInks(!inks)}
                    title="Colour of this layer"
                    className={QUIET}
                  >
                    <span
                      className="h-3 w-3 rounded-full ring-1 ring-stone-500"
                      style={{ backgroundColor: ink ?? PENCIL_INK }}
                      aria-hidden
                    />
                    Colour
                  </button>
                  {savedTo !== null && (
                    <button type="button" disabled={saving} onClick={onUndo} className={QUIET}>
                      Undo
                    </button>
                  )}
                  {savedTo !== null && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={onDone}
                      className={`h-8 sm:h-7 rounded-md bg-[#d4af6a] px-3 font-semibold text-[#161411] hover:bg-[#e3c27d] disabled:opacity-60 cursor-pointer disabled:cursor-default ${FOCUS}`}
                    >
                      Done
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>
        {!busy && savedTo === null && !saving && (
          <button
            type="button"
            onClick={state.close}
            title="Discard the photo and its pencil"
            aria-label="Discard"
            className={`inline-flex shrink-0 h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer ${FOCUS}`}
          >
            <X className="w-3.5 h-3.5" aria-hidden />
          </button>
        )}
      </div>
      {!busy && !cannotSave && (failed || saving || savedTo !== null) && (
        <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 px-0.5 pt-1.5 text-stone-200">
          {failed ? (
            <>
              <span className="text-amber-200">Not saved: {failed}</span>
              <button type="button" onClick={onRetry} className={QUIET}>
                Try again
              </button>
            </>
          ) : saving ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none text-[#d4af6a]" aria-hidden />
              Saving…
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden />
              Saved{review ? `, ${shortDate(review.stamp)}` : ""}
            </span>
          )}
          {!failed && savedTo !== null && (
            <label className="inline-flex min-w-0 items-center gap-1.5 text-stone-400">
              in
              <select
                aria-label="Layer it is saved in"
                value={String(target)}
                disabled={saving}
                onChange={(e) => onMove(e.target.value === "new" ? "new" : Number(e.target.value))}
                className={`h-8 sm:h-7 max-w-48 sm:max-w-64 rounded-md border border-stone-700 bg-stone-900 px-1.5 text-stone-200 cursor-pointer ${FOCUS}`}
              >
                {!layers.some((l) => l.id === savedTo) && <option value={savedTo}>{layerName}</option>}
                {layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
                <option value="new">A new layer</option>
              </select>
            </label>
          )}
        </div>
      )}
      {!busy && inks && !cannotSave && (
        <div className="pt-1.5">
          <InkPicker value={ink} onChange={onInk} label="Colour of this layer" />
        </div>
      )}
      {!busy && signs && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-0.5 pt-1.5 text-stone-200">
          <span className="tabular-nums">
            {signs} found{pages.length > 1 ? ` on ${pages.length} pages` : ""}.
          </span>
          <button type="button" aria-pressed={print} onClick={() => state.setPrint(!print)} className={`${QUIET} text-[#e3c27d]`}>
            {print ? "Show as pencil" : "Change to printed signs"}
          </button>
        </div>
      )}
      {!busy && review?.older && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-0.5 pt-1.5 text-stone-200">
          <span>
            This photo is dated {shortDate(review.stamp)}, earlier than the last one saved here{review.since ? ` (${shortDate(review.since)})` : ""}.
          </span>
          <button type="button" onClick={state.dateToday} className={QUIET}>
            Use today&apos;s date
          </button>
        </div>
      )}
      {!busy && compared && review && here && !review.older && (
        <div className="flex flex-wrap items-center gap-x-2.5 px-0.5 pt-1.5 text-stone-200">
          <ChangeCount added={here.added} erased={here.erased} />
          <span className="text-stone-400">since {shortDate(review.since as string)}</span>
        </div>
      )}
      {!busy && (
        <p className="max-w-[90ch] px-0.5 pt-1 text-[11px] leading-snug text-stone-400">
          {!sheet || !review
            ? "No photo of this page. Choose a page above to check its pencil."
            : review.items.length === 0
              ? "No handwriting found on this page."
              : [
                  print
                    ? "Tap a sign to change it or leave it out."
                    : "Tap anything that isn't pencil to leave it out; tap again to bring it back.",
                  compared && here && here.erased > 0 ? "Tap an erased mark if it is still there." : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
          {cannotSave || note ? ` ${cannotSave ?? note}` : ""}
          {savedTo !== null && " Corrections save themselves."}
        </p>
      )}
    </div>
  );
}

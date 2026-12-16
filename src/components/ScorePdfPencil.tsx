"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Image as ImageIcon, Loader2, X } from "lucide-react";
import { placeMaskPath } from "@/components/ScorePdfCleanup";
import { PAGE_WIDTH, PHOTO_MAX, SURE_MATCH, type PencilMark } from "@/lib/pencil-photo";
import type { PencilReplies, PencilRequest, PencilResponse } from "@/lib/pencil-photo.worker";

/**
 * "Pencil from a photo": a photo of a marked paper part, matched to its page in the open PDF, with
 * the print taken away so only the handwriting is left. The reader checks it here, takes off
 * whatever isn't pencil, and it is stored as ordinary marks on a layer. The photo stays on the device.
 */

interface PdfPageLike {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: never) => { promise: Promise<void> };
}
interface PdfDocLike {
  numPages: number;
  getPage: (n: number) => Promise<unknown>;
}

export const PENCIL_INK = "#b45f06";
export const PENCIL_RED = "#c81e1e";

/** A match this strong after trying every page is still well above chance */
const LIKELY_MATCH = 25;

interface PencilSheet {
  marks: PencilMark[];
  /** Marks the reader took off */
  off: Set<string>;
  photoUrl: string;
  /** Day the photo was taken, YYYY-MM-DD */
  takenOn: string;
}

export interface PencilPageResult {
  marks: PencilMark[];
  takenOn: string;
}

const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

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
}: {
  pdfDoc: PdfDocLike | null;
  currentPage: number;
  goToPage: (page: number) => void;
  onMessage: (message: string) => void;
}) {
  const [sheets, setSheets] = useState<Record<number, PencilSheet>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [showPhoto, setShowPhoto] = useState(false);
  const workerRef = useRef<PencilWorker | null>(null);
  const runRef = useRef(0);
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
        const old = sheetsRef.current[best.page]?.photoUrl;
        if (old) URL.revokeObjectURL(old);
        setSheets((prev) => ({
          ...prev,
          [best.page]: { marks: out.marks, off: new Set(), photoUrl, takenOn: day(photos[i].lastModified || Date.now()) },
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

  const setOff = (id: string, off: boolean) =>
    setSheets((prev) => {
      const s = prev[currentPage];
      if (!s || s.off.has(id) === off) return prev;
      const next = new Set(s.off);
      if (off) next.add(id);
      else next.delete(id);
      return { ...prev, [currentPage]: { ...s, off: next } };
    });

  const results = (): Map<number, PencilPageResult> =>
    new Map(pages.map((p) => [p, { marks: sheets[p].marks.filter((m) => !sheets[p].off.has(m.id)), takenOn: sheets[p].takenOn }]));

  return {
    active,
    busy,
    pages,
    sheet: sheets[currentPage] as PencilSheet | undefined,
    currentPage,
    goToPage,
    showPhoto,
    setShowPhoto,
    addPhotos,
    setOff,
    results,
    kept: pages.reduce((n, p) => n + sheets[p].marks.length - sheets[p].off.size, 0),
    stop,
    close,
  };
}

export type PencilPhotoState = ReturnType<typeof usePencilPhoto>;

/** The lifted pencil over the page. Clicking a mark takes it off or brings it back; dragging takes off all it touches. */
export function PencilOverlay({ state, W, H }: { state: PencilPhotoState; W: number; H: number }) {
  const { sheet, setOff } = state;
  const brush = useRef<boolean | null>(null);
  const shapes = useMemo(
    () => (sheet?.marks ?? []).map((m) => ({ m, d: placeMaskPath(m.mask, m.x * W, m.y * H, (m.x2 - m.x) * W, (m.y2 - m.y) * H) })),
    [sheet?.marks, W, H]
  );
  if (!state.active) return null;
  const idAt = (e: React.PointerEvent) =>
    (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<SVGElement>("[data-pencil]")?.dataset.pencil;

  return (
    <div
      className="absolute inset-0 z-20"
      onClick={(e) => e.stopPropagation()}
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
        if (id && Math.hypot(e.movementX, e.movementY) > 0) setOff(id, true);
      }}
      onPointerUp={() => {
        brush.current = null;
      }}
    >
      {sheet && state.showPhoto && sheet.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={sheet.photoUrl} alt="Your photo, flattened onto this page" draggable={false} className="absolute inset-0 h-full w-full" />
      )}
      {sheet && (
        <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full select-none">
          {shapes.map(({ m, d }) => {
            const off = sheet.off.has(m.id);
            const color = m.red ? PENCIL_RED : PENCIL_INK;
            return (
              <g
                key={m.id}
                data-pencil={m.id}
                style={{ cursor: "pointer" }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.dataset.was = off ? "off" : "on";
                }}
                onClick={(e) => setOff(m.id, e.currentTarget.dataset.was !== "off")}
              >
                <title>{off ? "Left out. Click to bring it back." : "Click to leave this out."}</title>
                <path d={d} fill="transparent" stroke="transparent" strokeWidth={10} />
                <path
                  d={d}
                  fill={off ? "#78716c" : color}
                  fillOpacity={off ? 0.1 : state.showPhoto ? 0.35 : 0.95}
                  stroke={off ? "#78716c" : color}
                  strokeOpacity={off ? 0.7 : state.showPhoto ? 0.9 : 0}
                  strokeWidth={0.6}
                  strokeDasharray={off ? "2 1.5" : undefined}
                  strokeLinejoin="round"
                />
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af6a]/70";
const QUIET = `inline-flex h-8 sm:h-7 items-center gap-1.5 rounded-md border border-stone-700 px-2.5 hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer disabled:opacity-40 disabled:cursor-default ${FOCUS}`;

export function PencilBar({
  state,
  layers,
  defaultTitle,
  cannotSave,
  note,
  saving,
  onSave,
  onAddPhotos,
}: {
  state: PencilPhotoState;
  /** The reader's own layers for this part; `pencilPages`: pages that already hold lifted pencil */
  layers: { id: number; title: string; pencilPages: number[] }[];
  defaultTitle: string;
  /** Why this can't be stored on a layer (signed out, unknown edition), if it can't */
  cannotSave: string | null;
  /** Something else saving will do */
  note: string | null;
  saving: boolean;
  onSave: (target: number | "new" | "scratch", title: string) => void;
  onAddPhotos: () => void;
}) {
  const [target, setTarget] = useState<number | "new">("new");
  const [title, setTitle] = useState(defaultTitle);
  const { sheet, busy, pages, currentPage, kept } = state;
  const chosen = layers.find((l) => l.id === target);
  const replaced = chosen ? pages.filter((p) => chosen.pencilPages.includes(p)) : [];
  const here = sheet ? sheet.marks.length - sheet.off.size : 0;

  return (
    <div
      role="toolbar"
      aria-label="Pencil from a photo"
      className="max-w-full rounded-xl bg-[#1c1915]/95 border border-stone-700 px-2.5 py-2 text-xs text-stone-300 shadow-xl"
    >
      <div className="flex flex-wrap items-center gap-1.5">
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
                  {pages.length > 1 && pages.length > 4 ? p : `Page ${p}`}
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
              <button
                type="button"
                disabled={kept === 0}
                onClick={() => onSave("scratch", title)}
                className={`h-8 sm:h-7 rounded-md bg-[#d4af6a] px-3 font-semibold text-[#161411] hover:bg-[#e3c27d] disabled:opacity-40 cursor-pointer disabled:cursor-default ${FOCUS}`}
              >
                Keep for now
              </button>
            ) : (
              <>
                {layers.length > 0 && (
                  <select
                    aria-label="Save to"
                    value={String(target)}
                    onChange={(e) => setTarget(e.target.value === "new" ? "new" : Number(e.target.value))}
                    className={`h-8 sm:h-7 max-w-44 rounded-md border border-stone-700 bg-stone-900 px-1.5 text-stone-200 cursor-pointer ${FOCUS}`}
                  >
                    <option value="new">New layer</option>
                    {layers.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                )}
                {target === "new" && (
                  <input
                    aria-label="Layer name"
                    value={title}
                    maxLength={140}
                    onChange={(e) => setTitle(e.target.value)}
                    className={`h-8 sm:h-7 w-52 min-w-0 rounded-md border border-stone-700 bg-stone-900 px-2 text-stone-100 ${FOCUS}`}
                  />
                )}
                <button
                  type="button"
                  disabled={saving || kept === 0 || (target === "new" && !title.trim())}
                  onClick={() => onSave(target, title.trim())}
                  className={`inline-flex items-center gap-1.5 h-8 sm:h-7 rounded-md bg-[#d4af6a] px-3 font-semibold text-[#161411] hover:bg-[#e3c27d] disabled:opacity-40 cursor-pointer disabled:cursor-default ${FOCUS}`}
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden />}
                  Save
                </button>
              </>
            )}
            <button
              type="button"
              onClick={state.close}
              title="Discard the photo and its pencil"
              aria-label="Discard"
              className={`inline-flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer ${FOCUS}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
      {!busy && (
        <p className="px-0.5 pt-1 text-[11px] leading-snug text-stone-400">
          {!sheet
            ? "No photo of this page. Choose a page above to check its pencil."
            : here === 0 && sheet.marks.length === 0
              ? "No handwriting found on this page."
              : "Tap anything that isn't pencil to leave it out; tap again to bring it back."}
          {cannotSave || note ? ` ${cannotSave ?? note}` : ""}
          {replaced.length > 0
            ? ` Saving replaces the earlier pencil on page${replaced.length > 1 ? "s" : ""} ${replaced.join(", ")}.`
            : ""}
        </p>
      )}
    </div>
  );
}

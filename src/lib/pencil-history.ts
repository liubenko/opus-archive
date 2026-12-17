/**
 * The history of a pencilled page. Every mark lifted from a photo remembers the photo it first
 * appeared in (`takenOn`) and, once rubbed out, the photo it was gone from (`erasedOn`), so any
 * earlier state of the page can be shown again and no second copy of it is stored.
 *
 *  - `reviewPhoto` compares a new photo with what is stored: what is new, what is gone.
 *  - `composePage` turns that, plus the reader's corrections, into the page to store.
 *  - `marksAt` / `historyOf` read it back.
 *
 * A recognised bowing or slur can stand on the page as a printed sign; its handwriting stays with
 * it (`written`) so it can be compared with the next photo and turned back.
 */

import { boxOf, NO_TRACE, outlineOf, PAGE_WIDTH, TRACE_SCALE, type PencilTrace } from "./pencil-photo";
import { maskBitmap, readSign, type BowSign } from "./pencil-signs";
import type { OverlayMark, PrintedSign, WrittenInk } from "./score-backbone";

export const PENCIL_INK = "#b45f06";
export const PENCIL_RED = "#c81e1e";

/** Photos this close together show the same state of the page */
const SAME_SITTING = 30 * 60 * 1000;

/** On the page now, as opposed to kept for its history */
export const isCurrent = (m: OverlayMark) => !m.erasedOn && !m.leftOut;

const fromPhoto = (m: OverlayMark) => Boolean(m.takenOn);

export const stampTime = (stamp: string) =>
  new Date(/^\d{4}-\d{2}-\d{2}$/.test(stamp) ? `${stamp}T12:00:00` : stamp).getTime();

const sameSitting = (a: string | undefined, b: string | undefined) =>
  Boolean(a && b && Math.abs(stampTime(a) - stampTime(b)) <= SAME_SITTING);

// ---- Handwriting and its printed sign ----

/** The handwriting of a mark, whichever way it is shown */
export function inkOf(m: OverlayMark): WrittenInk | null {
  if (m.written) return m.written;
  if (m.type !== "pencil" || !m.mask || m.x2 === undefined || m.y2 === undefined) return null;
  return { x: m.x, y: m.y, x2: m.x2, y2: m.y2, mask: m.mask, color: m.color };
}

/** The same mark as a printed sign (`as`: another sign than the one it was read as) */
export function toPrinted(m: OverlayMark, as: PrintedSign | undefined = m.printed): OverlayMark {
  const ink = inkOf(m);
  if (!ink || !as) return m;
  const { mask: _mask, printed: _printed, wasPrinted: _was, x2: _x2, y2: _y2, curveHeight: _c, ...rest } = m;
  return { ...rest, ...as, color: ink.color, written: ink };
}

/** The same mark as it was written. The sign it stood for is remembered, the way the reader left it. */
export function toPencil(m: OverlayMark): OverlayMark {
  if (!m.written || !isBowSign(m.type)) return m;
  const { written, type, curveHeight, curveShift, anchorY, anchorY2, anchorOffset, scale, ...rest } = m;
  const printed: PrintedSign = { type, x: m.x, y: m.y };
  if (scale !== undefined) printed.scale = scale;
  if (type === "slur") Object.assign(printed, { x2: m.x2, y2: m.y2, curveHeight, curveShift, anchorY, anchorY2, anchorOffset });
  return { ...rest, ...written, type: "pencil", printed };
}

/** Pencil that was moved by this much takes the sign it was read as along */
export function moveSign({ printed }: OverlayMark, dx: number, dy: number): Pick<OverlayMark, "printed"> {
  if (!printed) return {};
  const by = (v: number | undefined, d: number) => (v === undefined ? undefined : v + d);
  const { x, y, x2, y2, anchorY, anchorY2 } = printed;
  return {
    printed: { ...printed, x: x + dx, y: y + dy, x2: by(x2, dx), y2: by(y2, dy), anchorY: by(anchorY, dy), anchorY2: by(anchorY2, dy) },
  };
}

const isBowSign = (t: string): t is BowSign => t === "down_bow" || t === "up_bow" || t === "slur";

/** What a mark is read as at the moment: its printed sign, or the one its pencil was recognised as */
export const signOf = (m: OverlayMark): BowSign | null => (isBowSign(m.type) && m.written ? m.type : (m.printed?.type ?? null));

/** The geometry of a sign the reader names: as it was read if that fits, else measured off the handwriting */
export function signAs(m: OverlayMark, type: BowSign, aspect: number): PrintedSign | undefined {
  if (m.printed?.type === type) return m.printed;
  const ink = inkOf(m);
  if (!ink) return undefined;
  if (type !== "slur") return { type, x: (ink.x + ink.x2) / 2, y: (ink.y + ink.y2) / 2 };
  const b = bitmapOf(ink, aspect);
  const level = (from: number, to: number) => {
    let sum = 0;
    let n = 0;
    for (let y = 0; y < b.h; y++)
      for (let x = Math.floor(from * b.w); x < Math.ceil(to * b.w); x++)
        if (b.bit[y * b.w + x]) {
          sum += y;
          n++;
        }
    return ink.y + ((n ? sum / n : b.h / 2) / b.h) * (ink.y2 - ink.y);
  };
  const y = level(0, 0.1);
  const y2 = level(0.9, 1);
  const bend = 2 * (level(0.4, 0.6) - (y + y2) / 2);
  return { type, x: ink.x, y, x2: ink.x2, y2, curveHeight: Math.abs(bend) < 0.002 ? -0.01 : bend };
}

// ---- Comparing ----

interface Raster {
  x0: number;
  y0: number;
  w: number;
  h: number;
  bit: Uint8Array;
}

/** Handwriting as page pixels, at PAGE_WIDTH */
function bitmapOf(ink: WrittenInk, aspect: number): Raster {
  const x0 = Math.round(ink.x * PAGE_WIDTH);
  const y0 = Math.round(ink.y * PAGE_WIDTH * aspect);
  const w = Math.max(1, Math.round(ink.x2 * PAGE_WIDTH) - x0);
  const h = Math.max(1, Math.round(ink.y2 * PAGE_WIDTH * aspect) - y0);
  return { x0, y0, w, h, bit: maskBitmap(ink.mask, w, h) };
}

/** Two photos never line up perfectly: ink this near (page pixels) counts as the same */
const NEAR = 8;

function widen({ x0, y0, w, h, bit }: Raster): Raster {
  const W = w + 2 * NEAR;
  const H = h + 2 * NEAR;
  const rows = new Uint8Array(W * H);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (bit[y * w + x]) rows.fill(1, (y + NEAR) * W + x, (y + NEAR) * W + x + 2 * NEAR + 1);
  const out = new Uint8Array(W * H);
  for (let x = 0; x < W; x++)
    for (let y = NEAR; y < H - NEAR; y++)
      if (rows[y * W + x]) for (let Y = y - NEAR; Y <= y + NEAR; Y++) out[Y * W + x] = 1;
  return { x0: x0 - NEAR, y0: y0 - NEAR, w: W, h: H, bit: out };
}

/** Pixels of `a` (as page x, y pairs) with and without ink of `others` near them */
function split(a: Raster, others: Raster[]) {
  const close = others.filter((o) => o.x0 < a.x0 + a.w && a.x0 < o.x0 + o.w && o.y0 < a.y0 + a.h && a.y0 < o.y0 + o.h);
  const alone: [number, number][] = [];
  let total = 0;
  for (let y = 0; y < a.h; y++)
    for (let x = 0; x < a.w; x++) {
      if (!a.bit[y * a.w + x]) continue;
      total++;
      const X = x + a.x0;
      const Y = y + a.y0;
      if (!close.some((o) => X >= o.x0 && Y >= o.y0 && X < o.x0 + o.w && Y < o.y0 + o.h && o.bit[(Y - o.y0) * o.w + X - o.x0])) alone.push([X, Y]);
    }
  return { total, alone, covered: total ? 1 - alone.length / total : 1 };
}

/** Darkness (as the photo reader measures it) up to which it is an eraser's smudge. A stroke's core is 0.17 or more. */
const NOTHING = 0.11;

export type ReviewState = "first" | "added" | "same" | "erased";

export interface ReviewItem {
  id: string;
  state: ReviewState;
  mark: OverlayMark;
  /** Seen only in the new photo */
  fresh: boolean;
  /** The reader left the same thing out before */
  leftOut: boolean;
}

export interface PhotoReview {
  /** The stamp new marks get: the photo's own, or that of the version it corrects */
  stamp: string;
  /** Last photo of this page before the new one, if there is one */
  since: string | null;
  /** The new photo was taken before one that is already stored */
  older: boolean;
  items: ReviewItem[];
}

/**
 * Compares a photo with the stored page. All marks in the layer's page coordinates.
 * `toPhoto`: from those to the open PDF page, which the trace belongs to.
 */
export function reviewPhoto({
  fresh,
  saved,
  trace,
  aspect,
  taken,
  toPhoto = (x, y) => [x, y],
}: {
  fresh: OverlayMark[];
  saved: OverlayMark[];
  trace: PencilTrace;
  /** Page height / width */
  aspect: number;
  taken: string;
  toPhoto?: (x: number, y: number) => [number, number];
}): PhotoReview {
  const stored = saved.filter(fromPhoto);
  const times = stamps(stored);
  const last = times[times.length - 1];
  // Another photo from the same sitting corrects that version instead of starting a new one
  const retake = sameSitting(last, taken);
  const stamp = retake ? last : taken;
  const older = Boolean(last && !retake && stampTime(taken) < stampTime(last));
  const before = retake ? times.filter((t) => !sameSitting(t, last)) : times;
  const since = before[before.length - 1] ?? null;

  const shape = (m: OverlayMark) => {
    const ink = inkOf(m);
    return ink && bitmapOf(ink, aspect);
  };
  const seen = fresh.flatMap((mark) => {
    const r = shape(mark);
    return r ? [{ mark, r, wide: widen(r) }] : [];
  });
  const seenWide = seen.map((s) => s.wide);

  /** Is there clean paper where this ink was? */
  const gone = (alone: [number, number][], total: number) => {
    let clean = 0;
    let dark = 0;
    for (const [px, py] of alone) {
      const [u, v] = toPhoto(px / PAGE_WIDTH, py / PAGE_WIDTH / aspect);
      const x = Math.floor(u * trace.w);
      const y = Math.floor(v * trace.h);
      const t = x < 0 || y < 0 || x >= trace.w || y >= trace.h ? NO_TRACE : trace.data[y * trace.w + x];
      if (t === NO_TRACE) continue;
      if (t > NOTHING * TRACE_SCALE) dark++;
      else clean++;
    }
    return clean > 0.3 * total && clean > 2 * dark;
  };

  const items: ReviewItem[] = [];
  const kept: Raster[] = [];
  const out: Raster[] = [];
  const rubbed: Raster[] = [];
  for (const m of stored) {
    const r = shape(m);
    if (!r) continue;
    // Rubbed out in an earlier photo: history, whatever this one shows
    if (m.erasedOn && !(retake && sameSitting(m.erasedOn, stamp))) continue;
    const { alone, total, covered } = split(r, seenWide);
    if (m.leftOut) {
      out.push(widen(r));
      continue;
    }
    const erased = covered < 0.75 && gone(alone, total);
    // In a retake, something that looked erased a moment ago needs to be seen to be back
    const there = m.erasedOn ? covered >= 0.75 : !erased;
    const { erasedOn: _e, ...mark } = m;
    items.push({ id: m.id, state: there ? (since ? "same" : "first") : "erased", mark, fresh: false, leftOut: false });
    (there ? kept : rubbed).push(widen(r));
  }

  for (const { mark, r } of seen) {
    const { alone, total, covered } = split(r, kept);
    if (covered >= 0.75) continue;
    // What the eraser left of something
    if (!mark.printed && total < 300 && split(r, rubbed).covered >= 0.75) continue;
    const item = (m: OverlayMark, shapeOf: Raster): ReviewItem => ({
      id: m.id,
      state: since ? "added" : "first",
      mark: { ...m, takenOn: stamp },
      fresh: true,
      leftOut: out.length > 0 && split(shapeOf, out).covered >= 0.6,
    });
    if (covered < 0.25 || (mark.printed && mark.printed.type !== "slur")) {
      items.push(item(mark, r));
      continue;
    }
    // Partly there already: only what is left over is new
    for (const px of pieces(alone)) {
      if (px.length < 110) continue;
      const b = boxOf(px.map(([x, y]) => y * PAGE_WIDTH + x), PAGE_WIDTH);
      if (Math.max(b.w, b.h) < 16) continue;
      const mask = outlineOf(b);
      if (!mask) continue;
      const H = PAGE_WIDTH * aspect;
      const at = readSign(b.bit, b.w, b.h);
      const { printed: _p, ...plain } = mark;
      items.push(
        item(
          {
            ...plain,
            id: `${mark.id}+${b.x0}-${b.y0}`,
            x: b.x0 / PAGE_WIDTH,
            y: b.y0 / H,
            x2: (b.x0 + b.w) / PAGE_WIDTH,
            y2: (b.y0 + b.h) / H,
            mask,
            ...(at
              ? {
                  printed: {
                    type: at.type,
                    x: (b.x0 + at.x) / PAGE_WIDTH,
                    y: (b.y0 + at.y) / H,
                    ...(at.type === "slur"
                      ? { x2: (b.x0 + (at.x2 ?? 0)) / PAGE_WIDTH, y2: (b.y0 + (at.y2 ?? 0)) / H, curveHeight: (at.bulge ?? 0) / H }
                      : {}),
                  },
                }
              : {}),
          },
          b
        )
      );
    }
  }
  return { stamp, since, older, items };
}

/** Groups of pixels lying within a few pixels of each other */
function pieces(px: [number, number][]): [number, number][][] {
  const left = new Map(px.map((p) => [p[1] * PAGE_WIDTH + p[0], p]));
  const out: [number, number][][] = [];
  for (const [key, p] of left) {
    left.delete(key);
    const q = [p];
    for (let k = 0; k < q.length; k++)
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const n = (q[k][1] + dy) * PAGE_WIDTH + q[k][0] + dx;
          const hit = left.get(n);
          if (hit) {
            left.delete(n);
            q.push(hit);
          }
        }
    out.push(q);
  }
  return out;
}

/** What the reader changed while checking a photo */
export interface ReviewChoices {
  /** Items switched to the other state: new ones left out, stored ones gone, erased ones still there */
  flipped: ReadonlySet<string>;
  /** Signs the reader corrected; null = leave it as pencil */
  signs: ReadonlyMap<string, BowSign | null>;
  /** Show recognised signs as printed ones */
  print: boolean;
}

/** Whether an item ends up on the page */
export const stays = (i: ReviewItem, c: ReviewChoices) => (i.state !== "erased" && !i.leftOut) !== c.flipped.has(i.id);

/** An item as it would be stored and drawn */
export function shown(i: ReviewItem, c: ReviewChoices, aspect: number): OverlayMark {
  const said = c.signs.get(i.id);
  if (said === null) return withoutSign(toPencil(i.mark));
  // Corrected, or recognised and not printed yet: what is printed already stays as the reader left it
  const pencil = said || !i.mark.written ? toPencil(i.mark) : null;
  if (!pencil) return i.mark;
  const as = said ? signAs(pencil, said, aspect) : pencil.printed;
  if (!as) return pencil;
  return c.print || i.mark.written ? toPrinted({ ...pencil, printed: as }) : { ...pencil, printed: as };
}

/** A mark as the sign the reader names; null = plain pencil, also when the rest of its layer is printed */
export function asSign(m: OverlayMark, sign: BowSign | null, aspect: number): OverlayMark {
  if (!inkOf(m)) return m;
  const pencil = toPencil(m);
  return sign ? toPrinted(pencil, signAs(pencil, sign, aspect)) : withoutSign(pencil);
}

/** The recognised signs of a layer, and how they are shown */
export interface LayerSigns {
  /** "24 down-bows and 18 slurs" */
  found: string;
  as: "pencil" | "printed" | "mixed";
}
export function signsIn(marks: OverlayMark[]): LayerSigns | null {
  const own = marks.filter((m) => isCurrent(m) && inkOf(m) && signOf(m));
  if (own.length === 0) return null;
  const printed = own.filter((m) => m.written).length;
  return { found: countSigns(own.map(signOf)), as: printed === 0 ? "pencil" : printed === own.length ? "printed" : "mixed" };
}

/** Plain pencil that is no longer offered as a sign */
export const withoutSign = ({ printed: _p, ...m }: OverlayMark): OverlayMark => m;

/** Rubbed out on paper: kept for the history, unless it only ever existed in this same version */
function erase(m: OverlayMark, stamp: string): OverlayMark[] {
  if (sameSitting(m.takenOn, stamp)) return [];
  return [{ ...toPencil(m), erasedOn: stamp, ...(m.written ? { wasPrinted: true } : {}) }];
}

/** The page to store: everything that isn't from a photo, the history so far, and what this photo says */
export function composePage(saved: OverlayMark[], review: PhotoReview, choices: ReviewChoices, aspect: number): OverlayMark[] {
  const items = new Map(review.items.filter((i) => !i.fresh).map((i) => [i.id, i]));
  const out: OverlayMark[] = [];
  for (const m of saved) {
    const i = fromPhoto(m) ? items.get(m.id) : undefined;
    if (!i) out.push(m);
    else if (stays(i, choices)) out.push(shown(i, choices, aspect));
    else out.push(...erase(m.erasedOn ? i.mark : shown(i, choices, aspect), review.stamp));
  }
  const known = out.filter((m) => m.leftOut);
  for (const i of review.items) {
    if (!i.fresh) continue;
    if (stays(i, choices)) out.push(shown(i, choices, aspect));
    // Already on the list of things to leave out
    else if (!i.leftOut) out.push({ ...toPencil(i.mark), leftOut: true });
  }
  // Something brought back is no longer left out
  const back = review.items.filter((i) => i.fresh && i.leftOut && stays(i, choices));
  if (back.length === 0 || known.length === 0) return out;
  const wide = back.flatMap((i) => {
    const ink = inkOf(i.mark);
    return ink ? [widen(bitmapOf(ink, aspect))] : [];
  });
  return out.filter((m) => {
    const ink = m.leftOut && inkOf(m);
    return !ink || split(bitmapOf(ink, aspect), wide).covered < 0.6;
  });
}

/**
 * After an edit in the viewer: a mark from a photo that the reader deleted is remembered as left
 * out, so the next photo of the page doesn't bring it back as something new.
 */
export function rememberDeleted(before: OverlayMark[], after: OverlayMark[]): OverlayMark[] {
  const ids = new Set(after.map((m) => m.id));
  const lost = before.filter((m) => fromPhoto(m) && !ids.has(m.id));
  if (lost.length === 0) return after;
  return [...after, ...lost.map((m) => (isCurrent(m) ? { ...toPencil(m), leftOut: true } : m))];
}

// ---- Reading the history back ----

/** Every photo of one page, oldest first; photos of one sitting count once */
function stamps(marks: OverlayMark[]): string[] {
  const all = marks.flatMap((m) => [m.takenOn, m.erasedOn]).filter((s): s is string => Boolean(s));
  const sorted = [...new Set(all)].sort((a, b) => stampTime(a) - stampTime(b));
  return sorted.filter((s, i) => i === 0 || !sameSitting(sorted[i - 1], s));
}

export interface PhotoVersion {
  stamp: string;
  /** Last moment that still belongs to this version */
  until: number;
  added: number;
  erased: number;
  /** Pages photographed for the first time */
  firstPages: number[];
  /** Pages where something was added or erased */
  changedPages: number[];
}

/** The photo sessions of a layer, newest first */
export function historyOf(pages: Record<number, { marks: OverlayMark[] }>): PhotoVersion[] {
  const all = Object.values(pages).flatMap((p) => p.marks.filter(fromPhoto));
  const times = [...new Set(all.flatMap((m) => [m.takenOn, m.erasedOn]).filter((s): s is string => Boolean(s)))].sort(
    (a, b) => stampTime(a) - stampTime(b)
  );
  const out: PhotoVersion[] = [];
  for (const s of times) {
    const v = out[out.length - 1];
    if (v && stampTime(s) - v.until <= SAME_SITTING) v.until = stampTime(s);
    else out.push({ stamp: s, until: stampTime(s), added: 0, erased: 0, firstPages: [], changedPages: [] });
  }
  for (const [n, p] of Object.entries(pages)) {
    const own = p.marks.filter(fromPhoto);
    if (own.length === 0) continue;
    const start = Math.min(...own.map((m) => stampTime(m.takenOn as string)));
    for (const v of out) {
      const within = (s?: string) => Boolean(s && stampTime(s) >= stampTime(v.stamp) && stampTime(s) <= v.until);
      const first = start >= stampTime(v.stamp) && start <= v.until;
      if (first) v.firstPages.push(Number(n));
      const added = first ? 0 : own.filter((m) => !m.leftOut && within(m.takenOn)).length;
      const erased = own.filter((m) => within(m.erasedOn)).length;
      v.added += added;
      v.erased += erased;
      if (added + erased > 0) v.changedPages.push(Number(n));
    }
  }
  return out.reverse();
}

export type Look = "added" | "erased" | null;

/**
 * A page's marks as they were after one photo session, with what that session changed.
 * Without a version: the page as it is now. `pencil`: show the handwriting, not the printed signs.
 */
export function marksAt(marks: OverlayMark[], version: PhotoVersion | null, pencil = false): { mark: OverlayMark; look: Look }[] {
  const own = marks.filter(fromPhoto);
  const start = own.length ? Math.min(...own.map((m) => stampTime(m.takenOn as string))) : 0;
  const out: { mark: OverlayMark; look: Look }[] = [];
  for (const m of marks) {
    if (m.leftOut) continue;
    let look: Look = null;
    if (version && m.takenOn) {
      const from = stampTime(version.stamp);
      const on = stampTime(m.takenOn);
      const off = m.erasedOn ? stampTime(m.erasedOn) : Infinity;
      if (on > version.until || off < from) continue;
      if (off <= version.until) look = "erased";
      else if (on >= from && start < from) look = "added";
    } else if (m.erasedOn) continue;
    out.push({ mark: pencil ? toPencil(m) : m.erasedOn && m.wasPrinted ? toPrinted(m) : m, look });
  }
  return out;
}

/** "24 down-bows, 31 up-bows and 18 slurs"; empty when there are none */
export function countSigns(types: Iterable<BowSign | null>): string {
  const n = { down_bow: 0, up_bow: 0, slur: 0 };
  for (const t of types) if (t) n[t]++;
  const parts = [
    n.down_bow && `${n.down_bow} down-bow${n.down_bow === 1 ? "" : "s"}`,
    n.up_bow && `${n.up_bow} up-bow${n.up_bow === 1 ? "" : "s"}`,
    n.slur && `${n.slur} slur${n.slur === 1 ? "" : "s"}`,
  ].filter(Boolean) as string[];
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : (parts[0] ?? "");
}

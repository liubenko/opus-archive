/**
 * Pencil from a photo: lays a photo of a marked paper part over the clean PDF page it was printed
 * from and keeps only what the PDF doesn't have, i.e. the handwriting.
 *
 *  1. `preparePhoto` evens out the light and reads which way the staves run.
 *  2. `locatePage` matches corners between photo and page, so the page is found (and told apart
 *     from the other pages) without anyone placing points.
 *  3. `extractPencil` follows the bend of the paper to a fraction of a pixel, predicts how the
 *     clean print looks in this photo, takes it away, and outlines what is left.
 *
 * Pure arrays, no DOM: runs in `pencil-photo.worker.ts`. Photos never leave the device.
 */

import { readSign, type SignRead } from "./pencil-signs";
import type { PrintedSign } from "./score-backbone";

export interface GrayImage {
  a: Float32Array;
  w: number;
  h: number;
}

export interface PencilMark {
  id: string;
  /** Box in 0..1 of the PDF page */
  x: number;
  y: number;
  x2: number;
  y2: number;
  /** Outline as SVG path data, in thousandths of the box */
  mask: string;
  /** Written with a coloured pencil */
  red: boolean;
  /** The bowing or slur it was read as */
  sign: PrintedSign | null;
}

/** One value per 2 x 2 page pixels: darkness the print doesn't explain, times TRACE_SCALE; NO_TRACE = can't tell */
export interface PencilTrace {
  data: Uint8Array<ArrayBuffer>;
  w: number;
  h: number;
}
export const TRACE_SCALE = 400;
export const NO_TRACE = 255;

export interface PencilPage {
  marks: PencilMark[];
  /** How dark this photo is beyond the print, to tell whether an earlier mark is still there */
  trace: PencilTrace;
  /** The photo, flattened onto the PDF page */
  flat: { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number };
  /** Typical remaining misalignment, in pixels of an 1800 px wide page */
  error: number;
}

/** Everything below works on a page this many pixels wide. */
export const PAGE_WIDTH = 1800;
/** Photos are scaled so their long side is at most this. */
export const PHOTO_MAX = 2000;
/** Corner matches that settle which page a photo shows. Wrong pages reach about 15. */
export const SURE_MATCH = 40;

type Homography = number[];

// ---------------------------------------------------------------- image basics

function box(a: Float32Array, w: number, h: number, r: number): Float32Array {
  const t = new Float32Array(a.length);
  const o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) {
    let s = 0;
    let n = 0;
    const row = y * w;
    for (let x = 0; x <= Math.min(r, w - 1); x++) {
      s += a[row + x];
      n++;
    }
    for (let x = 0; x < w; x++) {
      t[row + x] = s / n;
      if (x + r + 1 < w) {
        s += a[row + x + r + 1];
        n++;
      }
      if (x - r >= 0) {
        s -= a[row + x - r];
        n--;
      }
    }
  }
  // Columns, a row at a time: far kinder to the cache than column by column
  const s = new Float64Array(w);
  let n = 0;
  for (let y = 0; y <= Math.min(r, h - 1); y++) {
    for (let x = 0; x < w; x++) s[x] += t[y * w + x];
    n++;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) o[y * w + x] = s[x] / n;
    if (y + r + 1 < h) {
      for (let x = 0; x < w; x++) s[x] += t[(y + r + 1) * w + x];
      n++;
    }
    if (y - r >= 0) {
      for (let x = 0; x < w; x++) s[x] -= t[(y - r) * w + x];
      n--;
    }
  }
  return o;
}

const blur = (a: Float32Array, w: number, h: number, r: number) => box(box(a, w, h, r), w, h, r);

/** Local maximum (dir 1) or minimum (dir -1) in a square, by the van Herk running method. */
function extreme(a: Float32Array, w: number, h: number, r: number, dir: 1 | -1): Float32Array {
  const k = 2 * r + 1;
  const pass = (src: Float32Array, n: number, lines: number, step: number, lineStep: number) => {
    const out = new Float32Array(src.length);
    const m = n + 2 * r;
    const f = new Float32Array(m);
    const g = new Float32Array(m);
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      const at = (i: number) => (i < r || i >= n + r ? -Infinity : dir * src[base + (i - r) * step]);
      for (let i = 0; i < m; i++) f[i] = i % k === 0 ? at(i) : Math.max(f[i - 1], at(i));
      for (let i = m - 1; i >= 0; i--) g[i] = i === m - 1 || (i + 1) % k === 0 ? at(i) : Math.max(g[i + 1], at(i));
      for (let i = 0; i < n; i++) out[base + i * step] = dir * Math.max(g[i], f[i + 2 * r]);
    }
    return out;
  };
  return pass(pass(a, w, h, 1, w), h, w, w, 1);
}

/** Brightness of the bare paper around each pixel. */
function paperOf(a: Float32Array, w: number, h: number): Float32Array {
  const r = 14;
  return blur(extreme(extreme(box(a, w, h, 1), w, h, r, 1), w, h, r, -1), w, h, 8);
}

const sample = (a: Float32Array, w: number, h: number, x: number, y: number): number => {
  if (!(x >= 0 && y >= 0 && x < w - 1 && y < h - 1)) return 0;
  const i = x | 0;
  const j = y | 0;
  const f = x - i;
  const g = y - j;
  const k = j * w + i;
  return (a[k] * (1 - f) + a[k + 1] * f) * (1 - g) + (a[k + w] * (1 - f) + a[k + w + 1] * f) * g;
};

/** Ink darkness 0..1 of a clean page, allowing for a yellowed or grey scan. */
export function pageInk(rgba: Uint8ClampedArray, w: number, h: number): GrayImage {
  const a = new Float32Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < a.length; i++) {
    const v = rgba[4 * i] * 0.299 + rgba[4 * i + 1] * 0.587 + rgba[4 * i + 2] * 0.114;
    a[i] = v;
    hist[Math.round(v)]++;
  }
  let paper = 255;
  for (let v = 254; v > 110; v--) if (hist[v] > hist[paper]) paper = v;
  const top = paper >= 250 ? 255 : paper - 6;
  for (let i = 0; i < a.length; i++) a[i] = Math.max(0, Math.min(1, 1 - a[i] / top));
  return { a, w, h };
}

// ---------------------------------------------------------------- homography

function solveHomography(p: number[][], q: number[][], weight?: number[]): Homography | null {
  const A = Array.from({ length: 8 }, () => new Float64Array(9));
  const add = (r: number[], b: number, w: number) => {
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) A[i][j] += w * r[i] * r[j];
      A[i][8] += w * r[i] * b;
    }
  };
  for (let i = 0; i < p.length; i++) {
    const x = p[i][0] / 1000;
    const y = p[i][1] / 1000;
    const u = q[i][0] / 1000;
    const v = q[i][1] / 1000;
    const w = weight ? weight[i] : 1;
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u, w);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v, w);
  }
  for (let i = 0; i < 8; i++) {
    let m = i;
    for (let k = i + 1; k < 8; k++) if (Math.abs(A[k][i]) > Math.abs(A[m][i])) m = k;
    [A[i], A[m]] = [A[m], A[i]];
    if (Math.abs(A[i][i]) < 1e-12) return null;
    for (let k = 0; k < 8; k++) {
      if (k === i) continue;
      const f = A[k][i] / A[i][i];
      for (let j = i; j < 9; j++) A[k][j] -= f * A[i][j];
    }
  }
  return A.map((r, i) => r[8] / r[i]);
}

const project = (h: Homography, x: number, y: number): [number, number] => {
  const X = x / 1000;
  const Y = y / 1000;
  const d = h[6] * X + h[7] * Y + 1;
  return [((h[0] * X + h[1] * Y + h[2]) / d) * 1000, ((h[3] * X + h[4] * Y + h[5]) / d) * 1000];
};

// ---------------------------------------------------------------- finding the page

const N = 16;
const DIM = N * N;

interface Corner {
  x: number;
  y: number;
}

function corners(a: Float32Array, w: number, h: number, max: number): Corner[] {
  const margin = 12;
  const xx = new Float32Array(w * h);
  const yy = new Float32Array(w * h);
  const xy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = a[i + 1] - a[i - 1];
      const gy = a[i + w] - a[i - w];
      xx[i] = gx * gx;
      yy[i] = gy * gy;
      xy[i] = gx * gy;
    }
  const A = box(xx, w, h, 3);
  const B = box(yy, w, h, 3);
  const C = box(xy, w, h, 3);
  const r = new Float32Array(w * h);
  for (let i = 0; i < r.length; i++) r[i] = A[i] * B[i] - C[i] * C[i] - 0.04 * (A[i] + B[i]) ** 2;
  const peak = extreme(r, w, h, 5, 1);
  const found: [number, number, number][] = [];
  for (let y = margin; y < h - margin; y++)
    for (let x = margin; x < w - margin; x++) {
      const v = r[y * w + x];
      if (v >= 1e-7 && v >= peak[y * w + x]) found.push([x, y, v]);
    }
  found.sort((p, q) => q[2] - p[2]);
  // Spread them out: one dense chord must not use up the whole budget
  const cells = new Map<number, number>();
  const out: Corner[] = [];
  for (const [x, y] of found) {
    const cell = ((y / 80) | 0) * 1000 + ((x / 80) | 0);
    const n = cells.get(cell) ?? 0;
    if (n >= 12) continue;
    cells.set(cell, n + 1);
    out.push({ x, y });
    if (out.length >= max) break;
  }
  return out;
}

/** The surroundings of each corner, turned by `rot`, as unit vectors. */
function describe(a: Float32Array, w: number, h: number, pts: Corner[], rot: number): Float32Array {
  const D = new Float32Array(pts.length * DIM);
  const c = Math.cos(rot) * 5;
  const s = Math.sin(rot) * 5;
  pts.forEach((p, i) => {
    const o = i * DIM;
    let m = 0;
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const u = x - 7.5;
        const v = y - 7.5;
        const X = Math.round(p.x + c * u - s * v);
        const Y = Math.round(p.y + s * u + c * v);
        const t = X < 0 || Y < 0 || X >= w || Y >= h ? 0 : a[Y * w + X];
        D[o + y * N + x] = t;
        m += t;
      }
    m /= DIM;
    let q = 0;
    for (let k = 0; k < DIM; k++) {
      D[o + k] -= m;
      q += D[o + k] ** 2;
    }
    q = 1 / Math.sqrt(q || 1);
    for (let k = 0; k < DIM; k++) D[o + k] *= q;
  });
  return D;
}

interface Match {
  r: number[];
  p: number[];
}

function mutualMatches(A: Float32Array, na: number, B: Float32Array, nb: number): [number, number][] {
  const bestB = new Int32Array(na);
  const scoreA = new Float32Array(na).fill(-1);
  const bestA = new Int32Array(nb);
  const scoreB = new Float32Array(nb).fill(-1);
  for (let i = 0; i < na; i++) {
    const o = i * DIM;
    for (let j = 0; j < nb; j++) {
      const p = j * DIM;
      let s = 0;
      for (let k = 0; k < DIM; k += 4)
        s += A[o + k] * B[p + k] + A[o + k + 1] * B[p + k + 1] + A[o + k + 2] * B[p + k + 2] + A[o + k + 3] * B[p + k + 3];
      if (s > scoreA[i]) {
        scoreA[i] = s;
        bestB[i] = j;
      }
      if (s > scoreB[j]) {
        scoreB[j] = s;
        bestA[j] = i;
      }
    }
  }
  const out: [number, number][] = [];
  for (let i = 0; i < na; i++) if (nb > 0 && bestA[bestB[i]] === i && scoreA[i] > 0.55) out.push([i, bestB[i]]);
  return out;
}

/** The one placement most matches agree on. */
function agree(m: Match[], rot: number, tol: number): { n: number; H: Homography | null } {
  let seed = 7;
  const rnd = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 0x80000000;
  };
  let best: Match[] = [];
  for (let t = 0; t < 2500 && m.length >= 8; t++) {
    const a = m[(rnd() * m.length) | 0];
    const b = m[(rnd() * m.length) | 0];
    const dx = b.r[0] - a.r[0];
    const dy = b.r[1] - a.r[1];
    const q = dx * dx + dy * dy;
    if (q < 90000) continue;
    const ex = b.p[0] - a.p[0];
    const ey = b.p[1] - a.p[1];
    const c = (dx * ex + dy * ey) / q;
    const s = (dx * ey - dy * ex) / q;
    const k = Math.hypot(c, s);
    if (k < 0.2 || k > 1.6) continue;
    let off = Math.atan2(s, c) - rot;
    off = Math.atan2(Math.sin(off), Math.cos(off));
    if (Math.abs(off) > 0.4) continue;
    const fits: Match[] = [];
    for (const z of m) {
      const u = z.r[0] - a.r[0];
      const v = z.r[1] - a.r[1];
      const px = a.p[0] + c * u - s * v - z.p[0];
      const py = a.p[1] + s * u + c * v - z.p[1];
      if (px * px + py * py < tol * tol) fits.push(z);
    }
    if (fits.length > best.length) best = fits;
  }
  if (best.length < 8) return { n: best.length, H: null };
  let H = solveHomography(best.map((z) => z.r), best.map((z) => z.p));
  let n = best.length;
  for (const f of [1, 0.6, 0.35, 0.2, 0.2]) {
    if (!H) return { n: 0, H: null };
    const h = H;
    const fits = m.filter((z) => {
      const p = project(h, z.r[0], z.r[1]);
      return Math.hypot(p[0] - z.p[0], p[1] - z.p[1]) < tol * f;
    });
    n = fits.length;
    if (n < 8) return { n, H: null };
    H = solveHomography(fits.map((z) => z.r), fits.map((z) => z.p));
  }
  return { n, H };
}

export interface PreparedPhoto {
  rgba: Uint8ClampedArray;
  w: number;
  h: number;
  /** Ink darkness with the light evened out */
  ink: Float32Array;
  /** Smaller copy for finding the page, and its size relative to the photo */
  small: Float32Array;
  sw: number;
  sh: number;
  sk: number;
  points: Corner[];
  /** Direction the staves run, in radians (which end is up is still open) */
  angle: number;
  described: Map<number, Float32Array>;
}

function shrink(a: Float32Array, w: number, h: number, k: number): GrayImage {
  if (k >= 1) return { a, w, h };
  const W = Math.round(w * k);
  const H = Math.round(h * k);
  const soft = k < 0.75 ? box(a, w, h, Math.max(1, Math.round(0.35 / k))) : a;
  const o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) o[y * W + x] = sample(soft, w, h, (x + 0.5) / k - 0.5, (y + 0.5) / k - 0.5);
  return { a: o, w: W, h: H };
}

export function preparePhoto(rgba: Uint8ClampedArray, w: number, h: number): PreparedPhoto {
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = (rgba[4 * i] * 0.299 + rgba[4 * i + 1] * 0.587 + rgba[4 * i + 2] * 0.114) / 255;
  const paper = paperOf(g, w, h);
  const ink = g;
  for (let i = 0; i < g.length; i++) ink[i] = Math.max(0, Math.min(1, 1 - g[i] / Math.max(0.05, paper[i])));

  const sk = Math.min(1, 1280 / Math.max(w, h));
  const s = shrink(ink, w, h, sk);
  const small = blur(s.a, s.w, s.h, 1);

  // Staff lines are the longest straight edges on the page: most gradients point across them
  const hist = new Float64Array(180);
  for (let y = 1; y < s.h - 1; y++)
    for (let x = 1; x < s.w - 1; x++) {
      const i = y * s.w + x;
      const gx = small[i + 1] - small[i - 1];
      const gy = small[i + s.w] - small[i - s.w];
      const m = gx * gx + gy * gy;
      if (m > 0.01) hist[((((Math.atan2(gy, gx) * 180) / Math.PI + 360 + 0.5) | 0) % 180)] += m;
    }
  let top = 0;
  let angle = 0;
  for (let d = 0; d < 180; d++) {
    let v = 0;
    for (let k = -3; k <= 3; k++) v += hist[(d + k + 180) % 180] * (4 - Math.abs(k));
    if (v > top) {
      top = v;
      angle = d;
    }
  }
  let rot = ((angle - 90) * Math.PI) / 180;
  if (rot <= -Math.PI / 2) rot += Math.PI;
  return {
    rgba, w, h, ink, small, sw: s.w, sh: s.h, sk,
    points: corners(small, s.w, s.h, 1200), angle: rot, described: new Map(),
  };
}

export interface PageFeatures {
  /** Page width the features were taken at, relative to PAGE_WIDTH */
  k: number;
  points: Corner[];
  D: Float32Array;
}

/** Corners of a clean page at the sizes a page usually has in a photo. */
export function pageFeatures(ink: GrayImage): PageFeatures[] {
  return [0.42, 0.52, 0.34, 0.64].map((size) => {
    const s = shrink(ink.a, ink.w, ink.h, (size * PAGE_WIDTH) / ink.w);
    const a = blur(s.a, s.w, s.h, 1);
    const points = corners(a, s.w, s.h, 700);
    return { k: s.w / PAGE_WIDTH, points, D: describe(a, s.w, s.h, points, 0) };
  });
}

export interface PageFit {
  /** Corner matches that agree on one placement */
  n: number;
  /** Page (PAGE_WIDTH px wide) to photo pixels */
  H: Homography | null;
}

/** Tries a photo against one page. `sideways` also tries the photo turned a quarter. */
export function locatePage(photo: PreparedPhoto, page: PageFeatures[], sideways = false): PageFit {
  let best: PageFit = { n: 0, H: null };
  const turns = sideways ? [Math.PI / 2, -Math.PI / 2] : [0, Math.PI];
  for (const f of page)
    for (const turn of turns) {
      const rot = photo.angle + turn;
      const key = Math.round(rot * 1000);
      let D = photo.described.get(key);
      if (!D) {
        D = describe(photo.small, photo.sw, photo.sh, photo.points, rot);
        photo.described.set(key, D);
      }
      const pairs = mutualMatches(f.D, f.points.length, D, photo.points.length).map(([i, j]) => ({
        r: [f.points[i].x / f.k, f.points[i].y / f.k],
        p: [photo.points[j].x / photo.sk, photo.points[j].y / photo.sk],
      }));
      const fit = agree(pairs, rot, 40 / photo.sk);
      if (fit.H && fit.n > best.n) best = fit;
      if (best.n >= SURE_MATCH * 2) return best;
    }
  return best;
}

// ---------------------------------------------------------------- following the paper

const GRID = 40;

interface Bend {
  x: Float32Array;
  y: Float32Array;
  gw: number;
  gh: number;
}

/** Calls `put` with the photo position of every page pixel. */
function walk(W: number, H: number, Hm: Homography, bend: Bend | null, put: (i: number, x: number, y: number) => void) {
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let dx = 0;
      let dy = 0;
      if (bend) {
        const gx = Math.min(x / GRID, bend.gw - 1.001);
        const gy = Math.min(y / GRID, bend.gh - 1.001);
        dx = sample(bend.x, bend.gw, bend.gh, gx, gy);
        dy = sample(bend.y, bend.gw, bend.gh, gx, gy);
      }
      const X = (x + dx) / 1000;
      const Y = (y + dy) / 1000;
      const d = Hm[6] * X + Hm[7] * Y + 1;
      put(y * W + x, ((Hm[0] * X + Hm[1] * Y + Hm[2]) / d) * 1000, ((Hm[3] * X + Hm[4] * Y + Hm[5]) / d) * 1000);
    }
}

interface NodeShift {
  x: number;
  y: number;
  dx: number;
  dy: number;
  s: number;
}

/** How far the photo is off around each grid point, by comparing patches. */
function shifts(
  ref: Float32Array, im: Float32Array, W: number, H: number,
  half: number, R: number, step: number, st: number, min: number
): NodeShift[] {
  const out: NodeShift[] = [];
  const side = Math.floor((2 * half) / st) + 1;
  const T = new Float32Array(side * side);
  const span = 2 * R + 1;
  const memo = new Float32Array(span * span);
  for (let cy = GRID; cy < H; cy += GRID)
    for (let cx = GRID; cx < W; cx += GRID) {
      if (cx < half + R || cy < half + R || cx >= W - half - R || cy >= H - half - R) continue;
      let m = 0;
      let i = 0;
      for (let y = -half; y <= half; y += st)
        for (let x = -half; x <= half; x += st) {
          const v = ref[(cy + y) * W + cx + x];
          T[i++] = v;
          m += v;
        }
      const n = i;
      m /= n;
      let tt = 0;
      for (i = 0; i < n; i++) {
        T[i] -= m;
        tt += T[i] * T[i];
      }
      if (tt / n < 0.004) continue;
      memo.fill(NaN);
      const score = (dx: number, dy: number): number => {
        const key = (dy + R) * span + dx + R;
        if (!Number.isNaN(memo[key])) return memo[key];
        let s = 0;
        let ss = 0;
        let c = 0;
        let q = 0;
        for (let y = -half; y <= half; y += st) {
          let p = (cy + dy + y) * W + cx + dx - half;
          for (let x = -half; x <= half; x += st, p += st) {
            const v = im[p];
            s += v;
            ss += v * v;
            c += v * T[q++];
          }
        }
        const vr = ss - (s * s) / n;
        return (memo[key] = vr > 1e-6 ? c / Math.sqrt(vr * tt) : 0);
      };
      let best = -1;
      let bx = 0;
      let by = 0;
      const look = (dx: number, dy: number) => {
        const v = score(dx, dy);
        if (v > best) {
          best = v;
          bx = dx;
          by = dy;
        }
      };
      for (let dy = -R; dy <= R; dy += step) for (let dx = -R; dx <= R; dx += step) look(dx, dy);
      if (step > 1) {
        const ox = bx;
        const oy = by;
        for (let dy = -step; dy <= step; dy++)
          for (let dx = -step; dx <= step; dx++)
            if (Math.abs(ox + dx) <= R && Math.abs(oy + dy) <= R) look(ox + dx, oy + dy);
      }
      if (best < min || Math.abs(bx) >= R || Math.abs(by) >= R) continue;
      const l = score(bx - 1, by);
      const r = score(bx + 1, by);
      const u = score(bx, by - 1);
      const d = score(bx, by + 1);
      out.push({
        x: cx,
        y: cy,
        dx: bx + (l - r) / (2 * (l + r - 2 * best) || 1),
        dy: by + (u - d) / (2 * (u + d - 2 * best) || 1),
        s: best,
      });
    }
  return out;
}

const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : 0);

function follow(photo: PreparedPhoto, ref: Float32Array, W: number, H: number, start: Homography) {
  let Hm = start;
  const im = new Float32Array(W * H);
  const render = (bend: Bend | null) =>
    walk(W, H, Hm, bend, (i, x, y) => {
      im[i] = sample(photo.ink, photo.w, photo.h, x, y);
    });
  for (const [half, R, step, st] of [[90, 36, 4, 5], [70, 16, 2, 4], [60, 10, 2, 3]]) {
    render(null);
    const m = shifts(ref, im, W, H, half, R, step, st, 0.45);
    if (m.length < 20) return null;
    const from = m.map((k) => [k.x, k.y]);
    const to = m.map((k) => project(Hm, k.x + k.dx, k.y + k.dy));
    let w = m.map((k) => k.s);
    let next: Homography | null = Hm;
    for (let it = 0; it < 12; it++) {
      const fitted = solveHomography(from, to, w);
      if (!fitted) return null;
      next = fitted;
      w = m.map((k, i) => {
        const p = project(fitted, k.x, k.y);
        return k.s / (1 + (Math.hypot(p[0] - to[i][0], p[1] - to[i][1]) / 2) ** 2);
      });
    }
    Hm = next;
  }
  const gw = Math.ceil(W / GRID) + 1;
  const gh = Math.ceil(H / GRID) + 1;
  const bend: Bend = { x: new Float32Array(gw * gh), y: new Float32Array(gw * gh), gw, gh };
  let error = Infinity;
  for (const [half, R, step, st, sigma] of [[60, 14, 2, 3, 90], [44, 8, 2, 2, 55], [36, 5, 1, 2, 40], [36, 4, 1, 2, 36]]) {
    render(bend);
    const m = shifts(ref, im, W, H, half, R, step, st, 0.5);
    if (m.length < 20) return null;
    error = median(m.map((k) => Math.hypot(k.dx, k.dy)));
    for (let gy = 0; gy < gh; gy++)
      for (let gx = 0; gx < gw; gx++) {
        let a = 0;
        let b = 0;
        let w = 0;
        for (const k of m) {
          const d = ((k.x - gx * GRID) ** 2 + (k.y - gy * GRID) ** 2) / (2 * sigma * sigma);
          if (d > 30) continue;
          const e = Math.exp(-d) * k.s;
          a += e * k.dx;
          b += e * k.dy;
          w += e;
        }
        if (w <= 1e-9) continue;
        const g = w / (w + 0.02) / w;
        bend.x[gy * gw + gx] += g * a;
        bend.y[gy * gw + gx] += g * b;
      }
  }
  render(bend);
  return { Hm, bend, im, error };
}

// ---------------------------------------------------------------- what the PDF doesn't have

/** Outlines of a bitmap, holes included, as corner loops (holes run the other way round). */
function outlines(bit: (x: number, y: number) => boolean, x0: number, y0: number, x1: number, y1: number): [number, number][][] {
  // Every pixel side with ink on its right-hand side is one step of a loop
  const w = x1 - x0 + 2;
  const next = new Map<number, number[]>();
  const id = (x: number, y: number) => (y - y0) * w + (x - x0);
  const step = (ax: number, ay: number, bx: number, by: number) => {
    const k = id(ax, ay);
    const l = next.get(k);
    if (l) l.push(id(bx, by));
    else next.set(k, [id(bx, by)]);
  };
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (!bit(x, y)) continue;
      if (!bit(x, y - 1)) step(x, y, x + 1, y);
      if (!bit(x + 1, y)) step(x + 1, y, x + 1, y + 1);
      if (!bit(x, y + 1)) step(x + 1, y + 1, x, y + 1);
      if (!bit(x - 1, y)) step(x, y + 1, x, y);
    }
  const loops: [number, number][][] = [];
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop: [number, number][] = [];
      let at = start;
      do {
        loop.push([(at % w) + x0, Math.floor(at / w) + y0]);
        const l = next.get(at);
        if (!l?.length) break;
        at = l.pop() as number;
      } while (at !== start);
      if (loop.length >= 4) loops.push(loop);
    }
  }
  return loops;
}

/** Drops points that don't shape the line. */
function simplify(loop: [number, number][], tol: number): [number, number][] {
  const cut = (a: number, b: number, keep: Uint8Array) => {
    const stack = [[a, b]];
    while (stack.length) {
      const [i, j] = stack.pop() as number[];
      const [ax, ay] = loop[i];
      const [bx, by] = loop[j % loop.length];
      const len = Math.hypot(bx - ax, by - ay);
      let far = 0;
      let at = -1;
      for (let k = i + 1; k < j; k++) {
        const [x, y] = loop[k];
        const d = len > 0 ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len : Math.hypot(x - ax, y - ay);
        if (d > far) {
          far = d;
          at = k;
        }
      }
      if (far > tol) {
        keep[at] = 1;
        stack.push([i, at], [at, j]);
      }
    }
  };
  const mid = loop.length >> 1;
  const keep = new Uint8Array(loop.length);
  keep[0] = 1;
  keep[mid] = 1;
  cut(0, mid, keep);
  cut(mid, loop.length, keep);
  return loop.filter((_, i) => keep[i]);
}

/** Pixels that belong together: each within `reach` of another one of its group. */
function groups(on: Uint8Array, W: number, H: number, reach: number): number[][] {
  const seen = new Uint8Array(on.length);
  const out: number[][] = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue;
    const q = [i];
    seen[i] = 1;
    for (let k = 0; k < q.length; k++) {
      const x = q[k] % W;
      const y = (q[k] / W) | 0;
      for (let Y = Math.max(0, y - reach); Y <= Math.min(H - 1, y + reach); Y++)
        for (let X = Math.max(0, x - reach); X <= Math.min(W - 1, x + reach); X++) {
          const r = Y * W + X;
          if (on[r] && !seen[r]) {
            seen[r] = 1;
            q.push(r);
          }
        }
    }
    out.push(q);
  }
  return out;
}

interface Boxed {
  x0: number;
  y0: number;
  w: number;
  h: number;
  bit: Uint8Array;
}

/** Page pixels as a bitmap of just their own box. */
export function boxOf(px: ArrayLike<number>, W: number): Boxed {
  let x0 = W;
  let x1 = 0;
  let y0 = Infinity;
  let y1 = 0;
  for (let i = 0; i < px.length; i++) {
    const x = px[i] % W;
    const y = (px[i] / W) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const w = x1 + 1 - x0;
  const h = y1 + 1 - y0;
  const bit = new Uint8Array(w * h);
  for (let i = 0; i < px.length; i++) bit[(((px[i] / W) | 0) - y0) * w + (px[i] % W) - x0] = 1;
  return { x0, y0, w, h, bit };
}

/** A bitmap's outline as SVG path data, in thousandths of its box. */
export function outlineOf({ w, h, bit }: Boxed): string {
  return outlines((x, y) => x >= 0 && y >= 0 && x < w && y < h && bit[y * w + x] === 1, 0, 0, w - 1, h - 1)
    .map((l) => simplify(l, 0.9))
    .filter((l) => l.length >= 3)
    .map((l) => `M${l.map(([x, y]) => `${Math.round((x / w) * 1000)} ${Math.round((y / h) * 1000)}`).join("L")}Z`)
    .join("");
}

interface Piece {
  px: number[];
  sign: SignRead | null;
}

/**
 * Handwriting as signs: a bow sign that only touches its neighbour is taken apart from it, and a
 * slur that printed notes cut into pieces is put together again.
 */
function signPieces(found: number[][], W: number, H: number): Piece[] {
  const read = (px: number[], pieces = false) => {
    const b = boxOf(px, W);
    return readSign(b.bit, b.w, b.h, pieces);
  };
  const out: Piece[] = [];
  for (const px of found) {
    const sign = read(px);
    if (sign || px.length < 200) {
      out.push({ px, sign });
      continue;
    }
    const b = boxOf(px, W);
    const parts = groups(b.bit, b.w, b.h, 1).map((g) => {
      const at = g.map((p) => ((p / b.w) | 0) * W + (p % b.w) + b.y0 * W + b.x0);
      return { px: at, sign: at.length >= 60 ? read(at) : null };
    });
    if (parts.length < 2 || !parts.some((p) => p.sign)) {
      out.push({ px, sign: null });
      continue;
    }
    const rest = parts.filter((p) => !p.sign).flatMap((p) => p.px);
    out.push(...parts.filter((p) => p.sign));
    if (rest.length >= 60) out.push({ px: rest, sign: null });
  }

  // Thin pieces that may be parts of one slur
  const thin = out
    .filter((p) => !p.sign || p.sign.type === "slur")
    .map((piece) => ({ piece, b: boxOf(piece.px, W) }))
    .filter(({ piece, b }) => Math.max(b.w, b.h) >= 14 && piece.px.length / Math.hypot(b.w, b.h) < 9);
  const tried = new Map<Piece, Map<Piece, SignRead | null>>();
  const together = (a: Piece, b: Piece) => {
    const known = tried.get(a) ?? new Map<Piece, SignRead | null>();
    tried.set(a, known);
    if (!known.has(b)) known.set(b, read([...a.px, ...b.px], true));
    return known.get(b) ?? null;
  };
  for (;;) {
    let best: { i: number; j: number; sign: SignRead } | null = null;
    for (let i = 0; i < thin.length; i++)
      for (let j = 0; j < thin.length; j++) {
        const a = thin[i].b;
        const c = thin[j].b;
        if (i === j || a.x0 > c.x0) continue;
        const gap = c.x0 - (a.x0 + a.w);
        if (gap < -14 || gap > Math.min(90, 12 + 0.6 * Math.max(a.w, c.w))) continue;
        if (Math.max(a.y0, c.y0) - Math.min(a.y0 + a.h, c.y0 + c.h) > 26) continue;
        const sign = together(thin[i].piece, thin[j].piece);
        if (sign?.type === "slur" && (!best || sign.doubt < best.sign.doubt)) best = { i, j, sign };
      }
    if (!best) break;
    const { i, j, sign } = best;
    const px = [...thin[i].piece.px, ...thin[j].piece.px];
    const gone = [thin[i].piece, thin[j].piece];
    const piece = { px, sign };
    for (const g of gone) out.splice(out.indexOf(g), 1);
    out.push(piece);
    const left = thin.filter((_, k) => k !== i && k !== j);
    thin.length = 0;
    thin.push(...left, { piece, b: boxOf(px, W) });
  }
  return out;
}

const PENCIL_HI = 0.17;
const PENCIL_LO = 0.085;
/** Pieces this close together (page pixels) are parts of one sign */
const SAME_SIGN = 4;

export function extractPencil(photo: PreparedPhoto, page: GrayImage, start: Homography): PencilPage | null {
  const { a: ink, w: W, h: H } = page;
  const size = W * H;
  const found = follow(photo, blur(ink, W, H, 2), W, H, start);
  if (!found) return null;
  const { Hm, bend, im, error } = found;

  const flat = new Uint8ClampedArray(size * 4);
  const tint = new Float32Array(size);
  {
    const { rgba, w, h } = photo;
    walk(W, H, Hm, bend, (i, x, y) => {
      const inside = x >= 0 && y >= 0 && x < w - 1 && y < h - 1;
      flat[4 * i + 3] = 255;
      if (!inside) {
        flat[4 * i] = flat[4 * i + 1] = flat[4 * i + 2] = 255;
        return;
      }
      const X = x | 0;
      const Y = y | 0;
      const f = x - X;
      const g = y - Y;
      const p = 4 * (Y * w + X);
      const q = p + 4 * w;
      for (let c = 0; c < 3; c++)
        flat[4 * i + c] =
          (rgba[p + c] * (1 - f) + rgba[p + 4 + c] * f) * (1 - g) + (rgba[q + c] * (1 - f) + rgba[q + 4 + c] * f) * g;
    });
    // Colour against the paper around it: warm light must not read as red pencil
    for (let i = 0; i < size; i++) tint[i] = flat[4 * i] - (flat[4 * i + 1] + flat[4 * i + 2]) / 2;
    const around = blur(tint, W, H, 45);
    for (let i = 0; i < size; i++) tint[i] -= around[i];
  }

  // How this camera would have seen the clean print: softened, at the local strength of the print
  let pred = blur(ink, W, H, 1);
  {
    let least = Infinity;
    for (const r of [1, 2, 3]) {
      const p = r === 1 ? pred : blur(ink, W, H, r);
      let xy = 0;
      let xx = 0;
      for (let i = 0; i < size; i += 3) {
        xy += p[i] * im[i];
        xx += p[i] * p[i];
      }
      const k = xx > 0 ? xy / xx : 1;
      let e = 0;
      for (let i = 0; i < size; i += 3) e += Math.min(0.04, (im[i] - k * p[i]) ** 2);
      if (e < least) {
        least = e;
        pred = p;
      }
    }
  }
  let num: Float32Array = new Float32Array(size);
  let den: Float32Array = new Float32Array(size);
  for (let i = 0; i < size; i++)
    if (pred[i] > 0.2) {
      num[i] = im[i] * pred[i];
      den[i] = pred[i] * pred[i];
    }
  num = blur(num, W, H, 60);
  den = blur(den, W, H, 60);
  const near = extreme(pred, W, H, 1, 1);
  const soft = box(im, W, H, 1);
  const rest = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    if (near[i] > 0.75) continue;
    const k = den[i] > 1e-4 ? Math.min(1.3, num[i] / den[i]) : 0.9;
    rest[i] = Math.max(0, soft[i] - 1.08 * k * near[i] - (near[i] > 0.03 ? 0.05 : 0));
  }

  // Pieces of handwriting, stepping across the thin print they run over
  const keep = new Uint8Array(size);
  const seen = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    if (seen[i] || rest[i] <= PENCIL_HI) continue;
    const q = [i];
    seen[i] = 1;
    let strong = 0;
    let onPrint = 0;
    let x0 = W;
    let x1 = 0;
    let y0 = H;
    let y1 = 0;
    for (let k = 0; k < q.length; k++) {
      const p = q[k];
      const x = p % W;
      const y = (p / W) | 0;
      if (rest[p] > PENCIL_HI) strong++;
      if (near[p] > 0.05) onPrint++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -6; dy <= 6; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const X = x + dx;
          const Y = y + dy;
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const r = Y * W + X;
          if (seen[r] || rest[r] <= PENCIL_LO) continue;
          if (Math.abs(dy) > 2 && near[(y + Math.sign(dy) * 2) * W + x] < 0.3) continue;
          seen[r] = 1;
          q.push(r);
        }
    }
    const long = Math.max(x1 - x0, y1 - y0);
    const thick = Math.min(x1 - x0, y1 - y0);
    const real =
      onPrint / q.length > 0.65
        ? q.length >= 160 && strong >= 80 && long >= 26 && thick >= 10
        : q.length >= 110 && strong >= 25 && long >= 16;
    if (!real) continue;
    // Trim the soft edge: a stroke is as wide as where it has a good part of its darkness
    const v = Float32Array.from(q, (p) => rest[p]).sort();
    const edge = Math.max(PENCIL_LO, v[(v.length * 0.85) | 0] * 0.42);
    for (const p of q) if (rest[p] > edge) keep[p] = 1;
  }

  // Where print interrupts a stroke, join the two ends again
  {
    const f = Float32Array.from(keep);
    const closed = extreme(extreme(f, W, H, 5, 1), W, H, 5, -1);
    for (let i = 0; i < size; i++) if (!keep[i] && closed[i] > 0.5 && near[i] > 0.2) keep[i] = 1;
  }

  // One mark per sign
  const marks: PencilMark[] = [];
  for (const { px, sign } of signPieces(groups(keep, W, H, SAME_SIGN), W, H)) {
    const b = boxOf(px, W);
    if (px.length < 45) continue;
    // A thin sliver along the edge is the table behind the paper
    const atEdge = b.x0 < 3 || b.y0 < 3 || b.x0 + b.w > W - 3 || b.y0 + b.h > H - 3;
    if (atEdge && Math.min(b.w, b.h) <= 8) continue;
    let warm = 0;
    let free = 0;
    for (const p of px)
      if (near[p] < 0.05) {
        warm += tint[p];
        free++;
      }
    const mask = outlineOf(b);
    if (!mask) continue;
    marks.push({
      id: `${b.x0}-${b.y0}-${b.x0 + b.w - 1}-${b.y0 + b.h - 1}`,
      x: b.x0 / W, y: b.y0 / H, x2: (b.x0 + b.w) / W, y2: (b.y0 + b.h) / H,
      mask,
      red: free > 0 && warm / free > 22,
      sign: sign && {
        type: sign.type,
        x: (b.x0 + sign.x) / W,
        y: (b.y0 + sign.y) / H,
        ...(sign.type === "slur"
          ? { x2: (b.x0 + (sign.x2 ?? 0)) / W, y2: (b.y0 + (sign.y2 ?? 0)) / H, curveHeight: (sign.bulge ?? 0) / H }
          : {}),
      },
    });
  }

  // Darkest spot within the misalignment that may remain; nothing can be said under print or off the photo
  const tw = W >> 1;
  const th = H >> 1;
  const trace = new Uint8Array(tw * th);
  {
    const dark = extreme(rest, W, H, 4, 1);
    const outside = new Uint8Array(size);
    walk(W, H, Hm, bend, (i, x, y) => {
      if (x < 0 || y < 0 || x >= photo.w - 1 || y >= photo.h - 1) outside[i] = 1;
    });
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        const i = 2 * y * W + 2 * x;
        trace[y * tw + x] = outside[i] || near[i] > 0.25 ? NO_TRACE : Math.min(NO_TRACE - 1, dark[i] * TRACE_SCALE);
      }
  }
  return { marks, trace: { data: trace, w: tw, h: th }, flat: { data: flat, w: W, h: H }, error };
}

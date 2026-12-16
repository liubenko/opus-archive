/**
 * Finds editorial markings that are printed into a score page (slurs, fingerings, bowings,
 * string numbers), so a reader can take them off the page without touching the notes.
 *
 * Curves are traced column by column through the ink, so a slur is found even where it
 * touches noteheads, stems or barlines. Small signs are matched against drawn templates.
 * Every mark carries an outline of its own ink (not a box), plus the pieces of staff line
 * to draw back where the mark crossed the staff.
 */

import type { PageNotationMap } from "@/lib/pdf-note-snap";

export type PrintedMarkKind = "slur" | "tie" | "fingering" | "bowing" | "string" | "number" | "picked";

export interface PrintedMark {
  id: string;
  kind: PrintedMarkKind;
  /** Bounding box, normalized 0..1 page coordinates */
  x: number;
  y: number;
  x2: number;
  y2: number;
  /** Outline of the ink as SVG path data, in thousandths of the bounding box */
  mask: string;
  /** Staff-line pieces to redraw on top, in thousandths of the bounding box */
  lines?: string;
  /** Staff-line thickness, normalized to page width */
  lineWidth?: number;
}

export interface PrintedInk {
  marks: PrintedMark[];
  /** The printed sign under a point, for marks the detector didn't recognise */
  pickAt: (nx: number, ny: number) => PrintedMark | null;
}

export interface GlyphTemplate {
  kind: "digit" | "italic" | "roman" | "other";
  text: string;
  aspect: number;
  data: Float32Array;
}

type MakeCanvas = (w: number, h: number) => HTMLCanvasElement;

interface Run {
  a: number;
  b: number;
}
interface Curve {
  xs: number[];
  runs: Run[];
}
interface Blob {
  id: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  n: number;
}

const TW = 14;
const TH = 20;

// ------------------------------------------------------------------
// Glyph templates
// ------------------------------------------------------------------

/** Area-samples a binary glyph into a small zero-mean, unit-norm bitmap. */
export function normalizeGlyph(at: (x: number, y: number) => number, w: number, h: number): Float32Array {
  const out = new Float32Array(TW * TH);
  for (let ty = 0; ty < TH; ty++) {
    for (let tx = 0; tx < TW; tx++) {
      let s = 0;
      for (let k = 0; k < 9; k++) {
        const fx = (tx + ((k % 3) + 0.5) / 3) / TW;
        const fy = (ty + (Math.floor(k / 3) + 0.5) / 3) / TH;
        s += at(Math.min(w - 1, Math.floor(fx * w)), Math.min(h - 1, Math.floor(fy * h)));
      }
      out[ty * TW + tx] = s / 9;
    }
  }
  // Soften, so small differences between typefaces don't matter
  const soft = new Float32Array(out.length);
  for (let y = 0; y < TH; y++) {
    for (let x = 0; x < TW; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy < 0 || xx < 0 || yy >= TH || xx >= TW) continue;
          const wgt = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          s += out[yy * TW + xx] * wgt;
          n += wgt;
        }
      }
      soft[y * TW + x] = s / n;
    }
  }
  let mean = 0;
  for (const v of soft) mean += v;
  mean /= soft.length;
  let norm = 0;
  for (let i = 0; i < soft.length; i++) {
    soft[i] -= mean;
    norm += soft[i] * soft[i];
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < soft.length; i++) soft[i] /= norm;
  return soft;
}

/** How alike a glyph and a template are, -1..1. Shapes of a clearly different width don't match. */
export function glyphSimilarity(data: Float32Array, aspect: number, t: GlyphTemplate): number {
  const ratio = aspect / t.aspect;
  if (ratio < 0.5 || ratio > 2) return -1;
  let dot = 0;
  for (let i = 0; i < data.length; i++) dot += data[i] * t.data[i];
  return dot - Math.abs(Math.log(ratio)) * 0.12;
}

let cachedTemplates: GlyphTemplate[] | null = null;

export function glyphTemplates(makeCanvas: MakeCanvas): GlyphTemplate[] {
  if (cachedTemplates) return cachedTemplates;
  const out: GlyphTemplate[] = [];
  const S = 64;
  const add = (text: string, font: string, kind: GlyphTemplate["kind"]) => {
    const c = makeCanvas(S * 4, S * 2);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#000";
    ctx.font = font.replace("$", `${S}px`);
    ctx.fillText(text, 24, S * 1.4);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width;
    let y0 = c.height;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        if (d[(y * c.width + x) * 4] < 128) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      }
    }
    if (x1 < x0) return;
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const data = normalizeGlyph((x, y) => (d[((y + y0) * c.width + x + x0) * 4] < 128 ? 1 : 0), w, h);
    out.push({ kind, text, aspect: w / h, data });
  };
  const serif = '"Times New Roman", Times, serif';
  const faces = [serif, "Georgia, serif", "Helvetica, Arial, sans-serif"];
  for (const face of faces) {
    for (const weight of ["bold", "normal"]) {
      for (const d of "01234") add(d, `${weight} $ ${face}`, "digit");
      for (const d of "56789") add(d, `${weight} $ ${face}`, "italic");
      for (const d of "0123456789") add(d, `italic ${weight} $ ${face}`, "italic");
      for (const r of ["I", "II", "III", "IV"]) add(r, `${weight} $ ${face}`, "roman");
    }
  }
  for (const ch of "abcdefghkmnpqrstuvwxyzABCDEFGHKLMNPQRSTUVWXYZ?&") {
    add(ch, `bold $ ${serif}`, "other");
    add(ch, `normal $ ${serif}`, "other");
    add(ch, `italic bold $ ${serif}`, "other");
  }
  for (const w of ["ff", "pp", "mf", "sf", "fp", "fz", "tr", "a2"]) add(w, `italic bold $ ${serif}`, "other");
  cachedTemplates = out;
  return out;
}

// ------------------------------------------------------------------
// Detection
// ------------------------------------------------------------------

/** Least-squares polynomial fit on x scaled to -1..1; returns an evaluator. */
function polyFit(xs: number[], ys: number[], degree: number): (x: number) => number {
  const x0 = xs[0];
  const half = Math.max(1, (xs[xs.length - 1] - x0) / 2);
  const mid = x0 + half;
  const n = degree + 1;
  const A: number[][] = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i < xs.length; i++) {
    const t = (xs[i] - mid) / half;
    const p = [1];
    for (let k = 1; k < n; k++) p.push(p[k - 1] * t);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) A[r][c] += p[r] * p[c];
      A[r][n] += p[r] * ys[i];
    }
  }
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r;
    [A[i], A[piv]] = [A[piv], A[i]];
    const d = A[i][i] || 1e-9;
    for (let c = i; c <= n; c++) A[i][c] /= d;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i];
      for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c];
    }
  }
  return (x) => {
    const t = (x - mid) / half;
    let v = 0;
    for (let k = n - 1; k >= 0; k--) v = v * t + A[k][n];
    return v;
  };
}

export function detectPrintedMarks(
  ink: Uint8Array,
  W: number,
  H: number,
  map: PageNotationMap,
  templates: GlyphTemplate[]
): PrintedInk {
  const empty: PrintedInk = { marks: [], pickAt: () => null };
  if (map.staves.length === 0) return empty;

  // --- Staff geometry in pixels, with each line followed across the page ---
  const staves = map.staves.map((s) => {
    const xMid = ((s.xStart + s.xEnd) / 2) * W;
    return {
      x0: Math.max(0, Math.round(s.xStart * W)),
      x1: Math.min(W - 1, Math.round(s.xEnd * W)),
      sp: s.staffSpace * H,
      top: (x: number) => s.topY * H + (((s.slope ?? 0) * H) / W) * (x - xMid),
      lineYs: [] as Float32Array[],
    };
  });
  const sps = staves.map((s) => s.sp).sort((a, b) => a - b);
  const SP = sps[sps.length >> 1];

  const runAt = (buf: Uint8Array, x: number, y: number): Run => {
    let a = y;
    let b = y;
    while (a > 0 && buf[(a - 1) * W + x]) a--;
    while (b < H - 1 && buf[(b + 1) * W + x]) b++;
    return { a, b };
  };

  const thick: number[] = [];
  for (const s of staves) {
    for (let x = s.x0; x <= s.x1; x += 7) {
      for (let k = 0; k < 5; k++) {
        const y = Math.round(s.top(x) + k * s.sp);
        for (const dy of [0, -1, 1, -2, 2]) {
          const yy = y + dy;
          if (yy > 0 && yy < H && ink[yy * W + x]) {
            const r = runAt(ink, x, yy);
            thick.push(r.b - r.a + 1);
            break;
          }
        }
      }
    }
  }
  thick.sort((a, b) => a - b);
  const LT = Math.max(1, thick[Math.floor(thick.length * 0.4)] ?? 2);

  // --- Take the staff lines out ---
  const bare = Uint8Array.from(ink);
  for (const s of staves) {
    const reach = Math.max(2, Math.round(s.sp * 0.3));
    for (let k = 0; k < 5; k++) {
      const ys = new Float32Array(W).fill(NaN);
      let drift = 0;
      for (let x = s.x0; x <= s.x1; x++) {
        const want = s.top(x) + k * s.sp + drift;
        let hit = -1;
        for (let d = 0; d <= reach && hit < 0; d++) {
          for (const yy of [Math.round(want) - d, Math.round(want) + d]) {
            if (yy > 0 && yy < H - 1 && ink[yy * W + x]) {
              hit = yy;
              break;
            }
          }
        }
        if (hit < 0) continue;
        const r = runAt(ink, x, hit);
        if (r.b - r.a + 1 <= LT + Math.max(1, LT * 0.5)) {
          const c = (r.a + r.b) / 2;
          ys[x] = c;
          drift = Math.max(-reach, Math.min(reach, drift + (c - want) * 0.08));
          for (let y = r.a; y <= r.b; y++) bare[y * W + x] = 0;
        }
      }
      // Carry the line through the places where other ink covers it
      let last = -1;
      for (let x = s.x0; x <= s.x1; x++) {
        if (Number.isNaN(ys[x])) continue;
        if (last >= 0 && x - last > 1) {
          for (let i = last + 1; i < x; i++) ys[i] = ys[last] + ((ys[x] - ys[last]) * (i - last)) / (x - last);
        } else if (last < 0) {
          for (let i = s.x0; i < x; i++) ys[i] = ys[x];
        }
        last = x;
      }
      if (last >= 0) for (let i = last + 1; i <= s.x1; i++) ys[i] = ys[last];
      s.lineYs.push(ys);
      // A thin curve lying against the line: peel the line off it
      for (let x = s.x0; x <= s.x1; x++) {
        const ly = ys[x];
        if (Number.isNaN(ly)) continue;
        const yy = Math.round(ly);
        if (!bare[yy * W + x]) continue;
        const r = runAt(bare, x, yy);
        const len = r.b - r.a + 1;
        if (len > s.sp * 0.75) continue;
        const la = Math.round(ly - (LT - 1) / 2);
        const lb = la + LT - 1;
        if (la - r.a <= 1) for (let y = r.a; y <= Math.min(lb, r.b); y++) bare[y * W + x] = 0;
        else if (r.b - lb <= 1) for (let y = la; y <= r.b; y++) bare[y * W + x] = 0;
      }
    }
  }

  const staffNear = (x: number, y: number) => {
    let best = staves[0];
    let bestD = Infinity;
    for (const s of staves) {
      const t = s.top(x);
      const d = y < t ? t - y : y > t + 4 * s.sp ? y - t - 4 * s.sp : 0;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return { s: best, d: bestD };
  };

  const notes = map.notes.map((n) => ({ x: n.x * W, y: n.y * H, hollow: n.kind === "hollow" }));

  const bars = map.staves.flatMap((st, i) => (st.barlines ?? []).map((bx) => ({ x: bx * W, s: staves[i] })));

  // --- Barlines and stems: upright strokes that no mark may ever take with it ---
  const upright = new Uint8Array(W * H);
  {
    const nearBar = new Uint8Array(W * H);
    for (const b of bars) {
      const t = Math.round(b.s.top(b.x) - b.s.sp * 0.3);
      for (let x = Math.max(0, Math.round(b.x - SP * 0.5)); x <= Math.min(W - 1, b.x + SP * 0.5); x++) {
        for (let y = Math.max(0, t); y <= Math.min(H - 1, t + b.s.sp * 4.6); y++) nearBar[y * W + x] = 1;
      }
    }
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        if (!ink[y * W + x]) continue;
        const a = y;
        let inBar = 0;
        while (y < H && ink[y * W + x]) inBar += nearBar[y++ * W + x];
        const len = y - a;
        if (len >= SP * 2.5 || (len >= SP * 1.2 && inBar > len * 0.7)) for (let q = a; q < y; q++) upright[q * W + x] = 1;
      }
    }
    // Their ragged edges: shorter runs lying right against a stroke
    for (const dir of [1, -1]) {
      for (let k = 0; k < W; k++) {
        const x = dir === 1 ? k : W - 1 - k;
        const from = x - dir;
        if (from < 0 || from >= W) continue;
        for (let y = 0; y < H; y++) {
          if (!ink[y * W + x] || upright[y * W + x]) continue;
          const a = y;
          let beside = 0;
          while (y < H && ink[y * W + x] && !upright[y * W + x]) beside += upright[y++ * W + from];
          const len = y - a;
          if (len >= SP * 0.7 && beside > len * 0.8) for (let q = a; q < y; q++) upright[q * W + x] = 2;
        }
      }
    }
  }

  // --- Trace thin curves from left to right ---
  const maxRun = SP * 0.44 + 2;
  const maxGap = Math.max(4, Math.round(SP * 0.75));
  interface Track extends Curve {
    c: number;
    slope: number;
  }
  let active: Track[] = [];
  const done: Track[] = [];
  const finish = (t: Track) => {
    if (t.xs[t.xs.length - 1] - t.xs[0] >= SP * 1.3) done.push(t);
  };
  for (let x = 0; x < W; x++) {
    const runs: Run[] = [];
    for (let y = 0; y < H; y++) {
      if (!bare[y * W + x]) continue;
      const a = y;
      while (y < H - 1 && bare[(y + 1) * W + x]) y++;
      if (y - a + 1 <= maxRun) runs.push({ a, b: y });
    }
    const pairs: { t: Track; r: number; d: number }[] = [];
    const keep: Track[] = [];
    for (const t of active) {
      const gap = x - t.xs[t.xs.length - 1];
      if (gap > maxGap) {
        finish(t);
        continue;
      }
      keep.push(t);
      const lastRun = t.runs[t.runs.length - 1];
      const young = t.xs.length < 6;
      const want = t.c + t.slope * gap;
      const tol = gap === 1 ? SP * 0.2 + Math.abs(t.slope) * 0.6 : SP * 0.14 + gap * 0.12;
      if (young && gap > 2) continue;
      for (let i = 0; i < runs.length; i++) {
        const c = (runs[i].a + runs[i].b) / 2;
        const d = Math.abs(c - want);
        const touches = gap === 1 && runs[i].a <= lastRun.b + 1 && runs[i].b >= lastRun.a - 1;
        if (d <= tol || (young && touches && d < SP * 0.4)) pairs.push({ t, r: i, d: d + gap * 0.05 - Math.min(0.4, t.xs.length / 200) });
      }
    }
    pairs.sort((p, q) => p.d - q.d);
    const usedT = new Set<Track>();
    const usedR = new Set<number>();
    for (const p of pairs) {
      if (usedT.has(p.t) || usedR.has(p.r)) continue;
      usedT.add(p.t);
      usedR.add(p.r);
      const t = p.t;
      const r = runs[p.r];
      t.xs.push(x);
      t.runs.push(r);
      t.c = (r.a + r.b) / 2;
      const back = Math.max(0, t.xs.length - 1 - Math.round(SP * 0.5));
      const dx = x - t.xs[back];
      if (dx >= 2) t.slope = (t.c - (t.runs[back].a + t.runs[back].b) / 2) / dx;
    }
    for (let i = 0; i < runs.length; i++) {
      if (!usedR.has(i)) keep.push({ xs: [x], runs: [runs[i]], c: (runs[i].a + runs[i].b) / 2, slope: 0 });
    }
    active = keep;
  }
  active.forEach(finish);

  // --- Keep the ones shaped like a slur ---
  const mids = (c: Curve) => c.runs.map((r) => (r.a + r.b) / 2);
  const shapeOf = (c: Curve) => {
    const xs = c.xs;
    const ys = mids(c);
    const n = xs.length;
    const w = xs[n - 1] - xs[0];
    const e = Math.min(4, n >> 3);
    const ya = ys.slice(0, e + 1).reduce((p, v) => p + v, 0) / (e + 1);
    const yb = ys.slice(n - e - 1).reduce((p, v) => p + v, 0) / (e + 1);
    const fit = polyFit(xs, ys, n > SP * 4 ? 4 : 3);
    let rss = 0;
    for (let i = 0; i < n; i++) rss += (ys[i] - fit(xs[i])) ** 2;
    let up = 0;
    let down = 0;
    let sag = 0;
    for (let i = 0; i < n; i++) {
      const chord = ya + ((yb - ya) * (xs[i] - xs[0])) / Math.max(1, w);
      const d = ys[i] - chord;
      if (d < -0.5) up++;
      if (d > 0.5) down++;
      if (Math.abs(d) > Math.abs(sag)) sag = d;
    }
    // How far the bow is spread: a slur bows along its whole length, a kinked line doesn't
    const q = (f: number) => {
      const i = Math.min(n - 1, Math.round(f * (n - 1)));
      return (fit(xs[i]) - (ya + ((yb - ya) * (xs[i] - xs[0])) / Math.max(1, w))) / (sag || 1);
    };
    return {
      w,
      sag,
      rms: Math.sqrt(rss / n),
      oneSided: Math.max(up, down) / Math.max(1, up + down),
      fill: n / (w + 1),
      spread: Math.min(q(0.25), q(0.75)),
      ya,
      yb,
      tilt: Math.abs(yb - ya) / Math.max(1, w),
    };
  };

  /** Drop the ends that stray from the curve (a hook into a notehead or a letter). */
  const trim = (c: Curve): Curve => {
    let cur = c;
    for (let pass = 0; pass < 3; pass++) {
      const n = cur.xs.length;
      if (n < SP) break;
      const ys = mids(cur);
      const cut = Math.max(2, Math.round(Math.min(n * 0.12, SP * 0.8)));
      const inner = polyFit(cur.xs.slice(cut, n - cut), ys.slice(cut, n - cut), 3);
      const tol = SP * 0.35;
      let a = 0;
      let b = n - 1;
      while (a < cut && Math.abs(ys[a] - inner(cur.xs[a])) > tol) a++;
      while (b > n - 1 - cut && Math.abs(ys[b] - inner(cur.xs[b])) > tol) b--;
      if (a === 0 && b === n - 1) break;
      cur = { xs: cur.xs.slice(a, b + 1), runs: cur.runs.slice(a, b + 1) };
    }
    return cur;
  };

  const isSlur = (c: Curve): boolean => {
    if (c.xs.length < SP * 1.2) return false;
    const g = shapeOf(c);
    const bow = Math.abs(g.sag);
    if (g.w < SP * 1.5) return false;
    if (g.w < SP * 2.7) {
      // Short arcs also occur inside clefs and letters: ask for a note at both ends
      const beside = (x: number, y: number) =>
        notes.some((n) => Math.abs(n.x - x) < SP * 1.5 && Math.abs(n.y - y) < SP * 2.2);
      if (!beside(c.xs[0], g.ya) || !beside(c.xs[c.xs.length - 1], g.yb)) return false;
    }
    if (g.fill < 0.5) return false;
    if (g.rms > SP * 0.13 + g.w * 0.002) return false;
    if (g.oneSided < 0.93) return false;
    if (bow < Math.max(SP * 0.2, g.w * 0.022)) return false;
    if (bow / g.w > (g.w < SP * 3.4 ? 0.36 : 0.5)) return false;
    if (g.spread < 0.28) return false;
    if (g.tilt > 1.1) return false;
    const xm = (c.xs[0] + c.xs[c.xs.length - 1]) / 2;
    const ym = (g.ya + g.yb) / 2 + g.sag / 2;
    const { s, d } = staffNear(xm, ym);
    if (d > s.sp * 9) return false;
    if (c.xs[0] < s.x0 + s.sp * 3.2 || xm > s.x1 + s.sp * 2) return false;
    // The ink must be a line of its own: white above and below for most of its length
    let free = 0;
    for (let i = 0; i < c.xs.length; i++) {
      const r = c.runs[i];
      const m = Math.max(2, Math.round(SP * 0.16));
      const up = r.a - m;
      const dn = r.b + m;
      if (up > 0 && dn < H && !bare[up * W + c.xs[i]] && !bare[dn * W + c.xs[i]]) free++;
    }
    // A slur passes over or under the notes; a row of ledger lines runs straight through them
    let through = 0;
    for (const q of notes) {
      if (q.x < c.xs[0] + SP * 0.5 || q.x > c.xs[c.xs.length - 1] - SP * 0.5) continue;
      if (bars.some((b) => Math.abs(b.x - q.x) < SP * 0.6)) continue;
      const k = c.xs.findIndex((x) => x >= q.x);
      const r = c.runs[k];
      if (c.xs[k] - q.x < SP * 0.6 && Math.abs((r.a + r.b) / 2 - q.y) < SP * 0.75) through++;
    }
    if (through >= 2) return false;
    if (d > s.sp * 0.5) {
      const n = c.xs.length;
      const ys = mids(c);
      for (const part of [ys.slice(0, Math.floor(n * 0.4)), ys.slice(Math.ceil(n * 0.6))]) {
        const sorted = [...part].sort((p, q) => p - q);
        const range = sorted[Math.floor(sorted.length * 0.95)] - sorted[Math.floor(sorted.length * 0.05)];
        const off = (sorted[sorted.length >> 1] - s.top(xm)) / s.sp;
        if (range < SP * 0.14 && Math.abs(off - Math.round(off)) < 0.16) return false;
      }
    }
    // A dashed slur has to stand clear of everything, or it may be a line of small print
    if (g.fill < 0.85) return g.w > SP * 4 && bow > SP * 0.4 && d < s.sp * 5 && free / c.xs.length > 0.8;
    return free / c.xs.length > 0.62;
  };

  /** Two ties meeting over one note trace as a single line with a kink: cut it there. */
  const splitAtCusps = (c: Curve): Curve[] => {
    const ys = mids(c);
    const n = c.xs.length;
    const w = Math.max(4, Math.round(SP * 0.4));
    const cuts: number[] = [];
    let bestI = -1;
    let bestV = 0;
    for (let i = w; i < n - w; i++) {
      const l = (ys[i] - ys[i - w]) / (c.xs[i] - c.xs[i - w]);
      const r = (ys[i + w] - ys[i]) / (c.xs[i + w] - c.xs[i]);
      const v = l * r < 0 && Math.min(Math.abs(l), Math.abs(r)) > 0.25 ? Math.abs(r - l) : 0;
      if (v > 0.75) {
        if (bestI < 0 || i - bestI > w) {
          if (bestI >= 0) cuts.push(bestI);
          bestI = i;
          bestV = v;
        } else if (v > bestV) {
          bestI = i;
          bestV = v;
        }
      }
    }
    if (bestI >= 0) cuts.push(bestI);
    const out: Curve[] = [];
    let from = 0;
    for (const k of [...cuts, n]) {
      if (k - from > 3) out.push({ xs: c.xs.slice(from, k), runs: c.runs.slice(from, k) });
      from = k;
    }
    return out;
  };

  /** Drop a crumb at either end that belongs to the notehead the curve ran into. */
  const dropCrumbs = (c: Curve): Curve => {
    let { xs, runs } = c;
    for (const dir of [-1, 1] as const) {
      for (let pass = 0; pass < 3; pass++) {
        const n = xs.length;
        const mid = (i: number) => (runs[i].a + runs[i].b) / 2;
        // Index of the first column of the end piece, counted from that end
        let k = 0;
        const at = (j: number) => (dir === 1 ? n - 1 - j : j);
        while (k + 1 < n && k < SP && Math.abs(xs[at(k)] - xs[at(k + 1)]) <= 2) k++;
        if (k + 1 >= n - SP * 0.5 || k >= SP) break;
        const tip = at(k + 1);
        const back = at(Math.min(n - 1, k + 1 + Math.max(3, Math.round(SP * 0.35))));
        const slope = (mid(tip) - mid(back)) / Math.max(1, Math.abs(xs[tip] - xs[back]));
        const gap = Math.abs(xs[at(k)] - xs[tip]);
        const want = mid(tip) + slope * gap;
        const inNote = notes.some((q) => Math.abs(q.x - xs[at(k)]) < SP * 0.9 && Math.abs(q.y - mid(at(k))) < SP * 0.6);
        if (!inNote && Math.abs(mid(at(k)) - want) < SP * 0.16) break;
        if (dir === 1) {
          xs = xs.slice(0, n - k - 1);
          runs = runs.slice(0, n - k - 1);
        } else {
          xs = xs.slice(k + 1);
          runs = runs.slice(k + 1);
        }
      }
    }
    return { xs, runs };
  };

  /** Follow the steep tips of a slur right up to the noteheads. */
  const extend = (c: Curve): Curve => {
    const xs = [...c.xs];
    const runs = [...c.runs];
    for (const dir of [-1, 1] as const) {
      const at = (k: number) => (dir === 1 ? runs.length - 1 - k : k);
      const back = Math.min(runs.length - 1, Math.max(3, Math.round(SP * 0.35)));
      const mid = (i: number) => (runs[i].a + runs[i].b) / 2;
      let slope = (mid(at(0)) - mid(at(back))) / back;
      let y = mid(at(0));
      let x = xs[at(0)];
      let miss = 0;
      const first = Math.sign(slope);
      for (let k = 0; k < SP * 2.2 && miss < 2 && Math.abs(slope) > 0.22 && Math.sign(slope) === first; k++) {
        x += dir;
        y += slope;
        if (x < 1 || x >= W - 1) break;
        if (notes.some((q) => Math.abs(q.x - x) < SP * 0.62 && Math.abs(q.y - y) < SP * 0.5)) break;
        let hit = -1;
        const reach = Math.max(1, Math.round(Math.abs(slope) * 0.6 + 1));
        for (let d = 0; d <= reach && hit < 0; d++) {
          for (const yy of [Math.round(y) - d, Math.round(y) + d]) {
            if (yy > 0 && yy < H - 1 && bare[yy * W + x]) {
              hit = yy;
              break;
            }
          }
        }
        if (hit < 0) {
          miss++;
          continue;
        }
        const r = runAt(bare, x, hit);
        // Anything taller than a slanted stroke is a notehead, a stem or an accidental
        if (r.b - r.a + 1 > SP * 0.3 + 2 + Math.abs(slope) * 2.2) break;
        miss = 0;
        const c2 = (r.a + r.b) / 2;
        const from = mid(at(0));
        const turn = (c2 - from) / Math.abs(x - xs[at(0)]);
        // A slur's tip keeps falling; levelling off means it has reached a notehead
        if (turn * first < Math.abs(slope) - 1.2 || turn * first < -0.5) break;
        slope = slope * 0.75 + turn * 0.25;
        y = c2;
        if (dir === 1) {
          xs.push(x);
          runs.push(r);
        } else {
          xs.unshift(x);
          runs.unshift(r);
        }
      }
    }
    return { xs, runs };
  };

  // Join pieces of one slur that a stem, a clef or a wide overlap cut apart
  let pieces: Curve[] = done.flatMap((t) => splitAtCusps(t));
  pieces.sort((a, b) => a.xs[0] - b.xs[0]);
  for (let i = 0; i < pieces.length; i++) {
    let grown = true;
    while (grown) {
      grown = false;
      const a = pieces[i];
      const ax = a.xs[a.xs.length - 1];
      let best = -1;
      let bestRms = Infinity;
      for (let j = 0; j < pieces.length; j++) {
        if (j === i) continue;
        const b = pieces[j];
        const gap = b.xs[0] - ax;
        if (gap < 1 || gap > SP * 2) continue;
        if (Math.abs(b.runs[0].a - a.runs[a.runs.length - 1].a) > SP * 1.6) continue;
        const joined = { xs: a.xs.concat(b.xs), runs: a.runs.concat(b.runs) };
        const g = shapeOf(joined);
        if (g.rms < SP * 0.09 + g.w * 0.0015 && g.oneSided > 0.95 && Math.abs(g.sag) > SP * 0.3 && g.rms < bestRms) {
          best = j;
          bestRms = g.rms;
        }
      }
      if (best >= 0) {
        const b = pieces[best];
        pieces[i] = { xs: a.xs.concat(b.xs), runs: a.runs.concat(b.runs) };
        pieces.splice(best, 1);
        if (best < i) i--;
        grown = true;
      }
    }
  }

  // Ties in a row nearly touch over each note and trace as one wavy line. A line that isn't a
  // slur as a whole is cut where it turns back on itself, if that leaves a slur.
  const loose: Curve[] = [];
  const endSlope = (c: Curve, at: "start" | "end") => {
    const n = c.xs.length;
    const k = Math.min(n - 1, Math.max(3, Math.round(SP * 0.7)));
    const [i, j] = at === "start" ? [0, k] : [n - 1 - k, n - 1];
    return (c.runs[j].a + c.runs[j].b - c.runs[i].a - c.runs[i].b) / 2 / Math.max(1, c.xs[j] - c.xs[i]);
  };
  const resolve = (c: Curve, depth: number): Curve[] => {
    const whole = trim(dropCrumbs(c));
    // A row of accents can pass for a dashed arch once it has been cut up: ask for solid ink then
    if (isSlur(whole) && (depth === 0 || shapeOf(whole).fill > 0.82)) return [whole];
    const n = c.xs.length;
    const w = n > 1 ? c.xs[n - 1] - c.xs[0] : 0;
    if (depth < 4 && w > SP * 2.4 && w < SP * 60) {
      let best: { k: number; score: number } | null = null;
      const edge = Math.round(SP * 0.5);
      for (let k = edge; k < n - edge; k += Math.max(1, Math.round(n / 90))) {
        const l = { xs: c.xs.slice(0, k), runs: c.runs.slice(0, k) };
        const r = { xs: c.xs.slice(k), runs: c.runs.slice(k) };
        const before = endSlope(l, "end");
        const after = endSlope(r, "start");
        if (before * after >= 0 || Math.abs(after - before) < 0.3) continue;
        let score = 0;
        for (const part of [trim(dropCrumbs(l)), trim(dropCrumbs(r))]) {
          if (!isSlur(part)) continue;
          const g = shapeOf(part);
          // The cut must be a valley between arches, not the top of one
          if (g.sag * (after - before) > 0) continue;
          score += g.w - g.rms * 12;
        }
        if (score > 0 && (!best || score > best.score)) best = { k, score };
      }
      if (best) {
        const { k } = best;
        return [
          ...resolve({ xs: c.xs.slice(0, k), runs: c.runs.slice(0, k) }, depth + 1),
          ...resolve({ xs: c.xs.slice(k), runs: c.runs.slice(k) }, depth + 1),
        ];
      }
    }
    // Not sure enough to propose, but good enough to take as one piece when clicked
    if (whole.xs.length >= SP) {
      const g = shapeOf(whole);
      if (g.w >= SP * 1.3 && g.oneSided > 0.8 && Math.abs(g.sag) > SP * 0.12 && g.rms < SP * 0.12 && g.spread > 0.1 && g.fill > 0.4)
        loose.push(whole);
    }
    return [];
  };
  pieces = pieces.flatMap((c) => resolve(c, 0));

  // Fermatas are an arc with a dot under it: leave them alone
  pieces = pieces.filter((c) => {
    const g = shapeOf(c);
    if (g.w > SP * 4.2 || Math.abs(g.sag) / g.w < 0.2) return true;
    const xm = Math.round((c.xs[0] + c.xs[c.xs.length - 1]) / 2);
    const apex = (g.ya + g.yb) / 2 + g.sag;
    const dir = g.sag < 0 ? 1 : -1;
    for (let k = SP * 0.35; k < SP * 1.5; k++) {
      const y = Math.round(apex + dir * k);
      if (y < 1 || y >= H - 1 || !bare[y * W + xm]) continue;
      const r = runAt(bare, xm, y);
      const len = r.b - r.a + 1;
      if (len > SP * 0.15 && len < SP * 0.75) return false;
    }
    return true;
  });

  const bodies = pieces;
  pieces = pieces.map(extend);

  // --- Output helpers ---
  const marks: PrintedMark[] = [];
  // Wide enough to take the soft grey edge of the ink with it
  const pad = Math.max(1.2, W / 1050);

  /** Staff-line pieces to draw back where the outline covers the staff. */
  const staffPieces = (covers: (x: number) => Run | null, x0: number, x1: number) => {
    const segs: [number, number, number, number][] = [];
    // Reach a little past the cover: a line drawn over itself doesn't show, a nick in it does
    const slack = pad + LT / 2 + 2;
    const over = Math.ceil(pad) + 2;
    for (const s of staves) {
      for (const ys of s.lineYs) {
        let from = -1;
        for (let x = Math.max(x0, s.x0); x <= Math.min(x1, s.x1) + 1; x++) {
          const r = x <= Math.min(x1, s.x1) ? covers(x) : null;
          const ly = ys[Math.min(x, W - 1)];
          const on = r !== null && !Number.isNaN(ly) && ly >= r.a - slack && ly <= r.b + slack;
          if (on && from < 0) from = x;
          if (!on && from >= 0) {
            const a = Math.max(s.x0, from - over);
            const b = Math.min(s.x1, x - 1 + over);
            segs.push([a, ys[a], b + 1, ys[b]]);
            from = -1;
          }
        }
      }
    }
    return segs;
  };

  const emit = (
    kind: PrintedMarkKind,
    polys: [number, number][][],
    segs: [number, number, number, number][]
  ): PrintedMark => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of polys) {
      for (const [x, y] of p) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
    const fx = (x: number) => Math.round(((x - x0) / Math.max(1e-6, x1 - x0)) * 1000);
    const fy = (y: number) => Math.round(((y - y0) / Math.max(1e-6, y1 - y0)) * 1000);
    const mask = polys.map((p) => `M${p.map(([x, y]) => `${fx(x)} ${fy(y)}`).join("L")}Z`).join("");
    const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
    return {
      id: `${kind}-${Math.round(x0)}-${Math.round(y0)}-${Math.round(x1 - x0)}`,
      kind,
      x: r5(x0 / W),
      y: r5(y0 / H),
      x2: r5(x1 / W),
      y2: r5(y1 / H),
      mask,
      ...(segs.length > 0
        ? {
            // Pixel centres sit half a pixel in
            lines: segs.map(([a, b, c, d]) => `M${fx(a)} ${fy(b + 0.5)}L${fx(c)} ${fy(d + 0.5)}`).join(""),
            lineWidth: r5(LT / W),
          }
        : {}),
    };
  };

  /** The connected ink around a pixel, without barlines and stems. Null when it is too big to be a sign. */
  const flood = (start: number) => {
    const own = new Set<number>([start]);
    const todo = [start];
    const b = { x0: W, y0: H, x1: 0, y1: 0 };
    let touching = 0;
    while (todo.length > 0) {
      const p = todo.pop() as number;
      const px = p % W;
      const py = (p - px) / W;
      b.x0 = Math.min(b.x0, px);
      b.x1 = Math.max(b.x1, px);
      b.y0 = Math.min(b.y0, py);
      b.y1 = Math.max(b.y1, py);
      if (b.x1 - b.x0 > SP * 34 || b.y1 - b.y0 > SP * 6) return null;
      if (upright[p - 1] || upright[p + 1]) touching++;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = px + dx;
          const yy = py + dy;
          if (xx < 1 || yy < 0 || xx >= W - 1 || yy >= H) continue;
          const q = yy * W + xx;
          if (bare[q] && !upright[q] && !own.has(q)) {
            own.add(q);
            todo.push(q);
          }
        }
      }
    }
    return { own, ...b, touching };
  };

  type Inked = NonNullable<ReturnType<typeof flood>>;
  /** Top and bottom of some ink in one column. */
  const spanAt = (f: Inked, x: number): Run | null => {
    let a = -1;
    let b = -1;
    for (let y = f.y0; y <= f.y1; y++) {
      if (!f.own.has(y * W + x)) continue;
      if (a < 0) a = y;
      b = y;
    }
    return a < 0 ? null : { a, b };
  };
  const isThin = (f: Inked) => {
    for (let x = f.x0; x <= f.x1; x++) {
      const r = spanAt(f, x);
      if (r && r.b - r.a > SP * 0.5 + 2) return false;
    }
    return true;
  };
  /** The last bit of a curve's tip, when a staff line runs between it and the rest. */
  const withTips = (c: Curve): Curve => {
    let { xs, runs } = c;
    for (const dir of [-1, 1] as const) {
      const k = dir === 1 ? xs.length - 1 : 0;
      const ex = xs[k];
      const ey = (runs[k].a + runs[k].b) / 2;
      const near = LT + 3;
      let tip: Inked | null = null;
      for (let dx = 1; dx <= near && !tip; dx++) {
        for (let dy = -near - 1; dy <= near + 1 && !tip; dy++) {
          const x = ex + dir * dx;
          const i = Math.round(ey + dy) * W + x;
          if (x < 1 || x >= W - 1 || !bare[i] || upright[i]) continue;
          const f = flood(i);
          if (!f || f.own.size > SP * SP * 0.3 || f.x1 - f.x0 > SP * 1.2 || f.y1 - f.y0 > SP * 0.8 || !isThin(f)) continue;
          // A round spot is a dot, not a tip
          const w = f.x1 - f.x0 + 1;
          const h = f.y1 - f.y0 + 1;
          if (w > SP * 0.22 && h > SP * 0.22 && f.own.size > w * h * 0.68 && Math.max(w, h) < Math.min(w, h) * 1.5) continue;
          tip = f;
        }
      }
      if (!tip) continue;
      const more: { x: number; r: Run }[] = [];
      for (let x = tip.x0; x <= tip.x1; x++) {
        const r = spanAt(tip, x);
        if (r && (x - ex) * dir > 0) more.push({ x, r });
      }
      xs = dir === 1 ? xs.concat(more.map((m) => m.x)) : more.map((m) => m.x).concat(xs);
      runs = dir === 1 ? runs.concat(more.map((m) => m.r)) : more.map((m) => m.r).concat(runs);
    }
    return { xs, runs };
  };

  /** Outlines of the marks found, for telling which one a click means */
  const found: { mark: PrintedMark; polys: [number, number][][] }[] = [];

  // --- Slurs and ties ---
  const outlineOf = (traced: Curve) => {
    // Dashes and worn spots: cover straight across gaps that hold no other ink
    const c: Curve = { xs: [], runs: [] };
    traced.xs.forEach((x, k) => {
      const r = traced.runs[k];
      const px = traced.xs[k - 1];
      if (k > 0 && x - px > 1) {
        const q = traced.runs[k - 1];
        const fill: Run[] = [];
        for (let gx = px + 1; gx < x; gx++) {
          const f = (gx - px) / (x - px);
          const a = Math.round(q.a + (r.a - q.a) * f);
          const b = Math.round(q.b + (r.b - q.b) * f);
          let clear = true;
          for (let y = a - 2; y <= b + 2 && clear; y++) if (y > 0 && y < H && bare[y * W + gx]) clear = false;
          if (!clear) break;
          fill.push({ a, b });
        }
        if (fill.length === x - px - 1) {
          fill.forEach((g, i) => {
            c.xs.push(px + 1 + i);
            c.runs.push(g);
          });
        }
      }
      c.xs.push(x);
      c.runs.push(r);
    });
    // Columns that belong to a barline or a stem stay as they are
    const own = c.xs.map((x, k) => !upright[c.runs[k].a * W + x] && !upright[c.runs[k].b * W + x]);
    c.xs = c.xs.filter((_, k) => own[k]);
    c.runs = c.runs.filter((_, k) => own[k]);
    const n = c.xs.length;
    const byX = new Map<number, Run>();
    c.xs.forEach((x, i) => byX.set(x, c.runs[i]));
    const besideUpright = (k: number, dir: -1 | 1) => {
      for (let d = 1; d <= pad + 1; d++) {
        for (let y = c.runs[k].a - 2; y <= c.runs[k].b + 2; y++) if (upright[y * W + c.xs[k] + dir * d]) return true;
      }
      return false;
    };
    // Split at barlines and stems the curve passes through, so those stay whole
    const polys: [number, number][][] = [];
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && c.xs[j + 1] - c.xs[j] === 1) j++;
      if (j - i >= 1) {
        const top: [number, number][] = [];
        const bot: [number, number][] = [];
        const step = 4;
        for (let k = i; ; k = Math.min(j, k + step)) {
          let a = Infinity;
          let b = -Infinity;
          for (let m = Math.max(i, k - step + 1); m <= Math.min(j, k + step - 1); m++) {
            // Follow the slope between samples instead of taking the extreme
            const r = c.runs[m];
            const w = 1 - Math.abs(m - k) / step;
            if (w <= 0) continue;
            if (m === k) {
              a = Math.min(a, r.a);
              b = Math.max(b, r.b);
            }
          }
          const xx = k === i ? c.xs[k] - (i === 0 && !besideUpright(i, -1) ? pad : 0) : k === j ? c.xs[k] + 1 + (j === n - 1 && !besideUpright(j, 1) ? pad : 0) : c.xs[k] + 0.5;
          top.push([xx, a - pad]);
          bot.push([xx, b + 1 + pad]);
          if (k === j) break;
        }
        polys.push(top.concat(bot.reverse()));
      }
      i = j + 1;
    }
    return { c, polys, byX };
  };

  for (let pi = 0; pi < pieces.length; pi++) {
    for (let k = 0; k < pieces[pi].xs.length; k++) {
      const { a, b } = pieces[pi].runs[k];
      for (let y = a; y <= b; y++) if (!upright[y * W + pieces[pi].xs[k]]) bare[y * W + pieces[pi].xs[k]] = 0;
    }
    const { c, polys, byX } = outlineOf(withTips(pieces[pi]));
    const n = c.xs.length;
    if (polys.length === 0) continue;

    // A tie joins two neighbouring notes of the same pitch; removing it would change the rhythm
    const g = shapeOf(bodies[pi]);
    const xa = c.xs[0];
    const xb = c.xs[n - 1];
    const near = (x: number, y: number, side: -1 | 1) => {
      let best: (typeof notes)[number] | null = null;
      let bestD = Infinity;
      for (const nt of notes) {
        const dx = (nt.x - x) * side;
        if (dx < -SP * 1.3 || dx > SP * 1.6) continue;
        const dy = Math.abs(nt.y - y);
        if (dy > SP * 2.2) continue;
        const d = Math.abs(dx) * 0.6 + dy;
        if (d < bestD) {
          bestD = d;
          best = nt;
        }
      }
      return best;
    };
    const na = near(xa, g.ya, -1);
    const nb = near(xb, g.yb, 1);
    const yMid = (g.ya + g.yb) / 2;
    const { s: st } = staffNear((xa + xb) / 2, yMid);
    const overBar = bars.filter((b) => b.s === st && b.x > xa && b.x < xb).length === 1;
    const between = notes.some((nt) => {
      if (nt === na || nt === nb || nt.x < xa + SP * 0.8 || nt.x > xb - SP * 0.8) return false;
      const off = nt.y - yMid;
      if (Math.abs(off) > SP * 5) return false;
      // Nothing is printed on a barline: a "note" there is the curve crossing it
      if (bars.some((b) => b.s === st && Math.abs(b.x - nt.x) < SP * 0.6)) return false;
      // Another voice moving well clear of a note held over the barline
      return !(overBar && off * g.sag < 0 && Math.abs(off) > SP * 1.9);
    });
    const level = Math.abs(g.yb - g.ya) < SP * 0.45;
    const flat = Math.abs(g.sag) < Math.max(SP * 0.95, g.w * 0.2);
    // A held note tied over the barline while another voice moves above it
    const held = na !== null && nb !== null && na.hollow && Math.abs(na.y - nb.y) < SP * 0.3 && g.w < SP * 16;
    const samePitch = na !== null && nb !== null && Math.abs(na.y - nb.y) < SP * 0.3;
    let tie =
      (level && flat && held) || (overBar && samePitch && flat && !between && g.w < SP * 9 && Math.abs(g.yb - g.ya) < SP * 0.75);
    if (!tie && level && flat && !between) {
      const moves = na !== null && nb !== null && Math.abs(na.y - nb.y) > SP * 0.4;
      if (overBar && Math.abs(g.yb - g.ya) < SP * (moves ? 0.14 : 0.3)) tie = true;
      else if (na && nb) tie = Math.abs(na.y - nb.y) < SP * 0.4;
      else tie = g.w < SP * 11 && Math.abs(g.yb - g.ya) < SP * 0.25;
    }
    const covers = (x: number) => byX.get(x) ?? null;
    const mark = emit(tie ? "tie" : "slur", polys, staffPieces(covers, xa, xb));
    marks.push(mark);
    found.push({ mark, polys });
    for (let k = 0; k < n; k++) for (let y = c.runs[k].a; y <= c.runs[k].b; y++) bare[y * W + c.xs[k]] = 0;
  }

  // --- Everything else: connected pieces of ink ---
  let label = new Int32Array(W * H);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  for (let i = 0; i < W * H; i++) {
    if (!bare[i] || label[i]) continue;
    const id = blobs.length + 1;
    const b: Blob = { id, x0: W, y0: H, x1: 0, y1: 0, n: 0 };
    label[i] = id;
    stack.push(i);
    while (stack.length > 0) {
      const p = stack.pop() as number;
      const px = p % W;
      const py = (p - px) / W;
      b.n++;
      if (px < b.x0) b.x0 = px;
      if (px > b.x1) b.x1 = px;
      if (py < b.y0) b.y0 = py;
      if (py > b.y1) b.y1 = py;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = px + dx;
          const yy = py + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const q = yy * W + xx;
          if (bare[q] && !label[q]) {
            label[q] = id;
            stack.push(q);
          }
        }
      }
    }
    blobs.push(b);
  }

  const isUpright = (x: number, y: number, rows: number) => {
    if (x < 0 || x >= W) return false;
    for (let d = 0; d < rows && y + d < H; d++) if (upright[(y + d) * W + x]) return true;
    return false;
  };
  type Owns = (i: number) => boolean;
  const blobPolys = (owns: Owns, x0: number, y0: number, x1: number, y1: number): [number, number][][] => {
    // Row strips two pixels tall: follows the ink closely and leaves neighbours alone
    const polys: [number, number][][] = [];
    const step = Math.max(2, Math.round((y1 - y0) / 16));
    for (let y = y0; y <= y1; y += step) {
      let from = -1;
      let last = -1;
      const bridge = Math.round(pad * 2 + 1);
      for (let x = x0; x <= x1 + bridge + 1; x++) {
        let on = false;
        if (x <= x1) for (let d = 0; d < step && y + d <= y1; d++) if (owns((y + d) * W + x)) on = true;
        if (on) {
          if (from < 0) from = x;
          last = x;
        } else if (from >= 0 && (x - last > bridge || isUpright(x, y, step))) {
          const yb = Math.min(y1 + 1, y + step);
          // The margin stops short of a barline or stem next to the ink
          let l = from;
          let r = last + 1;
          while (l > from - pad && !isUpright(Math.floor(l - 0.5), y, step)) l -= 0.5;
          while (r < last + 1 + pad && !isUpright(Math.floor(r), y, step)) r += 0.5;
          polys.push([
            [l, y - pad],
            [r, y - pad],
            [r, yb + pad],
            [l, yb + pad],
          ]);
          from = -1;
        }
      }
    }
    return polys;
  };

  const emitInk = (kind: PrintedMarkKind, group: Pick<Blob, "x0" | "y0" | "x1" | "y1">[], owns: Owns): PrintedMark => {
    const x0 = Math.min(...group.map((b) => b.x0));
    const x1 = Math.max(...group.map((b) => b.x1));
    const y0 = Math.min(...group.map((b) => b.y0));
    const y1 = Math.max(...group.map((b) => b.y1));
    const covers = (x: number): Run | null => {
      let a = -1;
      let b = -1;
      for (let y = y0; y <= y1; y++) {
        if (owns(y * W + x)) {
          if (a < 0) a = y;
          b = y;
        }
      }
      return a < 0 ? null : { a, b };
    };
    return emit(kind, blobPolys(owns, x0, y0, x1, y1), staffPieces(covers, x0, x1));
  };
  const emitBlobs = (kind: PrintedMarkKind, group: Blob[]): PrintedMark => {
    const ids = new Set(group.map((b) => b.id));
    return emitInk(kind, group, (i) => ids.has(label[i]));
  };

  // Words: blobs sitting side by side on one line of text
  const small = blobs.filter((b) => {
    const h = b.y1 - b.y0 + 1;
    const w = b.x1 - b.x0 + 1;
    return h >= SP * 0.45 && h <= SP * 3.2 && w <= SP * 3.5 && b.n >= SP * SP * 0.04;
  });
  small.sort((a, b) => a.x0 - b.x0);
  const group = new Map<number, Blob[]>();
  const root = small.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let i = 0; i < small.length; i++) {
    for (let j = i + 1; j < small.length; j++) {
      const a = small[i];
      const b = small[j];
      const gap = b.x0 - a.x1;
      if (b.x0 - a.x0 > SP * 5) break;
      if (gap > SP * 0.55) continue;
      const over = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      const hMin = Math.min(a.y1 - a.y0, b.y1 - b.y0);
      if (over < hMin * 0.6) continue;
      root[find(j)] = find(i);
    }
  }
  small.forEach((b, i) => {
    const r = find(i);
    const g = group.get(r);
    if (g) g.push(b);
    else group.set(r, [b]);
  });

  interface Sign {
    kind: PrintedMarkKind;
    group: Blob[];
    h: number;
    aligned: boolean;
    text: string;
    x: number;
    y: number;
  }
  const signs: Sign[] = [];
  // Printed words: "Viol.", "Fl.", "cresc.", tempo text
  const words = [...group.values()]
    .filter((g) => g.length >= 2)
    .map((g) => ({
      g,
      x1: Math.max(...g.map((b) => b.x1)),
      y0: Math.min(...g.map((b) => b.y0)),
      y1: Math.max(...g.map((b) => b.y1)),
    }));
  for (const g of group.values()) {
    const x0 = Math.min(...g.map((b) => b.x0));
    const x1 = Math.max(...g.map((b) => b.x1));
    const y0 = Math.min(...g.map((b) => b.y0));
    const y1 = Math.max(...g.map((b) => b.y1));
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const xm = (x0 + x1) / 2;
    const ym = (y0 + y1) / 2;
    if (h < SP * 0.6 || h > SP * 2.6 || w > SP * 3.2) continue;
    const { s, d } = staffNear(xm, ym);
    if (d > s.sp * 7.5 || xm < s.x0 + s.sp * 3.2 || xm > s.x1) continue;
    const ids = new Set(g.map((b) => b.id));
    const at = (x: number, y: number) => (ids.has(label[(y + y0) * W + x + x0]) ? 1 : 0);
    const aligned = notes.some((n) => Math.abs(n.x - xm) < SP * 1.15 && Math.abs(n.y - ym) < SP * 9);

    if (g.length === 1 && d > 0) {
      const bow = bowingShape(at, w, h, SP);
      if (bow) {
        signs.push({ kind: "bowing", group: g, h, aligned, text: "", x: xm, y: ym });
        continue;
      }
    }
    // Signs in the middle of the staff are rests and notes
    const t0 = s.top(xm);
    if (Math.min(y1, t0 + 4 * s.sp) - Math.max(y0, t0) > h * 0.45) continue;
    // "Viol. I", "Clar. II": a label, not a string number
    if (words.some((q) => q.g !== g && x0 - q.x1 > -SP * 0.2 && x0 - q.x1 < SP * 1.3 && Math.min(y1, q.y1) - Math.max(y0, q.y0) > h * 0.6)) continue;
    const vec = normalizeGlyph(at, w, h);
    const read = { digit: "", italic: "", roman: "", other: "" };
    const score = { digit: -1, italic: -1, roman: -1, other: -1 };
    for (const t of templates) {
      const ratio = w / h / t.aspect;
      if (ratio < 0.62 || ratio > 1.6) continue;
      let dot = 0;
      for (let i = 0; i < vec.length; i++) dot += vec[i] * t.data[i];
      dot -= Math.abs(Math.log(ratio)) * 0.12;
      if (dot > score[t.kind]) {
        score[t.kind] = dot;
        read[t.kind] = t.text;
      }
    }
    // "I" looks the same upside down; "1" doesn't
    if (read.roman === "I") {
      let same = 0;
      for (let i = 0; i < vec.length; i++) same += vec[i] * vec[vec.length - 1 - i];
      if (same < 0.93) score.roman = -1;
      else score.digit = Math.min(score.digit, score.roman - 0.02);
    }
    const best = Math.max(score.digit, score.italic, score.roman);
    if (best < 0.7 || score.other > best + 0.005) continue;
    if (score.roman === best && h < SP * 1.9) signs.push({ kind: "string", group: g, h, aligned, text: read.roman, x: xm, y: ym });
    else if (g.length <= 2 && h <= SP * 2.1) {
      const upright = score.digit >= best - 0.01;
      signs.push({
        kind: upright ? "fingering" : "number",
        group: g,
        h,
        aligned,
        text: upright ? read.digit : read.italic,
        x: xm,
        y: ym,
      });
    }
  }

  // Bar counts: 1, 2, 3… with a barline between each number and the next
  const digits = signs.filter((q) => q.kind === "fingering" || q.kind === "number").sort((a, b) => a.x - b.x);
  const counted = new Set<Sign>();
  for (const first of digits) {
    const chain = [first];
    for (const q of digits) {
      const prev = chain[chain.length - 1];
      if (q.x <= prev.x || Math.abs(q.y - first.y) > SP * 0.9 || Math.abs(q.h - first.h) > SP * 0.3) continue;
      const { s } = staffNear(q.x, q.y);
      const crossed = bars.filter((b) => b.s === s && b.x > prev.x && b.x < q.x).length;
      if (crossed === 0) continue;
      if (crossed > 1 || Number(q.text) !== Number(prev.text) + 1) break;
      chain.push(q);
    }
    if (chain.length >= 3) chain.forEach((q) => counted.add(q));
  }

  // Fingerings on a page share one size; rest counts and bar counts are set larger
  const heights = signs
    .filter((q) => q.kind === "fingering" && q.aligned && !counted.has(q))
    .map((q) => q.h)
    .sort((a, b) => a - b);
  const usual = heights[heights.length >> 1] ?? SP;
  for (const q of signs) {
    let kind = q.kind;
    if (kind === "fingering") {
      const sameSize = heights.length >= 4 && Math.abs(q.h - usual) < usual * 0.1;
      if (counted.has(q) || q.h > usual * 1.18 || q.h > SP * 1.6 || !(q.aligned || sameSize)) kind = "number";
    }
    if (kind === "string" && !q.aligned) {
      // Keep a numeral that has a dynamic or a fingering of its own note beside it
      if (!signs.some((o) => o !== q && Math.abs(o.x - q.x) < SP && Math.abs(o.y - q.y) < SP * 9)) continue;
    }
    const mark = emitBlobs(kind, q.group);
    marks.push(mark);
    const [l, t, r, b] = [mark.x * W, mark.y * H, mark.x2 * W, mark.y2 * H];
    found.push({
      mark,
      polys: [
        [
          [l, t],
          [r, t],
          [r, b],
          [l, b],
        ],
      ],
    });
  }

  // --- One sign at a time, for the reader's own clicks ---
  const curves = loose.map((c) => outlineOf(extend(c))).filter((o) => o.polys.length > 0);
  label = new Int32Array(0); // 30 MB a page: not needed once the marks are written out
  /** A curve cut by barlines or stems goes on behind them: collect the parts on either side. */
  const acrossStrokes = (first: Inked): Inked[] => {
    const parts = [first];
    if (!isThin(first)) return parts;
    for (const dir of [-1, 1] as const) {
      let end = first;
      for (let hop = 0; hop < 4; hop++) {
        const x0 = dir === 1 ? end.x1 : end.x0;
        const r0 = spanAt(end, x0);
        const back = spanAt(end, x0 - dir * Math.min(end.x1 - end.x0, Math.round(SP * 0.5)));
        if (!r0 || !back) break;
        const y0 = (r0.a + r0.b) / 2;
        const slope = (y0 - (back.a + back.b) / 2) / Math.max(1, Math.min(end.x1 - end.x0, Math.round(SP * 0.5)));
        let crossed = false;
        let next: Inked | null = null;
        for (let k = 1; k <= SP * 0.8 && !next; k++) {
          const x = x0 + dir * k;
          if (x < 1 || x >= W - 1) break;
          const y = Math.round(y0 + slope * k);
          for (const d of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
            const i = (y + d) * W + x;
            if (upright[i]) crossed = true;
            else if (crossed && bare[i]) {
              const f = flood(i);
              // Specks along the stroke are not the curve
              if (f && f.x1 - f.x0 >= SP * 0.6) next = f;
              break;
            }
          }
        }
        if (!next || !isThin(next) || parts.some((f) => f.x0 === next?.x0 && f.y0 === next?.y0)) break;
        // Turning back on itself behind a stem: that is the next tie, not the same one
        const n0 = spanAt(next, dir === 1 ? next.x0 : next.x1);
        const step = Math.min(next.x1 - next.x0, Math.round(SP * 0.5));
        const n1 = spanAt(next, dir === 1 ? next.x0 + step : next.x1 - step);
        const onward = n0 && n1 ? (n1.a + n1.b - n0.a - n0.b) / 2 / Math.max(1, step) : slope;
        if (slope * onward < 0 && Math.abs(slope - onward) > 0.45) break;
        parts.push(next);
        end = next;
      }
    }
    return parts;
  };

  /** Distance from a point to an outline; 0 inside it. */
  const distanceTo = (poly: [number, number][], x: number, y: number) => {
    let inside = false;
    let d = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xa, ya] = poly[i];
      const [xb, yb] = poly[j];
      if (ya > y !== yb > y && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) inside = !inside;
      const len = (xb - xa) ** 2 + (yb - ya) ** 2;
      const t = len > 0 ? Math.max(0, Math.min(1, ((x - xa) * (xb - xa) + (y - ya) * (yb - ya)) / len)) : 0;
      d = Math.min(d, Math.hypot(x - xa - t * (xb - xa), y - ya - t * (yb - ya)));
    }
    return inside ? 0 : d;
  };

  const pickAt = (nx: number, ny: number): PrintedMark | null => {
    const cx = Math.round(nx * W);
    const cy = Math.round(ny * H);
    const reach = Math.round(SP * 0.7);
    let hit = -1;
    let bestD = Infinity;
    let ink1: Inked | null = null;
    const specks = new Set<number>();
    // Nearest ink that isn't a speck left along a barline, a stem or a staff line
    for (let pass = 0; pass < 12; pass++) {
      hit = -1;
      bestD = Infinity;
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 1 || y < 0 || x >= W - 1 || y >= H) continue;
          const d = dx * dx + dy * dy;
          const i = y * W + x;
          if (d < bestD && bare[i] && !upright[i] && !specks.has(i)) {
            bestD = d;
            hit = i;
          }
        }
      }
      ink1 = hit >= 0 ? flood(hit) : null;
      if (!ink1) break;
      const { x0, y0, y1, own, touching } = ink1;
      const onLine = staves.some((s) => s.lineYs.some((ys) => ys[x0] >= y0 - LT - 1 && ys[x0] <= y1 + LT + 1));
      if (own.size > SP * SP * (touching > 0 ? 0.12 : 0.06) || (touching === 0 && !onLine)) break;
      ink1.own.forEach((i) => specks.add(i));
      ink1 = null;
      hit = -1;
      bestD = Infinity;
    }

    // A mark that was already found, unless other ink is closer to the click
    let known: PrintedMark | null = null;
    let knownD = Math.min(reach, Math.sqrt(bestD) + 1);
    for (const f of found) {
      for (const poly of f.polys) {
        const d = distanceTo(poly, cx, cy);
        if (d < knownD) {
          knownD = d;
          known = f.mark;
        }
      }
    }
    if (known) return known;

    // A curve first: it often touches notes and barlines, so its connected ink is no guide
    let curve: (typeof curves)[number] | null = null;
    let curveD = Math.min(reach, Math.sqrt(bestD) + SP * 0.15);
    for (const o of curves) {
      if (cx < o.c.xs[0] - reach || cx > o.c.xs[o.c.xs.length - 1] + reach) continue;
      o.c.xs.forEach((x, k) => {
        const r = o.c.runs[k];
        const d = Math.hypot(x - cx, cy < r.a ? r.a - cy : cy > r.b ? cy - r.b : 0);
        if (d < curveD) {
          curveD = d;
          curve = o;
        }
      });
    }
    const at = ink1;
    const word = at
      ? small.findIndex((b) => b.x0 === at.x0 && b.x1 === at.x1 && b.y0 === at.y0 && b.y1 === at.y1)
      : -1;
    const taken = curve as (typeof curves)[number] | null;
    const joined = ink1 && word < 0 ? acrossStrokes(ink1) : [];
    if (taken && word < 0) {
      const { xs } = taken.c;
      const reachOfInk = joined.length > 0 ? Math.max(...joined.map((f) => f.x1)) - Math.min(...joined.map((f) => f.x0)) : 0;
      // The traced curve, unless the ink itself goes on further as a thin line
      if (joined.length < 2 || xs[xs.length - 1] - xs[0] >= reachOfInk * 0.95) {
        return emit("picked", taken.polys, staffPieces((x) => taken.byX.get(x) ?? null, xs[0], xs[xs.length - 1]));
      }
    }
    if (!ink1) return null;
    // Part of a notehead, cut off by its stem or a staff line
    const nearNote = notes.some(
      (q) => q.x > ink1.x0 - SP * 0.3 && q.x < ink1.x1 + SP * 0.3 && q.y > ink1.y0 - SP * 0.3 && q.y < ink1.y1 + SP * 0.3
    );
    if (nearNote && ink1.touching > 0 && joined.length < 2 && ink1.x1 - ink1.x0 < SP * 1.7 && ink1.y1 - ink1.y0 < SP * 1.5) return null;
    // Worn print leaves pieces of the staff lines themselves
    let onLine = 0;
    let columns = 0;
    for (const f of joined) {
      const lines = staves.flatMap((s) => s.lineYs).filter((ys) => ys[f.x0] > f.y0 - SP && ys[f.x0] < f.y1 + SP);
      // Every few columns is plenty, and keeps hovering quick over long shapes
      const step = Math.max(1, Math.floor((f.x1 - f.x0) / 40));
      for (let x = f.x0; x <= f.x1; x += step) {
        const r = spanAt(f, x);
        if (!r) continue;
        columns++;
        const y = (r.a + r.b) / 2;
        if (r.b - r.a < LT * 2.5 && lines.some((ys) => Math.abs(y - ys[x]) <= LT * 0.5 + 1)) onLine++;
      }
    }
    const onStaffLine = columns > 0 && onLine > columns * 0.75;
    if (onStaffLine) return null;
    // ...also where the line has drifted from where it should be: long, straight and along the
    // staff for most of its length (a rest hanging from it or a crumb of ink doesn't change that)
    if (joined.length > 0) {
      const left = Math.min(...joined.map((f) => f.x0));
      const right = Math.max(...joined.map((f) => f.x1));
      const w = right - left;
      if (w > SP * 3) {
        const pts: [number, number, number][] = [];
        for (let k = 0; k <= 90; k++) {
          const x = Math.round(left + (w * k) / 90);
          const f = joined.find((q) => x >= q.x0 && x <= q.x1);
          const r = f ? spanAt(f, x) : null;
          if (r) pts.push([x, (r.a + r.b) / 2, r.b - r.a]);
        }
        const middle = (q: number[]) => [...q].sort((u, v) => u - v)[q.length >> 1];
        const third = Math.floor(pts.length / 3);
        if (third > 2) {
          const [p, q] = [pts.slice(0, third), pts.slice(-third)];
          const [xa, ya] = [middle(p.map((v) => v[0])), middle(p.map((v) => v[1]))];
          const [xb, yb] = [middle(q.map((v) => v[0])), middle(q.map((v) => v[1]))];
          const straight = pts.filter(
            ([x, y, h]) => h < LT * 2.5 && Math.abs(y - ya - ((yb - ya) * (x - xa)) / (xb - xa)) < SP * 0.15
          ).length;
          const xm = (xa + xb) / 2;
          const along = staves.some((s) => {
            const k = ((ya + yb) / 2 - s.top(xm)) / s.sp;
            // Where ledger lines were read as a staff line, the real one lies a step outside
            const spare = w > SP * 6 && Math.abs(yb - ya) < SP * 0.15 ? 1 : 0;
            return k > -0.4 - spare && k < 4.4 + spare && Math.abs(k - Math.round(k)) < 0.4;
          });
          if (along && straight > pts.length * 0.8) return null;
        }
      }
    }
    // A short level line on a stem is a ledger line
    if (word < 0 && ink1.touching > 0) {
      const left = Math.min(...joined.map((f) => f.x0));
      const right = Math.max(...joined.map((f) => f.x1));
      const centre = (from: number, to: number) => {
        const ys: number[] = [];
        for (let x = Math.round(from); x <= to; x++) {
          for (const f of joined) {
            const r = x >= f.x0 && x <= f.x1 ? spanAt(f, x) : null;
            if (r) ys.push((r.a + r.b) / 2);
          }
        }
        return ys.length > 0 ? ys.reduce((p, v) => p + v, 0) / ys.length : null;
      };
      const w = right - left;
      const c = [centre(left, left + w * 0.2), centre(left + w * 0.35, left + w * 0.65), centre(right - w * 0.2, right)];
      const seen = c.filter((v): v is number => v !== null);
      const level = Math.max(...seen) - Math.min(...seen) < SP * 0.14;
      if (level && w < SP * 4 && joined.every(isThin)) return null;
    }
    if (word < 0) {
      // Noteheads, beams and flags hang on a stem; a note without one still isn't a sign to remove
      if (joined.some((f) => f.touching > SP * 0.9 || (f.touching > SP * 0.5 && !isThin(f)))) return null;
      const note = notes.some((q) => joined.some((f) => q.x > f.x0 && q.x < f.x1 && q.y > f.y0 && q.y < f.y1 && !isThin(f)));
      if (note) return null;
      const x0 = Math.min(...joined.map((f) => f.x0));
      const x1 = Math.max(...joined.map((f) => f.x1));
      if (x1 - x0 > SP * 1.3 && joined.every(isThin)) {
        // A curve: outline it as one, not row by row
        const c: Curve = { xs: [], runs: [] };
        for (let x = x0; x <= x1; x++) {
          const r = joined.map((f) => (x >= f.x0 && x <= f.x1 ? spanAt(f, x) : null)).find((v) => v !== null);
          if (!r) continue;
          c.xs.push(x);
          c.runs.push(r);
        }
        const o = outlineOf(c);
        if (o.polys.length > 0) return emit("picked", o.polys, staffPieces((x) => o.byX.get(x) ?? null, x0, x1));
      }
      return emitInk("picked", joined, (i) => joined.some((f) => f.own.has(i)));
    }
    if (ink1.touching > SP * 0.5) return null;
    const parts = (group.get(find(word)) ?? [small[word]]).map((b) => {
      for (let y = b.y0; y <= b.y1; y++) {
        const i = y * W + b.x0;
        if (bare[i] && !upright[i]) {
          const f = flood(i);
          if (f && f.x0 === b.x0 && f.x1 === b.x1 && f.y0 === b.y0) return f;
        }
      }
      return null;
    });
    const whole = parts.filter((f): f is NonNullable<typeof f> => f !== null && f.touching <= SP * 0.5);
    if (!whole.some((f) => f.own.has(hit))) whole.push(ink1);
    return emitInk("picked", whole, (i) => whole.some((f) => f.own.has(i)));
  };

  return { marks, pickAt };
}

/** ⊓ (flat top, two legs) or ∨ (two strokes meeting at the bottom). */
function bowingShape(
  at: (x: number, y: number) => number,
  w: number,
  h: number,
  sp: number
): "down" | "up" | null {
  if (w < sp * 0.5 || w > sp * 1.9 || h < sp * 0.6 || h > sp * 2.3) return null;
  const row = (f: number) => {
    const y = Math.min(h - 1, Math.floor(f * h));
    const runs: [number, number][] = [];
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      const a = x;
      while (x + 1 < w && at(x + 1, y)) x++;
      runs.push([a / w, (x + 1) / w]);
    }
    return runs;
  };
  const span = (r: [number, number][]) => (r.length ? r[r.length - 1][1] - r[0][0] : 0);
  const ink = (r: [number, number][]) => r.reduce((s, [a, b]) => s + b - a, 0);

  // Down-bow
  const low = [0.55, 0.7, 0.85].map(row);
  const top = Math.max(...[0.04, 0.1, 0.16, 0.22].map((f) => ink(row(f))));
  if (
    w / h > 0.6 &&
    w / h < 1.9 &&
    top > 0.85 &&
    low.every((r) => r.length === 2 && r[0][0] < 0.14 && r[1][1] > 0.86 && r[1][0] - r[0][1] > 0.45)
  ) {
    return "down";
  }
  // Up-bow
  const r1 = row(0.12);
  const r2 = row(0.4);
  const r3 = row(0.65);
  const r4 = row(0.93);
  if (
    w / h > 0.3 &&
    w / h < 1.15 &&
    r1.length === 2 &&
    r2.length === 2 &&
    r4.length === 1 &&
    span(r1) > 0.72 &&
    span(r2) < span(r1) - 0.1 &&
    span(r3) < span(r2) - 0.08 &&
    span(r4) < 0.5 &&
    Math.abs((r4[0][0] + r4[0][1]) / 2 - 0.5) < 0.2
  ) {
    return "up";
  }
  return null;
}

/**
 * Reads pencilled down-bows, up-bows and slurs. Each sign is a simple line drawing, so the ideal
 * shape is laid over the handwriting: it has to run along the ink everywhere, and leave no ink over.
 * Anything that fits nothing well is left as pencil: a missed sign costs less than a wrong one.
 * Pure functions on bitmaps; no canvas, so it runs in a worker.
 */

export type BowSign = "down_bow" | "up_bow" | "slur";

export interface SignRead {
  type: BowSign;
  /** Centre of a bow sign, or the left end of a slur, in pixels of the bitmap */
  x: number;
  y: number;
  /** Right end of a slur */
  x2?: number;
  y2?: number;
  /** Slur only: how far the middle control point sits from the line between the ends (negative = arch) */
  bulge?: number;
  /** 0 = perfect fit, 1 = only just accepted */
  doubt: number;
}

/** Page width, in pixels, that the sizes below are meant for */
export const SIGN_WIDTH = 1800;

/** A long slur drawn by hand wanders this far (of its length) from the curve it stands for */
const HAND = 0.03;

type Point = [number, number];

/** How well a line drawing explains the ink: share of ink off the line, and share of the line without ink. */
function fit(path: Point[], ink: Point[], bit: Uint8Array, w: number, h: number, half: number, slack = 0.022) {
  let length = 0;
  for (let i = 1; i < path.length; i++) length += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  const reach = half + Math.max(2, length * slack);
  let off = 0;
  let looked = 0;
  // A long slur has thousands of pixels; a sample says the same
  for (let k = 0, every = Math.max(1, Math.floor(ink.length / 600)); k < ink.length; k += every) {
    const [x, y] = ink[k];
    looked++;
    let best = Infinity;
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1];
      const dx = path[i][0] - ax;
      const dy = path[i][1] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
      if (d < best) best = d;
    }
    if (best > reach * reach) off++;
  }
  let gaps = 0;
  let steps = 0;
  let worst = 0;
  const r = Math.max(2, Math.round(half * 0.8));
  for (let i = 1; i < path.length; i++) {
    const n = Math.max(1, Math.round(Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]) / 2));
    const before = gaps;
    for (let k = 0; k < n; k++) {
      const x = Math.round(path[i - 1][0] + ((path[i][0] - path[i - 1][0]) * k) / n);
      const y = Math.round(path[i - 1][1] + ((path[i][1] - path[i - 1][1]) * k) / n);
      steps++;
      let hit = false;
      for (let Y = Math.max(0, y - r); Y <= Math.min(h - 1, y + r) && !hit; Y++)
        for (let X = Math.max(0, x - r); X <= Math.min(w - 1, x + r); X++)
          if (bit[Y * w + X]) {
            hit = true;
            break;
          }
      if (!hit) gaps++;
    }
    worst = Math.max(worst, (gaps - before) / n);
  }
  return { off: off / looked, gap: gaps / steps, /** the stroke with the least ink */ worst };
}

const arc = (a: Point, c: Point, b: Point): Point[] =>
  Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    return [
      (1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0],
      (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1],
    ];
  });

/**
 * Reads one mark. `bit`: its ink, `w`×`h` pixels, at a page width of SIGN_WIDTH.
 * `pieces`: the ink is several pieces being tried as one slur, so there may be gaps in it.
 */
export function readSign(bit: Uint8Array, w: number, h: number, pieces = false): SignRead | null {
  const ink: Point[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bit[y * w + x]) ink.push([x, y]);
  if (ink.length < 60) return null;

  /** The ink furthest in a direction, averaged a little so one stray pixel doesn't decide */
  const tip = (dx: number, dy: number, part: (x: number, y: number) => boolean = () => true): Point | null => {
    const l = ink.filter(([x, y]) => part(x, y));
    if (l.length < 6) return null;
    let far = -Infinity;
    for (const [x, y] of l) far = Math.max(far, x * dx + y * dy);
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const [x, y] of l)
      if (x * dx + y * dy > far - 3) {
        sx += x;
        sy += y;
        n++;
      }
    return [sx / n, sy / n];
  };
  const bend = (p: Point[]) => {
    let l = 0;
    for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    return Math.max(1.5, Math.min(9, ink.length / Math.max(1, l) / 2));
  };
  const found: SignRead[] = [];
  const judge = (read: Omit<SignRead, "doubt">, path: Point[], maxOff: number, maxGap: number) => {
    const { off, gap, worst } = fit(path, ink, bit, w, h, bend(path), read.type === "slur" ? HAND : undefined);
    // A bow sign needs every one of its strokes
    const doubt = Math.max(off / maxOff, gap / maxGap, read.type === "slur" ? 0 : worst / 0.4);
    if (doubt <= 1) found.push({ ...read, doubt });
  };

  const bowSize = !pieces && h >= 27 && h <= 95 && w >= 16 && w <= 90 && w / h > 0.32 && w / h < 1.45;
  if (bowSize) {
    // ∨: two strokes meeting at the bottom, the left one often shorter
    const low = tip(0, 1);
    if (low) {
      const l = tip(-0.5, -1, (x, y) => x < low[0] - 1 && y < low[1] - h * 0.3);
      const r = tip(0.5, -1, (x, y) => x > low[0] + 1 && y < low[1] - h * 0.3);
      if (
        l &&
        r &&
        low[0] > w * 0.14 &&
        low[0] < w * 0.8 &&
        r[0] - l[0] > w * 0.5 &&
        low[1] - l[1] > h * 0.4 &&
        low[1] - r[1] > h * 0.6
      )
        judge({ type: "up_bow", x: w / 2, y: h / 2 }, [l, low, r], 0.12, 0.12);
    }
    // ⊓: two legs, and a top joining them
    const fl = tip(-0.15, 1, (x) => x < w * 0.45);
    const fr = tip(0.15, 1, (x) => x > w * 0.55);
    const cl = tip(-1, -0.9, (x) => x < w * 0.6);
    const cr = tip(1, -0.9, (x) => x > w * 0.4);
    if (fl && fr && cl && cr && cr[0] - cl[0] > w * 0.35 && Math.abs(cr[1] - cl[1]) < h * 0.28) {
      const left = fl[1] - cl[1];
      const right = fr[1] - cr[1];
      // Legs stand apart at the foot, with paper between them
      const y0 = Math.round(h * 0.5);
      const y1 = Math.round(Math.min(fl[1], fr[1]) - 1);
      let open = 0;
      for (let y = y0; y <= y1; y++) {
        let gap = 0;
        for (let x = Math.round(Math.min(fl[0], cl[0])); x <= Math.max(fr[0], cr[0]); x++) if (!bit[y * w + x]) gap++;
        if (gap > w * 0.18) open++;
      }
      if (left > h * 0.48 && right > h * 0.48 && fr[0] - fl[0] > w * 0.35 && y1 > y0 && open / (y1 - y0 + 1) > 0.6)
        judge({ type: "down_bow", x: w / 2, y: h / 2 }, [fl, cl, cr, fr], 0.14, 0.14);
    }
  }

  // Slur: one even line between two ends, curving one way
  const small = w < 45;
  if (small ? found.length === 0 && w >= 26 && w / h > 0.8 : w / h > 1.12) {
    for (const way of [1, -1]) {
      const a = tip(-1, 0.35 * way);
      const b = tip(1, 0.35 * way);
      if (!a || !b || b[0] - a[0] < w * 0.75) continue;
      const chord = b[0] - a[0];
      // A small one has to come down at both ends, or any scrap of a longer line would do
      const top = tip(0, -way);
      if (small && (!top || Math.min((a[1] - top[1]) * way, (b[1] - top[1]) * way) < chord * 0.16)) continue;
      let best: { p: Point[]; bulge: number; cost: number } | null = null;
      for (const lean of small ? [-0.4, -0.2, 0, 0.2, 0.4] : [-0.25, -0.12, 0, 0.12, 0.25])
        for (let k = 1; k <= 14; k++) {
          const bulge = -way * (h * 2.2 * k) / 14;
          const p = arc(a, [(a[0] + b[0]) / 2 + lean * chord, (a[1] + b[1]) / 2 + bulge], b);
          const f = fit(p, ink, bit, w, h, bend(p), HAND);
          const cost = f.off + f.gap;
          if (!best || cost < best.cost) best = { p, bulge, cost };
        }
      if (!best || Math.abs(best.bulge) / 2 < Math.max(3, chord * 0.02)) continue;
      judge({ type: "slur", x: a[0], y: a[1], x2: b[0], y2: b[1], bulge: best.bulge }, best.p, pieces ? 0.07 : 0.12, pieces ? 0.34 : 0.12);
    }
  }
  found.sort((p, q) => p.doubt - q.doubt);
  // Two readings that fit about equally well are no reading
  if (found.length > 1 && found[1].type !== found[0].type && found[1].doubt - found[0].doubt < 0.15) return null;
  return found[0] ?? null;
}

/** The pixels of a mark's outline (thousandths of its own box), holes left open. */
export function maskBitmap(mask: string, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const edges: [number, number, number, number][] = [];
  for (const loop of mask.split("Z")) {
    const p = [...loop.matchAll(/(-?\d+) (-?\d+)/g)].map((m): Point => [(Number(m[1]) / 1000) * w, (Number(m[2]) / 1000) * h]);
    for (let i = 0; i < p.length; i++) {
      const q = p[(i + 1) % p.length];
      if (p[i][1] !== q[1]) edges.push([...p[i], ...q]);
    }
  }
  for (let y = 0; y < h; y++) {
    const c = y + 0.5;
    const cuts: number[] = [];
    for (const [ax, ay, bx, by] of edges) if (ay <= c !== by <= c) cuts.push(ax + ((c - ay) / (by - ay)) * (bx - ax));
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2)
      for (let x = Math.max(0, Math.round(cuts[i])); x < Math.min(w, Math.round(cuts[i + 1])); x++) out[y * w + x] = 1;
  }
  return out;
}

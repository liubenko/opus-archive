/**
 * An empty page of music whose staff lines behave like strings: they bend
 * towards a hand, ring when plucked and settle. Drawn on a canvas in sheet
 * units (the page is SHEET_W wide), so any size of page looks the same.
 */

export const SHEET_W = 250;
/** Height of an A4 page in sheet units */
export const SHEET_H = (SHEET_W * 297) / 210;

const PAPER = "#f3efe6";
const INK = "#161411";
const INK_SOFT = "#6b645a";
const LINE = [190, 180, 160];
const GOLD = [180, 134, 54];

const LEFT = 24;
const RIGHT = SHEET_W - 24;
const SPACE = 5.2;
const STAVES = [92, 136, 180, 224, 268];
/** A ring dies away to a twentieth in this many seconds */
const SETTLE = 1.1;

export type Clef = "treble" | "alto" | "bass";

export const clefOfPart = (part: string): Clef =>
  /viola\b|alto/i.test(part) ? "alto" : /cello|bass|bassoon|trombone|tuba|timpani/i.test(part) ? "bass" : "treble";

interface Line {
  y: number;
  /** How far it swings now, in sheet units */
  amp: number;
  phase: number;
}

export interface SheetText {
  title: string;
  subtitle: string;
  clef: Clef;
  serif: string;
}

export class StaffStrings {
  private lines: Line[] = STAVES.flatMap((top) => [0, 1, 2, 3, 4].map((i) => ({ y: top + i * SPACE, amp: 0, phase: 0 })));
  /** Where a hand or a dragged file pulls the lines to, and how strongly (0–1) */
  private pull = { x: 0, y: 0, now: 0, to: 0 };

  /** Pull the lines towards a point of the sheet; null lets them go */
  pullTo(at: { x: number; y: number } | null) {
    if (at) {
      this.pull.x = at.x;
      this.pull.y = at.y;
    } else if (this.pull.to > 0) {
      // Let go, they spring back
      for (const l of this.lines) l.amp = Math.max(l.amp, Math.abs(this.bend(l.y, this.pull.x)) * 0.8);
    }
    this.pull.to = at ? 1 : 0;
  }

  /** The hand moved from one height to another: every line between them is plucked */
  strum(y0: number, y1: number) {
    for (const l of this.lines) {
      if ((y0 - l.y) * (y1 - l.y) < 0) {
        l.amp = Math.min(4, Math.max(l.amp, 1.4 + Math.abs(y1 - y0) * 0.22));
        l.phase = y1 > y0 ? 0 : Math.PI;
      }
    }
  }

  pluck(index: number, amp = 1.3) {
    const l = this.lines[index % this.lines.length];
    if (l) l.amp = Math.max(l.amp, amp);
  }

  /** All at once, hardest where the file went in */
  ring(y: number) {
    for (const l of this.lines) {
      l.amp = 2.2 + 3 * Math.exp(-(((l.y - y) / 70) ** 2));
      l.phase = Math.abs(l.y - y) / 16;
    }
  }

  get count() {
    return this.lines.length;
  }

  step(dt: number) {
    const fade = Math.pow(0.05, dt / SETTLE);
    for (const l of this.lines) {
      l.amp = l.amp < 0.06 ? 0 : l.amp * fade;
      l.phase += dt * 40;
    }
    this.pull.now += (this.pull.to - this.pull.now) * Math.min(1, dt * 12);
    if (Math.abs(this.pull.now - this.pull.to) < 0.005) this.pull.now = this.pull.to;
  }

  /** Nothing moves, so nothing needs drawing again */
  get still() {
    return this.pull.now === this.pull.to && this.lines.every((l) => l.amp === 0);
  }

  private bend(y: number, x: number) {
    const { x: px, y: py, now } = this.pull;
    if (!now) return 0;
    const near = Math.exp(-(((y - py) / 46) ** 2) - ((x - px) / 58) ** 2);
    return (py - y) * 0.42 * near * now;
  }

  /** Paper, title, clefs and lines, at the origin, SHEET_W wide */
  draw(g: CanvasRenderingContext2D, text: SheetText, height = SHEET_H) {
    g.fillStyle = PAPER;
    g.fillRect(0, 0, SHEET_W, height);

    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.fillStyle = INK;
    fitText(g, text.title, SHEET_W / 2, 48, SHEET_W - 40, (px) => `500 ${px}px ${text.serif}`, 21);
    g.fillStyle = INK_SOFT;
    fitText(g, text.subtitle, SHEET_W / 2, 66, SHEET_W - 44, (px) => `${px}px ${text.serif}`, 10.5);

    for (const l of this.lines) {
      const heat = Math.min(1, l.amp / 2.4);
      g.strokeStyle = `rgb(${LINE.map((c, i) => Math.round(c + (GOLD[i] - c) * heat)).join(",")})`;
      g.lineWidth = 0.75 + heat * 0.35;
      g.beginPath();
      for (let k = 0; k <= 32; k++) {
        const u = k / 32;
        const x = LEFT + u * (RIGHT - LEFT);
        // Held at both ends; a second partial keeps it from looking like a skipping rope
        const swing = Math.sin(Math.PI * u) * Math.sin(l.phase) + 0.28 * Math.sin(2 * Math.PI * u) * Math.sin(l.phase * 2.03);
        const held = Math.min(1, 6 * u, 6 * (1 - u));
        g.lineTo(x, l.y + swing * l.amp + this.bend(l.y, x) * held);
      }
      g.stroke();
    }
    g.lineWidth = 0.75;
    g.strokeStyle = g.fillStyle = "#a79d8a";
    for (const top of STAVES) {
      for (const x of [LEFT, RIGHT]) {
        g.beginPath();
        g.moveTo(x, top - 0.4);
        g.lineTo(x, top + 4 * SPACE + 0.4);
        g.stroke();
      }
      drawClef(g, text.clef, LEFT + 11, top);
    }
  }
}

/** Shrinks to fit, then shortens */
function fitText(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  max: number,
  font: (px: number) => string,
  size: number
) {
  let px = size;
  g.font = font(px);
  while (px > size * 0.68 && g.measureText(text).width > max) {
    px -= 0.5;
    g.font = font(px);
  }
  let t = text;
  while (t.length > 4 && g.measureText(t).width > max) t = `${t.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
  g.fillText(t, x, y);
}

/** Clefs as strokes, in staff spaces around the line they name; no music font needed */
function drawClef(g: CanvasRenderingContext2D, clef: Clef, x: number, top: number) {
  const dot = (cx: number, cy: number, r: number) => {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
  };
  g.save();
  g.translate(x, top + SPACE * (clef === "treble" ? 3 : clef === "bass" ? 1 : 2));
  g.scale(SPACE, SPACE);
  g.lineCap = "round";
  g.lineJoin = "round";
  if (clef === "treble") {
    g.lineWidth = 0.24;
    g.stroke(
      new Path2D(
        "M0.1 0.45C-0.65 0.4 -0.6 -0.7 0.2 -0.72C1.2 -0.72 1.2 1.02 0 1.02C-1.5 1.02 -1.6 -0.8 -0.45 -1.95C0.45 -2.85 0.72 -3.5 0.5 -4.2C0.15 -4.75 -0.35 -4 -0.2 -3L0.45 1.95C0.55 2.9 -0.65 2.95 -0.7 2.25"
      )
    );
    dot(-0.45, 2.2, 0.28);
  } else if (clef === "bass") {
    g.lineWidth = 0.3;
    g.stroke(new Path2D("M-0.95 0.05C-1.05 -1.25 0.95 -1.35 0.95 0.2C0.95 1.45 0 2.25 -1.1 2.75"));
    dot(-0.72, 0.1, 0.36);
    dot(1.55, -0.5, 0.17);
    dot(1.55, 0.5, 0.17);
  } else {
    g.fillRect(-1.25, -2, 0.42, 4);
    g.fillRect(-0.65, -2, 0.13, 4);
    g.lineWidth = 0.26;
    const half = new Path2D("M-0.45 0C-0.1 -0.1 0 -0.4 0.05 -0.75C0.4 -0.25 1.15 -0.45 1.15 -1.2C1.15 -2.05 0.1 -2.1 0 -1.55");
    g.stroke(half);
    g.scale(1, -1);
    g.stroke(half);
  }
  g.restore();
}

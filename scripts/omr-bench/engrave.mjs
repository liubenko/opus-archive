/**
 * Synthetic score engraver for OMR benchmarking.
 * Draws pages with known ground truth (staves, clefs, key signatures, notes, accidentals,
 * stems, beams, ledger lines, barlines) using @napi-rs/canvas + the macOS "Apple Symbols" font.
 */
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";

const SYMBOL_FONT = "/System/Library/Fonts/Apple Symbols.ttf";
GlobalFonts.registerFromPath(SYMBOL_FONT, "AppleSymbols");

// diatonic index = octave * 7 + step (C=0 … B=6)
export const CLEF_BOTTOM = { bass: 18, tenor: 22, alto: 24, treble: 30 };
const STEP_SEMI = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];
// staff slot (0 = bottom line) of each key-signature accidental, per clef
const KEY_SLOTS = {
  treble: { sharp: [8, 5, 9, 6, 3, 7, 4], flat: [4, 7, 3, 6, 2, 5, 1] },
  bass: { sharp: [6, 3, 7, 4, 1, 5, 2], flat: [2, 5, 1, 4, 0, 3, -1] },
  alto: { sharp: [7, 4, 8, 5, 2, 6, 3], flat: [3, 6, 2, 5, 1, 4, 0] },
  tenor: { sharp: [2, 6, 3, 7, 4, 1, 5], flat: [5, 1, 4, 0, 3, 6, 2] },
};

export function keyAlter(step, fifths) {
  if (fifths > 0 && SHARP_ORDER.slice(0, fifths).includes(step)) return 1;
  if (fifths < 0 && FLAT_ORDER.slice(0, -fifths).includes(step)) return -1;
  return 0;
}

// Measures a glyph's real ink box at 200px so it can be scaled/placed like engraved music.
const glyphBoxCache = new Map();
function glyphBox(g) {
  if (glyphBoxCache.has(g)) return glyphBoxCache.get(g);
  const c = createCanvas(400, 400);
  const x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, 400, 400);
  x.fillStyle = "#000";
  x.font = "200px AppleSymbols";
  x.fillText(g, 100, 280);
  const d = x.getImageData(0, 0, 400, 400).data;
  let x0 = 400, x1 = 0, y0 = 400, y1 = 0;
  for (let yy = 0; yy < 400; yy++)
    for (let xx = 0; xx < 400; xx++)
      if (d[(yy * 400 + xx) * 4] < 128) {
        if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy;
      }
  const box = { left: x0 - 100, right: x1 - 100, top: y0 - 280, bottom: y1 - 280 };
  glyphBoxCache.set(g, box);
  return box;
}
/** Draws glyph g so its ink spans [top, bottom] vertically; anchored by left or right ink edge. */
function drawGlyph(ctx, g, { top, bottom, left, right }) {
  const b = glyphBox(g);
  const k = (bottom - top) / (b.bottom - b.top);
  const size = 200 * k;
  ctx.font = `${size}px AppleSymbols`;
  const baseline = top - b.top * k;
  const width = (b.right - b.left) * k;
  const xLeft = left ?? right - width;
  ctx.fillText(g, xLeft - b.left * k, baseline);
  return { left: xLeft, right: xLeft + width };
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {object} o
 * @param {number} o.seed
 * @param {"bass"|"tenor"|"alto"|"treble"} o.clef
 * @param {number} o.fifths   key signature
 * @param {number} o.W        page width px (default 1800)
 * @param {number} o.space    staff space px
 * @param {number} o.staves   staves per page
 * @param {number} o.accidentalRate  chance of a printed accidental per note
 * @param {number} o.ledgerRange      how far outside the staff pitches may go (slots)
 * @param {boolean} o.beams           draw beamed eighth pairs
 */
export function engravePage(o) {
  const r = rng(o.seed ?? 1);
  const W = o.W ?? 1800;
  const H = Math.round(W * 1.414);
  const s = o.space ?? 16;
  const clef = o.clef ?? "bass";
  const fifths = o.fifths ?? 0;
  const nStaves = o.staves ?? 8;
  const accRate = o.accidentalRate ?? 0.12;
  const ledger = o.ledgerRange ?? 3;
  const lineW = Math.max(1, Math.round(s * 0.11));

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";

  // title, like a real first page
  ctx.font = `${Math.round(s * 2.2)}px serif`;
  ctx.textAlign = "center";
  ctx.fillText("Sonata", W / 2, s * 7);
  ctx.textAlign = "left";

  const x0 = Math.round(W * 0.07);
  const x1 = Math.round(W * 0.94);
  const firstTop = Math.round(s * 12);
  const gap = Math.round((H - firstTop - s * 8) / nStaves);
  const bottomDia = CLEF_BOTTOM[clef];

  const truth = { W, H, space: s, clef, fifths, staves: [], notes: [] };

  for (let si = 0; si < nStaves; si++) {
    const top = firstTop + si * gap;
    const bottom = top + 4 * s;
    truth.staves.push({ index: si, top, bottom, x0, x1, clef });
    ctx.lineWidth = lineW;
    for (let l = 0; l < 5; l++) {
      const y = top + l * s;
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
    }
    const slotY = (slot) => bottom - (slot * s) / 2;

    // clef glyph, sized and placed from its measured ink box (positions in staff spaces from the top line)
    const clefGlyph = { bass: "\u{1D122}", treble: "\u{1D11E}", alto: "\u{1D121}", tenor: "\u{1D121}" }[clef];
    const [ct, cb] = { treble: [-1.6, 5.35], bass: [-0.05, 3.05], alto: [0, 4], tenor: [-1, 3] }[clef];
    drawGlyph(ctx, clefGlyph, { top: top + ct * s, bottom: top + cb * s, left: x0 + s * 0.6 });

    // key signature
    let x = x0 + s * 4.4;
    const ks = fifths >= 0 ? KEY_SLOTS[clef].sharp.slice(0, fifths) : KEY_SLOTS[clef].flat.slice(0, -fifths);
    for (const slot of ks) {
      const y = slotY(slot);
      const ext = fifths > 0 ? { top: y - 1.4 * s, bottom: y + 1.4 * s } : { top: y - 1.9 * s, bottom: y + 0.5 * s };
      const g = drawGlyph(ctx, fifths > 0 ? "♯" : "♭", { ...ext, left: x });
      x = g.right + s * 0.25;
    }
    x += s * 1.6;

    // notes
    let beat = 0;
    const barAlters = new Map();
    let pendingBeam = null;
    while (x < x1 - s * 4) {
      const dur = r() < 0.55 ? 1 : r() < 0.7 ? 0.5 : 2; // quarter / eighth / half
      if (beat + dur > 4) {
        // barline
        x += s * 0.6;
        ctx.lineWidth = Math.max(1, Math.round(s * 0.16));
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        truth.staves[si].barlines = [...(truth.staves[si].barlines ?? []), x];
        x += s * 1.6;
        beat = 0;
        barAlters.clear();
        continue;
      }
      const slot = Math.round(-ledger + r() * (8 + 2 * ledger));
      const dia = bottomDia + slot;
      const step = ((dia % 7) + 7) % 7;
      const octave = Math.floor(dia / 7);
      let acc = null;
      if (r() < accRate) acc = ["sharp", "flat", "natural"][Math.floor(r() * 3)];
      let alter = barAlters.has(dia) ? barAlters.get(dia) : keyAlter(step, fifths);
      if (acc) {
        alter = acc === "sharp" ? 1 : acc === "flat" ? -1 : 0;
        barAlters.set(dia, alter);
      }
      const midi = (octave + 1) * 12 + STEP_SEMI[step] + alter;

      if (acc) {
        const g = acc === "sharp" ? "♯" : acc === "flat" ? "♭" : "♮";
        const y = slotY(slot);
        const ext = acc === "flat" ? { top: y - 1.9 * s, bottom: y + 0.5 * s } : { top: y - 1.4 * s, bottom: y + 1.4 * s };
        // engraved gap: accidental ends ~0.25 sp left of the notehead
        x += s * 1.2;
        drawGlyph(ctx, g, { ...ext, right: x + s * 0.6 - s * 0.66 - s * 0.25 });
      }
      const cx = x + s * 0.6;
      const cy = slotY(slot);
      // ledger lines
      ctx.lineWidth = lineW;
      for (let ls = -2; ls >= slot; ls -= 2) {
        ctx.beginPath();
        ctx.moveTo(cx - s * 1.0, slotY(ls));
        ctx.lineTo(cx + s * 1.0, slotY(ls));
        ctx.stroke();
      }
      for (let ls = 10; ls <= slot; ls += 2) {
        ctx.beginPath();
        ctx.moveTo(cx - s * 1.0, slotY(ls));
        ctx.lineTo(cx + s * 1.0, slotY(ls));
        ctx.stroke();
      }
      // notehead
      const hollow = dur === 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.35);
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.66, s * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      if (hollow) {
        ctx.globalCompositeOperation = "destination-out";
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.5, s * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = "source-over";
      }
      ctx.restore();
      // stem
      const up = slot < 4;
      const sx = up ? cx + s * 0.6 : cx - s * 0.6;
      const sy1 = up ? cy - s * 3.4 : cy + s * 3.4;
      ctx.lineWidth = Math.max(1, Math.round(s * 0.12));
      ctx.beginPath();
      ctx.moveTo(sx, cy);
      ctx.lineTo(sx, sy1);
      ctx.stroke();
      if (dur === 0.5) {
        if (o.beams !== false && pendingBeam && pendingBeam.up === up) {
          ctx.lineWidth = s * 0.5;
          ctx.beginPath();
          ctx.moveTo(pendingBeam.x, pendingBeam.y);
          ctx.lineTo(sx, sy1);
          ctx.stroke();
          pendingBeam = null;
        } else {
          pendingBeam = { x: sx, y: sy1, up };
          // flag fallback if never beamed: small hook
          ctx.lineWidth = s * 0.3;
          ctx.beginPath();
          ctx.moveTo(sx, sy1);
          ctx.quadraticCurveTo(sx + s * 0.9, sy1 + (up ? s * 1.2 : -s * 1.2), sx + s * 0.7, sy1 + (up ? s * 2.4 : -s * 2.4));
          ctx.stroke();
        }
      } else pendingBeam = null;

      truth.notes.push({ staffIndex: si, x: cx, y: cy, slot, midi, accidental: acc, hollow, dia });
      x += s * (dur === 2 ? 4.4 : dur === 1 ? 3.0 : 2.3);
      beat += dur;
    }
    // final barline
    ctx.lineWidth = Math.max(1, Math.round(s * 0.16));
    ctx.beginPath();
    ctx.moveTo(x1, top);
    ctx.lineTo(x1, bottom);
    ctx.stroke();
  }
  return { canvas, truth };
}

/**
 * Turns a canvas into the 0/1 ink buffer the detector expects, optionally degraded like a scan:
 * rotation (degrees), blur radius (px), speckle noise rate, and a darkness jitter.
 */
export function toInk(canvas, { rotateDeg = 0, blur = 0, noise = 0, seed = 7, threshold = 192 } = {}) {
  const W = canvas.width, H = canvas.height;
  let src = canvas;
  if (rotateDeg || blur) {
    const c2 = createCanvas(W, H);
    const g = c2.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    if (blur) g.filter = `blur(${blur}px)`;
    g.translate(W / 2, H / 2);
    g.rotate((rotateDeg * Math.PI) / 180);
    g.translate(-W / 2, -H / 2);
    g.drawImage(canvas, 0, 0);
    src = c2;
  }
  const data = src.getContext("2d").getImageData(0, 0, W, H).data;
  const r = rng(seed);
  const ink = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    let lum = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    if (noise && r() < noise) lum = r() < 0.5 ? 0 : 255;
    if (lum < threshold) ink[i] = 1;
  }
  return { ink, W, H, src };
}

/** Maps a truth point through the same rotation used by toInk. */
export function rotatePoint(x, y, W, H, deg) {
  if (!deg) return { x, y };
  const a = (deg * Math.PI) / 180;
  const dx = x - W / 2, dy = y - H / 2;
  return { x: W / 2 + dx * Math.cos(a) - dy * Math.sin(a), y: H / 2 + dx * Math.sin(a) + dy * Math.cos(a) };
}

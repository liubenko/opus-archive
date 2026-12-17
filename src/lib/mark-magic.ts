/**
 * How changes come onto the page: a line of gold light passes over the music, every new sign it meets
 * is written stroke by stroke, and what was rubbed out is brushed away into dust. It only animates what
 * is already drawn, so whenever it stops (it ends, a click, a key) the page is simply as it should be.
 *
 * It looks for `[data-change]` groups: the sign in `[data-ink]`, its light in `[data-halo]`, what it was
 * before in `[data-was]`; for something gone, its old look in `[data-old]` and its trace in `[data-ghost]`.
 */

const SVG = "http://www.w3.org/2000/svg";
/** The gold of the staff strings, which holds on white paper */
const GOLD = "180, 134, 54";

export interface MagicOptions {
  /** Where the light goes: down a page, or along the rows */
  way: "down" | "along";
  /** A short version, for moving through the dates */
  quick?: boolean;
  /** Wait this long first, in ms */
  after?: number;
}

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The part of an element that can be seen */
function visibleBox(el: Element) {
  const r = el.getBoundingClientRect();
  let [x0, y0, x1, y1] = [Math.max(0, r.left), Math.max(0, r.top), Math.min(window.innerWidth, r.right), Math.min(window.innerHeight, r.bottom)];
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const css = getComputedStyle(p);
    // Nothing outside a fixed layer cuts it off
    if (css.position === "fixed") break;
    if (css.overflow === "visible") continue;
    const b = p.getBoundingClientRect();
    x0 = Math.max(x0, b.left);
    y0 = Math.max(y0, b.top);
    x1 = Math.min(x1, b.right);
    y1 = Math.min(y1, b.bottom);
  }
  return { x0, y0, x1, y1 };
}

const isInked = (el: SVGGeometryElement | SVGTextElement) => {
  const paint = (v: string | null) => Boolean(v && v !== "none" && v !== "transparent");
  return el.tagName === "text" || paint(el.getAttribute("fill")) || paint(el.getAttribute("stroke"));
};
const inkedParts = (g: Element) =>
  [...g.querySelectorAll<SVGGeometryElement | SVGTextElement>("path, rect, line, circle, ellipse, text")].filter(isInked);

interface Line {
  /** The way the pencil goes, in the mark's own coordinates */
  d: string;
  width: number;
  ms: number;
}

/** How a hand would write it, inside the box it takes up */
function lineFor(sign: string | undefined, x: number, y: number, w: number, h: number): Line {
  const broad = Math.max(w, h) * 0.5;
  if (sign === "up_bow") return { d: `M${x} ${y}L${x + w / 2} ${y + h}L${x + w} ${y}`, width: broad, ms: 340 };
  if (sign === "down_bow") return { d: `M${x} ${y + h}V${y}H${x + w}V${y + h}`, width: broad, ms: 380 };
  return { d: `M${x - 1} ${y + h / 2}H${x + w + 1}`, width: h * 1.5 + 8, ms: Math.min(520, 260 + w) };
}

interface Speck {
  /** When it comes loose, in ms */
  at: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  color: string;
}

/** Grains of a mark's ink, coming loose from left to right */
function dustOf(old: Element, at: number, count: number, origin: DOMRect): Speck[] {
  const out: Speck[] = [];
  const parts = inkedParts(old);
  if (!parts.length) return out;
  for (let tries = 0; tries < count * 14 && out.length < count; tries++) {
    const el = parts[tries % parts.length];
    const r = el.getBoundingClientRect();
    const x = r.left + Math.random() * r.width;
    const y = r.top + Math.random() * r.height;
    if (!(el instanceof SVGTextElement)) {
      const m = el.getScreenCTM();
      if (!m) continue;
      const p = new DOMPoint(x, y).matrixTransform(m.inverse());
      const fill = el.getAttribute("fill");
      if (!((fill && fill !== "none" && el.isPointInFill(p)) || el.isPointInStroke(p))) continue;
    }
    const fill = el.getAttribute("fill");
    out.push({
      at: at + ((x - r.left) / Math.max(1, r.width)) * 170 + Math.random() * 40,
      x: x - origin.left,
      y: y - origin.top,
      vx: 26 + Math.random() * 62,
      vy: -34 + Math.random() * 40,
      r: 0.5 + Math.random() * 1.1,
      life: 460 + Math.random() * 520,
      color: (fill && fill !== "none" ? fill : el.getAttribute("stroke")) ?? "#57534e",
    });
  }
  return out;
}

let running: (() => void) | null = null;

/**
 * Plays the changes inside `root` (a positioned element). Returns false when there is nothing to play
 * yet. Only one plays at a time; with reduced motion nothing moves and the changes are just there.
 */
export function playChanges(root: HTMLElement, { way, quick = false, after = 0 }: MagicOptions): boolean {
  const groups = [...root.querySelectorAll<SVGGElement>("[data-change]")];
  if (!groups.length) return false;
  running?.();
  if (calm()) return true;

  const box = visibleBox(root);
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (w < 20 || h < 20) return true;
  const down = way === "down";

  const canvas = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.setAttribute("aria-hidden", "true");
  const at = root.getBoundingClientRect();
  Object.assign(canvas.style, {
    position: "absolute",
    left: `${box.x0 - at.left + root.scrollLeft}px`,
    top: `${box.y0 - at.top + root.scrollTop}px`,
    width: `${w}px`,
    height: `${h}px`,
    pointerEvents: "none",
    zIndex: "25",
  });
  const g = canvas.getContext("2d");
  if (!g) return true;
  root.appendChild(canvas);
  const origin = canvas.getBoundingClientRect();

  const holder = document.createElementNS(SVG, "svg");
  holder.setAttribute("width", "0");
  holder.setAttribute("height", "0");
  holder.setAttribute("aria-hidden", "true");
  holder.style.position = "absolute";
  root.appendChild(holder);

  const start = after + (quick ? 0 : 120);
  const sweep = quick ? 420 : down ? 1350 : 1100;
  /** When the light reaches a share of the way: it sets off and arrives gently */
  const when = (share: number) => start + (sweep * Math.acos(1 - 2 * Math.min(1, Math.max(0, share)))) / Math.PI;

  const anims: Animation[] = [];
  const masked: Element[] = [];
  const nibs: { line: SVGPathElement; anim: Animation; ink: SVGGraphicsElement; length: number }[] = [];
  const dust: Speck[] = [];
  const play = (el: Element | null, frames: Keyframe[], delay: number, duration: number, easing = "ease-out") => {
    if (!el) return;
    const a = el.animate(frames, { delay, duration, easing, fill: "backwards" });
    anims.push(a);
    return a;
  };
  const stamp = Math.random().toString(36).slice(2, 7);
  const grains = Math.max(14, Math.min(54, Math.round(900 / groups.length)));
  let end = start + sweep;

  groups.forEach((group, i) => {
    const gone = group.dataset.change === "erased";
    const ink = group.querySelector<SVGGElement>(gone ? "[data-old]" : "[data-ink]");
    if (!ink) return;
    const rects = inkedParts(ink).map((el) => el.getBoundingClientRect());
    if (!rects.length) return;
    const x0 = Math.min(...rects.map((r) => r.left));
    const y0 = Math.min(...rects.map((r) => r.top));
    const x1 = Math.max(...rects.map((r) => r.right));
    const y1 = Math.max(...rects.map((r) => r.bottom));
    if (x1 < box.x0 || x0 > box.x1 || y1 < box.y0 || y0 > box.y1) return;
    const across = down ? (x0 - box.x0) / w : (y0 - box.y0) / h;
    const t = when(down ? (y0 - box.y0) / h : (x0 - box.x0) / w) + across * (quick ? 60 : 200);

    if (gone) {
      play(ink, [{ opacity: 1 }, { opacity: 0 }], t, 260, "linear");
      play(group.querySelector("[data-ghost]"), [{ opacity: 0 }, { opacity: 1 }], t + 160, 420);
      dust.push(...dustOf(ink, t, quick ? Math.round(grains / 2) : grains, origin));
      end = Math.max(end, t + 900);
      return;
    }
    const m = ink.getScreenCTM();
    if (!m) return;
    const inv = m.inverse();
    const a = new DOMPoint(x0, y0).matrixTransform(inv);
    const b = new DOMPoint(x1, y1).matrixTransform(inv);
    const line = lineFor(group.dataset.sign, a.x, a.y, b.x - a.x, b.y - a.y);
    const ms = quick ? line.ms * 0.7 : line.ms;
    const mask = document.createElementNS(SVG, "mask");
    mask.id = `opus-write-${stamp}-${i}`;
    mask.setAttribute("maskUnits", "userSpaceOnUse");
    const pad = line.width + 12;
    for (const [k, v] of Object.entries({ x: a.x - pad, y: a.y - pad, width: b.x - a.x + 2 * pad, height: b.y - a.y + 2 * pad })) mask.setAttribute(k, String(v));
    const path = document.createElementNS(SVG, "path");
    for (const [k, v] of Object.entries({
      d: line.d,
      fill: "none",
      stroke: "#fff",
      "stroke-width": line.width,
      "stroke-linejoin": "round",
      pathLength: 1,
      "stroke-dasharray": "1 2",
    }))
      path.setAttribute(k, String(v));
    mask.appendChild(path);
    holder.appendChild(mask);
    ink.setAttribute("mask", `url(#${mask.id})`);
    masked.push(ink);
    const write = path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      delay: t,
      duration: ms,
      easing: "cubic-bezier(0.45, 0.05, 0.3, 1)",
      fill: "both",
    });
    anims.push(write);
    // What the broad stroke of the mask missed appears with its end
    write.onfinish = () => ink.removeAttribute("mask");
    nibs.push({ line: path, anim: write, ink, length: path.getTotalLength() });
    const halo = group.querySelector<SVGElement>("[data-halo]");
    if (halo) {
      halo.style.transformBox = "fill-box";
      halo.style.transformOrigin = "center";
      play(halo, [{ opacity: 0, transform: "scale(0.5)" }, { opacity: 1, transform: "scale(1)" }], t + ms * 0.55, quick ? 260 : 460, "cubic-bezier(0.22, 1, 0.36, 1)");
    }
    play(group.querySelector("[data-was]"), [{ opacity: 0 }, { opacity: 1 }], t + ms, 300);
    end = Math.max(end, t + ms + 480);
  });

  let raf = 0;
  const began = performance.now();
  const stop = () => {
    cancelAnimationFrame(raf);
    for (const a of anims) a.cancel();
    for (const el of masked) el.removeAttribute("mask");
    canvas.remove();
    holder.remove();
    window.removeEventListener("pointerdown", stop, true);
    window.removeEventListener("keydown", stop, true);
    window.removeEventListener("wheel", stop, true);
    if (running === stop) running = null;
  };
  running = stop;
  // Not the click or key that started it
  window.setTimeout(() => {
    if (running !== stop) return;
    window.addEventListener("pointerdown", stop, true);
    window.addEventListener("keydown", stop, true);
    window.addEventListener("wheel", stop, { capture: true, passive: true });
  }, 60);

  const light = (share: number, strength: number) => {
    const far = down ? h : w;
    const pos = share * (far + 40) - 20;
    const tail = quick ? 46 : 110;
    g.save();
    if (!down) {
      // Drawn as going down, turned to go along
      g.transform(0, 1, 1, 0, 0, 0);
    }
    const side = down ? w : h;
    const glow = g.createLinearGradient(0, pos - tail, 0, pos);
    glow.addColorStop(0, `rgba(${GOLD}, 0)`);
    glow.addColorStop(1, `rgba(${GOLD}, ${0.2 * strength})`);
    g.fillStyle = glow;
    g.fillRect(0, pos - tail, side, tail);
    const edge = g.createLinearGradient(0, 0, side, 0);
    edge.addColorStop(0, `rgba(${GOLD}, 0)`);
    edge.addColorStop(0.12, `rgba(${GOLD}, ${0.95 * strength})`);
    edge.addColorStop(0.88, `rgba(${GOLD}, ${0.95 * strength})`);
    edge.addColorStop(1, `rgba(${GOLD}, 0)`);
    g.fillStyle = edge;
    g.fillRect(0, pos - 0.8, side, 1.6);
    g.restore();
  };

  const frame = (now: number) => {
    const t = now - began;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const u = (t - start) / sweep;
    if (u > 0 && u < 1) light((1 - Math.cos(Math.PI * u)) / 2, Math.min(1, u * 6, (1 - u) * 6));

    for (const s of dust) {
      const age = t - s.at;
      if (age < 0 || age > s.life) continue;
      const k = age / s.life;
      const sec = age / 1000;
      g.globalAlpha = (1 - k) * (1 - k);
      g.fillStyle = s.color;
      g.beginPath();
      g.arc(s.x + s.vx * sec * (1 - 0.35 * k) + Math.sin(age / 90 + s.y) * 1.4 * k, s.y + s.vy * sec + 46 * sec * sec, s.r * (1 - 0.4 * k), 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;

    // The point of the pencil shines while it writes
    for (const n of nibs) {
      const p = n.anim.effect?.getComputedTiming().progress;
      if (typeof p !== "number" || p <= 0 || p >= 1 || n.anim.playState !== "running") continue;
      const m = n.ink.getScreenCTM();
      if (!m) continue;
      const at = n.line.getPointAtLength(n.length * p).matrixTransform(m);
      const x = at.x - origin.left;
      const y = at.y - origin.top;
      const r = 8;
      const shine = g.createRadialGradient(x, y, 0, x, y, r);
      shine.addColorStop(0, `rgba(${GOLD}, 0.95)`);
      shine.addColorStop(0.25, `rgba(${GOLD}, 0.5)`);
      shine.addColorStop(1, `rgba(${GOLD}, 0)`);
      g.fillStyle = shine;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    if (t < end) raf = requestAnimationFrame(frame);
    else stop();
  };
  raf = requestAnimationFrame(frame);
  return true;
}

"use client";

/**
 * Opening a score. Before: an empty page whose staff lines can be played
 * (`StringPage`). During: the file falls into that page, the strings ring, the
 * real first page comes in behind a line of gold as fast as it loads, and the
 * page grows into its place (`OpeningStage`). It follows the loading and never
 * holds a score back by more than the movement itself; any click or key skips.
 */

import { useEffect, useRef } from "react";
import { VFOCUS } from "@/components/ScoreViewerUi";
import { clefOfPart, SHEET_H, SHEET_W, StaffStrings, type SheetText } from "@/lib/staff-strings";

const serifOf = (el: Element) => getComputedStyle(el).fontFamily || "Georgia, serif";
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Match the canvas to its box on screen; returns its size in CSS px */
function fitCanvas(canvas: HTMLCanvasElement) {
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  return { w, h, dpr };
}

/** The empty page. The lines sound under the pointer and lean towards a file that is dragged over */
export function StringPage({
  title,
  subtitle,
  dragging,
  dragAt,
  onChoose,
  buttonRef,
}: {
  title: string;
  subtitle: string;
  dragging: boolean;
  /** Where the dragged file is, in client px */
  dragAt: React.RefObject<{ x: number; y: number } | null>;
  onChoose: () => void;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strings = useRef<StaffStrings | null>(null);
  strings.current ??= new StaffStrings();
  const wake = useRef<() => void>(() => {});
  const lastY = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const s = strings.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g || !s) return;
    const text: SheetText = { title, subtitle, clef: clefOfPart(title), serif: serifOf(canvas) };
    const still = calm();
    let raf = 0;
    let last = 0;
    const paint = () => {
      const { w, dpr } = fitCanvas(canvas);
      g.setTransform((w / SHEET_W) * dpr, 0, 0, (w / SHEET_W) * dpr, 0, 0);
      s.draw(g, text, SHEET_H + 1);
    };
    const frame = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      if (dragging) {
        const r = canvas.getBoundingClientRect();
        const at = dragAt.current;
        s.pullTo(at && r.width ? { x: ((at.x - r.left) / r.width) * SHEET_W, y: ((at.y - r.top) / r.width) * SHEET_W } : null);
      } else s.pullTo(null);
      s.step(dt);
      paint();
      // Asleep while nothing moves
      if (dragging || !s.still) raf = requestAnimationFrame(frame);
      else raf = last = 0;
    };
    wake.current = () => {
      if (!raf && !still) raf = requestAnimationFrame(frame);
    };
    paint();
    if (dragging) wake.current();
    else if (!s.still) wake.current();
    void document.fonts?.ready.then(() => !raf && paint());
    const ro = new ResizeObserver(() => !raf && paint());
    ro.observe(canvas);
    // Now and then one sounds by itself, so a still page doesn't look dead
    const idle = window.setInterval(() => {
      if (document.hidden || still) return;
      s.pluck(Math.floor(Math.random() * s.count));
      wake.current();
    }, 3600);
    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(idle);
      ro.disconnect();
      wake.current = () => {};
    };
  }, [title, subtitle, dragging, dragAt]);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onChoose}
      onPointerMove={(e) => {
        if (calm()) return;
        const r = e.currentTarget.getBoundingClientRect();
        const y = ((e.clientY - r.top) / r.width) * SHEET_W;
        if (lastY.current !== null) strings.current?.strum(lastY.current, y);
        lastY.current = y;
        wake.current();
      }}
      onPointerLeave={() => {
        lastY.current = null;
      }}
      aria-label="Choose a PDF from this device"
      className={`relative block aspect-[210/297] w-60 shrink-0 overflow-hidden rounded-[3px] bg-[#f3efe6] shadow-[0_30px_70px_-20px_rgba(0,0,0,0.9)] transition-transform duration-200 ease-out cursor-pointer motion-reduce:transition-none md:w-[300px] ${VFOCUS} ${
        dragging ? "-translate-y-2 scale-[1.02]" : ""
      }`}
    >
      <canvas ref={canvasRef} className="block h-full w-full font-serif" aria-hidden />
      <span className="absolute inset-x-0 bottom-2.5 flex justify-center md:bottom-5">
        <span
          className={`rounded-full px-4 py-2 text-[13px] font-semibold transition-colors duration-150 ${
            dragging ? "bg-[#d4af6a] text-[#161411]" : "bg-[#161411] text-[#f3efe6]"
          }`}
        >
          {dragging ? (
            "Let go to open it"
          ) : (
            <>
              <span className="pointer-coarse:hidden">Drop the PDF here</span>
              <span className="hidden pointer-coarse:inline">Tap to choose the PDF</span>
            </>
          )}
        </span>
      </span>
    </button>
  );
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Opening {
  /** Changes with every file */
  id: number;
  /** The empty page on screen, in client px; null when a saved score opens straight away */
  from: Box | null;
  /** Where the file was let go, in client px */
  drop: { x: number; y: number } | null;
}

const easeOut = (u: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);
const easeInOut = (u: number) => {
  const c = Math.min(1, Math.max(0, u));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
};
const mix = (a: number, b: number, u: number) => a + (b - a) * u;

export function OpeningStage({
  opening,
  title,
  subtitle,
  preview,
  page,
  ready,
  step,
  targetRef,
  onDone,
}: {
  opening: Opening;
  title: string;
  subtitle: string;
  /** Small picture of the first page, as soon as it is read */
  preview: HTMLCanvasElement | null;
  /** The page as the viewer drew it */
  page: HTMLCanvasElement | null;
  /** The viewer has the page in place behind this */
  ready: boolean;
  /** What is happening, in words */
  step: string;
  /** Where the page goes */
  targetRef: React.RefObject<HTMLElement | null>;
  onDone: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ preview, page, ready, onDone });
  live.current = { preview, page, ready, onDone };
  const hurry = useRef(false);

  // However it goes, a loaded score is never kept behind the curtain
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => live.current.onDone(), 4000);
    return () => window.clearTimeout(t);
  }, [ready]);

  useEffect(() => {
    const skip = () => {
      hurry.current = true;
    };
    window.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    return () => {
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const s = new StaffStrings();
    const text: SheetText = { title, subtitle, clef: clefOfPart(title), serif: serifOf(canvas) };
    const short = !opening.from;
    let raf = 0;
    let last = 0;
    let t = 0;
    let rung = false;
    let ink = 0;
    let grow = 0;
    let nextPluck = 1.2;

    const frame = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      t += dt;
      const { preview, page, ready, onDone } = live.current;
      if (hurry.current && ready && page) return onDone();

      const { w, h, dpr } = fitCanvas(canvas);
      const area = canvas.getBoundingClientRect();
      const picture = preview ?? page;
      const ratio = picture ? picture.height / picture.width : SHEET_H / SHEET_W;

      // Where the small page stands: from where it was to the middle
      const size = opening.from?.w ?? Math.min(300, w * 0.64);
      const settle = opening.from ? easeOut(t / 0.45) : 1;
      const tall = mix(opening.from ? opening.from.h / opening.from.w : ratio, ratio, easeOut(ink * 3));
      const rest: Box = { x: (w - size) / 2, y: Math.max(8, (h - size * tall) / 2 - 12), w: size, h: size * tall };
      const start = opening.from
        ? { x: opening.from.x - area.left, y: opening.from.y - area.top }
        : { x: rest.x, y: rest.y + 10 * (1 - easeOut(t / 0.3)) };
      const stand: Box = { ...rest, x: mix(start.x, rest.x, settle), y: opening.from ? mix(start.y, rest.y, settle) : start.y };

      if (!rung && !short && t > 0.3) {
        rung = true;
        const at = opening.drop ? ((opening.drop.y - area.top - stand.y) / stand.w) * SHEET_W : SHEET_H / 2;
        s.ring(Math.min(SHEET_H, Math.max(60, at)));
      }
      // Still reading: the strings keep sounding, one at a time
      if (t > nextPluck) {
        s.pluck(Math.floor(Math.random() * s.count), 1.6);
        nextPluck = t + 0.45;
      }

      // The gold line goes as far as the loading allows
      if (picture && t > (short ? 0.05 : 0.6)) {
        const cap = ready ? 1.2 : 0.86;
        ink = Math.min(1, ink + (dt / (short ? 0.4 : 0.95)) * Math.min(1, Math.max(0.01, (cap - ink) / 0.16)));
      }
      const target = targetRef.current?.getBoundingClientRect();
      if (ink >= 1 && ready && page && target) grow = Math.min(1, grow + dt / (short ? 0.36 : 0.6));
      const e = easeInOut(grow);
      const box: Box = target
        ? {
            x: mix(stand.x, target.left - area.left, e),
            y: mix(stand.y, target.top - area.top, e),
            w: mix(stand.w, target.width, e),
            h: mix(stand.h, target.height, e),
          }
        : stand;

      s.step(dt);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.globalAlpha = short ? easeOut(t / 0.18) : 1;

      g.save();
      g.shadowColor = "rgba(0,0,0,0.75)";
      g.shadowBlur = 46 * dpr;
      g.shadowOffsetY = 20 * dpr;
      g.fillStyle = "#f3efe6";
      g.fillRect(box.x, box.y, box.w, box.h);
      g.restore();

      const inkY = box.y + box.h * ink;
      if (ink < 1) {
        g.save();
        g.beginPath();
        g.rect(box.x, inkY, box.w, box.h - box.h * ink);
        g.clip();
        g.translate(box.x, box.y);
        g.scale(box.w / SHEET_W, box.w / SHEET_W);
        s.draw(g, text, ((box.h / box.w) * SHEET_W) + 1);
        g.restore();
      }
      if (picture && ink > 0) {
        g.save();
        g.beginPath();
        g.rect(box.x, box.y, box.w, box.h * ink);
        g.clip();
        g.imageSmoothingQuality = "high";
        g.drawImage(picture, box.x, box.y, box.w, box.h);
        if (page && page !== picture && (e > 0 || ink >= 1)) {
          g.globalAlpha = Math.min(1, e * 3);
          g.drawImage(page, box.x, box.y, box.w, box.h);
        }
        g.restore();
        if (ink < 1) {
          g.fillStyle = "#d4af6a";
          g.fillRect(box.x, inkY - 1, box.w, 2);
        }
      }

      // The file falls in
      const fall = t / 0.36;
      if (!short && fall < 1) {
        const u = easeInOut(fall);
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        const fx = opening.drop ? opening.drop.x - area.left : cx;
        const fy = opening.drop ? opening.drop.y - area.top : box.y - 70;
        g.save();
        g.globalAlpha = Math.min(1, (1 - fall) * 3.2);
        g.translate(mix(fx, cx, u), mix(fy, cy, u));
        g.rotate(mix(-0.14, 0, u));
        g.scale(mix(1, 0.55, u), mix(1, 0.55, u));
        g.shadowColor = "rgba(0,0,0,0.45)";
        g.shadowBlur = 16 * dpr;
        g.shadowOffsetY = 8 * dpr;
        g.fillStyle = "#ffffff";
        g.fillRect(-33, -46, 66, 92);
        g.shadowColor = "transparent";
        g.fillStyle = "#cfc7b6";
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) g.fillRect(-24, -30 + i * 17 + j * 2.6, 48, 0.8);
        g.restore();
      }

      if (grow >= 1) return onDone();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // Once per file: everything that changes while it opens is read from `live`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opening.id]);

  return (
    <div className="absolute inset-0 z-[26] overflow-hidden">
      <canvas ref={canvasRef} className="block h-full w-full font-serif" aria-hidden />
      <p role="status" className="opus-opening-step absolute inset-x-0 bottom-5 text-center text-[13px] text-stone-400">
        {step}
      </p>
    </div>
  );
}

/**
 * The marks of the shared layers write themselves onto the page, in the order
 * one reads them. `root` is the overlay drawing of the page.
 */
export function writeMarksIn(root: SVGSVGElement): boolean {
  const all = [...root.querySelectorAll<SVGElement>("g[data-export] > *")].filter((n) => n.getBoundingClientRect().width > 0);
  if (!all.length) return false;
  // Changes have an entrance of their own (`playChanges`)
  const nodes = all.filter((n) => n.dataset.change === undefined);
  if (calm() || !nodes.length) return true;
  const placed = nodes
    .map((n) => ({ n, r: n.getBoundingClientRect() }))
    .sort((a, b) => Math.round((a.r.top - b.r.top) / 60) || a.r.left - b.r.left);
  const gap = Math.min(45, 900 / placed.length);
  placed.forEach(({ n }, i) => {
    n.animate(
      [
        { opacity: 0, clipPath: "inset(-20% 100% -20% -20%)" },
        { opacity: 1, clipPath: "inset(-20% 60% -20% -20%)", offset: 0.35 },
        { opacity: 1, clipPath: "inset(-20% -20% -20% -20%)" },
      ],
      { duration: 280, delay: i * gap, easing: "ease-out", fill: "backwards" }
    );
  });
  return true;
}

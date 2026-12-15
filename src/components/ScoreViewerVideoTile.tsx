"use client";

/**
 * The recording's video while the score viewer is open: a small tile in a
 * corner of the score that you can drag to another corner. When the playing
 * bar (or anything marked `data-avoid`) would end up underneath it, it slides
 * to a free corner and comes back once the bar has moved on.
 *
 * The tile only holds a slot: the dock's single YouTube iframe is positioned
 * over it (never re-mounted). YouTube asks for a player of at least 200×200 px,
 * so the smallest size is a 200 px square and the wide size is 16:9 at 200 px.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { GripHorizontal, RectangleHorizontal, Square } from "lucide-react";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";
import { extractYouTubeId } from "@/lib/streaming";

type Corner = "tl" | "tr" | "bl" | "br";
const CORNERS: Corner[] = ["br", "tr", "bl", "tl"];
const MARGIN = 12;
const HEADER = 22;
const STORE_KEY = "opus_viewer_video_tile_v1";

type Rect = { left: number; top: number; right: number; bottom: number };

function overlaps(a: Rect, b: Rect, pad = 8) {
  return a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
}

export function ScoreViewerVideoTile({ boundsRef }: { boundsRef: React.RefObject<HTMLElement | null> }) {
  const { track, setViewerVideoSlot } = useGlobalPlayer();
  const ytId = track?.platform === "youtube" ? extractYouTubeId(track.youtubeUrl) : null;

  const [prefs, setPrefs] = useState<{ corner: Corner; wide: boolean }>({ corner: "br", wide: false });
  const [corner, setCorner] = useState<Corner>("br");
  const [bounds, setBounds] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null);
  const dragOffset = useRef({ x: 0, y: 0 });
  const movedAt = useRef(0);
  const slotRef = useRef<HTMLDivElement | null>(null);

  const narrow = bounds.w > 0 && bounds.w < 480;
  const wide = prefs.wide && !narrow;
  const width = wide ? 356 : 200;
  const height = HEADER + 200;

  // Remember the chosen corner and size
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const v = JSON.parse(raw) as { corner?: Corner; wide?: boolean };
      const c = v.corner && CORNERS.includes(v.corner) ? v.corner : "br";
      setPrefs({ corner: c, wide: Boolean(v.wide) });
      setCorner(c);
    } catch {
      /* ignore */
    }
  }, []);
  const savePrefs = useCallback((next: { corner: Corner; wide: boolean }) => {
    setPrefs(next);
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  // Track the score area's size
  useEffect(() => {
    const el = boundsRef.current;
    if (!el) return;
    const measure = () => setBounds({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [boundsRef]);

  // Hand the slot to the dock's iframe
  const setSlot = useCallback(
    (el: HTMLDivElement | null) => {
      slotRef.current = el;
      setViewerVideoSlot(el);
    },
    [setViewerVideoSlot]
  );
  useEffect(() => () => setViewerVideoSlot(null), [setViewerVideoSlot]);

  const posFor = useCallback(
    (c: Corner) => ({
      left: c === "tl" || c === "bl" ? MARGIN : Math.max(MARGIN, bounds.w - width - MARGIN),
      top: c === "tl" || c === "tr" ? MARGIN : Math.max(MARGIN, bounds.h - height - MARGIN),
    }),
    [bounds, width, height]
  );

  // Slide out of the way of the playing bar
  useEffect(() => {
    if (!ytId || drag) return;
    const id = window.setInterval(() => {
      const host = boundsRef.current;
      if (!host || !bounds.w) return;
      const hr = host.getBoundingClientRect();
      const avoid: Rect[] = [];
      host.querySelectorAll<HTMLElement>("[data-avoid]").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.bottom < hr.top || r.top > hr.bottom) return;
        avoid.push({ left: r.left - hr.left, top: r.top - hr.top, right: r.right - hr.left, bottom: r.bottom - hr.top });
      });
      const rectOf = (c: Corner): Rect => {
        const p = posFor(c);
        return { left: p.left, top: p.top, right: p.left + width, bottom: p.top + height };
      };
      const free = (c: Corner) => !avoid.some((a) => overlaps(rectOf(c), a));
      const now = Date.now();
      setCorner((cur) => {
        if (!free(cur)) {
          // Nearest free corner, the preferred one first
          const order = [prefs.corner, ...CORNERS.filter((c) => c !== prefs.corner)];
          const sameSide = order.filter((c) => c[0] !== cur[0] || c[1] === cur[1]);
          const next = sameSide.find((c) => c !== cur && free(c)) ?? order.find((c) => c !== cur && free(c));
          if (next) {
            movedAt.current = now;
            return next;
          }
          return cur;
        }
        if (cur !== prefs.corner && free(prefs.corner) && now - movedAt.current > 2500) {
          movedAt.current = now;
          return prefs.corner;
        }
        return cur;
      });
    }, 300);
    return () => window.clearInterval(id);
  }, [ytId, drag, boundsRef, bounds, posFor, prefs.corner, width, height]);

  if (!ytId || !bounds.w) return null;

  const pos = drag ?? posFor(corner);

  return (
    <div
      className={`absolute z-40 flex flex-col rounded-xl overflow-hidden bg-[#12110f] ring-1 ring-white/10 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.8)] ${
        drag ? "" : "motion-safe:transition-[left,top] motion-safe:duration-300 motion-safe:ease-out"
      }`}
      style={{ left: pos.left, top: pos.top, width, height }}
    >
      <div
        className="flex items-center justify-between h-[22px] px-1.5 text-stone-500 cursor-grab active:cursor-grabbing select-none touch-none"
        title="Drag the video to another corner"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = posFor(corner);
          const hr = boundsRef.current?.getBoundingClientRect();
          if (!hr) return;
          dragOffset.current = { x: e.clientX - hr.left - p.left, y: e.clientY - hr.top - p.top };
          setDrag(p);
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const hr = boundsRef.current?.getBoundingClientRect();
          if (!hr) return;
          setDrag({
            left: Math.min(Math.max(0, e.clientX - hr.left - dragOffset.current.x), bounds.w - width),
            top: Math.min(Math.max(0, e.clientY - hr.top - dragOffset.current.y), bounds.h - height),
          });
        }}
        onPointerUp={(e) => {
          if (!drag) return;
          e.currentTarget.releasePointerCapture(e.pointerId);
          const cx = drag.left + width / 2;
          const cy = drag.top + height / 2;
          const c = `${cy < bounds.h / 2 ? "t" : "b"}${cx < bounds.w / 2 ? "l" : "r"}` as Corner;
          setDrag(null);
          setCorner(c);
          movedAt.current = Date.now();
          savePrefs({ ...prefs, corner: c });
        }}
        onPointerCancel={() => setDrag(null)}
      >
        <GripHorizontal className="w-3.5 h-3.5" aria-hidden />
        {!narrow && (
          <button
            type="button"
            onClick={() => savePrefs({ ...prefs, wide: !prefs.wide })}
            title={wide ? "Smaller video" : "Wider video"}
            aria-label={wide ? "Smaller video" : "Wider video"}
            className="p-0.5 rounded text-stone-500 hover:text-stone-200 cursor-pointer"
          >
            {wide ? <Square className="w-3 h-3" /> : <RectangleHorizontal className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>
      <div ref={setSlot} className="flex-1 bg-black" style={{ borderRadius: 0 }} />
    </div>
  );
}

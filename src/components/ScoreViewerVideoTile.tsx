"use client";

/**
 * The recording's video while the score viewer is open: a small 16:9 tile
 * (the size of the site's corner player) in a corner of the score. Drag the
 * little tab above it to move it to another corner; it stays where you put it.
 *
 * The tile only holds a slot: the dock's single YouTube iframe is positioned
 * over it (never re-mounted, always visible while playing).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { GripHorizontal } from "lucide-react";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";
import { extractYouTubeId } from "@/lib/streaming";

export type Corner = "tl" | "tr" | "bl" | "br";
const CORNERS: Corner[] = ["br", "tr", "bl", "tl"];
const MARGIN = 12;
const TAB = 14; // drag tab above the video
const WIDTH = 192;
const HEIGHT = 108;
const STORE_KEY = "opus_viewer_video_tile_v2";

export function ScoreViewerVideoTile({
  boundsRef,
  bottomInset = 0,
  onCornerChange,
}: {
  boundsRef: React.RefObject<HTMLElement | null>;
  /** Space to keep clear along the bottom (the annotation tool pill) */
  bottomInset?: number;
  /** Tells the viewer where the tile is (null when it isn't shown), so other controls can step aside */
  onCornerChange?: (corner: Corner | null) => void;
}) {
  const { track, setViewerVideoSlot } = useGlobalPlayer();
  const ytId = track?.platform === "youtube" ? extractYouTubeId(track.youtubeUrl) : null;

  const [corner, setCorner] = useState<Corner>("br");
  const [bounds, setBounds] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null);
  const dragOffset = useRef({ x: 0, y: 0 });

  useEffect(() => {
    try {
      const c = window.localStorage.getItem(STORE_KEY) as Corner | null;
      if (c && CORNERS.includes(c)) setCorner(c);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const el = boundsRef.current;
    if (!el) return;
    const measure = () => setBounds({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [boundsRef]);

  const shown = Boolean(ytId && bounds.w);
  useEffect(() => {
    onCornerChange?.(shown ? corner : null);
  }, [shown, corner, onCornerChange]);
  useEffect(() => () => onCornerChange?.(null), [onCornerChange]);

  const setSlot = useCallback((el: HTMLDivElement | null) => setViewerVideoSlot(el), [setViewerVideoSlot]);
  useEffect(() => () => setViewerVideoSlot(null), [setViewerVideoSlot]);

  const height = TAB + HEIGHT;
  const posFor = useCallback(
    (c: Corner) => ({
      left: c[1] === "l" ? MARGIN : Math.max(MARGIN, bounds.w - WIDTH - MARGIN),
      top: c[0] === "t" ? MARGIN : Math.max(MARGIN, bounds.h - height - MARGIN - bottomInset),
    }),
    [bounds, height, bottomInset]
  );

  if (!ytId || !bounds.w) return null;
  const pos = drag ?? posFor(corner);

  return (
    <div
      className={`group absolute z-40 flex flex-col ${
        drag ? "" : "motion-safe:transition-[left,top] motion-safe:duration-300 motion-safe:ease-out"
      }`}
      style={{ left: pos.left, top: pos.top, width: WIDTH, height }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-label="Move the video to another corner (drag, or press arrow keys)"
        title="Drag to move the video"
        className="self-center h-[14px] w-10 flex items-center justify-center rounded-t-md bg-[#1c1915]/90 text-stone-500 hover:text-stone-200 cursor-grab active:cursor-grabbing touch-none"
        onKeyDown={(e) => {
          const map: Record<string, (c: Corner) => Corner> = {
            ArrowLeft: (c) => `${c[0]}l` as Corner,
            ArrowRight: (c) => `${c[0]}r` as Corner,
            ArrowUp: (c) => `t${c[1]}` as Corner,
            ArrowDown: (c) => `b${c[1]}` as Corner,
          };
          const f = map[e.key];
          if (!f) return;
          e.preventDefault();
          e.stopPropagation();
          const next = f(corner);
          setCorner(next);
          try {
            window.localStorage.setItem(STORE_KEY, next);
          } catch {
            /* ignore */
          }
        }}
        onPointerDown={(e) => {
          const hr = boundsRef.current?.getBoundingClientRect();
          if (!hr) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = posFor(corner);
          dragOffset.current = { x: e.clientX - hr.left - p.left, y: e.clientY - hr.top - p.top };
          setDrag(p);
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const hr = boundsRef.current?.getBoundingClientRect();
          if (!hr) return;
          setDrag({
            left: Math.min(Math.max(0, e.clientX - hr.left - dragOffset.current.x), bounds.w - WIDTH),
            top: Math.min(Math.max(0, e.clientY - hr.top - dragOffset.current.y), bounds.h - height),
          });
        }}
        onPointerUp={(e) => {
          if (!drag) return;
          e.currentTarget.releasePointerCapture(e.pointerId);
          const c = `${drag.top + height / 2 < bounds.h / 2 ? "t" : "b"}${
            drag.left + WIDTH / 2 < bounds.w / 2 ? "l" : "r"
          }` as Corner;
          setDrag(null);
          setCorner(c);
          try {
            window.localStorage.setItem(STORE_KEY, c);
          } catch {
            /* ignore */
          }
        }}
        onPointerCancel={() => setDrag(null)}
      >
        <GripHorizontal className="w-3.5 h-3" aria-hidden />
      </div>
      <div ref={setSlot} className="flex-1 rounded-xl bg-black shadow-[0_14px_40px_-12px_rgba(0,0,0,0.8)]" />
    </div>
  );
}

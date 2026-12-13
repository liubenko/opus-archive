"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  isAlive,
  relationMeta,
  RELATION_META,
  type ExploreComposer,
  type ExploreRelation,
} from "@/lib/explore/types";

interface InfluenceWebProps {
  composers: ExploreComposer[];
  relations: ExploreRelation[];
  year: number;
  selectedId: number | null;
  hoveredId: number | null;
  pathIds: number[] | null;
  onSelect: (id: number | null) => void;
  onHover: (id: number | null) => void;
}

interface Node {
  c: ExploreComposer;
  /** Pixel position in the un-zoomed canvas. */
  x: number;
  y: number;
  r: number;
  deg: number;
}

function hash(n: number) {
  const s = Math.sin(n * 9301 + 49297) * 233280;
  return s - Math.floor(s);
}

const PAD = { l: 28, r: 28, t: 70, b: 58 };

/**
 * Time warp: blends a linear year axis with the birth-year distribution, so the
 * empty Middle Ages shrink and the crowded 19th–20th centuries get room.
 */
export function makeWarp(births: number[], minYear: number, maxYear: number) {
  const sorted = [...births].sort((a, b) => a - b);
  const n = sorted.length;
  const quant = (yr: number) => {
    if (yr <= sorted[0]) return 0;
    if (yr >= sorted[n - 1]) return 1;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] <= yr) lo = mid;
      else hi = mid;
    }
    const f = sorted[hi] === sorted[lo] ? 0 : (yr - sorted[lo]) / (sorted[hi] - sorted[lo]);
    return (lo + f) / (n - 1);
  };
  const qMin = quant(minYear);
  const qMax = quant(maxYear);
  return (yr: number) => {
    const lin = (yr - minYear) / (maxYear - minYear);
    const q = (quant(yr) - qMin) / Math.max(1e-6, qMax - qMin);
    return 0.28 * lin + 0.72 * q;
  };
}

/** Deterministic layout in pixels: x = warped birth year, y relaxed by links + collision. */
function layout(composers: ExploreComposer[], relations: ExploreRelation[], W: number, H: number) {
  const ids = new Set<number>();
  relations.forEach((r) => {
    ids.add(r.s);
    ids.add(r.t);
  });
  const list = composers.filter((c) => ids.has(c.id));
  if (!list.length) return { nodes: [] as Node[], warp: (y: number) => y, minYear: 1600, maxYear: 2000 };
  const minYear = Math.min(...list.map((c) => c.birth)) - 6;
  const maxYear = Math.max(...list.map((c) => c.birth)) + 6;
  const warp = makeWarp(
    list.map((c) => c.birth),
    minYear,
    maxYear
  );
  const iw = Math.max(200, W - PAD.l - PAD.r);
  const ih = Math.max(120, H - PAD.t - PAD.b);

  const deg = new Map<number, number>();
  relations.forEach((r) => {
    deg.set(r.s, (deg.get(r.s) ?? 0) + 1);
    deg.set(r.t, (deg.get(r.t) ?? 0) + 1);
  });
  const maxDeg = Math.max(1, ...deg.values());

  const nodes: Node[] = list.map((c) => {
    const d = deg.get(c.id) ?? 0;
    return {
      c,
      x: PAD.l + warp(c.birth) * iw,
      y: PAD.t + (0.1 + hash(c.id) * 0.8) * ih,
      r: 3.5 + Math.sqrt(d / maxDeg) * 7.5,
      deg: d,
    };
  });
  const idx = new Map(nodes.map((n, i) => [n.c.id, i]));
  const links = relations
    .map((r) => [idx.get(r.s), idx.get(r.t)] as const)
    .filter((l): l is readonly [number, number] => l[0] != null && l[1] != null);

  const anchorX = nodes.map((n) => n.x);
  const vx = new Float64Array(nodes.length);
  const vy = new Float64Array(nodes.length);
  const GAP = 9;
  for (let iter = 0; iter < 300; iter++) {
    const alpha = 1 - iter / 300;
    for (const [a, b] of links) {
      const dy = nodes[b].y - nodes[a].y;
      vy[a] += dy * 0.012 * alpha;
      vy[b] -= dy * 0.012 * alpha;
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[j].x - nodes[i].x;
        const dy = nodes[j].y - nodes[i].y;
        const min = nodes[i].r + nodes[j].r + GAP;
        const d2 = dx * dx + dy * dy;
        if (d2 < min * min) {
          const d = Math.sqrt(d2) || 0.01;
          const push = ((min - d) / d) * 0.5;
          vx[i] -= dx * push * 0.35;
          vx[j] += dx * push * 0.35;
          vy[i] -= dy * push;
          vy[j] += dy * push;
        }
      }
    }
    for (let i = 0; i < nodes.length; i++) {
      vy[i] += (PAD.t + ih / 2 - nodes[i].y) * 0.0004 * alpha;
      vx[i] += (anchorX[i] - nodes[i].x) * 0.12;
      nodes[i].x += vx[i];
      nodes[i].y = Math.min(PAD.t + ih - nodes[i].r, Math.max(PAD.t + nodes[i].r, nodes[i].y + vy[i]));
      vx[i] *= 0.5;
      vy[i] *= 0.55;
    }
  }
  // Stretch vertically to use the whole canvas (only ever increases spacing).
  const ys = nodes.map((nd) => nd.y);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  if (hi - lo > 1e-6) {
    const top = PAD.t + 14;
    const bottom = PAD.t + ih - 14;
    nodes.forEach((nd) => (nd.y = top + ((nd.y - lo) / (hi - lo)) * (bottom - top)));
  }
  return { nodes, warp, minYear, maxYear };
}

function InfluenceWebImpl({
  composers,
  relations,
  year,
  selectedId,
  hoveredId,
  pathIds,
  onSelect,
  onHover,
}: InfluenceWebProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 480 });
  const [view, setView] = useState({ k: 1, tx: 0, ty: 0 });
  const panRef = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = size.w;
  const H = size.h;
  const { nodes, warp, minYear, maxYear } = useMemo(() => layout(composers, relations, W, H), [composers, relations, W, H]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.c.id, n])), [nodes]);
  const yearX = (yr: number) => PAD.l + warp(yr) * (W - PAD.l - PAD.r);
  // screen projection (labels are drawn unscaled, on top)
  const px = (x: number) => x * view.k + view.tx;
  const py = (y: number) => y * view.k + view.ty;

  const focus = selectedId ?? hoveredId;
  const neighbours = useMemo(() => {
    const s = new Set<number>();
    if (focus == null) return s;
    relations.forEach((r) => {
      if (r.s === focus) s.add(r.t);
      if (r.t === focus) s.add(r.s);
    });
    return s;
  }, [focus, relations]);
  const pathSet = useMemo(() => new Set(pathIds ?? []), [pathIds]);
  const pathEdges = useMemo(() => {
    const s = new Set<string>();
    if (!pathIds) return s;
    for (let i = 0; i < pathIds.length - 1; i++) {
      s.add(`${pathIds[i]}-${pathIds[i + 1]}`);
      s.add(`${pathIds[i + 1]}-${pathIds[i]}`);
    }
    return s;
  }, [pathIds]);
  const dimming = focus != null || pathSet.size > 0;

  // Wheel: pinch / mouse wheel zooms, two-finger trackpad swipe pans; never scrolls the page.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let trackpadUntil = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      const looksLikeMouse =
        e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Math.abs(e.deltaY % 1) < 1e-6 && now > trackpadUntil);
      if (!e.ctrlKey && !looksLikeMouse) {
        trackpadUntil = now + 300;
        setView((v) => ({ ...v, tx: v.tx - e.deltaX, ty: v.ty - e.deltaY }));
        return;
      }
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      const speed = e.ctrlKey ? 0.01 : 0.0015;
      setView((v) => {
        const k = Math.min(5, Math.max(0.7, v.k * Math.exp(-e.deltaY * speed)));
        const f = k / v.k;
        return { k, tx: mx - (mx - v.tx) * f, ty: my - (my - v.ty) * f };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Axis ticks: every 50 years, dropping any that would crowd the previous one.
  const ticks = useMemo(() => {
    const out: number[] = [];
    let last = -Infinity;
    for (let y = Math.ceil(minYear / 50) * 50; y <= maxYear; y += 50) {
      const x = PAD.l + warp(y) * (W - PAD.l - PAD.r);
      if (x - last < 46) continue;
      out.push(y);
      last = x;
    }
    return out;
  }, [minYear, maxYear, warp, W]);

  const yearInt = Math.round(year);
  const headX = yearX(yearInt);

  // ── Collision-free labels, placed greedily by importance, in screen space ──
  const labels = useMemo(() => {
    const placed: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
    const out: Array<{ id: number; x: number; y: number; anchor: "start" | "end" | "middle"; text: string; focus: boolean; lit: boolean }> = [];
    const circles = nodes.map((n) => ({ x: px(n.x), y: py(n.y), r: n.r * Math.sqrt(view.k) }));
    const hitsCircle = (b: { x0: number; y0: number; x1: number; y1: number }, self: number) =>
      circles.some((c, i) => i !== self && c.x + c.r > b.x0 && c.x - c.r < b.x1 && c.y + c.r > b.y0 && c.y - c.r < b.y1);
    const hitsLabel = (b: { x0: number; y0: number; x1: number; y1: number }) =>
      placed.some((p) => p.x0 < b.x1 + 3 && p.x1 + 3 > b.x0 && p.y0 < b.y1 + 1 && p.y1 + 1 > b.y0);
    const order = nodes
      .map((n, i) => ({ n, i }))
      .sort((A, B) => {
        const rank = (n: Node) =>
          (n.c.id === focus ? 1e6 : 0) + (pathSet.has(n.c.id) ? 1e5 : 0) + (neighbours.has(n.c.id) ? 1e4 : 0) + n.deg * 10 + Math.min(9, n.c.works / 50);
        return rank(B.n) - rank(A.n);
      });
    const maxLabels = dimming ? 60 : Math.round(14 + 18 * view.k);
    for (const { n, i } of order) {
      if (out.length >= maxLabels) break;
      const id = n.c.id;
      const isFocus = id === focus;
      const lit = !dimming || isFocus || neighbours.has(id) || pathSet.has(id);
      if (dimming && !lit) continue;
      const text = isFocus ? n.c.name : n.c.short;
      const fs = isFocus ? 13 : 11;
      const tw = text.length * fs * 0.52;
      const c = circles[i];
      const gap = c.r + 4;
      const cands: Array<[number, number, "start" | "end" | "middle"]> = [
        [c.x + gap, c.y + fs * 0.35, "start"],
        [c.x - gap, c.y + fs * 0.35, "end"],
        [c.x, c.y - gap - 2, "middle"],
        [c.x, c.y + gap + fs, "middle"],
      ];
      const must = isFocus || pathSet.has(id);
      let done = false;
      for (const pass of must ? [0, 1] : [0]) {
        for (const [x, y, anchor] of cands) {
          const x0 = anchor === "start" ? x : anchor === "end" ? x - tw : x - tw / 2;
          const box = { x0, y0: y - fs * 0.85, x1: x0 + tw, y1: y + fs * 0.25 };
          if (box.x0 < 4 || box.x1 > W - 4 || box.y0 < 8 || box.y1 > H - PAD.b + 4) continue;
          // second pass (focus / path only): accept overlap rather than lose the name
          if (pass === 0 && (box.y0 < PAD.t - 6 || hitsLabel(box) || hitsCircle(box, i))) continue;
          placed.push(box);
          out.push({ id, x, y, anchor, text, focus: isFocus, lit });
          done = true;
          break;
        }
        if (done) break;
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, view, focus, neighbours, pathSet, dimming, W, H]);

  return (
    <div
      ref={wrapRef}
      className="relative h-full w-full touch-none overflow-hidden bg-[#0d0c0a] cursor-grab active:cursor-grabbing"
      onPointerDown={(e) => {
        panRef.current = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty, moved: false };
      }}
      onPointerMove={(e) => {
        const p = panRef.current;
        if (!p) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) p.moved = true;
        if (p.moved) setView((v) => ({ ...v, tx: p.tx + dx, ty: p.ty + dy }));
      }}
      onPointerUp={() => {
        const moved = panRef.current?.moved;
        panRef.current = null;
        if (!moved && hoveredId == null) onSelect(null);
      }}
      onPointerLeave={() => (panRef.current = null)}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_60%_45%,rgba(212,175,106,0.06),transparent_65%)]" />
      <svg width={W} height={H} className="absolute inset-0">
        <g transform={`translate(${view.tx} ${view.ty}) scale(${view.k})`}>
          {/* time grid */}
          {ticks.map((d) => (
            <line
              key={d}
              x1={yearX(d)}
              x2={yearX(d)}
              y1={PAD.t - 10}
              y2={H - PAD.b + 6}
              stroke="#d4af6a"
              strokeOpacity={d % 100 === 0 ? 0.09 : 0.04}
              strokeWidth={1 / view.k}
            />
          ))}
          {/* playhead */}
          {yearInt >= minYear && yearInt <= maxYear && (
            <line
              x1={headX}
              x2={headX}
              y1={PAD.t - 10}
              y2={H - PAD.b + 6}
              stroke="#f0d49a"
              strokeOpacity={0.45}
              strokeDasharray={`${2 / view.k} ${4 / view.k}`}
              strokeWidth={1 / view.k}
              pointerEvents="none"
            />
          )}

          {/* edges */}
          {relations.map((r, i) => {
            const a = byId.get(r.s);
            const b = byId.get(r.t);
            if (!a || !b) return null;
            const meta = relationMeta(r.type);
            const onPath = pathEdges.has(`${r.s}-${r.t}`);
            const touches = focus != null && (r.s === focus || r.t === focus);
            const lit = onPath || touches;
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2 - Math.min(50, Math.abs(b.x - a.x) * 0.16);
            return (
              <path
                key={i}
                d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
                fill="none"
                stroke={onPath ? "#f0d49a" : meta.hex}
                strokeWidth={(onPath ? 2.4 : lit ? 1.5 : 0.7) / view.k}
                strokeDasharray={onPath || !meta.dash ? undefined : meta.dash.split(" ").map((v) => Number(v) / view.k).join(" ")}
                strokeOpacity={dimming ? (lit ? 0.9 : 0.04) : 0.2}
                className="transition-[stroke-opacity] duration-300"
              />
            );
          })}

          {/* nodes */}
          {nodes.map((n) => {
            const id = n.c.id;
            const alive = isAlive(n.c, yearInt);
            const isFocus = id === focus;
            const marked = isFocus || pathSet.has(id);
            const lit = !dimming || isFocus || neighbours.has(id) || pathSet.has(id);
            const r = n.r / Math.sqrt(view.k);
            return (
              <g
                key={id}
                transform={`translate(${n.x} ${n.y})`}
                opacity={lit ? 1 : 0.15}
                className="cursor-pointer transition-opacity duration-300"
                onPointerEnter={() => onHover(id)}
                onPointerLeave={() => onHover(null)}
                onPointerUp={(e) => {
                  if (panRef.current?.moved) return;
                  e.stopPropagation();
                  panRef.current = null;
                  onSelect(id);
                }}
              >
                <circle r={r + 6 / view.k} fill="transparent" />
                {alive && <circle r={r * 2} fill={n.c.hex} opacity={0.16} />}
                <circle
                  r={r}
                  fill={alive ? n.c.hex : "#14120f"}
                  fillOpacity={alive ? 0.95 : 1}
                  stroke={marked ? "#f0d49a" : n.c.hex}
                  strokeOpacity={alive || marked ? 1 : 0.55}
                  strokeWidth={(marked ? 2.2 : 1.1) / view.k}
                />
              </g>
            );
          })}
        </g>

        {/* labels (screen space, never overlapping) */}
        <g pointerEvents="none">
          {labels.map((l) => (
            <text
              key={l.id}
              x={l.x}
              y={l.y}
              textAnchor={l.anchor}
              fontSize={l.focus ? 13 : 11}
              className="font-serif"
              fill={l.focus ? "#f0d49a" : "#e4d8c2"}
              fillOpacity={l.focus ? 1 : 0.88}
              style={{ paintOrder: "stroke", stroke: "#0d0c0a", strokeWidth: 3, strokeLinejoin: "round" }}
            >
              {l.text}
            </text>
          ))}
        </g>

        {/* axis (screen space, bottom) */}
        <g pointerEvents="none">
          {ticks.map((d) => {
            const x = px(yearX(d));
            if (x < 12 || x > W - 12) return null;
            return (
              <text key={d} x={x} y={H - PAD.b + 22} textAnchor="middle" className="font-mono" fontSize={9.5} fill="#7d7264">
                {d}
              </text>
            );
          })}
          {yearInt >= minYear && yearInt <= maxYear && px(headX) > 20 && px(headX) < W - 20 && (
            <g transform={`translate(${px(headX)} ${H - PAD.b + 22})`}>
              <rect x={-20} y={-11} width={40} height={15} rx={4} fill="#0d0c0a" stroke="#f0d49a" strokeOpacity={0.5} />
              <text textAnchor="middle" y={0} className="font-mono" fontSize={10} fill="#f0d49a">
                {yearInt}
              </text>
            </g>
          )}
        </g>
      </svg>

      {/* legend */}
      <div className="pointer-events-none absolute bottom-2.5 left-4 right-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-stone-500">
        {Object.entries(RELATION_META).map(([k, m]) => (
          <span key={k} className="flex items-center gap-1.5">
            <svg width="16" height="6" aria-hidden>
              <line x1="0" x2="16" y1="3" y2="3" stroke={m.hex} strokeWidth="1.6" strokeDasharray={m.dash} />
            </svg>
            {m.label}
          </span>
        ))}
        <span className="ml-auto hidden normal-case tracking-[0.08em] text-stone-600 lg:inline">placed by birth year · filled = alive in {yearInt}</span>
      </div>
      {(view.k !== 1 || view.tx !== 0 || view.ty !== 0) && (
        <button
          type="button"
          onClick={() => setView({ k: 1, tx: 0, ty: 0 })}
          className="absolute right-3 top-4 rounded-lg border border-[#d4af6a]/25 bg-[#0b0a09]/80 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-stone-300 backdrop-blur hover:text-[#f0d49a]"
        >
          Reset view
        </button>
      )}
    </div>
  );
}

export const InfluenceWeb = memo(InfluenceWebImpl);

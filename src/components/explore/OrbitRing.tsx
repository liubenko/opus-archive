"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  isAlive,
  relationMeta,
  RELATION_META,
  type ExploreComposer,
  type ExploreRelation,
} from "@/lib/explore/types";
import { makeWarp } from "./InfluenceWeb";

interface OrbitRingProps {
  composers: ExploreComposer[];
  relations: ExploreRelation[];
  year: number;
  selectedId: number | null;
  hoveredId: number | null;
  pathIds: number[] | null;
  onSelect: (id: number | null) => void;
  onHover: (id: number | null) => void;
}

interface Spoke {
  c: ExploreComposer;
  a: number; // angle, radians, 0 = 12 o'clock, clockwise
  bar: number; // bar length factor 0..1
}

/** Room at 12 o'clock where the ring opens: the seam between first and last composer. */
const GAP = 0.16;
const TAU = Math.PI * 2;

/**
 * Composers in the ring: everyone with a lineage, plus the most catalogued of the rest,
 * so the circle stays legible (~240 spokes).
 */
function pickSpokes(composers: ExploreComposer[], relations: ExploreRelation[]) {
  const linked = new Set<number>();
  for (const r of relations) {
    linked.add(r.s);
    linked.add(r.t);
  }
  const rest = composers.filter((c) => !linked.has(c.id)).sort((a, b) => b.works - a.works);
  const keep = new Set([...linked, ...rest.slice(0, Math.max(0, 240 - linked.size)).map((c) => c.id)]);
  return composers.filter((c) => keep.has(c.id)).sort((a, b) => a.birth - b.birth || b.works - a.works);
}

function OrbitRingImpl({ composers, relations, year, selectedId, hoveredId, pathIds, onSelect, onHover }: OrbitRingProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 600 });
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Geometry (independent of time & selection) ────────────────────────────
  const geo = useMemo(() => {
    const list = pickSpokes(composers, relations);
    const n = list.length;
    const minY = list[0]?.birth ?? 1100;
    const maxY = list[n - 1]?.birth ?? 2000;
    const warp = makeWarp(list.map((c) => c.birth), minY, maxY);
    const maxWorks = Math.max(1, ...list.map((c) => c.works));
    // Blend chronology with even spacing, so crowded decades never overlap.
    const spokes: Spoke[] = list.map((c, i) => {
      const f = 0.45 * warp(c.birth) + 0.55 * (n > 1 ? i / (n - 1) : 0.5);
      return { c, a: GAP / 2 + f * (TAU - GAP), bar: Math.sqrt(c.works / maxWorks) };
    });
    const byId = new Map(spokes.map((s) => [s.c.id, s]));
    // Year → angle, piecewise-linear through the spokes.
    const yearAngle = (y: number) => {
      if (!spokes.length) return 0;
      if (y <= spokes[0].c.birth) return spokes[0].a;
      for (let i = 1; i < spokes.length; i++) {
        const p = spokes[i - 1];
        const q = spokes[i];
        if (y <= q.c.birth) {
          const span = q.c.birth - p.c.birth;
          return span <= 0 ? q.a : p.a + ((y - p.c.birth) / span) * (q.a - p.a);
        }
      }
      return spokes[spokes.length - 1].a;
    };
    // Contiguous era runs for the coloured band.
    const runs: Array<{ era: string; hex: string; a0: number; a1: number }> = [];
    for (const s of spokes) {
      const last = runs[runs.length - 1];
      if (last && last.era === s.c.era) last.a1 = s.a;
      else runs.push({ era: s.c.era, hex: s.c.hex, a0: s.a, a1: s.a });
    }
    const links = relations.filter((r) => byId.has(r.s) && byId.has(r.t) && r.s !== r.t);
    const degree = new Map<number, number>();
    for (const r of links) {
      degree.set(r.s, (degree.get(r.s) ?? 0) + 1);
      degree.set(r.t, (degree.get(r.t) ?? 0) + 1);
    }
    return { spokes, byId, yearAngle, runs, links, degree };
  }, [composers, relations]);

  const W = size.w;
  const H = size.h;
  const cx = W / 2;
  // Sit a touch low: the floating search bar owns the top edge, the legend the bottom.
  const cy = H / 2 + 14;
  // Room outside the ring for bars + labels.
  const R = Math.max(80, Math.min(W / 2 - 130, H / 2 - 96));
  const barMax = Math.max(14, R * 0.13);
  const pt = (a: number, r: number): [number, number] => [cx + Math.sin(a) * r, cy - Math.cos(a) * r];

  // ── Focus ─────────────────────────────────────────────────────────────────
  const focus = hoveredId ?? selectedId;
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
  const neighbours = useMemo(() => {
    const s = new Set<number>();
    if (focus == null) return s;
    for (const r of geo.links) {
      if (r.s === focus) s.add(r.t);
      if (r.t === focus) s.add(r.s);
    }
    return s;
  }, [focus, geo.links]);
  const dimming = focus != null || pathSet.size > 0;
  const lit = (id: number) => !dimming || id === focus || neighbours.has(id) || pathSet.has(id);

  // ── Chords ────────────────────────────────────────────────────────────────
  const chords = useMemo(() => {
    const rIn = R - 4;
    return geo.links.map((r) => {
      const A = geo.byId.get(r.s)!;
      const B = geo.byId.get(r.t)!;
      const [x1, y1] = pt(A.a, rIn);
      const [x2, y2] = pt(B.a, rIn);
      // Wider spans dive deeper toward the centre.
      let d = Math.abs(A.a - B.a);
      if (d > Math.PI) d = TAU - d;
      const pull = 0.12 + 0.55 * (1 - d / Math.PI);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const qx = cx + (mx - cx) * pull;
      const qy = cy + (my - cy) * pull;
      return { r, d: `M${x1.toFixed(1)},${y1.toFixed(1)} Q${qx.toFixed(1)},${qy.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}` };
    });
    // pt depends on cx/cy/R only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, R, cx, cy]);

  // ── Labels: greedy by angular room, most important first ─────────────────
  const labels = useMemo(() => {
    const rLab = R + barMax + 8;
    const minGap = 12.5 / rLab; // radians a label line needs
    const prio = (s: Spoke) => {
      const id = s.c.id;
      if (id === focus || pathSet.has(id)) return 1e6;
      if (dimming && neighbours.has(id)) return 1e5 + s.c.works;
      const alive = isAlive(s.c, year) ? 5e4 : 0;
      return alive + s.c.works + (geo.degree.get(id) ?? 0) * 8;
    };
    const order = [...geo.spokes].filter((s) => lit(s.c.id)).sort((a, b) => prio(b) - prio(a));
    const placed: number[] = [];
    const out: Spoke[] = [];
    const cap = dimming ? 70 : 46;
    for (const s of order) {
      if (out.length >= cap) break;
      const must = s.c.id === focus || pathSet.has(s.c.id);
      if (!must && placed.some((a) => Math.abs(a - s.a) < minGap)) continue;
      placed.push(s.a);
      out.push(s);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, focus, neighbours, pathSet, dimming, year, R, barMax]);

  // ── Year hand ─────────────────────────────────────────────────────────────
  const handA = geo.yearAngle(year);
  const aliveCount = useMemo(() => geo.spokes.filter((s) => isAlive(s.c, year)).length, [geo, year]);
  const focused = focus != null ? geo.byId.get(focus)?.c ?? null : null;

  const arc = (a0: number, a1: number, r: number) => {
    const [x0, y0] = pt(a0, r);
    const [x1, y1] = pt(a1, r);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 ${large} 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
  };

  // Century ticks on the inner rim.
  const ticks = useMemo(() => {
    const out: Array<{ y: number; a: number }> = [];
    const first = geo.spokes[0]?.c.birth ?? 1200;
    const last = geo.spokes[geo.spokes.length - 1]?.c.birth ?? 2000;
    let prevA = -1;
    for (let y = Math.ceil(first / 50) * 50; y <= last; y += 50) {
      const a = geo.yearAngle(y);
      if (prevA >= 0 && (a - prevA) * (R - 18) < 34) continue;
      if (y % 100 !== 0 && (a - prevA) * (R - 18) < 60) continue;
      out.push({ y, a });
      prevA = a;
    }
    return out;
  }, [geo, R]);

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden bg-[radial-gradient(ellipse_at_center,#17140f_0%,#0b0a09_70%)]">
      <svg width={W} height={H} className="block select-none" onClick={() => onSelect(null)} role="img" aria-label="Orbit: composers around a ring of time, joined by lineages">
        <defs>
          <radialGradient id="orbit-core" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#d4af6a" stopOpacity="0.07" />
            <stop offset="100%" stopColor="#d4af6a" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="orbit-hand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f0d49a" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#f0d49a" stopOpacity="0" />
          </linearGradient>
        </defs>

        <circle cx={cx} cy={cy} r={R} fill="url(#orbit-core)" />
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="#d4af6a" strokeOpacity={0.12} />
        <circle cx={cx} cy={cy} r={R - 22} fill="none" stroke="#ffffff" strokeOpacity={0.04} strokeDasharray="2 5" />

        {/* era band */}
        {geo.runs.map((run, i) => {
          const pad = 0.004;
          const a0 = run.a0 - pad;
          const a1 = Math.max(run.a1 + pad, a0 + 0.01);
          const mid = (a0 + a1) / 2;
          const [lx, ly] = pt(mid, R - 32);
          const room = (a1 - a0) * (R - 32);
          return (
            <g key={`${run.era}-${i}`}>
              <path d={arc(a0, a1, R - 9)} stroke={run.hex} strokeOpacity={0.55} strokeWidth={3} fill="none" strokeLinecap="butt" />
              {room > run.era.length * 6.2 && (
                <text
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${((mid * 180) / Math.PI + (mid > Math.PI / 2 && mid < (3 * Math.PI) / 2 ? 180 : 0)).toFixed(1)} ${lx.toFixed(1)} ${ly.toFixed(1)})`}
                  className="pointer-events-none font-mono uppercase"
                  style={{ fontSize: 8.5, letterSpacing: "0.18em" }}
                  fill={run.hex}
                  fillOpacity={dimming ? 0.25 : 0.6}
                >
                  {run.era}
                </text>
              )}
            </g>
          );
        })}

        {/* century ticks */}
        {ticks.map(({ y, a }) => {
          const [x0, y0] = pt(a, R - 14);
          const [x1, y1] = pt(a, R - 20);
          const [tx, ty] = pt(a, R - 46);
          return (
            <g key={y} className="pointer-events-none">
              <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#a8a092" strokeOpacity={0.4} />
              <text x={tx} y={ty} textAnchor="middle" dominantBaseline="middle" className="font-mono" style={{ fontSize: 9.5 }} fill="#8f846f" fillOpacity={dimming ? 0.35 : 0.75}>
                {y}
              </text>
            </g>
          );
        })}

        {/* chords */}
        <g fill="none">
          {chords.map(({ r, d }, i) => {
            const meta = relationMeta(r.type);
            const onPath = pathEdges.has(`${r.s}-${r.t}`);
            const touches = focus != null && (r.s === focus || r.t === focus);
            const A = geo.byId.get(r.s)!.c;
            const B = geo.byId.get(r.t)!.c;
            const live = isAlive(A, year) || isAlive(B, year);
            const op = onPath ? 0.95 : touches ? 0.85 : dimming ? 0.035 : live ? 0.42 : 0.13;
            return (
              <path
                key={i}
                d={d}
                stroke={onPath ? "#f0d49a" : meta.hex}
                strokeOpacity={op}
                strokeWidth={onPath ? 2.4 : touches ? 1.6 : live ? 1.1 : 0.8}
                strokeDasharray={touches || onPath ? undefined : meta.dash}
                style={{ transition: "stroke-opacity 0.25s" }}
              />
            );
          })}
        </g>

        {/* year hand */}
        {(() => {
          const [hx, hy] = pt(handA, R + barMax + 4);
          const [ix, iy] = pt(handA, R * 0.28);
          return (
            <g className="pointer-events-none">
              <line x1={ix} y1={iy} x2={hx} y2={hy} stroke="#f0d49a" strokeOpacity={0.55} strokeWidth={1.2} />
              <circle cx={hx} cy={hy} r={3} fill="#f0d49a" />
            </g>
          );
        })()}

        {/* spokes: outer work bars + node dots */}
        {geo.spokes.map((s) => {
          const alive = isAlive(s.c, year);
          const on = lit(s.c.id);
          const isF = s.c.id === focus || pathSet.has(s.c.id);
          const [x0, y0] = pt(s.a, R + 3);
          const [x1, y1] = pt(s.a, R + 3 + Math.max(2, s.bar * barMax));
          const [nx, ny] = pt(s.a, R);
          const deg = geo.degree.get(s.c.id) ?? 0;
          return (
            <g
              key={s.c.id}
              onMouseEnter={() => onHover(s.c.id)}
              onMouseLeave={() => onHover(null)}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(s.c.id);
              }}
              className="cursor-pointer"
              opacity={on ? 1 : 0.22}
              style={{ transition: "opacity 0.25s" }}
            >
              <line x1={x0} y1={y0} x2={x1} y2={y1} stroke={s.c.hex} strokeOpacity={alive || isF ? 0.95 : 0.35} strokeWidth={isF ? 3 : 2} strokeLinecap="round" />
              <circle
                cx={nx}
                cy={ny}
                r={isF ? 5 : deg ? 2.6 + Math.min(2, deg / 6) : 1.8}
                fill={alive || isF ? s.c.hex : "#0b0a09"}
                stroke={s.c.hex}
                strokeOpacity={0.8}
                strokeWidth={1}
              />
              {isF && <circle cx={nx} cy={ny} r={9} fill="none" stroke="#f0d49a" strokeOpacity={0.8} />}
              {/* generous hit target */}
              <circle cx={(nx + x1) / 2} cy={(ny + y1) / 2} r={Math.max(7, (s.bar * barMax) / 2 + 5)} fill="transparent" />
            </g>
          );
        })}

        {/* labels, radial */}
        {labels.map((s) => {
          const [lx, ly] = pt(s.a, R + barMax + 8);
          const deg = (s.a * 180) / Math.PI - 90;
          const flip = s.a > Math.PI;
          const isF = s.c.id === focus || pathSet.has(s.c.id);
          const alive = isAlive(s.c, year);
          return (
            <text
              key={s.c.id}
              x={lx}
              y={ly}
              dominantBaseline="middle"
              textAnchor={flip ? "end" : "start"}
              transform={`rotate(${(flip ? deg + 180 : deg).toFixed(2)} ${lx.toFixed(1)} ${ly.toFixed(1)})`}
              onMouseEnter={() => onHover(s.c.id)}
              onMouseLeave={() => onHover(null)}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(s.c.id);
              }}
              className="cursor-pointer"
              style={{ fontSize: isF ? 12.5 : 11, fontWeight: isF ? 600 : 400 }}
              fill={isF ? "#f0d49a" : alive ? "#e4d8c2" : "#8f846f"}
              stroke="#0b0a09"
              strokeWidth={3}
              paintOrder="stroke"
            >
              {s.c.short}
            </text>
          );
        })}

        {/* centre readout */}
        <g className="pointer-events-none" textAnchor="middle">
          {focused ? (
            <>
              <text x={cx} y={cy - 10} className="font-serif" style={{ fontSize: Math.min(26, R * 0.11) }} fill="#f3efe6">
                {focused.name}
              </text>
              <text x={cx} y={cy + 14} className="font-mono uppercase" style={{ fontSize: 10, letterSpacing: "0.16em" }} fill={focused.hex}>
                {focused.birth}–{focused.death ?? ""} · {focused.era}
              </text>
              <text x={cx} y={cy + 32} className="font-mono" style={{ fontSize: 10 }} fill="#8f846f">
                {neighbours.size} lineage{neighbours.size === 1 ? "" : "s"} · {focused.works} works
              </text>
            </>
          ) : (
            <>
              <text x={cx} y={cy + 4} className="font-serif tabular-nums" style={{ fontSize: Math.min(64, R * 0.26) }} fill="#f3efe6" fillOpacity={0.9}>
                {year}
              </text>
              <text x={cx} y={cy + Math.min(64, R * 0.26) * 0.5 + 10} className="font-mono uppercase" style={{ fontSize: 9.5, letterSpacing: "0.2em" }} fill="#8f846f">
                {aliveCount} alive on the ring
              </text>
            </>
          )}
        </g>
      </svg>

      {/* legend */}
      <div className="pointer-events-none absolute bottom-3 left-4 right-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-stone-500">
        {Object.entries(RELATION_META)
          .filter(([k]) => k !== "contemporary_of")
          .map(([k, m]) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className="h-px w-4" style={{ background: m.hex }} />
              {m.label}
            </span>
          ))}
        <span className="normal-case tracking-normal text-stone-600">clockwise by birth · bars = works in the archive · hand = {year}</span>
      </div>
    </div>
  );
}

export const OrbitRing = memo(OrbitRingImpl);

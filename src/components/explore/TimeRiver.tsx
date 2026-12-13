"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  HISTORY_EVENTS,
  HISTORY_KIND_META,
  MUSIC_PERIODS,
  type HistoryEvent,
} from "@/lib/explore/history";
import {
  T_MAX,
  clampYear,
  fracToYear,
  isAlive,
  yearToFrac,
  type ExploreComposer,
} from "@/lib/explore/types";

interface TimeRiverProps {
  composers: ExploreComposer[];
  outputByYear: Array<[number, number]>;
  /** Float year: drives the playhead smoothly. */
  year: number;
  selectedId: number | null;
  hoveredId: number | null;
  pathIds: number[] | null;
  showHistory: boolean;
  onScrub: (year: number) => void;
  onScrubEnd?: () => void;
  onSelect: (id: number) => void;
  onHover: (id: number | null) => void;
  onEventPick: (e: HistoryEvent) => void;
}

const PAD_X = 14;
const ERA_H = 16;
const AXIS_H = 16;
const HIST_H = 26;

type Hover =
  | { kind: "composer"; c: ExploreComposer; x: number; y: number }
  | { kind: "event"; e: HistoryEvent; x: number; y: number };

const TICKS = [1100, 1200, 1300, 1400, 1450, 1500, 1550, 1600, 1650, 1700, 1750, 1800, 1850, 1900, 1950, 2000];

function smooth(series: Array<[number, number]>, radius = 3) {
  const map = new Map(series);
  const out: Array<[number, number]> = [];
  const start = 1400;
  for (let y = start; y <= 2025; y++) {
    let sum = 0;
    let n = 0;
    for (let k = -radius; k <= radius; k++) {
      sum += map.get(y + k) ?? 0;
      n++;
    }
    out.push([y, sum / n]);
  }
  return out;
}

/** Interval-pack lifespans into rows so they read as a flowing river. */
function packRows(composers: ExploreComposer[]) {
  const sorted = [...composers].sort((a, b) => a.birth - b.birth);
  const ends: number[] = [];
  const row = new Map<number, number>();
  for (const c of sorted) {
    const end = c.death ?? T_MAX - 4;
    let r = ends.findIndex((e) => e + 3 < c.birth);
    if (r === -1) {
      r = ends.length;
      ends.push(end);
    } else ends[r] = end;
    row.set(c.id, r);
  }
  return { row, rows: Math.max(1, ends.length), sorted };
}

function TimeRiverImpl({
  composers,
  outputByYear,
  year,
  selectedId,
  hoveredId,
  pathIds,
  showHistory,
  onScrub,
  onScrubEnd,
  onSelect,
  onHover,
  onEventPick,
}: TimeRiverProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 200 });
  const [hover, setHover] = useState<Hover | null>(null);
  const drag = useRef<{ x: number; moved: boolean; id: number | null; ev: HistoryEvent | null } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect;
      setSize({ w: Math.max(320, r.width), h: Math.max(140, r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { w, h } = size;
  const innerW = w - PAD_X * 2;
  const x = useCallback((y: number) => PAD_X + yearToFrac(y) * innerW, [innerW]);
  // Axis years: walk from the present backwards and keep a label only if it has room,
  // so the compressed early centuries never pile up ("1100 1200 1300…").
  const { axisTicks, showCompressed } = useMemo(() => {
    const MIN_GAP = 38;
    const kept: number[] = [];
    for (const t of [...TICKS].reverse()) {
      if (t % 100 !== 0 && innerW < 700) continue;
      const px = x(t);
      if (kept.length && Math.abs(x(kept[kept.length - 1]) - px) < MIN_GAP) continue;
      kept.push(t);
    }
    // Earliest year anchors the far left if it fits.
    if (!kept.includes(TICKS[0])) {
      if (Math.abs(x(TICKS[0]) - x(kept[kept.length - 1])) < MIN_GAP) kept.pop();
      kept.push(TICKS[0]);
    }
    const cx = x(1275);
    const roomForNote = kept.every((t) => Math.abs(x(t) - cx) > 52);
    return { axisTicks: kept.reverse(), showCompressed: roomForNote && innerW > 700 };
  }, [x, innerW]);
  const toYear = useCallback((px: number) => fracToYear((px - PAD_X) / innerW), [innerW]);

  const histH = showHistory ? HIST_H : 0;
  const bodyH = h - ERA_H - AXIS_H - histH;
  const densH = Math.round(bodyH * 0.3);
  const livesTop = ERA_H + densH + 4;
  const livesH = bodyH - densH - 8;
  const histTop = livesTop + livesH + 4;

  const packed = useMemo(() => packRows(composers), [composers]);
  const rowH = livesH / packed.rows;
  const rowY = useCallback((id: number) => livesTop + (packed.row.get(id) ?? 0) * rowH, [livesTop, packed, rowH]);

  const series = useMemo(() => smooth(outputByYear), [outputByYear]);
  const maxOut = useMemo(() => Math.max(1, ...series.map((s) => s[1])), [series]);

  const densityPath = useMemo(() => {
    const base = ERA_H + densH;
    const yv = (v: number) => base - Math.sqrt(v / maxOut) * (densH - 6);
    let d = `M ${x(series[0][0])} ${base}`;
    for (const [yr, v] of series) d += ` L ${x(yr).toFixed(1)} ${yv(v).toFixed(1)}`;
    d += ` L ${x(series[series.length - 1][0])} ${base} Z`;
    return d;
  }, [series, maxOut, x, densH]);

  const focusId = selectedId ?? hoveredId;
  const focus = focusId != null ? composers.find((c) => c.id === focusId) ?? null : null;

  const focusBars = useMemo(() => {
    if (!focus) return null;
    const base = ERA_H + densH;
    const maxC = Math.max(1, ...focus.output.map((o) => o[1]));
    return focus.output.map(([yr, n]) => ({
      x: x(yr),
      h: Math.max(2, (n / maxC) * (densH - 10)),
      base,
    }));
  }, [focus, x, densH]);

  const yearInt = Math.round(year);
  const pathSet = useMemo(() => new Set(pathIds ?? []), [pathIds]);

  // Lifespan layer only re-renders on whole-year changes.
  const lives = useMemo(() => {
    const th = Math.max(1, Math.min(3, rowH - 0.4));
    return packed.sorted.map((c) => {
      const alive = isAlive(c, yearInt);
      const born = c.birth <= yearInt;
      const x0 = x(c.birth);
      const x1 = x(c.death ?? Math.min(T_MAX - 4, 2026));
      return (
        <rect
          key={c.id}
          x={x0}
          y={rowY(c.id)}
          width={Math.max(1.5, x1 - x0)}
          height={th}
          rx={th / 2}
          fill={alive ? c.hex : born ? "#6d655a" : "#4a443c"}
          opacity={alive ? 1 : born ? 0.42 : 0.22}
        />
      );
    });
  }, [packed, yearInt, x, rowY, rowH]);

  const histItems = useMemo(() => {
    if (!showHistory) return null;
    const spans = HISTORY_EVENTS.filter((e) => e.end != null && e.end - e.year >= 2);
    const points = HISTORY_EVENTS.filter((e) => e.end == null || e.end - e.year < 2);
    return { spans, points };
  }, [showHistory]);

  const hitTest = useCallback(
    (px: number, py: number): Hover | null => {
      const yr = toYear(px);
      if (showHistory && py >= histTop && py <= histTop + HIST_H) {
        let best: HistoryEvent | null = null;
        let bestD = 6;
        for (const e of HISTORY_EVENTS) {
          const d = Math.abs(x(e.year) - px);
          if (d < bestD) {
            bestD = d;
            best = e;
          }
        }
        if (!best) {
          best = HISTORY_EVENTS.find((e) => e.end != null && yr >= e.year && yr <= e.end) ?? null;
        }
        return best ? { kind: "event", e: best, x: px, y: py } : null;
      }
      if (py >= livesTop - 2 && py <= livesTop + livesH + 2) {
        let best: ExploreComposer | null = null;
        let bestD = Math.max(4, rowH * 1.5);
        for (const c of composers) {
          if (c.birth > yr + 1 || (c.death ?? 2026) < yr - 1) continue;
          const cy = rowY(c.id) + rowH / 2;
          const d = Math.abs(cy - py);
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        return best ? { kind: "composer", c: best, x: px, y: py } : null;
      }
      return null;
    },
    [toYear, showHistory, histTop, livesTop, livesH, rowH, composers, rowY, x]
  );

  const localPoint = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const { px, py } = localPoint(e);
    const hit = hitTest(px, py);
    drag.current = {
      x: px,
      moved: false,
      id: hit?.kind === "composer" ? hit.c.id : null,
      ev: hit?.kind === "event" ? hit.e : null,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    onScrub(clampYear(toYear(px)));
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const { px, py } = localPoint(e);
    if (drag.current) {
      if (Math.abs(px - drag.current.x) > 3) drag.current.moved = true;
      onScrub(clampYear(toYear(px)));
      return;
    }
    const hit = hitTest(px, py);
    setHover(hit);
    onHover(hit?.kind === "composer" ? hit.c.id : null);
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    if (d && !d.moved) {
      if (d.id != null) onSelect(d.id);
      else if (d.ev) onEventPick(d.ev);
    }
    onScrubEnd?.();
  };

  const px = x(year);
  const period = MUSIC_PERIODS.find((p) => year >= p.start && year < p.end);

  return (
    <div ref={wrapRef} className="relative h-full w-full select-none">
      <svg
        width={w}
        height={h}
        className="block cursor-ew-resize touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          if (!drag.current) {
            setHover(null);
            onHover(null);
          }
        }}
        role="slider"
        aria-label="Timeline"
        aria-valuemin={1150}
        aria-valuemax={2026}
        aria-valuenow={yearInt}
      >
        <defs>
          <linearGradient id="river-dens" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d4af6a" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#d4af6a" stopOpacity="0.03" />
          </linearGradient>
          <linearGradient id="river-head" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f0d49a" stopOpacity="1" />
            <stop offset="100%" stopColor="#f0d49a" stopOpacity="0.25" />
          </linearGradient>
          <filter id="river-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" />
          </filter>
        </defs>

        {/* era bands */}
        {MUSIC_PERIODS.map((p) => {
          const x0 = x(p.start);
          const x1 = x(p.end);
          const active = period?.name === p.name;
          return (
            <g key={p.name}>
              <rect x={x0} y={0} width={x1 - x0} height={h - AXIS_H} fill={p.hex} opacity={active ? 0.06 : 0.02} />
              <rect x={x0 + 0.5} y={2} width={x1 - x0 - 1} height={ERA_H - 6} rx={2} fill={p.hex} opacity={active ? 0.5 : 0.16} />
              {x1 - x0 > 54 && (
                <text
                  x={x0 + 6}
                  y={ERA_H - 6.5}
                  className="font-mono"
                  fontSize={8.5}
                  letterSpacing="0.12em"
                  fill={active ? "#f3efe6" : "#a8a092"}
                >
                  {p.name.toUpperCase()}
                </text>
              )}
            </g>
          );
        })}

        {/* century grid */}
        {TICKS.map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1={ERA_H} y2={h - AXIS_H} stroke="#d4af6a" strokeOpacity={t % 100 === 0 ? 0.1 : 0.045} />
        ))}

        {/* catalog output density */}
        <path d={densityPath} fill="url(#river-dens)" stroke="#d4af6a" strokeOpacity={0.55} strokeWidth={0.8} />
        <text x={PAD_X + 2} y={ERA_H + 12} className="font-mono" fontSize={8.5} letterSpacing="0.14em" fill="#8a8175">
          WORKS COMPOSED
        </text>
        {focusBars?.map((b, i) => (
          <rect key={i} x={b.x - 1} y={b.base - b.h} width={2} height={b.h} fill={focus?.hex} opacity={0.95} />
        ))}

        {/* lifespans */}
        <text x={PAD_X + 2} y={livesTop + 9} className="font-mono" fontSize={8.5} letterSpacing="0.14em" fill="#8a8175">
          LIVES
        </text>
        <g>{lives}</g>
        {[...pathSet].map((id) => {
          const c = composers.find((k) => k.id === id);
          if (!c) return null;
          return (
            <rect key={`p${id}`} x={x(c.birth)} y={rowY(id) - 1} width={Math.max(2, x(c.death ?? 2026) - x(c.birth))} height={Math.max(2.5, rowH + 1)} rx={1.5} fill="#f0d49a" opacity={0.85} />
          );
        })}
        {focus && (
          <g>
            <rect
              x={x(focus.birth)}
              y={rowY(focus.id) - 1.5}
              width={Math.max(3, x(focus.death ?? 2026) - x(focus.birth))}
              height={Math.max(3.5, rowH + 2)}
              rx={2}
              fill={focus.hex}
              stroke="#f3efe6"
              strokeWidth={0.8}
            />
            <text
              x={Math.min(w - 120, x(focus.death ?? 2026) + 6)}
              y={rowY(focus.id) + 4}
              fontSize={11}
              fill="#f3efe6"
              className="font-serif"
              style={{ paintOrder: "stroke", stroke: "#0b0a09", strokeWidth: 3 }}
            >
              {focus.name}
            </text>
          </g>
        )}

        {/* history lane */}
        {histItems && (
          <g>
            <line x1={PAD_X} x2={w - PAD_X} y1={histTop + HIST_H / 2} y2={histTop + HIST_H / 2} stroke="#d4af6a" strokeOpacity={0.08} />
            {histItems.spans.map((e) => (
              <rect
                key={e.id}
                x={x(e.year)}
                y={histTop + 5}
                width={Math.max(2, x(e.end!) - x(e.year))}
                height={HIST_H - 10}
                rx={3}
                fill={HISTORY_KIND_META[e.kind].hex}
                opacity={e.end! >= yearInt && e.year <= yearInt ? 0.35 : 0.12}
              />
            ))}
            {histItems.points.map((e) => {
              const near = Math.abs(e.year - yearInt) <= 3;
              const cx = x(e.year);
              const cy = histTop + HIST_H / 2;
              const s = near ? 4 : 2.6;
              return (
                <path
                  key={e.id}
                  d={`M ${cx} ${cy - s} L ${cx + s} ${cy} L ${cx} ${cy + s} L ${cx - s} ${cy} Z`}
                  fill={HISTORY_KIND_META[e.kind].hex}
                  opacity={near ? 1 : 0.55}
                />
              );
            })}
            <text x={PAD_X + 2} y={histTop + 9} className="font-mono" fontSize={8.5} letterSpacing="0.14em" fill="#8a8175">
              WORLD
            </text>
          </g>
        )}

        {/* axis */}
        {axisTicks.map((t) => (
          <text
            key={t}
            x={x(t)}
            y={h - 4}
            textAnchor="middle"
            className="font-mono"
            fontSize={9}
            fill={t % 100 === 0 ? "#8a8175" : "#5d564d"}
          >
            {t}
          </text>
        ))}
        {showCompressed && (
          <text x={x(1275)} y={h - 4} textAnchor="middle" className="font-mono" fontSize={8} fill="#4d473f">
            ⟨ compressed ⟩
          </text>
        )}

        {/* playhead */}
        <g pointerEvents="none">
          <line x1={px} x2={px} y1={0} y2={h - AXIS_H} stroke="#f0d49a" strokeWidth={6} opacity={0.18} filter="url(#river-glow)" />
          <line x1={px} x2={px} y1={0} y2={h - AXIS_H} stroke="url(#river-head)" strokeWidth={1.4} />
          <circle cx={px} cy={ERA_H + densH} r={3.5} fill="#f0d49a" />
        </g>
      </svg>

      {hover && !drag.current && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+12px)] whitespace-nowrap rounded-md border border-[#d4af6a]/25 bg-[#0b0a09]/95 px-2.5 py-1.5 text-[11px] shadow-lg"
          style={{ left: Math.min(w - 90, Math.max(90, hover.x)), top: hover.y }}
        >
          {hover.kind === "composer" ? (
            <span className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: hover.c.hex }} />
              <span className="font-serif text-[#f3efe6]">{hover.c.name}</span>
              <span className="font-mono text-stone-500">
                {hover.c.birth}–{hover.c.death ?? ""}
              </span>
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <span className="font-mono" style={{ color: HISTORY_KIND_META[hover.e.kind].hex }}>
                {hover.e.year}
                {hover.e.end ? `–${hover.e.end}` : ""}
              </span>
              <span className="text-[#f3efe6]">{hover.e.title}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export const TimeRiver = memo(TimeRiverImpl);

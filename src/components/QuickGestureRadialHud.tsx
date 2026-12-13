"use client";

import React from "react";

export type RadialDirection = "idle" | "up" | "right" | "down" | "left";

export interface QuickGestureRadialHudProps {
  /** Anchor position as percentages (0..100) inside the relative score stage container */
  leftPct: number;
  topPct: number;
  profile: "strings" | "piano";
  direction: RadialDirection;
  active: boolean;
  /** Live drag vector in screen pixels from gesture start */
  dx: number;
  dy: number;
  symbol: string;
  label: string;
  /** Ink colour of the mark that will be placed */
  accentColor: string;
  /** Ink colour per direction, so each target previews the mark as it will look on paper */
  directionColors?: Partial<Record<Exclude<RadialDirection, "idle">, string>>;
  fingerIndex?: number;
  maxFingers?: number;
  /** Drag distance (px) between finger numbers; must match the gesture resolver */
  fingerStepPx?: number;
  /** Font used for fingering numbers on the score */
  fontFamily?: string;
  /** Optional recognized pitch label of the snapped notehead (e.g. "E♭3", "B♮3") */
  notePitch?: string;
}

/** Drag distance (px) before any gesture counts; must match the gesture resolver. */
const DEAD_ZONE = 14;
const SIZE = 236;
const C = SIZE / 2;
const CHIP_DIST = 34;
const CHIP_R = 13;
const STOP_R = 10.5;
const PAPER = "#f3efe6";
const GOLD = "#d4af6a";
const DEFAULT_FONT = '"Times New Roman", Times, Georgia, serif';

type Dir = Exclude<RadialDirection, "idle">;
const DIR_VEC: Record<Dir, [number, number]> = {
  up: [0, -1],
  right: [1, 0],
  down: [0, 1],
  left: [-1, 0],
};

/**
 * Quick Gesture wheel: shows where each drag direction leads, drawn as the marks themselves
 * (in the colour they will have), with finger numbers placed at the exact drag distance that
 * selects them. The centre stays open so the notehead remains visible.
 */
export function QuickGestureRadialHud({
  leftPct,
  topPct,
  profile,
  direction,
  active,
  dx,
  dy,
  symbol,
  label,
  accentColor,
  directionColors,
  fingerIndex,
  fingerStepPx,
  fontFamily = DEFAULT_FONT,
  notePitch,
}: QuickGestureRadialHudProps) {
  const step = fingerStepPx ?? (profile === "strings" ? 22 : 20);
  const fingerCount = profile === "strings" ? 4 : 5;
  // Directions whose drag distance picks a finger number (shown as a ruler instead of one chip)
  const rulerDirs: Dir[] = profile === "strings" ? ["right"] : ["right", "left"];
  const chipDirs: Dir[] = (["up", "right", "down", "left"] as Dir[]).filter((d) => !rulerDirs.includes(d));
  const rulerLen = DEAD_ZONE + step * fingerCount + 4;

  const dist = Math.hypot(dx, dy);
  const tether = Math.min(rulerLen, dist);
  const ang = Math.atan2(dy, dx);
  const tipX = C + Math.cos(ang) * tether;
  const tipY = C + Math.sin(ang) * tether;

  const inkFor = (d: Dir) => directionColors?.[d] ?? accentColor;

  function glyph(d: Dir, color: string) {
    if (profile === "strings") {
      if (d === "down") {
        return (
          <g>
            <path d="M -5.5 4.5 L -5.5 -4.5 L 5.5 -4.5 L 5.5 4.5" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="square" />
            <rect x={-5.5} y={-4.5} width={11} height={3} fill={color} />
          </g>
        );
      }
      if (d === "up") {
        return (
          <path d="M -5 -5 L 0 5.5 L 5 -5" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
        );
      }
      return (
        <text textAnchor="middle" dominantBaseline="central" fill={color} fontSize={15} fontWeight={700} fontFamily={fontFamily}>
          ϙ
        </text>
      );
    }
    if (d === "down") {
      return (
        <text textAnchor="middle" dominantBaseline="central" fill={color} fontSize={10.5} fontWeight={700} fontStyle="italic" fontFamily={DEFAULT_FONT}>
          Ped.
        </text>
      );
    }
    return (
      <text textAnchor="middle" dominantBaseline="central" fill={color} fontSize={13} fontWeight={700} fontFamily={DEFAULT_FONT}>
        ✳
      </text>
    );
  }

  const stateLabel = active ? label : "Drag from the note";

  return (
    <div
      style={{ left: `${leftPct}%`, top: `${topPct}%` }}
      className="opus-radial-pop pointer-events-none absolute z-40 select-none"
    >
      <div className="relative" style={{ width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="overflow-visible" aria-hidden="true">
          <defs>
            <filter id="opus-gesture-shadow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#000000" floodOpacity="0.35" />
            </filter>
          </defs>

          {/* Dark backing so the targets read on any score; finger rulers extend as arms */}
          <g filter="url(#opus-gesture-shadow)" fill="rgba(20, 18, 15, 0.86)" stroke="rgba(212, 175, 106, 0.28)" strokeWidth={1}>
            <circle cx={C} cy={C} r={CHIP_DIST + CHIP_R + 6} />
            {rulerDirs.map((d) => {
              const [vx] = DIR_VEC[d];
              const x0 = vx > 0 ? C : C - rulerLen - 8;
              return <rect key={`arm-${d}`} x={x0} y={C - 14} width={rulerLen + 8} height={28} rx={14} />;
            })}
          </g>

          {/* Single-mark targets (bowings, thumb, pedal) drawn on paper chips in their ink */}
          {chipDirs.map((d) => {
            const [vx, vy] = DIR_VEC[d];
            const isAct = active && direction === d;
            return (
              <g
                key={d}
                transform={`translate(${C + vx * CHIP_DIST}, ${C + vy * CHIP_DIST})`}
                style={{ opacity: active && !isAct ? 0.45 : 1, transition: "opacity 100ms ease" }}
              >
                <g style={{ transform: isAct ? "scale(1.18)" : "scale(1)", transition: "transform 110ms cubic-bezier(0.22, 1, 0.36, 1)" }}>
                  <circle r={CHIP_R} fill={PAPER} stroke={isAct ? GOLD : "rgba(212, 175, 106, 0.35)"} strokeWidth={isAct ? 2 : 1} />
                  {glyph(d, inkFor(d))}
                </g>
              </g>
            );
          })}

          {/* Finger rulers: each number sits where the drag selects it */}
          {rulerDirs.map((d) => {
            const [vx] = DIR_VEC[d];
            return Array.from({ length: fingerCount }).map((_, i) => {
              const n = i + 1;
              const at = DEAD_ZONE + step * (i + 0.5);
              const isAct = active && direction === d && fingerIndex === n;
              const dim = active && !isAct;
              return (
                <g
                  key={`${d}-${n}`}
                  transform={`translate(${C + vx * at}, ${C})`}
                  style={{ opacity: dim ? 0.45 : 1, transition: "opacity 100ms ease" }}
                >
                  <g style={{ transform: isAct ? "scale(1.25)" : "scale(1)", transition: "transform 110ms cubic-bezier(0.22, 1, 0.36, 1)" }}>
                    <circle r={STOP_R} fill={PAPER} stroke={isAct ? GOLD : "rgba(212, 175, 106, 0.35)"} strokeWidth={isAct ? 2 : 1} />
                    <text textAnchor="middle" dominantBaseline="central" fill={inkFor(d)} fontSize={12} fontWeight={700} fontFamily={fontFamily}>
                      {n}
                    </text>
                  </g>
                </g>
              );
            });
          })}
          {profile === "piano" &&
            (["left", "right"] as Dir[]).map((d) => (
              <text
                key={`hand-${d}`}
                x={C + DIR_VEC[d][0] * (rulerLen + 2)}
                y={C - 19}
                textAnchor="middle"
                fill="#a8a29e"
                fontSize={9}
                fontWeight={600}
                fontFamily="var(--font-inter), system-ui, sans-serif"
              >
                {d === "left" ? "LH" : "RH"}
              </text>
            ))}

          {/* Open centre: the notehead stays visible */}
          <circle cx={C} cy={C} r={DEAD_ZONE - 3} fill="none" stroke="rgba(212, 175, 106, 0.75)" strokeWidth={1.25} />

          {/* Drag tether */}
          {dist > 4 && (
            <g>
              <line x1={C} y1={C} x2={tipX} y2={tipY} stroke={active ? "#f3d28f" : "rgba(212, 175, 106, 0.6)"} strokeWidth={1.75} strokeLinecap="round" />
              <circle cx={tipX} cy={tipY} r={active ? 4 : 3} fill={active ? "#f3d28f" : GOLD} stroke="#141210" strokeWidth={1.5} />
            </g>
          )}
          <circle cx={C} cy={C} r={2} fill={GOLD} />
        </svg>

        {/* Result label under the wheel, clear of the staff above the note where marks go */}
        <div
          className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1.5 shadow-lg border"
          style={{
            top: C + CHIP_DIST + CHIP_R + 12,
            backgroundColor: "rgba(20, 18, 15, 0.94)",
            borderColor: active ? "rgba(212, 175, 106, 0.6)" : "rgba(212, 175, 106, 0.22)",
            color: active ? "#f7f3ea" : "#a8a29e",
          }}
        >
          {notePitch && (
            <span className="tabular-nums font-semibold text-[#e3c27d] pr-1.5 border-r border-stone-700/80">{notePitch}</span>
          )}
          {active && <span className="w-2 h-2 rounded-full shrink-0 ring-1 ring-white/40" style={{ backgroundColor: accentColor }} />}
          <span>{stateLabel}</span>
          {active && symbol && !/^\d$/.test(symbol) && <span className="font-semibold text-[#e3c27d]">{symbol}</span>}
        </div>
      </div>
    </div>
  );
}

/**
 * Subtle animated golden breathing reticle centered on a hovered notehead (screen-pixel crisp).
 */
export function NoteHoverPulseReticle({
  leftPct,
  topPct,
  badgeText,
}: {
  leftPct: number;
  topPct: number;
  badgeText?: string;
}) {
  return (
    <div
      style={{ left: `${leftPct}%`, top: `${topPct}%` }}
      className="pointer-events-none absolute z-30 select-none"
    >
      {/* Breathing outer golden aura */}
      <div
        className="opus-note-pulse absolute left-0 top-0 w-7 h-7 rounded-full border"
        style={{
          borderColor: "rgba(180, 134, 54, 0.85)",
          backgroundColor: "rgba(212, 175, 106, 0.16)",
        }}
      />
      {/* Crisp static inner precision ring + center dot */}
      <div
        className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border flex items-center justify-center"
        style={{
          borderColor: "#9a7432",
          backgroundColor: "rgba(212, 175, 106, 0.22)",
        }}
      >
        <span className="w-1 h-1 rounded-full bg-[#9a7432]" />
      </div>

      {badgeText && (
        <div
          className="absolute left-0 top-5 -translate-x-1/2 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold whitespace-nowrap shadow-md border"
          style={{
            backgroundColor: "rgba(22, 19, 16, 0.92)",
            borderColor: "rgba(212, 175, 106, 0.45)",
            color: "#e3c27d",
          }}
        >
          {badgeText}
        </div>
      )}
    </div>
  );
}

/**
 * Brief 320ms expanding golden ring confirmation ripple when a gesture drops a mark.
 */
export function PlacementRipple({
  leftPct,
  topPct,
  color = "#d4af6a",
}: {
  leftPct: number;
  topPct: number;
  color?: string;
}) {
  return (
    <div
      style={{ left: `${leftPct}%`, top: `${topPct}%` }}
      className="pointer-events-none absolute z-30"
    >
      <div
        className="opus-drop-ripple absolute left-0 top-0 w-7 h-7 rounded-full border-2"
        style={{ borderColor: color }}
      />
    </div>
  );
}

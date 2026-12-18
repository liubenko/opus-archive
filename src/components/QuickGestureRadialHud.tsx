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
  label: string;
  /** Ink colour of the mark that will be placed */
  accentColor: string;
  fingerIndex?: number;
  /** Drag distance (px) between finger numbers; must match the gesture resolver */
  fingerStepPx?: number;
  /** Font used for fingering numbers on the score */
  fontFamily?: string;
  /** Optional recognized pitch label of the snapped notehead (e.g. "E♭3", "B♮3") */
  notePitch?: string;
  /** Near the foot of the window the label goes over the wheel */
  labelAbove?: boolean;
}

/** Drag distance (px) before any gesture counts; must match the gesture resolver. */
const DEAD_ZONE = 14;
const PAPER = "#f3efe6";
const GOLD = "#d4af6a";
const CANVAS = "#161411";
const DEFAULT_FONT = '"Times New Roman", Times, Georgia, serif';

// One rounded sector, facing up. The central cutout leaves the printed note visible.
const SECTOR = "M-23-32 Q-27-37-21-40 A45 45 0 0 1 21-40 Q27-37 23-32 L11-16 Q9-13 5-14 A15 15 0 0 0-5-14 Q-9-13-11-16Z";
const TARGETS = [
  { dir: "up", angle: 0, x: 0, y: -30 },
  { dir: "down", angle: 180, x: 0, y: 30 },
  { dir: "left", angle: -90, x: -30, y: 0 },
] as const;

export function QuickGestureRadialHud({
  leftPct, topPct, profile, direction, active, label, accentColor,
  fingerIndex, fingerStepPx, fontFamily = DEFAULT_FONT, notePitch, labelAbove,
}: QuickGestureRadialHudProps) {
  const id = React.useId();
  const piano = profile === "piano";
  const step = fingerStepPx ?? (piano ? 20 : 22);
  const count = piano ? 5 : 4;
  const glass = `url(#${id}-glass)`;
  const gold = `url(#${id}-gold)`;

  return (
    <div
      style={{ left: `${leftPct}%`, top: `${topPct}%` }}
      className="opus-radial-pop pointer-events-none absolute z-40 select-none"
    >
      <svg aria-hidden="true" width="240" height="96" viewBox="-120 -48 240 96" className="overflow-visible">
        <defs>
          <linearGradient id={`${id}-glass`} x2="0" y2="1">
            <stop stopColor={CANVAS} stopOpacity=".78" />
            <stop offset="1" stopColor={CANVAS} stopOpacity=".95" />
          </linearGradient>
          <linearGradient id={`${id}-gold`} x2="0" y2="1">
            <stop stopColor="#f3d28f" />
            <stop offset="1" stopColor={GOLD} />
          </linearGradient>
        </defs>
        <g className="opus-wheel-face">
          {TARGETS.map(({ dir, angle, x, y }) => {
            if (piano && dir === "left") return null;
            const selected = active && direction === dir;
            return (
              <g key={dir} fill={selected ? CANVAS : PAPER}>
                <path d={SECTOR} transform={`rotate(${angle})`} fill={selected ? gold : glass} stroke={PAPER} strokeOpacity=".45" />
                <g transform={`translate(${x} ${y})`}>
                  {piano ? (
                    <text textAnchor="middle" dominantBaseline="central" fontSize={dir === "up" ? 16 : 13} fontFamily={DEFAULT_FONT} fontStyle="italic" fontWeight={700}>
                      {dir === "up" ? "✳" : "Ped."}
                    </text>
                  ) : dir === "up" ? (
                    <path d="M-6-6H-3L1 3 5-6H6.5L.5 7H-1Z" />
                  ) : dir === "down" ? (
                    <path d="M-6 6V-6H6V6H4.5V-2.5H-4.5V6Z" />
                  ) : (
                    <g fill="none" stroke="currentColor" color={selected ? CANVAS : PAPER} strokeWidth="1.8">
                      <ellipse cy="-1.5" rx="4.5" ry="5" />
                      <path d="M0 3.5V8" />
                    </g>
                  )}
                </g>
              </g>
            );
          })}
          {(piano ? ["left", "right"] : ["right"]).map((dir) => {
            const sign = dir === "right" ? 1 : -1;
            const selected = active && direction === dir && fingerIndex;
            // Centre every numeral in its actual screen-pixel drag interval.
            const at = (n: number) => sign * (DEAD_ZONE + step * (n - .5));
            const width = count * step + 5;
            return (
              <g key={dir} textAnchor="middle" dominantBaseline="central" fontSize={15} fontWeight={600} fontFamily={fontFamily} fill={PAPER}>
                <rect x={sign > 0 ? 12 : -12 - width} y="-14" width={width} height="28" rx="14" fill={glass} stroke={PAPER} strokeOpacity=".45" />
                {Array.from({ length: count }, (_, i) => (
                  <text key={i} x={at(i + 1)} opacity={selected ? .75 : 1}>{i + 1}</text>
                ))}
                {selected && (
                  <g className="opus-wheel-finger" style={{ transform: `translateX(${at(selected)}px)` }}>
                    <circle r={step / 2} fill={gold} />
                    <text fill={CANVAS}>{selected}</text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
        <circle r="10" fill="none" stroke={CANVAS} strokeWidth="2.5" strokeOpacity=".5" />
        <circle r="10" fill="none" stroke={GOLD} strokeWidth="1.5" />
      </svg>
      {(active || notePitch) && (
        <div
          role="status"
          className="absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#161411]/90 px-2.5 py-1 text-xs font-medium text-[#f3efe6] shadow-md backdrop-blur-sm"
          style={labelAbove ? { bottom: "105%" } : { top: "105%" }}
        >
          {notePitch && <span className="tabular-nums text-[#e3c27d]">{notePitch}</span>}
          {active && <><span className="size-2 rounded-full ring-1 ring-white/40" style={{ backgroundColor: accentColor }} />{label}</>}
        </div>
      )}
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
          className="absolute left-0 top-5 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#1c1915] px-2.5 py-1 text-xs font-semibold leading-none tabular-nums text-[#e3c27d] shadow-[0_6px_16px_-6px_rgba(0,0,0,0.7)]"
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

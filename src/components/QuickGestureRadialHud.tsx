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
  accentColor: string;
  fingerIndex?: number;
  maxFingers?: number;
  /** Optional recognized pitch label of the snapped notehead (e.g. "E♭3", "B♮3") */
  notePitch?: string;
}

const CX = 76;
const CY = 76;
const R_INNER = 23;
const R_OUTER = 64;

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

/**
 * Builds an annular pie-wedge SVG path between `startDeg` and `endDeg`.
 */
function wedgePath(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startDeg: number,
  endDeg: number
): string {
  const [x1, y1] = polar(cx, cy, rOut, startDeg);
  const [x2, y2] = polar(cx, cy, rOut, endDeg);
  const [x3, y3] = polar(cx, cy, rIn, endDeg);
  const [x4, y4] = polar(cx, cy, rIn, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function arcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const [x1, y1] = polar(cx, cy, r, startDeg);
  const [x2, y2] = polar(cx, cy, r, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

const WEDGES: {
  dir: Exclude<RadialDirection, "idle">;
  startDeg: number;
  endDeg: number;
  midDeg: number;
  activeFill: string;
  activeStroke: string;
}[] = [
  {
    dir: "up",
    startDeg: -131,
    endDeg: -49,
    midDeg: -90,
    activeFill: "rgba(37, 99, 235, 0.88)",
    activeStroke: "#93c5fd",
  },
  {
    dir: "right",
    startDeg: -41,
    endDeg: 41,
    midDeg: 0,
    activeFill: "rgba(180, 134, 54, 0.92)",
    activeStroke: "#fde68a",
  },
  {
    dir: "down",
    startDeg: 49,
    endDeg: 131,
    midDeg: 90,
    activeFill: "rgba(185, 28, 28, 0.90)",
    activeStroke: "#fca5a5",
  },
  {
    dir: "left",
    startDeg: 139,
    endDeg: 221,
    midDeg: 180,
    activeFill: "rgba(126, 34, 206, 0.88)",
    activeStroke: "#d8b4fe",
  },
];

/**
 * Smoked-dark-glass & warm-gold animated radial wheel for Quick Gesture.
 * Positioned in screen pixels so it stays crisp and consistently sized at every zoom level!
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
  fingerIndex,
  maxFingers,
  notePitch,
}: QuickGestureRadialHudProps) {
  // Clamp live elastic joystick tether cleanly inside the wheel radius
  const dist = Math.hypot(dx, dy);
  const maxTether = 54;
  const clampedDist = Math.min(maxTether, dist);
  const angle = Math.atan2(dy, dx);
  const tipX = CX + Math.cos(angle) * clampedDist;
  const tipY = CY + Math.sin(angle) * clampedDist;

  function renderWedgeIcon(
    dir: Exclude<RadialDirection, "idle">,
    isAct: boolean
  ) {
    const iconColor = isAct ? "#ffffff" : "#e7e1d5";
    const mutedAccent =
      dir === "down"
        ? "#f87171"
        : dir === "up"
          ? "#60a5fa"
          : dir === "left"
            ? "#c084fc"
            : "#e3c27d";
    const col = isAct ? "#ffffff" : mutedAccent;

    if (profile === "strings") {
      if (dir === "down") {
        // Crisp custom vector Down-Bow (⊓)
        return (
          <g>
            <path
              d="M -6.5 5.5 L -6.5 -5.5 L 6.5 -5.5 L 6.5 5.5"
              fill="none"
              stroke={col}
              strokeWidth={2.2}
              strokeLinecap="square"
            />
            <rect x={-6.5} y={-5.5} width={13} height={3.5} fill={col} />
          </g>
        );
      }
      if (dir === "up") {
        // Crisp custom vector Up-Bow (∨)
        return (
          <path
            d="M -6 -6 L 0 6.5 L 6 -6"
            fill="none"
            stroke={col}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      }
      if (dir === "right") {
        return (
          <text
            textAnchor="middle"
            dominantBaseline="central"
            fill={col}
            fontSize={isAct && fingerIndex ? 16 : 12.5}
            fontWeight={800}
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            {isAct && fingerIndex ? String(fingerIndex) : "1–4"}
          </text>
        );
      }
      // Left: Thumb position (ϙ)
      return (
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fill={col}
          fontSize={16}
          fontWeight={800}
          fontFamily="Georgia, serif"
        >
          ϙ
        </text>
      );
    }

    // Piano profile icons
    if (dir === "right") {
      return (
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fill={iconColor}
          fontSize={isAct && fingerIndex ? 15 : 11.5}
          fontWeight={800}
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {isAct && fingerIndex ? `R${fingerIndex}` : "RH"}
        </text>
      );
    }
    if (dir === "left") {
      return (
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fill={iconColor}
          fontSize={isAct && fingerIndex ? 15 : 11.5}
          fontWeight={800}
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {isAct && fingerIndex ? `L${fingerIndex}` : "LH"}
        </text>
      );
    }
    if (dir === "down") {
      return (
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fill={col}
          fontSize={11.5}
          fontWeight={700}
          fontStyle="italic"
          fontFamily="Georgia, serif"
        >
          Ped.
        </text>
      );
    }
    return (
      <text
        textAnchor="middle"
        dominantBaseline="central"
        fill={col}
        fontSize={15}
        fontWeight={700}
      >
        ✳
      </text>
    );
  }

  return (
    <div
      style={{
        left: `${leftPct}%`,
        top: `${topPct}%`,
      }}
      className="opus-radial-pop pointer-events-none absolute z-40 select-none"
    >
      <div className="relative w-[152px] h-[152px]">
        {/* Subtle smoked-glass ambient halo behind the wheel */}
        <div
          className="absolute inset-[10px] rounded-full"
          style={{
            background: "radial-gradient(circle, rgba(22,19,16,0.18) 28%, rgba(16,14,12,0.52) 100%)",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            boxShadow:
              "0 12px 32px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(212, 175, 106, 0.25)",
          }}
        />

        <svg
          width={152}
          height={152}
          viewBox="0 0 152 152"
          className="relative overflow-visible"
        >
          <defs>
            <filter id="opus-wheel-glow" x="-25%" y="-25%" width="150%" height="150%">
              <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#000000" floodOpacity="0.4" />
            </filter>
          </defs>

          {/* 4 Sculpted Annular Wedges */}
          {WEDGES.map((w) => {
            const isAct = active && direction === w.dir;
            const dimmed = active && !isAct;
            const [ix, iy] = polar(CX, CY, (R_INNER + R_OUTER) / 2, w.midDeg);
            return (
              <g
                key={w.dir}
                style={{
                  transformOrigin: `${CX}px ${CY}px`,
                  transform: isAct ? "scale(1.065)" : "scale(1)",
                  opacity: dimmed ? 0.34 : 1,
                  transition: "transform 115ms cubic-bezier(0.22, 1, 0.36, 1), opacity 115ms ease",
                }}
              >
                <path
                  d={wedgePath(CX, CY, R_INNER, R_OUTER, w.startDeg, w.endDeg)}
                  fill={isAct ? w.activeFill : "rgba(22, 19, 16, 0.86)"}
                  stroke={isAct ? w.activeStroke : "rgba(212, 175, 106, 0.34)"}
                  strokeWidth={isAct ? 1.5 : 1}
                  filter="url(#opus-wheel-glow)"
                />
                {isAct && (
                  <path
                    d={arcPath(CX, CY, R_OUTER + 3.5, w.startDeg + 4, w.endDeg - 4)}
                    fill="none"
                    stroke="#f3d28f"
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                )}
                <g transform={`translate(${ix.toFixed(1)}, ${iy.toFixed(1)})`}>
                  {renderWedgeIcon(w.dir, isAct)}
                </g>
              </g>
            );
          })}

          {/* Open Center Target Ring (keeps the snapped notehead clearly visible inside!) */}
          <circle
            cx={CX}
            cy={CY}
            r={R_INNER - 3}
            fill="rgba(212, 175, 106, 0.1)"
            stroke="rgba(212, 175, 106, 0.7)"
            strokeWidth={1.25}
          />

          {/* Elastic Joystick Tether + Glowing Drag Bead */}
          {dist > 4 && (
            <g>
              <line
                x1={CX}
                y1={CY}
                x2={tipX}
                y2={tipY}
                stroke={active ? "#f3d28f" : "rgba(212, 175, 106, 0.65)"}
                strokeWidth={2}
                strokeLinecap="round"
              />
              <circle
                cx={tipX}
                cy={tipY}
                r={active ? 4.5 : 3}
                fill={active ? "#f3d28f" : "#d4af6a"}
                stroke="#141210"
                strokeWidth={1.5}
              />
            </g>
          )}

          {/* Subtle center dot when idle */}
          <circle cx={CX} cy={CY} r={2.2} fill="#d4af6a" />
        </svg>

        {/* Floating Action Label Pill cleanly above the wheel */}
        <div
          className="absolute left-1/2 -top-7 -translate-x-1/2 whitespace-nowrap px-2.5 py-1 rounded-full text-[10.5px] font-semibold tracking-wide flex items-center gap-1.5 shadow-lg border"
          style={{
            backgroundColor: "rgba(20, 18, 15, 0.92)",
            borderColor: active ? "rgba(212, 175, 106, 0.65)" : "rgba(212, 175, 106, 0.25)",
            color: active ? "#f7f3ea" : "#b8afa2",
            backdropFilter: "blur(8px)",
          }}
        >
          {notePitch && (
            <span className="font-mono text-[10.5px] font-extrabold text-[#e3c27d] pr-1.5 border-r border-stone-700/80">
              {notePitch}
            </span>
          )}
          {active && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: accentColor }}
            />
          )}
          <span>{active ? label : profile === "strings" ? "Drag to mark" : "Drag for finger / ped"}</span>
          {active && symbol && (
            <span className="font-mono text-[#e3c27d] font-bold">{symbol}</span>
          )}
        </div>

        {/* Gliding Tactile Finger Stepper Rail (1–4 Strings / 1–5 Piano) */}
        {active && fingerIndex && maxFingers && (
          <div
            className="opus-rail-slide absolute top-1/2 px-1 py-1 rounded-xl flex items-center shadow-2xl border"
            style={{
              left: direction === "left" ? undefined : "calc(100% + 6px)",
              right: direction === "left" ? "calc(100% + 6px)" : undefined,
              backgroundColor: "rgba(20, 18, 15, 0.94)",
              borderColor: "rgba(212, 175, 106, 0.55)",
              backdropFilter: "blur(10px)",
            }}
          >
            <div className="relative flex items-center">
              {/* Smoothly gliding gold highlight pill */}
              <div
                className="absolute top-0 left-0 w-7 h-7 rounded-lg shadow-sm"
                style={{
                  background: "linear-gradient(135deg, #e3c27d 0%, #b88c3e 100%)",
                  transform: `translateX(${(fingerIndex - 1) * 28}px)`,
                  transition: "transform 110ms cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              />
              {Array.from({ length: maxFingers }).map((_, idx) => {
                const num = idx + 1;
                const isSel = num === fingerIndex;
                return (
                  <div
                    key={num}
                    className="relative z-10 w-7 h-7 flex items-center justify-center font-mono text-xs font-extrabold transition-colors duration-100"
                    style={{ color: isSel ? "#171411" : "#a8a29e" }}
                  >
                    {num}
                  </div>
                );
              })}
            </div>
          </div>
        )}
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

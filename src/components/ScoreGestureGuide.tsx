"use client";

import { useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { resolvePdfGesture, type PdfGestureProfile } from "@/lib/pdf-gesture";
import { markFontFamily, newMarkColor, type MarkStyle } from "@/lib/score-mark-style";
import { VFOCUS } from "./ScoreViewerUi";

const bows = [
  { arrow: ArrowDown, name: "Down-bow", dx: 0, dy: 34 },
  { arrow: ArrowUp, name: "Up-bow", dx: 0, dy: -34 },
  { arrow: ArrowRight, name: "Fingers 1–4", dx: 69, dy: 0 },
  { arrow: ArrowLeft, name: "Thumb", dx: -44, dy: 0 },
];
const piano = [
  { arrow: ArrowRight, name: "RH 1–5", dx: 64, dy: 0 },
  { arrow: ArrowLeft, name: "LH 1–5", dx: -64, dy: 0 },
  { arrow: ArrowDown, name: "Pedal", dx: 0, dy: 34 },
  { arrow: ArrowUp, name: "Release", dx: 0, dy: -34 },
];

export function GestureDirections({ profile }: { profile: PdfGestureProfile }) {
  return (
    <ul className="flex items-center gap-3 @2xl:gap-5" aria-label="Drag from a note">
      {(profile === "strings" ? bows : piano).map(({ arrow: Arrow, name, dx, dy }) => (
        <li key={name} className="opus-drag-cue flex items-center gap-1 whitespace-nowrap">
          <Arrow className="h-4 w-4 text-[#d4af6a]" aria-hidden />
          <span className="sr-only">{resolvePdfGesture(profile, dx, dy).direction}</span>
          {name}
        </li>
      ))}
    </ul>
  );
}

/** A self-contained practice staff. Only the gesture resolver is shared with the page. */
export function GesturePractice({ profile, style, ink }: { profile: PdfGestureProfile; style: MarkStyle; ink: string }) {
  const origin = useRef<{ x: number; y: number } | null>(null);
  const choices = profile === "strings" ? bows : piano;
  const [demo, setDemo] = useState({ dx: choices[0].dx, dy: choices[0].dy, replay: 1 });
  const { dx, dy, replay } = demo;
  const result = resolvePdfGesture(profile, dx, dy);
  const color = newMarkColor(result.markType, style, ink);
  const distance = Math.max(1, Math.abs(dx) / 114, Math.abs(dy) / 42);
  const x = dx / distance;
  const y = dy / distance;
  const below = result.placement === "below_staff";

  return (
    <div className="mt-3">
      <p className="mb-2 text-xs text-stone-300">Drag from the note to try a mark here.</p>
      <svg
        role="img"
        aria-label={`Practice staff. ${result.active ? result.label : "Drag from the note"}`}
        viewBox="-134 -54 268 108"
        className="block w-full touch-none select-none rounded-xl bg-[#f3efe6] cursor-crosshair"
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          origin.current = { x: e.clientX, y: e.clientY };
          setDemo({ dx: 0, dy: 0, replay: 0 });
        }}
        onPointerMove={(e) => {
          if (!e.isPrimary || !origin.current) return;
          setDemo({ dx: e.clientX - origin.current.x, dy: e.clientY - origin.current.y, replay: 0 });
        }}
        onLostPointerCapture={() => {
          origin.current = null;
          setDemo((current) => ({ ...current, replay: -1 }));
        }}
      >
        <path d="M-134 -16H134 M-134 -8H134 M-134 0H134 M-134 8H134 M-134 16H134" stroke="#1c1915" opacity=".55" />
        <g fill="#1c1915">
          <ellipse rx="5.5" ry="3.7" transform="rotate(-20)" />
          <path d="M4.6 0V-26" stroke="#1c1915" strokeWidth="1.4" />
        </g>
        <g key={replay} pointerEvents="none">
          {replay >= 0 && (
            <>
              <path d={`M0 0L${x} ${y}`} stroke="#9a7432" strokeWidth="2" pathLength="1" className={replay ? "opus-demo-drag" : ""} />
              <circle r="5" fill="#d4af6a" stroke="#1c1915" className={replay ? "opus-demo-point" : ""}
                style={{ transform: `translate(${x}px, ${y}px)` }} />
            </>
          )}
          {result.active && (
            <g transform={`translate(0 ${below ? 38 : -38})`} fill={color} className={replay > 0 ? "opus-demo-sign" : ""}>
              {result.markType === "down_bow" ? <path d="M-7 7V-7H7V7H5V-2H-5V7Z" />
                : result.markType === "up_bow" ? <path d="M-6 -7L0 7L6 -7" stroke={color} strokeWidth="2" fill="none" />
                : <text textAnchor="middle" y="6" fontSize="18" fontWeight="bold" fontFamily={markFontFamily(style)}>{result.symbol}</text>}
            </g>
          )}
        </g>
      </svg>
      <div className="mt-2 grid grid-cols-2 gap-x-1" role="group" aria-label="Play a gesture example">
        {choices.map(({ arrow: Arrow, name, dx, dy }) => (
          <button type="button" key={name} aria-label={`Preview ${name}`}
            className={`flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-xs hover:bg-white/[0.07] ${VFOCUS} ${
              result.active && result.direction === resolvePdfGesture(profile, dx, dy).direction ? "text-[#d4af6a]" : "text-stone-300"
            }`}
            onClick={() => setDemo({ dx, dy, replay: Math.max(1, replay + 1) })}>
            <Arrow className="h-4 w-4" aria-hidden />
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

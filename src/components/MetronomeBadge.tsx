"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Square, Volume2 } from "lucide-react";

type NoteKind = "whole" | "half" | "quarter" | "eighth" | "sixteenth";

interface ParsedMetronome {
  note: NoteKind | null;
  dotted: boolean;
  bpmText: string;
  bpm: number | null;
  raw: string;
}

function parseMetronomeMarking(raw: string): ParsedMetronome {
  const s = raw.trim();
  const eqIdx = s.indexOf("=");
  const left = eqIdx >= 0 ? s.slice(0, eqIdx).trim() : "";
  const right = eqIdx >= 0 ? s.slice(eqIdx + 1).trim() : s;

  // Detect dotted note from trailing "." or "dotted"
  const dotted = /\.\s*$/.test(left) || /\bdotted\b/i.test(left);
  const cleanLeft = left.replace(/\./g, "").trim().toLowerCase();

  let note: NoteKind | null = null;
  if (
    left.includes("\u{1D15D}") ||
    cleanLeft === "w" ||
    cleanLeft.includes("whole") ||
    cleanLeft.includes("semibreve")
  ) {
    note = "whole";
  } else if (
    left.includes("\u{1D15E}") ||
    cleanLeft === "h" ||
    cleanLeft.includes("half") ||
    cleanLeft.includes("minim")
  ) {
    note = "half";
  } else if (
    left.includes("\u2669") ||
    left.includes("\u{1D15F}") ||
    cleanLeft === "q" ||
    cleanLeft.includes("quarter") ||
    cleanLeft.includes("crotchet")
  ) {
    note = "quarter";
  } else if (
    left.includes("\u266A") ||
    left.includes("\u{1D160}") ||
    cleanLeft === "e" ||
    cleanLeft.includes("eighth") ||
    cleanLeft.includes("quaver")
  ) {
    note = "eighth";
  } else if (
    left.includes("\u{1D161}") ||
    cleanLeft === "s" ||
    cleanLeft.includes("sixteenth") ||
    cleanLeft.includes("semiquaver")
  ) {
    note = "sixteenth";
  }

  // Extract BPM (handle single number "108" or range "104–112")
  const rangeMatch = right.match(/(\d{2,3})\s*[–\-]\s*(\d{2,3})/);
  const singleMatch = right.match(/(\d{2,3})/);
  let bpm: number | null = null;
  if (rangeMatch) {
    bpm = Math.round((Number(rangeMatch[1]) + Number(rangeMatch[2])) / 2);
  } else if (singleMatch) {
    bpm = Number(singleMatch[1]);
  }
  if (bpm !== null && (bpm < 24 || bpm > 260)) {
    bpm = null;
  }

  return {
    note,
    dotted,
    bpmText: right || s,
    bpm,
    raw: s,
  };
}

function EngravedNoteSvg({
  note,
  dotted,
  className = "",
}: {
  note: NoteKind;
  dotted: boolean;
  className?: string;
}) {
  const width = dotted ? 17 : 14;
  const isHollow = note === "whole" || note === "half";
  const hasStem = note !== "whole";
  const hasFlag1 = note === "eighth" || note === "sixteenth";
  const hasFlag2 = note === "sixteenth";

  return (
    <svg
      width={width}
      height={16}
      viewBox={`0 0 ${width} 16`}
      fill="none"
      aria-hidden="true"
      className={`shrink-0 overflow-visible ${className}`}
    >
      {/* Notehead */}
      {isHollow ? (
        <ellipse
          cx="6.4"
          cy="12.2"
          rx="3.4"
          ry="2.3"
          transform="rotate(-22 6.4 12.2)"
          stroke="currentColor"
          strokeWidth="1.45"
        />
      ) : (
        <ellipse
          cx="6.4"
          cy="12.2"
          rx="3.4"
          ry="2.4"
          transform="rotate(-22 6.4 12.2)"
          fill="currentColor"
        />
      )}

      {/* Stem */}
      {hasStem && (
        <line
          x1="9.4"
          y1="11.5"
          x2="9.4"
          y2="1.8"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      )}

      {/* Eighth flag */}
      {hasFlag1 && (
        <path
          d="M9.4 2.1 C12.4 3.4 13.6 5.5 12.3 8.2"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          fill="none"
        />
      )}

      {/* Sixteenth second flag */}
      {hasFlag2 && (
        <path
          d="M9.4 5.0 C12.2 6.2 13.3 8.1 12.1 10.4"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          fill="none"
        />
      )}

      {/* Augmentation dot */}
      {dotted && <circle cx="13.8" cy="12.1" r="1.25" fill="currentColor" />}
    </svg>
  );
}

interface MetronomeBadgeProps {
  marking: string;
}

export function MetronomeBadge({ marking }: MetronomeBadgeProps) {
  const instanceId = useId();
  const parsed = parseMetronomeMarking(marking);
  const [playing, setPlaying] = useState(false);
  const [beatPulse, setBeatPulse] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pulseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopClick = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (stopTimeoutRef.current) {
      clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }
    if (pulseTimeoutRef.current) {
      clearTimeout(pulseTimeoutRef.current);
      pulseTimeoutRef.current = null;
    }
    setPlaying(false);
    setBeatPulse(false);
  };

  useEffect(() => {
    function onStopOthers(e: Event) {
      const activeId = (e as CustomEvent<string>).detail;
      if (activeId !== instanceId) {
        stopClick();
      }
    }
    window.addEventListener("opus:metronome-stop-others", onStopOthers);
    return () => {
      window.removeEventListener("opus:metronome-stop-others", onStopOthers);
      stopClick();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [instanceId]);

  const playSingleClick = () => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      // Warm wooden metronome click
      osc.type = "triangle";
      osc.frequency.setValueAtTime(1040, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.032);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.24, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);

      setBeatPulse(true);
      if (pulseTimeoutRef.current) clearTimeout(pulseTimeoutRef.current);
      pulseTimeoutRef.current = setTimeout(() => setBeatPulse(false), 110);
    } catch {
      // Ignore Web Audio errors on restricted devices
    }
  };

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!parsed.bpm) return;
    if (playing) {
      stopClick();
      return;
    }

    window.dispatchEvent(
      new CustomEvent<string>("opus:metronome-stop-others", {
        detail: instanceId,
      })
    );

    const intervalMs = Math.round(60000 / parsed.bpm);
    setPlaying(true);
    playSingleClick();
    intervalRef.current = setInterval(playSingleClick, intervalMs);
    // Gently auto-stop after 20s so it never clicks indefinitely in the background
    stopTimeoutRef.current = setTimeout(stopClick, 20000);
  };

  if (!parsed.bpm) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 font-mono text-[11px] text-stone-600 dark:text-stone-300">
        {parsed.note ? (
          <>
            <EngravedNoteSvg note={parsed.note} dotted={parsed.dotted} />
            <span>= {parsed.bpmText}</span>
          </>
        ) : (
          <span>{parsed.raw}</span>
        )}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={togglePlay}
      title={
        playing
          ? `Stop tempo preview (${parsed.bpm} BPM)`
          : `Click to hear tempo (${parsed.bpm} BPM)`
      }
      aria-pressed={playing}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono text-[11px] transition-all cursor-pointer ${
        playing
          ? beatPulse
            ? "bg-[#d4af6a]/30 border-[#d4af6a] text-stone-900 dark:text-[#f8e7bf] shadow-[0_0_10px_rgba(212,175,106,0.35)]"
            : "bg-amber-50 dark:bg-amber-950/60 border-[#9a7432]/70 dark:border-[#d4af6a]/70 text-[#8a6526] dark:text-[#e5c27b]"
          : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200/80 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
      }`}
    >
      {parsed.note ? (
        <>
          <EngravedNoteSvg
            note={parsed.note}
            dotted={parsed.dotted}
            className="text-[#9a7432] dark:text-[#d4af6a] -mt-0.5"
          />
          <span>= {parsed.bpmText}</span>
        </>
      ) : (
        <span>{parsed.raw}</span>
      )}
      {playing ? (
        <Square className="w-2.5 h-2.5 ml-0.5 fill-current shrink-0" />
      ) : (
        <Volume2 className="w-2.5 h-2.5 ml-0.5 opacity-55 shrink-0" />
      )}
    </button>
  );
}

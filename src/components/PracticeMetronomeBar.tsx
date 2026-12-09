"use client";

import { useEffect, useRef, useState } from "react";
import {
  Play,
  Square,
  Minus,
  Plus,
  X,
  Volume2,
  VolumeX,
  Activity,
} from "lucide-react";
import { MetronomeEngine, type TempoSuggestion } from "@/lib/metronome";

interface PracticeMetronomeBarProps {
  isOpen: boolean;
  bpm: number;
  beatsPerBar: number;
  isPlaying: boolean;
  suggestion?: TempoSuggestion | null;
  onChangeBpm: (bpm: number) => void;
  onChangeBeatsPerBar: (beats: number) => void;
  onTogglePlay: () => void;
  onClose: () => void;
}

export function PracticeMetronomeBar({
  isOpen,
  bpm,
  beatsPerBar,
  isPlaying,
  suggestion,
  onChangeBpm,
  onChangeBeatsPerBar,
  onTogglePlay,
  onClose,
}: PracticeMetronomeBarProps) {
  const engineRef = useRef<MetronomeEngine | null>(null);
  const tapTimesRef = useRef<number[]>([]);

  const [activeBeat, setActiveBeat] = useState<number>(-1);
  const [subdivide, setSubdivide] = useState<boolean>(false);
  const [accentDownbeat, setAccentDownbeat] = useState<boolean>(true);
  const [muted, setMuted] = useState<boolean>(false);

  // Initialize engine once
  useEffect(() => {
    const engine = new MetronomeEngine();
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keep engine parameters synchronized
  useEffect(() => {
    engineRef.current?.configure({
      bpm,
      beatsPerBar,
      accentDownbeat,
      subdivide,
      volume: muted ? 0 : 0.65,
      onBeat: (beat, isSub) => {
        if (!isSub) setActiveBeat(beat);
      },
    });
  }, [bpm, beatsPerBar, accentDownbeat, subdivide, muted]);

  // Start/stop audio
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (isPlaying && isOpen) {
      engine.start();
    } else {
      engine.stop();
      setActiveBeat(-1);
    }
  }, [isPlaying, isOpen]);

  const handleTapTempo = () => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent.slice(-5);
    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i++) {
        sum += recent[i] - recent[i - 1];
      }
      const avgMs = sum / (recent.length - 1);
      const tappedBpm = Math.round(60000 / avgMs);
      if (tappedBpm >= 30 && tappedBpm <= 220) {
        onChangeBpm(tappedBpm);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="rounded-2xl bg-[#1a1816] dark:bg-[#141210] text-[#f3efe6] border border-[#9a7432]/50 dark:border-[#d4af6a]/35 px-4 py-3 shadow-md space-y-2.5">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        {/* Play/Stop + Beat Pulse LEDs */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onTogglePlay}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              isPlaying
                ? "bg-rose-600 hover:bg-rose-500 text-white"
                : "bg-[#d4af6a] hover:bg-[#e2c284] text-[#11100e]"
            }`}
          >
            {isPlaying ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                Start
              </>
            )}
          </button>

          {/* Visual Beat Dots */}
          <div className="flex items-center gap-1.5" aria-label="Beat pulse">
            {Array.from({ length: beatsPerBar }).map((_, idx) => {
              const lit = isPlaying && activeBeat === idx;
              const isDownbeat = idx === 0 && accentDownbeat;
              return (
                <span
                  key={idx}
                  className={`w-5 h-5 rounded-full font-mono text-[10px] font-bold flex items-center justify-center transition-all ${
                    lit
                      ? isDownbeat
                        ? "bg-[#d4af6a] text-[#11100e] scale-115 shadow-sm shadow-[#d4af6a]/60"
                        : "bg-emerald-400 text-[#11100e] scale-110"
                      : "bg-stone-800 text-stone-400 border border-stone-700"
                  }`}
                >
                  {idx + 1}
                </span>
              );
            })}
          </div>
        </div>

        {/* BPM Stepper & Slider */}
        <div className="flex items-center gap-2 flex-1 min-w-[210px] max-w-md">
          <button
            type="button"
            onClick={() => onChangeBpm(Math.max(30, bpm - 1))}
            className="p-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 cursor-pointer"
            title="-1 BPM"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <div className="flex items-baseline gap-1 min-w-[78px] justify-center">
            <span className="font-serif text-sm text-[#d4af6a]">
              {suggestion?.unitLabel || "♩"} =
            </span>
            <span className="font-mono text-lg font-bold text-white tabular-nums">
              {bpm}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onChangeBpm(Math.min(220, bpm + 1))}
            className="p-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 cursor-pointer"
            title="+1 BPM"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={36}
            max={208}
            value={bpm}
            onChange={(e) => onChangeBpm(Number(e.target.value))}
            aria-label="Metronome BPM"
            className="flex-1 accent-[#d4af6a] cursor-pointer"
          />
        </div>

        {/* Meter, Tap, Subdivision, Mute, Close */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleTapTempo}
            className="px-2.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-[11px] font-semibold text-stone-200 cursor-pointer"
            title="Click repeatedly to tap tempo"
          >
            Tap
          </button>

          <select
            value={beatsPerBar}
            onChange={(e) => onChangeBeatsPerBar(Number(e.target.value))}
            aria-label="Beats per bar"
            className="px-2 py-1.5 rounded-lg bg-stone-800 border border-stone-700 text-[11px] font-mono text-stone-200 cursor-pointer"
          >
            <option value={2}>2 beats</option>
            <option value={3}>3 beats</option>
            <option value={4}>4 beats</option>
            <option value={6}>6 beats</option>
          </select>

          <button
            type="button"
            onClick={() => setSubdivide((s) => !s)}
            className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer border ${
              subdivide
                ? "bg-[#d4af6a]/20 border-[#d4af6a] text-[#d4af6a]"
                : "bg-stone-800 border-stone-700 text-stone-400 hover:text-stone-200"
            }`}
            title="Toggle eighth-note subdivision clicks"
          >
            Sub ÷2
          </button>

          <button
            type="button"
            onClick={() => setAccentDownbeat((a) => !a)}
            className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer border ${
              accentDownbeat
                ? "bg-[#d4af6a]/20 border-[#d4af6a] text-[#d4af6a]"
                : "bg-stone-800 border-stone-700 text-stone-400 hover:text-stone-200"
            }`}
            title="Accent Beat 1"
          >
            Accent 1
          </button>

          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="p-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-300 cursor-pointer"
            title={muted ? "Unmute" : "Mute"}
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-white cursor-pointer"
            title="Close metronome"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Historical Presets & Tempo Guidance */}
      {suggestion && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-800 text-[11px]">
          <div className="flex items-center gap-1.5 text-stone-400 min-w-0">
            <Activity className="w-3.5 h-3.5 text-[#d4af6a] shrink-0" />
            <span className="truncate">
              <strong className="text-stone-200">{suggestion.label}</strong>
              {suggestion.timeSignature ? ` (${suggestion.timeSignature})` : ""}
              {suggestion.historicalNote ? ` — ${suggestion.historicalNote}` : ""}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {suggestion.presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChangeBpm(preset.bpm)}
                className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-semibold cursor-pointer border transition-colors ${
                  bpm === preset.bpm
                    ? "bg-[#d4af6a] text-[#11100e] border-transparent"
                    : "bg-stone-800/90 text-stone-300 border-stone-700 hover:border-[#d4af6a]"
                }`}
              >
                {preset.label} ({preset.bpm})
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

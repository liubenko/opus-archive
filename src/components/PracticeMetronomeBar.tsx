"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Square,
  Minus,
  Plus,
  X,
  Volume2,
  VolumeX,
  Activity,
  Sparkles,
  Gauge,
  Radio,
  Sliders,
  Eye,
  EyeOff,
  Flame,
} from "lucide-react";
import {
  CHROMATIC_NOTES,
  DroneEngine,
  METRONOME_SOUNDS,
  MetronomeEngine,
  SUBDIVISION_OPTIONS,
  noteToFrequency,
  type BeatAccentLevel,
  type DroneTimbre,
  type MetronomeSound,
  type SubdivisionMode,
  type TempoSuggestion,
} from "@/lib/metronome";

export interface ScoreVisualPulse {
  seq: number;
  isDownbeat: boolean;
  isSilentBar: boolean;
  intensity: "subtle" | "vivid";
}

interface PracticeMetronomeBarProps {
  isOpen: boolean;
  bpm: number;
  beatsPerBar: number;
  isPlaying: boolean;
  suggestion?: TempoSuggestion | null;
  edgeFlashEnabled: boolean;
  edgeFlashIntensity: "subtle" | "vivid";
  onChangeBpm: (bpm: number) => void;
  onChangeBeatsPerBar: (beats: number) => void;
  onTogglePlay: () => void;
  onToggleEdgeFlash: () => void;
  onChangeEdgeFlashIntensity: (val: "subtle" | "vivid") => void;
  onVisualPulse?: (pulse: ScoreVisualPulse) => void;
  onClose: () => void;
}

const PREFS_KEY = "opus_metronome_prefs_v2";

const ACCENT_CYCLE: BeatAccentLevel[] = ["accent", "normal", "soft", "mute"];

function defaultAccentsForBeats(beats: number): BeatAccentLevel[] {
  return Array.from({ length: beats }, (_, i) => {
    if (i === 0) return "accent";
    if (beats === 6 && i === 3) return "accent";
    return "normal";
  });
}

export function PracticeMetronomeBar({
  isOpen,
  bpm,
  beatsPerBar,
  isPlaying,
  suggestion,
  edgeFlashEnabled,
  edgeFlashIntensity,
  onChangeBpm,
  onChangeBeatsPerBar,
  onTogglePlay,
  onToggleEdgeFlash,
  onChangeEdgeFlashIntensity,
  onVisualPulse,
  onClose,
}: PracticeMetronomeBarProps) {
  const engineRef = useRef<MetronomeEngine | null>(null);
  const droneRef = useRef<DroneEngine | null>(null);
  const tapTimesRef = useRef<number[]>([]);
  const pulseSeqRef = useRef<number>(0);

  // Active drawer tab (none by default so bar stays sleek)
  const [activeTab, setActiveTab] = useState<
    "none" | "presets" | "drills" | "drone"
  >("none");

  // Core audio & rhythm state
  const [sound, setSound] = useState<MetronomeSound>("wittner");
  const [subdivision, setSubdivision] = useState<SubdivisionMode>(
    suggestion?.defaultSubdivision ?? "quarter"
  );
  const [beatAccents, setBeatAccents] = useState<BeatAccentLevel[]>(() =>
    defaultAccentsForBeats(beatsPerBar)
  );
  const [volume, setVolume] = useState<number>(0.75);
  const [subVolume, setSubVolume] = useState<number>(0.48);
  const [silentAudio, setSilentAudio] = useState<boolean>(false);

  // Live playback feedback
  const [activeBeat, setActiveBeat] = useState<number>(-1);
  const [currentBar, setCurrentBar] = useState<number>(1);
  const [isSilentBarNow, setIsSilentBarNow] = useState<boolean>(false);

  // Practice Drills: Speed Trainer (Auto-Accelerando)
  const [speedEnabled, setSpeedEnabled] = useState<boolean>(false);
  const [speedStepBpm, setSpeedStepBpm] = useState<number>(2);
  const [speedEveryNBars, setSpeedEveryNBars] = useState<number>(4);
  const [speedTargetBpm, setSpeedTargetBpm] = useState<number>(
    Math.min(200, Math.max(bpm + 12, suggestion?.bpm ?? bpm + 12))
  );

  // Practice Drills: Gap Click / Silent Bars
  const [gapEnabled, setGapEnabled] = useState<boolean>(false);
  const [gapPlayBars, setGapPlayBars] = useState<number>(2);
  const [gapSilentBars, setGapSilentBars] = useState<number>(1);
  const [flashOnSilentBars, setFlashOnSilentBars] = useState<boolean>(false);

  // Tuner & String Drone state
  const [dronePlaying, setDronePlaying] = useState<boolean>(false);
  const [a4Hz, setA4Hz] = useState<number>(442);
  const [droneNote, setDroneNote] = useState<string>(
    suggestion?.defaultDroneNote?.note ?? "A"
  );
  const [droneOctave, setDroneOctave] = useState<number>(
    suggestion?.defaultDroneNote?.octave ?? 4
  );
  const [droneTimbre, setDroneTimbre] = useState<DroneTimbre>("cello");
  const [droneAddFifth, setDroneAddFifth] = useState<boolean>(false);
  const [droneVolume, setDroneVolume] = useState<number>(0.26);

  // Load persisted sound & A4 tuning preferences once
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        sound?: MetronomeSound;
        a4Hz?: number;
        droneTimbre?: DroneTimbre;
      };
      if (parsed.sound) setSound(parsed.sound);
      if (parsed.a4Hz && parsed.a4Hz >= 440 && parsed.a4Hz <= 444) {
        setA4Hz(parsed.a4Hz);
      }
      if (parsed.droneTimbre) setDroneTimbre(parsed.droneTimbre);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ sound, a4Hz, droneTimbre })
      );
    } catch {
      // ignore
    }
  }, [sound, a4Hz, droneTimbre]);

  // Keep beat accents array aligned when beatsPerBar changes
  useEffect(() => {
    setBeatAccents((prev) => {
      if (prev.length === beatsPerBar) return prev;
      return defaultAccentsForBeats(beatsPerBar);
    });
  }, [beatsPerBar]);

  // Update recommended drone note when excerpt suggestion arrives (only while drone is off)
  useEffect(() => {
    if (!dronePlaying && suggestion?.defaultDroneNote) {
      setDroneNote(suggestion.defaultDroneNote.note);
      setDroneOctave(suggestion.defaultDroneNote.octave);
    }
  }, [suggestion?.defaultDroneNote, dronePlaying]);

  // Keep latest callbacks in refs so scheduler doesn't restart unnecessarily
  const onVisualPulseRef = useRef(onVisualPulse);
  const onChangeBpmRef = useRef(onChangeBpm);
  const edgeFlashEnabledRef = useRef(edgeFlashEnabled);
  const edgeFlashIntensityRef = useRef(edgeFlashIntensity);
  const flashOnSilentBarsRef = useRef(flashOnSilentBars);

  useEffect(() => {
    onVisualPulseRef.current = onVisualPulse;
    onChangeBpmRef.current = onChangeBpm;
    edgeFlashEnabledRef.current = edgeFlashEnabled;
    edgeFlashIntensityRef.current = edgeFlashIntensity;
    flashOnSilentBarsRef.current = flashOnSilentBars;
  }, [
    onVisualPulse,
    onChangeBpm,
    edgeFlashEnabled,
    edgeFlashIntensity,
    flashOnSilentBars,
  ]);

  // Initialize Web Audio engines once
  useEffect(() => {
    const metro = new MetronomeEngine();
    const drone = new DroneEngine();
    engineRef.current = metro;
    droneRef.current = drone;
    return () => {
      metro.dispose();
      drone.dispose();
      engineRef.current = null;
      droneRef.current = null;
    };
  }, []);

  // Configure MetronomeEngine
  useEffect(() => {
    engineRef.current?.configure({
      bpm,
      beatsPerBar,
      sound,
      subdivision,
      beatAccents,
      volume,
      subVolume,
      silentAudio,
      speedTrainerEnabled: speedEnabled,
      speedStepBpm,
      speedEveryNBars,
      speedTargetBpm,
      gapEnabled,
      gapPlayBars,
      gapSilentBars,
      onBeat: (evt) => {
        if (!evt.isSubdivision) {
          setActiveBeat(evt.beatIndex);
          setCurrentBar(evt.barNumber);
          setIsSilentBarNow(evt.isSilentBar);

          if (
            edgeFlashEnabledRef.current &&
            evt.accentLevel !== "mute" &&
            (!evt.isSilentBar || flashOnSilentBarsRef.current)
          ) {
            pulseSeqRef.current += 1;
            onVisualPulseRef.current?.({
              seq: pulseSeqRef.current,
              isDownbeat: evt.isDownbeat,
              isSilentBar: evt.isSilentBar,
              intensity: edgeFlashIntensityRef.current,
            });
          }
        }
      },
      onAutoBpmChange: (nextBpm) => {
        onChangeBpmRef.current(nextBpm);
      },
    });
  }, [
    bpm,
    beatsPerBar,
    sound,
    subdivision,
    beatAccents,
    volume,
    subVolume,
    silentAudio,
    speedEnabled,
    speedStepBpm,
    speedEveryNBars,
    speedTargetBpm,
    gapEnabled,
    gapPlayBars,
    gapSilentBars,
  ]);

  // Start/Stop Metronome audio
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (isPlaying && isOpen) {
      engine.start();
    } else {
      engine.stop();
      setActiveBeat(-1);
      setIsSilentBarNow(false);
    }
  }, [isPlaying, isOpen]);

  // Configure & Start/Stop DroneEngine
  const droneFreq = useMemo(
    () => noteToFrequency(droneNote, droneOctave, a4Hz),
    [droneNote, droneOctave, a4Hz]
  );

  useEffect(() => {
    droneRef.current?.configure({
      freq: droneFreq,
      timbre: droneTimbre,
      addFifth: droneAddFifth,
      volume: droneVolume,
    });
  }, [droneFreq, droneTimbre, droneAddFifth, droneVolume]);

  useEffect(() => {
    const drone = droneRef.current;
    if (!drone) return;
    if (dronePlaying && isOpen) {
      drone.start();
    } else {
      drone.stop();
    }
  }, [dronePlaying, isOpen]);

  // Spacebar shortcut to toggle metronome while open (ignoring inputs/buttons)
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        el?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      onTogglePlay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onTogglePlay]);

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

  const cycleBeatAccent = (idx: number) => {
    setBeatAccents((prev) =>
      prev.map((lvl, i) => {
        if (i !== idx) return lvl;
        const nextIdx = (ACCENT_CYCLE.indexOf(lvl) + 1) % ACCENT_CYCLE.length;
        return ACCENT_CYCLE[nextIdx];
      })
    );
  };

  const drillsActiveCount = (speedEnabled ? 1 : 0) + (gapEnabled ? 1 : 0);

  if (!isOpen) return null;

  return (
    <div className="rounded-2xl bg-[#1a1816] dark:bg-[#141210] text-[#f3efe6] border border-[#9a7432]/55 dark:border-[#d4af6a]/35 px-4 py-3.5 shadow-lg space-y-3">
      {/* Row 1: Primary Transport, Clickable Beat Accent LEDs, BPM, Quick Toggles */}
      <div className="flex flex-wrap items-center gap-3 justify-between">
        {/* Play/Stop + Interactive Beat Dots + Bar Counter */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              isPlaying
                ? "bg-rose-600 hover:bg-rose-500 text-white shadow-sm"
                : "bg-[#d4af6a] hover:bg-[#e3c385] text-[#11100e]"
            }`}
            title="Start/Stop Metronome (Spacebar)"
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

          {/* Clickable Beat Accent LEDs */}
          <div
            className="flex items-center gap-1"
            aria-label="Beat pattern (click any beat to cycle Accent, Normal, Soft, Mute)"
          >
            {beatAccents.map((lvl, idx) => {
              const lit = isPlaying && activeBeat === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => cycleBeatAccent(idx)}
                  title={`Beat ${idx + 1}: ${lvl.toUpperCase()} (click to change)`}
                  className={`w-6 h-6 rounded-full font-mono text-[10px] font-bold flex items-center justify-center transition-all cursor-pointer border ${
                    lit
                      ? isSilentBarNow
                        ? "bg-sky-500/30 border-sky-400 text-sky-200 scale-110"
                        : lvl === "accent"
                          ? "bg-[#d4af6a] border-[#f3efe6] text-[#11100e] scale-115 shadow-sm shadow-[#d4af6a]/70"
                          : lvl === "mute"
                            ? "bg-stone-800 border-stone-600 text-stone-500"
                            : "bg-emerald-400 border-emerald-200 text-[#11100e] scale-110"
                      : lvl === "accent"
                        ? "bg-[#d4af6a]/15 border-[#d4af6a]/70 text-[#d4af6a]"
                        : lvl === "soft"
                          ? "bg-stone-900 border-stone-700 text-stone-500"
                          : lvl === "mute"
                            ? "bg-stone-950 border-stone-800 text-stone-600 line-through"
                            : "bg-stone-800 border-stone-700 text-stone-300"
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          {isPlaying && (
            <span
              className={`font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                isSilentBarNow
                  ? "bg-sky-950/90 text-sky-300 border border-sky-700/60 animate-pulse"
                  : "bg-stone-800 text-stone-300"
              }`}
            >
              {isSilentBarNow ? `Silent · Bar ${currentBar}` : `Bar ${currentBar}`}
            </span>
          )}
        </div>

        {/* BPM Display, Stepper, Slider & Tap */}
        <div className="flex items-center gap-1.5 flex-1 min-w-[220px] max-w-md">
          <button
            type="button"
            onClick={() => onChangeBpm(Math.max(30, bpm - 1))}
            className="p-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 cursor-pointer"
            title="-1 BPM"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <div className="flex items-baseline gap-1 min-w-[76px] justify-center">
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
          <button
            type="button"
            onClick={handleTapTempo}
            className="px-2.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-[11px] font-semibold text-stone-200 cursor-pointer shrink-0"
            title="Click repeatedly to tap tempo"
          >
            Tap
          </button>
        </div>

        {/* Quick Stage Controls: Blinking Score Edges, Silent Visual Mode, Quick Drone, Close */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleEdgeFlash}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
              edgeFlashEnabled
                ? "bg-[#d4af6a]/20 border-[#d4af6a] text-[#d4af6a]"
                : "bg-stone-800 border-stone-700 text-stone-400 hover:text-stone-200"
            }`}
            title="Toggle forScore-style blinking score edges on every beat"
          >
            {edgeFlashEnabled ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            Edges
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !silentAudio;
              setSilentAudio(next);
              if (next && !edgeFlashEnabled) onToggleEdgeFlash();
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
              silentAudio
                ? "bg-sky-500/20 border-sky-400 text-sky-300"
                : "bg-stone-800 border-stone-700 text-stone-400 hover:text-stone-200"
            }`}
            title="Silent visual-only mode (mute clicks, keep blinking score edges & beat LEDs for backstage/pit)"
          >
            {silentAudio ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
            {silentAudio ? "Visual Only" : "Audio"}
          </button>

          <button
            type="button"
            onClick={() => setDronePlaying((d) => !d)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
              dronePlaying
                ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                : "bg-stone-800 border-stone-700 text-stone-300 hover:border-emerald-400/60"
            }`}
            title={`Toggle continuous ${droneNote}${droneOctave} drone (A=${a4Hz} Hz)`}
          >
            <Radio
              className={`w-3.5 h-3.5 ${dronePlaying ? "animate-pulse" : ""}`}
            />
            {droneNote}
            {droneOctave}
            {droneAddFifth ? "+5" : ""}
          </button>

          <button
            type="button"
            onClick={() => {
              setDronePlaying(false);
              onClose();
            }}
            className="p-1.5 rounded-lg text-stone-400 hover:text-white cursor-pointer"
            title="Close metronome & tuner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Row 2: Studio Voices, Subdivisions, and Collapsible Studio Drawers */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-800/90">
        {/* 5 Studio Sounds */}
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold mr-1">
            Voice:
          </span>
          {METRONOME_SOUNDS.map((s) => (
            <button
              key={s.id}
              type="button"
              title={s.description}
              onClick={() => setSound(s.id)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                sound === s.id
                  ? "bg-[#d4af6a] text-[#11100e] font-bold"
                  : "bg-stone-800/90 text-stone-300 hover:bg-stone-700"
              }`}
            >
              {s.short}
            </button>
          ))}
        </div>

        {/* Rich Subdivisions */}
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold mr-1">
            Sub:
          </span>
          {SUBDIVISION_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              title={opt.label}
              onClick={() => setSubdivision(opt.id)}
              className={`min-w-[30px] px-2 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                subdivision === opt.id
                  ? "bg-[#d4af6a] text-[#11100e]"
                  : "bg-stone-800/90 text-stone-300 hover:bg-stone-700"
              }`}
            >
              {opt.symbol}
            </button>
          ))}
        </div>

        {/* Drawer Tab Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setActiveTab((t) => (t === "presets" ? "none" : "presets"))
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
              activeTab === "presets"
                ? "bg-stone-200 text-[#11100e] border-transparent"
                : "bg-stone-900 border-stone-700 text-stone-300 hover:border-stone-500"
            }`}
          >
            <Sliders className="w-3 h-3" />
            Presets &amp; Mix
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveTab((t) => (t === "drills" ? "none" : "drills"))
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
              activeTab === "drills"
                ? "bg-stone-200 text-[#11100e] border-transparent"
                : drillsActiveCount > 0
                  ? "bg-amber-950/80 border-[#d4af6a]/70 text-[#d4af6a]"
                  : "bg-stone-900 border-stone-700 text-stone-300 hover:border-stone-500"
            }`}
          >
            <Gauge className="w-3 h-3" />
            Drills
            {drillsActiveCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-[#d4af6a] text-[#11100e] font-mono text-[10px] font-bold flex items-center justify-center">
                {drillsActiveCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveTab((t) => (t === "drone" ? "none" : "drone"))
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
              activeTab === "drone"
                ? "bg-stone-200 text-[#11100e] border-transparent"
                : dronePlaying
                  ? "bg-emerald-950/80 border-emerald-500/70 text-emerald-300"
                  : "bg-stone-900 border-stone-700 text-stone-300 hover:border-stone-500"
            }`}
          >
            <Radio className="w-3 h-3" />
            Tuner &amp; Drone
            {dronePlaying && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
            )}
          </button>
        </div>
      </div>

      {/* Drawer 1: Presets, Meter, Volume & Visual Edge Settings */}
      {activeTab === "presets" && (
        <div className="pt-2.5 border-t border-stone-800 space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-stone-400">Beats / Bar:</span>
              <select
                value={beatsPerBar}
                onChange={(e) => onChangeBeatsPerBar(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-stone-800 border border-stone-700 text-xs font-mono text-stone-100"
              >
                {[2, 3, 4, 5, 6, 7, 8, 9, 12].map((b) => (
                  <option key={b} value={b}>
                    {b} beats
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-stone-400">Click Vol:</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-20 accent-[#d4af6a] cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-stone-400">Sub Vol:</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={subVolume}
                onChange={(e) => setSubVolume(Number(e.target.value))}
                className="w-20 accent-[#d4af6a] cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-stone-400">Edge Glow:</span>
              {(["subtle", "vivid"] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onChangeEdgeFlashIntensity(lvl)}
                  className={`px-2 py-0.5 rounded-md text-[11px] capitalize cursor-pointer border ${
                    edgeFlashIntensity === lvl
                      ? "bg-[#d4af6a] text-[#11100e] font-semibold border-transparent"
                      : "bg-stone-800 border-stone-700 text-stone-300"
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          {suggestion && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-800/80 text-[11px]">
              <div className="flex items-center gap-1.5 text-stone-400 min-w-0">
                <Activity className="w-3.5 h-3.5 text-[#d4af6a] shrink-0" />
                <span>
                  <strong className="text-stone-200">{suggestion.label}</strong>
                  {suggestion.timeSignature
                    ? ` (${suggestion.timeSignature})`
                    : ""}
                  {suggestion.historicalNote
                    ? ` — ${suggestion.historicalNote}`
                    : ""}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {suggestion.presets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onChangeBpm(preset.bpm)}
                    className={`px-2.5 py-1 rounded-md font-mono text-[10px] font-semibold cursor-pointer border transition-colors ${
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
      )}

      {/* Drawer 2: Conservatory Practice Drills (Speed Trainer + Gap Click Silent Bars) */}
      {activeTab === "drills" && (
        <div className="pt-2.5 border-t border-stone-800 grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
          {/* Speed Trainer (Auto-Accelerando) */}
          <div
            className={`p-3 rounded-xl border space-y-2.5 ${
              speedEnabled
                ? "bg-amber-950/30 border-[#d4af6a]/60"
                : "bg-stone-900/70 border-stone-800"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-[#d4af6a]" />
                <span className="font-semibold text-stone-100">
                  Speed Trainer (Auto-Accelerando)
                </span>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={speedEnabled}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setSpeedEnabled(on);
                    if (on && speedTargetBpm <= bpm) {
                      setSpeedTargetBpm(Math.min(220, bpm + 16));
                    }
                  }}
                  className="accent-[#d4af6a] w-4 h-4 rounded"
                />
                <span className="text-[11px] font-semibold text-stone-300">
                  {speedEnabled ? "Active" : "Off"}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-300">
              <span>Increase by</span>
              <select
                value={speedStepBpm}
                onChange={(e) => setSpeedStepBpm(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-stone-800 border border-stone-700 font-mono text-white"
              >
                {[1, 2, 3, 4, 5, 8, 10].map((s) => (
                  <option key={s} value={s}>
                    +{s} BPM
                  </option>
                ))}
              </select>
              <span>every</span>
              <select
                value={speedEveryNBars}
                onChange={(e) => setSpeedEveryNBars(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-stone-800 border border-stone-700 font-mono text-white"
              >
                {[1, 2, 4, 6, 8, 12, 16].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "bar" : "bars"}
                  </option>
                ))}
              </select>
              <span>up to</span>
              <input
                type="number"
                min={40}
                max={220}
                value={speedTargetBpm}
                onChange={(e) => setSpeedTargetBpm(Number(e.target.value))}
                className="w-16 px-2 py-1 rounded-lg bg-stone-800 border border-stone-700 font-mono text-white"
              />
              <span>BPM</span>
            </div>

            {speedEnabled && (
              <p className="text-[11px] text-[#d4af6a]">
                {bpm >= speedTargetBpm
                  ? `Target tempo (${speedTargetBpm} BPM) reached!`
                  : `Currently ${bpm} BPM → Target ${speedTargetBpm} BPM (+${speedStepBpm} every ${speedEveryNBars} bars)`}
              </p>
            )}
          </div>

          {/* Gap Click / Silent Bar Trainer */}
          <div
            className={`p-3 rounded-xl border space-y-2.5 ${
              gapEnabled
                ? "bg-sky-950/30 border-sky-500/60"
                : "bg-stone-900/70 border-stone-800"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-sky-400" />
                <span className="font-semibold text-stone-100">
                  Gap Click (Silent Bar Trainer)
                </span>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gapEnabled}
                  onChange={(e) => setGapEnabled(e.target.checked)}
                  className="accent-sky-400 w-4 h-4 rounded"
                />
                <span className="text-[11px] font-semibold text-stone-300">
                  {gapEnabled ? "Active" : "Off"}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-300">
              <span>Play</span>
              <select
                value={gapPlayBars}
                onChange={(e) => setGapPlayBars(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-stone-800 border border-stone-700 font-mono text-white"
              >
                {[1, 2, 3, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "bar" : "bars"}
                  </option>
                ))}
              </select>
              <span>audible, then</span>
              <select
                value={gapSilentBars}
                onChange={(e) => setGapSilentBars(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-stone-800 border border-stone-700 font-mono text-white"
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "bar" : "bars"}
                  </option>
                ))}
              </select>
              <span>silent</span>
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-400 cursor-pointer">
              <input
                type="checkbox"
                checked={flashOnSilentBars}
                onChange={(e) => setFlashOnSilentBars(e.target.checked)}
                className="accent-sky-400 rounded"
              />
              Keep blinking score edges during silent bars
            </label>
          </div>
        </div>
      )}

      {/* Drawer 3: Orchestral Tuner (A=440–444 Hz) & Continuous String Drone */}
      {activeTab === "drone" && (
        <div className="pt-2.5 border-t border-stone-800 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Drone Play + Readout */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setDronePlaying((d) => !d)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-bold cursor-pointer transition-colors ${
                  dronePlaying
                    ? "bg-emerald-500 text-[#11100e]"
                    : "bg-stone-800 hover:bg-stone-700 text-stone-100 border border-stone-700"
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                {dronePlaying ? "Stop Drone" : "Play Drone"}
              </button>

              <span className="font-mono text-xs text-stone-200 bg-stone-900 border border-stone-700 px-2.5 py-1 rounded-lg">
                <strong className="text-[#d4af6a]">
                  {droneNote}
                  {droneOctave}
                  {droneAddFifth ? " + 5th" : ""}
                </strong>{" "}
                · {droneFreq.toFixed(1)} Hz
              </span>

              <button
                type="button"
                onClick={() => {
                  setDroneNote("A");
                  setDroneOctave(4);
                  setDroneAddFifth(false);
                  setDronePlaying(true);
                }}
                className="px-2.5 py-1 rounded-lg bg-[#d4af6a]/15 border border-[#d4af6a]/60 text-[#d4af6a] text-[11px] font-semibold hover:bg-[#d4af6a]/25 cursor-pointer"
                title="Play Concert A4 tuning reference"
              >
                Concert A ({a4Hz} Hz)
              </button>

              {suggestion?.defaultDroneNote && (
                <button
                  type="button"
                  onClick={() => {
                    setDroneNote(suggestion.defaultDroneNote!.note);
                    setDroneOctave(suggestion.defaultDroneNote!.octave);
                    setDronePlaying(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 text-[11px] font-semibold hover:bg-emerald-900/60 cursor-pointer"
                >
                  Excerpt Key: {suggestion.defaultDroneNote.label}
                </button>
              )}
            </div>

            {/* A4 Reference Calibration (440–444 Hz) */}
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-stone-400 mr-1">A4 =</span>
              {[440, 441, 442, 443, 444].map((hz) => (
                <button
                  key={hz}
                  type="button"
                  onClick={() => setA4Hz(hz)}
                  className={`px-2 py-1 rounded-md font-mono text-[11px] font-semibold cursor-pointer ${
                    a4Hz === hz
                      ? "bg-[#d4af6a] text-[#11100e]"
                      : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                  }`}
                >
                  {hz}
                </button>
              ))}
              <span className="text-[10px] text-stone-500 ml-0.5">Hz</span>
            </div>
          </div>

          {/* 12 Chromatic Pitch Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            {CHROMATIC_NOTES.map((n) => {
              const isRec = suggestion?.defaultDroneNote?.note === n.name;
              const isSel = droneNote === n.name;
              return (
                <button
                  key={n.name}
                  type="button"
                  onClick={() => setDroneNote(n.name)}
                  className={`min-w-[36px] px-2 py-1.5 rounded-lg font-mono text-xs font-bold cursor-pointer border transition-all ${
                    isSel
                      ? "bg-emerald-400 text-[#11100e] border-transparent shadow-xs"
                      : isRec
                        ? "bg-emerald-950/60 text-emerald-300 border-emerald-700/70 hover:border-emerald-400"
                        : "bg-stone-800/90 text-stone-200 border-stone-700 hover:border-[#d4af6a]"
                  }`}
                >
                  {n.name}
                </button>
              );
            })}
          </div>

          {/* Octave, Harmonic Dyad, Timbre & Drone Volume */}
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <div className="flex items-center gap-1">
              <span className="text-stone-400 mr-1">Register:</span>
              {[
                { oct: 2, label: "Oct 2 (Cello)" },
                { oct: 3, label: "Oct 3 (Viola)" },
                { oct: 4, label: "Oct 4 (Violin)" },
              ].map((o) => (
                <button
                  key={o.oct}
                  type="button"
                  onClick={() => setDroneOctave(o.oct)}
                  className={`px-2 py-1 rounded-md cursor-pointer ${
                    droneOctave === o.oct
                      ? "bg-[#d4af6a] text-[#11100e] font-semibold"
                      : "bg-stone-800 text-stone-300"
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setDroneAddFifth((f) => !f)}
              className={`px-2.5 py-1 rounded-md border font-semibold cursor-pointer ${
                droneAddFifth
                  ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                  : "bg-stone-800 border-stone-700 text-stone-300"
              }`}
              title="Add a pure Just-Intonation Perfect 5th above the tonic"
            >
              {droneAddFifth ? "Root + Pure 5th ✓" : "+ Add Pure 5th"}
            </button>

            <div className="flex items-center gap-1">
              <span className="text-stone-400 mr-1">Timbre:</span>
              {(
                [
                  ["cello", "Cello"],
                  ["organ", "Organ"],
                  ["sine", "Pure Sine"],
                ] as [DroneTimbre, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDroneTimbre(id)}
                  className={`px-2 py-1 rounded-md cursor-pointer ${
                    droneTimbre === id
                      ? "bg-stone-200 text-[#11100e] font-semibold"
                      : "bg-stone-800 text-stone-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-stone-400">Drone Vol:</span>
              <input
                type="range"
                min={0.05}
                max={0.6}
                step={0.02}
                value={droneVolume}
                onChange={(e) => setDroneVolume(Number(e.target.value))}
                className="w-20 accent-emerald-400 cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

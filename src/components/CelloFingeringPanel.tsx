"use client";

import {
  Sparkles,
  CheckCheck,
  Brain,
  X,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import {
  CELLO_STYLE_PRESETS,
  DEFAULT_CELLO_WEIGHTS,
  type CelloFingeringWeights,
  type CelloStylePresetId,
} from "@/lib/cello-fingering";

interface CelloFingeringPanelProps {
  isOpen: boolean;
  activePreset: CelloStylePresetId;
  weights: CelloFingeringWeights;
  learnedSamplesCount: number;
  pinnedCount: number;
  ghostCount: number;
  learningFeedback: string | null;
  onSelectPreset: (preset: CelloStylePresetId) => void;
  onChangeWeights: (next: CelloFingeringWeights) => void;
  onAcceptAllGhosts: () => void;
  onLearnNow: () => void;
  onClose: () => void;
}

export function CelloFingeringPanel({
  isOpen,
  activePreset,
  weights,
  learnedSamplesCount,
  pinnedCount,
  ghostCount,
  learningFeedback,
  onSelectPreset,
  onChangeWeights,
  onAcceptAllGhosts,
  onLearnNow,
  onClose,
}: CelloFingeringPanelProps) {
  if (!isOpen) return null;

  return (
    <div className="rounded-2xl bg-[#1a1816] dark:bg-[#141210] text-[#f3efe6] border border-emerald-500/40 dark:border-emerald-400/30 px-4 py-3.5 shadow-lg space-y-3">
      {/* Header Row: Title, Presets, Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
            <Sparkles className="w-4 h-4" />
            Cello Fingering Engine
          </span>
          <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-stone-800 text-stone-300 border border-stone-700">
            C–G–D–A · {pinnedCount} pinned · {ghostCount} ghost
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {ghostCount > 0 && (
            <button
              type="button"
              onClick={onAcceptAllGhosts}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#11100e] text-xs font-bold transition-colors cursor-pointer"
              title="Accept all translucent ghost fingerings into this edition"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Accept All ({ghostCount})
            </button>
          )}
          {pinnedCount > 0 && (
            <button
              type="button"
              onClick={onLearnNow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#d4af6a]/20 hover:bg-[#d4af6a]/30 border border-[#d4af6a]/60 text-[#d4af6a] text-xs font-semibold transition-colors cursor-pointer"
              title="Adapt algorithm weights to match your pinned fingerings"
            >
              <Brain className="w-3.5 h-3.5" />
              Learn My Style
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-white cursor-pointer"
            title="Hide fingering suggestions"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Style Presets Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-800/90">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold mr-1">
            Style:
          </span>
          {(
            Object.entries(CELLO_STYLE_PRESETS) as [
              Exclude<CelloStylePresetId, "learned">,
              (typeof CELLO_STYLE_PRESETS)["orchestral"],
            ][]
          ).map(([id, preset]) => (
            <button
              key={id}
              type="button"
              title={preset.description}
              onClick={() => onSelectPreset(id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer border ${
                activePreset === id
                  ? "bg-emerald-400 text-[#11100e] border-transparent"
                  : "bg-stone-800/90 text-stone-300 border-stone-700 hover:border-emerald-400/60"
              }`}
            >
              {preset.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onSelectPreset("learned")}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer border ${
              activePreset === "learned"
                ? "bg-[#d4af6a] text-[#11100e] border-transparent"
                : "bg-stone-800/90 text-[#d4af6a] border-[#d4af6a]/40 hover:border-[#d4af6a]"
            }`}
            title="Uses your personalized weights learned from your saved fingerings"
          >
            <Brain className="w-3 h-3" />
            My Learned Style
            {learnedSamplesCount > 0 && (
              <span className="font-mono text-[10px] opacity-80">
                ({learnedSamplesCount})
              </span>
            )}
          </button>
        </div>

        <span className="text-[11px] text-stone-400">
          Click any <span className="text-emerald-300 font-semibold">ghost finger</span> to pin it — the path re-solves instantly around your choice.
        </span>
      </div>

      {/* Live Ergonomic Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-stone-800/90 text-[11px]">
        <label className="space-y-1">
          <div className="flex items-center justify-between text-stone-300">
            <span className="inline-flex items-center gap-1">
              <SlidersHorizontal className="w-3 h-3 text-emerald-400" />
              Avoid Open Strings
            </span>
            <span className="font-mono text-[#d4af6a]">
              {Math.round(weights.avoidOpenStrings * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.05}
            max={0.95}
            step={0.05}
            value={weights.avoidOpenStrings}
            onChange={(e) =>
              onChangeWeights({
                ...weights,
                avoidOpenStrings: Number(e.target.value),
              })
            }
            className="w-full accent-emerald-400 cursor-pointer"
          />
        </label>

        <label className="space-y-1">
          <div className="flex items-center justify-between text-stone-300">
            <span>Extension Comfort (1–x2–4)</span>
            <span className="font-mono text-[#d4af6a]">
              {Math.round(weights.extensionComfort * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.05}
            max={0.95}
            step={0.05}
            value={weights.extensionComfort}
            onChange={(e) =>
              onChangeWeights({
                ...weights,
                extensionComfort: Number(e.target.value),
              })
            }
            className="w-full accent-emerald-400 cursor-pointer"
          />
        </label>

        <label className="space-y-1">
          <div className="flex items-center justify-between text-stone-300">
            <span>Warm Lower Strings (sul D/G)</span>
            <span className="font-mono text-[#d4af6a]">
              {Math.round(weights.warmStringBias * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.05}
            max={0.95}
            step={0.05}
            value={weights.warmStringBias}
            onChange={(e) =>
              onChangeWeights({
                ...weights,
                warmStringBias: Number(e.target.value),
              })
            }
            className="w-full accent-emerald-400 cursor-pointer"
          />
        </label>

        <label className="space-y-1">
          <div className="flex items-center justify-between text-stone-300">
            <span>Thumb Threshold (ϙ)</span>
            <span className="font-mono text-[#d4af6a]">
              {weights.thumbThreshold === 12
                ? "Octave (12)"
                : `${weights.thumbThreshold} semi`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="range"
              min={9}
              max={15}
              step={1}
              value={weights.thumbThreshold}
              onChange={(e) =>
                onChangeWeights({
                  ...weights,
                  thumbThreshold: Number(e.target.value),
                })
              }
              className="flex-1 accent-emerald-400 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => onChangeWeights({ ...DEFAULT_CELLO_WEIGHTS })}
              title="Reset sliders to balanced defaults"
              className="p-1 rounded bg-stone-800 hover:bg-stone-700 text-stone-400 hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </label>
      </div>

      {/* Personalization Feedback Toast */}
      {learningFeedback && (
        <div className="px-3 py-1.5 rounded-xl bg-emerald-950/60 border border-emerald-700/60 text-[11px] text-emerald-200 flex items-center gap-2">
          <Brain className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
          <span>{learningFeedback}</span>
        </div>
      )}
    </div>
  );
}

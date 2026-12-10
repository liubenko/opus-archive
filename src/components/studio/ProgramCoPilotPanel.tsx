"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Sparkles,
  Plus,
  Clock,
  Loader2,
  RefreshCw,
  Wand2,
  Check,
  Music,
  X,
} from "lucide-react";
import type {
  CuratorWork,
  ProgramSuggestionResponse,
  SuggestedHalfPackage,
} from "@/lib/program-curator";
import { getEraStyle } from "@/lib/constants";

type FocusMode = "balanced" | "thematic" | "women" | "virtuoso" | "encore";

const FOCUS_TABS: Array<{ id: FocusMode; label: string }> = [
  { id: "balanced", label: "Balanced (3 Options)" },
  { id: "thematic", label: "Historical Circle" },
  { id: "women", label: "Women Composers" },
  { id: "virtuoso", label: "Virtuoso Finale" },
  { id: "encore", label: "Encore" },
];

const DURATION_TARGETS = [
  { minutes: 25, label: "~25m" },
  { minutes: 35, label: "~35m" },
  { minutes: 45, label: "~45m" },
];

const ENSEMBLE_OVERRIDES: Array<{ label: string; slugs: string[] }> = [
  { label: "Auto-detect", slugs: [] },
  { label: "Cello & Piano", slugs: ["cello", "piano"] },
  { label: "Solo Cello", slugs: ["cello"] },
  { label: "Violin & Piano", slugs: ["violin", "piano"] },
  { label: "Solo Piano", slugs: ["piano"] },
  { label: "Piano Trio", slugs: ["piano", "violin", "cello"] },
  { label: "String Quartet", slugs: ["violin", "viola", "cello"] },
];

interface ProgramCoPilotPanelProps {
  half1WorkIds: number[];
  half2WorkIds: number[];
  half1Minutes: number;
  half2Minutes: number;
  performerHint?: string | null;
  targetHalf: 1 | 2;
  onAddSingleWork: (work: CuratorWork, half: 1 | 2) => Promise<void>;
  onAddPackage: (works: CuratorWork[], half: 1 | 2) => Promise<void>;
  onClose?: () => void;
}

export function ProgramCoPilotPanel({
  half1WorkIds,
  half2WorkIds,
  half1Minutes,
  half2Minutes,
  performerHint,
  targetHalf,
  onAddSingleWork,
  onAddPackage,
  onClose,
}: ProgramCoPilotPanelProps) {
  const [focus, setFocus] = useState<FocusMode>("balanced");
  const [targetMinutes, setTargetMinutes] = useState<number>(() =>
    half1Minutes >= 20 && half1Minutes <= 50 ? Math.max(25, half1Minutes) : 35
  );
  const [instrumentOverride, setInstrumentOverride] = useState<string[]>([]);
  const [data, setData] = useState<ProgramSuggestionResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Set<number>>(new Set());

  const half1Key = half1WorkIds.join(",");
  const half2Key = half2WorkIds.join(",");
  const overrideKey = instrumentOverride.join(",");

  const fetchSuggestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/programs/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          half1WorkIds,
          half2WorkIds,
          targetHalf,
          targetMinutes: focus === "encore" ? 8 : targetMinutes,
          performerHint: performerHint ?? undefined,
          focus,
          instrumentOverride:
            instrumentOverride.length > 0 ? instrumentOverride : undefined,
        }),
      });
      if (!res.ok) throw new Error("Could not generate suggestions");
      const json = (await res.json()) as ProgramSuggestionResponse;
      setData(json);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Failed to load program suggestions."
      );
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [half1Key, half2Key, targetHalf, targetMinutes, performerHint, focus, overrideKey]);

  useEffect(() => {
    fetchSuggestions();
  }, [fetchSuggestions]);

  async function handleAddPkg(pkg: SuggestedHalfPackage) {
    setAddingId(pkg.id);
    try {
      const worksToAdd = pkg.items.map((it) => it.work);
      await onAddPackage(worksToAdd, targetHalf);
      setAddedIds((prev) => {
        const next = new Set(prev);
        worksToAdd.forEach((w) => next.add(w.id));
        return next;
      });
    } finally {
      setAddingId(null);
    }
  }

  async function handleAddOne(work: CuratorWork) {
    setAddingId(`work-${work.id}`);
    try {
      await onAddSingleWork(work, targetHalf);
      setAddedIds((prev) => new Set(prev).add(work.id));
    } finally {
      setAddingId(null);
    }
  }

  const currentHalfMins = targetHalf === 2 ? half2Minutes : half1Minutes;

  return (
    <div className="rounded-2xl border border-amber-300/70 dark:border-amber-800/60 bg-gradient-to-br from-[#fcf9f2] via-white to-[#f7f0e2] dark:from-[#1e1a14] dark:via-[#171512] dark:to-[#1f1a12] p-5 space-y-4 print:hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#9a7432] dark:text-[#d4af6a]">
              <Wand2 className="w-3.5 h-3.5" />
              Program Co-Pilot · Half {targetHalf === 1 ? "I" : "II"}
            </span>
            {data?.analysis && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-white dark:bg-[#141210] border border-amber-200 dark:border-amber-800/70 text-stone-700 dark:text-stone-200">
                Stage: {data.analysis.instrumentLabel}
              </span>
            )}
            {data?.analysis && data.analysis.existingEras.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                Pairing with: {data.analysis.existingEras.join(", ")}
              </span>
            )}
          </div>
          <p className="text-xs text-stone-600 dark:text-stone-400">
            Musicology-guided pairings analyzing your stage ensemble, era arc,
            key contrast, historical composer circles, and recital timing
            {currentHalfMins > 0
              ? ` (Half ${targetHalf === 1 ? "I" : "II"} currently ${currentHalfMins}m)`
              : ""}.
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={fetchSuggestions}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#141210] border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
              aria-label="Close Co-Pilot"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Controls: Curatorial Focus + Target Half Length + Stage Override */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-1 border-t border-amber-200/50 dark:border-amber-900/40">
        <div className="flex flex-wrap items-center gap-1.5">
          {FOCUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFocus(tab.id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                focus === tab.id
                  ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                  : "bg-white/90 dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:border-[#d4af6a]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {focus !== "encore" && (
            <div className="inline-flex items-center gap-1 bg-white dark:bg-[#141210] border border-stone-200 dark:border-stone-800 rounded-lg p-0.5">
              <span className="px-2 text-[11px] text-stone-500 dark:text-stone-400">
                Target:
              </span>
              {DURATION_TARGETS.map((dt) => (
                <button
                  key={dt.minutes}
                  type="button"
                  onClick={() => setTargetMinutes(dt.minutes)}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold cursor-pointer ${
                    targetMinutes === dt.minutes
                      ? "bg-amber-100 dark:bg-amber-900/50 text-[#8a6526] dark:text-[#e3c27d]"
                      : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                  }`}
                >
                  {dt.label}
                </button>
              ))}
            </div>
          )}

          <select
            aria-label="Override stage instrumentation"
            value={overrideKey}
            onChange={(e) => {
              const found = ENSEMBLE_OVERRIDES.find(
                (o) => o.slugs.join(",") === e.target.value
              );
              setInstrumentOverride(found ? found.slugs : []);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs text-stone-700 dark:text-stone-200 focus:outline-none focus:border-[#d4af6a]"
          >
            {ENSEMBLE_OVERRIDES.map((opt) => (
              <option key={opt.label} value={opt.slugs.join(",")}>
                Ensemble: {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Body */}
      {loading && !data ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-stone-500 dark:text-stone-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#9a7432] dark:text-[#d4af6a]" />
          Analyzing recital arc, keys, composer circles, and repertoire timing...
        </div>
      ) : error ? (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : !data || data.packages.length === 0 ? (
        <div className="p-6 text-center text-xs text-stone-500 dark:text-stone-400 space-y-2">
          <Music className="w-6 h-6 mx-auto opacity-50" />
          <p>
            No matching suggestions found for this ensemble combination yet. Try
            switching the Ensemble selector above (e.g. Cello &amp; Piano) or
            changing the Curatorial Focus.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Curated Half Packages */}
          <div className="grid grid-cols-1 gap-3">
            {data.packages.map((pkg) => {
              const isEncorePkg = pkg.strategy === "encore";
              const isAddingPkg = addingId === pkg.id;
              return (
                <div
                  key={pkg.id}
                  className="rounded-2xl bg-white dark:bg-[#141210] border border-stone-200/90 dark:border-stone-800 p-4 space-y-3 shadow-xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6]">
                          {pkg.title}
                        </h4>
                        {pkg.highlights.map((h) => (
                          <span
                            key={h}
                            className="px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/50 text-[#8a6526] dark:text-[#e3c27d]"
                          >
                            {h}
                          </span>
                        ))}
                      </div>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {pkg.subtitle}
                      </p>
                    </div>

                    {!isEncorePkg && (
                      <button
                        type="button"
                        disabled={isAddingPkg}
                        onClick={() => handleAddPkg(pkg)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {isAddingPkg ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        Add {pkg.items.length > 1 ? `All (${pkg.items.length})` : "to"} Half{" "}
                        {targetHalf === 1 ? "I" : "II"}
                      </button>
                    )}
                  </div>

                  {/* Pieces inside the package */}
                  <div className="divide-y divide-stone-100 dark:divide-stone-800/80 border-t border-stone-100 dark:border-stone-800/80 pt-2">
                    {pkg.items.map((item) => {
                      const w = item.work;
                      const c = w.composers;
                      const eraStyle = getEraStyle(c?.era ?? "");
                      const isAdded = addedIds.has(w.id);
                      const isAddingOne = addingId === `work-${w.id}`;

                      return (
                        <div
                          key={`${pkg.id}-${w.id}`}
                          className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                                {item.roleLabel}
                              </span>
                              <Link
                                href={`/works/${w.slug || w.id}`}
                                target="_blank"
                                className="font-serif font-semibold text-sm text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a] transition-colors"
                              >
                                {w.title}
                                {w.catalog_display ? `, ${w.catalog_display}` : ""}
                              </Link>
                              <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-stone-500 dark:text-stone-400">
                                <Clock className="w-3 h-3" />~
                                {item.estimatedMinutes}m
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap text-xs text-stone-500 dark:text-stone-400">
                              {c && (
                                <span className="font-medium text-stone-700 dark:text-stone-200">
                                  {c.name}
                                </span>
                              )}
                              {c && (
                                <span
                                  className={`text-[10px] px-1.5 py-0.2 rounded-full border ${eraStyle.bg} ${eraStyle.border} ${eraStyle.text}`}
                                >
                                  {c.era}
                                </span>
                              )}
                              {c?.gender === "female" && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/50">
                                  Woman Composer
                                </span>
                              )}
                              {w.key_signature && <span>· {w.key_signature}</span>}
                            </div>

                            {item.reasons.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                {item.reasons.map((reason) => (
                                  <span
                                    key={reason}
                                    className="text-[10px] px-2 py-0.5 rounded-full bg-[#faf8f4] dark:bg-[#1b1814] border border-stone-200/80 dark:border-stone-800 text-stone-600 dark:text-stone-300"
                                  >
                                    ✦ {reason}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={isAddingOne || isAdded}
                            onClick={() => handleAddOne(w)}
                            className={`inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors shrink-0 cursor-pointer disabled:cursor-default ${
                              isAdded
                                ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300"
                                : "border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                            }`}
                          >
                            {isAddingOne ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isAdded ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                Added
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                Add
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

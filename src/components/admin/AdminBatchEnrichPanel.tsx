"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ListPlus,
  Loader2,
  Play,
  Sparkles,
  Square,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DiscoverMissingWorksModal } from "./DiscoverMissingWorksModal";

type EnrichScope = "essential" | "missing_movements" | "all";

interface LogEntry {
  workId: number;
  title: string;
  composer?: string;
  updatedFields: string[];
  error?: string;
}

interface AdminBatchEnrichPanelProps {
  /** If provided, scopes enrichment to a single composer */
  composerId?: number | null;
  composerName?: string | null;
  /** Optional list of composers for the Admin Panel dropdown */
  composers?: { id: number; name: string; sort_name: string }[];
  /** Compact inline mode for the Composer Detail page */
  compact?: boolean;
  onComplete?: () => void;
}

const BATCH_PAGE_SIZE = 50;

export function AdminBatchEnrichPanel({
  composerId: fixedComposerId = null,
  composerName: fixedComposerName = null,
  composers = [],
  compact = false,
  onComplete,
}: AdminBatchEnrichPanelProps) {
  const router = useRouter();
  const stopRef = useRef(false);

  const [scope, setScope] = useState<EnrichScope>(
    fixedComposerId ? "all" : "essential"
  );
  const [selectedComposerId, setSelectedComposerId] = useState<string>(
    fixedComposerId ? String(fixedComposerId) : ""
  );
  const [onlyMissingMovements, setOnlyMissingMovements] = useState(true);
  const [discoverOpen, setDiscoverOpen] = useState(false);

  const [running, setRunning] = useState(false);
  const [totalTarget, setTotalTarget] = useState(0);
  const [processed, setProcessed] = useState(0);
  const [enrichedCount, setEnrichedCount] = useState(0);
  const [movementsAdded, setMovementsAdded] = useState(0);
  const [skippedCount, setSkippedCount] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  const [currentLabel, setCurrentLabel] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const effectiveComposerId = fixedComposerId
    ? fixedComposerId
    : selectedComposerId
      ? Number(selectedComposerId)
      : null;

  const effectiveComposerName =
    fixedComposerName ||
    composers.find((c) => c.id === effectiveComposerId)?.name ||
    "";

  async function handleStart() {
    if (running) return;
    stopRef.current = false;
    setRunning(true);
    setProcessed(0);
    setEnrichedCount(0);
    setMovementsAdded(0);
    setSkippedCount(0);
    setErrorCount(0);
    setLogs([]);
    setCurrentLabel("Preparing batch queue...");

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setCurrentLabel("Admin session expired — please sign in again.");
        setRunning(false);
        return;
      }
      const token = session.access_token;

      // Count total matching works
      let countQuery = supabase
        .from("works")
        .select("id", { count: "exact", head: true });
      if (effectiveComposerId) {
        countQuery = countQuery.eq("composer_id", effectiveComposerId);
      }
      if (scope === "essential") {
        countQuery = countQuery.eq("is_popular", true);
      }
      const { count } = await countQuery;
      const total = count ?? 0;
      setTotalTarget(total);

      if (total === 0) {
        setCurrentLabel("No matching works found for this filter.");
        setRunning(false);
        return;
      }

      let offset = 0;
      let localProcessed = 0;
      let localEnriched = 0;
      let localMovements = 0;
      let localSkipped = 0;
      let localErrors = 0;

      while (offset < total && !stopRef.current) {
        let pageQuery = supabase
          .from("works")
          .select(
            "id, title, catalog_display, year_composed, key_signature, duration_minutes, instrumentation, description, imslp_url, composers(name)"
          )
          .order("is_popular", { ascending: false })
          .order("id", { ascending: true })
          .range(offset, offset + BATCH_PAGE_SIZE - 1);

        if (effectiveComposerId) {
          pageQuery = pageQuery.eq("composer_id", effectiveComposerId);
        }
        if (scope === "essential") {
          pageQuery = pageQuery.eq("is_popular", true);
        }

        const { data: pageWorks, error: pageErr } = await pageQuery;
        if (pageErr || !pageWorks || pageWorks.length === 0) break;

        // Pre-check which works in this page already have movements with durations
        const ids = pageWorks.map((w) => w.id);
        const { data: existingMovs } = await supabase
          .from("work_movements")
          .select("work_id, duration_seconds")
          .in("work_id", ids);

        const movMap = new Map<number, { count: number; missingDur: boolean }>();
        for (const m of existingMovs ?? []) {
          const cur = movMap.get(m.work_id) ?? { count: 0, missingDur: false };
          cur.count += 1;
          if (!m.duration_seconds) cur.missingDur = true;
          movMap.set(m.work_id, cur);
        }

        for (const w of pageWorks) {
          if (stopRef.current) break;

          const movInfo = movMap.get(w.id);
          const hasCompleteMovs = Boolean(
            movInfo && movInfo.count > 0 && !movInfo.missingDur
          );
          const hasCoreMeta = Boolean(
            w.year_composed &&
              w.key_signature &&
              w.duration_minutes &&
              w.instrumentation &&
              w.description &&
              w.imslp_url
          );

          const shouldSkip =
            (scope === "missing_movements" && hasCompleteMovs) ||
            (onlyMissingMovements && hasCompleteMovs && hasCoreMeta);

          if (shouldSkip) {
            localProcessed++;
            localSkipped++;
            setProcessed(localProcessed);
            setSkippedCount(localSkipped);
            continue;
          }

          const compName =
            (w as unknown as { composers?: { name?: string } | null }).composers
              ?.name ||
            fixedComposerName ||
            "";
          setCurrentLabel(
            `${compName ? `${compName} — ` : ""}${w.title}${
              w.catalog_display ? ` (${w.catalog_display})` : ""
            }`
          );

          try {
            const res = await fetch("/api/admin/enrich-work", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ workId: w.id }),
            });
            const json = (await res.json()) as {
              error?: string;
              updatedFields?: string[];
              insertedMovements?: number;
            };

            if (!res.ok) {
              localErrors++;
              setErrorCount(localErrors);
              setLogs((prev) => [
                {
                  workId: w.id,
                  title: w.title,
                  composer: compName,
                  updatedFields: [],
                  error: json.error || `HTTP ${res.status}`,
                },
                ...prev.slice(0, 39),
              ]);
            } else {
              const fields = json.updatedFields ?? [];
              if (fields.length > 0) {
                localEnriched++;
                localMovements += json.insertedMovements ?? 0;
                setEnrichedCount(localEnriched);
                setMovementsAdded(localMovements);
                setLogs((prev) => [
                  {
                    workId: w.id,
                    title: w.title,
                    composer: compName,
                    updatedFields: fields,
                  },
                  ...prev.slice(0, 39),
                ]);
              } else {
                localSkipped++;
                setSkippedCount(localSkipped);
              }
            }
          } catch {
            localErrors++;
            setErrorCount(localErrors);
          }

          localProcessed++;
          setProcessed(localProcessed);

          // Polite pause so external open-data APIs stay happy
          if (!stopRef.current) {
            await new Promise((r) => setTimeout(r, 250));
          }
        }

        offset += BATCH_PAGE_SIZE;
      }

      setCurrentLabel(
        stopRef.current
          ? `Paused at ${localProcessed} / ${total} (${localEnriched} enriched, ${localMovements} movements added).`
          : `Completed ${localProcessed} works (${localEnriched} enriched, ${localMovements} movements added).`
      );
      if (localEnriched > 0) {
        router.refresh();
        onComplete?.();
      }
    } finally {
      setRunning(false);
    }
  }

  function handleStop() {
    stopRef.current = true;
    setCurrentLabel("Stopping after current work...");
  }

  const pct =
    totalTarget > 0 ? Math.min(100, Math.round((processed / totalTarget) * 100)) : 0;

  if (compact) {
    return (
      <div className="space-y-2">
        {!running ? (
          <button
            type="button"
            onClick={handleStart}
            title="Auto-enrich metadata, movements, and individual lengths for all works by this composer"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-900/50 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Enrich All Works</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleStop}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 cursor-pointer"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>
              Stop ({processed}/{totalTarget})
            </span>
          </button>
        )}

        {(running || currentLabel) && (
          <div className="p-3 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 space-y-2 max-w-md">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-stone-700 dark:text-stone-300 truncate flex items-center gap-1.5">
                {running ? (
                  <Loader2 className="w-3 h-3 animate-spin text-[#9a7432] dark:text-[#d4af6a] shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                )}
                <span className="truncate">{currentLabel}</span>
              </span>
              <span className="font-mono text-stone-400 shrink-0">{pct}%</span>
            </div>
            {totalTarget > 0 && (
              <div className="h-1.5 rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
                <div
                  className="h-full bg-[#9a7432] dark:bg-[#d4af6a] transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}
            <div className="flex flex-wrap gap-3 text-[10px] font-mono text-stone-500 dark:text-stone-400">
              <span>Enriched: {enrichedCount}</span>
              <span>Movements: +{movementsAdded}</span>
              <span>Skipped: {skippedCount}</span>
              {errorCount > 0 && (
                <span className="text-red-500">Errors: {errorCount}</span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-lg font-semibold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
            Batch Catalog Enrichment (Metadata, Movements &amp; Lengths)
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            Enriches works one-by-one using Apple Music / iTunes Classical, IMSLP,
            Wikipedia &amp; MusicBrainz. Already-complete works are skipped
            automatically so you can pause and resume anytime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!fixedComposerId && (
            <button
              type="button"
              disabled={running || !effectiveComposerId}
              onClick={() => setDiscoverOpen(true)}
              title={
                effectiveComposerId
                  ? `Find missing works for ${effectiveComposerName} and choose which to add`
                  : "Select a composer below to discover missing works"
              }
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-semibold text-stone-800 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <ListPlus className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
              Find Missing Works
            </button>
          )}

          {!running ? (
            <button
              type="button"
              onClick={handleStart}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Enrich Catalog
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop Batch
            </button>
          )}
        </div>
      </div>

      {/* Scope controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="inline-flex rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] p-0.5 text-xs">
          {(
            [
              { id: "essential", label: "Essential Works" },
              { id: "missing_movements", label: "Missing Movements" },
              { id: "all", label: "Whole Catalog" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={running}
              onClick={() => setScope(opt.id)}
              className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer disabled:opacity-60 ${
                scope === opt.id
                  ? "bg-white dark:bg-[#23201c] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                  : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {composers.length > 0 && !fixedComposerId && (
          <select
            value={selectedComposerId}
            disabled={running}
            onChange={(e) => setSelectedComposerId(e.target.value)}
            className="px-3 py-1.5 text-xs bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 rounded-xl text-stone-800 dark:text-stone-200 disabled:opacity-60"
          >
            <option value="">All Composers</option>
            {composers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.sort_name}
              </option>
            ))}
          </select>
        )}

        <label className="inline-flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-400 cursor-pointer ml-auto">
          <input
            type="checkbox"
            disabled={running}
            checked={onlyMissingMovements}
            onChange={(e) => setOnlyMissingMovements(e.target.checked)}
          />
          Skip already-complete works
        </label>
      </div>

      {/* Live progress */}
      {(running || currentLabel) && (
        <div className="p-4 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800/80 space-y-3">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-stone-800 dark:text-stone-200 font-medium truncate flex items-center gap-2">
              {running ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9a7432] dark:text-[#d4af6a] shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
              <span className="truncate">{currentLabel}</span>
            </span>
            <span className="font-mono text-stone-500 shrink-0">
              {processed.toLocaleString()} / {totalTarget.toLocaleString()} ({pct}
              %)
            </span>
          </div>

          <div className="h-2 rounded-full bg-stone-200 dark:bg-stone-800 overflow-hidden">
            <div
              className="h-full bg-[#9a7432] dark:bg-[#d4af6a] transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs font-mono text-stone-600 dark:text-stone-400">
            <span>
              Enriched: <strong className="text-emerald-700 dark:text-emerald-400">{enrichedCount}</strong>
            </span>
            <span>
              Movements Added: <strong className="text-[#9a7432] dark:text-[#d4af6a]">+{movementsAdded}</strong>
            </span>
            <span>Skipped: {skippedCount}</span>
            {errorCount > 0 && (
              <span className="text-red-600 dark:text-red-400">
                Errors: {errorCount}
              </span>
            )}
          </div>

          {logs.length > 0 && (
            <div className="max-h-44 overflow-y-auto divide-y divide-stone-200/60 dark:divide-stone-800/70 pt-1 text-xs">
              {logs.map((l, i) => (
                <div
                  key={`${l.workId}-${i}`}
                  className="py-1.5 flex items-center justify-between gap-2"
                >
                  <span className="truncate text-stone-800 dark:text-stone-200">
                    {l.error ? "✗ " : "✓ "}
                    {l.composer ? `${l.composer} — ` : ""}
                    <strong>{l.title}</strong>
                  </span>
                  <span
                    className={`text-[11px] shrink-0 ${
                      l.error
                        ? "text-red-600 dark:text-red-400"
                        : "text-emerald-700 dark:text-emerald-400"
                    }`}
                  >
                    {l.error ? l.error : l.updatedFields.join(", ")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {effectiveComposerId && (
        <DiscoverMissingWorksModal
          open={discoverOpen}
          composerId={effectiveComposerId}
          composerName={effectiveComposerName}
          onClose={() => setDiscoverOpen(false)}
          onAdded={(count) => {
            setCurrentLabel(
              `Added ${count} missing work${count === 1 ? "" : "s"} for ${effectiveComposerName} directly to the catalog.`
            );
            onComplete?.();
          }}
        />
      )}
    </div>
  );
}

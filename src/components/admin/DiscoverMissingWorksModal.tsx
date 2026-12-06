"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  FileMusic,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";

export interface MissingWorkCandidate {
  title: string;
  genre: string;
  catalog_system?: string | null;
  catalog_number?: string | null;
  key_signature?: string | null;
  is_popular?: boolean;
  imslp_url?: string | null;
}

interface DiscoverMissingWorksModalProps {
  open: boolean;
  composerId: number;
  composerName: string;
  onClose: () => void;
  onAdded?: (count: number) => void;
}

export function DiscoverMissingWorksModal({
  open,
  composerId,
  composerName,
  onClose,
  onAdded,
}: DiscoverMissingWorksModalProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [enrichingProgress, setEnrichingProgress] = useState<string | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<MissingWorkCandidate[]>([]);
  const [existingCount, setExistingCount] = useState(0);
  const [skippedCount, setSkippedCount] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [filterText, setFilterText] = useState("");
  const [autoEnrichAfter, setAutoEnrichAfter] = useState(true);

  useEffect(() => {
    if (!open || !composerId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setCandidates([]);
    setSelected(new Set());
    setFilterText("");
    setEnrichingProgress(null);

    (async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          if (!cancelled) setError("Admin session expired.");
          return;
        }
        const res = await fetch("/api/admin/import-composer-works", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            composerId,
            mode: "preview",
            limit: 100,
          }),
        });
        const json = (await res.json()) as {
          error?: string;
          candidates?: MissingWorkCandidate[];
          existingCount?: number;
          skippedExistingWorks?: number;
        };
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error || "Failed to discover missing works.");
          return;
        }
        const list = json.candidates ?? [];
        setCandidates(list);
        setExistingCount(json.existingCount ?? 0);
        setSkippedCount(json.skippedExistingWorks ?? 0);
        // Pre-select all discovered missing works so adding all is 1 click
        setSelected(new Set(list.map((_, idx) => idx)));
      } catch {
        if (!cancelled) setError("Network error while scanning open catalogs.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, composerId]);

  const filteredIndices = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return candidates
      .map((c, idx) => ({ c, idx }))
      .filter(({ c }) => {
        if (!q) return true;
        const hay = `${c.title} ${c.genre} ${c.catalog_system || ""} ${c.catalog_number || ""} ${c.key_signature || ""}`.toLowerCase();
        return hay.includes(q);
      });
  }, [candidates, filterText]);

  if (!open) return null;

  function toggleOne(idx: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  function selectAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const { idx } of filteredIndices) next.add(idx);
      return next;
    });
  }

  function selectNone() {
    setSelected(new Set());
  }

  function selectWithImslp() {
    setSelected(
      new Set(
        candidates
          .map((c, idx) => (c.imslp_url ? idx : -1))
          .filter((idx) => idx >= 0)
      )
    );
  }

  async function handleCommit() {
    const chosen = candidates.filter((_, idx) => selected.has(idx));
    if (chosen.length === 0) return;
    setSaving(true);
    setError(null);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setError("Admin session expired.");
        return;
      }
      const token = session.access_token;

      const res = await fetch("/api/admin/import-composer-works", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          composerId,
          mode: "commit",
          works: chosen,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        importedWorks?: number;
        insertedIds?: number[];
      };

      if (!res.ok) {
        setError(json.error || "Failed to add selected works.");
        return;
      }

      const insertedIds = json.insertedIds ?? [];
      const count = json.importedWorks ?? insertedIds.length;

      // Optionally auto-enrich newly added works (movements + durations + metadata)
      if (autoEnrichAfter && insertedIds.length > 0) {
        const cap = Math.min(insertedIds.length, 30);
        for (let i = 0; i < cap; i++) {
          setEnrichingProgress(
            `Enriching newly added work ${i + 1} / ${cap}...`
          );
          try {
            await fetch("/api/admin/enrich-work", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ workId: insertedIds[i] }),
            });
          } catch {
            // non-fatal
          }
        }
      }

      router.refresh();
      onAdded?.(count);
      onClose();
    } catch {
      setError("Network error while adding works.");
    } finally {
      setSaving(false);
      setEnrichingProgress(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => !saving && onClose()}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-stone-200 dark:border-stone-800 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              Missing Works for {composerName}
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              {loading
                ? "Scanning OpenOpus, IMSLP & MusicBrainz and deduplicating against your catalog..."
                : `${candidates.length} missing works found · ${existingCount} already in catalog (${skippedCount} duplicates skipped)`}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter & Selection Toolbar */}
        {!loading && candidates.length > 0 && (
          <div className="px-5 py-3 border-b border-stone-100 dark:border-stone-800/80 bg-[#faf8f4] dark:bg-[#141210] flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter by title, opus, or genre..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100"
              />
            </div>
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={selectAllVisible}
                className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] cursor-pointer"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={selectWithImslp}
                className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] cursor-pointer"
              >
                With IMSLP
              </button>
              <button
                type="button"
                onClick={selectNone}
                className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] font-medium text-stone-500 dark:text-stone-400 hover:border-stone-400 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-stone-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#9a7432] dark:text-[#d4af6a]" />
              <span>Fetching catalog works from OpenOpus, IMSLP &amp; MusicBrainz...</span>
            </div>
          ) : error ? (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          ) : candidates.length === 0 ? (
            <div className="py-10 text-center text-sm text-stone-500 dark:text-stone-400">
              No additional missing works found for {composerName}. Your catalog
              already covers all discovered works!
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {filteredIndices.map(({ c, idx }) => {
                const isChecked = selected.has(idx);
                const cat =
                  c.catalog_system && c.catalog_number
                    ? `${c.catalog_system} ${c.catalog_number}`
                    : null;
                return (
                  <label
                    key={`${c.title}-${idx}`}
                    className="py-2.5 px-2 flex items-start gap-3 hover:bg-[#faf8f4] dark:hover:bg-[#221f1b] rounded-lg cursor-pointer transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleOne(idx)}
                      className="mt-0.5 rounded border-stone-300 dark:border-stone-600"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {cat && (
                          <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                            {cat}
                          </span>
                        )}
                        <span className="text-sm font-medium text-stone-900 dark:text-stone-100">
                          {c.title}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                        <span>{c.genre}</span>
                        {c.key_signature && <span>· {c.key_signature}</span>}
                        {c.imslp_url && (
                          <span className="inline-flex items-center gap-0.5 text-[#9a7432] dark:text-[#d4af6a]">
                            <FileMusic className="w-3 h-3" />
                            IMSLP
                          </span>
                        )}
                        {c.is_popular && (
                          <span className="text-amber-700 dark:text-amber-300 font-medium">
                            ★ Essential
                          </span>
                        )}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-stone-400 cursor-pointer">
            <input
              type="checkbox"
              disabled={saving}
              checked={autoEnrichAfter}
              onChange={(e) => setAutoEnrichAfter(e.target.checked)}
            />
            <span>
              {enrichingProgress ||
                "Auto-enrich movements & durations right after adding"}
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || loading || selected.size === 0}
              onClick={handleCommit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              {saving
                ? enrichingProgress
                  ? "Enriching..."
                  : "Adding..."
                : `Add Selected (${selected.size}) to Catalog`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

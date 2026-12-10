"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  GitMerge,
  Loader2,
  RefreshCw,
  Check,
  X,
  ExternalLink,
  Sparkles,
  AlertTriangle,
  FileMusic,
  Clock,
  BookOpen,
  Trash2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { DuplicateGroup } from "@/lib/work-dedup";

interface ScanResponse {
  scannedWorks: number;
  highConfidenceCount: number;
  borderlineCount: number;
  highConfidence: DuplicateGroup[];
  borderline: DuplicateGroup[];
}

interface NoteAuditResponse {
  totalWithNotes: number;
  duplicateGroups: Array<{
    key: string;
    composerId: number;
    composerName: string;
    description: string;
    works: Array<{
      id: number;
      slug: string | null;
      title: string;
      catalog_display: string | null;
    }>;
  }>;
  bioLeaks: Array<{
    id: number;
    slug: string | null;
    composer_name: string;
    title: string;
    catalog_display: string | null;
    description: string;
  }>;
  truncated: Array<{
    id: number;
    slug: string | null;
    composer_name: string;
    title: string;
    catalog_display: string | null;
    description: string;
    suggestedTrim: string;
  }>;
}

export function AdminDedupTab() {
  const [section, setSection] = useState<"duplicates" | "notes">("duplicates");
  const [scan, setScan] = useState<ScanResponse | null>(null);
  const [noteAudit, setNoteAudit] = useState<NoteAuditResponse | null>(null);
  const [notesLoading, setNotesLoading] = useState(false);
  const [noteActionBusy, setNoteActionBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tierView, setTierView] = useState<"high" | "borderline">("high");
  const [mergingKey, setMergingKey] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [customTitles, setCustomTitles] = useState<Record<string, string>>({});
  const [customWinners, setCustomWinners] = useState<Record<string, number>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runScan = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) {
        setErrorMsg("Missing admin session.");
        return;
      }
      const res = await fetch("/api/admin/dedup-works", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as ScanResponse & { error?: string };
      if (!res.ok) {
        setErrorMsg(json.error || "Failed to scan catalog.");
        return;
      }
      setScan(json);
      if (json.highConfidence.length === 0 && json.borderline.length > 0) {
        setTierView("borderline");
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Scan failed.");
    } finally {
      setLoading(false);
    }
  }, []);

  const runNoteAudit = useCallback(async () => {
    setNotesLoading(true);
    setErrorMsg(null);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) return;
      const res = await fetch("/api/admin/audit-notes", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as NoteAuditResponse & { error?: string };
      if (!res.ok) {
        setErrorMsg(json.error || "Failed to audit program notes.");
        return;
      }
      setNoteAudit(json);
    } finally {
      setNotesLoading(false);
    }
  }, []);

  useEffect(() => {
    runScan();
    runNoteAudit();
  }, [runScan, runNoteAudit]);

  async function handleNoteAction(
    key: string,
    action: "clear" | "trim",
    workIds: number[],
    label: string
  ) {
    setNoteActionBusy(key);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) return;
      const res = await fetch("/api/admin/audit-notes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action, workIds }),
      });
      const json = (await res.json()) as { updated?: number; error?: string };
      if (!res.ok) {
        setErrorMsg(json.error || "Action failed.");
        return;
      }
      setStatusMsg(`${label} (${json.updated ?? workIds.length} work(s) updated).`);
      await runNoteAudit();
    } finally {
      setNoteActionBusy(null);
    }
  }

  async function handleMergeGroup(group: DuplicateGroup) {
    setMergingKey(group.groupKey);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) return;

      const winnerId = customWinners[group.groupKey] ?? group.winnerId;
      const loserIds = group.works
        .map((w) => w.id)
        .filter((id) => id !== winnerId);
      const preferredTitle =
        (customTitles[group.groupKey] ?? group.preferredTitle).trim() ||
        group.preferredTitle;

      const res = await fetch("/api/admin/dedup-works", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          merges: [{ winnerId, loserIds, preferredTitle }],
        }),
      });
      const json = (await res.json()) as {
        mergedPairs?: number;
        errors?: Array<{ error: string }>;
        error?: string;
      };
      if (!res.ok || (json.errors && json.errors.length > 0)) {
        setErrorMsg(
          json.error || json.errors?.[0]?.error || "Merge failed."
        );
        return;
      }

      setStatusMsg(
        `Merged ${loserIds.length} duplicate(s) into "${preferredTitle}" (#${winnerId}).`
      );
      setScan((prev) =>
        prev
          ? {
              ...prev,
              highConfidence: prev.highConfidence.filter(
                (g) => g.groupKey !== group.groupKey
              ),
              borderline: prev.borderline.filter(
                (g) => g.groupKey !== group.groupKey
              ),
              highConfidenceCount:
                group.tier === "high"
                  ? Math.max(0, prev.highConfidenceCount - 1)
                  : prev.highConfidenceCount,
              borderlineCount:
                group.tier === "borderline"
                  ? Math.max(0, prev.borderlineCount - 1)
                  : prev.borderlineCount,
            }
          : prev
      );
    } finally {
      setMergingKey(null);
    }
  }

  async function handleBatchMergeHigh() {
    if (!scan || scan.highConfidence.length === 0) return;
    setBatchBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) return;

      const targets = scan.highConfidence.filter(
        (g) => !dismissed.has(g.groupKey)
      );
      const merges = targets.map((g) => {
        const winnerId = customWinners[g.groupKey] ?? g.winnerId;
        return {
          winnerId,
          loserIds: g.works.map((w) => w.id).filter((id) => id !== winnerId),
          preferredTitle:
            (customTitles[g.groupKey] ?? g.preferredTitle).trim() ||
            g.preferredTitle,
        };
      });

      const res = await fetch("/api/admin/dedup-works", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ merges }),
      });
      const json = (await res.json()) as {
        mergedPairs?: number;
        errors?: Array<{ error: string }>;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(json.error || "Batch merge failed.");
        return;
      }
      setStatusMsg(
        `Batch merged ${json.mergedPairs ?? 0} high-confidence duplicate work rows safely.`
      );
      await runScan();
    } finally {
      setBatchBusy(false);
    }
  }

  const visibleGroups = (
    tierView === "high" ? scan?.highConfidence ?? [] : scan?.borderline ?? []
  ).filter((g) => !dismissed.has(g.groupKey));

  const noteIssueCount =
    (noteAudit?.duplicateGroups.length ?? 0) +
    (noteAudit?.bioLeaks.length ?? 0) +
    (noteAudit?.truncated.length ?? 0);

  return (
    <div className="space-y-5">
      {/* Sub-mode Toggle: Work Duplicates vs Program Notes Audit */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSection("duplicates")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
            section === "duplicates"
              ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
              : "bg-white dark:bg-[#191714] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300"
          }`}
        >
          <GitMerge className="w-3.5 h-3.5" />
          Work Duplicates
          {scan ? ` (${scan.highConfidenceCount + scan.borderlineCount})` : ""}
        </button>
        <button
          type="button"
          onClick={() => setSection("notes")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
            section === "notes"
              ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
              : "bg-white dark:bg-[#191714] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300"
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          Program Notes Audit
          {noteAudit ? ` (${noteIssueCount})` : ""}
        </button>
      </div>

      {/* Status & Error Banners */}
      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {section === "notes" ? (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-[#9a7432] dark:text-[#d4af6a]" />
                Program Notes Audit
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Flags duplicated descriptions across works, composer bios
                leaked into work notes, and mid-word truncated notes (
                {noteAudit
                  ? `${noteAudit.totalWithNotes.toLocaleString()} works with notes`
                  : "scanning..."}
                ).
              </p>
            </div>
            <button
              type="button"
              disabled={notesLoading}
              onClick={runNoteAudit}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] cursor-pointer shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${notesLoading ? "animate-spin" : ""}`}
              />
              Re-audit Notes
            </button>
          </div>

          {notesLoading && !noteAudit ? (
            <div className="py-12 text-center text-xs text-stone-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#9a7432]" />
              Auditing program notes...
            </div>
          ) : noteAudit && noteIssueCount === 0 ? (
            <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-10 text-center space-y-2">
              <Check className="w-7 h-7 text-emerald-600 mx-auto" />
              <p className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6]">
                All program notes look clean!
              </p>
            </div>
          ) : (
            noteAudit && (
              <div className="space-y-5">
                {/* Bio / Overview Leaks */}
                {noteAudit.bioLeaks.length > 0 && (
                  <div className="bg-white dark:bg-[#191714] rounded-2xl border border-red-200/80 dark:border-red-900/60 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6]">
                        Composer Bio / Overview Leaks ({noteAudit.bioLeaks.length})
                      </h3>
                      <button
                        type="button"
                        disabled={noteActionBusy === "clear-bios"}
                        onClick={() =>
                          handleNoteAction(
                            "clear-bios",
                            "clear",
                            noteAudit.bioLeaks.map((b) => b.id),
                            "Cleared leaked bio notes"
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear All ({noteAudit.bioLeaks.length})
                      </button>
                    </div>
                    <div className="divide-y divide-stone-100 dark:divide-stone-800 text-xs">
                      {noteAudit.bioLeaks.map((b) => (
                        <div key={b.id} className="py-2 flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold text-stone-900 dark:text-stone-100">
                              {b.composer_name} — {b.title}
                            </p>
                            <p className="text-stone-500 dark:text-stone-400 line-clamp-2">
                              {b.description}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleNoteAction(
                                `bio-${b.id}`,
                                "clear",
                                [b.id],
                                `Cleared bio note on "${b.title}"`
                              )
                            }
                            className="px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 shrink-0 cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Truncated Notes */}
                {noteAudit.truncated.length > 0 && (
                  <div className="bg-white dark:bg-[#191714] rounded-2xl border border-amber-200/80 dark:border-amber-900/60 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6]">
                        Truncated Descriptions ({noteAudit.truncated.length})
                      </h3>
                      <button
                        type="button"
                        disabled={noteActionBusy === "trim-all"}
                        onClick={() =>
                          handleNoteAction(
                            "trim-all",
                            "trim",
                            noteAudit.truncated.map((t) => t.id),
                            "Trimmed truncated descriptions"
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Auto-Trim All
                      </button>
                    </div>
                    <div className="divide-y divide-stone-100 dark:divide-stone-800 text-xs">
                      {noteAudit.truncated.map((t) => (
                        <div key={t.id} className="py-2.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-stone-900 dark:text-stone-100">
                              {t.composer_name} — {t.title}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleNoteAction(
                                  `trim-${t.id}`,
                                  "trim",
                                  [t.id],
                                  `Trimmed note on "${t.title}"`
                                )
                              }
                              className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer"
                            >
                              Trim cleanly
                            </button>
                          </div>
                          <p className="text-stone-500 dark:text-stone-400">
                            {t.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Duplicate Description Groups */}
                {noteAudit.duplicateGroups.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6]">
                      Duplicated Notes Across Works (
                      {noteAudit.duplicateGroups.length} groups)
                    </h3>
                    {noteAudit.duplicateGroups.map((grp) => (
                      <div
                        key={grp.key}
                        className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-4 space-y-2.5 text-xs"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span className="font-serif font-bold text-sm text-stone-900 dark:text-[#f3efe6]">
                            {grp.composerName}{" "}
                            <span className="font-mono text-xs font-normal text-stone-400">
                              ({grp.works.length} works share this note)
                            </span>
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={noteActionBusy === `keep1-${grp.key}`}
                              onClick={() =>
                                handleNoteAction(
                                  `keep1-${grp.key}`,
                                  "clear",
                                  grp.works.slice(1).map((w) => w.id),
                                  `Kept note on "${grp.works[0].title}" and cleared duplicates`
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] cursor-pointer"
                            >
                              Keep on 1st, Clear Others
                            </button>
                            <button
                              type="button"
                              disabled={noteActionBusy === `clr-${grp.key}`}
                              onClick={() =>
                                handleNoteAction(
                                  `clr-${grp.key}`,
                                  "clear",
                                  grp.works.map((w) => w.id),
                                  `Cleared duplicate note on ${grp.works.length} works`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Clear All ({grp.works.length})
                            </button>
                          </div>
                        </div>

                        <p className="p-2.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800 text-stone-600 dark:text-stone-300 leading-relaxed">
                          {grp.description}
                        </p>

                        <div className="flex flex-wrap gap-1.5">
                          {grp.works.map((w) => (
                            <Link
                              key={w.id}
                              href={`/works/${w.slug || w.id}`}
                              target="_blank"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
                            >
                              {w.title}
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </Link>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      ) : (
        <>
          {/* Header Bar */}
          <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
                <GitMerge className="w-5 h-5 text-[#9a7432] dark:text-[#d4af6a]" />
                Catalog Duplicate Cleaner
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Safely merges duplicate works while preserving IMSLP links,
                durations, movements, recordings, orchestral excerpts, and user
                repertoire/program references. Protects multi-piece opus sets (No. 1
                vs No. 2) and arrangements.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {scan && scan.highConfidence.length > 0 && (
                <button
                  type="button"
                  disabled={batchBusy || loading}
                  onClick={handleBatchMergeHigh}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
                >
                  {batchBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  Merge All High-Confidence ({scan.highConfidence.length})
                </button>
              )}
              <button
                type="button"
                disabled={loading}
                onClick={runScan}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                Rescan Catalog
              </button>
            </div>
          </div>

      {/* Tier Switcher */}
      {scan && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTierView("high")}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                tierView === "high"
                  ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                  : "bg-white dark:bg-[#191714] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300"
              }`}
            >
              High-Confidence ({scan.highConfidenceCount})
            </button>
            <button
              type="button"
              onClick={() => setTierView("borderline")}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                tierView === "borderline"
                  ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                  : "bg-white dark:bg-[#191714] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300"
              }`}
            >
              Borderline Review ({scan.borderlineCount})
            </button>
          </div>
          <span className="text-xs text-stone-500 dark:text-stone-400">
            Scanned <strong>{scan.scannedWorks.toLocaleString()}</strong> works
          </span>
        </div>
      )}

      {/* Results List */}
      {loading && !scan ? (
        <div className="py-16 text-center text-xs text-stone-500 dark:text-stone-400 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#9a7432] dark:text-[#d4af6a]" />
          Scanning catalog for duplicate works...
        </div>
      ) : visibleGroups.length === 0 ? (
        <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-10 text-center space-y-2">
          <Check className="w-7 h-7 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <p className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6]">
            {tierView === "high"
              ? "Zero high-confidence duplicates remaining!"
              : "No borderline duplicate groups left to review."}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {tierView === "high" && (scan?.borderlineCount ?? 0) > 0
              ? "Switch to Borderline Review to inspect edge-case matches manually."
              : "Your catalog is clean."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleGroups.map((group) => {
            const activeWinner = customWinners[group.groupKey] ?? group.winnerId;
            const activeTitle =
              customTitles[group.groupKey] ?? group.preferredTitle;
            const isMerging = mergingKey === group.groupKey;

            return (
              <div
                key={group.groupKey}
                className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-serif font-bold text-sm text-stone-900 dark:text-[#f3efe6]">
                      {group.composerName}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                        group.tier === "high"
                          ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800"
                          : "bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800"
                      }`}
                    >
                      {group.confidence}% match
                    </span>
                    <span className="text-xs text-stone-500 dark:text-stone-400">
                      {group.reason}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setDismissed((prev) => new Set(prev).add(group.groupKey))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Skip
                    </button>
                    <button
                      type="button"
                      disabled={isMerging}
                      onClick={() => handleMergeGroup(group)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
                    >
                      {isMerging ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <GitMerge className="w-3.5 h-3.5" />
                      )}
                      Merge ({group.works.length} → 1)
                    </button>
                  </div>
                </div>

                {/* Editable final title */}
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-stone-500 dark:text-stone-400 shrink-0 font-medium">
                    Merged Title:
                  </span>
                  <input
                    type="text"
                    value={activeTitle}
                    onChange={(e) =>
                      setCustomTitles((prev) => ({
                        ...prev,
                        [group.groupKey]: e.target.value,
                      }))
                    }
                    className="flex-1 px-2.5 py-1 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100 text-xs font-serif font-semibold"
                  />
                </div>

                {/* Candidate rows */}
                <div className="divide-y divide-stone-100 dark:divide-stone-800/80 border border-stone-100 dark:border-stone-800 rounded-xl overflow-hidden">
                  {group.works.map((w) => {
                    const isWinner = w.id === activeWinner;
                    return (
                      <div
                        key={w.id}
                        className={`px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                          isWinner
                            ? "bg-emerald-50/40 dark:bg-emerald-950/15"
                            : "bg-[#faf8f4]/50 dark:bg-[#141210]/60"
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              setCustomWinners((prev) => ({
                                ...prev,
                                [group.groupKey]: w.id,
                              }))
                            }
                            className={`mt-0.5 px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase shrink-0 cursor-pointer ${
                              isWinner
                                ? "bg-emerald-600 text-white"
                                : "bg-stone-200 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-300 dark:hover:bg-stone-700"
                            }`}
                            title="Click to make this row the primary surviving ID"
                          >
                            {isWinner ? "KEEP" : "MERGE"}
                          </button>

                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-[10px] text-stone-400">
                                #{w.id}
                              </span>
                              {w.catalog_display && (
                                <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200">
                                  {w.catalog_display}
                                </span>
                              )}
                              <span className="font-medium text-stone-900 dark:text-stone-100">
                                {w.title}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                              <span>{w.form || w.genre}</span>
                              {w.key_signature && <span>· {w.key_signature}</span>}
                              {w.year_composed && <span>· {w.year_composed}</span>}
                              {w.duration_minutes && (
                                <span className="inline-flex items-center gap-0.5">
                                  · <Clock className="w-3 h-3" />
                                  {w.duration_minutes}m
                                </span>
                              )}
                              {w.imslp_url && (
                                <span className="inline-flex items-center gap-0.5 text-[#9a7432] dark:text-[#d4af6a]">
                                  · <FileMusic className="w-3 h-3" /> IMSLP
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <Link
                          href={`/works/${w.slug || w.id}`}
                          target="_blank"
                          className="inline-flex items-center gap-1 text-[11px] text-stone-500 hover:text-[#9a7432] dark:hover:text-[#d4af6a] shrink-0"
                        >
                          Open
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
}

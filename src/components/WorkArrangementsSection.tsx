"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  GitBranch,
  Plus,
  Clock,
  ArrowUpRight,
  X,
  Loader2,
  Search,
  Link2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  ARRANGEMENT_TYPE_OPTIONS,
  formatArrangementType,
} from "@/lib/natural-query";

export interface LinkedArrangementItem {
  id: number;
  slug: string | null;
  title: string;
  arrangement_type: string | null;
  arranger_name: string | null;
  instrumentation: string | null;
  key_signature: string | null;
  duration_minutes: number | null;
  arrangement_notes: string | null;
  arranger_composer: { name: string; slug: string } | null;
  arranger_performer: { name: string; slug: string } | null;
}

interface WorkArrangementsSectionProps {
  originalWorkId: number;
  originalWorkTitle: string;
  originalInstrumentation: string | null;
  originalKey: string | null;
  originalDuration: number | null;
  arrangements: LinkedArrangementItem[];
}

export function WorkArrangementsSection({
  originalWorkId,
  originalWorkTitle,
  originalInstrumentation,
  originalKey,
  originalDuration,
  arrangements,
}: WorkArrangementsSectionProps) {
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"create" | "link">("create");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Create form fields
  const [title, setTitle] = useState(`${originalWorkTitle} (arr. )`);
  const [arrangementType, setArrangementType] = useState("transcription");
  const [arrangerName, setArrangerName] = useState("");
  const [instrumentation, setInstrumentation] = useState(
    originalInstrumentation ?? ""
  );
  const [keySignature, setKeySignature] = useState(originalKey ?? "");
  const [durationMinutes, setDurationMinutes] = useState(
    originalDuration ? String(originalDuration) : ""
  );
  const [arrangementNotes, setArrangementNotes] = useState("");

  // Link existing work fields
  const [linkQuery, setLinkQuery] = useState("");
  const [linkHits, setLinkHits] = useState<
    Array<{ id: number; title: string; catalog_display: string | null; composer_name: string }>
  >([]);
  const [selectedExistingId, setSelectedExistingId] = useState<number | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user?.app_metadata?.role === "admin") {
        setIsAdmin(true);
      }
    });
  }, []);

  useEffect(() => {
    if (!open || mode !== "link") return;
    const q = linkQuery.trim();
    if (!q) {
      setLinkHits([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc("search_catalog", {
        query_text: q,
        max_results: 10,
      });
      if (!cancelled) {
        const works = (data ?? [])
          .filter((r) => r.result_type === "work" && r.id !== originalWorkId)
          .map((r) => ({
            id: r.id,
            title: r.title,
            catalog_display: r.catalog_display,
            composer_name: r.composer_name ?? "",
          }));
        setLinkHits(works);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, mode, linkQuery, originalWorkId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setErr("Please sign in to add or link arrangements.");
        return;
      }

      const res = await fetch("/api/v1/works/arrangements", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode,
          originalWorkId,
          existingWorkId: selectedExistingId,
          title,
          arrangementType,
          arrangerName,
          instrumentation,
          keySignature,
          durationMinutes: durationMinutes ? Number(durationMinutes) : null,
          arrangementNotes,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErr(json.error || "Failed to save arrangement.");
        return;
      }
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  // Hide completely for non-admins if there are no arrangements yet
  if (arrangements.length === 0 && !isAdmin) {
    return null;
  }

  return (
    <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 sm:p-8 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <GitBranch className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
          <h2 className="font-serif text-lg sm:text-xl font-bold text-stone-900 dark:text-[#f3efe6]">
            Arrangements, Transcriptions &amp; Editions
            {arrangements.length > 0 && (
              <span className="ml-2 text-xs font-mono font-normal text-stone-400">
                ({arrangements.length})
              </span>
            )}
          </h2>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setErr(null);
              setOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Arrangement / Transcription
          </button>
        )}
      </div>

      {arrangements.length === 0 ? (
        <p className="text-xs text-stone-500 dark:text-stone-400">
          No transcriptions, orchestrations, or concert editions linked yet.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {arrangements.map((arr) => {
            const arrangerHref = arr.arranger_composer
              ? `/composers/${arr.arranger_composer.slug}`
              : arr.arranger_performer
              ? `/stage/artists/${arr.arranger_performer.slug}`
              : null;

            return (
              <div
                key={arr.id}
                className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800/80 space-y-2 flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 border border-indigo-200/70 dark:border-indigo-800/60">
                      {formatArrangementType(arr.arrangement_type)}
                    </span>
                    {arr.duration_minutes && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-stone-500 dark:text-stone-400">
                        <Clock className="w-3 h-3" />~{arr.duration_minutes}m
                      </span>
                    )}
                  </div>

                  <Link
                    href={`/works/${arr.slug || arr.id}`}
                    className="font-serif font-semibold text-sm sm:text-base text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a] transition-colors inline-flex items-center gap-1 group"
                  >
                    {arr.title}
                    <ArrowUpRight className="w-3.5 h-3.5 opacity-50 group-hover:opacity-100 shrink-0" />
                  </Link>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                    {arr.arranger_name && (
                      <span>
                        Arr.{" "}
                        {arrangerHref ? (
                          <Link
                            href={arrangerHref}
                            className="font-medium text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                          >
                            {arr.arranger_name}
                          </Link>
                        ) : (
                          <strong className="font-medium text-stone-700 dark:text-stone-200">
                            {arr.arranger_name}
                          </strong>
                        )}
                      </span>
                    )}
                    {arr.instrumentation && <span>· {arr.instrumentation}</span>}
                    {arr.key_signature && <span>· {arr.key_signature}</span>}
                  </div>

                  {arr.arrangement_notes && (
                    <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed pt-0.5">
                      {arr.arrangement_notes}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Create or Link Arrangement */}
      {open && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
              <h3 className="font-serif font-bold text-base text-stone-900 dark:text-[#f3efe6]">
                Add Arrangement / Transcription
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setMode("create")}
                  className={`py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                    mode === "create"
                      ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                      : "text-stone-600 dark:text-stone-400"
                  }`}
                >
                  Create New Arrangement
                </button>
                <button
                  type="button"
                  onClick={() => setMode("link")}
                  className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                    mode === "link"
                      ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                      : "text-stone-600 dark:text-stone-400"
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Link Existing Work
                </button>
              </div>

              {mode === "create" ? (
                <>
                  <div className="space-y-1">
                    <label className="font-semibold text-stone-700 dark:text-stone-300">
                      Arrangement Title
                    </label>
                    <input
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Sonata in A major (Cello Transcription, arr. Jules Delsart)"
                      className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-semibold text-stone-700 dark:text-stone-300">
                        Type
                      </label>
                      <select
                        value={arrangementType}
                        onChange={(e) => setArrangementType(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                      >
                        {ARRANGEMENT_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-stone-700 dark:text-stone-300">
                        Arranger / Editor
                      </label>
                      <input
                        value={arrangerName}
                        onChange={(e) => setArrangerName(e.target.value)}
                        placeholder="e.g. János Starker, Maurice Ravel"
                        className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-2 space-y-1">
                      <label className="font-semibold text-stone-700 dark:text-stone-300">
                        Scoring / Instrumentation
                      </label>
                      <input
                        value={instrumentation}
                        onChange={(e) => setInstrumentation(e.target.value)}
                        placeholder="e.g. Cello, Piano"
                        className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-stone-700 dark:text-stone-300">
                        Duration (min)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={240}
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(e.target.value)}
                        placeholder="e.g. 28"
                        className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-stone-700 dark:text-stone-300">
                      Key Signature (if transposed)
                    </label>
                    <input
                      value={keySignature}
                      onChange={(e) => setKeySignature(e.target.value)}
                      placeholder="e.g. A major"
                      className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <label className="font-semibold text-stone-700 dark:text-stone-300">
                      Search Existing Work to Link
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={linkQuery}
                        onChange={(e) => setLinkQuery(e.target.value)}
                        placeholder="Search catalog works..."
                        className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                      />
                    </div>
                    {linkHits.length > 0 && (
                      <div className="max-h-36 overflow-y-auto rounded-xl border border-stone-200 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800">
                        {linkHits.map((h) => (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => setSelectedExistingId(h.id)}
                            className={`w-full text-left px-3 py-2 transition-colors cursor-pointer ${
                              selectedExistingId === h.id
                                ? "bg-amber-50 dark:bg-amber-950/50 text-[#8a6526] dark:text-[#e3c27d]"
                                : "hover:bg-stone-50 dark:hover:bg-[#221f1b]"
                            }`}
                          >
                            <span className="font-medium block truncate">
                              {h.catalog_display ? `${h.catalog_display} · ` : ""}
                              {h.title}
                            </span>
                            <span className="text-[11px] text-stone-400">
                              {h.composer_name}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-semibold text-stone-700 dark:text-stone-300">
                        Type
                      </label>
                      <select
                        value={arrangementType}
                        onChange={(e) => setArrangementType(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                      >
                        {ARRANGEMENT_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-stone-700 dark:text-stone-300">
                        Arranger / Editor
                      </label>
                      <input
                        value={arrangerName}
                        onChange={(e) => setArrangerName(e.target.value)}
                        placeholder="e.g. Jules Delsart"
                        className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="space-y-1">
                <label className="font-semibold text-stone-700 dark:text-stone-300">
                  Editorial / Arrangement Notes (optional)
                </label>
                <textarea
                  rows={2}
                  value={arrangementNotes}
                  onChange={(e) => setArrangementNotes(e.target.value)}
                  placeholder="e.g. Composer-approved cello transcription preserving the original piano part."
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                />
              </div>

              {err && (
                <p className="text-xs text-red-600 dark:text-red-400">{err}</p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || (mode === "link" && !selectedExistingId)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {mode === "create" ? "Create Arrangement" : "Link Arrangement"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import {
  BookOpen,
  Calendar,
  Check,
  Clock,
  ExternalLink,
  History,
  Layers,
  Link2,
  Loader2,
  MapPin,
  MessageSquare,
  MessageSquarePlus,
  Music2,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type {
  Json,
  MovementAnalysisSource,
  MovementEditSuggestion,
  MovementFormSection,
  WorkMovement,
} from "@/types/database";
import { MetronomeBadge } from "@/components/MetronomeBadge";
import { MovementReflectionsPanel } from "@/components/MovementReflectionsPanel";

interface MovementDeepStudyDrawerProps {
  workId: number;
  workTitle?: string;
  composerName?: string | null;
  movement: WorkMovement;
  label: string;
  displayTitle: string;
  effectiveDurationText: string | null;
  user: User | null;
  isAdmin: boolean;
  onListen: () => void;
  onMovementUpdated: (updated: WorkMovement) => void;
  onClose: () => void;
}

function parseFormSections(raw: unknown): MovementFormSection[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (s): s is MovementFormSection =>
      Boolean(s) && typeof s === "object" && typeof (s as MovementFormSection).label === "string"
  );
}

function parseSources(raw: unknown): MovementAnalysisSource[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (s): s is MovementAnalysisSource =>
      Boolean(s) && typeof s === "object" && typeof (s as MovementAnalysisSource).title === "string"
  );
}

export function MovementDeepStudyDrawer({
  workId,
  workTitle,
  composerName,
  movement,
  label,
  displayTitle,
  effectiveDurationText,
  user,
  isAdmin,
  onListen,
  onMovementUpdated,
  onClose,
}: MovementDeepStudyDrawerProps) {
  const [drawerMode, setDrawerMode] = useState<
    "read" | "reflections" | "edit" | "suggest"
  >("read");
  const [reflectionCount, setReflectionCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/reflections?movement_id=${movement.id}`)
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{ total?: number }>)
          : Promise.resolve(null)
      )
      .then((data) => {
        if (!cancelled && typeof data?.total === "number") {
          setReflectionCount(data.total);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [movement.id]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Admin pending suggestions review
  const [pendingSuggestions, setPendingSuggestions] = useState<
    MovementEditSuggestion[]
  >([]);
  const [reviewBusyId, setReviewBusyId] = useState<number | null>(null);

  // Shared draft state for Admin Edit & Community Suggest
  const [yearDraft, setYearDraft] = useState(
    movement.year_composed ? String(movement.year_composed) : ""
  );
  const [dateCompletedDraft, setDateCompletedDraft] = useState(
    movement.date_completed ?? ""
  );
  const [cityDraft, setCityDraft] = useState(movement.composition_city ?? "");
  const [notesDraft, setNotesDraft] = useState(movement.notes ?? "");
  const [historyDraft, setHistoryDraft] = useState(
    movement.historical_context ?? ""
  );
  const [analysisDraft, setAnalysisDraft] = useState(
    movement.musicological_analysis ?? ""
  );
  const [sectionsDraft, setSectionsDraft] = useState<MovementFormSection[]>(() =>
    parseFormSections(movement.form_sections)
  );
  const [rationaleDraft, setRationaleDraft] = useState("");

  useEffect(() => {
    setYearDraft(movement.year_composed ? String(movement.year_composed) : "");
    setDateCompletedDraft(movement.date_completed ?? "");
    setCityDraft(movement.composition_city ?? "");
    setNotesDraft(movement.notes ?? "");
    setHistoryDraft(movement.historical_context ?? "");
    setAnalysisDraft(movement.musicological_analysis ?? "");
    setSectionsDraft(parseFormSections(movement.form_sections));
  }, [movement]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    supabase
      .from("movement_edit_suggestions")
      .select("*")
      .eq("movement_id", movement.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (active && data) {
          setPendingSuggestions(data as MovementEditSuggestion[]);
        }
      });
    return () => {
      active = false;
    };
  }, [isAdmin, movement.id]);

  const formSections = parseFormSections(movement.form_sections);
  const sources = parseSources(movement.analysis_sources);
  const hasDeepContent = Boolean(
    movement.historical_context ||
      movement.musicological_analysis ||
      formSections.length > 0
  );

  const provenanceText = [
    movement.date_completed ||
      (movement.year_composed ? String(movement.year_composed) : null),
    movement.composition_city,
  ]
    .filter(Boolean)
    .join(" · ");

  function handleCopyPermalink() {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("movement", String(movement.movement_number));
    navigator.clipboard?.writeText(url.toString());
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  async function handleAutoEnrich(force = false) {
    setEnriching(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setErrorMsg("Admin session expired.");
        return;
      }
      const res = await fetch("/api/admin/enrich-movement", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          workId,
          movementId: movement.id,
          force,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        movement?: WorkMovement;
        updatedFields?: string[];
      };
      if (!res.ok || !json.movement) {
        setErrorMsg(json.error || "Failed to enrich movement study.");
        return;
      }
      onMovementUpdated(json.movement);
      const count = json.updatedFields?.length ?? 0;
      setStatusMsg(
        count > 0
          ? `Enriched: ${json.updatedFields!.join(", ")}`
          : "Movement study is already populated."
      );
    } catch {
      setErrorMsg("Network error during movement enrichment.");
    } finally {
      setEnriching(false);
    }
  }

  async function handleAdminSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const yr = yearDraft.trim() ? parseInt(yearDraft.trim(), 10) : null;
      const cleanedSections = sectionsDraft
        .map((s) => ({
          label: s.label.trim(),
          measures: s.measures?.trim() || null,
          key: s.key?.trim() || null,
          rehearsal_mark: s.rehearsal_mark?.trim() || null,
          summary: s.summary.trim(),
        }))
        .filter((s) => s.label && s.summary);

      const { data, error } = await supabase
        .from("work_movements")
        .update({
          year_composed: yr && Number.isFinite(yr) ? yr : null,
          date_completed: dateCompletedDraft.trim() || null,
          composition_city: cityDraft.trim() || null,
          notes: notesDraft.trim() || null,
          historical_context: historyDraft.trim() || null,
          musicological_analysis: analysisDraft.trim() || null,
          form_sections:
            cleanedSections.length > 0
              ? (cleanedSections as unknown as Json)
              : null,
        })
        .eq("id", movement.id)
        .select("*")
        .single();

      if (error || !data) {
        setErrorMsg(error?.message || "Could not save movement study.");
        return;
      }
      onMovementUpdated(data as WorkMovement);
      setDrawerMode("read");
      setStatusMsg("Movement Deep Study saved.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitSuggestion(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      window.location.href = "/studio";
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const yr = yearDraft.trim() ? parseInt(yearDraft.trim(), 10) : null;
      const proposed: Record<string, unknown> = {};
      if (yr && yr !== movement.year_composed) proposed.year_composed = yr;
      if (dateCompletedDraft.trim() !== (movement.date_completed ?? "")) {
        proposed.date_completed = dateCompletedDraft.trim() || null;
      }
      if (cityDraft.trim() !== (movement.composition_city ?? "")) {
        proposed.composition_city = cityDraft.trim() || null;
      }
      if (notesDraft.trim() !== (movement.notes ?? "")) {
        proposed.notes = notesDraft.trim() || null;
      }
      if (historyDraft.trim() !== (movement.historical_context ?? "")) {
        proposed.historical_context = historyDraft.trim() || null;
      }
      if (analysisDraft.trim() !== (movement.musicological_analysis ?? "")) {
        proposed.musicological_analysis = analysisDraft.trim() || null;
      }

      if (Object.keys(proposed).length === 0) {
        setErrorMsg("Edit at least one field before submitting a suggestion.");
        setSaving(false);
        return;
      }

      const { data: prof } = await supabase
        .from("user_profiles")
        .select("display_name, handle")
        .eq("user_id", user.id)
        .maybeSingle();

      const submitterName =
        prof?.display_name ||
        (prof?.handle ? `@${prof.handle}` : null) ||
        user.email?.split("@")[0] ||
        "Musician";

      const { error } = await supabase.from("movement_edit_suggestions").insert({
        movement_id: movement.id,
        work_id: workId,
        submitted_by: user.id,
        submitter_name: submitterName,
        proposed_fields: proposed as Json,
        rationale: rationaleDraft.trim() || null,
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      setRationaleDraft("");
      setDrawerMode("read");
      setStatusMsg(
        "Thank you! Your suggested edit has been queued for editorial review."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleReviewSuggestion(
    sug: MovementEditSuggestion,
    decision: "approved" | "rejected"
  ) {
    if (!user || !isAdmin) return;
    setReviewBusyId(sug.id);
    setErrorMsg(null);
    try {
      if (decision === "approved" && sug.proposed_fields && typeof sug.proposed_fields === "object") {
        const pf = sug.proposed_fields as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        for (const key of [
          "year_composed",
          "date_completed",
          "composition_city",
          "notes",
          "historical_context",
          "musicological_analysis",
        ]) {
          if (key in pf) patch[key] = pf[key];
        }
        if (Object.keys(patch).length > 0) {
          const { data: updatedMov, error: movErr } = await supabase
            .from("work_movements")
            .update(patch)
            .eq("id", movement.id)
            .select("*")
            .single();
          if (movErr) {
            setErrorMsg(movErr.message);
            return;
          }
          if (updatedMov) onMovementUpdated(updatedMov as WorkMovement);
        }
      }

      await supabase
        .from("movement_edit_suggestions")
        .update({
          status: decision,
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", sug.id);

      setPendingSuggestions((prev) => prev.filter((s) => s.id !== sug.id));
      setStatusMsg(
        decision === "approved"
          ? "Suggestion approved and applied to this movement."
          : "Suggestion dismissed."
      );
    } finally {
      setReviewBusyId(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Deep Study: ${label} ${displayTitle}`}
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-full bg-white dark:bg-[#161411] border-l border-stone-200 dark:border-stone-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Sticky Drawer Header */}
        <div className="px-6 py-5 border-b border-stone-200/80 dark:border-stone-800 bg-[#faf8f4]/80 dark:bg-[#141210]/90 space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#d4af6a]/20 border border-[#9a7432]/40 dark:border-[#d4af6a]/40 text-[#9a7432] dark:text-[#e5c27b] flex items-center justify-center shrink-0 mt-0.5">
                <span className="font-serif font-bold text-base">{label}</span>
              </div>
              <div className="min-w-0 space-y-0.5">
                {(composerName || workTitle) && (
                  <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400 truncate">
                    {[composerName, workTitle].filter(Boolean).join(" · ")}
                  </p>
                )}
                <h2 className="font-serif text-xl sm:text-2xl font-bold text-stone-900 dark:text-[#f3efe6] leading-tight">
                  {displayTitle}
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer shrink-0"
              aria-label="Close Deep Study drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Musical Vitals + Provenance Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {provenanceText && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-300/70 dark:border-amber-700/60 text-[11px] font-medium text-[#8a6526] dark:text-[#e5c27b]">
                <MapPin className="w-3 h-3" />
                {provenanceText}
              </span>
            )}
            {movement.key_signature && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-[#1d1a16] border border-stone-200/80 dark:border-stone-800 text-[11px] font-medium text-stone-700 dark:text-stone-300">
                <Music2 className="w-2.5 h-2.5 text-[#9a7432] dark:text-[#d4af6a]" />
                {movement.key_signature}
              </span>
            )}
            {movement.time_signature && (
              <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#1d1a16] border border-stone-200/80 dark:border-stone-800 font-mono text-[11px] text-stone-600 dark:text-stone-300">
                {movement.time_signature}
              </span>
            )}
            {movement.metronome_marking && (
              <MetronomeBadge marking={movement.metronome_marking} />
            )}
            {movement.measure_count && (
              <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#1d1a16] border border-stone-200/80 dark:border-stone-800 font-mono text-[11px] text-stone-500 dark:text-stone-400">
                {movement.measure_count} mm.
              </span>
            )}
            {effectiveDurationText && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-[#1d1a16] border border-stone-200/80 dark:border-stone-800 font-mono text-[11px] text-stone-600 dark:text-stone-300">
                <Clock className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                {effectiveDurationText}
              </span>
            )}
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                onListen();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              Listen to {label}
            </button>

            <button
              type="button"
              onClick={() =>
                setDrawerMode((m) => (m === "reflections" ? "read" : "reflections"))
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                drawerMode === "reflections"
                  ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                  : "border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1d1a16] text-stone-700 dark:text-stone-200 hover:border-[#d4af6a]"
              }`}
            >
              <MessageSquare className="w-3 h-3" />
              {drawerMode === "reflections"
                ? "Back to Study"
                : `Community Reflections${
                    reflectionCount !== null ? ` (${reflectionCount})` : ""
                  }`}
            </button>

            <button
              type="button"
              onClick={handleCopyPermalink}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1d1a16] text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-3 h-3 text-emerald-500" />
              ) : (
                <Link2 className="w-3 h-3" />
              )}
              {copiedLink ? "Link Copied" : "Share Link"}
            </button>

            {isAdmin ? (
              <>
                <button
                  type="button"
                  disabled={enriching}
                  onClick={() => handleAutoEnrich(hasDeepContent)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/40 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 cursor-pointer disabled:opacity-50"
                >
                  {enriching ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  {enriching
                    ? "Enriching..."
                    : hasDeepContent
                      ? "Refresh AI Study"
                      : "Auto-Enrich Study"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDrawerMode((m) => (m === "edit" ? "read" : "edit"))
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    drawerMode === "edit"
                      ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                      : "border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1d1a16] text-stone-700 dark:text-stone-200 hover:border-[#d4af6a]"
                  }`}
                >
                  <Pencil className="w-3 h-3" />
                  {drawerMode === "edit" ? "View Study" : "Edit Study"}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    window.location.href = "/studio";
                    return;
                  }
                  setDrawerMode((m) => (m === "suggest" ? "read" : "suggest"));
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  drawerMode === "suggest"
                    ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                    : "border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1d1a16] text-stone-700 dark:text-stone-200 hover:border-[#d4af6a]"
                }`}
              >
                <MessageSquarePlus className="w-3 h-3" />
                {drawerMode === "suggest" ? "Back to Reading" : "Suggest Edit"}
              </button>
            )}
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {statusMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
              <span>{statusMsg}</span>
              <button
                type="button"
                onClick={() => setStatusMsg(null)}
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {/* Admin Pending Community Suggestions Queue */}
          {isAdmin && pendingSuggestions.length > 0 && drawerMode === "read" && (
            <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-300/80 dark:border-amber-800/70 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#8a6526] dark:text-[#e5c27b]">
                Pending Community Suggestions ({pendingSuggestions.length})
              </h3>
              {pendingSuggestions.map((sug) => {
                const pf = (sug.proposed_fields ?? {}) as Record<string, unknown>;
                return (
                  <div
                    key={sug.id}
                    className="p-3 rounded-xl bg-white dark:bg-[#1b1814] border border-stone-200 dark:border-stone-800 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-stone-900 dark:text-[#f3efe6]">
                        {sug.submitter_name || "Community Musician"}
                      </span>
                      <span className="text-[10px] text-stone-400">
                        {new Date(sug.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="space-y-1 text-stone-600 dark:text-stone-300">
                      {Object.entries(pf).map(([k, v]) => (
                        <p key={k} className="text-[11px]">
                          <strong className="font-mono text-[#9a7432] dark:text-[#d4af6a]">
                            {k}:
                          </strong>{" "}
                          {String(v ?? "—")}
                        </p>
                      ))}
                    </div>
                    {sug.rationale && (
                      <p className="text-[11px] italic text-stone-500">
                        Note: {sug.rationale}
                      </p>
                    )}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={reviewBusyId === sug.id}
                        onClick={() => handleReviewSuggestion(sug, "approved")}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
                      >
                        Approve &amp; Apply
                      </button>
                      <button
                        type="button"
                        disabled={reviewBusyId === sug.id}
                        onClick={() => handleReviewSuggestion(sug, "rejected")}
                        className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] text-stone-500 hover:text-red-500 cursor-pointer disabled:opacity-50"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* MODE: READ */}
          {drawerMode === "read" && (
            <>
              {movement.notes && (
                <p className="text-sm italic text-stone-600 dark:text-stone-300 border-l-2 border-[#d4af6a] pl-3.5 py-0.5">
                  {movement.notes}
                </p>
              )}

              {!hasDeepContent ? (
                <div className="p-8 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-dashed border-stone-200 dark:border-stone-800 text-center space-y-2.5">
                  <BookOpen className="w-7 h-7 text-[#9a7432] dark:text-[#d4af6a] mx-auto opacity-80" />
                  <h3 className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6]">
                    Deep Study Notes Coming Soon
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto leading-relaxed">
                    No detailed musicological analysis or formal roadmap has been
                    added for this movement yet.
                  </p>
                  {isAdmin ? (
                    <button
                      type="button"
                      disabled={enriching}
                      onClick={() => handleAutoEnrich(false)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Auto-Enrich Movement Study
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (!user) {
                          window.location.href = "/studio";
                          return;
                        }
                        setDrawerMode("suggest");
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#d4af6a]/60 text-xs font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:bg-amber-50/60 dark:hover:bg-amber-950/30 cursor-pointer"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      Contribute Provenance or Analysis
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Formal Architecture Map */}
                  {formSections.length > 0 && (
                    <section className="space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                        Formal Architecture ({formSections.length} Sections)
                      </h3>
                      <div className="space-y-2.5">
                        {formSections.map((sec, idx) => (
                          <div
                            key={`${sec.label}-${idx}`}
                            className="p-3.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800/90 space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                {sec.rehearsal_mark && (
                                  <span className="inline-flex items-center justify-center min-w-[1.5rem] h-6 px-1.5 rounded bg-[#1a1816] dark:bg-[#d4af6a] text-[#f3efe6] dark:text-[#11100e] font-serif font-bold text-xs">
                                    {sec.rehearsal_mark}
                                  </span>
                                )}
                                <span className="text-sm font-semibold text-stone-900 dark:text-[#f3efe6]">
                                  {sec.label}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {sec.key && (
                                  <span className="px-2 py-0.5 rounded bg-white dark:bg-[#1d1a16] border border-stone-200/80 dark:border-stone-800 text-[10px] font-medium text-stone-600 dark:text-stone-300">
                                    {sec.key}
                                  </span>
                                )}
                                {sec.measures && (
                                  <span className="px-2 py-0.5 rounded bg-white dark:bg-[#1d1a16] border border-stone-200/80 dark:border-stone-800 font-mono text-[10px] text-[#9a7432] dark:text-[#d4af6a]">
                                    {sec.measures}
                                  </span>
                                )}
                              </div>
                            </div>
                            <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                              {sec.summary}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Musicological Analysis */}
                  {movement.musicological_analysis && (
                    <section className="space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                        Musicological Analysis &amp; Orchestration
                      </h3>
                      <div className="text-sm text-stone-700 dark:text-stone-300 leading-relaxed space-y-3 whitespace-pre-line">
                        {movement.musicological_analysis}
                      </div>
                    </section>
                  )}

                  {/* Historical Context & Genesis */}
                  {movement.historical_context && (
                    <section className="space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                        Historical Context &amp; Genesis
                      </h3>
                      <div className="text-sm text-stone-700 dark:text-stone-300 leading-relaxed space-y-3 whitespace-pre-line">
                        {movement.historical_context}
                      </div>
                    </section>
                  )}

                  {/* Sources */}
                  {sources.length > 0 && (
                    <section className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                        Reference Sources
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {sources.map((src, i) =>
                          src.url ? (
                            <a
                              key={i}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:border-[#d4af6a] hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
                            >
                              {src.title}
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          ) : (
                            <span
                              key={i}
                              className="px-2.5 py-1 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-[11px] text-stone-500"
                            >
                              {src.title}
                            </span>
                          )
                        )}
                      </div>
                    </section>
                  )}
                </>
              )}
            </>
          )}

          {/* MODE: COMMUNITY REFLECTIONS (Phase 21) */}
          {drawerMode === "reflections" && (
            <MovementReflectionsPanel
              workId={workId}
              movementId={movement.id}
              movementLabel={label}
              user={user}
              isAdmin={isAdmin}
              onListenMovement={onListen}
            />
          )}

          {/* MODE: ADMIN EDIT OR COMMUNITY SUGGEST */}
          {(drawerMode === "edit" || drawerMode === "suggest") && (
            <form
              onSubmit={
                drawerMode === "edit" ? handleAdminSave : handleSubmitSuggestion
              }
              className="space-y-4"
            >
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {drawerMode === "edit"
                  ? "Update this movement's composition provenance, formal architecture, and musicological commentary."
                  : "Propose improvements to this movement's composition date, city, historical genesis, or musical analysis. Approved edits are credited to Opus Archive's scholarly record."}
              </p>

              {/* Provenance Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                    Year Composed
                  </label>
                  <input
                    type="number"
                    value={yearDraft}
                    onChange={(e) => setYearDraft(e.target.value)}
                    placeholder="e.g. 1878"
                    className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                    Date / Season
                  </label>
                  <input
                    type="text"
                    value={dateCompletedDraft}
                    onChange={(e) => setDateCompletedDraft(e.target.value)}
                    placeholder="e.g. Summer 1878"
                    className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                    Composition City
                  </label>
                  <input
                    type="text"
                    value={cityDraft}
                    onChange={(e) => setCityDraft(e.target.value)}
                    placeholder="e.g. Vienna"
                    className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                  Short Form &amp; Character Subtitle
                </label>
                <input
                  type="text"
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Concise 1-line summary shown on the movement row"
                  className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                  Musicological Analysis &amp; Orchestration
                </label>
                <textarea
                  rows={5}
                  value={analysisDraft}
                  onChange={(e) => setAnalysisDraft(e.target.value)}
                  placeholder="Form, thematic development, harmonic architecture, instrumentation highlights..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100 leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                  Historical Context &amp; Genesis
                </label>
                <textarea
                  rows={4}
                  value={historyDraft}
                  onChange={(e) => setHistoryDraft(e.target.value)}
                  placeholder="Sketches, revisions, collaborators, premiere reception..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100 leading-relaxed"
                />
              </div>

              {/* Admin Form Sections Builder */}
              {drawerMode === "edit" && (
                <div className="space-y-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                      Formal Architecture Sections
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setSectionsDraft((prev) => [
                          ...prev,
                          {
                            label: "",
                            measures: "",
                            key: "",
                            rehearsal_mark: "",
                            summary: "",
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Add Section
                    </button>
                  </div>

                  {sectionsDraft.map((sec, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 space-y-2"
                    >
                      <div className="grid grid-cols-12 gap-1.5">
                        <input
                          type="text"
                          value={sec.rehearsal_mark ?? ""}
                          onChange={(e) =>
                            setSectionsDraft((prev) =>
                              prev.map((s, i) =>
                                i === idx
                                  ? { ...s, rehearsal_mark: e.target.value }
                                  : s
                              )
                            )
                          }
                          placeholder="Letter"
                          title="Rehearsal Letter / Number (e.g. A)"
                          className="col-span-2 px-2 py-1 rounded bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px] font-serif text-center"
                        />
                        <input
                          type="text"
                          value={sec.label}
                          onChange={(e) =>
                            setSectionsDraft((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { ...s, label: e.target.value } : s
                              )
                            )
                          }
                          placeholder="Section (e.g. Development)"
                          className="col-span-5 px-2 py-1 rounded bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px]"
                        />
                        <input
                          type="text"
                          value={sec.measures ?? ""}
                          onChange={(e) =>
                            setSectionsDraft((prev) =>
                              prev.map((s, i) =>
                                i === idx
                                  ? { ...s, measures: e.target.value }
                                  : s
                              )
                            )
                          }
                          placeholder="mm. 1–89"
                          className="col-span-2 px-2 py-1 rounded bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px] font-mono"
                        />
                        <input
                          type="text"
                          value={sec.key ?? ""}
                          onChange={(e) =>
                            setSectionsDraft((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { ...s, key: e.target.value } : s
                              )
                            )
                          }
                          placeholder="Key"
                          className="col-span-2 px-2 py-1 rounded bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSectionsDraft((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="col-span-1 flex items-center justify-center text-stone-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={sec.summary}
                        onChange={(e) =>
                          setSectionsDraft((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, summary: e.target.value } : s
                            )
                          )
                        }
                        placeholder="Short musical description of this section..."
                        className="w-full px-2 py-1 rounded bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px]"
                      />
                    </div>
                  ))}
                </div>
              )}

              {drawerMode === "suggest" && (
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                    Source / Editorial Note (optional)
                  </label>
                  <input
                    type="text"
                    value={rationaleDraft}
                    onChange={(e) => setRationaleDraft(e.target.value)}
                    placeholder="e.g. Grove Music Online / autograph manuscript date"
                    className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDrawerMode("read")}
                  className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs text-stone-600 dark:text-stone-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  {drawerMode === "edit"
                    ? "Save Deep Study"
                    : "Submit Suggestion"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Clock,
  ExternalLink,
  ListMusic,
  ListPlus,
  Loader2,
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
import type { RecitalProgram, WorkMovement } from "@/types/database";
import type { OpusListenMovementDetail } from "@/components/WorkListeningPanel";

const ROMAN_NUMERALS = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
  "XIII",
  "XIV",
  "XV",
  "XVI",
  "XVII",
  "XVIII",
  "XIX",
  "XX",
];

const ROMAN_SET = new Set(ROMAN_NUMERALS.map((r) => `${r}.`));

const SEGMENT_TONES = [
  {
    bg: "bg-[#d4af6a]/28 dark:bg-[#d4af6a]/22",
    active: "bg-[#d4af6a]/55 dark:bg-[#d4af6a]/45 ring-1 ring-inset ring-[#d4af6a]/70",
    bar: "bg-[#b89246] dark:bg-[#d4af6a]",
  },
  {
    bg: "bg-amber-700/18 dark:bg-amber-500/14",
    active: "bg-amber-700/35 dark:bg-amber-500/32 ring-1 ring-inset ring-amber-400/60",
    bar: "bg-amber-700/80 dark:bg-amber-400/80",
  },
  {
    bg: "bg-stone-400/22 dark:bg-stone-500/20",
    active: "bg-[#d4af6a]/42 dark:bg-[#d4af6a]/36 ring-1 ring-inset ring-[#d4af6a]/60",
    bar: "bg-stone-500 dark:bg-stone-400",
  },
  {
    bg: "bg-orange-800/18 dark:bg-orange-400/16",
    active: "bg-orange-700/36 dark:bg-orange-400/34 ring-1 ring-inset ring-orange-300/60",
    bar: "bg-orange-700/80 dark:bg-orange-300/80",
  },
];

export interface MovementDictionaryTerm {
  slug: string;
  term: string;
  category: string;
  language: string;
  pronunciation: string | null;
  short_definition: string;
  synonyms: string[];
}

function formatDuration(seconds: number | null | undefined): string | null {
  if (!seconds || seconds <= 0) return null;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatTimestamp(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function parseDurationInput(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const mmss = s.match(/^(\d{1,3}):([0-5]\d)$/);
  if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2]);
  const num = Number(s);
  if (Number.isFinite(num) && num > 0) return Math.round(num);
  return null;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface TermMatcher {
  regex: RegExp | null;
  lookup: Map<string, MovementDictionaryTerm>;
  bySlug: Map<string, MovementDictionaryTerm>;
}

function buildTermMatcher(terms: MovementDictionaryTerm[]): TermMatcher {
  const lookup = new Map<string, MovementDictionaryTerm>();
  const bySlug = new Map<string, MovementDictionaryTerm>();
  const phrases: string[] = [];

  for (const t of terms) {
    bySlug.set(t.slug, t);
    const cleanMain = t.term.replace(/\s*\([^)]*\)\s*/g, "").trim();
    const candidates = [cleanMain, ...(t.synonyms ?? [])];
    for (const raw of candidates) {
      const phrase = raw.trim();
      // Skip ultra-short abbreviations (like "sf" or "p") that cause noisy false matches
      if (phrase.length < 4) continue;
      const key = phrase.toLowerCase();
      if (!lookup.has(key)) {
        lookup.set(key, t);
        phrases.push(phrase);
      }
    }
  }

  if (phrases.length === 0) {
    return { regex: null, lookup, bySlug };
  }

  // Match longest phrases first (e.g. "Allegro con brio" before "Allegro")
  phrases.sort((a, b) => b.length - a.length);
  const pattern = phrases.map((p) => escapeRegExp(p)).join("|");
  return {
    regex: new RegExp(`(?<![A-Za-zÀ-ÿ])(${pattern})(?![A-Za-zÀ-ÿ])`, "gi"),
    lookup,
    bySlug,
  };
}

interface TextSegment {
  text: string;
  term?: MovementDictionaryTerm;
}

function tokenizeMusicalText(text: string, matcher: TermMatcher): TextSegment[] {
  if (!matcher.regex || !text) return [{ text }];
  matcher.regex.lastIndex = 0;
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = matcher.regex.exec(text)) !== null) {
    const start = match.index;
    const matched = match[0];
    if (start > lastIndex) {
      segments.push({ text: text.slice(lastIndex, start) });
    }
    const found = matcher.lookup.get(matched.toLowerCase());
    segments.push({ text: matched, term: found });
    lastIndex = start + matched.length;
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex) });
  }
  return segments;
}

interface EditableMovementRow {
  tempId: string;
  label: string;
  title: string;
  tempo_marking: string;
  key_signature: string;
  time_signature: string;
  metronome_marking: string;
  duration_input: string;
  measure_count: string;
  attacca_next: boolean;
  notes: string;
}

interface ActivePopoverState {
  key: string;
  term: MovementDictionaryTerm;
}

interface WorkMovementsSectionProps {
  workId: number;
  workTitle?: string;
  composerName?: string | null;
  hasYoutubeRecording?: boolean;
  initialMovements: WorkMovement[];
  dictionaryTerms?: MovementDictionaryTerm[];
}

export function WorkMovementsSection({
  workId,
  workTitle,
  composerName,
  hasYoutubeRecording = false,
  initialMovements,
  dictionaryTerms = [],
}: WorkMovementsSectionProps) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoFetching, setAutoFetching] = useState(false);
  const [autoFetchNote, setAutoFetchNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Interactive hover/focus linking proportional bar ↔ movement rows
  const [hoveredMovId, setHoveredMovId] = useState<number | null>(null);
  const [focusedMovId, setFocusedMovId] = useState<number | null>(null);

  // Interactive Music Dictionary popover
  const [openTerm, setOpenTerm] = useState<ActivePopoverState | null>(null);
  const sectionContainerRef = useRef<HTMLElement | null>(null);

  // Per-movement Repertoire & Program actions
  const [trackedMovements, setTrackedMovements] = useState<Record<number, string>>({});
  const [programs, setPrograms] = useState<RecitalProgram[]>([]);
  const [openProgramMovId, setOpenProgramMovId] = useState<number | null>(null);
  const [actionBusyMovId, setActionBusyMovId] = useState<number | null>(null);
  const [movFeedback, setMovFeedback] = useState<{ movId: number; text: string } | null>(null);

  const termMatcher = useMemo(
    () => buildTermMatcher(dictionaryTerms),
    [dictionaryTerms]
  );

  const [rows, setRows] = useState<EditableMovementRow[]>(() =>
    initialMovements.map((m, idx) => ({
      tempId: `ex-${m.id}`,
      label: m.label || `${ROMAN_NUMERALS[idx] ?? idx + 1}.`,
      title: m.title,
      tempo_marking: m.tempo_marking ?? "",
      key_signature: m.key_signature ?? "",
      time_signature: m.time_signature ?? "",
      metronome_marking: m.metronome_marking ?? "",
      duration_input: formatDuration(m.duration_seconds) ?? "",
      measure_count: m.measure_count != null ? String(m.measure_count) : "",
      attacca_next: Boolean(m.attacca_next),
      notes: m.notes ?? "",
    }))
  );

  useEffect(() => {
    setRows(
      initialMovements.map((m, idx) => ({
        tempId: `ex-${m.id}`,
        label: m.label || `${ROMAN_NUMERALS[idx] ?? idx + 1}.`,
        title: m.title,
        tempo_marking: m.tempo_marking ?? "",
        key_signature: m.key_signature ?? "",
        time_signature: m.time_signature ?? "",
        metronome_marking: m.metronome_marking ?? "",
        duration_input: formatDuration(m.duration_seconds) ?? "",
        measure_count: m.measure_count != null ? String(m.measure_count) : "",
        attacca_next: Boolean(m.attacca_next),
        notes: m.notes ?? "",
      }))
    );
  }, [initialMovements]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        sectionContainerRef.current &&
        !sectionContainerRef.current.contains(e.target as Node)
      ) {
        setOpenTerm(null);
        setOpenProgramMovId(null);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenTerm(null);
        setOpenProgramMovId(null);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadAuth(u: User | null) {
      if (!active) return;
      setUser(u);
      setIsAdmin(u?.app_metadata?.role === "admin");
      if (u) {
        const [repRes, progRes] = await Promise.all([
          supabase
            .from("user_repertoire")
            .select("movement_id, status")
            .eq("user_id", u.id)
            .eq("work_id", workId)
            .not("movement_id", "is", null),
          supabase
            .from("recital_programs")
            .select("*")
            .order("created_at", { ascending: false }),
        ]);
        if (!active) return;
        const map: Record<number, string> = {};
        for (const r of repRes.data ?? []) {
          if (r.movement_id != null) map[r.movement_id] = r.status;
        }
        setTrackedMovements(map);
        setPrograms((progRes.data ?? []) as RecitalProgram[]);
      } else {
        setTrackedMovements({});
        setPrograms([]);
      }
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      loadAuth(session?.user ?? null);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_ev, session) => {
      loadAuth(session?.user ?? null);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [workId]);

  // Precompute cumulative start offsets and cleaned display labels/titles
  const enrichedMovements = useMemo(() => {
    let runningSeconds = 0;
    const totalSec = initialMovements.reduce(
      (sum, m) => sum + (m.duration_seconds ?? 0),
      0
    );
    return initialMovements.map((m, idx) => {
      const label =
        m.label ||
        `${ROMAN_NUMERALS[m.movement_number - 1] ?? m.movement_number}.`;
      const displayTitle = m.title
        .trim()
        .replace(
          new RegExp(`^${escapeRegExp(label)}\\s+`, "i"),
          ""
        );
      const startSeconds = runningSeconds;
      const durSec = m.duration_seconds ?? 0;
      runningSeconds += durSec;
      const sharePct =
        totalSec > 0 && durSec > 0 ? Math.round((durSec / totalSec) * 100) : null;
      const prevAttacca = idx > 0 && Boolean(initialMovements[idx - 1].attacca_next);
      return {
        movement: m,
        idx,
        label,
        displayTitle,
        startSeconds,
        sharePct,
        prevAttacca,
      };
    });
  }, [initialMovements]);

  function flashMov(movId: number, text: string) {
    setMovFeedback({ movId, text });
    setTimeout(() => {
      setMovFeedback((cur) => (cur?.movId === movId ? null : cur));
    }, 2600);
  }

  function handleListenMovement(
    label: string,
    displayTitle: string,
    startSeconds: number
  ) {
    if (hasYoutubeRecording) {
      const detail: OpusListenMovementDetail = {
        workId,
        label,
        title: displayTitle,
        startSeconds,
      };
      window.dispatchEvent(
        new CustomEvent<OpusListenMovementDetail>("opus:listen-movement", {
          detail,
        })
      );
      return;
    }

    const q = encodeURIComponent(
      [composerName, workTitle, label, displayTitle].filter(Boolean).join(" ")
    );
    window.open(
      `https://www.youtube.com/results?search_query=${q}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  async function handleToggleMovementRepertoire(m: WorkMovement) {
    if (!user) return;
    setActionBusyMovId(m.id);
    try {
      const existingStatus = trackedMovements[m.id];
      if (existingStatus) {
        await supabase
          .from("user_repertoire")
          .delete()
          .eq("user_id", user.id)
          .eq("movement_id", m.id);
        setTrackedMovements((prev) => {
          const next = { ...prev };
          delete next[m.id];
          return next;
        });
        flashMov(m.id, "Removed");
      } else {
        const { error } = await supabase.from("user_repertoire").insert({
          user_id: user.id,
          work_id: workId,
          movement_id: m.id,
          status: "learning",
          updated_at: new Date().toISOString(),
        });
        if (!error) {
          setTrackedMovements((prev) => ({ ...prev, [m.id]: "learning" }));
          flashMov(m.id, "Tracked in Studio");
        }
      }
    } finally {
      setActionBusyMovId(null);
    }
  }

  async function handleAddMovementToProgram(
    m: WorkMovement,
    programId: number,
    half: 1 | 2
  ) {
    if (!user) return;
    setActionBusyMovId(m.id);
    try {
      const { count } = await supabase
        .from("recital_program_items")
        .select("*", { count: "exact", head: true })
        .eq("program_id", programId)
        .eq("half", half);

      const durSec =
        m.duration_seconds && m.duration_seconds > 0 ? m.duration_seconds : null;
      const durMin = durSec ? Math.max(1, Math.round(durSec / 60)) : null;

      const { error } = await supabase.from("recital_program_items").insert({
        program_id: programId,
        user_id: user.id,
        work_id: workId,
        movement_id: m.id,
        half,
        position: (count ?? 0) + 1,
        custom_duration_minutes: durMin,
        custom_duration_seconds: durSec,
      });
      setOpenProgramMovId(null);
      if (!error) {
        flashMov(m.id, `Added to Half ${half === 1 ? "I" : "II"}`);
      }
    } finally {
      setActionBusyMovId(null);
    }
  }

  if (initialMovements.length === 0 && !isAdmin) {
    return null;
  }

  const totalSeconds = initialMovements.reduce(
    (sum, m) => sum + (m.duration_seconds ?? 0),
    0
  );
  const totalFormatted = formatDuration(totalSeconds);
  const totalMeasures = initialMovements.reduce(
    (sum, m) => sum + (m.measure_count ?? 0),
    0
  );
  const timedCount = initialMovements.filter(
    (m) => (m.duration_seconds ?? 0) > 0
  ).length;
  const showProportionBar =
    !editing && initialMovements.length >= 2 && timedCount >= 2 && totalSeconds > 0;

  const needsEnrichButton =
    initialMovements.length === 0 ||
    initialMovements.some(
      (m) => !m.duration_seconds || !m.key_signature || !m.time_signature || !m.notes
    );

  function addRow() {
    const nextIdx = rows.length;
    setRows((prev) => [
      ...prev,
      {
        tempId: `new-${Date.now()}-${nextIdx}`,
        label: `${ROMAN_NUMERALS[nextIdx] ?? nextIdx + 1}.`,
        title: "",
        tempo_marking: "",
        key_signature: "",
        time_signature: "",
        metronome_marking: "",
        duration_input: "",
        measure_count: "",
        attacca_next: false,
        notes: "",
      },
    ]);
  }

  function updateRow(tempId: string, patch: Partial<EditableMovementRow>) {
    setRows((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r))
    );
  }

  function removeRow(tempId: string) {
    setRows((prev) => prev.filter((r) => r.tempId !== tempId));
  }

  function moveRow(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    setRows((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      // Keep standard Roman numeral labels tidy when reordering
      return next.map((r, i) => ({
        ...r,
        label: ROMAN_SET.has(r.label.trim())
          ? `${ROMAN_NUMERALS[i] ?? i + 1}.`
          : r.label,
      }));
    });
  }

  async function handleSave() {
    setSaving(true);
    setErrorMsg(null);
    try {
      const cleaned = rows
        .map((r) => ({ ...r, title: r.title.trim() }))
        .filter((r) => r.title.length > 0);

      const { error: delErr } = await supabase
        .from("work_movements")
        .delete()
        .eq("work_id", workId);
      if (delErr) {
        setErrorMsg(delErr.message);
        return;
      }

      let sumSec = 0;
      if (cleaned.length > 0) {
        const insertPayload = cleaned.map((r, idx) => {
          const durSec = parseDurationInput(r.duration_input);
          if (durSec) sumSec += durSec;
          const meas = r.measure_count.trim()
            ? parseInt(r.measure_count.trim(), 10)
            : null;
          return {
            work_id: workId,
            movement_number: idx + 1,
            label: r.label.trim() || `${ROMAN_NUMERALS[idx] ?? idx + 1}.`,
            title: r.title,
            tempo_marking: r.tempo_marking.trim() || null,
            key_signature: r.key_signature.trim() || null,
            time_signature: r.time_signature.trim() || null,
            metronome_marking: r.metronome_marking.trim() || null,
            duration_seconds: durSec,
            measure_count:
              meas && Number.isFinite(meas) && meas > 0 ? meas : null,
            attacca_next: r.attacca_next,
            notes: r.notes.trim() || null,
          };
        });

        const { error: insErr } = await supabase
          .from("work_movements")
          .insert(insertPayload);
        if (insErr) {
          setErrorMsg(insErr.message);
          return;
        }
      }

      const workPatch: {
        movements_count: number | null;
        duration_minutes?: number;
      } = {
        movements_count: cleaned.length > 0 ? cleaned.length : null,
      };
      if (sumSec >= 60) {
        workPatch.duration_minutes = Math.round(sumSec / 60);
      }
      await supabase.from("works").update(workPatch).eq("id", workId);

      setEditing(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleAutoFetchMovements() {
    setAutoFetching(true);
    setAutoFetchNote(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setAutoFetchNote("Admin session expired.");
        return;
      }
      const res = await fetch("/api/admin/enrich-work", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ workId }),
      });
      const json = (await res.json()) as {
        error?: string;
        updatedFields?: string[];
        sources?: string[];
      };
      if (!res.ok) {
        setAutoFetchNote(json.error || "Failed to enrich movements.");
        return;
      }
      const updated = json.updatedFields ?? [];
      if (updated.length > 0) {
        setAutoFetchNote(`Enriched: ${updated.join(", ")}`);
        router.refresh();
      } else {
        setAutoFetchNote("All available movement details are already filled.");
      }
    } catch {
      setAutoFetchNote("Network error while enriching movements.");
    } finally {
      setAutoFetching(false);
    }
  }

  function renderDictionaryText(text: string, scopeKey: string) {
    const segments = tokenizeMusicalText(text, termMatcher);
    return segments.map((seg, i) => {
      if (!seg.term) {
        return <Fragment key={`${scopeKey}-t-${i}`}>{seg.text}</Fragment>;
      }
      const term = seg.term;
      const popoverKey = `${scopeKey}-m-${i}-${term.slug}`;
      const isOpen = openTerm?.key === popoverKey;

      return (
        <span key={popoverKey} className="relative inline-block">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpenTerm((cur) =>
                cur?.key === popoverKey ? null : { key: popoverKey, term }
              );
            }}
            className="inline underline decoration-dotted decoration-[#9a7432]/65 dark:decoration-[#d4af6a]/65 underline-offset-4 hover:text-[#9a7432] dark:hover:text-[#d4af6a] transition-colors cursor-pointer text-left"
            title={`${term.term}: ${term.short_definition}`}
          >
            {seg.text}
          </button>

          {isOpen && (
            <div
              role="dialog"
              aria-label={`Music dictionary: ${term.term}`}
              onClick={(e) => e.stopPropagation()}
              className="absolute left-0 top-full mt-2 z-50 w-72 sm:w-80 rounded-xl bg-white dark:bg-[#1e1b17] border border-stone-200 dark:border-[#d4af6a]/30 shadow-2xl p-3.5 text-left not-italic font-sans"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-serif font-bold text-sm text-stone-900 dark:text-[#f3efe6]">
                      {term.term}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-[#9a7432] dark:text-[#d4af6a] border border-amber-200/70 dark:border-amber-800/50">
                      {term.category}
                    </span>
                  </div>
                  {(term.language || term.pronunciation) && (
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                      {term.language}
                      {term.pronunciation ? ` · /${term.pronunciation}/` : ""}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setOpenTerm(null)}
                  className="p-0.5 rounded text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer shrink-0"
                  aria-label="Close definition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-stone-700 dark:text-stone-300">
                {term.short_definition}
              </p>

              <div className="mt-2.5 pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[10px] text-stone-400">
                  <BookOpen className="w-3 h-3" />
                  Opus Dictionary
                </span>
                <Link
                  href={`/dictionary/${term.slug}`}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                >
                  Full entry
                  <ArrowUpRight className="w-3 h-3" />
                </Link>
              </div>
            </div>
          )}
        </span>
      );
    });
  }

  const attaccaTerm = termMatcher.bySlug.get("attacca");

  return (
    <section
      ref={sectionContainerRef}
      className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 shadow-sm"
    >
      {/* Section Header */}
      <div className="px-5 sm:px-6 py-4 border-b border-stone-200/80 dark:border-stone-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
            <ListMusic className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
            Movements &amp; Sections
          </h2>
          {initialMovements.length > 0 && (
            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/90 dark:border-stone-800 text-stone-600 dark:text-stone-300">
              {initialMovements.length}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {totalFormatted && !editing && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 text-xs font-mono text-stone-700 dark:text-stone-300">
              <Clock className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
              <span>{totalFormatted}</span>
              {totalMeasures > 0 && (
                <span className="text-stone-400 dark:text-stone-500 border-l border-stone-200 dark:border-stone-700 pl-1.5">
                  {totalMeasures.toLocaleString()} mm.
                </span>
              )}
            </span>
          )}

          {isAdmin && !editing && needsEnrichButton && (
            <button
              type="button"
              disabled={autoFetching}
              onClick={handleAutoFetchMovements}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/40 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-900/50 cursor-pointer disabled:opacity-60 transition-colors"
            >
              {autoFetching ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              {autoFetching
                ? "Enriching..."
                : initialMovements.length === 0
                  ? "Auto-Fetch Movements"
                  : "Enrich Details"}
            </button>
          )}

          {isAdmin && !editing && (
            <button
              type="button"
              onClick={() => {
                if (rows.length === 0) addRow();
                setEditing(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] cursor-pointer transition-colors"
            >
              <Pencil className="w-3 h-3" />
              {initialMovements.length > 0 ? "Edit Movements" : "Add Movements"}
            </button>
          )}
        </div>
      </div>

      {autoFetchNote && !editing && (
        <div className="px-6 py-2 bg-[#faf8f4] dark:bg-[#141210] border-b border-stone-100 dark:border-stone-800/80 text-xs text-stone-600 dark:text-stone-300 flex items-center justify-between gap-2">
          <span>{autoFetchNote}</span>
          <button
            type="button"
            onClick={() => setAutoFetchNote(null)}
            className="text-stone-400 hover:text-stone-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {editing ? (
        <div className="p-5 space-y-3">
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Enter movement durations as <code className="font-mono">mm:ss</code>{" "}
            (e.g. <code className="font-mono">10:11</code>). Use the arrows to
            reorder movements. Saving automatically updates movement count and
            total work duration.
          </p>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2.5">
            {rows.map((r, idx) => (
              <div
                key={r.tempId}
                className="p-3 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 space-y-2"
              >
                <div className="flex items-center gap-2">
                  {/* Reorder Up/Down */}
                  <div className="flex flex-col gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveRow(idx, -1)}
                      className="p-0.5 rounded border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-[#9a7432] dark:hover:text-[#d4af6a] disabled:opacity-30 cursor-pointer disabled:cursor-default"
                      title="Move up"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === rows.length - 1}
                      onClick={() => moveRow(idx, 1)}
                      className="p-0.5 rounded border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-[#9a7432] dark:hover:text-[#d4af6a] disabled:opacity-30 cursor-pointer disabled:cursor-default"
                      title="Move down"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="grid grid-cols-12 gap-2 flex-1">
                    <input
                      type="text"
                      value={r.label}
                      onChange={(e) =>
                        updateRow(r.tempId, { label: e.target.value })
                      }
                      placeholder={`${ROMAN_NUMERALS[idx] ?? idx + 1}.`}
                      className="col-span-3 sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-mono text-stone-900 dark:text-stone-100"
                      title="Label (e.g. I., Act I Scene 1)"
                    />
                    <input
                      type="text"
                      value={r.title}
                      onChange={(e) =>
                        updateRow(r.tempId, { title: e.target.value })
                      }
                      placeholder="Movement title / tempo (e.g. Allegro con brio)"
                      className="col-span-9 sm:col-span-7 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100"
                    />
                    <input
                      type="text"
                      value={r.duration_input}
                      onChange={(e) =>
                        updateRow(r.tempId, { duration_input: e.target.value })
                      }
                      placeholder="mm:ss"
                      className="col-span-9 sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-mono text-stone-900 dark:text-stone-100"
                      title="Duration (mm:ss)"
                    />
                    <button
                      type="button"
                      onClick={() => removeRow(r.tempId)}
                      className="col-span-3 sm:col-span-1 flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-400 hover:text-red-500 cursor-pointer"
                      title="Remove movement"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center pl-7">
                  <input
                    type="text"
                    value={r.key_signature}
                    onChange={(e) =>
                      updateRow(r.tempId, { key_signature: e.target.value })
                    }
                    placeholder="Key (e.g. C minor)"
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px] text-stone-900 dark:text-stone-100"
                  />
                  <input
                    type="text"
                    value={r.time_signature}
                    onChange={(e) =>
                      updateRow(r.tempId, { time_signature: e.target.value })
                    }
                    placeholder="Meter (e.g. 2/4)"
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px] font-mono text-stone-900 dark:text-stone-100"
                  />
                  <input
                    type="text"
                    value={r.metronome_marking}
                    onChange={(e) =>
                      updateRow(r.tempId, {
                        metronome_marking: e.target.value,
                      })
                    }
                    placeholder="Metronome (𝅗𝅥 = 108)"
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px] font-mono text-stone-900 dark:text-stone-100"
                  />
                  <input
                    type="number"
                    value={r.measure_count}
                    onChange={(e) =>
                      updateRow(r.tempId, { measure_count: e.target.value })
                    }
                    placeholder="Measures"
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px] font-mono text-stone-900 dark:text-stone-100"
                  />
                  <label className="flex items-center gap-1.5 text-[11px] text-stone-600 dark:text-stone-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={r.attacca_next}
                      onChange={(e) =>
                        updateRow(r.tempId, { attacca_next: e.target.checked })
                      }
                    />
                    Attacca →
                  </label>
                </div>

                <div className="pl-7">
                  <input
                    type="text"
                    value={r.notes}
                    onChange={(e) =>
                      updateRow(r.tempId, { notes: e.target.value })
                    }
                    placeholder="Form & character note (e.g. Sonata form · Built on the iconic four-note fate motif)"
                    className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px] text-stone-700 dark:text-stone-300"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Movement
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditing(false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs text-stone-600 dark:text-stone-300 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                Save Movements
              </button>
            </div>
          </div>
        </div>
      ) : initialMovements.length === 0 ? (
        <div className="px-6 py-5 text-xs text-stone-500 dark:text-stone-400">
          No individual movements cataloged yet. Click{" "}
          <strong>Add Movements</strong> above (or <strong>Enrich</strong> in
          the work header) to populate movements and individual lengths.
        </div>
      ) : (
        <div>
          {/* Proportional Duration Architecture Bar */}
          {showProportionBar && (
            <div className="px-5 sm:px-6 pt-4 pb-3 border-b border-stone-100 dark:border-stone-800/80 bg-[#faf8f4]/50 dark:bg-[#141210]/45">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-semibold text-stone-400 dark:text-stone-500 mb-2">
                <span>Architectural Proportion</span>
                <span className="font-normal normal-case tracking-normal text-stone-500 dark:text-stone-400">
                  Hover segments or click underlined terms for dictionary notes
                </span>
              </div>

              <div className="flex items-stretch h-10 rounded-xl p-1 bg-stone-100/90 dark:bg-[#11100e] border border-stone-200/80 dark:border-stone-800/90">
                {enrichedMovements.map((item) => {
                  const m = item.movement;
                  const durSec = m.duration_seconds ?? 0;
                  const rawPct =
                    durSec > 0 ? (durSec / totalSeconds) * 100 : 100 / enrichedMovements.length;
                  const tone = SEGMENT_TONES[item.idx % SEGMENT_TONES.length];
                  const isHighlighted =
                    hoveredMovId === m.id || focusedMovId === m.id;
                  const durText = formatDuration(m.duration_seconds);
                  const nextLinked = Boolean(m.attacca_next) && item.idx < enrichedMovements.length - 1;
                  const prevLinked = item.prevAttacca;

                  const roundedClasses =
                    prevLinked && nextLinked
                      ? "rounded-none"
                      : prevLinked
                        ? "rounded-r-lg rounded-l-none"
                        : nextLinked
                          ? "rounded-l-lg rounded-r-none"
                          : "rounded-lg";

                  return (
                    <Fragment key={`seg-${m.id}`}>
                      <button
                        type="button"
                        onMouseEnter={() => setHoveredMovId(m.id)}
                        onMouseLeave={() => setHoveredMovId(null)}
                        onClick={() => {
                          setFocusedMovId((cur) => (cur === m.id ? null : m.id));
                          const el = document.getElementById(`movement-row-${m.id}`);
                          el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                        }}
                        style={{
                          flexGrow: Math.max(rawPct, 6),
                          flexBasis: 0,
                        }}
                        title={`${item.label} ${item.displayTitle}${
                          m.key_signature ? ` · ${m.key_signature}` : ""
                        }${durText ? ` · ${durText}` : ""}${
                          item.sharePct != null ? ` (${item.sharePct}%)` : ""
                        } · starts ~${formatTimestamp(item.startSeconds)}`}
                        className={`relative flex items-center justify-center gap-1.5 px-2 overflow-hidden transition-all duration-150 cursor-pointer ${roundedClasses} ${
                          isHighlighted ? tone.active : tone.bg
                        } ${!nextLinked && item.idx < enrichedMovements.length - 1 ? "mr-1" : ""}`}
                      >
                        <span className="font-serif font-bold text-xs text-stone-900 dark:text-[#f3efe6] shrink-0">
                          {item.label}
                        </span>
                        {durText && rawPct >= 11 && (
                          <span className="font-mono text-[11px] text-stone-700 dark:text-stone-200 hidden sm:inline shrink-0">
                            {durText}
                          </span>
                        )}
                        {item.sharePct != null && rawPct >= 20 && (
                          <span className="font-mono text-[10px] text-stone-500 dark:text-stone-400 hidden md:inline shrink-0">
                            {item.sharePct}%
                          </span>
                        )}
                      </button>

                      {/* Attacca golden seam bridge between joined movements */}
                      {nextLinked && (
                        <div
                          className="relative flex items-center justify-center w-0 z-10 pointer-events-none"
                          aria-hidden="true"
                        >
                          <span className="w-2.5 h-2.5 rounded-full bg-[#d4af6a] border-2 border-white dark:border-[#11100e] shadow-sm" />
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              </div>
            </div>
          )}

          {/* Structured Movement Rows */}
          <ol className="divide-y divide-stone-100 dark:divide-stone-800/70">
            {enrichedMovements.map((item) => {
              const m = item.movement;
              const dur = formatDuration(m.duration_seconds);
              const showTempo =
                m.tempo_marking &&
                m.tempo_marking.toLowerCase() !== m.title.toLowerCase() &&
                m.tempo_marking.toLowerCase() !== item.displayTitle.toLowerCase();
              const isHighlighted =
                hoveredMovId === m.id || focusedMovId === m.id;
              const tone = SEGMENT_TONES[item.idx % SEGMENT_TONES.length];
              const isTracked = Boolean(trackedMovements[m.id]);
              const attaccaKey = `attacca-${m.id}`;
              const hasMetaPills = Boolean(
                m.key_signature ||
                  m.time_signature ||
                  m.metronome_marking ||
                  m.measure_count ||
                  m.attacca_next
              );

              return (
                <li
                  key={m.id}
                  id={`movement-row-${m.id}`}
                  onMouseEnter={() => setHoveredMovId(m.id)}
                  onMouseLeave={() => setHoveredMovId(null)}
                  className={`relative px-5 sm:px-6 py-4 transition-colors ${
                    isHighlighted
                      ? "bg-[#faf6ec] dark:bg-[#231f19]"
                      : "hover:bg-[#faf8f4]/70 dark:hover:bg-[#201d19]/70"
                  }`}
                >
                  {/* Left active proportion indicator bar */}
                  <span
                    aria-hidden="true"
                    className={`absolute left-0 top-2 bottom-2 w-1 rounded-r-full transition-opacity duration-150 ${
                      tone.bar
                    } ${isHighlighted ? "opacity-100" : "opacity-0"}`}
                  />

                  {/* Vertical attacca connector line continuing from previous movement */}
                  {item.prevAttacca && (
                    <span
                      aria-hidden="true"
                      className="hidden sm:block absolute left-[2.65rem] top-0 h-4 w-px bg-gradient-to-b from-[#d4af6a] to-[#d4af6a]/40"
                    />
                  )}
                  {/* Vertical attacca connector line continuing to next movement */}
                  {m.attacca_next && (
                    <span
                      aria-hidden="true"
                      className="hidden sm:block absolute left-[2.65rem] bottom-0 h-4 w-px bg-gradient-to-b from-[#d4af6a]/40 to-[#d4af6a]"
                    />
                  )}

                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5">
                    {/* Left: Roman Medallion + Title + Notes + Musical Metadata Pills */}
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-colors mt-0.5 ${
                          isHighlighted
                            ? "bg-[#d4af6a]/20 border-[#9a7432]/50 dark:border-[#d4af6a]/50 text-[#9a7432] dark:text-[#e5c27b]"
                            : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200/80 dark:border-stone-800 text-[#9a7432] dark:text-[#d4af6a]"
                        }`}
                      >
                        <span className="font-serif font-bold text-sm">
                          {item.label}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        {/* Title + Tempo */}
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <h3 className="text-sm sm:text-[15px] font-semibold text-stone-900 dark:text-[#f3efe6] leading-snug">
                            {renderDictionaryText(
                              item.displayTitle,
                              `title-${m.id}`
                            )}
                          </h3>
                          {showTempo && m.tempo_marking && (
                            <span className="text-xs italic text-stone-500 dark:text-stone-400">
                              {renderDictionaryText(
                                m.tempo_marking,
                                `tempo-${m.id}`
                              )}
                            </span>
                          )}
                        </div>

                        {/* Scholarly Form / Character Note */}
                        {m.notes && (
                          <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                            {renderDictionaryText(m.notes, `note-${m.id}`)}
                          </p>
                        )}

                        {/* Compact Musical Metadata Pills */}
                        {hasMetaPills && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {m.key_signature && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 text-[11px] font-medium text-stone-700 dark:text-stone-300">
                                <Music2 className="w-2.5 h-2.5 text-[#9a7432] dark:text-[#d4af6a]" />
                                {m.key_signature}
                              </span>
                            )}
                            {m.time_signature && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 font-mono text-[11px] font-medium text-stone-600 dark:text-stone-300">
                                {m.time_signature}
                              </span>
                            )}
                            {m.metronome_marking && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 font-mono text-[11px] text-stone-600 dark:text-stone-300">
                                {m.metronome_marking}
                              </span>
                            )}
                            {m.measure_count && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 font-mono text-[11px] text-stone-500 dark:text-stone-400">
                                {m.measure_count} mm.
                              </span>
                            )}
                            {m.attacca_next && (
                              <span className="relative inline-block">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!attaccaTerm) return;
                                    setOpenTerm((cur) =>
                                      cur?.key === attaccaKey
                                        ? null
                                        : { key: attaccaKey, term: attaccaTerm }
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-300/70 dark:border-amber-700/60 text-[10px] uppercase tracking-wider font-semibold text-[#9a7432] dark:text-[#e5c27b] hover:bg-amber-100/80 dark:hover:bg-amber-900/50 transition-colors cursor-pointer"
                                  title="Proceeds immediately into the next movement without pause"
                                >
                                  attacca →
                                </button>
                                {openTerm?.key === attaccaKey && attaccaTerm && (
                                  <div
                                    role="dialog"
                                    aria-label="Music dictionary: Attacca"
                                    onClick={(e) => e.stopPropagation()}
                                    className="absolute left-0 top-full mt-2 z-50 w-72 rounded-xl bg-white dark:bg-[#1e1b17] border border-stone-200 dark:border-[#d4af6a]/30 shadow-2xl p-3.5 text-left"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div>
                                        <span className="font-serif font-bold text-sm text-stone-900 dark:text-[#f3efe6]">
                                          {attaccaTerm.term}
                                        </span>
                                        <p className="text-[11px] text-stone-500 dark:text-stone-400">
                                          {attaccaTerm.language}
                                          {attaccaTerm.pronunciation
                                            ? ` · /${attaccaTerm.pronunciation}/`
                                            : ""}
                                        </p>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setOpenTerm(null)}
                                        className="text-stone-400 hover:text-stone-600 cursor-pointer"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    <p className="mt-2 text-xs leading-relaxed text-stone-700 dark:text-stone-300">
                                      {attaccaTerm.short_definition}
                                    </p>
                                    <div className="mt-2.5 pt-2 border-t border-stone-100 dark:border-stone-800 flex justify-end">
                                      <Link
                                        href={`/dictionary/${attaccaTerm.slug}`}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                                      >
                                        Full entry
                                        <ArrowUpRight className="w-3 h-3" />
                                      </Link>
                                    </div>
                                  </div>
                                )}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Duration + Direct Listen + Clear Labeled Studio Actions */}
                    <div className="flex flex-wrap items-center justify-between md:justify-end gap-2.5 pl-12 md:pl-0 shrink-0">
                      {dur && (
                        <div className="flex items-baseline gap-1.5 mr-1 text-right">
                          <span className="font-mono text-sm font-semibold text-stone-900 dark:text-[#f3efe6]">
                            {dur}
                          </span>
                          {item.sharePct != null && (
                            <span className="font-mono text-[10px] text-stone-400 dark:text-stone-500">
                              {item.sharePct}%
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 relative">
                        {movFeedback?.movId === m.id && (
                          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mr-1 whitespace-nowrap">
                            {movFeedback.text}
                          </span>
                        )}

                        {/* Direct Listen / Seek Button */}
                        <button
                          type="button"
                          onClick={() =>
                            handleListenMovement(
                              item.label,
                              item.displayTitle,
                              item.startSeconds
                            )
                          }
                          title={
                            hasYoutubeRecording
                              ? `Jump inline player to ${item.label} (~${formatTimestamp(
                                  item.startSeconds
                                )})`
                              : `Listen to ${item.label} ${item.displayTitle} on YouTube`
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700/90 bg-[#faf8f4] dark:bg-[#141210] text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] hover:text-[#9a7432] dark:hover:text-[#d4af6a] transition-colors cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current text-[#9a7432] dark:text-[#d4af6a]" />
                          <span>Listen</span>
                          {!hasYoutubeRecording && (
                            <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                          )}
                        </button>

                        {user && (
                          <>
                            <button
                              type="button"
                              disabled={actionBusyMovId === m.id}
                              onClick={() => handleToggleMovementRepertoire(m)}
                              title={
                                isTracked
                                  ? "Tracked in My Studio (click to remove)"
                                  : "Track this movement in My Studio"
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                isTracked
                                  ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                                  : "border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:text-[#9a7432] dark:hover:text-[#d4af6a] hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                              }`}
                            >
                              {isTracked ? (
                                <BookmarkCheck className="w-3.5 h-3.5" />
                              ) : (
                                <BookmarkPlus className="w-3.5 h-3.5" />
                              )}
                              <span className="hidden sm:inline">
                                {isTracked ? "Tracked" : "Track"}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={actionBusyMovId === m.id}
                              onClick={() =>
                                setOpenProgramMovId((cur) =>
                                  cur === m.id ? null : m.id
                                )
                              }
                              title="Add this movement to a Recital Program"
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                openProgramMovId === m.id
                                  ? "bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-[#9a7432] dark:text-[#d4af6a]"
                                  : "border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:text-[#9a7432] dark:hover:text-[#d4af6a] hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                              }`}
                            >
                              <ListPlus className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Program</span>
                            </button>

                            {openProgramMovId === m.id && (
                              <div className="absolute right-0 top-full mt-1.5 w-60 bg-white dark:bg-[#1f1c18] rounded-xl border border-stone-200 dark:border-stone-700 shadow-xl z-40 p-2 space-y-1.5">
                                <div className="flex items-center justify-between px-1 pb-1 border-b border-stone-100 dark:border-stone-800">
                                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                                    Add {item.label} {dur ? `(${dur})` : ""}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setOpenProgramMovId(null)}
                                    className="text-stone-400 hover:text-stone-600 cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                                {programs.length === 0 ? (
                                  <div className="p-1.5 text-xs text-stone-500 dark:text-stone-400 space-y-1.5">
                                    <p>No recital programs yet.</p>
                                    <Link
                                      href="/studio"
                                      className="inline-block font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                                    >
                                      Create one in My Studio →
                                    </Link>
                                  </div>
                                ) : (
                                  programs.map((prog) => (
                                    <div
                                      key={prog.id}
                                      className="p-2 rounded-lg bg-[#faf8f4] dark:bg-[#141210] space-y-1.5"
                                    >
                                      <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                                        {prog.title}
                                      </p>
                                      <div className="flex gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleAddMovementToProgram(
                                              m,
                                              prog.id,
                                              1
                                            )
                                          }
                                          className="flex-1 py-1 text-[11px] font-medium rounded-md bg-white dark:bg-[#23201c] border border-stone-200 dark:border-stone-700 hover:border-[#d4af6a] cursor-pointer"
                                        >
                                          + Half I
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleAddMovementToProgram(
                                              m,
                                              prog.id,
                                              2
                                            )
                                          }
                                          className="flex-1 py-1 text-[11px] font-medium rounded-md bg-white dark:bg-[#23201c] border border-stone-200 dark:border-stone-700 hover:border-[#d4af6a] cursor-pointer"
                                        >
                                          + Half II
                                        </button>
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}

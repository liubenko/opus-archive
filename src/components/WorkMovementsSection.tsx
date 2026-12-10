"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Clock,
  ListMusic,
  ListPlus,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type { RecitalProgram, WorkMovement } from "@/types/database";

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

function formatDuration(seconds: number | null | undefined): string | null {
  if (!seconds || seconds <= 0) return null;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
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
}

interface WorkMovementsSectionProps {
  workId: number;
  initialMovements: WorkMovement[];
}

export function WorkMovementsSection({
  workId,
  initialMovements,
}: WorkMovementsSectionProps) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoFetching, setAutoFetching] = useState(false);
  const [autoFetchNote, setAutoFetchNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Per-movement Repertoire & Program actions
  const [trackedMovements, setTrackedMovements] = useState<Record<number, string>>({});
  const [programs, setPrograms] = useState<RecitalProgram[]>([]);
  const [openProgramMovId, setOpenProgramMovId] = useState<number | null>(null);
  const [actionBusyMovId, setActionBusyMovId] = useState<number | null>(null);
  const [movFeedback, setMovFeedback] = useState<{ movId: number; text: string } | null>(null);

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
      }))
    );
  }, [initialMovements]);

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

  function flashMov(movId: number, text: string) {
    setMovFeedback({ movId, text });
    setTimeout(() => {
      setMovFeedback((cur) => (cur?.movId === movId ? null : cur));
    }, 2600);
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
          flashMov(m.id, "Saved to Studio");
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

      const durSec = m.duration_seconds && m.duration_seconds > 0 ? m.duration_seconds : null;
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
      },
    ]);
  }

  function updateRow(
    tempId: string,
    patch: Partial<EditableMovementRow>
  ) {
    setRows((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r))
    );
  }

  function removeRow(tempId: string) {
    setRows((prev) => prev.filter((r) => r.tempId !== tempId));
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
            measure_count: meas && Number.isFinite(meas) && meas > 0 ? meas : null,
            attacca_next: r.attacca_next,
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

      // Sync work.movements_count & auto-sum work.duration_minutes if durations were entered
      const workPatch: { movements_count: number | null; duration_minutes?: number } = {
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
        setAutoFetchNote(json.error || "Failed to fetch movements.");
        return;
      }
      const updated = json.updatedFields ?? [];
      if (updated.length > 0) {
        setAutoFetchNote(`Fetched: ${updated.join(", ")}`);
        router.refresh();
      } else {
        setAutoFetchNote("No additional movement durations found.");
      }
    } catch {
      setAutoFetchNote("Network error while fetching movements.");
    } finally {
      setAutoFetching(false);
    }
  }

  return (
    <section className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90">
      <div className="px-6 py-4 border-b border-stone-200/80 dark:border-stone-800/80 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
          <ListMusic className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
          Movements &amp; Sections{" "}
          {initialMovements.length > 0 && `(${initialMovements.length})`}
        </h2>

        <div className="flex items-center gap-3">
          {totalFormatted && !editing && (
            <span className="inline-flex items-center gap-1 text-xs font-mono text-stone-500 dark:text-stone-400">
              <Clock className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
              Total {totalFormatted}
            </span>
          )}

          {isAdmin &&
            !editing &&
            (initialMovements.length === 0 ||
              initialMovements.some((m) => !m.duration_seconds)) && (
              <button
                type="button"
                disabled={autoFetching}
                onClick={handleAutoFetchMovements}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/40 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-900/50 cursor-pointer disabled:opacity-60"
              >
                {autoFetching ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                {autoFetching
                  ? "Fetching..."
                  : initialMovements.length === 0
                    ? "Auto-Fetch Movements"
                    : "Fetch Lengths"}
              </button>
            )}

          {isAdmin && !editing && (
            <button
              type="button"
              onClick={() => {
                if (rows.length === 0) addRow();
                setEditing(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] cursor-pointer"
            >
              <Pencil className="w-3 h-3" />
              {initialMovements.length > 0 ? "Edit Movements" : "Add Movements"}
            </button>
          )}
        </div>
      </div>

      {autoFetchNote && !editing && (
        <div className="px-6 py-2 bg-[#faf8f4] dark:bg-[#141210] border-b border-stone-100 dark:border-stone-800/80 text-xs text-stone-600 dark:text-stone-300">
          {autoFetchNote}
        </div>
      )}

      {editing ? (
        <div className="p-5 space-y-3">
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Enter individual movement lengths as <code className="font-mono">mm:ss</code>{" "}
            (e.g. <code className="font-mono">12:30</code>) or seconds. Saving
            automatically updates the movement count and total work duration.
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
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={r.label}
                    onChange={(e) => updateRow(r.tempId, { label: e.target.value })}
                    placeholder={`${ROMAN_NUMERALS[idx] ?? idx + 1}.`}
                    className="col-span-3 sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-mono text-stone-900 dark:text-stone-100"
                    title="Label (e.g. I., Act I Scene 1)"
                  />
                  <input
                    type="text"
                    value={r.title}
                    onChange={(e) => updateRow(r.tempId, { title: e.target.value })}
                    placeholder="Movement title / tempo (e.g. Allegro moderato)"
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

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center">
                  <input
                    type="text"
                    value={r.key_signature}
                    onChange={(e) =>
                      updateRow(r.tempId, { key_signature: e.target.value })
                    }
                    placeholder="Key (e.g. D major)"
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px] text-stone-900 dark:text-stone-100"
                  />
                  <input
                    type="text"
                    value={r.time_signature}
                    onChange={(e) =>
                      updateRow(r.tempId, { time_signature: e.target.value })
                    }
                    placeholder="Time (e.g. 4/4)"
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[11px] font-mono text-stone-900 dark:text-stone-100"
                  />
                  <input
                    type="text"
                    value={r.metronome_marking}
                    onChange={(e) =>
                      updateRow(r.tempId, { metronome_marking: e.target.value })
                    }
                    placeholder="Metronome (♩=112)"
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
          <strong>Add Movements</strong> above (or <strong>Enrich</strong> in the
          work header) to populate movements and individual lengths.
        </div>
      ) : (
        <ol className="divide-y divide-stone-100 dark:divide-stone-800/80">
          {initialMovements.map((m) => {
            const label =
              m.label ||
              `${ROMAN_NUMERALS[m.movement_number - 1] ?? m.movement_number}.`;
            // Strip redundant leading Roman/Arabic prefix if title already repeats the label (e.g. "I. Allegro" under label "I.")
            const displayTitle = m.title
              .trim()
              .replace(
                new RegExp(
                  `^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`,
                  "i"
                ),
                ""
              );
            const dur = formatDuration(m.duration_seconds);
            const showTempo =
              m.tempo_marking &&
              m.tempo_marking.toLowerCase() !== m.title.toLowerCase() &&
              m.tempo_marking.toLowerCase() !== displayTitle.toLowerCase();

              return (
              <li
                key={m.id}
                className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-[#faf8f4]/60 dark:hover:bg-[#221f1b]/60 transition-colors"
              >
                <div className="flex items-baseline gap-3 min-w-0">
                  <span className="font-serif font-semibold text-xs text-[#9a7432] dark:text-[#d4af6a] min-w-[2rem] shrink-0">
                    {label}
                  </span>
                  <div className="min-w-0">
                    <span className="text-sm font-medium text-stone-900 dark:text-stone-100">
                      {displayTitle}
                    </span>
                    {showTempo && (
                      <span className="ml-2 text-xs italic text-stone-500 dark:text-stone-400">
                        {m.tempo_marking}
                      </span>
                    )}
                    {m.attacca_next && (
                      <span className="ml-2 text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-[#9a7432] dark:text-[#d4af6a]">
                        attacca →
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3 text-xs text-stone-500 dark:text-stone-400 shrink-0">
                  {m.key_signature && <span>{m.key_signature}</span>}
                  {m.time_signature && (
                    <span className="font-mono text-[11px]">
                      {m.time_signature}
                    </span>
                  )}
                  {m.metronome_marking && (
                    <span className="font-mono text-[11px] hidden sm:inline">
                      {m.metronome_marking}
                    </span>
                  )}
                  {m.measure_count && (
                    <span className="font-mono text-[11px] hidden md:inline">
                      {m.measure_count} mm.
                    </span>
                  )}
                  {dur && (
                    <span className="font-mono font-semibold text-stone-800 dark:text-stone-200">
                      {dur}
                    </span>
                  )}

                  {user && (
                    <div className="flex items-center gap-1 pl-1 relative">
                      {movFeedback?.movId === m.id && (
                        <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 mr-1 whitespace-nowrap">
                          {movFeedback.text}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={actionBusyMovId === m.id}
                        onClick={() => handleToggleMovementRepertoire(m)}
                        title={
                          trackedMovements[m.id]
                            ? "Tracked in My Studio (click to remove)"
                            : "Track this movement in My Studio"
                        }
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                          trackedMovements[m.id]
                            ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                            : "border-stone-200 dark:border-stone-800 text-stone-400 hover:text-[#9a7432] dark:hover:text-[#d4af6a] hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                        }`}
                      >
                        {trackedMovements[m.id] ? (
                          <BookmarkCheck className="w-3.5 h-3.5" />
                        ) : (
                          <BookmarkPlus className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={actionBusyMovId === m.id}
                        onClick={() =>
                          setOpenProgramMovId((cur) => (cur === m.id ? null : m.id))
                        }
                        title="Add this movement to a Recital Program"
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                          openProgramMovId === m.id
                            ? "bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-[#9a7432] dark:text-[#d4af6a]"
                            : "border-stone-200 dark:border-stone-800 text-stone-400 hover:text-[#9a7432] dark:hover:text-[#d4af6a] hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                        }`}
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>

                      {openProgramMovId === m.id && (
                        <div className="absolute right-0 top-full mt-1.5 w-60 bg-white dark:bg-[#1f1c18] rounded-xl border border-stone-200 dark:border-stone-700 shadow-xl z-40 p-2 space-y-1.5">
                          <div className="flex items-center justify-between px-1 pb-1 border-b border-stone-100 dark:border-stone-800">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                              Add {label} {dur ? `(${dur})` : ""}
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
                                      handleAddMovementToProgram(m, prog.id, 1)
                                    }
                                    className="flex-1 py-1 text-[11px] font-medium rounded-md bg-white dark:bg-[#23201c] border border-stone-200 dark:border-stone-700 hover:border-[#d4af6a] cursor-pointer"
                                  >
                                    + Half I
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleAddMovementToProgram(m, prog.id, 2)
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
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

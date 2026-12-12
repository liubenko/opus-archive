"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Loader2,
  Music2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type {
  Instrument,
  WorkInstrumentationWithInstrument,
} from "@/types/database";

const ROLE_OPTIONS = [
  { value: "solo", label: "Solo" },
  { value: "ensemble", label: "Ensemble" },
  { value: "orchestral", label: "Orchestra" },
  { value: "obligato", label: "Obligato" },
  { value: "optional", label: "Optional" },
] as const;

const FAMILY_LABELS: Record<string, string> = {
  strings: "Strings",
  keyboard: "Keyboard",
  woodwinds: "Woodwinds",
  brass: "Brass",
  plucked: "Plucked",
  percussion: "Percussion",
  voice: "Voice & Choir",
  ensemble: "Ensembles",
};

interface DraftRow {
  instrument_id: number;
  role: string;
  quantity: number;
  doubling_notes: string;
}

interface WorkInstrumentationSectionProps {
  workId: number;
  rawInstrumentation: string | null;
  initialRows: WorkInstrumentationWithInstrument[];
  fullWidth?: boolean;
  /** Render without its own card chrome (used inside the work hero). */
  flat?: boolean;
}

function buildSummaryText(
  rows: DraftRow[],
  instrumentsById: Map<number, Instrument>
): string {
  return rows
    .map((r) => {
      const inst = instrumentsById.get(r.instrument_id);
      if (!inst) return null;
      const qtyPrefix = r.quantity > 1 ? `${r.quantity}× ` : "";
      const rolePrefix = r.role === "solo" ? "Solo " : "";
      const note = r.doubling_notes.trim() ? ` (${r.doubling_notes.trim()})` : "";
      return `${rolePrefix}${qtyPrefix}${inst.name}${note}`;
    })
    .filter(Boolean)
    .join(", ");
}

export function WorkInstrumentationSection({
  workId,
  rawInstrumentation,
  initialRows,
  fullWidth = false,
  flat = false,
}: WorkInstrumentationSectionProps) {
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allInstruments, setAllInstruments] = useState<Instrument[]>([]);
  const [rows, setRows] = useState<WorkInstrumentationWithInstrument[]>(initialRows);
  const [drafts, setDrafts] = useState<DraftRow[]>([]);

  useEffect(() => {
    setRows(initialRows);
  }, [initialRows]);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      setIsAdmin(session?.user?.app_metadata?.role === "admin");
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsAdmin(session?.user?.app_metadata?.role === "admin");
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function openEditor() {
    setError(null);
    if (allInstruments.length === 0) {
      const { data } = await supabase
        .from("instruments")
        .select("*")
        .order("sort_order", { ascending: true });
      setAllInstruments((data ?? []) as Instrument[]);
    }
    setDrafts(
      rows.map((r) => ({
        instrument_id: r.instrument_id,
        role: r.role,
        quantity: r.quantity,
        doubling_notes: r.doubling_notes ?? "",
      }))
    );
    setEditing(true);
  }

  function addDraftRow() {
    const firstId = allInstruments[0]?.id ?? 1;
    setDrafts((prev) => [
      ...prev,
      { instrument_id: firstId, role: "ensemble", quantity: 1, doubling_notes: "" },
    ]);
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      // Deduplicate by (instrument_id, role)
      const seen = new Set<string>();
      const cleanDrafts: DraftRow[] = [];
      for (const d of drafts) {
        const key = `${d.instrument_id}:${d.role}`;
        if (seen.has(key)) continue;
        seen.add(key);
        cleanDrafts.push({
          ...d,
          quantity: Math.max(1, Math.min(99, Number(d.quantity) || 1)),
        });
      }

      const { error: delErr } = await supabase
        .from("work_instrumentation")
        .delete()
        .eq("work_id", workId);
      if (delErr) {
        setError(delErr.message);
        return;
      }

      if (cleanDrafts.length > 0) {
        const payload = cleanDrafts.map((d, idx) => ({
          work_id: workId,
          instrument_id: d.instrument_id,
          role: d.role,
          quantity: d.quantity,
          doubling_notes: d.doubling_notes.trim() || null,
          chair_order: d.role === "solo" ? idx + 1 : 50 + idx,
        }));
        const { error: insErr } = await supabase
          .from("work_instrumentation")
          .insert(payload);
        if (insErr) {
          setError(insErr.message);
          return;
        }
      }

      // Sync raw text if it was empty so search & cards stay helpful
      if (!rawInstrumentation && cleanDrafts.length > 0) {
        const byId = new Map(allInstruments.map((i) => [i.id, i]));
        const summary = buildSummaryText(cleanDrafts, byId);
        if (summary) {
          await supabase
            .from("works")
            .update({ instrumentation: summary })
            .eq("id", workId);
        }
      }

      const { data: fresh } = await supabase
        .from("work_instrumentation")
        .select("*, instruments(*)")
        .eq("work_id", workId)
        .order("chair_order", { ascending: true });
      setRows((fresh ?? []) as WorkInstrumentationWithInstrument[]);
      setEditing(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  if (!rawInstrumentation && rows.length === 0 && !isAdmin) {
    return null;
  }

  // Group instruments by family for <optgroup> in editor
  const groupedInstruments = allInstruments.reduce<Record<string, Instrument[]>>(
    (acc, inst) => {
      (acc[inst.family] ??= []).push(inst);
      return acc;
    },
    {}
  );

  return (
    <div
      className={
        flat
          ? "space-y-2.5"
          : `p-4 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800/70 space-y-2.5 ${
              fullWidth ? "md:col-span-2" : ""
            }`
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1.5">
          <Music2 className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
          Instrumentation &amp; Scoring
        </span>
        {isAdmin && !editing && (
          <button
            type="button"
            onClick={openEditor}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1f1c18] text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
          >
            <Pencil className="w-3 h-3" />
            {rows.length > 0 ? "Edit Scoring" : "Add Instruments"}
          </button>
        )}
      </div>

      {!editing ? (
        <div className="space-y-2">
          {rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {rows.map((row) => {
                const inst = row.instruments;
                if (!inst) return null;
                const isSolo = row.role === "solo";
                return (
                  <Link
                    key={row.id}
                    href={`/works?instrument=${encodeURIComponent(inst.slug)}`}
                    title={`Filter catalog by ${inst.name}`}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                      isSolo
                        ? "bg-amber-50/90 dark:bg-amber-950/40 border-amber-300/80 dark:border-[#d4af6a]/40 text-amber-900 dark:text-[#e9cf98] hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                        : "bg-white dark:bg-white/[0.03] border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                    }`}
                  >
                    {isSolo && (
                      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[#9a7432] dark:bg-[#d4af6a]" />
                    )}
                    <span>
                      {row.quantity > 1 ? `${row.quantity} × ` : ""}
                      {isSolo ? `Solo ${inst.name.toLowerCase()}` : inst.name}
                    </span>
                    {row.doubling_notes && (
                      <span className="text-[10px] text-stone-500 dark:text-stone-400">
                        ({row.doubling_notes})
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          )}

          {rawInstrumentation && !(flat && rows.length > 0) && (
            <p
              className={
                rows.length > 0
                  ? "text-xs text-stone-500 dark:text-stone-400 leading-relaxed"
                  : "text-sm text-stone-800 dark:text-stone-200 font-medium leading-relaxed"
              }
            >
              {rawInstrumentation}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2.5 pt-1">
          {drafts.map((d, idx) => (
            <div
              key={idx}
              className="grid grid-cols-12 gap-1.5 items-center bg-white dark:bg-[#1b1815] p-2 rounded-xl border border-stone-200 dark:border-stone-800"
            >
              <select
                value={d.instrument_id}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDrafts((prev) =>
                    prev.map((row, i) =>
                      i === idx ? { ...row, instrument_id: val } : row
                    )
                  );
                }}
                className="col-span-5 px-2 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
              >
                {Object.entries(groupedInstruments).map(([family, list]) => (
                  <optgroup key={family} label={FAMILY_LABELS[family] ?? family}>
                    {list.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {inst.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              <select
                value={d.role}
                onChange={(e) => {
                  const val = e.target.value;
                  setDrafts((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, role: val } : row))
                  );
                }}
                className="col-span-3 px-2 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <input
                type="number"
                min={1}
                max={99}
                value={d.quantity}
                onChange={(e) => {
                  const val = Number(e.target.value) || 1;
                  setDrafts((prev) =>
                    prev.map((row, i) =>
                      i === idx ? { ...row, quantity: val } : row
                    )
                  );
                }}
                title="Quantity"
                className="col-span-1 px-1.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-center text-stone-900 dark:text-stone-100"
              />

              <input
                type="text"
                placeholder="Notes (e.g. doubling picc)"
                value={d.doubling_notes}
                onChange={(e) => {
                  const val = e.target.value;
                  setDrafts((prev) =>
                    prev.map((row, i) =>
                      i === idx ? { ...row, doubling_notes: val } : row
                    )
                  );
                }}
                className="col-span-2 px-2 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-[11px] text-stone-900 dark:text-stone-100"
              />

              <button
                type="button"
                onClick={() =>
                  setDrafts((prev) => prev.filter((_, i) => i !== idx))
                }
                className="col-span-1 flex items-center justify-center p-1.5 rounded-lg text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                title="Remove instrument"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          {error && (
            <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={addDraftRow}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-dashed border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Instrument
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setEditing(false)}
                disabled={saving}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                Save Scoring
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

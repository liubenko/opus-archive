"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, PencilLine, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Work } from "@/types/database";

const WORK_GENRES = [
  "Symphony",
  "Concerto",
  "Piano Solo",
  "Chamber",
  "Opera",
  "Choral & Vocal",
  "Orchestral",
  "Ballet",
  "Solo Instrumental",
  "Sacred",
  "Stage & Incidental",
] as const;

type SuggestableWork = Pick<
  Work,
  | "id"
  | "title"
  | "genre"
  | "catalog_display"
  | "year_composed"
  | "key_signature"
  | "duration_minutes"
  | "instrumentation"
  | "imslp_url"
  | "description"
>;

interface SuggestWorkEditModalProps {
  work: SuggestableWork;
  onClose: () => void;
}

export function SuggestWorkEditModal({
  work,
  onClose,
}: SuggestWorkEditModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: work.title,
    genre: work.genre,
    catalog_display: work.catalog_display ?? "",
    year_composed: work.year_composed != null ? String(work.year_composed) : "",
    key_signature: work.key_signature ?? "",
    duration_minutes:
      work.duration_minutes != null ? String(work.duration_minutes) : "",
    instrumentation: work.instrumentation ?? "",
    imslp_url: work.imslp_url ?? "",
    description: work.description ?? "",
    submitter_note: "",
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setErrorMsg("Please sign in to suggest changes.");
        return;
      }

      const res = await fetch("/api/v1/suggest/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          mode: "edit_work",
          work_id: work.id,
          ...form,
        }),
      });
      const json = (await res.json()) as { error?: string; status?: string };
      if (!res.ok) {
        setErrorMsg(json.error || "Could not submit your suggestion.");
        return;
      }

      setDoneMessage(
        "Thank you! Your suggested changes were sent to the Admin Inbox for review."
      );
    } catch {
      setErrorMsg("Network error while submitting suggestion.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 shadow-2xl p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-stone-200 dark:border-stone-800 pb-3">
          <div className="flex items-center gap-2">
            <PencilLine className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
            <h2 className="font-serif text-lg font-semibold text-stone-900 dark:text-[#f3efe6]">
              Suggest Changes
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {doneMessage ? (
          <div className="space-y-4 py-4">
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-sm text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{doneMessage}</span>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Update any fields below and add an optional note or source. An
              admin will review and apply your changes from the moderation
              inbox.
            </p>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="sm:col-span-2 block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Work Title *
                </span>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, title: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Genre
                </span>
                <select
                  value={form.genre}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, genre: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                >
                  {WORK_GENRES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Catalog Number
                </span>
                <input
                  type="text"
                  placeholder="e.g. Op. 23, BWV 1007"
                  value={form.catalog_display}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, catalog_display: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Year Composed
                </span>
                <input
                  type="number"
                  value={form.year_composed}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, year_composed: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Key Signature
                </span>
                <input
                  type="text"
                  value={form.key_signature}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, key_signature: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Duration (min)
                </span>
                <input
                  type="number"
                  value={form.duration_minutes}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, duration_minutes: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Instrumentation
                </span>
                <input
                  type="text"
                  value={form.instrumentation}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, instrumentation: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="sm:col-span-2 block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  IMSLP Score URL
                </span>
                <input
                  type="url"
                  value={form.imslp_url}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, imslp_url: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="sm:col-span-2 block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Program Note / Description
                </span>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, description: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="sm:col-span-2 block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Note / Source for Admin (optional)
                </span>
                <input
                  type="text"
                  placeholder="e.g. Revised edition year or IMSLP reference..."
                  value={form.submitter_note}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, submitter_note: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {submitting ? "Sending..." : "Submit to Admin Inbox"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export function SuggestWorkEditButton({ work }: { work: SuggestableWork }) {
  const [signedIn, setSignedIn] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (active) setSignedIn(Boolean(session?.user));
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_ev, session) => {
      setSignedIn(Boolean(session?.user));
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  if (!signedIn) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="lg:w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] hover:text-stone-900 dark:hover:text-stone-100 transition-colors cursor-pointer whitespace-nowrap"
      >
        <PencilLine className="w-3.5 h-3.5" />
        Suggest Changes
      </button>
      {open && (
        <SuggestWorkEditModal work={work} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

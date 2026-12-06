"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  ListPlus,
  Loader2,
  Pencil,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { ERA_ORDER } from "@/lib/constants";
import type { Database } from "@/types/database";
import { AdminBatchEnrichPanel } from "@/components/admin/AdminBatchEnrichPanel";
import { DiscoverMissingWorksModal } from "@/components/admin/DiscoverMissingWorksModal";

export interface EditableComposerSnapshot {
  id: number;
  name: string;
  full_name: string;
  sort_name: string;
  era: string;
  nationality: string;
  birth_year: number;
  death_year: number | null;
  birth_date?: string | null;
  death_date?: string | null;
  birth_place: string | null;
  avatar_url: string | null;
  imslp_url: string | null;
  short_bio: string;
  notable_for: string | null;
}

interface AdminComposerActionsProps {
  composer: EditableComposerSnapshot;
  missingFields: string[];
}

export function AdminComposerActions({
  composer,
  missingFields,
}: AdminComposerActionsProps) {
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "info" | "error";
    text: string;
    inboxLink?: boolean;
  } | null>(null);

  const [form, setForm] = useState({
    name: composer.name,
    full_name: composer.full_name,
    sort_name: composer.sort_name,
    era: composer.era,
    nationality: composer.nationality,
    birth_year: String(composer.birth_year ?? ""),
    death_year: composer.death_year != null ? String(composer.death_year) : "",
    birth_date: composer.birth_date ?? "",
    death_date: composer.death_date ?? "",
    birth_place: composer.birth_place ?? "",
    avatar_url: composer.avatar_url ?? "",
    imslp_url: composer.imslp_url ?? "",
    notable_for: composer.notable_for ?? "",
    short_bio: composer.short_bio ?? "",
  });

  useEffect(() => {
    setForm({
      name: composer.name,
      full_name: composer.full_name,
      sort_name: composer.sort_name,
      era: composer.era,
      nationality: composer.nationality,
      birth_year: String(composer.birth_year ?? ""),
      death_year:
        composer.death_year != null ? String(composer.death_year) : "",
      birth_date: composer.birth_date ?? "",
      death_date: composer.death_date ?? "",
      birth_place: composer.birth_place ?? "",
      avatar_url: composer.avatar_url ?? "",
      imslp_url: composer.imslp_url ?? "",
      notable_for: composer.notable_for ?? "",
      short_bio: composer.short_bio ?? "",
    });
  }, [composer]);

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

  if (!isAdmin) return null;

  async function handleEnrich() {
    setEnriching(true);
    setStatus(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setStatus({ type: "error", text: "Admin session expired." });
        return;
      }

      const res = await fetch("/api/admin/enrich-composer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ composerId: composer.id }),
      });
      const json = (await res.json()) as {
        error?: string;
        updatedFields?: string[];
        sources?: string[];
      };

      if (!res.ok) {
        setStatus({
          type: "error",
          text: json.error || "Failed to enrich composer.",
        });
        return;
      }

      const updated = json.updatedFields ?? [];
      if (updated.length === 0) {
        setStatus({
          type: "info",
          text: "No additional missing fields found.",
        });
      } else {
        const srcText =
          json.sources && json.sources.length > 0
            ? ` (${json.sources.join(" · ")})`
            : "";
        setStatus({
          type: "success",
          text: `Updated ${updated.join(", ")}${srcText}`,
        });
        router.refresh();
      }
    } catch {
      setStatus({ type: "error", text: "Network error during enrichment." });
    } finally {
      setEnriching(false);
    }
  }

  async function handleSaveManualEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.birth_year.trim()) return;
    setSaving(true);
    setStatus(null);

    const birthYear = parseInt(form.birth_year.trim(), 10);
    const deathYear = form.death_year.trim()
      ? parseInt(form.death_year.trim(), 10)
      : null;

    const payload: Database["public"]["Tables"]["composers"]["Update"] = {
      name: form.name.trim(),
      full_name: form.full_name.trim() || form.name.trim(),
      sort_name: form.sort_name.trim() || form.name.trim(),
      era: form.era,
      nationality: form.nationality.trim() || "International",
      birth_year: Number.isFinite(birthYear) ? birthYear : composer.birth_year,
      death_year:
        deathYear !== null && Number.isFinite(deathYear) ? deathYear : null,
      birth_date: form.birth_date.trim() || null,
      death_date: form.death_date.trim() || null,
      birth_place: form.birth_place.trim() || null,
      avatar_url: form.avatar_url.trim() || null,
      imslp_url: form.imslp_url.trim() || null,
      notable_for: form.notable_for.trim() || null,
      short_bio: form.short_bio.trim(),
    };

    try {
      const { error } = await supabase
        .from("composers")
        .update(payload)
        .eq("id", composer.id);

      if (error) {
        setStatus({ type: "error", text: error.message });
        return;
      }

      setEditOpen(false);
      setStatus({ type: "success", text: "Saved composer changes." });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="pt-2 border-t border-stone-200/70 dark:border-stone-800/80 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleEnrich}
          disabled={enriching}
          title={
            missingFields.length > 0
              ? `Missing: ${missingFields.join(", ")}`
              : "Check Wikipedia, Wikidata, OpenOpus & IMSLP for additional metadata"
          }
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/40 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-900/50 transition-colors cursor-pointer disabled:opacity-60"
        >
          {enriching ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          <span>
            {enriching
              ? "Enriching..."
              : missingFields.length > 0
                ? `Enrich (${missingFields.length})`
                : "Re-check"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setDiscoverOpen(true)}
          disabled={enriching}
          title="Scan OpenOpus, IMSLP & MusicBrainz for missing works and pick which ones to add directly to the catalog"
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#211e1a] text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer disabled:opacity-60"
        >
          <ListPlus className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
          <span>Find Missing Works</span>
        </button>

        <button
          type="button"
          onClick={() => setEditOpen(true)}
          title="Edit composer manually (Admin)"
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#211e1a] text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
        >
          <Pencil className="w-3.5 h-3.5" />
          <span>Edit</span>
        </button>

        <AdminBatchEnrichPanel
          composerId={composer.id}
          composerName={composer.name}
          compact
        />
      </div>

      {status && (
        <div
          className={`text-[11px] leading-snug px-2.5 py-1.5 rounded-lg border flex items-start gap-1.5 max-w-sm ${
            status.type === "success"
              ? "bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200"
              : status.type === "error"
                ? "bg-red-50/80 dark:bg-red-950/40 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300"
                : "bg-stone-100 dark:bg-stone-900 border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-400"
          }`}
        >
          {status.type === "success" && (
            <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          )}
          <span>
            {status.text}{" "}
            {status.inboxLink && (
              <Link
                href="/admin"
                className="underline font-semibold hover:opacity-80"
              >
                Open Inbox →
              </Link>
            )}
          </span>
        </div>
      )}

      {/* Manual Edit Composer Modal */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => !saving && setEditOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 shadow-2xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 dark:border-stone-800 pb-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
                <h2 className="font-serif text-lg font-semibold text-stone-900 dark:text-[#f3efe6]">
                  Edit Composer Metadata
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManualEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Display Name *
                  </span>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, name: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Full Name
                  </span>
                  <input
                    type="text"
                    value={form.full_name}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, full_name: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Era
                  </span>
                  <select
                    value={form.era}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, era: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  >
                    {ERA_ORDER.map((era) => (
                      <option key={era} value={era}>
                        {era}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Nationality
                  </span>
                  <input
                    type="text"
                    value={form.nationality}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, nationality: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Birth Year *
                  </span>
                  <input
                    type="number"
                    required
                    value={form.birth_year}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, birth_year: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Death Year
                  </span>
                  <input
                    type="number"
                    placeholder="Leave blank if living"
                    value={form.death_year}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, death_year: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Exact Birth Date
                  </span>
                  <input
                    type="date"
                    value={form.birth_date}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, birth_date: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Exact Death Date
                  </span>
                  <input
                    type="date"
                    value={form.death_date}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, death_date: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Birth Place
                  </span>
                  <input
                    type="text"
                    value={form.birth_place}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, birth_place: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Notable For
                  </span>
                  <input
                    type="text"
                    value={form.notable_for}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, notable_for: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Portrait / Avatar URL
                  </span>
                  <input
                    type="url"
                    placeholder="https://upload.wikimedia.org/..."
                    value={form.avatar_url}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, avatar_url: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    IMSLP Composer Category URL
                  </span>
                  <input
                    type="url"
                    placeholder="https://imslp.org/wiki/Category:..."
                    value={form.imslp_url}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, imslp_url: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                  />
                </label>

                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Short Biography
                  </span>
                  <textarea
                    rows={4}
                    value={form.short_bio}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, short_bio: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  disabled={saving}
                  className="px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <DiscoverMissingWorksModal
        open={discoverOpen}
        composerId={composer.id}
        composerName={composer.name}
        onClose={() => setDiscoverOpen(false)}
        onAdded={(count) => {
          setStatus({
            type: "success",
            text: `Added ${count} missing work${count === 1 ? "" : "s"} directly to the catalog.`,
          });
        }}
      />
    </div>
  );
}

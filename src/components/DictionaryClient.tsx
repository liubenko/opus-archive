"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Search,
  Sparkles,
  Plus,
  X,
  ArrowRight,
  Music,
  Volume2,
  Check,
  Loader2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { MusicTerm } from "@/types/database";
import {
  CATEGORY_LABELS,
  DICTIONARY_CATEGORIES,
  getCategoryStyle,
  slugifyText,
} from "@/lib/excerpts";

interface DictionaryClientProps {
  initialTerms: MusicTerm[];
  occurrenceCountByTermId: Record<number, number>;
}

export function DictionaryClient({
  initialTerms,
  occurrenceCountByTermId,
}: DictionaryClientProps) {
  const [terms, setTerms] = useState<MusicTerm[]>(initialTerms);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [letter, setLetter] = useState<string>("ALL");
  const [isAdmin, setIsAdmin] = useState(false);

  // Admin Add Term modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newTerm, setNewTerm] = useState("");
  const [newCategory, setNewCategory] = useState("expression");
  const [newLanguage, setNewLanguage] = useState("Italian");
  const [newPronunciation, setNewPronunciation] = useState("");
  const [newShortDef, setNewShortDef] = useState("");
  const [newFullDesc, setNewFullDesc] = useState("");
  const [newTechTip, setNewTechTip] = useState("");
  const [newSynonyms, setNewSynonyms] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (active) setIsAdmin(session?.user?.app_metadata?.role === "admin");
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_e, session) => {
      setIsAdmin(session?.user?.app_metadata?.role === "admin");
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const availableLetters = useMemo(() => {
    const set = new Set<string>();
    for (const t of terms) {
      const ch = t.term.trim().charAt(0).toUpperCase();
      if (/[A-Z]/.test(ch)) set.add(ch);
    }
    return Array.from(set).sort();
  }, [terms]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of terms) {
      counts[t.category] = (counts[t.category] ?? 0) + 1;
    }
    return counts;
  }, [terms]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return terms
      .filter((t) => {
        if (category !== "all" && t.category !== category) return false;
        if (
          letter !== "ALL" &&
          t.term.trim().charAt(0).toUpperCase() !== letter
        ) {
          return false;
        }
        if (!q) return true;
        return (
          t.term.toLowerCase().includes(q) ||
          t.short_definition.toLowerCase().includes(q) ||
          t.full_description.toLowerCase().includes(q) ||
          (t.synonyms ?? []).some((s) => s.toLowerCase().includes(q)) ||
          t.language.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.term.localeCompare(b.term));
  }, [terms, search, category, letter]);

  async function handleCreateTerm(e: React.FormEvent) {
    e.preventDefault();
    setSaveError(null);
    const trimmed = newTerm.trim();
    if (!trimmed || !newShortDef.trim()) {
      setSaveError("Term name and short definition are required.");
      return;
    }
    setSaving(true);
    try {
      const slug = slugifyText(trimmed);
      const synonyms = newSynonyms
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const { data, error } = await supabase
        .from("music_terms")
        .insert({
          slug,
          term: trimmed,
          category: newCategory,
          language: newLanguage.trim() || "Italian",
          pronunciation: newPronunciation.trim() || null,
          short_definition: newShortDef.trim(),
          full_description: newFullDesc.trim() || newShortDef.trim(),
          technique_tip: newTechTip.trim() || null,
          synonyms,
          related_slugs: [],
        })
        .select("*")
        .single();

      if (error) throw error;
      if (data) {
        setTerms((prev) =>
          [...prev, data as MusicTerm].sort((a, b) =>
            a.term.localeCompare(b.term)
          )
        );
      }
      setShowAddModal(false);
      setNewTerm("");
      setNewPronunciation("");
      setNewShortDef("");
      setNewFullDesc("");
      setNewTechTip("");
      setNewSynonyms("");
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Could not save dictionary term."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Search + Filters Bar */}
      <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search terms, synonyms, definitions (e.g. dolce, subito piano, spiccato, hemiola)..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-[#9a7432] dark:focus:border-[#d4af6a]"
            />
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Term
            </button>
          )}
        </div>

        {/* Category Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategory("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              category === "all"
                ? "bg-[#1a1816] dark:bg-[#f3efe6] text-[#faf8f4] dark:text-[#11100e]"
                : "bg-stone-100 dark:bg-stone-800/70 text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800"
            }`}
          >
            All ({terms.length})
          </button>
          {DICTIONARY_CATEGORIES.map((cat) => {
            const count = categoryCounts[cat] ?? 0;
            if (count === 0) return null;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  category === cat
                    ? "bg-[#1a1816] dark:bg-[#f3efe6] text-[#faf8f4] dark:text-[#11100e]"
                    : "bg-stone-100 dark:bg-stone-800/70 text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800"
                }`}
              >
                {CATEGORY_LABELS[cat] || cat}{" "}
                <span className="opacity-60 font-mono text-[11px]">
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        {/* A–Z Letter Quick Filter */}
        <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-stone-100 dark:border-stone-800/80">
          <button
            type="button"
            onClick={() => setLetter("ALL")}
            className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
              letter === "ALL"
                ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                : "text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
            }`}
          >
            A–Z
          </button>
          {availableLetters.map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setLetter(letter === ch ? "ALL" : ch)}
              className={`w-7 h-7 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer ${
                letter === ch
                  ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                  : "text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
              }`}
            >
              {ch}
            </button>
          ))}
        </div>
      </div>

      {/* Results Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-12 text-center space-y-2">
          <BookOpen className="w-8 h-8 mx-auto text-stone-400" />
          <p className="font-serif text-lg font-semibold text-stone-800 dark:text-stone-200">
            No matching terms found
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Try clearing your search filter or switching categories.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((term) => {
            const refCount = occurrenceCountByTermId[term.id] ?? 0;
            return (
              <Link
                key={term.id}
                href={`/dictionary/${term.slug}`}
                className="group flex flex-col justify-between bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-5 hover:border-[#9a7432]/70 dark:hover:border-[#d4af6a]/70 transition-all shadow-xs space-y-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${getCategoryStyle(
                        term.category
                      )}`}
                    >
                      {CATEGORY_LABELS[term.category] || term.category}
                    </span>
                    <span className="text-[11px] text-stone-400 dark:text-stone-500">
                      {term.language}
                    </span>
                  </div>

                  <div>
                    <h2 className="font-serif text-xl font-bold text-[#1a1816] dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors">
                      {term.term}
                    </h2>
                    {term.pronunciation && (
                      <p className="inline-flex items-center gap-1 text-[11px] font-mono text-stone-400 dark:text-stone-500 mt-0.5">
                        <Volume2 className="w-3 h-3" />/{term.pronunciation}/
                      </p>
                    )}
                  </div>

                  <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed line-clamp-3">
                    {term.short_definition}
                  </p>
                </div>

                <div className="pt-3 border-t border-stone-100 dark:border-stone-800/80 flex items-center justify-between gap-2 text-xs">
                  {refCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#9a7432] dark:text-[#d4af6a]">
                      <Music className="w-3.5 h-3.5" />
                      Studied in {refCount}{" "}
                      {refCount === 1 ? "work" : "works"}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-stone-400 dark:text-stone-500">
                      <Sparkles className="w-3 h-3" />
                      Technique notes
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-600 dark:text-stone-300 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a]">
                    Study
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Admin Add Term Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          onClick={() => setShowAddModal(false)}
        >
          <form
            onSubmit={handleCreateTerm}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-[#191714] rounded-3xl border border-stone-200 dark:border-stone-800 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6]">
                Add Music Dictionary Term
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {saveError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl p-3">
                {saveError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Term *
                </label>
                <input
                  type="text"
                  required
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value)}
                  placeholder="e.g. Sul ponticello"
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Category *
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
                >
                  {DICTIONARY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat] || cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Language
                </label>
                <input
                  type="text"
                  value={newLanguage}
                  onChange={(e) => setNewLanguage(e.target.value)}
                  placeholder="Italian"
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Pronunciation
                </label>
                <input
                  type="text"
                  value={newPronunciation}
                  onChange={(e) => setNewPronunciation(e.target.value)}
                  placeholder="sool pohn-tee-CHEL-loh"
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                Short Definition *
              </label>
              <input
                type="text"
                required
                value={newShortDef}
                onChange={(e) => setNewShortDef(e.target.value)}
                placeholder="Bowing very close to the bridge for a glassy, overtone-rich timbre."
                className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                Full Description
              </label>
              <textarea
                rows={3}
                value={newFullDesc}
                onChange={(e) => setNewFullDesc(e.target.value)}
                placeholder="Deeper musical & historical explanation..."
                className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                Performance / Technique Tip
              </label>
              <textarea
                rows={2}
                value={newTechTip}
                onChange={(e) => setNewTechTip(e.target.value)}
                placeholder="Practical string/orchestral execution tip..."
                className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                Synonyms / Abbreviations (comma-separated)
              </label>
              <input
                type="text"
                value={newSynonyms}
                onChange={(e) => setNewSynonyms(e.target.value)}
                placeholder="pont., am Steg"
                className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                Save Term
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

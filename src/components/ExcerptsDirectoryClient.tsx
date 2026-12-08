"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileMusic,
  Search,
  Sparkles,
  Plus,
  X,
  ArrowRight,
  GraduationCap,
  Layers,
  Upload,
  Check,
  Loader2,
  Image as ImageIcon,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Instrument, OrchestralExcerpt, SearchCatalogResult } from "@/types/database";
import { parseYoutubeClips, slugifyText } from "@/lib/excerpts";

export interface ExcerptDirectoryItem extends OrchestralExcerpt {
  works: {
    id: number;
    slug: string | null;
    title: string;
    catalog_display: string | null;
    year_composed: number | null;
    composers: {
      name: string;
      slug: string;
      era: string;
    } | null;
  } | null;
  instruments: Pick<Instrument, "id" | "name" | "slug" | "family"> | null;
  edition_count: number;
}

interface ExcerptsDirectoryClientProps {
  initialExcerpts: ExcerptDirectoryItem[];
  instruments: Pick<Instrument, "id" | "name" | "slug" | "family">[];
}

const DIFFICULTY_STYLES: Record<string, string> = {
  standard:
    "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-200/80 dark:border-emerald-800/70",
  advanced:
    "bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-200/80 dark:border-amber-800/70",
  virtuoso:
    "bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-200/80 dark:border-rose-800/70",
};

const FREQUENCY_LABELS: Record<string, string> = {
  core_standard: "Core Audition Standard",
  frequent: "Frequent Audition",
  specialist: "Specialist Repertoire",
};

export function ExcerptsDirectoryClient({
  initialExcerpts,
  instruments,
}: ExcerptsDirectoryClientProps) {
  const router = useRouter();
  const [excerpts, setExcerpts] = useState(initialExcerpts);
  const [search, setSearch] = useState("");
  const [instrumentFilter, setInstrumentFilter] = useState<string>("all");
  const [difficultyFilter, setDifficultyFilter] = useState<string>("all");
  const [isAdmin, setIsAdmin] = useState(false);

  // Admin Add Excerpt modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [workQuery, setWorkQuery] = useState("");
  const [workResults, setWorkResults] = useState<SearchCatalogResult[]>([]);
  const [selectedWork, setSelectedWork] = useState<SearchCatalogResult | null>(
    null
  );
  const [newInstrumentId, setNewInstrumentId] = useState<string>("");
  const [newTitle, setNewTitle] = useState("");
  const [newMovementLabel, setNewMovementLabel] = useState("");
  const [newMeasureRange, setNewMeasureRange] = useState("");
  const [newDifficulty, setNewDifficulty] = useState("advanced");
  const [newFrequency, setNewFrequency] = useState("core_standard");
  const [newXml, setNewXml] = useState("");
  const [newScoreImage, setNewScoreImage] = useState("");
  const [newContext, setNewContext] = useState("");
  const [newTips, setNewTips] = useState("");
  const [newForm, setNewForm] = useState("");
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

  // Search catalog works in Admin modal
  useEffect(() => {
    const q = workQuery.trim();
    if (!showAddModal || q.length < 2) {
      setWorkResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const { data } = await supabase.rpc("search_catalog", {
        query_text: q,
        max_results: 8,
      });
      if (data) {
        setWorkResults(data.filter((r) => r.result_type === "work"));
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [workQuery, showAddModal]);

  const activeInstruments = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const ex of excerpts) {
      if (ex.instruments) {
        const cur = map.get(ex.instruments.slug) ?? {
          name: ex.instruments.name,
          count: 0,
        };
        cur.count += 1;
        map.set(ex.instruments.slug, cur);
      }
    }
    return Array.from(map.entries()).map(([slug, info]) => ({
      slug,
      ...info,
    }));
  }, [excerpts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return excerpts.filter((ex) => {
      if (
        instrumentFilter !== "all" &&
        ex.instruments?.slug !== instrumentFilter
      ) {
        return false;
      }
      if (
        difficultyFilter !== "all" &&
        ex.difficulty_level !== difficultyFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ex.title.toLowerCase().includes(q) ||
        (ex.movement_label ?? "").toLowerCase().includes(q) ||
        (ex.works?.title ?? "").toLowerCase().includes(q) ||
        (ex.works?.composers?.name ?? "").toLowerCase().includes(q) ||
        (ex.instruments?.name ?? "").toLowerCase().includes(q)
      );
    });
  }, [excerpts, search, instrumentFilter, difficultyFilter]);

  async function handleCreateExcerpt(e: React.FormEvent) {
    e.preventDefault();
    setSaveError(null);
    if (!selectedWork || !newTitle.trim()) {
      setSaveError("Select a catalog work and enter an excerpt title.");
      return;
    }
    setSaving(true);
    try {
      const slug = slugifyText(
        `${selectedWork.composer_name}-${newTitle.trim()}-${Date.now().toString(36).slice(-3)}`
      );
      const { data: created, error } = await supabase
        .from("orchestral_excerpts")
        .insert({
          slug,
          work_id: selectedWork.id,
          instrument_id: newInstrumentId ? Number(newInstrumentId) : null,
          title: newTitle.trim(),
          movement_label: newMovementLabel.trim() || null,
          measure_range: newMeasureRange.trim() || null,
          difficulty_level: newDifficulty,
          audition_frequency: newFrequency,
          musicxml_content: newXml.trim() || null,
          score_image_url: newScoreImage.trim() || null,
          musical_context: newContext.trim() || null,
          audition_tips: newTips.trim() || null,
          form_analysis: newForm.trim() || null,
          youtube_clips: [],
          is_featured: false,
        })
        .select("*")
        .single();

      if (error) throw error;
      if (created) {
        // Seed default clean Urtext edition
        await supabase.from("excerpt_editions").insert({
          excerpt_id: created.id,
          title: "Urtext (Clean Score)",
          editor_name: "Opus Archive Editorial",
          edition_type: "urtext",
          visibility: "official",
          annotations: [],
        });

        setShowAddModal(false);
        router.push(`/excerpts/${created.slug}`);
      }
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Could not create excerpt."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by composer, symphony, instrument, or movement (e.g. Beethoven 5, Cello, Don Juan)..."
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
              Add Orchestral Excerpt
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Instrument Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setInstrumentFilter("all")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                instrumentFilter === "all"
                  ? "bg-[#1a1816] dark:bg-[#f3efe6] text-[#faf8f4] dark:text-[#11100e]"
                  : "bg-stone-100 dark:bg-stone-800/70 text-stone-600 dark:text-stone-300 hover:bg-stone-200/70"
              }`}
            >
              All Instruments ({excerpts.length})
            </button>
            {activeInstruments.map((inst) => (
              <button
                key={inst.slug}
                type="button"
                onClick={() => setInstrumentFilter(inst.slug)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  instrumentFilter === inst.slug
                    ? "bg-[#1a1816] dark:bg-[#f3efe6] text-[#faf8f4] dark:text-[#11100e]"
                    : "bg-stone-100 dark:bg-stone-800/70 text-stone-600 dark:text-stone-300 hover:bg-stone-200/70"
                }`}
              >
                {inst.name}{" "}
                <span className="opacity-60 font-mono text-[11px]">
                  ({inst.count})
                </span>
              </button>
            ))}
          </div>

          {/* Difficulty Pills */}
          <div className="flex items-center gap-1 bg-stone-100 dark:bg-stone-800/80 p-1 rounded-xl">
            {(["all", "standard", "advanced", "virtuoso"] as const).map(
              (level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setDifficultyFilter(level)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                    difficultyFilter === level
                      ? "bg-white dark:bg-[#191714] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                      : "text-stone-500 dark:text-stone-400"
                  }`}
                >
                  {level}
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Excerpts Cards */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-12 text-center space-y-2">
          <FileMusic className="w-8 h-8 mx-auto text-stone-400" />
          <p className="font-serif text-lg font-semibold text-stone-800 dark:text-stone-200">
            No matching orchestral excerpts
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Try clearing your filters or searching another composer.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((ex) => {
            const clipCount = parseYoutubeClips(ex.youtube_clips).length;
            const hasXml = Boolean(ex.musicxml_content);
            const hasImg = Boolean(ex.score_image_url);
            return (
              <Link
                key={ex.id}
                href={`/excerpts/${ex.slug}`}
                className="group flex flex-col justify-between bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 hover:border-[#9a7432]/70 dark:hover:border-[#d4af6a]/70 transition-all shadow-xs space-y-4"
              >
                <div className="space-y-3">
                  {/* Top Badges */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ex.instruments && (
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]">
                        {ex.instruments.name}
                      </span>
                    )}
                    {ex.difficulty_level && (
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                          DIFFICULTY_STYLES[ex.difficulty_level] ??
                          "bg-stone-100 text-stone-700 border-stone-200"
                        }`}
                      >
                        {ex.difficulty_level}
                      </span>
                    )}
                    {ex.is_featured && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/70">
                        <Sparkles className="w-2.5 h-2.5" />
                        Featured
                      </span>
                    )}
                  </div>

                  {/* Composer + Title */}
                  <div className="space-y-1">
                    {ex.works?.composers && (
                      <p className="text-xs font-semibold text-[#9a7432] dark:text-[#d4af6a]">
                        {ex.works.composers.name}
                        {ex.works.catalog_display
                          ? ` · ${ex.works.catalog_display}`
                          : ""}
                      </p>
                    )}
                    <h2 className="font-serif text-xl font-bold text-[#1a1816] dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors leading-snug">
                      {ex.title}
                    </h2>
                    {(ex.movement_label || ex.measure_range) && (
                      <p className="text-xs font-mono text-stone-500 dark:text-stone-400">
                        {[ex.movement_label, ex.measure_range]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </div>

                  {ex.musical_context && (
                    <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-300 line-clamp-3 leading-relaxed">
                      {ex.musical_context}
                    </p>
                  )}
                </div>

                {/* Footer metadata */}
                <div className="pt-3.5 border-t border-stone-100 dark:border-stone-800/80 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                    {hasXml ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-medium">
                        <FileMusic className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                        MusicXML Score
                      </span>
                    ) : hasImg ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-medium">
                        <ImageIcon className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                        Score Scan
                      </span>
                    ) : null}

                    {ex.edition_count > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Layers className="w-3 h-3" />
                        {ex.edition_count}{" "}
                        {ex.edition_count === 1 ? "edition" : "editions"}
                      </span>
                    )}

                    {clipCount > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <GraduationCap className="w-3 h-3" />
                        {clipCount} {clipCount === 1 ? "clip" : "clips"}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[11px] text-stone-400 dark:text-stone-500">
                      {ex.audition_frequency
                        ? FREQUENCY_LABELS[ex.audition_frequency] ??
                          ex.audition_frequency
                        : "Orchestral Study"}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-stone-800 dark:text-stone-200 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a]">
                      Open Studio
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Admin Add Excerpt Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          onClick={() => setShowAddModal(false)}
        >
          <form
            onSubmit={handleCreateExcerpt}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#191714] rounded-3xl border border-stone-200 dark:border-stone-800 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6]">
                Add Orchestral Excerpt
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {saveError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl p-3">
                {saveError}
              </p>
            )}

            {/* Catalog Work Picker */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block">
                Catalog Work *
              </label>
              {selectedWork ? (
                <div className="flex items-center justify-between p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                  <div>
                    <p className="text-xs font-bold text-stone-900 dark:text-[#f3efe6]">
                      {selectedWork.composer_name} — {selectedWork.title}
                    </p>
                    {selectedWork.catalog_display && (
                      <p className="text-[11px] font-mono text-stone-500">
                        {selectedWork.catalog_display}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedWork(null)}
                    className="text-xs text-stone-500 hover:text-stone-900 cursor-pointer"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={workQuery}
                    onChange={(e) => setWorkQuery(e.target.value)}
                    placeholder="Type composer + work title (e.g. Mozart Symphony 35, Mahler 5)..."
                    className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
                  />
                  {workResults.length > 0 && (
                    <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#141210] divide-y divide-stone-100 dark:divide-stone-800 max-h-44 overflow-y-auto">
                      {workResults.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => {
                            setSelectedWork(w);
                            if (!newTitle) setNewTitle(`${w.title} — Excerpt`);
                            setWorkResults([]);
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-stone-50 dark:hover:bg-stone-800/60 text-xs cursor-pointer"
                        >
                          <span className="font-semibold text-stone-900 dark:text-stone-100">
                            {w.title}
                          </span>
                          <span className="text-stone-500 ml-1.5">
                            · {w.composer_name}
                            {w.catalog_display ? ` (${w.catalog_display})` : ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Excerpt Title *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Symphony No. 5, Mvt. II — Cello & Viola Opening"
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Instrument
                </label>
                <select
                  value={newInstrumentId}
                  onChange={(e) => setNewInstrumentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
                >
                  <option value="">Select instrument...</option>
                  {instruments.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <input
                type="text"
                value={newMovementLabel}
                onChange={(e) => setNewMovementLabel(e.target.value)}
                placeholder="Mvt. II — Andante"
                className="col-span-2 px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs"
              />
              <input
                type="text"
                value={newMeasureRange}
                onChange={(e) => setNewMeasureRange(e.target.value)}
                placeholder="mm. 1–10"
                className="px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs font-mono"
              />
              <select
                value={newDifficulty}
                onChange={(e) => setNewDifficulty(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs"
              >
                <option value="standard">Standard</option>
                <option value="advanced">Advanced</option>
                <option value="virtuoso">Virtuoso</option>
              </select>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                  Score Source (MusicXML and/or Image/PDF Scan)
                </span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-medium cursor-pointer hover:border-[#9a7432]">
                  <Upload className="w-3.5 h-3.5" />
                  {newXml ? "MusicXML Uploaded ✓" : "Upload .musicxml / .xml"}
                  <input
                    type="file"
                    accept=".xml,.musicxml"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === "string")
                          setNewXml(reader.result);
                      };
                      reader.readAsText(file);
                    }}
                  />
                </label>
              </div>
              <input
                type="url"
                value={newScoreImage}
                onChange={(e) => setNewScoreImage(e.target.value)}
                placeholder="Or paste public-domain score image / PDF URL (https://...)"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              />
            </div>

            <textarea
              rows={2}
              value={newContext}
              onChange={(e) => setNewContext(e.target.value)}
              placeholder="Musical context..."
              className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs"
            />
            <textarea
              rows={2}
              value={newTips}
              onChange={(e) => setNewTips(e.target.value)}
              placeholder="Audition tips & common pitfalls..."
              className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs"
            />
            <textarea
              rows={2}
              value={newForm}
              onChange={(e) => setNewForm(e.target.value)}
              placeholder="Form & harmonic analysis..."
              className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl text-xs text-stone-500 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                Create Excerpt
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

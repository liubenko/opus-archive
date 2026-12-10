"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Sparkles,
  Clock,
  X,
  FileMusic,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Wand2,
  Shuffle,
  SlidersHorizontal,
} from "lucide-react";
import type { Instrument, WorkWithComposer } from "@/types/database";
import { ERA_ORDER, getEraStyle } from "@/lib/constants";
import { SelectMenu } from "./SelectMenu";
import { openSuggestCatalogModal } from "./SuggestCatalogModal";
import {
  CURATORIAL_TAG_OPTIONS,
  DIFFICULTY_OPTIONS,
  FORM_OPTIONS,
  MOOD_OPTIONS,
  PROGRAM_ROLE_OPTIONS,
  formatArrangementType,
  parseNaturalQuery,
  type ParsedChip,
} from "@/lib/natural-query";

const GENRE_OPTIONS = [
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
];

const CATALOG_OPTIONS = [
  "Op.",
  "BWV",
  "K.",
  "Hob.",
  "RV",
  "D.",
  "S.",
  "WWV",
  "WoO",
  "HWV",
  "L.",
  "M.",
  "Sz.",
  "TWV",
];

const INSTRUMENT_PRESETS = [
  { label: "All Instruments", value: "All" },
  { label: "Cello", value: "cello" },
  { label: "Violin", value: "violin" },
  { label: "Viola", value: "viola" },
  { label: "Piano", value: "piano" },
  { label: "Flute", value: "flute" },
  { label: "Clarinet", value: "clarinet" },
  { label: "Voice / Choir", value: "voice" },
  { label: "Orchestra", value: "symphony-orchestra" },
];

const DURATION_PRESETS = [
  { label: "Any Duration", value: "All" },
  { label: "Encore / Short (≤ 10m)", value: "short" },
  { label: "Recital (10–20 min)", value: "recital_short" },
  { label: "Sonata / Major (20–30 min)", value: "sonata" },
  { label: "Large Work (30–45 min)", value: "major" },
  { label: "Epic (45+ min)", value: "epic" },
];

const ARRANGEMENT_FILTER_OPTIONS = [
  { label: "Originals & Arrangements", value: "All" },
  { label: "Original Works Only", value: "originals" },
  { label: "All Arrangements", value: "arrangements" },
  { label: "Transcriptions", value: "transcription" },
  { label: "Orchestrations", value: "orchestration" },
  { label: "Reductions", value: "reduction" },
  { label: "Concert Editions", value: "concert_edition" },
];

const COMPOSER_SPOTLIGHT_OPTIONS = [
  { label: "All Composers", value: "All" },
  { label: "Fresh Voices & Overlooked", value: "underrepresented" },
  { label: "Living Composers", value: "living" },
  { label: `${new Date().getFullYear()} Anniversary Year`, value: "anniversary" },
];

const KEY_OPTIONS = [
  "C major",
  "G major",
  "D major",
  "A major",
  "E major",
  "F major",
  "B-flat major",
  "E-flat major",
  "A minor",
  "E minor",
  "D minor",
  "G minor",
  "C minor",
  "F minor",
  "C-sharp minor",
  "B minor",
  "F-sharp minor",
];

const PERIOD_PRESETS = [
  { label: "Any Period", value: "All" },
  { label: "Before 1750", value: "pre1750" },
  { label: "1750–1799", value: "1750_1799" },
  { label: "1800–1849", value: "1800_1849" },
  { label: "1850–1899", value: "1850_1899" },
  { label: "1900–1949", value: "1900_1949" },
  { label: "1950+", value: "1950plus" },
];

const NATURAL_PRESETS = [
  "Romantic cello sonata 20-30 min",
  "Folk-inspired chamber music",
  "Unaccompanied baroque cello suite",
  "Fiery violin encore under 8 min",
  "Melancholic piano trio",
  "Ukrainian romantic pieces",
];

interface WorksDirectoryProps {
  initialWorks: WorkWithComposer[];
  initialTotal: number;
  pageSize?: number;
  instruments?: Instrument[];
  initialInstrument?: string;
  initialQuery?: string;
}

export function WorksDirectory({
  initialWorks,
  initialTotal,
  pageSize = 50,
  instruments = [],
  initialInstrument = "All",
  initialQuery = "",
}: WorksDirectoryProps) {
  const router = useRouter();
  const [works, setWorks] = useState<WorkWithComposer[]>(initialWorks);
  const [total, setTotal] = useState<number>(initialTotal);
  const [loading, setLoading] = useState(Boolean(initialQuery));
  const [parsedChips, setParsedChips] = useState<ParsedChip[]>(() =>
    initialQuery ? parseNaturalQuery(initialQuery).chips : []
  );

  const [query, setQuery] = useState(initialQuery);
  const [eraFilter, setEraFilter] = useState("All");
  const [formFilter, setFormFilter] = useState("All");
  const [genreFilter, setGenreFilter] = useState("All");
  const [catalogFilter, setCatalogFilter] = useState("All");
  const [instrumentFilter, setInstrumentFilter] = useState(initialInstrument);
  const [durationFilter, setDurationFilter] = useState("All");
  const [minDurationInput, setMinDurationInput] = useState("");
  const [maxDurationInput, setMaxDurationInput] = useState("");
  const [spotlightFilter, setSpotlightFilter] = useState("All");
  const [moodFilter, setMoodFilter] = useState("All");
  const [roleFilter, setRoleFilter] = useState("All");
  const [difficultyFilter, setDifficultyFilter] = useState("All");
  const [curatorialFilter, setCuratorialFilter] = useState("All");
  const [arrangementFilter, setArrangementFilter] = useState("All");
  const [keyFilter, setKeyFilter] = useState("All");
  const [periodFilter, setPeriodFilter] = useState("All");
  const [unaccompaniedOnly, setUnaccompaniedOnly] = useState(false);
  const [popularOnly, setPopularOnly] = useState(false);
  const [imslpOnly, setImslpOnly] = useState(false);
  const [showAdvancedTags, setShowAdvancedTags] = useState(false);
  const [page, setPage] = useState(1);

  const isFirstRender = useRef(true);

  const liveParsed = useMemo(() => parseNaturalQuery(query), [query]);

  const hasActiveFilters =
    query.trim() !== "" ||
    eraFilter !== "All" ||
    formFilter !== "All" ||
    genreFilter !== "All" ||
    catalogFilter !== "All" ||
    instrumentFilter !== "All" ||
    durationFilter !== "All" ||
    minDurationInput.trim() !== "" ||
    maxDurationInput.trim() !== "" ||
    spotlightFilter !== "All" ||
    moodFilter !== "All" ||
    roleFilter !== "All" ||
    difficultyFilter !== "All" ||
    curatorialFilter !== "All" ||
    arrangementFilter !== "All" ||
    keyFilter !== "All" ||
    periodFilter !== "All" ||
    unaccompaniedOnly ||
    popularOnly ||
    imslpOnly;

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [
    query,
    eraFilter,
    formFilter,
    genreFilter,
    catalogFilter,
    instrumentFilter,
    durationFilter,
    minDurationInput,
    maxDurationInput,
    spotlightFilter,
    moodFilter,
    roleFilter,
    difficultyFilter,
    curatorialFilter,
    arrangementFilter,
    keyFilter,
    periodFilter,
    unaccompaniedOnly,
    popularOnly,
    imslpOnly,
  ]);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      if (!initialQuery) return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const sp = new URLSearchParams();
        if (query.trim()) sp.set("q", query.trim());

        if (eraFilter === "RomanticAll") {
          sp.set("era", "Early Romantic,Romantic,Late Romantic");
        } else if (eraFilter !== "All") {
          sp.set("era", eraFilter);
        }

        if (formFilter !== "All") sp.set("form", formFilter);
        if (genreFilter !== "All") sp.set("genre", genreFilter);
        if (catalogFilter !== "All") sp.set("catalog", catalogFilter);
        if (instrumentFilter !== "All") sp.set("instrument", instrumentFilter);
        if (moodFilter !== "All") sp.set("mood", moodFilter);
        if (roleFilter !== "All") sp.set("role", roleFilter);
        if (difficultyFilter !== "All") sp.set("difficulty", difficultyFilter);
        if (curatorialFilter !== "All") sp.set("tag", curatorialFilter);
        if (arrangementFilter !== "All") sp.set("arrangement", arrangementFilter);
        if (keyFilter !== "All") sp.set("key", keyFilter);
        if (periodFilter !== "All") sp.set("period", periodFilter);
        if (unaccompaniedOnly) sp.set("unaccompanied", "true");
        if (popularOnly) sp.set("popularOnly", "true");
        if (imslpOnly) sp.set("imslpOnly", "true");

        if (spotlightFilter === "female") {
          sp.set("gender", "female");
        } else if (spotlightFilter === "underrepresented") {
          sp.set(
            "tag",
            curatorialFilter !== "All"
              ? `${curatorialFilter},underrepresented`
              : "underrepresented"
          );
        } else if (spotlightFilter === "living") {
          sp.set("livingOnly", "true");
        } else if (spotlightFilter === "anniversary") {
          sp.set("anniversaryYear", String(new Date().getFullYear()));
        }

        // Duration preset or explicit min/max inputs
        if (minDurationInput.trim() || maxDurationInput.trim()) {
          if (minDurationInput.trim()) sp.set("minDuration", minDurationInput.trim());
          if (maxDurationInput.trim()) sp.set("maxDuration", maxDurationInput.trim());
        } else if (durationFilter === "short") {
          sp.set("minDuration", "1");
          sp.set("maxDuration", "10");
        } else if (durationFilter === "recital_short") {
          sp.set("minDuration", "10");
          sp.set("maxDuration", "20");
        } else if (durationFilter === "sonata") {
          sp.set("minDuration", "20");
          sp.set("maxDuration", "30");
        } else if (durationFilter === "major") {
          sp.set("minDuration", "30");
          sp.set("maxDuration", "45");
        } else if (durationFilter === "epic") {
          sp.set("minDuration", "45");
        }

        sp.set("page", String(page));
        sp.set("limit", String(pageSize));

        const res = await fetch(`/api/v1/repertoire/search?${sp.toString()}`);
        const json = (await res.json()) as {
          works?: WorkWithComposer[];
          total?: number;
          chips?: ParsedChip[];
        };

        if (!cancelled) {
          setWorks((json.works ?? []) as WorkWithComposer[]);
          setTotal(Number(json.total ?? 0));
          setParsedChips((json.chips ?? []) as ParsedChip[]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    query,
    eraFilter,
    formFilter,
    genreFilter,
    catalogFilter,
    instrumentFilter,
    durationFilter,
    minDurationInput,
    maxDurationInput,
    spotlightFilter,
    moodFilter,
    roleFilter,
    difficultyFilter,
    curatorialFilter,
    arrangementFilter,
    keyFilter,
    periodFilter,
    unaccompaniedOnly,
    popularOnly,
    imslpOnly,
    page,
    pageSize,
    initialQuery,
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  function handleSurpriseMe() {
    if (works.length === 0) return;
    const pick = works[Math.floor(Math.random() * works.length)];
    if (pick) {
      router.push(`/works/${pick.slug || pick.id}`);
    }
  }

  function clearAllFilters() {
    setQuery("");
    setEraFilter("All");
    setFormFilter("All");
    setGenreFilter("All");
    setCatalogFilter("All");
    setInstrumentFilter("All");
    setDurationFilter("All");
    setMinDurationInput("");
    setMaxDurationInput("");
    setSpotlightFilter("All");
    setMoodFilter("All");
    setRoleFilter("All");
    setDifficultyFilter("All");
    setCuratorialFilter("All");
    setArrangementFilter("All");
    setKeyFilter("All");
    setPeriodFilter("All");
    setUnaccompaniedOnly(false);
    setPopularOnly(false);
    setImslpOnly(false);
    setParsedChips([]);
  }

  const activeChips = query.trim() ? liveParsed.chips : parsedChips;

  return (
    <div className="space-y-5">
      {/* Smart Repertoire Finder Banner */}
      <div className="bg-gradient-to-r from-[#f8f3e8] via-white to-[#f6efe0] dark:from-[#1f1b16] dark:via-[#191714] dark:to-[#211c15] rounded-2xl border border-amber-200/70 dark:border-amber-900/50 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-stone-700 dark:text-stone-200">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#8a6526] dark:text-[#d4af6a]">
            <Wand2 className="w-4 h-4" />
            Smart Repertoire Finder:
          </span>
          <span>Find</span>
          <SelectMenu
            variant="inline"
            value={eraFilter}
            onChange={setEraFilter}
            ariaLabel="Smart finder era"
            options={[
              { value: "All", label: "any-era" },
              { value: "RomanticAll", label: "Romantic (All)" },
              ...ERA_ORDER.map((e) => ({ value: e, label: e })),
            ]}
          />
          <SelectMenu
            variant="inline"
            value={formFilter}
            onChange={setFormFilter}
            ariaLabel="Smart finder form"
            options={[
              { value: "All", label: "any form" },
              ...FORM_OPTIONS.map((f) => ({ value: f, label: f })),
            ]}
          />
          <span>for</span>
          <SelectMenu
            variant="inline"
            value={instrumentFilter}
            onChange={setInstrumentFilter}
            ariaLabel="Smart finder instrument"
            options={INSTRUMENT_PRESETS.map((i) => ({
              value: i.value,
              label: i.value === "All" ? "any instrument" : i.label,
            }))}
          />
          <SelectMenu
            variant="inline"
            value={durationFilter}
            onChange={(v) => {
              setDurationFilter(v);
              setMinDurationInput("");
              setMaxDurationInput("");
            }}
            ariaLabel="Smart finder duration"
            options={DURATION_PRESETS.map((d) => ({
              value: d.value,
              label: d.value === "All" ? "any length" : d.label,
            }))}
          />
        </div>

        <button
          type="button"
          disabled={works.length === 0}
          onClick={handleSurpriseMe}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer shrink-0 disabled:opacity-40"
        >
          <Shuffle className="w-3.5 h-3.5" />
          Surprise Me from {total.toLocaleString()}
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-4 shadow-xs space-y-3">
        {/* Natural Search Bar */}
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 dark:text-stone-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Describe what you need (e.g. "romantic cello sonata 20-30 min", "fiery encore", "unaccompanied baroque")...'
              className="w-full pl-10 pr-9 py-2.5 text-sm bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 rounded-xl focus:outline-none focus:bg-white dark:focus:bg-[#141210] focus:border-[#9a7432] dark:focus:border-[#d4af6a]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                aria-label="Clear query"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SelectMenu
              value={arrangementFilter}
              onChange={setArrangementFilter}
              ariaLabel="Filter originals or arrangements"
              options={ARRANGEMENT_FILTER_OPTIONS}
            />

            <SelectMenu
              value={spotlightFilter}
              onChange={setSpotlightFilter}
              ariaLabel="Filter by composer spotlight"
              options={COMPOSER_SPOTLIGHT_OPTIONS}
            />

            <SelectMenu
              value={moodFilter}
              onChange={setMoodFilter}
              ariaLabel="Filter by mood"
              options={[
                { value: "All", label: "Any Mood" },
                ...MOOD_OPTIONS.map((m) => ({ value: m.value, label: m.label })),
              ]}
            />

            <SelectMenu
              value={roleFilter}
              onChange={setRoleFilter}
              ariaLabel="Filter by program role"
              options={[
                { value: "All", label: "Program Role" },
                ...PROGRAM_ROLE_OPTIONS.map((r) => ({
                  value: r.value,
                  label: r.label,
                })),
              ]}
            />

            <button
              type="button"
              onClick={() => setShowAdvancedTags((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                showAdvancedTags
                  ? "bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200"
                  : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-200 hover:border-stone-400 dark:hover:border-stone-600"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              More Filters
            </button>
          </div>
        </div>

        {/* Live parsed natural-query chips OR try-me discovery presets */}
        {activeChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#9a7432] dark:text-[#d4af6a] mr-1">
              <Sparkles className="w-3 h-3" />
              Understood:
            </span>
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                className="px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-[#8a6526] dark:text-[#e3c27d] font-medium text-[11px]"
              >
                {chip.label}
              </span>
            ))}
            {liveParsed.remainingText && (
              <span className="px-2.5 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 text-[11px]">
                Keyword: &ldquo;{liveParsed.remainingText}&rdquo;
              </span>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
            <span className="mr-0.5 font-medium">Try natural search:</span>
            {NATURAL_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setQuery(preset)}
                className="px-2.5 py-0.5 rounded-full bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a] hover:text-stone-900 dark:hover:text-stone-100 transition-colors cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
        )}

        {/* Instrument quick chips + Quick Toggles */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {INSTRUMENT_PRESETS.map((inst) => (
              <button
                key={inst.value}
                type="button"
                onClick={() => setInstrumentFilter(inst.value)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  instrumentFilter === inst.value
                    ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
                    : "bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:border-stone-400 dark:hover:border-stone-600"
                }`}
              >
                {inst.label}
              </button>
            ))}
            {instruments.length > 0 && (
              <SelectMenu
                value={
                  instruments.some((i) => i.slug === instrumentFilter)
                    ? instrumentFilter
                    : "All"
                }
                onChange={setInstrumentFilter}
                ariaLabel="Filter by exact instrument"
                options={[
                  { value: "All", label: "More Instruments..." },
                  ...instruments.map((i) => ({
                    value: i.slug,
                    label: i.name,
                  })),
                ]}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setUnaccompaniedOnly((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                unaccompaniedOnly
                  ? "bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200"
                  : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-200 hover:border-stone-400"
              }`}
            >
              Unaccompanied
            </button>

            <button
              type="button"
              onClick={() => setPopularOnly((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                popularOnly
                  ? "bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200"
                  : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-200 hover:border-stone-400"
              }`}
            >
              <Sparkles className="w-3 h-3" />
              Essential
            </button>

            <button
              type="button"
              onClick={() => setImslpOnly((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                imslpOnly
                  ? "bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200"
                  : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-200 hover:border-stone-400"
              }`}
            >
              <FileMusic className="w-3 h-3" />
              IMSLP
            </button>
          </div>
        </div>

        {/* Collapsible Advanced Tags & Exact Duration Row */}
        {showAdvancedTags && (
          <div className="pt-2.5 border-t border-stone-100 dark:border-stone-800 flex flex-wrap items-center gap-2">
            <SelectMenu
              value={difficultyFilter}
              onChange={setDifficultyFilter}
              ariaLabel="Filter by difficulty"
              options={[
                { value: "All", label: "Any Difficulty" },
                ...DIFFICULTY_OPTIONS.map((d) => ({
                  value: d.value,
                  label: d.label,
                })),
              ]}
            />

            <SelectMenu
              value={curatorialFilter}
              onChange={setCuratorialFilter}
              ariaLabel="Filter by curatorial theme"
              options={[
                { value: "All", label: "Curatorial Theme" },
                ...CURATORIAL_TAG_OPTIONS.map((t) => ({
                  value: t.value,
                  label: t.label,
                })),
              ]}
            />

            <SelectMenu
              value={genreFilter}
              onChange={setGenreFilter}
              ariaLabel="Filter by genre"
              options={[
                { value: "All", label: "All Genres" },
                ...GENRE_OPTIONS.map((g) => ({ value: g, label: g })),
              ]}
            />

            <SelectMenu
              value={catalogFilter}
              onChange={setCatalogFilter}
              ariaLabel="Filter by catalog system"
              options={[
                { value: "All", label: "All Catalogs" },
                ...CATALOG_OPTIONS.map((c) => ({ value: c, label: c })),
              ]}
            />

            <SelectMenu
              value={keyFilter}
              onChange={setKeyFilter}
              ariaLabel="Filter by key signature"
              options={[
                { value: "All", label: "Any Key" },
                ...KEY_OPTIONS.map((k) => ({ value: k, label: k })),
              ]}
            />

            <SelectMenu
              value={periodFilter}
              onChange={setPeriodFilter}
              ariaLabel="Filter by composition period"
              options={PERIOD_PRESETS}
            />

            {/* Exact duration range */}
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs">
              <Clock className="w-3.5 h-3.5 text-stone-400" />
              <input
                type="number"
                min={1}
                max={240}
                placeholder="Min"
                value={minDurationInput}
                onChange={(e) => {
                  setMinDurationInput(e.target.value);
                  setDurationFilter("All");
                }}
                className="w-12 bg-transparent text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none font-mono text-xs"
                aria-label="Minimum duration in minutes"
              />
              <span className="text-stone-400">–</span>
              <input
                type="number"
                min={1}
                max={240}
                placeholder="Max"
                value={maxDurationInput}
                onChange={(e) => {
                  setMaxDurationInput(e.target.value);
                  setDurationFilter("All");
                }}
                className="w-12 bg-transparent text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none font-mono text-xs"
                aria-label="Maximum duration in minutes"
              />
              <span className="text-stone-400">min</span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 pt-1">
          <span className="inline-flex items-center gap-2">
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Showing{" "}
            <strong className="text-stone-900 dark:text-stone-100">
              {rangeStart.toLocaleString()}–{rangeEnd.toLocaleString()}
            </strong>{" "}
            of{" "}
            <strong className="text-stone-900 dark:text-stone-100">
              {total.toLocaleString()}
            </strong>{" "}
            matching works
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 text-[#9a7432] dark:text-[#d4af6a] hover:underline font-medium cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Responsive Table */}
      <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 bg-[#faf8f4]/80 dark:bg-[#141210] text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                <th className="py-3.5 px-4">Catalog</th>
                <th className="py-3.5 px-4">Work &amp; Tags</th>
                <th className="py-3.5 px-4">Composer</th>
                <th className="py-3.5 px-4">Form &amp; Genre</th>
                <th className="py-3.5 px-4">Key</th>
                <th className="py-3.5 px-4 text-right">Year</th>
                <th className="py-3.5 px-4 text-right">Dur.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80 text-sm">
              {works.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 px-4 text-center text-stone-500 dark:text-stone-400"
                  >
                    {loading ? (
                      "Searching catalog..."
                    ) : (
                      <div className="space-y-3">
                        <p>
                          No works match{" "}
                          {query.trim() ? `"${query}"` : "your current filters"}.
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            openSuggestCatalogModal({
                              mode: "work",
                              query,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Propose Missing Work from Open Libraries
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                works.map((work) => {
                  const composer = work.composers;
                  const eraStyle = getEraStyle(composer?.era ?? "");
                  const moods = work.mood_tags ?? [];
                  const roles = work.program_roles ?? [];

                  return (
                    <tr
                      key={work.id}
                      className="hover:bg-[#faf8f4]/70 dark:hover:bg-[#221f1b]/80 transition-colors"
                    >
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        {work.catalog_display ? (
                          <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200 border border-stone-200/80 dark:border-stone-700">
                            {work.catalog_display}
                          </span>
                        ) : (
                          <span className="text-xs text-stone-400 dark:text-stone-600">
                            —
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top max-w-md">
                        <Link
                          href={`/works/${work.slug || work.id}`}
                          className="font-serif font-semibold text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a] transition-colors block leading-snug"
                        >
                          {work.title}
                        </Link>
                        {work.nickname && (
                          <span className="text-xs text-[#9a7432] dark:text-[#d4af6a] block mt-0.5">
                            &ldquo;{work.nickname}&rdquo;
                          </span>
                        )}
                        {work.instrumentation && (
                          <span className="text-[11px] text-stone-400 dark:text-stone-500 block mt-0.5">
                            {work.instrumentation}
                          </span>
                        )}
                        {(work.is_arrangement ||
                          moods.length > 0 ||
                          roles.length > 0 ||
                          work.difficulty_grade ||
                          work.imslp_url) && (
                          <div className="flex flex-wrap items-center gap-1 mt-1.5">
                            {work.is_arrangement && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 border border-indigo-200/70 dark:border-indigo-800/60 font-medium">
                                {formatArrangementType(work.arrangement_type)}
                                {work.arranger_name
                                  ? ` · Arr. ${work.arranger_name}`
                                  : ""}
                              </span>
                            )}
                            {roles.slice(0, 2).map((r) => (
                              <span
                                key={r}
                                className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-[#8a6526] dark:text-[#e3c27d] border border-amber-200/60 dark:border-amber-800/50 capitalize"
                              >
                                {r.replace("-", " ")}
                              </span>
                            ))}
                            {moods.slice(0, 2).map((m) => (
                              <span
                                key={m}
                                className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800/80 text-stone-600 dark:text-stone-300 capitalize"
                              >
                                {m}
                              </span>
                            ))}
                            {work.difficulty_grade && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-50 dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800 text-stone-500 dark:text-stone-400 capitalize">
                                {work.difficulty_grade}
                              </span>
                            )}
                            {work.imslp_url && (
                              <a
                                href={work.imslp_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#9a7432] dark:text-[#d4af6a] hover:underline ml-0.5"
                              >
                                <FileMusic className="w-3 h-3" />
                                IMSLP
                                <ExternalLink className="w-2.5 h-2.5 opacity-75" />
                              </a>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        {composer ? (
                          <div>
                            <Link
                              href={`/composers/${composer.slug}`}
                              className="font-medium text-stone-800 dark:text-stone-200 hover:text-[#9a7432] dark:hover:text-[#d4af6a] transition-colors block"
                            >
                              {composer.name}
                            </Link>
                            <span
                              className={`inline-block mt-1 text-[10px] px-2 py-0.5 rounded-full border ${eraStyle.bg} ${eraStyle.border} ${eraStyle.text}`}
                            >
                              {composer.era}
                            </span>
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200 font-medium">
                            {work.form || work.genre}
                          </span>
                          {work.form && work.form !== work.genre && (
                            <span className="text-[10px] text-stone-400 dark:text-stone-500 pl-1">
                              {work.genre}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap text-xs text-stone-600 dark:text-stone-400">
                        {work.key_signature ?? "—"}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap text-right font-mono text-xs text-stone-600 dark:text-stone-400">
                        {work.year_composed ?? "—"}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap text-right text-xs text-stone-500 dark:text-stone-400">
                        {work.duration_minutes ? (
                          <span className="inline-flex items-center justify-end gap-1 font-mono text-stone-700 dark:text-stone-200">
                            <Clock className="w-3 h-3 text-stone-400 dark:text-stone-500" />
                            {work.duration_minutes}m
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-stone-200 dark:border-stone-800 bg-[#faf8f4]/60 dark:bg-[#141210] text-xs">
            <span className="text-stone-500 dark:text-stone-400">
              Page{" "}
              <strong className="text-stone-900 dark:text-stone-100">
                {page}
              </strong>{" "}
              of{" "}
              <strong className="text-stone-900 dark:text-stone-100">
                {totalPages.toLocaleString()}
              </strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-stone-700 dark:text-stone-200 disabled:opacity-40 hover:border-stone-400 dark:hover:border-stone-500 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-stone-700 dark:text-stone-200 disabled:opacity-40 hover:border-stone-400 dark:hover:border-stone-500 cursor-pointer disabled:cursor-not-allowed"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

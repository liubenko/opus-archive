"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Search,
  X,
  Loader2,
  ArrowUpRight,
  Music,
  User,
  Sparkles,
  Clock,
  SlidersHorizontal,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { SearchCatalogResult, WorkWithComposer } from "@/types/database";
import { ComposerAvatar } from "./ComposerAvatar";
import { getEraStyle } from "@/lib/constants";
import { openSuggestCatalogModal } from "./SuggestCatalogModal";
import {
  containsCyrillic,
  translateCyrillicSearchQuery,
} from "@/lib/cyrillic-search";
import {
  buildWorksFinderUrl,
  formatArrangementType,
  isNaturalDiscoveryQuery,
  parseNaturalQuery,
  type ParsedChip,
} from "@/lib/natural-query";

const EXAMPLE_QUERIES = [
  "Romantic cello sonata 20-30 min",
  "Unaccompanied Baroque cello",
  "Fiery violin encore",
  "BWV 1007",
  "Moonlight",
  "Op. 27",
];

export function CatalogSearchBar() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchCatalogResult[]>([]);
  const [smartWorks, setSmartWorks] = useState<WorkWithComposer[]>([]);
  const [smartTotal, setSmartTotal] = useState<number>(0);
  const [smartChips, setSmartChips] = useState<ParsedChip[]>([]);
  const [isSmartMode, setIsSmartMode] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const parsedPreview = useMemo(() => parseNaturalQuery(query), [query]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSmartWorks([]);
      setSmartTotal(0);
      setSmartChips([]);
      setIsSmartMode(false);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    const timer = setTimeout(async () => {
      const parsed = parseNaturalQuery(trimmed);
      const natural = isNaturalDiscoveryQuery(parsed);

      if (natural) {
        try {
          const res = await fetch(
            `/api/v1/repertoire/search?q=${encodeURIComponent(trimmed)}&limit=8`
          );
          const json = (await res.json()) as {
            works?: WorkWithComposer[];
            total?: number;
            chips?: ParsedChip[];
          };
          if (!cancelled) {
            setIsSmartMode(true);
            setSmartWorks((json.works ?? []) as WorkWithComposer[]);
            setSmartTotal(Number(json.total ?? 0));
            setSmartChips((json.chips ?? parsed.chips) as ParsedChip[]);
            setResults([]);
            setIsLoading(false);
            setIsOpen(true);
          }
          return;
        } catch {
          // Fall through to standard catalog RPC
        }
      }

      const effectiveQuery = containsCyrillic(trimmed)
        ? translateCyrillicSearchQuery(trimmed)
        : trimmed;
      const { data, error } = await supabase.rpc("search_catalog", {
        query_text: effectiveQuery,
        max_results: 12,
      });

      if (!cancelled) {
        setIsSmartMode(false);
        setSmartWorks([]);
        setSmartTotal(0);
        setSmartChips([]);
        if (!error && data) {
          setResults(data);
        } else {
          setResults([]);
        }
        setIsLoading(false);
        setIsOpen(true);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const composerHits = results.filter((r) => r.result_type === "composer");
  const workHits = results.filter((r) => r.result_type === "work");
  const hasAnyHit = isSmartMode ? smartWorks.length > 0 : results.length > 0;

  return (
    <div ref={containerRef} className="relative w-full max-w-2xl">
      <div className="relative">
        <Search className="w-5 h-5 text-stone-400 dark:text-stone-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => {
            if (query.trim()) setIsOpen(true);
          }}
          placeholder='Search opus, composer, or describe music (e.g. "romantic cello sonata 20-30 min", "fiery violin encore")...'
          className="w-full pl-12 pr-11 py-3.5 rounded-xl bg-white dark:bg-[#141210] border border-stone-300/90 dark:border-stone-700/80 text-sm sm:text-base text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 shadow-sm focus:outline-none focus:ring-2 focus:ring-[#9a7432]/30 dark:focus:ring-[#d4af6a]/30 focus:border-[#9a7432] dark:focus:border-[#d4af6a] transition-all"
        />
        {isLoading ? (
          <Loader2 className="w-4 h-4 text-stone-400 animate-spin absolute right-4 top-1/2 -translate-y-1/2" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults([]);
              setSmartWorks([]);
              setSmartChips([]);
              setIsSmartMode(false);
              setIsOpen(false);
            }}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {/* Quick search pills */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
        <span className="mr-1">Try:</span>
        {EXAMPLE_QUERIES.map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => {
              setQuery(sample);
              setIsOpen(true);
            }}
            className="px-2.5 py-0.5 rounded-full bg-white/80 dark:bg-[#1f1c18] border border-stone-200 dark:border-stone-700/80 hover:border-[#9a7432]/60 dark:hover:border-[#d4af6a]/60 hover:text-stone-900 dark:hover:text-stone-100 transition-colors cursor-pointer"
          >
            {sample}
          </button>
        ))}
      </div>

      {/* Results Dropdown */}
      {isOpen && query.trim().length > 0 && (
        <div className="absolute left-0 right-0 mt-2 bg-white dark:bg-[#191714] rounded-xl border border-stone-200 dark:border-stone-700/80 shadow-xl overflow-hidden z-50 max-h-[72vh] overflow-y-auto">
          {/* Smart parsed filters header when natural query detected */}
          {isSmartMode && smartChips.length > 0 && (
            <div className="px-4 py-2.5 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/60 dark:border-amber-800/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#9a7432] dark:text-[#d4af6a] mr-1">
                  <Sparkles className="w-3 h-3" />
                  Smart Filter
                </span>
                {smartChips.map((chip) => (
                  <span
                    key={chip.key}
                    className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-white dark:bg-[#141210] border border-amber-300/70 dark:border-amber-700/60 text-stone-800 dark:text-stone-200"
                  >
                    {chip.label}
                  </span>
                ))}
              </div>
              <Link
                href={buildWorksFinderUrl(parsedPreview)}
                onClick={() => setIsOpen(false)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline shrink-0"
              >
                <SlidersHorizontal className="w-3 h-3" />
                Open all {smartTotal > 0 ? `(${smartTotal.toLocaleString()})` : ""} in Finder →
              </Link>
            </div>
          )}

          {isLoading && !hasAnyHit ? (
            <div className="p-6 text-center text-sm text-stone-500 dark:text-stone-400">
              Searching the archive...
            </div>
          ) : !hasAnyHit ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm text-stone-500 dark:text-stone-400">
                No matches found for &ldquo;{query}&rdquo; in the catalog yet.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {isSmartMode && (
                  <Link
                    href={buildWorksFinderUrl(parsedPreview)}
                    onClick={() => setIsOpen(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 text-xs font-semibold text-[#8a6526] dark:text-[#e3c27d] hover:bg-amber-50 dark:hover:bg-amber-950/40"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Adjust in Repertoire Finder
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    openSuggestCatalogModal({ mode: "work", query });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Propose Missing Work
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    openSuggestCatalogModal({ mode: "composer", query });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" />
                  Propose Composer
                </button>
              </div>
            </div>
          ) : isSmartMode ? (
            <div className="divide-y divide-stone-100 dark:divide-stone-800">
              <div className="p-2">
                <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5" />
                    Matching Repertoire ({smartWorks.length} of{" "}
                    {smartTotal.toLocaleString()})
                  </span>
                </div>
                <div className="space-y-0.5">
                  {smartWorks.map((w) => {
                    const eraStyle = w.composers
                      ? getEraStyle(w.composers.era)
                      : null;
                    return (
                      <Link
                        key={`smart-work-${w.id}`}
                        href={`/works/${w.slug || w.id}`}
                        onClick={() => setIsOpen(false)}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-stone-50 dark:hover:bg-[#23201c] transition-colors group"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {w.catalog_display && (
                              <span className="font-mono text-[11px] font-medium px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 border border-stone-200/80 dark:border-stone-700 shrink-0">
                                {w.catalog_display}
                              </span>
                            )}
                            <span className="font-medium text-sm text-stone-900 dark:text-stone-100 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors truncate">
                              {w.title}
                            </span>
                            {w.duration_minutes && (
                              <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-[#9a7432] dark:text-[#d4af6a] shrink-0">
                                <Clock className="w-3 h-3" />
                                {w.duration_minutes}m
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                            {w.composers && (
                              <span className="font-medium text-stone-700 dark:text-stone-300">
                                {w.composers.name}
                              </span>
                            )}
                            {eraStyle && w.composers && (
                              <span
                                className={`text-[10px] px-1.5 py-0.2 rounded-full border ${eraStyle.bg} ${eraStyle.border} ${eraStyle.text}`}
                              >
                                {w.composers.era}
                              </span>
                            )}
                            {w.form && (
                              <span className="text-[11px] text-stone-500 dark:text-stone-400">
                                · {w.form}
                              </span>
                            )}
                            {w.is_arrangement && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 border border-indigo-200/70 dark:border-indigo-800/60 font-medium">
                                {formatArrangementType(w.arrangement_type)}
                                {w.arranger_name ? ` · Arr. ${w.arranger_name}` : ""}
                              </span>
                            )}
                            {w.key_signature && (
                              <span className="text-[11px] text-stone-500 dark:text-stone-400">
                                · {w.key_signature}
                              </span>
                            )}
                            {(w.mood_tags ?? []).slice(0, 2).map((m) => (
                              <span
                                key={m}
                                className="text-[10px] px-1.5 py-0.2 rounded bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 capitalize"
                              >
                                {m}
                              </span>
                            ))}
                          </div>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-stone-300 dark:text-stone-600 group-hover:text-stone-700 dark:group-hover:text-stone-200 shrink-0" />
                      </Link>
                    );
                  })}
                </div>
              </div>

              <div className="px-4 py-2.5 bg-[#faf8f4] dark:bg-[#141210] flex items-center justify-between gap-2 text-xs">
                <span className="text-stone-500 dark:text-stone-400">
                  Refine by mood, duration, role, or ensemble
                </span>
                <Link
                  href={buildWorksFinderUrl(parsedPreview)}
                  onClick={() => setIsOpen(false)}
                  className="inline-flex items-center gap-1 font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  Open Repertoire Finder →
                </Link>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-stone-800">
              {composerHits.length > 0 && (
                <div className="p-2">
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" />
                    Composers ({composerHits.length})
                  </div>
                  <div className="space-y-0.5">
                    {composerHits.map((hit) => {
                      const eraStyle = getEraStyle(hit.era);
                      return (
                        <Link
                          key={`composer-${hit.id}`}
                          href={`/composers/${hit.composer_slug}`}
                          onClick={() => setIsOpen(false)}
                          className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-stone-50 dark:hover:bg-[#23201c] transition-colors group"
                        >
                          <ComposerAvatar
                            name={hit.title}
                            avatarUrl={hit.avatar_url}
                            era={hit.era}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-serif font-semibold text-stone-900 dark:text-stone-100 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors truncate">
                                {hit.title}
                              </span>
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-full border ${eraStyle.bg} ${eraStyle.border} ${eraStyle.text}`}
                              >
                                {hit.era}
                              </span>
                            </div>
                            {hit.subtitle && (
                              <p className="text-xs text-stone-500 dark:text-stone-400 truncate mt-0.5">
                                {hit.subtitle}
                              </p>
                            )}
                          </div>
                          <ArrowUpRight className="w-4 h-4 text-stone-300 dark:text-stone-600 group-hover:text-stone-700 dark:group-hover:text-stone-200 shrink-0" />
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}

              {workHits.length > 0 && (
                <div className="p-2">
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5" />
                    Works &amp; Catalog Entries ({workHits.length})
                  </div>
                  <div className="space-y-0.5">
                    {workHits.map((hit) => (
                      <Link
                        key={`work-${hit.id}`}
                        href={`/works/${hit.id}`}
                        onClick={() => setIsOpen(false)}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-stone-50 dark:hover:bg-[#23201c] transition-colors group"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {hit.catalog_display && (
                              <span className="font-mono text-[11px] font-medium px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 border border-stone-200/80 dark:border-stone-700 shrink-0">
                                {hit.catalog_display}
                              </span>
                            )}
                            <span className="font-medium text-sm text-stone-900 dark:text-stone-100 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors truncate">
                              {hit.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                            <span className="font-medium text-stone-700 dark:text-stone-300">
                              {hit.composer_name}
                            </span>
                            {hit.subtitle && (
                              <>
                                <span>·</span>
                                <span className="truncate">{hit.subtitle}</span>
                              </>
                            )}
                            {hit.year_value && (
                              <>
                                <span>·</span>
                                <span>{hit.year_value}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-stone-300 dark:text-stone-600 group-hover:text-stone-700 dark:group-hover:text-stone-200 shrink-0" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <div className="px-4 py-2.5 bg-[#faf8f4] dark:bg-[#141210] flex items-center justify-between gap-2 text-xs">
                <span className="text-stone-500 dark:text-stone-400">
                  Missing a piece or composer?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    openSuggestCatalogModal({ mode: "work", query });
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  Auto-fetch &amp; propose &ldquo;{query.slice(0, 24)}&rdquo; →
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

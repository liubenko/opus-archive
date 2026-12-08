"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  X,
  ArrowRight,
  Sparkles,
  Music,
  Volume2,
  FileMusic,
} from "lucide-react";
import type { MusicTerm } from "@/types/database";
import {
  CATEGORY_LABELS,
  getCategoryStyle,
  type TermOccurrenceWithWork,
} from "@/lib/excerpts";

interface TermStudyPopupProps {
  term: MusicTerm | null;
  occurrences?: TermOccurrenceWithWork[];
  currentWorkId?: number;
  onClose: () => void;
}

export function TermStudyPopup({
  term,
  occurrences = [],
  currentWorkId,
  onClose,
}: TermStudyPopupProps) {
  useEffect(() => {
    if (!term) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [term, onClose]);

  if (!term) return null;

  const otherOccurrences = occurrences.filter(
    (occ) => !currentWorkId || occ.work_id !== currentWorkId
  );
  const currentOccurrences = currentWorkId
    ? occurrences.filter((occ) => occ.work_id === currentWorkId)
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Music Dictionary: ${term.term}`}
    >
      <div
        className="w-full max-w-xl max-h-[88vh] overflow-y-auto bg-white dark:bg-[#191714] rounded-3xl border border-stone-200 dark:border-stone-800 shadow-2xl p-6 sm:p-7 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${getCategoryStyle(
                  term.category
                )}`}
              >
                {CATEGORY_LABELS[term.category] || term.category}
              </span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                {term.language}
              </span>
            </div>
            <h3 className="font-serif text-2xl sm:text-3xl font-bold text-[#1a1816] dark:text-[#f3efe6] leading-tight">
              {term.term}
            </h3>
            {term.pronunciation && (
              <p className="inline-flex items-center gap-1.5 text-xs font-mono text-stone-500 dark:text-stone-400">
                <Volume2 className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                /{term.pronunciation}/
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl border border-stone-200 dark:border-stone-800 text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
            aria-label="Close definition popup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Short Definition */}
        <div className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800/80 space-y-2">
          <p className="text-sm sm:text-base font-medium text-stone-900 dark:text-stone-100 leading-relaxed">
            {term.short_definition}
          </p>
          {term.full_description &&
            term.full_description !== term.short_definition && (
              <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                {term.full_description}
              </p>
            )}
        </div>

        {/* Technique Tip */}
        {term.technique_tip && (
          <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-900 dark:text-amber-300">
              <Sparkles className="w-3.5 h-3.5" />
              Performance &amp; Technique Tip
            </span>
            <p className="text-xs sm:text-sm text-amber-950/90 dark:text-amber-100/90 leading-relaxed">
              {term.technique_tip}
            </p>
          </div>
        )}

        {/* Usage in Current Work (if viewing an excerpt) */}
        {currentOccurrences.length > 0 && (
          <div className="space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 block">
              In This Excerpt
            </span>
            <div className="space-y-2">
              {currentOccurrences.map((occ) => (
                <div
                  key={occ.id}
                  className="p-3 rounded-xl bg-stone-50 dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800 text-xs text-stone-700 dark:text-stone-300"
                >
                  {occ.measure_ref && (
                    <span className="font-mono font-semibold text-[#9a7432] dark:text-[#d4af6a] mr-2">
                      {occ.measure_ref}
                    </span>
                  )}
                  {occ.context_note || "Featured in this passage."}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Cross-work Comparative Study References */}
        {otherOccurrences.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                Also Appears In ({otherOccurrences.length} reference{" "}
                {otherOccurrences.length === 1 ? "work" : "works"})
              </span>
            </div>
            <div className="space-y-2">
              {otherOccurrences.slice(0, 5).map((occ) => {
                const targetHref = occ.orchestral_excerpts
                  ? `/excerpts/${occ.orchestral_excerpts.slug}`
                  : occ.works
                    ? `/works/${occ.works.slug || occ.works.id}`
                    : "/works";
                return (
                  <Link
                    key={occ.id}
                    href={targetHref}
                    onClick={onClose}
                    className="group block p-3 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 hover:border-[#9a7432]/70 dark:hover:border-[#d4af6a]/70 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors truncate">
                          {occ.works?.composers?.name
                            ? `${occ.works.composers.name} — `
                            : ""}
                          {occ.works?.title || "Catalog Work"}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                          {occ.measure_ref && (
                            <span className="font-mono font-medium text-[#9a7432] dark:text-[#d4af6a]">
                              {occ.measure_ref}
                            </span>
                          )}
                          {occ.orchestral_excerpts && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100/70 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 font-medium text-[10px]">
                              <FileMusic className="w-2.5 h-2.5" />
                              Excerpt available
                            </span>
                          )}
                        </div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </div>
                    {occ.context_note && (
                      <p className="mt-1.5 text-[11px] text-stone-600 dark:text-stone-400 line-clamp-2 leading-relaxed">
                        {occ.context_note}
                      </p>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer CTA */}
        <div className="pt-3 border-t border-stone-200/80 dark:border-stone-800/80 flex items-center justify-between gap-3">
          {term.synonyms && term.synonyms.length > 0 ? (
            <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
              Also: {term.synonyms.slice(0, 3).join(", ")}
            </p>
          ) : (
            <span />
          )}
          <Link
            href={`/dictionary/${term.slug}`}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 transition-opacity shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Open Full Dictionary Entry
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}

interface MusicTermTextProps {
  text: string;
  terms: MusicTerm[];
  occurrencesByTermId?: Record<number, TermOccurrenceWithWork[]>;
  currentWorkId?: number;
  className?: string;
  onSelectTerm?: (term: MusicTerm) => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Automatically detects classical music dictionary terms (and synonyms) inside prose
 * and turns them into clickable dotted-underline triggers that open TermStudyPopup.
 */
export function MusicTermText({
  text,
  terms,
  occurrencesByTermId = {},
  currentWorkId,
  className,
  onSelectTerm,
}: MusicTermTextProps) {
  const [activeTerm, setActiveTerm] = useState<MusicTerm | null>(null);

  const { regex, lookup } = useMemo(() => {
    const map = new Map<string, MusicTerm>();
    const candidates: string[] = [];

    for (const t of terms) {
      const allLabels = [t.term, ...(t.synonyms ?? [])];
      for (const rawLabel of allLabels) {
        const clean = rawLabel.trim();
        // Skip ultra-short 1–2 char abbreviations like "p" or "f" in prose to avoid false positives
        if (clean.length < 4) continue;
        const lower = clean.toLowerCase();
        if (!map.has(lower)) {
          map.set(lower, t);
          candidates.push(clean);
        }
      }
    }

    // Match longest phrases first so "Andante con moto" wins over "Andante"
    candidates.sort((a, b) => b.length - a.length);

    if (candidates.length === 0) {
      return { regex: null, lookup: map };
    }

    const pattern = candidates.map(escapeRegExp).join("|");
    return {
      regex: new RegExp(`\\b(${pattern})\\b`, "gi"),
      lookup: map,
    };
  }, [terms]);

  const segments = useMemo(() => {
    if (!regex || !text) return [{ text, term: null as MusicTerm | null }];
    const result: { text: string; term: MusicTerm | null }[] = [];
    let lastIdx = 0;
    let match: RegExpExecArray | null;
    regex.lastIndex = 0;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        result.push({ text: text.slice(lastIdx, match.index), term: null });
      }
      const matchedText = match[0];
      const matchedTerm = lookup.get(matchedText.toLowerCase()) ?? null;
      result.push({ text: matchedText, term: matchedTerm });
      lastIdx = match.index + matchedText.length;
    }

    if (lastIdx < text.length) {
      result.push({ text: text.slice(lastIdx), term: null });
    }
    return result;
  }, [text, regex, lookup]);

  const handleTrigger = (t: MusicTerm) => {
    if (onSelectTerm) {
      onSelectTerm(t);
    } else {
      setActiveTerm(t);
    }
  };

  return (
    <>
      <span className={className}>
        {segments.map((seg, i) =>
          seg.term ? (
            <button
              key={`${seg.term.slug}-${i}`}
              type="button"
              onClick={() => handleTrigger(seg.term!)}
              title={`Click to study "${seg.term.term}" — ${seg.term.short_definition}`}
              className="inline font-medium text-[#8a6526] dark:text-[#e3c27d] underline decoration-dotted decoration-[#9a7432]/70 dark:decoration-[#d4af6a]/70 underline-offset-4 hover:bg-amber-100/70 dark:hover:bg-amber-950/60 rounded px-0.5 -mx-0.5 transition-colors cursor-pointer"
            >
              {seg.text}
            </button>
          ) : (
            <span key={i}>{seg.text}</span>
          )
        )}
      </span>

      {!onSelectTerm && (
        <TermStudyPopup
          term={activeTerm}
          occurrences={
            activeTerm ? occurrencesByTermId[activeTerm.id] ?? [] : []
          }
          currentWorkId={currentWorkId}
          onClose={() => setActiveTerm(null)}
        />
      )}
    </>
  );
}

interface TermPillBarProps {
  terms: {
    term: MusicTerm;
    measureRef?: string | null;
    contextNote?: string | null;
  }[];
  occurrencesByTermId: Record<number, TermOccurrenceWithWork[]>;
  currentWorkId?: number;
}

export function TermPillBar({
  terms,
  occurrencesByTermId,
  currentWorkId,
}: TermPillBarProps) {
  const [selectedTerm, setSelectedTerm] = useState<MusicTerm | null>(null);

  if (terms.length === 0) return null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {terms.map(({ term, measureRef }) => {
          const totalRefs = (occurrencesByTermId[term.id] ?? []).length;
          return (
            <button
              key={term.id}
              type="button"
              onClick={() => setSelectedTerm(term)}
              className="group inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/90 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-all text-left cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a] shrink-0" />
              <span className="font-serif text-sm font-semibold text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors">
                {term.term}
              </span>
              {measureRef && (
                <span className="font-mono text-[10px] text-stone-400 dark:text-stone-500">
                  {measureRef}
                </span>
              )}
              {totalRefs > 1 && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-amber-100/70 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200">
                  {totalRefs} works
                </span>
              )}
            </button>
          );
        })}
      </div>

      <TermStudyPopup
        term={selectedTerm}
        occurrences={
          selectedTerm ? occurrencesByTermId[selectedTerm.id] ?? [] : []
        }
        currentWorkId={currentWorkId}
        onClose={() => setSelectedTerm(null)}
      />
    </>
  );
}

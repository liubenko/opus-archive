import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeft,
  ChevronRight,
  Volume2,
  Sparkles,
  BookOpen,
  Music,
  FileMusic,
  ArrowRight,
  Tag,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { MusicTerm } from "@/types/database";
import {
  CATEGORY_LABELS,
  getCategoryStyle,
  type TermOccurrenceWithWork,
} from "@/lib/excerpts";

export const dynamic = "force-dynamic";

interface TermPageProps {
  params: Promise<{ slug: string }>;
}

async function fetchTerm(slug: string): Promise<MusicTerm | null> {
  const { data } = await supabase
    .from("music_terms")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  return (data as MusicTerm | null) ?? null;
}

export async function generateMetadata({
  params,
}: TermPageProps): Promise<Metadata> {
  const { slug } = await params;
  const term = await fetchTerm(slug);
  if (!term) return { title: "Term Not Found — Opus Archive" };
  return {
    title: `${term.term} — Music Dictionary | Opus Archive`,
    description: `${term.term} (${term.language}): ${term.short_definition}`,
  };
}

export default async function DictionaryTermPage({ params }: TermPageProps) {
  const { slug } = await params;
  const term = await fetchTerm(slug);
  if (!term) notFound();

  const [occurrencesRes, relatedRes] = await Promise.all([
    supabase
      .from("work_term_occurrences")
      .select(
        "id, term_id, work_id, excerpt_id, measure_ref, context_note, works(id, slug, title, catalog_display, year_composed, composers(name, slug)), orchestral_excerpts(id, slug, title, movement_label)"
      )
      .eq("term_id", term.id)
      .order("id", { ascending: true }),
    term.related_slugs && term.related_slugs.length > 0
      ? supabase
          .from("music_terms")
          .select("*")
          .in("slug", term.related_slugs)
      : Promise.resolve({ data: [] }),
  ]);

  const occurrences = (occurrencesRes.data ??
    []) as unknown as TermOccurrenceWithWork[];
  const relatedTerms = (relatedRes.data ?? []) as MusicTerm[];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400"
      >
        <Link
          href="/dictionary"
          className="inline-flex items-center gap-1 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Music Dictionary
        </Link>
        <ChevronRight className="w-3.5 h-3.5 opacity-50" />
        <span className="text-stone-800 dark:text-stone-200 font-medium">
          {term.term}
        </span>
      </nav>

      {/* Main Entry Card */}
      <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 sm:p-9 shadow-xs space-y-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-xs font-semibold uppercase tracking-wider px-3 py-0.5 rounded-full border ${getCategoryStyle(
                term.category
              )}`}
            >
              {CATEGORY_LABELS[term.category] || term.category}
            </span>
            <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
              {term.language}
            </span>
          </div>

          <h1 className="font-serif text-3xl sm:text-5xl font-bold text-[#1a1816] dark:text-[#f3efe6] leading-tight">
            {term.term}
          </h1>

          {term.pronunciation && (
            <p className="inline-flex items-center gap-2 text-sm font-mono text-stone-500 dark:text-stone-400">
              <Volume2 className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              /{term.pronunciation}/
            </p>
          )}
        </div>

        {/* Summary Definition */}
        <div className="p-5 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800/80 space-y-3">
          <p className="text-base sm:text-lg font-medium text-stone-900 dark:text-stone-100 leading-relaxed">
            {term.short_definition}
          </p>
          {term.full_description &&
            term.full_description !== term.short_definition && (
              <p className="text-sm sm:text-base text-stone-600 dark:text-stone-300 leading-relaxed">
                {term.full_description}
              </p>
            )}
        </div>

        {/* Performance & Technique Tip */}
        {term.technique_tip && (
          <div className="p-5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 space-y-2">
            <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-900 dark:text-amber-300">
              <Sparkles className="w-4 h-4" />
              Performance &amp; Orchestral Technique Tip
            </h2>
            <p className="text-sm sm:text-base text-amber-950/90 dark:text-amber-100/90 leading-relaxed">
              {term.technique_tip}
            </p>
          </div>
        )}

        {/* Synonyms */}
        {term.synonyms && term.synonyms.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 dark:border-stone-800/80">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 mr-1">
              <Tag className="w-3 h-3" />
              Also Written As:
            </span>
            {term.synonyms.map((syn) => (
              <span
                key={syn}
                className="px-2.5 py-0.5 rounded-lg bg-stone-100 dark:bg-stone-800 text-xs font-mono text-stone-700 dark:text-stone-300"
              >
                {syn}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Where It Appears in the Repertoire (Comparative Study) */}
      <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 sm:p-8 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#1a1816] dark:text-[#f3efe6] flex items-center gap-2">
              <Music className="w-5 h-5 text-[#9a7432] dark:text-[#d4af6a]" />
              Where It Appears in the Repertoire ({occurrences.length})
            </h2>
            <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-1">
              Compare how different composers use{" "}
              <span className="font-serif italic">{term.term}</span> across
              canonical works and orchestral audition excerpts.
            </p>
          </div>
        </div>

        {occurrences.length === 0 ? (
          <p className="text-sm text-stone-500 dark:text-stone-400 py-4">
            No repertoire occurrences linked yet. Explore{" "}
            <Link
              href="/excerpts"
              className="text-[#9a7432] dark:text-[#d4af6a] underline"
            >
              Orchestral Excerpts
            </Link>{" "}
            to see terms studied in context.
          </p>
        ) : (
          <div className="space-y-3">
            {occurrences.map((occ) => (
              <div
                key={occ.id}
                className="p-4 sm:p-5 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 space-y-2.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {occ.works?.composers && (
                        <Link
                          href={`/composers/${occ.works.composers.slug}`}
                          className="text-xs font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                        >
                          {occ.works.composers.name}
                        </Link>
                      )}
                      {occ.works?.catalog_display && (
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-stone-200/70 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                          {occ.works.catalog_display}
                        </span>
                      )}
                      {occ.measure_ref && (
                        <span className="font-mono text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                          · {occ.measure_ref}
                        </span>
                      )}
                    </div>
                    {occ.works && (
                      <Link
                        href={`/works/${occ.works.slug || occ.works.id}`}
                        className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a] transition-colors block"
                      >
                        {occ.works.title}
                      </Link>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {occ.orchestral_excerpts && (
                      <Link
                        href={`/excerpts/${occ.orchestral_excerpts.slug}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 transition-opacity"
                      >
                        <FileMusic className="w-3.5 h-3.5" />
                        Study Score Excerpt
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                    )}
                    {occ.works && (
                      <Link
                        href={`/works/${occ.works.slug || occ.works.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                      >
                        Work Page
                      </Link>
                    )}
                  </div>
                </div>

                {occ.context_note && (
                  <p className="text-sm text-stone-700 dark:text-stone-300 leading-relaxed">
                    {occ.context_note}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Related Terms */}
      {relatedTerms.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
            Related Musical Terms
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {relatedTerms.map((rt) => (
              <Link
                key={rt.id}
                href={`/dictionary/${rt.slug}`}
                className="group p-4 rounded-2xl bg-white dark:bg-[#191714] border border-stone-200/90 dark:border-stone-800/90 hover:border-[#9a7432]/70 dark:hover:border-[#d4af6a]/70 transition-all space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-serif font-bold text-base text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors">
                    {rt.term}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a]" />
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-2">
                  {rt.short_definition}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

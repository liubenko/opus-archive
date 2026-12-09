import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  FileMusic,
  Sparkles,
  BookOpen,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type {
  Composer,
  ExcerptEdition,
  Instrument,
  MusicTerm,
  OrchestralExcerpt,
  Work,
} from "@/types/database";
import type { TermOccurrenceWithWork } from "@/lib/excerpts";
import { ComposerAvatar } from "@/components/ComposerAvatar";
import { ExcerptStudioClient } from "@/components/ExcerptStudioClient";

export const dynamic = "force-dynamic";

interface ExcerptDetailPageProps {
  params: Promise<{ slug: string }>;
}

type ExcerptWithRelations = OrchestralExcerpt & {
  works: (Work & { composers: Composer | null }) | null;
  instruments: Instrument | null;
};

async function fetchExcerpt(slug: string): Promise<ExcerptWithRelations | null> {
  const { data } = await supabase
    .from("orchestral_excerpts")
    .select("*, works(*, composers(*)), instruments(*)")
    .eq("slug", slug)
    .maybeSingle();

  return (data as unknown as ExcerptWithRelations | null) ?? null;
}

export async function generateMetadata({
  params,
}: ExcerptDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const ex = await fetchExcerpt(slug);
  if (!ex) return { title: "Excerpt Not Found — Opus Archive" };

  const composerName = ex.works?.composers?.name;
  return {
    title: `${ex.title}${composerName ? ` — ${composerName}` : ""} | Orchestral Excerpts | Opus Archive`,
    description:
      ex.musical_context?.slice(0, 155) ||
      `Study ${ex.title} with interactive MusicXML score, bowings & fingerings editions, masterclass clips, and linked musical terms.`,
  };
}

export default async function ExcerptDetailPage({
  params,
}: ExcerptDetailPageProps) {
  const { slug } = await params;
  const excerpt = await fetchExcerpt(slug);
  if (!excerpt) notFound();

  const [editionsRes, termsRes, occurrencesRes] = await Promise.all([
    supabase
      .from("excerpt_editions")
      .select("*")
      .eq("excerpt_id", excerpt.id)
      .in("visibility", ["official", "public"])
      .order("created_at", { ascending: true }),
    supabase
      .from("music_terms")
      .select("*")
      .order("term", { ascending: true }),
    supabase
      .from("work_term_occurrences")
      .select(
        "id, term_id, work_id, excerpt_id, measure_ref, context_note, works(id, slug, title, catalog_display, year_composed, composers(name, slug)), orchestral_excerpts(id, slug, title, movement_label)"
      )
      .order("id", { ascending: true }),
  ]);

  const editions = (editionsRes.data ?? []) as ExcerptEdition[];
  const allTerms = (termsRes.data ?? []) as MusicTerm[];
  const allOccurrences = (occurrencesRes.data ??
    []) as unknown as TermOccurrenceWithWork[];

  const termsById = new Map<number, MusicTerm>();
  for (const t of allTerms) termsById.set(t.id, t);

  const occurrencesByTermId: Record<number, TermOccurrenceWithWork[]> = {};
  const excerptTermRefs: {
    term: MusicTerm;
    measureRef: string | null;
    contextNote: string | null;
  }[] = [];
  const seenExcerptTermIds = new Set<number>();

  for (const occ of allOccurrences) {
    if (!occurrencesByTermId[occ.term_id]) {
      occurrencesByTermId[occ.term_id] = [];
    }
    occurrencesByTermId[occ.term_id].push(occ);

    if (
      (occ.excerpt_id === excerpt.id || occ.work_id === excerpt.work_id) &&
      !seenExcerptTermIds.has(occ.term_id)
    ) {
      const term = termsById.get(occ.term_id);
      if (term) {
        seenExcerptTermIds.add(occ.term_id);
        excerptTermRefs.push({
          term,
          measureRef: occ.measure_ref,
          contextNote: occ.context_note,
        });
      }
    }
  }

  const work = excerpt.works;
  const composer = work?.composers ?? null;
  const instrument = excerpt.instruments;

  // Strip nested relations before passing OrchestralExcerpt prop to client
  const {
    works: _w,
    instruments: _i,
    ...plainExcerpt
  } = excerpt;
  void _w;
  void _i;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400 flex-wrap"
      >
        <Link
          href="/excerpts"
          className="inline-flex items-center gap-1 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Orchestral Excerpts
        </Link>
        {work && (
          <>
            <ChevronRight className="w-3.5 h-3.5 opacity-50" />
            <Link
              href={`/works/${work.slug || work.id}`}
              className="hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
            >
              {work.title}
            </Link>
          </>
        )}
        <ChevronRight className="w-3.5 h-3.5 opacity-50" />
        <span className="text-stone-800 dark:text-stone-200 font-medium truncate max-w-xs sm:max-w-md">
          {excerpt.movement_label || excerpt.title}
        </span>
      </nav>

      {/* Excerpt Hero Card */}
      <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 sm:p-8 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div className="space-y-3 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {instrument && (
                <span className="text-xs font-semibold px-3 py-0.5 rounded-full bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]">
                  {instrument.name}
                </span>
              )}
              {work?.catalog_display && (
                <span className="font-mono text-xs font-semibold px-2.5 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700">
                  {work.catalog_display}
                </span>
              )}
              {excerpt.measure_range && (
                <span className="font-mono text-xs font-semibold px-2.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/70">
                  {excerpt.measure_range}
                </span>
              )}
              {excerpt.difficulty_level && (
                <span className="text-xs font-semibold capitalize px-2.5 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                  {excerpt.difficulty_level}
                </span>
              )}
              {excerpt.is_featured && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/70">
                  <Sparkles className="w-3 h-3" />
                  Core Audition
                </span>
              )}
            </div>

            <div>
              <h1 className="font-serif text-2xl sm:text-4xl font-bold text-[#1a1816] dark:text-[#f3efe6] leading-tight">
                {excerpt.title}
              </h1>
              {excerpt.movement_label && (
                <p className="text-sm sm:text-base font-serif italic text-[#9a7432] dark:text-[#d4af6a] mt-1">
                  {excerpt.movement_label}
                </p>
              )}
            </div>

            {composer && (
              <Link
                href={`/composers/${composer.slug}`}
                className="inline-flex items-center gap-3 pt-1 group"
              >
                <ComposerAvatar
                  name={composer.name}
                  avatarUrl={composer.avatar_url}
                  era={composer.era}
                  size="sm"
                />
                <div className="leading-tight">
                  <span className="font-serif font-semibold text-sm text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors block">
                    {composer.name}
                  </span>
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    {work?.title}
                    {work?.year_composed ? ` (${work.year_composed})` : ""}
                  </span>
                </div>
              </Link>
            )}
          </div>

          <div className="flex flex-wrap lg:flex-col gap-2.5 shrink-0">
            {work && (
              <Link
                href={`/works/${work.slug || work.id}`}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Full Work Details
              </Link>
            )}
            {work?.imslp_url && (
              <a
                href={work.imslp_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] text-xs font-semibold text-stone-700 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors"
              >
                <FileMusic className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                Complete IMSLP Score
                <ExternalLink className="w-3 h-3 opacity-70" />
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Interactive Excerpt Studio */}
      <ExcerptStudioClient
        excerpt={plainExcerpt}
        initialEditions={editions}
        allTerms={allTerms}
        excerptTermRefs={excerptTermRefs}
        occurrencesByTermId={occurrencesByTermId}
        instrumentFamily={instrument?.family ?? null}
        instrumentSlug={instrument?.slug ?? null}
      />
    </div>
  );
}

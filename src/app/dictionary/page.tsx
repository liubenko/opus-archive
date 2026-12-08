import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, FileMusic, ArrowRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { MusicTerm } from "@/types/database";
import { DictionaryClient } from "@/components/DictionaryClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Classical Music Dictionary | Opus Archive",
  description:
    "Interactive classical music terminology dictionary with Italian, German, and French markings, string & orchestral performance tips, and cross-work repertoire references.",
};

export default async function DictionaryPage() {
  const [termsRes, occRes] = await Promise.all([
    supabase
      .from("music_terms")
      .select("*")
      .order("term", { ascending: true }),
    supabase.from("work_term_occurrences").select("term_id"),
  ]);

  const terms = (termsRes.data ?? []) as MusicTerm[];
  const occurrenceCountByTermId: Record<number, number> = {};
  for (const row of occRes.data ?? []) {
    occurrenceCountByTermId[row.term_id] =
      (occurrenceCountByTermId[row.term_id] ?? 0) + 1;
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      {/* Hero */}
      <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 sm:p-8 lg:p-10 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-3 max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/70 text-[#8a6526] dark:text-[#e3c27d] text-xs font-semibold">
              <BookOpen className="w-3.5 h-3.5" />
              Interactive Musical Lexicon
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[#1a1816] dark:text-[#f3efe6] tracking-tight">
              Classical Music Dictionary
            </h1>
            <p className="text-sm sm:text-base text-stone-600 dark:text-stone-300 leading-relaxed">
              Every tempo indication, articulation, bowing stroke, and musical
              form — complete with pronunciation, practical orchestral
              performance advice, and cross-referenced appearances across the
              repertoire.
            </p>
          </div>
          <Link
            href="/excerpts"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] text-xs font-semibold text-stone-800 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors shrink-0"
          >
            <FileMusic className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
            Study in Orchestral Excerpts
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>

      <DictionaryClient
        initialTerms={terms}
        occurrenceCountByTermId={occurrenceCountByTermId}
      />
    </div>
  );
}

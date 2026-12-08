import type { Metadata } from "next";
import Link from "next/link";
import { FileMusic, BookOpen, ArrowRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Instrument } from "@/types/database";
import {
  ExcerptsDirectoryClient,
  type ExcerptDirectoryItem,
} from "@/components/ExcerptsDirectoryClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Orchestral Excerpts & Masterclass Studio | Opus Archive",
  description:
    "Interactive orchestral audition excerpts with rendered MusicXML scores, editable bowing & fingering editions, timestamped masterclasses, form analysis, and contextual music dictionary.",
};

export default async function ExcerptsPage() {
  const [excerptsRes, editionsRes, instrumentsRes] = await Promise.all([
    supabase
      .from("orchestral_excerpts")
      .select(
        "*, works(id, slug, title, catalog_display, year_composed, composers(name, slug, era)), instruments(id, name, slug, family)"
      )
      .order("is_featured", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("excerpt_editions")
      .select("excerpt_id")
      .in("visibility", ["official", "public"]),
    supabase
      .from("instruments")
      .select("id, name, slug, family")
      .order("sort_order", { ascending: true }),
  ]);

  const editionCounts: Record<number, number> = {};
  for (const row of editionsRes.data ?? []) {
    editionCounts[row.excerpt_id] = (editionCounts[row.excerpt_id] ?? 0) + 1;
  }

  const excerpts = ((excerptsRes.data ?? []) as unknown as Omit<
    ExcerptDirectoryItem,
    "edition_count"
  >[]).map((ex) => ({
    ...ex,
    edition_count: editionCounts[ex.id] ?? 0,
  }));

  const instruments = (instrumentsRes.data ?? []) as Pick<
    Instrument,
    "id" | "name" | "slug" | "family"
  >[];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      {/* Hero */}
      <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 sm:p-8 lg:p-10 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-3 max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/70 text-[#8a6526] dark:text-[#e3c27d] text-xs font-semibold">
              <FileMusic className="w-3.5 h-3.5" />
              Orchestral Audition &amp; Masterclass Studio
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[#1a1816] dark:text-[#f3efe6] tracking-tight">
              Orchestral Excerpts
            </h1>
            <p className="text-sm sm:text-base text-stone-600 dark:text-stone-300 leading-relaxed">
              Study canonical orchestral audition passages with engraved
              MusicXML scores, forkable bowing &amp; fingering editions,
              timestamped reference clips, deep form analysis, and clickable
              music dictionary terms linked across works.
            </p>
          </div>
          <Link
            href="/dictionary"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] text-xs font-semibold text-stone-800 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors shrink-0"
          >
            <BookOpen className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
            Browse Music Dictionary
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>

      <ExcerptsDirectoryClient
        initialExcerpts={excerpts}
        instruments={instruments}
      />
    </div>
  );
}

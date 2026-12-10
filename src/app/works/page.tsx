import { supabase } from "@/lib/supabase";
import type { Instrument, WorkWithComposer } from "@/types/database";
import { WorksDirectory } from "@/components/WorksDirectory";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

interface WorksIndexPageProps {
  searchParams: Promise<{ instrument?: string; q?: string }>;
}

export default async function WorksIndexPage({
  searchParams,
}: WorksIndexPageProps) {
  const { instrument: rawInstrument, q: rawQ } = await searchParams;
  const initialInstrumentSlug = rawInstrument?.trim() || "All";
  const initialQuery = rawQ?.trim() || "";

  const { data: instrumentsData } = await supabase
    .from("instruments")
    .select("*")
    .order("sort_order", { ascending: true });
  const instruments = (instrumentsData ?? []) as Instrument[];

  const matchedInstrument =
    initialInstrumentSlug !== "All"
      ? instruments.find((i) => i.slug === initialInstrumentSlug)
      : undefined;

  let worksQuery = supabase
    .from("works")
    .select(
      "*, composers(id, name, slug, era, nationality, avatar_url, gender, is_underrepresented)",
      { count: "exact" }
    );

  if (matchedInstrument) {
    worksQuery = worksQuery.contains("featured_instruments", [
      matchedInstrument.slug,
    ]);
  }

  const { data, count } = await worksQuery
    .order("is_popular", { ascending: false })
    .order("year_composed", { ascending: true })
    .order("id", { ascending: true })
    .range(0, PAGE_SIZE - 1);

  const initialWorks = (data ?? []) as unknown as WorkWithComposer[];
  const initialTotal = count ?? initialWorks.length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <div className="space-y-2">
        <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9a7432] dark:text-[#d4af6a]">
          Master Catalog &amp; Repertoire Finder
        </span>
        <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[#1a1816] dark:text-[#f3efe6]">
          Classical Works &amp; Opus Index
        </h1>
        <p className="text-sm text-stone-600 dark:text-stone-400 max-w-3xl">
          Search across{" "}
          <strong className="text-stone-900 dark:text-stone-200">
            {initialTotal.toLocaleString()}
          </strong>{" "}
          cataloged compositions using natural phrases like{" "}
          <em>&ldquo;romantic cello sonata 20-30 min&rdquo;</em> or{" "}
          <em>&ldquo;fiery violin encore under 8 min&rdquo;</em>, or filter by era, form,
          mood, program role, difficulty, duration, and IMSLP availability.
        </p>
      </div>

      <WorksDirectory
        initialWorks={initialWorks}
        initialTotal={initialTotal}
        pageSize={PAGE_SIZE}
        instruments={instruments}
        initialInstrument={matchedInstrument ? matchedInstrument.slug : "All"}
        initialQuery={initialQuery}
      />
    </div>
  );
}

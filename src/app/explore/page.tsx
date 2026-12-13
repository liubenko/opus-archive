import { supabase } from "@/lib/supabase";
import type { ComposerRelation, ComposerWithWorkCount } from "@/types/database";
import type { EraNatGenreRow } from "@/components/AlluvialFlowChart";
import type { GenreAggregate, QuarterCenturyBucket } from "@/components/AnalyticsDashboard";
import { ExploreCommandCenter } from "@/components/explore/ExploreCommandCenter";
import { resolveBirthplace } from "@/lib/explore/places";
import { atlasEraHex, buildShortNames, dateToYear } from "@/lib/explore/types";
import type {
  ExploreComposer,
  ExploreData,
  ExploreJourney,
  ExploreMoment,
  ExploreRelation,
  ExploreVenue,
  ExploreWork,
} from "@/lib/explore/types";

export const dynamic = "force-dynamic";

interface ExploreAggregatesPayload {
  total_works?: number;
  imslp_works?: number;
  essential_works?: number;
  by_genre?: GenreAggregate[];
  era_nat_genre?: EraNatGenreRow[];
  by_quarter_century?: QuarterCenturyBucket[];
}

const PAGE = 1000;
const DATED_PAGES = 8; // up to 8,000 dated works

async function fetchDatedWorks() {
  const pages = await Promise.all(
    Array.from({ length: DATED_PAGES }, (_, i) =>
      supabase
        .from("works")
        .select("composer_id, year_composed")
        .not("year_composed", "is", null)
        .order("id", { ascending: true })
        .range(i * PAGE, i * PAGE + PAGE - 1)
    )
  );
  return pages.flatMap((p) => (p.data ?? []) as Array<{ composer_id: number; year_composed: number }>);
}

export default async function ExplorePage() {
  const [composersRes, relationsRes, aggRes, venuesRes, popularRes, dated, journeysRes, momentsRes] =
    await Promise.all([
      supabase
        .from("composers")
        .select("*, works(count)")
        .order("birth_year", { ascending: true }),
      supabase.from("composer_relations").select("*"),
      supabase.rpc("get_explore_aggregates"),
      supabase
        .from("venues")
        .select("id, name, slug, city, latitude, longitude, opened_year"),
      supabase
        .from("works")
        .select("id, title, slug, composer_id, year_composed, genre")
        .eq("is_popular", true)
        .not("year_composed", "is", null)
        .order("year_composed", { ascending: true })
        .range(0, 1999),
      fetchDatedWorks(),
      supabase
        .from("composer_journeys")
        .select("composer_id, start_date, end_date, place, latitude, longitude, kind, note")
        .order("start_date", { ascending: true }),
      supabase
        .from("composer_moments")
        .select("id, composer_id, moment_date, date_precision, kind, body, is_paraphrase, recipient, source, source_url, place, sort_order")
        .order("moment_date", { ascending: true })
        .order("sort_order", { ascending: true }),
    ]);

  const composers = (composersRes.data ?? []) as ComposerWithWorkCount[];
  const relations = (relationsRes.data ?? []) as ComposerRelation[];
  const agg = (aggRes.data ?? {}) as ExploreAggregatesPayload;

  const totalWorks = agg.total_works ?? 0;
  const essentialWorks = agg.essential_works ?? 0;

  // ── Shape a compact payload for the command center ───────────────────────
  const outputByComposer = new Map<number, Map<number, number>>();
  const outputByYear = new Map<number, number>();
  for (const w of dated) {
    if (!w.year_composed) continue;
    outputByYear.set(w.year_composed, (outputByYear.get(w.year_composed) ?? 0) + 1);
    let m = outputByComposer.get(w.composer_id);
    if (!m) outputByComposer.set(w.composer_id, (m = new Map()));
    m.set(w.year_composed, (m.get(w.year_composed) ?? 0) + 1);
  }

  const shortNames = buildShortNames(composers);
  const slimComposers: ExploreComposer[] = composers.map((c) => {
    const place = resolveBirthplace(c);
    const out = outputByComposer.get(c.id);
    return {
      id: c.id,
      name: c.name,
      short: shortNames.get(c.id) ?? c.name,
      slug: c.slug,
      birth: c.birth_year,
      death: c.death_year,
      era: c.era,
      hex: atlasEraHex(c.era),
      nationality: c.nationality,
      place: place.label,
      at: place.at,
      approx: place.approximate,
      avatar: c.avatar_url,
      notable: c.notable_for,
      works: c.works?.[0]?.count ?? 0,
      output: out ? [...out.entries()].sort((a, b) => a[0] - b[0]) : [],
    };
  });

  const slimRelations: ExploreRelation[] = relations.map((r) => ({
    s: r.source_composer_id,
    t: r.target_composer_id,
    type: r.relation_type,
    note: r.description ?? null,
  }));

  const slimVenues: ExploreVenue[] = (
    (venuesRes.data ?? []) as Array<{
      id: number;
      name: string;
      slug: string;
      city: string;
      latitude: number;
      longitude: number;
      opened_year: number | null;
    }>
  ).map((v) => ({
    id: v.id,
    name: v.name,
    slug: v.slug,
    city: v.city,
    at: [v.longitude, v.latitude],
    opened: v.opened_year,
  }));

  const slimWorks: ExploreWork[] = (
    (popularRes.data ?? []) as Array<{
      id: number;
      title: string;
      slug: string;
      composer_id: number;
      year_composed: number;
      genre: string | null;
    }>
  ).map((w) => ({
    id: w.id,
    title: w.title,
    slug: w.slug,
    composerId: w.composer_id,
    year: w.year_composed,
    genre: w.genre,
  }));

  const slimJourneys: ExploreJourney[] = (
    (journeysRes.data ?? []) as Array<{
      composer_id: number;
      start_date: string;
      end_date: string | null;
      place: string;
      latitude: number;
      longitude: number;
      kind: ExploreJourney["kind"];
      note: string | null;
    }>
  ).map((j) => ({
    c: j.composer_id,
    s: dateToYear(j.start_date),
    e: j.end_date ? dateToYear(j.end_date) : null,
    place: j.place,
    at: [j.longitude, j.latitude],
    kind: j.kind,
    note: j.note,
  }));

  const slimMoments: ExploreMoment[] = (
    (momentsRes.data ?? []) as Array<{
      id: number;
      composer_id: number;
      moment_date: string;
      date_precision: ExploreMoment["precision"];
      kind: ExploreMoment["kind"];
      body: string;
      is_paraphrase: boolean;
      recipient: string | null;
      source: string | null;
      source_url: string | null;
      place: string | null;
    }>
  ).map((m) => ({
    id: m.id,
    c: m.composer_id,
    t: dateToYear(m.moment_date),
    date: m.moment_date,
    precision: m.date_precision,
    kind: m.kind,
    body: m.body,
    paraphrase: m.is_paraphrase,
    to: m.recipient,
    source: m.source,
    url: m.source_url,
    place: m.place,
  }));

  const data: ExploreData = {
    journeys: slimJourneys,
    moments: slimMoments,
    composers: slimComposers,
    relations: slimRelations,
    venues: slimVenues,
    works: slimWorks,
    outputByYear: [...outputByYear.entries()].sort((a, b) => a[0] - b[0]),
    datedWorks: dated.length,
    flows: (agg.era_nat_genre ?? []).map((r) => ({
      era: r.era,
      nat: r.nationality?.trim() || "Other",
      genre: r.genre,
      n: r.count,
    })),
    totalWorks: totalWorks || essentialWorks,
  };

  return (
    <div className="pb-8 sm:pb-12">
      <ExploreCommandCenter data={data} />

    </div>
  );
}

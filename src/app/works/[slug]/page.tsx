import Link from "next/link";
import type { CSSProperties } from "react";
import { WorkSectionNav, type WorkSectionLink } from "@/components/WorkSectionNav";
import { WorkMovementRibbon } from "@/components/WorkMovementRibbon";
import { ComposerWorksShelf } from "@/components/ComposerWorksShelf";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeft,
  Calendar,
  Clock,
  ExternalLink,
  FileMusic,
  Layers,
  Music,
  Sparkles,
  BookOpen,
  ChevronRight,
  Globe2,
  MapPin,
  GitBranch,
  Landmark,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type {
  Composer,
  OperaDetails,
  OperaNumber,
  OperaRole,
  Work,
  WorkInstrumentationWithInstrument,
  WorkLandmark,
  WorkMovement,
  WorkRecording,
} from "@/types/database";
import { formatLifespan, getEraStyle } from "@/lib/constants";
import { ComposerAvatar } from "@/components/ComposerAvatar";
import {
  WorkListeningPanel,
  type WorkRecordingWithPerformers,
} from "@/components/WorkListeningPanel";
import { WorkImslpEditions } from "@/components/WorkImslpEditions";
import { WorkWorkspaceActions } from "@/components/WorkWorkspaceActions";
import { AdminWorkEnrichButton } from "@/components/AdminWorkEnrichButton";
import { SuggestWorkEditButton } from "@/components/SuggestWorkEditModal";
import {
  WorkMovementsSection,
  type MovementDictionaryTerm,
} from "@/components/WorkMovementsSection";
import { extractYouTubeId } from "@/lib/streaming";
import { WorkInstrumentationSection } from "@/components/WorkInstrumentationSection";
import {
  WorkArrangementsSection,
  type LinkedArrangementItem,
} from "@/components/WorkArrangementsSection";
import { OperaCompanionSection } from "@/components/OperaCompanionSection";
import { formatArrangementType } from "@/lib/natural-query";


/** First word of a title when it names a solo instrument ("Violin Concerto" -> "violin"). */
function leadInstrument(title: string): string | null {
  const first = title.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const known = [
    "violin", "viola", "cello", "piano", "flute", "oboe", "clarinet", "bassoon",
    "horn", "trumpet", "trombone", "guitar", "harp", "organ", "double", "harpsichord",
  ];
  return known.includes(first) ? first : null;
}

/** Rank same-genre works: same lead instrument first, then closest in composition year. */
function rankRelatedWorks<T extends { title: string; year_composed: number | null }>(
  rows: T[],
  title: string,
  year: number | null
): T[] {
  const lead = leadInstrument(title);
  const score = (w: T) => {
    const sameLead = lead && leadInstrument(w.title) === lead ? 0 : 1;
    const distance =
      year && w.year_composed ? Math.abs(w.year_composed - year) : 500;
    return sameLead * 1000 + distance;
  };
  return [...rows].sort((a, b) => score(a) - score(b));
}

export const dynamic = "force-dynamic";

interface WorkPageProps {
  params: Promise<{ slug: string }>;
}

const ENSEMBLE_SIZE_LABELS: Record<string, string> = {
  solo: "Solo",
  duo: "Duo",
  chamber: "Chamber Ensemble",
  chamber_orchestra: "Chamber Orchestra",
  full_orchestra: "Full Orchestra",
  choral: "Choral / Vocal",
  opera_stage: "Opera / Stage",
};

async function fetchWorkBySlugOrId(slugOrId: string) {
  const isNumericId = /^\d+$/.test(slugOrId);
  const query = supabase
    .from("works")
    .select("*, composers(*)");

  const { data } = isNumericId
    ? await query.eq("id", Number(slugOrId)).maybeSingle()
    : await query.eq("slug", slugOrId).maybeSingle();

  if (!data) return null;
  const { composers, ...work } = data as Work & { composers: Composer | null };
  return { work: work as Work, composer: composers };
}

export async function generateMetadata({
  params,
}: WorkPageProps): Promise<Metadata> {
  const { slug } = await params;
  const found = await fetchWorkBySlugOrId(slug);
  if (!found) {
    return { title: "Work Not Found — Opus Archive" };
  }
  const { work, composer } = found;
  const titleParts = [
    work.title,
    work.catalog_display ? `(${work.catalog_display})` : null,
    composer ? `— ${composer.name}` : null,
  ].filter(Boolean);

  const descriptionParts = [
    composer ? `${work.genre} by ${composer.name}` : work.genre,
    work.year_composed ? `composed in ${work.year_composed}` : null,
    work.key_signature ? `in ${work.key_signature}` : null,
    work.instrumentation ? `for ${work.instrumentation}` : null,
    work.duration_minutes ? `(~${work.duration_minutes} min)` : null,
  ].filter(Boolean);

  return {
    title: `${titleParts.join(" ")} | Opus Archive`,
    description:
      work.description ||
      `${descriptionParts.join(", ")}. View metadata, movements, and IMSLP sheet music on Opus Archive.`,
  };
}

export default async function WorkDetailPage({ params }: WorkPageProps) {
  const { slug } = await params;
  const found = await fetchWorkBySlugOrId(slug);

  if (!found) {
    notFound();
  }

  const { work, composer } = found;

  const [
    movementsRes,
    moreByComposerRes,
    similarWorksRes,
    liveEventsRes,
    instrumentationRes,
    recordingsRes,
    excerptsRes,
    originalWorkRes,
    arrangerComposerRes,
    arrangerPerformerRes,
    linkedArrangementsRes,
    operaDetailsRes,
    operaRolesRes,
    operaNumbersRes,
    dictionaryTermsRes,
    landmarksRes,
  ] = await Promise.all([
    supabase
      .from("work_movements")
      .select("*")
      .eq("work_id", work.id)
      .order("movement_number", { ascending: true }),
    composer
      ? supabase
          .from("works")
          .select("id, slug, title, nickname, catalog_display, genre, year_composed, is_popular, imslp_url")
          .eq("composer_id", composer.id)
          .neq("id", work.id)
          .order("is_popular", { ascending: false })
          .order("year_composed", { ascending: true })
          .limit(10)
      : Promise.resolve({ data: [] }),
    supabase
      .from("works")
      .select(
        "id, slug, title, catalog_display, genre, year_composed, imslp_url, composers(name, slug, era)"
      )
      .eq("genre", work.genre)
      .neq("composer_id", work.composer_id)
      .eq("is_popular", true)
      .limit(60),
    supabase
      .from("concert_event_works")
      .select(
        "event_id, concert_events(id, title, starts_at, ticket_url, venues(slug, name, short_name, city, country))"
      )
      .eq("work_id", work.id),
    supabase
      .from("work_instrumentation")
      .select("*, instruments(*)")
      .eq("work_id", work.id)
      .order("chair_order", { ascending: true }),
    supabase
      .from("work_recordings")
      .select(
        "*, work_recording_performers(id, billing_role, display_order, performers(id, slug, name, performer_type, instrument_or_role, avatar_url))"
      )
      .eq("work_id", work.id)
      .order("is_reference", { ascending: false })
      .order("recording_year", { ascending: false }),
    supabase
      .from("orchestral_excerpts")
      .select("id, slug, title, movement_label, measure_range, difficulty_level, instruments(name)")
      .eq("work_id", work.id)
      .order("created_at", { ascending: true }),
    work.original_work_id
      ? supabase
          .from("works")
          .select("id, slug, title, catalog_display, instrumentation, composers(name, slug)")
          .eq("id", work.original_work_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    work.arranger_composer_id
      ? supabase
          .from("composers")
          .select("name, slug")
          .eq("id", work.arranger_composer_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    work.arranger_performer_id
      ? supabase
          .from("performers")
          .select("name, slug")
          .eq("id", work.arranger_performer_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("works")
      .select(
        "id, slug, title, arrangement_type, arranger_name, instrumentation, key_signature, duration_minutes, arrangement_notes, arranger_composer_id, arranger_performer_id"
      )
      .eq("original_work_id", work.id)
      .order("title", { ascending: true }),
    work.genre === "Opera"
      ? supabase
          .from("opera_details")
          .select("*")
          .eq("work_id", work.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    work.genre === "Opera"
      ? supabase
          .from("opera_roles")
          .select("*")
          .eq("work_id", work.id)
          .order("sort_order", { ascending: true })
          .order("id", { ascending: true })
      : Promise.resolve({ data: [] }),
    work.genre === "Opera"
      ? supabase
          .from("opera_numbers")
          .select("*")
          .eq("work_id", work.id)
          .order("sort_order", { ascending: true })
          .order("id", { ascending: true })
      : Promise.resolve({ data: [] }),
    supabase
      .from("music_terms")
      .select("slug, term, category, language, pronunciation, short_definition, synonyms")
      .order("term", { ascending: true }),
    supabase
      .from("work_landmarks")
      .select("*")
      .eq("work_id", work.id)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true }),
  ]);

  const dictionaryTerms = (dictionaryTermsRes.data ?? []) as MovementDictionaryTerm[];
  const workLandmarks = (landmarksRes.data ?? []) as WorkLandmark[];

  const operaDetails = (operaDetailsRes.data ?? null) as OperaDetails | null;
  const operaRoles = (operaRolesRes.data ?? []) as OperaRole[];
  const operaNumbers = (operaNumbersRes.data ?? []) as OperaNumber[];

  const originalWork = (originalWorkRes.data ?? null) as unknown as {
    id: number;
    slug: string | null;
    title: string;
    catalog_display: string | null;
    instrumentation: string | null;
    composers: { name: string; slug: string } | null;
  } | null;
  const arrangerComposer = (arrangerComposerRes.data ?? null) as {
    name: string;
    slug: string;
  } | null;
  const arrangerPerformer = (arrangerPerformerRes.data ?? null) as {
    name: string;
    slug: string;
  } | null;

  const rawLinkedArrs = (linkedArrangementsRes.data ?? []) as Array<{
    id: number;
    slug: string | null;
    title: string;
    arrangement_type: string | null;
    arranger_name: string | null;
    instrumentation: string | null;
    key_signature: string | null;
    duration_minutes: number | null;
    arrangement_notes: string | null;
    arranger_composer_id: number | null;
    arranger_performer_id: number | null;
  }>;

  const arrCompIds = Array.from(
    new Set(rawLinkedArrs.map((a) => a.arranger_composer_id).filter(Boolean) as number[])
  );
  const arrPerfIds = Array.from(
    new Set(rawLinkedArrs.map((a) => a.arranger_performer_id).filter(Boolean) as number[])
  );
  const [arrCompsLookup, arrPerfsLookup] = await Promise.all([
    arrCompIds.length > 0
      ? supabase.from("composers").select("id, name, slug").in("id", arrCompIds)
      : Promise.resolve({ data: [] }),
    arrPerfIds.length > 0
      ? supabase.from("performers").select("id, name, slug").in("id", arrPerfIds)
      : Promise.resolve({ data: [] }),
  ]);
  const arrCompById = new Map(
    ((arrCompsLookup.data ?? []) as Array<{ id: number; name: string; slug: string }>).map(
      (c) => [c.id, { name: c.name, slug: c.slug }]
    )
  );
  const arrPerfById = new Map(
    ((arrPerfsLookup.data ?? []) as Array<{ id: number; name: string; slug: string }>).map(
      (p) => [p.id, { name: p.name, slug: p.slug }]
    )
  );
  const linkedArrangements: LinkedArrangementItem[] = rawLinkedArrs.map((a) => ({
    id: a.id,
    slug: a.slug,
    title: a.title,
    arrangement_type: a.arrangement_type,
    arranger_name: a.arranger_name,
    instrumentation: a.instrumentation,
    key_signature: a.key_signature,
    duration_minutes: a.duration_minutes,
    arrangement_notes: a.arrangement_notes,
    arranger_composer: a.arranger_composer_id
      ? arrCompById.get(a.arranger_composer_id) ?? null
      : null,
    arranger_performer: a.arranger_performer_id
      ? arrPerfById.get(a.arranger_performer_id) ?? null
      : null,
  }));

  const workExcerpts = (excerptsRes.data ?? []) as unknown as {
    id: number;
    slug: string;
    title: string;
    movement_label: string | null;
    measure_range: string | null;
    difficulty_level: string | null;
    instruments: { name: string } | null;
  }[];

  const movements = (movementsRes.data ?? []) as WorkMovement[];
  const structuredInstrumentation = (instrumentationRes.data ??
    []) as WorkInstrumentationWithInstrument[];
  const recordings = (recordingsRes.data ?? []) as unknown as WorkRecordingWithPerformers[];

  // Fetch per-recording landmark timestamps for all cataloged recordings of this work
  const recIds = recordings.map((r) => r.id);
  const recordingLandmarkTimesByRecId: Record<number, Record<number, number>> = {};
  if (recIds.length > 0 && workLandmarks.length > 0) {
    const { data: recLmRows } = await supabase
      .from("recording_landmark_times")
      .select("recording_id, landmark_id, timestamp_seconds")
      .in("recording_id", recIds);
    for (const row of recLmRows ?? []) {
      if (!recordingLandmarkTimesByRecId[row.recording_id]) {
        recordingLandmarkTimesByRecId[row.recording_id] = {};
      }
      recordingLandmarkTimesByRecId[row.recording_id][row.landmark_id] =
        row.timestamp_seconds;
    }
  }
  const moreByComposer = (moreByComposerRes.data ?? []) as Pick<
    Work,
    | "id"
    | "slug"
    | "title"
    | "nickname"
    | "catalog_display"
    | "genre"
    | "year_composed"
    | "is_popular"
    | "imslp_url"
  >[];
  const similarWorks = rankRelatedWorks(
    (similarWorksRes.data ?? []) as (Pick<
      Work,
      "id" | "slug" | "title" | "catalog_display" | "genre" | "year_composed" | "imslp_url"
    > & {
      composers: { name: string; slug: string; era: string } | null;
    })[],
    work.title,
    work.year_composed
  ).slice(0, 4);

  const eraStyle = getEraStyle(composer?.era ?? "");
  const effectiveMovementsCount =
    work.movements_count ?? (movements.length > 0 ? movements.length : null);
  // A one- or two-sentence note reads better as a hero lede than as its own section.
  const hasShortNote = Boolean(work.description && work.description.length <= 280);

  const topLevelMovements = movements.filter((m) => !m.parent_movement_id);
  const premiereLabel = work.premiere_date
    ? new Date(work.premiere_date).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;
  const heroFacts = [
    { icon: Calendar, label: "Composed", value: work.year_composed, mono: true },
    {
      icon: Landmark,
      label: "Premiere",
      value: premiereLabel ?? work.premiere_location_text,
      hint: premiereLabel ? work.premiere_location_text : null,
    },
    { icon: Music, label: "Key", value: work.key_signature },
    {
      icon: Clock,
      label: "Duration",
      value: work.duration_minutes ? `~${work.duration_minutes} min` : null,
    },
    // Movements get their own interactive ribbon when we know them; otherwise a plain count.
    ...(topLevelMovements.length >= 2
      ? []
      : [{ icon: Layers, label: "Movements", value: effectiveMovementsCount }]),
  ].filter(
    (f): f is typeof f & { value: string | number } =>
      f.value !== null && f.value !== undefined && f.value !== ""
  ) as {
    icon: typeof Calendar;
    label: string;
    value: string | number;
    mono?: boolean;
    hint?: string | null;
  }[];


  const livePerformances = ((liveEventsRes.data ?? []) as unknown as {
    event_id: number;
    concert_events: {
      id: number;
      title: string;
      starts_at: string;
      ticket_url: string | null;
      venues: {
        slug: string;
        name: string;
        short_name: string | null;
        city: string;
        country: string;
      } | null;
    } | null;
  }[])
    .map((r) => r.concert_events)
    .filter((ev): ev is NonNullable<typeof ev> => Boolean(ev))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  const navSections: WorkSectionLink[] = [
    { id: "overview", label: "Overview" },
    ...(work.description && !hasShortNote ? [{ id: "about", label: "Notes" }] : []),
    ...(movements.length > 0 ? [{ id: "movements", label: "Movements", count: movements.length }] : []),
    { id: "listen", label: "Listen", count: recordings.length || null },
    ...(workExcerpts.length > 0 ? [{ id: "excerpts", label: "Excerpts", count: workExcerpts.length }] : []),
    ...(work.imslp_url ? [{ id: "scores", label: "Scores" }] : []),
    ...(livePerformances.length > 0 ? [{ id: "live", label: "Live", count: livePerformances.length }] : []),
    ...((composer && moreByComposer.length > 0) || similarWorks.length > 0
      ? [{ id: "more", label: "Explore" }]
      : []),
  ];

  return (
    <div className="opus-work-page max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6 sm:space-y-8">
      <WorkSectionNav
        heroId="overview"
        title={work.title}
        subtitle={[composer?.name, work.catalog_display].filter(Boolean).join(" · ")}
        sections={navSections}
      />

      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400 flex-wrap"
      >
        <Link
          href="/works"
          className="inline-flex items-center gap-1 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Works Index
        </Link>
        {composer && (
          <>
            <ChevronRight className="w-3.5 h-3.5 opacity-50" />
            <Link
              href={`/composers/${composer.slug}`}
              className="hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
            >
              {composer.name}
            </Link>
          </>
        )}
        <ChevronRight className="w-3.5 h-3.5 opacity-50" />
        <span className="text-stone-800 dark:text-stone-200 font-medium truncate max-w-xs sm:max-w-md">
          {work.catalog_display || work.title}
        </span>
      </nav>

      {/* Main Work Hero Card */}
      <section
        id="overview"
        className="relative scroll-mt-32 bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 px-5 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10 shadow-xs space-y-7"
      >
        {/* ambient stage light, clipped to the card without clipping popovers */}
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
          <div className="absolute -top-32 -right-24 h-80 w-80 rounded-full bg-[#d4af6a]/[0.10] dark:bg-[#d4af6a]/[0.07] blur-3xl" />
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#d4af6a]/40 to-transparent" />
        </div>

        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-10">
          <div className="opus-stagger space-y-4 min-w-0">
            {/* Eyebrow: identity in one quiet line instead of a wall of pills */}
            <p
              style={{ "--i": 0 } as CSSProperties}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9a7432] dark:text-[#d4af6a]"
            >
              {[
                work.catalog_display,
                work.genre,
                work.ensemble_size_category
                  ? ENSEMBLE_SIZE_LABELS[work.ensemble_size_category]
                  : null,
              ]
                .filter(Boolean)
                .map((part, idx) => (
                  <span key={idx} className="inline-flex items-center gap-2">
                    {idx > 0 && <span className="h-1 w-1 rounded-full bg-current opacity-40" />}
                    <span className={idx === 0 && work.catalog_display ? "font-mono normal-case tracking-normal text-xs" : ""}>
                      {part}
                    </span>
                  </span>
                ))}
            </p>

            {/* Title & Nickname */}
            <div style={{ "--i": 1 } as CSSProperties}>
              <h1 className="font-serif text-[1.9rem] sm:text-5xl font-bold tracking-tight text-[#1a1816] dark:text-[#f3efe6] leading-[1.08] text-balance">
                {work.title}
              </h1>
              {work.original_title && work.original_title !== work.title && (
                <p className="text-sm text-stone-500 dark:text-stone-400 mt-1.5">
                  {work.original_title}
                </p>
              )}
              {work.nickname && (
                <p className="text-lg sm:text-xl font-serif italic text-[#9a7432] dark:text-[#d4af6a] mt-1.5">
                  &ldquo;{work.nickname}&rdquo;
                </p>
              )}
            </div>

            {/* Composer Mini-Card */}
            {composer && (
              <Link
                href={`/composers/${composer.slug}`}
                style={{ "--i": 2 } as CSSProperties}
                className="inline-flex items-center gap-3 group"
              >
                <ComposerAvatar
                  name={composer.name}
                  avatarUrl={composer.avatar_url}
                  era={composer.era}
                  size="sm"
                />
                <div className="leading-tight">
                  <span className="font-serif font-semibold text-base text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors block">
                    {composer.name}
                  </span>
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    {formatLifespan(composer.birth_year, composer.death_year)} ·{" "}
                    {composer.nationality}
                  </span>
                </div>
              </Link>
            )}

            {/* Short program note reads as the hero lede */}
            {hasShortNote && (
              <p
                style={{ "--i": 3 } as CSSProperties}
                className="max-w-2xl border-l-2 border-[#d4af6a]/50 pl-4 font-serif text-base sm:text-lg italic leading-relaxed text-stone-600 dark:text-stone-300 text-pretty"
              >
                {work.description}
              </p>
            )}

            {/* Character tags */}
            <div style={{ "--i": 4 } as CSSProperties} className="flex flex-wrap items-center gap-2 pt-1">
              {composer && (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full border ${eraStyle.bg} ${eraStyle.border} ${eraStyle.text}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${eraStyle.color}`} />
                  {composer.era}
                </span>
              )}
              {work.difficulty_grade && (
                <span className="text-xs font-medium capitalize px-2.5 py-1 rounded-full bg-stone-100/80 dark:bg-stone-800/60 text-stone-600 dark:text-stone-300 border border-stone-200/70 dark:border-stone-700/70">
                  {work.difficulty_grade}
                </span>
              )}
              {work.is_arrangement && (
                <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 border border-indigo-200/80 dark:border-indigo-800/70">
                  <GitBranch className="w-3 h-3" />
                  {formatArrangementType(work.arrangement_type)}
                </span>
              )}
              {work.is_popular && (
                <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/60">
                  <Sparkles className="w-3 h-3" />
                  Essential Repertoire
                </span>
              )}
            </div>

            {/* Arrangement / Transcription Provenance Card */}
            {work.is_arrangement && (
              <div style={{ "--i": 5 } as CSSProperties} className="mt-2 p-3.5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200/70 dark:border-indigo-900/60 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-stone-700 dark:text-stone-200">
                  <span className="inline-flex items-center gap-1 font-semibold text-indigo-800 dark:text-indigo-200">
                    <GitBranch className="w-3.5 h-3.5" />
                    {formatArrangementType(work.arrangement_type)}
                  </span>
                  {work.arranger_name && (
                    <span>
                      Arranged / Edited by{" "}
                      {arrangerComposer ? (
                        <Link
                          href={`/composers/${arrangerComposer.slug}`}
                          className="font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                        >
                          {work.arranger_name}
                        </Link>
                      ) : arrangerPerformer ? (
                        <Link
                          href={`/stage/artists/${arrangerPerformer.slug}`}
                          className="font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                        >
                          {work.arranger_name}
                        </Link>
                      ) : (
                        <strong className="font-semibold text-stone-900 dark:text-stone-100">
                          {work.arranger_name}
                        </strong>
                      )}
                    </span>
                  )}
                </div>
                {originalWork && (
                  <p className="text-stone-600 dark:text-stone-300">
                    Based on original work:{" "}
                    <Link
                      href={`/works/${originalWork.slug || originalWork.id}`}
                      className="font-serif font-semibold text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a] underline decoration-stone-300 dark:decoration-stone-700 underline-offset-2"
                    >
                      {originalWork.title}
                      {originalWork.catalog_display
                        ? ` (${originalWork.catalog_display})`
                        : ""}
                    </Link>
                    {originalWork.instrumentation
                      ? ` · ${originalWork.instrumentation}`
                      : ""}
                  </p>
                )}
                {work.arrangement_notes && (
                  <p className="text-stone-500 dark:text-stone-400 leading-relaxed">
                    {work.arrangement_notes}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Primary Score Actions */}
          <div className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-stretch lg:pt-1">
            {work.imslp_url ? (
              <a
                href={work.imslp_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs sm:text-sm font-semibold hover:opacity-90 transition-opacity shadow-xs whitespace-nowrap"
              >
                <FileMusic className="w-4 h-4 shrink-0" />
                Open IMSLP Score
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />
              </a>
            ) : composer?.imslp_url ? (
              <a
                href={composer.imslp_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-amber-300/80 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/40 text-[#8a6526] dark:text-[#e3c27d] text-xs sm:text-sm font-semibold hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors whitespace-nowrap"
              >
                <FileMusic className="w-4 h-4 shrink-0" />
                Composer on IMSLP
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />
              </a>
            ) : null}

            <WorkWorkspaceActions
              workId={work.id}
              defaultDuration={work.duration_minutes}
            />

            <SuggestWorkEditButton
              work={{
                id: work.id,
                title: work.title,
                genre: work.genre,
                catalog_display: work.catalog_display,
                year_composed: work.year_composed,
                key_signature: work.key_signature,
                duration_minutes: work.duration_minutes,
                instrumentation: work.instrumentation,
                imslp_url: work.imslp_url,
                description: work.description,
              }}
            />

            <AdminWorkEnrichButton
              work={{
                id: work.id,
                title: work.title,
                original_title: work.original_title,
                nickname: work.nickname,
                genre: work.genre,
                ensemble_size_category: work.ensemble_size_category,
                year_composed: work.year_composed,
                premiere_date: work.premiere_date,
                premiere_location_text: work.premiere_location_text,
                key_signature: work.key_signature,
                difficulty_grade: work.difficulty_grade,
                duration_minutes: work.duration_minutes,
                movements_count: effectiveMovementsCount,
                catalog_system: work.catalog_system,
                catalog_number: work.catalog_number,
                instrumentation: work.instrumentation,
                description: work.description,
                imslp_url: work.imslp_url,
                youtube_url: work.youtube_url,
                spotify_url: work.spotify_url,
                apple_music_url: work.apple_music_url,
                is_popular: work.is_popular,
              }}
              missingFields={[
                !work.year_composed ? "Year" : null,
                !work.key_signature ? "Key" : null,
                !work.duration_minutes ? "Duration" : null,
                movements.length === 0
                  ? "Movements & Lengths"
                  : movements.some((m) => !m.duration_seconds)
                    ? "Movement Lengths"
                    : null,
                !work.catalog_display ? "Catalog" : null,
                !work.instrumentation ? "Instrumentation" : null,
                !work.description ? "Program Note" : null,
                !work.imslp_url ? "IMSLP URL" : null,
                work.genre === "Opera" && (!operaDetails || operaRoles.length === 0)
                  ? "Opera Profile & Cast"
                  : null,
              ].filter((x): x is string => Boolean(x))}
            />
          </div>
        </div>

        {/* At-a-glance facts: even cells, dividers that run edge to edge */}
        <dl
          style={{ "--n": Math.max(heroFacts.length, 1) } as CSSProperties}
          className="grid grid-cols-2 sm:grid-cols-[repeat(var(--n),minmax(0,1fr))] gap-px overflow-hidden rounded-2xl border border-stone-200/80 dark:border-stone-800/80 bg-stone-200/80 dark:bg-stone-800/80"
        >
          {heroFacts.map((f, i) => (
            <div
              key={f.label}
              className={`min-w-0 bg-white dark:bg-[#191714] px-4 py-3.5 sm:px-5 ${
                heroFacts.length % 2 === 1 && i === heroFacts.length - 1 ? "col-span-2 sm:col-span-1" : ""
              }`}
            >
              <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400 dark:text-stone-500">
                <f.icon className="w-3 h-3" aria-hidden />
                {f.label}
              </dt>
              <dd
                className={`mt-1.5 text-[15px] font-semibold text-stone-900 dark:text-stone-100 leading-snug ${
                  f.mono ? "font-mono" : ""
                }`}
              >
                {f.value}
                {f.hint && (
                  <span className="block text-[11px] font-normal font-sans text-stone-500 dark:text-stone-400 truncate">
                    {f.hint}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>

        {/* Structure ribbon: movements as an invitation to explore */}
        <WorkMovementRibbon
          movements={topLevelMovements.map((m) => ({
            id: m.id,
            movement_number: m.movement_number,
            label: m.label,
            title: m.title,
            duration_seconds: m.duration_seconds,
            key_signature: m.key_signature,
          }))}
        />

        {/* Instrumentation */}
        <WorkInstrumentationSection
          workId={work.id}
          rawInstrumentation={work.instrumentation}
          initialRows={structuredInstrumentation}
          flat
        />
      </section>

      {/* Program Notes */}
      {work.description && !hasShortNote && (
        <section id="about" className="opus-reveal scroll-mt-32 bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90">
          <div className="px-5 sm:px-6 py-4 border-b border-stone-200/80 dark:border-stone-800/80">
            <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              Program Notes &amp; Historical Context
            </h2>
          </div>
          <p className="p-5 sm:p-6 max-w-3xl text-sm sm:text-base text-stone-700 dark:text-stone-300 leading-relaxed text-pretty">
            {work.description}
          </p>
        </section>
      )}

      {/* Opera Companion: Dramatic Profile, Cast & Roles, Synopsis, Signature Arias & Libretto */}
      {work.genre === "Opera" && (
        <OperaCompanionSection
          workId={work.id}
          workTitle={work.title}
          details={operaDetails}
          roles={operaRoles}
          numbers={operaNumbers}
        />
      )}

      {/* Arrangements, Transcriptions & Editions */}
      {!work.is_arrangement && (
        <WorkArrangementsSection
          originalWorkId={work.id}
          originalWorkTitle={work.title}
          originalInstrumentation={work.instrumentation}
          originalKey={work.key_signature}
          originalDuration={work.duration_minutes}
          arrangements={linkedArrangements}
        />
      )}

      {/* Structured Movements & Individual Lengths (no reveal wrapper: contains fixed drawers) */}
      <div id="movements" className="scroll-mt-32">
      <WorkMovementsSection
        workId={work.id}
        workTitle={work.title}
        composerName={composer?.name}
        hasYoutubeRecording={Boolean(
          extractYouTubeId(work.youtube_url) ||
            recordings.some((r) => Boolean(extractYouTubeId(r.youtube_url)))
        )}
        initialMovements={movements}
        dictionaryTerms={dictionaryTerms}
      />
      </div>

      {/* Listen & Reference Recordings */}
      <div id="listen" className="scroll-mt-32">
      <WorkListeningPanel
        workId={work.id}
        workSlug={work.slug || String(work.id)}
        title={work.title}
        composerName={composer?.name}
        catalogDisplay={work.catalog_display}
        youtubeUrl={work.youtube_url}
        spotifyUrl={work.spotify_url}
        appleMusicUrl={work.apple_music_url}
        recordingNotes={work.recording_notes}
        movements={movements.map((m) => ({
          id: m.id,
          movement_number: m.movement_number,
          label: m.label,
          title: m.title,
          duration_seconds: m.duration_seconds,
        }))}
        initialRecordings={recordings}
        initialLandmarks={workLandmarks}
        recordingLandmarkTimesByRecId={recordingLandmarkTimesByRecId}
      />
      </div>

      {/* Orchestral Excerpts & Audition Study */}
      {workExcerpts.length > 0 && (
        <section id="excerpts" className="opus-reveal scroll-mt-32 bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90">
          <div className="px-5 sm:px-6 py-4 border-b border-stone-200/80 dark:border-stone-800/80 flex items-center justify-between gap-3">
            <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
              <FileMusic className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              Orchestral Excerpts &amp; Audition Study
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/90 dark:border-stone-800 text-stone-600 dark:text-stone-300">
                {workExcerpts.length}
              </span>
            </h2>
            <Link
              href="/excerpts"
              className="text-xs font-medium text-[#9a7432] dark:text-[#d4af6a] hover:underline shrink-0"
            >
              All Excerpts →
            </Link>
          </div>
          <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {workExcerpts.map((ex) => (
              <Link
                key={ex.id}
                href={`/excerpts/${ex.slug}`}
                className="opus-lift group p-4 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a] flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ex.instruments?.name && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]">
                        {ex.instruments.name}
                      </span>
                    )}
                    {ex.measure_range && (
                      <span className="font-mono text-[10px] text-[#9a7432] dark:text-[#d4af6a] font-semibold">
                        {ex.measure_range}
                      </span>
                    )}
                  </div>
                  <p className="font-serif text-sm font-bold text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors">
                    {ex.title}
                  </p>
                  {ex.movement_label && (
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {ex.movement_label}
                    </p>
                  )}
                </div>
                <ChevronRight className="opus-lift-arrow w-4 h-4 text-stone-400 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] shrink-0 mt-1" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* IMSLP Sheet Music Editions */}
      {work.imslp_url && (
        <div id="scores" className="scroll-mt-32">
        <WorkImslpEditions
          workId={work.id}
          workTitle={work.title}
          imslpUrl={work.imslp_url}
          workKeySignature={work.key_signature}
        />
        </div>
      )}

      {/* Live Performances on World Stage */}
      {livePerformances.length > 0 && (
        <section id="live" className="opus-reveal scroll-mt-32 bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90">
          <div className="px-5 sm:px-6 py-4 border-b border-stone-200/80 dark:border-stone-800/80 flex items-center justify-between gap-3">
            <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              Live on the World Stage
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/90 dark:border-stone-800 text-stone-600 dark:text-stone-300">
                {livePerformances.length}
              </span>
            </h2>
            <Link
              href="/stage"
              className="text-xs font-medium text-[#9a7432] dark:text-[#d4af6a] hover:underline"
            >
              Open World Atlas →
            </Link>
          </div>
          <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {livePerformances.map((ev) => (
              <div
                key={ev.id}
                className="opus-lift p-3.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 hover:border-[#9a7432]/60 dark:hover:border-[#d4af6a]/50 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <span className="font-mono text-[11px] font-semibold text-[#9a7432] dark:text-[#d4af6a] block">
                    {new Date(ev.starts_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    })}
                  </span>
                  <p className="text-xs font-bold text-stone-900 dark:text-[#f3efe6] line-clamp-1">
                    {ev.title}
                  </p>
                  {ev.venues && (
                    <Link
                      href={`/stage/venues/${ev.venues.slug}`}
                      className="inline-flex items-center gap-1 text-[11px] text-stone-500 dark:text-stone-400 hover:text-[#d4af6a]"
                    >
                      <MapPin className="w-3 h-3" />
                      {ev.venues.short_name || ev.venues.name} · {ev.venues.city}
                    </Link>
                  )}
                </div>
                {ev.ticket_url && (
                  <a
                    href={ev.ticket_url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-[#d4af6a] shrink-0"
                    title="Official event page"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* More by Composer: life timeline + shelf */}
      {composer && moreByComposer.length > 0 && (
        <section id="more" className="opus-reveal scroll-mt-32 pt-2">
          <ComposerWorksShelf
            composer={{
              name: composer.name,
              slug: composer.slug,
              birth_year: composer.birth_year,
              death_year: composer.death_year,
            }}
            currentTitle={work.title}
            currentYear={work.year_composed}
            works={moreByComposer}
          />
        </section>
      )}

      {/* Similar Repertoire */}
      {similarWorks.length > 0 && (
        <section
          id={composer && moreByComposer.length > 0 ? "related" : "more"}
          className="opus-reveal scroll-mt-32 space-y-4"
        >
          <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6]">
            Related {work.genre} Repertoire
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {similarWorks.map((w) => (
              <Link
                key={w.id}
                href={`/works/${w.slug || w.id}`}
                className="opus-lift group bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-4 hover:border-[#9a7432]/60 dark:hover:border-[#d4af6a]/60 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <h3 className="font-serif font-semibold text-sm text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors line-clamp-1">
                    {w.title}
                  </h3>
                  <p className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${getEraStyle(w.composers?.era ?? "").color}`}
                    />
                    <span className="truncate">
                      {w.composers?.name}
                      {w.catalog_display ? ` · ${w.catalog_display}` : ""}
                    </span>
                  </p>
                </div>
                {w.year_composed && (
                  <span className="font-mono text-xs text-stone-400 dark:text-stone-500 shrink-0">
                    {w.year_composed}
                  </span>
                )}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Developer access, kept out of the musician-facing hero */}
      <p className="pt-2 text-center text-[11px] text-stone-400 dark:text-stone-500">
        <a
          href={`/api/v1/works/${work.slug || work.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 hover:text-stone-700 dark:hover:text-stone-300 transition-colors"
        >
          This work as JSON (API v1)
          <ExternalLink className="w-3 h-3" />
        </a>
      </p>
    </div>
  );
}

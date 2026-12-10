import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import {
  buildProgramSuggestions,
  detectStageInstruments,
  type ComposerRelationLink,
  type CuratorWork,
} from "@/lib/program-curator";

export const dynamic = "force-dynamic";

const WORK_CURATOR_SELECT =
  "id, slug, composer_id, title, catalog_display, genre, form, key_signature, year_composed, instrumentation, ensemble_size_category, duration_minutes, is_popular, difficulty_grade, description, mood_tags, program_roles, curatorial_tags, featured_instruments, composers(id, name, slug, era, nationality, birth_year, death_year, gender, is_underrepresented)";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      half1WorkIds?: number[];
      half2WorkIds?: number[];
      targetHalf?: 1 | 2;
      targetMinutes?: number;
      performerHint?: string;
      focus?: "balanced" | "fresh" | "women" | "thematic" | "virtuoso" | "encore";
      instrumentOverride?: string[];
    };

    const half1WorkIds = Array.isArray(body.half1WorkIds)
      ? body.half1WorkIds.filter((n) => Number.isFinite(n))
      : [];
    const half2WorkIds = Array.isArray(body.half2WorkIds)
      ? body.half2WorkIds.filter((n) => Number.isFinite(n))
      : [];
    const targetHalf: 1 | 2 = body.targetHalf === 1 ? 1 : 2;
    const focus = body.focus ?? "balanced";
    const targetMinutes = Math.min(
      90,
      Math.max(5, Number(body.targetMinutes) || (focus === "encore" ? 8 : 35))
    );
    const performerHint = body.performerHint?.trim() || undefined;

    const allIds = Array.from(new Set([...half1WorkIds, ...half2WorkIds]));

    // 1. Load existing program works
    let existingWorks: CuratorWork[] = [];
    if (allIds.length > 0) {
      const { data } = await supabase
        .from("works")
        .select(WORK_CURATOR_SELECT)
        .in("id", allIds);
      existingWorks = (data ?? []) as unknown as CuratorWork[];
    }

    const workById = new Map<number, CuratorWork>();
    for (const w of existingWorks) workById.set(w.id, w);

    const half1Works = half1WorkIds
      .map((id) => workById.get(id))
      .filter(Boolean) as CuratorWork[];
    const half2Works = half2WorkIds
      .map((id) => workById.get(id))
      .filter(Boolean) as CuratorWork[];

    // 2. Detect stage instruments (or apply user override)
    const stageInstruments =
      Array.isArray(body.instrumentOverride) && body.instrumentOverride.length > 0
        ? body.instrumentOverride
        : detectStageInstruments([...half1Works, ...half2Works], performerHint);

    // 3. Load composer_relations for all composers currently in the program
    const composerIds = Array.from(
      new Set(existingWorks.map((w) => w.composer_id))
    );
    let relations: ComposerRelationLink[] = [];
    const relatedComposerIds = new Set<number>();

    if (composerIds.length > 0) {
      const idList = composerIds.join(",");
      const { data: relRows } = await supabase
        .from("composer_relations")
        .select(
          "source_composer_id, target_composer_id, relation_type, strength, description"
        )
        .or(`source_composer_id.in.(${idList}),target_composer_id.in.(${idList})`);

      relations = (relRows ?? []) as ComposerRelationLink[];
      for (const r of relations) {
        if (!composerIds.includes(r.source_composer_id)) {
          relatedComposerIds.add(r.source_composer_id);
        }
        if (!composerIds.includes(r.target_composer_id)) {
          relatedComposerIds.add(r.target_composer_id);
        }
      }
    }

    // 4. Fetch focused candidate pools in parallel using our GIN indexes
    const primaryLeadInstrument =
      stageInstruments.find((i) => i !== "piano") ?? stageInstruments[0] ?? null;

    const poolPromises: Promise<CuratorWork[]>[] = [];

    // Pool A: Top works matching stage instrumentation (exact or primary lead instrument)
    poolPromises.push(
      (async () => {
        let q = supabase.from("works").select(WORK_CURATOR_SELECT);
        if (stageInstruments.length > 0 && stageInstruments.length <= 2) {
          q = q.contains("featured_instruments", stageInstruments);
        } else if (primaryLeadInstrument) {
          q = q.contains("featured_instruments", [primaryLeadInstrument]);
        }
        const { data } = await q
          .order("is_popular", { ascending: false })
          .order("duration_minutes", { ascending: false, nullsFirst: false })
          .limit(180);
        return (data ?? []) as unknown as CuratorWork[];
      })()
    );

    // Pool B: Unaccompanied / solo works for the lead instrument (e.g. Solo Cello in a Cello + Piano recital)
    if (primaryLeadInstrument && stageInstruments.length >= 2) {
      poolPromises.push(
        (async () => {
          const { data } = await supabase
            .from("works")
            .select(WORK_CURATOR_SELECT)
            .contains("featured_instruments", [primaryLeadInstrument])
            .eq("ensemble_size_category", "solo")
            .order("is_popular", { ascending: false })
            .order("duration_minutes", { ascending: false, nullsFirst: false })
            .limit(60);
          return (data ?? []) as unknown as CuratorWork[];
        })()
      );
    }

    // Pool C: Fresh voices, overlooked composers & rarely performed gems matching lead instrument
    poolPromises.push(
      (async () => {
        let q = supabase
          .from("works")
          .select(WORK_CURATOR_SELECT)
          .or("curatorial_tags.cs.{underrepresented},is_popular.eq.false")
          .not("duration_minutes", "is", null);
        if (primaryLeadInstrument) {
          q = q.contains("featured_instruments", [primaryLeadInstrument]);
        }
        const { data } = await q
          .order("duration_minutes", { ascending: false, nullsFirst: false })
          .limit(90);
        return (data ?? []) as unknown as CuratorWork[];
      })()
    );

    // Pool D: Works by historically connected composers (via composer_relations)
    if (relatedComposerIds.size > 0) {
      poolPromises.push(
        (async () => {
          let q = supabase
            .from("works")
            .select(WORK_CURATOR_SELECT)
            .in("composer_id", Array.from(relatedComposerIds));
          if (primaryLeadInstrument) {
            q = q.contains("featured_instruments", [primaryLeadInstrument]);
          }
          const { data } = await q
            .order("is_popular", { ascending: false })
            .order("duration_minutes", { ascending: false, nullsFirst: false })
            .limit(80);
          return (data ?? []) as unknown as CuratorWork[];
        })()
      );
    }

    // Pool E: Short encore / showpiece candidates for lead instrument
    if (primaryLeadInstrument) {
      poolPromises.push(
        (async () => {
          const { data } = await supabase
            .from("works")
            .select(WORK_CURATOR_SELECT)
            .contains("featured_instruments", [primaryLeadInstrument])
            .overlaps("program_roles", ["encore", "showpiece"])
            .order("is_popular", { ascending: false })
            .limit(60);
          return (data ?? []) as unknown as CuratorWork[];
        })()
      );
    }

    const pools = await Promise.all(poolPromises);
    const mergedMap = new Map<number, CuratorWork>();
    for (const pool of pools) {
      for (const w of pool) {
        if (!mergedMap.has(w.id)) mergedMap.set(w.id, w);
      }
    }

    const result = buildProgramSuggestions({
      half1Works,
      half2Works,
      targetHalf,
      targetMinutes,
      performerHint:
        body.instrumentOverride && body.instrumentOverride.length > 0
          ? body.instrumentOverride.join(" ")
          : performerHint,
      focus,
      candidates: Array.from(mergedMap.values()),
      relations,
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error("program suggest error:", err);
    return NextResponse.json(
      { error: "Failed to generate program suggestions" },
      { status: 500 }
    );
  }
}

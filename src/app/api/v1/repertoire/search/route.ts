import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { parseNaturalQuery } from "@/lib/natural-query";

export const dynamic = "force-dynamic";

function parseList(val: string | null): string[] {
  if (!val) return [];
  return val
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function isMilestoneYear(year: number | null, targetYear: number): boolean {
  if (!year) return false;
  const diff = targetYear - year;
  return diff >= 25 && diff % 25 === 0;
}

const SINGLE_MOVEMENT_ROW_RE = /:\s*(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\.\s/i;

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const rawQ = sp.get("q")?.trim() ?? "";
    const parsed = parseNaturalQuery(rawQ);

    // Merge explicit query params with parsed natural-language facets
    const explicitEras = parseList(sp.get("era"));
    const eras = explicitEras.length > 0 ? explicitEras : parsed.eras;

    const gender = sp.get("gender")?.trim() || parsed.gender;
    const explicitNats = parseList(sp.get("nationality"));
    const nationalities =
      explicitNats.length > 0 ? explicitNats : parsed.nationalities;

    const explicitInstruments = parseList(sp.get("instrument"));
    const instruments =
      explicitInstruments.length > 0 ? explicitInstruments : parsed.instruments;

    const form = sp.get("form")?.trim() || parsed.form;
    const genre = sp.get("genre")?.trim() || null;
    const catalog = sp.get("catalog")?.trim() || null;
    const difficulty = sp.get("difficulty")?.trim() || parsed.difficulty;
    const ensembleSize = sp.get("ensemble")?.trim() || parsed.ensembleSize;
    const keyQuery = sp.get("key")?.trim() || parsed.keyQuery;
    const period = sp.get("period")?.trim() || null;

    const explicitMoods = parseList(sp.get("mood"));
    const moods = explicitMoods.length > 0 ? explicitMoods : parsed.moods;

    const explicitRoles = parseList(sp.get("role"));
    const programRoles =
      explicitRoles.length > 0 ? explicitRoles : parsed.programRoles;

    const explicitTags = parseList(sp.get("tag"));
    const curatorialTags = Array.from(
      new Set([...parsed.curatorialTags, ...explicitTags])
    );

    const unaccompanied =
      sp.get("unaccompanied") === "true" || parsed.unaccompanied;
    if (unaccompanied && !curatorialTags.includes("unaccompanied")) {
      curatorialTags.push("unaccompanied");
    }

    const livingOnly = sp.get("livingOnly") === "true" || parsed.livingOnly;
    const popularOnly = sp.get("popularOnly") === "true";
    const imslpOnly = sp.get("imslpOnly") === "true";

    const arrangementParam = sp.get("arrangement")?.trim() || null;
    const arrangementFilter =
      arrangementParam && arrangementParam !== "All"
        ? arrangementParam
        : parsed.arrangementFilter;
    const arrangerQuery = sp.get("arranger")?.trim() || parsed.arrangerQuery;

    const voiceType = sp.get("voice")?.trim() || parsed.voiceType;
    const fachQuery = sp.get("fach")?.trim() || parsed.fachQuery;
    const operaLanguage = sp.get("language")?.trim() || parsed.operaLanguage;

    const annivRaw = sp.get("anniversaryYear");
    const anniversaryYear = annivRaw
      ? Number(annivRaw) || null
      : parsed.anniversaryYear;

    const minDurParam = sp.get("minDuration");
    const maxDurParam = sp.get("maxDuration");
    const minDuration =
      minDurParam !== null && minDurParam !== ""
        ? Number(minDurParam)
        : parsed.minDuration;
    const maxDuration =
      maxDurParam !== null && maxDurParam !== ""
        ? Number(maxDurParam)
        : parsed.maxDuration;

    const page = Math.max(1, Number(sp.get("page") || "1") || 1);
    const limit = Math.min(60, Math.max(1, Number(sp.get("limit") || "30") || 30));

    // Step 0: Opera Companion filters (voice type / Fach & original opera language)
    let operaWorkIds: number[] | null = null;
    let operaLanguageWorkIds: number[] = [];
    const skipNationalityInComposerFilter =
      Boolean(operaLanguage) && explicitNats.length === 0;

    if (voiceType || operaLanguage) {
      const [rolesRes, numbersRes, langRes] = await Promise.all([
        voiceType
          ? supabase
              .from("opera_roles")
              .select("work_id, voice_type, fach")
              .ilike("voice_type", voiceType)
          : Promise.resolve({ data: [] }),
        voiceType
          ? supabase
              .from("opera_numbers")
              .select("work_id, voice_types, fach")
              .contains("voice_types", [voiceType])
          : Promise.resolve({ data: [] }),
        operaLanguage
          ? supabase
              .from("opera_details")
              .select("work_id")
              .ilike("original_language", `%${operaLanguage}%`)
          : Promise.resolve({ data: [] }),
      ]);

      operaLanguageWorkIds = Array.from(
        new Set(((langRes.data ?? []) as Array<{ work_id: number }>).map((r) => r.work_id))
      );

      if (voiceType) {
        const combinedVoiceRows = [
          ...((rolesRes.data ?? []) as Array<{ work_id: number; fach: string | null }>),
          ...((numbersRes.data ?? []) as Array<{ work_id: number; fach: string | null }>),
        ];

        let voiceIds: number[];
        if (fachQuery) {
          const fq = fachQuery.toLowerCase();
          const fachMatches = combinedVoiceRows
            .filter((r) => (r.fach || "").toLowerCase().includes(fq))
            .map((r) => r.work_id);
          voiceIds = Array.from(
            new Set(
              fachMatches.length > 0
                ? fachMatches
                : combinedVoiceRows.map((r) => r.work_id)
            )
          );
        } else {
          voiceIds = Array.from(new Set(combinedVoiceRows.map((r) => r.work_id)));
        }

        if (operaLanguage && operaLanguageWorkIds.length > 0) {
          const langSet = new Set(operaLanguageWorkIds);
          const intersected = voiceIds.filter((id) => langSet.has(id));
          operaWorkIds = intersected;
        } else {
          operaWorkIds = voiceIds;
        }

        if (operaWorkIds.length === 0) {
          return NextResponse.json({
            parsed,
            chips: parsed.chips,
            works: [],
            total: 0,
            page,
            limit,
          });
        }
      }
    }

    // Step 1: Composer-level filters (era, gender, nationality, living, anniversary)
    let composerIds: number[] | null = null;
    let operaLanguageFallbackComposerIds: number[] = [];
    const applyNationalityDirectly =
      nationalities.length > 0 && !skipNationalityInComposerFilter;
    const needsComposerFilter =
      eras.length > 0 ||
      Boolean(gender) ||
      applyNationalityDirectly ||
      livingOnly ||
      anniversaryYear !== null;

    if (needsComposerFilter) {
      let cQuery = supabase
        .from("composers")
        .select("id, birth_year, death_year, nationality");

      if (eras.length > 0) cQuery = cQuery.in("era", eras);
      if (gender) cQuery = cQuery.eq("gender", gender);
      if (livingOnly) cQuery = cQuery.is("death_year", null);

      const { data: compRows, error: compErr } = await cQuery;
      if (compErr) {
        return NextResponse.json({ error: compErr.message }, { status: 500 });
      }

      let filteredComps = compRows ?? [];
      if (applyNationalityDirectly) {
        const lowerNats = nationalities.map((n) => n.toLowerCase());
        filteredComps = filteredComps.filter((c) => {
          const cn = (c.nationality || "").toLowerCase();
          return lowerNats.some((n) => cn.includes(n));
        });
      }
      if (anniversaryYear !== null) {
        filteredComps = filteredComps.filter(
          (c) =>
            isMilestoneYear(c.birth_year, anniversaryYear) ||
            isMilestoneYear(c.death_year, anniversaryYear)
        );
      }

      composerIds = filteredComps.map((c) => c.id);
      if (composerIds.length === 0) {
        return NextResponse.json({
          parsed,
          chips: parsed.chips,
          works: [],
          total: 0,
          page,
          limit,
        });
      }
    }

    // When searching by opera language (e.g. "Italian opera") without voice filter,
    // also match composers of that nationality so unenriched operas appear alongside Mozart's Italian operas
    if (skipNationalityInComposerFilter && !voiceType && nationalities.length > 0) {
      const { data: natComps } = await supabase
        .from("composers")
        .select("id, nationality");
      const lowerNats = nationalities.map((n) => n.toLowerCase());
      operaLanguageFallbackComposerIds = (natComps ?? [])
        .filter((c) => {
          const cn = (c.nationality || "").toLowerCase();
          return lowerNats.some((n) => cn.includes(n));
        })
        .map((c) => c.id);
    }

    // Step 2: Check if remainingText matches composer names too
    const remainingText = parsed.remainingText;
    let textComposerIds: number[] = [];
    if (remainingText) {
      const escaped = remainingText.replace(/[%_,]/g, "");
      const slugEscaped = escaped
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, "-");
      const { data: matchedComps } = await supabase
        .from("composers")
        .select("id")
        .or(`name.ilike.%${escaped}%,full_name.ilike.%${escaped}%,slug.ilike.%${slugEscaped}%`)
        .limit(40);
      textComposerIds = (matchedComps ?? []).map((c) => c.id);
    }

    // Step 3: Build works query
    let reqQuery = supabase
      .from("works")
      .select(
        "*, composers(id, name, slug, era, nationality, avatar_url, gender, is_underrepresented, birth_year, death_year)",
        { count: "exact" }
      );

    if (composerIds) reqQuery = reqQuery.in("composer_id", composerIds);
    if (operaWorkIds) {
      reqQuery = reqQuery.in("id", operaWorkIds);
    } else if (skipNationalityInComposerFilter && !voiceType) {
      const langOr: string[] = [];
      if (operaLanguageWorkIds.length > 0) {
        langOr.push(`id.in.(${operaLanguageWorkIds.join(",")})`);
      }
      if (operaLanguageFallbackComposerIds.length > 0) {
        langOr.push(`composer_id.in.(${operaLanguageFallbackComposerIds.join(",")})`);
      }
      if (langOr.length > 0) {
        reqQuery = reqQuery.or(langOr.join(","));
      }
    }
    if (form) reqQuery = reqQuery.eq("form", form);
    if (genre) reqQuery = reqQuery.eq("genre", genre);
    if (catalog) reqQuery = reqQuery.eq("catalog_system", catalog);
    if (difficulty) reqQuery = reqQuery.eq("difficulty_grade", difficulty);
    if (ensembleSize) reqQuery = reqQuery.eq("ensemble_size_category", ensembleSize);
    if (keyQuery) reqQuery = reqQuery.ilike("key_signature", `%${keyQuery}%`);
    if (popularOnly) reqQuery = reqQuery.eq("is_popular", true);
    if (imslpOnly) reqQuery = reqQuery.not("imslp_url", "is", null);

    if (arrangementFilter === "originals") {
      reqQuery = reqQuery.eq("is_arrangement", false);
    } else if (arrangementFilter === "arrangements") {
      reqQuery = reqQuery.eq("is_arrangement", true);
    } else if (
      arrangementFilter &&
      ["transcription", "orchestration", "reduction", "concert_edition", "arrangement"].includes(
        arrangementFilter
      )
    ) {
      reqQuery = reqQuery
        .eq("is_arrangement", true)
        .eq("arrangement_type", arrangementFilter);
    }

    if (arrangerQuery) {
      const escArr = arrangerQuery.replace(/[%_,]/g, "");
      reqQuery = reqQuery.ilike("arranger_name", `%${escArr}%`);
    }

    if (instruments.length > 0) {
      reqQuery = reqQuery.contains("featured_instruments", instruments);
    }
    if (moods.length > 0) {
      reqQuery = reqQuery.overlaps("mood_tags", moods);
    }
    if (programRoles.length > 0) {
      reqQuery = reqQuery.overlaps("program_roles", programRoles);
    }
    if (curatorialTags.length > 0) {
      reqQuery = reqQuery.contains("curatorial_tags", curatorialTags);
    }

    if (minDuration !== null && !Number.isNaN(minDuration)) {
      reqQuery = reqQuery.gte("duration_minutes", minDuration);
    }
    if (maxDuration !== null && !Number.isNaN(maxDuration)) {
      reqQuery = reqQuery.lte("duration_minutes", maxDuration);
    }

    if (period === "pre1750") reqQuery = reqQuery.lt("year_composed", 1750);
    else if (period === "1750_1799")
      reqQuery = reqQuery.gte("year_composed", 1750).lte("year_composed", 1799);
    else if (period === "1800_1849")
      reqQuery = reqQuery.gte("year_composed", 1800).lte("year_composed", 1849);
    else if (period === "1850_1899")
      reqQuery = reqQuery.gte("year_composed", 1850).lte("year_composed", 1899);
    else if (period === "1900_1949")
      reqQuery = reqQuery.gte("year_composed", 1900).lte("year_composed", 1949);
    else if (period === "1950plus") reqQuery = reqQuery.gte("year_composed", 1950);

    if (remainingText) {
      const escaped = remainingText.replace(/[%_,]/g, "");
      const orClauses = [
        `title.ilike.%${escaped}%`,
        `nickname.ilike.%${escaped}%`,
        `catalog_display.ilike.%${escaped}%`,
        `instrumentation.ilike.%${escaped}%`,
        `description.ilike.%${escaped}%`,
      ];
      if (textComposerIds.length > 0) {
        orClauses.push(`composer_id.in.(${textComposerIds.join(",")})`);
      }
      reqQuery = reqQuery.or(orClauses.join(","));
    }

    // Fetch a slight buffer so we can filter out single-movement fragment duplicates cleanly
    const from = (page - 1) * limit;
    const fetchEnd = from + limit + 19;

    const { data, count, error } = await reqQuery
      .order("is_popular", { ascending: false })
      .order("duration_minutes", { ascending: false, nullsFirst: false })
      .order("year_composed", { ascending: true, nullsFirst: false })
      .order("id", { ascending: true })
      .range(from, fetchEnd);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const rawRows = (data ?? []) as Array<{
      id: number;
      composer_id: number;
      title: string;
      catalog_display: string | null;
      [key: string]: unknown;
    }>;

    // Filter out movement-level fragment rows & deduplicate near-identical works
    const seen = new Set<string>();
    const cleanWorks: typeof rawRows = [];
    for (const row of rawRows) {
      if (SINGLE_MOVEMENT_ROW_RE.test(row.title)) continue;
      const dedupeKey = row.catalog_display
        ? `${row.composer_id}::${row.catalog_display.toLowerCase().replace(/\s+/g, "")}`
        : `${row.composer_id}::${row.title.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 32)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      cleanWorks.push(row);
      if (cleanWorks.length >= limit) break;
    }

    return NextResponse.json({
      parsed,
      chips: parsed.chips,
      works: cleanWorks,
      total: count ?? cleanWorks.length,
      page,
      limit,
    });
  } catch (err) {
    console.error("repertoire search error:", err);
    return NextResponse.json(
      { error: "Failed to search repertoire" },
      { status: 500 }
    );
  }
}

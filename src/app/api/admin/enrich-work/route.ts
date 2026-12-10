import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  fetchDeezerMovementsWithDurations,
  fetchImslpWorkInfoByUrl,
  fetchItunesMovementsWithDurations,
  fetchMusicBrainzMovementsWithDurations,
  fetchOperaEnrichmentFromWiki,
  fetchWikidataWorkPivot,
  fetchWikipediaWorkMovements,
  inferEnsembleSizeCategory,
  lookupWorkCandidates,
  normalizeAndOrderMovements,
} from "@/lib/catalog-lookup";
import {
  isComposerBioOrOverview,
  trimToCompleteSentence,
} from "@/lib/program-note-validator";
import { extractCatalog, extractKey } from "../../../../../scripts/lib/dedup.mjs";

export const dynamic = "force-dynamic";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

export async function POST(request: Request) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return NextResponse.json(
      { error: "Missing Bearer token." },
      { status: 401 }
    );
  }

  const client = createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: authErr,
  } = await client.auth.getUser();

  if (authErr || !user || user.app_metadata?.role !== "admin") {
    return NextResponse.json(
      { error: "Admin privileges required." },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    workId?: number;
  };
  if (!body.workId) {
    return NextResponse.json({ error: "workId is required." }, { status: 400 });
  }

  const [{ data: workRow, error: workErr }, { data: existingMovs }] =
    await Promise.all([
      client
        .from("works")
        .select("*, composers(name)")
        .eq("id", body.workId)
        .maybeSingle(),
      client
        .from("work_movements")
        .select("id, movement_number, title, duration_seconds")
        .eq("work_id", body.workId)
        .order("movement_number", { ascending: true }),
    ]);

  if (workErr || !workRow) {
    return NextResponse.json({ error: "Work not found." }, { status: 404 });
  }

  const composerName =
    (workRow as unknown as { composers?: { name?: string } | null }).composers
      ?.name || "";

  // Fetch exact IMSLP page (if linked) + multi-source lookup (IMSLP search, MusicBrainz, Multilingual Wikipedia) in parallel
  const [directImslp, candidates] = await Promise.all([
    workRow.imslp_url ? fetchImslpWorkInfoByUrl(workRow.imslp_url) : Promise.resolve(null),
    lookupWorkCandidates(workRow.title, composerName, {
      includeComposerMeta: false,
    }),
  ]);

  const top = candidates[0] ?? null;

  // Wikidata Pivot: unlock exact Year, Premiere Date, IMSLP ID, and MusicBrainz Work ID via Wikipedia's Q-ID
  const wikidata = top?.wikidata_qid
    ? await fetchWikidataWorkPivot(top.wikidata_qid)
    : null;

  const discoveredImslpUrl = top?.imslp_url || wikidata?.imslp_url || null;

  // If work had no direct imslp_url, try parsing the discovered IMSLP page for movements & catalog too
  const secondaryImslp =
    !directImslp && discoveredImslpUrl
      ? await fetchImslpWorkInfoByUrl(discoveredImslpUrl)
      : null;

  const imslp = directImslp || secondaryImslp;

  const sources = new Set<string>();
  if (imslp) sources.add("IMSLP");
  if (wikidata) sources.add("Wikidata");
  if (top?.sources) {
    for (const s of top.sources) sources.add(s);
  }

  // Only fill MISSING fields (never overwrite existing curated metadata)
  // Note: `catalog_display` is GENERATED ALWAYS — set `catalog_system` + `catalog_number` only!
  const patch: Database["public"]["Tables"]["works"]["Update"] = {};
  const updatedFields: string[] = [];

  if (!workRow.year_composed) {
    const yr =
      imslp?.year_composed ||
      wikidata?.year_composed ||
      top?.year_composed ||
      null;
    if (yr) {
      patch.year_composed = yr;
      updatedFields.push("Year");
    }
  }

  if (!workRow.premiere_date && wikidata?.premiere_date) {
    patch.premiere_date = wikidata.premiere_date;
    updatedFields.push("Premiere Date");
  }

  if (!workRow.key_signature) {
    const key =
      imslp?.key_signature ||
      top?.key_signature ||
      extractKey(workRow.title) ||
      null;
    if (key) {
      patch.key_signature = key;
      updatedFields.push("Key");
    }
  }

  if (!workRow.duration_minutes) {
    const dur =
      imslp?.duration_minutes ||
      wikidata?.duration_minutes ||
      top?.duration_minutes ||
      null;
    if (dur) {
      patch.duration_minutes = dur;
      updatedFields.push("Duration");
    }
  }

  if (!workRow.catalog_system || !workRow.catalog_number) {
    const fromTitle = extractCatalog(workRow.title);
    const fromImslp = imslp?.catalog_raw
      ? extractCatalog(imslp.catalog_raw)
      : { catalog_system: null, catalog_number: null };
    const fromCand = top?.catalog_display
      ? extractCatalog(top.catalog_display)
      : { catalog_system: null, catalog_number: null };

    const chosen =
      fromTitle.catalog_system && fromTitle.catalog_number
        ? fromTitle
        : fromImslp.catalog_system && fromImslp.catalog_number
          ? fromImslp
          : fromCand;

    if (chosen.catalog_system && chosen.catalog_number) {
      patch.catalog_system = chosen.catalog_system;
      patch.catalog_number = chosen.catalog_number;
      updatedFields.push("Catalog");
      if (fromTitle.catalog_system) sources.add("Title Parser");
    }
  }

  if (!workRow.instrumentation) {
    const inst = imslp?.instrumentation || top?.instrumentation || null;
    if (inst) {
      patch.instrumentation = inst;
      updatedFields.push("Instrumentation");
    }
  }

  if (!workRow.description) {
    const rawDesc = top?.description || null;
    if (rawDesc && !isComposerBioOrOverview(rawDesc, null, composerName)) {
      const cleanDesc = trimToCompleteSentence(rawDesc, 620);
      // Guard: never write a description already used on another work by the same composer
      const { data: dupCheck } = await client
        .from("works")
        .select("id")
        .eq("composer_id", workRow.composer_id)
        .neq("id", workRow.id)
        .eq("description", cleanDesc)
        .limit(1);
      if (!dupCheck || dupCheck.length === 0) {
        patch.description = cleanDesc;
        updatedFields.push("Program Note");
      }
    }
  }

  if (!workRow.imslp_url && discoveredImslpUrl) {
    patch.imslp_url = discoveredImslpUrl;
    updatedFields.push("IMSLP Link");
  }

  if (!workRow.ensemble_size_category) {
    const inferredSize = inferEnsembleSizeCategory(
      workRow.genre,
      patch.instrumentation || workRow.instrumentation
    );
    if (inferredSize) {
      patch.ensemble_size_category = inferredSize;
      updatedFields.push("Ensemble Size");
    }
  }

  // Insert parsed movements (iTunes classical recordings + IMSLP + MusicBrainz fallback) OR fill missing durations
  let insertedMovements = 0;
  let updatedMovementDurations = 0;
  const existingList = existingMovs ?? [];
  const needsMovementDurations =
    existingList.length === 0 ||
    existingList.some((m) => !m.duration_seconds);

  const knownMbid =
    workRow.musicbrainz_id || wikidata?.musicbrainz_id || top?.musicbrainz_id || null;

  let recordingMovements = needsMovementDurations
    ? await fetchItunesMovementsWithDurations(workRow.title, composerName, {
        catalogDisplay: workRow.catalog_display,
        instrumentation: patch.instrumentation || workRow.instrumentation,
        expectedMovementsCount: workRow.movements_count ?? imslp?.movements_count ?? null,
      })
    : [];
  if (recordingMovements.length > 0) {
    sources.add("Apple Music / iTunes Classical");
  } else if (needsMovementDurations) {
    recordingMovements = await fetchMusicBrainzMovementsWithDurations(
      workRow.title,
      composerName,
      knownMbid
    );
    if (recordingMovements.length > 0) sources.add("MusicBrainz Recordings");
  }
  if (recordingMovements.length === 0 && needsMovementDurations) {
    recordingMovements = await fetchDeezerMovementsWithDurations(
      workRow.title,
      composerName,
      workRow.movements_count ?? imslp?.movements_count ?? null
    );
    if (recordingMovements.length > 0) sources.add("Deezer Classical");
  }

  let totalMovementSeconds = 0;

  if (existingList.length === 0) {
    const imslpMovs = imslp?.movements ?? [];
    const wikiMovs =
      imslpMovs.length === 0 && top?.wiki_title
        ? await fetchWikipediaWorkMovements(top.wiki_title, top.wiki_lang || "en")
        : [];
    if (wikiMovs.length > 0) sources.add("Wikipedia Structure");

    const structuralMovs = imslpMovs.length > 0 ? imslpMovs : wikiMovs;
    const useStructuralTitles =
      structuralMovs.length > 0 &&
      (recordingMovements.length === 0 ||
        structuralMovs.length === recordingMovements.length);

    const chosenMovs = normalizeAndOrderMovements(
      useStructuralTitles
        ? structuralMovs.map((m, idx) => ({
            ...m,
            duration_seconds:
              m.duration_seconds ?? recordingMovements[idx]?.duration_seconds ?? null,
          }))
        : recordingMovements.length > 0
        ? recordingMovements
        : structuralMovs
    );

    if (chosenMovs.length > 0) {
      const { data: insMovs, error: movInsErr } = await client
        .from("work_movements")
        .insert(
          chosenMovs.map((m) => ({
            work_id: workRow.id,
            movement_number: m.movement_number,
            label: m.label || null,
            title: m.title,
            tempo_marking: m.tempo_marking,
            duration_seconds: m.duration_seconds ?? null,
          }))
        )
        .select("id, duration_seconds");
      if (movInsErr) {
        return NextResponse.json({ error: movInsErr.message }, { status: 400 });
      }
      insertedMovements = insMovs?.length ?? 0;
      totalMovementSeconds = (insMovs ?? []).reduce(
        (sum, m) => sum + (m.duration_seconds ?? 0),
        0
      );
      if (insertedMovements > 0) {
        updatedFields.push(`${insertedMovements} Movements`);
      }
    }
  } else if (recordingMovements.length > 0) {
    for (let idx = 0; idx < existingList.length; idx++) {
      const ex = existingList[idx];
      const dur = ex.duration_seconds ?? recordingMovements[idx]?.duration_seconds ?? null;
      if (!ex.duration_seconds && dur) {
        await client
          .from("work_movements")
          .update({ duration_seconds: dur })
          .eq("id", ex.id);
        updatedMovementDurations++;
      }
      totalMovementSeconds += dur ?? 0;
    }
    if (updatedMovementDurations > 0) {
      updatedFields.push(`${updatedMovementDurations} Movement Lengths`);
    }
  }

  if (!workRow.duration_minutes && !patch.duration_minutes && totalMovementSeconds >= 60) {
    patch.duration_minutes = Math.round(totalMovementSeconds / 60);
    updatedFields.push("Duration");
  }

  if (!workRow.movements_count) {
    const movCount =
      insertedMovements > 0
        ? insertedMovements
        : existingList.length > 0
          ? existingList.length
          : imslp?.movements_count || null;
    if (movCount) {
      patch.movements_count = movCount;
      if (insertedMovements === 0) {
        updatedFields.push("Movements Count");
      }
    }
  }

  if (Object.keys(patch).length > 0) {
    const { error: upErr } = await client
      .from("works")
      .update(patch)
      .eq("id", workRow.id);

    if (upErr) {
      return NextResponse.json({ error: upErr.message }, { status: 400 });
    }
  }

  // Opera Companion auto-enrichment (Wikidata + Wikipedia Roles & Act-by-Act Synopsis)
  if (workRow.genre === "Opera" && (top?.wikidata_qid || top?.wiki_title)) {
    const [{ data: existingOpera }, { count: existingRoleCount }] = await Promise.all([
      client
        .from("opera_details")
        .select("*")
        .eq("work_id", workRow.id)
        .maybeSingle(),
      client
        .from("opera_roles")
        .select("id", { count: "exact", head: true })
        .eq("work_id", workRow.id),
    ]);

    const existingActs = Array.isArray(existingOpera?.act_synopses)
      ? existingOpera.act_synopses
      : [];
    const needsOperaMeta =
      !existingOpera ||
      !existingOpera.librettist ||
      !existingOpera.original_language ||
      existingActs.length === 0;
    const needsOperaRoles = (existingRoleCount ?? 0) === 0;

    if (needsOperaMeta || needsOperaRoles) {
      const operaWiki = await fetchOperaEnrichmentFromWiki({
        qid: top?.wikidata_qid ?? null,
        wikiTitle: top?.wiki_title ?? null,
        wikiLang: top?.wiki_lang || "en",
      });

      if (operaWiki) {
        for (const s of operaWiki.sources) sources.add(s);

        if (needsOperaMeta) {
          const mergedDetails: Database["public"]["Tables"]["opera_details"]["Insert"] = {
            work_id: workRow.id,
            librettist: existingOpera?.librettist || operaWiki.librettist,
            original_language:
              existingOpera?.original_language || operaWiki.original_language,
            literary_source:
              existingOpera?.literary_source || operaWiki.literary_source,
            setting_place: existingOpera?.setting_place || operaWiki.setting_place,
            setting_time: existingOpera?.setting_time || operaWiki.setting_time,
            premiere_venue: existingOpera?.premiere_venue || operaWiki.premiere_venue,
            cycle_name: existingOpera?.cycle_name || operaWiki.cycle_name,
            acts_count: existingOpera?.acts_count ?? operaWiki.acts_count,
            full_libretto_url:
              existingOpera?.full_libretto_url || operaWiki.full_libretto_url,
            act_synopses:
              existingActs.length > 0
                ? existingOpera?.act_synopses
                : (operaWiki.act_synopses as unknown as Database["public"]["Tables"]["opera_details"]["Insert"]["act_synopses"]),
            updated_at: new Date().toISOString(),
          };

          const hasDetailImprovement =
            (!existingOpera?.librettist && mergedDetails.librettist) ||
            (!existingOpera?.original_language && mergedDetails.original_language) ||
            (!existingOpera?.literary_source && mergedDetails.literary_source) ||
            (!existingOpera?.setting_place && mergedDetails.setting_place) ||
            (!existingOpera?.premiere_venue && mergedDetails.premiere_venue) ||
            (existingActs.length === 0 && operaWiki.act_synopses.length > 0);

          if (hasDetailImprovement) {
            const { error: opErr } = await client
              .from("opera_details")
              .upsert(mergedDetails, { onConflict: "work_id" });
            if (!opErr) {
              updatedFields.push(
                existingActs.length === 0 && operaWiki.act_synopses.length > 0
                  ? `Opera Profile & ${operaWiki.act_synopses.length}-Act Synopsis`
                  : "Opera Profile"
              );
            }
          }
        }

        if (needsOperaRoles && operaWiki.roles.length > 0) {
          const { error: roleErr } = await client.from("opera_roles").insert(
            operaWiki.roles.map((r) => ({
              work_id: workRow.id,
              role_name: r.role_name,
              voice_type: r.voice_type,
              fach: r.fach,
              description: r.description,
              premiere_singer: r.premiere_singer,
              is_lead: r.is_lead,
              sort_order: r.sort_order,
            }))
          );
          if (!roleErr) {
            updatedFields.push(`${operaWiki.roles.length} Opera Roles`);
          }
        }
      }
    }
  }

  return NextResponse.json({
    updatedFields,
    insertedMovements,
    sources: Array.from(sources),
  });
}

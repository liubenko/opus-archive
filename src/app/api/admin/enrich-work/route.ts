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

interface WorkersAiBinding {
  run: (model: string, inputs: Record<string, unknown>) => Promise<unknown>;
}

interface MovementEnrichCandidate {
  id: number;
  movement_number: number;
  label: string | null;
  title: string;
  key_signature: string | null;
  time_signature: string | null;
  metronome_marking: string | null;
  attacca_next: boolean;
  notes: string | null;
}

interface AiMovementMetaItem {
  movement_number: number;
  key_signature?: string | null;
  time_signature?: string | null;
  metronome_marking?: string | null;
  attacca_next?: boolean | null;
  notes?: string | null;
  year_composed?: number | null;
  date_completed?: string | null;
  composition_city?: string | null;
}

async function getCloudflareAiBinding(): Promise<WorkersAiBinding | null> {
  try {
    const modName = "cloudflare:workers";
    const mod = (await import(/* @vite-ignore */ modName)) as {
      env?: Record<string, unknown>;
    };
    const ai = mod.env?.AI as WorkersAiBinding | undefined;
    return ai && typeof ai.run === "function" ? ai : null;
  } catch {
    return null;
  }
}

async function fetchWikipediaExtractSnippet(
  wikiTitle: string,
  wikiLang: string
): Promise<string | null> {
  try {
    const url = `https://${wikiLang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exchars=4500&titles=${encodeURIComponent(
      wikiTitle
    )}&format=json&origin=*`;
    const res = await fetch(url, {
      headers: { "User-Agent": "OpusArchive/1.0 (https://opus-archive.mykolaliubenko.workers.dev)" },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      query?: { pages?: Record<string, { extract?: string }> };
    };
    const pages = json.query?.pages ?? {};
    const first = Object.values(pages)[0];
    return first?.extract?.slice(0, 4200) ?? null;
  } catch {
    return null;
  }
}

async function enrichMovementDetailsWithAI(params: {
  workTitle: string;
  composerName: string;
  workKey: string | null;
  catalogDisplay: string | null;
  wikiSnippet: string | null;
  movements: MovementEnrichCandidate[];
}): Promise<AiMovementMetaItem[]> {
  const ai = await getCloudflareAiBinding();
  if (!ai || params.movements.length === 0 || params.movements.length > 24) {
    return [];
  }

  const movLines = params.movements
    .map(
      (m) =>
        `${m.movement_number}. ${m.label ? `${m.label} ` : ""}${m.title}${
          m.key_signature ? ` [known key: ${m.key_signature}]` : ""
        }${m.time_signature ? ` [known meter: ${m.time_signature}]` : ""}`
    )
    .join("\n");

  const prompt = [
    "You are a classical musicologist enriching structured movement metadata for a classical repertoire database.",
    `Composer: ${params.composerName || "Unknown"}`,
    `Work: ${params.workTitle}${params.catalogDisplay ? ` (${params.catalogDisplay})` : ""}`,
    params.workKey ? `Overall Key: ${params.workKey}` : "",
    "",
    "Movements:",
    movLines,
    params.wikiSnippet ? `\nReference excerpt:\n${params.wikiSnippet}` : "",
    "",
    "For EACH movement listed above, return ONLY verified, accurate classical musicological details:",
    '- "movement_number": exact integer matching the list above',
    '- "key_signature": e.g. "C minor", "A♭ major", "F♯ minor" (use ♭ and ♯ symbols; null if uncertain)',
    '- "time_signature": e.g. "2/4", "3/8", "4/4", "6/8", "alla breve" (null if uncertain)',
    '- "metronome_marking": ONLY if composer-published/standard (e.g. "♩ = 120"), otherwise null',
    '- "attacca_next": boolean — true ONLY when this movement genuinely runs without pause (attacca) into the next movement',
    '- "notes": concise 1-line musical form & character note (max 95 characters, e.g. "Sonata form · Dramatic opening motif & lyrical second theme"; null if unknown)',
    '- "year_composed": integer year if this specific movement\'s composition year is known (null if unknown)',
    '- "date_completed": concise scholarly date if known (e.g. "Summer 1878"; null if unknown)',
    '- "composition_city": city where this movement was composed/completed if historically documented (null if unknown)',
    "",
    "Respond ONLY with a valid JSON object (no markdown fences, no commentary):",
    '{"movements":[{"movement_number":1,"key_signature":"C minor","time_signature":"2/4","metronome_marking":null,"attacca_next":false,"notes":"Sonata form · ..."}]}',
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const raw = (await ai.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        {
          role: "system",
          content:
            "Return strict valid JSON only. Never fabricate uncertain metronome markings or keys; use null when unsure.",
        },
        { role: "user", content: prompt },
      ],
      max_tokens: 1400,
      temperature: 0.15,
    })) as { response?: unknown; choices?: Array<{ message?: { content?: string } }> };

    const text =
      typeof raw?.response === "string"
        ? raw.response
        : typeof raw?.choices?.[0]?.message?.content === "string"
          ? raw.choices[0].message.content
          : typeof raw?.response === "object" && raw?.response !== null
            ? JSON.stringify(raw.response)
            : "";

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return [];
    const parsed = JSON.parse(jsonMatch[0]) as { movements?: AiMovementMetaItem[] };
    return Array.isArray(parsed.movements) ? parsed.movements : [];
  } catch {
    return [];
  }
}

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
        .select(
          "id, movement_number, label, title, key_signature, time_signature, metronome_marking, duration_seconds, attacca_next, notes"
        )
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
  let finalMovementsForMeta: MovementEnrichCandidate[] = existingList.map((m) => ({
    id: m.id,
    movement_number: m.movement_number,
    label: m.label,
    title: m.title,
    key_signature: m.key_signature,
    time_signature: m.time_signature,
    metronome_marking: m.metronome_marking,
    attacca_next: Boolean(m.attacca_next),
    notes: m.notes,
  }));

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
            duration_no_repeats_seconds:
              m.duration_no_repeats_seconds ??
              recordingMovements[idx]?.duration_no_repeats_seconds ??
              null,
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
            duration_no_repeats_seconds: m.duration_no_repeats_seconds ?? null,
          }))
        )
        .select(
          "id, movement_number, label, title, key_signature, time_signature, metronome_marking, duration_seconds, attacca_next, notes"
        );
      if (movInsErr) {
        return NextResponse.json({ error: movInsErr.message }, { status: 400 });
      }
      insertedMovements = insMovs?.length ?? 0;
      totalMovementSeconds = (insMovs ?? []).reduce(
        (sum, m) => sum + (m.duration_seconds ?? 0),
        0
      );
      finalMovementsForMeta = (insMovs ?? []).map((m) => ({
        id: m.id,
        movement_number: m.movement_number,
        label: m.label,
        title: m.title,
        key_signature: m.key_signature,
        time_signature: m.time_signature,
        metronome_marking: m.metronome_marking,
        attacca_next: Boolean(m.attacca_next),
        notes: m.notes,
      }));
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

  // Enrich missing musical metadata (key, meter, metronome, attacca, concise form/character notes)
  const needsMovementDetails =
    finalMovementsForMeta.length > 0 &&
    finalMovementsForMeta.some(
      (m) => !m.key_signature || !m.time_signature || !m.notes
    );

  if (needsMovementDetails) {
    const wikiSnippet = top?.wiki_title
      ? await fetchWikipediaExtractSnippet(top.wiki_title, top.wiki_lang || "en")
      : null;
    const aiMeta = await enrichMovementDetailsWithAI({
      workTitle: workRow.title,
      composerName,
      workKey: patch.key_signature || workRow.key_signature || null,
      catalogDisplay: workRow.catalog_display || null,
      wikiSnippet,
      movements: finalMovementsForMeta,
    });

    if (aiMeta.length > 0) {
      const byNum = new Map(aiMeta.map((item) => [item.movement_number, item]));
      let enrichedDetailRows = 0;
      for (const m of finalMovementsForMeta) {
        const hit = byNum.get(m.movement_number);
        if (!hit) continue;
        const movPatch: Database["public"]["Tables"]["work_movements"]["Update"] = {};
        if (!m.key_signature && typeof hit.key_signature === "string" && hit.key_signature.trim()) {
          movPatch.key_signature = hit.key_signature.trim().slice(0, 40);
        }
        if (!m.time_signature && typeof hit.time_signature === "string" && hit.time_signature.trim()) {
          movPatch.time_signature = hit.time_signature.trim().slice(0, 24);
        }
        if (
          !m.metronome_marking &&
          typeof hit.metronome_marking === "string" &&
          hit.metronome_marking.trim()
        ) {
          movPatch.metronome_marking = hit.metronome_marking.trim().slice(0, 32);
        }
        if (!m.attacca_next && hit.attacca_next === true) {
          movPatch.attacca_next = true;
        }
        if (!m.notes && typeof hit.notes === "string" && hit.notes.trim()) {
          movPatch.notes = hit.notes.trim().slice(0, 140);
        }
        if (
          typeof hit.year_composed === "number" &&
          hit.year_composed >= 1100 &&
          hit.year_composed <= 2035
        ) {
          movPatch.year_composed = Math.round(hit.year_composed);
        }
        if (typeof hit.date_completed === "string" && hit.date_completed.trim()) {
          movPatch.date_completed = hit.date_completed.trim().slice(0, 80);
        }
        if (
          typeof hit.composition_city === "string" &&
          hit.composition_city.trim()
        ) {
          movPatch.composition_city = hit.composition_city.trim().slice(0, 80);
        }
        if (Object.keys(movPatch).length > 0) {
          const { error: metaErr } = await client
            .from("work_movements")
            .update(movPatch)
            .eq("id", m.id);
          if (!metaErr) enrichedDetailRows++;
        }
      }
      if (enrichedDetailRows > 0) {
        updatedFields.push(`${enrichedDetailRows} Movement Musical Details`);
        sources.add(wikiSnippet ? "Wikipedia + Musicology AI" : "Musicology AI");
      }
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

import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type {
  Database,
  Json,
  MovementAnalysisSource,
  MovementFormSection,
} from "@/types/database";
import { apiJson, apiOptions } from "@/lib/api";
import { lookupWorkCandidates } from "@/lib/catalog-lookup";

export const dynamic = "force-dynamic";

interface WorkersAiBinding {
  run: (model: string, inputs: Record<string, unknown>) => Promise<unknown>;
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

async function fetchFullWikipediaExtract(
  wikiTitle: string,
  wikiLang: string
): Promise<{ text: string; url: string } | null> {
  try {
    const url = `https://${wikiLang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exchars=7500&titles=${encodeURIComponent(
      wikiTitle
    )}&format=json&origin=*`;
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "OpusArchive/1.0 (https://opus-archive.mykolaliubenko.workers.dev)",
      },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      query?: { pages?: Record<string, { title?: string; extract?: string }> };
    };
    const first = Object.values(json.query?.pages ?? {})[0];
    if (!first?.extract) return null;
    const pageTitle = first.title || wikiTitle;
    return {
      text: first.extract.slice(0, 7200),
      url: `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(
        pageTitle.replace(/ /g, "_")
      )}`,
    };
  } catch {
    return null;
  }
}

export async function OPTIONS() {
  return apiOptions();
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return apiJson(
      { error: "Admin Bearer token required." },
      { status: 401, privateNoStore: true }
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  const client = createClient<Database>(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: authErr,
  } = await client.auth.getUser();
  if (authErr || !user || user.app_metadata?.role !== "admin") {
    return apiJson(
      { error: "Admin privileges required." },
      { status: 403, privateNoStore: true }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    workId?: number;
    movementId?: number;
    force?: boolean;
  };
  if (!body.workId || !body.movementId) {
    return apiJson(
      { error: "workId and movementId are required." },
      { status: 400, privateNoStore: true }
    );
  }

  const [{ data: workRow }, { data: movRow }] = await Promise.all([
    client
      .from("works")
      .select("*, composers(name)")
      .eq("id", body.workId)
      .maybeSingle(),
    client
      .from("work_movements")
      .select("*")
      .eq("id", body.movementId)
      .eq("work_id", body.workId)
      .maybeSingle(),
  ]);

  if (!workRow || !movRow) {
    return apiJson(
      { error: "Work or movement not found." },
      { status: 404, privateNoStore: true }
    );
  }

  const composerName =
    (workRow as unknown as { composers?: { name?: string } | null }).composers
      ?.name || "";

  const candidates = await lookupWorkCandidates(workRow.title, composerName, {
    includeComposerMeta: false,
  }).catch(() => []);
  const top = candidates[0] ?? null;

  const wiki = top?.wiki_title
    ? await fetchFullWikipediaExtract(top.wiki_title, top.wiki_lang || "en")
    : null;

  const ai = await getCloudflareAiBinding();
  if (!ai) {
    return apiJson(
      { error: "Workers AI binding unavailable." },
      { status: 503, privateNoStore: true }
    );
  }

  const prompt = [
    "You are an authoritative classical musicologist writing a deep study guide for an individual movement of a classical work.",
    `Composer: ${composerName}`,
    `Work: ${workRow.title}${workRow.catalog_display ? ` (${workRow.catalog_display})` : ""}`,
    workRow.year_composed ? `Work Year: ${workRow.year_composed}` : "",
    workRow.key_signature ? `Work Key: ${workRow.key_signature}` : "",
    `Target Movement: ${movRow.label || `${movRow.movement_number}.`} ${movRow.title}`,
    movRow.key_signature ? `Movement Key: ${movRow.key_signature}` : "",
    movRow.time_signature ? `Movement Meter: ${movRow.time_signature}` : "",
    wiki?.text ? `\nReference Article Excerpt:\n${wiki.text}` : "",
    "",
    "Return ONLY valid compact JSON (no markdown fences, no commentary):",
    "{",
    '  "year_composed": 1878,',
    '  "date_completed": "Summer 1878 (or null if uncertain)",',
    '  "composition_city": "City where this movement was drafted/completed (or null if uncertain)",',
    '  "notes": "Concise 1-line character & form subtitle (max 110 chars)",',
    '  "historical_context": "1–2 scholarly paragraphs on this movement\'s genesis, sketches, revisions, or premiere reception.",',
    '  "musicological_analysis": "1–2 scholarly paragraphs on form, thematic & harmonic architecture, orchestration, and performance practice.",',
    '  "form_sections": [',
    '    {"label":"Exposition","measures":"mm. 1–89 (or null if unknown)","key":"D major (or null)","rehearsal_mark":"A (or null)","summary":"Concise 1-sentence description of what happens musically."}',
    "  ]",
    "}",
    "Rules: Never fabricate exact measure numbers, rehearsal letters, or cities if uncertain—use null for those specific fields. Provide 3–6 accurate form_sections.",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const raw = (await ai.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        {
          role: "system",
          content:
            "Return strict valid JSON only. Be scholarly, vivid, and historically accurate. Use null for uncertain dates, cities, or measure numbers.",
        },
        { role: "user", content: prompt },
      ],
      max_tokens: 1800,
      temperature: 0.2,
    })) as {
      response?: unknown;
      choices?: Array<{ message?: { content?: string } }>;
    };

    const text =
      typeof raw?.response === "string"
        ? raw.response
        : typeof raw?.choices?.[0]?.message?.content === "string"
          ? raw.choices[0].message.content
          : typeof raw?.response === "object" && raw?.response !== null
            ? JSON.stringify(raw.response)
            : "";

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return apiJson(
        { error: "AI returned an unparseable response." },
        { status: 502, privateNoStore: true }
      );
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      year_composed?: number | null;
      date_completed?: string | null;
      composition_city?: string | null;
      notes?: string | null;
      historical_context?: string | null;
      musicological_analysis?: string | null;
      form_sections?: MovementFormSection[];
    };

    const force = Boolean(body.force);
    const patch: Database["public"]["Tables"]["work_movements"]["Update"] = {};
    const updatedFields: string[] = [];

    if (
      (force || !movRow.year_composed) &&
      typeof parsed.year_composed === "number" &&
      parsed.year_composed >= 1100 &&
      parsed.year_composed <= 2035
    ) {
      patch.year_composed = Math.round(parsed.year_composed);
      updatedFields.push("Year");
    }
    if (
      (force || !movRow.date_completed) &&
      typeof parsed.date_completed === "string" &&
      parsed.date_completed.trim()
    ) {
      patch.date_completed = parsed.date_completed.trim().slice(0, 80);
      updatedFields.push("Date Completed");
    }
    if (
      (force || !movRow.composition_city) &&
      typeof parsed.composition_city === "string" &&
      parsed.composition_city.trim()
    ) {
      patch.composition_city = parsed.composition_city.trim().slice(0, 80);
      updatedFields.push("Composition City");
    }
    if (
      (force || !movRow.notes) &&
      typeof parsed.notes === "string" &&
      parsed.notes.trim()
    ) {
      patch.notes = parsed.notes.trim().slice(0, 160);
      updatedFields.push("Short Note");
    }
    if (
      (force || !movRow.historical_context) &&
      typeof parsed.historical_context === "string" &&
      parsed.historical_context.trim()
    ) {
      patch.historical_context = parsed.historical_context.trim().slice(0, 2400);
      updatedFields.push("Historical Context");
    }
    if (
      (force || !movRow.musicological_analysis) &&
      typeof parsed.musicological_analysis === "string" &&
      parsed.musicological_analysis.trim()
    ) {
      patch.musicological_analysis = parsed.musicological_analysis
        .trim()
        .slice(0, 2800);
      updatedFields.push("Musicological Analysis");
    }

    if (
      (force || !Array.isArray(movRow.form_sections) || movRow.form_sections.length === 0) &&
      Array.isArray(parsed.form_sections) &&
      parsed.form_sections.length > 0
    ) {
      const cleanSections: MovementFormSection[] = parsed.form_sections
        .filter((s) => s && typeof s.label === "string" && typeof s.summary === "string")
        .slice(0, 10)
        .map((s) => ({
          label: s.label.trim().slice(0, 80),
          measures:
            typeof s.measures === "string" && s.measures.trim()
              ? s.measures.trim().slice(0, 40)
              : null,
          key:
            typeof s.key === "string" && s.key.trim()
              ? s.key.trim().slice(0, 40)
              : null,
          rehearsal_mark:
            typeof s.rehearsal_mark === "string" && s.rehearsal_mark.trim()
              ? s.rehearsal_mark.trim().slice(0, 16)
              : null,
          summary: s.summary.trim().slice(0, 260),
        }));
      if (cleanSections.length > 0) {
        patch.form_sections = cleanSections as unknown as Json;
        updatedFields.push(`${cleanSections.length} Form Sections`);
      }
    }

    const sources: MovementAnalysisSource[] = [];
    if (wiki?.url) {
      sources.push({
        title: `Wikipedia — ${top?.wiki_title || workRow.title}`,
        url: wiki.url,
      });
    }
    if (workRow.imslp_url) {
      sources.push({
        title: `IMSLP — ${workRow.title}`,
        url: workRow.imslp_url,
      });
    }
    if (sources.length > 0 && (force || !movRow.analysis_sources)) {
      patch.analysis_sources = sources as unknown as Json;
    }

    if (Object.keys(patch).length === 0) {
      return apiJson(
        { movement: movRow, updatedFields: [], sources },
        { status: 200, privateNoStore: true }
      );
    }

    const { data: updated, error: upErr } = await client
      .from("work_movements")
      .update(patch)
      .eq("id", movRow.id)
      .select("*")
      .single();

    if (upErr) {
      return apiJson(
        { error: upErr.message },
        { status: 400, privateNoStore: true }
      );
    }

    return apiJson(
      { movement: updated, updatedFields, sources },
      { status: 200, privateNoStore: true }
    );
  } catch (err) {
    return apiJson(
      {
        error:
          err instanceof Error ? err.message : "Movement deep enrichment failed.",
      },
      { status: 500, privateNoStore: true }
    );
  }
}

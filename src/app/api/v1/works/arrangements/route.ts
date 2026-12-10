import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export const dynamic = "force-dynamic";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

const VALID_TYPES = new Set([
  "transcription",
  "orchestration",
  "reduction",
  "concert_edition",
  "arrangement",
]);

function slugify(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function inferFeaturedInstruments(text: string): string[] {
  const lower = text.toLowerCase();
  const out: string[] = [];
  const checks: Array<[RegExp, string]> = [
    [/\b(cello|violoncello)\b/, "cello"],
    [/\bviolin\b/, "violin"],
    [/\bviola\b(?!\s+da\s+gamba)/, "viola"],
    [/\b(double bass|contrabass)\b/, "double-bass"],
    [/\bpiano\b/, "piano"],
    [/\bflute\b/, "flute"],
    [/\boboe\b/, "oboe"],
    [/\bclarinet\b/, "clarinet"],
    [/\bbassoon\b/, "bassoon"],
    [/\b(french horn|horn)\b/, "french-horn"],
    [/\btrumpet\b/, "trumpet"],
    [/\bharp\b/, "harp"],
    [/\bguitar\b/, "classical-guitar"],
    [/\borgan\b/, "pipe-organ"],
    [/\bharpsichord\b/, "harpsichord"],
    [/\b(voice|soprano|tenor|baritone|choir|chorus)\b/, "voice"],
    [/\borchestra\b/, "symphony-orchestra"],
  ];
  for (const [re, slug] of checks) {
    if (re.test(lower)) out.push(slug);
  }
  return out;
}

export async function POST(request: Request) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return NextResponse.json(
      { error: "Please sign in as an admin to add or link arrangements." },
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
      { error: "Admin privileges are required to edit catalog arrangements." },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    mode?: "create" | "link";
    originalWorkId?: number;
    existingWorkId?: number;
    title?: string;
    arrangementType?: string;
    arrangerName?: string;
    instrumentation?: string;
    keySignature?: string;
    durationMinutes?: number | null;
    arrangementNotes?: string;
  };

  const originalWorkId = Number(body.originalWorkId);
  if (!originalWorkId || !Number.isFinite(originalWorkId)) {
    return NextResponse.json(
      { error: "originalWorkId is required." },
      { status: 400 }
    );
  }

  const arrangementType =
    body.arrangementType && VALID_TYPES.has(body.arrangementType)
      ? body.arrangementType
      : "transcription";
  const arrangerName = body.arrangerName?.trim() || null;
  const arrangementNotes = body.arrangementNotes?.trim() || null;

  // Auto-resolve arranger against composers first, then performers
  let arrangerComposerId: number | null = null;
  let arrangerPerformerId: number | null = null;

  if (arrangerName) {
    const escaped = arrangerName.replace(/[%_,]/g, "");
    const [{ data: compMatch }, { data: perfMatch }] = await Promise.all([
      client
        .from("composers")
        .select("id, name")
        .or(`name.ilike.%${escaped}%,full_name.ilike.%${escaped}%`)
        .limit(1)
        .maybeSingle(),
      client
        .from("performers")
        .select("id, name")
        .ilike("name", `%${escaped}%`)
        .limit(1)
        .maybeSingle(),
    ]);
    if (compMatch) arrangerComposerId = compMatch.id;
    else if (perfMatch) arrangerPerformerId = perfMatch.id;
  }

  if (body.mode === "link") {
    const existingWorkId = Number(body.existingWorkId);
    if (!existingWorkId || existingWorkId === originalWorkId) {
      return NextResponse.json(
        { error: "Please select a valid existing work to link." },
        { status: 400 }
      );
    }

    const { data, error } = await client
      .from("works")
      .update({
        is_arrangement: true,
        arrangement_type: arrangementType,
        original_work_id: originalWorkId,
        arranger_name: arrangerName,
        arranger_composer_id: arrangerComposerId,
        arranger_performer_id: arrangerPerformerId,
        arrangement_notes: arrangementNotes,
      })
      .eq("id", existingWorkId)
      .select("id, slug, title")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ work: data });
  }

  // Mode: create new arrangement work linked to originalWorkId
  const title = body.title?.trim();
  if (!title) {
    return NextResponse.json(
      { error: "Title is required for the new arrangement." },
      { status: 400 }
    );
  }

  const { data: orig, error: origErr } = await client
    .from("works")
    .select("*")
    .eq("id", originalWorkId)
    .single();

  if (origErr || !orig) {
    return NextResponse.json(
      { error: "Original work not found." },
      { status: 404 }
    );
  }

  const instrumentation = body.instrumentation?.trim() || orig.instrumentation;
  const featured = instrumentation
    ? inferFeaturedInstruments(instrumentation)
    : orig.featured_instruments ?? [];
  const ensembleSize =
    featured.includes("symphony-orchestra")
      ? "full_orchestra"
      : featured.length === 1
      ? "solo"
      : featured.length === 2
      ? "duo"
      : featured.length >= 3
      ? "chamber"
      : orig.ensemble_size_category;

  const uniqueSlug = `${slugify(title)}-${Math.floor(1000 + Math.random() * 9000)}`;

  const { data: created, error: createErr } = await client
    .from("works")
    .insert({
      composer_id: orig.composer_id,
      slug: uniqueSlug,
      title,
      genre:
        arrangementType === "orchestration"
          ? "Orchestral"
          : featured.length === 1 && featured[0] === "piano"
          ? "Piano Solo"
          : featured.length === 1 && featured[0] !== "symphony-orchestra"
          ? "Solo Instrumental"
          : featured.length >= 2 && !featured.includes("symphony-orchestra")
          ? "Chamber"
          : orig.genre,
      form: orig.form,
      key_signature: body.keySignature?.trim() || orig.key_signature,
      year_composed: orig.year_composed,
      instrumentation,
      ensemble_size_category: ensembleSize,
      duration_minutes:
        body.durationMinutes && Number(body.durationMinutes) > 0
          ? Number(body.durationMinutes)
          : orig.duration_minutes,
      difficulty_grade: orig.difficulty_grade,
      mood_tags: orig.mood_tags ?? [],
      program_roles: orig.program_roles ?? [],
      curatorial_tags: orig.curatorial_tags ?? [],
      featured_instruments: featured,
      is_arrangement: true,
      arrangement_type: arrangementType,
      original_work_id: originalWorkId,
      arranger_name: arrangerName,
      arranger_composer_id: arrangerComposerId,
      arranger_performer_id: arrangerPerformerId,
      arrangement_notes: arrangementNotes,
    })
    .select("id, slug, title")
    .single();

  if (createErr) {
    return NextResponse.json({ error: createErr.message }, { status: 500 });
  }

  return NextResponse.json({ work: created }, { status: 201 });
}

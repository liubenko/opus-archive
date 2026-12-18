import { supabase } from "@/lib/supabase";
import {
  apiError,
  apiJson,
  apiOptions,
  createUserScopedSupabase,
  parsePagination,
} from "@/lib/api";
import { countMarks, countStrokes } from "@/lib/score-backbone";
import type { Json } from "@/types/database";

export const dynamic = "force-dynamic";

const VALID_LAYER_TYPES = [
  "bowings",
  "fingerings",
  "dynamics",
  "cuts",
  "analysis",
  "freehand",
  "mixed",
] as const;

const VALID_VISIBILITIES = ["private", "unlisted", "ensemble", "public"] as const;

export function OPTIONS() {
  return apiOptions();
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const scoreFileIdRaw = searchParams.get("score_file_id");
  const workIdRaw = searchParams.get("work_id");
  const layerType = searchParams.get("layer_type")?.trim();
  const instrument = searchParams.get("instrument")?.trim();
  const ensembleIdRaw = searchParams.get("ensemble_id");
  const mineOnly = searchParams.get("mine") === "true";
  const { limit, offset } = parsePagination(searchParams, {
    limit: 50,
    maxLimit: 150,
  });

  const auth = await createUserScopedSupabase(request);
  if (mineOnly && !auth) {
    return apiError("Authorization: Bearer <token> is required when mine=true", 401);
  }
  const client = auth ? auth.client : supabase;

  let query = client
    .from("score_layers")
    .select(
      "*, score_files(id, work_id, imslp_file_id, imslp_filename, imslp_page_url, score_kind, part_name, instrument_group, publisher, editor, plate_number, edition_year, page_count)",
      { count: "exact" }
    )
    .order("upvotes", { ascending: false })
    .order("updated_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (scoreFileIdRaw) {
    const sfId = Number(scoreFileIdRaw);
    if (!Number.isInteger(sfId) || sfId <= 0) return apiError("Invalid score_file_id", 400);
    query = query.eq("score_file_id", sfId);
  }
  if (workIdRaw) {
    const wId = Number(workIdRaw);
    if (!Number.isInteger(wId) || wId <= 0) return apiError("Invalid work_id", 400);
    query = query.eq("work_id", wId);
  }
  if (layerType) query = query.eq("layer_type", layerType);
  if (instrument) query = query.ilike("instrument", instrument);
  if (ensembleIdRaw) {
    const eId = Number(ensembleIdRaw);
    if (!Number.isInteger(eId) || eId <= 0) return apiError("Invalid ensemble_id", 400);
    query = query.eq("ensemble_id", eId);
  }
  if (mineOnly && auth) {
    query = query.eq("owner_user_id", auth.user.id);
  }

  const { data, error, count } = await query;
  if (error) return apiError(error.message, 500);

  return apiJson(
    {
      total: count ?? 0,
      limit,
      offset,
      layers: data ?? [],
    },
    { privateNoStore: Boolean(auth), cacheSeconds: 30 }
  );
}

/**
 * POST /api/v1/scores/layers
 * Creates a new composable annotation layer bound to a canonical `score_file_id`,
 * optionally uploading initial per-page marks & freehand strokes in one atomic request.
 */
export async function POST(request: Request) {
  const auth = await createUserScopedSupabase(request);
  if (!auth) {
    return apiError(
      "Unauthorized. Provide Authorization: Bearer <supabase_access_token>.",
      401
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return apiError("Invalid JSON body", 400);
  }

  const scoreFileId = Number(body.score_file_id);
  if (!Number.isInteger(scoreFileId) || scoreFileId <= 0) {
    return apiError("Valid score_file_id is required", 400);
  }

  const title = typeof body.title === "string" ? body.title.trim().slice(0, 140) : "";
  if (!title) return apiError("title is required", 400);

  const authorName =
    typeof body.author_name === "string" && body.author_name.trim()
      ? body.author_name.trim().slice(0, 100)
      : (auth.user.user_metadata?.full_name as string | undefined) ||
        auth.user.email?.split("@")[0] ||
        "Musician";

  const layerType =
    typeof body.layer_type === "string" &&
    (VALID_LAYER_TYPES as readonly string[]).includes(body.layer_type)
      ? body.layer_type
      : "bowings";

  const visibility =
    typeof body.visibility === "string" &&
    (VALID_VISIBILITIES as readonly string[]).includes(body.visibility)
      ? body.visibility
      : "private";

  const ensembleId =
    body.ensemble_id !== undefined && body.ensemble_id !== null
      ? Number(body.ensemble_id)
      : null;

  if (visibility === "ensemble" && (!ensembleId || !Number.isInteger(ensembleId))) {
    return apiError("ensemble_id is required when visibility is 'ensemble'", 400);
  }

  const coordinateSpace =
    body.coordinate_space === "inkbox_norm" ? "inkbox_norm" : "cropbox_norm";

  // Verify the target score_file exists and grab its work_id
  const { data: scoreFile, error: sfErr } = await auth.client
    .from("score_files")
    .select("id, work_id, part_name")
    .eq("id", scoreFileId)
    .single();

  if (sfErr || !scoreFile) {
    return apiError("score_file_id not found", 404);
  }

  const rawPages = Array.isArray(body.pages) ? body.pages : [];
  let totalMarks = 0;
  const parsedPages: {
    page_number: number;
    marks: Json;
    strokes: Json;
    mark_count: number;
  }[] = [];

  for (const p of rawPages) {
    if (!p || typeof p !== "object") continue;
    const obj = p as Record<string, unknown>;
    const pageNum = Number(obj.page_number);
    if (!Number.isInteger(pageNum) || pageNum < 1) continue;
    const marks = Array.isArray(obj.marks) ? obj.marks : [];
    const strokes = Array.isArray(obj.strokes) ? obj.strokes : [];
    const cnt = countMarks(marks) + countStrokes(strokes);
    totalMarks += cnt;
    parsedPages.push({
      page_number: pageNum,
      marks: marks as unknown as Json,
      strokes: strokes as unknown as Json,
      mark_count: cnt,
    });
  }

  const { data: createdLayer, error: createErr } = await auth.client
    .from("score_layers")
    .insert({
      score_file_id: scoreFile.id,
      work_id: scoreFile.work_id,
      owner_user_id: auth.user.id,
      author_name: authorName,
      author_role:
        typeof body.author_role === "string"
          ? body.author_role.trim().slice(0, 80)
          : null,
      title,
      description:
        typeof body.description === "string"
          ? body.description.trim().slice(0, 1000)
          : null,
      layer_type: layerType,
      instrument:
        typeof body.instrument === "string" && body.instrument.trim()
          ? body.instrument.trim().slice(0, 60)
          : scoreFile.part_name,
      tradition_tag:
        typeof body.tradition_tag === "string"
          ? body.tradition_tag.trim().slice(0, 80)
          : null,
      visibility,
      ensemble_id: ensembleId,
      is_locked: Boolean(body.is_locked),
      coordinate_space: coordinateSpace,
      ...(typeof body.color === "string" && /^#[0-9a-f]{6}$/i.test(body.color) ? { color: body.color } : {}),
      page_count_annotated: parsedPages.length,
      mark_count: totalMarks,
    })
    .select("*")
    .single();

  if (createErr || !createdLayer) {
    return apiError(createErr?.message || "Failed to create layer", 500);
  }

  if (parsedPages.length > 0) {
    const { error: pagesErr } = await auth.client
      .from("score_layer_pages")
      .insert(
        parsedPages.map((p) => ({
          layer_id: createdLayer.id,
          page_number: p.page_number,
          page_revision: 1,
          marks: p.marks,
          strokes: p.strokes,
          mark_count: p.mark_count,
        }))
      );
    if (pagesErr) {
      return apiError(
        `Layer created (id=${createdLayer.id}) but initial pages failed: ${pagesErr.message}`,
        500
      );
    }
  }

  return apiJson(
    {
      layer: createdLayer,
      pages_saved: parsedPages.length,
    },
    { status: 201, privateNoStore: true }
  );
}

import { supabase } from "@/lib/supabase";
import {
  apiError,
  apiJson,
  apiOptions,
  createUserScopedSupabase,
  parsePagination,
} from "@/lib/api";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return apiOptions();
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const workIdRaw = searchParams.get("work_id");
  const scoreFileIdRaw = searchParams.get("score_file_id");
  const { limit, offset } = parsePagination(searchParams, {
    limit: 30,
    maxLimit: 100,
  });

  const auth = await createUserScopedSupabase(request);
  const client = auth ? auth.client : supabase;

  let query = client
    .from("score_editions")
    .select(
      "*, score_files(id, work_id, imslp_file_id, imslp_filename, imslp_page_url, score_kind, part_name, instrument_group, publisher, editor, plate_number), score_edition_layers(display_order, default_visible, color_override, score_layers(id, title, author_name, layer_type, instrument, tradition_tag, version, mark_count, upvotes))",
      { count: "exact" }
    )
    .order("upvotes", { ascending: false })
    .order("updated_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (workIdRaw) {
    const workId = Number(workIdRaw);
    if (!Number.isInteger(workId) || workId <= 0) return apiError("Invalid work_id", 400);
    query = query.eq("work_id", workId);
  }
  if (scoreFileIdRaw) {
    const sfId = Number(scoreFileIdRaw);
    if (!Number.isInteger(sfId) || sfId <= 0) return apiError("Invalid score_file_id", 400);
    query = query.eq("score_file_id", sfId);
  }

  const { data, error, count } = await query;
  if (error) return apiError(error.message, 500);

  return apiJson(
    {
      total: count ?? 0,
      limit,
      offset,
      editions: data ?? [],
    },
    { privateNoStore: Boolean(auth), cacheSeconds: 30 }
  );
}

/**
 * POST /api/v1/scores/editions
 * Bundles 1+ composable layers (e.g. Principal Bowings + Fingerings + Cuts)
 * into a shareable named edition for a specific score_file_id.
 */
export async function POST(request: Request) {
  const auth = await createUserScopedSupabase(request);
  if (!auth) {
    return apiError("Unauthorized. Provide Authorization: Bearer <token>.", 401);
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

  const layerIdsRaw = Array.isArray(body.layers) ? body.layers : [];
  if (layerIdsRaw.length === 0) {
    return apiError("Provide at least one layer in layers[]", 400);
  }

  const { data: scoreFile, error: sfErr } = await auth.client
    .from("score_files")
    .select("id, work_id, part_name")
    .eq("id", scoreFileId)
    .single();
  if (sfErr || !scoreFile) return apiError("score_file_id not found", 404);

  const authorName =
    typeof body.author_name === "string" && body.author_name.trim()
      ? body.author_name.trim().slice(0, 100)
      : (auth.user.user_metadata?.full_name as string | undefined) ||
        auth.user.email?.split("@")[0] ||
        "Musician";

  const visibility =
    typeof body.visibility === "string" &&
    ["private", "unlisted", "ensemble", "public"].includes(body.visibility)
      ? body.visibility
      : "public";

  const { data: edition, error: edErr } = await auth.client
    .from("score_editions")
    .insert({
      score_file_id: scoreFile.id,
      work_id: scoreFile.work_id,
      owner_user_id: auth.user.id,
      author_name: authorName,
      title,
      description:
        typeof body.description === "string"
          ? body.description.trim().slice(0, 1000)
          : null,
      instrument:
        typeof body.instrument === "string" && body.instrument.trim()
          ? body.instrument.trim().slice(0, 60)
          : scoreFile.part_name,
      visibility,
      ensemble_id:
        typeof body.ensemble_id === "number" && Number.isInteger(body.ensemble_id)
          ? body.ensemble_id
          : null,
    })
    .select("*")
    .single();

  if (edErr || !edition) {
    return apiError(edErr?.message || "Failed to create edition", 500);
  }

  const joinRows = layerIdsRaw
    .map((item, idx) => {
      if (typeof item === "number") {
        return {
          edition_id: edition.id,
          layer_id: item,
          display_order: idx,
          default_visible: true,
          color_override: null,
        };
      }
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        const lid = Number(obj.layer_id);
        if (!Number.isInteger(lid) || lid <= 0) return null;
        return {
          edition_id: edition.id,
          layer_id: lid,
          display_order:
            typeof obj.display_order === "number" ? obj.display_order : idx,
          default_visible: obj.default_visible !== false,
          color_override:
            typeof obj.color_override === "string"
              ? obj.color_override.trim().slice(0, 24)
              : null,
        };
      }
      return null;
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (joinRows.length > 0) {
    const { error: jErr } = await auth.client
      .from("score_edition_layers")
      .insert(joinRows);
    if (jErr) return apiError(jErr.message, 500);
  }

  return apiJson(
    { edition, layer_count: joinRows.length },
    { status: 201, privateNoStore: true }
  );
}

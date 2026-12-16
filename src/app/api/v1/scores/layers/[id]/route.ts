import { supabase } from "@/lib/supabase";
import {
  apiError,
  apiJson,
  apiOptions,
  createUserScopedSupabase,
} from "@/lib/api";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return apiOptions();
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const layerId = Number(id);
  if (!Number.isInteger(layerId) || layerId <= 0) {
    return apiError("Invalid layer id", 400);
  }

  const { searchParams } = new URL(request.url);
  const includePages = searchParams.get("include_pages") !== "false";
  const since = searchParams.get("since")?.trim();

  const auth = await createUserScopedSupabase(request);
  const client = auth ? auth.client : supabase;

  const { data: layer, error } = await client
    .from("score_layers")
    .select(
      "*, score_files(id, work_id, source, imslp_file_id, imslp_filename, imslp_page_url, score_kind, part_name, instrument_group, publisher, editor, plate_number, edition_year, page_count, file_sha256)"
    )
    .eq("id", layerId)
    .single();

  if (error || !layer) {
    return apiError("Layer not found or not accessible", 404);
  }

  let pages: unknown[] = [];
  if (includePages) {
    let pQuery = client
      .from("score_layer_pages")
      .select("*")
      .eq("layer_id", layerId)
      .order("page_number", { ascending: true });

    if (since) {
      pQuery = pQuery.gt("updated_at", since);
    }

    const { data: pageRows, error: pErr } = await pQuery;
    if (pErr) return apiError(pErr.message, 500);
    pages = pageRows ?? [];
  }

  return apiJson(
    {
      layer,
      pages,
      synced_at: new Date().toISOString(),
    },
    { privateNoStore: Boolean(auth), cacheSeconds: 30 }
  );
}

/**
 * PATCH /api/v1/scores/layers/[id]
 * Supports:
 *   - { action: "fork", title?, author_name?, visibility? } -> atomic fork + copy all pages
 *   - { action: "vote" } -> toggle deduplicated upvote
 *   - Metadata updates: title, description, layer_type, visibility, is_locked, tradition_tag, instrument, ensemble_id,
 *     color (#rrggbb for the whole layer, null = as drawn)
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await createUserScopedSupabase(request);
  if (!auth) {
    return apiError("Unauthorized. Provide Authorization: Bearer <token>.", 401);
  }

  const { id } = await context.params;
  const layerId = Number(id);
  if (!Number.isInteger(layerId) || layerId <= 0) {
    return apiError("Invalid layer id", 400);
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return apiError("Invalid JSON body", 400);
  }

  if (body.action === "fork") {
    const authorName =
      typeof body.author_name === "string" && body.author_name.trim()
        ? body.author_name.trim()
        : (auth.user.user_metadata?.full_name as string | undefined) ||
          auth.user.email?.split("@")[0] ||
          "Musician";

    const { data: newLayerId, error: forkErr } = await auth.client.rpc(
      "fork_score_layer",
      {
        p_source_layer_id: layerId,
        p_title: typeof body.title === "string" ? body.title : undefined,
        p_author_name: authorName,
        p_visibility:
          typeof body.visibility === "string" ? body.visibility : "private",
      }
    );
    if (forkErr || !newLayerId) {
      return apiError(forkErr?.message || "Failed to fork layer", 400);
    }

    const { data: source } = await auth.client.from("score_layers").select("color").eq("id", layerId).single();
    if (source?.color) {
      await auth.client.from("score_layers").update({ color: source.color }).eq("id", newLayerId);
    }

    const { data: forked } = await auth.client
      .from("score_layers")
      .select("*")
      .eq("id", newLayerId)
      .single();

    return apiJson(
      { forked_layer_id: newLayerId, layer: forked },
      { status: 201, privateNoStore: true }
    );
  }

  if (body.action === "vote") {
    const { data: voteRes, error: voteErr } = await auth.client.rpc(
      "toggle_score_layer_vote",
      { p_layer_id: layerId }
    );
    if (voteErr) return apiError(voteErr.message, 400);
    return apiJson(voteRes, { privateNoStore: true });
  }

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (typeof body.title === "string" && body.title.trim()) {
    updates.title = body.title.trim().slice(0, 140);
  }
  if (typeof body.description === "string") {
    updates.description = body.description.trim().slice(0, 1000) || null;
  }
  if (
    typeof body.layer_type === "string" &&
    ["bowings", "fingerings", "dynamics", "cuts", "analysis", "freehand", "mixed"].includes(
      body.layer_type
    )
  ) {
    updates.layer_type = body.layer_type;
  }
  if (
    typeof body.visibility === "string" &&
    ["private", "unlisted", "ensemble", "public"].includes(body.visibility)
  ) {
    updates.visibility = body.visibility;
  }
  if (typeof body.is_locked === "boolean") {
    updates.is_locked = body.is_locked;
  }
  if (typeof body.tradition_tag === "string") {
    updates.tradition_tag = body.tradition_tag.trim().slice(0, 80) || null;
  }
  if (typeof body.instrument === "string") {
    updates.instrument = body.instrument.trim().slice(0, 60) || null;
  }
  if (body.color === null || (typeof body.color === "string" && /^#[0-9a-f]{6}$/i.test(body.color))) {
    updates.color = body.color;
  }
  if (body.ensemble_id === null) {
    updates.ensemble_id = null;
  } else if (typeof body.ensemble_id === "number" && Number.isInteger(body.ensemble_id)) {
    updates.ensemble_id = body.ensemble_id;
  }

  const { data: updated, error: updErr } = await auth.client
    .from("score_layers")
    .update(updates)
    .eq("id", layerId)
    .select("*")
    .single();

  if (updErr || !updated) {
    return apiError(updErr?.message || "Layer not found or not editable", 404);
  }

  return apiJson({ layer: updated }, { privateNoStore: true });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await createUserScopedSupabase(request);
  if (!auth) {
    return apiError("Unauthorized. Provide Authorization: Bearer <token>.", 401);
  }

  const { id } = await context.params;
  const layerId = Number(id);
  if (!Number.isInteger(layerId) || layerId <= 0) {
    return apiError("Invalid layer id", 400);
  }

  const { error } = await auth.client
    .from("score_layers")
    .delete()
    .eq("id", layerId);

  if (error) return apiError(error.message, 500);
  return apiJson({ deleted: true, id: layerId }, { privateNoStore: true });
}

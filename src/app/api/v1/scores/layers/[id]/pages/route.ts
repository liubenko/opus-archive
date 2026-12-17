import { supabase } from "@/lib/supabase";
import {
  apiError,
  apiJson,
  apiOptions,
  createUserScopedSupabase,
} from "@/lib/api";
import { countMarks, countStrokes } from "@/lib/score-backbone";
import type { Json } from "@/types/database";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return apiOptions();
}

/**
 * GET /api/v1/scores/layers/[id]/pages?page=3&since=2026-12-10T00:00:00Z
 * Offline-first delta sync: fetch a single page or all pages modified since `since`.
 */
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
  const pageRaw = searchParams.get("page");
  const since = searchParams.get("since")?.trim();

  const auth = await createUserScopedSupabase(request);
  const client = auth ? auth.client : supabase;

  let query = client
    .from("score_layer_pages")
    .select("*")
    .eq("layer_id", layerId)
    .order("page_number", { ascending: true });

  if (pageRaw) {
    const pageNum = Number(pageRaw);
    if (!Number.isInteger(pageNum) || pageNum < 1) {
      return apiError("Invalid page number", 400);
    }
    query = query.eq("page_number", pageNum);
  }
  if (since) {
    query = query.gt("updated_at", since);
  }

  const { data, error } = await query;
  if (error) return apiError(error.message, 500);

  return apiJson(
    {
      layer_id: layerId,
      pages: data ?? [],
      synced_at: new Date().toISOString(),
    },
    { privateNoStore: Boolean(auth), cacheSeconds: 20 }
  );
}

interface PageSyncPayload {
  page_number: number;
  marks?: unknown[];
  strokes?: unknown[];
  expected_revision?: number;
}

/**
 * PUT /api/v1/scores/layers/[id]/pages
 * Upserts one page `{ page_number, marks, strokes, expected_revision? }`
 * or a batch `{ pages: [...] }` for flushing an offline PWA edit queue.
 * Enforces optimistic revision checking when `expected_revision` is provided.
 */
export async function PUT(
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

  const incoming: PageSyncPayload[] = Array.isArray(body.pages)
    ? (body.pages as PageSyncPayload[])
    : [body as unknown as PageSyncPayload];

  const validPages = incoming.filter(
    (p) =>
      p &&
      typeof p === "object" &&
      Number.isInteger(Number(p.page_number)) &&
      Number(p.page_number) >= 1
  );

  if (validPages.length === 0) {
    return apiError("Provide at least one valid page with page_number >= 1", 400);
  }

  const pageNumbers = validPages.map((p) => Number(p.page_number));
  const { data: existingRows, error: exErr } = await auth.client
    .from("score_layer_pages")
    .select("*")
    .eq("layer_id", layerId)
    .in("page_number", pageNumbers);

  if (exErr) return apiError(exErr.message, 500);

  const existingByPage = new Map<number, (typeof existingRows)[number]>();
  for (const row of existingRows ?? []) {
    existingByPage.set(row.page_number, row);
  }

  // Check optimistic concurrency conflicts before writing
  const conflicts: {
    page_number: number;
    expected_revision: number;
    server_revision: number;
    server_page: unknown;
  }[] = [];

  for (const p of validPages) {
    const pNum = Number(p.page_number);
    const existing = existingByPage.get(pNum);
    if (
      typeof p.expected_revision === "number" &&
      existing &&
      existing.page_revision !== p.expected_revision
    ) {
      conflicts.push({
        page_number: pNum,
        expected_revision: p.expected_revision,
        server_revision: existing.page_revision,
        server_page: existing,
      });
    }
  }

  if (conflicts.length > 0) {
    return apiJson(
      {
        error: "Page revision conflict. Merge server state and retry.",
        conflicts,
      },
      { status: 409, privateNoStore: true }
    );
  }

  const now = new Date().toISOString();
  const upsertRows = validPages.map((p) => {
    const pNum = Number(p.page_number);
    const existing = existingByPage.get(pNum);
    const marks = Array.isArray(p.marks) ? p.marks : [];
    const strokes = Array.isArray(p.strokes) ? p.strokes : [];
    return {
      layer_id: layerId,
      page_number: pNum,
      page_revision: (existing?.page_revision ?? 0) + 1,
      marks: marks as unknown as Json,
      strokes: strokes as unknown as Json,
      mark_count: countMarks(marks) + countStrokes(strokes),
      updated_at: now,
    };
  });

  const { data: savedPages, error: upErr } = await auth.client
    .from("score_layer_pages")
    .upsert(upsertRows, { onConflict: "layer_id,page_number" })
    .select("*");

  if (upErr) return apiError(upErr.message, 500);

  // Recompute summary counts and bump layer version
  const { data: allPageCounts } = await auth.client
    .from("score_layer_pages")
    .select("page_number, mark_count")
    .eq("layer_id", layerId);

  const annotatedPages = (allPageCounts ?? []).filter((r) => r.mark_count > 0).length;
  const totalMarks = (allPageCounts ?? []).reduce((sum, r) => sum + r.mark_count, 0);

  const { data: curLayer } = await auth.client
    .from("score_layers")
    .select("version")
    .eq("id", layerId)
    .single();

  const nextVersion = (curLayer?.version ?? 0) + 1;

  await auth.client
    .from("score_layers")
    .update({
      page_count_annotated: annotatedPages,
      mark_count: totalMarks,
      version: nextVersion,
      updated_at: now,
    })
    .eq("id", layerId);

  return apiJson(
    {
      layer_id: layerId,
      layer_version: nextVersion,
      page_count_annotated: annotatedPages,
      mark_count: totalMarks,
      pages: savedPages ?? [],
      synced_at: now,
    },
    { privateNoStore: true }
  );
}

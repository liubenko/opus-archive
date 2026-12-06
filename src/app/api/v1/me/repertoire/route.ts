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

export async function GET(request: Request) {
  const auth = await createUserScopedSupabase(request);
  if (!auth) {
    return apiError(
      "Unauthorized. Provide a valid Authorization: Bearer <supabase_access_token> header.",
      401
    );
  }

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status")?.trim();

  let query = auth.client
    .from("user_repertoire")
    .select(
      "id, work_id, movement_id, status, difficulty, last_practiced_at, notes, created_at, updated_at, work_movements(id, movement_number, label, title, tempo_marking, duration_seconds), works(id, slug, title, catalog_display, genre, key_signature, year_composed, duration_minutes, imslp_url, composers(id, slug, name, era))"
    )
    .order("updated_at", { ascending: false });

  if (status) {
    query = query.eq("status", status);
  }

  const { data, error } = await query;
  if (error) {
    return apiError(error.message, 500);
  }

  return apiJson(
    {
      user_id: auth.user.id,
      count: (data ?? []).length,
      data: data ?? [],
    },
    { privateNoStore: true }
  );
}

export async function POST(request: Request) {
  const auth = await createUserScopedSupabase(request);
  if (!auth) {
    return apiError(
      "Unauthorized. Provide a valid Authorization: Bearer <supabase_access_token> header.",
      401
    );
  }

  let body: {
    work_id?: number;
    movement_id?: number | null;
    status?: string;
    difficulty?: number | null;
    last_practiced_at?: string | null;
    notes?: string | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return apiError("Invalid JSON body", 400);
  }

  let resolvedWorkId =
    body.work_id && Number.isFinite(Number(body.work_id))
      ? Number(body.work_id)
      : null;
  const resolvedMovementId =
    body.movement_id != null && Number.isFinite(Number(body.movement_id))
      ? Number(body.movement_id)
      : null;

  // If caller passed movement_id without work_id, infer work_id automatically
  if (!resolvedWorkId && resolvedMovementId) {
    const { data: mov } = await auth.client
      .from("work_movements")
      .select("work_id")
      .eq("id", resolvedMovementId)
      .maybeSingle();
    resolvedWorkId = mov?.work_id ?? null;
  }

  if (!resolvedWorkId) {
    return apiError("work_id (or a valid movement_id) is required", 400);
  }

  const validStatuses = new Set(["wishlist", "learning", "ready", "performed"]);
  const status =
    body.status && validStatuses.has(body.status) ? body.status : "learning";

  const existingQuery = auth.client
    .from("user_repertoire")
    .select("id")
    .eq("user_id", auth.user.id)
    .eq("work_id", resolvedWorkId);

  const { data: existing } = resolvedMovementId
    ? await existingQuery.eq("movement_id", resolvedMovementId).maybeSingle()
    : await existingQuery.is("movement_id", null).maybeSingle();

  const { data, error } = existing
    ? await auth.client
        .from("user_repertoire")
        .update({
          status,
          difficulty: body.difficulty ?? null,
          last_practiced_at: body.last_practiced_at ?? null,
          notes: body.notes ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .select()
        .single()
    : await auth.client
        .from("user_repertoire")
        .insert({
          user_id: auth.user.id,
          work_id: resolvedWorkId,
          movement_id: resolvedMovementId,
          status,
          difficulty: body.difficulty ?? null,
          last_practiced_at: body.last_practiced_at ?? null,
          notes: body.notes ?? null,
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();

  if (error) {
    return apiError(error.message, 400);
  }

  return apiJson({ data }, { status: 201, privateNoStore: true });
}

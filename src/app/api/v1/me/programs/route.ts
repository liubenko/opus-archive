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

  const [progsRes, itemsRes] = await Promise.all([
    auth.client
      .from("recital_programs")
      .select("*")
      .order("created_at", { ascending: false }),
    auth.client
      .from("recital_program_items")
      .select(
        "id, program_id, work_id, movement_id, half, position, custom_duration_minutes, custom_duration_seconds, program_note, work_movements(id, movement_number, label, title, tempo_marking, duration_seconds), works(id, slug, title, catalog_display, genre, duration_minutes, composers(id, slug, name))"
      )
      .order("half", { ascending: true })
      .order("position", { ascending: true }),
  ]);

  if (progsRes.error) return apiError(progsRes.error.message, 500);
  if (itemsRes.error) return apiError(itemsRes.error.message, 500);

  const itemsByProgram = new Map<number, typeof itemsRes.data>();
  for (const item of itemsRes.data ?? []) {
    const list = itemsByProgram.get(item.program_id) ?? [];
    list.push(item);
    itemsByProgram.set(item.program_id, list);
  }

  const formatted = (progsRes.data ?? []).map((p) => {
    const items = itemsByProgram.get(p.id) ?? [];
    const half1 = items.filter((i) => i.half === 1);
    const half2 = items.filter((i) => i.half === 2);
    const sumDur = (arr: typeof items) =>
      arr.reduce(
        (acc, i) =>
          acc + (i.custom_duration_minutes ?? i.works?.duration_minutes ?? 0),
        0
      );
    const half1Minutes = sumDur(half1);
    const half2Minutes = sumDur(half2);
    const intermission = half2.length > 0 ? p.intermission_minutes : 0;

    return {
      ...p,
      timing: {
        half1_minutes: half1Minutes,
        intermission_minutes: intermission,
        half2_minutes: half2Minutes,
        total_minutes: half1Minutes + intermission + half2Minutes,
      },
      items,
    };
  });

  return apiJson(
    {
      user_id: auth.user.id,
      count: formatted.length,
      data: formatted,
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
    program_id?: number;
    work_id?: number;
    movement_id?: number | null;
    half?: number;
    custom_duration_minutes?: number | null;
    custom_duration_seconds?: number | null;
    program_note?: string | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return apiError("Invalid JSON body", 400);
  }

  const programId =
    body.program_id && Number.isFinite(Number(body.program_id))
      ? Number(body.program_id)
      : null;
  if (!programId) {
    return apiError("program_id (integer) is required", 400);
  }

  let workId =
    body.work_id && Number.isFinite(Number(body.work_id))
      ? Number(body.work_id)
      : null;
  const movementId =
    body.movement_id != null && Number.isFinite(Number(body.movement_id))
      ? Number(body.movement_id)
      : null;

  let durationSec =
    body.custom_duration_seconds != null &&
    Number.isFinite(Number(body.custom_duration_seconds))
      ? Number(body.custom_duration_seconds)
      : null;
  let durationMin =
    body.custom_duration_minutes != null &&
    Number.isFinite(Number(body.custom_duration_minutes))
      ? Number(body.custom_duration_minutes)
      : null;

  if (movementId) {
    const { data: mov } = await auth.client
      .from("work_movements")
      .select("work_id, duration_seconds")
      .eq("id", movementId)
      .maybeSingle();
    if (!mov) {
      return apiError("movement_id not found", 404);
    }
    if (!workId) workId = mov.work_id;
    if (!durationSec && mov.duration_seconds) {
      durationSec = mov.duration_seconds;
    }
    if (!durationMin && durationSec) {
      durationMin = Math.max(1, Math.round(durationSec / 60));
    }
  } else if (workId && !durationMin) {
    const { data: w } = await auth.client
      .from("works")
      .select("duration_minutes")
      .eq("id", workId)
      .maybeSingle();
    if (w?.duration_minutes) durationMin = w.duration_minutes;
  }

  if (!workId) {
    return apiError("work_id (or a valid movement_id) is required", 400);
  }

  const half = body.half === 2 ? 2 : 1;
  const { count } = await auth.client
    .from("recital_program_items")
    .select("*", { count: "exact", head: true })
    .eq("program_id", programId)
    .eq("half", half);

  const { data, error } = await auth.client
    .from("recital_program_items")
    .insert({
      program_id: programId,
      user_id: auth.user.id,
      work_id: workId,
      movement_id: movementId,
      half,
      position: (count ?? 0) + 1,
      custom_duration_minutes: durationMin,
      custom_duration_seconds: durationSec,
      program_note: body.program_note?.trim() || null,
    })
    .select(
      "*, work_movements(id, movement_number, label, title, duration_seconds), works(id, slug, title, catalog_display, duration_minutes)"
    )
    .single();

  if (error) {
    return apiError(error.message, 400);
  }

  return apiJson({ data }, { status: 201, privateNoStore: true });
}

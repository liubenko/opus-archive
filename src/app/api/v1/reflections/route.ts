import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database, EnrichedReflection, RecordingReflection } from "@/types/database";
import { apiJson, apiOptions } from "@/lib/api";

export const dynamic = "force-dynamic";

const VALID_CATEGORIES = new Set([
  "listening",
  "musicology",
  "performance",
  "question",
]);

function makeClient(authHeader: string | null) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  return createClient<Database>(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(authHeader?.startsWith("Bearer ")
      ? { global: { headers: { Authorization: authHeader } } }
      : {}),
  });
}

async function enrichReflections(
  client: ReturnType<typeof makeClient>,
  rows: RecordingReflection[],
  viewerUserId: string | null,
  includeWorkSummary: boolean
): Promise<EnrichedReflection[]> {
  if (rows.length === 0) return [];

  const userIds = Array.from(new Set(rows.map((r) => r.user_id)));
  const recordingIds = Array.from(
    new Set(rows.map((r) => r.recording_id).filter((id): id is number => id !== null))
  );
  const movementIds = Array.from(
    new Set(rows.map((r) => r.movement_id).filter((id): id is number => id !== null))
  );
  const workIds = includeWorkSummary
    ? Array.from(new Set(rows.map((r) => r.work_id)))
    : [];
  const reflectionIds = rows.map((r) => r.id);

  const [profilesRes, recordingsRes, movementsRes, worksRes, likesRes] =
    await Promise.all([
      userIds.length > 0
        ? client
            .from("user_profiles")
            .select("user_id, display_name, handle, role, primary_instruments, avatar_url")
            .in("user_id", userIds)
        : Promise.resolve({ data: [] }),
      recordingIds.length > 0
        ? client
            .from("work_recordings")
            .select(
              "id, performers_text, conductor, orchestra_or_ensemble, recording_year, youtube_url"
            )
            .in("id", recordingIds)
        : Promise.resolve({ data: [] }),
      movementIds.length > 0
        ? client
            .from("work_movements")
            .select("id, movement_number, label, title")
            .in("id", movementIds)
        : Promise.resolve({ data: [] }),
      workIds.length > 0
        ? client
            .from("works")
            .select("id, slug, title, composers(name)")
            .in("id", workIds)
        : Promise.resolve({ data: [] }),
      client
        .from("reflection_likes")
        .select("reflection_id, user_id")
        .in("reflection_id", reflectionIds),
    ]);

  const profileByUser = new Map<
    string,
    {
      user_id: string;
      display_name: string;
      handle: string | null;
      role: string | null;
      primary_instruments: string[];
      avatar_url: string | null;
    }
  >();
  for (const p of profilesRes.data ?? []) {
    profileByUser.set(p.user_id, {
      user_id: p.user_id,
      display_name: p.display_name || p.handle || "Musician",
      handle: p.handle ?? null,
      role: p.role ?? null,
      primary_instruments: Array.isArray(p.primary_instruments)
        ? p.primary_instruments
        : [],
      avatar_url: p.avatar_url ?? null,
    });
  }

  const recordingById = new Map<
    number,
    {
      id: number;
      performers_text: string;
      conductor: string | null;
      orchestra_or_ensemble: string | null;
      recording_year: number | null;
      youtube_url: string | null;
    }
  >();
  for (const rec of recordingsRes.data ?? []) {
    recordingById.set(rec.id, rec);
  }

  const movementById = new Map<
    number,
    {
      id: number;
      movement_number: number;
      label: string | null;
      title: string;
    }
  >();
  for (const mv of movementsRes.data ?? []) {
    movementById.set(mv.id, mv);
  }

  const workById = new Map<
    number,
    {
      id: number;
      slug: string | null;
      title: string;
      composer_name: string | null;
    }
  >();
  for (const w of (worksRes.data ?? []) as Array<{
    id: number;
    slug: string | null;
    title: string;
    composers: { name: string } | { name: string }[] | null;
  }>) {
    const comp = Array.isArray(w.composers) ? w.composers[0] : w.composers;
    workById.set(w.id, {
      id: w.id,
      slug: w.slug ?? null,
      title: w.title,
      composer_name: comp?.name ?? null,
    });
  }

  const likeCountById = new Map<number, number>();
  const likedByMeSet = new Set<number>();
  for (const lk of likesRes.data ?? []) {
    likeCountById.set(lk.reflection_id, (likeCountById.get(lk.reflection_id) ?? 0) + 1);
    if (viewerUserId && lk.user_id === viewerUserId) {
      likedByMeSet.add(lk.reflection_id);
    }
  }

  return rows.map((row) => ({
    ...row,
    author: profileByUser.get(row.user_id) ?? {
      user_id: row.user_id,
      display_name: "Opus Musician",
      handle: null,
      role: null,
      primary_instruments: [],
      avatar_url: null,
    },
    recording_summary:
      row.recording_id !== null ? (recordingById.get(row.recording_id) ?? null) : null,
    movement_summary:
      row.movement_id !== null ? (movementById.get(row.movement_id) ?? null) : null,
    work_summary: includeWorkSummary ? (workById.get(row.work_id) ?? null) : null,
    like_count: likeCountById.get(row.id) ?? 0,
    liked_by_me: likedByMeSet.has(row.id),
  }));
}

export async function OPTIONS() {
  return apiOptions();
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("Authorization");
  const client = makeClient(authHeader);

  let viewerUserId: string | null = null;
  let isAdmin = false;
  if (authHeader?.startsWith("Bearer ")) {
    const {
      data: { user },
    } = await client.auth.getUser();
    if (user) {
      viewerUserId = user.id;
      isAdmin =
        (user.app_metadata as { role?: string } | undefined)?.role === "admin";
    }
  }

  const url = new URL(req.url);
  const workIdParam = url.searchParams.get("work_id");
  const recordingIdParam = url.searchParams.get("recording_id");
  const movementIdParam = url.searchParams.get("movement_id");
  const mineParam = url.searchParams.get("mine");
  const adminQueueParam = url.searchParams.get("admin_queue");

  let query = client.from("recording_reflections").select("*");

  if (mineParam === "1") {
    if (!viewerUserId) {
      return apiJson(
        { error: "Authorization required to list your reflections." },
        { status: 401, privateNoStore: true }
      );
    }
    query = query.eq("user_id", viewerUserId).order("created_at", { ascending: false }).limit(100);
  } else if (adminQueueParam === "1") {
    if (!isAdmin) {
      return apiJson(
        { error: "Admin authorization required." },
        { status: 403, privateNoStore: true }
      );
    }
    query = query
      .order("report_count", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(120);
  } else {
    query = query.eq("is_hidden", false);
    if (workIdParam && /^\d+$/.test(workIdParam)) {
      query = query.eq("work_id", Number(workIdParam));
    }
    if (recordingIdParam && /^\d+$/.test(recordingIdParam)) {
      query = query.eq("recording_id", Number(recordingIdParam));
    }
    if (movementIdParam && /^\d+$/.test(movementIdParam)) {
      query = query.eq("movement_id", Number(movementIdParam));
    }
    query = query
      .order("timestamp_seconds", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(200);
  }

  const { data, error } = await query;
  if (error) {
    return apiJson(
      { error: error.message },
      { status: 400, privateNoStore: true }
    );
  }

  const includeWorkSummary = mineParam === "1" || adminQueueParam === "1";
  const enriched = await enrichReflections(
    client,
    (data ?? []) as RecordingReflection[],
    viewerUserId,
    includeWorkSummary
  );

  // Nest replies under parent_id for standard timeline/movement queries
  if (mineParam === "1" || adminQueueParam === "1") {
    return apiJson({ reflections: enriched }, { status: 200, privateNoStore: true });
  }

  const byId = new Map<number, EnrichedReflection>();
  const roots: EnrichedReflection[] = [];
  for (const item of enriched) {
    byId.set(item.id, { ...item, replies: [] });
  }
  for (const item of enriched) {
    const node = byId.get(item.id)!;
    if (item.parent_id && byId.has(item.parent_id)) {
      byId.get(item.parent_id)!.replies!.push(node);
    } else {
      roots.push(node);
    }
  }

  return apiJson(
    { reflections: roots, total: enriched.length },
    { status: 200, privateNoStore: true }
  );
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return apiJson(
      { error: "Sign in to drop a timestamped reflection." },
      { status: 401, privateNoStore: true }
    );
  }
  const client = makeClient(authHeader);
  const {
    data: { user },
    error: authErr,
  } = await client.auth.getUser();
  if (authErr || !user) {
    return apiJson(
      { error: "Invalid or expired session." },
      { status: 401, privateNoStore: true }
    );
  }

  const body = (await req.json().catch(() => null)) as {
    work_id?: number;
    recording_id?: number | null;
    movement_id?: number | null;
    timestamp_seconds?: number;
    end_timestamp_seconds?: number | null;
    category?: string;
    instrument_tag?: string | null;
    body?: string;
    parent_id?: number | null;
  } | null;

  const text = (body?.body ?? "").trim();
  if (!body || typeof body.work_id !== "number" || text.length < 2) {
    return apiJson(
      { error: "work_id and a reflection body (min 2 chars) are required." },
      { status: 400, privateNoStore: true }
    );
  }
  if (text.length > 1500) {
    return apiJson(
      { error: "Reflection must be under 1,500 characters." },
      { status: 400, privateNoStore: true }
    );
  }

  const category =
    body.category && VALID_CATEGORIES.has(body.category)
      ? body.category
      : "listening";
  const ts = Math.max(0, Math.floor(Number(body.timestamp_seconds ?? 0)));
  const endTs =
    typeof body.end_timestamp_seconds === "number" &&
    body.end_timestamp_seconds >= ts
      ? Math.floor(body.end_timestamp_seconds)
      : null;

  const { data: inserted, error: insertErr } = await client
    .from("recording_reflections")
    .insert({
      work_id: body.work_id,
      recording_id:
        typeof body.recording_id === "number" ? body.recording_id : null,
      movement_id:
        typeof body.movement_id === "number" ? body.movement_id : null,
      user_id: user.id,
      timestamp_seconds: ts,
      end_timestamp_seconds: endTs,
      category,
      instrument_tag: body.instrument_tag?.trim() || null,
      body: text,
      parent_id: typeof body.parent_id === "number" ? body.parent_id : null,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    return apiJson(
      { error: insertErr?.message || "Could not save reflection." },
      { status: 400, privateNoStore: true }
    );
  }

  const [enriched] = await enrichReflections(
    client,
    [inserted as RecordingReflection],
    user.id,
    false
  );

  return apiJson(
    { reflection: { ...enriched, replies: [] } },
    { status: 201, privateNoStore: true }
  );
}

export async function PATCH(req: NextRequest) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return apiJson(
      { error: "Authorization required." },
      { status: 401, privateNoStore: true }
    );
  }
  const client = makeClient(authHeader);
  const {
    data: { user },
    error: authErr,
  } = await client.auth.getUser();
  if (authErr || !user) {
    return apiJson(
      { error: "Invalid or expired session." },
      { status: 401, privateNoStore: true }
    );
  }
  const isAdmin =
    (user.app_metadata as { role?: string } | undefined)?.role === "admin";

  const payload = (await req.json().catch(() => null)) as {
    id?: number;
    body?: string;
    category?: string;
    is_hidden?: boolean;
    report?: boolean;
  } | null;

  if (!payload || typeof payload.id !== "number") {
    return apiJson(
      { error: "Reflection id is required." },
      { status: 400, privateNoStore: true }
    );
  }

  const updates: Database["public"]["Tables"]["recording_reflections"]["Update"] = {
    updated_at: new Date().toISOString(),
  };

  if (payload.report) {
    // Report flag (owner or admin can update directly; for community report we use service role if available or allow increment)
    const { data: existing } = await client
      .from("recording_reflections")
      .select("report_count")
      .eq("id", payload.id)
      .maybeSingle();
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (serviceKey) {
      const adminClient = createClient<Database>(
        process.env.NEXT_PUBLIC_SUPABASE_URL || "",
        serviceKey,
        { auth: { persistSession: false, autoRefreshToken: false } }
      );
      await adminClient
        .from("recording_reflections")
        .update({ report_count: (existing?.report_count ?? 0) + 1 })
        .eq("id", payload.id);
      return apiJson({ reported: true }, { status: 200, privateNoStore: true });
    }
    updates.report_count = (existing?.report_count ?? 0) + 1;
  }

  if (typeof payload.body === "string") {
    const trimmed = payload.body.trim();
    if (trimmed.length < 2 || trimmed.length > 1500) {
      return apiJson(
        { error: "Body must be between 2 and 1,500 characters." },
        { status: 400, privateNoStore: true }
      );
    }
    updates.body = trimmed;
  }

  if (payload.category && VALID_CATEGORIES.has(payload.category)) {
    updates.category = payload.category;
  }

  if (typeof payload.is_hidden === "boolean") {
    if (!isAdmin) {
      return apiJson(
        { error: "Admin role required to hide/unhide reflections." },
        { status: 403, privateNoStore: true }
      );
    }
    updates.is_hidden = payload.is_hidden;
    if (!payload.is_hidden) {
      updates.report_count = 0;
    }
  }

  const { data, error } = await client
    .from("recording_reflections")
    .update(updates)
    .eq("id", payload.id)
    .select("*")
    .single();

  if (error || !data) {
    return apiJson(
      { error: error?.message || "Could not update reflection." },
      { status: 400, privateNoStore: true }
    );
  }

  return apiJson({ reflection: data }, { status: 200, privateNoStore: true });
}

export async function DELETE(req: NextRequest) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return apiJson(
      { error: "Authorization required." },
      { status: 401, privateNoStore: true }
    );
  }
  const client = makeClient(authHeader);
  const {
    data: { user },
    error: authErr,
  } = await client.auth.getUser();
  if (authErr || !user) {
    return apiJson(
      { error: "Invalid or expired session." },
      { status: 401, privateNoStore: true }
    );
  }

  const url = new URL(req.url);
  const idParam = url.searchParams.get("id");
  if (!idParam || !/^\d+$/.test(idParam)) {
    return apiJson(
      { error: "Numeric id query parameter required." },
      { status: 400, privateNoStore: true }
    );
  }

  const { error } = await client
    .from("recording_reflections")
    .delete()
    .eq("id", Number(idParam));

  if (error) {
    return apiJson(
      { error: error.message },
      { status: 400, privateNoStore: true }
    );
  }

  return apiJson({ deleted: true }, { status: 200, privateNoStore: true });
}

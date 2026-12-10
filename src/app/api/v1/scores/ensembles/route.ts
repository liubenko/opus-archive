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

/**
 * GET /api/v1/scores/ensembles
 * Lists orchestra sections, chamber groups, and teacher studios the authenticated user belongs to.
 */
export async function GET(request: Request) {
  const auth = await createUserScopedSupabase(request);
  if (!auth) {
    return apiError("Unauthorized. Provide Authorization: Bearer <token>.", 401);
  }

  const { data: ensembles, error } = await auth.client
    .from("score_ensembles")
    .select(
      "*, score_ensemble_members(id, user_id, role, instrument_label, joined_at)"
    )
    .order("created_at", { ascending: false });

  if (error) return apiError(error.message, 500);

  return apiJson(
    {
      ensembles: (ensembles ?? []).map((e) => ({
        ...e,
        member_count: e.score_ensemble_members?.length ?? 0,
      })),
    },
    { privateNoStore: true }
  );
}

/**
 * POST /api/v1/scores/ensembles
 * - `{ action: "join", invite_code, instrument_label? }` -> joins an existing group via invite code
 * - `{ name, ensemble_type?, role?, instrument_label? }` -> creates a new orchestra section, chamber group, or studio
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

  if (body.action === "join") {
    const inviteCode =
      typeof body.invite_code === "string" ? body.invite_code.trim() : "";
    if (!inviteCode) return apiError("invite_code is required", 400);

    const { data, error } = await auth.client.rpc("join_score_ensemble", {
      p_invite_code: inviteCode,
      p_instrument_label:
        typeof body.instrument_label === "string"
          ? body.instrument_label.trim().slice(0, 60)
          : undefined,
    });
    if (error) return apiError(error.message, 400);

    return apiJson({ joined: true, ensemble: data }, { privateNoStore: true });
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  if (!name) return apiError("name is required", 400);

  const ensembleType =
    typeof body.ensemble_type === "string" &&
    ["orchestra", "section", "chamber", "studio", "other"].includes(body.ensemble_type)
      ? body.ensemble_type
      : "section";

  const { data: created, error: createErr } = await auth.client
    .from("score_ensembles")
    .insert({
      name,
      ensemble_type: ensembleType,
      created_by_user_id: auth.user.id,
    })
    .select("*")
    .single();

  if (createErr || !created) {
    return apiError(createErr?.message || "Failed to create ensemble", 500);
  }

  const creatorRole =
    typeof body.role === "string" &&
    ["owner", "librarian", "principal", "teacher"].includes(body.role)
      ? body.role
      : "owner";

  await auth.client.from("score_ensemble_members").insert({
    ensemble_id: created.id,
    user_id: auth.user.id,
    role: creatorRole,
    instrument_label:
      typeof body.instrument_label === "string"
        ? body.instrument_label.trim().slice(0, 60)
        : null,
  });

  return apiJson({ ensemble: created }, { status: 201, privateNoStore: true });
}

import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { apiJson, apiOptions } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return apiOptions();
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return apiJson(
      { error: "Invalid reflection ID." },
      { status: 400, privateNoStore: true }
    );
  }
  const reflectionId = Number(id);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return apiJson(
      { error: "Sign in to like reflections." },
      { status: 401, privateNoStore: true }
    );
  }

  const client = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL || "",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } },
    }
  );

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

  const { data: existing } = await client
    .from("reflection_likes")
    .select("reflection_id")
    .eq("reflection_id", reflectionId)
    .eq("user_id", user.id)
    .maybeSingle();

  let liked = false;
  if (existing) {
    const { error } = await client
      .from("reflection_likes")
      .delete()
      .eq("reflection_id", reflectionId)
      .eq("user_id", user.id);
    if (error) {
      return apiJson({ error: error.message }, { status: 400, privateNoStore: true });
    }
    liked = false;
  } else {
    const { error } = await client.from("reflection_likes").insert({
      reflection_id: reflectionId,
      user_id: user.id,
    });
    if (error) {
      return apiJson({ error: error.message }, { status: 400, privateNoStore: true });
    }
    liked = true;
  }

  const { count } = await client
    .from("reflection_likes")
    .select("*", { count: "exact", head: true })
    .eq("reflection_id", reflectionId);

  return apiJson(
    { liked, likeCount: count ?? 0 },
    { status: 200, privateNoStore: true }
  );
}

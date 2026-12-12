import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { apiJson, apiOptions } from "@/lib/api";
import {
  isValidHandle,
  MUSICIAN_ROLES,
  normalizeHandle,
} from "@/lib/musician-profile";

export const dynamic = "force-dynamic";

const VALID_ROLES = new Set<string>(MUSICIAN_ROLES.map((r) => r.id));

function getAuthedClient(authHeader: string | null) {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  if (!supabaseUrl || !supabaseKey) return null;
  return createClient<Database>(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });
}

export async function OPTIONS() {
  return apiOptions();
}

export async function GET(req: NextRequest) {
  const client = getAuthedClient(req.headers.get("Authorization"));
  if (!client) {
    return apiJson(
      { error: "Authorization Bearer token required." },
      { status: 401, privateNoStore: true }
    );
  }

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

  const { data, error } = await client
    .from("user_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return apiJson(
      { error: error.message },
      { status: 400, privateNoStore: true }
    );
  }

  return apiJson(
    {
      profile: data ?? null,
      email: user.email ?? null,
    },
    { status: 200, privateNoStore: true }
  );
}

export async function PUT(req: NextRequest) {
  const client = getAuthedClient(req.headers.get("Authorization"));
  if (!client) {
    return apiJson(
      { error: "Authorization Bearer token required." },
      { status: 401, privateNoStore: true }
    );
  }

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

  const body = (await req.json().catch(() => ({}))) as {
    display_name?: string | null;
    handle?: string | null;
    role?: string;
    primary_instruments?: string[];
    favorite_eras?: string[];
    bio?: string | null;
    location?: string | null;
    is_public?: boolean;
    onboarding_completed?: boolean;
  };

  let cleanHandle: string | null | undefined = undefined;
  if (body.handle !== undefined) {
    const raw = (body.handle ?? "").trim();
    if (!raw) {
      cleanHandle = null;
    } else {
      const normalized = normalizeHandle(raw);
      if (!isValidHandle(normalized)) {
        return apiJson(
          {
            error:
              "Handle must be 3–30 characters (lowercase letters, numbers, hyphens, underscores).",
          },
          { status: 400, privateNoStore: true }
        );
      }
      cleanHandle = normalized;
    }
  }

  const role =
    body.role && VALID_ROLES.has(body.role) ? body.role : "performer";

  const payload: Database["public"]["Tables"]["user_profiles"]["Insert"] = {
    user_id: user.id,
    display_name:
      body.display_name !== undefined
        ? body.display_name?.trim().slice(0, 80) || null
        : undefined,
    handle: cleanHandle,
    role,
    primary_instruments: Array.isArray(body.primary_instruments)
      ? body.primary_instruments
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 10)
      : [],
    favorite_eras: Array.isArray(body.favorite_eras)
      ? body.favorite_eras
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 10)
      : [],
    bio:
      body.bio !== undefined
        ? body.bio?.trim().slice(0, 500) || null
        : undefined,
    location:
      body.location !== undefined
        ? body.location?.trim().slice(0, 80) || null
        : undefined,
    is_public: typeof body.is_public === "boolean" ? body.is_public : true,
    onboarding_completed:
      typeof body.onboarding_completed === "boolean"
        ? body.onboarding_completed
        : true,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await client
    .from("user_profiles")
    .upsert(payload, { onConflict: "user_id" })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      return apiJson(
        { error: "That @handle is already taken. Please try another." },
        { status: 409, privateNoStore: true }
      );
    }
    return apiJson(
      { error: error.message },
      { status: 400, privateNoStore: true }
    );
  }

  return apiJson({ profile: data }, { status: 200, privateNoStore: true });
}

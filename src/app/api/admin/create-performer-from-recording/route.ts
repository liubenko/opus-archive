import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { apiJson, apiOptions } from "@/lib/api";
import { lookupPerformerCandidates } from "@/lib/catalog-lookup";

export const dynamic = "force-dynamic";

function slugifyName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
}

export async function OPTIONS() {
  return apiOptions();
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return apiJson(
      { error: "Admin Bearer token required." },
      { status: 401, privateNoStore: true }
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  const client = createClient<Database>(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: authErr,
  } = await client.auth.getUser();
  if (authErr || !user || user.app_metadata?.role !== "admin") {
    return apiJson(
      { error: "Admin privileges required." },
      { status: 403, privateNoStore: true }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    billingRole?: "soloist" | "conductor" | "orchestra" | "ensemble";
    recordingId?: number;
  };

  const name = body.name?.trim() ?? "";
  if (!name) {
    return apiJson(
      { error: "Artist name is required." },
      { status: 400, privateNoStore: true }
    );
  }

  const billingRole = body.billingRole ?? "soloist";

  // 1. Check if artist already exists in public.performers
  const { data: existing } = await client
    .from("performers")
    .select("id, slug, name, performer_type, instrument_or_role, avatar_url")
    .ilike("name", name)
    .maybeSingle();

  let performer = existing ?? null;
  let created = false;

  if (!performer) {
    // 2. Enrich via open-library lookup (Wikimedia portrait, Wikipedia bio, nationality, instrument, website)
    const candidates = await lookupPerformerCandidates(name).catch(() => []);
    const top = candidates[0] ?? null;

    const finalName = top?.name?.trim() || name;
    const baseSlug = slugifyName(finalName) || `artist-${Date.now()}`;

    // Check slug collision
    const { data: slugCheck } = await client
      .from("performers")
      .select("id, slug, name, performer_type, instrument_or_role, avatar_url")
      .eq("slug", baseSlug)
      .maybeSingle();

    if (slugCheck) {
      performer = slugCheck;
    } else {
      const inferredType =
        billingRole === "orchestra"
          ? "orchestra"
          : billingRole === "ensemble"
            ? "ensemble"
            : billingRole === "conductor"
              ? "conductor"
              : top?.performer_type || "soloist";

      const inferredRole =
        billingRole === "conductor"
          ? "Conductor"
          : billingRole === "orchestra"
            ? "Symphony Orchestra"
            : top?.instrument_or_role || "Soloist";

      const { data: inserted, error: insErr } = await client
        .from("performers")
        .insert({
          slug: baseSlug,
          name: finalName,
          performer_type: inferredType,
          instrument_or_role: inferredRole,
          nationality: top?.nationality || null,
          website_url: top?.website_url || null,
          calendar_url: top?.calendar_url || null,
          avatar_url: top?.avatar_url || null,
          short_bio: top?.short_bio || null,
        })
        .select("id, slug, name, performer_type, instrument_or_role, avatar_url")
        .single();

      if (insErr) {
        return apiJson(
          { error: insErr.message },
          { status: 400, privateNoStore: true }
        );
      }
      performer = inserted;
      created = true;
    }
  }

  // 3. Optionally link immediately to work_recording_performers
  if (performer && body.recordingId) {
    await client.from("work_recording_performers").upsert(
      {
        recording_id: body.recordingId,
        performer_id: performer.id,
        billing_role: billingRole,
        display_order:
          billingRole === "soloist" ? 1 : billingRole === "conductor" ? 2 : 3,
      },
      { onConflict: "recording_id,performer_id,billing_role" }
    );
  }

  return apiJson(
    { performer, created },
    { status: 200, privateNoStore: true }
  );
}

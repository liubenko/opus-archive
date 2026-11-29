import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { lookupComposerCandidates } from "@/lib/catalog-lookup";

export const dynamic = "force-dynamic";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

export async function POST(request: Request) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return NextResponse.json(
      { error: "Missing Bearer token." },
      { status: 401 }
    );
  }

  const client = createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: authErr,
  } = await client.auth.getUser();

  if (authErr || !user || user.app_metadata?.role !== "admin") {
    return NextResponse.json(
      { error: "Admin privileges required." },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    composerId?: number;
  };
  if (!body.composerId) {
    return NextResponse.json(
      { error: "composerId is required." },
      { status: 400 }
    );
  }

  const { data: comp, error: compErr } = await client
    .from("composers")
    .select("*")
    .eq("id", body.composerId)
    .maybeSingle();

  if (compErr || !comp) {
    return NextResponse.json({ error: "Composer not found." }, { status: 404 });
  }

  const candidates = await lookupComposerCandidates(comp.name);
  const top = candidates[0] ?? null;
  if (!top) {
    return NextResponse.json({
      updatedFields: [],
      sources: [],
    });
  }

  const patch: Database["public"]["Tables"]["composers"]["Update"] = {};
  const updatedFields: string[] = [];

  // Check if existing avatar_url is missing OR broken (e.g. stale Special:FilePath / 404 image)
  let needsAvatar = !comp.avatar_url;
  if (comp.avatar_url && top.avatar_url && comp.avatar_url !== top.avatar_url) {
    if (/Special:FilePath|Special:Redirect/i.test(comp.avatar_url)) {
      needsAvatar = true;
    } else {
      try {
        const head = await fetch(comp.avatar_url, { method: "HEAD" });
        if (!head.ok) needsAvatar = true;
      } catch {
        needsAvatar = true;
      }
    }
  }

  if (needsAvatar && top.avatar_url) {
    patch.avatar_url = top.avatar_url;
    updatedFields.push("Portrait");
  }
  if (!comp.imslp_url && top.imslp_url) {
    patch.imslp_url = top.imslp_url;
    updatedFields.push("IMSLP Link");
  }
  if (!comp.birth_year && top.birth_year) {
    patch.birth_year = top.birth_year;
    updatedFields.push("Birth Year");
  }
  if (!comp.death_year && top.death_year) {
    patch.death_year = top.death_year;
    updatedFields.push("Death Year");
  }
  if (
    (!comp.nationality || comp.nationality === "International") &&
    top.nationality &&
    top.nationality !== "International"
  ) {
    patch.nationality = top.nationality;
    updatedFields.push("Nationality");
  }
  if (!comp.birth_place && top.birth_place) {
    patch.birth_place = top.birth_place;
    updatedFields.push("Birth Place");
  }
  if ((!comp.short_bio || comp.short_bio.trim().length < 40) && top.short_bio) {
    patch.short_bio = top.short_bio;
    updatedFields.push("Biography");
  }
  if ((!comp.full_name || comp.full_name === comp.name) && top.full_name && top.full_name !== comp.name) {
    patch.full_name = top.full_name;
    updatedFields.push("Full Name");
  }

  if (Object.keys(patch).length > 0) {
    const { error: upErr } = await client
      .from("composers")
      .update(patch)
      .eq("id", comp.id);

    if (upErr) {
      return NextResponse.json({ error: upErr.message }, { status: 400 });
    }
  }

  return NextResponse.json({
    updatedFields,
    sources: top.sources ?? [],
  });
}

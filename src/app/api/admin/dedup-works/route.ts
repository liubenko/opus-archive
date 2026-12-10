import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { findDuplicateGroups, type DedupWorkRow } from "@/lib/work-dedup";

export const dynamic = "force-dynamic";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

async function getAdminClient(request: Request) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return { error: NextResponse.json({ error: "Missing Bearer token." }, { status: 401 }) };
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
    return { error: NextResponse.json({ error: "Admin privileges required." }, { status: 403 }) };
  }
  return { client };
}

/**
 * GET /api/admin/dedup-works
 * Scans all works in the catalog and returns Tier 1 (high-confidence) and Tier 2 (borderline) duplicate groups.
 */
export async function GET(request: Request) {
  const { client, error } = await getAdminClient(request);
  if (error || !client) return error!;

  const { data: compRows } = await client
    .from("composers")
    .select("id, name, slug");
  const compById = new Map<number, { name: string; slug: string }>(
    (compRows ?? []).map((c) => [c.id, { name: c.name, slug: c.slug }])
  );

  // Page through all works in chunks of 1000 (Supabase PostgREST max per page)
  const allWorks: DedupWorkRow[] = [];
  const PAGE = 1000;
  for (let offset = 0; offset < 30000; offset += PAGE) {
    const { data, error: fetchErr } = await client
      .from("works")
      .select(
        "id, composer_id, slug, title, nickname, catalog_display, catalog_system, catalog_number, genre, form, key_signature, year_composed, instrumentation, duration_minutes, is_popular, is_arrangement, arranger_name, imslp_url, musicbrainz_id, description, featured_instruments"
      )
      .order("id", { ascending: true })
      .range(offset, offset + PAGE - 1);

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }
    const batch = (data ?? []) as unknown as DedupWorkRow[];
    for (const row of batch) {
      const c = compById.get(row.composer_id);
      row.composer_name = c?.name ?? "Unknown";
      row.composer_slug = c?.slug ?? "";
      allWorks.push(row);
    }
    if (batch.length < PAGE) break;
  }

  const { highConfidence, borderline } = findDuplicateGroups(allWorks);

  return NextResponse.json({
    scannedWorks: allWorks.length,
    highConfidenceCount: highConfidence.length,
    borderlineCount: borderline.length,
    highConfidence: highConfidence.slice(0, 150),
    borderline: borderline.slice(0, 150),
  });
}

/**
 * POST /api/admin/dedup-works
 * Merges one or more duplicate groups atomically via `public.merge_works`.
 * Body: { merges: Array<{ winnerId: number; loserIds: number[]; preferredTitle?: string }> }
 */
export async function POST(request: Request) {
  const { client, error } = await getAdminClient(request);
  if (error || !client) return error!;

  const body = (await request.json().catch(() => ({}))) as {
    merges?: Array<{
      winnerId: number;
      loserIds: number[];
      preferredTitle?: string;
    }>;
  };

  const merges = Array.isArray(body.merges) ? body.merges : [];
  if (merges.length === 0) {
    return NextResponse.json({ error: "No merge instructions provided." }, { status: 400 });
  }

  let mergedPairs = 0;
  const errors: Array<{ winnerId: number; loserId: number; error: string }> = [];

  for (const m of merges) {
    for (const loserId of m.loserIds) {
      const { error: rpcErr } = await client.rpc("merge_works", {
        p_winner_id: m.winnerId,
        p_loser_id: loserId,
        p_preferred_title: m.preferredTitle ?? undefined,
      });
      if (rpcErr) {
        errors.push({ winnerId: m.winnerId, loserId, error: rpcErr.message });
      } else {
        mergedPairs++;
      }
    }
  }

  return NextResponse.json({
    mergedPairs,
    errors,
  });
}

import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  isComposerBioOrOverview,
  isTruncatedDescription,
  trimToCompleteSentence,
} from "@/lib/program-note-validator";

export const dynamic = "force-dynamic";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

async function getAdminClient(request: Request) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return {
      error: NextResponse.json({ error: "Missing Bearer token." }, { status: 401 }),
    };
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
    return {
      error: NextResponse.json(
        { error: "Admin privileges required." },
        { status: 403 }
      ),
    };
  }
  return { client };
}

interface NoteRow {
  id: number;
  slug: string | null;
  composer_id: number;
  title: string;
  catalog_display: string | null;
  description: string;
}

export async function GET(request: Request) {
  const { client, error } = await getAdminClient(request);
  if (error || !client) return error!;

  const { data: compRows } = await client
    .from("composers")
    .select("id, name, slug");
  const compById = new Map<number, { name: string; slug: string }>(
    (compRows ?? []).map((c) => [c.id, { name: c.name, slug: c.slug }])
  );

  // Page through all works that have a non-empty description
  const rows: NoteRow[] = [];
  const PAGE = 1000;
  for (let offset = 0; offset < 10000; offset += PAGE) {
    const { data, error: fetchErr } = await client
      .from("works")
      .select("id, slug, composer_id, title, catalog_display, description")
      .not("description", "is", null)
      .neq("description", "")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE - 1);

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }
    const batch = (data ?? []) as NoteRow[];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }

  // 1. Group identical descriptions per composer
  const byComposerDesc = new Map<string, NoteRow[]>();
  const bioLeaks: Array<NoteRow & { composer_name: string }> = [];
  const truncated: Array<NoteRow & { composer_name: string; suggestedTrim: string }> = [];

  for (const r of rows) {
    const desc = r.description.trim();
    if (!desc) continue;
    const comp = compById.get(r.composer_id);
    const compName = comp?.name ?? "Unknown";

    if (desc.length >= 30) {
      const k = `${r.composer_id}::${desc}`;
      const list = byComposerDesc.get(k);
      if (list) list.push(r);
      else byComposerDesc.set(k, [r]);
    }

    if (isComposerBioOrOverview(desc, null, compName)) {
      bioLeaks.push({ ...r, composer_name: compName });
    }

    if (isTruncatedDescription(desc)) {
      truncated.push({
        ...r,
        composer_name: compName,
        suggestedTrim: trimToCompleteSentence(desc, 580),
      });
    }
  }

  const duplicateGroups = Array.from(byComposerDesc.entries())
    .filter(([, list]) => list.length > 1)
    .map(([key, list]) => {
      const comp = compById.get(list[0].composer_id);
      return {
        key,
        composerId: list[0].composer_id,
        composerName: comp?.name ?? "Unknown",
        description: list[0].description,
        works: list.map((w) => ({
          id: w.id,
          slug: w.slug,
          title: w.title,
          catalog_display: w.catalog_display,
        })),
      };
    })
    .sort((a, b) => b.works.length - a.works.length);

  return NextResponse.json({
    totalWithNotes: rows.length,
    duplicateGroups,
    bioLeaks,
    truncated,
  });
}

export async function POST(request: Request) {
  const { client, error } = await getAdminClient(request);
  if (error || !client) return error!;

  const body = (await request.json().catch(() => ({}))) as {
    action?: "clear" | "trim";
    workIds?: number[];
  };

  const workIds = Array.isArray(body.workIds)
    ? body.workIds.filter((n) => Number.isFinite(n))
    : [];
  if (workIds.length === 0) {
    return NextResponse.json({ error: "workIds required." }, { status: 400 });
  }

  if (body.action === "clear") {
    const { error: updErr } = await client
      .from("works")
      .update({ description: null })
      .in("id", workIds);
    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }
    return NextResponse.json({ updated: workIds.length });
  }

  if (body.action === "trim") {
    const { data: rows } = await client
      .from("works")
      .select("id, description")
      .in("id", workIds);
    let updated = 0;
    for (const r of rows ?? []) {
      if (!r.description) continue;
      const trimmed = trimToCompleteSentence(r.description, 580);
      const { error: e } = await client
        .from("works")
        .update({ description: trimmed })
        .eq("id", r.id);
      if (!e) updated++;
    }
    return NextResponse.json({ updated });
  }

  return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
}

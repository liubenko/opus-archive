import { supabase } from "@/lib/supabase";
import { apiError, apiJson, apiOptions } from "@/lib/api";
import {
  containsCyrillic,
  translateCyrillicSearchQuery,
} from "@/lib/cyrillic-search";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return apiOptions();
}

function formatMMSS(sec: number | null | undefined): string | null {
  if (!sec || sec <= 0) return null;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawQ = searchParams.get("q")?.trim() || "";
  const q = containsCyrillic(rawQ)
    ? translateCyrillicSearchQuery(rawQ)
    : rawQ;
  const rawComposer = searchParams.get("composer")?.trim() || "";
  const composerQ = containsCyrillic(rawComposer)
    ? translateCyrillicSearchQuery(rawComposer)
    : rawComposer;
  const workIdParam = searchParams.get("work_id")?.trim();
  const workId =
    workIdParam && /^\d+$/.test(workIdParam) ? Number(workIdParam) : null;

  const rawLimit = Number(searchParams.get("limit"));
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 100)
      : 30;

  if (!q && !composerQ && !workId) {
    return apiError(
      "Provide at least one filter: 'q' (e.g. ?q=Sarabande), 'work_id' (e.g. ?work_id=21330), or 'composer' (e.g. ?composer=Bach).",
      400
    );
  }

  // Resolve optional composer or work filter into work IDs
  let scopedWorkIds: number[] | null = workId ? [workId] : null;

  if (composerQ && !workId) {
    const { data: comps } = await supabase
      .from("composers")
      .select("id")
      .or(`name.ilike.%${composerQ}%,full_name.ilike.%${composerQ}%`)
      .limit(15);
    const compIds = (comps ?? []).map((c) => c.id);
    if (compIds.length === 0) {
      return apiJson({ query: rawQ || null, count: 0, data: [] });
    }
    const { data: compWorks } = await supabase
      .from("works")
      .select("id")
      .in("composer_id", compIds)
      .limit(500);
    scopedWorkIds = (compWorks ?? []).map((w) => w.id);
    if (scopedWorkIds.length === 0) {
      return apiJson({ query: rawQ || null, count: 0, data: [] });
    }
  }

  // If q is provided and no work_id, also find works matching q (e.g. "BWV 1011" or "Bach Cello Suite 5")
  let workIdsMatchingQ: number[] = [];
  if (q && !workId) {
    const { data: catalogHits } = await supabase.rpc("search_catalog", {
      query_text: q,
      max_results: 10,
    });
    workIdsMatchingQ = (catalogHits ?? [])
      .filter((r) => r.result_type === "work")
      .map((r) => r.id);
  }

  let movQuery = supabase
    .from("work_movements")
    .select(
      "id, work_id, movement_number, label, title, tempo_marking, key_signature, time_signature, metronome_marking, attacca_next, measure_count, duration_seconds, works(id, slug, title, catalog_display, genre, key_signature, duration_minutes, composers(id, slug, name, era))"
    );

  if (scopedWorkIds) {
    movQuery = movQuery.in("work_id", scopedWorkIds);
  }

  if (q) {
    // Tokenize so queries like "bach sarabande" still match movement title "Sarabande"
    const tokens = q
      .split(/\s+/)
      .map((t) => t.replace(/[,()]/g, "").trim())
      .filter((t) => t.length >= 2);
    const orClauses: string[] = [
      `title.ilike.%${q}%`,
      `tempo_marking.ilike.%${q}%`,
    ];
    for (const tok of tokens.slice(0, 4)) {
      orClauses.push(`title.ilike.%${tok}%`, `tempo_marking.ilike.%${tok}%`);
    }
    if (workIdsMatchingQ.length > 0 && !scopedWorkIds) {
      orClauses.push(`work_id.in.(${workIdsMatchingQ.join(",")})`);
    }
    movQuery = movQuery.or(orClauses.join(","));
  }

  const { data, error } = await movQuery
    .order("work_id", { ascending: true })
    .order("movement_number", { ascending: true })
    .limit(limit);

  if (error) {
    return apiError(error.message, 500);
  }

  const rows = (data ?? []).map((m) => ({
    ...m,
    duration_formatted: formatMMSS(m.duration_seconds),
  }));

  return apiJson({
    query: rawQ || null,
    ...(q && q !== rawQ ? { resolved_query: q } : {}),
    count: rows.length,
    data: rows,
  });
}

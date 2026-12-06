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

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawQ = searchParams.get("q")?.trim() || "";
  const q = containsCyrillic(rawQ)
    ? translateCyrillicSearchQuery(rawQ)
    : rawQ;
  const era = searchParams.get("era")?.trim() || undefined;
  const genre = searchParams.get("genre")?.trim() || undefined;
  const rawLimit = Number(searchParams.get("limit"));
  const maxResults =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 100)
      : 25;

  if (!q) {
    return apiError("Query parameter 'q' is required (e.g. ?q=BWV+1007)", 400);
  }

  const { data, error } = await supabase.rpc("search_catalog", {
    query_text: q,
    era_filter: era,
    genre_filter: genre,
    max_results: maxResults,
  });

  if (error) {
    return apiError(error.message, 500);
  }

  const rows = data ?? [];
  const composers = rows.filter((r) => r.result_type === "composer");
  const works = rows.filter((r) => r.result_type === "work");

  // Also search individual movements (by title/tempo or belonging to top matched works)
  const includeMovements = searchParams.get("include_movements") !== "false";
  let movements: unknown[] = [];
  if (includeMovements) {
    const topWorkIds = works.slice(0, 5).map((w) => w.id);
    const tokens = q
      .split(/\s+/)
      .map((t) => t.replace(/[,()]/g, "").trim())
      .filter((t) => t.length >= 3);
    const orParts = [
      `title.ilike.%${q}%`,
      `tempo_marking.ilike.%${q}%`,
      ...tokens.slice(0, 3).map((t) => `title.ilike.%${t}%`),
    ];
    if (topWorkIds.length > 0) {
      orParts.push(`work_id.in.(${topWorkIds.join(",")})`);
    }
    const { data: movRows } = await supabase
      .from("work_movements")
      .select(
        "id, work_id, movement_number, label, title, tempo_marking, key_signature, duration_seconds, works(id, slug, title, catalog_display, composers(id, slug, name))"
      )
      .or(orParts.join(","))
      .order("work_id", { ascending: true })
      .order("movement_number", { ascending: true })
      .limit(Math.min(maxResults, 25));

    movements = (movRows ?? []).map((m) => ({
      ...m,
      duration_formatted:
        m.duration_seconds && m.duration_seconds > 0
          ? `${Math.floor(m.duration_seconds / 60)}:${String(
              m.duration_seconds % 60
            ).padStart(2, "0")}`
          : null,
    }));
  }

  return apiJson({
    query: rawQ,
    ...(q !== rawQ ? { resolved_query: q } : {}),
    total: rows.length + movements.length,
    results: {
      composers,
      works,
      movements,
    },
  });
}

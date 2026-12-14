import { supabase } from "@/lib/supabase";
import {
  apiError,
  apiJson,
  apiOptions,
  createUserScopedSupabase,
} from "@/lib/api";
import {
  normalizeDownloadedFilename,
  normalizePageFingerprints,
  rankScoreFileMatches,
  stripImslpFilenamePrefix,
} from "@/lib/score-backbone";
import type { ScoreFile } from "@/types/database";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return apiOptions();
}

/**
 * POST /api/v1/scores/match
 * 3-Tier PDF Matching Engine:
 *   Tier 1: Exact IMSLP ID, canonical IMSLP filename, or PDF SHA-256
 *   Tier 2: Per-page perceptual ink dHash matching (survives Preview re-saves, cropping, cover removal)
 *   Tier 3: Metadata fuzzy fallback (work + instrument + publisher/plate + page count)
 *
 * Returns ranked matches plus all available overlay layers & edition bundles for the best match.
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return apiError("Invalid JSON body", 400);
  }

  const workId =
    body.work_id !== undefined && body.work_id !== null
      ? Number(body.work_id)
      : null;
  if (workId !== null && (!Number.isInteger(workId) || workId <= 0)) {
    return apiError("Invalid work_id", 400);
  }

  const imslpFileId =
    typeof body.imslp_file_id === "string" && body.imslp_file_id.trim()
      ? body.imslp_file_id.trim().toUpperCase()
      : null;
  const imslpFilename =
    typeof body.imslp_filename === "string" && body.imslp_filename.trim()
      ? normalizeDownloadedFilename(body.imslp_filename)
      : null;
  const fileSha256 =
    typeof body.file_sha256 === "string" && body.file_sha256.trim()
      ? body.file_sha256.trim().toLowerCase()
      : null;
  const pageFingerprints = normalizePageFingerprints(body.page_fingerprints);
  const pageCount =
    typeof body.page_count === "number" && body.page_count > 0
      ? Math.floor(body.page_count)
      : null;
  const partName =
    typeof body.part_name === "string" ? body.part_name.trim() : null;
  const instrumentGroup =
    typeof body.instrument_group === "string"
      ? body.instrument_group.trim().toLowerCase()
      : null;
  const publisher =
    typeof body.publisher === "string" ? body.publisher.trim() : null;
  const plateNumber =
    typeof body.plate_number === "string" ? body.plate_number.trim() : null;

  if (
    !workId &&
    !imslpFileId &&
    !imslpFilename &&
    !fileSha256 &&
    pageFingerprints.length === 0
  ) {
    return apiError(
      "Provide at least one matching signal: work_id, imslp_file_id, imslp_filename, file_sha256, or page_fingerprints.",
      400
    );
  }

  // Optional user auth so available_layers includes user's private & ensemble layers too
  const auth = await createUserScopedSupabase(request);
  const client = auth ? auth.client : supabase;

  // Gather candidate score_files cleanly using targeted indexed queries
  const candidateMap = new Map<number, ScoreFile>();

  const queries: PromiseLike<{ data: ScoreFile[] | null }>[] = [];

  if (imslpFileId) {
    queries.push(
      client.from("score_files").select("*").ilike("imslp_file_id", imslpFileId).limit(10)
    );
  }
  if (imslpFilename) {
    const stripped = stripImslpFilenamePrefix(imslpFilename);
    queries.push(
      client.from("score_files").select("*").ilike("imslp_filename", imslpFilename).limit(10)
    );
    if (stripped !== imslpFilename.toLowerCase()) {
      queries.push(
        client.from("score_files").select("*").ilike("imslp_filename", stripped).limit(10)
      );
    }
  }
  if (fileSha256) {
    queries.push(
      client.from("score_files").select("*").eq("file_sha256", fileSha256).limit(10)
    );
  }
  if (workId) {
    queries.push(
      client.from("score_files").select("*").eq("work_id", workId).order("id").limit(120)
    );
    // Big works have more files than the limit above; always include the ones
    // that carry page fingerprints so a renamed PDF can still match by its pages
    if (pageFingerprints.length > 0) {
      queries.push(
        client
          .from("score_files")
          .select("*")
          .eq("work_id", workId)
          .neq("page_fingerprints", "[]")
          .limit(200)
      );
    }
  } else if (pageFingerprints.length > 0) {
    // Global fingerprint fallback: fetch fingerprinted score_files (bounded)
    let fpQuery = client
      .from("score_files")
      .select("*")
      .neq("page_fingerprints", "[]")
      .limit(200);
    if (instrumentGroup) fpQuery = fpQuery.eq("instrument_group", instrumentGroup);
    queries.push(fpQuery);
  }

  const results = await Promise.all(queries);
  for (const r of results) {
    for (const sf of r.data ?? []) {
      candidateMap.set(sf.id, sf);
    }
  }

  const matches = rankScoreFileMatches(Array.from(candidateMap.values()), {
    imslp_file_id: imslpFileId,
    imslp_filename: imslpFilename,
    file_sha256: fileSha256,
    page_fingerprints: pageFingerprints,
    page_count: pageCount,
    part_name: partName,
    instrument_group: instrumentGroup,
    publisher,
    plate_number: plateNumber,
  }).slice(0, 10);

  const bestMatch = matches[0] ?? null;

  // Fetch all accessible overlay layers & curated editions for the top matched score_file
  let availableLayers: unknown[] = [];
  let availableEditions: unknown[] = [];
  if (bestMatch) {
    const [layersRes, editionsRes] = await Promise.all([
      client
        .from("score_layers")
        .select("*")
        .eq("score_file_id", bestMatch.score_file.id)
        .order("upvotes", { ascending: false })
        .order("updated_at", { ascending: false })
        .limit(50),
      client
        .from("score_editions")
        .select("*, score_edition_layers(layer_id, display_order, default_visible, color_override)")
        .eq("score_file_id", bestMatch.score_file.id)
        .order("upvotes", { ascending: false })
        .limit(25),
    ]);
    availableLayers = layersRes.data ?? [];
    availableEditions = editionsRes.data ?? [];
  }

  return apiJson(
    {
      matched: bestMatch !== null,
      best_match: bestMatch,
      matches,
      available_layers: availableLayers,
      available_editions: availableEditions,
    },
    { privateNoStore: true }
  );
}

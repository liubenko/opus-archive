import { supabase } from "@/lib/supabase";
import {
  apiError,
  apiJson,
  apiOptions,
  createUserScopedSupabase,
  parsePagination,
} from "@/lib/api";
import {
  classifyInstrumentGroup,
  fetchAndParseImslpCatalog,
  normalizePageFingerprints,
} from "@/lib/score-backbone";
import { partLabel } from "@/lib/score-parts";
import type { Json } from "@/types/database";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return apiOptions();
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const workIdRaw = searchParams.get("work_id");
  const instrument = searchParams.get("instrument")?.trim().toLowerCase();
  const scoreKind = searchParams.get("score_kind")?.trim();
  const imslpFileId = searchParams.get("imslp_file_id")?.trim().toUpperCase();
  const sha256 = searchParams.get("sha256")?.trim().toLowerCase();
  const { limit, offset } = parsePagination(searchParams, {
    limit: 50,
    maxLimit: 150,
  });

  let query = supabase
    .from("score_files")
    .select("*", { count: "exact" })
    .order("is_verified", { ascending: false })
    .order("score_kind", { ascending: true })
    .order("part_name", { ascending: true })
    .range(offset, offset + limit - 1);

  if (workIdRaw) {
    const workId = Number(workIdRaw);
    if (!Number.isInteger(workId) || workId <= 0) {
      return apiError("Invalid work_id", 400);
    }
    query = query.eq("work_id", workId);
  }
  if (instrument) query = query.eq("instrument_group", instrument);
  if (scoreKind) query = query.eq("score_kind", scoreKind);
  if (imslpFileId) query = query.ilike("imslp_file_id", imslpFileId);
  if (sha256) query = query.eq("file_sha256", sha256);

  const { data: files, error, count } = await query;
  if (error) return apiError(error.message, 500);

  // Attach public layer counts per score_file so clients can show badge counts immediately
  const fileIds = (files ?? []).map((f) => f.id);
  const layerCounts: Record<number, number> = {};
  if (fileIds.length > 0) {
    const { data: layers } = await supabase
      .from("score_layers")
      .select("score_file_id")
      .in("score_file_id", fileIds)
      .eq("visibility", "public");

    for (const l of layers ?? []) {
      layerCounts[l.score_file_id] = (layerCounts[l.score_file_id] ?? 0) + 1;
    }
  }

  return apiJson(
    {
      total: count ?? 0,
      limit,
      offset,
      files: (files ?? []).map((f) => ({
        ...f,
        public_layer_count: layerCounts[f.id] ?? 0,
      })),
    },
    { cacheSeconds: 30 }
  );
}

/**
 * Registers a specific PDF score/part into `score_files`, OR indexes all parts
 * from a work's IMSLP page when `{ work_id, sync_imslp: true }` is sent.
 */
export async function POST(request: Request) {
  const auth = await createUserScopedSupabase(request);
  if (!auth) {
    return apiError(
      "Unauthorized. Provide Authorization: Bearer <supabase_access_token>.",
      401
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return apiError("Invalid JSON body", 400);
  }

  const workId = Number(body.work_id);
  if (!Number.isInteger(workId) || workId <= 0) {
    return apiError("Valid integer work_id is required", 400);
  }

  // Mode A: Auto-index multi-part IMSLP catalog for this work
  if (body.sync_imslp === true) {
    const { data: work, error: wErr } = await auth.client
      .from("works")
      .select("id, title, imslp_url")
      .eq("id", workId)
      .single();

    if (wErr || !work) return apiError("Work not found", 404);
    const targetUrl =
      (typeof body.imslp_url === "string" &&
      body.imslp_url.startsWith("https://imslp.org/wiki/")
        ? body.imslp_url.trim()
        : work.imslp_url) ?? null;

    if (!targetUrl || !targetUrl.startsWith("https://imslp.org/wiki/")) {
      return apiError("Work does not have a valid IMSLP URL to index", 400);
    }

    const { allFiles } = await fetchAndParseImslpCatalog(targetUrl);
    if (allFiles.length === 0) {
      return apiJson(
        { indexed: 0, files: [], message: "No IMSLP files found on page." },
        { privateNoStore: true }
      );
    }

    const { data: existing } = await auth.client
      .from("score_files")
      .select("id, imslp_filename, imslp_file_id")
      .eq("work_id", workId);

    const existingFilenames = new Set(
      (existing ?? [])
        .map((e) => e.imslp_filename?.toLowerCase())
        .filter((v): v is string => Boolean(v))
    );
    const existingIds = new Set(
      (existing ?? [])
        .map((e) => e.imslp_file_id?.toUpperCase())
        .filter((v): v is string => Boolean(v))
    );

    const toInsert = allFiles
      .filter((f) => {
        if (existingFilenames.has(f.fileName.toLowerCase())) return false;
        if (f.imslpFileId && existingIds.has(f.imslpFileId.toUpperCase())) return false;
        existingFilenames.add(f.fileName.toLowerCase());
        if (f.imslpFileId) existingIds.add(f.imslpFileId.toUpperCase());
        return true;
      })
      .slice(0, 80)
      .map((f) => ({
        work_id: workId,
        source: "imslp",
        imslp_file_id: f.imslpFileId,
        imslp_filename: f.fileName,
        imslp_page_url: f.imslpPageUrl,
        score_kind: f.scoreKind,
        part_name: f.partName,
        instrument_group: f.instrumentGroup,
        publisher: f.publisher,
        editor: f.editor,
        plate_number: f.plateNumber,
        edition_year: f.editionYear,
        copyright_status: f.copyright,
        created_by_user_id: auth.user.id,
      }));

    if (toInsert.length > 0) {
      const { error: insErr } = await auth.client
        .from("score_files")
        .insert(toInsert);
      if (insErr) return apiError(insErr.message, 500);
    }

    const { data: updatedList } = await auth.client
      .from("score_files")
      .select("*")
      .eq("work_id", workId)
      .order("score_kind", { ascending: true })
      .order("part_name", { ascending: true });

    return apiJson(
      {
        indexed: toInsert.length,
        total_for_work: updatedList?.length ?? 0,
        files: updatedList ?? [],
      },
      { status: toInsert.length > 0 ? 201 : 200, privateNoStore: true }
    );
  }

  // Mode B: Register a single score_file (IMSLP or user-scanned publisher edition)
  const source =
    typeof body.source === "string" &&
    ["imslp", "publisher_scan", "community_typeset", "other"].includes(body.source)
      ? body.source
      : "imslp";
  const scoreKind =
    typeof body.score_kind === "string" &&
    [
      "full_score",
      "part",
      "vocal_score",
      "piano_reduction",
      "study_score",
      "arrangement",
      "other",
    ].includes(body.score_kind)
      ? body.score_kind
      : "part";

  // A client may only have the file's name: "IMSLP717675_Symphony_No_5_Cellos" is listed as "Cello"
  const partName =
    typeof body.part_name === "string" && body.part_name.trim()
      ? partLabel({ part_name: body.part_name }).slice(0, 120)
      : "Complete Score";
  const instrumentGroup =
    typeof body.instrument_group === "string" && body.instrument_group.trim()
      ? body.instrument_group.trim().toLowerCase().slice(0, 40)
      : classifyInstrumentGroup(partName, scoreKind as "part");

  const imslpFileId =
    typeof body.imslp_file_id === "string" && body.imslp_file_id.trim()
      ? body.imslp_file_id.trim().toUpperCase().slice(0, 32)
      : null;
  const imslpFilename =
    typeof body.imslp_filename === "string" && body.imslp_filename.trim()
      ? body.imslp_filename.trim().slice(0, 220)
      : null;
  const fileSha256 =
    typeof body.file_sha256 === "string" &&
    /^[0-9a-f]{64}$/i.test(body.file_sha256.trim())
      ? body.file_sha256.trim().toLowerCase()
      : null;
  const pageCount =
    typeof body.page_count === "number" &&
    Number.isInteger(body.page_count) &&
    body.page_count > 0
      ? body.page_count
      : null;
  const pageFingerprints = normalizePageFingerprints(body.page_fingerprints);

  // If this exact IMSLP file or filename already exists for this work, enrich its missing fingerprint/sha256 instead of duplicating
  if (imslpFileId || imslpFilename) {
    let existingQuery = auth.client
      .from("score_files")
      .select("*")
      .eq("work_id", workId);

    if (imslpFileId) {
      existingQuery = existingQuery.ilike("imslp_file_id", imslpFileId);
    } else if (imslpFilename) {
      existingQuery = existingQuery.ilike("imslp_filename", imslpFilename);
    }

    const { data: existingRows } = await existingQuery.limit(1);
    const existing = existingRows?.[0];
    if (existing) {
      const updates: Record<string, unknown> = {};
      if (!existing.file_sha256 && fileSha256) updates.file_sha256 = fileSha256;
      if (!existing.page_count && pageCount) updates.page_count = pageCount;
      if (
        pageFingerprints.length > 0 &&
        normalizePageFingerprints(existing.page_fingerprints).length === 0
      ) {
        updates.page_fingerprints = pageFingerprints as unknown as Json;
      }
      if (Object.keys(updates).length > 0) {
        updates.updated_at = new Date().toISOString();
        const { data: updated } = await auth.client
          .from("score_files")
          .update(updates)
          .eq("id", existing.id)
          .select("*")
          .single();
        return apiJson(
          { file: updated ?? existing, existed: true, enriched: true },
          { privateNoStore: true }
        );
      }
      return apiJson(
        { file: existing, existed: true, enriched: false },
        { privateNoStore: true }
      );
    }
  }

  const { data: created, error: createErr } = await auth.client
    .from("score_files")
    .insert({
      work_id: workId,
      source,
      imslp_file_id: imslpFileId,
      imslp_filename: imslpFilename,
      imslp_page_url:
        typeof body.imslp_page_url === "string"
          ? body.imslp_page_url.trim().slice(0, 500)
          : imslpFilename
            ? `https://imslp.org/wiki/File:${encodeURIComponent(imslpFilename.replace(/ /g, "_"))}`
            : null,
      score_kind: scoreKind,
      part_name: partName,
      instrument_group: instrumentGroup,
      publisher:
        typeof body.publisher === "string" ? body.publisher.trim().slice(0, 140) : null,
      editor: typeof body.editor === "string" ? body.editor.trim().slice(0, 100) : null,
      plate_number:
        typeof body.plate_number === "string"
          ? body.plate_number.trim().slice(0, 60)
          : null,
      edition_year:
        typeof body.edition_year === "number" && Number.isInteger(body.edition_year)
          ? body.edition_year
          : null,
      copyright_status:
        typeof body.copyright_status === "string"
          ? body.copyright_status.trim().slice(0, 80)
          : null,
      page_count: pageCount,
      file_sha256: fileSha256,
      page_fingerprints: pageFingerprints as unknown as Json,
      created_by_user_id: auth.user.id,
    })
    .select("*")
    .single();

  if (createErr) return apiError(createErr.message, 500);
  return apiJson({ file: created, existed: false }, { status: 201, privateNoStore: true });
}

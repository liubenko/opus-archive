import { apiError, apiJson, apiOptions } from "@/lib/api";
import {
  fetchAndParseImslpCatalog,
  fetchImslpThumbnails,
  type ParsedImslpBlock,
  type ParsedImslpFile,
} from "@/lib/score-backbone";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return apiOptions();
}

export interface ImslpEdition {
  description: string;
  scoreKind: string;
  sectionHeading: string;
  publisher: string | null;
  editor: string | null;
  plateNumber: string | null;
  editionYear: number | null;
  copyright: string | null;
  imageType: string | null;
  fileName: string | null;
  imslpId: string | null;
  url: string;
  thumbUrl: string | null;
  fileSizeBytes: number | null;
  partCount: number;
  files: ParsedImslpFile[];
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  // Lazy single/multi-part first-page PNG thumbnail lookup (e.g. when hovering a part inside a 23-part set!)
  const thumbFile = searchParams.get("thumb_file")?.trim();
  if (thumbFile) {
    const names = thumbFile
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30);
    const map = await fetchImslpThumbnails(names, 420);
    const norm = (s: string) => s.replace(/^File:/i, "").replace(/_/g, " ").trim().toLowerCase();
    const thumbnails: Record<string, { thumbUrl: string | null; fileSizeBytes: number | null }> = {};
    for (const n of names) {
      const hit = map.get(norm(n));
      if (hit) thumbnails[n] = hit;
    }
    const first = names[0] ? thumbnails[names[0]] ?? null : null;
    return apiJson(
      {
        file: names[0] ?? null,
        thumbUrl: first?.thumbUrl ?? null,
        fileSizeBytes: first?.fileSizeBytes ?? null,
        thumbnails,
      },
      { cacheSeconds: 86400 }
    );
  }

  const imslpUrl = searchParams.get("url")?.trim();

  if (!imslpUrl || !imslpUrl.startsWith("https://imslp.org/wiki/")) {
    return apiError("Valid https://imslp.org/wiki/... url is required", 400);
  }

  try {
    const { pageTitle, blocks, allFiles } = await fetchAndParseImslpCatalog(imslpUrl, {
      includeThumbnails: true,
    });

    const editions: ImslpEdition[] = blocks.map((b: ParsedImslpBlock) => ({
      description: b.description,
      scoreKind: b.scoreKind,
      sectionHeading: b.sectionHeading,
      publisher: b.publisher,
      editor: b.editor,
      plateNumber: b.plateNumber,
      editionYear: b.editionYear,
      copyright: b.copyright,
      imageType: b.imageType,
      fileName: b.fileName,
      imslpId: b.imslpId,
      url: b.url,
      thumbUrl: b.thumbUrl ?? null,
      fileSizeBytes: b.fileSizeBytes ?? null,
      partCount: b.partCount,
      files: b.files,
    }));

    return apiJson(
      {
        imslp_url: imslpUrl,
        page_title: pageTitle,
        edition_count: editions.length,
        file_count: allFiles.length,
        editions,
        files: allFiles,
      },
      { cacheSeconds: 3600 }
    );
  } catch {
    return apiJson(
      {
        imslp_url: imslpUrl,
        edition_count: 0,
        file_count: 0,
        editions: [],
        files: [],
      },
      { cacheSeconds: 300 }
    );
  }
}

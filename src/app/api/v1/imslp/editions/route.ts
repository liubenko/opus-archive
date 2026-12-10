import { apiError, apiJson, apiOptions } from "@/lib/api";
import {
  fetchAndParseImslpCatalog,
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
  fileName: string | null;
  imslpId: string | null;
  url: string;
  partCount: number;
  files: ParsedImslpFile[];
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const imslpUrl = searchParams.get("url")?.trim();

  if (!imslpUrl || !imslpUrl.startsWith("https://imslp.org/wiki/")) {
    return apiError("Valid https://imslp.org/wiki/... url is required", 400);
  }

  try {
    const { pageTitle, blocks, allFiles } = await fetchAndParseImslpCatalog(imslpUrl);

    const editions: ImslpEdition[] = blocks.map((b: ParsedImslpBlock) => ({
      description: b.description,
      scoreKind: b.scoreKind,
      sectionHeading: b.sectionHeading,
      publisher: b.publisher,
      editor: b.editor,
      plateNumber: b.plateNumber,
      editionYear: b.editionYear,
      copyright: b.copyright,
      fileName: b.fileName,
      imslpId: b.imslpId,
      url: b.url,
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

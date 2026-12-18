import { findCachedPdfInLocalVault, type VaultQuery } from "./pdf-local-vault";
import { findInScoreFolder } from "./score-folder";

/** A part's PDF without asking for it: saved in this browser, or else in the reader's Scores folder */
export async function findScore(query: VaultQuery): Promise<{ file: File; from: "saved" | "folder" } | null> {
  const saved = await findCachedPdfInLocalVault(query);
  if (saved) return { file: saved, from: "saved" };
  const file = await findInScoreFolder({ imslpFileId: query.imslpFileId, imslpFilename: query.fileName });
  return file && { file, from: "folder" };
}

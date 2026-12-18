/** Names of score files: the same PDF is called slightly differently by IMSLP, by browsers and by readers */

/** Without IMSLP's number in front, the (1) of a second download, underscores and capitals */
export function normalizePdfName(name: string | null | undefined): string {
  if (!name) return "";
  return name
    .trim()
    .replace(/^IMSLP\d+[-_ ]+/i, "")
    .replace(/ ?\(\d{1,2}\)(?=\.pdf$)/i, "")
    .replace(/_/g, " ")
    .toLowerCase();
}

/** The digits of an IMSLP number, from an id or a file name */
export const imslpNumber = (text: string | null | undefined) => text?.match(/IMSLP\s*0*(\d{3,})/i)?.[1] ?? null;

/** Whether this file is the part that is wanted */
export function isWantedPdf(fileName: string, want: { imslpFileId?: string | null; imslpFilename?: string | null }): boolean {
  const wanted = imslpNumber(want.imslpFileId) ?? imslpNumber(want.imslpFilename);
  const own = imslpNumber(fileName);
  if (wanted && own) return wanted === own;
  const name = normalizePdfName(want.imslpFilename);
  return name !== "" && normalizePdfName(fileName) === name;
}

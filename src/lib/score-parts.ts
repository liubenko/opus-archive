/** "IMSLP43312-PMLP05726-Dvorak-Sym5.Violin1.pdf" → "Violin I" */
export function partNameFromFile(name: string): string | null {
  const s = name.replace(/IMSLP\d+|PMLP\d+|\.pdf$/gi, " ").toLowerCase();
  if (/violoncell|\bcell[io]|\bcello|celli|cello/.test(s)) return "Cello";
  const violin = s.match(/viol(?:ini?|ino|on|ons|ins|ine|inen)?[ ._-]*(ii|i|2|1)(?![a-z0-9])/);
  if (violin) return /^(ii|2)$/.test(violin[1]) ? "Violin II" : "Violin I";
  if (/viola|bratsche/.test(s)) return "Viola";
  if (/contrabass|kontrabass|double.?bass|basso?\b/.test(s)) return "Double Bass";
  if (/viol(in|on)/.test(s)) return "Violin";
  return null;
}

/** A part's name as a player would say it; the listed name may be a file name */
export const partLabel = (file: { part_name?: string | null; imslp_filename?: string | null }): string =>
  partNameFromFile(file.part_name ?? "") ??
  partNameFromFile(file.imslp_filename ?? "") ??
  (file.part_name?.replace(/\.pdf$/i, "").replace(/_/g, " ").trim() || "Unnamed part");

const ORDER = ["Violin I", "Violin II", "Violin", "Viola", "Cello", "Double Bass"];
/** Score order for the strings, everything else after them */
export const partRank = (label: string) => {
  const i = ORDER.indexOf(label);
  return i < 0 ? ORDER.length : i;
};

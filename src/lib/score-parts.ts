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

/** The same for a name shown large before the file is open; keeps names such as "Complete Score · Normal Scan" */
export const partTitle = (name: string | null | undefined, filename?: string | null): string | null => {
  const known = partNameFromFile(name ?? "") ?? (name && !/_|\.pdf$/i.test(name) ? null : partNameFromFile(filename ?? ""));
  if (known) return known;
  return (
    (name ?? "")
      .replace(/\.pdf$/i, "")
      .replace(/\b(IMSLP|PMLP)\d+[-_ ]*/gi, "")
      .replace(/_/g, " ")
      .replace(/ {2,}/g, " ")
      .trim() || null
  );
};

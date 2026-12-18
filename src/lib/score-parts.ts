/** A name that came from a file rather than from a list of parts: "IMSLP717675_Symphony_No_5_Cellos" */
const isFileName = (name: string) => /_|\.pdf$|\b(IMSLP|PMLP)\d/i.test(name);

/** "IMSLP43312-PMLP05726-Dvorak-Sym5.Violin1.pdf" → " dvorak sym5 violin1 ", without the title of a solo piece */
const words = (name: string) =>
  ` ${name.replace(/IMSLP\d+|PMLP\d+|\.pdf$/gi, " ").replace(/[._-]+/g, " ").toLowerCase()} `.replace(
    /\b(violoncello|cello|violin|viola|double ?bass|flute|oboe|clarinet|bassoon|horn|trumpet|trombone|harp) (concerto|konzert|sonata|sonate|suite)\b/g,
    " "
  );

// The low and high members of these families carry names of string parts: bass clarinet, alto trombone
const OTHERS: [RegExp, string][] = [
  [/piccolo/, "Piccolo"],
  [/fl(u|û|ö)te/, "Flute"],
  [/english horn|cor anglais|englischhorn/, "English Horn"],
  [/oboe|hautbois/, "Oboe"],
  [/bass ?clarinet|bassklarinette/, "Bass Clarinet"],
  [/[ck]larinet/, "Clarinet"],
  [/contrabassoon|kontrafagott/, "Contrabassoon"],
  [/bassoon|fagott/, "Bassoon"],
  [/\bhorns?\b|\bcorni?\b/, "Horn"],
  [/trumpet|trompet/, "Trumpet"],
  [/trombon|posaune/, "Trombone"],
  [/\btuba\b/, "Tuba"],
  [/timpani|pauken/, "Timpani"],
  [/\bharp\b|\bharfe\b/, "Harp"],
];

function stringPart(s: string): string | null {
  if (/violoncell|cell[io]/.test(s)) return "Cello";
  const violin = s.match(/viol(?:ini?|ino|on|ons|ins|ine|inen)?[ ]*(ii|i|2|1)(?![a-z0-9])/);
  if (violin) return /^(ii|2)$/.test(violin[1]) ? "Violin II" : "Violin I";
  if (/viola|bratsche/.test(s)) return "Viola";
  if (/contrabass|kontrabass|double ?bass|\bbass(o|es)?\b/.test(s)) return "Double Bass";
  if (/viol(in|on)/.test(s)) return "Violin";
  return null;
}

/** "IMSLP43312-PMLP05726-Dvorak-Sym5.Violin1.pdf" → "Violin I", "…_Horn_1.pdf" → "Horn 1" */
export function partNameFromFile(name: string): string | null {
  const s = words(name);
  const other = OTHERS.find(([re]) => re.test(s));
  if (!other) return stringPart(s);
  // A listed name such as "Flute 1, 2" already says it better
  if (!isFileName(name)) return null;
  const number = s.slice(s.search(other[0])).match(/^[a-zûö ]*?(\d)(?!\d)/)?.[1];
  return number ? `${other[1]} ${number}` : other[1];
}

/** What is left of a file name nobody can place */
const tidy = (name: string | null | undefined) =>
  (name ?? "")
    .replace(/\.pdf$/i, "")
    .replace(/\b(IMSLP|PMLP)\d+[-_ ]*/gi, "")
    .replace(/_/g, " ")
    .replace(/ {2,}/g, " ")
    .trim() || null;

/** A part's name as a player would say it; the listed name may be a file name */
export const partLabel = (file: { part_name?: string | null; imslp_filename?: string | null }): string => {
  const listed = file.part_name?.trim();
  const known = partNameFromFile(listed ?? "");
  if (known) return known;
  if (listed && !isFileName(listed)) return listed;
  return partNameFromFile(file.imslp_filename ?? "") ?? tidy(listed) ?? tidy(file.imslp_filename) ?? "Unnamed part";
};

const ORDER = ["Violin I", "Violin II", "Violin", "Viola", "Cello", "Double Bass"];
/** Score order for the strings, everything else after them */
export const partRank = (label: string) => {
  const i = ORDER.indexOf(label);
  return i < 0 ? ORDER.length : i;
};

/** The same for a name shown large before the file is open; keeps names such as "Complete Score · Normal Scan" */
export const partTitle = (name: string | null | undefined, filename?: string | null): string | null =>
  partNameFromFile(name ?? "") ?? (name && !isFileName(name) ? null : partNameFromFile(filename ?? "")) ?? tidy(name);

/** Era colours tuned to glow on the dark atlas (softer than the site's badge palette). */
export const ATLAS_ERA_HEX: Record<string, string> = {
  Medieval: "#b5aa98",
  Renaissance: "#86c3a0",
  Baroque: "#e6b15e",
  Classical: "#8ec3e6",
  "Early Romantic": "#ef9a86",
  Romantic: "#e0806b",
  "Late Romantic": "#bf98e6",
  Impressionist: "#79cfc0",
  "20th Century": "#9aa3f0",
  Contemporary: "#6fd0e2",
};

export function atlasEraHex(era: string) {
  return ATLAS_ERA_HEX[era] ?? "#b5aa98";
}

export interface ExploreComposer {
  id: number;
  name: string;
  /** Surname, with initials when surnames collide ("J. S. Bach"). */
  short: string;
  slug: string;
  birth: number;
  death: number | null;
  era: string;
  hex: string;
  nationality: string;
  place: string | null;
  at: [number, number];
  approx: boolean;
  avatar: string | null;
  notable: string | null;
  /** Works in the catalog. */
  works: number;
  /** Dated works per year: [year, count]. */
  output: Array<[number, number]>;
}

export interface ExploreRelation {
  s: number;
  t: number;
  type: string;
  note: string | null;
}

export interface ExploreVenue {
  id: number;
  name: string;
  slug: string;
  city: string;
  at: [number, number];
  opened: number | null;
}

export interface ExploreWork {
  id: number;
  title: string;
  slug: string;
  composerId: number;
  year: number;
  genre: string | null;
}

/** A dated stay on a composer's itinerary. Times are fractional years. */
export interface ExploreJourney {
  c: number;
  s: number;
  e: number | null;
  place: string;
  at: [number, number];
  kind: "home" | "stay" | "visit";
  note: string | null;
}

/** A post, letter excerpt or milestone pinned to a moment in a composer's life. */
export interface ExploreMoment {
  id: number;
  c: number;
  t: number;
  date: string;
  precision: "day" | "month" | "year";
  kind: "post" | "letter" | "milestone";
  body: string;
  paraphrase: boolean;
  to: string | null;
  source: string | null;
  url: string | null;
  place: string | null;
}

export interface ExploreData {
  composers: ExploreComposer[];
  relations: ExploreRelation[];
  venues: ExploreVenue[];
  works: ExploreWork[];
  journeys: ExploreJourney[];
  moments: ExploreMoment[];
  /** Catalog-wide dated works per year: [year, count]. */
  outputByYear: Array<[number, number]>;
  datedWorks: number;
  /** Works by era → national school → genre, for the Streams view. */
  flows: ExploreFlow[];
  totalWorks: number;
}

export interface ExploreFlow {
  era: string;
  nat: string;
  genre: string;
  n: number;
}

// ── Time scale ──────────────────────────────────────────────────────────────
// Piecewise-linear: the sparse centuries before 1450 are folded into the first
// 8% of the axis so the dense 1600–2000 span gets the room it deserves.
export const T_MIN = 1100;
export const T_MAX = 2030;
const KNEE = 1450;
const KNEE_F = 0.08;

export function yearToFrac(y: number): number {
  const c = Math.min(T_MAX, Math.max(T_MIN, y));
  if (c <= KNEE) return ((c - T_MIN) / (KNEE - T_MIN)) * KNEE_F;
  return KNEE_F + ((c - KNEE) / (T_MAX - KNEE)) * (1 - KNEE_F);
}

export function fracToYear(f: number): number {
  const c = Math.min(1, Math.max(0, f));
  if (c <= KNEE_F) return T_MIN + (c / KNEE_F) * (KNEE - T_MIN);
  return KNEE + ((c - KNEE_F) / (1 - KNEE_F)) * (T_MAX - KNEE);
}

export const YEAR_FLOOR = 1150;
export const YEAR_CEIL = 2026;

export function clampYear(y: number) {
  return Math.min(YEAR_CEIL, Math.max(YEAR_FLOOR, y));
}

export function isAlive(c: { birth: number; death: number | null }, y: number) {
  return c.birth <= y && (c.death ?? YEAR_CEIL) >= y;
}

export function lastName(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return name;
  const tail = parts[parts.length - 1];
  // "Johann Strauss Jr" → "Strauss Jr"
  if (/^(jr\.?|sr\.?|ii|iii)$/i.test(tail) && parts.length > 2) {
    return `${parts[parts.length - 2]} ${tail}`;
  }
  return tail;
}

/** Short labels: surname, disambiguated with given-name initials on collision. */
export function buildShortNames(list: Array<{ id: number; name: string }>) {
  const counts = new Map<string, number>();
  for (const c of list) counts.set(lastName(c.name), (counts.get(lastName(c.name)) ?? 0) + 1);
  const out = new Map<number, string>();
  for (const c of list) {
    const ln = lastName(c.name);
    if ((counts.get(ln) ?? 0) < 2) {
      out.set(c.id, ln);
      continue;
    }
    const given = c.name.trim().split(/\s+/).slice(0, -ln.split(" ").length);
    const initials = given.map((g) => `${g[0]}.`).join(" ");
    out.set(c.id, initials ? `${initials} ${ln}` : c.name);
  }
  return out;
}

export const RELATION_META: Record<
  string,
  { label: string; reverse: string; hex: string; dash?: string }
> = {
  teacher_of: { label: "Taught", reverse: "Studied with", hex: "#d4af6a" },
  influenced: { label: "Influenced", reverse: "Influenced by", hex: "#e2c28a", dash: "5 4" },
  admired: { label: "Admired", reverse: "Admired by", hex: "#e8a87c", dash: "1.5 4" },
  rival_of: { label: "Rival of", reverse: "Rival of", hex: "#d9644a" },
  contemporary_of: { label: "Contemporary of", reverse: "Contemporary of", hex: "#8a8175", dash: "2 3" },
};

export function relationMeta(type: string) {
  return RELATION_META[type] ?? { label: type, reverse: type, hex: "#8a8175" };
}

/** "1787-10-29" → 1787.82 (fractional year, mid-day). */
export function dateToYear(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const start = Date.UTC(y, 0, 1);
  const len = Date.UTC(y + 1, 0, 1) - start;
  return y + (Date.UTC(y, (m || 1) - 1, d || 1) - start + 43_200_000) / len;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Fractional year → "29 Oct 1787" (or "Oct 1787" / "1787"). */
export function formatYearDate(t: number, precision: "day" | "month" | "year" = "day"): string {
  const y = Math.floor(t);
  if (precision === "year") return String(y);
  const start = Date.UTC(y, 0, 1);
  const len = Date.UTC(y + 1, 0, 1) - start;
  const d = new Date(start + (t - y) * len);
  const mon = MONTHS[d.getUTCMonth()];
  return precision === "month" ? `${mon} ${y}` : `${d.getUTCDate()} ${mon} ${y}`;
}

export type AnnotationType =
  | "down_bow"
  | "up_bow"
  | "fingering"
  | "string"
  | "dynamic"
  | "breath"
  | "comment"
  | "slur";

export interface ScoreAnnotation {
  id: string;
  type: AnnotationType;
  x: number; // 0..100%
  y: number; // 0..100%
  x2?: number; // 0..100% (used for slur)
  y2?: number; // 0..100% (used for slur)
  text: string;
  measure?: number;
}

export interface ExcerptYoutubeClip {
  title: string;
  url: string;
  start_sec?: number;
  end_sec?: number;
  performer?: string;
  kind?: "reference" | "masterclass" | "analysis" | string;
  notes?: string;
}

export interface TermOccurrenceWithWork {
  id: number;
  term_id: number;
  work_id: number;
  excerpt_id: number | null;
  measure_ref: string | null;
  context_note: string | null;
  works: {
    id: number;
    slug: string | null;
    title: string;
    catalog_display: string | null;
    year_composed: number | null;
    composers: {
      name: string;
      slug: string;
    } | null;
  } | null;
  orchestral_excerpts: {
    id: number;
    slug: string;
    title: string;
    movement_label: string | null;
  } | null;
}

export const DICTIONARY_CATEGORIES = [
  "tempo",
  "dynamics",
  "articulation",
  "bowing",
  "expression",
  "form",
  "notation",
  "harmony",
] as const;

export const CATEGORY_LABELS: Record<string, string> = {
  tempo: "Tempo",
  dynamics: "Dynamics",
  articulation: "Articulation",
  bowing: "Bowing",
  expression: "Expression",
  form: "Musical Form",
  notation: "Notation",
  harmony: "Harmony",
};

export const CATEGORY_COLORS: Record<string, string> = {
  tempo:
    "bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200 border-sky-200/80 dark:border-sky-800/70",
  dynamics:
    "bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-200/80 dark:border-rose-800/70",
  articulation:
    "bg-violet-50 dark:bg-violet-950/50 text-violet-800 dark:text-violet-200 border-violet-200/80 dark:border-violet-800/70",
  bowing:
    "bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-200/80 dark:border-amber-800/70",
  expression:
    "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-200/80 dark:border-emerald-800/70",
  form:
    "bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 border-indigo-200/80 dark:border-indigo-800/70",
  notation:
    "bg-stone-100 dark:bg-stone-800/80 text-stone-700 dark:text-stone-200 border-stone-200/80 dark:border-stone-700/70",
  harmony:
    "bg-fuchsia-50 dark:bg-fuchsia-950/50 text-fuchsia-800 dark:text-fuchsia-200 border-fuchsia-200/80 dark:border-fuchsia-800/70",
};

export function getCategoryStyle(category: string): string {
  return (
    CATEGORY_COLORS[category.toLowerCase()] ??
    "bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700"
  );
}

export function extractYoutubeId(url: string): string | null {
  if (!url) return null;
  try {
    const trimmed = url.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    const u = new URL(trimmed);
    if (u.hostname.includes("youtu.be")) {
      return u.pathname.replace(/^\//, "").split("/")[0] || null;
    }
    const v = u.searchParams.get("v");
    if (v) return v;
    const match = u.pathname.match(/\/(?:embed|shorts|v)\/([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function formatTimestamp(seconds?: number | null): string {
  if (seconds == null || Number.isNaN(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function parseAnnotations(raw: unknown): ScoreAnnotation[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is ScoreAnnotation =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as ScoreAnnotation).id === "string" &&
      typeof (item as ScoreAnnotation).type === "string" &&
      typeof (item as ScoreAnnotation).x === "number" &&
      typeof (item as ScoreAnnotation).y === "number"
  );
}

export function parseYoutubeClips(raw: unknown): ExcerptYoutubeClip[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is ExcerptYoutubeClip =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as ExcerptYoutubeClip).title === "string" &&
      typeof (item as ExcerptYoutubeClip).url === "string"
  );
}

export function slugifyText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

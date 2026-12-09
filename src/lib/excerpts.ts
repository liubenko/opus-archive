export type AnnotationType =
  | "down_bow"
  | "up_bow"
  | "fingering"
  | "string"
  | "dynamic"
  | "breath"
  | "comment"
  | "slur"
  | "stamp"
  | "freehand"
  | "highlighter"
  | "crescendo"
  | "decrescendo"
  | "line"
  | "arrow"
  | "text";

export type AnnotationLayer =
  | "bowing"
  | "fingering"
  | "dynamic"
  | "cue"
  | "drawing"
  | "comment";

/**
 * Semantic position anchored to an engraved MusicXML measure's note span and staff lines.
 * Survives responsive line breaks and zoom changes with zero visual drift!
 */
export interface ScoreAnchor {
  /** 0-based index into OSMD GraphicSheet.MeasureList */
  measureIndex: number;
  /** 0..1 across the measure's note content width (noteStartX -> noteEndX) */
  relX: number;
  /** Vertical offset in staff-spaces from top staff line (0 = top line, 4 = bottom line, negative = above staff) */
  staffSpacesY: number;
  /** Optional 0-based index of the specific sounded note inside this measure (for note-bound gestures & fingering solver!) */
  noteIndex?: number;
  /** Optional MIDI pitch of the bound note (e.g. 60 = C4) */
  midi?: number;
}

export interface ScoreAnnotation {
  id: string;
  type: AnnotationType;
  /** Fallback percentage coordinates (0..100) for image/PDF scans or legacy records */
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  /** MusicXML semantic measure-relative anchors (tracks line breaks & zoom) */
  anchor?: ScoreAnchor;
  anchor2?: ScoreAnchor;
  /** Freehand/highlighter stroke points in % (fallback) */
  points?: [number, number][];
  /** Freehand/highlighter stroke points relative to anchor measure [dRelX, dStaffSpacesY] */
  relPoints?: [number, number][];
  text: string;
  measure?: number;
  color?: string;
  size?: "sm" | "md" | "lg";
  /** Optional fine-grained per-mark size multiplier (0.6..2.0) */
  fontScale?: number;
  strokeWidth?: number;
  /** Slur arch curvature in staff-spaces (negative = curves above ⌒, positive = curves below ∪) */
  curveHeight?: number;
  /** Horizontal shift of the slur peak along the span (-0.45..+0.45, 0 = centered) */
  curveShift?: number;
  /** Legacy flip boolean kept for backward compatibility */
  flip?: boolean;
  layer?: AnnotationLayer;
}

export interface MusicStampDef {
  id: string;
  symbol: string;
  label: string;
  group: "bowings" | "fingerings" | "dynamics" | "articulations";
  annotationType: AnnotationType;
  layer: AnnotationLayer;
  defaultColor: string;
  italic?: boolean;
  mono?: boolean;
}

export const INK_COLORS = [
  { id: "graphite", name: "Pencil", hex: "#1c1917" },
  { id: "crimson", name: "Red", hex: "#b91c1c" },
  { id: "cobalt", name: "Blue", hex: "#1d4ed8" },
  { id: "emerald", name: "Green", hex: "#15803d" },
  { id: "amber", name: "Gold", hex: "#b45309" },
  { id: "violet", name: "Purple", hex: "#7e22ce" },
] as const;

export const HIGHLIGHTER_COLORS = [
  { id: "yellow", name: "Yellow", hex: "#facc15" },
  { id: "rose", name: "Pink", hex: "#fb7185" },
  { id: "mint", name: "Mint", hex: "#4ade80" },
  { id: "sky", name: "Sky", hex: "#38bdf8" },
  { id: "orange", name: "Amber", hex: "#fb923c" },
] as const;

export const MUSIC_STAMPS: MusicStampDef[] = [
  // Bowings, Keyboard Pedal & Technique
  { id: "down-bow", symbol: "⊓", label: "Down-bow", group: "bowings", annotationType: "down_bow", layer: "bowing", defaultColor: "#b91c1c" },
  { id: "up-bow", symbol: "∨", label: "Up-bow", group: "bowings", annotationType: "up_bow", layer: "bowing", defaultColor: "#1d4ed8" },
  { id: "hooked-down", symbol: "⊓·⊓", label: "Hooked Down", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#b91c1c" },
  { id: "hooked-up", symbol: "∨·∨", label: "Hooked Up", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1d4ed8" },
  { id: "wb", symbol: "WB", label: "Whole Bow", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", mono: true },
  { id: "uh", symbol: "UH", label: "Upper Half", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", mono: true },
  { id: "lh", symbol: "LH", label: "Lower Half", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", mono: true },
  { id: "mid", symbol: "Mid", label: "Middle", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", mono: true },
  { id: "frog", symbol: "Frog", label: "At the Frog", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", italic: true },
  { id: "tip", symbol: "Tip", label: "At the Tip", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", italic: true },
  { id: "pizz", symbol: "pizz.", label: "Pizzicato", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", italic: true },
  { id: "arco", symbol: "arco", label: "Arco", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", italic: true },
  { id: "spicc", symbol: "spicc.", label: "Spiccato", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", italic: true },
  { id: "sultasto", symbol: "sul tasto", label: "Sul tasto", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", italic: true },
  { id: "sulpont", symbol: "sul pont.", label: "Sul ponticello", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", italic: true },
  { id: "harmonic", symbol: "○", label: "Harmonic / Open", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1d4ed8" },
  { id: "ped", symbol: "Ped.", label: "Sustain Pedal (Piano)", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", italic: true },
  { id: "ped-up", symbol: "✳", label: "Pedal Release (Piano)", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917" },
  { id: "una-corda", symbol: "una corda", label: "Una Corda (Piano)", group: "bowings", annotationType: "stamp", layer: "bowing", defaultColor: "#1c1917", italic: true },

  // Fingerings & Positions (Strings 0-4 + Thumb + Piano 1-5)
  { id: "f0", symbol: "0", label: "Open (0)", group: "fingerings", annotationType: "fingering", layer: "fingering", defaultColor: "#1d4ed8", mono: true },
  { id: "f1", symbol: "1", label: "1st Finger", group: "fingerings", annotationType: "fingering", layer: "fingering", defaultColor: "#1d4ed8", mono: true },
  { id: "f2", symbol: "2", label: "2nd Finger", group: "fingerings", annotationType: "fingering", layer: "fingering", defaultColor: "#1d4ed8", mono: true },
  { id: "f3", symbol: "3", label: "3rd Finger", group: "fingerings", annotationType: "fingering", layer: "fingering", defaultColor: "#1d4ed8", mono: true },
  { id: "f4", symbol: "4", label: "4th Finger", group: "fingerings", annotationType: "fingering", layer: "fingering", defaultColor: "#1d4ed8", mono: true },
  { id: "f5", symbol: "5", label: "5th Finger (Piano)", group: "fingerings", annotationType: "fingering", layer: "fingering", defaultColor: "#1d4ed8", mono: true },
  { id: "thumb", symbol: "ϙ", label: "Thumb Pos. (Cello)", group: "fingerings", annotationType: "fingering", layer: "fingering", defaultColor: "#1d4ed8", mono: true },
  { id: "ext", symbol: "x4", label: "Extension", group: "fingerings", annotationType: "fingering", layer: "fingering", defaultColor: "#1d4ed8", mono: true },
  { id: "halfpos", symbol: "½ pos", label: "Half Position", group: "fingerings", annotationType: "fingering", layer: "fingering", defaultColor: "#1d4ed8", mono: true },
  { id: "rh", symbol: "R.H.", label: "Right Hand", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },
  { id: "lh-hand", symbol: "L.H.", label: "Left Hand", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },
  { id: "str-I", symbol: "I", label: "String I", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },
  { id: "str-II", symbol: "II", label: "String II", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },
  { id: "str-III", symbol: "III", label: "String III", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },
  { id: "str-IV", symbol: "IV", label: "String IV", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },
  { id: "sul-A", symbol: "sul A", label: "On A String", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },
  { id: "sul-D", symbol: "sul D", label: "On D String", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },
  { id: "sul-G", symbol: "sul G", label: "On G String", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },
  { id: "sul-C", symbol: "sul C", label: "On C String", group: "fingerings", annotationType: "string", layer: "fingering", defaultColor: "#7e22ce", italic: true },

  // Dynamics & Expression
  { id: "ppp", symbol: "ppp", label: "Pianississimo", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "pp", symbol: "pp", label: "Pianissimo", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "p", symbol: "p", label: "Piano", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "mp", symbol: "mp", label: "Mezzo-piano", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "mf", symbol: "mf", label: "Mezzo-forte", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "f", symbol: "f", label: "Forte", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "ff", symbol: "ff", label: "Fortissimo", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "fp", symbol: "fp", label: "Forte-piano", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "sfz", symbol: "sfz", label: "Sforzando", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "subp", symbol: "sub. p", label: "Subito piano", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "cresc", symbol: "cresc.", label: "Crescendo", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "dim", symbol: "dim.", label: "Diminuendo", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b91c1c", italic: true },
  { id: "dolce", symbol: "dolce", label: "Dolce", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b45309", italic: true },
  { id: "espr", symbol: "espr.", label: "Espressivo", group: "dynamics", annotationType: "dynamic", layer: "dynamic", defaultColor: "#b45309", italic: true },

  // Articulations, Accidentals & Conductor Cues
  { id: "accent", symbol: ">", label: "Accent", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#b91c1c" },
  { id: "marcato", symbol: "^", label: "Marcato", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#b91c1c" },
  { id: "tenuto", symbol: "—", label: "Tenuto", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#1c1917" },
  { id: "staccato", symbol: "•", label: "Staccato", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#1c1917" },
  { id: "fermata", symbol: "𝄐", label: "Fermata", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#b91c1c" },
  { id: "breath", symbol: "ʼ", label: "Breath Mark", group: "articulations", annotationType: "breath", layer: "cue", defaultColor: "#15803d" },
  { id: "caesura", symbol: "//", label: "Caesura", group: "articulations", annotationType: "breath", layer: "cue", defaultColor: "#15803d" },
  { id: "sharp", symbol: "♯", label: "Courtesy Sharp", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#b91c1c" },
  { id: "flat", symbol: "♭", label: "Courtesy Flat", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#1d4ed8" },
  { id: "natural", symbol: "♮", label: "Courtesy Natural", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#b45309" },
  { id: "pitch-up", symbol: "↑", label: "Intonation Higher", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#b91c1c" },
  { id: "pitch-down", symbol: "↓", label: "Intonation Lower", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#1d4ed8" },
  { id: "glasses", symbol: "⊙⊙", label: "Watch Conductor", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#b45309" },
  { id: "vs", symbol: "V.S.", label: "Volti Subito", group: "articulations", annotationType: "stamp", layer: "cue", defaultColor: "#b91c1c", italic: true },
];

export function getAnnotationLayer(ann: ScoreAnnotation): AnnotationLayer {
  if (ann.layer) return ann.layer;
  if (ann.type === "down_bow" || ann.type === "up_bow" || ann.type === "slur") {
    return "bowing";
  }
  if (ann.type === "fingering" || ann.type === "string") return "fingering";
  if (
    ann.type === "dynamic" ||
    ann.type === "crescendo" ||
    ann.type === "decrescendo"
  ) {
    return "dynamic";
  }
  if (ann.type === "comment") return "comment";
  if (
    ann.type === "freehand" ||
    ann.type === "highlighter" ||
    ann.type === "line" ||
    ann.type === "arrow"
  ) {
    return "drawing";
  }
  return "cue";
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

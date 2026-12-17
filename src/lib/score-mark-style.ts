import type { OverlayMarkType } from "@/lib/score-backbone";

/**
 * Personal display style for score markings: colours and fonts.
 * A viewer preference saved per browser. Shared layers keep their stored data;
 * each musician sees them in their own style.
 */

export type MarkCategory = "bowings" | "fingerings" | "dynamics" | "slurs" | "text" | "cuts";

export const MARK_CATEGORIES: { id: MarkCategory; label: string; example: string }[] = [
  { id: "bowings", label: "Bowings", example: "⊓ ∨" },
  { id: "fingerings", label: "Fingerings", example: "1 ϙ II" },
  { id: "dynamics", label: "Dynamics", example: "mf <" },
  { id: "slurs", label: "Slurs", example: "⌒" },
  { id: "text", label: "Text & symbols", example: "pizz. ♯" },
  { id: "cuts", label: "Cuts", example: "✕" },
];

export function markCategoryOf(type: OverlayMarkType): MarkCategory | null {
  switch (type) {
    case "down_bow":
    case "up_bow":
    case "breath":
      return "bowings";
    case "fingering":
    case "thumb":
    case "string":
    case "string_span":
    case "shift":
    case "harmonic":
      return "fingerings";
    case "dynamic":
    case "crescendo":
    case "decrescendo":
      return "dynamics";
    case "slur":
      return "slurs";
    case "cut":
    case "cut_box":
      return "cuts";
    case "whiteout":
    case "pencil":
    case "comment":
      return null; // never recoloured: masking tape stays paper-white, lifted pencil keeps its ink, notes keep their pill
    default:
      return "text";
  }
}

export type MarkColorMode = "one_ink" | "pencil" | "coded" | "custom";

export const MARK_COLOR_MODES: { id: MarkColorMode; label: string; hint: string }[] = [
  { id: "one_ink", label: "One ink", hint: "New marks use the ink you pick. Shared marks keep their colours." },
  { id: "pencil", label: "Pencil", hint: "Everything in graphite." },
  { id: "coded", label: "Colour-coded", hint: "Bowings red, fingerings blue, dynamics violet, cuts amber." },
  { id: "custom", label: "My palette", hint: "Choose a colour for each kind of mark." },
];

export const PENCIL_COLOR = "#44403c";

export const CODED_PALETTE: Record<MarkCategory, string> = {
  bowings: "#b91c1c",
  fingerings: "#1d4ed8",
  dynamics: "#7c3aed",
  slurs: "#1c1917",
  text: "#1c1917",
  cuts: "#b45309",
};

export type MarkFontId = "engraved" | "playfair" | "sans";

export const MARK_FONTS: { id: MarkFontId; label: string; hint: string; family: string }[] = [
  {
    id: "engraved",
    label: "Engraved",
    hint: "Times-style serif, as in printed parts",
    family: '"Times New Roman", Times, "Nimbus Roman", Georgia, serif',
  },
  {
    id: "playfair",
    label: "Playfair",
    hint: "The archive's display serif",
    family: "var(--font-playfair), Georgia, serif",
  },
  {
    id: "sans",
    label: "Clean sans",
    hint: "Plain, very legible numbers",
    family: "var(--font-inter), system-ui, sans-serif",
  },
];

/** Dynamics are always set in a bold italic serif, as in engraved music. */
export const DYNAMIC_FONT_FAMILY = '"Times New Roman", Times, Georgia, serif';

export interface MarkStyle {
  colorMode: MarkColorMode;
  customPalette: Record<MarkCategory, string>;
  font: MarkFontId;
}

export const DEFAULT_MARK_STYLE: MarkStyle = {
  colorMode: "one_ink",
  customPalette: { ...CODED_PALETTE },
  font: "engraved",
};

/** Marker colours; drawn see-through, so the print stays readable */
export const HIGHLIGHTER_INKS = [
  { label: "Yellow", hex: "#facc15" },
  { label: "Orange", hex: "#f59e0b" },
  { label: "Pink", hex: "#ec4899" },
  { label: "Green", hex: "#22c55e" },
  { label: "Blue", hex: "#3b82f6" },
];
export const DEFAULT_HIGHLIGHTER = "#f59e0b";

/** Width of drawn lines, as a share of the page's width */
export const STROKE_WIDTHS = {
  pen: { min: 0.0014, max: 0.0098, step: 0.0007, initial: 0.0028 },
  highlighter: { min: 0.006, max: 0.036, step: 0.002, initial: 0.018 },
};

const STORAGE_KEY = "opus_score_mark_style_v1";

export function loadMarkStyle(): MarkStyle {
  if (typeof window === "undefined") return DEFAULT_MARK_STYLE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_MARK_STYLE;
    const parsed = JSON.parse(raw) as Partial<MarkStyle>;
    return {
      colorMode: MARK_COLOR_MODES.some((m) => m.id === parsed.colorMode)
        ? (parsed.colorMode as MarkColorMode)
        : DEFAULT_MARK_STYLE.colorMode,
      customPalette: { ...CODED_PALETTE, ...(parsed.customPalette ?? {}) },
      font: MARK_FONTS.some((f) => f.id === parsed.font) ? (parsed.font as MarkFontId) : DEFAULT_MARK_STYLE.font,
    };
  } catch {
    return DEFAULT_MARK_STYLE;
  }
}

export function saveMarkStyle(style: MarkStyle): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(style));
  } catch {
    /* storage full or blocked: the style still applies for this visit */
  }
}

export function markFontFamily(style: MarkStyle): string {
  return (MARK_FONTS.find((f) => f.id === style.font) ?? MARK_FONTS[0]).family;
}

/** Colour a new mark of this type gets when it is drawn. */
export function newMarkColor(type: OverlayMarkType, style: MarkStyle, inkColor: string): string {
  const cat = markCategoryOf(type);
  if (style.colorMode === "pencil") return cat ? PENCIL_COLOR : inkColor;
  if (style.colorMode === "coded" && cat) return CODED_PALETTE[cat];
  if (style.colorMode === "custom" && cat) return style.customPalette[cat];
  return inkColor;
}

/** Colour an existing mark is displayed in. "One ink" shows marks as they were drawn. */
export function displayMarkColor(type: OverlayMarkType, storedColor: string, style: MarkStyle): string {
  const cat = markCategoryOf(type);
  if (!cat || style.colorMode === "one_ink") return storedColor;
  if (style.colorMode === "pencil") return PENCIL_COLOR;
  if (style.colorMode === "coded") return CODED_PALETTE[cat];
  return style.customPalette[cat];
}

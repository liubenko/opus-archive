import type { OverlayMarkType } from "@/lib/score-backbone";

export type StampCategory = "strings" | "dynamics" | "accidentals" | "rehearsal";

export interface ScoreStampPreset {
  id: string;
  category: StampCategory;
  type: OverlayMarkType;
  symbol: string;
  label: string;
  defaultColor?: string;
  placement?: "above_bow" | "above_finger" | "below_staff" | "exact";
}

export const SCORE_STAMP_PRESETS: ScoreStampPreset[] = [
  // ---- Strings & Bow-Zone (Strings-first!) ----
  { id: "str-I", category: "strings", type: "string", symbol: "I", label: "A / E String (I)", defaultColor: "#1d4ed8", placement: "above_finger" },
  { id: "str-II", category: "strings", type: "string", symbol: "II", label: "D / A String (II)", defaultColor: "#1d4ed8", placement: "above_finger" },
  { id: "str-III", category: "strings", type: "string", symbol: "III", label: "G / D String (III)", defaultColor: "#1d4ed8", placement: "above_finger" },
  { id: "str-IV", category: "strings", type: "string", symbol: "IV", label: "C / G String (IV)", defaultColor: "#1d4ed8", placement: "above_finger" },
  { id: "sul-A", category: "strings", type: "string", symbol: "sul A", label: "sul A", defaultColor: "#1d4ed8", placement: "above_finger" },
  { id: "sul-D", category: "strings", type: "string", symbol: "sul D", label: "sul D", defaultColor: "#1d4ed8", placement: "above_finger" },
  { id: "sul-G", category: "strings", type: "string", symbol: "sul G", label: "sul G", defaultColor: "#1d4ed8", placement: "above_finger" },
  { id: "sul-C", category: "strings", type: "string", symbol: "sul C", label: "sul C", defaultColor: "#1d4ed8", placement: "above_finger" },
  { id: "harmonic", category: "strings", type: "harmonic", symbol: "○", label: "Natural Harmonic", defaultColor: "#1d4ed8", placement: "above_finger" },
  { id: "bow-lift", category: "strings", type: "breath", symbol: "//", label: "Bow Lift / Caesura", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "breath", category: "strings", type: "breath", symbol: ",", label: "Breath / Retake", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "bow-frog", category: "strings", type: "text", symbol: "Frog", label: "At the Frog", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "bow-mid", category: "strings", type: "text", symbol: "Mid", label: "Middle of Bow", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "bow-tip", category: "strings", type: "text", symbol: "Tip", label: "At the Tip", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "bow-wb", category: "strings", type: "text", symbol: "WB", label: "Whole Bow", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "bow-uh", category: "strings", type: "text", symbol: "UH", label: "Upper Half", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "bow-lh", category: "strings", type: "text", symbol: "LH", label: "Lower Half", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "pizz", category: "strings", type: "pizz", symbol: "pizz.", label: "Pizzicato", defaultColor: "#1c1917", placement: "above_bow" },
  { id: "arco", category: "strings", type: "arco", symbol: "arco", label: "Arco", defaultColor: "#1c1917", placement: "above_bow" },
  { id: "con-sord", category: "strings", type: "text", symbol: "con sord.", label: "Mute On", defaultColor: "#9a7432", placement: "above_bow" },
  { id: "senza-sord", category: "strings", type: "text", symbol: "senza sord.", label: "Mute Off", defaultColor: "#9a7432", placement: "above_bow" },
  { id: "sul-pont", category: "strings", type: "text", symbol: "sul pont.", label: "Sul Ponticello", defaultColor: "#1c1917", placement: "above_bow" },
  { id: "sul-tasto", category: "strings", type: "text", symbol: "sul tasto", label: "Sul Tasto", defaultColor: "#1c1917", placement: "above_bow" },
  { id: "div", category: "strings", type: "text", symbol: "div.", label: "Divisi", defaultColor: "#9a7432", placement: "above_bow" },
  { id: "unis", category: "strings", type: "text", symbol: "unis.", label: "Unisono", defaultColor: "#9a7432", placement: "above_bow" },
  { id: "sim", category: "strings", type: "text", symbol: "sim.", label: "Simile", defaultColor: "#1c1917", placement: "above_bow" },

  // ---- Dynamics ----
  { id: "dyn-ppp", category: "dynamics", type: "dynamic", symbol: "ppp", label: "Pianississimo", defaultColor: "#1c1917", placement: "below_staff" },
  { id: "dyn-pp", category: "dynamics", type: "dynamic", symbol: "pp", label: "Pianissimo", defaultColor: "#1c1917", placement: "below_staff" },
  { id: "dyn-p", category: "dynamics", type: "dynamic", symbol: "p", label: "Piano", defaultColor: "#1c1917", placement: "below_staff" },
  { id: "dyn-mp", category: "dynamics", type: "dynamic", symbol: "mp", label: "Mezzo-piano", defaultColor: "#1c1917", placement: "below_staff" },
  { id: "dyn-mf", category: "dynamics", type: "dynamic", symbol: "mf", label: "Mezzo-forte", defaultColor: "#1c1917", placement: "below_staff" },
  { id: "dyn-f", category: "dynamics", type: "dynamic", symbol: "f", label: "Forte", defaultColor: "#b91c1c", placement: "below_staff" },
  { id: "dyn-ff", category: "dynamics", type: "dynamic", symbol: "ff", label: "Fortissimo", defaultColor: "#b91c1c", placement: "below_staff" },
  { id: "dyn-fff", category: "dynamics", type: "dynamic", symbol: "fff", label: "Fortississimo", defaultColor: "#b91c1c", placement: "below_staff" },
  { id: "dyn-sfz", category: "dynamics", type: "dynamic", symbol: "sfz", label: "Sforzando", defaultColor: "#b91c1c", placement: "below_staff" },
  { id: "dyn-fp", category: "dynamics", type: "dynamic", symbol: "fp", label: "Forte-piano", defaultColor: "#b91c1c", placement: "below_staff" },
  { id: "dyn-subp", category: "dynamics", type: "dynamic", symbol: "sub. p", label: "Subito Piano", defaultColor: "#1d4ed8", placement: "below_staff" },
  { id: "dyn-cresc", category: "dynamics", type: "dynamic", symbol: "cresc.", label: "Crescendo", defaultColor: "#1c1917", placement: "below_staff" },
  { id: "dyn-dim", category: "dynamics", type: "dynamic", symbol: "dim.", label: "Diminuendo", defaultColor: "#1c1917", placement: "below_staff" },
  { id: "dyn-espr", category: "dynamics", type: "dynamic", symbol: "espr.", label: "Espressivo", defaultColor: "#1c1917", placement: "below_staff" },

  // ---- Cautionary Accidentals ----
  { id: "acc-sharp", category: "accidentals", type: "accidental", symbol: "♯", label: "Sharp Reminder", defaultColor: "#b91c1c", placement: "exact" },
  { id: "acc-flat", category: "accidentals", type: "accidental", symbol: "♭", label: "Flat Reminder", defaultColor: "#b91c1c", placement: "exact" },
  { id: "acc-nat", category: "accidentals", type: "accidental", symbol: "♮", label: "Natural Reminder", defaultColor: "#b91c1c", placement: "exact" },
  { id: "acc-c-sharp", category: "accidentals", type: "accidental", symbol: "(♯)", label: "Courtesy Sharp", defaultColor: "#1d4ed8", placement: "exact" },
  { id: "acc-c-flat", category: "accidentals", type: "accidental", symbol: "(♭)", label: "Courtesy Flat", defaultColor: "#1d4ed8", placement: "exact" },
  { id: "acc-c-nat", category: "accidentals", type: "accidental", symbol: "(♮)", label: "Courtesy Natural", defaultColor: "#1d4ed8", placement: "exact" },

  // ---- Rehearsal, Cues & Cuts ----
  { id: "reh-watch", category: "rehearsal", type: "eyeglasses", symbol: "Watch", label: "Watch Conductor (Eyeglasses)", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "reh-fermata", category: "rehearsal", type: "fermata", symbol: "𝄐", label: "Fermata", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "reh-vide", category: "rehearsal", type: "cut", symbol: "VI–DE", label: "Cut Marker (VI–DE)", defaultColor: "#b91c1c", placement: "above_bow" },
  { id: "reh-vs", category: "rehearsal", type: "rehearsal", symbol: "V.S.", label: "Quick Page Turn (V.S.)", defaultColor: "#b91c1c", placement: "exact" },
  { id: "reh-tacet", category: "rehearsal", type: "text", symbol: "TACET", label: "Tacet", defaultColor: "#9a7432", placement: "above_bow" },
  { id: "reh-boxA", category: "rehearsal", type: "rehearsal", symbol: "A", label: "Rehearsal Box", defaultColor: "#1c1917", placement: "exact" },
];

export const STRING_SPAN_LABELS = [
  "sul G",
  "sul D",
  "sul A",
  "sul C",
  "IV",
  "III",
  "II",
  "I",
  "con sord.",
  "sul pont.",
  "8va",
];

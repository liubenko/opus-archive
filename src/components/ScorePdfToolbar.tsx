"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GesturePractice, GestureDirections } from "@/components/ScoreGestureGuide";
import type { PdfGestureProfile } from "@/lib/pdf-gesture";
import {
  ArrowLeftRight,
  BrushCleaning,
  Camera,
  ChevronDown,
  Copy,
  Download,
  Magnet,
  Eraser,
  Glasses,
  Highlighter,
  History,
  Keyboard,
  Layers as LayersIcon,
  Loader2,
  MousePointer2,
  PenTool,
  Pipette,
  Plus,
  Redo2,
  Rows3,
  SlidersHorizontal,
  ScanSearch,
  Square,
  Trash2,
  Undo2,
  Wand2,
} from "lucide-react";
import {
  CAPSULE,
  FLOAT,
  VButton,
  VFloatBar,
  VFOCUS,
  VIcon,
  VKey,
  VMenu,
  VMenuRow,
  VRule,
  VSegmented,
  VSep,
  VSlider,
  VSwitch,
  WELL,
} from "@/components/ScoreViewerUi";
import { SignIcon, SIGNS } from "@/components/ScorePdfPencil";
import type { BowSign } from "@/lib/pencil-signs";
import {
  DYNAMIC_FONT_FAMILY,
  HIGHLIGHTER_INKS,
  STROKE_WIDTHS,
  MARK_CATEGORIES,
  MARK_COLOR_MODES,
  MARK_FONTS,
  markFontFamily,
  newMarkColor,
  type MarkStyle,
} from "@/lib/score-mark-style";
import {
  CELLO_STYLE_PRESETS,
  type CelloStylePresetId,
} from "@/lib/cello-fingering";
import {
  SCORE_STAMP_PRESETS,
  STRING_SPAN_LABELS,
  type ScoreStampPreset,
  type StampCategory,
} from "@/lib/score-stamps";

export type PdfToolMode =
  | "gesture"
  | "sweep_bow"
  | "slur"
  | "crescendo"
  | "decrescendo"
  | "string_span"
  | "shift"
  | "cut_box"
  | "stamp"
  | "whiteout"
  | "pen"
  | "highlighter"
  | "select"
  | "eraser"
  | "suggest_range";

export type PdfSweepMode = "flip" | "paint_down" | "paint_up";

const INK_PALETTE = [
  { label: "Crimson", hex: "#b91c1c" },
  { label: "Pencil", hex: "#1c1917" },
  { label: "Cobalt", hex: "#1d4ed8" },
  { label: "Gold", hex: "#9a7432" },
  { label: "Emerald", hex: "#15803d" },
];

interface OwnedLayerOption {
  id: number;
  title: string;
  /** Its marks came from photos */
  photo?: boolean;
}

interface ScorePdfToolbarProps {
  /** Where the layer, undo, save and done controls go (the capsule at the top) */
  capsuleSlot: HTMLElement | null;
  /** Where the options of the tool in hand go (over the foot of the page) */
  optionsSlot: HTMLElement | null;
  guideSlot: HTMLElement | null;
  scratchHasMarks: boolean;
  onExport: () => void;
  exporting: boolean;
  onDone: () => void;
  /** The clean-up finder is open: it brings its own bar */
  cleaningUp: boolean;
  layersOpen: boolean;
  onToggleLayers: () => void;
  /** The other parts are under the page, and can be written on too */
  comparing: boolean;
  onToggleCompare?: () => void;
  /** A menu of the palette opened or closed */
  onFlyout?: (open: boolean) => void;
  tool: PdfToolMode;
  onSelectTool: (t: PdfToolMode) => void;
  gestureProfile: PdfGestureProfile;
  onChangeGestureProfile: (p: PdfGestureProfile) => void;
  sweepMode: PdfSweepMode;
  onChangeSweepMode: (m: PdfSweepMode) => void;
  activeStamp: ScoreStampPreset;
  onSelectStamp: (preset: ScoreStampPreset) => void;
  stringSpanLabel: string;
  onChangeStringSpanLabel: (label: string) => void;
  snapFriendly: boolean;
  snapToNote: boolean;
  onToggleSnap: () => void;
  detectedNoteCount: number | null;
  inkColor: string;
  onChangeInkColor: (hex: string) => void;
  markerColor: string;
  onChangeMarkerColor: (hex: string) => void;
  /** Stroke widths as a share of the page's width */
  penWidth: number;
  onChangePenWidth: (w: number) => void;
  markerWidth: number;
  onChangeMarkerWidth: (w: number) => void;
  /** How wide the page is on screen, in px */
  pageWidth: number;
  markStyle: MarkStyle;
  onChangeMarkStyle: (style: MarkStyle) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  activeEditLayerId: number | "scratch";
  ownedLayers: OwnedLayerOption[];
  /** The part being written on, when more than one is in view */
  partName: string | null;
  /** The scratch layer belongs to the open page */
  allowScratch: boolean;
  onChangeActiveEditLayer: (val: number | "scratch") => void;
  /** The menu with the layers to write on */
  layerMenuOpen: boolean;
  onToggleLayerMenu: () => void;
  /** Left out where the open part isn't the one being written on */
  onNewLayer?: () => void;
  onPhoto?: () => void;
  signedOut: boolean;
  canSavePage: boolean;
  savingPage: boolean;
  /** Unsaved pages on the layer; more than one are saved together */
  unsavedPages: number;
  onSavePage: () => void;
  selectedCount: number;
  selectedHasBowings: boolean;
  /** Opens the finder for printed slurs, fingerings and bowings */
  onCleanUp: () => void;
  onFlipSelectedBowings: () => void;
  /** Set when the selection has pencil from a photo, as handwriting or as printed signs */
  selectedPencil: SelectedPencil | null;
  /** Shows it as this sign, as the one it was recognised as, or as pencil */
  onSelectedAs: (sign: BowSign | "recognised" | null) => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  // Pitch audio preview & Cello algorithmic fingering suggestions (Admin Beta)
  noteRecognitionBetaEnabled: boolean;
  audioPitchPreview: boolean;
  onToggleAudioPitchPreview: () => void;
  showWholePageSuggestions: boolean;
  onToggleWholePageSuggestions: () => void;
  activeSuggestionCount: number;
  celloPreset: CelloStylePresetId;
  learnedSamplesCount: number;
  onSelectCelloPreset: (preset: CelloStylePresetId) => void;
  onAcceptAllSuggestions: () => void;
  onClearSuggestions: () => void;
  onLearnFromPage: () => void;
  aiReadingPassage: boolean;
  canAiVerifySelection: boolean;
  onAiVerifyPassage: () => void;
}

/** The selected marks that were lifted off a photo */
export interface SelectedPencil {
  /** One mark, or several unrecognised ones: they can be told which sign they are */
  one: boolean;
  /** How it is shown: as this sign, or as pencil (null) */
  now: BowSign | null;
  canPrint: boolean;
  canWrite: boolean;
}

/** Keyboard shortcuts handled by ScorePdfPreviewModal (and "?" here). */
const SHORTCUTS: { keys: string; label: string; beta?: boolean }[] = [
  { keys: "V", label: "Select and move" },
  { keys: "P", label: "Pen" },
  { keys: "H", label: "Highlighter" },
  { keys: "E", label: "Eraser" },
  { keys: "G", label: "Bowings and fingerings" },
  { keys: "W", label: "Bowing sweep" },
  { keys: "S", label: "Slur" },
  { keys: "M", label: "Cover print" },
  { keys: "N", label: "Snap to notes on or off" },
  { keys: "L", label: "Layers" },
  { keys: "⌘ Z", label: "Undo, with ⇧ redo" },
  { keys: "⌘ D", label: "Duplicate the selection" },
  { keys: "⌫", label: "Delete the selection" },
  { keys: "← →", label: "Previous or next page" },
  { keys: "⌘ +", label: "Zoom in, with − out, with 0 back" },
  { keys: "F", label: "Fingerings for the whole page", beta: true },
  { keys: "A", label: "Hear a note's pitch", beta: true },
  { keys: "Esc", label: "Put the tools away" },
  { keys: "?", label: "This list" },
];

type BowSignProps = { className?: string };

/** Down-bow and up-bow, as engraved */
function DownBow({ className = "h-4 w-4" }: BowSignProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      <path d="M2.5 14V2.5H13.5V14H12V7H4V14Z" fill="currentColor" />
    </svg>
  );
}
function UpBow({ className = "h-4 w-4" }: BowSignProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      <path d="M3.5 2.5L8 13.5L12.5 2.5" />
    </svg>
  );
}
const GestureIcon = () => (
  <svg viewBox="0 0 24 20" className="h-5 w-6" aria-hidden>
    <path d="M1.5 16V4.5H10.5V16H9.2V8.5H2.8V16Z" fill="currentColor" />
    <path d="M14 4.5L18 15.5L22 4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const SweepIcon = () => (
  <svg viewBox="0 0 24 20" className="h-5 w-6" aria-hidden>
    <path d="M2 10V2.5H8.4V10H7.3V5.2H3.1V10Z" fill="currentColor" />
    <path d="M15.4 2.8L18.2 10L21 2.8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M3 15.5H21M6 12.8L3 15.5L6 18.2M18 12.8L21 15.5L18 18.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const SlurIcon = () => (
  <svg viewBox="0 0 24 20" className="h-5 w-6" aria-hidden>
    <path d="M3.5 9.5C7 2 17 2 20.5 9.5C16.6 4.4 7.4 4.4 3.5 9.5Z" fill="currentColor" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
    <ellipse cx="4.6" cy="15" rx="2.9" ry="2.1" transform="rotate(-18 4.6 15)" fill="currentColor" />
    <ellipse cx="19.4" cy="15" rx="2.9" ry="2.1" transform="rotate(-18 19.4 15)" fill="currentColor" />
  </svg>
);
const HairpinIcon = () => (
  <svg viewBox="0 0 24 20" className="h-5 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M21.5 4.5L2.5 10L21.5 15.5" />
  </svg>
);
const DynamicIcon = () => (
  <span aria-hidden className="text-[19px] font-bold italic leading-none" style={{ fontFamily: DYNAMIC_FONT_FAMILY }}>
    mf
  </span>
);

const LINE_TOOLS: { id: PdfToolMode; label: string; hint: string; glyph: React.ReactNode }[] = [
  { id: "crescendo", label: "Crescendo", hint: "Drag left to right under the staff", glyph: <path d="M42 3L4 10L42 17" /> },
  { id: "decrescendo", label: "Diminuendo", hint: "Drag left to right under the staff", glyph: <path d="M4 3L42 10L4 17" /> },
  {
    id: "string_span",
    label: "String or position",
    hint: "Drag over the notes it lasts for",
    glyph: <path d="M4 6H36M42 6V14" strokeDasharray="5 3.5" />,
  },
  { id: "shift", label: "Shift", hint: "Drag from one notehead to the next", glyph: <path d="M6 16L40 4" /> },
  { id: "cut_box", label: "Cut", hint: "Drag over the bars to leave out", glyph: <path d="M6 3H40V17H6ZM6 3L40 17M40 3L6 17" /> },
];
const isLine = (t: PdfToolMode) => LINE_TOOLS.some((l) => l.id === t);

const LineGlyph = ({ children, className = "h-5 w-11" }: { children: React.ReactNode; className?: string }) => (
  <svg viewBox="0 0 46 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);

function StampPreview({ preset, color, font }: { preset: ScoreStampPreset; color: string; font: string }) {
  const base = "flex h-9 items-center justify-center overflow-hidden px-1";
  if (preset.type === "eyeglasses") {
    return (
      <span className={base} aria-hidden="true">
        <Glasses className="h-5 w-5" style={{ color }} />
      </span>
    );
  }
  if (preset.type === "rehearsal") {
    return (
      <span className={base} aria-hidden="true">
        <span className="truncate rounded-sm border-[1.5px] px-1.5 text-[13px] font-bold leading-5" style={{ color, borderColor: color, fontFamily: font }}>
          {preset.symbol}
        </span>
      </span>
    );
  }
  const isDynamic = preset.type === "dynamic";
  const isAccidental = preset.type === "accidental";
  const italic = isDynamic || preset.type === "string" || preset.type === "pizz" || preset.type === "arco";
  const long = preset.symbol.length > 5;
  return (
    <span className={base} aria-hidden="true">
      <span
        className="truncate font-bold leading-none"
        style={{
          color,
          fontFamily: isDynamic ? DYNAMIC_FONT_FAMILY : isAccidental ? "Georgia, Cambria, serif" : font,
          fontStyle: italic ? "italic" : "normal",
          fontSize: isDynamic ? 19 : isAccidental ? 20 : long ? 13 : 16,
        }}
      >
        {preset.symbol}
      </span>
    </span>
  );
}

const STAMP_TABS = ["strings", "dynamics", "accidentals", "rehearsal"] as const;

function StampPalette({
  tab, onTab, selected, recent, onPick, markStyle, inkColor,
}: {
  tab: StampCategory;
  onTab: (tab: StampCategory) => void;
  selected?: ScoreStampPreset;
  recent: ScoreStampPreset[];
  onPick: (stamp: ScoreStampPreset) => void;
  markStyle: MarkStyle;
  inkColor: string;
}) {
  const [hover, setHover] = useState<ScoreStampPreset>();
  const [focus, setFocus] = useState<ScoreStampPreset>();
  const presets = SCORE_STAMP_PRESETS.filter(p => p.category === tab);
  const preview = hover ?? focus ?? (selected?.category === tab ? selected : presets[0]);
  const font = markFontFamily(markStyle);

  function keyFor(p: ScoreStampPreset) {
    return (
      <button
        key={p.id}
        type="button"
        aria-label={p.label}
        title={p.label}
        aria-pressed={selected?.id === p.id}
        onMouseEnter={() => setHover(p)}
        onMouseLeave={() => setHover(undefined)}
        onFocus={() => {
          setHover(undefined);
          setFocus(p);
        }}
        onBlur={() => setFocus(undefined)}
        onClick={() => onPick(p)}
        className={`opus-stamp-key min-w-0 cursor-pointer rounded-xl text-[#f3efe6] ${VFOCUS}`}
      >
        <StampPreview preset={p} color="currentColor" font={font} />
      </button>
    );
  }

  return (
    <>
      <div role="group" aria-label="Kind of symbol" className="relative grid grid-cols-4 rounded-xl bg-black/40 p-1">
        <span
          aria-hidden="true"
          className="opus-stamp-tab absolute inset-y-1 left-1 w-[calc((100%-8px)/4)] rounded-lg bg-[#d4af6a]/20 ring-1 ring-inset ring-[#d4af6a]/30"
          style={{ transform: `translateX(${STAMP_TABS.indexOf(tab) * 100}%)` }}
        />
        {STAMP_TABS.map(t => (
          <button
            key={t}
            type="button"
            aria-pressed={tab === t}
            onClick={() => { setHover(undefined); setFocus(undefined); onTab(t); }}
            className={`relative h-8 cursor-pointer rounded-lg text-xs font-medium capitalize text-stone-400 hover:text-[#f3efe6] aria-pressed:text-[#e3c27d] ${VFOCUS}`}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3 px-1">
        <div className="w-24 shrink-0 rounded-lg bg-[#f3efe6] px-1">
          <StampPreview preset={preview} color={newMarkColor(preview.type, markStyle, inkColor)} font={font} />
        </div>
        <span className="min-w-0 truncate font-medium text-[#f3efe6]" title={preview.label}>{preview.label}</span>
      </div>
      {recent.length > 0 && (
        <div role="group" aria-label="Recent symbols" className="flex items-center gap-2 border-b border-white/10 pb-2">
          <History aria-hidden="true" className="mx-1 size-4 shrink-0 text-stone-400" />
          <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto py-0.5 [&>button]:min-w-12 [&>button]:max-w-24 [&>button]:shrink-0 [&>button]:px-1">{recent.map(keyFor)}</div>
        </div>
      )}
      <div key={tab} className="opus-stamp-grid space-y-2">
        {tab === "strings" && (
          <div className="grid grid-cols-4 gap-1">
            {presets.filter(p => p.type === "string").map(keyFor)}
          </div>
        )}
        <div className={`grid gap-1 ${tab === "dynamics" ? "grid-cols-4" : "grid-cols-3"}`}>
          {presets.filter(p => tab !== "strings" || p.type !== "string").map(keyFor)}
        </div>
      </div>
    </>
  );
}

function InkDots({
  value,
  onChange,
  label,
  inks = INK_PALETTE,
}: {
  value: string;
  onChange: (hex: string) => void;
  label: string;
  inks?: { label: string; hex: string }[];
}) {
  return (
    <span role="radiogroup" aria-label={label} className="inline-flex items-center">
      {inks.map((c) => (
        <button
          key={c.hex}
          type="button"
          role="radio"
          title={c.label}
          aria-label={c.label}
          aria-checked={value === c.hex}
          onClick={() => onChange(c.hex)}
          className={`inline-flex h-9 w-9 items-center justify-center rounded-full cursor-pointer ${VFOCUS}`}
        >
          <span
            className={`h-6 w-6 rounded-full transition-shadow duration-150 ${
              value === c.hex
                ? "shadow-[0_0_0_2px_#1c1915,0_0_0_4px_#f3efe6]"
                : "shadow-[0_0_0_1.5px_rgba(255,255,255,0.28)] hover:shadow-[0_0_0_2px_rgba(255,255,255,0.6)]"
            }`}
            style={{ backgroundColor: c.hex }}
          />
        </button>
      ))}
    </span>
  );
}

/** Tools that share a button: it shows the one used last, the others are a long press away */
type GroupId = "draw" | "remove" | "bow";
type GroupToolId = PdfToolMode | "cleanup";
interface GroupTool {
  id: GroupToolId;
  label: string;
  hint: string;
  keys?: string;
  icon: React.ReactNode;
}
const TOOL_GROUPS: Record<GroupId, { label: string; tools: GroupTool[] }> = {
  draw: {
    label: "Drawing tools",
    tools: [
      { id: "pen", label: "Pen", keys: "P", hint: "Draw anywhere on the page", icon: <PenTool className="h-5 w-5" aria-hidden /> },
      { id: "highlighter", label: "Highlighter", keys: "H", hint: "Drag across what should stand out", icon: <Highlighter className="h-5 w-5" aria-hidden /> },
    ],
  },
  remove: {
    label: "Tools that remove",
    tools: [
      { id: "eraser", label: "Eraser", keys: "E", hint: "Click a mark of yours to rub it out", icon: <Eraser className="h-5 w-5" aria-hidden /> },
      { id: "whiteout", label: "Cover print", keys: "M", hint: "Drag over print to hide it", icon: <Square className="h-5 w-5" aria-hidden /> },
      { id: "cleanup", label: "Clean up printed markings", hint: "Finds printed slurs and fingerings", icon: <BrushCleaning className="h-5 w-5" aria-hidden /> },
    ],
  },
  bow: {
    label: "Bowing tools",
    tools: [
      { id: "gesture", label: "Bowings and fingerings", keys: "G", hint: "Drag from a note to write one", icon: <GestureIcon /> },
      { id: "sweep_bow", label: "Bowing sweep", keys: "W", hint: "Drag across notes to flip or write many", icon: <SweepIcon /> },
    ],
  },
};
const GROUP_IDS = Object.keys(TOOL_GROUPS) as GroupId[];
const GROUPS_KEY = "opus_viewer_tool_groups_v1";
const LONG_PRESS_MS = 380;

type FlyoutId = "stamps" | "lines" | "settings" | "ink" | "fingerings" | "shortcuts" | GroupId;
const isGroup = (id: FlyoutId): id is GroupId => id in TOOL_GROUPS;

/**
 * Tools on the rail, layer and history controls in the header, and a guide
 * below the paper. Only actions on a selection float over the page.
 */
export function ScorePdfToolbar({
  capsuleSlot,
  optionsSlot,
  guideSlot,
  scratchHasMarks,
  onExport,
  exporting,
  onDone,
  cleaningUp,
  layersOpen,
  onToggleLayers,
  comparing,
  onToggleCompare,
  onFlyout,
  tool,
  onSelectTool,
  gestureProfile,
  onChangeGestureProfile,
  sweepMode,
  onChangeSweepMode,
  activeStamp,
  onSelectStamp,
  stringSpanLabel,
  onChangeStringSpanLabel,
  snapFriendly,
  snapToNote,
  onToggleSnap,
  detectedNoteCount,
  inkColor,
  onChangeInkColor,
  markerColor,
  onChangeMarkerColor,
  penWidth,
  onChangePenWidth,
  markerWidth,
  onChangeMarkerWidth,
  pageWidth,
  markStyle,
  onChangeMarkStyle,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  activeEditLayerId,
  ownedLayers,
  partName,
  allowScratch,
  onChangeActiveEditLayer,
  layerMenuOpen,
  onToggleLayerMenu,
  onNewLayer,
  onPhoto,
  signedOut,
  canSavePage,
  savingPage,
  unsavedPages,
  onSavePage,
  selectedCount,
  selectedHasBowings,
  onCleanUp,
  onFlipSelectedBowings,
  selectedPencil,
  onSelectedAs,
  onDuplicateSelected,
  onDeleteSelected,
  noteRecognitionBetaEnabled,
  audioPitchPreview,
  onToggleAudioPitchPreview,
  showWholePageSuggestions,
  onToggleWholePageSuggestions,
  activeSuggestionCount,
  celloPreset,
  learnedSamplesCount,
  onSelectCelloPreset,
  onAcceptAllSuggestions,
  onClearSuggestions,
  onLearnFromPage,
  aiReadingPassage,
  canAiVerifySelection,
  onAiVerifyPassage,
}: ScorePdfToolbarProps) {
  const [flyout, setFlyout] = useState<{ id: FlyoutId; at: number } | null>(null);
  const [flyTop, setFlyTop] = useState(0);
  const [tip, setTip] = useState<{ label: string; keys?: string; more?: string; at: number } | null>(null);
  const tipTimer = useRef<number | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const flyRef = useRef<HTMLDivElement | null>(null);
  const [stampTab, setStampTab] = useState<StampCategory>("strings");
  const [customStampText, setCustomStampText] = useState("");
  const [customRehearsal, setCustomRehearsal] = useState("A");
  /** The symbols used last, for the options bar */
  const [recent, setRecent] = useState<ScoreStampPreset[]>([]);
  const markFont = markFontFamily(markStyle);
  const flyoutOpen = flyout !== null;
  useEffect(() => {
    onFlyout?.(flyoutOpen);
    return () => onFlyout?.(false);
  }, [flyoutOpen, onFlyout]);

  const close = () => setFlyout(null);

  const toggleFlyout = (id: FlyoutId, e: React.MouseEvent<HTMLElement>) => {
    const root = rootRef.current?.getBoundingClientRect();
    const at = root ? e.currentTarget.getBoundingClientRect().top - root.top : 0;
    window.clearTimeout(tipTimer.current);
    setTip(null);
    setFlyout((f) => (f?.id === id ? null : { id, at }));
  };
  // Open beside its button, but never past the foot of the rail
  useLayoutEffect(() => {
    if (!flyout || !rootRef.current || !flyRef.current) return;
    const rail = rootRef.current;
    const menu = flyRef.current;
    // Keep category buttons still when switching from the eight-row strings grid to a shorter one.
    const place = () => {
      const reserved = flyout.id === "stamps" ? (recent.length ? 576 : 520) : 0;
      setFlyTop(Math.max(0, Math.min(flyout.at, rail.clientHeight - Math.max(reserved, menu.offsetHeight) - 12)));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [flyout, recent.length]);

  useEffect(() => {
    if (!flyout) return;
    const onDown = (e: PointerEvent) => {
      // A pressed preview may replace its SVG children before this window listener runs.
      if (rootRef.current && !e.composedPath().includes(rootRef.current)) setFlyout(null);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [flyout]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && flyout) {
        // Close just the menu; don't let the viewer treat this Escape as its own
        e.stopPropagation();
        setFlyout(null);
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.key === "?") setFlyout((f) => (f?.id === "shortcuts" ? null : { id: "shortcuts", at: 9999 }));
    }
    // Capture phase so this runs before the viewer's own window keydown handler
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [flyout]);
  useEffect(() => () => window.clearTimeout(tipTimer.current), []);

  const pick = (t: PdfToolMode) => {
    onSelectTool(t);
    close();
  };

  // ---- Tools that share a button ----
  const inHand: GroupToolId = cleaningUp ? "cleanup" : tool;
  const [lastUsed, setLastUsed] = useState<Record<GroupId, GroupToolId>>(() => {
    const first: Record<GroupId, GroupToolId> = { draw: "pen", remove: "eraser", bow: "gesture" };
    try {
      const saved = JSON.parse(window.localStorage.getItem(GROUPS_KEY) ?? "{}") as Partial<Record<GroupId, GroupToolId>>;
      for (const g of GROUP_IDS) if (TOOL_GROUPS[g].tools.some((t) => t.id === saved[g])) first[g] = saved[g] as GroupToolId;
    } catch {
      /* start with the first of each */
    }
    return first;
  });
  useEffect(() => {
    // Keys and other controls pick tools too, so this follows the tool in hand
    const g = GROUP_IDS.find((id) => TOOL_GROUPS[id].tools.some((t) => t.id === inHand));
    if (g) setLastUsed((prev) => (prev[g] === inHand ? prev : { ...prev, [g]: inHand }));
    setFlyout((f) => (f && f.id !== "shortcuts" ? null : f));
  }, [inHand]);
  useEffect(() => {
    try {
      window.localStorage.setItem(GROUPS_KEY, JSON.stringify(lastUsed));
    } catch {
      /* remembered for this visit only */
    }
  }, [lastUsed]);

  const pickGrouped = (id: GroupToolId) => {
    if (id === "cleanup") {
      close();
      if (!cleaningUp) onCleanUp();
    } else pick(id);
  };

  const pressTimer = useRef<number | undefined>(undefined);
  /** The long press opened the menu, so the click that ends it does nothing */
  const longPressed = useRef(false);
  useEffect(() => () => window.clearTimeout(pressTimer.current), []);
  const openGroup = (id: GroupId, button: HTMLElement, focusFirst = false) => {
    const root = rootRef.current?.getBoundingClientRect();
    window.clearTimeout(tipTimer.current);
    setTip(null);
    setFlyout({ id, at: root ? button.getBoundingClientRect().top - root.top : 0 });
    if (focusFirst) requestAnimationFrame(() => flyRef.current?.querySelector("button")?.focus());
  };
  const startPress = (id: GroupId, e: React.PointerEvent<HTMLButtonElement>) => {
    longPressed.current = false;
    if (e.button !== 0) return;
    const button = e.currentTarget;
    window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => {
      longPressed.current = true;
      openGroup(id, button);
      // Slide onto a tool and let go, as in drawing apps
      window.addEventListener(
        "pointerup",
        (up) => {
          const row = document.elementFromPoint(up.clientX, up.clientY)?.closest<HTMLElement>("[data-group-tool]");
          if (row && flyRef.current?.contains(row)) row.click();
        },
        { once: true }
      );
    }, LONG_PRESS_MS);
  };
  const endPress = () => window.clearTimeout(pressTimer.current);
  const pickStamp = (preset: ScoreStampPreset) => {
    onSelectStamp(preset);
    setRecent((r) => [preset, ...r.filter((x) => x.id !== preset.id)].slice(0, 6));
    pick("stamp");
  };

  const toolButton = (p: {
    id: string;
    label: string;
    keys?: string;
    icon: React.ReactNode;
    on: boolean;
    open?: boolean;
    menu?: boolean;
    /** The button stands for this group */
    group?: GroupId;
    /** Shown small in the tooltip */
    more?: string;
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  }) => (
    <button
      key={p.id}
      type="button"
      aria-label={p.label}
      aria-pressed={p.on}
      aria-haspopup={p.menu ? "dialog" : undefined}
      aria-expanded={p.menu ? Boolean(p.open) : undefined}
      aria-description={p.more}
      onClick={p.onClick}
      onPointerDown={p.group ? (e) => startPress(p.group!, e) : undefined}
      onPointerUp={p.group ? endPress : undefined}
      onPointerCancel={p.group ? endPress : undefined}
      onContextMenu={
        p.group
          ? (e) => {
              e.preventDefault();
              endPress();
              openGroup(p.group!, e.currentTarget);
            }
          : undefined
      }
      onKeyDown={
        p.group
          ? (e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowDown") return;
              e.preventDefault();
              e.stopPropagation();
              openGroup(p.group!, e.currentTarget, true);
            }
          : undefined
      }
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse" || flyout) return;
        const root = rootRef.current?.getBoundingClientRect();
        const r = e.currentTarget.getBoundingClientRect();
        const next = { label: p.label, keys: p.keys, more: p.more, at: r.top - (root?.top ?? 0) + r.height / 2 };
        window.clearTimeout(tipTimer.current);
        tipTimer.current = window.setTimeout(() => setTip(next), tip ? 0 : 350);
      }}
      onPointerLeave={() => {
        endPress();
        window.clearTimeout(tipTimer.current);
        tipTimer.current = window.setTimeout(() => setTip(null), 80);
      }}
      className={`opus-tool relative inline-flex h-10 w-10 shrink-0 select-none [-webkit-touch-callout:none] items-center justify-center rounded-xl cursor-pointer pointer-coarse:h-11 sm:[@media(max-height:680px)]:h-9 ${VFOCUS} ${
        p.on
          ? "text-[#161411]"
          : p.open
            ? "bg-white/[0.12] text-stone-50"
            : "text-stone-300 hover:bg-white/[0.07] hover:text-stone-50"
      }`}
    >
      {p.on && <span className="opus-tool-gold absolute inset-0 -z-10 rounded-xl bg-[#d4af6a]" aria-hidden />}
      {p.icon}
      {p.menu && (
        <svg viewBox="0 0 6 6" className="absolute bottom-1.5 right-1.5 h-1.5 w-1.5 opacity-70" aria-hidden>
          <path d="M6 0V6H0Z" fill="currentColor" />
        </svg>
      )}
    </button>
  );
  const groupButton = (id: GroupId) => {
    const { tools } = TOOL_GROUPS[id];
    const shown = tools.find((t) => t.id === inHand) ?? tools.find((t) => t.id === lastUsed[id]) ?? tools[0];
    const on = shown.id === inHand;
    return toolButton({
      id,
      label: shown.label,
      keys: shown.keys,
      icon: shown.icon,
      on,
      menu: true,
      open: flyout?.id === id,
      group: id,
      more: `Hold for ${tools.length > 2 ? `${tools.length - 1} more` : tools.find((t) => t !== shown)!.label.toLowerCase()}`,
      onClick: (e) => {
        if (longPressed.current) {
          longPressed.current = false;
          return;
        }
        if (flyout?.id === id) close();
        else if (on) openGroup(id, e.currentTarget, e.detail === 0);
        else pickGrouped(shown.id);
      },
    });
  };

  /** The colour the tool in hand writes in; null when it doesn't use one */
  const colorInHand = ((): string | null => {
    if (cleaningUp) return null;
    switch (tool) {
      case "pen":
        return inkColor;
      case "highlighter":
        return markerColor;
      case "select":
      case "eraser":
      case "whiteout":
      case "suggest_range":
        return null;
      case "gesture":
        return newMarkColor("down_bow", markStyle, inkColor);
      case "sweep_bow":
        return sweepMode === "flip" ? null : newMarkColor("down_bow", markStyle, inkColor);
      case "stamp":
        return newMarkColor(activeStamp.type, markStyle, inkColor);
      default:
        return newMarkColor(tool, markStyle, inkColor);
    }
  })();

  const gap = <span className="h-px w-6 shrink-0 bg-white/10 max-sm:h-6 max-sm:w-px sm:my-1" aria-hidden />;
  const held = cleaningUp ? null : tool;

  const usesSnap = !cleaningUp && snapFriendly;
  const hasSettings = usesSnap || held === "sweep_bow" || held === "string_span" || held === "pen" || held === "highlighter";
  const drawing = tool === "pen" || tool === "highlighter";
  const strokeWidth = tool === "highlighter" ? markerWidth : penWidth;
  const hint = (text: string) => <span className="px-2 text-[13px] text-stone-300 max-sm:text-xs">{text}</span>;

  /** Only what acts on the page right now floats over it. What a tool can be told is in its settings menu */
  const options = (): React.ReactNode => {
    switch (tool) {
      case "select":
        return selectedCount ? (
          <>
            <span className="px-3 font-medium tabular-nums text-stone-100">{selectedCount} selected</span>
            {selectedHasBowings && !selectedPencil?.one && (
              <VButton size="sm" onClick={onFlipSelectedBowings} title="Turn every selected down-bow into an up-bow and back">
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
                Flip bowings
              </VButton>
            )}
            {selectedPencil &&
              (selectedPencil.one ? (
                <div role="group" aria-label="What this mark is" className="flex items-center">
                  {SIGNS.map(({ sign, name }) => (
                    <VIcon key={sign} label={name} active={selectedPencil.now === sign} aria-pressed={selectedPencil.now === sign} onClick={() => onSelectedAs(sign)}>
                      <SignIcon sign={sign} />
                    </VIcon>
                  ))}
                  <VButton size="sm" active={selectedPencil.now === null} onClick={() => onSelectedAs(null)} title="Show it as it was written">
                    Pencil
                  </VButton>
                  <span className="flex max-sm:hidden">
                    <VSep />
                  </span>
                </div>
              ) : (
                <>
                  {selectedPencil.canPrint && (
                    <VButton size="sm" onClick={() => onSelectedAs("recognised")} title="Show the bowings and slurs recognised in this pencil">
                      Printed signs
                    </VButton>
                  )}
                  {selectedPencil.canWrite && (
                    <VButton size="sm" onClick={() => onSelectedAs(null)} title="Show the handwriting these signs were made from">
                      Pencil
                    </VButton>
                  )}
                </>
              ))}
            <VButton size="sm" onClick={onDuplicateSelected} title="Duplicate (⌘D)">
              <Copy className="h-3.5 w-3.5" aria-hidden />
              Duplicate
            </VButton>
            <VButton size="sm" kind="danger" onClick={onDeleteSelected} title="Delete (⌫)">
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              Delete
            </VButton>
          </>
        ) : null;
      case "suggest_range":
        return (
          <>
            {hint("Drag a box over the bars you want fingerings for")}
            <VButton size="sm" onClick={() => pick("gesture")}>
              Cancel
            </VButton>
          </>
        );
      default:
        return null;
    }
  };

  const toolOptions = options();

  /** The part of the settings menu that belongs to this tool alone */
  const ownSettings = (): React.ReactNode => {
    switch (tool) {
      case "gesture":
        return (
          <section>
            <VSegmented
              grow
              label="Instrument"
              value={gestureProfile}
              options={[
                { value: "strings", label: "Strings" },
                { value: "piano", label: "Piano" },
              ]}
              onChange={onChangeGestureProfile}
            />
            <GesturePractice key={gestureProfile} profile={gestureProfile} style={markStyle} ink={inkColor} />
          </section>
        );
      case "sweep_bow":
        return (
          <section>
            <VSegmented
              grow
              label="What a sweep does"
              value={sweepMode}
              options={[
                { value: "flip", label: "Flip" },
                {
                  value: "paint_down",
                  name: "Write alternating bowings, down-bow first",
                  label: (
                    <span className="inline-flex gap-1">
                      <DownBow className="h-3.5 w-3.5" />
                      <UpBow className="h-3.5 w-3.5" />
                    </span>
                  ),
                },
                {
                  value: "paint_up",
                  name: "Write alternating bowings, up-bow first",
                  label: (
                    <span className="inline-flex gap-1">
                      <UpBow className="h-3.5 w-3.5" />
                      <DownBow className="h-3.5 w-3.5" />
                    </span>
                  ),
                },
              ]}
              onChange={onChangeSweepMode}
            />
            <p className="mt-2 px-1 text-xs leading-relaxed text-stone-400">
              {sweepMode === "flip" ? "Drag across bowings to turn each one round." : "Drag across notes to write one on each."}
            </p>
          </section>
        );
      case "string_span":
        return (
          <label className="flex items-center justify-between gap-4">
            <span className="text-stone-200">What the line says</span>
            <select
              value={stringSpanLabel}
              onChange={(e) => onChangeStringSpanLabel(e.target.value)}
              className={`h-9 rounded-full px-3 text-[13px] font-medium text-stone-100 cursor-pointer ${WELL} ${VFOCUS}`}
            >
              {STRING_SPAN_LABELS.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
        );
      default:
        return null;
    }
  };
  const own = ownSettings();
  const dirty = canSavePage;
  const temporary = activeEditLayerId === "scratch" || signedOut;
  const showExport = temporary && scratchHasMarks && !comparing;
  const grouped = GROUP_IDS.flatMap((id) => TOOL_GROUPS[id].tools).find((t) => t.id === tool);
  const line = LINE_TOOLS.find((t) => t.id === tool);
  const extra: Partial<Record<PdfToolMode, { label: string; hint: string }>> = {
    select: { label: "Select", hint: "Drag around marks to select them together" },
    slur: { label: "Slur", hint: "Drag between notes, then pull the curve into shape" },
    stamp: { label: activeStamp.label, hint: "Click to place the symbol" },
    suggest_range: { label: "Fingerings", hint: "Drag around a passage" },
  };
  const guide = grouped ?? line ?? extra[tool];
  const layerName = activeEditLayerId === "scratch" ? "Scratch layer" : (ownedLayers.find((l) => l.id === activeEditLayerId)?.title ?? "Layer");

  return (
    <div
      ref={rootRef}
      className="opus-writing-rail relative z-40 shrink-0 max-sm:h-[60px] sm:ml-2 sm:mb-2 sm:mt-1 sm:w-[52px]"
    >
      <div
        role="toolbar"
        aria-label="Writing tools"
        aria-orientation="vertical"
        className="flex h-full items-center gap-0.5 overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-sm:px-2 sm:flex-col sm:rounded-2xl sm:bg-[#1c1915] sm:py-1.5"
      >
        {toolButton({ id: "select", label: "Select and move", keys: "V", icon: <MousePointer2 className="h-5 w-5" aria-hidden />, on: held === "select", onClick: () => pick("select") })}
        {groupButton("draw")}
        {groupButton("remove")}
        {gap}
        {groupButton("bow")}
        {toolButton({ id: "slur", label: "Slur", keys: "S", icon: <SlurIcon />, on: held === "slur", onClick: () => pick("slur") })}
        {toolButton({
          id: "lines",
          label: "Lines",
          icon: held && isLine(held) ? <LineGlyph className="h-4 w-8">{LINE_TOOLS.find((l) => l.id === held)?.glyph}</LineGlyph> : <HairpinIcon />,
          on: Boolean(held && isLine(held)),
          menu: true,
          open: flyout?.id === "lines",
          onClick: (e) => toggleFlyout("lines", e),
        })}
        {toolButton({ id: "stamps", label: "Symbols", icon: <DynamicIcon />, on: held === "stamp", menu: true, open: flyout?.id === "stamps", onClick: (e) => toggleFlyout("stamps", e) })}
        {(colorInHand || hasSettings) && gap}
        {colorInHand &&
          toolButton({
            id: "ink",
            label: drawing ? "Ink colour" : "Ink and lettering",
            icon: <span className="h-5 w-5 rounded-full shadow-[0_0_0_1.5px_rgba(255,255,255,0.45)]" style={{ backgroundColor: colorInHand }} />,
            on: false,
            menu: true,
            open: flyout?.id === "ink",
            onClick: (e) => toggleFlyout("ink", e),
          })}
        {hasSettings &&
          toolButton({
            id: "settings",
            label: "Tool settings",
            icon: <SlidersHorizontal className="h-5 w-5" aria-hidden />,
            on: false,
            menu: true,
            open: flyout?.id === "settings",
            onClick: (e) => toggleFlyout("settings", e),
          })}
        {noteRecognitionBetaEnabled &&
          toolButton({
            id: "fingerings",
            label: "Fingering suggestions",
            keys: "F",
            icon: (
              <span className="relative">
                <Wand2 className="h-5 w-5" aria-hidden />
                {activeSuggestionCount > 0 && (
                  <span className="absolute -right-3 -top-2 rounded-full bg-[#d4af6a] px-1 text-[10px] font-semibold leading-4 tabular-nums text-[#161411]">
                    {activeSuggestionCount}
                  </span>
                )}
              </span>
            ),
            on: held === "suggest_range" || showWholePageSuggestions,
            menu: true,
            open: flyout?.id === "fingerings",
            onClick: (e) => toggleFlyout("fingerings", e),
          })}
        <span className="sm:mt-auto" />
        {onToggleCompare &&
          toolButton({
            id: "compare",
            label: comparing ? "Hide the other parts" : "Compare parts",
            icon: <Rows3 className="h-5 w-5" aria-hidden />,
            on: false,
            open: comparing,
            onClick: () => {
              close();
              onToggleCompare();
            },
          })}
        {toolButton({
          id: "layers",
          label: layersOpen ? "Hide layers" : "Layers",
          keys: "L",
          icon: <LayersIcon className="h-5 w-5" aria-hidden />,
          on: false,
          open: layersOpen,
          onClick: () => {
            close();
            onToggleLayers();
          },
        })}
        {/* Leave the shortcut button clear of the Next.js development badge. */}
        <span className={process.env.NODE_ENV === "development" ? "max-sm:hidden sm:mb-10" : "max-sm:hidden"}>
          {toolButton({
            id: "shortcuts",
            label: "Keyboard shortcuts",
            keys: "?",
            icon: <Keyboard className="h-5 w-5" aria-hidden />,
            on: false,
            open: flyout?.id === "shortcuts",
            onClick: (e) => toggleFlyout("shortcuts", e),
          })}
        </span>
      </div>

      {tip && !flyout && (
        <span
          role="presentation"
          className={`opus-viewer-fade pointer-events-none absolute left-full z-50 ml-1 inline-flex -translate-y-1/2 items-center gap-2 whitespace-nowrap rounded-full py-1.5 pl-3 pr-2 text-xs font-medium text-stone-100 max-sm:hidden ${FLOAT}`}
          style={{ top: tip.at }}
        >
          {tip.label}
          {tip.more && <span className="font-normal text-stone-400">{tip.more}</span>}
          {tip.keys ? <VKey>{tip.keys}</VKey> : <span className="w-1" />}
        </span>
      )}

      {flyout && (
        <div
          key={flyout.id}
          ref={flyRef}
          role="dialog"
          aria-label={
            isGroup(flyout.id)
              ? TOOL_GROUPS[flyout.id].label
              : { stamps: "Symbols", lines: "Lines", settings: "Tool settings", ink: drawing ? "Ink colour" : "Ink and lettering", fingerings: "Fingering suggestions", shortcuts: "Keyboard shortcuts" }[flyout.id]
          }
          style={{ ["--fly-top" as string]: `${flyTop}px` }}
          className={`opus-tool-menu absolute z-50 max-h-[min(640px,calc(100%-12px))] overflow-y-auto rounded-3xl text-[13px] text-stone-300 max-sm:bottom-full max-sm:left-1/2 max-sm:mb-2 max-sm:max-h-[70vh] max-sm:max-w-[calc(100vw-32px)] max-sm:-translate-x-1/2 sm:left-full sm:top-[var(--fly-top)] sm:ml-2 ${flyout.id === "stamps" ? "bg-[#161411]/95 shadow-2xl ring-1 ring-inset ring-white/10 backdrop-blur-xl" : FLOAT} ${
            flyout.id === "stamps" ? "w-[376px] p-3" : flyout.id === "lines" || isGroup(flyout.id) ? "p-2 max-sm:w-max sm:w-80" : flyout.id === "ink" || flyout.id === "settings" ? (drawing ? "w-64 p-4" : "w-[300px] p-4") : "p-4 max-sm:w-max sm:w-[340px]"
          }`}
        >
          {isGroup(flyout.id) &&
            TOOL_GROUPS[flyout.id].tools.map((t) => (
              <button
                key={t.id}
                type="button"
                data-group-tool={t.id}
                aria-pressed={inHand === t.id}
                onClick={() => pickGrouped(t.id)}
                className={`flex w-full items-center gap-3.5 rounded-2xl px-3 py-2.5 text-left transition-colors duration-150 cursor-pointer ${VFOCUS} ${
                  inHand === t.id ? "bg-[#d4af6a]/15 text-[#e3c27d]" : "text-stone-200 hover:bg-white/[0.07]"
                }`}
              >
                <span className="flex w-6 shrink-0 justify-center">{t.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{t.label}</span>
                  <span className="block text-xs text-stone-400">{t.hint}</span>
                </span>
                {t.keys && (
                  <span className="max-sm:hidden">
                    <VKey>{t.keys}</VKey>
                  </span>
                )}
              </button>
            ))}

          {flyout.id === "lines" &&
            LINE_TOOLS.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={tool === l.id}
                onClick={() => pick(l.id)}
                className={`flex w-full items-center gap-4 rounded-2xl px-3 py-2.5 text-left transition-colors duration-150 cursor-pointer ${VFOCUS} ${
                  tool === l.id ? "bg-[#d4af6a]/15 text-[#e3c27d]" : "text-stone-200 hover:bg-white/[0.07]"
                }`}
              >
                <LineGlyph>{l.glyph}</LineGlyph>
                <span>
                  <span className="block font-medium">{l.label}</span>
                  <span className="block text-xs text-stone-400">{l.hint}</span>
                </span>
              </button>
            ))}

          {flyout.id === "stamps" && (
            <div className="space-y-3">
              <StampPalette
                tab={stampTab}
                onTab={setStampTab}
                selected={tool === "stamp" ? activeStamp : undefined}
                recent={recent}
                onPick={pickStamp}
                markStyle={markStyle}
                inkColor={inkColor}
              />
              <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-2 border-t border-white/10 pt-3">
                <form
                  className={`flex h-10 min-w-0 items-center rounded-xl pl-3 pr-1 focus-within:ring-2 focus-within:ring-[#d4af6a]/80 ${WELL}`}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = customStampText.trim();
                    if (!text) return;
                    pickStamp({ id: `custom-${text}`, category: "rehearsal", type: "text", symbol: text, label: text, defaultColor: inkColor, placement: "exact" });
                  }}
                >
                  <input
                    value={customStampText}
                    onChange={(e) => setCustomStampText(e.target.value)}
                    placeholder="Custom text"
                    aria-label="Custom text"
                    className="min-w-0 flex-1 bg-transparent text-stone-100 outline-none placeholder:text-stone-400"
                  />
                  <VButton type="submit" size="sm" aria-label="Use custom text" disabled={!customStampText.trim()}>
                    Use
                  </VButton>
                </form>
                <form
                  className={`flex h-10 min-w-0 items-center rounded-xl pl-3 pr-1 focus-within:ring-2 focus-within:ring-[#d4af6a]/80 ${WELL}`}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const val = customRehearsal.trim() || "A";
                    pickStamp({ id: `reh-box-${val}`, category: "rehearsal", type: "rehearsal", symbol: val, label: `Rehearsal mark ${val}`, defaultColor: "#1c1917", placement: "exact" });
                  }}
                >
                  <span className="pr-2 text-stone-400">Boxed</span>
                  <input
                    value={customRehearsal}
                    onChange={(e) => setCustomRehearsal(e.target.value)}
                    aria-label="Letter or number in a box"
                    className="min-w-0 flex-1 bg-transparent font-semibold text-stone-100 outline-none"
                  />
                  <VButton type="submit" size="sm" aria-label="Use boxed mark">
                    Use
                  </VButton>
                </form>
              </div>
            </div>
          )}

          {flyout.id === "ink" && drawing && (
            <div className="space-y-4">
              <div className="-mx-1.5 flex justify-center">
                <InkDots
                  label={tool === "pen" ? "Pen colour" : "Highlighter colour"}
                  inks={tool === "pen" ? INK_PALETTE : HIGHLIGHTER_INKS}
                  value={tool === "pen" ? inkColor : markerColor}
                  onChange={tool === "pen" ? onChangeInkColor : onChangeMarkerColor}
                />
              </div>
            </div>
          )}
          {flyout.id === "settings" && drawing && (
            <div className="space-y-4">
              {/* As thick as it will be on the page at this zoom */}
              <svg viewBox="0 0 224 48" className="block h-12 w-full rounded-xl bg-[#f3efe6]" aria-hidden>
                <path
                  d="M28 28C64 12 92 12 116 24S172 36 196 20"
                  fill="none"
                  stroke={tool === "pen" ? inkColor : markerColor}
                  strokeOpacity={tool === "pen" ? 0.92 : 0.35}
                  strokeWidth={Math.max(0.8, strokeWidth * pageWidth)}
                  strokeLinecap="round"
                />
              </svg>
              <VSlider
                label="Width"
                min={STROKE_WIDTHS[tool === "highlighter" ? "highlighter" : "pen"].min}
                max={STROKE_WIDTHS[tool === "highlighter" ? "highlighter" : "pen"].max}
                step={STROKE_WIDTHS[tool === "highlighter" ? "highlighter" : "pen"].step}
                value={strokeWidth}
                display={`${(strokeWidth * 210).toFixed(1)} mm`}
                onChange={tool === "pen" ? onChangePenWidth : onChangeMarkerWidth}
              />
            </div>
          )}
          {flyout.id === "settings" && !drawing && (
            <div className="space-y-4">
              {own}
              {usesSnap && (
                <VSwitch
                  label="Snap to notes"
                  hint={
                    snapToNote
                      ? detectedNoteCount !== null
                        ? `${detectedNoteCount} noteheads found on this page`
                        : "Marks jump to the nearest notehead"
                      : "Marks stay exactly where you put them"
                  }
                  checked={snapToNote}
                  onChange={onToggleSnap}
                />
              )}
            </div>
          )}
          {flyout.id === "ink" && !drawing && (
            <div className="space-y-4">
              {colorInHand && markStyle.colorMode === "one_ink" && (
                <section>
                  <h3 className="font-medium text-stone-100">Ink</h3>
                  <div className="-ml-1.5 mt-1">
                    <InkDots label="Ink" value={inkColor} onChange={onChangeInkColor} />
                  </div>
                </section>
              )}

              {colorInHand && (
              <section>
                <h3 className="mb-1 font-medium text-stone-100">Colour of signs</h3>
                <div role="radiogroup" aria-label="Colour of signs" className="-mx-2">
                  {MARK_COLOR_MODES.map((m) => {
                    const on = markStyle.colorMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => onChangeMarkStyle({ ...markStyle, colorMode: m.id })}
                        className={`flex w-full items-start gap-3 rounded-xl px-2 py-1.5 text-left transition-colors duration-150 hover:bg-white/[0.06] cursor-pointer ${VFOCUS}`}
                      >
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${on ? "bg-[#d4af6a]" : "shadow-[inset_0_0_0_1.5px_rgba(255,255,255,0.35)]"}`}
                          aria-hidden
                        >
                          {on && <span className="h-1.5 w-1.5 rounded-full bg-[#161411]" />}
                        </span>
                        <span>
                          <span className="block text-stone-100">{m.label}</span>
                          {on && <span className="block text-xs leading-relaxed text-stone-400">{m.hint}</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {markStyle.colorMode === "custom" && (
                  <div className="mt-2 space-y-1">
                    {MARK_CATEGORIES.map((cat) => {
                      const current = markStyle.customPalette[cat.id];
                      const setColor = (hex: string) =>
                        onChangeMarkStyle({ ...markStyle, customPalette: { ...markStyle.customPalette, [cat.id]: hex } });
                      return (
                        <div key={cat.id} className="flex items-center gap-2">
                          <span
                            className="flex h-7 w-12 shrink-0 items-center justify-center rounded-lg bg-[#f3efe6] text-sm font-bold"
                            style={{
                              color: current,
                              fontFamily: cat.id === "dynamics" ? DYNAMIC_FONT_FAMILY : markFont,
                              fontStyle: cat.id === "dynamics" ? "italic" : undefined,
                            }}
                            aria-hidden="true"
                          >
                            {cat.example}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs text-stone-300">{cat.label}</span>
                          <span className="flex items-center">
                            {INK_PALETTE.map((c) => (
                              <button
                                key={c.hex}
                                type="button"
                                title={c.label}
                                aria-label={`${cat.label}: ${c.label}`}
                                aria-pressed={current === c.hex}
                                onClick={() => setColor(c.hex)}
                                className={`flex h-7 w-6 items-center justify-center rounded-full cursor-pointer ${VFOCUS}`}
                              >
                                <span
                                  className={`h-4 w-4 rounded-full ${current === c.hex ? "shadow-[0_0_0_1.5px_#1c1915,0_0_0_3px_#f3efe6]" : "shadow-[0_0_0_1px_rgba(255,255,255,0.3)]"}`}
                                  style={{ backgroundColor: c.hex }}
                                />
                              </button>
                            ))}
                            <label
                              title="Any colour"
                              className="relative flex h-7 w-6 items-center justify-center rounded-full focus-within:ring-2 focus-within:ring-[#d4af6a]/80"
                            >
                              <Pipette className="h-3.5 w-3.5 text-stone-400" aria-hidden />
                              <input
                                type="color"
                                aria-label={`${cat.label}: any colour`}
                                value={current}
                                onChange={(e) => setColor(e.target.value)}
                                className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
                              />
                            </label>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
              )}

              {(tool === "gesture" || tool === "stamp" || tool === "string_span") && (
              <section>
                <h3 className="mb-2 font-medium text-stone-100">Fingerings and text</h3>
                <div role="radiogroup" aria-label="Font of fingerings and text" className="grid grid-cols-3 gap-2">
                  {MARK_FONTS.map((f) => {
                    const on = markStyle.font === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        title={f.hint}
                        onClick={() => onChangeMarkStyle({ ...markStyle, font: f.id })}
                        className={`flex flex-col items-stretch gap-1.5 rounded-xl p-1 text-center transition-colors duration-150 cursor-pointer ${VFOCUS} ${
                          on ? "bg-[#d4af6a]/25 text-[#f3efe6]" : "text-stone-400 hover:bg-white/[0.07]"
                        }`}
                      >
                        <span
                          className="flex h-10 items-center justify-center rounded-lg bg-[#f3efe6] text-base font-bold text-[#1c1917]"
                          style={{ fontFamily: f.family }}
                          aria-hidden="true"
                        >
                          1 2 4
                        </span>
                        <span className="text-[11px]">{f.label}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-stone-400">
                  Changes how you see shared layers, not the layers themselves.
                </p>
              </section>
              )}
            </div>
          )}

          {flyout.id === "shortcuts" && (
            <>
              <h3 className="mb-3 font-medium text-stone-100">Keyboard shortcuts</h3>
              <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2">
                {SHORTCUTS.filter((sc) => !sc.beta || noteRecognitionBetaEnabled).map((sc) => (
                  <div key={sc.label} className="contents">
                    <dt className="flex justify-end">
                      {sc.keys.split(" ").map((k) => (
                        <VKey key={k}>{k}</VKey>
                      ))}
                    </dt>
                    <dd>{sc.label}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}

          {/* Cello fingering suggestions (admin beta) */}
          {noteRecognitionBetaEnabled && flyout.id === "fingerings" && (
            <div className="space-y-5">
              <section>
                <h3 className="font-medium text-stone-100">Cello fingering suggestions</h3>
                <p className="text-xs leading-relaxed text-stone-400">Beta, only for admins. Hover a note and press ⌥ with ↑ or ↓ to correct its pitch.</p>
                <div className="mt-3 flex gap-2">
                  <VButton kind="soft" active={tool === "suggest_range" || undefined} onClick={() => pick("suggest_range")} className="flex-1">
                    <ScanSearch className="h-4 w-4" aria-hidden />
                    A passage
                  </VButton>
                  <VButton
                    kind="soft"
                    active={showWholePageSuggestions || undefined}
                    onClick={() => {
                      onToggleWholePageSuggestions();
                      close();
                    }}
                    className="flex-1"
                  >
                    Whole page
                  </VButton>
                </div>
                <VButton
                  disabled={aiReadingPassage}
                  onClick={() => {
                    if (canAiVerifySelection) onAiVerifyPassage();
                    else onSelectTool("suggest_range");
                    close();
                  }}
                  title="Sends only the cut-out passage to be read"
                  className="mt-2 w-full"
                >
                  {aiReadingPassage && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
                  {aiReadingPassage ? "Reading the passage…" : canAiVerifySelection ? "Check the pitches with AI" : "Choose a passage to check with AI"}
                </VButton>
              </section>

              <VSwitch label="Play a note's pitch on hover" checked={audioPitchPreview} onChange={onToggleAudioPitchPreview} />

              <section>
                <h3 className="mb-1 font-medium text-stone-100">Style</h3>
                <div role="radiogroup" aria-label="Fingering style" className="-mx-2">
                  {[
                    ...(learnedSamplesCount > 0
                      ? [{ id: "learned" as CelloStylePresetId, name: "My own", description: `Learned from ${learnedSamplesCount} notes` }]
                      : []),
                    ...(Object.entries(CELLO_STYLE_PRESETS) as [Exclude<CelloStylePresetId, "learned">, (typeof CELLO_STYLE_PRESETS)["orchestral"]][]).map(
                      ([id, meta]) => ({ id: id as CelloStylePresetId, name: meta.name, description: meta.description })
                    ),
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={celloPreset === p.id}
                      onClick={() => onSelectCelloPreset(p.id)}
                      className={`block w-full rounded-xl px-3 py-2 text-left transition-colors duration-150 cursor-pointer ${VFOCUS} ${
                        celloPreset === p.id ? "bg-white/[0.12] text-[#f3efe6]" : "hover:bg-white/[0.06]"
                      }`}
                    >
                      {p.name}
                      <span className="block text-xs text-stone-400">{p.description}</span>
                    </button>
                  ))}
                </div>
              </section>

              <div className="flex flex-wrap items-center gap-2">
                {activeSuggestionCount > 0 && (
                  <VButton
                    kind="primary"
                    onClick={() => {
                      onAcceptAllSuggestions();
                      close();
                    }}
                  >
                    Accept all {activeSuggestionCount}
                  </VButton>
                )}
                <VButton
                  kind="soft"
                  onClick={() => {
                    onLearnFromPage();
                    close();
                  }}
                  title="Learn your style from the fingerings you wrote on this page"
                >
                  Learn from this page
                </VButton>
                {activeSuggestionCount > 0 && (
                  <VButton
                    onClick={() => {
                      onClearSuggestions();
                      close();
                    }}
                  >
                    Clear
                  </VButton>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {guideSlot && guide && createPortal(
        <div className="flex h-10 items-center justify-center gap-3 px-3 text-xs text-stone-300" aria-label="Writing guide" role="group">
          <div key={tool} className="opus-tool-guide flex min-w-0 items-center gap-3">
            {tool === "gesture" ? (
              <>
                <span className="hidden shrink-0 font-medium text-[#f3efe6] @md:inline">Drag from a note</span>
                <GestureDirections profile={gestureProfile} />
              </>
            ) : (
              <>
                <span className="max-w-44 shrink-0 truncate font-medium text-[#f3efe6]" title={guide.label}>{guide.label}</span>
                {drawing && (
                  <svg className="h-6 w-16 shrink-0 rounded-lg bg-[#f3efe6]" viewBox="0 0 64 24" aria-hidden>
                    <path className="opus-ink-sample" d="M8 15 Q18 4 32 12 T56 9" pathLength="1" fill="none" strokeLinecap="round"
                      stroke={colorInHand ?? inkColor} strokeOpacity={tool === "pen" ? 1 : 0.45} strokeWidth={Math.max(1, strokeWidth * pageWidth)} />
                  </svg>
                )}
                <span className="truncate text-stone-400">
                  {drawing ? `${(strokeWidth * 210).toFixed(1)} mm`
                    : tool === "sweep_bow" ? sweepMode === "flip" ? "Drag across bowings to flip them" : `Alternate bowings, starting ${sweepMode === "paint_down" ? "down" : "up"}`
                    : guide.hint}
                </span>
              </>
            )}
          </div>
          {usesSnap && (
            <>
              <VSep />
              <button type="button" aria-pressed={snapToNote} aria-label="Snap to notes" title="Snap to notes (N)"
                onClick={onToggleSnap} className={`flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 hover:bg-white/[0.07] ${VFOCUS} ${snapToNote ? "text-[#d4af6a]" : "text-stone-400"}`}>
                <Magnet className="h-4 w-4" aria-hidden />
                {snapToNote ? "Snap on" : "Snap off"}
              </button>
            </>
          )}
        </div>,
        guideSlot
      )}

      {optionsSlot &&
        !cleaningUp &&
        toolOptions &&
        createPortal(
          <VFloatBar label="Tool options" key={tool} className={`flex min-h-12 flex-wrap items-center justify-center gap-1 ${flyout ? "invisible" : ""}`}>
            {toolOptions}
          </VFloatBar>,
          optionsSlot
        )}

      {capsuleSlot &&
        createPortal(
          <div className={`opus-viewer-fade flex h-11 items-center gap-0.5 pl-1.5 pr-1 max-sm:gap-0 max-sm:pl-1 ${CAPSULE}`}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={layerMenuOpen}
              aria-label={`Writing on ${layerName}${temporary ? ". Temporary, not saved" : ""}. Choose another layer`}
              title={temporary ? "Temporary marks. Export the PDF to keep a copy." : `Writing on ${layerName}${partName ? ` in ${partName}` : ""}`}
              onClick={onToggleLayerMenu}
              className={`flex h-9 min-w-0 items-center gap-2 rounded-full px-2.5 transition-colors duration-150 cursor-pointer max-sm:gap-1.5 max-sm:px-2 ${VFOCUS} ${
                layerMenuOpen ? "bg-white/[0.12]" : "hover:bg-white/[0.07]"
              }`}
            >
              <LayersIcon className="h-4 w-4 shrink-0 text-[#d4af6a]" aria-hidden />
              <span className={`min-w-0 max-w-28 truncate text-left text-[13px] font-medium leading-tight text-stone-100 lg:max-w-44 max-md:max-w-[72px] ${dirty || savingPage || showExport ? "max-sm:hidden" : ""}`}>
                {partName ?? (temporary ? "Temporary" : layerName)}
                {temporary && <span className="block text-xs font-normal text-[#d4af6a] max-sm:hidden">Not saved</span>}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden />
            </button>
            {layerMenuOpen && (
              <VMenu label="Layer you are writing on" className="left-0 w-72 max-sm:fixed max-sm:inset-x-2 max-sm:top-[60px] max-sm:mt-0 max-sm:w-auto">
                <p className="px-3 pb-1 pt-1.5 text-xs text-stone-400">Your marks go on</p>
                {ownedLayers.map((l) => (
                  <VMenuRow
                    key={l.id}
                    checked={l.id === activeEditLayerId}
                    icon={l.photo ? <Camera className="h-4 w-4" aria-hidden /> : <LayersIcon className="h-4 w-4" aria-hidden />}
                    onClick={() => onChangeActiveEditLayer(l.id)}
                  >
                    {l.title}
                  </VMenuRow>
                ))}
                {allowScratch && (
                  <VMenuRow
                    checked={activeEditLayerId === "scratch"}
                    icon={<LayersIcon className="h-4 w-4" aria-hidden />}
                    hint="not saved"
                    onClick={() => onChangeActiveEditLayer("scratch")}
                  >
                    Scratch layer
                  </VMenuRow>
                )}
                <VRule />
                {onNewLayer && (
                  <VMenuRow icon={<Plus className="h-4 w-4" aria-hidden />} onClick={onNewLayer}>
                    New layer
                  </VMenuRow>
                )}
                {onPhoto && (
                  <VMenuRow icon={<Camera className="h-4 w-4" aria-hidden />} onClick={onPhoto}>
                    Add rehearsal photos
                  </VMenuRow>
                )}
                {!layersOpen && (
                  <VMenuRow
                    icon={<LayersIcon className="h-4 w-4" aria-hidden />}
                    onClick={() => {
                      onToggleLayerMenu();
                      onToggleLayers();
                    }}
                  >
                    See all layers
                  </VMenuRow>
                )}
                {signedOut && (
                  <p className="px-3 pb-1.5 pt-1 text-xs leading-relaxed text-amber-200">
                    Without signing in, your marks are gone when you close the score.{" "}
                    <a href="/studio" target="_blank" rel="noreferrer" className={`rounded font-medium underline underline-offset-2 hover:text-amber-100 ${VFOCUS}`}>
                      Sign in
                    </a>
                  </p>
                )}
              </VMenu>
            )}
            <span className="max-sm:hidden">
              <VSep />
            </span>
            <VIcon label="Undo" hint="Undo (⌘Z)" onClick={onUndo} disabled={!canUndo} className="max-md:!w-8">
              <Undo2 className="h-4 w-4" aria-hidden />
            </VIcon>
            <VIcon label="Redo" hint="Redo (⌘⇧Z)" onClick={onRedo} disabled={!canRedo} className="max-md:!w-8">
              <Redo2 className="h-4 w-4" aria-hidden />
            </VIcon>
            {showExport && (
              <VButton kind="primary" onClick={onExport} disabled={exporting} title="Export this PDF with your marks" aria-label="Export this PDF with your marks" className={`max-lg:!px-2.5 ${dirty && !signedOut ? "max-md:hidden" : ""}`}>
                <Download className="h-4 w-4" aria-hidden />
                <span className="max-xl:hidden">{exporting ? "Exporting…" : "Export PDF"}</span>
              </VButton>
            )}
            {!signedOut && (!temporary || dirty) && (
              <VButton
                kind={dirty || savingPage ? "primary" : "quiet"}
                onClick={onSavePage}
                title={temporary ? "Save other layers. Export this PDF to keep temporary marks." : "Save marks on all edited layers"}
                disabled={savingPage || !canSavePage}
                className={`max-sm:!px-3 ${dirty || savingPage ? "" : "max-sm:hidden"}`}
              >
                {savingPage && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
                <span>
                  {savingPage ? "Saving…" : temporary ? "Save layers" : dirty ? "Save" : "Saved"}
                  {dirty && !temporary && !savingPage && unsavedPages > 1 && <span className="max-lg:hidden"> {unsavedPages} pages</span>}
                </span>
              </VButton>
            )}
            <VButton kind="soft" onClick={onDone} title="Finish editing and return to reading (Esc)" className="max-md:!px-3">
              Done
            </VButton>
          </div>,
          capsuleSlot
        )}
    </div>
  );
}

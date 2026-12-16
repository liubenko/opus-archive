"use client";

import { useEffect, useRef, useState } from "react";
import {
  BrushCleaning,
  Hand,
  MousePointer2,
  PenTool,
  Highlighter,
  Eraser,
  Magnet,
  Undo2,
  Redo2,
  Save,
  Loader2,
  ChevronDown,
  Square,
  Sparkles,
  Stamp,
  MoveHorizontal,
  Copy,
  Trash2,
  ArrowLeftRight,
  Wand2,
  Volume2,
  VolumeX,
  Check,
  Brain,
  ScanSearch,
  Paintbrush,
  Keyboard,
  Layers as LayersIcon,
  Glasses,
} from "lucide-react";
import {
  DYNAMIC_FONT_FAMILY,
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

export type PdfGestureProfile = "strings" | "piano";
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
}

interface ScorePdfToolbarProps {
  /** Shown as a floating pill over the score instead of a full-width row. */
  floating?: boolean;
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
  snapToNote: boolean;
  onToggleSnap: () => void;
  detectedNoteCount: number | null;
  inkColor: string;
  onChangeInkColor: (hex: string) => void;
  markStyle: MarkStyle;
  onChangeMarkStyle: (style: MarkStyle) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  activeEditLayerId: number | "scratch";
  ownedLayers: OwnedLayerOption[];
  onChangeActiveEditLayer: (val: number | "scratch") => void;
  canSavePage: boolean;
  savingPage: boolean;
  canonicalPage: number;
  /** Unsaved pages on the layer; more than one are saved together */
  unsavedPages: number;
  onSavePage: () => void;
  selectedCount: number;
  selectedHasBowings: boolean;
  /** Opens the finder for printed slurs, fingerings and bowings */
  onCleanUp: () => void;
  onFlipSelectedBowings: () => void;
  /** Set when the selection has printed signs made from pencil */
  onSelectedToPencil?: () => void;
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

const SWEEP_MODES: { id: PdfSweepMode; label: string; hint: string }[] = [
  { id: "flip", label: "Flip", hint: "Drag across bowings to reverse each ⊓ ↔ ∨" },
  { id: "paint_down", label: "Paint ⊓∨", hint: "Drag across notes to add alternating bowings, down-bow first" },
  { id: "paint_up", label: "Paint ∨⊓", hint: "Drag across notes to add alternating bowings, up-bow first" },
];

const GESTURE_PROFILES: { id: PdfGestureProfile; label: string; hint: string }[] = [
  { id: "strings", label: "Strings", hint: "Drag ↓ down-bow ⊓ · ↑ up-bow ∨ · → fingers 1–4 · ← thumb ϙ" },
  { id: "piano", label: "Piano", hint: "Drag → right-hand 1–5 · ← left-hand 1–5 · ↓ Ped. · ↑ release ✳" },
];

/** Keyboard shortcuts handled by ScorePdfPreviewModal (and "?" here). */
const SHORTCUTS: { keys: string; label: string; beta?: boolean }[] = [
  { keys: "V", label: "Select" },
  { keys: "P", label: "Pen" },
  { keys: "H", label: "Highlighter" },
  { keys: "E", label: "Eraser" },
  { keys: "G", label: "Gesture: bowings & fingerings" },
  { keys: "W", label: "Bowing sweep (flip / paint)" },
  { keys: "S", label: "Slur" },
  { keys: "M", label: "Mask printed marks" },
  { keys: "N", label: "Snap to notes on/off" },
  { keys: "L", label: "Layers panel" },
  { keys: "⌘Z / ⌘⇧Z", label: "Undo / redo" },
  { keys: "⌘D", label: "Duplicate selection" },
  { keys: "⌫", label: "Delete selection" },
  { keys: "← →", label: "Previous / next page" },
  { keys: "⌘+ / ⌘− / ⌘0", label: "Zoom in / out / reset" },
  { keys: "F", label: "Whole-page fingering suggestions", beta: true },
  { keys: "A", label: "Hear note pitches", beta: true },
  { keys: "?", label: "Show this list" },
];

/** Small authored slur arc (no Lucide equivalent). */
function SlurIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden="true">
      <path d="M2 11.5C4.5 5.5 11.5 5.5 14 11.5" />
    </svg>
  );
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af6a]/70 focus-visible:ring-offset-1 focus-visible:ring-offset-[#1c1915]";

/** One visual rule for every tool: only the active tool is filled gold. */
function toolClass(active: boolean, extra = "") {
  return `inline-flex items-center justify-center gap-1.5 h-7 min-w-7 px-1.5 text-xs font-medium cursor-pointer transition-colors ${FOCUS_RING} ${
    active ? "bg-[#d4af6a] text-stone-950" : "text-stone-300 hover:bg-stone-800 hover:text-stone-50"
  } ${extra}`;
}

/** Chevron half of a split tool button: opens that tool's options. */
function chevronClass(active: boolean, open: boolean) {
  return `inline-flex items-center justify-center h-7 w-5 cursor-pointer transition-colors ${FOCUS_RING} ${
    active
      ? "bg-[#d4af6a] text-stone-950 border-l border-stone-950/20 hover:bg-[#c19c55]"
      : open
        ? "bg-stone-800 text-stone-50"
        : "text-stone-400 hover:bg-stone-800 hover:text-stone-50"
  }`;
}

/** Settings toggles (snap, pitch audio): outlined, never filled, so they don't read as the active tool. */
function toggleClass(on: boolean) {
  return `inline-flex items-center gap-1.5 h-7 px-2 rounded-md border text-xs font-medium cursor-pointer transition-colors ${FOCUS_RING} ${
    on
      ? "border-[#d4af6a]/60 bg-[#d4af6a]/10 text-[#e3c27d] hover:bg-[#d4af6a]/15"
      : "border-stone-700 text-stone-500 hover:text-stone-200 hover:border-stone-600"
  }`;
}

/** A stamp drawn on a paper chip, in the colour and font it will have on the score. */
function StampPreview({ preset, color, font }: { preset: ScoreStampPreset; color: string; font: string }) {
  const base = "h-9 rounded-md bg-[#f3efe6] flex items-center justify-center overflow-hidden";
  if (preset.type === "eyeglasses") {
    return (
      <span className={base} aria-hidden="true">
        <Glasses className="w-5 h-5" style={{ color }} />
      </span>
    );
  }
  if (preset.type === "rehearsal") {
    return (
      <span className={base} aria-hidden="true">
        <span className="px-1.5 border-[1.5px] rounded-sm text-[13px] font-bold leading-5" style={{ color, borderColor: color, fontFamily: font }}>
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
        className="font-bold leading-none whitespace-nowrap"
        style={{
          color,
          fontFamily: isDynamic ? DYNAMIC_FONT_FAMILY : isAccidental ? "Georgia, Cambria, serif" : font,
          fontStyle: italic ? "italic" : "normal",
          fontSize: isDynamic ? 19 : isAccidental ? 18 : long ? 11.5 : 14,
        }}
      >
        {preset.symbol}
      </span>
    </span>
  );
}

const SPANNER_TOOLS: {
  id: PdfToolMode;
  short: string;
  label: string;
  hint: string;
}[] = [
  { id: "crescendo", short: "< Cresc.", label: "Crescendo Hairpin (<)", hint: "Drag left → right" },
  { id: "decrescendo", short: "> Dim.", label: "Decrescendo Hairpin (>)", hint: "Drag left → right" },
  { id: "string_span", short: "sul —┐", label: "String / Position Line", hint: "Dashed continuation bracket" },
  { id: "shift", short: "↗ Shift", label: "Shift / Glissando Guide", hint: "Snaps between 2 noteheads" },
  { id: "cut_box", short: "✕ Cut Box", label: "Orchestral Cut Box", hint: "Drag over cut bars" },
];

export function ScorePdfToolbar({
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
  snapToNote,
  onToggleSnap,
  detectedNoteCount,
  inkColor,
  onChangeInkColor,
  markStyle,
  onChangeMarkStyle,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  activeEditLayerId,
  ownedLayers,
  onChangeActiveEditLayer,
  canSavePage,
  savingPage,
  canonicalPage,
  unsavedPages,
  onSavePage,
  selectedCount,
  selectedHasBowings,
  onCleanUp,
  onFlipSelectedBowings,
  onSelectedToPencil,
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
  floating = false,
}: ScorePdfToolbarProps) {
  type PopoverId = "stamps" | "spanners" | "color" | "fingerings" | "gesture" | "bowings" | "shortcuts";
  const [openPopover, setOpenPopover] = useState<PopoverId | null>(null);
  // Popovers live outside the horizontally-scrollable row (so they aren't clipped);
  // anchor each one under the control that opened it.
  const [popoverLeft, setPopoverLeft] = useState(16);
  const [popoverAlignRight, setPopoverAlignRight] = useState(false);
  function togglePopover(id: PopoverId, e: React.MouseEvent<HTMLElement>) {
    if (openPopover === id) {
      setOpenPopover(null);
      return;
    }
    const bar = barRef.current?.getBoundingClientRect();
    const btn = e.currentTarget.getBoundingClientRect();
    if (bar) {
      const fromLeft = btn.left - bar.left;
      // Right-hand controls open their popover right-aligned to the control
      const alignRight = fromLeft > bar.width * 0.55;
      setPopoverAlignRight(alignRight);
      setPopoverLeft(alignRight ? Math.max(8, bar.right - btn.right) : Math.max(8, fromLeft));
    }
    setOpenPopover(id);
  }
  const popoverPos = popoverAlignRight ? { right: popoverLeft } : { left: popoverLeft };
  const markFont = markFontFamily(markStyle);
  const activeSweep = SWEEP_MODES.find((m) => m.id === sweepMode) ?? SWEEP_MODES[0];
  const activeProfile = GESTURE_PROFILES.find((g) => g.id === gestureProfile) ?? GESTURE_PROFILES[0];
  const [stampTab, setStampTab] = useState<StampCategory>("strings");
  const [customStampText, setCustomStampText] = useState("");
  const [customRehearsal, setCustomRehearsal] = useState("A");
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openPopover) return;
    function onDown(e: MouseEvent) {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    }
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [openPopover]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.key === "?") {
        setPopoverAlignRight(true);
        setPopoverLeft(8);
        setOpenPopover((p) => (p === "shortcuts" ? null : "shortcuts"));
      } else if (e.key === "Escape" && openPopover) {
        // Close just the menu; don't let the viewer treat this Escape as "close score"
        e.stopPropagation();
        setOpenPopover(null);
      }
    }
    // Capture phase so this runs before the viewer's own window keydown handler
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openPopover]);

  const isSpannerActive = SPANNER_TOOLS.some((s) => s.id === tool);
  const activeSpanner = SPANNER_TOOLS.find((s) => s.id === tool);

  const visibleStamps = SCORE_STAMP_PRESETS.filter((s) => s.category === stampTab);

  return (
    <div
      ref={barRef}
      className={
        floating
          ? "@container relative w-[920px] max-w-full px-2 py-1.5 rounded-2xl bg-[#1c1915]/95 backdrop-blur-md border border-stone-700/90 shadow-[0_14px_40px_-10px_rgba(0,0,0,0.8)]"
          : "@container relative px-3 py-1.5 bg-[#1c1915] border-b border-stone-800/90 shrink-0"
      }
    >
      <div
        role="toolbar"
        aria-label="Score markup tools"
        className="flex items-center justify-between gap-3 overflow-x-auto no-scrollbar"
      >
        {/* Left: tools. Generic drawing tools (icons everyone knows), then notation tools (labelled). */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-stone-900/80 border border-stone-800">
            {(
              [
                { id: "select", label: "Select, move & duplicate", key: "V", Icon: MousePointer2 },
                { id: "pen", label: "Pen", key: "P", Icon: PenTool },
                { id: "highlighter", label: "Highlighter", key: "H", Icon: Highlighter },
              ] as const
            ).map(({ id, label, key, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onSelectTool(id);
                  setOpenPopover(null);
                }}
                title={`${label} (${key})`}
                aria-label={label}
                aria-pressed={tool === id}
                className={toolClass(tool === id, "rounded-md")}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                onSelectTool("eraser");
                setOpenPopover(null);
              }}
              title="Eraser (E)"
              aria-label="Eraser"
              aria-pressed={tool === "eraser"}
              className={`inline-flex items-center justify-center h-7 min-w-7 px-1.5 rounded-md cursor-pointer transition-colors ${FOCUS_RING} ${
                tool === "eraser"
                  ? "bg-rose-500 text-white"
                  : "text-stone-300 hover:bg-stone-800 hover:text-stone-50"
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-stone-900/80 border border-stone-800">
            {/* Gesture: one drag places a bowing or fingering; chevron picks Strings / Piano */}
            <div className="inline-flex items-center rounded-md overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  onSelectTool("gesture");
                  setOpenPopover(null);
                }}
                title={`Gesture (G): ${activeProfile.hint}`}
                aria-pressed={tool === "gesture"}
                className={toolClass(tool === "gesture")}
              >
                <Hand className="w-3.5 h-3.5" />
                <span className="hidden @min-[940px]:inline">Gesture</span>
                {gestureProfile === "piano" && <span className="text-[10px] opacity-75">Piano</span>}
              </button>
              <button
                type="button"
                onClick={(e) => togglePopover("gesture", e)}
                title="Gesture options: Strings or Piano"
                aria-label="Gesture options"
                aria-haspopup="menu"
                aria-expanded={openPopover === "gesture"}
                className={chevronClass(tool === "gesture", openPopover === "gesture")}
              >
                <ChevronDown className="w-3 h-3" />
              </button>
            </div>

            {/* Bowing sweep: flip existing or paint alternating; chevron shows the modes */}
            <div className="inline-flex items-center rounded-md overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  onSelectTool("sweep_bow");
                  setOpenPopover(null);
                }}
                title={`Bowing sweep (W): ${activeSweep.hint}`}
                aria-pressed={tool === "sweep_bow"}
                className={toolClass(tool === "sweep_bow")}
              >
                {sweepMode === "flip" ? (
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                ) : (
                  <Paintbrush className="w-3.5 h-3.5" />
                )}
                <span className="hidden @min-[940px]:inline">{activeSweep.label}</span>
              </button>
              <button
                type="button"
                onClick={(e) => togglePopover("bowings", e)}
                title="Bowing sweep modes"
                aria-label="Bowing sweep modes"
                aria-haspopup="menu"
                aria-expanded={openPopover === "bowings"}
                className={chevronClass(tool === "sweep_bow", openPopover === "bowings")}
              >
                <ChevronDown className="w-3 h-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onSelectTool("slur");
                setOpenPopover(null);
              }}
              title="Slur (S): drag between noteheads; click a slur to bend or flip it"
              aria-pressed={tool === "slur"}
              className={toolClass(tool === "slur", "rounded-md")}
            >
              <SlurIcon className="w-3.5 h-3.5" />
              <span className="hidden @min-[940px]:inline">Slur</span>
            </button>

            <button
              type="button"
              onClick={(e) => togglePopover("spanners", e)}
              title="Lines: hairpins, string / position lines, shifts, cut boxes"
              aria-pressed={isSpannerActive}
              aria-haspopup="menu"
              aria-expanded={openPopover === "spanners"}
              className={toolClass(
                isSpannerActive,
                `rounded-md ${!isSpannerActive && openPopover === "spanners" ? "bg-stone-800 text-stone-50" : ""}`
              )}
            >
              <MoveHorizontal className="w-3.5 h-3.5" />
              <span className="hidden @min-[940px]:inline">{activeSpanner ? activeSpanner.short : "Lines"}</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            <button
              type="button"
              onClick={(e) => togglePopover("stamps", e)}
              title="Symbols: string & bow marks, dynamics, accidentals, rehearsal boxes"
              aria-pressed={tool === "stamp"}
              aria-haspopup="menu"
              aria-expanded={openPopover === "stamps"}
              className={toolClass(
                tool === "stamp",
                `rounded-md ${tool !== "stamp" && openPopover === "stamps" ? "bg-stone-800 text-stone-50" : ""}`
              )}
            >
              <Stamp className="w-3.5 h-3.5" />
              <span className="hidden @min-[940px]:inline">{tool === "stamp" ? activeStamp.symbol : "Symbols"}</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectTool("whiteout");
                setOpenPopover(null);
              }}
              title="Mask (M): drag to cover printed bowings or fingerings you don't want"
              aria-pressed={tool === "whiteout"}
              className={toolClass(tool === "whiteout", "rounded-md")}
            >
              <Square className="w-3.5 h-3.5" />
              <span className="hidden @min-[940px]:inline">Mask</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpenPopover(null);
                onCleanUp();
              }}
              title="Clean up: find the printed slurs, fingerings and bowings and take them off"
              className={toolClass(false, "rounded-md")}
            >
              <BrushCleaning className="w-3.5 h-3.5" />
              <span className="hidden @min-[940px]:inline">Clean up</span>
            </button>
          </div>
        </div>

        {/* Right: selection actions, settings, history, target layer */}
        <div className="flex items-center gap-1.5 shrink-0">
          {selectedCount > 0 && (
            <div className="inline-flex items-center gap-0.5 h-7 pl-2 pr-0.5 rounded-md border border-stone-700 bg-stone-900 text-[11px] text-stone-300">
              <span className="pr-1 tabular-nums">{selectedCount} selected</span>
              {selectedHasBowings && (
                <button
                  type="button"
                  onClick={onFlipSelectedBowings}
                  title="Reverse every selected bowing (⊓ ↔ ∨)"
                  className={`inline-flex items-center gap-1 h-6 px-1.5 rounded text-stone-200 hover:bg-stone-800 cursor-pointer ${FOCUS_RING}`}
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  Flip
                </button>
              )}
              {onSelectedToPencil && (
                <button
                  type="button"
                  onClick={onSelectedToPencil}
                  title="Show the handwriting this sign was made from instead"
                  className={`inline-flex items-center h-6 px-1.5 rounded text-stone-200 hover:bg-stone-800 cursor-pointer ${FOCUS_RING}`}
                >
                  Back to pencil
                </button>
              )}
              <button
                type="button"
                onClick={onDuplicateSelected}
                title="Duplicate selection (⌘D)"
                aria-label="Duplicate selection"
                className={`inline-flex items-center justify-center h-6 w-6 rounded text-stone-200 hover:bg-stone-800 cursor-pointer ${FOCUS_RING}`}
              >
                <Copy className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onDeleteSelected}
                title="Delete selection (⌫)"
                aria-label="Delete selection"
                className={`inline-flex items-center justify-center h-6 w-6 rounded text-rose-300 hover:bg-rose-900/60 cursor-pointer ${FOCUS_RING}`}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Fingering suggestions + pitch audio (admin-only beta) */}
          {noteRecognitionBetaEnabled && (
            <>
              <button
                type="button"
                onClick={(e) => togglePopover("fingerings", e)}
                title="Cello fingering suggestions (F): for a passage or the whole page"
                aria-haspopup="menu"
                aria-expanded={openPopover === "fingerings"}
                className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-md border text-xs font-medium cursor-pointer transition-colors ${FOCUS_RING} ${
                  showWholePageSuggestions || tool === "suggest_range" || activeSuggestionCount > 0 || openPopover === "fingerings"
                    ? "bg-emerald-950/80 border-emerald-600/70 text-emerald-300"
                    : "border-stone-700 text-stone-300 hover:bg-stone-800"
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span className="hidden @min-[940px]:inline">Suggest</span>
                {activeSuggestionCount > 0 && (
                  <span className="text-[10px] px-1 rounded bg-emerald-500/25 text-emerald-200 tabular-nums">
                    {activeSuggestionCount}
                  </span>
                )}
                <ChevronDown className="w-3 h-3 opacity-70" />
              </button>
              <button
                type="button"
                onClick={onToggleAudioPitchPreview}
                title={audioPitchPreview ? "Note pitches play on hover (A) — click to mute" : "Hear note pitches on hover (A)"}
                aria-label="Hear note pitches"
                aria-pressed={audioPitchPreview}
                className={`${toggleClass(audioPitchPreview)} px-1.5`}
              >
                {audioPitchPreview ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onToggleSnap}
            title={`${snapToNote ? "Snapping marks to noteheads" : "Snap to notes is off"} (N)${
              snapToNote && detectedNoteCount !== null
                ? ` · ${detectedNoteCount} noteheads found on this page`
                : ""
            }`}
            aria-pressed={snapToNote}
            className={toggleClass(snapToNote)}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>Snap</span>
          </button>

          <button
            type="button"
            onClick={(e) => togglePopover("color", e)}
            title="Ink, colours & font"
            aria-label="Ink, colours and font"
            aria-haspopup="menu"
            aria-expanded={openPopover === "color"}
            className={`inline-flex items-center gap-1 h-7 px-1.5 rounded-md border border-stone-700 hover:bg-stone-800 cursor-pointer ${FOCUS_RING}`}
          >
            <span
              className="w-3.5 h-3.5 rounded-full border border-white/60"
              style={{ backgroundColor: inkColor }}
            />
            <ChevronDown className="w-3 h-3 text-stone-400" />
          </button>

          <div className="inline-flex items-center h-7 rounded-md overflow-hidden border border-stone-700">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (⌘Z)"
              aria-label="Undo"
              className={`inline-flex items-center justify-center h-full w-7 text-stone-300 hover:bg-stone-800 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default ${FOCUS_RING}`}
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (⌘⇧Z)"
              aria-label="Redo"
              className={`inline-flex items-center justify-center h-full w-7 text-stone-300 hover:bg-stone-800 border-l border-stone-700 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default ${FOCUS_RING}`}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Where new marks go */}
          <label
            className="inline-flex items-center gap-1.5 h-7 pl-2 rounded-md border border-stone-700 text-xs text-stone-400 focus-within:ring-2 focus-within:ring-[#d4af6a]/70"
            title="Layer your new marks are drawn on"
          >
            <LayersIcon className="w-3.5 h-3.5 text-stone-500" aria-hidden="true" />
            <span className="sr-only">Drawing on layer</span>
            <select
              value={activeEditLayerId}
              onChange={(e) =>
                onChangeActiveEditLayer(
                  e.target.value === "scratch" ? "scratch" : Number(e.target.value)
                )
              }
              className="h-full pr-1.5 max-w-[150px] bg-transparent text-xs text-stone-200 truncate cursor-pointer focus:outline-none"
            >
              <option value="scratch">Scratch layer</option>
              {ownedLayers.map((ol) => (
                <option key={ol.id} value={ol.id}>
                  {ol.title}
                </option>
              ))}
            </select>
          </label>

          {activeEditLayerId !== "scratch" && (
            <button
              type="button"
              onClick={onSavePage}
              disabled={savingPage || !canSavePage}
              className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer ${FOCUS_RING}`}
            >
              {savingPage ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
              {unsavedPages > 1 ? `Save ${unsavedPages} pages` : `Save p.${canonicalPage}`}
            </button>
          )}

          <button
            type="button"
            onClick={(e) => togglePopover("shortcuts", e)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            aria-expanded={openPopover === "shortcuts"}
            className={`inline-flex items-center justify-center h-7 w-7 rounded-md cursor-pointer transition-colors ${FOCUS_RING} ${
              openPopover === "shortcuts" ? "bg-stone-800 text-stone-50" : "text-stone-400 hover:bg-stone-800 hover:text-stone-50"
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ---- Floating Popover: Gesture profile ---- */}
      {openPopover === "gesture" && (
        <div role="menu" style={popoverPos} className="absolute top-full mt-1.5 z-50 w-80 rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-1.5">
          {GESTURE_PROFILES.map((g) => (
            <button
              key={g.id}
              type="button"
              role="menuitemradio"
              aria-checked={gestureProfile === g.id}
              onClick={() => {
                onChangeGestureProfile(g.id);
                onSelectTool("gesture");
                setOpenPopover(null);
              }}
              className={`w-full flex items-start gap-2 px-2.5 py-2 rounded-lg text-left cursor-pointer transition-colors ${FOCUS_RING} ${
                gestureProfile === g.id ? "bg-[#d4af6a]/15 text-[#f3efe6]" : "text-stone-200 hover:bg-stone-800"
              }`}
            >
              <Check className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${gestureProfile === g.id ? "text-[#d4af6a]" : "opacity-0"}`} />
              <span>
                <span className="block text-xs font-semibold">{g.label}</span>
                <span className="block text-[11px] text-stone-400 leading-snug">{g.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {/* ---- Floating Popover: Bowing sweep modes ---- */}
      {openPopover === "bowings" && (
        <div role="menu" style={popoverPos} className="absolute top-full mt-1.5 z-50 w-80 rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-1.5">
          {SWEEP_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="menuitemradio"
              aria-checked={sweepMode === m.id}
              onClick={() => {
                onChangeSweepMode(m.id);
                onSelectTool("sweep_bow");
                setOpenPopover(null);
              }}
              className={`w-full flex items-start gap-2 px-2.5 py-2 rounded-lg text-left cursor-pointer transition-colors ${FOCUS_RING} ${
                sweepMode === m.id ? "bg-[#d4af6a]/15 text-[#f3efe6]" : "text-stone-200 hover:bg-stone-800"
              }`}
            >
              <Check className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${sweepMode === m.id ? "text-[#d4af6a]" : "opacity-0"}`} />
              <span>
                <span className="block text-xs font-semibold">{m.label}</span>
                <span className="block text-[11px] text-stone-400 leading-snug">{m.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {/* ---- Floating Popover: Keyboard shortcuts ---- */}
      {openPopover === "shortcuts" && (
        <div style={popoverPos} className="absolute top-full mt-1.5 z-50 w-72 rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-3">
          <div className="text-xs font-semibold text-[#f3efe6] mb-2">Keyboard shortcuts</div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[11px]">
            {SHORTCUTS.filter((sc) => !sc.beta || noteRecognitionBetaEnabled).map((sc) => (
              <div key={sc.keys} className="contents">
                <dt>
                  <kbd className="inline-block min-w-5 px-1.5 py-0.5 rounded bg-stone-800 border border-stone-700 text-stone-200 text-center font-sans">
                    {sc.keys}
                  </kbd>
                </dt>
                <dd className="text-stone-300 self-center">{sc.label}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {/* ---- Floating Popover: Spanners ---- */}
      {openPopover === "spanners" && (
        <div role="menu" style={popoverPos} className="absolute top-full mt-1.5 z-50 w-80 rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-3 space-y-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
            Lines — drag on the score to draw
          </div>
          <div className="space-y-1">
            {SPANNER_TOOLS.map((sp) => (
              <button
                key={sp.id}
                type="button"
                onClick={() => {
                  onSelectTool(sp.id);
                  if (sp.id !== "string_span") setOpenPopover(null);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                  tool === sp.id
                    ? "bg-[#d4af6a]/20 border border-[#d4af6a]/60 text-[#f3efe6]"
                    : "bg-stone-900/70 border border-transparent hover:border-stone-700 text-stone-200"
                }`}
              >
                <div>
                  <div className="font-semibold">{sp.label}</div>
                  <div className="text-[10px] text-stone-400">{sp.hint}</div>
                </div>
                <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-stone-800 text-[#e3c27d]">
                  {sp.short}
                </span>
              </button>
            ))}
          </div>

          {tool === "string_span" && (
            <div className="pt-2 border-t border-stone-800 space-y-1.5">
              <div className="text-[10px] font-medium text-stone-400">
                String / Position Line Label
              </div>
              <div className="flex flex-wrap gap-1">
                {STRING_SPAN_LABELS.map((lbl) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => {
                      onChangeStringSpanLabel(lbl);
                      setOpenPopover(null);
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                      stringSpanLabel === lbl
                        ? "bg-[#d4af6a] text-stone-950"
                        : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---- Floating Popover: Strings-First Stamps Palette ---- */}
      {openPopover === "stamps" && (
        <div role="menu" style={popoverPos} className="absolute top-full mt-1.5 z-50 w-[340px] sm:w-[400px] max-w-[calc(100%-16px)] rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-3 space-y-3">
          {/* Category Tabs */}
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-stone-900 border border-stone-800">
            {(
              [
                { id: "strings", label: "Strings" },
                { id: "dynamics", label: "Dynamics" },
                { id: "accidentals", label: "♯ ♭ ♮" },
                { id: "rehearsal", label: "Rehearsal" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStampTab(tab.id)}
                className={`flex-1 px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                  stampTab === tab.id
                    ? "bg-[#d4af6a] text-stone-950"
                    : "text-stone-400 hover:text-stone-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Stamp Grid */}
          <div className="grid grid-cols-4 gap-1.5 max-h-72 overflow-y-auto pr-0.5">
            {visibleStamps.map((preset) => {
              const selected = tool === "stamp" && activeStamp.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  onClick={() => {
                    onSelectStamp(preset);
                    onSelectTool("stamp");
                    setOpenPopover(null);
                  }}
                  className={`p-1 rounded-lg border text-center transition-colors cursor-pointer flex flex-col items-stretch gap-1 ${FOCUS_RING} ${
                    selected
                      ? "border-[#d4af6a] bg-[#d4af6a]/10"
                      : "border-stone-800 bg-stone-900/80 hover:border-stone-600"
                  }`}
                >
                  <StampPreview preset={preset} color={newMarkColor(preset.type, markStyle, inkColor)} font={markFont} />
                  <span className="text-[10px] leading-tight text-stone-400 line-clamp-2 min-h-[2lh] px-0.5">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Custom Text / Rehearsal Box Quick Entry */}
          <div className="pt-2 border-t border-stone-800 grid grid-cols-2 gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customStampText.trim()) return;
                onSelectStamp({
                  id: `custom-${customStampText.trim()}`,
                  category: "rehearsal",
                  type: "text",
                  symbol: customStampText.trim(),
                  label: "Custom Text",
                  defaultColor: inkColor,
                  placement: "exact",
                });
                onSelectTool("stamp");
                setOpenPopover(null);
              }}
              className="flex gap-1"
            >
              <input
                type="text"
                value={customStampText}
                onChange={(e) => setCustomStampText(e.target.value)}
                placeholder="Custom text..."
                className="w-full px-2 py-1 rounded bg-stone-900 border border-stone-700 text-[11px] text-stone-100"
              />
              <button
                type="submit"
                className="px-2 py-1 rounded bg-stone-800 hover:bg-stone-700 text-[11px] font-medium text-[#e3c27d] cursor-pointer"
              >
                Use
              </button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = customRehearsal.trim() || "A";
                onSelectStamp({
                  id: `reh-box-${val}`,
                  category: "rehearsal",
                  type: "rehearsal",
                  symbol: val,
                  label: `Rehearsal [${val}]`,
                  defaultColor: "#1c1917",
                  placement: "exact",
                });
                onSelectTool("stamp");
                setOpenPopover(null);
              }}
              className="flex gap-1"
            >
              <input
                type="text"
                value={customRehearsal}
                onChange={(e) => setCustomRehearsal(e.target.value)}
                placeholder="[A] / [14]"
                className="w-full px-2 py-1 rounded bg-stone-900 border border-stone-700 text-[11px] font-mono text-stone-100"
              />
              <button
                type="submit"
                className="px-2 py-1 rounded bg-stone-800 hover:bg-stone-700 text-[11px] font-medium text-[#e3c27d] cursor-pointer shrink-0"
              >
                [Box]
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ---- Floating Popover: Cello Algorithmic Fingering Suggestions (Admin Beta) ---- */}
      {noteRecognitionBetaEnabled && openPopover === "fingerings" && (
        <div style={popoverPos} className="absolute top-full mt-1.5 z-50 w-[330px] max-w-[calc(100%-16px)] rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-3 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
              <Wand2 className="w-3.5 h-3.5" />
              Cello Fingering Engine
            </div>
            <span className="text-[10px] text-stone-400">
              Hybrid Local + AI Vision
            </span>
          </div>

          {/* Scope Triggers: Passage vs Whole Page */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onSelectTool("suggest_range");
                setOpenPopover(null);
              }}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                tool === "suggest_range"
                  ? "bg-emerald-600 border-emerald-500 text-white"
                  : "bg-stone-900 border-stone-700 hover:border-emerald-600/70 text-stone-200"
              }`}
            >
              <ScanSearch className="w-3.5 h-3.5" />
              <span>Select Passage</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleWholePageSuggestions();
                setOpenPopover(null);
              }}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                showWholePageSuggestions
                  ? "bg-emerald-600 border-emerald-500 text-white"
                  : "bg-stone-900 border-stone-700 hover:border-emerald-600/70 text-stone-200"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{showWholePageSuggestions ? "Whole Page: ON" : "Whole Page"}</span>
            </button>
          </div>

          {/* Optional AI Vision Verification for Selected Passage */}
          <button
            type="button"
            disabled={aiReadingPassage}
            onClick={() => {
              if (canAiVerifySelection) {
                onAiVerifyPassage();
                setOpenPopover(null);
              } else {
                onSelectTool("suggest_range");
                setOpenPopover(null);
              }
            }}
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-amber-950/70 hover:bg-amber-900/70 border border-amber-600/70 text-[#e3c27d] text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
          >
            {aiReadingPassage ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {aiReadingPassage
                ? "AI Vision reading passage..."
                : canAiVerifySelection
                  ? "AI Verify Selected Passage (Sends Crop Only)"
                  : "Select a Passage to AI-Verify Pitches & Slurs"}
            </span>
          </button>

          <p className="text-[10.5px] text-stone-400 leading-snug">
            Local CV snaps instantly. For messy 19th-c. scans or tricky accidentals, drag a passage and click <strong className="text-[#e3c27d]">AI Verify</strong> — only that cropped strip is read. Hover + <kbd className="px-1 rounded bg-stone-800 text-stone-300">Alt+↑/↓</kbd> nudges any pitch.
          </p>

          {/* Style Presets */}
          <div className="space-y-1.5 pt-2 border-t border-stone-800">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
              Ergonomic Style Profile
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {learnedSamplesCount > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectCelloPreset("learned")}
                  className={`px-2 py-1.5 rounded-lg border text-left text-[11px] cursor-pointer transition-colors ${
                    celloPreset === "learned"
                      ? "bg-emerald-950/80 border-emerald-500 text-emerald-200"
                      : "bg-stone-900/80 border-stone-800 hover:border-stone-600 text-stone-300"
                  }`}
                >
                  <div className="font-semibold flex items-center gap-1">
                    <Brain className="w-3 h-3 text-emerald-400" />
                    My Learned Style
                  </div>
                  <div className="text-[9.5px] text-stone-400">
                    {learnedSamplesCount} notes learned
                  </div>
                </button>
              )}
              {(
                Object.entries(CELLO_STYLE_PRESETS) as [
                  Exclude<CelloStylePresetId, "learned">,
                  (typeof CELLO_STYLE_PRESETS)["orchestral"],
                ][]
              ).map(([id, meta]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectCelloPreset(id)}
                  className={`px-2 py-1.5 rounded-lg border text-left text-[11px] cursor-pointer transition-colors ${
                    celloPreset === id
                      ? "bg-emerald-950/80 border-emerald-500 text-emerald-200"
                      : "bg-stone-900/80 border-stone-800 hover:border-stone-600 text-stone-300"
                  }`}
                >
                  <div className="font-semibold">{meta.name}</div>
                  <div className="text-[9.5px] text-stone-400 line-clamp-1">
                    {meta.description}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Actions: Accept All / Learn / Clear */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-stone-800">
            {activeSuggestionCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onAcceptAllSuggestions();
                  setOpenPopover(null);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Accept All ({activeSuggestionCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onLearnFromPage();
                setOpenPopover(null);
              }}
              title="Update your adaptive cello profile from your manual fingerings on this page"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-[11px] font-medium text-[#e3c27d] cursor-pointer"
            >
              <Brain className="w-3 h-3" />
              Learn
            </button>
            {activeSuggestionCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onClearSuggestions();
                  setOpenPopover(null);
                }}
                className="px-2 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 border border-stone-700 text-[11px] text-stone-400 hover:text-stone-200 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* ---- Floating Popover: Ink, colours & font ---- */}
      {openPopover === "color" && (
        <div style={popoverPos} className="absolute top-full mt-1.5 z-50 w-[320px] max-w-[calc(100%-16px)] max-h-[70vh] overflow-y-auto rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-3 space-y-3.5">
          <section className="space-y-1.5">
            <h3 className="text-xs font-semibold text-[#f3efe6]">Ink</h3>
            <p className="text-[11px] text-stone-400 leading-snug">Pen and highlighter always use this ink.</p>
            <div className="flex items-center gap-2">
              {INK_PALETTE.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.label}
                  aria-label={`${c.label} ink`}
                  aria-pressed={inkColor === c.hex}
                  onClick={() => onChangeInkColor(c.hex)}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${FOCUS_RING} ${
                    inkColor === c.hex ? "border-white scale-110" : "border-stone-600 hover:border-stone-400"
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          </section>

          <section className="space-y-1.5 pt-3 border-t border-stone-800">
            <h3 className="text-xs font-semibold text-[#f3efe6]">Mark colours</h3>
            <div role="radiogroup" aria-label="Mark colours" className="space-y-1">
              {MARK_COLOR_MODES.map((m) => {
                const on = markStyle.colorMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => onChangeMarkStyle({ ...markStyle, colorMode: m.id })}
                    className={`w-full flex items-start gap-2 px-2 py-1.5 rounded-lg text-left cursor-pointer transition-colors ${FOCUS_RING} ${
                      on ? "bg-[#d4af6a]/15" : "hover:bg-stone-800"
                    }`}
                  >
                    <Check className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${on ? "text-[#d4af6a]" : "opacity-0"}`} />
                    <span>
                      <span className={`block text-xs font-medium ${on ? "text-[#f3efe6]" : "text-stone-200"}`}>{m.label}</span>
                      <span className="block text-[11px] text-stone-400 leading-snug">{m.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {markStyle.colorMode === "custom" && (
              <div className="mt-1 space-y-1.5 rounded-lg bg-stone-950/60 border border-stone-800 p-2">
                {MARK_CATEGORIES.map((cat) => {
                  const current = markStyle.customPalette[cat.id];
                  const setColor = (hex: string) =>
                    onChangeMarkStyle({
                      ...markStyle,
                      customPalette: { ...markStyle.customPalette, [cat.id]: hex },
                    });
                  return (
                    <div key={cat.id} className="flex items-center gap-2">
                      <span
                        className="w-12 h-6 shrink-0 rounded bg-[#f3efe6] flex items-center justify-center text-[13px] font-bold"
                        style={{ color: current, fontFamily: cat.id === "dynamics" ? DYNAMIC_FONT_FAMILY : markFont, fontStyle: cat.id === "dynamics" ? "italic" : undefined }}
                        aria-hidden="true"
                      >
                        {cat.example}
                      </span>
                      <span className="flex-1 min-w-0 text-[11px] text-stone-300 truncate">{cat.label}</span>
                      <div className="flex items-center gap-1">
                        {INK_PALETTE.map((c) => (
                          <button
                            key={c.hex}
                            type="button"
                            title={c.label}
                            aria-label={`${cat.label}: ${c.label}`}
                            aria-pressed={current === c.hex}
                            onClick={() => setColor(c.hex)}
                            className={`w-4 h-4 rounded-full border cursor-pointer ${FOCUS_RING} ${
                              current === c.hex ? "border-white ring-1 ring-white/70" : "border-stone-600"
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        ))}
                        <label
                          title="Any colour"
                          className="relative w-4 h-4 rounded-full border border-dashed border-stone-500 cursor-pointer overflow-hidden focus-within:ring-2 focus-within:ring-[#d4af6a]/70"
                        >
                          <span className="sr-only">{`${cat.label}: any colour`}</span>
                          <input
                            type="color"
                            value={current}
                            onChange={(e) => setColor(e.target.value)}
                            className="absolute inset-0 opacity-0 cursor-pointer"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-1.5 pt-3 border-t border-stone-800">
            <h3 className="text-xs font-semibold text-[#f3efe6]">Fingering & text font</h3>
            <div role="radiogroup" aria-label="Fingering and text font" className="grid grid-cols-3 gap-1.5">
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
                    className={`flex flex-col items-stretch gap-1 p-1 rounded-lg border cursor-pointer transition-colors ${FOCUS_RING} ${
                      on ? "border-[#d4af6a] bg-[#d4af6a]/10" : "border-stone-800 hover:border-stone-600"
                    }`}
                  >
                    <span
                      className="h-8 rounded bg-[#f3efe6] text-[#1c1917] flex items-center justify-center text-[15px] font-bold"
                      style={{ fontFamily: f.family }}
                      aria-hidden="true"
                    >
                      1 4 ϙ
                    </span>
                    <span className={`text-[10px] ${on ? "text-[#f3efe6]" : "text-stone-400"}`}>{f.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-stone-400 leading-snug">
              Saved in this browser. Shared layers keep their data; only how you see them changes.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}

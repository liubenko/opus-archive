"use client";

import { useEffect, useRef, useState } from "react";
import {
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
} from "lucide-react";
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
  onSavePage: () => void;
  selectedCount: number;
  selectedHasBowings: boolean;
  onFlipSelectedBowings: () => void;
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
  onSavePage,
  selectedCount,
  selectedHasBowings,
  onFlipSelectedBowings,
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
  const [openPopover, setOpenPopover] = useState<
    "stamps" | "spanners" | "color" | "fingerings" | null
  >(null);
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

  const isSpannerActive = SPANNER_TOOLS.some((s) => s.id === tool);
  const activeSpanner = SPANNER_TOOLS.find((s) => s.id === tool);

  const visibleStamps = SCORE_STAMP_PRESETS.filter((s) => s.category === stampTab);

  return (
    <div
      ref={barRef}
      className="relative px-3 py-1.5 bg-[#1c1915] border-b border-stone-800/90 shrink-0"
    >
      {/* Clean Single-Row Studio Toolbar */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        {/* Left: Core Editing Tools */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Quick Gesture (with Strings/Piano mini-toggle) */}
          <div className="inline-flex items-center rounded-md overflow-hidden border border-stone-700/80">
            <button
              type="button"
              onClick={() => {
                onSelectTool("gesture");
                setOpenPopover(null);
              }}
              title="Quick Gesture (G): Drag ↓⊓ ↑∨ →1–4 ←ϙ"
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                tool === "gesture"
                  ? "bg-[#d4af6a] text-stone-950"
                  : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              <span>Gesture</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectTool("gesture");
                onChangeGestureProfile(gestureProfile === "strings" ? "piano" : "strings");
              }}
              title="Toggle Quick Gesture profile: Strings vs Piano"
              className={`px-1.5 py-1 text-[10px] font-semibold border-l border-stone-700/70 cursor-pointer transition-colors ${
                tool === "gesture"
                  ? "bg-[#c19c55] text-stone-950 hover:bg-[#b59049]"
                  : "bg-stone-900 text-stone-400 hover:text-stone-200"
              }`}
            >
              {gestureProfile === "strings" ? "Str" : "Pno"}
            </button>
          </div>

          {/* Sweep Bowings: Flip Existing (⊓↔∨) or Paint Alternating (⊓∨ / ∨⊓) */}
          <div className="inline-flex items-center rounded-md overflow-hidden border border-stone-700/80">
            <button
              type="button"
              onClick={() => {
                onSelectTool("sweep_bow");
                setOpenPopover(null);
              }}
              title={
                sweepMode === "flip"
                  ? "Sweep Flip (W): Drag across existing bowings to reverse every ⊓ ↔ ∨"
                  : "Sweep Paint (W): Drag across notes to stamp alternating bowings"
              }
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium cursor-pointer transition-colors ${
                tool === "sweep_bow"
                  ? "bg-[#d4af6a] text-stone-950"
                  : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
              }`}
            >
              {sweepMode === "flip" ? (
                <ArrowLeftRight className="w-3 h-3" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              <span>{sweepMode === "flip" ? "Flip ⊓↔∨" : "Sweep"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectTool("sweep_bow");
                const next: PdfSweepMode =
                  sweepMode === "flip"
                    ? "paint_down"
                    : sweepMode === "paint_down"
                      ? "paint_up"
                      : "flip";
                onChangeSweepMode(next);
              }}
              title="Cycle sweep mode: Flip existing (⊓↔∨) → Paint Down-first (⊓∨) → Paint Up-first (∨⊓)"
              className={`px-1.5 py-1 text-[10px] font-mono font-bold border-l border-stone-700/70 cursor-pointer ${
                tool === "sweep_bow"
                  ? "bg-[#c19c55] text-stone-950"
                  : "bg-stone-900 text-stone-400 hover:text-stone-200"
              }`}
            >
              {sweepMode === "flip" ? "↔" : sweepMode === "paint_down" ? "⊓∨" : "∨⊓"}
            </button>
          </div>

          {/* Slur */}
          <button
            type="button"
            onClick={() => {
              onSelectTool("slur");
              setOpenPopover(null);
            }}
            title="Slur (S): Drag between noteheads; click to bend/flip curve"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              tool === "slur"
                ? "bg-[#d4af6a] text-stone-950"
                : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
            }`}
          >
            <span>⌒ Slur</span>
          </button>

          {/* Spanners Popover Trigger */}
          <button
            type="button"
            onClick={() =>
              setOpenPopover((p) => (p === "spanners" ? null : "spanners"))
            }
            title="Spanners: Hairpins (< >), Dashed String Lines (sul G---┐), Shift Lines, Cut Box"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              isSpannerActive || openPopover === "spanners"
                ? "bg-[#d4af6a] text-stone-950"
                : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
            }`}
          >
            <MoveHorizontal className="w-3.5 h-3.5" />
            <span>{activeSpanner ? activeSpanner.short : "Spanners"}</span>
            <ChevronDown className="w-3 h-3 opacity-75" />
          </button>

          {/* Stamps Popover Trigger */}
          <button
            type="button"
            onClick={() =>
              setOpenPopover((p) => (p === "stamps" ? null : "stamps"))
            }
            title="Strings, Bow-Zones, Dynamics, Accidentals & Rehearsal Stamps"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              tool === "stamp" || openPopover === "stamps"
                ? "bg-[#d4af6a] text-stone-950"
                : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
            }`}
          >
            <Stamp className="w-3.5 h-3.5" />
            <span>
              {tool === "stamp" ? activeStamp.symbol : "Stamps"}
            </span>
            <ChevronDown className="w-3 h-3 opacity-75" />
          </button>

          {/* Whiteout / Masking Tape */}
          <button
            type="button"
            onClick={() => {
              onSelectTool("whiteout");
              setOpenPopover(null);
            }}
            title="Whiteout Tape (M): Drag to cleanly mask unwanted printed IMSLP bowings or fingerings"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              tool === "whiteout"
                ? "bg-[#d4af6a] text-stone-950"
                : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
            }`}
          >
            <Square className="w-3 h-3 fill-current opacity-85" />
            <span>Mask</span>
          </button>

          {/* Pen, Highlighter, Select, Eraser */}
          <button
            type="button"
            onClick={() => {
              onSelectTool("pen");
              setOpenPopover(null);
            }}
            title="Freehand Pen (P)"
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              tool === "pen"
                ? "bg-[#d4af6a] text-stone-950"
                : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTool("highlighter");
              setOpenPopover(null);
            }}
            title="Highlighter (H)"
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              tool === "highlighter"
                ? "bg-[#d4af6a] text-stone-950"
                : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
            }`}
          >
            <Highlighter className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTool("select");
              setOpenPopover(null);
            }}
            title="Select / Marquee / Move / Duplicate (V)"
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              tool === "select"
                ? "bg-[#d4af6a] text-stone-950"
                : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTool("eraser");
              setOpenPopover(null);
            }}
            title="Eraser (E)"
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              tool === "eraser"
                ? "bg-rose-500 text-white"
                : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>

          {/* Divider */}
          <span className="w-px h-4 bg-stone-700/80 mx-0.5" />

          {/* Snap Toggle */}
          <button
            type="button"
            onClick={onToggleSnap}
            title={
              noteRecognitionBetaEnabled
                ? "Magnetic Notehead Snap & Pitch Recognition (N)"
                : "Magnetic Notehead Snap (N)"
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
              snapToNote
                ? "bg-amber-950/70 border-amber-600/70 text-[#e3c27d]"
                : "bg-stone-900 border-stone-700 text-stone-400 hover:text-stone-200"
            }`}
          >
            <Magnet className="w-3 h-3" />
            <span>{snapToNote ? "Snap" : "Off"}</span>
            {snapToNote && detectedNoteCount !== null && (
              <span className="font-mono text-[10px] opacity-80">
                {detectedNoteCount}
              </span>
            )}
          </button>

          {/* Algorithmic Cello Fingering Suggestions + Pitch Audio (Admin Beta Only) */}
          {noteRecognitionBetaEnabled && (
            <>
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === "fingerings" ? null : "fingerings"))
                }
                title="Cello Algorithmic Fingering Suggestions (F): Suggest for a passage, staff, or whole page"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                  showWholePageSuggestions ||
                  tool === "suggest_range" ||
                  activeSuggestionCount > 0 ||
                  openPopover === "fingerings"
                    ? "bg-emerald-950/80 border-emerald-600/70 text-emerald-300"
                    : "bg-stone-800/80 border-stone-700/80 text-stone-300 hover:bg-stone-700"
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Suggest</span>
                {activeSuggestionCount > 0 && (
                  <span className="font-mono text-[10px] px-1 rounded bg-emerald-500/25 text-emerald-200">
                    {activeSuggestionCount}
                  </span>
                )}
                <ChevronDown className="w-3 h-3 opacity-75" />
              </button>

              <button
                type="button"
                onClick={onToggleAudioPitchPreview}
                title={
                  audioPitchPreview
                    ? "Audio Pitch Preview ON — softly plays recognized note pitch on hover/gesture (A)"
                    : "Audio Pitch Preview OFF — click to hear recognized pitches when hovering notes (A)"
                }
                className={`p-1.5 rounded-md border cursor-pointer transition-colors ${
                  audioPitchPreview
                    ? "bg-amber-950/70 border-amber-600/70 text-[#e3c27d]"
                    : "bg-stone-900 border-stone-700/70 text-stone-400 hover:text-stone-200"
                }`}
              >
                {audioPitchPreview ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>
            </>
          )}

          {/* Ink Color Swatch Trigger */}
          <button
            type="button"
            onClick={() =>
              setOpenPopover((p) => (p === "color" ? null : "color"))
            }
            title="Ink Color"
            className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-stone-800/80 hover:bg-stone-700 border border-stone-700/70 cursor-pointer"
          >
            <span
              className="w-3.5 h-3.5 rounded-full border border-white/60"
              style={{ backgroundColor: inkColor }}
            />
            <ChevronDown className="w-2.5 h-2.5 text-stone-400" />
          </button>

          {/* Undo / Redo */}
          <div className="inline-flex items-center rounded-md overflow-hidden border border-stone-700/70 bg-stone-900">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (⌘Z)"
              className="p-1.5 text-stone-300 hover:bg-stone-800 disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (⌘⇧Z)"
              className="p-1.5 text-stone-300 hover:bg-stone-800 border-l border-stone-700/70 disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Right: Multi-Select Actions + Target Layer + Save */}
        <div className="flex items-center gap-1.5 shrink-0">
          {selectedCount > 0 && (
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-950/70 border border-amber-700/70 text-[11px] text-[#e3c27d]">
              <span className="font-mono font-semibold">{selectedCount}</span>
              {selectedHasBowings && (
                <button
                  type="button"
                  onClick={onFlipSelectedBowings}
                  title="Reverse every selected bowing (⊓ ↔ ∨)"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-800/60 hover:bg-amber-700/70 text-white font-medium cursor-pointer"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  Flip
                </button>
              )}
              <button
                type="button"
                onClick={onDuplicateSelected}
                title="Duplicate selected marks to paste on next bar (⌘D)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-800/60 hover:bg-amber-700/70 text-white font-medium cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                Dup
              </button>
              <button
                type="button"
                onClick={onDeleteSelected}
                title="Delete selected marks (Backspace)"
                className="p-0.5 rounded hover:bg-rose-800/70 text-rose-300 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}

          <select
            value={activeEditLayerId}
            onChange={(e) =>
              onChangeActiveEditLayer(
                e.target.value === "scratch" ? "scratch" : Number(e.target.value)
              )
            }
            title="Active editable overlay layer"
            className="px-2 py-1 max-w-[175px] rounded-md bg-stone-900 border border-stone-700 text-xs text-stone-200 truncate"
          >
            <option value="scratch">Scratch Layer</option>
            {ownedLayers.map((ol) => (
              <option key={ol.id} value={ol.id}>
                {ol.title}
              </option>
            ))}
          </select>

          {activeEditLayerId !== "scratch" && (
            <button
              type="button"
              onClick={onSavePage}
              disabled={savingPage || !canSavePage}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
            >
              {savingPage ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Save className="w-3 h-3" />
              )}
              Save p.{canonicalPage}
            </button>
          )}
        </div>
      </div>

      {/* ---- Floating Popover: Spanners ---- */}
      {openPopover === "spanners" && (
        <div className="absolute left-4 top-full mt-1.5 z-50 w-80 rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-3 space-y-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
            Drag-to-Draw Musical Spanners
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
        <div className="absolute left-4 sm:left-48 top-full mt-1.5 z-50 w-[340px] sm:w-[400px] rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-3 space-y-3">
          {/* Category Tabs */}
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-stone-900 border border-stone-800">
            {(
              [
                { id: "strings", label: "Strings & Bow" },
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
          <div className="grid grid-cols-4 gap-1.5 max-h-56 overflow-y-auto pr-0.5">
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
                  className={`px-2 py-2 rounded-lg border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                    selected
                      ? "bg-[#d4af6a]/20 border-[#d4af6a] text-[#f3efe6]"
                      : "bg-stone-900/80 border-stone-800 hover:border-stone-600 text-stone-200"
                  }`}
                >
                  <span className="text-xs font-bold leading-none">
                    {preset.type === "eyeglasses" ? "👓" : preset.symbol}
                  </span>
                  <span className="text-[9px] text-stone-400 truncate max-w-full">
                    {preset.label.split(" ")[0]}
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
        <div className="absolute left-4 sm:left-[420px] top-full mt-1.5 z-50 w-[330px] rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-3 space-y-3">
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

      {/* ---- Floating Popover: Ink Color ---- */}
      {openPopover === "color" && (
        <div className="absolute right-40 top-full mt-1.5 z-50 rounded-xl bg-[#191613] border border-stone-700 shadow-2xl p-2 flex items-center gap-2">
          {INK_PALETTE.map((c) => (
            <button
              key={c.hex}
              type="button"
              title={c.label}
              onClick={() => {
                onChangeInkColor(c.hex);
                setOpenPopover(null);
              }}
              className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                inkColor === c.hex ? "border-white scale-110" : "border-stone-600"
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

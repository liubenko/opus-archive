"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  MousePointer2,
  Pencil,
  Highlighter,
  Stamp,
  Spline,
  Type,
  MessageSquarePlus,
  Eraser,
  Undo2,
  Redo2,
  Trash2,
  ZoomIn,
  ZoomOut,
  Eye,
  EyeOff,
  FileMusic,
  Image as ImageIcon,
  Loader2,
  AlertCircle,
  X,
  ArrowUpRight,
  Minus,
  Copy,
  Layers,
  Sparkles,
  Compass,
  Hand,
  Timer,
  BookOpen,
  ArrowRight,
  Music,
  Volume2,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import type { Json, MusicTerm } from "@/types/database";
import { supabase } from "@/lib/supabase";
import {
  CATEGORY_LABELS,
  HIGHLIGHTER_COLORS,
  INK_COLORS,
  MUSIC_STAMPS,
  getAnnotationLayer,
  getCategoryStyle,
  type AnnotationLayer,
  type AnnotationType,
  type MusicStampDef,
  type ScoreAnchor,
  type ScoreAnnotation,
  type TermOccurrenceWithWork,
} from "@/lib/excerpts";
import {
  CELLO_STYLE_PRESETS,
  DEFAULT_CELLO_WEIGHTS,
  extractPinnedConstraints,
  learnCelloProfileFromAnnotations,
  midiToPitchName,
  parseCelloWeights,
  solveCelloFingerings,
  type CelloFingeringSuggestion,
  type CelloFingeringWeights,
  type CelloStylePresetId,
  type ExtractedScoreNote,
} from "@/lib/cello-fingering";
import {
  getTempoSuggestion,
  isTempoMarkingText,
  type TempoSuggestion,
} from "@/lib/metronome";
import {
  PracticeMetronomeBar,
  type ScoreVisualPulse,
} from "./PracticeMetronomeBar";
import { CelloFingeringPanel } from "./CelloFingeringPanel";

type EditorTool =
  | "gesture"
  | "select"
  | "stamp"
  | "freehand"
  | "highlighter"
  | "slur"
  | "crescendo"
  | "decrescendo"
  | "line"
  | "arrow"
  | "text"
  | "comment"
  | "eraser";

type GestureProfile = "strings" | "piano";

interface MeasureLayout {
  measureIndex: number;
  measureNumber: number;
  noteStartX: number; // SVG viewBox units
  noteEndX: number;
  staveLeft: number;
  staveRight: number;
  staffTop: number;
  staffBottom: number;
  staffSpace: number;
}

interface ScoreTextHotspot {
  id: string;
  text: string;
  x: number; // SVG viewBox units
  y: number;
  w: number;
  h: number;
  term: MusicTerm | null;
  tempo: TempoSuggestion | null;
}

interface GestureDragState {
  startClientX: number;
  startClientY: number;
  curClientX: number;
  curClientY: number;
  svgX: number;
  svgY: number;
  snappedNote: ExtractedScoreNote | null;
}

interface InteractiveScoreStageProps {
  musicxml: string | null;
  scoreImageUrl: string | null;
  annotations: ScoreAnnotation[];
  canEdit: boolean;
  onChangeAnnotations: (next: ScoreAnnotation[]) => void;
  onRequestFork?: () => void;
  allTerms?: MusicTerm[];
  occurrencesByTermId?: Record<number, TermOccurrenceWithWork[]>;
  workId?: number;
  excerptSlug?: string;
  instrumentFamily?: string | null;
  instrumentSlug?: string | null;
  userId?: string | null;
  onExtractedNotesChange?: (notes: ExtractedScoreNote[]) => void;
  onOpenFullTermPopup?: (term: MusicTerm) => void;
}

const SIZE_FONT_PX: Record<"sm" | "md" | "lg", number> = {
  sm: 13,
  md: 17,
  lg: 23,
};

const MARK_SCALE_STORAGE_KEY = "opus_score_mark_scale";

function defaultColorForAnnotation(ann: ScoreAnnotation): string {
  if (ann.color) return ann.color;
  switch (ann.type) {
    case "down_bow":
    case "dynamic":
    case "crescendo":
    case "decrescendo":
    case "slur":
      return "#b91c1c";
    case "up_bow":
    case "fingering":
      return "#1d4ed8";
    case "string":
      return "#7e22ce";
    case "breath":
      return "#15803d";
    case "highlighter":
      return "#facc15";
    case "comment":
      return "#9a7432";
    default:
      return "#1c1917";
  }
}

function buildSmoothSvgPath(pts: [number, number][]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) {
    return `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)} l 0.1 0.1`;
  }
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    d += ` Q ${x1.toFixed(1)} ${y1.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const [xl, yl] = pts[pts.length - 1];
  d += ` L ${xl.toFixed(1)} ${yl.toFixed(1)}`;
  return d;
}

function resolveGesturePreview(
  profile: GestureProfile,
  dx: number,
  dy: number
): {
  active: boolean;
  direction: "idle" | "up" | "down" | "right" | "left";
  symbol: string;
  label: string;
  type: AnnotationType;
  layer: AnnotationLayer;
  color: string;
  fingerIndex?: number; // 1..4 or 1..5
  maxFingers?: number;
} {
  const dist = Math.hypot(dx, dy);
  if (dist < 14) {
    return {
      active: false,
      direction: "idle",
      symbol: "",
      label:
        profile === "strings"
          ? "Drag ↓ ⊓  ↑ ∨  → 1–4  ← ϙ"
          : "Drag → 1–5 (RH)  ← 1–5 (LH)  ↓ Ped.  ↑ ✳",
      type: "stamp",
      layer: "bowing",
      color: "#9a7432",
    };
  }

  const horizontal = Math.abs(dx) > Math.abs(dy);

  if (profile === "strings") {
    if (!horizontal && dy > 0) {
      return {
        active: true,
        direction: "down",
        symbol: "⊓",
        label: "Down-bow",
        type: "down_bow",
        layer: "bowing",
        color: "#b91c1c",
      };
    }
    if (!horizontal && dy < 0) {
      return {
        active: true,
        direction: "up",
        symbol: "∨",
        label: "Up-bow",
        type: "up_bow",
        layer: "bowing",
        color: "#1d4ed8",
      };
    }
    if (horizontal && dx > 0) {
      // Smooth 1 -> 2 -> 3 -> 4 fingerings based on rightward drag distance
      const finger = Math.min(4, Math.max(1, Math.floor((dx - 14) / 22) + 1));
      return {
        active: true,
        direction: "right",
        symbol: String(finger),
        label: `Finger ${finger}`,
        type: "fingering",
        layer: "fingering",
        color: "#1d4ed8",
        fingerIndex: finger,
        maxFingers: 4,
      };
    }
    // Drag left -> Thumb position ϙ
    return {
      active: true,
      direction: "left",
      symbol: "ϙ",
      label: "Thumb Position",
      type: "fingering",
      layer: "fingering",
      color: "#1d4ed8",
    };
  }

  // Piano / Keyboard mechanics: no bowings; 1–5 fingerings + sustain pedal
  if (horizontal && dx > 0) {
    const finger = Math.min(5, Math.max(1, Math.floor((dx - 14) / 20) + 1));
    return {
      active: true,
      direction: "right",
      symbol: String(finger),
      label: `R.H. Finger ${finger}`,
      type: "fingering",
      layer: "fingering",
      color: "#1d4ed8",
      fingerIndex: finger,
      maxFingers: 5,
    };
  }
  if (horizontal && dx < 0) {
    const finger = Math.min(5, Math.max(1, Math.floor((Math.abs(dx) - 14) / 20) + 1));
    return {
      active: true,
      direction: "left",
      symbol: String(finger),
      label: `L.H. Finger ${finger}`,
      type: "fingering",
      layer: "fingering",
      color: "#7e22ce",
      fingerIndex: finger,
      maxFingers: 5,
    };
  }
  if (dy > 0) {
    return {
      active: true,
      direction: "down",
      symbol: "Ped.",
      label: "Sustain Pedal",
      type: "stamp",
      layer: "bowing",
      color: "#1c1917",
    };
  }
  return {
    active: true,
    direction: "up",
    symbol: "✳",
    label: "Pedal Release",
    type: "stamp",
    layer: "bowing",
    color: "#1c1917",
  };
}

export function InteractiveScoreStage({
  musicxml,
  scoreImageUrl,
  annotations,
  canEdit,
  onChangeAnnotations,
  onRequestFork,
  allTerms = [],
  occurrencesByTermId = {},
  workId,
  excerptSlug,
  instrumentFamily,
  instrumentSlug,
  userId,
  onExtractedNotesChange,
  onOpenFullTermPopup,
}: InteractiveScoreStageProps) {
  const paperWrapRef = useRef<HTMLDivElement | null>(null);
  const osmdContainerRef = useRef<HTMLDivElement | null>(null);
  const svgOverlayRef = useRef<SVGSVGElement | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);

  const hasXml = Boolean(musicxml && musicxml.trim().length > 0);
  const hasImage = Boolean(scoreImageUrl && scoreImageUrl.trim().length > 0);

  const [viewMode, setViewMode] = useState<"xml" | "image">(
    hasXml ? "xml" : "image"
  );

  // DEFAULT MODE = Practice & Study (safe against accidental edits!)
  const [stageMode, setStageMode] = useState<"practice" | "edit">("practice");

  // Responsive container width tracked by ResizeObserver (drives real OSMD line breaks!)
  const [containerWidth, setContainerWidth] = useState<number>(0);

  // True OSMD notation zoom (re-engraves with responsive line breaks!)
  const [zoom, setZoom] = useState<number>(1.0);

  // Global Markings & Fingerings Scale (works in BOTH Practice Mode & Edit Mode!)
  const [markScale, setMarkScale] = useState<number>(1.0);

  const [rendering, setRendering] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Actual SVG pixel dimensions & SVG user-space viewBox from current OSMD render
  const [svgMetrics, setSvgMetrics] = useState<{
    pxW: number;
    pxH: number;
    vbW: number;
    vbH: number;
  }>({ pxW: 900, pxH: 460, vbW: 900, vbH: 460 });

  const [measureLayouts, setMeasureLayouts] = useState<MeasureLayout[]>([]);
  const [extractedNotes, setExtractedNotes] = useState<ExtractedScoreNote[]>([]);
  const [hoveredSnapNote, setHoveredSnapNote] =
    useState<ExtractedScoreNote | null>(null);
  const [scoreHotspots, setScoreHotspots] = useState<ScoreTextHotspot[]>([]);

  // Cello Algorithmic Fingering Suggestions & Personalization state
  const [showFingerSuggestions, setShowFingerSuggestions] =
    useState<boolean>(false);
  const [celloPreset, setCelloPreset] =
    useState<CelloStylePresetId>("orchestral");
  const [celloWeights, setCelloWeights] = useState<CelloFingeringWeights>({
    ...DEFAULT_CELLO_WEIGHTS,
  });
  const [learnedWeights, setLearnedWeights] = useState<CelloFingeringWeights>({
    ...DEFAULT_CELLO_WEIGHTS,
  });
  const [learnedSamplesCount, setLearnedSamplesCount] = useState<number>(0);
  const [learningFeedback, setLearningFeedback] = useState<string | null>(null);
  const [hoveredGhostNoteId, setHoveredGhostNoteId] = useState<string | null>(
    null
  );

  // Hover-in-score dictionary & tempo popup state
  const [hoveredHotspot, setHoveredHotspot] = useState<ScoreTextHotspot | null>(
    null
  );

  // Practice Metronome state
  const defaultExcerptTempo = useMemo(
    () => getTempoSuggestion("Andante", excerptSlug),
    [excerptSlug]
  );
  const [metronomeOpen, setMetronomeOpen] = useState<boolean>(false);
  const [metronomePlaying, setMetronomePlaying] = useState<boolean>(false);
  const [metronomeBpm, setMetronomeBpm] = useState<number>(
    defaultExcerptTempo?.bpm ?? 92
  );
  const [metronomeBeats, setMetronomeBeats] = useState<number>(
    defaultExcerptTempo?.beatsPerBar ?? 3
  );
  const [activeTempoSuggestion, setActiveTempoSuggestion] =
    useState<TempoSuggestion | null>(defaultExcerptTempo);
  const [edgeFlashEnabled, setEdgeFlashEnabled] = useState<boolean>(true);
  const [edgeFlashIntensity, setEdgeFlashIntensity] = useState<
    "subtle" | "vivid"
  >("subtle");
  const [edgePulse, setEdgePulse] = useState<ScoreVisualPulse | null>(null);
  const edgePulseTimerRef = useRef<number | null>(null);

  const handleVisualPulse = useCallback((pulse: ScoreVisualPulse) => {
    setEdgePulse(pulse);
    if (edgePulseTimerRef.current !== null) {
      window.clearTimeout(edgePulseTimerRef.current);
    }
    edgePulseTimerRef.current = window.setTimeout(() => {
      setEdgePulse(null);
      edgePulseTimerRef.current = null;
    }, 175);
  }, []);

  useEffect(() => {
    return () => {
      if (edgePulseTimerRef.current !== null) {
        window.clearTimeout(edgePulseTimerRef.current);
      }
    };
  }, []);

  // Layer visibility toggles
  const [visibleLayers, setVisibleLayers] = useState<
    Record<AnnotationLayer, boolean>
  >({
    bowing: true,
    fingering: true,
    dynamic: true,
    cue: true,
    drawing: true,
    comment: true,
  });
  const [showLayerMenu, setShowLayerMenu] = useState<boolean>(false);

  // Instrument gesture profile (auto-detects Piano vs Strings)
  const isPianoInstrument = useMemo(() => {
    const slug = (instrumentSlug ?? "").toLowerCase();
    const fam = (instrumentFamily ?? "").toLowerCase();
    return (
      slug.includes("piano") ||
      slug.includes("harpsichord") ||
      slug.includes("organ") ||
      fam.includes("keyboard")
    );
  }, [instrumentFamily, instrumentSlug]);

  const [gestureProfile, setGestureProfile] = useState<GestureProfile>(
    isPianoInstrument ? "piano" : "strings"
  );

  useEffect(() => {
    setGestureProfile(isPianoInstrument ? "piano" : "strings");
  }, [isPianoInstrument]);

  // Load personalized Cello fingering profile (localStorage + Supabase when logged in)
  useEffect(() => {
    let active = true;
    const localKey = "opus_cello_fingering_profile_v1";
    try {
      const saved = window.localStorage.getItem(localKey);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          weights?: unknown;
          samplesCount?: number;
        };
        const w = parseCelloWeights(parsed.weights);
        setLearnedWeights(w);
        if (typeof parsed.samplesCount === "number" && parsed.samplesCount > 0) {
          setLearnedSamplesCount(parsed.samplesCount);
          setCelloWeights(w);
          setCelloPreset("learned");
        }
      }
    } catch {
      // ignore
    }

    if (userId) {
      supabase
        .from("user_fingering_profiles")
        .select("weights, samples_count")
        .eq("user_id", userId)
        .eq("instrument_slug", "cello")
        .maybeSingle()
        .then(({ data }) => {
          if (!active || !data) return;
          const w = parseCelloWeights(data.weights);
          setLearnedWeights(w);
          setLearnedSamplesCount(data.samples_count ?? 0);
          if ((data.samples_count ?? 0) > 0) {
            setCelloWeights(w);
            setCelloPreset("learned");
          }
        });
    }
    return () => {
      active = false;
    };
  }, [userId]);

  const persistLearnedProfile = useCallback(
    async (weights: CelloFingeringWeights, samplesCount: number) => {
      try {
        window.localStorage.setItem(
          "opus_cello_fingering_profile_v1",
          JSON.stringify({ weights, samplesCount })
        );
      } catch {
        // ignore
      }
      if (userId) {
        await supabase.from("user_fingering_profiles").upsert(
          {
            user_id: userId,
            instrument_slug: "cello",
            weights: weights as unknown as Json,
            samples_count: samplesCount,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,instrument_slug" }
        );
      }
    },
    [userId]
  );

  // Restore saved performer mark scale preference
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(MARK_SCALE_STORAGE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (!Number.isNaN(parsed) && parsed >= 0.7 && parsed <= 1.8) {
          setMarkScale(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const updateMarkScale = (next: number) => {
    const clamped = Math.max(0.7, Math.min(1.8, Math.round(next * 100) / 100));
    setMarkScale(clamped);
    try {
      window.localStorage.setItem(MARK_SCALE_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore
    }
  };

  // Editor State (only active in stageMode === "edit")
  const [activeTool, setActiveTool] = useState<EditorTool>("gesture");
  const [stampGroup, setStampGroup] =
    useState<MusicStampDef["group"]>("bowings");
  const [activeStamp, setActiveStamp] = useState<MusicStampDef>(
    MUSIC_STAMPS[0]
  );
  const [inkColor, setInkColor] = useState<string>("#b91c1c");
  const [highlightColor, setHighlightColor] = useState<string>("#facc15");
  const [markSize, setMarkSize] = useState<"sm" | "md" | "lg">("md");
  const [strokeWidth, setStrokeWidth] = useState<number>(2.4);
  const [defaultSlurCurve, setDefaultSlurCurve] = useState<number>(-2.2);
  const [customTextDraft, setCustomTextDraft] = useState<string>("with violas");
  const [commentDraft, setCommentDraft] = useState<string>("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<ScoreAnnotation[][]>([]);
  const [redoStack, setRedoStack] = useState<ScoreAnnotation[][]>([]);

  // Live drawing / gesture / slur-handle drag states
  const [gestureDrag, setGestureDrag] = useState<GestureDragState | null>(null);
  const [activeStrokePoints, setActiveStrokePoints] = useState<
    [number, number][] | null
  >(null);
  const [activeDragShape, setActiveDragShape] = useState<{
    x: number;
    y: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [draggingAnn, setDraggingAnn] = useState<{
    id: string;
    startSvgX: number;
    startSvgY: number;
    orig: ScoreAnnotation;
    moved: boolean;
  } | null>(null);
  const [draggingSlurHandle, setDraggingSlurHandle] = useState<{
    id: string;
    handle: "start" | "end" | "apex";
    orig: ScoreAnnotation;
    moved: boolean;
  } | null>(null);

  const editorActive = stageMode === "edit";

  // Keep viewMode synced if available formats change
  useEffect(() => {
    if (viewMode === "xml" && !hasXml && hasImage) setViewMode("image");
    else if (viewMode === "image" && !hasImage && hasXml) setViewMode("xml");
  }, [hasXml, hasImage, viewMode]);

  // Observe responsive container width with debounce so OSMD reflows smoothly on resize!
  useEffect(() => {
    const el = paperWrapRef.current;
    if (!el) return;

    let timer: number | null = null;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX =
        parseFloat(style.paddingLeft || "0") +
        parseFloat(style.paddingRight || "0");
      const innerW = Math.max(300, Math.floor(el.clientWidth - padX));
      setContainerWidth((prev) => (Math.abs(prev - innerW) >= 12 ? innerW : prev));
    };

    measure();
    const ro = new ResizeObserver(() => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(measure, 130);
    });
    ro.observe(el);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  // Build fast dictionary lookup for matching printed score terms
  const termMatcher = useMemo(() => {
    const exactMap = new Map<string, MusicTerm>();
    const phraseList: { needle: string; term: MusicTerm }[] = [];

    for (const t of allTerms) {
      const names = [t.term, ...(t.synonyms ?? [])];
      for (const raw of names) {
        const clean = raw.trim().toLowerCase();
        if (!clean) continue;
        if (!exactMap.has(clean)) exactMap.set(clean, t);
        if (clean.length >= 3) {
          phraseList.push({ needle: clean, term: t });
        }
      }
    }
    phraseList.sort((a, b) => b.needle.length - a.needle.length);

    return (rawText: string): MusicTerm | null => {
      const lower = rawText.trim().toLowerCase().replace(/[.,;:!?]+$/g, "");
      if (!lower || /^\d+$/.test(lower)) return null;
      const direct = exactMap.get(lower);
      if (direct) return direct;
      // Avoid false matches on instrument names like "Violoncello"
      if (/^(violoncello|violin|viola|contrabass|flute|oboe|clarinet|horn|piano)/i.test(lower)) {
        return null;
      }
      for (const { needle, term } of phraseList) {
        if (needle.length >= 4 && lower.includes(needle)) {
          return term;
        }
      }
      return null;
    };
  }, [allTerms]);

  // Render MusicXML responsively using real container width & real osmd.zoom!
  useEffect(() => {
    if (
      viewMode !== "xml" ||
      !hasXml ||
      !osmdContainerRef.current ||
      containerWidth <= 0
    ) {
      return;
    }

    let cancelled = false;
    const container = osmdContainerRef.current;

    async function renderResponsiveScore() {
      setRendering(true);
      setRenderError(null);
      try {
        const { OpenSheetMusicDisplay } = await import(
          "opensheetmusicdisplay"
        );
        if (cancelled) return;

        container.innerHTML = "";
        container.style.width = `${containerWidth}px`;

        const osmd = new OpenSheetMusicDisplay(container, {
          autoResize: false,
          backend: "svg",
          drawTitle: false,
          drawSubtitle: false,
          drawComposer: false,
          drawLyricist: false,
          drawCredits: false,
          drawPartNames: true,
          drawMeasureNumbers: true,
          drawingParameters: "default",
        });

        await osmd.load(musicxml!);
        if (cancelled) return;
        osmd.zoom = zoom;
        osmd.render();
        if (cancelled) return;

        const svg = container.querySelector("svg");
        if (!svg) return;

        svg.style.display = "block";
        const svgRect = svg.getBoundingClientRect();
        const pxW =
          Number(svg.getAttribute("width")) || svgRect.width || containerWidth;
        const pxH =
          Number(svg.getAttribute("height")) || svgRect.height || 420;

        let vbW = pxW;
        let vbH = pxH;
        const vbAttr = svg.getAttribute("viewBox");
        if (vbAttr) {
          const parts = vbAttr
            .trim()
            .split(/[\s,]+/)
            .map(Number);
          if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
            vbW = parts[2];
            vbH = parts[3];
          }
        }

        // Determine whether VexFlow stave coords are already in viewBox units or need zoom factor
        const hasZoomedViewBox =
          Math.abs(vbW * zoom - pxW) < Math.abs(vbW - pxW);
        const staveScale = hasZoomedViewBox ? 1 : zoom;

        // 1. Extract exact measure & staff-line geometry from OSMD GraphicSheet
        const layouts: MeasureLayout[] = [];
        try {
          const measureList = osmd.GraphicSheet?.MeasureList ?? [];
          for (let idx = 0; idx < measureList.length; idx++) {
            const gm = measureList[idx]?.[0] as unknown as {
              MeasureNumber?: number;
              getVFStave?: () => {
                getNoteStartX: () => number;
                getNoteEndX: () => number;
                getX: () => number;
                getWidth: () => number;
                getYForLine: (line: number) => number;
              };
              PositionAndShape?: {
                AbsolutePosition?: { x: number; y: number };
                BorderLeft?: number;
                BorderRight?: number;
                BorderTop?: number;
                BorderBottom?: number;
              };
            };
            if (!gm) continue;

            const stave =
              typeof gm.getVFStave === "function" ? gm.getVFStave() : null;
            if (stave) {
              const sLeft = stave.getX() * staveScale;
              const sRight = (stave.getX() + stave.getWidth()) * staveScale;
              const nStart = stave.getNoteStartX() * staveScale;
              const nEnd =
                (typeof stave.getNoteEndX === "function"
                  ? stave.getNoteEndX()
                  : stave.getX() + stave.getWidth()) * staveScale;
              const topY = stave.getYForLine(0) * staveScale;
              const botY = stave.getYForLine(4) * staveScale;
              const space = Math.max(4, (botY - topY) / 4);

              layouts.push({
                measureIndex: idx,
                measureNumber: gm.MeasureNumber ?? idx,
                noteStartX: nStart,
                noteEndX: Math.max(nStart + 16, nEnd),
                staveLeft: sLeft,
                staveRight: sRight,
                staffTop: topY,
                staffBottom: botY,
                staffSpace: space,
              });
            } else if (gm.PositionAndShape) {
              const ps = gm.PositionAndShape;
              const unit = 10 * staveScale;
              const absX = (ps.AbsolutePosition?.x ?? 0) * unit;
              const absY = (ps.AbsolutePosition?.y ?? 0) * unit;
              const left = absX + (ps.BorderLeft ?? 0) * unit;
              const right = absX + (ps.BorderRight ?? 0) * unit;
              const topY = absY;
              const space = 10 * staveScale;
              layouts.push({
                measureIndex: idx,
                measureNumber: gm.MeasureNumber ?? idx,
                noteStartX: left,
                noteEndX: Math.max(left + 16, right),
                staveLeft: left,
                staveRight: right,
                staffTop: topY,
                staffBottom: topY + space * 4,
                staffSpace: space,
              });
            }
          }
        } catch {
          // Graceful fallback if OSMD internal layout unavailable
        }

        // 1B. Extract every sounded notehead with exact SVG bbox, MIDI pitch, rhythm, and slur context
        const notesExtracted: ExtractedScoreNote[] = [];
        try {
          const curSvgRect = svg.getBoundingClientRect();
          const sx = curSvgRect.width > 0 ? vbW / curSvgRect.width : 1;
          const sy = curSvgRect.height > 0 ? vbH / curSvgRect.height : 1;
          const measureList = osmd.GraphicSheet?.MeasureList ?? [];

          for (let idx = 0; idx < measureList.length; idx++) {
            const layout = layouts.find((l) => l.measureIndex === idx);
            if (!layout) continue;
            const gm = measureList[idx]?.[0] as unknown as {
              MeasureNumber?: number;
              staffEntries?: {
                graphicalVoiceEntries?: {
                  parentVoiceEntry?: {
                    Slurs?: { StartNote?: unknown }[];
                  };
                  notes?: {
                    sourceNote?: {
                      halfTone?: number;
                      pitch?: unknown;
                      isRest?: () => boolean;
                      Length?: { RealValue?: number };
                      NoteSlurs?: { StartNote?: unknown }[];
                      NoteTie?: { StartNote?: unknown };
                    };
                    getSVGId?: () => string;
                    PositionAndShape?: {
                      AbsolutePosition?: { x: number; y: number };
                    };
                  }[];
                }[];
              }[];
            };
            if (!gm?.staffEntries) continue;

            let noteIdx = 0;
            for (const se of gm.staffEntries) {
              for (const gve of se.graphicalVoiceEntries ?? []) {
                for (const gn of gve.notes ?? []) {
                  const sn = gn.sourceNote;
                  if (!sn || sn.isRest?.() || !sn.pitch) continue;
                  if (typeof sn.halfTone !== "number") continue;

                  const midi = sn.halfTone + 12;
                  const durationBeats = (sn.Length?.RealValue ?? 0.25) * 4;
                  const noteSlurs = sn.NoteSlurs ?? gve.parentVoiceEntry?.Slurs ?? [];
                  const slurredFromPrev =
                    Array.isArray(noteSlurs) &&
                    noteSlurs.some((sl) => Boolean(sl && sl.StartNote !== sn));
                  const tiedFromPrev = Boolean(
                    sn.NoteTie && sn.NoteTie.StartNote !== sn
                  );

                  let noteX =
                    (gn.PositionAndShape?.AbsolutePosition?.x ?? 0) *
                    10 *
                    staveScale;
                  let noteY =
                    (gn.PositionAndShape?.AbsolutePosition?.y ?? 0) *
                    10 *
                    staveScale;
                  let noteTopY = noteY - layout.staffSpace * 0.6;
                  let noteBottomY = noteY + layout.staffSpace * 0.6;

                  const svgId =
                    typeof gn.getSVGId === "function" ? gn.getSVGId() : null;
                  if (svgId && curSvgRect.width > 0) {
                    const vfEl =
                      svg.querySelector(`#vf-${svgId}`) ||
                      svg.querySelector(`[id="${svgId}"]`);
                    if (vfEl) {
                      const fullRect = vfEl.getBoundingClientRect();
                      const headEl = vfEl.querySelector(".vf-notehead");
                      const headRect = headEl
                        ? headEl.getBoundingClientRect()
                        : fullRect;
                      if (headRect.width > 0 && headRect.height > 0) {
                        noteX =
                          (headRect.left + headRect.width / 2 - curSvgRect.left) *
                          sx;
                        noteY =
                          (headRect.top + headRect.height / 2 - curSvgRect.top) *
                          sy;
                      }
                      if (fullRect.height > 0) {
                        noteTopY = (fullRect.top - curSvgRect.top) * sy;
                        noteBottomY = (fullRect.bottom - curSvgRect.top) * sy;
                      }
                    }
                  }

                  notesExtracted.push({
                    noteId: `m${idx}-n${noteIdx}`,
                    measureIndex: idx,
                    measureNumber: layout.measureNumber,
                    noteIndex: noteIdx,
                    midi,
                    pitchName: midiToPitchName(midi),
                    durationBeats,
                    slurredFromPrev,
                    tiedFromPrev,
                    svgX: noteX,
                    svgY: noteY,
                    noteTopY,
                    noteBottomY,
                    staffTop: layout.staffTop,
                    staffSpace: layout.staffSpace,
                  });
                  noteIdx += 1;
                }
              }
            }
          }
        } catch {
          // Non-fatal fallback
        }

        // 2. Scan rendered SVG <text> nodes to create interactive Dictionary & Tempo hover hotspots!
        const hotspots: ScoreTextHotspot[] = [];
        try {
          const curSvgRect = svg.getBoundingClientRect();
          if (curSvgRect.width > 0 && curSvgRect.height > 0) {
            const sx = vbW / curSvgRect.width;
            const sy = vbH / curSvgRect.height;

            const rawNodes: {
              text: string;
              x: number;
              y: number;
              w: number;
              h: number;
            }[] = [];

            svg.querySelectorAll("text").forEach((el) => {
              const txt = (el.textContent || "").trim();
              if (!txt || /^\d+$/.test(txt)) return;
              const r = el.getBoundingClientRect();
              if (r.width <= 0 || r.height <= 0) return;
              rawNodes.push({
                text: txt,
                x: (r.left - curSvgRect.left) * sx,
                y: (r.top - curSvgRect.top) * sy,
                w: r.width * sx,
                h: r.height * sy,
              });
            });

            // Sort top-to-bottom then left-to-right and merge closely adjacent words on the same baseline
            rawNodes.sort((a, b) =>
              Math.abs(a.y - b.y) < 8 ? a.x - b.x : a.y - b.y
            );

            const merged: typeof rawNodes = [];
            for (const node of rawNodes) {
              const prev = merged[merged.length - 1];
              if (
                prev &&
                Math.abs(prev.y - node.y) < Math.max(8, prev.h * 0.55) &&
                node.x - (prev.x + prev.w) >= -4 &&
                node.x - (prev.x + prev.w) <= 18
              ) {
                const candidate = `${prev.text} ${node.text}`;
                // Only merge if the combined text matches a tempo or multi-word term
                if (
                  termMatcher(candidate) ||
                  isTempoMarkingText(candidate)
                ) {
                  const newRight = Math.max(prev.x + prev.w, node.x + node.w);
                  const newTop = Math.min(prev.y, node.y);
                  const newBot = Math.max(prev.y + prev.h, node.y + node.h);
                  prev.text = candidate;
                  prev.w = newRight - prev.x;
                  prev.y = newTop;
                  prev.h = newBot - newTop;
                  continue;
                }
              }
              merged.push({ ...node });
            }

            merged.forEach((m, idx) => {
              const matchedTerm = termMatcher(m.text);
              const matchedTempo = getTempoSuggestion(m.text, excerptSlug);
              if (matchedTerm || matchedTempo) {
                hotspots.push({
                  id: `hs-${idx}-${m.text}`,
                  text: m.text,
                  x: m.x,
                  y: m.y,
                  w: m.w,
                  h: m.h,
                  term: matchedTerm,
                  tempo: matchedTempo,
                });
              }
            });
          }
        } catch {
          // Non-fatal
        }

        if (!cancelled) {
          setSvgMetrics({ pxW, pxH, vbW, vbH });
          setMeasureLayouts(layouts);
          setExtractedNotes(notesExtracted);
          onExtractedNotesChange?.(notesExtracted);
          setScoreHotspots(hotspots);
          // Sync metronome default tempo if a tempo marking was detected on score
          const firstTempo = hotspots.find((h) => h.tempo)?.tempo;
          if (firstTempo) {
            setActiveTempoSuggestion(firstTempo);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(
            err instanceof Error
              ? err.message
              : "Failed to render MusicXML score."
          );
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    renderResponsiveScore();

    return () => {
      cancelled = true;
    };
  }, [musicxml, viewMode, hasXml, containerWidth, zoom, termMatcher, excerptSlug]);

  // --- Coordinate Mapping Helpers (Measure-Anchored <-> SVG User-Space) ---

  const averageStaffSpace = useMemo(() => {
    if (measureLayouts.length === 0) return 10;
    const sum = measureLayouts.reduce((acc, m) => acc + m.staffSpace, 0);
    return sum / measureLayouts.length;
  }, [measureLayouts]);

  const notesByKey = useMemo(() => {
    const map = new Map<string, ExtractedScoreNote>();
    for (const n of extractedNotes) {
      map.set(`${n.measureIndex}:${n.noteIndex}`, n);
    }
    return map;
  }, [extractedNotes]);

  const findNearestNote = useCallback(
    (svgX: number, svgY: number, maxDist = 34): ExtractedScoreNote | null => {
      let best: ExtractedScoreNote | null = null;
      let bestDist = maxDist;
      for (const n of extractedNotes) {
        // Slightly generous vertical reach so hovering right above a notehead still snaps smoothly
        const dx = svgX - n.svgX;
        const dy = (svgY - n.svgY) * 0.72;
        const dist = Math.hypot(dx, dy);
        if (dist < bestDist) {
          bestDist = dist;
          best = n;
        }
      }
      return best;
    },
    [extractedNotes]
  );

  const computeNoteLaneStaffSpaces = useCallback(
    (note: ExtractedScoreNote, lane: "fingering" | "bowing"): number => {
      const topY = Math.min(note.staffTop, note.noteTopY);
      const topSpaces = (topY - note.staffTop) / note.staffSpace;
      if (lane === "fingering") {
        return Math.round(Math.min(-1.45, topSpaces - 1.15) * 100) / 100;
      }
      return Math.round(Math.min(-2.95, topSpaces - 2.65) * 100) / 100;
    },
    []
  );

  const svgPointToAnchor = useCallback(
    (svgX: number, svgY: number): { anchor?: ScoreAnchor; measure?: number } => {
      if (measureLayouts.length === 0) return {};

      let best: MeasureLayout = measureLayouts[0];
      let bestScore = Infinity;

      for (const m of measureLayouts) {
        const staffMidY = (m.staffTop + m.staffBottom) / 2;
        const dy = Math.abs(svgY - staffMidY);
        const dx =
          svgX < m.staveLeft
            ? m.staveLeft - svgX
            : svgX > m.staveRight
              ? svgX - m.staveRight
              : 0;
        // Strongly prioritize matching the right system vertically, then measure horizontally
        const score = dy * 2.4 + dx;
        if (score < bestScore) {
          bestScore = score;
          best = m;
        }
      }

      const contentW = Math.max(16, best.noteEndX - best.noteStartX);
      const relX = Math.round(((svgX - best.noteStartX) / contentW) * 1000) / 1000;
      const staffSpacesY =
        Math.round(((svgY - best.staffTop) / best.staffSpace) * 100) / 100;

      return {
        anchor: {
          measureIndex: best.measureIndex,
          relX,
          staffSpacesY,
        },
        measure: best.measureNumber,
      };
    },
    [measureLayouts]
  );

  const resolveAnchorPoint = useCallback(
    (
      anchor: ScoreAnchor | undefined,
      fallbackPctX: number,
      fallbackPctY: number
    ): { x: number; y: number; measureLayout?: MeasureLayout } => {
      if (anchor && measureLayouts.length > 0) {
        const m =
          measureLayouts.find((ml) => ml.measureIndex === anchor.measureIndex) ??
          measureLayouts[Math.min(anchor.measureIndex, measureLayouts.length - 1)];

        // Note-bound anchor: stays dead-center on its exact engraved notehead across any reflow or zoom!
        if (anchor.noteIndex !== undefined) {
          const boundNote = notesByKey.get(
            `${anchor.measureIndex}:${anchor.noteIndex}`
          );
          if (boundNote) {
            return {
              x: boundNote.svgX,
              y: boundNote.staffTop + anchor.staffSpacesY * boundNote.staffSpace,
              measureLayout: m,
            };
          }
        }

        if (m) {
          const contentW = Math.max(16, m.noteEndX - m.noteStartX);
          return {
            x: m.noteStartX + anchor.relX * contentW,
            y: m.staffTop + anchor.staffSpacesY * m.staffSpace,
            measureLayout: m,
          };
        }
      }
      return {
        x: (fallbackPctX / 100) * svgMetrics.vbW,
        y: (fallbackPctY / 100) * svgMetrics.vbH,
      };
    },
    [measureLayouts, notesByKey, svgMetrics.vbW, svgMetrics.vbH]
  );

  const resolveStrokePoints = useCallback(
    (ann: ScoreAnnotation): [number, number][] => {
      if (ann.anchor && ann.relPoints && ann.relPoints.length > 0) {
        const origin = resolveAnchorPoint(ann.anchor, ann.x, ann.y);
        const m = origin.measureLayout;
        if (m) {
          const contentW = Math.max(16, m.noteEndX - m.noteStartX);
          return ann.relPoints.map(([drx, dsy]) => [
            origin.x + drx * contentW,
            origin.y + dsy * m.staffSpace,
          ]);
        }
      }
      return (ann.points ?? []).map(([px, py]) => [
        (px / 100) * svgMetrics.vbW,
        (py / 100) * svgMetrics.vbH,
      ]);
    },
    [resolveAnchorPoint, svgMetrics.vbW, svgMetrics.vbH]
  );

  const clientToSvg = (
    clientX: number,
    clientY: number
  ): { svgX: number; svgY: number; pctX: number; pctY: number } | null => {
    const svg = svgOverlayRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const nx = Math.max(0.002, Math.min(0.998, (clientX - rect.left) / rect.width));
    const ny = Math.max(0.002, Math.min(0.998, (clientY - rect.top) / rect.height));
    return {
      svgX: nx * svgMetrics.vbW,
      svgY: ny * svgMetrics.vbH,
      pctX: Math.round(nx * 10000) / 100,
      pctY: Math.round(ny * 10000) / 100,
    };
  };

  // --- Undo / Redo / CRUD ---

  const commitAnnotations = useCallback(
    (next: ScoreAnnotation[]) => {
      setUndoStack((prev) => [...prev.slice(-29), annotations]);
      setRedoStack([]);
      onChangeAnnotations(next);
    },
    [annotations, onChangeAnnotations]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r.slice(-29), annotations]);
    onChangeAnnotations(prev);
    setSelectedId(null);
  }, [undoStack, annotations, onChangeAnnotations]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), annotations]);
    onChangeAnnotations(next);
    setSelectedId(null);
  }, [redoStack, annotations, onChangeAnnotations]);

  const deleteById = useCallback(
    (id: string) => {
      commitAnnotations(annotations.filter((a) => a.id !== id));
      if (selectedId === id) setSelectedId(null);
      if (activeCommentId === id) setActiveCommentId(null);
    },
    [annotations, commitAnnotations, selectedId, activeCommentId]
  );

  // Keyboard shortcuts when Edit Mode is active
  useEffect(() => {
    if (!editorActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        e.preventDefault();
        deleteById(selectedId);
        return;
      }
      if (e.key === "Escape") {
        setSelectedId(null);
        setActiveCommentId(null);
        setActiveTool("select");
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "g") setActiveTool("gesture");
      else if (k === "v") setActiveTool("select");
      else if (k === "s") setActiveTool("stamp");
      else if (k === "p") setActiveTool("freehand");
      else if (k === "h") setActiveTool("highlighter");
      else if (k === "t") setActiveTool("text");
      else if (k === "c") setActiveTool("comment");
      else if (k === "e") setActiveTool("eraser");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editorActive, selectedId, handleUndo, handleRedo, deleteById]);

  const isDragShapeTool = (t: EditorTool) =>
    t === "slur" ||
    t === "crescendo" ||
    t === "decrescendo" ||
    t === "line" ||
    t === "arrow";

  // --- Pointer Event Handlers on Overlay SVG ---

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!editorActive) {
      setActiveCommentId(null);
      return;
    }

    const pt = clientToSvg(e.clientX, e.clientY);
    if (!pt) return;

    // 1B. Magnetic notehead hover highlight while in Quick Gesture mode
    if (
      editorActive &&
      activeTool === "gesture" &&
      !draggingAnn &&
      !draggingSlurHandle &&
      !activeStrokePoints &&
      !activeDragShape
    ) {
      const snapped = findNearestNote(pt.svgX, pt.svgY, 34);
      setHoveredSnapNote((prev) =>
        prev?.noteId === snapped?.noteId ? prev : snapped
      );
    } else if (hoveredSnapNote) {
      setHoveredSnapNote(null);
    }

    if (activeTool === "select") {
      setSelectedId(null);
      setActiveCommentId(null);
      return;
    }

    if (activeTool === "eraser") return;

    // Directional Quick Gesture (magnetically snaps to nearest engraved notehead!)
    if (activeTool === "gesture") {
      e.currentTarget.setPointerCapture(e.pointerId);
      const snapped = findNearestNote(pt.svgX, pt.svgY, 34);
      setGestureDrag({
        startClientX: e.clientX,
        startClientY: e.clientY,
        curClientX: e.clientX,
        curClientY: e.clientY,
        svgX: snapped ? snapped.svgX : pt.svgX,
        svgY: snapped ? snapped.svgY : pt.svgY,
        snappedNote: snapped,
      });
      setHoveredSnapNote(snapped);
      return;
    }

    if (activeTool === "freehand" || activeTool === "highlighter") {
      e.currentTarget.setPointerCapture(e.pointerId);
      setActiveStrokePoints([[pt.svgX, pt.svgY]]);
      return;
    }

    if (isDragShapeTool(activeTool)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setActiveDragShape({
        x: pt.svgX,
        y: pt.svgY,
        x2: pt.svgX,
        y2: pt.svgY,
      });
      return;
    }

    const { anchor, measure } = svgPointToAnchor(pt.svgX, pt.svgY);
    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (activeTool === "stamp") {
      const item: ScoreAnnotation = {
        id,
        type: activeStamp.annotationType,
        x: pt.pctX,
        y: pt.pctY,
        anchor,
        text: activeStamp.symbol,
        color: inkColor,
        size: markSize,
        layer: activeStamp.layer,
        measure,
      };
      commitAnnotations([...annotations, item]);
      setSelectedId(id);
      return;
    }

    if (activeTool === "text") {
      const item: ScoreAnnotation = {
        id,
        type: "text",
        x: pt.pctX,
        y: pt.pctY,
        anchor,
        text: customTextDraft.trim() || "Note",
        color: inkColor,
        size: markSize,
        layer: "cue",
        measure,
      };
      commitAnnotations([...annotations, item]);
      setSelectedId(id);
      return;
    }

    if (activeTool === "comment") {
      const item: ScoreAnnotation = {
        id,
        type: "comment",
        x: pt.pctX,
        y: pt.pctY,
        anchor,
        text:
          commentDraft.trim() ||
          "Click to edit this masterclass / audition note...",
        color: "#9a7432",
        layer: "comment",
        measure,
      };
      commitAnnotations([...annotations, item]);
      setSelectedId(id);
      setActiveCommentId(id);
      setCommentDraft("");
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    // 1. Directional Quick Gesture drag
    if (gestureDrag) {
      setGestureDrag((prev) =>
        prev
          ? { ...prev, curClientX: e.clientX, curClientY: e.clientY }
          : null
      );
      return;
    }

    const pt = clientToSvg(e.clientX, e.clientY);
    if (!pt) return;

    // 1B. Magnetic notehead hover highlight while in Quick Gesture mode
    if (
      editorActive &&
      activeTool === "gesture" &&
      !draggingAnn &&
      !draggingSlurHandle &&
      !activeStrokePoints &&
      !activeDragShape
    ) {
      const snapped = findNearestNote(pt.svgX, pt.svgY, 34);
      setHoveredSnapNote((prev) =>
        prev?.noteId === snapped?.noteId ? prev : snapped
      );
    } else if (hoveredSnapNote) {
      setHoveredSnapNote(null);
    }

    // 2. Interactive Slur Handle drag (start / end / curve apex!)
    if (draggingSlurHandle && editorActive) {
      const orig = draggingSlurHandle.orig;
      const p1 = resolveAnchorPoint(orig.anchor, orig.x, orig.y);
      const p2 = resolveAnchorPoint(
        orig.anchor2,
        orig.x2 ?? orig.x,
        orig.y2 ?? orig.y
      );

      let updated: ScoreAnnotation = orig;
      if (draggingSlurHandle.handle === "start") {
        const { anchor, measure } = svgPointToAnchor(pt.svgX, pt.svgY);
        updated = {
          ...orig,
          x: pt.pctX,
          y: pt.pctY,
          anchor,
          measure: measure ?? orig.measure,
        };
      } else if (draggingSlurHandle.handle === "end") {
        const { anchor: anchor2 } = svgPointToAnchor(pt.svgX, pt.svgY);
        updated = {
          ...orig,
          x2: pt.pctX,
          y2: pt.pctY,
          anchor2,
        };
      } else {
        // Apex handle: full 2D control — drag vertically for curve radius and horizontally to shift peak center!
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const dxSpan = p2.x - p1.x;
        const dySpan = p2.y - p1.y;
        const ss = p1.measureLayout?.staffSpace ?? averageStaffSpace;
        const rawShift = Math.abs(dxSpan) > 12 ? (pt.svgX - midX) / dxSpan : 0;
        const clampedShift = Math.max(
          -0.45,
          Math.min(0.45, Math.round(rawShift * 100) / 100)
        );
        const chordYAtShift = midY + clampedShift * dySpan;
        const rawCurve = (pt.svgY - chordYAtShift) / ss;
        const clamped = Math.max(-7, Math.min(7, Math.round(rawCurve * 20) / 20));
        updated = {
          ...orig,
          curveHeight: clamped,
          curveShift: clampedShift,
          flip: clamped > 0,
        };
      }

      setDraggingSlurHandle((prev) => (prev ? { ...prev, moved: true } : null));
      onChangeAnnotations(
        annotations.map((a) => (a.id === orig.id ? updated : a))
      );
      return;
    }

    // 3. Moving an existing annotation in Select mode
    if (draggingAnn && editorActive) {
      const dx = pt.svgX - draggingAnn.startSvgX;
      const dy = pt.svgY - draggingAnn.startSvgY;
      if (!draggingAnn.moved && Math.hypot(dx, dy) < 2) return;

      const orig = draggingAnn.orig;
      const origP1 = resolveAnchorPoint(orig.anchor, orig.x, orig.y);
      const newX1 = origP1.x + dx;
      const newY1 = origP1.y + dy;
      const a1 = svgPointToAnchor(newX1, newY1);

      let patch: Partial<ScoreAnnotation> = {
        x: Math.round((newX1 / svgMetrics.vbW) * 10000) / 100,
        y: Math.round((newY1 / svgMetrics.vbH) * 10000) / 100,
        anchor: a1.anchor,
        measure: a1.measure ?? orig.measure,
      };

      if (typeof orig.x2 === "number" && typeof orig.y2 === "number") {
        const origP2 = resolveAnchorPoint(orig.anchor2, orig.x2, orig.y2);
        const newX2 = origP2.x + dx;
        const newY2 = origP2.y + dy;
        const a2 = svgPointToAnchor(newX2, newY2);
        patch = {
          ...patch,
          x2: Math.round((newX2 / svgMetrics.vbW) * 10000) / 100,
          y2: Math.round((newY2 / svgMetrics.vbH) * 10000) / 100,
          anchor2: a2.anchor,
        };
      }

      if (orig.points && orig.points.length > 0) {
        const dpctX = (dx / svgMetrics.vbW) * 100;
        const dpctY = (dy / svgMetrics.vbH) * 100;
        patch.points = orig.points.map(
          ([px, py]) =>
            [
              Math.round((px + dpctX) * 100) / 100,
              Math.round((py + dpctY) * 100) / 100,
            ] as [number, number]
        );
      }

      setDraggingAnn((prev) => (prev ? { ...prev, moved: true } : null));
      onChangeAnnotations(
        annotations.map((a) => (a.id === orig.id ? { ...orig, ...patch } : a))
      );
      return;
    }

    // 4. Live Freehand / Highlighter stroke
    if (activeStrokePoints) {
      const last = activeStrokePoints[activeStrokePoints.length - 1];
      if (Math.hypot(pt.svgX - last[0], pt.svgY - last[1]) >= 2.5) {
        setActiveStrokePoints((prev) =>
          prev ? [...prev, [pt.svgX, pt.svgY]] : null
        );
      }
      return;
    }

    // 5. Live Shape drag (Slur, Hairpin, Line, Arrow)
    if (activeDragShape) {
      setActiveDragShape((prev) =>
        prev ? { ...prev, x2: pt.svgX, y2: pt.svgY } : null
      );
    }
  };

  const handleCanvasPointerUp = () => {
    // Finish Directional Quick Gesture (snapped cleanly into Fingering / Bowing engraving lanes!)
    if (gestureDrag) {
      const dx = gestureDrag.curClientX - gestureDrag.startClientX;
      const dy = gestureDrag.curClientY - gestureDrag.startClientY;
      const result = resolveGesturePreview(gestureProfile, dx, dy);
      if (result.active) {
        const snapped = gestureDrag.snappedNote;
        let anchor: ScoreAnchor | undefined;
        let measure: number | undefined;
        let finalSvgX = gestureDrag.svgX;
        let finalSvgY = gestureDrag.svgY;

        if (snapped) {
          const isFingering = result.type === "fingering";
          const laneSpaces = computeNoteLaneStaffSpaces(
            snapped,
            isFingering ? "fingering" : "bowing"
          );
          const ml = measureLayouts.find(
            (m) => m.measureIndex === snapped.measureIndex
          );
          const contentW = ml ? Math.max(16, ml.noteEndX - ml.noteStartX) : 100;
          const relX = ml
            ? Math.round(((snapped.svgX - ml.noteStartX) / contentW) * 1000) /
              1000
            : 0.25;

          anchor = {
            measureIndex: snapped.measureIndex,
            relX,
            staffSpacesY: laneSpaces,
            noteIndex: snapped.noteIndex,
            midi: snapped.midi,
          };
          measure = snapped.measureNumber;
          finalSvgX = snapped.svgX;
          finalSvgY = snapped.staffTop + laneSpaces * snapped.staffSpace;
        } else {
          const fallback = svgPointToAnchor(gestureDrag.svgX, gestureDrag.svgY);
          anchor = fallback.anchor;
          measure = fallback.measure;
        }

        const item: ScoreAnnotation = {
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: result.type,
          x: Math.round((finalSvgX / svgMetrics.vbW) * 10000) / 100,
          y: Math.round((finalSvgY / svgMetrics.vbH) * 10000) / 100,
          anchor,
          text: result.symbol,
          color: result.color,
          size: result.type === "fingering" ? "sm" : markSize,
          layer: result.layer,
          measure,
        };

        // If bound to a notehead, cleanly replace any prior fingering (or bowing) on that exact note
        const nextList = snapped
          ? annotations.filter((existing) => {
              const sameNote =
                existing.anchor?.measureIndex === snapped.measureIndex &&
                existing.anchor?.noteIndex === snapped.noteIndex;
              if (!sameNote) return true;
              const isNewBow =
                result.type === "down_bow" || result.type === "up_bow";
              const isExistingBow =
                existing.type === "down_bow" || existing.type === "up_bow";
              if (result.type === "fingering" && existing.type === "fingering")
                return false;
              if (isNewBow && isExistingBow) return false;
              return true;
            })
          : annotations;

        commitAnnotations([...nextList, item]);
        setSelectedId(item.id);
      }
      setGestureDrag(null);
      return;
    }

    // Finish Slur Handle Drag
    if (draggingSlurHandle) {
      if (draggingSlurHandle.moved) {
        setUndoStack((prev) => [
          ...prev.slice(-29),
          annotations.map((a) =>
            a.id === draggingSlurHandle.orig.id ? draggingSlurHandle.orig : a
          ),
        ]);
        setRedoStack([]);
      }
      setDraggingSlurHandle(null);
      return;
    }

    // Finish Annotation Move
    if (draggingAnn) {
      if (draggingAnn.moved) {
        setUndoStack((prev) => [
          ...prev.slice(-29),
          annotations.map((a) =>
            a.id === draggingAnn.orig.id ? draggingAnn.orig : a
          ),
        ]);
        setRedoStack([]);
      }
      setDraggingAnn(null);
      return;
    }

    // Finish Freehand / Highlighter Stroke
    if (activeStrokePoints && activeStrokePoints.length > 0) {
      const isHL = activeTool === "highlighter";
      const [fx, fy] = activeStrokePoints[0];
      const { anchor, measure } = svgPointToAnchor(fx, fy);
      const originLayout = anchor
        ? measureLayouts.find((m) => m.measureIndex === anchor.measureIndex)
        : undefined;
      const contentW = originLayout
        ? Math.max(16, originLayout.noteEndX - originLayout.noteStartX)
        : 100;
      const ss = originLayout?.staffSpace ?? averageStaffSpace;

      const relPoints: [number, number][] | undefined = originLayout
        ? activeStrokePoints.map(([sx, sy]) => [
            Math.round(((sx - fx) / contentW) * 1000) / 1000,
            Math.round(((sy - fy) / ss) * 100) / 100,
          ])
        : undefined;

      const pctPoints: [number, number][] = activeStrokePoints.map(([sx, sy]) => [
        Math.round((sx / svgMetrics.vbW) * 10000) / 100,
        Math.round((sy / svgMetrics.vbH) * 10000) / 100,
      ]);

      const item: ScoreAnnotation = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: isHL ? "highlighter" : "freehand",
        x: pctPoints[0][0],
        y: pctPoints[0][1],
        anchor,
        points: pctPoints,
        relPoints,
        text: isHL ? "highlight" : "pencil",
        color: isHL ? highlightColor : inkColor,
        strokeWidth: isHL ? strokeWidth * 5.2 : strokeWidth,
        layer: "drawing",
        measure,
      };
      commitAnnotations([...annotations, item]);
      setActiveStrokePoints(null);
      return;
    }

    // Finish Dragged Shape (Slur / Hairpin / Line / Arrow)
    if (activeDragShape) {
      const dist = Math.hypot(
        activeDragShape.x2 - activeDragShape.x,
        activeDragShape.y2 - activeDragShape.y
      );
      if (dist >= 10) {
        const shapeType = activeTool as AnnotationType;
        const a1 = svgPointToAnchor(activeDragShape.x, activeDragShape.y);
        const a2 = svgPointToAnchor(activeDragShape.x2, activeDragShape.y2);
        const layer: AnnotationLayer =
          shapeType === "slur"
            ? "bowing"
            : shapeType === "crescendo" || shapeType === "decrescendo"
              ? "dynamic"
              : "drawing";

        const item: ScoreAnnotation = {
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: shapeType,
          x: Math.round((activeDragShape.x / svgMetrics.vbW) * 10000) / 100,
          y: Math.round((activeDragShape.y / svgMetrics.vbH) * 10000) / 100,
          x2: Math.round((activeDragShape.x2 / svgMetrics.vbW) * 10000) / 100,
          y2: Math.round((activeDragShape.y2 / svgMetrics.vbH) * 10000) / 100,
          anchor: a1.anchor,
          anchor2: a2.anchor,
          text: shapeType,
          color: inkColor,
          strokeWidth,
          curveHeight: shapeType === "slur" ? defaultSlurCurve : undefined,
          flip: shapeType === "slur" ? defaultSlurCurve > 0 : undefined,
          layer,
          measure: a1.measure,
        };
        commitAnnotations([...annotations, item]);
        setSelectedId(item.id);
        // For slurs, stay ready to immediately tune its Gold Apex Handle!
        if (shapeType === "slur") {
          setActiveTool("select");
        }
      }
      setActiveDragShape(null);
    }
  };

  const handleAnnotationPointerDown = (
    e: React.PointerEvent,
    ann: ScoreAnnotation
  ) => {
    e.stopPropagation();

    if (editorActive && activeTool === "eraser") {
      deleteById(ann.id);
      return;
    }

    if (ann.type === "comment" && (!editorActive || activeTool === "select")) {
      setActiveCommentId((prev) => (prev === ann.id ? null : ann.id));
    }

    if (!editorActive) return;

    if (activeTool === "select") {
      setSelectedId(ann.id);
      const pt = clientToSvg(e.clientX, e.clientY);
      if (pt) {
        setDraggingAnn({
          id: ann.id,
          startSvgX: pt.svgX,
          startSvgY: pt.svgY,
          orig: ann,
          moved: false,
        });
      }
    }
  };

  // --- Hover Pop-up Grace Period Helpers ---
  const openHotspotHover = (hs: ScoreTextHotspot) => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    setHoveredHotspot(hs);
  };

  const scheduleHotspotClose = () => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
    }
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoveredHotspot(null);
    }, 240);
  };

  const launchMetronomeFromSuggestion = (
    tempo: TempoSuggestion,
    bpmOverride?: number
  ) => {
    setActiveTempoSuggestion(tempo);
    setMetronomeBpm(bpmOverride ?? tempo.bpm);
    setMetronomeBeats(tempo.beatsPerBar);
    setMetronomeOpen(true);
    setMetronomePlaying(true);
    setHoveredHotspot(null);
  };

  const visibleAnnotations = useMemo(
    () => annotations.filter((ann) => visibleLayers[getAnnotationLayer(ann)]),
    [annotations, visibleLayers]
  );

  // --- Cello Algorithmic Fingering Solver (Pin & Re-solve in real time!) ---
  const pinnedConstraints = useMemo(
    () => extractPinnedConstraints(annotations, extractedNotes),
    [annotations, extractedNotes]
  );

  const celloSuggestions = useMemo(() => {
    if (!showFingerSuggestions || isPianoInstrument || extractedNotes.length === 0) {
      return [] as CelloFingeringSuggestion[];
    }
    return solveCelloFingerings(extractedNotes, pinnedConstraints, celloWeights);
  }, [
    showFingerSuggestions,
    isPianoInstrument,
    extractedNotes,
    pinnedConstraints,
    celloWeights,
  ]);

  const unpinnedGhosts = useMemo(
    () => celloSuggestions.filter((s) => !s.isPinned),
    [celloSuggestions]
  );

  const pinnedCount = useMemo(
    () => celloSuggestions.filter((s) => s.isPinned).length,
    [celloSuggestions]
  );

  const buildAnnotationFromGhost = useCallback(
    (sug: CelloFingeringSuggestion): ScoreAnnotation | null => {
      const note = notesByKey.get(`${sug.measureIndex}:${sug.noteIndex}`);
      if (!note) return null;
      const laneSpaces = computeNoteLaneStaffSpaces(note, "fingering");
      const ml = measureLayouts.find(
        (m) => m.measureIndex === note.measureIndex
      );
      const contentW = ml ? Math.max(16, ml.noteEndX - ml.noteStartX) : 100;
      const relX = ml
        ? Math.round(((note.svgX - ml.noteStartX) / contentW) * 1000) / 1000
        : 0.25;
      const finalY = note.staffTop + laneSpaces * note.staffSpace;
      const labelText = sug.showStringHint
        ? `${sug.finger} (${sug.stringName})`
        : sug.finger;

      return {
        id: `ann-${Date.now()}-${sug.measureIndex}-${sug.noteIndex}-${Math.random().toString(36).slice(2, 5)}`,
        type: "fingering",
        x: Math.round((note.svgX / svgMetrics.vbW) * 10000) / 100,
        y: Math.round((finalY / svgMetrics.vbH) * 10000) / 100,
        anchor: {
          measureIndex: note.measureIndex,
          relX,
          staffSpacesY: laneSpaces,
          noteIndex: note.noteIndex,
          midi: note.midi,
        },
        text: labelText,
        color: "#1d4ed8",
        size: "sm",
        layer: "fingering",
        measure: note.measureNumber,
      };
    },
    [
      notesByKey,
      computeNoteLaneStaffSpaces,
      measureLayouts,
      svgMetrics.vbW,
      svgMetrics.vbH,
    ]
  );

  const handleAcceptSingleGhost = useCallback(
    (sug: CelloFingeringSuggestion) => {
      const item = buildAnnotationFromGhost(sug);
      if (!item) return;
      const cleaned = annotations.filter(
        (existing) =>
          !(
            existing.type === "fingering" &&
            existing.anchor?.measureIndex === sug.measureIndex &&
            existing.anchor?.noteIndex === sug.noteIndex
          )
      );
      commitAnnotations([...cleaned, item]);
      setHoveredGhostNoteId(null);
    },
    [annotations, buildAnnotationFromGhost, commitAnnotations]
  );

  const handleAcceptAllGhosts = useCallback(() => {
    if (unpinnedGhosts.length === 0) return;
    const newItems: ScoreAnnotation[] = [];
    for (const g of unpinnedGhosts) {
      const built = buildAnnotationFromGhost(g);
      if (built) newItems.push(built);
    }
    if (newItems.length > 0) {
      commitAnnotations([...annotations, ...newItems]);
      setHoveredGhostNoteId(null);
    }
  }, [annotations, unpinnedGhosts, buildAnnotationFromGhost, commitAnnotations]);

  const handleSelectCelloPreset = (preset: CelloStylePresetId) => {
    setCelloPreset(preset);
    if (preset === "learned") {
      setCelloWeights({ ...learnedWeights });
    } else {
      setCelloWeights({ ...CELLO_STYLE_PRESETS[preset].weights });
    }
  };

  const handleLearnNow = useCallback(async () => {
    const res = learnCelloProfileFromAnnotations(
      extractedNotes,
      annotations,
      learnedWeights,
      learnedSamplesCount
    );
    if (res.learnedNotesDelta === 0) {
      setLearningFeedback(
        "Pin at least one note-bound fingering (via Quick Gesture or clicking a ghost) first."
      );
      return;
    }
    setLearnedWeights(res.weights);
    setLearnedSamplesCount(res.samplesCount);
    setCelloWeights(res.weights);
    setCelloPreset("learned");
    await persistLearnedProfile(res.weights, res.samplesCount);
    const details =
      res.summary.length > 0 ? ` — ${res.summary.join("; ")}` : "";
    setLearningFeedback(
      `Adapted your profile from ${res.learnedNotesDelta} fingered ${
        res.learnedNotesDelta === 1 ? "note" : "notes"
      }${details}.`
    );
    window.setTimeout(() => setLearningFeedback(null), 5000);
  }, [
    extractedNotes,
    annotations,
    learnedWeights,
    learnedSamplesCount,
    persistLearnedProfile,
  ]);

  const commentAnnotations = useMemo(
    () => visibleAnnotations.filter((a) => a.type === "comment"),
    [visibleAnnotations]
  );

  const selectedAnnotation =
    annotations.find((a) => a.id === selectedId) ?? null;

  const activeComment =
    commentAnnotations.find((c) => c.id === activeCommentId) ?? null;

  const updateSelected = (patch: Partial<ScoreAnnotation>) => {
    if (!selectedId) return;
    onChangeAnnotations(
      annotations.map((a) => (a.id === selectedId ? { ...a, ...patch } : a))
    );
  };

  const allLayersVisible = Object.values(visibleLayers).every(Boolean);
  const toggleAllLayers = () => {
    const nextVal = !allLayersVisible;
    setVisibleLayers({
      bowing: nextVal,
      fingering: nextVal,
      dynamic: nextVal,
      cue: nextVal,
      drawing: nextVal,
      comment: nextVal,
    });
  };

  const isPdfUrl = Boolean(
    scoreImageUrl && scoreImageUrl.toLowerCase().includes(".pdf")
  );
  const { vbW, vbH } = svgMetrics;

  // Compute slur geometry (including true 2D peak point for interactive Apex Handle!)
  const computeSlurMetrics = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    curveSpaces: number,
    ss: number,
    curveShift = 0
  ) => {
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const dxSpan = x2 - x1;
    const dySpan = y2 - y1;
    const baseApexX = midX + curveShift * dxSpan;
    const baseApexY = midY + curveShift * dySpan;
    const peakOffset = curveSpaces * ss;
    const apexX = baseApexX;
    const apexY = baseApexY + peakOffset;
    // Quadratic Bézier control point C = Mid + 2*(Apex - Mid) so B(0.5) passes directly through (apexX, apexY)
    const ctrlX = midX + 2 * (apexX - midX);
    const ctrlY = midY + 2 * (apexY - midY);
    return { ctrlX, ctrlY, apexX, apexY, baseApexX, baseApexY };
  };

  const renderShapeSvg = (
    type: AnnotationType,
    p1: { x: number; y: number; measureLayout?: MeasureLayout },
    p2: { x: number; y: number; measureLayout?: MeasureLayout },
    color: string,
    sw: number,
    curveHeight?: number,
    flip?: boolean,
    curveShift = 0
  ) => {
    const ss = p1.measureLayout?.staffSpace ?? averageStaffSpace;
    const effSw = Math.max(1.8, sw * Math.sqrt(markScale));

    if (type === "slur") {
      const curve =
        curveHeight !== undefined ? curveHeight : flip ? 2.2 : -2.2;

      // Cross-system slur handling when responsive reflow puts start & end on different lines!
      const sameSystem =
        !p1.measureLayout ||
        !p2.measureLayout ||
        Math.abs(p1.measureLayout.staffTop - p2.measureLayout.staffTop) < ss * 3.5;

      if (!sameSystem && p1.measureLayout && p2.measureLayout) {
        const endSys1X = p1.measureLayout.staveRight;
        const startSys2X = p2.measureLayout.noteStartX - ss;
        const m1 = computeSlurMetrics(p1.x, p1.y, endSys1X, p1.y, curve * 0.7, ss, 0);
        const m2 = computeSlurMetrics(startSys2X, p2.y, p2.x, p2.y, curve * 0.7, ss, 0);
        return (
          <g fill="none" stroke={color} strokeWidth={effSw} strokeLinecap="round">
            <path d={`M ${p1.x} ${p1.y} Q ${m1.ctrlX} ${m1.ctrlY} ${endSys1X} ${p1.y}`} />
            <path d={`M ${startSys2X} ${p2.y} Q ${m2.ctrlX} ${m2.ctrlY} ${p2.x} ${p2.y}`} />
          </g>
        );
      }

      const { ctrlX, ctrlY } = computeSlurMetrics(
        p1.x,
        p1.y,
        p2.x,
        p2.y,
        curve,
        ss,
        curveShift
      );
      return (
        <path
          d={`M ${p1.x} ${p1.y} Q ${ctrlX} ${ctrlY} ${p2.x} ${p2.y}`}
          fill="none"
          stroke={color}
          strokeWidth={effSw}
          strokeLinecap="round"
        />
      );
    }

    if (type === "crescendo" || type === "decrescendo") {
      const spread = 0.85 * ss * Math.sqrt(markScale);
      if (type === "crescendo") {
        return (
          <path
            d={`M ${p2.x} ${p2.y - spread} L ${p1.x} ${p1.y} L ${p2.x} ${p2.y + spread}`}
            fill="none"
            stroke={color}
            strokeWidth={effSw * 0.85}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      }
      return (
        <path
          d={`M ${p1.x} ${p1.y - spread} L ${p2.x} ${p2.y} L ${p1.x} ${p1.y + spread}`}
          fill="none"
          stroke={color}
          strokeWidth={effSw * 0.85}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }

    if (type === "arrow") {
      const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const headLen = 10 * Math.sqrt(markScale);
      const ax1 = p2.x - headLen * Math.cos(angle - Math.PI / 6);
      const ay1 = p2.y - headLen * Math.sin(angle - Math.PI / 6);
      const ax2 = p2.x - headLen * Math.cos(angle + Math.PI / 6);
      const ay2 = p2.y - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <g stroke={color} strokeWidth={effSw} strokeLinecap="round">
          <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} />
          <path d={`M ${ax1} ${ay1} L ${p2.x} ${p2.y} L ${ax2} ${ay2}`} fill="none" />
        </g>
      );
    }

    return (
      <line
        x1={p1.x}
        y1={p1.y}
        x2={p2.x}
        y2={p2.y}
        stroke={color}
        strokeWidth={effSw}
        strokeLinecap="round"
      />
    );
  };

  // Active gesture preview data (for live HUD)
  const gesturePreview = gestureDrag
    ? resolveGesturePreview(
        gestureProfile,
        gestureDrag.curClientX - gestureDrag.startClientX,
        gestureDrag.curClientY - gestureDrag.startClientY
      )
    : null;

  return (
    <div className="space-y-3">
      {/* Top Score Control Bar — Practice vs Edit Mode Switcher + Markings Scale + Zoom + Metronome */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Primary Mode Segmented Control: Practice & Study (DEFAULT) vs Edit Markings */}
          <div className="inline-flex rounded-xl bg-stone-100 dark:bg-stone-800/90 p-1 border border-stone-200 dark:border-stone-700/80">
            <button
              type="button"
              onClick={() => {
                setStageMode("practice");
                setSelectedId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                stageMode === "practice"
                  ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] shadow-xs"
                  : "text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white"
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              Practice &amp; Study
            </button>
            <button
              type="button"
              onClick={() => {
                setStageMode("edit");
                setHoveredHotspot(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                stageMode === "edit"
                  ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] shadow-xs"
                  : "text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white"
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
              {canEdit ? "Edit Markings" : "Try Editor"}
            </button>
          </div>

          {hasXml && hasImage && (
            <div className="inline-flex rounded-xl bg-stone-100 dark:bg-stone-800/80 p-0.5 border border-stone-200 dark:border-stone-700/80">
              <button
                type="button"
                onClick={() => setViewMode("xml")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  viewMode === "xml"
                    ? "bg-white dark:bg-[#191714] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                    : "text-stone-500 dark:text-stone-400"
                }`}
              >
                <FileMusic className="w-3.5 h-3.5" />
                MusicXML
              </button>
              <button
                type="button"
                onClick={() => setViewMode("image")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  viewMode === "image"
                    ? "bg-white dark:bg-[#191714] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                    : "text-stone-500 dark:text-stone-400"
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Scan
              </button>
            </div>
          )}

          {/* Layer Visibility Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowLayerMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-xs font-medium text-stone-700 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
            >
              {allLayersVisible ? (
                <Eye className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-stone-400" />
              )}
              Layers ({visibleAnnotations.length}/{annotations.length})
            </button>

            {showLayerMenu && (
              <div className="absolute left-0 top-10 z-40 w-52 p-2.5 rounded-2xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 shadow-xl space-y-1">
                <div className="flex items-center justify-between px-2 py-1 border-b border-stone-100 dark:border-stone-800 mb-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 flex items-center gap-1">
                    <Layers className="w-3 h-3" />
                    Markup Layers
                  </span>
                  <button
                    type="button"
                    onClick={toggleAllLayers}
                    className="text-[10px] font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline cursor-pointer"
                  >
                    {allLayersVisible ? "Hide All" : "Show All"}
                  </button>
                </div>
                {(
                  [
                    ["bowing", "Bowings & Slurs"],
                    ["fingering", "Fingerings & Strings"],
                    ["dynamic", "Dynamics & Hairpins"],
                    ["cue", "Articulations & Cues"],
                    ["drawing", "Pencil & Highlighter"],
                    ["comment", "Masterclass Notes"],
                  ] as [AnnotationLayer, string][]
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between px-2 py-1 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-800/60 text-xs text-stone-700 dark:text-stone-300 cursor-pointer"
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={visibleLayers[key]}
                      onChange={() =>
                        setVisibleLayers((prev) => ({
                          ...prev,
                          [key]: !prev[key],
                        }))
                      }
                      className="accent-[#9a7432] rounded"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Metronome Launcher Toggle */}
          <button
            type="button"
            onClick={() => {
              if (!metronomeOpen) {
                setMetronomeOpen(true);
              } else {
                setMetronomePlaying(false);
                setMetronomeOpen(false);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
              metronomeOpen
                ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                : "border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-stone-700 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
            }`}
            title="Open practice metronome"
          >
            <Timer className="w-3.5 h-3.5" />
            Metronome
            {metronomePlaying && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
            )}
          </button>

          {/* Cello Algorithmic Fingering Suggestions Toggle */}
          {!isPianoInstrument && viewMode === "xml" && extractedNotes.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFingerSuggestions((s) => !s)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                showFingerSuggestions
                  ? "bg-emerald-600 dark:bg-emerald-400 text-white dark:text-[#11100e] border-transparent"
                  : "border-emerald-300/80 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200 hover:border-emerald-500"
              }`}
              title="Show algorithmic Cello fingering suggestions (tuned in fifths with extensions & thumb position)"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Suggest Fingerings
            </button>
          )}
        </div>

        {/* Right Controls: Live Markings Size Tuner (Practice + Edit!) & True Reflow Score Zoom */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Post-performance & Edit Markings Size Slider */}
          <div
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] px-2.5 py-1"
            title="Scale bowings, fingerings, and markings size for performance reading"
          >
            <SlidersHorizontal className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
            <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Marks
            </span>
            <input
              type="range"
              min={0.7}
              max={1.8}
              step={0.05}
              value={markScale}
              onChange={(e) => updateMarkScale(Number(e.target.value))}
              aria-label="Markings size"
              className="w-16 sm:w-20 accent-[#9a7432] dark:accent-[#d4af6a] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => updateMarkScale(1.0)}
              className="font-mono text-[11px] text-stone-700 dark:text-stone-300 w-9 text-right hover:text-[#9a7432] cursor-pointer"
              title="Reset markings size to 100%"
            >
              {Math.round(markScale * 100)}%
            </button>
          </div>

          {/* Responsive Reflow Notation Zoom */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] px-2 py-1">
            <button
              type="button"
              onClick={() =>
                setZoom((z) =>
                  Math.max(0.7, Math.round((z - 0.1) * 100) / 100)
                )
              }
              className="p-1 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
              title="Zoom out score (reflows measures)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1.0)}
              className="font-mono text-[11px] text-stone-600 dark:text-stone-300 w-10 text-center hover:text-[#9a7432] cursor-pointer"
              title="Reset score zoom to 100%"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() =>
                setZoom((z) =>
                  Math.min(1.6, Math.round((z + 0.1) * 100) / 100)
                )
              }
              className="p-1 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
              title="Zoom in score (reflows measures)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Practice Mode subtle discovery hint */}
      {stageMode === "practice" && scoreHotspots.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800/80 text-[11px] text-stone-500 dark:text-stone-400">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a] shrink-0" />
            <span>
              <strong className="text-stone-700 dark:text-stone-200">
                Practice &amp; Study Mode:
              </strong>{" "}
              Hover over underlined score terms (like{" "}
              <em className="font-serif text-stone-700 dark:text-stone-200">
                {scoreHotspots
                  .slice(0, 2)
                  .map((h) => h.text)
                  .join(", ")}
              </em>
              ) for instant definitions &amp; tempo metronome. Switch to{" "}
              <strong className="text-stone-700 dark:text-stone-200">
                {canEdit ? "Edit Markings" : "Try Editor"}
              </strong>{" "}
              to add bowings, fingerings, or slurs.
            </span>
          </span>
        </div>
      )}

      {/* Docked Practice Metronome, Drills & Tuner/Drone Strip */}
      <PracticeMetronomeBar
        isOpen={metronomeOpen}
        bpm={metronomeBpm}
        beatsPerBar={metronomeBeats}
        isPlaying={metronomePlaying}
        suggestion={activeTempoSuggestion}
        edgeFlashEnabled={edgeFlashEnabled}
        edgeFlashIntensity={edgeFlashIntensity}
        onChangeBpm={setMetronomeBpm}
        onChangeBeatsPerBar={setMetronomeBeats}
        onTogglePlay={() => setMetronomePlaying((p) => !p)}
        onToggleEdgeFlash={() => setEdgeFlashEnabled((e) => !e)}
        onChangeEdgeFlashIntensity={setEdgeFlashIntensity}
        onVisualPulse={handleVisualPulse}
        onClose={() => {
          setMetronomePlaying(false);
          setEdgePulse(null);
          setMetronomeOpen(false);
        }}
      />

      {/* Cello Algorithmic Fingering & Adaptive Learning Panel */}
      <CelloFingeringPanel
        isOpen={showFingerSuggestions && !isPianoInstrument}
        activePreset={celloPreset}
        weights={celloWeights}
        learnedSamplesCount={learnedSamplesCount}
        pinnedCount={pinnedCount}
        ghostCount={unpinnedGhosts.length}
        learningFeedback={learningFeedback}
        onSelectPreset={handleSelectCelloPreset}
        onChangeWeights={(nextW) => {
          setCelloWeights(nextW);
          setCelloPreset("learned");
        }}
        onAcceptAllGhosts={handleAcceptAllGhosts}
        onLearnNow={handleLearnNow}
        onClose={() => setShowFingerSuggestions(false)}
      />

      {/* Read-only Sandbox Banner (only shown when Edit Mode opened on read-only edition) */}
      {editorActive && !canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/60 text-xs text-amber-950 dark:text-amber-100">
          <span>
            <strong>Sandbox Editor:</strong> Try Quick Gestures, Music Stamps,
            Pencil, Highlighter, and adjustable Slurs. Fork this edition to save
            your markings permanently.
          </span>
          {onRequestFork && (
            <button
              type="button"
              onClick={onRequestFork}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] font-semibold cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              Fork &amp; Save Copy
            </button>
          )}
        </div>
      )}

      {/* Mature Score-Reader Editor Dock (ONLY visible in Edit Mode!) */}
      {editorActive && (
        <div className="rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/90 dark:border-stone-800/90 p-3 space-y-3 shadow-xs">
          {/* Row 1: Primary Tools + Color Swatches + Size + Undo/Redo */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "gesture", label: "Quick Gesture", hint: "G", icon: Hand },
                { id: "select", label: "Select", hint: "V", icon: MousePointer2 },
                { id: "stamp", label: "Stamps", hint: "S", icon: Stamp },
                { id: "freehand", label: "Pencil", hint: "P", icon: Pencil },
                {
                  id: "highlighter",
                  label: "Highlight",
                  hint: "H",
                  icon: Highlighter,
                },
                { id: "slur", label: "Slur", hint: "Drag", icon: Spline },
                { id: "crescendo", label: "Cresc <", hint: "Drag", icon: null },
                { id: "decrescendo", label: "Dim >", hint: "Drag", icon: null },
                { id: "line", label: "Line", hint: "Drag", icon: Minus },
                { id: "arrow", label: "Arrow", hint: "Drag", icon: ArrowUpRight },
                { id: "text", label: "Text", hint: "T", icon: Type },
                {
                  id: "comment",
                  label: "Note",
                  hint: "C",
                  icon: MessageSquarePlus,
                },
                { id: "eraser", label: "Eraser", hint: "E", icon: Eraser },
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              const isActive = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  title={`${tool.label} (${tool.hint})`}
                  onClick={() => setActiveTool(tool.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] shadow-xs"
                      : "bg-white dark:bg-[#191714] text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                  }`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5" />}
                  {tool.label}
                </button>
              );
            })}

            {/* Right Dock: Colors, Size, Undo/Redo/Clear */}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                {(activeTool === "highlighter"
                  ? HIGHLIGHTER_COLORS
                  : INK_COLORS
                ).map((c) => {
                  const chosen =
                    activeTool === "highlighter"
                      ? highlightColor === c.hex
                      : inkColor === c.hex;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      title={c.name}
                      onClick={() => {
                        if (activeTool === "highlighter")
                          setHighlightColor(c.hex);
                        else setInkColor(c.hex);
                        if (selectedId && activeTool === "select") {
                          updateSelected({ color: c.hex });
                        }
                      }}
                      className={`w-4 h-4 rounded-full border border-stone-400/60 dark:border-stone-500/70 transition-transform cursor-pointer ${
                        chosen
                          ? "ring-2 ring-offset-1 ring-stone-900 dark:ring-[#d4af6a] scale-110"
                          : "hover:scale-110"
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  );
                })}
              </div>

              {activeTool === "freehand" ||
              activeTool === "highlighter" ||
              isDragShapeTool(activeTool) ? (
                <div className="inline-flex items-center gap-1 px-1.5 py-1 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                  {[
                    { label: "Fine", val: 1.8 },
                    { label: "Med", val: 2.6 },
                    { label: "Bold", val: 4.0 },
                  ].map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => setStrokeWidth(s.val)}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                        strokeWidth === s.val
                          ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                          : "text-stone-500 dark:text-stone-400"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="inline-flex items-center gap-0.5 px-1 py-1 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                  {(["sm", "md", "lg"] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => {
                        setMarkSize(sz);
                        if (selectedId && activeTool === "select") {
                          updateSelected({ size: sz });
                        }
                      }}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer ${
                        markSize === sz
                          ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                          : "text-stone-500 dark:text-stone-400"
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              )}

              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  title="Undo (Cmd+Z)"
                  className="p-1.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-stone-600 dark:text-stone-300 disabled:opacity-35 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  title="Redo (Cmd+Shift+Z)"
                  className="p-1.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-stone-600 dark:text-stone-300 disabled:opacity-35 cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                {annotations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm("Clear all markings on this edition?")
                      ) {
                        commitAnnotations([]);
                        setSelectedId(null);
                      }
                    }}
                    title="Clear all markings"
                    className="p-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Row 2A: Quick Directional Gesture Bar (Strings vs Piano mechanics!) */}
          {activeTool === "gesture" && (
            <div className="pt-2.5 border-t border-stone-200/80 dark:border-stone-800/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 mr-1">
                  Mechanics:
                </span>
                <button
                  type="button"
                  onClick={() => setGestureProfile("strings")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    gestureProfile === "strings"
                      ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                      : "bg-white dark:bg-[#191714] text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-800"
                  }`}
                >
                  Strings (Bowings + 1–4 &amp; ϙ)
                </button>
                <button
                  type="button"
                  onClick={() => setGestureProfile("piano")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    gestureProfile === "piano"
                      ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                      : "bg-white dark:bg-[#191714] text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-800"
                  }`}
                >
                  Piano (1–5 RH/LH + Pedal)
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-600 dark:text-stone-300">
                {gestureProfile === "strings" ? (
                  <>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                      <strong className="text-red-600 dark:text-red-400">
                        ↓ Drag Down
                      </strong>{" "}
                      = ⊓
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                      <strong className="text-blue-600 dark:text-blue-400">
                        ↑ Drag Up
                      </strong>{" "}
                      = ∨
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                      <strong className="text-blue-600 dark:text-blue-400">
                        → Drag Right
                      </strong>{" "}
                      = 1 → 2 → 3 → 4
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                      <strong className="text-blue-600 dark:text-blue-400">
                        ← Drag Left
                      </strong>{" "}
                      = ϙ Thumb
                    </span>
                  </>
                ) : (
                  <>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                      <strong className="text-blue-600 dark:text-blue-400">
                        → Drag Right
                      </strong>{" "}
                      = RH 1 → 5
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                      <strong className="text-purple-600 dark:text-purple-400">
                        ← Drag Left
                      </strong>{" "}
                      = LH 1 → 5
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                      <strong>↓ Down</strong> = Ped.
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                      <strong>↑ Up</strong> = ✳
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Row 2B: Music Stamps Palette */}
          {activeTool === "stamp" && (
            <div className="pt-2.5 border-t border-stone-200/80 dark:border-stone-800/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ["bowings", "Bowings & Technique"],
                      ["fingerings", "Fingerings & Strings"],
                      ["dynamics", "Dynamics & Expression"],
                      ["articulations", "Articulations & Cues"],
                    ] as const
                  ).map(([g, label]) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setStampGroup(g)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        stampGroup === g
                          ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                          : "bg-white dark:bg-[#191714] text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-800 hover:border-[#9a7432]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  Selected:{" "}
                  <strong className="text-stone-900 dark:text-[#f3efe6]">
                    {activeStamp.symbol} ({activeStamp.label})
                  </strong>{" "}
                  — click score to stamp
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {MUSIC_STAMPS.filter((s) => s.group === stampGroup).map(
                  (stamp) => {
                    const isSel = activeStamp.id === stamp.id;
                    return (
                      <button
                        key={stamp.id}
                        type="button"
                        title={stamp.label}
                        onClick={() => {
                          setActiveStamp(stamp);
                          setInkColor(stamp.defaultColor);
                        }}
                        className={`min-w-[36px] px-2.5 py-1.5 rounded-xl border text-sm font-bold transition-all cursor-pointer ${
                          stamp.italic
                            ? "font-serif italic"
                            : stamp.mono
                              ? "font-mono text-xs"
                              : "font-serif"
                        } ${
                          isSel
                            ? "bg-[#1a1816] dark:bg-[#f3efe6] text-[#faf8f4] dark:text-[#11100e] border-transparent shadow-xs scale-105"
                            : "bg-white dark:bg-[#191714] text-stone-800 dark:text-stone-200 border-stone-200 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                        }`}
                      >
                        {stamp.symbol}
                      </button>
                    );
                  }
                )}
              </div>
            </div>
          )}

          {/* Contextual sub-bars */}
          {activeTool === "slur" && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-200/80 dark:border-stone-800/80 text-xs text-stone-600 dark:text-stone-300">
              <span>
                Drag from start note to end note, then pull the{" "}
                <strong className="text-[#9a7432] dark:text-[#d4af6a]">
                  Gold Apex Handle
                </strong>{" "}
                up/down to tune curve radius.
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium">Default arch:</span>
                <input
                  type="range"
                  min={-5.5}
                  max={5.5}
                  step={0.2}
                  value={defaultSlurCurve}
                  onChange={(e) => setDefaultSlurCurve(Number(e.target.value))}
                  className="w-24 accent-[#9a7432] dark:accent-[#d4af6a] cursor-pointer"
                />
                <span className="font-mono text-[11px] w-14 text-right">
                  {defaultSlurCurve <= 0
                    ? `⌒ ${Math.abs(defaultSlurCurve).toFixed(1)}`
                    : `∪ ${defaultSlurCurve.toFixed(1)}`}
                </span>
              </div>
            </div>
          )}

          {(activeTool === "crescendo" ||
            activeTool === "decrescendo" ||
            activeTool === "line" ||
            activeTool === "arrow") && (
            <p className="text-[11px] text-stone-500 dark:text-stone-400 pt-2 border-t border-stone-200/80 dark:border-stone-800/80">
              Click and drag directly on the score from start to end to place a{" "}
              <strong>{activeTool}</strong>.
            </p>
          )}

          {activeTool === "text" && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/80 dark:border-stone-800/80">
              <span className="text-xs font-medium text-stone-500">
                Label text:
              </span>
              <input
                type="text"
                value={customTextDraft}
                onChange={(e) => setCustomTextDraft(e.target.value)}
                placeholder="e.g. 2nd pos., dolce, listen to violas..."
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              />
              <span className="text-[11px] text-stone-400">
                Click score to place
              </span>
            </div>
          )}

          {activeTool === "comment" && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/80 dark:border-stone-800/80">
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Write a masterclass or bowing rationale note, then click on the measure to drop a numbered pin..."
                className="flex-1 min-w-[240px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              />
            </div>
          )}

          {activeTool === "eraser" && (
            <p className="text-[11px] text-rose-700 dark:text-rose-300 pt-2 border-t border-stone-200/80 dark:border-stone-800/80">
              Eraser active — click any stamp, pencil stroke, highlight, slur,
              or pin on the score to remove it.
            </p>
          )}

          {/* Selected Annotation Inspector (with Per-Mark Size + Slur Curve Radius Slider!) */}
          {selectedAnnotation && (
            <div className="flex flex-wrap items-center gap-2.5 pt-2.5 border-t border-amber-200/80 dark:border-amber-800/50 bg-amber-50/70 dark:bg-amber-950/25 -mx-3 -mb-3 px-3 py-2.5 rounded-b-2xl">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                Selected ({selectedAnnotation.type.replace("_", " ")}):
              </span>

              {selectedAnnotation.type !== "slur" &&
                selectedAnnotation.type !== "freehand" &&
                selectedAnnotation.type !== "highlighter" &&
                selectedAnnotation.type !== "crescendo" &&
                selectedAnnotation.type !== "decrescendo" &&
                selectedAnnotation.type !== "line" &&
                selectedAnnotation.type !== "arrow" && (
                  <>
                    <input
                      type="text"
                      value={selectedAnnotation.text}
                      onChange={(e) => updateSelected({ text: e.target.value })}
                      className="flex-1 min-w-[140px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
                    />
                    {selectedAnnotation.type !== "comment" && (
                      <div className="inline-flex items-center gap-1.5 text-[11px] text-stone-600 dark:text-stone-300">
                        <span>Size:</span>
                        <input
                          type="range"
                          min={0.6}
                          max={2.0}
                          step={0.1}
                          value={selectedAnnotation.fontScale ?? 1.0}
                          onChange={(e) =>
                            updateSelected({
                              fontScale: Number(e.target.value),
                            })
                          }
                          className="w-20 accent-[#9a7432] dark:accent-[#d4af6a] cursor-pointer"
                        />
                        <span className="font-mono w-9">
                          {Math.round(
                            (selectedAnnotation.fontScale ?? 1.0) * 100
                          )}
                          %
                        </span>
                      </div>
                    )}
                  </>
                )}

              {selectedAnnotation.type === "slur" && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-700 dark:text-stone-200">
                  <span>Curve:</span>
                  <input
                    type="range"
                    min={-6.5}
                    max={6.5}
                    step={0.15}
                    value={
                      selectedAnnotation.curveHeight ??
                      (selectedAnnotation.flip ? 2.2 : -2.2)
                    }
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      updateSelected({ curveHeight: val, flip: val > 0 });
                    }}
                    className="w-24 accent-[#9a7432] dark:accent-[#d4af6a] cursor-pointer"
                  />
                  <span className="font-mono text-[11px] w-12">
                    {(selectedAnnotation.curveHeight ??
                      (selectedAnnotation.flip ? 2.2 : -2.2)) <= 0
                      ? `⌒ ${Math.abs(
                          selectedAnnotation.curveHeight ??
                            (selectedAnnotation.flip ? 2.2 : -2.2)
                        ).toFixed(1)}`
                      : `∪ ${(
                          selectedAnnotation.curveHeight ??
                          (selectedAnnotation.flip ? 2.2 : -2.2)
                        ).toFixed(1)}`}
                  </span>
                  <span>Center:</span>
                  <input
                    type="range"
                    min={-0.45}
                    max={0.45}
                    step={0.02}
                    value={selectedAnnotation.curveShift ?? 0}
                    onChange={(e) =>
                      updateSelected({ curveShift: Number(e.target.value) })
                    }
                    className="w-20 accent-[#9a7432] dark:accent-[#d4af6a] cursor-pointer"
                  />
                  {(selectedAnnotation.curveShift ?? 0) !== 0 && (
                    <button
                      type="button"
                      onClick={() => updateSelected({ curveShift: 0 })}
                      className="px-1.5 py-0.5 rounded bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-[10px] font-medium cursor-pointer"
                    >
                      Center
                    </button>
                  )}
                  <span className="text-[11px] text-stone-500 dark:text-stone-400">
                    (drag gold diamond in any direction)
                  </span>
                </div>
              )}

              <input
                type="number"
                value={selectedAnnotation.measure ?? ""}
                onChange={(e) =>
                  updateSelected({
                    measure: e.target.value
                      ? Number(e.target.value)
                      : undefined,
                  })
                }
                placeholder="m. #"
                className="w-16 px-2 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-mono"
              />

              <button
                type="button"
                onClick={() => deleteById(selectedAnnotation.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer ml-auto"
              >
                <Trash2 className="w-3 h-3" />
                Delete
              </button>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Responsive Reflow Score Paper Surface (with forScore-style Blinking Edges!) */}
      <div
        ref={paperWrapRef}
        className="relative rounded-2xl border border-stone-200 dark:border-stone-700/80 bg-[#fffdf9] shadow-sm p-3 sm:p-5 overflow-visible"
      >
        {/* Blinking Score Edges Visual Metronome Overlay (zero layout shift, works in silent mode!) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-2xl z-30 transition-opacity ${
            edgePulse ? "opacity-100 duration-75" : "opacity-0 duration-200"
          }`}
          style={
            edgePulse
              ? (() => {
                  const vivid = edgePulse.intensity === "vivid";
                  const rgb = edgePulse.isSilentBar
                    ? "56, 189, 248" // sky blue on silent bar visual pulse
                    : edgePulse.isDownbeat
                      ? "212, 175, 106" // warm conservatory gold on Beat 1
                      : "52, 211, 153"; // crisp emerald on beats 2..N
                  const borderPx = vivid ? 6 : 3.5;
                  const insetBlur = vivid ? 34 : 20;
                  const outerBlur = vivid ? 30 : 16;
                  const innerAlpha = vivid ? 0.52 : 0.28;
                  const outerAlpha = vivid ? 0.62 : 0.34;
                  return {
                    boxShadow: `inset 0 0 0 ${borderPx}px rgba(${rgb}, 0.92), inset 0 0 ${insetBlur}px rgba(${rgb}, ${innerAlpha}), 0 0 ${outerBlur}px rgba(${rgb}, ${outerAlpha})`,
                  };
                })()
              : undefined
          }
        />
        {!hasXml && !hasImage ? (
          <div className="p-12 text-center space-y-2 text-stone-600">
            <FileMusic className="w-10 h-10 mx-auto text-stone-400" />
            <p className="font-serif text-lg font-semibold text-stone-800">
              No MusicXML or Score Scan Attached Yet
            </p>
            <p className="text-xs text-stone-500 max-w-md mx-auto">
              Upload a MusicXML score or attach a public-domain score scan in an
              edition to render interactive notation and place bowings,
              fingerings, and music stamps.
            </p>
          </div>
        ) : isPdfUrl && viewMode === "image" ? (
          <iframe
            src={scoreImageUrl!}
            title="Score PDF Scan"
            className="w-full h-[660px] border-0 rounded-xl"
          />
        ) : (
          <div className="relative w-full">
            {/* Underlying Responsive OSMD Score SVG or Image Scan */}
            {viewMode === "xml" && hasXml ? (
              <div className="relative min-h-[220px]">
                {rendering && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#fffdf9]/85">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-stone-600">
                      <Loader2 className="w-4 h-4 animate-spin text-[#9a7432]" />
                      Engraving MusicXML score...
                    </div>
                  </div>
                )}
                {renderError && (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {renderError}
                  </div>
                )}
                <div ref={osmdContainerRef} className="w-full" />
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={scoreImageUrl!}
                alt="Orchestral excerpt score scan"
                className="w-full h-auto block select-none"
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    const rect = img.getBoundingClientRect();
                    setSvgMetrics({
                      pxW: rect.width || img.naturalWidth,
                      pxH: rect.height || img.naturalHeight,
                      vbW: 960,
                      vbH: Math.round(
                        960 * (img.naturalHeight / img.naturalWidth)
                      ),
                    });
                    setMeasureLayouts([]);
                  }
                }}
              />
            )}

            {/* Measure-Anchored Interactive Vector Annotation & Hover-Discovery Overlay */}
            <svg
              ref={svgOverlayRef}
              viewBox={`0 0 ${vbW} ${vbH}`}
              preserveAspectRatio="none"
              style={{
                width: viewMode === "xml" ? `${svgMetrics.pxW}px` : "100%",
                height: viewMode === "xml" ? `${svgMetrics.pxH}px` : "100%",
                maxWidth: "100%",
              }}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              className={`absolute top-0 left-0 z-20 select-none ${
                editorActive ? "touch-none" : ""
              } ${
                !editorActive
                  ? "cursor-default"
                  : activeTool === "select"
                    ? "cursor-default"
                    : activeTool === "eraser"
                      ? "cursor-pointer"
                      : "cursor-crosshair"
              }`}
            >
              {/* Pass 0: Practice-Mode Hover Hotspots over Engraved Score Terms & Tempo Markings */}
              {!editorActive &&
                scoreHotspots.map((hs) => {
                  const isHov = hoveredHotspot?.id === hs.id;
                  return (
                    <g
                      key={hs.id}
                      className="cursor-help"
                      onMouseEnter={() => openHotspotHover(hs)}
                      onMouseLeave={scheduleHotspotClose}
                      onClick={(e) => {
                        e.stopPropagation();
                        openHotspotHover(hs);
                      }}
                    >
                      <rect
                        x={hs.x - 4}
                        y={hs.y - 3}
                        width={hs.w + 8}
                        height={hs.h + 7}
                        rx={4}
                        fill={isHov ? "rgba(154, 116, 50, 0.14)" : "transparent"}
                      />
                      <line
                        x1={hs.x}
                        y1={hs.y + hs.h + 1.5}
                        x2={hs.x + hs.w}
                        y2={hs.y + hs.h + 1.5}
                        stroke={hs.tempo ? "#9a7432" : "#b45309"}
                        strokeWidth={isHov ? 1.8 : 1.2}
                        strokeDasharray="2.5 2.5"
                        strokeOpacity={isHov ? 0.95 : 0.65}
                      />
                      {hs.tempo && (
                        <g transform={`translate(${hs.x + hs.w + 9}, ${hs.y + hs.h * 0.5})`}>
                          <circle
                            r={6}
                            fill={isHov ? "#9a7432" : "#faf8f4"}
                            stroke="#9a7432"
                            strokeWidth={1.2}
                          />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize={7}
                            fontWeight={700}
                            fill={isHov ? "#ffffff" : "#9a7432"}
                            fontFamily="Georgia, serif"
                          >
                            ♩
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

              {/* Pass 1: Highlighter strokes */}
              {visibleAnnotations
                .filter((a) => a.type === "highlighter")
                .map((ann) => {
                  const pts = resolveStrokePoints(ann);
                  if (pts.length === 0) return null;
                  const isSel = selectedId === ann.id;
                  return (
                    <path
                      key={ann.id}
                      d={buildSmoothSvgPath(pts)}
                      fill="none"
                      stroke={defaultColorForAnnotation(ann)}
                      strokeWidth={(ann.strokeWidth ?? 15) * Math.sqrt(markScale)}
                      strokeOpacity={0.38}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ mixBlendMode: "multiply" }}
                      className={
                        editorActive &&
                        (activeTool === "select" || activeTool === "eraser")
                          ? "cursor-pointer"
                          : undefined
                      }
                      onPointerDown={(e) => handleAnnotationPointerDown(e, ann)}
                      filter={isSel ? "drop-shadow(0 0 3px #d97706)" : undefined}
                    />
                  );
                })}

              {/* Pass 2: Freehand Pencil strokes */}
              {visibleAnnotations
                .filter((a) => a.type === "freehand")
                .map((ann) => {
                  const pts = resolveStrokePoints(ann);
                  if (pts.length === 0) return null;
                  const isSel = selectedId === ann.id;
                  return (
                    <path
                      key={ann.id}
                      d={buildSmoothSvgPath(pts)}
                      fill="none"
                      stroke={defaultColorForAnnotation(ann)}
                      strokeWidth={(ann.strokeWidth ?? 2.4) * Math.sqrt(markScale)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={
                        editorActive &&
                        (activeTool === "select" || activeTool === "eraser")
                          ? "cursor-pointer"
                          : undefined
                      }
                      onPointerDown={(e) => handleAnnotationPointerDown(e, ann)}
                      filter={isSel ? "drop-shadow(0 0 3px #d97706)" : undefined}
                    />
                  );
                })}

              {/* Pass 3: Shapes (Slurs with 3-point interactive handles, Hairpins, Lines, Arrows) */}
              {visibleAnnotations
                .filter(
                  (a) =>
                    (a.type === "slur" ||
                      a.type === "crescendo" ||
                      a.type === "decrescendo" ||
                      a.type === "line" ||
                      a.type === "arrow") &&
                    (a.anchor2 !== undefined ||
                      (typeof a.x2 === "number" && typeof a.y2 === "number"))
                )
                .map((ann) => {
                  const p1 = resolveAnchorPoint(ann.anchor, ann.x, ann.y);
                  const p2 = resolveAnchorPoint(
                    ann.anchor2,
                    ann.x2 ?? ann.x,
                    ann.y2 ?? ann.y
                  );
                  const isSel = selectedId === ann.id;
                  const ss = p1.measureLayout?.staffSpace ?? averageStaffSpace;
                  const curve =
                    ann.curveHeight !== undefined
                      ? ann.curveHeight
                      : ann.flip
                        ? 2.2
                        : -2.2;
                  const slurMetrics =
                    ann.type === "slur"
                      ? computeSlurMetrics(
                          p1.x,
                          p1.y,
                          p2.x,
                          p2.y,
                          curve,
                          ss,
                          ann.curveShift ?? 0
                        )
                      : null;

                  return (
                    <g key={ann.id}>
                      <g
                        onPointerDown={(e) =>
                          handleAnnotationPointerDown(e, ann)
                        }
                        className={
                          editorActive &&
                          (activeTool === "select" || activeTool === "eraser")
                            ? "cursor-grab active:cursor-grabbing"
                            : undefined
                        }
                        filter={
                          isSel ? "drop-shadow(0 0 3px #d97706)" : undefined
                        }
                      >
                        <line
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke="transparent"
                          strokeWidth={16}
                        />
                        {renderShapeSvg(
                          ann.type,
                          p1,
                          p2,
                          defaultColorForAnnotation(ann),
                          ann.strokeWidth ?? 2.4,
                          ann.curveHeight,
                          ann.flip,
                          ann.curveShift ?? 0
                        )}
                      </g>

                      {/* Interactive 3-Point Slur Handles (Start, End, Gold 2D Apex Curve Tuner!) */}
                      {editorActive &&
                        isSel &&
                        ann.type === "slur" &&
                        slurMetrics && (
                          <g>
                            <line
                              x1={slurMetrics.baseApexX}
                              y1={slurMetrics.baseApexY}
                              x2={slurMetrics.apexX}
                              y2={slurMetrics.apexY}
                              stroke="#d97706"
                              strokeWidth={1.1}
                              strokeDasharray="3 2"
                            />
                            {/* Start Handle */}
                            <circle
                              cx={p1.x}
                              cy={p1.y}
                              r={5}
                              fill="#ffffff"
                              stroke="#d97706"
                              strokeWidth={2}
                              className="cursor-move"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDraggingSlurHandle({
                                  id: ann.id,
                                  handle: "start",
                                  orig: ann,
                                  moved: false,
                                });
                              }}
                            />
                            {/* End Handle */}
                            <circle
                              cx={p2.x}
                              cy={p2.y}
                              r={5}
                              fill="#ffffff"
                              stroke="#d97706"
                              strokeWidth={2}
                              className="cursor-move"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDraggingSlurHandle({
                                  id: ann.id,
                                  handle: "end",
                                  orig: ann,
                                  moved: false,
                                });
                              }}
                            />
                            {/* Gold Apex Curve Radius & Center Shift Diamond */}
                            <g
                              transform={`translate(${slurMetrics.apexX}, ${slurMetrics.apexY})`}
                              className="cursor-move"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDraggingSlurHandle({
                                  id: ann.id,
                                  handle: "apex",
                                  orig: ann,
                                  moved: false,
                                });
                              }}
                            >
                              <rect
                                x={-5.5}
                                y={-5.5}
                                width={11}
                                height={11}
                                rx={2}
                                transform="rotate(45)"
                                fill="#d97706"
                                stroke="#ffffff"
                                strokeWidth={1.8}
                              />
                            </g>
                          </g>
                        )}
                    </g>
                  );
                })}

              {/* Pass 4: Stamps, Bowings, Fingerings, Dynamics, Text, Comment Pins */}
              {visibleAnnotations
                .filter(
                  (a) =>
                    a.type !== "highlighter" &&
                    a.type !== "freehand" &&
                    a.type !== "slur" &&
                    a.type !== "crescendo" &&
                    a.type !== "decrescendo" &&
                    a.type !== "line" &&
                    a.type !== "arrow"
                )
                .map((ann) => {
                  const pt = resolveAnchorPoint(ann.anchor, ann.x, ann.y);
                  const isSel = selectedId === ann.id;
                  const color = defaultColorForAnnotation(ann);
                  const baseSize = SIZE_FONT_PX[ann.size ?? "md"];
                  const perMarkScale = ann.fontScale ?? 1.0;

                  if (ann.type === "comment") {
                    const pinIdx =
                      commentAnnotations.findIndex((c) => c.id === ann.id) + 1;
                    const isOpen = activeCommentId === ann.id;
                    const pinR = (isOpen || isSel ? 11.5 : 10) * Math.sqrt(markScale);
                    return (
                      <g
                        key={ann.id}
                        transform={`translate(${pt.x}, ${pt.y})`}
                        onPointerDown={(e) =>
                          handleAnnotationPointerDown(e, ann)
                        }
                        className="cursor-pointer"
                      >
                        <circle
                          r={pinR}
                          fill={isOpen ? "#1a1816" : "#9a7432"}
                          stroke="#fffdf9"
                          strokeWidth={2}
                          filter={
                            isSel
                              ? "drop-shadow(0 0 4px #d97706)"
                              : "drop-shadow(0 1px 2px rgba(0,0,0,0.28))"
                          }
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={isOpen ? "#d4af6a" : "#ffffff"}
                          fontSize={10.5 * Math.sqrt(markScale)}
                          fontWeight={700}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {pinIdx}
                        </text>
                      </g>
                    );
                  }

                  const isItalic =
                    ann.type === "dynamic" ||
                    ann.type === "string" ||
                    (/^[a-z]/i.test(ann.text) &&
                      ann.text.length > 2 &&
                      !/^[A-Z]{2}$/.test(ann.text));
                  const isMono =
                    ann.type === "fingering" ||
                    /^(WB|UH|LH|Mid|0|1|2|3|4|5|ϙ|x4|½ pos)/.test(ann.text);

                  const displaySymbol =
                    ann.type === "down_bow"
                      ? "⊓"
                      : ann.type === "up_bow"
                        ? "∨"
                        : ann.text;

                  const effectiveSize =
                    (ann.type === "down_bow" || ann.type === "up_bow"
                      ? baseSize + 3
                      : ann.type === "fingering"
                        ? Math.max(12, baseSize - 3)
                        : baseSize) *
                    markScale *
                    perMarkScale;

                  return (
                    <g
                      key={ann.id}
                      transform={`translate(${pt.x}, ${pt.y})`}
                      onPointerDown={(e) => handleAnnotationPointerDown(e, ann)}
                      className={
                        editorActive && activeTool === "select"
                          ? "cursor-grab active:cursor-grabbing"
                          : editorActive && activeTool === "eraser"
                            ? "cursor-pointer"
                            : "cursor-default"
                      }
                    >
                      {editorActive && isSel && (
                        <rect
                          x={-(displaySymbol.length * effectiveSize * 0.36 + 8)}
                          y={-(effectiveSize * 0.65 + 4)}
                          width={
                            displaySymbol.length * effectiveSize * 0.72 + 16
                          }
                          height={effectiveSize * 1.3 + 8}
                          rx={5}
                          fill="rgba(217, 119, 6, 0.12)"
                          stroke="#d97706"
                          strokeWidth={1.5}
                          strokeDasharray="3 2"
                        />
                      )}
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={color}
                        stroke="#fffdf9"
                        strokeWidth={Math.max(2.6, 3.2 * Math.sqrt(markScale))}
                        paintOrder="stroke"
                        fontSize={effectiveSize}
                        fontWeight={700}
                        fontStyle={isItalic ? "italic" : "normal"}
                        fontFamily={
                          isMono
                            ? "ui-monospace, SFMono-Regular, Menlo, monospace"
                            : "Georgia, 'Times New Roman', serif"
                        }
                      >
                        {displaySymbol}
                      </text>
                    </g>
                  );
                })}

              {/* Pass 5: Interactive Ghost Cello Fingering Suggestions (click any ghost to pin & re-solve!) */}
              {showFingerSuggestions &&
                !isPianoInstrument &&
                unpinnedGhosts.map((sug) => {
                  const note = notesByKey.get(
                    `${sug.measureIndex}:${sug.noteIndex}`
                  );
                  if (!note) return null;
                  const laneSpaces = computeNoteLaneStaffSpaces(
                    note,
                    "fingering"
                  );
                  const gx = note.svgX;
                  const gy = note.staffTop + laneSpaces * note.staffSpace;
                  const isHov = hoveredGhostNoteId === sug.noteId;
                  const fontSize = Math.max(10, 11.5 * markScale);
                  const pillW = Math.max(14, fontSize + 4);
                  const pillH = Math.max(14, fontSize + 4);

                  return (
                    <g
                      key={`ghost-${sug.noteId}`}
                      transform={`translate(${gx}, ${gy})`}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredGhostNoteId(sug.noteId)}
                      onMouseLeave={() =>
                        setHoveredGhostNoteId((prev) =>
                          prev === sug.noteId ? null : prev
                        )
                      }
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        handleAcceptSingleGhost(sug);
                      }}
                    >
                      <rect
                        x={-pillW / 2}
                        y={-pillH / 2}
                        width={pillW}
                        height={pillH}
                        rx={4}
                        fill={
                          isHov
                            ? "rgba(16, 185, 129, 0.30)"
                            : "rgba(255, 253, 249, 0.88)"
                        }
                        stroke="#059669"
                        strokeWidth={isHov ? 1.4 : 0.9}
                        strokeDasharray={isHov ? undefined : "2 1.8"}
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={isHov ? "#065f46" : "#047857"}
                        fontSize={fontSize}
                        fontWeight={700}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {sug.finger}
                      </text>
                      {sug.showStringHint && (
                        <text
                          y={-pillH / 2 - 4.5}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#059669"
                          stroke="#fffdf9"
                          strokeWidth={2.4}
                          paintOrder="stroke"
                          fontSize={Math.max(7.5, 8 * markScale)}
                          fontWeight={800}
                          fontFamily="Georgia, serif"
                          fontStyle="italic"
                        >
                          {sug.stringName}
                        </text>
                      )}
                    </g>
                  );
                })}

              {/* Pass 6: Magnetic Notehead Target Ring while hovering in Quick Gesture mode */}
              {editorActive &&
                activeTool === "gesture" &&
                !gestureDrag &&
                hoveredSnapNote && (
                  <g
                    transform={`translate(${hoveredSnapNote.svgX}, ${hoveredSnapNote.svgY})`}
                    className="pointer-events-none"
                  >
                    <circle
                      r={13}
                      fill="rgba(212, 175, 106, 0.18)"
                      stroke="#9a7432"
                      strokeWidth={1.6}
                      strokeDasharray="3 2"
                    />
                    <g transform="translate(0, 22)">
                      <rect
                        x={-30}
                        y={-9}
                        width={60}
                        height={17}
                        rx={5}
                        fill="#1a1816"
                        fillOpacity={0.9}
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#d4af6a"
                        fontSize={9}
                        fontWeight={700}
                        fontFamily="ui-monospace, monospace"
                      >
                        {hoveredSnapNote.pitchName} · m.
                        {hoveredSnapNote.measureNumber}
                      </text>
                    </g>
                  </g>
                )}

              {/* Live preview of Freehand / Highlighter stroke */}
              {activeStrokePoints && activeStrokePoints.length > 0 && (
                <path
                  d={buildSmoothSvgPath(activeStrokePoints)}
                  fill="none"
                  stroke={
                    activeTool === "highlighter" ? highlightColor : inkColor
                  }
                  strokeWidth={
                    activeTool === "highlighter"
                      ? strokeWidth * 5.2
                      : strokeWidth
                  }
                  strokeOpacity={activeTool === "highlighter" ? 0.38 : 0.9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Live preview of dragged Slur / Hairpin / Line / Arrow */}
              {activeDragShape &&
                renderShapeSvg(
                  activeTool as AnnotationType,
                  { x: activeDragShape.x, y: activeDragShape.y },
                  { x: activeDragShape.x2, y: activeDragShape.y2 },
                  inkColor,
                  strokeWidth,
                  activeTool === "slur" ? defaultSlurCurve : undefined
                )}

              {/* Live Radial HUD for Directional Quick Gesture (Strings & Piano!) */}
              {gestureDrag && gesturePreview && (
                <g
                  transform={`translate(${gestureDrag.svgX}, ${gestureDrag.svgY})`}
                  className="pointer-events-none"
                >
                  {/* Subtle target reticle at initial click point */}
                  <circle
                    r={24}
                    fill="rgba(26, 24, 22, 0.08)"
                    stroke="#9a7432"
                    strokeWidth={1.2}
                    strokeDasharray="3 3"
                  />
                  {/* Directional guides when idle */}
                  {!gesturePreview.active ? (
                    <g
                      fontSize={10}
                      fontWeight={700}
                      fontFamily="ui-monospace, monospace"
                      textAnchor="middle"
                      dominantBaseline="central"
                    >
                      <text y={-32} fill="#1d4ed8">
                        {gestureProfile === "strings" ? "↑ ∨" : "↑ ✳"}
                      </text>
                      <text y={32} fill="#b91c1c">
                        {gestureProfile === "strings" ? "↓ ⊓" : "↓ Ped."}
                      </text>
                      <text x={38} fill="#1d4ed8">
                        {gestureProfile === "strings" ? "→ 1–4" : "→ 1–5"}
                      </text>
                      <text x={-38} fill="#7e22ce">
                        {gestureProfile === "strings" ? "← ϙ" : "← 1–5"}
                      </text>
                    </g>
                  ) : (
                    <>
                      {/* Live symbol preview directly on target note */}
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={gesturePreview.color}
                        stroke="#fffdf9"
                        strokeWidth={4}
                        paintOrder="stroke"
                        fontSize={22 * markScale}
                        fontWeight={800}
                        fontFamily={
                          gesturePreview.type === "fingering"
                            ? "ui-monospace, monospace"
                            : "Georgia, serif"
                        }
                      >
                        {gesturePreview.symbol}
                      </text>

                      {/* Tactile Finger Stepper Rail when dragging horizontally */}
                      {gesturePreview.fingerIndex && gesturePreview.maxFingers && (
                        <g
                          transform={`translate(${
                            gesturePreview.direction === "left" ? -96 : 24
                          }, -14)`}
                        >
                          <rect
                            x={0}
                            y={0}
                            width={gesturePreview.maxFingers * 22 + 8}
                            height={24}
                            rx={8}
                            fill="#1a1816"
                            fillOpacity={0.94}
                            stroke="#d4af6a"
                            strokeWidth={1}
                          />
                          {Array.from({
                            length: gesturePreview.maxFingers,
                          }).map((_, idx) => {
                            const num = idx + 1;
                            const active = num === gesturePreview.fingerIndex;
                            return (
                              <g
                                key={num}
                                transform={`translate(${15 + idx * 22}, 12)`}
                              >
                                {active && (
                                  <circle
                                    r={9}
                                    fill={gesturePreview.color}
                                  />
                                )}
                                <text
                                  textAnchor="middle"
                                  dominantBaseline="central"
                                  fontSize={11}
                                  fontWeight={700}
                                  fill={active ? "#ffffff" : "#a8a29e"}
                                  fontFamily="ui-monospace, monospace"
                                >
                                  {num}
                                </text>
                              </g>
                            );
                          })}
                        </g>
                      )}

                      {/* Compact action pill label */}
                      <g transform="translate(0, -34)">
                        <rect
                          x={-48}
                          y={-10}
                          width={96}
                          height={20}
                          rx={6}
                          fill="#1a1816"
                          fillOpacity={0.92}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#f3efe6"
                          fontSize={9.5}
                          fontWeight={600}
                          fontFamily="system-ui, sans-serif"
                        >
                          {gesturePreview.label}
                        </text>
                      </g>
                    </>
                  )}
                </g>
              )}
            </svg>

            {/* Floating Ghost Fingering Rationale Tooltip */}
            {showFingerSuggestions &&
              hoveredGhostNoteId &&
              (() => {
                const sug = unpinnedGhosts.find(
                  (s) => s.noteId === hoveredGhostNoteId
                );
                const note = sug
                  ? notesByKey.get(`${sug.measureIndex}:${sug.noteIndex}`)
                  : null;
                if (!sug || !note) return null;
                const laneSpaces = computeNoteLaneStaffSpaces(
                  note,
                  "fingering"
                );
                const gy = note.staffTop + laneSpaces * note.staffSpace;
                return (
                  <div
                    style={{
                      left: `${Math.min(80, Math.max(20, (note.svgX / vbW) * 100))}%`,
                      top: `${Math.max(4, (gy / vbH) * 100)}%`,
                    }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-[calc(100%+14px)] z-50 px-3 py-2 rounded-xl bg-[#1a1816] text-[#f3efe6] text-[11px] shadow-xl border border-emerald-500/50 whitespace-nowrap"
                  >
                    <div className="font-mono font-bold text-emerald-300">
                      {note.pitchName} → Finger {sug.finger} ({sug.stringName}{" "}
                      string · {sug.positionLabel})
                    </div>
                    <div className="text-stone-300">{sug.rationale}</div>
                    <div className="text-[10px] text-[#d4af6a] mt-0.5">
                      Click ghost badge to pin &amp; re-solve surrounding notes
                    </div>
                  </div>
                );
              })()}

            {/* Hover-in-Score Floating Dictionary & Tempo Metronome Pop-up Card! */}
            {!editorActive && hoveredHotspot && (
              <div
                onMouseEnter={() => openHotspotHover(hoveredHotspot)}
                onMouseLeave={scheduleHotspotClose}
                style={{
                  left: `${Math.min(
                    78,
                    Math.max(22, ((hoveredHotspot.x + hoveredHotspot.w / 2) / vbW) * 100)
                  )}%`,
                  top: `${((hoveredHotspot.y + hoveredHotspot.h) / vbH) * 100}%`,
                }}
                className="absolute -translate-x-1/2 mt-2 z-50 w-72 sm:w-80 rounded-2xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 shadow-2xl p-4 space-y-3 text-left animate-in fade-in duration-150"
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {hoveredHotspot.term && (
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${getCategoryStyle(
                            hoveredHotspot.term.category
                          )}`}
                        >
                          {CATEGORY_LABELS[hoveredHotspot.term.category] ||
                            hoveredHotspot.term.category}
                        </span>
                      )}
                      {hoveredHotspot.term && (
                        <span className="text-[10px] text-stone-400">
                          {hoveredHotspot.term.language}
                        </span>
                      )}
                    </div>
                    <h4 className="font-serif text-lg font-bold text-[#1a1816] dark:text-[#f3efe6] leading-tight">
                      {hoveredHotspot.term?.term || hoveredHotspot.text}
                    </h4>
                    {hoveredHotspot.term?.pronunciation && (
                      <p className="inline-flex items-center gap-1 text-[11px] font-mono text-stone-400">
                        <Volume2 className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                        /{hoveredHotspot.term.pronunciation}/
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setHoveredHotspot(null)}
                    className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Dictionary Short Definition + Technique Tip */}
                {hoveredHotspot.term && (
                  <div className="space-y-1.5">
                    <p className="text-xs text-stone-700 dark:text-stone-200 leading-relaxed">
                      {hoveredHotspot.term.short_definition}
                    </p>
                    {hoveredHotspot.term.technique_tip && (
                      <p className="text-[11px] text-amber-900 dark:text-amber-200 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/50 rounded-xl p-2 leading-relaxed">
                        <strong>Tip:</strong> {hoveredHotspot.term.technique_tip}
                      </p>
                    )}
                  </div>
                )}

                {/* Tempo Metronome Suggestion & One-Click Launch! */}
                {hoveredHotspot.tempo && (
                  <div className="p-3 rounded-xl bg-[#1a1816] text-[#f3efe6] space-y-2 border border-[#d4af6a]/40">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#d4af6a]">
                        <Timer className="w-3 h-3" />
                        Metronome Suggestion
                      </span>
                      <span className="font-mono text-xs font-bold text-white">
                        {hoveredHotspot.tempo.unitLabel} ={" "}
                        {hoveredHotspot.tempo.bpm} BPM
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-300 leading-snug">
                      Range: {hoveredHotspot.tempo.minBpm}–
                      {hoveredHotspot.tempo.maxBpm} BPM
                      {hoveredHotspot.tempo.timeSignature
                        ? ` (${hoveredHotspot.tempo.timeSignature})`
                        : ""}
                      {hoveredHotspot.tempo.historicalNote
                        ? ` · ${hoveredHotspot.tempo.historicalNote}`
                        : ""}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          launchMetronomeFromSuggestion(hoveredHotspot.tempo!)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#d4af6a] hover:bg-[#e3c385] text-[#11100e] text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        Launch Metronome ({hoveredHotspot.tempo.bpm})
                      </button>
                      {hoveredHotspot.tempo.presets
                        .filter((p) => p.bpm !== hoveredHotspot.tempo!.bpm)
                        .slice(0, 2)
                        .map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              launchMetronomeFromSuggestion(
                                hoveredHotspot.tempo!,
                                preset.bpm
                              )
                            }
                            className="px-2 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-[10px] font-mono text-stone-200 cursor-pointer"
                          >
                            {preset.bpm}
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {/* Cross-Work References + Full Entry CTA */}
                {hoveredHotspot.term && (
                  <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2">
                    {(() => {
                      const refs = (
                        occurrencesByTermId[hoveredHotspot.term.id] ?? []
                      ).filter((o) => !workId || o.work_id !== workId);
                      return refs.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            const t = hoveredHotspot.term!;
                            setHoveredHotspot(null);
                            onOpenFullTermPopup?.(t);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9a7432] dark:text-[#d4af6a] hover:underline cursor-pointer"
                        >
                          <Music className="w-3 h-3" />
                          Also in {refs.length}{" "}
                          {refs.length === 1 ? "work" : "works"}
                        </button>
                      ) : (
                        <span />
                      );
                    })()}
                    <Link
                      href={`/dictionary/${hoveredHotspot.term.slug}`}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-800 dark:text-stone-200 hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
                    >
                      <BookOpen className="w-3 h-3" />
                      Full Entry
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* Floating Comment Pin Popover */}
            {activeComment &&
              (() => {
                const pt = resolveAnchorPoint(
                  activeComment.anchor,
                  activeComment.x,
                  activeComment.y
                );
                return (
                  <div
                    style={{
                      left: `${Math.min(82, Math.max(18, (pt.x / vbW) * 100))}%`,
                      top: `${Math.max(4, (pt.y / vbH) * 100)}%`,
                    }}
                    className="absolute -translate-x-1/2 -translate-y-[calc(100%+18px)] z-40 w-64 sm:w-72 p-3 rounded-xl bg-[#1a1816] text-[#f3efe6] text-xs leading-relaxed shadow-xl border border-[#d4af6a]/45"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#d4af6a] font-semibold">
                        Note #
                        {commentAnnotations.findIndex(
                          (c) => c.id === activeComment.id
                        ) + 1}
                        {activeComment.measure !== undefined
                          ? ` · m. ${activeComment.measure}`
                          : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveCommentId(null)}
                        className="text-stone-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p>{activeComment.text}</p>
                  </div>
                );
              })()}
          </div>
        )}
      </div>

      {/* Numbered Masterclass Note Pins Summary */}
      {commentAnnotations.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
          {commentAnnotations.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setActiveCommentId((prev) => (prev === c.id ? null : c.id));
                if (editorActive) setSelectedId(c.id);
              }}
              className={`text-left p-3 rounded-xl border transition-all cursor-pointer flex items-start gap-2.5 ${
                activeCommentId === c.id
                  ? "bg-amber-50/90 dark:bg-amber-950/40 border-[#9a7432] dark:border-[#d4af6a]"
                  : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200/80 dark:border-stone-800 hover:border-[#9a7432]/60"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-[11px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5">
                {idx + 1}
              </span>
              <div className="min-w-0 space-y-0.5">
                {c.measure !== undefined && (
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#9a7432] dark:text-[#d4af6a] block">
                    Measure {c.measure}
                  </span>
                )}
                <p className="text-xs text-stone-700 dark:text-stone-300 leading-relaxed">
                  {c.text}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Upload,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  CheckCircle2,
  SlidersHorizontal,
  Sparkles,
  GitFork,
  PanelLeftClose,
  PanelLeftOpen,
  Wand2,
  Check,
  Brain,
  FlaskConical,
  ExternalLink,
  HardDrive,
  ArrowLeft,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PenLine,
  Rows3,
  ChevronDown,
  AlertTriangle,
  Bookmark,
  BrushCleaning,
  Camera,
  Download,
  Play,
  Plus,
  Radio,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";
import { CleanupBar, CleanupOverlay, placeMaskPath, usePrintedCleanup, type CleanupMark } from "@/components/ScorePdfCleanup";
import {
  ADDED,
  ERASED,
  InkPicker,
  loadOwnInks,
  PhotoHistory,
  shortDate,
  storeOwnInks,
  VersionPill,
} from "@/components/ScorePdfLayerTools";
import { PencilBar, PencilOverlay, usePencilPhoto, type PencilTarget } from "@/components/ScorePdfPencil";
import {
  countSigns,
  historyOf,
  inkOf,
  isCurrent,
  marksAt,
  rememberDeleted,
  signOf,
  stampTime,
  toPencil,
  toPrinted,
  withoutSign,
  type Look,
  type PhotoVersion,
} from "@/lib/pencil-history";
import { ScoreViewerVideoTile, type Corner as VideoCorner } from "@/components/ScoreViewerVideoTile";
import {
  BarMapControl,
  BarMapEditDock,
  BarMapPageOverlay,
  BarMapSyncDock,
  useScorePdfBarMap,
} from "@/components/ScorePdfBarMap";
import { findCachedPdfInLocalVault, savePdfToLocalVault } from "@/lib/pdf-local-vault";
import { rememberPdfFit } from "@/lib/pdf-fit";
import { partLabel, partNameFromFile, partRank } from "@/lib/score-parts";
import { ComparePanel, type ComparePart, type CompareView, type Crop, type MarkSpot, type PlacePoint } from "@/components/ScorePdfCompare";
import { PhotosMenu } from "@/components/ScorePdfPhotos";
import type {
  Json,
  ScoreFile,
  ScoreFileLandmark,
  ScoreLayer,
  ScoreLayerPage,
  WorkLandmark,
} from "@/types/database";
import type {
  OverlayMark,
  OverlayMarkType,
  OverlayStroke,
  PageAlignmentMapping,
  PageFingerprint,
} from "@/lib/score-backbone";
import {
  computeCanvasPageFingerprint,
  computePdfSha256,
} from "@/lib/pdf-fingerprint";
import {
  analyzePdfPageNotation,
  avoidCanvasInk,
  findNearestPdfNote,
  findNearestPdfStaff,
  type DetectedPdfNote,
  type PageNotationMap,
} from "@/lib/pdf-note-snap";
import {
  CLEF_META,
  KEY_SIGNATURE_OPTIONS,
  buildAnnotatedPassageCrop,
  buildCelloSolverInputFromPdfNotes,
  formatKeyBadge,
  inferDefaultClef,
  parseWorkKeySignature,
  playSubtlePitchPreview,
  resolvePagePitches,
  type AiNoteOverride,
  type PdfClefType,
  type StaffMusicContext,
} from "@/lib/pdf-pitch-recognition";
import {
  CELLO_STYLE_PRESETS,
  DEFAULT_CELLO_WEIGHTS,
  learnCelloProfileFromAnnotations,
  midiToPitchName,
  parseCelloWeights,
  solveCelloFingerings,
  type CelloFingeringSuggestion,
  type CelloFingeringWeights,
  type CelloStylePresetId,
} from "@/lib/cello-fingering";
import type { ScoreAnnotation } from "@/lib/excerpts";
import {
  SCORE_STAMP_PRESETS,
  type ScoreStampPreset,
} from "@/lib/score-stamps";
import {
  ScorePdfToolbar,
  type PdfGestureProfile,
  type PdfSweepMode,
  type PdfToolMode,
} from "@/components/ScorePdfToolbar";
import {
  NoteHoverPulseReticle,
  PlacementRipple,
  QuickGestureRadialHud,
} from "@/components/QuickGestureRadialHud";
import {
  DEFAULT_MARK_STYLE,
  DYNAMIC_FONT_FAMILY,
  displayMarkColor,
  loadMarkStyle,
  markFontFamily,
  newMarkColor,
  saveMarkStyle,
  type MarkStyle,
} from "@/lib/score-mark-style";

// Minimal pdfjs-dist runtime types so pdfjs-dist is only dynamically imported client-side
interface PdfViewport {
  width: number;
  height: number;
}
interface PdfRenderTask {
  promise: Promise<void>;
  cancel: () => void;
}
interface PdfPageProxy {
  getViewport: (opts: { scale: number }) => PdfViewport;
  render: (opts: {
    canvas: HTMLCanvasElement;
    canvasContext?: CanvasRenderingContext2D;
    viewport: PdfViewport;
  }) => PdfRenderTask;
}
interface PdfDocumentProxy {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageProxy>;
  destroy: () => Promise<void>;
}

export interface PreviewLayerItem extends ScoreLayer {
  score_files?: Pick<
    ScoreFile,
    | "id"
    | "imslp_file_id"
    | "imslp_filename"
    | "imslp_page_url"
    | "part_name"
    | "publisher"
  > | null;
}

export interface TargetPartPreviewContext {
  title: string;
  partName?: string | null;
  publisher?: string | null;
  imslpUrl: string;
  imslpFileId?: string | null;
  imslpFilename?: string | null;
  scoreFileId?: number | null;
  thumbUrl?: string | null;
  layerCount?: number;
}

interface ScorePdfPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  workId: number;
  workTitle?: string | null;
  workKeySignature?: string | null;
  initialFile?: File | null;
  targetPartContext?: TargetPartPreviewContext | null;
  layers: PreviewLayerItem[];
  scoreFiles: ScoreFile[];
  userId: string | null;
  accessToken: string | null;
  isAdmin?: boolean;
  onLayersUpdated?: () => void;
  onPdfCached?: () => void;
}

interface GestureResolution {
  active: boolean;
  direction: "idle" | "down" | "up" | "right" | "left";
  symbol: string;
  label: string;
  markType: OverlayMarkType;
  color: string;
  placement: "above_bow" | "above_finger" | "below_staff";
  fingerIndex?: number;
  maxFingers?: number;
}

/** Free a loaded PDF. Never throws: a failed cleanup must not block opening the next PDF. */
async function releasePdfDoc(doc: PdfDocumentProxy | null): Promise<void> {
  if (!doc || typeof doc.destroy !== "function") return;
  try {
    await doc.destroy();
  } catch {
    /* already released */
  }
}

function resolvePdfGesture(
  profile: PdfGestureProfile,
  dx: number,
  dy: number
): GestureResolution {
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
      markType: "down_bow",
      color: "#d4af6a",
      placement: "above_bow",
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
        markType: "down_bow",
        color: "#b91c1c",
        placement: "above_bow",
      };
    }
    if (!horizontal && dy < 0) {
      return {
        active: true,
        direction: "up",
        symbol: "∨",
        label: "Up-bow",
        markType: "up_bow",
        color: "#1d4ed8",
        placement: "above_bow",
      };
    }
    if (horizontal && dx > 0) {
      const finger = Math.min(4, Math.max(1, Math.floor((dx - 14) / 22) + 1));
      return {
        active: true,
        direction: "right",
        symbol: String(finger),
        label: `Finger ${finger}`,
        markType: "fingering",
        color: "#1d4ed8",
        placement: "above_finger",
        fingerIndex: finger,
        maxFingers: 4,
      };
    }
    return {
      active: true,
      direction: "left",
      symbol: "ϙ",
      label: "Thumb Position",
      markType: "thumb",
      color: "#1d4ed8",
      placement: "above_finger",
    };
  }

  // Piano profile
  if (horizontal && dx > 0) {
    const finger = Math.min(5, Math.max(1, Math.floor((dx - 14) / 20) + 1));
    return {
      active: true,
      direction: "right",
      symbol: String(finger),
      label: `R.H. Finger ${finger}`,
      markType: "fingering",
      color: "#1d4ed8",
      placement: "above_finger",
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
      markType: "fingering",
      color: "#7e22ce",
      placement: "below_staff",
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
      markType: "text",
      color: "#1c1917",
      placement: "below_staff",
    };
  }
  return {
    active: true,
    direction: "up",
    symbol: "✳",
    label: "Pedal Release",
    markType: "text",
    color: "#1c1917",
    placement: "below_staff",
  };
}

const LAYER_COLORS: Record<string, string> = {
  bowings: "#b91c1c",
  fingerings: "#1d4ed8",
  dynamics: "#7c3aed",
  cuts: "#b45309",
  analysis: "#047857",
  freehand: "#1c1917",
  mixed: "#9a7432",
};

interface PageDataBucket {
  marks: OverlayMark[];
  strokes: OverlayStroke[];
  page_revision: number;
}

interface HistoryEntry {
  layerKey: number | "scratch";
  page: number;
  bucket: PageDataBucket;
  /** Entries sharing a group (a clean-up across pages) undo and redo together */
  group?: string;
}

function cloneBucket(b: PageDataBucket): PageDataBucket {
  return {
    page_revision: b.page_revision,
    marks: b.marks.map((m) => ({ ...m })),
    strokes: b.strokes.map((s) => ({
      ...s,
      points: s.points.map((pt) => [...pt] as [number, number] | [number, number, number]),
    })),
  };
}

function parseMarks(raw: unknown): OverlayMark[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (m): m is OverlayMark =>
      Boolean(m && typeof m === "object" && typeof (m as OverlayMark).x === "number")
  );
}

function parseStrokes(raw: unknown): OverlayStroke[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (s): s is OverlayStroke =>
      Boolean(s && typeof s === "object" && Array.isArray((s as OverlayStroke).points))
  );
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function ScorePdfPreviewModal({
  isOpen,
  onClose,
  workId,
  workTitle,
  workKeySignature,
  initialFile,
  targetPartContext,
  layers,
  scoreFiles,
  userId,
  accessToken,
  isAdmin = false,
  onLayersUpdated,
  onPdfCached,
}: ScorePdfPreviewModalProps) {
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageOffset, setPageOffset] = useState(0);
  const [zoom, setZoom] = useState(1.1);
  const [renderedZoom, setRenderedZoom] = useState(1.1);
  const [basePageSize, setBasePageSize] = useState<{ w: number; h: number }>({
    w: 760,
    h: 1074,
  });
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const lastTargetKeyRef = useRef<string | null>(null);
  const lastInitialRef = useRef<File | null>(null);
  const [canvasDims, setCanvasDims] = useState<{ w: number; h: number }>({
    w: 720,
    h: 1018,
  });

  // Match & fingerprint state
  const [fileSha256, setFileSha256] = useState<string | null>(null);
  const [computedFingerprints, setComputedFingerprints] = useState<PageFingerprint[]>([]);
  const [matchStatus, setMatchStatus] = useState<{
    matched: boolean;
    tier?: string;
    confidence?: number;
    scoreFile?: ScoreFile;
    pageMapping?: PageAlignmentMapping[];
  } | null>(null);
  const [savingFingerprint, setSavingFingerprint] = useState(false);

  // Layer visibility & loaded per-page data
  const [visibleLayerIds, setVisibleLayerIds] = useState<Set<number>>(new Set());
  const [layerPagesById, setLayerPagesById] = useState<
    Record<number, Record<number, PageDataBucket>>
  >({});
  const [loadingLayers, setLoadingLayers] = useState(false);

  // Visual tuning & Window mode
  const [overlayOpacity, setOverlayOpacity] = useState(0.95);
  const [markScale, setMarkScale] = useState(1.0);
  const [showSidebar, setShowSidebar] = useState(true);
  // Real browser full screen (the whole page, so the docked video stays visible)
  const [isFullscreen, setIsFullscreenState] = useState(false);
  // Which corner the video tile is in (null: no tile), so Annotate can step aside
  const [videoCorner, setVideoCorner] = useState<VideoCorner | null>(null);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);
  const renderedPageRef = useRef(0);
  const pseudoFullscreenRef = useRef(false);
  useEffect(() => {
    const d = document as Document & { webkitFullscreenElement?: Element | null };
    const sync = () => {
      const real = Boolean(d.fullscreenElement || d.webkitFullscreenElement);
      if (real) pseudoFullscreenRef.current = false;
      setIsFullscreenState(real || pseudoFullscreenRef.current);
    };
    sync();
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);
  const setIsFullscreen = useCallback((next: boolean | ((v: boolean) => boolean)) => {
    const d = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => void;
    };
    const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    const real = Boolean(d.fullscreenElement || d.webkitFullscreenElement);
    const on = real || pseudoFullscreenRef.current;
    const want = typeof next === "function" ? next(on) : next;
    if (want === on) return;
    // Where the browser refuses (an embedded view, a strict policy), the viewer
    // just drops its margins and fills the window instead
    const fallback = (v: boolean) => {
      pseudoFullscreenRef.current = v;
      setIsFullscreenState(v);
    };
    if (!want && pseudoFullscreenRef.current) {
      fallback(false);
      return;
    }
    if (want) {
      if (root.requestFullscreen) void root.requestFullscreen().catch(() => fallback(true));
      else root.webkitRequestFullscreen?.();
      // Some embedded views neither grant nor refuse: give up after a second
      window.setTimeout(() => {
        if (!(d.fullscreenElement || d.webkitFullscreenElement)) fallback(true);
      }, 1000);
    } else if (d.exitFullscreen) {
      void d.exitFullscreen().catch(() => {});
    } else {
      d.webkitExitFullscreen?.();
    }
  }, []);
  // Leaving the score leaves full screen too
  useEffect(() => {
    if (!isOpen) setIsFullscreen(false);
    return () => setIsFullscreen(false);
  }, [isOpen, setIsFullscreen]);
  const [showOtherEditions, setShowOtherEditions] = useState(false);

  // Phase 20: Score-Synced Rehearsal Letters, Form Landmarks & Auto-Turning Follower
  const globalPlayer = useGlobalPlayer();
  const [workLandmarks, setWorkLandmarks] = useState<WorkLandmark[]>([]);
  const [scoreFileLandmarks, setScoreFileLandmarks] = useState<ScoreFileLandmark[]>([]);
  const [autoFollowScore, setAutoFollowScore] = useState(true);

  // Top bar menus (one open at a time) and read / annotate mode
  const [openBarMenu, setOpenBarMenu] = useState<"jump" | "zoom" | "more" | "photos" | null>(null);
  const jumpMenuRef = useRef<HTMLDivElement | null>(null);
  const zoomMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const photosMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!openBarMenu) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if ([jumpMenuRef, zoomMenuRef, moreMenuRef, photosMenuRef].some((r) => r.current?.contains(t))) return;
      setOpenBarMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Close just the menu, not the viewer
      e.stopPropagation();
      setOpenBarMenu(null);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [openBarMenu]);
  /** Reading by default: the markup tools float over the score only while annotating. */
  const [annotating, setAnnotating] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem("opus_viewer_annotating_v1") === "1") setAnnotating(true);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem("opus_viewer_annotating_v1", annotating ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [annotating]);
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const apply = () => setIsPhone(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  /** Short-lived notice over the score (match result). */
  const [matchToast, setMatchToast] = useState<{ ok: boolean; text: string } | null>(null);
  const scoreAreaRef = useRef<HTMLDivElement | null>(null);
  const swipeRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const [stampingLandmarkId, setStampingLandmarkId] = useState<number | null>(null);
  const [showStampMenu, setShowStampMenu] = useState(false);
  const [newStampMark, setNewStampMark] = useState("");
  const [newStampLabel, setNewStampLabel] = useState("");
  const [creatingStampLm, setCreatingStampLm] = useState(false);
  const lastAutoTurnLandmarkIdRef = useRef<number | null>(null);

  // Editing tools & state
  const [tool, setTool] = useState<PdfToolMode>("gesture");
  const [gestureProfile, setGestureProfile] = useState<PdfGestureProfile>("strings");
  const [sweepMode, setSweepMode] = useState<PdfSweepMode>("flip");
  const [activeStamp, setActiveStamp] = useState<ScoreStampPreset>(SCORE_STAMP_PRESETS[0]);
  const [stringSpanLabel, setStringSpanLabel] = useState("sul D");
  const [snapToNote, setSnapToNote] = useState(true);
  const [inkColor, setInkColor] = useState("#b91c1c");
  // Personal colours & fonts for marks (saved per browser; display-only for shared layers)
  const [markStyle, setMarkStyleState] = useState<MarkStyle>(DEFAULT_MARK_STYLE);
  useEffect(() => {
    setMarkStyleState(loadMarkStyle());
  }, []);
  const setMarkStyle = useCallback((next: MarkStyle) => {
    setMarkStyleState(next);
    saveMarkStyle(next);
  }, []);
  const markFont = markFontFamily(markStyle);
  const [activeEditLayerId, setActiveEditLayerId] = useState<number | "scratch">("scratch");
  const [scratchPages, setScratchPages] = useState<Record<number, PageDataBucket>>({});
  const [dirtyPages, setDirtyPages] = useState<Set<string>>(new Set());
  /** The pages stored last: newer than a copy of the layer that was asked for before them */
  const sentPagesRef = useRef<{ layerId: number; pages: Record<number, PageDataBucket>; at: number } | null>(null);
  const dirtyPagesRef = useRef(dirtyPages);
  dirtyPagesRef.current = dirtyPages;
  const [savingPage, setSavingPage] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);

  // Per-page detected staves & noteheads
  const [notationByPage, setNotationByPage] = useState<Record<number, PageNotationMap>>({});
  const [hoveredSnapNote, setHoveredSnapNote] = useState<DetectedPdfNote | null>(null);

  // Local OMR Pitch Recognition & Per-Staff Clef/Key Overrides + Hybrid AI Vision Overrides (Admin Beta — OFF by default)
  const [noteRecognitionBetaEnabled, setNoteRecognitionBetaEnabled] = useState(false);
  const noteRecognitionActive = Boolean(isAdmin && noteRecognitionBetaEnabled);
  const [staffOverridesByPage, setStaffOverridesByPage] = useState<
    Record<number, Record<number, Partial<StaffMusicContext>>>
  >({});
  const [aiOverridesByPage, setAiOverridesByPage] = useState<
    Record<number, Record<string, AiNoteOverride>>
  >({});
  const [aiReadingPassage, setAiReadingPassage] = useState(false);
  const [editingStaffChip, setEditingStaffChip] = useState<number | null>(null);
  const [applyStaffBelow, setApplyStaffBelow] = useState(true);
  const [audioPitchPreview, setAudioPitchPreview] = useState(false);

  // Algorithmic Cello Fingering Suggestions (Adaptive Profile + Passage / Whole-Page Ghost Previews)
  const [showWholePageSuggestions, setShowWholePageSuggestions] = useState(false);
  const [suggestedNoteIdsByPage, setSuggestedNoteIdsByPage] = useState<
    Record<number, Set<string>>
  >({});
  const [suggestDragBox, setSuggestDragBox] = useState<{
    x: number;
    y: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [hoveredGhostId, setHoveredGhostId] = useState<string | null>(null);
  const [celloPreset, setCelloPreset] = useState<CelloStylePresetId>("orchestral");
  const [celloWeights, setCelloWeights] = useState<CelloFingeringWeights>({
    ...DEFAULT_CELLO_WEIGHTS,
  });
  const [learnedWeights, setLearnedWeights] = useState<CelloFingeringWeights>({
    ...DEFAULT_CELLO_WEIGHTS,
  });
  const [learnedSamplesCount, setLearnedSamplesCount] = useState(0);

  // Active Quick Gesture drag
  const [gestureDrag, setGestureDrag] = useState<{
    startClientX: number;
    startClientY: number;
    curClientX: number;
    curClientY: number;
    nx: number;
    ny: number;
    snappedNote: DetectedPdfNote | null;
  } | null>(null);

  // Brief confirmation ripple whenever a gesture drops a mark
  const [dropRipple, setDropRipple] = useState<{
    id: number;
    leftPct: number;
    topPct: number;
    color: string;
  } | null>(null);

  // Active Sweep drag (either Flip existing ⊓↔∨ OR Paint alternating ⊓ ∨)
  const [sweepState, setSweepState] = useState<{
    mode: PdfSweepMode;
    nextBow: "down_bow" | "up_bow";
    visitedIds: Set<string>;
    flippedCount: number;
    trail: [number, number][];
    cursor: [number, number];
  } | null>(null);

  // Active drag-to-erase state (single undo step per erase stroke)
  const [erasingActive, setErasingActive] = useState(false);

  // Multi-select, marquee box, group drag, and slur apex reshape
  const [selectedMarkIds, setSelectedMarkIds] = useState<Set<string>>(new Set());
  const [marqueeBox, setMarqueeBox] = useState<{
    x: number;
    y: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [groupDrag, setGroupDrag] = useState<{
    startX: number;
    startY: number;
    origins: Record<string, { x: number; y: number; x2?: number; y2?: number; anchorY?: number; anchorY2?: number }>;
  } | null>(null);
  const [draggingSlurId, setDraggingSlurId] = useState<string | null>(null);

  // Draft shapes (Slur, Spanners, Whiteout, Cut Box, Freehand Stroke)
  const [draftSlur, setDraftSlur] = useState<{
    x: number;
    y: number;
    x2: number;
    y2: number;
    anchorY?: number;
    anchorY2?: number;
    anchorOffset?: number;
  } | null>(null);
  const [draftSpanner, setDraftSpanner] = useState<{
    type: OverlayMarkType;
    x: number;
    y: number;
    x2: number;
    y2: number;
    text?: string;
  } | null>(null);
  const [draftStroke, setDraftStroke] = useState<OverlayStroke | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<PdfRenderTask | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const filePickerRef = useRef<HTMLInputElement | null>(null);

  /** Zoom so the page fills the score area's width. */
  const fitPageWidth = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el || !basePageSize.w) return;
    const cs = getComputedStyle(el);
    const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (inner <= 0) return;
    setZoom(Math.min(3, Math.max(0.3, Number((inner / basePageSize.w).toFixed(3)))));
  }, [basePageSize.w]);

  // Phones: start in reading mode, panel closed, page fitted to the width
  useEffect(() => {
    if (isPhone && isOpen) setShowSidebar(false);
  }, [isPhone, isOpen]);
  useEffect(() => {
    if (isPhone && isOpen && pdfDoc) fitPageWidth();
  }, [isPhone, isOpen, pdfDoc, fitPageWidth]);

  // The site's player dock slims down to one row while the score is open
  const { setDockCompact } = globalPlayer;
  useEffect(() => {
    if (!isOpen) return;
    setDockCompact(true);
    return () => setDockCompact(false);
  }, [isOpen, setDockCompact]);

  // Match result: a brief confirmation, or a warning that stays until dismissed
  const toastedMatchRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pdfFile || !matchStatus) return;
    const key = `${pdfFile.name}:${pdfFile.size}:${matchStatus.matched}`;
    if (toastedMatchRef.current === key) return;
    toastedMatchRef.current = key;
    if (matchStatus.matched) {
      const id = matchStatus.scoreFile?.imslp_file_id || matchStatus.scoreFile?.part_name || "edition";
      setMatchToast({ ok: true, text: `Matched ${id}` });
      const t = window.setTimeout(() => setMatchToast((m) => (m?.ok ? null : m)), 2500);
      return () => window.clearTimeout(t);
    }
    setMatchToast({
      ok: false,
      text: "Unmatched edition: showing the clean score. Shared layers and bars need a matched edition.",
    });
  }, [pdfFile, matchStatus]);

  // Picking a tool (toolbar or shortcut) opens the floating tools
  const toolMountedRef = useRef(false);
  useEffect(() => {
    if (!toolMountedRef.current) {
      toolMountedRef.current = true;
      return;
    }
    setAnnotating(true);
  }, [tool]);

  // The page whose overlay is on screen (set after React has drawn it)
  useEffect(() => {
    renderedPageRef.current = currentPage;
  }, [currentPage]);

  /**
   * Export the PDF with the visible layers drawn on: the original pages stay
   * as they are (vector notes), and each page's marks are laid over it as a
   * high-resolution transparent image, exactly as the viewer draws them.
   */
  const exportPdfWithLayers = useCallback(async () => {
    if (!pdfDoc || exportProgress) return;
    const startPage = currentPage;
    const hasMarks = (canon: number) => {
      const has = (b?: PageDataBucket) => Boolean(b && (b.marks.some(isCurrent) || b.strokes.length));
      if (has(scratchPages[canon])) return true;
      return layers.some((l) => visibleLayerIds.has(l.id) && has(layerPagesById[l.id]?.[canon]));
    };
    const pages = Array.from({ length: numPages }, (_, i) => i + 1).filter((p) =>
      hasMarks(Math.max(1, p + pageOffset))
    );
    setExportProgress({ done: 0, total: pages.length });
    setSelectedMarkIds(new Set());
    setHoveredSnapNote(null);
    try {
      const { PDFDocument } = await import("pdf-lib");
      const bytes = await (pdfDoc as unknown as { getData: () => Promise<Uint8Array> }).getData();
      const out = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const waitForPage = (p: number) =>
        new Promise<void>((resolve) => {
          const t0 = performance.now();
          const tick = () => {
            if (renderedPageRef.current === p || performance.now() - t0 > 4000) {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            } else {
              requestAnimationFrame(tick);
            }
          };
          tick();
        });
      for (let k = 0; k < pages.length; k++) {
        const p = pages[k];
        setCurrentPage(p);
        await waitForPage(p);
        const svg = svgRef.current;
        const page = out.getPage(p - 1);
        if (svg && page) {
          const box = page.getCropBox();
          const scale = Math.min(3, 3200 / Math.max(box.width, box.height));
          const png = await overlayToPng(svg, Math.round(box.width * scale), Math.round(box.height * scale));
          if (png) {
            const img = await out.embedPng(png);
            page.drawImage(img, { x: box.x, y: box.y, width: box.width, height: box.height });
          }
        }
        setExportProgress({ done: k + 1, total: pages.length });
      }
      const saved = await out.save();
      const blob = new Blob([saved as BlobPart], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${viewerTitle.replace(/[\\/:*?"<>|]+/g, " ").trim() || "score"} (with layers).pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setStatusToast(
        pages.length
          ? `Exported with marks on ${pages.length} page${pages.length === 1 ? "" : "s"}.`
          : "Exported. No visible layer has marks, so the PDF is unchanged."
      );
    } catch (err) {
      setStatusToast(`Couldn't export: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setCurrentPage(startPage);
      setExportProgress(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfDoc, exportProgress, currentPage, numPages, pageOffset, layers, visibleLayerIds, layerPagesById, scratchPages]);

  const viewerTitle =
    matchStatus?.matched && matchStatus.scoreFile?.part_name
      ? `${workTitle} · ${partLabel(matchStatus.scoreFile)}`
      : pdfFile
        ? pdfFile.name.replace(/\.pdf$/i, "")
        : targetPartContext?.partName || targetPartContext?.title || "Open a PDF to see the score";
  const activeJumpLandmark =
    globalPlayer.track?.workId === workId ? globalPlayer.activeLandmark ?? null : null;
  const pdfDocRef = useRef<PdfDocumentProxy | null>(null);

  // Strict edition matching: ONLY layers belonging to the currently opened/matched score_file are active!
  const activeScoreFileId = useMemo<number | null>(() => {
    if (pdfFile) {
      if (matchStatus) {
        return matchStatus.matched ? (matchStatus.scoreFile?.id ?? null) : null;
      }
      return targetPartContext?.scoreFileId ?? null;
    }
    return targetPartContext?.scoreFileId ?? null;
  }, [pdfFile, matchStatus, targetPartContext]);

  const matchingLayers = useMemo(
    () =>
      activeScoreFileId !== null
        ? layers.filter((l) => l.score_file_id === activeScoreFileId)
        : [],
    [layers, activeScoreFileId]
  );

  const otherEditionLayers = useMemo(
    () =>
      activeScoreFileId !== null
        ? layers.filter((l) => l.score_file_id !== activeScoreFileId)
        : layers,
    [layers, activeScoreFileId]
  );

  const ownedLayers = useMemo(
    () => matchingLayers.filter((l) => userId && l.owner_user_id === userId),
    [matchingLayers, userId]
  );

  // Phase 20: Load canonical work landmarks + stamped score coordinates for the active score file
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const qs = activeScoreFileId ? `?score_file_id=${activeScoreFileId}` : "";
    fetch(`/api/v1/works/${workId}/landmarks${qs}`)
      .then(
        (res) =>
          (res.ok
            ? (res.json() as Promise<{
                landmarks?: WorkLandmark[];
                scoreFileLandmarks?: ScoreFileLandmark[];
              }>)
            : Promise.resolve(null))
      )
      .then((data) => {
          if (cancelled || !data) return;
          if (Array.isArray(data.landmarks)) {
            setWorkLandmarks(data.landmarks);
            globalPlayer.syncTrackLandmarks(workId, data.landmarks);
          }
          if (Array.isArray(data.scoreFileLandmarks)) {
            setScoreFileLandmarks(data.scoreFileLandmarks);
          }
        }
      )
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, workId, activeScoreFileId]);

  // Keep modal landmarks updated if user adds a quick landmark from SitePlayerDock
  useEffect(() => {
    if (
      globalPlayer.track?.workId === workId &&
      globalPlayer.track.landmarks.length > workLandmarks.length
    ) {
      setWorkLandmarks(globalPlayer.track.landmarks);
    }
  }, [globalPlayer.track, workId, workLandmarks.length]);

  const scoreLandmarkByLandmarkId = useMemo(() => {
    const map = new Map<number, ScoreFileLandmark>();
    for (const sl of scoreFileLandmarks) {
      map.set(sl.landmark_id, sl);
    }
    return map;
  }, [scoreFileLandmarks]);

  const canonicalPage = Math.max(1, currentPage + pageOffset);

  const showBarMapToast = useCallback((message: string) => setStatusToast(message), []);
  const barMap = useScorePdfBarMap({
    workId,
    scoreFileId: activeScoreFileId,
    partName:
      targetPartContext?.partName ??
      scoreFiles.find((f) => f.id === activeScoreFileId)?.part_name ??
      null,
    isAdmin,
    userId,
    pdfDoc,
    numPages,
    currentPage,
    pageOffset,
    autoFollow: autoFollowScore,
    setCurrentPage,
    toast: showBarMapToast,
  });

  // Auto-turn PDF page when the persistent YouTube player crosses a stamped landmark
  useEffect(() => {
    if (
      !isOpen ||
      !pdfDoc ||
      !autoFollowScore ||
      !globalPlayer.isPlaying ||
      globalPlayer.track?.workId !== workId
    ) {
      return;
    }
    const activeLm = globalPlayer.activeLandmark;
    if (!activeLm) return;
    const stamped = scoreLandmarkByLandmarkId.get(activeLm.id);
    if (!stamped) return;
    if (lastAutoTurnLandmarkIdRef.current === activeLm.id) return;
    lastAutoTurnLandmarkIdRef.current = activeLm.id;
    const targetPdfPage = Math.max(
      1,
      Math.min(numPages || stamped.page_number, stamped.page_number - pageOffset)
    );
    if (targetPdfPage !== currentPage) {
      setCurrentPage(targetPdfPage);
      setStatusToast(
        `Auto-turned to p.${targetPdfPage} — ${
          activeLm.rehearsal_mark ? `[${activeLm.rehearsal_mark}] ` : ""
        }${activeLm.label}`
      );
    }
  }, [
    isOpen,
    pdfDoc,
    autoFollowScore,
    globalPlayer.isPlaying,
    globalPlayer.track?.workId,
    globalPlayer.activeLandmark,
    scoreLandmarkByLandmarkId,
    workId,
    numPages,
    pageOffset,
    currentPage,
  ]);

  const handleStampLandmarkAtPoint = useCallback(
    async (xRatio: number, yRatio: number) => {
      if (stampingLandmarkId === null) return;
      if (!activeScoreFileId) {
        setStatusToast(
          "Save this PDF's fingerprint to the Opus Registry first so rehearsal stamps can bind to this edition."
        );
        setStampingLandmarkId(null);
        return;
      }
      if (!userId) {
        setStatusToast("Sign in to stamp rehearsal letters onto this edition.");
        setStampingLandmarkId(null);
        return;
      }
      const lm = workLandmarks.find((w) => w.id === stampingLandmarkId);
      const roundedX = Math.round(xRatio * 10000) / 10000;
      const roundedY = Math.round(yRatio * 10000) / 10000;
      const { data, error } = await supabase
        .from("score_file_landmarks")
        .upsert(
          {
            score_file_id: activeScoreFileId,
            landmark_id: stampingLandmarkId,
            page_number: canonicalPage,
            x_ratio: roundedX,
            y_ratio: roundedY,
            updated_by: userId,
          },
          { onConflict: "score_file_id,landmark_id" }
        )
        .select("*")
        .single();
      if (error || !data) {
        setStatusToast(error?.message || "Could not save rehearsal stamp.");
        setStampingLandmarkId(null);
        return;
      }
      setScoreFileLandmarks((prev) => {
        const filtered = prev.filter((item) => item.landmark_id !== data.landmark_id);
        return [...filtered, data];
      });
      setStampingLandmarkId(null);
      setStatusToast(
        `Stamped ${lm?.rehearsal_mark ? `[${lm.rehearsal_mark}] ` : ""}${
          lm?.label ?? "landmark"
        } on p.${canonicalPage}.`
      );
    },
    [stampingLandmarkId, activeScoreFileId, userId, workLandmarks, canonicalPage]
  );

  const handleCreateAndStartStamping = useCallback(async () => {
    const label = newStampLabel.trim();
    const mark = newStampMark.trim() || null;
    if (!label) return;
    if (!userId) {
      setStatusToast("Sign in to add new rehearsal letters or section landmarks.");
      return;
    }
    setCreatingStampLm(true);
    try {
      const nextSort =
        workLandmarks.length > 0
          ? Math.max(...workLandmarks.map((l) => l.sort_order)) + 10
          : 10;
      const { data, error } = await supabase
        .from("work_landmarks")
        .insert({
          work_id: workId,
          movement_id: globalPlayer.activeChapter?.movementId ?? null,
          landmark_type: mark ? "rehearsal" : "section",
          rehearsal_mark: mark,
          label,
          sort_order: nextSort,
          created_by: userId,
        })
        .select("*")
        .single();
      if (error || !data) {
        setStatusToast(error?.message || "Could not create landmark.");
        return;
      }
      const nextList = [...workLandmarks, data];
      setWorkLandmarks(nextList);
      globalPlayer.syncTrackLandmarks(workId, nextList);
      setNewStampMark("");
      setNewStampLabel("");
      setShowStampMenu(false);
      setStampingLandmarkId(data.id);
      setStatusToast(
        `Click anywhere on p.${currentPage} to stamp ${
          data.rehearsal_mark ? `[${data.rehearsal_mark}] ` : ""
        }${data.label}.`
      );
    } finally {
      setCreatingStampLm(false);
    }
  }, [
    newStampLabel,
    newStampMark,
    userId,
    workLandmarks,
    workId,
    globalPlayer,
    currentPage,
  ]);

  const handleJumpToLandmarkInScore = useCallback(
    (lm: WorkLandmark) => {
      const stamped = scoreLandmarkByLandmarkId.get(lm.id);
      if (stamped) {
        const targetPdfPage = Math.max(
          1,
          Math.min(numPages || stamped.page_number, stamped.page_number - pageOffset)
        );
        lastAutoTurnLandmarkIdRef.current = lm.id;
        setCurrentPage(targetPdfPage);
      }
      if (globalPlayer.track?.workId === workId) {
        globalPlayer.jumpToLandmark(lm.id);
      } else if (!stamped) {
        setStatusToast(
          `Start a recording in the bottom player or stamp ${
            lm.rehearsal_mark ? `[${lm.rehearsal_mark}]` : lm.label
          } onto this PDF first.`
        );
      }
    },
    [scoreLandmarkByLandmarkId, numPages, pageOffset, globalPlayer, workId]
  );

  const currentPageScoreLandmarks = useMemo(() => {
    const lmById = new Map(workLandmarks.map((l) => [l.id, l]));
    return scoreFileLandmarks
      .filter((sl) => sl.page_number === canonicalPage)
      .map((sl) => ({ stamp: sl, landmark: lmById.get(sl.landmark_id) }))
      .filter(
        (entry): entry is { stamp: ScoreFileLandmark; landmark: WorkLandmark } =>
          Boolean(entry.landmark)
      );
  }, [scoreFileLandmarks, workLandmarks, canonicalPage]);
  const currentNotation = notationByPage[currentPage] ?? null;
  const pageAspect = canvasDims.w / Math.max(1, canvasDims.h);
  const SVG_W = 1000;
  const SVG_H = Math.round(SVG_W / Math.max(0.4, pageAspect));

  // Restore admin-only beta note-recognition toggle (defaults to OFF for everyone)
  useEffect(() => {
    if (!isAdmin) {
      setNoteRecognitionBetaEnabled(false);
      return;
    }
    try {
      const saved = window.localStorage.getItem("opus_admin_pdf_omr_beta_v1");
      setNoteRecognitionBetaEnabled(saved === "1");
    } catch {
      setNoteRecognitionBetaEnabled(false);
    }
  }, [isAdmin]);

  const handleToggleNoteRecognitionBeta = useCallback(
    (next: boolean) => {
      if (!isAdmin) return;
      setNoteRecognitionBetaEnabled(next);
      try {
        window.localStorage.setItem("opus_admin_pdf_omr_beta_v1", next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      if (!next) {
        setShowWholePageSuggestions(false);
        setAudioPitchPreview(false);
        setEditingStaffChip(null);
        setHoveredGhostId(null);
        setSuggestDragBox(null);
        setTool((prev) => (prev === "suggest_range" ? "gesture" : prev));
        setStatusToast("Note Recognition (Beta) turned off.");
      } else {
        setStatusToast("Note Recognition & Cello Fingering AI (Admin Beta) enabled.");
      }
    },
    [isAdmin]
  );

  // Load adaptive Cello fingering profile (shared with Orchestral Excerpts Studio!)
  useEffect(() => {
    if (!isOpen || !noteRecognitionActive) return;
    let active = true;
    try {
      const saved = window.localStorage.getItem("opus_cello_fingering_profile_v1");
      if (saved) {
        const parsed = JSON.parse(saved) as { weights?: unknown; samplesCount?: number };
        const w = parseCelloWeights(parsed.weights);
        setLearnedWeights(w);
        if (typeof parsed.samplesCount === "number" && parsed.samplesCount > 0) {
          setLearnedSamplesCount(parsed.samplesCount);
          setCelloWeights(w);
          setCelloPreset("learned");
        }
      }
    } catch {
      // ignore storage errors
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
  }, [isOpen, userId, noteRecognitionActive]);

  const persistLearnedCelloProfile = useCallback(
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

  const handleSelectCelloPreset = useCallback(
    (preset: CelloStylePresetId) => {
      setCelloPreset(preset);
      if (preset === "learned") {
        setCelloWeights(learnedWeights);
      } else {
        setCelloWeights(CELLO_STYLE_PRESETS[preset].weights);
      }
    },
    [learnedWeights]
  );

  // Close open staff chip menu when switching pages
  useEffect(() => {
    setEditingStaffChip(null);
    setHoveredGhostId(null);
  }, [currentPage]);

  // Seed default key signature from Opus Archive work metadata + clef from part/filename
  const defaultKeyFifths = useMemo(
    () => parseWorkKeySignature(workKeySignature),
    [workKeySignature]
  );
  const defaultClef = useMemo(
    () =>
      inferDefaultClef(
        matchStatus?.scoreFile?.instrument_group ?? matchStatus?.scoreFile?.part_name,
        pdfFile?.name
      ),
    [matchStatus, pdfFile]
  );

  // Flattened visible marks on the current canonical page (used for cautionary accidentals, slurs & pinned fingerings)
  const allVisiblePageMarks = useMemo(() => {
    const out: OverlayMark[] = [];
    for (const layer of layers) {
      if (!visibleLayerIds.has(layer.id)) continue;
      const b = layerPagesById[layer.id]?.[canonicalPage];
      if (b) out.push(...b.marks.filter(isCurrent));
    }
    const sb = scratchPages[canonicalPage];
    if (sb) out.push(...sb.marks.filter(isCurrent));
    return out;
  }, [layers, visibleLayerIds, layerPagesById, scratchPages, canonicalPage]);

  // Local OMR pitch resolution + AI Vision / manual pitch overrides (runs ONLY when Admin Beta is enabled)
  const { staffContexts, pitchesByNoteId } = useMemo(() => {
    if (!noteRecognitionActive) {
      return {
        staffContexts: {} as Record<number, StaffMusicContext>,
        pitchesByNoteId: {} as Record<string, import("@/lib/pdf-pitch-recognition").ResolvedPdfPitch>,
      };
    }
    return resolvePagePitches(
      currentNotation,
      defaultClef,
      defaultKeyFifths,
      staffOverridesByPage[currentPage] ?? {},
      allVisiblePageMarks,
      {},
      aiOverridesByPage[currentPage] ?? {}
    );
  }, [
    noteRecognitionActive,
    currentNotation,
    defaultClef,
    defaultKeyFifths,
    staffOverridesByPage,
    aiOverridesByPage,
    currentPage,
    allVisiblePageMarks,
  ]);

  // Optional subtle Web Audio pitch preview when hovering a newly recognized notehead
  useEffect(() => {
    if (!noteRecognitionActive || !audioPitchPreview || !hoveredSnapNote || gestureDrag || sweepState) return;
    const pitch = pitchesByNoteId[hoveredSnapNote.id];
    if (pitch) {
      playSubtlePitchPreview(pitch.midi);
    }
  }, [noteRecognitionActive, audioPitchPreview, hoveredSnapNote, gestureDrag, sweepState, pitchesByNoteId]);

  const handleUpdateStaffMusic = useCallback(
    (staffIndex: number, patch: Partial<StaffMusicContext>) => {
      setStaffOverridesByPage((prev) => {
        const pageMap = { ...(prev[currentPage] ?? {}) };
        const totalStaves = currentNotation?.staves.length ?? staffIndex + 1;
        const endIdx = applyStaffBelow ? totalStaves - 1 : staffIndex;
        for (let si = staffIndex; si <= endIdx; si++) {
          pageMap[si] = { ...(pageMap[si] ?? {}), ...patch };
        }
        return { ...prev, [currentPage]: pageMap };
      });
    },
    [currentPage, currentNotation, applyStaffBelow]
  );

  const handleSuggestStaff = useCallback(
    (staffIndex: number) => {
      if (!currentNotation) return;
      const staffNoteIds = currentNotation.notes
        .filter((n) => n.staffIndex === staffIndex && !pitchesByNoteId[n.id]?.suppressed)
        .map((n) => n.id);
      if (staffNoteIds.length === 0) return;

      setShowWholePageSuggestions(false);
      setSuggestedNoteIdsByPage((prev) => {
        const existing = prev[currentPage];
        const alreadyExact =
          existing &&
          existing.size === staffNoteIds.length &&
          staffNoteIds.every((id) => existing.has(id));
        const next = { ...prev };
        if (alreadyExact) {
          delete next[currentPage];
        } else {
          next[currentPage] = new Set(staffNoteIds);
        }
        return next;
      });
      setEditingStaffChip(null);
    },
    [currentNotation, currentPage, pitchesByNoteId]
  );

  // Hybrid AI Vision Passage Reader: sends ONLY the tightly cropped selected passage + numbered pins
  const handleAiVerifyPassage = useCallback(async () => {
    if (!currentNotation || !canvasRef.current || aiReadingPassage) return;
    const pageSet = suggestedNoteIdsByPage[currentPage];
    let targetNotes =
      pageSet && pageSet.size > 0
        ? currentNotation.notes.filter((n) => pageSet.has(n.id))
        : currentNotation.notes.filter((n) => n.staffIndex === 0);

    if (targetNotes.length === 0) {
      setStatusToast("Select a passage or click a staff wand first so AI Vision knows which bars to read.");
      return;
    }
    if (targetNotes.length > 48) {
      targetNotes = targetNotes.slice(0, 48);
    }

    const crop = buildAnnotatedPassageCrop(
      canvasRef.current,
      targetNotes,
      currentNotation.staves
    );
    if (!crop) {
      setStatusToast("Could not crop passage image from canvas.");
      return;
    }

    const primaryStaffIdx = crop.orderedNotes[0]?.staffIndex ?? 0;
    const staffCtx = staffContexts[primaryStaffIdx] ?? {
      clef: defaultClef,
      keyFifths: defaultKeyFifths,
    };

    setAiReadingPassage(true);
    setStatusToast(
      `AI Vision is reading ${crop.orderedNotes.length} notes in this cropped passage...`
    );

    try {
      const res = await fetch("/api/v1/scores/read-passage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          imageDataUrl: crop.imageDataUrl,
          defaultClef: staffCtx.clef,
          keyFifths: staffCtx.keyFifths,
          workTitle: workTitle ?? null,
          instrument: matchStatus?.scoreFile?.part_name ?? "Cello",
          detectedNotes: crop.orderedNotes.map((n, idx) => ({
            index: idx + 1,
            id: n.id,
            staffSlot: n.staffSlot,
            localPitch: pitchesByNoteId[n.id]?.asciiPitchName ?? "C3",
            kind: n.kind,
          })),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        clef?: PdfClefType;
        keyFifths?: number;
        notes?: Array<{
          index: number;
          id: string;
          isNote: boolean;
          pitch: string | null;
          midi: number | null;
          slurredFromPrev: boolean;
          tiedFromPrev: boolean;
        }>;
        model?: string;
      };

      if (!res.ok || !Array.isArray(data.notes)) {
        setStatusToast(data.error || "AI Vision could not read this passage.");
        return;
      }

      let verifiedCount = 0;
      let removedArtifacts = 0;
      const nextOverrides: Record<string, AiNoteOverride> = {};
      for (const item of data.notes) {
        if (!item.isNote) {
          removedArtifacts++;
          nextOverrides[item.id] = { isNote: false, aiVerified: true };
        } else if (typeof item.midi === "number" && item.pitch) {
          verifiedCount++;
          nextOverrides[item.id] = {
            isNote: true,
            pitch: item.pitch,
            midi: item.midi,
            slurredFromPrev: item.slurredFromPrev,
            tiedFromPrev: item.tiedFromPrev,
            aiVerified: true,
          };
        }
      }

      setAiOverridesByPage((prev) => ({
        ...prev,
        [currentPage]: {
          ...(prev[currentPage] ?? {}),
          ...nextOverrides,
        },
      }));

      // If user clicked from whole-page mode without a passage, highlight this verified passage
      if (!pageSet || pageSet.size === 0) {
        setShowWholePageSuggestions(false);
        setSuggestedNoteIdsByPage((prev) => ({
          ...prev,
          [currentPage]: new Set(crop.orderedNotes.map((n) => n.id)),
        }));
      }

      const artifactNote =
        removedArtifacts > 0
          ? `, filtered ${removedArtifacts} non-note artifact${removedArtifacts === 1 ? "" : "s"}`
          : "";
      setStatusToast(
        `AI Vision verified ${verifiedCount} pitch${verifiedCount === 1 ? "" : "es"}${artifactNote} and updated cello fingerings.`
      );
    } catch {
      setStatusToast("Network error contacting AI Vision passage reader.");
    } finally {
      setAiReadingPassage(false);
    }
  }, [
    currentNotation,
    aiReadingPassage,
    suggestedNoteIdsByPage,
    currentPage,
    staffContexts,
    defaultClef,
    defaultKeyFifths,
    workTitle,
    matchStatus,
    pitchesByNoteId,
    accessToken,
  ]);

  const handleClearSuggestions = useCallback(() => {
    setShowWholePageSuggestions(false);
    setSuggestedNoteIdsByPage((prev) => {
      if (!prev[currentPage]) return prev;
      const next = { ...prev };
      delete next[currentPage];
      return next;
    });
    setHoveredGhostId(null);
  }, [currentPage]);

  const getActiveBucket = useCallback(
    (layerKey: number | "scratch", page: number): PageDataBucket => {
      if (layerKey === "scratch") {
        return scratchPages[page] ?? { marks: [], strokes: [], page_revision: 0 };
      }
      return (
        layerPagesById[layerKey]?.[page] ?? {
          marks: [],
          strokes: [],
          page_revision: 0,
        }
      );
    },
    [scratchPages, layerPagesById]
  );

  const pushHistorySnapshot = useCallback(() => {
    const snap = cloneBucket(getActiveBucket(activeEditLayerId, canonicalPage));
    setUndoStack((prev) => [
      ...prev.slice(-39),
      { layerKey: activeEditLayerId, page: canonicalPage, bucket: snap },
    ]);
    setRedoStack([]);
  }, [activeEditLayerId, canonicalPage, getActiveBucket]);

  const mutateActivePage = useCallback(
    (
      updater: (bucket: PageDataBucket) => PageDataBucket,
      opts?: { recordHistory?: boolean }
    ) => {
      const record = opts?.recordHistory !== false;
      if (record) {
        pushHistorySnapshot();
      }
      const update = (cur: PageDataBucket): PageDataBucket => {
        const next = updater(cur);
        const marks = rememberDeleted(cur.marks, next.marks);
        return marks === next.marks ? next : { ...next, marks };
      };
      if (activeEditLayerId === "scratch") {
        setScratchPages((prev) => {
          const cur = prev[canonicalPage] ?? { marks: [], strokes: [], page_revision: 0 };
          return { ...prev, [canonicalPage]: update(cur) };
        });
      } else {
        const lid = activeEditLayerId;
        setLayerPagesById((prev) => {
          const lMap = prev[lid] ?? {};
          const cur = lMap[canonicalPage] ?? { marks: [], strokes: [], page_revision: 0 };
          return {
            ...prev,
            [lid]: {
              ...lMap,
              [canonicalPage]: update(cur),
            },
          };
        });
        setDirtyPages((prev) => new Set(prev).add(`${lid}:${canonicalPage}`));
      }
    },
    [activeEditLayerId, canonicalPage, pushHistorySnapshot]
  );

  const applyBucketSnapshot = useCallback(
    (layerKey: number | "scratch", page: number, bucket: PageDataBucket) => {
      if (layerKey === "scratch") {
        setScratchPages((prev) => ({ ...prev, [page]: cloneBucket(bucket) }));
      } else {
        setLayerPagesById((prev) => ({
          ...prev,
          [layerKey]: {
            ...(prev[layerKey] ?? {}),
            [page]: cloneBucket(bucket),
          },
        }));
        setDirtyPages((prev) => new Set(prev).add(`${layerKey}:${page}`));
      }
    },
    []
  );

  /** Moves the newest step (or whole group of steps) from one stack to the other. */
  const stepHistory = useCallback(
    (
      from: HistoryEntry[],
      setFrom: React.Dispatch<React.SetStateAction<HistoryEntry[]>>,
      setTo: React.Dispatch<React.SetStateAction<HistoryEntry[]>>
    ) => {
      if (from.length === 0) return;
      const last = from[from.length - 1];
      let k = from.length - 1;
      while (last.group && k > 0 && from[k - 1].group === last.group) k--;
      const steps = from.slice(k);
      const back = steps.map((h) => ({ ...h, bucket: cloneBucket(getActiveBucket(h.layerKey, h.page)) }));
      setFrom((prev) => prev.slice(0, k));
      setTo((prev) => [...(steps.length > 1 ? prev : prev.slice(-39)), ...back]);
      steps.forEach((h) => applyBucketSnapshot(h.layerKey, h.page, h.bucket));
      setSelectedMarkIds(new Set());
    },
    [getActiveBucket, applyBucketSnapshot]
  );
  const handleUndo = useCallback(
    () => stepHistory(undoStack, setUndoStack, setRedoStack),
    [undoStack, stepHistory]
  );
  const handleRedo = useCallback(
    () => stepHistory(redoStack, setRedoStack, setUndoStack),
    [redoStack, stepHistory]
  );

  // ---- Clean up: printed slurs, fingerings and bowings taken off the page ----
  const removedPrintedIds = (page: number) => {
    const canon = Math.max(1, page + pageOffset);
    const out = new Set<string>();
    const add = (b?: PageDataBucket) =>
      b?.marks.forEach((m) => {
        if (m.mask && m.id.startsWith("clean:")) out.add(m.id.slice(6));
      });
    add(scratchPages[canon]);
    for (const l of layers) if (visibleLayerIds.has(l.id)) add(layerPagesById[l.id]?.[canon]);
    return out;
  };
  const removePrinted = (pages: Map<number, CleanupMark[]>) => {
    let total = 0;
    const group = `clean-${Date.now()}`;
    const steps: HistoryEntry[] = [];
    for (const [page, found] of pages) {
      const canon = Math.max(1, page + pageOffset);
      const tf = matchStatus?.pageMapping?.find((m) => m.clientPage === page)?.transform;
      // Layers are stored in the edition's coordinates, not this copy's
      const ux = (v: number) => (tf ? (v - tf.offsetX) / tf.scaleX : v);
      const uy = (v: number) => (tf ? (v - tf.offsetY) / tf.scaleY : v);
      const masks: OverlayMark[] = found.map((m) => ({
        id: `clean:${m.id}`,
        type: "whiteout",
        x: ux(m.x),
        y: uy(m.y),
        x2: ux(m.x2),
        y2: uy(m.y2),
        mask: m.mask,
        ...(m.paper !== "#ffffff" ? { color: m.paper } : {}),
        ...(m.lines ? { lines: m.lines, lineWidth: m.lineWidth, lineColor: m.ink } : {}),
      }));
      const before = getActiveBucket(activeEditLayerId, canon);
      steps.push({ layerKey: activeEditLayerId, page: canon, bucket: cloneBucket(before), group });
      applyBucketSnapshot(activeEditLayerId, canon, { ...before, marks: [...before.marks, ...masks] });
      total += masks.length;
    }
    if (total === 0) {
      setStatusToast("Nothing left to remove for the kinds you chose.");
      return;
    }
    setUndoStack((prev) => [...prev.slice(-39), ...steps]);
    setRedoStack([]);
    setStatusToast(
      `Removed ${total} printed mark${total === 1 ? "" : "s"}${
        pages.size > 1 ? ` on ${pages.size} pages` : ""
      }. ⌘Z brings ${total === 1 ? "it" : "them"} back.${
        activeEditLayerId === "scratch"
          ? " The scratch layer is cleared when you close the score: export the PDF to keep a clean copy."
          : " Press Save to keep the change."
      }`
    );
  };
  const cleanup = usePrintedCleanup({
    pdfDoc,
    currentPage,
    removedIds: removedPrintedIds,
    onRemove: removePrinted,
    onError: setStatusToast,
  });
  const startCleanup = () => {
    // The masks go on the layer being edited, so that layer has to be showing
    if (activeEditLayerId !== "scratch") setVisibleLayerIds((prev) => new Set(prev).add(activeEditLayerId));
    setSelectedMarkIds(new Set());
    setHoveredSnapNote(null);
    setAnnotating(true);
    cleanup.setActive(true);
  };

  // ---- Pencil from a photo: handwriting lifted off a photographed paper part ----
  const photoPickerRef = useRef<HTMLInputElement | null>(null);
  const [savingPencil, setSavingPencil] = useState(false);
  const openPartName =
    (matchStatus?.matched && matchStatus.scoreFile?.part_name ? partLabel(matchStatus.scoreFile) : null) ||
    (pdfFile ? partNameFromFile(pdfFile.name) : null) ||
    targetPartContext?.partName ||
    null;
  /** An IMSLP part the archive doesn't list yet is added to it when its first layer is saved */
  const listsPartOnSave = activeScoreFileId === null && Boolean(fileSha256 && pdfFile && /IMSLP\d{4,}/i.test(pdfFile.name));
  /** Layer to show once the layer list has been read again */
  const showLayerNextRef = useRef<number | null>(null);
  const cannotSavePencil = !accessToken
    ? "Sign in to save it to your layers."
    : activeScoreFileId === null && !listsPartOnSave
      ? "This PDF isn't listed in the archive, so it has no layers yet: export the PDF to keep the pencil, or list it under PDF fingerprint in the side panel."
      : null;
  // The same part again: carry on with the layer that holds its last photo
  const photoLayer = useMemo(() => {
    let best: { id: number; at: number } | null = null;
    for (const l of ownedLayers)
      for (const b of Object.values(layerPagesById[l.id] ?? {}))
        for (const m of b.marks) {
          const at = m.takenOn ? stampTime(m.erasedOn ?? m.takenOn) : 0;
          if (at && (!best || at > best.at)) best = { id: l.id, at };
        }
    return best?.id ?? null;
  }, [ownedLayers, layerPagesById]);
  const pencil = usePencilPhoto({
    pdfDoc,
    currentPage,
    goToPage: setCurrentPage,
    onMessage: setStatusToast,
    defaultTarget: cannotSavePencil ? "scratch" : (photoLayer ?? "new"),
    savedMarks: (target, page) =>
      target === "new" ? [] : getActiveBucket(target, Math.max(1, page + pageOffset)).marks,
    fitOf: (page) => matchStatus?.pageMapping?.find((m) => m.clientPage === page)?.transform,
  });

  // ---- One colour per layer ----
  const [ownInks, setOwnInks] = useState<Record<string, string | null>>({});
  useEffect(() => setOwnInks(loadOwnInks()), []);
  const [newLayerInk, setNewLayerInk] = useState<string | null>(null);
  const pencilLayerName = `Pencil, ${openPartName || "paper part"}`;
  const inkOfLayer = (key: PencilTarget): string | null => {
    if (key === "scratch") return null;
    if (key === "new") return newLayerInk;
    return ownInks[key] !== undefined ? ownInks[key] : (layers.find((l) => l.id === key)?.color ?? null);
  };
  const setInkOfLayer = async (layer: PreviewLayerItem, color: string | null) => {
    const before = ownInks[layer.id];
    setOwnInks((prev) => ({ ...prev, [layer.id]: color }));
    if (!accessToken || !userId || layer.owner_user_id !== userId) {
      // Someone else's layer: this reader's own view of it
      const kept = loadOwnInks();
      if (color) kept[layer.id] = color;
      else delete kept[layer.id];
      storeOwnInks(kept);
      return;
    }
    // A colour picker sends many changes while it is dragged: store the last one
    window.clearTimeout(inkTimerRef.current);
    inkTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/scores/layers/${layer.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ color }),
        });
        if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error || "the layer wasn't changed");
      } catch (err) {
        setOwnInks((prev) => {
          const next = { ...prev };
          if (before === undefined) delete next[layer.id];
          else next[layer.id] = before;
          return next;
        });
        setStatusToast(`Couldn't store the colour: ${err instanceof Error ? err.message : "unknown error"}`);
      }
    }, 400);
  };
  const inkTimerRef = useRef<number | undefined>(undefined);

  // ---- Photo history of a pencilled layer ----
  /** The photo session on the page, with what it changed */
  const [photoView, setPhotoView] = useState<{ layerId: number; stamp: string } | null>(null);
  /** Layers shown as handwriting although they have printed signs */
  const [handwritten, setHandwritten] = useState<Set<number>>(new Set());
  const photoVersions = useMemo(() => {
    const out = new Map<number, PhotoVersion[]>();
    for (const l of layers) {
      const pages = layerPagesById[l.id];
      if (pages && Object.values(pages).some((b) => b.marks.some((m) => m.takenOn))) out.set(l.id, historyOf(pages));
    }
    return out;
  }, [layers, layerPagesById]);
  const versionOn = (layerId: number): PhotoVersion | null =>
    photoView?.layerId === layerId ? (photoVersions.get(layerId)?.find((v) => v.stamp === photoView.stamp) ?? null) : null;
  // Editing and checking a new photo both need the page as it is now
  const busyPage = annotating || pencil.active;
  useEffect(() => {
    if (!busyPage) return;
    setPhotoView(null);
    setHandwritten((prev) => (prev.size ? new Set() : prev));
  }, [busyPage]);
  const openPhotoVersion = (layerId: number, version: PhotoVersion | null) => {
    if (!version) {
      setPhotoView(null);
      return;
    }
    setAnnotating(false);
    setVisibleLayerIds((prev) => new Set(prev).add(layerId));
    setPhotoView({ layerId, stamp: version.stamp });
    const worth = version.changedPages.length ? version.changedPages : version.firstPages;
    if (!worth.includes(canonicalPage) && worth.length) {
      setCurrentPage(Math.max(1, Math.min(numPages || 1, Math.min(...worth) - pageOffset)));
    }
    if (isPhone) setShowSidebar(false);
  };

  const putLayerPages = async (layerId: number, next: Map<number, PageDataBucket>) => {
    const res = await fetch(`/api/v1/scores/layers/${layerId}/pages`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        pages: [...next].map(([page_number, b]) => ({ page_number, marks: b.marks, strokes: b.strokes })),
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) throw new Error(data.error || "the page wasn't stored");
    sentPagesRef.current = { layerId, pages: Object.fromEntries(next), at: performance.now() };
    setLayerPagesById((prev) => ({ ...prev, [layerId]: { ...(prev[layerId] ?? {}), ...Object.fromEntries(next) } }));
    setDirtyPages((prev) => new Set([...prev].filter((k) => !next.has(Number(k.split(":")[1])) || !k.startsWith(`${layerId}:`))));
  };
  /** All recognised pencil of a saved layer to printed signs, or all of it back */
  const convertLayer = async (layer: PreviewLayerItem, print: boolean) => {
    const next = new Map<number, PageDataBucket>();
    let n = 0;
    for (const [page, b] of Object.entries(layerPagesById[layer.id] ?? {})) {
      const marks = b.marks.map((m) => {
        const to = !isCurrent(m) ? m : print ? (m.type === "pencil" ? toPrinted(m) : m) : toPencil(m);
        if (to !== m) n++;
        return to;
      });
      if (marks.some((m, i) => m !== b.marks[i])) next.set(Number(page), { ...b, marks });
    }
    if (n === 0 || savingPencil) return;
    setSavingPencil(true);
    try {
      await putLayerPages(layer.id, next);
      setUndoStack((prev) => prev.filter((h) => h.layerKey !== layer.id));
      setRedoStack((prev) => prev.filter((h) => h.layerKey !== layer.id));
      setSelectedMarkIds(new Set());
      setHandwritten((prev) => new Set([...prev].filter((id) => id !== layer.id)));
      setStatusToast(print ? `${n} pencil mark${n === 1 ? "" : "s"} changed to printed signs.` : `${n} sign${n === 1 ? "" : "s"} back to pencil.`);
    } catch (err) {
      setStatusToast(`Couldn't change the signs: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setSavingPencil(false);
    }
  };
  const startPencil = (files: File[]) => {
    if (files.length === 0) return;
    cleanup.setActive(false);
    setAnnotating(false);
    setSelectedMarkIds(new Set());
    setStatusToast(null);
    void pencil.addPhotos(files);
  };
  /** Signed out, or a PDF without layers: the marks stay on the scratch layer */
  const keepPencilForNow = () => {
    const group = `pencil-${Date.now()}`;
    const steps: HistoryEntry[] = [];
    const marksOn = pencil.compose();
    for (const [page, marks] of marksOn) {
      const canon = Math.max(1, page + pageOffset);
      const b = getActiveBucket("scratch", canon);
      steps.push({ layerKey: "scratch", page: canon, bucket: cloneBucket(b), group });
      applyBucketSnapshot("scratch", canon, { ...b, marks });
    }
    setUndoStack((prev) => [...prev.slice(-39), ...steps]);
    setRedoStack([]);
    const n = pencil.kept;
    pencil.close();
    setStatusToast(`${n} pencil mark${n === 1 ? " is" : "s are"} on the scratch layer, not saved. Export the PDF to keep a copy.`);
  };

  // A photo saves itself as soon as it is read, and again after every correction
  const [pencilError, setPencilError] = useState<string | null>(null);
  /** The version of the marks that was last sent */
  const sentPencilRef = useRef<object | null>(null);
  /** Where this photo is stored, and whether the layer was made for it */
  const storedPencilRef = useRef<{ layerId: number; created: boolean } | null>(null);
  const savingPencilRef = useRef(false);
  const pencilHasNews =
    pencil.active &&
    !cannotSavePencil &&
    pencil.version !== sentPencilRef.current &&
    (pencil.savedTo !== null || pencil.kept + pencil.erased > 0) &&
    pencil.older.length < pencil.pages.length;

  const savePencil = async (): Promise<boolean> => {
    const { target } = pencil;
    if (!accessToken || target === "scratch" || savingPencilRef.current) return false;
    const marksOn = pencil.compose();
    const next = new Map(
      [...marksOn].map(([page, marks]): [number, PageDataBucket] => {
        const canon = Math.max(1, page + pageOffset);
        const b = target === "new" ? { marks: [], strokes: [], page_revision: 0 } : getActiveBucket(target, canon);
        return [canon, { ...b, marks }];
      })
    );
    sentPencilRef.current = pencil.version;
    savingPencilRef.current = true;
    setSavingPencil(true);
    setPencilError(null);
    try {
      let layerId: number;
      if (target === "new") {
        const scoreFileId = activeScoreFileId ?? (await registerOpenPdf()).id;
        const res = await fetch("/api/v1/scores/layers", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({
            score_file_id: scoreFileId,
            title: pencilLayerName,
            layer_type: "freehand",
            visibility: "private",
            ...(newLayerInk ? { color: newLayerInk } : {}),
            pages: [...next].map(([page_number, b]) => ({ page_number, marks: b.marks, strokes: [] })),
          }),
        });
        const data = (await res.json()) as { error?: string; layer?: { id: number } };
        if (!res.ok || !data.layer) throw new Error(data.error || "the layer wasn't created");
        layerId = data.layer.id;
        if (newLayerInk) setOwnInks((prev) => ({ ...prev, [layerId]: newLayerInk }));
        setNewLayerInk(null);
        showLayerNextRef.current = layerId;
        setLayerPagesById((prev) => ({ ...prev, [layerId]: Object.fromEntries(next) }));
        storedPencilRef.current = { layerId, created: true };
        onLayersUpdated?.();
      } else {
        layerId = target;
        await putLayerPages(target, next);
        if (storedPencilRef.current?.layerId !== target) storedPencilRef.current = { layerId, created: false };
        setUndoStack((prev) => prev.filter((h) => h.layerKey !== target || !next.has(h.page)));
        setRedoStack((prev) => prev.filter((h) => h.layerKey !== target || !next.has(h.page)));
        setVisibleLayerIds((prev) => new Set(prev).add(target));
      }
      pencil.markSaved(layerId, marksOn.keys());
      return true;
    } catch (err) {
      setPencilError(err instanceof Error ? err.message : "unknown error");
      return false;
    } finally {
      savingPencilRef.current = false;
      setSavingPencil(false);
    }
  };
  useEffect(() => {
    if (!pencilHasNews || pencil.busy || savingPencil) return;
    const timer = window.setTimeout(() => void savePencil(), pencil.savedTo === null ? 0 : 500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pencilHasNews, pencil.busy, pencil.version, pencil.savedTo, savingPencil]);
  useEffect(() => {
    if (pencil.active) return;
    sentPencilRef.current = null;
    storedPencilRef.current = null;
    setPencilError(null);
  }, [pencil.active]);

  /** Takes this photo's marks off their layer again, leaving it as it was before */
  const takeBackPencil = async (): Promise<boolean> => {
    const stored = storedPencilRef.current;
    if (!accessToken || !stored || savingPencilRef.current) return false;
    savingPencilRef.current = true;
    setSavingPencil(true);
    try {
      if (stored.created) {
        const res = await fetch(`/api/v1/scores/layers/${stored.layerId}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error || "the layer wasn't removed");
        setLayerPagesById((prev) => {
          const { [stored.layerId]: _gone, ...rest } = prev;
          void _gone;
          return rest;
        });
        onLayersUpdated?.();
      } else {
        await putLayerPages(
          stored.layerId,
          new Map(
            [...pencil.before].map(([page, marks]): [number, PageDataBucket] => {
              const canon = Math.max(1, page + pageOffset);
              return [canon, { ...getActiveBucket(stored.layerId, canon), marks }];
            })
          )
        );
      }
      storedPencilRef.current = null;
      return true;
    } catch (err) {
      setStatusToast(`Couldn't undo: ${err instanceof Error ? err.message : "unknown error"}`);
      return false;
    } finally {
      savingPencilRef.current = false;
      setSavingPencil(false);
    }
  };
  const undoPencil = async () => {
    const wasNew = storedPencilRef.current?.created;
    if (!(await takeBackPencil())) return;
    pencil.close();
    setStatusToast(wasNew ? "Undone. Nothing from this photo is saved." : "Undone. The layer is as it was before this photo.");
  };
  const movePencil = async (target: PencilTarget) => {
    if (target === pencil.target || !(await takeBackPencil())) return;
    sentPencilRef.current = null;
    pencil.forget(target);
  };
  const finishPencil = async () => {
    if (pencilHasNews && !(await savePencil())) return;
    const { added, erased, compared, savedTo, here } = pencil;
    pencil.close();
    if (savedTo !== null && here && compared > 0 && added + erased > 0) setPhotoView({ layerId: savedTo, stamp: here.review.stamp });
    setStatusToast(
      compared > 0 && added + erased === 0
        ? "Saved. Nothing has changed since the last photo."
        : "Saved. You'll find it under Photos in the top bar."
    );
  };

  // ---- Leaving the score or opening another part ----
  /** What to do once the reader accepts losing marks that aren't saved */
  const [leaveAsk, setLeaveAsk] = useState<(() => void) | null>(null);
  const pencilAtRisk =
    (pencil.active && pencil.kept > 0 && pencil.savedTo === null) ||
    Object.values(scratchPages).some((b) => b.marks.some((m) => m.takenOn && isCurrent(m)));
  const leave = async (then: () => void): Promise<void> => {
    if (savingPencilRef.current) {
      await new Promise((done) => window.setTimeout(done, 120));
      return leaveRef.current(then);
    }
    // The last corrections may still be waiting for their turn
    if (pencilHasNews && !pencil.busy && (await savePencil())) {
      then();
      return;
    }
    if (pencilAtRisk || pencilHasNews) setLeaveAsk(() => then);
    else then();
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  const closePencil = pencil.close;
  const closeViewer = useCallback(
    () =>
      void leaveRef.current(() => {
        setLeaveAsk(null);
        closePencil();
        setScratchPages((prev) =>
          Object.values(prev).some((b) => b.marks.some((m) => m.takenOn))
            ? Object.fromEntries(Object.entries(prev).map(([p, b]) => [p, { ...b, marks: b.marks.filter((m) => !m.takenOn) }]))
            : prev
        );
        onClose();
      }),
    [onClose, closePencil]
  );
  useEffect(() => {
    if (!isOpen || !(pencilAtRisk || pencilHasNews)) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isOpen, pencilAtRisk, pencilHasNews]);
  /** Another PDF: marks on the scratch layer belong to the one that is open */
  const switchPdf = (file: File) =>
    void leave(() => {
      setLeaveAsk(null);
      pencil.close();
      setScratchPages((prev) => (Object.keys(prev).length ? {} : prev));
      setUndoStack([]);
      setRedoStack([]);
      setPhotoView(null);
      void loadLocalPdf(file);
    });

  // ---- Photos and parts ----
  /** Which bars of all parts are under the score, if any */
  const [compare, setCompare] = useState<CompareView | null>(null);
  const partFiles = useMemo(() => {
    const open = matchStatus?.matched ? matchStatus.scoreFile : undefined;
    const known = open && !scoreFiles.some((f) => f.id === open.id) ? [...scoreFiles, open] : scoreFiles;
    return known
      .map((file) => ({ file, label: partLabel(file) }))
      .sort((a, b) => partRank(a.label) - partRank(b.label) || a.label.localeCompare(b.label));
  }, [scoreFiles, matchStatus]);
  const photoLayersOf = (fileId: number) =>
    layers.flatMap((l) => {
      const versions = photoVersions.get(l.id);
      return l.score_file_id === fileId && versions?.length ? [{ layerId: l.id, title: l.title, versions }] : [];
    });
  const compareParts: ComparePart[] = partFiles.map(({ file, label }) => {
    const written = layers
      .filter((l) => l.score_file_id === file.id && Object.values(layerPagesById[l.id] ?? {}).some((b) => b.marks.some(isCurrent)))
      .map((l) => {
        const last = photoVersions.get(l.id)?.[0]?.stamp ?? null;
        const mine = Boolean(userId && l.owner_user_id === userId);
        return { id: l.id, last, rank: (last ? stampTime(last) : 0) + (mine ? 2 : 0) + (l.layer_type === "bowings" ? 1 : 0) };
      })
      .sort((a, b) => b.rank - a.rank)[0];
    return {
      fileId: file.id,
      label,
      imslpFileId: file.imslp_file_id,
      fileName: file.imslp_filename,
      sha256: file.file_sha256,
      pageCount: file.page_count,
      layerId: written?.id ?? null,
      photographed: Object.fromEntries(
        Object.entries(written ? (layerPagesById[written.id] ?? {}) : {}).flatMap(([page, b]) => {
          const stamps = b.marks.flatMap((m) => (m.takenOn ? [m.erasedOn ?? m.takenOn] : []));
          return stamps.length ? [[page, stamps.reduce((a, c) => (stampTime(c) > stampTime(a) ? c : a))]] : [];
        })
      ),
      wanted: Boolean(written) || file.id === activeScoreFileId,
    };
  });
  const openPart = async (fileId: number) => {
    const file = scoreFiles.find((f) => f.id === fileId);
    const pdf = await findCachedPdfInLocalVault({
      scoreFileId: fileId,
      imslpFileId: file?.imslp_file_id,
      fileName: file?.imslp_filename,
      sha256: file?.file_sha256,
    });
    if (pdf) switchPdf(pdf);
    else {
      setStatusToast(`${file ? partLabel(file) : "This part"}'s PDF isn't on this device. Choose it from your files.`);
      filePickerRef.current?.click();
    }
  };
  const toggleCompare = () => {
    setOpenBarMenu(null);
    setCompare((prev) =>
      prev
        ? null
        : {
            movement: barMap.shownMovement,
            at: barMap.measures[barMap.active?.index ?? barMap.firstBarOnPage]?.n ?? "1",
            count: 4,
          }
    );
  };

  const handleDeleteSelected = useCallback(() => {
    if (selectedMarkIds.size === 0) return;
    const toRemove = new Set(selectedMarkIds);
    mutateActivePage((b) => ({
      ...b,
      marks: b.marks.filter((m) => !toRemove.has(m.id)),
    }));
    setSelectedMarkIds(new Set());
  }, [selectedMarkIds, mutateActivePage]);

  const handleFlipSelectedBowings = useCallback(() => {
    if (selectedMarkIds.size === 0) return;
    const targets = new Set(selectedMarkIds);
    let flipped = 0;
    mutateActivePage((b) => ({
      ...b,
      marks: b.marks.map((m) => {
        if (!targets.has(m.id)) return m;
        if (m.type === "down_bow") {
          flipped++;
          return { ...m, type: "up_bow", color: m.color === "#b91c1c" ? "#1d4ed8" : m.color };
        }
        if (m.type === "up_bow") {
          flipped++;
          return { ...m, type: "down_bow", color: m.color === "#1d4ed8" ? "#b91c1c" : m.color };
        }
        return m;
      }),
    }));
    if (flipped > 0) {
      setStatusToast(`Reversed ${flipped} bowing${flipped === 1 ? "" : "s"} (⊓ ↔ ∨).`);
    }
  }, [selectedMarkIds, mutateActivePage]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedMarkIds.size === 0) return;
    const bucket = getActiveBucket(activeEditLayerId, canonicalPage);
    const chosen = bucket.marks.filter((m) => selectedMarkIds.has(m.id));
    if (chosen.length === 0) return;

    // Shift clone cleanly to the right (ready to slide onto the next bar!)
    const maxX = Math.max(
      ...chosen.map((m) => Math.max(m.x, m.x2 ?? m.x))
    );
    const minX = Math.min(
      ...chosen.map((m) => Math.min(m.x, m.x2 ?? m.x))
    );
    const shiftX = maxX + 0.08 < 0.96 ? Math.max(0.06, Math.min(0.16, maxX - minX + 0.035)) : -0.08;

    const newIds: string[] = [];
    const clones: OverlayMark[] = chosen.map((m) => {
      const id = uid("dup");
      newIds.push(id);
      return {
        ...m,
        id,
        // A copy isn't on the paper
        takenOn: undefined,
        written: undefined,
        x: Number(Math.max(0.01, Math.min(0.99, m.x + shiftX)).toFixed(4)),
        x2:
          typeof m.x2 === "number"
            ? Number(Math.max(0.01, Math.min(0.99, m.x2 + shiftX)).toFixed(4))
            : undefined,
      };
    });

    mutateActivePage((b) => ({ ...b, marks: [...b.marks, ...clones] }));
    setSelectedMarkIds(new Set(newIds));
    setTool("select");
    setStatusToast(`Duplicated ${clones.length} mark${clones.length === 1 ? "" : "s"} — drag to align on the next bar.`);
  }, [selectedMarkIds, getActiveBucket, activeEditLayerId, canonicalPage, mutateActivePage]);

  // Global keyboard shortcuts (Undo/Redo, Duplicate, Delete, Tools, Page Nav)
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      const isInput =
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA" ||
        document.activeElement?.tagName === "SELECT";

      if (e.key === "Escape") {
        if (leaveAsk) {
          setLeaveAsk(null);
          return;
        }
        if (editingStaffChip !== null) {
          setEditingStaffChip(null);
          return;
        }
        if (suggestDragBox) {
          setSuggestDragBox(null);
          return;
        }
        if (selectedMarkIds.size > 0) {
          setSelectedMarkIds(new Set());
          return;
        }
        closeViewer();
        return;
      }
      if (isInput) return;

      const meta = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();

      if (meta && k === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if ((meta && k === "z" && e.shiftKey) || (meta && k === "y")) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (meta && k === "d" && selectedMarkIds.size > 0) {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }
      if (meta && (k === "=" || k === "+")) {
        e.preventDefault();
        setZoom((z) => Math.min(3.0, Number((z * 1.15).toFixed(3))));
        return;
      }
      if (meta && k === "-") {
        e.preventDefault();
        setZoom((z) => Math.max(0.5, Number((z / 1.15).toFixed(3))));
        return;
      }
      if (meta && k === "0") {
        e.preventDefault();
        setZoom(1.1);
        return;
      }
      if (noteRecognitionActive && (e.key === "Backspace" || e.key === "Delete") && e.altKey && hoveredSnapNote) {
        e.preventDefault();
        const nid = hoveredSnapNote.id;
        setAiOverridesByPage((prev) => ({
          ...prev,
          [currentPage]: {
            ...(prev[currentPage] ?? {}),
            [nid]: { isNote: false, aiVerified: false },
          },
        }));
        setHoveredSnapNote(null);
        setStatusToast("Hidden false notehead candidate.");
        return;
      }
      if (noteRecognitionActive && (e.key === "ArrowUp" || e.key === "ArrowDown") && e.altKey && hoveredSnapNote) {
        e.preventDefault();
        const curPitch = pitchesByNoteId[hoveredSnapNote.id];
        if (curPitch) {
          const delta = e.key === "ArrowUp" ? 1 : -1;
          const nextMidi = Math.max(24, Math.min(96, curPitch.midi + delta));
          const nextLabel = midiToPitchName(nextMidi)
            .replace(/b/g, "♭")
            .replace(/#/g, "♯");
          setAiOverridesByPage((prev) => ({
            ...prev,
            [currentPage]: {
              ...(prev[currentPage] ?? {}),
              [hoveredSnapNote.id]: {
                ...(prev[currentPage]?.[hoveredSnapNote.id] ?? {}),
                isNote: true,
                midi: nextMidi,
                pitch: nextLabel,
                aiVerified: false,
              },
            },
          }));
          if (audioPitchPreview) playSubtlePitchPreview(nextMidi, true);
        }
        return;
      }
      if ((e.key === "Backspace" || e.key === "Delete") && selectedMarkIds.size > 0) {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }

      if (e.key === "ArrowRight" || e.key === "PageDown") {
        setCurrentPage((p) => (numPages > 0 ? Math.min(numPages, p + 1) : p));
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        setCurrentPage((p) => Math.max(1, p - 1));
      } else if (k === "g") {
        setTool("gesture");
      } else if (k === "w") {
        setTool("sweep_bow");
      } else if (k === "s") {
        setTool("slur");
      } else if (k === "m") {
        setTool("whiteout");
      } else if (k === "p") {
        setTool("pen");
      } else if (k === "h") {
        setTool("highlighter");
      } else if (k === "v") {
        setTool("select");
      } else if (k === "e") {
        setTool("eraser");
      } else if (k === "n") {
        setSnapToNote((v) => !v);
      } else if (k === "l") {
        setShowSidebar((v) => !v);
      } else if (k === "f" && !noteRecognitionActive && !meta) {
        setIsFullscreen((v) => !v);
      } else if (k === "f" && noteRecognitionActive) {
        setShowWholePageSuggestions((v) => !v);
      } else if (k === "a" && noteRecognitionActive) {
        setAudioPitchPreview((v) => !v);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    isOpen,
    closeViewer,
    leaveAsk,
    numPages,
    currentPage,
    hoveredSnapNote,
    pitchesByNoteId,
    audioPitchPreview,
    noteRecognitionActive,
    selectedMarkIds,
    editingStaffChip,
    suggestDragBox,
    handleUndo,
    handleRedo,
    handleDuplicateSelected,
    handleDeleteSelected,
  ]);

  // Auto-select ONLY compatible layers for the current edition (at most 1 per category, preferring user's own fork!)
  useEffect(() => {
    if (!isOpen) return;
    if (matchingLayers.length === 0) {
      setVisibleLayerIds(new Set());
      setActiveEditLayerId("scratch");
      return;
    }

    const bestByType = new Map<string, PreviewLayerItem>();
    for (const layer of matchingLayers) {
      const existing = bestByType.get(layer.layer_type);
      if (!existing) {
        bestByType.set(layer.layer_type, layer);
        continue;
      }
      const layerOwned = Boolean(userId && layer.owner_user_id === userId);
      const existingOwned = Boolean(userId && existing.owner_user_id === userId);
      if (layerOwned && !existingOwned) {
        bestByType.set(layer.layer_type, layer);
      } else if (
        layerOwned === existingOwned &&
        (layer.upvotes > existing.upvotes ||
          (layer.upvotes === existing.upvotes && layer.version > existing.version))
      ) {
        bestByType.set(layer.layer_type, layer);
      }
    }

    const visible = new Set(Array.from(bestByType.values()).map((l) => l.id));
    const justSaved = matchingLayers.find((l) => l.id === showLayerNextRef.current);
    if (justSaved) {
      visible.delete(bestByType.get(justSaved.layer_type)?.id ?? -1);
      visible.add(justSaved.id);
      showLayerNextRef.current = null;
    }
    setVisibleLayerIds(visible);
    const firstOwned = justSaved ?? matchingLayers.find((l) => userId && l.owner_user_id === userId);
    setActiveEditLayerId(firstOwned ? firstOwned.id : "scratch");
  }, [isOpen, activeScoreFileId, matchingLayers, userId]);

  // Fetch all pages for all available layers when modal opens
  useEffect(() => {
    if (!isOpen || layers.length === 0) return;
    let cancelled = false;
    const asked = performance.now();
    setLoadingLayers(true);

    const headers: Record<string, string> = accessToken
      ? { Authorization: `Bearer ${accessToken}` }
      : {};

    Promise.all(
      layers.map(async (layer) => {
        try {
          const res = await fetch(`/api/v1/scores/layers/${layer.id}`, { headers });
          if (!res.ok) return { id: layer.id, pages: [] as ScoreLayerPage[] };
          const data = (await res.json()) as { pages?: ScoreLayerPage[] };
          return { id: layer.id, pages: data.pages ?? [] };
        } catch {
          return { id: layer.id, pages: [] as ScoreLayerPage[] };
        }
      })
    ).then((results) => {
      if (cancelled) return;
      const next: Record<number, Record<number, PageDataBucket>> = {};
      for (const item of results) {
        const pageMap: Record<number, PageDataBucket> = {};
        for (const p of item.pages) {
          pageMap[p.page_number] = {
            marks: parseMarks(p.marks),
            strokes: parseStrokes(p.strokes),
            page_revision: p.page_revision,
          };
        }
        const sent = sentPagesRef.current;
        next[item.id] = sent?.layerId === item.id && sent.at > asked ? { ...pageMap, ...sent.pages } : pageMap;
      }
      setLayerPagesById((prev) => {
        // Edits that aren't saved yet are newer than the server's copy
        for (const key of dirtyPagesRef.current) {
          const [id, page] = key.split(":").map(Number);
          const mine = prev[id]?.[page];
          if (mine && next[id]) next[id] = { ...next[id], [page]: mine };
        }
        return next;
      });
      setLoadingLayers(false);
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, layers, accessToken]);

  // Load local PDF in-browser with pdfjs-dist + WASM decoders + SHA-256 & perceptual dHashes
  const loadLocalPdf = useCallback(
    async (file: File) => {
      const switched = pdfDocRef.current !== null;
      setLoadingPdf(true);
      setPdfError(null);
      setPageOffset(0);
      setPdfFile(file);
      setMatchStatus(null);
      setComputedFingerprints([]);
      setNotationByPage({});
      setStaffOverridesByPage({});
      setAiOverridesByPage({});
      setSuggestedNoteIdsByPage({});
      setEditingStaffChip(null);
      setHoveredGhostId(null);
      setHoveredSnapNote(null);
      setSelectedMarkIds(new Set());

      try {
        if (pdfDocRef.current) {
          await releasePdfDoc(pdfDocRef.current);
          pdfDocRef.current = null;
        }

        const [sha256, arrayBuf, pdfjs] = await Promise.all([
          computePdfSha256(file),
          file.arrayBuffer(),
          import("pdfjs-dist"),
        ]);
        setFileSha256(sha256);

        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument({
          data: new Uint8Array(arrayBuf),
          useSystemFonts: true,
          wasmUrl: "/pdfjs-wasm/",
        });
        const doc = (await loadingTask.promise) as unknown as PdfDocumentProxy;
        pdfDocRef.current = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);

        const fpPages: PageFingerprint[] = [];
        const probeCount = Math.min(4, doc.numPages);
        const offscreen = document.createElement("canvas");
        const offCtx = offscreen.getContext("2d", { willReadFrequently: true });

        if (offCtx) {
          for (let p = 1; p <= probeCount; p++) {
            const page = await doc.getPage(p);
            const vp1 = page.getViewport({ scale: 1 });
            const scale = Math.min(0.6, 360 / Math.max(1, vp1.width));
            const vp = page.getViewport({ scale });
            offscreen.width = Math.max(16, Math.floor(vp.width));
            offscreen.height = Math.max(16, Math.floor(vp.height));
            offCtx.fillStyle = "#ffffff";
            offCtx.fillRect(0, 0, offscreen.width, offscreen.height);
            await page.render({ canvas: offscreen, canvasContext: offCtx, viewport: vp }).promise;
            fpPages.push(
              computeCanvasPageFingerprint(offscreen, p, vp1.width, vp1.height)
            );
          }
        }
        setComputedFingerprints(fpPages);

        const imslpMatch = file.name.match(/IMSLP\d{4,}/i);
        const matchRes = await fetch("/api/v1/scores/match", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({
            work_id: workId,
            file_sha256: sha256,
            imslp_filename: file.name,
            imslp_file_id: imslpMatch ? imslpMatch[0].toUpperCase() : undefined,
            page_count: doc.numPages,
            page_fingerprints: fpPages,
          }),
        });

        let matchedScoreFile: ScoreFile | null = null;
        if (matchRes.ok) {
          const data = (await matchRes.json()) as {
            matched?: boolean;
            best_match?: {
              tier: string;
              confidence: number;
              page_offset: number | null;
              page_mapping: PageAlignmentMapping[];
              score_file: ScoreFile;
            } | null;
          };
          if (data.matched && data.best_match) {
            matchedScoreFile = data.best_match.score_file;
            setMatchStatus({
              matched: true,
              tier: data.best_match.tier,
              confidence: data.best_match.confidence,
              scoreFile: data.best_match.score_file,
              pageMapping: data.best_match.page_mapping,
            });
            if (typeof data.best_match.page_offset === "number") {
              setPageOffset(data.best_match.page_offset);
            }
            rememberPdfFit(data.best_match.score_file.id, file, data.best_match.page_offset ?? 0, data.best_match.page_mapping);
          } else {
            setMatchStatus({ matched: false });
          }
        }

        // Automatically cache this local PDF in browser IndexedDB for instant 1-click reopening
        // Another part opened from here must not take the place of the part the viewer was opened for
        const ownId = imslpMatch ? imslpMatch[0].toUpperCase() : null;
        const forTarget =
          !switched && (!ownId || !targetPartContext?.imslpFileId || ownId === targetPartContext.imslpFileId.toUpperCase())
            ? targetPartContext
            : null;
        await savePdfToLocalVault(file, {
          workId,
          scoreFileId: matchedScoreFile?.id ?? forTarget?.scoreFileId ?? null,
          imslpFileId: matchedScoreFile?.imslp_file_id ?? forTarget?.imslpFileId ?? ownId,
          imslpFilename: matchedScoreFile?.imslp_filename ?? forTarget?.imslpFilename ?? file.name,
          sha256,
        });
        onPdfCached?.();
      } catch (err) {
        setPdfError(
          err instanceof Error
            ? err.message
            : "Could not render this PDF file in the browser."
        );
      } finally {
        setLoadingPdf(false);
      }
    },
    [workId, accessToken, targetPartContext, onPdfCached]
  );

  useEffect(() => {
    if (!isOpen) {
      lastTargetKeyRef.current = null;
      lastInitialRef.current = null;
      return;
    }
    // Once per opening: the reader may have switched to another part since
    if (initialFile && initialFile !== lastInitialRef.current) {
      lastInitialRef.current = initialFile;
      if (initialFile === pdfFile) return;
      lastTargetKeyRef.current = `file:${initialFile.name}:${initialFile.size}`;
      loadLocalPdf(initialFile);
      return;
    }
    const targetKey = targetPartContext
      ? `target:${targetPartContext.imslpUrl}:${targetPartContext.imslpFilename ?? ""}`
      : null;
    if (!initialFile && targetKey && targetKey !== lastTargetKeyRef.current) {
      lastTargetKeyRef.current = targetKey;
      setPdfDoc(null);
      setPdfFile(null);
      setNumPages(0);
      setMatchStatus(null);
    }
  }, [isOpen, initialFile, pdfFile, targetPartContext, loadLocalPdf]);

  useEffect(() => {
    return () => {
      if (pdfDocRef.current) {
        void releasePdfDoc(pdfDocRef.current);
      }
    };
  }, []);

  // Instant CSS dimensions during active pinch-to-zoom, plus 70ms debounced high-DPI canvas re-render
  useEffect(() => {
    setCanvasDims({
      w: Math.max(120, Math.round(basePageSize.w * zoom)),
      h: Math.max(120, Math.round(basePageSize.h * zoom)),
    });
    const timer = window.setTimeout(() => {
      setRenderedZoom(zoom);
    }, 70);
    return () => window.clearTimeout(timer);
  }, [zoom, basePageSize]);

  // Smooth macOS trackpad pinch-to-zoom (Ctrl+wheel) & Safari gesture events with focal-point preservation
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!isOpen || !container) return;

    const applyZoomAroundClientPoint = (nextZoomRaw: number, clientX: number, clientY: number) => {
      const prevZoom = zoomRef.current;
      const nextZoom = Math.max(0.5, Math.min(3.0, Number(nextZoomRaw.toFixed(3))));
      if (Math.abs(nextZoom - prevZoom) < 0.002) return;

      const rect = container.getBoundingClientRect();
      const relX = clientX - rect.left;
      const relY = clientY - rect.top;
      const contentX = container.scrollLeft + relX;
      const contentY = container.scrollTop + relY;
      const ratio = nextZoom / prevZoom;

      zoomRef.current = nextZoom;
      setZoom(nextZoom);

      requestAnimationFrame(() => {
        container.scrollLeft = Math.max(0, contentX * ratio - relX);
        container.scrollTop = Math.max(0, contentY * ratio - relY);
      });
    };

    const onWheel = (e: WheelEvent) => {
      // macOS / Windows trackpad pinch sends wheel events with ctrlKey = true
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      // Clamp extreme deltas from mouse wheels so zoom stays smooth and controlled
      const clampedDelta = Math.max(-60, Math.min(60, e.deltaY));
      const factor = Math.exp(-clampedDelta * 0.0065);
      applyZoomAroundClientPoint(zoomRef.current * factor, e.clientX, e.clientY);
    };

    // Safari macOS / iPadOS native pinch gesture events
    let gestureBaseZoom = zoomRef.current;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureBaseZoom = zoomRef.current;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & { scale?: number; clientX?: number; clientY?: number };
      if (typeof ge.scale === "number" && ge.scale > 0) {
        const rect = container.getBoundingClientRect();
        applyZoomAroundClientPoint(
          gestureBaseZoom * ge.scale,
          ge.clientX ?? rect.left + rect.width / 2,
          ge.clientY ?? rect.top + rect.height / 2
        );
      }
    };

    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("gesturestart", onGestureStart, { passive: false });
    container.addEventListener("gesturechange", onGestureChange, { passive: false });
    return () => {
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("gesturestart", onGestureStart);
      container.removeEventListener("gesturechange", onGestureChange);
    };
  }, [isOpen, pdfDoc]);

  // Render active PDF page onto high-DPI canvas & run notehead detection once per page
  useEffect(() => {
    if (
      loadingPdf ||
      !pdfDoc ||
      !canvasRef.current ||
      currentPage < 1 ||
      currentPage > numPages
    ) {
      return;
    }

    let cancelled = false;

    async function renderPage() {
      if (!pdfDoc || !canvasRef.current) return;
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }

        const page = await pdfDoc.getPage(currentPage);
        if (cancelled || !canvasRef.current) return;

        const baseVp = page.getViewport({ scale: 1 });
        const normScale = 760 / Math.max(1, baseVp.width);
        const normW = Math.round(baseVp.width * normScale);
        const normH = Math.round(baseVp.height * normScale);
        setBasePageSize((prev) =>
          prev.w === normW && prev.h === normH ? prev : { w: normW, h: normH }
        );

        const cssScale = normScale * renderedZoom;
        const dpr = Math.max(2, Math.min(2.5, window.devicePixelRatio || 1));
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;

        setNotationByPage((prev) => {
          if (prev[currentPage]) return prev;
          const map = analyzePdfPageNotation(canvas);
          return { ...prev, [currentPage]: map };
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (!msg.includes("Rendering cancelled")) {
          setPdfError(`Error rendering PDF page: ${msg || "unknown error"}`);
        }
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, currentPage, numPages, renderedZoom, loadingPdf]);

  // Active page affine transform (if Tier 2 matched cropped ink_box)
  const activeTransform = useMemo(() => {
    const map = matchStatus?.pageMapping?.find((m) => m.clientPage === currentPage);
    return map?.transform;
  }, [matchStatus, currentPage]);

  const mapPoint = useCallback(
    (nx: number, ny: number): [number, number] => {
      if (!activeTransform) return [nx, ny];
      return [
        nx * activeTransform.scaleX + activeTransform.offsetX,
        ny * activeTransform.scaleY + activeTransform.offsetY,
      ];
    },
    [activeTransform]
  );

  function getNormalizedCoords(e: React.PointerEvent<SVGSVGElement>): [number, number] {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const rect = svg.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return [Number(x.toFixed(4)), Number(y.toFixed(4))];
  }

  // Zoom-invariant snapped placement along consistent per-staff engraving lanes
  const computeSnappedPlacement = useCallback(
    (
      nx: number,
      ny: number,
      snapped: DetectedPdfNote | null,
      placement: "above_bow" | "above_finger" | "below_staff" | "exact"
    ): { x: number; y: number } => {
      if (placement === "exact") {
        return {
          x: Number(Math.max(0.01, Math.min(0.99, nx)).toFixed(4)),
          y: Number(Math.max(0.01, Math.min(0.99, ny)).toFixed(4)),
        };
      }

      let fx = snapped ? snapped.x : nx;
      let fy = ny;

      const minFingerGap = (10.5 * markScale) / Math.max(600, SVG_H);
      const minBowGap = (12.5 * markScale) / Math.max(600, SVG_H);
      const minNoteFingerGap = (16 * markScale) / Math.max(600, SVG_H);
      const minNoteBowGap = (18 * markScale) / Math.max(600, SVG_H);
      const minBelowGap = (15 * markScale) / Math.max(600, SVG_H);

      if (snapped) {
        const sp = Math.max(0.006, snapped.staffSpace);
        const isAboveStaff = snapped.y <= snapped.staffTopY + sp * 0.35;

        if (placement === "above_bow") {
          const staffIdeal = snapped.staffTopY - Math.max(sp * 1.4, minBowGap);
          const noteIdeal = snapped.y - Math.max(sp * 2.1, minNoteBowGap);
          fy = isAboveStaff ? Math.min(staffIdeal, noteIdeal) : staffIdeal;
          if (isAboveStaff) {
            fy = avoidCanvasInk(canvasRef.current, fx, fy, "up", Math.max(sp * 0.55, 0.006), 2);
          }
        } else if (placement === "above_finger") {
          const staffIdeal = snapped.staffTopY - Math.max(sp * 1.25, minFingerGap);
          const noteIdeal = snapped.y - Math.max(sp * 1.9, minNoteFingerGap);
          fy = isAboveStaff ? Math.min(staffIdeal, noteIdeal) : staffIdeal;
          if (isAboveStaff) {
            fy = avoidCanvasInk(canvasRef.current, fx, fy, "up", Math.max(sp * 0.55, 0.006), 2);
          }
        } else {
          fy = Math.max(
            snapped.staffBottomY + Math.max(sp * 1.65, minBelowGap),
            snapped.y + Math.max(sp * 1.9, minBelowGap)
          );
          fy = avoidCanvasInk(canvasRef.current, fx, fy, "down", Math.max(sp * 0.55, 0.006), 2);
        }
      } else if (snapToNote) {
        const st = findNearestPdfStaff(currentNotation, ny);
        if (st) {
          const sp = Math.max(0.006, st.staffSpace);
          if (placement === "above_bow") {
            fy = Math.min(ny, st.topY - Math.max(sp * 1.4, minBowGap));
          } else if (placement === "above_finger") {
            fy = Math.min(ny, st.topY - Math.max(sp * 1.25, minFingerGap));
          } else {
            fy = Math.max(ny, st.bottomY + Math.max(sp * 1.65, minBelowGap));
          }
        }
      }

      fx = Number(Math.max(0.01, Math.min(0.99, fx)).toFixed(4));
      fy = Number(Math.max(0.01, Math.min(0.99, fy)).toFixed(4));
      return { x: fx, y: fy };
    },
    [snapToNote, currentNotation, markScale, SVG_H]
  );

  // Overwrite-in-place bowing/fingering upsert + clean engraving stacking
  const upsertNoteMark = useCallback(
    (
      newMark: OverlayMark,
      snapped: DetectedPdfNote | null,
      placement: "above_bow" | "above_finger" | "below_staff" | "exact",
      opts?: { recordHistory?: boolean }
    ) => {
      const isBowing = newMark.type === "down_bow" || newMark.type === "up_bow";
      const isFingering = newMark.type === "fingering" || newMark.type === "thumb";
      const sp = snapped ? Math.max(0.006, snapped.staffSpace) : 0.01;
      const stackStep = Math.max((15 * markScale) / Math.max(600, SVG_H), sp * 1.55);

      const isSameNoteSlot = (m: OverlayMark) =>
        m.type !== "slur" &&
        m.type !== "whiteout" &&
        m.type !== "pencil" &&
        Math.abs(m.x - newMark.x) < 0.014 &&
        Math.abs(m.y - newMark.y) < Math.max(0.055, sp * 5.2);

      // Collect marks from OTHER visible layers at this exact X so new marks don't collide with them
      const otherVisibleMarks: OverlayMark[] = [];
      for (const layer of layers) {
        if (!visibleLayerIds.has(layer.id) || layer.id === activeEditLayerId) continue;
        const ob = layerPagesById[layer.id]?.[canonicalPage];
        if (!ob) continue;
        for (const m of ob.marks) {
          if (m.type !== "slur" && m.type !== "whiteout" && m.type !== "pencil" && Math.abs(m.x - newMark.x) < 0.014) {
            otherVisibleMarks.push(m);
          }
        }
      }

      const avoidOtherLayers = (candidateY: number): number => {
        let y = candidateY;
        let tries = 0;
        while (
          tries < 3 &&
          otherVisibleMarks.some((m) => Math.abs(m.y - y) < stackStep * 0.78)
        ) {
          y = placement === "below_staff" ? y + stackStep : y - stackStep;
          tries++;
        }
        return Number(Math.max(0.01, Math.min(0.99, y)).toFixed(4));
      };

      mutateActivePage((b) => {
        const nextMarks = b.marks.slice();

        if (isBowing) {
          const existingBowIdx = nextMarks.findIndex(
            (m) => (m.type === "down_bow" || m.type === "up_bow") && isSameNoteSlot(m)
          );
          const existingFinger = nextMarks.find(
            (m) => (m.type === "fingering" || m.type === "thumb") && isSameNoteSlot(m)
          );

          let targetY = newMark.y;
          if (existingFinger) {
            targetY = Number(
              Math.max(0.01, Math.min(targetY, existingFinger.y - stackStep)).toFixed(4)
            );
          }
          targetY = avoidOtherLayers(targetY);

          const finalMark = { ...newMark, y: targetY };
          if (existingBowIdx >= 0) {
            nextMarks[existingBowIdx] = { ...finalMark, id: nextMarks[existingBowIdx].id };
          } else {
            nextMarks.push(finalMark);
          }
          return { ...b, marks: nextMarks };
        }

        if (isFingering) {
          const existingFingerIdx = nextMarks.findIndex(
            (m) => (m.type === "fingering" || m.type === "thumb") && isSameNoteSlot(m)
          );
          const existingBowIdx =
            placement === "above_finger"
              ? nextMarks.findIndex(
                  (m) => (m.type === "down_bow" || m.type === "up_bow") && isSameNoteSlot(m)
                )
              : -1;

          if (existingFingerIdx >= 0) {
            nextMarks[existingFingerIdx] = {
              ...newMark,
              id: nextMarks[existingFingerIdx].id,
              y: nextMarks[existingFingerIdx].y,
            };
          } else {
            const safeMark = { ...newMark, y: avoidOtherLayers(newMark.y) };
            nextMarks.push(safeMark);
            if (existingBowIdx >= 0) {
              const bow = nextMarks[existingBowIdx];
              if (bow.y > safeMark.y - stackStep * 0.85) {
                nextMarks[existingBowIdx] = {
                  ...bow,
                  y: Number(Math.max(0.01, safeMark.y - stackStep).toFixed(4)),
                };
              }
            }
          }
          return { ...b, marks: nextMarks };
        }

        nextMarks.push(newMark);
        return { ...b, marks: nextMarks };
      }, opts);
    },
    [
      markScale,
      SVG_H,
      mutateActivePage,
      layers,
      visibleLayerIds,
      activeEditLayerId,
      layerPagesById,
      canonicalPage,
    ]
  );

  // ---- Algorithmic Cello Fingering Suggestions (Per-Staff / Passage / Whole-Page Viterbi DP) ----
  const activeGhostSuggestions = useMemo(() => {
    const pageSet = suggestedNoteIdsByPage[currentPage];
    if (
      !noteRecognitionActive ||
      !currentNotation ||
      (!showWholePageSuggestions && (!pageSet || pageSet.size === 0))
    ) {
      return [] as Array<{
        suggestion: CelloFingeringSuggestion;
        note: DetectedPdfNote;
        pitchName: string;
        x: number;
        y: number;
      }>;
    }

    const chosenNotes = showWholePageSuggestions
      ? currentNotation.notes
      : currentNotation.notes.filter((n) => pageSet?.has(n.id));

    // Group by staff so paired orchestral staves (e.g. Cello + Double Bass) solve cleanly without false cross-staff jumps
    const byStaff = new Map<number, DetectedPdfNote[]>();
    for (const n of chosenNotes) {
      const list = byStaff.get(n.staffIndex) ?? [];
      list.push(n);
      byStaff.set(n.staffIndex, list);
    }

    const results: Array<{
      suggestion: CelloFingeringSuggestion;
      note: DetectedPdfNote;
      pitchName: string;
      x: number;
      y: number;
    }> = [];

    const staffIndices = Array.from(byStaff.keys()).sort((a, b) => a - b);
    for (const si of staffIndices) {
      const staffNotes = byStaff.get(si) ?? [];
      const { extractedNotes, pinnedByNoteId, noteById } = buildCelloSolverInputFromPdfNotes(
        staffNotes,
        pitchesByNoteId,
        allVisiblePageMarks,
        SVG_W,
        SVG_H
      );
      if (extractedNotes.length === 0) continue;
      const solved = solveCelloFingerings(extractedNotes, pinnedByNoteId, celloWeights);
      for (const sug of solved) {
        if (sug.isPinned) continue; // Already inked by the user!
        const note = noteById[sug.noteId];
        if (!note) continue;
        const pos = computeSnappedPlacement(note.x, note.y, note, "above_finger");
        const pitchName = pitchesByNoteId[note.id]?.pitchName ?? sug.noteId;
        results.push({ suggestion: sug, note, pitchName, x: pos.x, y: pos.y });
      }
    }

    return results;
  }, [
    noteRecognitionActive,
    currentNotation,
    currentPage,
    showWholePageSuggestions,
    suggestedNoteIdsByPage,
    pitchesByNoteId,
    allVisiblePageMarks,
    SVG_W,
    SVG_H,
    celloWeights,
    computeSnappedPlacement,
  ]);

  const handleAcceptSingleSuggestion = useCallback(
    (sug: CelloFingeringSuggestion, note: DetectedPdfNote) => {
      const pos = computeSnappedPlacement(note.x, note.y, note, "above_finger");
      const isThumb = sug.finger === "ϙ";
      upsertNoteMark(
        {
          id: uid("sug"),
          type: isThumb ? "thumb" : "fingering",
          x: pos.x,
          y: pos.y,
          text: sug.finger,
          color: newMarkColor("fingering", markStyle, inkColor),
          scale: 1,
        },
        note,
        "above_finger"
      );
      const rippleId = Date.now();
      setDropRipple({
        id: rippleId,
        leftPct: pos.x * 100,
        topPct: pos.y * 100,
        color: "#10b981",
      });
      window.setTimeout(() => {
        setDropRipple((prev) => (prev?.id === rippleId ? null : prev));
      }, 360);
      setHoveredGhostId(null);
    },
    [
      markStyle,
      inkColor,computeSnappedPlacement, upsertNoteMark]
  );

  const handleAcceptAllSuggestions = useCallback(() => {
    if (activeGhostSuggestions.length === 0) return;
    pushHistorySnapshot();
    const count = activeGhostSuggestions.length;
    for (const item of activeGhostSuggestions) {
      const isThumb = item.suggestion.finger === "ϙ";
      upsertNoteMark(
        {
          id: uid("sug"),
          type: isThumb ? "thumb" : "fingering",
          x: item.x,
          y: item.y,
          text: item.suggestion.finger,
          color: newMarkColor("fingering", markStyle, inkColor),
          scale: 1,
        },
        item.note,
        "above_finger",
        { recordHistory: false }
      );
    }
    handleClearSuggestions();
    setStatusToast(`Accepted ${count} cello fingering suggestion${count === 1 ? "" : "s"} on p.${canonicalPage}.`);
  }, [
    markStyle,
    inkColor,
    activeGhostSuggestions,
    pushHistorySnapshot,
    upsertNoteMark,
    handleClearSuggestions,
    canonicalPage,
  ]);

  const handleLearnFromPage = useCallback(() => {
    if (!currentNotation || currentNotation.notes.length === 0) {
      setStatusToast("No detected notes on this page to learn from yet.");
      return;
    }
    const { extractedNotes, pinnedByNoteId } = buildCelloSolverInputFromPdfNotes(
      currentNotation.notes,
      pitchesByNoteId,
      allVisiblePageMarks,
      SVG_W,
      SVG_H
    );

    const syntheticAnns: ScoreAnnotation[] = [];
    for (const en of extractedNotes) {
      const pin = pinnedByNoteId[en.noteId];
      if (!pin?.finger) continue;
      syntheticAnns.push({
        id: `pdf-learn-${en.noteId}`,
        type: "fingering",
        text: pin.finger,
        x: en.svgX,
        y: en.svgY,
        anchor: {
          measureIndex: en.measureIndex,
          noteIndex: en.noteIndex,
          relX: 0,
          staffSpacesY: 0,
        },
      });
    }

    if (syntheticAnns.length === 0) {
      setStatusToast("Add a few manual fingerings with Quick Gesture first, then click Learn to adapt your cello profile.");
      return;
    }

    const learned = learnCelloProfileFromAnnotations(
      extractedNotes,
      syntheticAnns,
      learnedWeights,
      learnedSamplesCount
    );
    if (learned.learnedNotesDelta === 0) {
      setStatusToast("No matching note-bound fingerings found to learn from.");
      return;
    }

    setLearnedWeights(learned.weights);
    setLearnedSamplesCount(learned.samplesCount);
    setCelloWeights(learned.weights);
    setCelloPreset("learned");
    persistLearnedCelloProfile(learned.weights, learned.samplesCount);

    const summaryText =
      learned.summary.length > 0 ? ` (${learned.summary.join(", ")})` : "";
    setStatusToast(
      `Adapted your cello profile from ${learned.learnedNotesDelta} fingering${learned.learnedNotesDelta === 1 ? "" : "s"}${summaryText}.`
    );
  }, [
    currentNotation,
    pitchesByNoteId,
    allVisiblePageMarks,
    SVG_W,
    SVG_H,
    learnedWeights,
    learnedSamplesCount,
    persistLearnedCelloProfile,
  ]);

  // ---- Pointer Handlers ----
  function handleOverlayPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    const [nx, ny] = getNormalizedCoords(e);
    if (editingStaffChip !== null) setEditingStaffChip(null);

    if (tool === "suggest_range") {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setSuggestDragBox({ x: nx, y: ny, x2: nx, y2: ny });
      return;
    }

    if (tool === "select") {
      if (e.target === svgRef.current) {
        if (!e.shiftKey) setSelectedMarkIds(new Set());
        e.currentTarget.setPointerCapture(e.pointerId);
        setMarqueeBox({ x: nx, y: ny, x2: nx, y2: ny });
      }
      return;
    }

    if (tool === "eraser") {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      pushHistorySnapshot();
      setErasingActive(true);
      // Erase any mark or stroke on the active editable layer under the pointer
      const hitRadX = 0.018;
      const hitRadY = 0.018;
      const bucket = getActiveBucket(activeEditLayerId, canonicalPage);
      const hitMark = bucket.marks.some(
        (m) =>
          isCurrent(m) &&
          ((Math.abs(m.x - nx) <= hitRadX && Math.abs(m.y - ny) <= hitRadY) ||
            (typeof m.x2 === "number" &&
              typeof m.y2 === "number" &&
              nx >= Math.min(m.x, m.x2) - 0.01 &&
              nx <= Math.max(m.x, m.x2) + 0.01 &&
              ny >= Math.min(m.y, m.y2) - 0.015 &&
              ny <= Math.max(m.y, m.y2) + 0.015))
      );
      const hitStroke = bucket.strokes.some((s) =>
        s.points.some(([px, py]) => Math.abs(px - nx) <= hitRadX && Math.abs(py - ny) <= hitRadY)
      );
      if (hitMark || hitStroke) {
        mutateActivePage(
          (b) => ({
            ...b,
            marks: b.marks.filter(
              (m) =>
                !isCurrent(m) ||
                !(
                  (Math.abs(m.x - nx) <= hitRadX && Math.abs(m.y - ny) <= hitRadY) ||
                  (typeof m.x2 === "number" &&
                    typeof m.y2 === "number" &&
                    nx >= Math.min(m.x, m.x2) - 0.01 &&
                    nx <= Math.max(m.x, m.x2) + 0.01 &&
                    ny >= Math.min(m.y, m.y2) - 0.015 &&
                    ny <= Math.max(m.y, m.y2) + 0.015)
                )
            ),
            strokes: b.strokes.filter(
              (s) =>
                !s.points.some(
                  ([px, py]) => Math.abs(px - nx) <= hitRadX && Math.abs(py - ny) <= hitRadY
                )
            ),
          }),
          { recordHistory: false }
        );
      } else {
        // Check if the user clicked a mark on a different (read-only) visible layer and explain clearly!
        for (const layer of layers) {
          if (!visibleLayerIds.has(layer.id) || layer.id === activeEditLayerId) continue;
          const otherBucket = layerPagesById[layer.id]?.[canonicalPage];
          if (!otherBucket) continue;
          const hitOther = otherBucket.marks.some(
            (m) => isCurrent(m) && Math.abs(m.x - nx) <= hitRadX && Math.abs(m.y - ny) <= hitRadY
          );
          if (hitOther) {
            setStatusToast(
              `That mark belongs to another layer ("${layer.title}"). Switch "Drawing on" to it, hide it in the Layers sidebar (eye icon), or Fork it to edit.`
            );
            break;
          }
        }
      }
      return;
    }

    e.preventDefault();
    const snapped = snapToNote
      ? findNearestPdfNote(currentNotation, nx, ny, pageAspect)
      : null;

    if (tool === "gesture") {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (noteRecognitionActive && audioPitchPreview && snapped) {
        const pitch = pitchesByNoteId[snapped.id];
        if (pitch) playSubtlePitchPreview(pitch.midi, true);
      }
      setGestureDrag({
        startClientX: e.clientX,
        startClientY: e.clientY,
        curClientX: e.clientX,
        curClientY: e.clientY,
        nx: snapped ? snapped.x : nx,
        ny: snapped ? snapped.y : ny,
        snappedNote: snapped,
      });
      return;
    }

    if (tool === "sweep_bow") {
      e.currentTarget.setPointerCapture(e.pointerId);
      pushHistorySnapshot();
      const visited = new Set<string>();
      let flippedCount = 0;
      let nextBow: "down_bow" | "up_bow" =
        sweepMode === "paint_up" ? "up_bow" : "down_bow";

      if (sweepMode === "flip") {
        // Flip any existing bowing on the active editable layer near the sweep point
        const bucket = getActiveBucket(activeEditLayerId, canonicalPage);
        const hitIds: string[] = [];
        for (const m of bucket.marks) {
          if (m.type !== "down_bow" && m.type !== "up_bow") continue;
          if (Math.abs(m.x - nx) <= 0.022 && Math.abs(m.y - ny) <= 0.045) {
            hitIds.push(m.id);
            visited.add(m.id);
          }
        }
        if (hitIds.length > 0) {
          flippedCount = hitIds.length;
          const hitSet = new Set(hitIds);
          mutateActivePage(
            (b) => ({
              ...b,
              marks: b.marks.map((m) => {
                if (!hitSet.has(m.id)) return m;
                return m.type === "down_bow"
                  ? { ...m, type: "up_bow", color: m.color === "#b91c1c" ? "#1d4ed8" : m.color }
                  : { ...m, type: "down_bow", color: m.color === "#1d4ed8" ? "#b91c1c" : m.color };
              }),
            }),
            { recordHistory: false }
          );
        }
      } else if (snapped) {
        visited.add(snapped.id);
        const pos = computeSnappedPlacement(nx, ny, snapped, "above_bow");
        upsertNoteMark(
          {
            id: uid("sw"),
            type: nextBow,
            x: pos.x,
            y: pos.y,
            color: newMarkColor(nextBow, markStyle, inkColor),
            scale: 1,
          },
          snapped,
          "above_bow",
          { recordHistory: false }
        );
        nextBow = nextBow === "down_bow" ? "up_bow" : "down_bow";
      }

      setSweepState({
        mode: sweepMode,
        nextBow,
        visitedIds: visited,
        flippedCount,
        trail: [[nx, ny]],
        cursor: [nx, ny],
      });
      return;
    }

    if (tool === "stamp") {
      // Cautionary accidentals snap cleanly just to the LEFT of the notehead!
      if (activeStamp.type === "accidental" && snapped) {
        const sp = Math.max(0.006, snapped.staffSpace);
        const accX = Number(
          Math.max(0.01, snapped.x - (sp * 1.45) / Math.max(0.4, pageAspect)).toFixed(4)
        );
        const mark: OverlayMark = {
          id: uid("acc"),
          type: "accidental",
          x: accX,
          y: snapped.y,
          text: activeStamp.symbol,
          color: newMarkColor(activeStamp.type, markStyle, inkColor),
          scale: 1,
        };
        mutateActivePage((b) => ({ ...b, marks: [...b.marks, mark] }));
        return;
      }

      const placement = activeStamp.placement ?? "exact";
      const pos = computeSnappedPlacement(nx, ny, snapped, placement);
      const mark: OverlayMark = {
        id: uid("st"),
        type: activeStamp.type,
        x: pos.x,
        y: pos.y,
        text: activeStamp.symbol,
        color: newMarkColor(activeStamp.type, markStyle, inkColor),
        scale: 1,
      };
      mutateActivePage((b) => ({ ...b, marks: [...b.marks, mark] }));
      return;
    }

    if (tool === "slur") {
      e.currentTarget.setPointerCapture(e.pointerId);
      const sx = snapped ? snapped.x : nx;
      const offset = snapped ? Math.max(0.008, snapped.staffSpace * 1.05) : undefined;
      const sy = snapped && offset ? Math.max(0.01, snapped.y - offset) : ny;
      setDraftSlur({
        x: sx,
        y: sy,
        x2: sx,
        y2: sy,
        anchorY: snapped?.y,
        anchorY2: snapped?.y,
        anchorOffset: offset,
      });
      return;
    }

    if (
      tool === "whiteout" ||
      tool === "crescendo" ||
      tool === "decrescendo" ||
      tool === "string_span" ||
      tool === "shift" ||
      tool === "cut_box"
    ) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const sx = tool === "shift" && snapped ? snapped.x : nx;
      const sy = tool === "shift" && snapped ? snapped.y : ny;
      setDraftSpanner({
        type: tool,
        x: sx,
        y: sy,
        x2: sx,
        y2: sy,
        text: tool === "string_span" ? stringSpanLabel : undefined,
      });
      return;
    }

    if (tool === "pen" || tool === "highlighter") {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftStroke({
        id: uid("s"),
        tool: tool === "highlighter" ? "highlighter" : "pen",
        color: tool === "highlighter" ? "#f59e0b" : inkColor,
        width: tool === "highlighter" ? 0.018 : 0.0028,
        opacity: tool === "highlighter" ? 0.35 : 0.92,
        points: [[nx, ny]],
      });
    }
  }

  function handleOverlayPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const [nx, ny] = getNormalizedCoords(e);

    // 0. Drag-to-erase on active editable layer
    if (erasingActive) {
      const hitRadX = 0.018;
      const hitRadY = 0.018;
      mutateActivePage(
        (b) => {
          const nextMarks = b.marks.filter(
            (m) =>
              !isCurrent(m) ||
              !(
                (Math.abs(m.x - nx) <= hitRadX && Math.abs(m.y - ny) <= hitRadY) ||
                (typeof m.x2 === "number" &&
                  typeof m.y2 === "number" &&
                  nx >= Math.min(m.x, m.x2) - 0.01 &&
                  nx <= Math.max(m.x, m.x2) + 0.01 &&
                  ny >= Math.min(m.y, m.y2) - 0.015 &&
                  ny <= Math.max(m.y, m.y2) + 0.015)
              )
          );
          const nextStrokes = b.strokes.filter(
            (s) =>
              !s.points.some(
                ([px, py]) => Math.abs(px - nx) <= hitRadX && Math.abs(py - ny) <= hitRadY
              )
          );
          if (nextMarks.length === b.marks.length && nextStrokes.length === b.strokes.length) {
            return b;
          }
          return { ...b, marks: nextMarks, strokes: nextStrokes };
        },
        { recordHistory: false }
      );
      return;
    }

    // 1. Slur apex reshape + top/bottom notehead anchor flip
    if (draggingSlurId) {
      mutateActivePage(
        (b) => ({
          ...b,
          marks: b.marks.map((m) => {
            if (m.id !== draggingSlurId || typeof m.x2 !== "number" || typeof m.y2 !== "number") {
              return m;
            }
            let aY = m.anchorY;
            let aY2 = m.anchorY2;
            let aOff = m.anchorOffset;
            if (aY === undefined || aY2 === undefined || aOff === undefined) {
              const n1 = findNearestPdfNote(currentNotation, m.x, m.y, pageAspect, 0.03);
              const n2 = findNearestPdfNote(currentNotation, m.x2, m.y2, pageAspect, 0.03);
              if (n1 || n2) {
                const sp = n1?.staffSpace ?? n2?.staffSpace ?? 0.01;
                aOff = Math.max(0.008, sp * 1.05);
                aY = n1 ? n1.y : m.y + ((m.curveHeight ?? -0.02) < 0 ? aOff : -aOff);
                aY2 = n2 ? n2.y : m.y2 + ((m.curveHeight ?? -0.02) < 0 ? aOff : -aOff);
              }
            }

            const refMidY =
              aY !== undefined && aY2 !== undefined ? (aY + aY2) / 2 : (m.y + m.y2) / 2;
            const invertDown = ny > refMidY;

            const nextY =
              aY !== undefined && aOff !== undefined
                ? Number(Math.max(0.01, Math.min(0.99, invertDown ? aY + aOff : aY - aOff)).toFixed(4))
                : m.y;
            const nextY2 =
              aY2 !== undefined && aOff !== undefined
                ? Number(Math.max(0.01, Math.min(0.99, invertDown ? aY2 + aOff : aY2 - aOff)).toFixed(4))
                : m.y2;

            const spanX = m.x2 - m.x;
            const midX = (m.x + m.x2) / 2;
            const midY = (nextY + nextY2) / 2;
            let curveHeight = Math.max(-0.12, Math.min(0.12, (ny - midY) * 2));
            if (invertDown && curveHeight < 0.01) curveHeight = 0.01;
            if (!invertDown && curveHeight > -0.01) curveHeight = -0.01;

            const curveShift =
              Math.abs(spanX) > 0.01
                ? Math.max(-0.45, Math.min(0.45, ((nx - midX) * 2) / spanX))
                : 0;
            return {
              ...m,
              y: nextY,
              y2: nextY2,
              anchorY: aY,
              anchorY2: aY2,
              anchorOffset: aOff,
              curveHeight: Number(curveHeight.toFixed(4)),
              curveShift: Number(curveShift.toFixed(3)),
            };
          }),
        }),
        { recordHistory: false }
      );
      return;
    }

    // 2. Group drag for selected mark(s)
    if (groupDrag) {
      const dx = nx - groupDrag.startX;
      const dy = ny - groupDrag.startY;
      mutateActivePage(
        (b) => ({
          ...b,
          marks: b.marks.map((m) => {
            const orig = groupDrag.origins[m.id];
            if (!orig) return m;
            return {
              ...m,
              x: Number(Math.max(0.01, Math.min(0.99, orig.x + dx)).toFixed(4)),
              y: Number(Math.max(0.01, Math.min(0.99, orig.y + dy)).toFixed(4)),
              x2:
                typeof orig.x2 === "number"
                  ? Number(Math.max(0.01, Math.min(0.99, orig.x2 + dx)).toFixed(4))
                  : m.x2,
              y2:
                typeof orig.y2 === "number"
                  ? Number(Math.max(0.01, Math.min(0.99, orig.y2 + dy)).toFixed(4))
                  : m.y2,
              anchorY:
                typeof orig.anchorY === "number"
                  ? Number((orig.anchorY + dy).toFixed(4))
                  : m.anchorY,
              anchorY2:
                typeof orig.anchorY2 === "number"
                  ? Number((orig.anchorY2 + dy).toFixed(4))
                  : m.anchorY2,
            };
          }),
        }),
        { recordHistory: false }
      );
      return;
    }

    // 3. Marquee box selection drag
    if (marqueeBox) {
      setMarqueeBox((prev) => (prev ? { ...prev, x2: nx, y2: ny } : null));
      return;
    }

    // 3b. Passage drag-select box for Algorithmic Cello Fingering Suggestions
    if (suggestDragBox) {
      setSuggestDragBox((prev) => (prev ? { ...prev, x2: nx, y2: ny } : null));
      return;
    }

    // 4. Quick Gesture drag
    if (gestureDrag) {
      setGestureDrag((prev) =>
        prev ? { ...prev, curClientX: e.clientX, curClientY: e.clientY } : null
      );
      return;
    }

    // 5. Sweep Bowings: Flip existing bowings (⊓↔∨) OR Paint alternating bowings across noteheads
    if (sweepState) {
      if (sweepState.mode === "flip") {
        const bucket = getActiveBucket(activeEditLayerId, canonicalPage);
        const newHits: string[] = [];
        for (const m of bucket.marks) {
          if (m.type !== "down_bow" && m.type !== "up_bow") continue;
          if (sweepState.visitedIds.has(m.id)) continue;
          // Generous vertical corridor so sweeping either along the bowings OR along the staff flips cleanly!
          if (Math.abs(m.x - nx) <= 0.022 && Math.abs(m.y - ny) <= 0.055) {
            newHits.push(m.id);
          }
        }
        if (newHits.length > 0) {
          const nextVisited = new Set(sweepState.visitedIds);
          for (const id of newHits) nextVisited.add(id);
          const hitSet = new Set(newHits);
          mutateActivePage(
            (b) => ({
              ...b,
              marks: b.marks.map((m) => {
                if (!hitSet.has(m.id)) return m;
                return m.type === "down_bow"
                  ? { ...m, type: "up_bow", color: m.color === "#b91c1c" ? "#1d4ed8" : m.color }
                  : { ...m, type: "down_bow", color: m.color === "#1d4ed8" ? "#b91c1c" : m.color };
              }),
            }),
            { recordHistory: false }
          );
          setSweepState({
            ...sweepState,
            visitedIds: nextVisited,
            flippedCount: sweepState.flippedCount + newHits.length,
            trail: [...sweepState.trail.slice(-50), [nx, ny]],
            cursor: [nx, ny],
          });
        } else {
          const last = sweepState.trail[sweepState.trail.length - 1];
          setSweepState((prev) =>
            prev
              ? {
                  ...prev,
                  cursor: [nx, ny],
                  trail:
                    !last || Math.hypot(nx - last[0], ny - last[1]) > 0.006
                      ? [...prev.trail.slice(-50), [nx, ny]]
                      : prev.trail,
                }
              : null
          );
        }
        return;
      }

      // Paint mode: alternate ⊓ ∨ across detected noteheads
      const near = findNearestPdfNote(currentNotation, nx, ny, pageAspect);
      if (near && !sweepState.visitedIds.has(near.id)) {
        const nextVisited = new Set(sweepState.visitedIds);
        nextVisited.add(near.id);
        const bowToPlace = sweepState.nextBow;
        const pos = computeSnappedPlacement(nx, ny, near, "above_bow");
        upsertNoteMark(
          {
            id: uid("sw"),
            type: bowToPlace,
            x: pos.x,
            y: pos.y,
            color: newMarkColor(bowToPlace, markStyle, inkColor),
            scale: 1,
          },
          near,
          "above_bow",
          { recordHistory: false }
        );
        setSweepState({
          ...sweepState,
          nextBow: bowToPlace === "down_bow" ? "up_bow" : "down_bow",
          visitedIds: nextVisited,
          flippedCount: sweepState.flippedCount + 1,
          trail: [...sweepState.trail, [near.x, near.y]],
          cursor: [nx, ny],
        });
      } else {
        const last = sweepState.trail[sweepState.trail.length - 1];
        setSweepState((prev) =>
          prev
            ? {
                ...prev,
                cursor: [nx, ny],
                trail:
                  !last || Math.hypot(nx - last[0], ny - last[1]) > 0.008
                    ? [...prev.trail.slice(-40), [nx, ny]]
                    : prev.trail,
              }
            : null
        );
      }
      return;
    }

    // 6. Slur drag
    if (draftSlur) {
      const snappedEnd = snapToNote
        ? findNearestPdfNote(currentNotation, nx, ny, pageAspect)
        : null;
      setHoveredSnapNote(snappedEnd);
      const ex = snappedEnd ? snappedEnd.x : nx;
      const endOffset = snappedEnd
        ? Math.max(0.008, snappedEnd.staffSpace * 1.05)
        : draftSlur.anchorOffset;
      const ey =
        snappedEnd && endOffset ? Math.max(0.01, snappedEnd.y - endOffset) : ny;
      setDraftSlur((prev) =>
        prev
          ? {
              ...prev,
              x2: ex,
              y2: ey,
              anchorY2: snappedEnd?.y,
              anchorOffset: prev.anchorOffset ?? endOffset,
            }
          : null
      );
      return;
    }

    // 7. Spanner / Whiteout / Cut Box drag
    if (draftSpanner) {
      const snappedEnd =
        draftSpanner.type === "shift" && snapToNote
          ? findNearestPdfNote(currentNotation, nx, ny, pageAspect)
          : null;
      if (draftSpanner.type === "shift") setHoveredSnapNote(snappedEnd);
      setDraftSpanner((prev) =>
        prev
          ? {
              ...prev,
              x2: snappedEnd ? snappedEnd.x : nx,
              y2: snappedEnd ? snappedEnd.y : ny,
            }
          : null
      );
      return;
    }

    // 8. Freehand stroke
    if (draftStroke) {
      setDraftStroke((prev) => {
        if (!prev) return null;
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(nx - last[0], ny - last[1]) < 0.0025) return prev;
        return { ...prev, points: [...prev.points, [nx, ny]] };
      });
      return;
    }

    // 9. Hover magnetic reticle
    const snapFriendly =
      tool === "gesture" ||
      (tool === "sweep_bow" && sweepMode !== "flip") ||
      tool === "slur" ||
      tool === "shift" ||
      (tool === "stamp" && activeStamp.placement !== "exact") ||
      (tool === "stamp" && activeStamp.type === "accidental");

    if (snapToNote && snapFriendly) {
      const near = findNearestPdfNote(currentNotation, nx, ny, pageAspect);
      const validNear = near && !pitchesByNoteId[near.id]?.suppressed ? near : null;
      setHoveredSnapNote((prev) => (prev?.id === validNear?.id ? prev : validNear));
    } else if (hoveredSnapNote) {
      setHoveredSnapNote(null);
    }
  }

  function handleOverlayPointerUp() {
    if (erasingActive) {
      setErasingActive(false);
      return;
    }
    if (draggingSlurId) {
      setDraggingSlurId(null);
      return;
    }
    if (groupDrag) {
      setGroupDrag(null);
      return;
    }
    if (suggestDragBox) {
      const minX = Math.min(suggestDragBox.x, suggestDragBox.x2) - 0.01;
      const maxX = Math.max(suggestDragBox.x, suggestDragBox.x2) + 0.01;
      const minY = Math.min(suggestDragBox.y, suggestDragBox.y2) - 0.015;
      const maxY = Math.max(suggestDragBox.y, suggestDragBox.y2) + 0.015;
      if (currentNotation && (maxX - minX > 0.025 || maxY - minY > 0.025)) {
        const picked = currentNotation.notes
          .filter(
            (n) =>
              !pitchesByNoteId[n.id]?.suppressed &&
              n.x >= minX &&
              n.x <= maxX &&
              n.y >= minY &&
              n.y <= maxY
          )
          .map((n) => n.id);
        if (picked.length > 0) {
          setShowWholePageSuggestions(false);
          setSuggestedNoteIdsByPage((prev) => ({
            ...prev,
            [currentPage]: new Set(picked),
          }));
          setTool("gesture");
          setStatusToast(
            `Suggested cello fingerings for ${picked.length} note${picked.length === 1 ? "" : "s"} — click any emerald ghost to accept or drag Quick Gesture to pin your own.`
          );
        } else {
          setStatusToast("No detected noteheads inside that box — drag directly across the notes.");
        }
      }
      setSuggestDragBox(null);
      return;
    }
    if (marqueeBox) {
      const minX = Math.min(marqueeBox.x, marqueeBox.x2);
      const maxX = Math.max(marqueeBox.x, marqueeBox.x2);
      const minY = Math.min(marqueeBox.y, marqueeBox.y2);
      const maxY = Math.max(marqueeBox.y, marqueeBox.y2);
      if (maxX - minX > 0.008 || maxY - minY > 0.008) {
        const bucket = getActiveBucket(activeEditLayerId, canonicalPage);
        const hits = bucket.marks
          .filter((m) => {
            const mx = typeof m.x2 === "number" ? (m.x + m.x2) / 2 : m.x;
            const my = typeof m.y2 === "number" ? (m.y + m.y2) / 2 : m.y;
            return (
              isCurrent(m) &&
              ((m.x >= minX && m.x <= maxX && m.y >= minY && m.y <= maxY) ||
                (mx >= minX && mx <= maxX && my >= minY && my <= maxY))
            );
          })
          .map((m) => m.id);
        setSelectedMarkIds(new Set(hits));
      }
      setMarqueeBox(null);
      return;
    }
    if (sweepState) {
      if (sweepState.mode === "flip" && sweepState.flippedCount === 0) {
        setStatusToast(
          "No existing bowings on your active layer under that sweep — mark bowings first, or switch Sweep to Paint (⊓∨)."
        );
      }
      setSweepState(null);
      return;
    }
    if (gestureDrag) {
      const dx = gestureDrag.curClientX - gestureDrag.startClientX;
      const dy = gestureDrag.curClientY - gestureDrag.startClientY;
      const res = resolvePdfGesture(gestureProfile, dx, dy);
      if (res.active) {
        const pos = computeSnappedPlacement(
          gestureDrag.nx,
          gestureDrag.ny,
          gestureDrag.snappedNote,
          res.placement
        );
        const mark: OverlayMark = {
          id: uid("g"),
          type: res.markType,
          x: pos.x,
          y: pos.y,
          text:
            res.markType === "down_bow" || res.markType === "up_bow"
              ? undefined
              : res.symbol,
          color: newMarkColor(res.markType, markStyle, inkColor),
          scale: 1,
        };
        upsertNoteMark(mark, gestureDrag.snappedNote, res.placement);
        const rippleId = Date.now();
        setDropRipple({
          id: rippleId,
          leftPct: pos.x * 100,
          topPct: pos.y * 100,
          color: newMarkColor(res.markType, markStyle, inkColor),
        });
        window.setTimeout(() => {
          setDropRipple((prev) => (prev?.id === rippleId ? null : prev));
        }, 360);
      }
      setGestureDrag(null);
      return;
    }
    if (draftSlur) {
      const dist = Math.hypot(draftSlur.x2 - draftSlur.x, draftSlur.y2 - draftSlur.y);
      if (dist > 0.015) {
        const newId = uid("sl");
        const mark: OverlayMark = {
          id: newId,
          type: "slur",
          x: draftSlur.x,
          y: draftSlur.y,
          x2: draftSlur.x2,
          y2: draftSlur.y2,
          anchorY: draftSlur.anchorY,
          anchorY2: draftSlur.anchorY2,
          anchorOffset: draftSlur.anchorOffset,
          curveHeight: -Math.min(0.036, Math.max(0.014, dist * 0.24)),
          curveShift: 0,
          color: newMarkColor("slur", markStyle, inkColor),
        };
        mutateActivePage((b) => ({ ...b, marks: [...b.marks, mark] }));
        setSelectedMarkIds(new Set([newId]));
      }
      setDraftSlur(null);
      return;
    }
    if (draftSpanner) {
      const dist = Math.hypot(
        draftSpanner.x2 - draftSpanner.x,
        draftSpanner.y2 - draftSpanner.y
      );
      if (dist > 0.012) {
        let { x, y, x2, y2 } = draftSpanner;
        if (
          draftSpanner.type === "whiteout" ||
          draftSpanner.type === "cut_box" ||
          draftSpanner.type === "crescendo" ||
          draftSpanner.type === "decrescendo" ||
          draftSpanner.type === "string_span"
        ) {
          if (x2 < x) [x, x2] = [x2, x];
          if (
            (draftSpanner.type === "whiteout" || draftSpanner.type === "cut_box") &&
            y2 < y
          ) {
            [y, y2] = [y2, y];
          }
        }
        const mark: OverlayMark = {
          id: uid("sp"),
          type: draftSpanner.type,
          x,
          y,
          x2,
          y2,
          text: draftSpanner.text,
          color: newMarkColor(draftSpanner.type, markStyle, inkColor),
          scale: 1,
        };
        mutateActivePage((b) => ({ ...b, marks: [...b.marks, mark] }));
      }
      setDraftSpanner(null);
      return;
    }
    if (draftStroke) {
      if (draftStroke.points.length >= 2) {
        const finalized = draftStroke;
        mutateActivePage((b) => ({ ...b, strokes: [...b.strokes, finalized] }));
      }
      setDraftStroke(null);
    }
  }

  function eraseItem(layerKey: number | "scratch", kind: "mark" | "stroke", itemId: string) {
    if (tool !== "eraser") return;
    if (layerKey !== activeEditLayerId) {
      setStatusToast("You can only erase marks on your active editable layer (or Fork a public layer first).");
      return;
    }
    mutateActivePage((b) =>
      kind === "mark"
        ? { ...b, marks: b.marks.filter((m) => m.id !== itemId) }
        : { ...b, strokes: b.strokes.filter((s) => s.id !== itemId) }
    );
  }

  async function handleSaveActivePage() {
    if (activeEditLayerId === "scratch" || !accessToken) {
      setStatusToast("Create or fork a layer first to persist markings to Opus Archive.");
      return;
    }
    const lid = activeEditLayerId;
    const toSave = unsavedPages.filter((p) => layerPagesById[lid]?.[p]);
    if (toSave.length === 0) return;

    setSavingPage(true);
    setStatusToast(null);
    try {
      const res = await fetch(`/api/v1/scores/layers/${lid}/pages`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          pages: toSave.map((p) => ({
            page_number: p,
            marks: layerPagesById[lid][p].marks,
            strokes: layerPagesById[lid][p].strokes,
          })),
        }),
      });
      const data = (await res.json()) as { error?: string; pages?: ScoreLayerPage[] };
      if (!res.ok) {
        setStatusToast(data.error || "Could not save page markings.");
      } else {
        setDirtyPages((prev) => {
          const next = new Set(prev);
          toSave.forEach((p) => next.delete(`${lid}:${p}`));
          return next;
        });
        const saved = data.pages ?? [];
        if (saved.length > 0) {
          setLayerPagesById((prev) => ({
            ...prev,
            [lid]: {
              ...(prev[lid] ?? {}),
              ...Object.fromEntries(
                saved.map((row) => [
                  row.page_number,
                  {
                    marks: parseMarks(row.marks),
                    strokes: parseStrokes(row.strokes),
                    page_revision: row.page_revision,
                  },
                ])
              ),
            },
          }));
        }
        setStatusToast(
          toSave.length === 1 ? `Saved page ${toSave[0]} to Opus Archive.` : `Saved ${toSave.length} pages to Opus Archive.`
        );
        onLayersUpdated?.();
      }
    } finally {
      setSavingPage(false);
    }
  }

  async function handleForkIntoEditable(layer: PreviewLayerItem) {
    if (!accessToken) {
      window.location.href = "/studio";
      return;
    }
    setStatusToast("Forking layer into your editable workspace...");
    const res = await fetch(`/api/v1/scores/layers/${layer.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        action: "fork",
        title: `${layer.title} (My Edit)`,
        visibility: "private",
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { forked_layer_id?: number };
      if (data.forked_layer_id) {
        setActiveEditLayerId(data.forked_layer_id);
        setStatusToast("Forked! You can now add/erase marks and save directly to Opus Archive.");
        onLayersUpdated?.();
      }
    } else {
      setStatusToast("Could not fork layer.");
    }
  }

  /** Lists the open PDF in the archive, so layers can be tied to this exact edition. */
  async function registerOpenPdf(): Promise<ScoreFile> {
    if (!accessToken || !pdfFile || !fileSha256) throw new Error("sign in and open a PDF first");
    // Never file an unrecognised PDF under another part of the work
    const known = matchStatus?.matched ? matchStatus.scoreFile : null;
    const imslpId = pdfFile.name.match(/IMSLP\d{4,}/i)?.[0].toUpperCase();
    const res = await fetch("/api/v1/scores/files", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        work_id: workId,
        source: imslpId || known?.source === "imslp" ? "imslp" : "publisher_scan",
        imslp_file_id: known?.imslp_file_id ?? imslpId,
        imslp_filename: known?.imslp_filename ?? pdfFile.name,
        part_name: known?.part_name ?? openPartName ?? pdfFile.name.replace(/\.pdf$/i, ""),
        file_sha256: fileSha256,
        page_count: numPages,
        page_fingerprints: computedFingerprints,
      }),
    });
    const data = (await res.json()) as { file?: ScoreFile; error?: string };
    if (!res.ok || !data.file) throw new Error(data.error || "this edition couldn't be added to the archive");
    const file = data.file;
    setMatchStatus((prev) => ({ ...(prev ?? {}), matched: true, tier: "exact_sha256", confidence: 1.0, scoreFile: file }));
    return file;
  }

  async function handleSaveFingerprintToRegistry() {
    if (!accessToken || !pdfFile || !fileSha256) {
      setStatusToast("Sign in via My Studio to save PDF fingerprints to the registry.");
      return;
    }
    setSavingFingerprint(true);
    try {
      await registerOpenPdf();
      setStatusToast(`Saved SHA-256 + ${computedFingerprints.length} perceptual page hashes to Opus Archive.`);
      onLayersUpdated?.();
    } catch (err) {
      setStatusToast(`Could not save fingerprints: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setSavingFingerprint(false);
    }
  }

  function toggleLayerVisibility(id: number, shiftKey = false) {
    const target = layers.find((l) => l.id === id);
    setVisibleLayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        return next;
      }
      // Smart 1-per-category switching: avoid overlapping two competing editions of the same type
      // (hold Shift while clicking if you intentionally want to compare two side-by-side!)
      if (!shiftKey && target) {
        for (const other of layers) {
          if (
            other.id !== id &&
            other.layer_type === target.layer_type &&
            other.score_file_id === target.score_file_id
          ) {
            next.delete(other.id);
          }
        }
      }
      next.add(id);
      return next;
    });
  }

  // ---- Vector Mark Renderer (Canonical Zoom-Invariant SVG_W = 1000 Space) ----
  function renderMarkSvg(
    mark: OverlayMark,
    fallbackColor: string,
    layerKey: number | "scratch",
    /** A colour that beats the mark's own and the reader's style; marks that are only shown can't be edited */
    view?: { ink?: string | null; fixed?: boolean; place?: PlacePoint; height?: number }
  ) {
    const place = view?.place ?? mapPoint;
    const [mx, my] = place(mark.x, mark.y);
    const W = SVG_W;
    const H = view?.height ?? SVG_H;
    const px = mx * W;
    const py = my * H;
    const s = (mark.scale ?? 1) * markScale;
    const color =
      view?.ink && mark.type !== "whiteout" && mark.type !== "comment"
        ? view.ink
        : // A sign made from handwriting keeps the pencil's colour, so it stands out from the print
          mark.written
          ? mark.color || fallbackColor
          : displayMarkColor(mark.type, mark.color || fallbackColor, markStyle);
    const isEditableLayer = layerKey === activeEditLayerId && !view?.fixed;
    const isErasable = tool === "eraser" && isEditableLayer;
    const isSelectable = (tool === "select" || tool === "slur") && isEditableLayer;
    const isSelected = selectedMarkIds.has(mark.id) && isEditableLayer;

    const handleMarkClick = (ev: React.MouseEvent) => {
      if (isErasable) {
        ev.stopPropagation();
        eraseItem(layerKey, "mark", mark.id);
        return;
      }
      if (isSelectable) {
        ev.stopPropagation();
        if (ev.shiftKey) {
          setSelectedMarkIds((prev) => {
            const next = new Set(prev);
            if (next.has(mark.id)) next.delete(mark.id);
            else next.add(mark.id);
            return next;
          });
        } else {
          setSelectedMarkIds(new Set([mark.id]));
        }
      }
    };

    const handleMarkPointerDown = (ev: React.PointerEvent) => {
      if (tool !== "select" || !isEditableLayer) return;
      ev.stopPropagation();
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const sx = (ev.clientX - rect.left) / Math.max(1, rect.width);
      const sy = (ev.clientY - rect.top) / Math.max(1, rect.height);

      const activeIds = selectedMarkIds.has(mark.id)
        ? Array.from(selectedMarkIds)
        : [mark.id];
      if (!selectedMarkIds.has(mark.id)) {
        setSelectedMarkIds(new Set([mark.id]));
      }

      const bucket = getActiveBucket(activeEditLayerId, canonicalPage);
      const origins: Record<
        string,
        { x: number; y: number; x2?: number; y2?: number; anchorY?: number; anchorY2?: number }
      > = {};
      for (const id of activeIds) {
        const found = bucket.marks.find((item) => item.id === id);
        if (found) {
          origins[id] = {
            x: found.x,
            y: found.y,
            x2: found.x2,
            y2: found.y2,
            anchorY: found.anchorY,
            anchorY2: found.anchorY2,
          };
        }
      }
      pushHistorySnapshot();
      setGroupDrag({ startX: sx, startY: sy, origins });
    };

    const markKey = `${layerKey}-${mark.id}`;
    const commonProps = {
      onClick: isErasable || isSelectable ? handleMarkClick : undefined,
      onPointerDown:
        tool === "select" && isEditableLayer && mark.type !== "slur"
          ? handleMarkPointerDown
          : undefined,
      style: {
        cursor: isErasable
          ? "pointer"
          : tool === "select" && isEditableLayer
            ? "grab"
            : undefined,
      },
    };

    // 1. Whiteout Masking Tape (paper-white rectangle rendered beneath all other marks!)
    if (mark.type === "whiteout" && typeof mark.x2 === "number" && typeof mark.y2 === "number") {
      const [mx2, my2] = place(mark.x2, mark.y2);
      const x0 = Math.min(px, mx2 * W);
      const y0 = Math.min(py, my2 * H);
      const rw = Math.max(4, Math.abs(mx2 * W - px));
      const rh = Math.max(4, Math.abs(my2 * H - py));
      const showOutline =
        isSelected || tool === "whiteout" || tool === "eraser" || tool === "select";
      if (mark.mask) {
        const bw = Math.abs(mx2 * W - px);
        const bh = Math.abs(my2 * H - py);
        const outline = isSelected || (isErasable && !cleanup.active);
        return (
          <g key={markKey} {...commonProps}>
            <path
              d={placeMaskPath(mark.mask, x0, y0, bw, bh)}
              fill={mark.color ?? "#ffffff"}
              stroke={isSelected ? "#d4af6a" : outline ? "#a8a29e" : "none"}
              strokeWidth={isSelected ? 1.6 : 0.8}
            />
            {mark.lines && (
              <path
                d={placeMaskPath(mark.lines, x0, y0, bw, bh)}
                fill="none"
                stroke={mark.lineColor ?? "#000000"}
                strokeWidth={(mark.lineWidth ?? 0.001) * W}
              />
            )}
          </g>
        );
      }
      return (
        <rect
          key={markKey} {...commonProps}
          x={x0}
          y={y0}
          width={rw}
          height={rh}
          rx={2}
          fill="#ffffff"
          fillOpacity={0.98}
          stroke={isSelected ? "#d4af6a" : showOutline ? "#a8a29e" : "none"}
          strokeWidth={isSelected ? 2 : 1}
          strokeDasharray={showOutline ? "4 3" : undefined}
        />
      );
    }

    // Handwriting lifted from a photo of the paper part
    if (mark.type === "pencil") {
      if (!mark.mask || typeof mark.x2 !== "number" || typeof mark.y2 !== "number") return null;
      const [mx2, my2] = place(mark.x2, mark.y2);
      const d = placeMaskPath(mark.mask, px, py, mx2 * W - px, my2 * H - py);
      return (
        <g key={markKey} {...commonProps}>
          {(isErasable || isSelectable) && <path d={d} fill="transparent" stroke="transparent" strokeWidth={9} />}
          <path d={d} fill={color} stroke={isSelected ? "#d4af6a" : "none"} strokeWidth={1.6} />
        </g>
      );
    }

    // 2. Orchestral Cut Box (shaded translucent rectangle + diagonal X + CUT tag)
    if (mark.type === "cut_box" && typeof mark.x2 === "number" && typeof mark.y2 === "number") {
      const [mx2, my2] = place(mark.x2, mark.y2);
      const x0 = Math.min(px, mx2 * W);
      const y0 = Math.min(py, my2 * H);
      const rw = Math.max(12, Math.abs(mx2 * W - px));
      const rh = Math.max(12, Math.abs(my2 * H - py));
      return (
        <g key={markKey} {...commonProps}>
          <rect
            x={x0}
            y={y0}
            width={rw}
            height={rh}
            rx={4}
            fill={color}
            fillOpacity={0.1}
            stroke={isSelected ? "#d4af6a" : color}
            strokeWidth={isSelected ? 2.4 : 1.6}
            strokeDasharray="6 3"
          />
          <line x1={x0} y1={y0} x2={x0 + rw} y2={y0 + rh} stroke={color} strokeWidth={1.4} strokeOpacity={0.65} />
          <line x1={x0 + rw} y1={y0} x2={x0} y2={y0 + rh} stroke={color} strokeWidth={1.4} strokeOpacity={0.65} />
          <rect x={x0 + 4} y={y0 - 9} width={34} height={15} rx={3} fill={color} />
          <text
            x={x0 + 21}
            y={y0 - 1.5}
            fill="#ffffff"
            fontSize={9}
            fontWeight={800}
            textAnchor="middle"
            dominantBaseline="central"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            CUT
          </text>
        </g>
      );
    }

    // 3. Dynamic Hairpins (< Crescendo / > Decrescendo)
    if (
      (mark.type === "crescendo" || mark.type === "decrescendo") &&
      typeof mark.x2 === "number" &&
      typeof mark.y2 === "number"
    ) {
      const [mx2, my2] = place(mark.x2, mark.y2);
      const x1 = Math.min(px, mx2 * W);
      const x2 = Math.max(px, mx2 * W);
      const cy = (py + my2 * H) / 2;
      const openH = 7.5 * s;
      const d =
        mark.type === "crescendo"
          ? `M ${x2} ${cy - openH} L ${x1} ${cy} L ${x2} ${cy + openH}`
          : `M ${x1} ${cy - openH} L ${x2} ${cy} L ${x1} ${cy + openH}`;
      return (
        <g key={markKey} {...commonProps}>
          <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
          <path
            d={d}
            fill="none"
            stroke={isSelected ? "#d4af6a" : color}
            strokeWidth={(isSelected ? 2.6 : 1.9) * s}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    // 4. Dashed String / Position Continuation Line (e.g. "sul D - - - - ┐")
    if (mark.type === "string_span" && typeof mark.x2 === "number" && typeof mark.y2 === "number") {
      const [mx2] = place(mark.x2, mark.y2);
      const x1 = Math.min(px, mx2 * W);
      const x2 = Math.max(px, mx2 * W);
      const label = mark.text || "sul D";
      const labelW = Math.max(24, label.length * 7.2 * s);
      const lineStart = x1 + labelW + 4;
      return (
        <g key={markKey} {...commonProps}>
          <rect
            x={x1 - 2}
            y={py - 9 * s}
            width={Math.max(labelW + 10, x2 - x1 + 6)}
            height={18 * s}
            fill="transparent"
          />
          <text
            x={x1}
            y={py}
            fill={isSelected ? "#d4af6a" : color}
            fontSize={11.5 * s}
            fontWeight={700}
            fontStyle="italic"
            dominantBaseline="central"
            fontFamily={markFont}
            style={{ paintOrder: "stroke", stroke: "#ffffff", strokeWidth: 3 }}
          >
            {label}
          </text>
          {x2 > lineStart + 6 && (
            <>
              <line
                x1={lineStart}
                y1={py}
                x2={x2}
                y2={py}
                stroke={isSelected ? "#d4af6a" : color}
                strokeWidth={1.6 * s}
                strokeDasharray="5 4"
              />
              <line
                x1={x2}
                y1={py}
                x2={x2}
                y2={py + 7 * s}
                stroke={isSelected ? "#d4af6a" : color}
                strokeWidth={1.7 * s}
                strokeLinecap="round"
              />
            </>
          )}
        </g>
      );
    }

    // 5. Shift / Glissando Line between two noteheads
    if (mark.type === "shift" && typeof mark.x2 === "number" && typeof mark.y2 === "number") {
      const [mx2, my2] = place(mark.x2, mark.y2);
      const x2 = mx2 * W;
      const y2 = my2 * H;
      return (
        <g key={markKey} {...commonProps}>
          <line x1={px} y1={py} x2={x2} y2={y2} stroke="transparent" strokeWidth={12} />
          <line
            x1={px}
            y1={py}
            x2={x2}
            y2={y2}
            stroke={isSelected ? "#d4af6a" : color}
            strokeWidth={(isSelected ? 2.6 : 1.9) * s}
            strokeLinecap="round"
          />
        </g>
      );
    }

    // 6. Down-Bow (⊓)
    if (mark.type === "down_bow") {
      const hw = 5.8 * s;
      const hh = 7.6 * s;
      const strokeCol = isSelected ? "#d4af6a" : color;
      return (
        <g key={markKey} {...commonProps} transform={`translate(${px}, ${py})`}>
          <rect x={-hw - 4} y={-hh} width={hw * 2 + 8} height={hh * 2} fill="transparent" />
          <path
            d={`M ${-hw} ${hh * 0.5} L ${-hw} ${-hh * 0.5} L ${hw} ${-hh * 0.5} L ${hw} ${hh * 0.5}`}
            fill="none"
            stroke={strokeCol}
            strokeWidth={1.9 * s}
            strokeLinecap="square"
          />
          <rect x={-hw} y={-hh * 0.5} width={hw * 2} height={3.2 * s} fill={strokeCol} />
        </g>
      );
    }

    // 7. Up-Bow (∨)
    if (mark.type === "up_bow") {
      const hw = 5.5 * s;
      const hh = 9.2 * s;
      const strokeCol = isSelected ? "#d4af6a" : color;
      return (
        <g key={markKey} {...commonProps} transform={`translate(${px}, ${py})`}>
          <rect x={-hw - 4} y={-hh} width={hw * 2 + 8} height={hh * 2} fill="transparent" />
          <path
            d={`M ${-hw} ${-hh * 0.55} L 0 ${hh * 0.55} L ${hw} ${-hh * 0.55}`}
            fill="none"
            stroke={strokeCol}
            strokeWidth={1.9 * s}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    // 8. Slur with draggable gold apex handle & top/bottom notehead anchor flip
    if (mark.type === "slur" && typeof mark.x2 === "number" && typeof mark.y2 === "number") {
      const [mx2, my2] = place(mark.x2, mark.y2);
      const x2 = mx2 * W;
      const y2 = my2 * H;
      const shift = mark.curveShift ?? 0;
      const midX = (px + x2) / 2 + (x2 - px) * shift;
      const ch = (mark.curveHeight ?? -0.018) * H;
      const midY = (py + y2) / 2 + ch;
      const apexX = 0.25 * px + 0.5 * midX + 0.25 * x2;
      const apexY = 0.25 * py + 0.5 * midY + 0.25 * y2;
      return (
        <g key={`${layerKey}-${mark.id}`}>
          <path
            d={`M ${px} ${py} Q ${midX} ${midY} ${x2} ${y2}`}
            fill="none"
            stroke="transparent"
            strokeWidth={14}
            onClick={commonProps.onClick}
            style={commonProps.style}
          />
          <path
            d={`M ${px} ${py} Q ${midX} ${midY} ${x2} ${y2}`}
            fill="none"
            stroke={isSelected ? "#d4af6a" : color}
            strokeWidth={(isSelected ? 3.0 : 2.3) * s}
            strokeLinecap="round"
            className="pointer-events-none"
          />
          {isSelected && (
            <g>
              <line
                x1={(px + x2) / 2}
                y1={(py + y2) / 2}
                x2={apexX}
                y2={apexY}
                stroke="#d4af6a"
                strokeWidth={1}
                strokeDasharray="3 2"
                className="pointer-events-none"
              />
              <circle
                cx={apexX}
                cy={apexY}
                r={7}
                fill="#d4af6a"
                stroke="#1a1816"
                strokeWidth={2}
                style={{ cursor: "move" }}
                onPointerDown={(ev) => {
                  ev.stopPropagation();
                  pushHistorySnapshot();
                  setDraggingSlurId(mark.id);
                }}
              />
            </g>
          )}
        </g>
      );
    }

    // 9. Eyeglasses ("Watch Conductor!") crisp vector icon
    if (mark.type === "eyeglasses") {
      const c = isSelected ? "#d4af6a" : color;
      return (
        <g key={markKey} {...commonProps} transform={`translate(${px}, ${py}) scale(${s})`}>
          <rect x={-16} y={-8} width={32} height={16} fill="transparent" />
          <circle cx={-6.5} cy={1} r={4.8} fill="#ffffff" fillOpacity={0.85} stroke={c} strokeWidth={1.8} />
          <circle cx={6.5} cy={1} r={4.8} fill="#ffffff" fillOpacity={0.85} stroke={c} strokeWidth={1.8} />
          <path d="M -1.7 1 Q 0 -1.5 1.7 1" fill="none" stroke={c} strokeWidth={1.7} />
          <path d="M -11.3 0 L -14 -4" fill="none" stroke={c} strokeWidth={1.5} strokeLinecap="round" />
          <path d="M 11.3 0 L 14 -4" fill="none" stroke={c} strokeWidth={1.5} strokeLinecap="round" />
        </g>
      );
    }

    // 10. Natural Harmonic (○)
    if (mark.type === "harmonic") {
      const c = isSelected ? "#d4af6a" : color;
      return (
        <g key={markKey} {...commonProps} transform={`translate(${px}, ${py})`}>
          <circle r={4.4 * s} fill="#ffffff" fillOpacity={0.85} stroke={c} strokeWidth={1.8 * s} />
        </g>
      );
    }

    // 11. Rehearsal Box ([A], [14], [V.S.])
    if (mark.type === "rehearsal") {
      const label = mark.text || "A";
      const bw = Math.max(20, label.length * 8.5 + 10) * s;
      const bh = 18 * s;
      const c = isSelected ? "#d4af6a" : color;
      return (
        <g key={markKey} {...commonProps} transform={`translate(${px}, ${py})`}>
          <rect
            x={-bw / 2}
            y={-bh / 2}
            width={bw}
            height={bh}
            rx={3}
            fill="#ffffff"
            fillOpacity={0.95}
            stroke={c}
            strokeWidth={1.8 * s}
          />
          <text
            x={0}
            y={0.5}
            fill={c}
            fontSize={11.5 * s}
            fontWeight={800}
            textAnchor="middle"
            dominantBaseline="central"
            fontFamily={markFont}
          >
            {label}
          </text>
        </g>
      );
    }

    // 12. Cautionary Accidentals (♯, ♭, ♮, (♯), (♭), (♮))
    if (mark.type === "accidental") {
      return (
        <text
          key={markKey} {...commonProps}
          x={px}
          y={py}
          fill={isSelected ? "#d4af6a" : color}
          fontSize={14 * s}
          fontWeight={800}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="Georgia, Cambria, serif"
          style={{
            ...commonProps.style,
            paintOrder: "stroke",
            stroke: "#ffffff",
            strokeWidth: 3,
          }}
        >
          {mark.text || "♯"}
        </text>
      );
    }

    // 13. Fingerings & Thumb Position
    if (mark.type === "fingering" || mark.type === "thumb") {
      return (
        <text
          key={markKey} {...commonProps}
          x={px}
          y={py}
          fill={isSelected ? "#d4af6a" : color}
          fontSize={12.5 * s}
          fontWeight={700}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily={markFont}
          style={{
            ...commonProps.style,
            paintOrder: "stroke",
            stroke: "#ffffff",
            strokeWidth: 2.5,
            strokeLinejoin: "round",
          }}
        >
          {mark.text || (mark.type === "thumb" ? "ϙ" : "1")}
        </text>
      );
    }

    // 14. Dynamics
    if (mark.type === "dynamic") {
      return (
        <text
          key={markKey} {...commonProps}
          x={px}
          y={py}
          fill={isSelected ? "#d4af6a" : color}
          fontSize={15 * s}
          fontWeight={800}
          fontStyle="italic"
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily={DYNAMIC_FONT_FAMILY}
          style={{
            ...commonProps.style,
            paintOrder: "stroke",
            stroke: "#ffffff",
            strokeWidth: 3.2,
          }}
        >
          {mark.text || "mf"}
        </text>
      );
    }

    // 15. Breath / Bow Lift (',' or '//') & Fermata
    if (mark.type === "breath" || mark.type === "fermata") {
      const sym = mark.text || (mark.type === "fermata" ? "𝄐" : ",");
      return (
        <text
          key={markKey} {...commonProps}
          x={px}
          y={py}
          fill={isSelected ? "#d4af6a" : color}
          fontSize={(sym === "//" ? 15 : 20) * s}
          fontWeight={700}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="Georgia, serif"
          style={{
            ...commonProps.style,
            paintOrder: "stroke",
            stroke: "#ffffff",
            strokeWidth: 2.5,
          }}
        >
          {sym}
        </text>
      );
    }

    // 16. Comment Note Pill
    if (mark.type === "comment") {
      const label = (mark.text || "Note").slice(0, 64);
      const boxW = Math.min(240, Math.max(72, label.length * 6.2 + 16));
      return (
        <g key={markKey} {...commonProps} transform={`translate(${px}, ${py})`}>
          <rect
            x={0}
            y={-12 * s}
            width={boxW}
            height={22 * s}
            rx={6}
            fill="#fffbeb"
            fillOpacity={0.95}
            stroke={isSelected ? "#d4af6a" : color}
            strokeWidth={isSelected ? 2 : 1.2}
          />
          <text
            x={8}
            y={0}
            fill="#1c1917"
            fontSize={10.5 * s}
            fontWeight={500}
            dominantBaseline="central"
            fontFamily={markFont}
          >
            {label}
          </text>
        </g>
      );
    }

    // 17. String labels, pizz., arco, cut (VI–DE), bow zones, general text
    return (
      <text
        key={markKey} {...commonProps}
        x={px}
        y={py}
        fill={isSelected ? "#d4af6a" : color}
        fontSize={12.5 * s}
        fontWeight={700}
        fontStyle={mark.type === "string" || mark.type === "pizz" || mark.type === "arco" ? "italic" : "normal"}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily={markFont}
        style={{
          ...commonProps.style,
          paintOrder: "stroke",
          stroke: "#ffffff",
          strokeWidth: 3,
        }}
      >
        {mark.text || mark.type}
      </text>
    );
  }

  function renderErasedSvg(mark: OverlayMark, key: number | "scratch") {
    const ink = inkOf(mark);
    if (!ink) return null;
    const [x, y] = mapPoint(ink.x, ink.y);
    const [x2, y2] = mapPoint(ink.x2, ink.y2);
    const d = placeMaskPath(ink.mask, x * SVG_W, y * SVG_H, (x2 - x) * SVG_W, (y2 - y) * SVG_H);
    return (
      <path
        key={`${key}-gone-${mark.id}`}
        d={d}
        fill={ERASED}
        fillOpacity={0.16}
        stroke={ERASED}
        strokeOpacity={0.9}
        strokeWidth={1.1}
        strokeDasharray="2.5 1.5"
        strokeLinejoin="round"
      />
    );
  }

  function renderStrokeSvg(stroke: OverlayStroke, layerKey: number | "scratch", ink: string | null = null, place: PlacePoint = mapPoint, H: number = SVG_H) {
    if (stroke.points.length < 2) return null;
    const W = SVG_W;
    const d = stroke.points
      .map(([x, y], idx) => {
        const [mx, my] = place(x, y);
        return `${idx === 0 ? "M" : "L"} ${(mx * W).toFixed(1)} ${(my * H).toFixed(1)}`;
      })
      .join(" ");
    const isErasable = tool === "eraser" && layerKey === activeEditLayerId;
    return (
      <path
        key={`${layerKey}-${stroke.id}`}
        d={d}
        fill="none"
        stroke={ink && stroke.tool !== "highlighter" ? ink : stroke.color}
        strokeWidth={Math.max(1.5, stroke.width * W)}
        strokeOpacity={stroke.opacity ?? (stroke.tool === "highlighter" ? 0.35 : 0.92)}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{
          mixBlendMode: stroke.tool === "highlighter" ? "multiply" : undefined,
          cursor: isErasable ? "pointer" : undefined,
        }}
        onClick={isErasable ? () => eraseItem(layerKey, "stroke", stroke.id) : undefined}
      />
    );
  }

  /** The box a mark takes up on a 1000-wide page */
  const spotOf = (mark: OverlayMark, place: PlacePoint, height: number): MarkSpot => {
    const [x, y] = place(mark.x, mark.y);
    const [x2, y2] = place(mark.x2 ?? mark.x, mark.y2 ?? mark.y);
    const spot = { x0: Math.min(x, x2), x1: Math.max(x, x2), y0: Math.min(y, y2), y1: Math.max(y, y2) };
    const sign = signOf(mark) ?? mark.type;
    // Handwriting that wasn't recognised is most often a bowing too
    const bow = sign === "down_bow" || sign === "up_bow" || sign === "pencil";
    if (mark.type === "pencil" || mark.type === "whiteout") return { ...spot, bow };
    // Signs are drawn around their point, slurs arch away from their ends
    const bend = mark.type === "slur" ? (mark.curveHeight ?? 0) : 0;
    const half = 9 * (mark.scale ?? 1) * markScale;
    return {
      bow,
      x0: spot.x0 - half / 1000,
      x1: spot.x1 + half / 1000,
      y0: spot.y0 + Math.min(0, bend) - half / height,
      y1: spot.y1 + Math.max(0, bend) + half / height,
    };
  };
  const marksOnPage = (layerId: number, page: number, place: PlacePoint, height: number): MarkSpot[] =>
    marksAt(layerPagesById[layerId]?.[page]?.marks ?? [], null, handwritten.has(layerId))
      .filter(({ mark }) => mark.type !== "whiteout")
      .map(({ mark }) => spotOf(mark, place, height));

  /** A layer's marks inside one cut-out of a page of any part */
  const drawMarksFor = (
    layerId: number,
    page: number,
    place: PlacePoint,
    height: number,
    crop: Crop,
    own: (spot: MarkSpot) => boolean
  ) => {
    const bucket = layerPagesById[layerId]?.[page];
    if (!bucket) return null;
    const layer = layers.find((l) => l.id === layerId);
    const fallback = LAYER_COLORS[layer?.layer_type ?? ""] ?? "#b91c1c";
    const ink = inkOfLayer(layerId);
    const marks = marksAt(bucket.marks, null, handwritten.has(layerId)).filter(({ mark }) => {
      const spot = spotOf(mark, place, height);
      if (spot.x1 < crop.x0 || spot.x0 > crop.x1 || spot.y1 < crop.y0 || spot.y0 > crop.y1) return false;
      // Covers belong to the print under them, whichever line it is on
      return mark.type === "whiteout" || own(spot);
    });
    const draw = (cover: boolean) =>
      marks
        .filter(({ mark }) => (mark.type === "whiteout") === cover)
        .map(({ mark }) => renderMarkSvg(mark, fallback, layerId, { ink, fixed: true, place, height }));
    return (
      <>
        {draw(true)}
        {bucket.strokes.map((st) => renderStrokeSvg(st, layerId, ink, place, height))}
        {draw(false)}
      </>
    );
  };

  if (!isOpen) return null;

  const unsavedPages =
    activeEditLayerId === "scratch"
      ? []
      : [...dirtyPages]
          .filter((k) => k.startsWith(`${activeEditLayerId}:`))
          .map((k) => Number(k.split(":")[1]))
          .sort((a, b) => a - b);
  const activeLayerDirty = unsavedPages.length > 0;

  const totalVisibleMarksOnPage =
    layers.reduce((sum, l) => {
      if (!visibleLayerIds.has(l.id)) return sum;
      const b = layerPagesById[l.id]?.[canonicalPage];
      return sum + (b ? b.marks.filter(isCurrent).length + b.strokes.length : 0);
    }, 0) +
    ((scratchPages[canonicalPage]?.marks.filter(isCurrent).length ?? 0) +
      (scratchPages[canonicalPage]?.strokes.length ?? 0));

  const activeBucketForSelection = getActiveBucket(activeEditLayerId, canonicalPage);
  const selectedHasBowings =
    selectedMarkIds.size > 0 &&
    activeBucketForSelection.marks.some(
      (m) => selectedMarkIds.has(m.id) && (m.type === "down_bow" || m.type === "up_bow")
    );

  // Separate Whiteout masks (rendered underneath!) from foreground marks across all visible layers
  const visibleLayerBuckets: {
    key: number | "scratch";
    fallback: string;
    strokes: OverlayStroke[];
    marks: { mark: OverlayMark; look: Look }[];
    ink: string | null;
    /** Shown otherwise than it is stored, so nothing on it can be edited */
    fixed: boolean;
  }[] = [];
  for (const layer of layers) {
    if (!visibleLayerIds.has(layer.id)) continue;
    const bucket = layerPagesById[layer.id]?.[canonicalPage];
    if (bucket) {
      visibleLayerBuckets.push({
        key: layer.id,
        fallback: LAYER_COLORS[layer.layer_type] ?? "#b91c1c",
        strokes: bucket.strokes,
        marks: marksAt(bucket.marks, versionOn(layer.id), handwritten.has(layer.id)),
        ink: inkOfLayer(layer.id),
        fixed: versionOn(layer.id) !== null || handwritten.has(layer.id),
      });
    }
  }
  if (scratchPages[canonicalPage]) {
    visibleLayerBuckets.push({
      key: "scratch",
      fallback: inkColor,
      strokes: scratchPages[canonicalPage].strokes,
      marks: marksAt(scratchPages[canonicalPage].marks, null),
      ink: null,
      fixed: false,
    });
  }
  const openVersion = photoView && visibleLayerIds.has(photoView.layerId) ? versionOn(photoView.layerId) : null;
  const openPhotoLayers = activeScoreFileId === null ? [] : photoLayersOf(activeScoreFileId);
  const lastPhoto = (own: { versions: PhotoVersion[] }[]) =>
    own.map((l) => l.versions[0].stamp).reduce((a, b) => (stampTime(b) > stampTime(a) ? b : a));
  const openVersionHere =
    openVersion && visibleLayerBuckets.find((b) => b.key === photoView?.layerId)?.marks.map((m) => m.look);

  return (
    <div
      className={`fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center ${
        isFullscreen ? "p-0" : "p-0 sm:p-4 md:p-6"
      }`}
      // The hairline player (36 px) sits along the bottom of the window
      style={{ paddingBottom: globalPlayer.track ? (isFullscreen || isPhone ? 36 : 40) : undefined }}
      onClick={(e) => {
        if (!isFullscreen && e.target === e.currentTarget) {
          closeViewer();
        }
      }}
    >
      <div
        className={`bg-[#0e0d0b] flex flex-col text-stone-100 overflow-hidden transition-all duration-150 ${
          isFullscreen
            ? "w-full h-full rounded-none border-0"
            : "w-full h-full max-w-[1440px] rounded-none border-0 sm:rounded-2xl sm:border sm:border-stone-700/90 shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
        }`}
        role="dialog"
        aria-modal="true"
        aria-label="Live PDF Score & Shared Overlay Preview"
      >
      {/* Top bar: one slim row. Rarely used actions live in the ⋯ menu. */}
      <div className="relative z-40 h-11 pl-1.5 pr-2 sm:px-2.5 bg-[#171512] border-b border-stone-800 flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          onClick={closeViewer}
          title="Back to the work page (Esc)"
          aria-label="Back to the work page"
          className="h-8 inline-flex items-center gap-1 pl-1.5 pr-2 rounded-lg text-stone-300 hover:text-stone-50 hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4 text-[#d4af6a]" />
          <span className="hidden sm:inline text-xs font-medium">Back</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSidebar((v) => !v)}
          title={`${showSidebar ? "Hide" : "Show"} layers (L) · ${visibleLayerIds.size}${
            matchingLayers.length > 0 ? ` of ${matchingLayers.length}` : ""
          } shown`}
          aria-label={showSidebar ? "Hide layers panel" : "Show layers panel"}
          aria-pressed={showSidebar}
          className={`relative h-8 w-8 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer shrink-0 ${
            showSidebar ? "bg-stone-800 text-[#e3c27d]" : "text-stone-400 hover:text-stone-100 hover:bg-stone-800"
          }`}
        >
          {showSidebar ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          {visibleLayerIds.size > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#d4af6a] text-[#1a1714] text-[9px] font-semibold leading-[14px] text-center">
              {visibleLayerIds.size}
            </span>
          )}
        </button>

        <div
          className="min-w-0 flex-1 flex items-center gap-1.5 pl-1"
          title={`${pdfFile ? pdfFile.name : "No PDF open"} · stays in your browser, nothing is uploaded`}
        >
          <span className="hidden sm:inline truncate text-[12px] text-stone-300">{viewerTitle}</span>
          {pdfFile && matchStatus && (
            <span
              role="img"
              aria-label={matchStatus.matched ? "Matched edition" : "Unmatched edition"}
              title={
                matchStatus.matched && matchStatus.scoreFile
                  ? `Matched ${matchStatus.scoreFile.imslp_file_id || matchStatus.scoreFile.part_name} (${Math.round(
                      (matchStatus.confidence ?? 1) * 100
                    )}%) · shared layers and bars apply`
                  : "Unmatched edition: showing the clean score. Shared layers and bars need a matched edition."
              }
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${matchStatus.matched ? "bg-emerald-400" : "bg-amber-400"}`}
            />
          )}
        </div>

        {pdfDoc && workLandmarks.length > 0 && (
          <div className="relative shrink-0" ref={jumpMenuRef}>
            <button
              type="button"
              onClick={() => setOpenBarMenu((m) => (m === "jump" ? null : "jump"))}
              aria-expanded={openBarMenu === "jump"}
              title="Jump to a rehearsal letter or section"
              className={`h-8 inline-flex items-center gap-1 px-2 rounded-lg text-[11.5px] transition-colors cursor-pointer ${
                openBarMenu === "jump" ? "bg-stone-800 text-stone-50" : "text-stone-300 hover:bg-stone-800 hover:text-stone-50"
              }`}
            >
              {autoFollowScore && globalPlayer.track?.workId === workId && globalPlayer.isPlaying ? (
                <Radio className="w-3.5 h-3.5 text-emerald-400" aria-label="Auto-turn on" />
              ) : (
                <Bookmark className="w-3.5 h-3.5 text-[#d4af6a]" />
              )}
              <span className="hidden md:inline max-w-[140px] truncate">
                {activeJumpLandmark
                  ? `${activeJumpLandmark.rehearsal_mark ? `${activeJumpLandmark.rehearsal_mark} · ` : ""}${activeJumpLandmark.label}`
                  : "Jump to"}
              </span>
              <ChevronDown className="hidden sm:block w-3 h-3 text-stone-500" />
            </button>
            {openBarMenu === "jump" && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-64 max-w-[calc(100vw-16px)] max-h-[60vh] overflow-y-auto rounded-xl bg-stone-950 border border-stone-700/90 shadow-2xl p-1.5 z-50"
              >
                {workLandmarks.map((lm) => {
                  const stamped = scoreLandmarkByLandmarkId.get(lm.id);
                  const isActive = activeJumpLandmark?.id === lm.id;
                  return (
                    <button
                      key={lm.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenBarMenu(null);
                        handleJumpToLandmarkInScore(lm);
                      }}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-[11.5px] transition-colors cursor-pointer ${
                        isActive ? "bg-emerald-950/60 text-emerald-100" : "text-stone-200 hover:bg-stone-800"
                      }`}
                    >
                      <span className="w-6 shrink-0 font-mono font-bold text-[10px] text-[#e3c27d]">
                        {lm.rehearsal_mark ?? ""}
                      </span>
                      <span className="flex-1 min-w-0 truncate">{lm.label}</span>
                      <span className="shrink-0 font-mono text-[10px] text-stone-500">
                        {stamped ? `p.${stamped.page_number}` : "not placed"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {pdfDoc && (
          <div className="relative shrink-0" ref={photosMenuRef}>
            <button
              type="button"
              onClick={() => setOpenBarMenu((m) => (m === "photos" ? null : "photos"))}
              aria-expanded={openBarMenu === "photos"}
              aria-label="Photos"
              title="Photos of the marked part, by date"
              className={`h-8 inline-flex items-center gap-1 px-2 rounded-lg text-[11.5px] transition-colors cursor-pointer ${
                openBarMenu === "photos" ? "bg-stone-800 text-stone-50" : "text-stone-300 hover:bg-stone-800 hover:text-stone-50"
              }`}
            >
              <Camera className="w-3.5 h-3.5 text-[#d4af6a]" aria-hidden />
              <span className="hidden sm:inline">Photos</span>
              {openPhotoLayers.length > 0 && (
                <span className="hidden lg:inline text-stone-400">{shortDate(lastPhoto(openPhotoLayers))}</span>
              )}
            </button>
            {openBarMenu === "photos" && (
              <PhotosMenu
                partName={openPartName ?? "This part"}
                layers={openPhotoLayers}
                others={partFiles.flatMap(({ file, label }) => {
                  const own = file.id === activeScoreFileId ? [] : photoLayersOf(file.id);
                  return own.length ? [{ fileId: file.id, label, last: lastPhoto(own) }] : [];
                })}
                open={photoView}
                signedIn={Boolean(accessToken)}
                onAdd={() => {
                  setOpenBarMenu(null);
                  photoPickerRef.current?.click();
                }}
                onOpenVersion={(id, v) => {
                  setOpenBarMenu(null);
                  openPhotoVersion(id, v);
                }}
                onOpenPart={(id) => {
                  setOpenBarMenu(null);
                  void openPart(id);
                }}
                onCompare={() => {
                  setOpenBarMenu(null);
                  if (!compare) toggleCompare();
                }}
              />
            )}
          </div>
        )}

        {pdfDoc && (
          <button
            type="button"
            onClick={toggleCompare}
            aria-pressed={compare !== null}
            title="Show the same bars of every part under each other"
            className={`hidden sm:inline-flex h-8 shrink-0 items-center gap-1 px-2 rounded-lg text-[11.5px] transition-colors cursor-pointer ${
              compare ? "bg-stone-800 text-[#e3c27d]" : "text-stone-300 hover:bg-stone-800 hover:text-stone-50"
            }`}
          >
            <Rows3 className="w-3.5 h-3.5 text-[#d4af6a]" aria-hidden />
            Compare
          </button>
        )}

        {pdfDoc && <BarMapControl state={barMap} />}

        {pdfDoc && (
          <div className="inline-flex items-center shrink-0 text-stone-300">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="h-8 w-6 inline-flex items-center justify-center rounded-md hover:bg-stone-800 disabled:opacity-30 cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="min-w-[38px] text-center font-mono text-[11px] tabular-nums" aria-live="polite">
              {currentPage}
              <span className="text-stone-500">/{numPages}</span>
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
              disabled={currentPage >= numPages}
              className="h-8 w-6 inline-flex items-center justify-center rounded-md hover:bg-stone-800 disabled:opacity-30 cursor-pointer"
              aria-label="Next page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {pdfDoc && (
          <div className="relative hidden sm:block shrink-0" ref={zoomMenuRef}>
            <button
              type="button"
              onClick={() => setOpenBarMenu((m) => (m === "zoom" ? null : "zoom"))}
              aria-expanded={openBarMenu === "zoom"}
              title="Zoom (⌘+ / ⌘−, pinch)"
              className={`h-8 px-1.5 rounded-lg font-mono text-[11px] tabular-nums transition-colors cursor-pointer ${
                openBarMenu === "zoom" ? "bg-stone-800 text-stone-50" : "text-stone-300 hover:bg-stone-800 hover:text-stone-50"
              }`}
            >
              {Math.round(zoom * 100)}%
            </button>
            {openBarMenu === "zoom" && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-44 rounded-xl bg-stone-950 border border-stone-700/90 shadow-2xl p-1.5 z-50 text-[11.5px]"
              >
                <div className="flex items-center justify-between gap-1 px-1 pb-1.5 mb-1 border-b border-stone-800">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.3, Number((z / 1.15).toFixed(3))))}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-stone-800 cursor-pointer"
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-stone-300">{Math.round(zoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3.0, Number((z * 1.15).toFixed(3))))}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-stone-800 cursor-pointer"
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
                <MenuRow
                  onClick={() => {
                    fitPageWidth();
                    setOpenBarMenu(null);
                  }}
                >
                  Fit width
                </MenuRow>
                {[0.75, 1, 1.5, 2].map((z) => (
                  <MenuRow
                    key={z}
                    active={Math.abs(zoom - z) < 0.01}
                    onClick={() => {
                      setZoom(z);
                      setOpenBarMenu(null);
                    }}
                  >
                    {Math.round(z * 100)}%
                  </MenuRow>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="relative shrink-0" ref={moreMenuRef}>
          <button
            type="button"
            onClick={() => setOpenBarMenu((m) => (m === "more" ? null : "more"))}
            aria-expanded={openBarMenu === "more"}
            aria-label="More"
            title="More"
            className={`h-8 w-8 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
              openBarMenu === "more" ? "bg-stone-800 text-stone-50" : "text-stone-400 hover:bg-stone-800 hover:text-stone-50"
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
          {openBarMenu === "more" && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1.5 w-60 rounded-xl bg-stone-950 border border-stone-700/90 shadow-2xl p-1.5 z-50 text-[11.5px]"
            >
              <MenuRow
                icon={isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                hint={noteRecognitionActive ? undefined : "F"}
                onClick={() => {
                  setIsFullscreen((v) => !v);
                  setOpenBarMenu(null);
                }}
              >
                {isFullscreen ? "Exit full screen" : "Full screen"}
              </MenuRow>
              <MenuRow
                icon={<Upload className="w-3.5 h-3.5" />}
                onClick={() => {
                  setOpenBarMenu(null);
                  filePickerRef.current?.click();
                }}
              >
                {pdfFile ? "Switch PDF…" : "Open a PDF…"}
              </MenuRow>
              {pdfDoc && (
                <MenuRow
                  icon={<ZoomIn className="w-3.5 h-3.5" />}
                  className="sm:hidden"
                  onClick={() => {
                    fitPageWidth();
                    setOpenBarMenu(null);
                  }}
                >
                  Fit page to width
                </MenuRow>
              )}
              {pdfDoc && (
                <>
                  <div className="my-1 h-px bg-stone-800" />
                  <MenuRow
                    icon={<Radio className="w-3.5 h-3.5" />}
                    active={autoFollowScore}
                    hint={autoFollowScore ? "On" : "Off"}
                    onClick={() => setAutoFollowScore((v) => !v)}
                  >
                    Auto-turn pages
                  </MenuRow>
                  <MenuRow
                    icon={<Bookmark className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setOpenBarMenu(null);
                      if (stampingLandmarkId !== null) setStampingLandmarkId(null);
                      else setShowStampMenu(true);
                    }}
                  >
                    {stampingLandmarkId !== null ? "Cancel placing the mark" : "Place a rehearsal mark…"}
                  </MenuRow>
                  <MenuRow
                    icon={<BrushCleaning className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setOpenBarMenu(null);
                      startCleanup();
                    }}
                  >
                    Clean up printed markings…
                  </MenuRow>
                  <MenuRow
                    icon={<Camera className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setOpenBarMenu(null);
                      photoPickerRef.current?.click();
                    }}
                  >
                    Add pencil from a photo…
                  </MenuRow>
                  <MenuRow
                    icon={<Rows3 className="w-3.5 h-3.5" />}
                    className="sm:hidden"
                    onClick={toggleCompare}
                  >
                    {compare ? "Close the comparison" : "Compare parts bar by bar"}
                  </MenuRow>
                  <div className="my-1 h-px bg-stone-800" />
                  <MenuRow
                    icon={
                      exportProgress ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )
                    }
                    hint={exportProgress ? `${exportProgress.done}/${exportProgress.total}` : undefined}
                    onClick={() => {
                      setOpenBarMenu(null);
                      void exportPdfWithLayers();
                    }}
                  >
                    {exportProgress ? "Exporting…" : "Export PDF with layers"}
                  </MenuRow>
                </>
              )}
            </div>
          )}
        </div>

        <input
          ref={filePickerRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) switchPdf(f);
            if (filePickerRef.current) filePickerRef.current.value = "";
          }}
        />

        <input
          ref={photoPickerRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            startPencil([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />

        {/* Stamp Rehearsal Mark menu (opened from ⋯) */}
        {showStampMenu && (
          <div className="absolute right-2 top-full mt-1.5 w-72 max-w-[calc(100vw-16px)] rounded-xl bg-stone-950 border border-stone-700/90 shadow-2xl p-3 z-50 text-left">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                Stamp Rehearsal / Section on p.{canonicalPage}
              </span>
              <button
                type="button"
                onClick={() => setShowStampMenu(false)}
                className="text-stone-400 hover:text-stone-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {!activeScoreFileId && (
              <p className="text-[10.5px] text-amber-300/90 bg-amber-950/40 border border-amber-700/40 rounded-lg px-2 py-1.5 mb-2">
                Open a matched IMSLP edition or save this PDF&apos;s fingerprint in the sidebar to persist stamps.
              </p>
            )}

            {workLandmarks.length > 0 && (
              <div className="max-h-40 overflow-y-auto space-y-1 mb-2.5 pr-0.5">
                {workLandmarks.map((lm) => {
                  const existing = scoreLandmarkByLandmarkId.get(lm.id);
                  return (
                    <button
                      key={lm.id}
                      type="button"
                      onClick={() => {
                        setShowStampMenu(false);
                        setStampingLandmarkId(lm.id);
                        setStatusToast(
                          `Click anywhere on p.${currentPage} to stamp ${
                            lm.rehearsal_mark ? `[${lm.rehearsal_mark}] ` : ""
                          }${lm.label}.`
                        );
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-stone-900/80 hover:bg-stone-800 border border-stone-800 text-left transition cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {lm.rehearsal_mark && (
                          <span className="font-mono font-bold text-[10px] px-1 rounded bg-amber-950/60 text-amber-300 border border-amber-700/40 shrink-0">
                            {lm.rehearsal_mark}
                          </span>
                        )}
                        <span className="text-[11px] text-stone-200 truncate">
                          {lm.label}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-stone-400 shrink-0">
                        {existing ? `p.${existing.page_number}` : "Place →"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="pt-2 border-t border-stone-800/90 space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                New Rehearsal Letter / Section
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newStampMark}
                  onChange={(e) => setNewStampMark(e.target.value)}
                  placeholder="Mark (A, 12)"
                  className="w-20 px-2 py-1 rounded bg-stone-900 border border-stone-700 text-[11px] text-stone-100 placeholder:text-stone-500"
                />
                <input
                  type="text"
                  value={newStampLabel}
                  onChange={(e) => setNewStampLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCreateAndStartStamping();
                    }
                  }}
                  placeholder="Section (e.g. Development)"
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-stone-900 border border-stone-700 text-[11px] text-stone-100 placeholder:text-stone-500"
                />
              </div>
              <button
                type="button"
                disabled={!newStampLabel.trim() || creatingStampLm}
                onClick={() => void handleCreateAndStartStamping()}
                className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-stone-950 font-semibold text-[11px] transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{creatingStampLm ? "Creating..." : "Create & Place on Score"}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Active Rehearsal Stamp Placement Banner */}
      {pdfDoc && stampingLandmarkId !== null && (
        <div className="px-4 py-1.5 bg-amber-950/80 border-b border-amber-700/60 flex items-center justify-between gap-2 text-[11.5px] text-amber-100 shrink-0">
          <div className="flex items-center gap-2">
            <Bookmark className="w-3.5 h-3.5 text-amber-400" />
            <span>
              <strong>Stamp Mode:</strong> Click anywhere on page {currentPage} to place{" "}
              <span className="font-semibold text-amber-300">
                {(() => {
                  const lm = workLandmarks.find((w) => w.id === stampingLandmarkId);
                  return lm
                    ? `${lm.rehearsal_mark ? `[${lm.rehearsal_mark}] ` : ""}${lm.label}`
                    : "landmark";
                })()}
              </span>
              .
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStampingLandmarkId(null)}
            className="px-2 py-0.5 rounded bg-stone-900 hover:bg-stone-800 text-stone-200 text-[11px] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Contextual Help Strip for Passage Fingering Selection Mode (Admin Beta) */}
      {pdfDoc && noteRecognitionActive && tool === "suggest_range" && (
        <div className="px-4 py-1.5 bg-emerald-950/50 border-b border-emerald-800/50 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-2 text-emerald-200">
            <Wand2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              <strong>Passage Fingering Select:</strong> Click and drag a box over any measures or staff to preview emerald cello fingering suggestions.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTool("gesture")}
            className="px-2 py-0.5 rounded bg-stone-800 hover:bg-stone-700 text-stone-200 text-[10.5px] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Contextual Help Strip for Sweep Mode so behavior is 100% obvious */}
      {pdfDoc && tool === "sweep_bow" && (
        <div className="px-4 py-1.5 bg-[#171411] border-b border-stone-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="text-stone-400 font-medium">Sweep Mode:</span>
            {(
              [
                { id: "flip", label: "Flip Existing (⊓ ↔ ∨)" },
                { id: "paint_down", label: "Paint Alternating (⊓ → ∨)" },
                { id: "paint_up", label: "Paint Alternating (∨ → ⊓)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSweepMode(opt.id)}
                className={`px-2 py-0.5 rounded-md font-medium cursor-pointer transition-colors ${
                  sweepMode === opt.id
                    ? "bg-[#d4af6a] text-stone-950"
                    : "bg-stone-800/80 text-stone-300 hover:bg-stone-700"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="text-stone-400">
            {sweepMode === "flip"
              ? "Click & drag across any marked bars to invert every existing ⊓ ↔ ∨ in one stroke."
              : "Click & drag across noteheads to stamp alternating bowings automatically."}
          </span>
        </div>
      )}

      <BarMapSyncDock state={barMap} />
      <BarMapEditDock state={barMap} />

      {/* Main Split Workspace */}
      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        {showSidebar ? (
          <>
          <button
            type="button"
            aria-label="Close the layers panel"
            onClick={() => setShowSidebar(false)}
            className="sm:hidden absolute inset-0 z-30 bg-black/55 cursor-default"
          />
          <aside className="w-[86vw] max-w-80 sm:w-80 shrink-0 bg-[#151310] border-r border-stone-800 overflow-y-auto p-4 space-y-5 max-sm:absolute max-sm:inset-y-0 max-sm:left-0 max-sm:z-40 max-sm:shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#f3efe6] flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#d4af6a]" aria-hidden="true" />
                Layers
              </h2>
              <button
                type="button"
                onClick={() => setShowSidebar(false)}
                title="Hide panel (L)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-stone-400 hover:text-stone-100 hover:bg-stone-800 transition-colors cursor-pointer"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
                <span>Hide</span>
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                  Matching this edition ({matchingLayers.length})
                </span>
                {loadingLayers && <Loader2 className="w-3.5 h-3.5 animate-spin text-stone-400" />}
              </div>

              {matchingLayers.length === 0 ? (
                <div className="rounded-xl bg-stone-900/60 border border-stone-800/80 p-3 text-xs text-stone-400 leading-relaxed">
                  {pdfFile && matchStatus && !matchStatus.matched ? (
                    <>
                      No shared layers match this exact PDF edition yet. Markings from other editions are kept hidden so they don&apos;t misalign. Draw freely on your <strong>Scratch Layer</strong>!
                    </>
                  ) : (
                    <>
                      No shared layers attached to this edition yet. Draw freely on your <strong>Scratch Layer</strong> or create a layer on the work page.
                    </>
                  )}
                </div>
              ) : (
                <>
                  <p className="text-[10px] text-stone-500">
                    1 active per category to prevent overlap (Shift+Click to compare).
                  </p>
                  <div className="space-y-2">
                    {matchingLayers.map((layer) => {
                      const isVisible = visibleLayerIds.has(layer.id);
                      const pagesMap = layerPagesById[layer.id] ?? {};
                      const annotatedNums = Object.entries(pagesMap)
                        .filter(([, b]) => b.marks.some(isCurrent) || b.strokes.length > 0)
                        .map(([n]) => Number(n))
                        .sort((a, b) => a - b);
                      const isOwned = Boolean(userId && layer.owner_user_id === userId);
                      const ink = inkOfLayer(layer.id);
                      const dotColor = ink ?? LAYER_COLORS[layer.layer_type] ?? "#d4af6a";
                      const versions = photoVersions.get(layer.id) ?? [];
                      const live = versions.length ? Object.values(pagesMap).flatMap((b) => b.marks.filter(isCurrent)) : [];
                      const toPrint = countSigns(live.filter((m) => m.type === "pencil").map(signOf));
                      const isPrinted = live.some((m) => m.written);

                      return (
                        <div
                          key={layer.id}
                          className={`rounded-xl border p-3 space-y-2 transition-colors ${
                            isVisible
                              ? "bg-stone-900/90 border-stone-700"
                              : "bg-stone-950/60 border-stone-800/70 opacity-60"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={(ev) => toggleLayerVisibility(layer.id, ev.shiftKey)}
                              title={
                                isVisible
                                  ? "Hide layer"
                                  : `Activate ${layer.layer_type} layer (Shift+Click to compare with another)`
                              }
                              className="flex items-start gap-2 text-left min-w-0 cursor-pointer"
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full mt-1 shrink-0"
                                style={{ backgroundColor: dotColor }}
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-stone-100 leading-snug">
                                  {layer.title}
                                </div>
                                <div className="text-[10px] text-stone-400">
                                  {layer.layer_type} · {layer.author_name} · v{layer.version}
                                </div>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={(ev) => toggleLayerVisibility(layer.id, ev.shiftKey)}
                              className="p-1 text-stone-400 hover:text-stone-100 cursor-pointer"
                              title={isVisible ? "Hide layer" : "Show layer"}
                            >
                              {isVisible ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>

                          {annotatedNums.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[10px] text-stone-500">Jump to:</span>
                              {annotatedNums.map((canPg) => {
                                const targetPdfPg = Math.max(
                                  1,
                                  Math.min(numPages || 999, canPg - pageOffset)
                                );
                                const isCurrent = canPg === canonicalPage;
                                return (
                                  <button
                                    key={canPg}
                                    type="button"
                                    onClick={() => {
                                      if (numPages > 0) setCurrentPage(targetPdfPg);
                                    }}
                                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] cursor-pointer ${
                                      isCurrent
                                        ? "bg-[#d4af6a] text-stone-950 font-bold"
                                        : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                                    }`}
                                  >
                                    p.{canPg}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {isVisible && (
                            <InkPicker
                              value={ink}
                              onChange={(c) => void setInkOfLayer(layer, c)}
                              label={`Colour of ${layer.title}`}
                            />
                          )}

                          {isVisible && isPrinted && (
                            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Show the signs as">
                              {[
                                { hand: false, label: "Printed signs" },
                                { hand: true, label: "Handwriting" },
                              ].map(({ hand, label }) => (
                                <button
                                  key={label}
                                  type="button"
                                  aria-pressed={handwritten.has(layer.id) === hand}
                                  onClick={() =>
                                    setHandwritten((prev) => {
                                      const next = new Set(prev);
                                      if (hand) next.add(layer.id);
                                      else next.delete(layer.id);
                                      return next;
                                    })
                                  }
                                  className={`h-7 rounded-md px-2 text-[11px] cursor-pointer ${
                                    handwritten.has(layer.id) === hand
                                      ? "bg-[#d4af6a]/20 text-[#e3c27d]"
                                      : "text-stone-400 hover:text-stone-100"
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          )}

                          {isVisible && isOwned && toPrint && (
                            <div className="text-[11px] leading-snug text-stone-400">
                              {toPrint} in pencil.{" "}
                              <button
                                type="button"
                                disabled={savingPencil}
                                onClick={() => void convertLayer(layer, true)}
                                className="font-medium text-[#d4af6a] hover:underline cursor-pointer disabled:opacity-40"
                              >
                                Change to printed signs
                              </button>
                            </div>
                          )}
                          {isVisible && isOwned && isPrinted && handwritten.has(layer.id) && (
                            <button
                              type="button"
                              disabled={savingPencil}
                              onClick={() => void convertLayer(layer, false)}
                              className="text-[11px] font-medium text-[#d4af6a] hover:underline cursor-pointer disabled:opacity-40"
                            >
                              Keep all of it as pencil
                            </button>
                          )}

                          {isVisible && versions.length > 0 && (
                            <PhotoHistory
                              versions={versions}
                              open={photoView?.layerId === layer.id ? photoView.stamp : null}
                              onOpen={(v) => openPhotoVersion(layer.id, v)}
                            />
                          )}

                          {!isOwned && accessToken && (
                            <button
                              type="button"
                              onClick={() => handleForkIntoEditable(layer)}
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-[#d4af6a] hover:underline cursor-pointer"
                            >
                              <GitFork className="w-3 h-3" />
                              Fork to edit this layer
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {/* Collapsed Drawer: Layers from OTHER IMSLP editions/parts (OFF by default!) */}
              {otherEditionLayers.length > 0 && (
                <div className="pt-2 border-t border-stone-800/80 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowOtherEditions((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 text-[11px] font-medium text-stone-400 hover:text-stone-200 cursor-pointer py-1"
                  >
                    <span className="flex items-center gap-1.5">
                      {showOtherEditions ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                      Other Editions ({otherEditionLayers.length})
                    </span>
                    <span className="text-[9.5px] font-mono text-stone-500">
                      different layout
                    </span>
                  </button>

                  {showOtherEditions && (
                    <div className="space-y-2">
                      <div className="flex items-start gap-1.5 px-2.5 py-2 rounded-lg bg-amber-950/30 border border-amber-900/50 text-[10px] text-amber-200/85 leading-snug">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                        <span>
                          These layers belong to another IMSLP part/edition. Coordinates may not align with this PDF.
                        </span>
                      </div>
                      {otherEditionLayers.map((layer) => {
                        const isVisible = visibleLayerIds.has(layer.id);
                        const dotColor = inkOfLayer(layer.id) ?? LAYER_COLORS[layer.layer_type] ?? "#d4af6a";
                        return (
                          <div
                            key={layer.id}
                            className={`rounded-xl border p-2.5 transition-colors ${
                              isVisible
                                ? "bg-stone-900/90 border-amber-700/60"
                                : "bg-stone-950/50 border-stone-800/70 opacity-60"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={(ev) => toggleLayerVisibility(layer.id, ev.shiftKey)}
                                className="flex items-start gap-2 text-left min-w-0 cursor-pointer"
                              >
                                <span
                                  className="w-2 h-2 rounded-full mt-1 shrink-0"
                                  style={{ backgroundColor: dotColor }}
                                />
                                <div className="min-w-0">
                                  <div className="text-[11px] font-semibold text-stone-200 leading-snug">
                                    {layer.title}
                                  </div>
                                  <div className="text-[9.5px] text-stone-400 truncate">
                                    {layer.score_files?.part_name || "Other part"} · {layer.layer_type}
                                  </div>
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={(ev) => toggleLayerVisibility(layer.id, ev.shiftKey)}
                                className="p-1 text-stone-400 hover:text-stone-100 cursor-pointer"
                                title={isVisible ? "Hide layer" : "Force show on this PDF"}
                              >
                                {isVisible ? (
                                  <Eye className="w-3.5 h-3.5" />
                                ) : (
                                  <EyeOff className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Secondary settings: alignment & display, PDF fingerprint (collapsed by default) */}
            <div className="pt-1 border-t border-stone-800/80 space-y-1">
              <details className="group" open={pageOffset !== 0 ? true : undefined}>
                <summary className="flex items-center justify-between gap-2 py-2 text-xs text-stone-300 hover:text-stone-100 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-stone-500" aria-hidden="true" />
                    Alignment & display
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] text-stone-500 tabular-nums">
                    {pageOffset !== 0 && <span className="text-[#e3c27d]">Offset {pageOffset > 0 ? `+${pageOffset}` : pageOffset}</span>}
                    <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </span>
                </summary>
                <div className="rounded-xl bg-stone-900/80 border border-stone-800 p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-stone-200 font-medium">Page offset</div>
                    <div className="text-[10px] text-stone-400">
                      PDF p.{currentPage} → Layer p.{canonicalPage}
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPageOffset((o) => o - 1)}
                      className="w-6 h-6 rounded bg-stone-800 hover:bg-stone-700 font-mono cursor-pointer"
                    >
                      −
                    </button>
                    <span className="w-8 text-center font-mono text-[#e3c27d]">
                      {pageOffset >= 0 ? `+${pageOffset}` : pageOffset}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPageOffset((o) => o + 1)}
                      className="w-6 h-6 rounded bg-stone-800 hover:bg-stone-700 font-mono cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-stone-400">
                    <span>Mark size</span>
                    <span className="font-mono">{Math.round(markScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.65}
                    max={1.7}
                    step={0.05}
                    value={markScale}
                    onChange={(e) => setMarkScale(Number(e.target.value))}
                    className="w-full accent-[#d4af6a]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-stone-400">
                    <span>Overlay opacity</span>
                    <span className="font-mono">{Math.round(overlayOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={overlayOpacity}
                    onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                    className="w-full accent-[#d4af6a]"
                  />
                </label>
              </div>
              </details>
              {pdfFile && fileSha256 && (
                <details className="group">
                  <summary className="flex items-center justify-between gap-2 py-2 text-xs text-stone-300 hover:text-stone-100 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-stone-500" aria-hidden="true" />
                      PDF fingerprint
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-stone-500 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <div className="rounded-xl bg-stone-900/70 border border-stone-800 p-3 space-y-2 text-[11px]">
                <div className="font-mono text-[10px] text-stone-400 break-all">
                  SHA-256: {fileSha256.slice(0, 24)}…
                </div>
                <div className="text-stone-400">
                  {numPages} pages · {computedFingerprints.length} ink dHashes computed locally
                </div>
                {accessToken && (
                  <button
                    type="button"
                    onClick={handleSaveFingerprintToRegistry}
                    disabled={savingFingerprint}
                    className="w-full mt-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-xs font-medium text-[#e3c27d] cursor-pointer disabled:opacity-50"
                  >
                    {savingFingerprint && <Loader2 className="w-3 h-3 animate-spin" />}
                    Save Fingerprint to Opus Registry
                  </button>
                )}
                  </div>
                </details>
              )}
            </div>
            {isAdmin && (
              <div className="rounded-xl bg-amber-950/25 border border-amber-800/50 p-3 space-y-2.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-[#e3c27d] flex items-center gap-1.5">
                    <FlaskConical className="w-3.5 h-3.5 text-[#d4af6a]" />
                    <span>Admin Beta Labs</span>
                  </div>
                  <span className="px-1.5 py-0.5 rounded bg-amber-900/60 border border-amber-700/60 text-[9px] font-mono font-bold uppercase tracking-wider text-amber-200">
                    Admin Only
                  </span>
                </div>

                <label className="flex items-start justify-between gap-2.5 cursor-pointer select-none">
                  <div className="space-y-0.5">
                    <div className="text-stone-200 font-medium leading-snug">
                      PDF Note Recognition &amp; Fingering AI
                    </div>
                    <p className="text-[10px] text-stone-400 leading-relaxed">
                      Experimental pitch/clef OMR, audio pitch preview, and algorithmic cello fingering suggestions. Hidden from non-admin users.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={noteRecognitionBetaEnabled}
                    onClick={() => handleToggleNoteRecognitionBeta(!noteRecognitionBetaEnabled)}
                    className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      noteRecognitionBetaEnabled
                        ? "bg-emerald-600 border-emerald-500"
                        : "bg-stone-800 border-stone-700"
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                        noteRecognitionBetaEnabled ? "translate-x-4" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </label>
              </div>
            )}
          </aside>
          </>
        ) : null}

        {/* Right Canvas Area (floating tools, toasts and the video sit over it) */}
        <div ref={scoreAreaRef} className="relative flex-1 min-w-0 flex">
        <div
          ref={scrollContainerRef}
          className="flex-1 min-w-0 overflow-auto bg-[#0b0a09] p-2 sm:p-6"
          onTouchStart={(e) => {
            if (annotating || e.touches.length !== 1) return;
            swipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
          }}
          onTouchEnd={(e) => {
            const st = swipeRef.current;
            swipeRef.current = null;
            if (!st || annotating) return;
            const el = e.currentTarget;
            // Only when the page isn't scrolled sideways (zoomed in), so panning still works
            if (el.scrollWidth > el.clientWidth + 4) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - st.x;
            const dy = t.clientY - st.y;
            if (Date.now() - st.t > 600 || Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
            setCurrentPage((p) => (dx < 0 ? Math.min(numPages, p + 1) : Math.max(1, p - 1)));
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDraggingFile) setIsDraggingFile(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsDraggingFile(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            const f = e.dataTransfer.files?.[0];
            if (f && (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"))) {
              switchPdf(f);
            } else if (pdfDoc) {
              startPencil([...(e.dataTransfer.files ?? [])].filter((x) => x.type.startsWith("image/")));
            }
          }}
        >
          {loadingPdf ? (
            <div className="min-h-full flex flex-col items-center justify-center gap-3 text-stone-400">
              <Loader2 className="w-7 h-7 animate-spin text-[#d4af6a]" />
              <p className="text-sm">Rendering PDF & computing perceptual ink fingerprints...</p>
            </div>
          ) : !pdfDoc ? (
            <div className="mx-auto my-8 sm:my-12 max-w-xl w-full rounded-2xl border border-stone-800 bg-[#151310] p-6 sm:p-7 space-y-5 shadow-2xl">
              {/* Target Score Header (when launched from a specific IMSLP edition/part) */}
              {targetPartContext && (
                <div className="flex items-center gap-4 pb-4 border-b border-stone-800/90">
                  {targetPartContext.thumbUrl && (
                    <div className="w-16 shrink-0 rounded-md overflow-hidden border border-stone-700 bg-white shadow-md">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={targetPartContext.thumbUrl}
                        alt={`Page 1 preview of ${targetPartContext.partName || targetPartContext.title}`}
                        className="w-full h-auto block"
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="font-serif text-base sm:text-lg font-bold text-[#f3efe6] leading-snug truncate">
                      {targetPartContext.partName || targetPartContext.title}
                    </h3>
                    <p className="text-xs text-stone-400 truncate">
                      {[
                        targetPartContext.publisher,
                        targetPartContext.imslpFileId,
                        targetPartContext.layerCount
                          ? `${targetPartContext.layerCount} shared overlay${targetPartContext.layerCount === 1 ? "" : "s"}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </div>
              )}

              {/* Primary Interactive Drag-and-Drop / Click-to-Select Window */}
              <button
                type="button"
                onClick={() => filePickerRef.current?.click()}
                className={`w-full rounded-xl border-2 border-dashed px-6 py-9 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-3 group ${
                  isDraggingFile
                    ? "border-[#d4af6a] bg-amber-950/35 scale-[1.01]"
                    : "border-stone-700 hover:border-[#d4af6a]/80 bg-stone-950/60 hover:bg-stone-900/70"
                }`}
              >
                <div
                  className={`w-12 h-12 rounded-2xl border flex items-center justify-center transition-colors ${
                    isDraggingFile
                      ? "bg-[#d4af6a] border-[#e3c27d] text-stone-950"
                      : "bg-amber-950/60 border-amber-800/60 text-[#d4af6a] group-hover:bg-amber-900/60"
                  }`}
                >
                  <Upload className="w-6 h-6" />
                </div>

                <div className="space-y-1">
                  <div className="font-serif text-base font-bold text-[#f3efe6]">
                    {isDraggingFile
                      ? "Release to Open PDF Score"
                      : "Drop PDF Score Here, or Click to Browse"}
                  </div>
                  <p className="text-xs text-stone-400 max-w-md mx-auto leading-relaxed">
                    Opens 100% locally in your browser (never uploaded) and saves privately in your
                    local browser cache so it opens in <strong>1 click</strong> next time.
                  </p>
                </div>

                <span className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#d4af6a] group-hover:bg-[#e3c27d] text-stone-950 text-xs font-semibold transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  Select PDF from Computer
                </span>
              </button>

              {/* Subtle IMSLP Download Hint */}
              {targetPartContext && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-stone-900/70 border border-stone-800/90 text-xs">
                  <div className="flex items-center gap-2 text-stone-400 min-w-0">
                    <HardDrive className="w-3.5 h-3.5 text-[#d4af6a] shrink-0" />
                    <span>Don&apos;t have this edition downloaded yet?</span>
                  </div>
                  <a
                    href={targetPartContext.imslpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#e3c27d] hover:underline shrink-0"
                  >
                    Download exact PDF on IMSLP
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              {pdfError && (
                <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-900/60 rounded-lg px-3 py-2 text-center">
                  {pdfError}
                </p>
              )}
            </div>
          ) : (
            <div
              className={`mx-auto w-fit space-y-3 flex flex-col items-center ${
                // Room to scroll every line clear of the pencil bar
                pencil.active ? (isPhone ? "pb-44" : "pt-16") : ""
              }`}
            >
              <div
                className={`text-[11px] text-stone-400 flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 ${
                  annotating ? "flex mt-12" : "hidden"
                }`}
              >
                <span>
                  PDF p.<strong className="text-stone-200">{currentPage}</strong>/{numPages}
                </span>
                <span>·</span>
                <span>
                  <strong className="text-[#e3c27d]">{totalVisibleMarksOnPage}</strong> marks on
                  canonical p.{canonicalPage}
                </span>

                {/* 1-Click Page Clef & Key Signature Selector (Admin Beta Only) */}
                {noteRecognitionActive && currentNotation && currentNotation.staves.length > 0 && (
                  <>
                    <span>·</span>
                    <div className="inline-flex items-center gap-1 bg-stone-900/90 border border-stone-700/80 rounded-lg px-1.5 py-0.5">
                      <select
                        aria-label="Page clef"
                        value={staffContexts[0]?.clef ?? defaultClef}
                        onChange={(ev) => {
                          const nextClef = ev.target.value as PdfClefType;
                          setStaffOverridesByPage((prev) => {
                            const pageMap = { ...(prev[currentPage] ?? {}) };
                            for (const st of currentNotation.staves) {
                              pageMap[st.index] = { ...(pageMap[st.index] ?? {}), clef: nextClef };
                            }
                            return { ...prev, [currentPage]: pageMap };
                          });
                        }}
                        className="bg-transparent text-[#e3c27d] font-semibold text-[11px] focus:outline-none cursor-pointer"
                      >
                        <option value="bass" className="bg-stone-900">𝄢 Bass</option>
                        <option value="tenor" className="bg-stone-900">𝄡 Tenor</option>
                        <option value="alto" className="bg-stone-900">𝄡 Alto</option>
                        <option value="treble" className="bg-stone-900">𝄞 Treble</option>
                      </select>
                      <span className="text-stone-600">|</span>
                      <select
                        aria-label="Page key signature"
                        value={staffContexts[0]?.keyFifths ?? defaultKeyFifths}
                        onChange={(ev) => {
                          const nextFifths = Number(ev.target.value);
                          setStaffOverridesByPage((prev) => {
                            const pageMap = { ...(prev[currentPage] ?? {}) };
                            for (const st of currentNotation.staves) {
                              pageMap[st.index] = {
                                ...(pageMap[st.index] ?? {}),
                                keyFifths: nextFifths,
                              };
                            }
                            return { ...prev, [currentPage]: pageMap };
                          });
                        }}
                        className="bg-transparent text-stone-200 font-mono text-[10.5px] focus:outline-none cursor-pointer"
                      >
                        {KEY_SIGNATURE_OPTIONS.map((opt) => (
                          <option key={opt.fifths} value={opt.fifths} className="bg-stone-900">
                            {opt.badge} · {opt.label.split(" (")[0]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <span className="hidden lg:inline text-stone-500">
                  {noteRecognitionActive
                    ? "· G Gesture · F Suggest · A Audio · Alt+↑/↓ Nudge Pitch"
                    : "· G Gesture · W Sweep ⊓∨ · S Slur · M Mask · V Select/Dup (⌘D) · ⌘Z Undo"}
                </span>
              </div>

              {/* Floating Emerald Cello Suggestions Bar (Admin Beta Only) */}
              {noteRecognitionActive && (activeGhostSuggestions.length > 0 || aiReadingPassage) && (
                <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 rounded-xl bg-[#111e18]/95 border border-emerald-700/60 shadow-lg text-xs">
                  <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                    {aiReadingPassage ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#e3c27d]" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" />
                    )}
                    {aiReadingPassage
                      ? "AI Vision verifying passage..."
                      : `${activeGhostSuggestions.length} cello suggestion${activeGhostSuggestions.length === 1 ? "" : "s"}`}
                  </span>
                  <span className="text-stone-500">·</span>
                  <button
                    type="button"
                    disabled={aiReadingPassage}
                    onClick={handleAiVerifyPassage}
                    title="Send ONLY this cropped passage to AI Vision to verify pitches, accidentals, slurs & filter non-notes"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-950/80 hover:bg-amber-900/80 border border-amber-600/70 text-[#e3c27d] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {aiReadingPassage ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    AI Verify Passage
                  </button>
                  {activeGhostSuggestions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleAcceptAllSuggestions}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      Accept All ({activeGhostSuggestions.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLearnFromPage}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-[#e3c27d] text-[11px] font-medium cursor-pointer"
                    title="Adapt your personal cello profile from your manual fingerings on this page"
                  >
                    <Brain className="w-3 h-3" />
                    Learn
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSuggestions}
                    className="px-2 py-1 rounded-lg bg-stone-900 hover:bg-stone-800 text-stone-400 hover:text-stone-200 text-[11px] cursor-pointer"
                  >
                    Hide
                  </button>
                </div>
              )}

              <div
                className="relative select-none"
                style={{ width: canvasDims.w, height: canvasDims.h }}
              >
                <div
                  className="relative shadow-2xl rounded-sm overflow-hidden bg-white"
                  style={{ width: canvasDims.w, height: canvasDims.h }}
                >
                  <canvas
                    ref={canvasRef}
                    style={{ width: canvasDims.w, height: canvasDims.h }}
                    className="block"
                  />

                  <svg
                    ref={svgRef}
                    width={canvasDims.w}
                    height={canvasDims.h}
                    viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                    onPointerDown={handleOverlayPointerDown}
                    onPointerMove={handleOverlayPointerMove}
                    onPointerUp={handleOverlayPointerUp}
                    onPointerLeave={() => {
                      if (!gestureDrag && !draftSlur && !draftStroke && !draftSpanner && !sweepState) {
                        setHoveredSnapNote(null);
                      }
                    }}
                    className={`absolute inset-0 ${annotating ? "touch-none" : "pointer-events-none"}`}
                    style={{
                      cursor:
                        tool === "select"
                          ? "default"
                          : tool === "eraser"
                            ? "not-allowed"
                            : "crosshair",
                    }}
                  >
                    {/* Pass 1 (Bottom): Whiteout Masking Tape — ALWAYS underneath new markings! */}
                    {visibleLayerBuckets.map(({ key, fallback, marks, fixed }) => (
                      <g key={`whiteout-${key}`} data-export="keep">
                        {marks
                          .filter(({ mark }) => mark.type === "whiteout")
                          .map(({ mark }) => renderMarkSvg(mark, fallback, key, { fixed }))}
                      </g>
                    ))}

                    {/* Pass 2 (Foreground): Freehand Strokes & Musical Marks */}
                    {visibleLayerBuckets.map(({ key, fallback, strokes, marks, ink, fixed }) => (
                      // While checking a photo, only its own pencil is on the page
                      <g key={`fg-${key}`} data-export="keep" opacity={pencil.active ? 0 : overlayOpacity}>
                        {strokes.map((st) => renderStrokeSvg(st, key, ink))}
                        {marks
                          .filter(({ mark }) => mark.type !== "whiteout")
                          .map(({ mark, look }) =>
                            look === "erased"
                              ? renderErasedSvg(mark, key)
                              : renderMarkSvg(mark, fallback, key, { ink: look === "added" ? ADDED : ink, fixed })
                          )}
                      </g>
                    ))}

                    <CleanupOverlay state={cleanup} W={SVG_W} H={SVG_H} />

                    {/* Pass 3: Algorithmic Cello Ghost Fingering Suggestions (Click 1 to Accept!) */}
                    {activeGhostSuggestions.length > 0 && (
                      <g>
                        {activeGhostSuggestions.map((item) => {
                          const gx = item.x * SVG_W;
                          const gy = item.y * SVG_H;
                          const s = markScale;
                          const isHovered = hoveredGhostId === item.note.id;
                          return (
                            <g
                              key={`ghost-${item.note.id}`}
                              transform={`translate(${gx}, ${gy})`}
                              style={{ cursor: "pointer" }}
                              onPointerDown={(ev) => ev.stopPropagation()}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                handleAcceptSingleSuggestion(item.suggestion, item.note);
                              }}
                              onMouseEnter={() => setHoveredGhostId(item.note.id)}
                              onMouseLeave={() =>
                                setHoveredGhostId((prev) =>
                                  prev === item.note.id ? null : prev
                                )
                              }
                            >
                              <rect
                                x={-9 * s}
                                y={-9.5 * s}
                                width={18 * s}
                                height={19 * s}
                                rx={5 * s}
                                fill={isHovered ? "rgba(16, 185, 129, 0.28)" : "rgba(16, 185, 129, 0.14)"}
                                stroke={isHovered ? "#059669" : "rgba(16, 185, 129, 0.55)"}
                                strokeWidth={isHovered ? 1.5 : 0.9}
                                strokeDasharray={isHovered ? undefined : "2.5 2"}
                              />
                              <text
                                x={0}
                                y={0.5}
                                fill="#047857"
                                fontSize={12.5 * s}
                                fontWeight={800}
                                textAnchor="middle"
                                dominantBaseline="central"
                                fontFamily={markFont}
                                style={{
                                  paintOrder: "stroke",
                                  stroke: "#ffffff",
                                  strokeWidth: 2.6,
                                }}
                              >
                                {item.suggestion.finger}
                              </text>
                              {item.suggestion.showStringHint && (
                                <text
                                  x={0}
                                  y={-12 * s}
                                  fill="#059669"
                                  fontSize={8.5 * s}
                                  fontWeight={800}
                                  textAnchor="middle"
                                  dominantBaseline="central"
                                  fontFamily="Georgia, serif"
                                  style={{
                                    paintOrder: "stroke",
                                    stroke: "#ffffff",
                                    strokeWidth: 2.2,
                                  }}
                                >
                                  {item.suggestion.stringName}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </g>
                    )}

                    {/* Active Passage Selection Drag Box for Fingering Suggestions */}
                    {suggestDragBox && (
                      <rect
                        x={Math.min(suggestDragBox.x, suggestDragBox.x2) * SVG_W}
                        y={Math.min(suggestDragBox.y, suggestDragBox.y2) * SVG_H}
                        width={Math.abs(suggestDragBox.x2 - suggestDragBox.x) * SVG_W}
                        height={Math.abs(suggestDragBox.y2 - suggestDragBox.y) * SVG_H}
                        fill="rgba(16, 185, 129, 0.16)"
                        stroke="#10b981"
                        strokeWidth={1.8}
                        strokeDasharray="6 3"
                        className="pointer-events-none"
                      />
                    )}

                    {/* Active Sweep Trail + Live Counter/Next Badge */}
                    {sweepState && sweepState.trail.length > 1 && (
                      <g className="pointer-events-none">
                        <path
                          d={sweepState.trail
                            .map(
                              ([x, y], i) =>
                                `${i === 0 ? "M" : "L"} ${(x * SVG_W).toFixed(1)} ${(y * SVG_H).toFixed(1)}`
                            )
                            .join(" ")}
                          fill="none"
                          stroke={sweepState.mode === "flip" ? "#f59e0b" : "#d4af6a"}
                          strokeWidth={3.2}
                          strokeOpacity={0.6}
                          strokeLinecap="round"
                          strokeDasharray="6 4"
                        />
                        <g
                          transform={`translate(${sweepState.cursor[0] * SVG_W + 14}, ${sweepState.cursor[1] * SVG_H - 18})`}
                        >
                          <rect
                            x={0}
                            y={-11}
                            width={sweepState.mode === "flip" ? 86 : 64}
                            height={20}
                            rx={6}
                            fill="#1a1816"
                            fillOpacity={0.92}
                            stroke="#d4af6a"
                            strokeWidth={1}
                          />
                          <text
                            x={sweepState.mode === "flip" ? 43 : 32}
                            y={-0.5}
                            fill="#e3c27d"
                            fontSize={10.5}
                            fontWeight={700}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontFamily="ui-monospace, monospace"
                          >
                            {sweepState.mode === "flip"
                              ? `Flipped: ${sweepState.flippedCount}`
                              : `Next: ${sweepState.nextBow === "down_bow" ? "⊓" : "∨"}`}
                          </text>
                        </g>
                      </g>
                    )}

                    {/* Active Marquee Selection Box */}
                    {marqueeBox && (
                      <rect
                        x={Math.min(marqueeBox.x, marqueeBox.x2) * SVG_W}
                        y={Math.min(marqueeBox.y, marqueeBox.y2) * SVG_H}
                        width={Math.abs(marqueeBox.x2 - marqueeBox.x) * SVG_W}
                        height={Math.abs(marqueeBox.y2 - marqueeBox.y) * SVG_H}
                        fill="rgba(212, 175, 106, 0.14)"
                        stroke="#d4af6a"
                        strokeWidth={1.5}
                        strokeDasharray="5 3"
                        className="pointer-events-none"
                      />
                    )}

                    {/* Active Draft Slur */}
                    {draftSlur &&
                      renderMarkSvg(
                        {
                          id: "draft-slur",
                          type: "slur",
                          x: draftSlur.x,
                          y: draftSlur.y,
                          x2: draftSlur.x2,
                          y2: draftSlur.y2,
                          curveHeight: -0.022,
                          color: inkColor,
                        },
                        inkColor,
                        "scratch"
                      )}

                    {/* Active Draft Spanner / Whiteout / Cut Box */}
                    {draftSpanner &&
                      renderMarkSvg(
                        {
                          id: "draft-spanner",
                          type: draftSpanner.type,
                          x: draftSpanner.x,
                          y: draftSpanner.y,
                          x2: draftSpanner.x2,
                          y2: draftSpanner.y2,
                          text: draftSpanner.text,
                          color: newMarkColor(draftSpanner.type, markStyle, inkColor),
                        },
                        inkColor,
                        "scratch"
                      )}

                    {/* Active Draft Freehand Stroke */}
                    {draftStroke && renderStrokeSvg(draftStroke, "scratch")}

                    {/* Live Ghost Mark Preview at exact snapped landing spot while dragging Quick Gesture */}
                    {gestureDrag &&
                      (() => {
                        const dx = gestureDrag.curClientX - gestureDrag.startClientX;
                        const dy = gestureDrag.curClientY - gestureDrag.startClientY;
                        const gp = resolvePdfGesture(gestureProfile, dx, dy);
                        if (!gp.active) return null;
                        const targetPos = computeSnappedPlacement(
                          gestureDrag.nx,
                          gestureDrag.ny,
                          gestureDrag.snappedNote,
                          gp.placement
                        );
                        return (
                          <g className="pointer-events-none" opacity={0.62}>
                            <line
                              x1={gestureDrag.nx * SVG_W}
                              y1={gestureDrag.ny * SVG_H}
                              x2={targetPos.x * SVG_W}
                              y2={targetPos.y * SVG_H}
                              stroke="#d4af6a"
                              strokeWidth={1.2}
                              strokeDasharray="3 3"
                            />
                            {renderMarkSvg(
                              {
                                id: "gesture-ghost",
                                type: gp.markType,
                                x: targetPos.x,
                                y: targetPos.y,
                                text:
                                  gp.markType === "down_bow" || gp.markType === "up_bow"
                                    ? undefined
                                    : gp.symbol,
                                color: newMarkColor(gp.markType, markStyle, inkColor),
                                scale: 1,
                              },
                              newMarkColor(gp.markType, markStyle, inkColor),
                              "scratch"
                            )}
                          </g>
                        );
                      })()}
                  </svg>

                  {/* Phase 20: Stamped Boxed Rehearsal Letters & Section Badges on this PDF Page */}
                  {currentPageScoreLandmarks.length > 0 && (
                    <div className="pointer-events-none absolute inset-0 z-20">
                      {currentPageScoreLandmarks.map(({ stamp, landmark }) => {
                        const isActive =
                          globalPlayer.track?.workId === workId &&
                          globalPlayer.activeLandmark?.id === landmark.id;
                        return (
                          <button
                            key={stamp.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleJumpToLandmarkInScore(landmark);
                            }}
                            style={{
                              left: `${stamp.x_ratio * 100}%`,
                              top: `${stamp.y_ratio * 100}%`,
                            }}
                            title={`Jump audio to ${
                              landmark.rehearsal_mark ? `[${landmark.rehearsal_mark}] ` : ""
                            }${landmark.label}`}
                            className={`pointer-events-auto -translate-x-1/2 -translate-y-1/2 absolute inline-flex items-center gap-1 px-1.5 py-0.5 rounded border-2 font-serif text-[11px] font-bold shadow-md transition cursor-pointer ${
                              isActive
                                ? "bg-emerald-600 border-emerald-200 text-white ring-4 ring-emerald-400/40 scale-110"
                                : "bg-stone-950/90 border-amber-400 text-amber-200 hover:bg-amber-500 hover:text-stone-950 hover:border-amber-200"
                            }`}
                          >
                            {landmark.rehearsal_mark ? (
                              <span className="font-mono tracking-tight">
                                {landmark.rehearsal_mark}
                              </span>
                            ) : (
                              <Play className="w-2.5 h-2.5 fill-current" />
                            )}
                            <span className="max-w-[96px] truncate font-sans font-semibold text-[10px]">
                              {landmark.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <BarMapPageOverlay
                    state={barMap}
                    canonicalPage={canonicalPage}
                    pick={
                      compare && !annotating && !pencil.active
                        ? (() => {
                            const from = barMap.shownMovement === compare.movement ? barMap.measures.findIndex((m) => m.n === compare.at) : -1;
                            return {
                              from,
                              to: from < 0 ? -1 : from + compare.count - 1,
                              onPick: (bar: number) =>
                                setCompare({ ...compare, movement: barMap.shownMovement, at: barMap.measures[bar]?.n ?? "1" }),
                            };
                          })()
                        : null
                    }
                  />
                  <PencilOverlay
                    state={pencil}
                    W={SVG_W}
                    H={SVG_H}
                    place={mapPoint}
                    draw={(mark, color) => renderMarkSvg(mark, color, "scratch", { ink: color, fixed: true })}
                    ink={inkOfLayer(pencil.target)}
                  />

                  {/* Click-to-Place Capture Overlay when Stamping a Rehearsal Letter */}
                  {stampingLandmarkId !== null && (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        if (rect.width <= 0 || rect.height <= 0) return;
                        const xRatio = Math.max(
                          0.02,
                          Math.min(0.98, (e.clientX - rect.left) / rect.width)
                        );
                        const yRatio = Math.max(
                          0.02,
                          Math.min(0.98, (e.clientY - rect.top) / rect.height)
                        );
                        void handleStampLandmarkAtPoint(xRatio, yRatio);
                      }}
                      className="absolute inset-0 z-30 cursor-crosshair bg-amber-500/5 ring-2 ring-inset ring-amber-400/60"
                    />
                  )}
                </div>

                {/* Per-Staff Left-Margin Clef / Key / Suggest Chips (Admin Beta Only) */}
                {noteRecognitionActive &&
                  snapToNote &&
                  currentNotation &&
                  currentNotation.staves.length > 0 &&
                  !gestureDrag &&
                  !sweepState && (
                    <div className="pointer-events-none absolute inset-0 z-20">
                      {currentNotation.staves.map((st) => {
                        const ctx = staffContexts[st.index] ?? {
                          clef: defaultClef,
                          keyFifths: defaultKeyFifths,
                        };
                        const clefMeta = CLEF_META[ctx.clef];
                        const midYPct = ((st.topY + st.bottomY) / 2) * 100;
                        const isOpenChip = editingStaffChip === st.index;
                        const isStaffOverridden = Boolean(
                          staffOverridesByPage[currentPage]?.[st.index]
                        );
                        return (
                          <div
                            key={`staff-chip-${st.index}`}
                            style={{ top: `${midYPct}%`, left: 4 }}
                            className="pointer-events-auto absolute -translate-y-1/2 flex items-center gap-0.5 group"
                          >
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setEditingStaffChip((prev) =>
                                  prev === st.index ? null : st.index
                                );
                              }}
                              title={`Staff ${st.index + 1}: ${clefMeta.label} · Key ${formatKeyBadge(ctx.keyFifths)} (Click to override clef or key)`}
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold shadow border transition-all cursor-pointer ${
                                isOpenChip || isStaffOverridden
                                  ? "bg-[#1a1714]/95 border-[#d4af6a]/80 text-[#e3c27d] opacity-95"
                                  : "bg-[#1a1714]/75 border-stone-700/70 text-stone-300 opacity-35 hover:opacity-100 hover:border-[#d4af6a]/70"
                              }`}
                            >
                              <span className="text-[11px] leading-none">{clefMeta.symbol}</span>
                              {(st.index === 0 || isStaffOverridden || isOpenChip) && (
                                <span className="font-mono text-[9px] opacity-90">
                                  {formatKeyBadge(ctx.keyFifths)}
                                </span>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                handleSuggestStaff(st.index);
                              }}
                              title={`Suggest cello fingerings for Staff ${st.index + 1}`}
                              className="p-0.5 rounded-md bg-[#112019]/90 border border-emerald-700/70 text-emerald-300 opacity-0 group-hover:opacity-100 hover:bg-emerald-700 hover:text-white transition-all cursor-pointer shadow"
                            >
                              <Wand2 className="w-2.5 h-2.5" />
                            </button>

                            {/* Inline Clef & Key Override Popover */}
                            {isOpenChip && (
                              <div
                                onClick={(ev) => ev.stopPropagation()}
                                className="absolute left-full top-1/2 -translate-y-1/2 ml-1.5 z-50 w-56 rounded-xl bg-[#191613]/95 backdrop-blur-md border border-stone-700 shadow-2xl p-2.5 space-y-2.5 text-[11px] text-stone-200"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#e3c27d]">
                                    Staff {st.index + 1} · Clef &amp; Key
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setEditingStaffChip(null)}
                                    className="text-stone-400 hover:text-stone-100 cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>

                                <div className="grid grid-cols-4 gap-1">
                                  {(["bass", "tenor", "alto", "treble"] as PdfClefType[]).map(
                                    (cKey) => (
                                      <button
                                        key={cKey}
                                        type="button"
                                        onClick={() =>
                                          handleUpdateStaffMusic(st.index, { clef: cKey })
                                        }
                                        className={`py-1 px-1 rounded-md border text-center cursor-pointer transition-colors ${
                                          ctx.clef === cKey
                                            ? "bg-[#d4af6a] border-[#d4af6a] text-stone-950 font-bold"
                                            : "bg-stone-900 border-stone-700 hover:border-stone-500 text-stone-300"
                                        }`}
                                      >
                                        <div className="text-xs leading-none">
                                          {CLEF_META[cKey].symbol}
                                        </div>
                                        <div className="text-[9px] mt-0.5">
                                          {CLEF_META[cKey].short}
                                        </div>
                                      </button>
                                    )
                                  )}
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[10px] text-stone-400 block">
                                    Key Signature
                                  </label>
                                  <select
                                    value={ctx.keyFifths}
                                    onChange={(ev) =>
                                      handleUpdateStaffMusic(st.index, {
                                        keyFifths: Number(ev.target.value),
                                      })
                                    }
                                    className="w-full px-2 py-1 rounded-md bg-stone-900 border border-stone-700 text-[11px] text-stone-100"
                                  >
                                    {KEY_SIGNATURE_OPTIONS.map((opt) => (
                                      <option key={opt.fifths} value={opt.fifths}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <label className="flex items-center gap-1.5 text-[10px] text-stone-400 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={applyStaffBelow}
                                    onChange={(ev) => setApplyStaffBelow(ev.target.checked)}
                                    className="accent-[#d4af6a]"
                                  />
                                  <span>Apply to this staff &amp; staves below</span>
                                </label>

                                <button
                                  type="button"
                                  onClick={() => handleSuggestStaff(st.index)}
                                  className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  <Wand2 className="w-3 h-3" />
                                  Suggest Fingerings (Staff {st.index + 1})
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                {/* Hovered Ghost Fingering Pedagogical Rationale Tooltip (Admin Beta Only) */}
                {noteRecognitionActive &&
                  hoveredGhostId &&
                  (() => {
                    const hit = activeGhostSuggestions.find(
                      (g) => g.note.id === hoveredGhostId
                    );
                    if (!hit) return null;
                    return (
                      <div
                        style={{
                          left: `${hit.x * 100}%`,
                          top: `${Math.max(3, hit.y * 100 - 3.5)}%`,
                        }}
                        className="pointer-events-none absolute z-40 -translate-x-1/2 -translate-y-full px-2.5 py-1.5 rounded-lg bg-[#101c16]/95 border border-emerald-600/70 shadow-xl whitespace-nowrap text-[10.5px] text-stone-100 space-y-0.5"
                      >
                        <div className="flex items-center gap-1.5 font-semibold">
                          <span className="font-mono text-[#e3c27d]">{hit.pitchName}</span>
                          <span className="text-stone-500">→</span>
                          <span className="text-emerald-300">
                            Finger {hit.suggestion.finger} ({hit.suggestion.stringName} string)
                          </span>
                        </div>
                        <div className="text-[10px] text-stone-300">
                          {hit.suggestion.rationale} ·{" "}
                          <span className="text-emerald-400">Click to accept</span>
                        </div>
                      </div>
                    );
                  })()}

                {/* Screen-Pixel Crisp Animated Hover Pulse Reticle (+ Pitch Badge only in Admin Beta) */}
                {hoveredSnapNote &&
                  !gestureDrag &&
                  !sweepState &&
                  (() => {
                    const p = noteRecognitionActive
                      ? pitchesByNoteId[hoveredSnapNote.id]
                      : undefined;
                    const badge = p
                      ? p.aiVerified
                        ? `✦ ${p.pitchName}`
                        : p.pitchName
                      : undefined;
                    return (
                      <NoteHoverPulseReticle
                        leftPct={hoveredSnapNote.x * 100}
                        topPct={hoveredSnapNote.y * 100}
                        badgeText={badge}
                      />
                    );
                  })()}

                {/* Golden Placement Confirmation Ripple */}
                {dropRipple && (
                  <PlacementRipple
                    key={dropRipple.id}
                    leftPct={dropRipple.leftPct}
                    topPct={dropRipple.topPct}
                    color={dropRipple.color}
                  />
                )}

                {/* Smoked-Glass & Gold Animated Quick Gesture Radial Wheel (+ Pitch Pill only in Admin Beta) */}
                {gestureDrag &&
                  (() => {
                    const dx = gestureDrag.curClientX - gestureDrag.startClientX;
                    const dy = gestureDrag.curClientY - gestureDrag.startClientY;
                    const gp = resolvePdfGesture(gestureProfile, dx, dy);
                    const p =
                      noteRecognitionActive && gestureDrag.snappedNote
                        ? pitchesByNoteId[gestureDrag.snappedNote.id]
                        : undefined;
                    const gesturePitch = p
                      ? p.aiVerified
                        ? `✦ ${p.pitchName}`
                        : p.pitchName
                      : undefined;
                    return (
                      <QuickGestureRadialHud
                        leftPct={gestureDrag.nx * 100}
                        topPct={gestureDrag.ny * 100}
                        profile={gestureProfile}
                        direction={gp.direction}
                        active={gp.active}
                        dx={dx}
                        dy={dy}
                        symbol={gp.symbol}
                        label={gp.label}
                        accentColor={newMarkColor(gp.markType, markStyle, inkColor)}
                        directionColors={
                          gestureProfile === "strings"
                            ? {
                                down: newMarkColor("down_bow", markStyle, inkColor),
                                up: newMarkColor("up_bow", markStyle, inkColor),
                                right: newMarkColor("fingering", markStyle, inkColor),
                                left: newMarkColor("thumb", markStyle, inkColor),
                              }
                            : {
                                down: newMarkColor("text", markStyle, inkColor),
                                up: newMarkColor("text", markStyle, inkColor),
                                right: newMarkColor("fingering", markStyle, inkColor),
                                left: newMarkColor("fingering", markStyle, inkColor),
                              }
                        }
                        fingerStepPx={gestureProfile === "strings" ? 22 : 20}
                        fontFamily={markFont}
                        fingerIndex={gp.fingerIndex}
                        maxFingers={gp.maxFingers}
                        notePitch={gesturePitch}
                      />
                    );
                  })()}
              </div>
            </div>
          )}
        </div>

        {pdfDoc && (
          <>
            {pencil.active ? (
              <div
                className={`absolute inset-x-2 z-30 flex justify-center pointer-events-none ${isPhone ? "bottom-2" : "top-2"}`}
              >
                <div className="pointer-events-auto max-w-full">
                  <PencilBar
                    key={pdfFile?.name ?? "none"}
                    state={pencil}
                    layers={ownedLayers.map((l) => ({ id: l.id, title: l.title }))}
                    defaultTitle={pencilLayerName}
                    signedOut={!accessToken}
                    cannotSave={cannotSavePencil}
                    note={
                      listsPartOnSave && accessToken ? "This IMSLP part is new here, so it is listed in the archive as well." : null
                    }
                    saving={savingPencil}
                    failed={pencilError}
                    ink={inkOfLayer(pencil.target)}
                    onInk={(c) => {
                      const layer = ownedLayers.find((l) => l.id === pencil.target);
                      if (layer) void setInkOfLayer(layer, c);
                      else setNewLayerInk(c);
                    }}
                    onKeepForNow={keepPencilForNow}
                    onRetry={() => void savePencil()}
                    onMove={(t) => void movePencil(t)}
                    onUndo={() => void undoPencil()}
                    onDone={() => void finishPencil()}
                    onAddPhotos={() => photoPickerRef.current?.click()}
                  />
                </div>
              </div>
            ) : annotating ? (
              <div className="absolute top-2 inset-x-2 z-30 flex justify-center pointer-events-none">
                <div className="pointer-events-auto max-w-full flex items-start gap-1.5">
                  <div className="min-w-0">
                    {cleanup.active ? (
                      <CleanupBar
                        state={cleanup}
                        layerName={
                          activeEditLayerId === "scratch"
                            ? "the scratch layer"
                            : `“${ownedLayers.find((l) => l.id === activeEditLayerId)?.title ?? "your layer"}”`
                        }
                      />
                    ) : (
        <ScorePdfToolbar
          floating
          tool={tool}
          onSelectTool={setTool}
          gestureProfile={gestureProfile}
          onChangeGestureProfile={setGestureProfile}
          sweepMode={sweepMode}
          onChangeSweepMode={setSweepMode}
          activeStamp={activeStamp}
          onSelectStamp={setActiveStamp}
          stringSpanLabel={stringSpanLabel}
          onChangeStringSpanLabel={setStringSpanLabel}
          snapToNote={snapToNote}
          onToggleSnap={() => setSnapToNote((v) => !v)}
          detectedNoteCount={currentNotation ? currentNotation.notes.length : null}
          inkColor={inkColor}
          onChangeInkColor={setInkColor}
          markStyle={markStyle}
          onChangeMarkStyle={setMarkStyle}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          activeEditLayerId={activeEditLayerId}
          ownedLayers={ownedLayers.map((l) => ({ id: l.id, title: l.title }))}
          onChangeActiveEditLayer={setActiveEditLayerId}
          canSavePage={activeLayerDirty}
          savingPage={savingPage}
          canonicalPage={canonicalPage}
          unsavedPages={unsavedPages.length}
          onSavePage={handleSaveActivePage}
          selectedCount={selectedMarkIds.size}
          selectedHasBowings={selectedHasBowings}
          onCleanUp={startCleanup}
          onFlipSelectedBowings={handleFlipSelectedBowings}
          onSelectedToPencil={
            activeBucketForSelection.marks.some((m) => m.written && selectedMarkIds.has(m.id))
              ? () =>
                  mutateActivePage((b) => ({
                    ...b,
                    marks: b.marks.map((m) => (m.written && selectedMarkIds.has(m.id) ? withoutSign(toPencil(m)) : m)),
                  }))
              : undefined
          }
          onDuplicateSelected={handleDuplicateSelected}
          onDeleteSelected={handleDeleteSelected}
          noteRecognitionBetaEnabled={noteRecognitionActive}
          audioPitchPreview={audioPitchPreview}
          onToggleAudioPitchPreview={() => setAudioPitchPreview((v) => !v)}
          showWholePageSuggestions={showWholePageSuggestions}
          onToggleWholePageSuggestions={() => {
            setShowWholePageSuggestions((v) => !v);
            setSuggestedNoteIdsByPage((prev) => {
              if (!prev[currentPage]) return prev;
              const next = { ...prev };
              delete next[currentPage];
              return next;
            });
          }}
          activeSuggestionCount={activeGhostSuggestions.length}
          celloPreset={celloPreset}
          learnedSamplesCount={learnedSamplesCount}
          onSelectCelloPreset={handleSelectCelloPreset}
          onAcceptAllSuggestions={handleAcceptAllSuggestions}
          onClearSuggestions={handleClearSuggestions}
          onLearnFromPage={handleLearnFromPage}
          aiReadingPassage={aiReadingPassage}
          canAiVerifySelection={Boolean(
            (suggestedNoteIdsByPage[currentPage]?.size ?? 0) > 0 ||
              (currentNotation?.staves.length ?? 0) > 0
          )}
          onAiVerifyPassage={handleAiVerifyPassage}
        />
                    )}
                  </div>
                  {!cleanup.active && <button
                    type="button"
                    onClick={() => setAnnotating(false)}
                    title="Done: hide the tools"
                    aria-label="Done annotating"
                    className="mt-0.5 h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-full bg-[#1c1915]/95 border border-stone-700 text-stone-300 hover:text-stone-50 shadow-xl cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                  </button>}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAnnotating(true)}
                title="Annotate: bowings, fingerings, pen and more"
                className={`absolute bottom-3 z-30 ${
                  // Step aside from the video when it sits in a bottom corner
                  videoCorner === "br"
                    ? "left-3"
                    : videoCorner === "bl"
                      ? "right-3"
                      : "left-3 sm:left-1/2 sm:-translate-x-1/2"
                } h-9 inline-flex items-center gap-1.5 pl-3 pr-3.5 rounded-full bg-[#1c1915]/95 border border-stone-700 text-[12px] font-medium text-stone-200 hover:text-stone-50 hover:border-stone-600 shadow-xl cursor-pointer`}
              >
                <PenLine className="w-3.5 h-3.5 text-[#d4af6a]" />
                Annotate
                {activeLayerDirty && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#d4af6a]" aria-label="Unsaved changes" />
                )}
              </button>
            )}
          </>
        )}

        {openVersion && openVersionHere && !busyPage && (
          <div className="absolute inset-x-2 top-2 z-30 flex justify-center pointer-events-none">
            <VersionPill
              version={openVersion}
              latest={photoVersions.get(photoView?.layerId ?? -1)?.[0] === openVersion}
              here={{
                added: openVersionHere.filter((l) => l === "added").length,
                erased: openVersionHere.filter((l) => l === "erased").length,
                first: openVersion.firstPages.includes(canonicalPage),
              }}
              onClose={() => setPhotoView(null)}
            />
          </div>
        )}

        {leaveAsk && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-4">
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="leave-title"
              aria-describedby="leave-text"
              className="w-full max-w-sm rounded-xl border border-stone-700 bg-[#1c1915] p-4 text-sm text-stone-300 shadow-xl"
            >
              <h2 id="leave-title" className="font-serif text-lg text-[#f3efe6]">
                The pencil from your photo isn&apos;t saved
              </h2>
              <p id="leave-text" className="mt-1.5 leading-relaxed">
                {!accessToken
                  ? "Sign in (it opens in a new tab), then come back here. A photo you are still checking saves itself."
                  : (pencilError && `Saving didn't work: ${pencilError}.`) ||
                    cannotSavePencil ||
                    "Finish checking it under Photos, or export the PDF to keep a copy."}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setLeaveAsk(null)}
                  className="h-9 sm:h-8 rounded-md bg-[#d4af6a] px-3 font-semibold text-[#161411] hover:bg-[#e3c27d] cursor-pointer"
                >
                  Stay here
                </button>
                {!accessToken && (
                  <a
                    href="/studio"
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setLeaveAsk(null)}
                    className="inline-flex h-9 sm:h-8 items-center rounded-md border border-stone-700 px-3 hover:bg-white/[0.06] hover:text-stone-100"
                  >
                    Sign in
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => leaveAsk()}
                  className="h-9 sm:h-8 rounded-md px-3 text-stone-400 hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer"
                >
                  Leave without saving
                </button>
              </div>
            </div>
          </div>
        )}

        {(matchToast || statusToast) && (
          <div
            className={`absolute inset-x-2 z-30 flex flex-col items-center gap-1.5 pointer-events-none ${
              // The clean-up bar can wrap to several rows: keep clear of it
              cleanup.active || (pencil.active && !isPhone) ? "bottom-4" : (annotating && pdfDoc) || openVersion ? "top-14" : "top-3"
            }`}
            role="status"
          >
            {matchToast && (
              <ViewerToast tone={matchToast.ok ? "ok" : "warn"} onDismiss={matchToast.ok ? undefined : () => setMatchToast(null)}>
                {matchToast.text}
              </ViewerToast>
            )}
            {statusToast && (
              <ViewerToast tone="info" onDismiss={() => setStatusToast(null)}>
                {statusToast}
              </ViewerToast>
            )}
          </div>
        )}

        {globalPlayer.track && (
          <ScoreViewerVideoTile
            boundsRef={scoreAreaRef}
            bottomInset={annotating && pdfDoc ? 60 : 0}
            onCornerChange={setVideoCorner}
          />
        )}
        </div>
      </div>

      {compare && pdfDoc && !annotating && !pencil.active && !barMap.editing && !barMap.sync && (
        <ComparePanel
          key={workId}
          workId={workId}
          parts={compareParts}
          openFileId={activeScoreFileId}
          openSource={{
            doc: pdfDoc,
            offset: pageOffset,
            fitOf: (page) => matchStatus?.pageMapping?.find((m) => m.clientPage === page)?.transform,
          }}
          openMaps={barMap.maps}
          openName={openPartName ?? "this part"}
          movements={barMap.movementOptions}
          view={compare}
          onView={setCompare}
          playingBar={barMap.isPlaying && barMap.active ? (barMap.measures[barMap.active.index]?.n ?? null) : null}
          marksOn={marksOnPage}
          drawMarks={drawMarksFor}
          isAdmin={isAdmin}
          onMapOpenPart={() => {
            barMap.setMovement(compare.movement);
            barMap.setPanelOpen(true);
          }}
          onOpenPart={(id) => void openPart(id)}
          onOpenOther={() => filePickerRef.current?.click()}
          onClose={() => setCompare(null)}
        />
      )}
      </div>
    </div>
  );
}

/** A small notice floating over the score. */
function ViewerToast({
  children,
  tone,
  onDismiss,
}: {
  children: React.ReactNode;
  tone: "ok" | "warn" | "info";
  onDismiss?: () => void;
}) {
  return (
    <div
      className={`opus-viewer-toast pointer-events-auto max-w-[min(520px,100%)] flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-full border text-[11.5px] shadow-xl backdrop-blur-md ${
        tone === "ok"
          ? "bg-emerald-950/85 border-emerald-700/50 text-emerald-200"
          : tone === "warn"
            ? "bg-amber-950/90 border-amber-700/60 text-amber-100"
            : "bg-stone-900/90 border-stone-700 text-[#e3c27d]"
      }`}
    >
      {tone === "ok" ? (
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
      ) : tone === "warn" ? (
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
      ) : null}
      <span className="min-w-0">{children}</span>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="h-6 w-6 shrink-0 inline-flex items-center justify-center rounded-full opacity-70 hover:opacity-100 hover:bg-white/10 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      ) : (
        <span className="w-1.5" />
      )}
    </div>
  );
}

/** A row in the viewer's top-bar menus. */
function MenuRow({
  children,
  onClick,
  icon,
  hint,
  active = false,
  className = "",
}: {
  children: React.ReactNode;
  onClick: () => void;
  icon?: React.ReactNode;
  hint?: string;
  active?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
        active ? "text-[#e3c27d]" : "text-stone-200"
      } hover:bg-stone-800 ${className}`}
    >
      {icon && <span className="w-4 shrink-0 text-stone-400">{icon}</span>}
      <span className="flex-1 min-w-0 truncate">{children}</span>
      {hint && <span className="shrink-0 font-mono text-[10px] text-stone-500">{hint}</span>}
    </button>
  );
}

/** Draws the page's mark layers (only them) into a transparent PNG of the given size. */
async function overlayToPng(svg: SVGSVGElement, width: number, height: number): Promise<Uint8Array | null> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  // Only the layer groups: no ghost suggestions, hover dots, selection or drafts
  Array.from(clone.children).forEach((el) => {
    if (el.getAttribute("data-export") !== "keep") el.remove();
    else el.removeAttribute("opacity");
  });
  if (!clone.querySelector("*")) return null;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.setAttribute("preserveAspectRatio", "none");
  clone.removeAttribute("style");
  clone.removeAttribute("class");
  // CSS variables don't resolve inside an image: fall back to the next font in the list
  const xml = new XMLSerializer().serializeToString(clone).replace(/var\(--[^)]*\),?\s*/g, "");
  const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

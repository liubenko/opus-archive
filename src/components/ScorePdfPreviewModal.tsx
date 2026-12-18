"use client";

import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BrushCleaning,
  Camera,
  History,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  MoveHorizontal,
  PenLine,
  Rows3,
  SlidersHorizontal,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";
import { CleanupBar, CleanupOverlay, placeMaskPath, usePrintedCleanup, type CleanupMark } from "@/components/ScorePdfCleanup";
import {
  ERASED,
  loadOwnInks,
  shortDate,
  storeOwnInks,
} from "@/components/ScorePdfLayerTools";
import { PencilBar, PencilOverlay, usePencilPhoto, type PencilTarget } from "@/components/ScorePdfPencil";
import {
  asSign,
  inkOf,
  isCurrent,
  moveSign,
  rememberDeleted,
  SAME_SITTING,
  signOf,
  signsIn,
  stampTime,
  toPencil,
  toPrinted,
} from "@/lib/pencil-history";
import {
  dateEdits,
  liveStrokes,
  marksAt,
  momentsOf,
  newsOf,
  strokeAsMark,
  strokesAt,
  tally,
  type MarkChange,
} from "@/lib/mark-history";
import { playChanges } from "@/lib/mark-magic";
import { photoDate } from "@/lib/photo-date";
import { ScoreViewerVideoTile, TILE_SPAN } from "@/components/ScoreViewerVideoTile";
import { OpeningStage, StringPage, writeMarksIn, type Opening } from "@/components/ScoreOpening";
import { ScoreFolderWait } from "@/components/ScoreFolderWait";
import { NowCapsule, ViewerRail, type RailItem, type ViewerPanelId } from "@/components/ScoreViewerChrome";
import {
  CAPSULE,
  FLOAT,
  VButton,
  VFloatBar,
  VFOCUS,
  VIcon,
  VMenu,
  VMenuRow,
  VPanel,
  VRule,
  VSegmented,
  VSep,
  VSwitch,
  WELL,
} from "@/components/ScoreViewerUi";
import { LayersPanel, ViewPanel, type LayerRow, type LayerSetup } from "@/components/ScorePdfLayersPanel";
import {
  BarMapEditDock,
  BarMapPageOverlay,
  BarMapPanel,
  BarMapSyncDock,
  barsOffered,
  toRoman,
  useScorePdfBarMap,
} from "@/components/ScorePdfBarMap";
import { findScore } from "@/lib/find-score";
import { savePdfToLocalVault } from "@/lib/pdf-local-vault";
import { sizeText } from "@/lib/score-space";
import { notationInEdition, rememberPdfFit } from "@/lib/pdf-fit";
import { partLabel, partNameFromFile, partRank, partTitle } from "@/lib/score-parts";
import type { ScoreBarMapRow } from "@/lib/score-bar-map";
import {
  barFinder,
  ComparePanel,
  usePartMaps,
  type CompareDesk,
  type ComparePart,
  type ComparePen,
  type CompareView,
  type Crop,
  type LayerKey,
  type MarkSpot,
  type PlacePoint,
} from "@/components/ScorePdfCompare";
import {
  ChangeList,
  HistoryPanel,
  HistoryStrip,
  LitDefs,
  LitMark,
  SamePhotoAsk,
  stopName,
  type HistoryMap,
  type HistoryStop,
  type KnownPhoto,
  type PlacedChange,
} from "@/components/ScoreHistory";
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
  type SelectedPencil,
} from "@/components/ScorePdfToolbar";
import type { BowSign } from "@/lib/pencil-signs";
import {
  NoteHoverPulseReticle,
  PlacementRipple,
  QuickGestureRadialHud,
} from "@/components/QuickGestureRadialHud";
import {
  DEFAULT_HIGHLIGHTER,
  DEFAULT_MARK_STYLE,
  DYNAMIC_FONT_FAMILY,
  HIGHLIGHTER_INKS,
  STROKE_WIDTHS,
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
  /** A layer that was just made for this part: the viewer opens ready to write on it */
  startLayerId?: number | null;
  layers: PreviewLayerItem[];
  /** The list of layers is still being read */
  layersLoading?: boolean;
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

/** Keys that pick a tool while writing */
const TOOL_KEYS: Record<string, PdfToolMode> = {
  v: "select",
  p: "pen",
  h: "highlighter",
  e: "eraser",
  g: "gesture",
  w: "sweep_bow",
  s: "slur",
  m: "whiteout",
};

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

/** Where the pen is: the open page, or the same line of another part in Compare */
interface Surface extends Omit<CompareDesk, "fileId" | "mid" | "toScreen"> {
  /** null = the open page */
  fileId: number | null;
  /** Middle of the line it is on, where only one line is shown */
  mid?: number;
  layerKey: LayerKey;
}

/** A layer that is made when its first marks are saved */
function blankLayer(file: ScoreFile, userId: string | null): PreviewLayerItem {
  const now = new Date(0).toISOString();
  return {
    id: -file.id,
    score_file_id: file.id,
    work_id: file.work_id,
    owner_user_id: userId,
    author_name: "You",
    author_role: null,
    title: `My markings, ${partLabel(file)}`,
    description: null,
    layer_type: "mixed",
    instrument: file.part_name,
    tradition_tag: null,
    visibility: "private",
    ensemble_id: null,
    share_code: null,
    parent_layer_id: null,
    version: 1,
    page_count_annotated: 0,
    mark_count: 0,
    upvotes: 0,
    fork_count: 0,
    is_locked: false,
    coordinate_space: "cropbox_norm",
    color: null,
    created_at: now,
    updated_at: now,
    score_files: file,
  };
}

const hasContent = (pages?: Record<number, PageDataBucket>) =>
  Object.values(pages ?? {}).some((b) => b.marks.length > 0 || b.strokes.length > 0);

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

const NO_CHANGES: ReadonlyMap<number, MarkChange[]> = new Map();
const NO_MAPS: Record<number, ScoreBarMapRow> = {};

/** When each part was last open on this device */
const SEEN_STORE = "opus_parts_seen_v1";
function loadPartsSeen(): Record<number, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SEEN_STORE) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === "number"));
  } catch {
    return {};
  }
}
function storePartsSeen(ids: number[]) {
  if (!ids.length) return;
  try {
    const now = Date.now();
    window.localStorage.setItem(SEEN_STORE, JSON.stringify({ ...loadPartsSeen(), ...Object.fromEntries(ids.map((id) => [id, now])) }));
  } catch {
    /* storage full or blocked: nothing will be called new */
  }
}

/** A spot on this copy of a page, as the edition counts it */
function unplace(fit: PageAlignmentMapping["transform"], x: number, y: number): [number, number] {
  const r = (v: number) => Number(v.toFixed(4));
  return fit ? [r((x - fit.offsetX) / fit.scaleX), r((y - fit.offsetY) / fit.scaleY)] : [r(x), r(y)];
}

/** Moves a spot up or down until it is clear of print */
function clearOfInk(on: Surface, x: number, y: number, way: "up" | "down", step: number): number {
  const [px, py] = on.place(x, y);
  const tall = on.place(0, 1)[1] - on.place(0, 0)[1];
  const clear = avoidCanvasInk(on.canvas, px, py, way, step * tall, 2);
  return clear === py ? y : y + (clear - py) / tall;
}

export function ScorePdfPreviewModal({
  isOpen,
  onClose,
  workId,
  workTitle,
  workKeySignature,
  initialFile,
  targetPartContext,
  startLayerId = null,
  layers: savedLayers,
  layersLoading = false,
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
  // ---- The opening: what plays from the drop until the page is in place ----
  const [opening, setOpening] = useState<Opening | null>(null);
  const openingRef = useRef(opening);
  openingRef.current = opening;
  const [openingStep, setOpeningStep] = useState("Reading the file");
  /** The first page, small, as soon as it is read */
  const [firstPage, setFirstPage] = useState<HTMLCanvasElement | null>(null);
  /** The page as drawn for the viewer; null while it is being drawn */
  const [drawnPage, setDrawnPage] = useState<HTMLCanvasElement | null>(null);
  const emptyPageRef = useRef<HTMLButtonElement | null>(null);
  const dragAtRef = useRef<{ x: number; y: number } | null>(null);
  const droppedAtRef = useRef<{ x: number; y: number } | null>(null);
  const pageBoxRef = useRef<HTMLDivElement | null>(null);
  /** The marks still have to write themselves in; they may arrive a little after the page */
  const marksDueRef = useRef<"no" | "waiting" | number>("no");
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
  const layerPagesRef = useRef(layerPagesById);
  layerPagesRef.current = layerPagesById;

  /** Layers made here a moment ago; the list from the server follows */
  const [madeLayers, setMadeLayers] = useState<PreviewLayerItem[]>([]);
  const [deletedLayers, setDeletedLayers] = useState<ReadonlySet<number>>(new Set());
  /** The form for a new layer, under Layers */
  const [addingLayer, setAddingLayer] = useState(false);
  const isMine = useCallback(
    (l: ScoreLayer) => l.id < 0 || Boolean(userId && l.owner_user_id === userId),
    [userId]
  );
  const knownFiles = useMemo(() => {
    const open = matchStatus?.matched ? matchStatus.scoreFile : undefined;
    return open && !scoreFiles.some((f) => f.id === open.id) ? [...scoreFiles, open] : scoreFiles;
  }, [scoreFiles, matchStatus]);
  const storedLayers = useMemo(
    () => [...savedLayers, ...madeLayers.filter((m) => !savedLayers.some((l) => l.id === m.id))].filter((l) => !deletedLayers.has(l.id)),
    [savedLayers, madeLayers, deletedLayers]
  );
  // A part nobody here has a layer on gets an empty one to write on. It is stored with its first marks
  const blankFor = knownFiles
    .filter((f) => hasContent(layerPagesById[-f.id]) || !storedLayers.some((l) => l.score_file_id === f.id && isMine(l)))
    .map((f) => f.id)
    .join(",");
  const layers = useMemo(() => {
    const ids = new Set(blankFor ? blankFor.split(",").map(Number) : []);
    return [...storedLayers, ...knownFiles.filter((f) => ids.has(f.id)).map((f) => blankLayer(f, userId))];
  }, [storedLayers, blankFor, knownFiles, userId]);

  // Visual tuning & Window mode
  const [overlayOpacity, setOverlayOpacity] = useState(0.95);
  const [markScale, setMarkScale] = useState(1.0);
  /** The one panel open beside the page */
  const [panel, setPanel] = useState<ViewerPanelId | null>(null);
  // Places in the frame the writing tools draw into
  const [capsuleSlot, setCapsuleSlot] = useState<HTMLElement | null>(null);
  const [optionsSlot, setOptionsSlot] = useState<HTMLElement | null>(null);
  const [flyoutOpen, setFlyoutOpen] = useState(false);
  /** The bar at the foot of the page: its height, and whether the video has to step over it */
  const [footEl, setFootEl] = useState<HTMLElement | null>(null);
  const [foot, setFoot] = useState({ h: 0, tight: false });
  // Real browser full screen (the whole page, so the docked video stays visible)
  const [isFullscreen, setIsFullscreenState] = useState(false);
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

  // Phase 20: Score-Synced Rehearsal Letters, Form Landmarks & Auto-Turning Follower
  const globalPlayer = useGlobalPlayer();
  const [workLandmarks, setWorkLandmarks] = useState<WorkLandmark[]>([]);
  const [scoreFileLandmarks, setScoreFileLandmarks] = useState<ScoreFileLandmark[]>([]);
  const [autoFollowScore, setAutoFollowScore] = useState(true);

  // Top bar menus (one open at a time) and read / annotate mode
  const [openBarMenu, setOpenBarMenu] = useState<"jump" | "zoom" | "more" | "write" | null>(null);
  const jumpMenuRef = useRef<HTMLDivElement | null>(null);
  const zoomMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!openBarMenu) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if ([jumpMenuRef, zoomMenuRef, moreMenuRef].some((r) => r.current?.contains(t))) return;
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
  /** Checking what a photo added; mirrors `pencil.active`, which is known further down */
  const [checkingPhoto, setCheckingPhoto] = useState(false);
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
  useEffect(() => {
    if (!showStampMenu) return;
    const onDown = (e: PointerEvent) => {
      if (!moreMenuRef.current?.contains(e.target as Node)) setShowStampMenu(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [showStampMenu]);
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
  const [markerColor, setMarkerColor] = useState(DEFAULT_HIGHLIGHTER);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("opus_viewer_highlighter_v1");
      if (HIGHLIGHTER_INKS.some((c) => c.hex === saved)) setMarkerColor(saved as string);
    } catch {
      /* ignore */
    }
  }, []);
  const [strokeWidths, setStrokeWidths] = useState({ pen: STROKE_WIDTHS.pen.initial, highlighter: STROKE_WIDTHS.highlighter.initial });
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("opus_viewer_stroke_widths_v1") ?? "{}") as Record<string, unknown>;
      const read = (t: "pen" | "highlighter") => {
        const w = saved[t];
        return typeof w === "number" && w >= STROKE_WIDTHS[t].min && w <= STROKE_WIDTHS[t].max ? w : STROKE_WIDTHS[t].initial;
      };
      setStrokeWidths({ pen: read("pen"), highlighter: read("highlighter") });
    } catch {
      /* ignore */
    }
  }, []);
  const changeStrokeWidth = (t: "pen" | "highlighter", w: number) => {
    const next = { ...strokeWidths, [t]: w };
    setStrokeWidths(next);
    try {
      window.localStorage.setItem("opus_viewer_stroke_widths_v1", JSON.stringify(next));
    } catch {
      /* remembered for this visit only */
    }
  };
  const changeMarkerColor = (hex: string) => {
    setMarkerColor(hex);
    try {
      window.localStorage.setItem("opus_viewer_highlighter_v1", hex);
    } catch {
      /* remembered for this visit only */
    }
  };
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
  const heldLayerRef = useRef<number | "scratch">(activeEditLayerId);
  heldLayerRef.current = activeEditLayerId;
  const [scratchPages, setScratchPages] = useState<Record<number, PageDataBucket>>({});
  const [dirtyPages, setDirtyPages] = useState<Set<string>>(new Set());
  /** The pages stored last: newer than a copy of the layer that was asked for before them */
  const sentPagesRef = useRef<{ layerId: number; pages: Record<number, PageDataBucket>; at: number } | null>(null);
  const dirtyPagesRef = useRef(dirtyPages);
  dirtyPagesRef.current = dirtyPages;
  /** The pages as they are stored, by layer: what edits are dated against */
  const storedPagesRef = useRef<Record<number, Record<number, PageDataBucket>>>({});
  /** A page ready to be stored, with the time on everything that was changed in the app */
  const dated = (layerId: number, page: number, b: PageDataBucket, reread?: string[]): PageDataBucket => {
    const pages = layerId < 0 ? {} : storedPagesRef.current[layerId];
    // Not known how it was before: rather no dates than wrong ones
    if (!pages) return b;
    return { ...b, ...dateEdits(pages[page] ?? { marks: [], strokes: [] }, b, new Date().toISOString(), reread) };
  };
  const rememberStored = (layerId: number, pages: Iterable<[number, PageDataBucket]>) => {
    storedPagesRef.current[layerId] = { ...storedPagesRef.current[layerId], ...Object.fromEntries(pages) };
  };
  const [savingPage, setSavingPage] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);

  // Per-page detected staves & noteheads
  const [notationByPage, setNotationByPage] = useState<Record<number, PageNotationMap>>({});
  const [hoveredSnapNote, setHoveredSnapNote] = useState<(DetectedPdfNote & { on: string }) | null>(null);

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
    /** The page it is on, and where */
    on: string;
    x: number;
    y: number;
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

  /** Zoom so a whole page is in view. */
  const fitPageHeight = () => {
    const el = scrollContainerRef.current;
    if (!el || !basePageSize.h) return;
    const cs = getComputedStyle(el);
    const inner = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (inner > 0) setZoom(Math.min(3, Math.max(0.3, Number((inner / basePageSize.h).toFixed(3)))));
  };
  useEffect(() => {
    const area = scoreAreaRef.current;
    if (!footEl || !area) {
      setFoot({ h: 0, tight: false });
      return;
    }
    const measure = () => {
      const h = footEl.offsetHeight;
      const tight = footEl.offsetWidth > area.clientWidth - 2 * TILE_SPAN;
      setFoot((f) => (f.h === h && f.tight === tight ? f : { h, tight }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(footEl);
    ro.observe(area);
    return () => ro.disconnect();
  }, [footEl]);

  // Phones: start with the page fitted to the width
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

  // Notices leave by themselves once there was time to read them
  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setStatusToast(null), 4000 + statusToast.length * 60);
    return () => window.clearTimeout(t);
  }, [statusToast]);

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

  const clearHistRef = useRef(() => {});
  /**
   * Export the PDF with the visible layers drawn on: the original pages stay
   * as they are (vector notes), and each page's marks are laid over it as a
   * high-resolution transparent image, exactly as the viewer draws them.
   */
  const exportPdfWithLayers = useCallback(async () => {
    if (!pdfDoc || exportProgress) return;
    const startPage = currentPage;
    const hasMarks = (canon: number) => {
      const has = (b?: PageDataBucket) => Boolean(b && (b.marks.some(isCurrent) || liveStrokes(b.strokes).length));
      if (has(scratchPages[canon])) return true;
      return layers.some((l) => visibleLayerIds.has(l.id) && has(layerPagesById[l.id]?.[canon]));
    };
    const pages = Array.from({ length: numPages }, (_, i) => i + 1).filter((p) =>
      hasMarks(Math.max(1, p + pageOffset))
    );
    setExportProgress({ done: 0, total: pages.length });
    // The page as it is now, without any light on it
    clearHistRef.current();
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
    () => matchingLayers.filter(isMine),
    [matchingLayers, isMine]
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
    // Never turn the page under someone's pen
    autoFollow: autoFollowScore && !annotating && !checkingPhoto,
    setCurrentPage,
    toast: showBarMapToast,
  });

  // ---- Finding a bar on the page ----
  const footRef = useRef(foot);
  footRef.current = foot;
  /** Brings a spot of the open page into view, if it isn't already */
  const showOnPage = useCallback((box: { x0: number; x1: number; y0: number; y1: number }) => {
    const el = scrollContainerRef.current;
    const page = canvasRef.current?.getBoundingClientRect();
    if (!el || !page?.height) return;
    const view = el.getBoundingClientRect();
    const room = view.height - footRef.current.h;
    const top = page.top - view.top + box.y0 * page.height;
    const bottom = page.top - view.top + box.y1 * page.height;
    const left = page.left - view.left + box.x0 * page.width;
    const right = page.left - view.left + box.x1 * page.width;
    const dy = top < 12 || bottom > room - 12 ? top - Math.max(24, room * 0.22) : 0;
    const dx = left < 8 || right > view.width - 8 ? left - view.width * 0.2 : 0;
    if (!dx && !dy) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dx, top: dy, behavior: calm ? "auto" : "smooth" });
  }, []);
  /** The bar somebody asked for: lit up once */
  const [foundBar, setFoundBar] = useState<{ index: number; id: number } | null>(null);
  const findBar = (n: string) => {
    const index = barMap.measures.findIndex((m) => m.n === n);
    const box = barMap.bars[index];
    if (!box) return;
    setCurrentPage(Math.max(1, Math.min(numPages || 1, box.p - pageOffset)));
    setFoundBar({ index, id: Date.now() });
  };
  const foundBox = foundBar ? barMap.bars[foundBar.index] : undefined;
  const foundHere = foundBox && foundBox.p === canonicalPage && !barMap.editing ? foundBox : null;
  useEffect(() => {
    if (!foundBar) return;
    // Once the page it is on has its size
    const raf = requestAnimationFrame(() => foundHere && showOnPage(foundHere));
    const done = window.setTimeout(() => setFoundBar(null), 1600);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(done);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foundBar?.id, foundHere !== null]);
  // While the music plays, keep the line it is on in view. Only when it moves to another
  // line, so scrolling away to look at something is left alone
  const playingBox =
    barMap.isPlaying && barMap.active && autoFollowScore && !annotating && !checkingPhoto && !barMap.editing
      ? barMap.bars[barMap.active.index]
      : undefined;
  const playingLine = playingBox && playingBox.p === canonicalPage ? `${playingBox.p}:${Math.round(playingBox.y0 * 30)}` : null;
  useEffect(() => {
    if (!playingLine || !playingBox) return;
    const raf = requestAnimationFrame(() => showOnPage(playingBox));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingLine, showOnPage]);

  // Auto-turn PDF page when the persistent YouTube player crosses a stamped landmark
  useEffect(() => {
    if (
      !isOpen ||
      !pdfDoc ||
      !autoFollowScore ||
      annotating ||
      checkingPhoto ||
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
        `Page ${targetPdfPage}: ${activeLm.rehearsal_mark ? `${activeLm.rehearsal_mark}, ` : ""}${activeLm.label}`
      );
    }
  }, [
    isOpen,
    pdfDoc,
    autoFollowScore,
    annotating,
    checkingPhoto,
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
          "Add this PDF to the archive first, under View. Rehearsal marks belong to an edition."
        );
        setStampingLandmarkId(null);
        return;
      }
      if (!userId) {
        setStatusToast("Sign in to put rehearsal marks on this edition.");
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
        `Placed ${lm?.rehearsal_mark ? `${lm.rehearsal_mark}, ` : ""}${lm?.label ?? "the mark"} on page ${canonicalPage}.`
      );
    },
    [stampingLandmarkId, activeScoreFileId, userId, workLandmarks, canonicalPage]
  );

  const handleCreateAndStartStamping = useCallback(async () => {
    const label = newStampLabel.trim();
    const mark = newStampMark.trim() || null;
    if (!label) return;
    if (!userId) {
      setStatusToast("Sign in to add rehearsal marks.");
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
        `Click where ${data.rehearsal_mark ? `${data.rehearsal_mark}, ` : ""}${data.label} begins on the page.`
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
          `${lm.rehearsal_mark ?? lm.label} isn't on this PDF yet. Place it from the More menu, or start a recording to hear it.`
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

  // ---- Where the pen is: the open page, or a line of a part under it in Compare ----
  const [desk, setDesk] = useState<CompareDesk | null>(null);
  /** The same, for handlers that run before the next render */
  const deskRef = useRef<CompareDesk | null>(null);
  const penDownRef = useRef<{ x: number; y: number } | null>(null);
  /** Where a mark was last pressed */
  const pressRef = useRef<{ x: number; y: number } | null>(null);
  /** Both are set on every render, further down */
  const pageSurfaceRef = useRef<Surface | null>(null);
  const editKeyRef = useRef<(fileId: number) => LayerKey>(() => "scratch");
  /** The layers on show there */
  const shownKeysRef = useRef<(fileId: number | null) => LayerKey[]>(() => []);
  /** Which line a mark was written on, when that was in Compare: there it stays */
  const homesRef = useRef(new Map<string, number>());
  const surfaceOf = useCallback(
    (d: CompareDesk | null): Surface =>
      d ? { ...d, layerKey: editKeyRef.current(d.fileId) } : (pageSurfaceRef.current as Surface),
    []
  );
  const here = useCallback(() => surfaceOf(deskRef.current), [surfaceOf]);
  const spotKey = useCallback(
    (d: { fileId: number | null; page: number } | null) => `${d?.fileId ?? activeScoreFileId}:${d?.page ?? canonicalPage}`,
    [activeScoreFileId, canonicalPage]
  );
  const takeDesk = useCallback(
    (next: CompareDesk | null) => {
      if (spotKey(deskRef.current) !== spotKey(next)) setSelectedMarkIds((prev) => (prev.size ? new Set() : prev));
      deskRef.current = next;
      setDesk(next);
    },
    [spotKey]
  );

  const pushHistorySnapshot = useCallback(() => {
    const on = here();
    const snap = cloneBucket(getActiveBucket(on.layerKey, on.page));
    setUndoStack((prev) => [...prev.slice(-39), { layerKey: on.layerKey, page: on.page, bucket: snap }]);
    setRedoStack([]);
  }, [here, getActiveBucket]);

  const mutateActivePage = useCallback(
    (
      updater: (bucket: PageDataBucket) => PageDataBucket,
      opts?: { recordHistory?: boolean }
    ) => {
      const record = opts?.recordHistory !== false;
      if (record) {
        pushHistorySnapshot();
      }
      const { layerKey, page, mid } = here();
      const update = (cur: PageDataBucket): PageDataBucket => {
        const next = updater(cur);
        const before = new Set(cur.marks);
        for (const m of next.marks) {
          if (before.has(m)) continue;
          if (mid !== undefined) homesRef.current.set(m.id, mid);
          else homesRef.current.delete(m.id);
        }
        const marks = rememberDeleted(cur.marks, next.marks);
        return marks === next.marks ? next : { ...next, marks };
      };
      if (layerKey === "scratch") {
        setScratchPages((prev) => {
          const cur = prev[page] ?? { marks: [], strokes: [], page_revision: 0 };
          return { ...prev, [page]: update(cur) };
        });
      } else {
        setLayerPagesById((prev) => {
          const lMap = prev[layerKey] ?? {};
          const cur = lMap[page] ?? { marks: [], strokes: [], page_revision: 0 };
          const next = update(cur);
          return next === cur ? prev : { ...prev, [layerKey]: { ...lMap, [page]: next } };
        });
        setDirtyPages((prev) => {
          const key = `${layerKey}:${page}`;
          return prev.has(key) ? prev : new Set(prev).add(key);
        });
      }
    },
    [here, pushHistorySnapshot]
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
    takeDesk(null);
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
      ? "This PDF isn't in the archive, so it has no layers yet. Export it to keep the pencil, or add it to the archive under View."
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
  /** A second pencil layer of a part doesn't get the name of the first */
  const newPencilName = () => {
    const taken = new Set(ownedLayers.map((l) => l.title));
    let name = pencilLayerName;
    for (let n = 2; taken.has(name); n++) name = `${pencilLayerName} (${n})`;
    return name;
  };
  const inkOfLayer = (key: PencilTarget): string | null => {
    if (key === "scratch") return null;
    if (key === "new") return newLayerInk;
    return ownInks[key] !== undefined ? ownInks[key] : (layers.find((l) => l.id === key)?.color ?? null);
  };
  const setInkOfLayer = async (layer: PreviewLayerItem, color: string | null) => {
    const before = ownInks[layer.id];
    setOwnInks((prev) => ({ ...prev, [layer.id]: color }));
    // Goes along when the layer is made
    if (layer.id < 0) return;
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

  // ---- History: what changed, and the page as it was ----
  /** What is lit: everything since the last look, or one point in time (any moment that belongs to it) */
  const [hist, setHist] = useState<"news" | string | null>(null);
  /** The change the reader stepped to */
  const [stepKey, setStepKey] = useState<string | null>(null);
  const [histMovement, setHistMovement] = useState<number | null>(null);
  /** Changes that are waiting to write themselves in */
  const revealRef = useRef<{ quick: boolean; after: number; until: number; page: boolean; rows: boolean } | null>(null);
  const [revealTick, setRevealTick] = useState(0);
  const reveal = (quick = false, after = 0) => {
    revealRef.current = { quick, after, until: performance.now() + 4000, page: false, rows: false };
    setRevealTick((n) => n + 1);
  };
  clearHistRef.current = () => setHist(null);
  const compareRowsRef = useRef<HTMLDivElement | null>(null);
  /** Where Compare opens while changes are lit */
  const compareAtRef = useRef<{ movement: number; at: string } | null>(null);
  /** Layers of others shown as handwriting although they have printed signs */
  const [handwritten, setHandwritten] = useState<Set<number>>(new Set());
  // Editing and checking a new photo both need the page as it is now
  const busyPage = annotating || pencil.active;
  useEffect(() => {
    if (!busyPage) return;
    setHandwritten((prev) => (prev.size ? new Set() : prev));
  }, [busyPage]);
  useEffect(() => {
    if (pencil.active) setHist(null);
  }, [pencil.active]);
  /** When a layer was last photographed, up to a moment; by page and overall */
  const photographedOn = (layerId: number, until: number | null = null): Record<number, string> =>
    Object.fromEntries(
      Object.entries(layerPagesById[layerId] ?? {}).flatMap(([page, b]) => {
        const stamps = b.marks
          .flatMap((m) => [m.takenOn, m.erasedOn])
          .filter((t): t is string => Boolean(t) && (until === null || stampTime(t as string) <= until));
        return stamps.length ? [[page, stamps.reduce((x, y) => (stampTime(y) > stampTime(x) ? y : x))]] : [];
      })
    );
  const lastPhotoOf = (layerId: number): string | null => {
    const all = Object.values(photographedOn(layerId));
    return all.length ? all.reduce((x, y) => (stampTime(y) > stampTime(x) ? y : x)) : null;
  };

  const putLayerPages = async (layerId: number, edited: Map<number, PageDataBucket>, reread?: string[]) => {
    const next = new Map([...edited].map(([page, b]): [number, PageDataBucket] => [page, dated(layerId, page, b, reread)]));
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
    rememberStored(layerId, next);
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
  const readPhotos = (files: File[], again: string[] = []) => {
    if (files.length === 0) return;
    cleanup.setActive(false);
    setAnnotating(false);
    setSelectedMarkIds(new Set());
    setStatusToast(null);
    void pencil.addPhotos(files, again);
  };
  /** Photos that are here already, waiting for the reader to say what to do with them */
  const [samePhotos, setSamePhotos] = useState<{ files: File[]; known: (KnownPhoto | null)[] } | null>(null);
  /** A photo of any part that was added before, by the moment it was taken */
  const photoTakenAt = (taken: number): KnownPhoto | null => {
    const same = (t?: string) => Boolean(t && Math.abs(stampTime(t) - taken) < 1000);
    for (const l of layers) {
      if (l.id < 0 || !isMine(l)) continue;
      const pages = Object.entries(layerPagesById[l.id] ?? {}).filter(([, b]) => b.marks.some((m) => same(m.takenOn) || same(m.erasedOn)));
      if (!pages.length) continue;
      const file = knownFiles.find((f) => f.id === l.score_file_id);
      return {
        stamp: new Date(taken).toISOString(),
        fileId: l.score_file_id,
        part: file ? partLabel(file) : l.title,
        pages: pages.map(([n]) => Number(n)),
        outdated: pages.some(([, b]) => b.marks.some((m) => [m.takenOn, m.erasedOn].some((t) => t && stampTime(t) > taken + SAME_SITTING))),
      };
    }
    return null;
  };
  const startPencil = async (files: File[]) => {
    if (files.length === 0) return;
    const known = await Promise.all(
      files.map(async (f) => photoTakenAt(((await photoDate(f).catch(() => null))?.getTime() ?? f.lastModified) || Date.now()))
    );
    if (known.some(Boolean)) setSamePhotos({ files, known });
    else readPhotos(files);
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
  /** Until the reader's layers are here, a photo of the same part would start a second layer */
  const lookingUpLayers =
    pencil.active &&
    !cannotSavePencil &&
    pencil.savedTo === null &&
    (loadingPdf || layersLoading || ownedLayers.some((l) => l.id > 0 && !layerPagesById[l.id]));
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
        if (target === "new") return [canon, dated(-1, canon, { marks, strokes: [], page_revision: 0 })];
        return [canon, { ...getActiveBucket(target, canon), marks }];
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
            title: newPencilName(),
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
        rememberStored(layerId, next);
        setLayerPagesById((prev) => ({ ...prev, [layerId]: Object.fromEntries(next) }));
        storedPencilRef.current = { layerId, created: true };
        onLayersUpdated?.();
      } else {
        layerId = target;
        await putLayerPages(target, next, pencil.reread);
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
    if (!pencilHasNews || pencil.busy || savingPencil || lookingUpLayers) return;
    const timer = window.setTimeout(() => void savePencil(), pencil.savedTo === null ? 0 : 500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pencilHasNews, pencil.busy, pencil.version, pencil.savedTo, savingPencil, lookingUpLayers]);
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
    // They have just written themselves in: now they only stay lit
    if (savedTo !== null && here && compared > 0 && added + erased > 0) setHist(here.review.stamp);
    setStatusToast(
      compared > 0 && added + erased === 0
        ? "Saved. Nothing has changed since the last photo."
        : `Saved on “${layers.find((l) => l.id === savedTo)?.title ?? pencilLayerName}”. You'll find it under Layers, and each date under History.`
    );
  };

  // ---- Leaving the score or opening another part ----
  /** What to do once the reader accepts losing marks that aren't saved */
  const [leaveAsk, setLeaveAsk] = useState<(() => void) | null>(null);
  useEffect(() => setCheckingPhoto(pencil.active), [pencil.active]);
  const pencilAtRisk =
    (pencil.active && pencil.kept > 0 && pencil.savedTo === null) ||
    Object.values(scratchPages).some((b) => b.marks.some((m) => m.takenOn && isCurrent(m)));
  const leave = async (then: () => void): Promise<void> => {
    if (savingPencilRef.current || (pencilHasNews && lookingUpLayers)) {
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
  // Keyboard focus moves into the viewer, doesn't wander to the page behind it, and goes back after
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    const before = document.activeElement as HTMLElement | null;
    if (!rootRef.current?.contains(before)) rootRef.current?.focus({ preventScroll: true });
    const keepIn = (e: FocusEvent) => {
      const root = rootRef.current;
      const to = e.target as HTMLElement | null;
      // The player bar and its video belong to the open score too
      if (!root || !to || root.contains(to) || to.closest("[data-dock-bar], [role=dialog]") || to.tagName === "IFRAME") return;
      if (to.closest("main, header, footer")) root.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", keepIn);
    return () => {
      document.removeEventListener("focusin", keepIn);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [isOpen]);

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
    if (!isOpen || !(pencilAtRisk || pencilHasNews || dirtyPages.size > 0)) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isOpen, pencilAtRisk, pencilHasNews, dirtyPages.size]);
  /** Another PDF: marks on the scratch layer belong to the one that is open */
  const switchPdf = (file: File) =>
    void leave(() => {
      setLeaveAsk(null);
      pencil.close();
      setScratchPages((prev) => (Object.keys(prev).length ? {} : prev));
      setUndoStack([]);
      setRedoStack([]);
      setHist(null);
      void loadLocalPdf(file);
    });

  // ---- Photos and parts ----
  /** Which bars of all parts are under the score, if any */
  const [compare, setCompare] = useState<CompareView | null>(null);
  const partFiles = useMemo(
    () =>
      knownFiles
        .map((file) => ({ file, label: partLabel(file) }))
        .sort((a, b) => partRank(a.label) - partRank(b.label) || a.label.localeCompare(b.label)),
    [knownFiles]
  );
  /** The layer written on in each part that isn't open, where it was chosen by hand */
  const [partLayers, setPartLayers] = useState<Record<number, number>>({});
  const partMaps = usePartMaps(partFiles.map((p) => p.file.id).join(","), isOpen && compare !== null);
  const layersToWriteOn = (fileId: number) => layers.filter((l) => l.score_file_id === fileId && isMine(l));
  const photoLayersOf = (fileId: number) =>
    layers.flatMap((l) => {
      const last = l.score_file_id === fileId ? lastPhotoOf(l.id) : null;
      return last ? [{ layerId: l.id, title: l.title, last }] : [];
    });
  const compareParts: ComparePart[] = partFiles.map(({ file, label }) => {
    const written = layers
      .filter((l) => l.score_file_id === file.id && Object.values(layerPagesById[l.id] ?? {}).some((b) => b.marks.some(isCurrent)))
      .map((l) => {
        const last = lastPhotoOf(l.id);
        const mine = isMine(l);
        return { id: l.id, last, rank: (last ? stampTime(last) : 0) + (mine ? 2 : 0) + (l.layer_type === "bowings" ? 1 : 0) };
      })
      .sort((a, b) => b.rank - a.rank)[0];
    const own = layersToWriteOn(file.id);
    const editKey: LayerKey =
      file.id === activeScoreFileId
        ? activeEditLayerId
        : (own.find((l) => l.id === partLayers[file.id]) ??
            own.find((l) => l.id === written?.id) ??
            own.find((l) => hasContent(layerPagesById[l.id])) ??
            own[0])?.id ?? -file.id;
    return {
      fileId: file.id,
      label,
      imslpFileId: file.imslp_file_id,
      fileName: file.imslp_filename,
      sha256: file.file_sha256,
      pageCount: file.page_count,
      layerKeys: [...new Set<LayerKey>([...(written ? [written.id] : []), editKey])],
      editKey,
      photographed: written ? photographedOn(written.id) : {},
      wanted: Boolean(written) || file.id === activeScoreFileId,
    };
  });
  editKeyRef.current = (fileId) => compareParts.find((p) => p.fileId === fileId)?.editKey ?? -fileId;
  shownKeysRef.current = (fileId) =>
    fileId === null ? [...visibleLayerIds, "scratch"] : (compareParts.find((p) => p.fileId === fileId)?.layerKeys ?? []);
  // The pen goes back to the page when the line it was on is gone
  const comparing = compare !== null;
  useEffect(() => {
    if (!comparing || !annotating) takeDesk(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparing, annotating, pdfDoc, activeScoreFileId]);
  const openPart = async (fileId: number) => {
    const file = scoreFiles.find((f) => f.id === fileId);
    const pdf = await findScore({
      scoreFileId: fileId,
      imslpFileId: file?.imslp_file_id,
      fileName: file?.imslp_filename,
      sha256: file?.file_sha256,
      workId,
    });
    if (pdf) switchPdf(pdf.file);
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
    // With changes lit, it opens on the one in hand, or the first on this page
    const c = compareAtRef.current;
    if (!compare && c && !barMap.active) setCompare({ movement: c.movement, at: c.at, count: 4 });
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
      setStatusToast(`Turned ${flipped} bowing${flipped === 1 ? "" : "s"} round.`);
    }
  }, [selectedMarkIds, mutateActivePage]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedMarkIds.size === 0) return;
    const on = here();
    const bucket = getActiveBucket(on.layerKey, on.page);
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
      const x = Number(Math.max(0.01, Math.min(0.99, m.x + shiftX)).toFixed(4));
      return {
        ...m,
        ...moveSign(m, x - m.x, 0),
        id,
        // A copy isn't on the paper
        takenOn: undefined,
        written: undefined,
        x,
        x2:
          typeof m.x2 === "number"
            ? Number(Math.max(0.01, Math.min(0.99, m.x2 + shiftX)).toFixed(4))
            : undefined,
      };
    });

    mutateActivePage((b) => ({ ...b, marks: [...b.marks, ...clones] }));
    setSelectedMarkIds(new Set(newIds));
    setTool("select");
    setStatusToast(`Copied ${clones.length} mark${clones.length === 1 ? "" : "s"}. Drag ${clones.length === 1 ? "it" : "them"} into place.`);
  }, [selectedMarkIds, getActiveBucket, here, mutateActivePage]);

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
        // One step back at a time: the notice, the tools, the panel, then the score
        if (showStampMenu || stampingLandmarkId !== null) {
          setShowStampMenu(false);
          setStampingLandmarkId(null);
          return;
        }
        if (annotating && pdfDoc) {
          cleanup.setActive(false);
          setAnnotating(false);
          return;
        }
        if (panel) {
          setPanel(null);
          return;
        }
        if (hist !== null) {
          setHist(null);
          return;
        }
        if (compare) {
          setCompare(null);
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
      } else if (annotating && !meta && TOOL_KEYS[k]) {
        cleanup.setActive(false);
        setTool(TOOL_KEYS[k]);
      } else if (k === "n" && annotating) {
        setSnapToNote((v) => !v);
      } else if (k === "l" && !meta) {
        setPanel((p) => (p === "layers" ? null : "layers"));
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
    showStampMenu,
    stampingLandmarkId,
    annotating,
    panel,
    compare,
    pdfDoc,
    cleanup,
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

  // Opened for a layer that was just made
  useEffect(() => {
    if (!isOpen || startLayerId === null) return;
    showLayerNextRef.current = startLayerId;
    setPanel("layers");
  }, [isOpen, startLayerId]);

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
      if (layer.id < 0) continue;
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
      // An empty sheet covers nothing, so what was showing stays
      if (justSaved.mark_count > 0) visible.delete(bestByType.get(justSaved.layer_type)?.id ?? -1);
      visible.add(justSaved.id);
      showLayerNextRef.current = null;
    }
    for (const l of matchingLayers) if (l.id < 0) visible.add(l.id);
    // Signed out, nothing can be stored: the scratch layer says so
    const mine = matchingLayers.filter((l) => isMine(l) && (userId || hasContent(layerPagesRef.current[l.id])));
    const held = mine.find((l) => l.id === heldLayerRef.current);
    // The one in hand stays in sight
    if (held) visible.add(held.id);
    setVisibleLayerIds(visible);
    setActiveEditLayerId(justSaved?.id ?? held?.id ?? mine[0]?.id ?? "scratch");
  }, [isOpen, activeScoreFileId, matchingLayers, userId, isMine]);

  // Fetch all pages for all available layers when modal opens
  useEffect(() => {
    if (!isOpen || savedLayers.length === 0) return;
    let cancelled = false;
    const asked = performance.now();
    setLoadingLayers(true);

    const headers: Record<string, string> = accessToken
      ? { Authorization: `Bearer ${accessToken}` }
      : {};

    Promise.all(
      savedLayers.map(async (layer) => {
        try {
          const res = await fetch(`/api/v1/scores/layers/${layer.id}`, { headers });
          if (!res.ok) return { id: layer.id, pages: [] as ScoreLayerPage[], read: false };
          const data = (await res.json()) as { pages?: ScoreLayerPage[] };
          return { id: layer.id, pages: data.pages ?? [], read: true };
        } catch {
          return { id: layer.id, pages: [] as ScoreLayerPage[], read: false };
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
        if (item.read) storedPagesRef.current[item.id] = next[item.id];
      }
      setLayerPagesById((prev) => {
        // Edits that aren't saved yet are newer than the server's copy
        for (const key of dirtyPagesRef.current) {
          const [id, page] = key.split(":").map(Number);
          const mine = prev[id]?.[page];
          if (mine && next[id]) next[id] = { ...next[id], [page]: mine };
        }
        // Layers that aren't in the list yet only exist here
        return { ...prev, ...next };
      });
      setLoadingLayers(false);
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, savedLayers, accessToken]);

  // Load local PDF in-browser with pdfjs-dist + WASM decoders + SHA-256 & perceptual dHashes
  const loadLocalPdf = useCallback(
    async (file: File) => {
      const switched = pdfDocRef.current !== null;
      setLoadingPdf(true);
      setPdfError(null);
      setFirstPage(null);
      setDrawnPage(null);
      setOpeningStep("Reading the file");
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setOpening(null);
      else {
        const box = emptyPageRef.current?.getBoundingClientRect();
        setOpening((prev) => ({
          id: (prev?.id ?? 0) + 1,
          from: box ? { x: box.left, y: box.top, w: box.width, h: box.height } : null,
          drop: droppedAtRef.current,
        }));
        marksDueRef.current = "waiting";
      }
      droppedAtRef.current = null;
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
        setOpeningStep("Drawing the first page");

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
            if (p === 1) {
              const copy = document.createElement("canvas");
              copy.width = offscreen.width;
              copy.height = offscreen.height;
              copy.getContext("2d")?.drawImage(offscreen, 0, 0);
              setFirstPage(copy);
              setOpeningStep("Finding this edition");
            }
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
        const kept = await savePdfToLocalVault(file, {
          workId,
          label: matchedScoreFile
            ? partLabel(matchedScoreFile)
            : forTarget && partTitle(forTarget.partName ?? forTarget.title, forTarget.imslpFilename),
          scoreFileId: matchedScoreFile?.id ?? forTarget?.scoreFileId ?? null,
          imslpFileId: matchedScoreFile?.imslp_file_id ?? forTarget?.imslpFileId ?? ownId,
          imslpFilename: matchedScoreFile?.imslp_filename ?? forTarget?.imslpFilename ?? file.name,
          sha256,
        });
        if (!kept.saved) {
          setStatusToast(
            kept.reason === "full"
              ? `Not saved on this device: ${sizeText(file.size)} doesn't fit in the space for scores. Change it in My Studio, My scores.`
              : kept.reason === "disk"
                ? "Not saved on this device: the disk is full."
                : "Not saved: this browser doesn't let the site keep files, perhaps because the window is private."
          );
        } else if (kept.removed.length) {
          setStatusToast(
            `Saved. ${kept.removed.length === 1 ? `${kept.removed[0].fileName} made` : `${kept.removed.length} scores you hadn't opened the longest made`} room for it.`
          );
        }
        onPdfCached?.();
      } catch {
        if (pdfDocRef.current) {
          setStatusToast("The score is open, but its shared layers and bars couldn't be looked up. Open it again to retry.");
        } else {
          // Not readable: back to the empty page, which says so. The score that was open is already put away
          setPdfDoc(null);
          setPdfFile(null);
          setNumPages(0);
          setPdfError("This file couldn't be opened as a PDF. Try downloading it again.");
        }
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
    setDrawnPage(null);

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

        if (openingRef.current) {
          const copy = document.createElement("canvas");
          copy.width = canvas.width;
          copy.height = canvas.height;
          copy.getContext("2d")?.drawImage(canvas, 0, 0);
          setDrawnPage(copy);
          // Looking for notes takes a moment of full attention; let the page arrive first
          while (openingRef.current && !cancelled) await new Promise((done) => window.setTimeout(done, 60));
          if (cancelled) return;
        }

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

  const openingDone = useCallback(() => {
    setOpening(null);
    setFirstPage(null);
    setDrawnPage(null);
  }, []);
  // Closed, or the file couldn't be opened: nothing to bring in
  useEffect(() => {
    if (opening && (!isOpen || (!loadingPdf && (!pdfDoc || pdfError)))) openingDone();
  }, [opening, isOpen, loadingPdf, pdfDoc, pdfError, openingDone]);

  useLayoutEffect(() => {
    const due = marksDueRef.current;
    if (opening || due === "no" || !svgRef.current) return;
    if (due === "waiting") marksDueRef.current = performance.now();
    const late = typeof due === "number" && performance.now() - due > 2500;
    if (late || writeMarksIn(svgRef.current)) marksDueRef.current = "no";
  });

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

  /** The notes as the edition counts positions, like the marks */
  const pageNotation = useMemo(() => notationInEdition(currentNotation, activeTransform), [currentNotation, activeTransform]);
  pageSurfaceRef.current = {
    fileId: null,
    page: canonicalPage,
    layerKey: activeEditLayerId,
    notation: pageNotation,
    canvas: canvasRef.current,
    aspect: pageAspect,
    height: SVG_H,
    place: mapPoint,
    at: (clientX, clientY) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return [0, 0];
      const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
      return unplace(activeTransform, x, y);
    },
  };

  // Zoom-invariant snapped placement along consistent per-staff engraving lanes
  const computeSnappedPlacement = useCallback(
    (
      nx: number,
      ny: number,
      snapped: DetectedPdfNote | null,
      placement: "above_bow" | "above_finger" | "below_staff" | "exact",
      on: Surface = here()
    ): { x: number; y: number } => {
      if (placement === "exact") {
        return {
          x: Number(Math.max(0.01, Math.min(0.99, nx)).toFixed(4)),
          y: Number(Math.max(0.01, Math.min(0.99, ny)).toFixed(4)),
        };
      }

      let fx = snapped ? snapped.x : nx;
      let fy = ny;

      const minFingerGap = (10.5 * markScale) / Math.max(600, on.height);
      const minBowGap = (12.5 * markScale) / Math.max(600, on.height);
      const minNoteFingerGap = (16 * markScale) / Math.max(600, on.height);
      const minNoteBowGap = (18 * markScale) / Math.max(600, on.height);
      const minBelowGap = (15 * markScale) / Math.max(600, on.height);

      if (snapped) {
        const sp = Math.max(0.006, snapped.staffSpace);
        const isAboveStaff = snapped.y <= snapped.staffTopY + sp * 0.35;

        if (placement === "above_bow") {
          const staffIdeal = snapped.staffTopY - Math.max(sp * 1.4, minBowGap);
          const noteIdeal = snapped.y - Math.max(sp * 2.1, minNoteBowGap);
          fy = isAboveStaff ? Math.min(staffIdeal, noteIdeal) : staffIdeal;
          if (isAboveStaff) {
            fy = clearOfInk(on, fx, fy, "up", Math.max(sp * 0.55, 0.006));
          }
        } else if (placement === "above_finger") {
          const staffIdeal = snapped.staffTopY - Math.max(sp * 1.25, minFingerGap);
          const noteIdeal = snapped.y - Math.max(sp * 1.9, minNoteFingerGap);
          fy = isAboveStaff ? Math.min(staffIdeal, noteIdeal) : staffIdeal;
          if (isAboveStaff) {
            fy = clearOfInk(on, fx, fy, "up", Math.max(sp * 0.55, 0.006));
          }
        } else {
          fy = Math.max(
            snapped.staffBottomY + Math.max(sp * 1.65, minBelowGap),
            snapped.y + Math.max(sp * 1.9, minBelowGap)
          );
          fy = clearOfInk(on, fx, fy, "down", Math.max(sp * 0.55, 0.006));
        }
      } else if (snapToNote) {
        const st = findNearestPdfStaff(on.notation, ny);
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
    [snapToNote, markScale, here]
  );

  // Overwrite-in-place bowing/fingering upsert + clean engraving stacking
  const upsertNoteMark = useCallback(
    (
      newMark: OverlayMark,
      snapped: DetectedPdfNote | null,
      placement: "above_bow" | "above_finger" | "below_staff" | "exact",
      opts?: { recordHistory?: boolean }
    ) => {
      const on = here();
      const isBowing = newMark.type === "down_bow" || newMark.type === "up_bow";
      const isFingering = newMark.type === "fingering" || newMark.type === "thumb";
      const sp = snapped ? Math.max(0.006, snapped.staffSpace) : 0.01;
      const stackStep = Math.max((15 * markScale) / Math.max(600, on.height), sp * 1.55);

      const isSameNoteSlot = (m: OverlayMark) =>
        m.type !== "slur" &&
        m.type !== "whiteout" &&
        m.type !== "pencil" &&
        Math.abs(m.x - newMark.x) < 0.014 &&
        Math.abs(m.y - newMark.y) < Math.max(0.055, sp * 5.2);

      // Collect marks from OTHER visible layers at this exact X so new marks don't collide with them
      const otherVisibleMarks: OverlayMark[] = [];
      for (const key of shownKeysRef.current(on.fileId)) {
        if (key === on.layerKey) continue;
        const ob = getActiveBucket(key, on.page);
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
    [markScale, mutateActivePage, here, getActiveBucket]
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
        const pos = computeSnappedPlacement(note.x, note.y, note, "above_finger", pageSurfaceRef.current as Surface);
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
      takeDesk(null);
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
        on: spotKey(null),
        x: pos.x,
        y: pos.y,
        color: "#10b981",
      });
      window.setTimeout(() => {
        setDropRipple((prev) => (prev?.id === rippleId ? null : prev));
      }, 360);
      setHoveredGhostId(null);
    },
    [
      markStyle,
      inkColor, computeSnappedPlacement, upsertNoteMark, takeDesk, spotKey]
  );

  const handleAcceptAllSuggestions = useCallback(() => {
    if (activeGhostSuggestions.length === 0) return;
    takeDesk(null);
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
    takeDesk,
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
  /** A note lights up on every picture of the page it is on */
  const hoverNote = (note: DetectedPdfNote | null, on: Surface) => {
    const key = spotKey(on);
    setHoveredSnapNote((prev) => (note ? (prev?.id === note.id && prev.on === key ? prev : { ...note, on: key }) : prev && null));
  };
  /** Puts the pen down without writing: the browser took the touch over */
  const dropPen = () => {
    penDownRef.current = null;
    setErasingActive(false);
    setDraggingSlurId(null);
    setGroupDrag(null);
    setMarqueeBox(null);
    setSuggestDragBox(null);
    setSweepState(null);
    setGestureDrag(null);
    setDraftSlur(null);
    setDraftSpanner(null);
    setDraftStroke(null);
  };

  function handleOverlayPointerDown(e: React.PointerEvent<SVGSVGElement>, at: CompareDesk | null = null) {
    takeDesk(at);
    penDownRef.current = { x: e.clientX, y: e.clientY };
    const on = here();
    const [nx, ny] = on.at(e.clientX, e.clientY);
    if (editingStaffChip !== null) setEditingStaffChip(null);

    if (tool === "suggest_range") {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setSuggestDragBox({ x: nx, y: ny, x2: nx, y2: ny });
      return;
    }

    if (tool === "select") {
      if (e.target === e.currentTarget) {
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
      const bucket = getActiveBucket(on.layerKey, on.page);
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
      const hitStroke = liveStrokes(bucket.strokes).some((s) =>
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
                s.gone ||
                !s.points.some(
                  ([px, py]) => Math.abs(px - nx) <= hitRadX && Math.abs(py - ny) <= hitRadY
                )
            ),
          }),
          { recordHistory: false }
        );
      } else {
        // Check if the user clicked a mark on a different (read-only) visible layer and explain clearly!
        for (const key of shownKeysRef.current(on.fileId)) {
          if (key === on.layerKey) continue;
          const otherBucket = getActiveBucket(key, on.page);
          const hitOther = otherBucket.marks.some(
            (m) => isCurrent(m) && Math.abs(m.x - nx) <= hitRadX && Math.abs(m.y - ny) <= hitRadY
          );
          if (hitOther) {
            setStatusToast(
              `That mark is on “${layers.find((l) => l.id === key)?.title ?? "the scratch layer"}”. Choose that layer at the top, or press Copy to edit under Layers.`
            );
            break;
          }
        }
      }
      return;
    }

    e.preventDefault();
    const snapped = snapToNote
      ? findNearestPdfNote(on.notation, nx, ny, on.aspect)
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
        const bucket = getActiveBucket(on.layerKey, on.page);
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
          Math.max(0.01, snapped.x - (sp * 1.45) / Math.max(0.4, on.aspect)).toFixed(4)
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
        color: tool === "highlighter" ? markerColor : inkColor,
        width: strokeWidths[tool],
        opacity: tool === "highlighter" ? 0.35 : 0.92,
        points: [[nx, ny]],
      });
    }
  }

  function handleOverlayPointerMove(e: React.PointerEvent<SVGSVGElement>, at: CompareDesk | null = null) {
    // A drag stays on the line it began on
    const start = penDownRef.current;
    const on = start ? here() : surfaceOf(at);
    const [nx, ny] = on.at(e.clientX, e.clientY);
    // A line in Compare is small: a mark that is being moved may leave it for a moment
    if (
      start &&
      on.fileId !== null &&
      (groupDrag || draggingSlurId) &&
      !e.currentTarget.hasPointerCapture(e.pointerId) &&
      Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4
    ) {
      e.currentTarget.setPointerCapture(e.pointerId);
    }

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
              s.gone ||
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
              const n1 = findNearestPdfNote(on.notation, m.x, m.y, on.aspect, 0.03);
              const n2 = findNearestPdfNote(on.notation, m.x2, m.y2, on.aspect, 0.03);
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
            const x = Number(Math.max(0.01, Math.min(0.99, orig.x + dx)).toFixed(4));
            const y = Number(Math.max(0.01, Math.min(0.99, orig.y + dy)).toFixed(4));
            return {
              ...m,
              ...moveSign(m, x - m.x, y - m.y),
              x,
              y,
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
        const bucket = getActiveBucket(on.layerKey, on.page);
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
      const near = findNearestPdfNote(on.notation, nx, ny, on.aspect);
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
        ? findNearestPdfNote(on.notation, nx, ny, on.aspect)
        : null;
      hoverNote(snappedEnd, on);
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
          ? findNearestPdfNote(on.notation, nx, ny, on.aspect)
          : null;
      if (draftSpanner.type === "shift") hoverNote(snappedEnd, on);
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
      const near = findNearestPdfNote(on.notation, nx, ny, on.aspect);
      const validNear = near && !pitchesByNoteId[near.id]?.suppressed ? near : null;
      hoverNote(validNear, on);
    } else if (hoveredSnapNote) {
      setHoveredSnapNote(null);
    }
  }

  function handleOverlayPointerUp() {
    penDownRef.current = null;
    const on = here();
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
      if (on.notation && (maxX - minX > 0.025 || maxY - minY > 0.025)) {
        const picked = on.notation.notes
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
            `Suggested cello fingerings for ${picked.length} note${picked.length === 1 ? "" : "s"}. Click one to keep it, or write your own over it.`
          );
        } else {
          setStatusToast("No notes found in that box. Drag across the noteheads.");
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
        const bucket = getActiveBucket(on.layerKey, on.page);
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
          "No bowings of yours under that sweep. To write new ones, choose down-up or up-down below."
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
          on: spotKey(on),
          x: pos.x,
          y: pos.y,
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
    if (layerKey !== here().layerKey) {
      setStatusToast("That mark is on another layer. Choose that layer at the top, or press Copy to edit under Layers.");
      return;
    }
    mutateActivePage((b) =>
      kind === "mark"
        ? { ...b, marks: b.marks.filter((m) => m.id !== itemId) }
        : { ...b, strokes: b.strokes.filter((s) => s.id !== itemId) }
    );
  }

  /** Stores a blank layer with its first marks. What was written meanwhile goes along, still unsaved */
  async function storeBlankLayer(blankId: number, pages: [number, PageDataBucket][], sent: [number, PageDataBucket][]) {
    const blank = layers.find((l) => l.id === blankId);
    const color = inkOfLayer(blankId);
    const res = await fetch("/api/v1/scores/layers", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        score_file_id: -blankId,
        title: blank?.title ?? "My markings",
        layer_type: "mixed",
        visibility: "private",
        ...(color ? { color } : {}),
        pages: sent.map(([page_number, b]) => ({ page_number, marks: b.marks, strokes: b.strokes })),
      }),
    });
    const data = (await res.json()) as { error?: string; layer?: ScoreLayer };
    if (!res.ok || !data.layer) throw new Error(data.error || "the layer wasn't created");
    const made: PreviewLayerItem = { ...data.layer, score_files: blank?.score_files ?? null };
    const move = (key: LayerKey): LayerKey => (key === blankId ? made.id : key);
    setMadeLayers((prev) => [...prev, made]);
    setLayerPagesById((prev) => {
      const { [blankId]: written = {}, ...rest } = prev;
      const now = Object.entries(written).map(([n, b]) => [n, pages.some(([, x]) => x === b) ? sent.find(([p]) => p === Number(n))?.[1] : b]);
      return { ...rest, [made.id]: Object.fromEntries(now) };
    });
    rememberStored(made.id, sent);
    setDirtyPages((prev) => new Set([...prev].map((k) => (k.startsWith(`${blankId}:`) ? `${made.id}:${k.split(":")[1]}` : k))));
    setUndoStack((prev) => prev.map((h) => ({ ...h, layerKey: move(h.layerKey) })));
    setRedoStack((prev) => prev.map((h) => ({ ...h, layerKey: move(h.layerKey) })));
    setActiveEditLayerId(move);
    setVisibleLayerIds((prev) => (prev.has(blankId) ? new Set([...prev].map((id) => (id === blankId ? made.id : id))) : prev));
    setOwnInks((prev) => {
      const { [blankId]: chosen, ...rest } = prev;
      return chosen === undefined ? prev : { ...rest, [made.id]: chosen };
    });
    if (-blankId === activeScoreFileId) showLayerNextRef.current = made.id;
    return made.id;
  }

  const layerRequest = async (path: string, method: "POST" | "PATCH" | "DELETE", body?: object) => {
    const res = await fetch(`/api/v1/scores/layers${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = (await res.json()) as { error?: string; layer?: ScoreLayer };
    if (!res.ok) throw new Error(data.error || "the server didn't answer as expected");
    return data;
  };
  const whatFailed = (doing: string, err: unknown) => `Couldn't ${doing}: ${err instanceof Error ? err.message : "unknown error"}`;
  /** An empty layer, named by the reader and ready to write on */
  async function addLayer({ title, visibility }: LayerSetup): Promise<string | null> {
    if (cannotSavePencil) return cannotSavePencil;
    try {
      const file = knownFiles.find((f) => f.id === activeScoreFileId) ?? (await registerOpenPdf());
      const { layer } = await layerRequest("", "POST", { score_file_id: file.id, title, visibility, layer_type: "mixed" });
      if (!layer) throw new Error("the layer wasn't created");
      showLayerNextRef.current = layer.id;
      setLayerPagesById((prev) => ({ ...prev, [layer.id]: {} }));
      setMadeLayers((prev) => [...prev, { ...layer, score_files: file }]);
      setAddingLayer(false);
      writeOn(layer.id);
      onLayersUpdated?.();
      return null;
    } catch (err) {
      return whatFailed("add the layer", err);
    }
  }
  async function changeLayer(id: number, setup: LayerSetup): Promise<string | null> {
    try {
      const { layer } = await layerRequest(`/${id}`, "PATCH", setup);
      if (layer) setMadeLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...layer } : l)));
      onLayersUpdated?.();
      return null;
    } catch (err) {
      return whatFailed("change the layer", err);
    }
  }
  async function deleteLayer(id: number): Promise<string | null> {
    try {
      await layerRequest(`/${id}`, "DELETE");
      setMadeLayers((prev) => prev.filter((l) => l.id !== id));
      setDeletedLayers((prev) => new Set(prev).add(id));
      setUndoStack((prev) => prev.filter((h) => h.layerKey !== id));
      setRedoStack((prev) => prev.filter((h) => h.layerKey !== id));
      setDirtyPages((prev) => new Set([...prev].filter((k) => !k.startsWith(`${id}:`))));
      setSelectedMarkIds(new Set());
      onLayersUpdated?.();
      return null;
    } catch (err) {
      return whatFailed("delete the layer", err);
    }
  }
  /** Takes up the pen on one layer of the open part */
  function writeOn(key: number | "scratch") {
    takeDesk(null);
    setSelectedMarkIds(new Set());
    setActiveEditLayerId(key);
    if (key !== "scratch") setVisibleLayerIds((prev) => new Set(prev).add(key));
    if (busyWithBars || pencil.active) return;
    setHist(null);
    setAnnotating(true);
    if (isPhone) setPanel(null);
  }

  /** Every page with unsaved marks, of every part that was written on */
  async function handleSaveMarks() {
    if (!accessToken) {
      setStatusToast("Sign in to keep your marks. Until then, export the PDF to keep a copy.");
      return;
    }
    const jobs = new Map<number, [number, PageDataBucket][]>();
    const emptied: string[] = [];
    for (const key of dirtyPages) {
      const [id, page] = key.split(":").map(Number);
      const b = layerPagesById[id]?.[page];
      // Written and undone again before there was a layer: nothing to store
      if (!b || (id < 0 && !hasContent({ [page]: b }))) emptied.push(key);
      else jobs.set(id, [...(jobs.get(id) ?? []), [page, b]]);
    }
    if (emptied.length) setDirtyPages((prev) => new Set([...prev].filter((k) => !emptied.includes(k))));
    if (jobs.size === 0) return;

    setSavingPage(true);
    setStatusToast(null);
    const saved: { part: string; pages: number[] }[] = [];
    const failed: string[] = [];
    for (const [id, pages] of jobs) {
      const of = layers.find((l) => l.id === id);
      const file = knownFiles.find((f) => f.id === of?.score_file_id);
      const part = file ? partLabel(file) : "this part";
      const sent = pages.map(([page, b]): [number, PageDataBucket] => [page, dated(id, page, b)]);
      try {
        let layerId = id;
        let rows: ScoreLayerPage[] = [];
        if (id < 0) layerId = await storeBlankLayer(id, pages, sent);
        else {
          const res = await fetch(`/api/v1/scores/layers/${id}/pages`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
            body: JSON.stringify({
              pages: sent.map(([page_number, b]) => ({ page_number, marks: b.marks, strokes: b.strokes })),
            }),
          });
          const data = (await res.json()) as { error?: string; pages?: ScoreLayerPage[] };
          if (!res.ok) throw new Error(data.error || "the page wasn't stored");
          rows = data.pages ?? [];
          rememberStored(id, sent);
        }
        // Marks written while this was on its way are still to be saved
        const same = (page: number, b: PageDataBucket) => {
          const now = layerPagesRef.current;
          const cur = now[layerId]?.[page] ?? now[id]?.[page];
          return cur === b || sent.some(([, x]) => x === cur);
        };
        const settled = pages.filter(([page, b]) => same(page, b)).map(([page]) => page);
        setDirtyPages((prev) => {
          const next = new Set(prev);
          for (const page of settled) next.delete(`${layerId}:${page}`);
          return next;
        });
        setLayerPagesById((prev) => {
          const mine = { ...(prev[layerId] ?? {}) };
          for (const row of rows) {
            if (!settled.includes(row.page_number)) continue;
            mine[row.page_number] = { marks: parseMarks(row.marks), strokes: parseStrokes(row.strokes), page_revision: row.page_revision };
          }
          return { ...prev, [layerId]: mine };
        });
        saved.push({ part, pages: pages.map(([page]) => page) });
      } catch (err) {
        failed.push(`${part}: ${err instanceof Error ? err.message : "unknown error"}`);
      }
    }
    setSavingPage(false);
    const count = saved.reduce((n, j) => n + j.pages.length, 0);
    const done =
      saved.length > 1
        ? `Saved ${saved.map((j) => j.part).join(" and ")}.`
        : count === 1
          ? `Saved page ${saved[0].pages[0]}${jobs.size > 1 || desk ? ` of ${saved[0].part}` : ""}.`
          : count > 1
            ? `Saved ${count} pages.`
            : "";
    setStatusToast(failed.length ? `Couldn't save ${failed.join("; ")}.${done ? ` ${done}` : ""} Press Save to try again.` : done);
    if (saved.length) onLayersUpdated?.();
  }

  async function handleForkIntoEditable(layer: PreviewLayerItem) {
    if (!accessToken) {
      window.location.href = "/studio";
      return;
    }
    setStatusToast("Copying the layer…");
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
        setStatusToast("This copy is yours. Change it as you like.");
        onLayersUpdated?.();
      }
    } else {
      setStatusToast("Couldn't copy the layer.");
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
      setStatusToast("Sign in to add this PDF to the archive.");
      return;
    }
    setSavingFingerprint(true);
    try {
      await registerOpenPdf();
      setStatusToast("This edition is in the archive now. Layers and bars can be shared on it.");
      onLayersUpdated?.();
    } catch (err) {
      setStatusToast(`Couldn't add this PDF: ${err instanceof Error ? err.message : "unknown error"}`);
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
    view?: { ink?: string | null; fixed?: boolean; place?: PlacePoint; height?: number; desk?: CompareDesk }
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
    const isEditableLayer = !view?.fixed && layerKey === (view?.desk ? editKeyRef.current(view.desk.fileId) : activeEditLayerId);
    const isErasable = tool === "eraser" && isEditableLayer;
    const isSelectable = (tool === "select" || tool === "slur") && isEditableLayer;
    const isSelected = selectedMarkIds.has(mark.id) && isEditableLayer;
    // A mark on another of the reader's layers: taking hold of it changes to that layer
    const canReach = !view?.fixed && !isEditableLayer && tool === "select" && reachable.has(layerKey);

    const handleMarkClick = (ev: React.MouseEvent) => {
      // The end of a drag isn't a click: what was moved stays selected
      const from = pressRef.current;
      if (isSelectable && from && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > 4) {
        ev.stopPropagation();
        return;
      }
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
      if (tool !== "select" || !(isEditableLayer || canReach)) return;
      ev.stopPropagation();
      if (canReach) {
        setSelectedMarkIds(new Set([mark.id]));
        reachLayer(layerKey, view?.desk?.fileId ?? null);
      }
      takeDesk(view?.desk ?? null);
      penDownRef.current = { x: ev.clientX, y: ev.clientY };
      pressRef.current = { x: ev.clientX, y: ev.clientY };
      const on = here();
      const [sx, sy] = on.at(ev.clientX, ev.clientY);

      const activeIds = !canReach && selectedMarkIds.has(mark.id)
        ? Array.from(selectedMarkIds)
        : [mark.id];
      if (!selectedMarkIds.has(mark.id)) {
        setSelectedMarkIds(new Set([mark.id]));
      }

      const bucket = getActiveBucket(on.layerKey, on.page);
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
        tool === "select" && (isEditableLayer || canReach) && mark.type !== "slur"
          ? handleMarkPointerDown
          : undefined,
      style: {
        cursor: isErasable
          ? "pointer"
          : tool === "select" && (isEditableLayer || canReach)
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
          {(isErasable || isSelectable || canReach) && <path d={d} fill="transparent" stroke="transparent" strokeWidth={9} />}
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
            onPointerDown={
              canReach
                ? (ev) => {
                    ev.stopPropagation();
                    takeDesk(view?.desk ?? null);
                    reachLayer(layerKey, view?.desk?.fileId ?? null);
                    setSelectedMarkIds(new Set([mark.id]));
                  }
                : undefined
            }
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
                  takeDesk(view?.desk ?? null);
                  penDownRef.current = { x: ev.clientX, y: ev.clientY };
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

  /** Where something used to be: its outline, or the sign itself, faintly */
  function renderErasedSvg(mark: OverlayMark, place: PlacePoint, H: number) {
    const ink = inkOf(mark);
    if (!ink) return <g opacity={0.45}>{renderMarkSvg(mark, ERASED, "scratch", { ink: ERASED, fixed: true, place, height: H })}</g>;
    const [x, y] = place(ink.x, ink.y);
    const [x2, y2] = place(ink.x2, ink.y2);
    return (
      <path
        d={placeMaskPath(ink.mask, x * SVG_W, y * H, (x2 - x) * SVG_W, (y2 - y) * H)}
        fill={ERASED}
        fillOpacity={0.14}
        stroke={ERASED}
        strokeOpacity={0.85}
        strokeWidth={1.1}
        strokeDasharray="2.5 1.5"
        strokeLinejoin="round"
      />
    );
  }

  function renderStrokeSvg(
    stroke: OverlayStroke,
    layerKey: LayerKey,
    ink: string | null = null,
    place: PlacePoint = mapPoint,
    H: number = SVG_H,
    /** The layer that can be changed here */
    editKey: LayerKey | null = activeEditLayerId
  ) {
    if (stroke.points.length < 2) return null;
    const W = SVG_W;
    const d = stroke.points
      .map(([x, y], idx) => {
        const [mx, my] = place(x, y);
        return `${idx === 0 ? "M" : "L"} ${(mx * W).toFixed(1)} ${(my * H).toFixed(1)}`;
      })
      .join(" ");
    const isErasable = tool === "eraser" && layerKey === editKey;
    return (
      <path
        key={`${layerKey}-${stroke.id}`}
        d={d}
        fill="none"
        stroke={ink && stroke.tool !== "highlighter" ? ink : stroke.color}
        strokeWidth={Math.max(0.8, stroke.width * W)}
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
    const spot = {
      x0: Math.min(x, x2),
      x1: Math.max(x, x2),
      y0: Math.min(y, y2),
      y1: Math.max(y, y2),
      home: homesRef.current.get(mark.id),
    };
    const sign = signOf(mark) ?? mark.type;
    // Handwriting that wasn't recognised is most often a bowing too
    const bow = sign === "down_bow" || sign === "up_bow" || sign === "pencil";
    if (mark.type === "pencil" || mark.type === "whiteout") return { ...spot, bow };
    // Signs are drawn around their point, slurs arch away from their ends
    const bend = mark.type === "slur" ? (mark.curveHeight ?? 0) : 0;
    const half = 9 * (mark.scale ?? 1) * markScale;
    return {
      bow,
      home: spot.home,
      x0: spot.x0 - half / 1000,
      x1: spot.x1 + half / 1000,
      y0: spot.y0 + Math.min(0, bend) - half / height,
      y1: spot.y1 + Math.max(0, bend) + half / height,
    };
  };
  // ---- The history of what is on show: the open part, and the others while comparing ----
  const histLayers = compareParts.flatMap((p) => {
    const open = p.fileId === activeScoreFileId;
    if (!open && !comparing) return [];
    const keys = new Set<LayerKey>([
      ...(comparing ? p.layerKeys : []),
      ...(open ? matchingLayers.filter((l) => visibleLayerIds.has(l.id)).map((l) => l.id) : []),
    ]);
    return [...keys].flatMap((k) => (typeof k === "number" && k > 0 ? [{ layerId: k, fileId: p.fileId, part: p.label }] : []));
  });
  const histKey = histLayers.map((l) => `${l.fileId}:${l.layerId}`).join(",");
  // While something is being written the dates can wait
  const settledPages = useDeferredValue(layerPagesById);
  const moments = useMemo(
    () => (isOpen ? momentsOf(histLayers.map((l) => ({ key: l.layerId, pages: settledPages[l.layerId] ?? {} }))) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isOpen, histKey, settledPages]
  );

  /** For each part on show: when the reader last had it open, and when it was opened now */
  const [looks, setLooks] = useState<Record<number, { seen: number | null; opened: number }>>({});
  const looksRef = useRef(looks);
  looksRef.current = looks;
  /** Parts whose news have been shown */
  const announced = useRef(new Set<number>());
  const histFiles = [...new Set(histLayers.map((l) => l.fileId))].join(",");
  const histReady = Boolean(pdfDoc) && !loadingPdf && !layersLoading && histLayers.every((l) => layerPagesById[l.layerId]);
  useEffect(() => {
    if (!isOpen || !histReady || activeScoreFileId === null) return;
    const shown = histFiles ? histFiles.split(",").map(Number) : [];
    const left = Object.keys(looksRef.current).map(Number).filter((id) => !shown.includes(id));
    const fresh = shown.filter((id) => !looksRef.current[id]);
    if (left.length) storePartsSeen(left);
    for (const id of left) announced.current.delete(id);
    if (!left.length && !fresh.length) return;
    const seen = loadPartsSeen();
    setLooks((prev) => ({
      ...Object.fromEntries(Object.entries(prev).filter(([id]) => !left.includes(Number(id)))),
      ...Object.fromEntries(fresh.map((id) => [id, { seen: seen[id] ?? null, opened: Date.now() }])),
    }));
  }, [isOpen, histReady, histFiles, activeScoreFileId]);
  useEffect(() => {
    if (!isOpen) return;
    const keep = () => storePartsSeen(Object.keys(looksRef.current).map(Number));
    const onHide = () => document.visibilityState === "hidden" && keep();
    const known = announced.current;
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", keep);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", keep);
      keep();
      known.clear();
      setLooks({});
      setHist(null);
    };
  }, [isOpen]);

  const news = useMemo(() => {
    const out = new Map<number, MarkChange[]>();
    for (const l of histLayers) {
      const look = looks[l.fileId];
      if (!look || look.seen === null) continue;
      const list = newsOf(settledPages[l.layerId] ?? {}, look.seen, look.opened);
      if (list.length) out.set(l.layerId, list);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [histKey, settledPages, looks]);
  const newsCount = [...news.values()].reduce((n, l) => n + l.length, 0);
  /** Pages whose changes have written themselves in */
  const playedPages = useRef(new Set<number>());
  useLayoutEffect(() => {
    if (pencil.active) return;
    const fresh = histLayers.filter((l) => news.has(l.layerId) && !announced.current.has(l.fileId));
    if (!fresh.length) return;
    for (const l of fresh) announced.current.add(l.fileId);
    setHist((h) => h ?? "news");
    playedPages.current = new Set([canonicalPage]);
    // First the page as it was, then what is new on it
    reveal(false, marksDueRef.current === "no" ? 0 : 700);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [news, pencil.active]);

  const lastMoment = moments[moments.length - 1];
  const onMoment = useMemo(() => {
    if (hist === null || hist === "news") return null;
    const t = stampTime(hist);
    return moments.find((m) => t >= m.from && t <= m.until) ?? null;
  }, [hist, moments]);
  /** Set while the page is shown as it was earlier; nothing can be changed then */
  const until = onMoment && onMoment !== lastMoment ? onMoment.until : null;
  const lit: ReadonlyMap<number, MarkChange[]> = (hist === "news" ? news : onMoment?.changes) ?? NO_CHANGES;
  // Writing needs the page as it is now. Once saved, what was written is the newest point and is lit in its turn
  const atLatest = useRef(false);
  useEffect(() => {
    if (annotating && until !== null) setHist(atLatest.current && lastMoment ? lastMoment.stamp : null);
    atLatest.current = onMoment !== null && onMoment === lastMoment;
  }, [annotating, until, onMoment, lastMoment]);
  useLayoutEffect(() => {
    if (hist === null || playedPages.current.has(canonicalPage)) return;
    playedPages.current.add(canonicalPage);
    if ([...lit.values()].some((list) => list.some((c) => c.page === canonicalPage))) reveal(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonicalPage]);
  // A photo that has just been read writes its pencil onto the page
  const playedPhotos = useRef(new Set<string>());
  const photoOnPage = pencil.here && !lookingUpLayers ? pencil.sheet?.photoUrl : undefined;
  useLayoutEffect(() => {
    if (!photoOnPage || playedPhotos.current.has(photoOnPage)) return;
    playedPhotos.current.add(photoOnPage);
    reveal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoOnPage]);
  useLayoutEffect(() => {
    if (opening) return;
    let timer = 0;
    const attempt = () => {
      const due = revealRef.current;
      if (!due) return;
      const wait = marksDueRef.current !== "no";
      const opts = { quick: due.quick, after: due.after };
      if (!wait && !due.page && pageBoxRef.current) due.page = playChanges(pageBoxRef.current, { way: "down", ...opts });
      if (!wait && comparing && !due.rows && compareRowsRef.current) due.rows = playChanges(compareRowsRef.current, { way: "along", ...opts });
      if (performance.now() > due.until || (due.page && (due.rows || !comparing))) revealRef.current = null;
      else timer = window.setTimeout(attempt, 90);
    };
    attempt();
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealTick, opening]);

  const mapsOfPart = (fileId: number) => (fileId === activeScoreFileId ? barMap.maps : (partMaps.maps?.[fileId] ?? NO_MAPS));
  const placedChanges = useMemo(
    () =>
      histLayers
        .flatMap((l, rank) =>
          (lit.get(l.layerId) ?? []).map((c) => {
            const spot = spotOf(c.mark, (x, y) => [x, y], 1414);
            const found = barFinder(mapsOfPart(l.fileId))(c.page, spot);
            const placed: PlacedChange = {
              ...c,
              key: `${l.layerId}:${c.id}`,
              fileId: l.fileId,
              part: l.part,
              movement: found?.movement ?? null,
              bar: found?.n ?? null,
              at: found?.i ?? c.page - 1,
            };
            return { placed, rank, x: spot.x0 };
          })
        )
        .sort(
          (a, b) =>
            (a.placed.movement ?? 99) - (b.placed.movement ?? 99) || a.placed.at - b.placed.at || a.rank - b.rank || a.x - b.x
        )
        .map((c) => c.placed),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lit, histKey, barMap.maps, partMaps.maps]
  );
  /** The bars with changes on any date, by movement */
  const reaches = useMemo(() => {
    const out = new Map<number, [number, number]>();
    for (const l of histLayers) {
      const find = barFinder(mapsOfPart(l.fileId));
      for (const c of [...moments.flatMap((m) => m.changes.get(l.layerId) ?? []), ...(news.get(l.layerId) ?? [])]) {
        const bar = find(c.page, spotOf(c.mark, (x, y) => [x, y], 1414));
        if (!bar) continue;
        const had = out.get(bar.movement);
        out.set(bar.movement, had ? [Math.min(had[0], bar.i), Math.max(had[1], bar.i)] : [bar.i, bar.i]);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moments, news, histKey, barMap.maps, partMaps.maps]);
  const stepped = placedChanges.find((c) => c.key === stepKey) ?? null;
  // The change the reader stepped to comes into view, clear of the strip under it
  useEffect(() => {
    if (!stepped || stepped.fileId !== activeScoreFileId) return;
    const el = svgRef.current?.querySelector(`[data-change-id="${CSS.escape(stepped.key)}"]`);
    const box = scrollContainerRef.current;
    if (!el || !box) return;
    const r = el.getBoundingClientRect();
    const v = box.getBoundingClientRect();
    const foot = comparing ? 24 : 190;
    if (r.top < v.top + 24 || r.bottom > v.bottom - foot || r.left < v.left + 12 || r.right > v.right - 12)
      box.scrollBy({
        top: (r.top + r.bottom) / 2 - (v.top + v.bottom - foot) / 2,
        left: r.left < v.left + 12 || r.right > v.right - 12 ? (r.left + r.right) / 2 - (v.left + v.right) / 2 : 0,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepKey, currentPage, drawnPage]);

  /** One layer on one page as it is shown: now or at an earlier moment, with its changes */
  const layerView = (key: LayerKey, page: number) => {
    const live = getActiveBucket(key, page);
    const b = until !== null && key !== "scratch" ? (storedPagesRef.current[key]?.[page] ?? live) : live;
    const type = layers.find((l) => l.id === key)?.layer_type ?? "";
    const hand = key !== "scratch" && handwritten.has(key);
    return {
      key,
      fallback: key === "scratch" ? inkColor : (LAYER_COLORS[type] ?? "#b91c1c"),
      ink: inkOfLayer(key),
      // Shown otherwise than it is stored, so nothing on it can be edited
      fixed: until !== null || hand,
      marks: key === "scratch" && until !== null ? [] : marksAt(b.marks, until, hand),
      strokes: key === "scratch" && until !== null ? [] : strokesAt(b.strokes, until),
      pastStrokes: b.strokes,
      changes: new Map((key === "scratch" ? [] : (lit.get(key) ?? [])).filter((c) => c.page === page).map((c) => [c.id, c])),
    };
  };
  /** The marks of a layer, over the print. Changes are lit, and what is gone leaves a trace */
  const drawLayer = (
    layer: ReturnType<typeof layerView>,
    place: PlacePoint,
    height: number,
    opts: { desk?: CompareDesk; editKey: LayerKey | null; fixed: boolean; keep?: (spot: MarkSpot) => boolean; edge?: number }
  ) => {
    const { key, fallback, ink, changes } = layer;
    const keep = opts.keep ?? (() => true);
    const view = { ink, fixed: opts.fixed, place, height, desk: opts.desk };
    const light = (c: MarkChange, spot: MarkSpot, node: React.ReactNode, was?: React.ReactNode) => (
      <LitMark
        key={`lit-${key}-${c.id}`}
        id={`${key}:${c.id}`}
        kind={c.kind}
        sign={signOf(c.mark) ?? c.mark.type}
        box={{ x0: spot.x0 * SVG_W, x1: spot.x1 * SVG_W, y0: spot.y0 * height, y1: spot.y1 * height }}
        edge={opts.edge ?? SVG_W}
        current={stepKey === `${key}:${c.id}`}
        ink={node}
        was={was}
      />
    );
    const erased = [...changes.values()].filter((c) => c.kind === "erased");
    return (
      <>
        {layer.strokes.map((st) => {
          const node = renderStrokeSvg(st, key, ink, place, height, opts.fixed ? null : opts.editKey);
          const c = changes.get(st.id);
          if (!c) return node;
          const spot = spotOf(strokeAsMark(st), place, height);
          return keep(spot) ? light(c, spot, node) : node;
        })}
        {layer.marks.map((mark) => {
          if (mark.type === "whiteout") return null;
          const spot = spotOf(mark, place, height);
          if (!keep(spot)) return null;
          const node = renderMarkSvg(mark, fallback, key, view);
          const c = changes.get(mark.id);
          if (!c) return node;
          return light(c, spot, node, c.was && renderMarkSvg({ ...c.was, x: mark.x, y: mark.y }, ERASED, key, { ...view, ink: ERASED, fixed: true, desk: undefined }));
        })}
        {erased.map((c) => {
          const spot = spotOf(c.mark, place, height);
          if (!keep(spot)) return null;
          const st = layer.pastStrokes.find((x) => x.id === c.id);
          if (st)
            return light(
              c,
              spot,
              renderStrokeSvg(st, key, ink, place, height, null),
              <g opacity={0.45}>{renderStrokeSvg({ ...st, color: ERASED }, key, st.tool === "highlighter" ? null : ERASED, place, height, null)}</g>
            );
          return light(c, spot, renderMarkSvg(c.mark, fallback, key, { ...view, fixed: true, desk: undefined }), renderErasedSvg(c.mark, place, height));
        })}
      </>
    );
  };

  const marksOnPage = (keys: LayerKey[], page: number, place: PlacePoint, height: number): MarkSpot[] =>
    keys.flatMap((key) => {
      const layer = layerView(key, page);
      const gone = [...layer.changes.values()].filter((c) => c.kind === "erased").map((c) => c.mark);
      return [...layer.marks, ...gone].filter((m) => m.type !== "whiteout").map((m) => spotOf(m, place, height));
    });

  /** The marks inside one cut-out of a page of any part. With a desk, those of its layer can be changed */
  const drawMarksFor = (
    keys: LayerKey[],
    page: number,
    place: PlacePoint,
    height: number,
    crop: Crop,
    own: (spot: MarkSpot) => boolean,
    at: CompareDesk | null
  ) => {
    const editKey = at ? editKeyRef.current(at.fileId) : null;
    const inside = (spot: MarkSpot) => !(spot.x1 < crop.x0 || spot.x0 > crop.x1 || spot.y1 < crop.y0 || spot.y0 > crop.y1);
    const shown = keys.map((key) => layerView(key, page));
    return (
      <>
        {shown.map((layer) => (
          <g key={`cover-${layer.key}`}>
            {/* Covers belong to the print under them, whichever line it is on */}
            {layer.marks
              .filter((m) => m.type === "whiteout" && inside(spotOf(m, place, height)))
              .map((m) => renderMarkSvg(m, layer.fallback, layer.key, { ink: layer.ink, fixed: layer.key !== editKey, place, height, desk: at ?? undefined }))}
          </g>
        ))}
        {shown.map((layer) => (
          <g key={`marks-${layer.key}`}>
            {drawLayer(layer, place, height, {
              desk: at ?? undefined,
              editKey,
              fixed: layer.fixed || !at,
              keep: (spot) => inside(spot) && own(spot),
              edge: crop.x1 * SVG_W,
            })}
          </g>
        ))}
      </>
    );
  };

  /** Layers whose marks can be taken hold of without choosing the layer first */
  const reachable = new Set<LayerKey>(["scratch", ...layers.filter(isMine).map((l) => l.id)]);
  const reachLayer = (key: LayerKey, fileId: number | null) => {
    if (fileId === null || fileId === activeScoreFileId) {
      setActiveEditLayerId(key);
      // The same press already moves it
      if (pageSurfaceRef.current) pageSurfaceRef.current = { ...pageSurfaceRef.current, layerKey: key };
    } else if (key !== "scratch") setPartLayers((prev) => ({ ...prev, [fileId]: key }));
    const before = editKeyRef.current;
    editKeyRef.current = (f) => (f === (fileId ?? activeScoreFileId) ? key : before(f));
  };

  // ---- Moving through the history ----
  const showStop = (stamp: string | null, quick = false) => {
    setStepKey(null);
    if (stamp === null) {
      setHist(null);
      return;
    }
    const t = stampTime(stamp);
    const m = moments.find((x) => t >= x.from && t <= x.until);
    if (m && m !== lastMoment) setAnnotating(false);
    setHist(stamp);
    playedPages.current = new Set([canonicalPage]);
    if (!quick && m && !comparing) {
      // From the list: to a page where something happened
      const worth = [...m.changes.values()].flat().map((c) => c.page);
      const pages = worth.length ? worth : [...m.firstPages.values()].flat();
      if (pages.length && !pages.includes(canonicalPage)) {
        const to = Math.min(...pages);
        playedPages.current = new Set([to]);
        setCurrentPage(Math.max(1, Math.min(numPages || 1, to - pageOffset)));
      }
    }
    reveal(quick);
  };
  const showNews = () => {
    setStepKey(null);
    setHist("news");
    playedPages.current = new Set([canonicalPage]);
    reveal();
  };
  const axisOf = (movement: number) =>
    (activeScoreFileId !== null && barMap.maps[movement]?.measures) ||
    histLayers.map((l) => mapsOfPart(l.fileId)[movement]?.measures).find(Boolean) ||
    [];
  const compareOn = stepped ?? placedChanges.find((c) => c.fileId === activeScoreFileId && c.page === canonicalPage);
  compareAtRef.current =
    compareOn?.movement != null && compareOn.bar !== null
      ? { movement: compareOn.movement, at: axisOf(compareOn.movement)[Math.max(0, compareOn.at - 1)]?.n ?? compareOn.bar }
      : null;
  const stepTo = (key: string) => {
    const c = placedChanges.find((x) => x.key === key);
    if (!c) return;
    setStepKey(key);
    if (compare && c.bar !== null && c.movement !== null) {
      const axis = axisOf(c.movement);
      const i = axis.findIndex((m) => m.n === c.bar);
      const first = axis.findIndex((m) => m.n === compare.at);
      // Only as far as needed: the rows stay where they are while the bar is on them
      if (c.movement !== compare.movement || i < first || i >= first + compare.count)
        setCompare({ ...compare, movement: c.movement, at: axis[Math.max(0, i - Math.floor(compare.count / 2))]?.n ?? c.bar });
    }
    if (!compare && c.movement !== null) setHistMovement(c.movement);
    if (c.fileId === activeScoreFileId) setCurrentPage(Math.max(1, Math.min(numPages || 1, c.page - pageOffset)));
  };

  if (!isOpen) return null;

  const unsavedPages = dirtyPages.size;
  const onDesk = surfaceOf(desk);
  const activeBucketForSelection = getActiveBucket(onDesk.layerKey, onDesk.page);
  const selectedHasBowings =
    selectedMarkIds.size > 0 &&
    activeBucketForSelection.marks.some(
      (m) => selectedMarkIds.has(m.id) && (m.type === "down_bow" || m.type === "up_bow")
    );

  // Pencil lifted off a photo can still be told what it is after it was saved
  const pencilPicked = activeBucketForSelection.marks.filter((m) => selectedMarkIds.has(m.id) && inkOf(m));
  const selectedPencil: SelectedPencil | null = pencilPicked.length
    ? {
        // Several that weren't recognised can be named together
        one: pencilPicked.length === selectedMarkIds.size && (pencilPicked.length === 1 || pencilPicked.every((m) => !signOf(m))),
        now: pencilPicked[0].written ? signOf(pencilPicked[0]) : null,
        canPrint: pencilPicked.some((m) => !m.written && m.printed),
        canWrite: pencilPicked.some((m) => m.written),
      }
    : null;
  const showSelectedAs = (sign: BowSign | "recognised" | null) => {
    const aspect = onDesk.height / SVG_W;
    const to = (m: OverlayMark) => {
      if (sign === "recognised") return m.written ? m : toPrinted(m);
      // A group goes back to pencil for now; a single mark that is called pencil stays pencil
      if (sign === null && !selectedPencil?.one) return toPencil(m);
      return (m.written ? signOf(m) : null) === sign ? m : asSign(m, sign, aspect);
    };
    const next = new Map(pencilPicked.map((m) => [m.id, to(m)]));
    if (pencilPicked.every((m) => next.get(m.id) === m)) return;
    mutateActivePage((b) => ({ ...b, marks: b.marks.map((m) => next.get(m.id) ?? m) }));
  };

  // Covers are drawn under all other marks
  const visibleLayerBuckets = [
    ...layers.filter((l) => visibleLayerIds.has(l.id) && layerPagesById[l.id]?.[canonicalPage]).map((l) => layerView(l.id, canonicalPage)),
    ...(scratchPages[canonicalPage] ? [layerView("scratch", canonicalPage)] : []),
  ];

  // ---- What the frame shows ----
  const pagesHere = barMap.bars.flatMap((b, i) => (b.p - pageOffset === currentPage ? [i] : []));
  const barsHere: [string, string] | null =
    pdfDoc && !barMap.editing && pagesHere.length
      ? [barMap.measures[pagesHere[0]]?.n ?? "", barMap.measures[pagesHere[pagesHere.length - 1]]?.n ?? ""]
      : null;
  const movementName = (n: number) => {
    const label = barMap.movementOptions.find((m) => m.number === n)?.label ?? `Movement ${n}`;
    return label.replace(/^\s*\d+[.)]\s*/, "");
  };
  const soundingBar =
    pdfDoc && barMap.playingThisWork && barMap.active && !barMap.editing
      ? (barMap.measures[barMap.active.index]?.n ?? null)
      : null;
  const mappedMovements = barMap.movementOptions.filter((m) => barMap.maps[m.number]);
  const busyWithBars = barMap.editing || Boolean(barMap.sync);
  const showComparison = Boolean(compare && pdfDoc && !pencil.active && !busyWithBars);
  // ---- The strip of dates and changes ----
  const stops: HistoryStop[] = moments.map((m) => ({
    stamp: m.stamp,
    photo: m.photo,
    app: m.app,
    added: m.added,
    erased: m.erased,
    changed: m.changed,
    first:
      [...m.firstPages]
        .map(([id, pages]) => {
          const part = histLayers.find((l) => l.layerId === id)?.part;
          return `${comparing && part ? `${part}, ` : ""}page${pages.length > 1 ? "s" : ""} ${[...pages].sort((a, b) => a - b).join(", ")}`;
        })
        .join(" and ") || null,
  }));
  /** The news go back to the earliest last look at any part that has some */
  const newsSince =
    hist === "news"
      ? new Date(
          Math.min(...histLayers.flatMap((l) => (news.has(l.layerId) ? [looks[l.fileId]?.seen ?? Infinity] : [])), Date.now())
        ).toISOString()
      : null;
  const historyStrip = () => {
    if (hist === null || !(onMoment ?? (hist === "news" ? lastMoment : null))) return null;
    const movement = compare ? compare.movement : (histMovement ?? barMap.shownMovement);
    const axis = axisOf(movement);
    const barred = axis.length > 0;
    const here = barred ? placedChanges.filter((c) => c.movement === movement) : placedChanges.filter((c) => c.bar === null);
    const at = new Map(axis.map((m, i) => [m.n, i]));
    const onPage = (barMap.maps[movement]?.bars ?? []).flatMap((b, i) => (b.p === canonicalPage ? [i] : []));
    const first = compare ? (at.get(compare.at) ?? 0) : 0;
    const inMap = compareParts.filter((p) => histLayers.some((l) => l.fileId === p.fileId) && (!barred || mapsOfPart(p.fileId)[movement]));
    const map: HistoryMap = {
      tracks: inMap.map((p) => ({
        fileId: p.fileId,
        label: p.label,
        changes: here.filter((c) => c.fileId === p.fileId).map((c) => ({ ...c, at: c.bar !== null ? (at.get(c.bar) ?? c.at) : c.at })),
      })),
      length: barred ? axis.length : Math.max(1, numPages),
      reach: barred ? (reaches.get(movement) ?? null) : null,
      nameOf: (i) => (barred ? (axis[i]?.n ?? "") : String(i + 1)),
      window: !barred ? [canonicalPage - 1, 1] : compare ? [first, compare.count] : onPage.length ? [onPage[0], onPage[onPage.length - 1] - onPage[0] + 1] : null,
      onGo: (i) => {
        if (!barred) setCurrentPage(Math.max(1, Math.min(numPages, i + 1 - pageOffset)));
        else if (compare) setCompare({ ...compare, at: axis[Math.max(0, Math.min(axis.length - compare.count, i - Math.floor(compare.count / 2)))]?.n ?? compare.at });
        else {
          const box = barMap.maps[movement]?.bars[i];
          if (box) setCurrentPage(Math.max(1, Math.min(numPages, box.p - pageOffset)));
        }
      },
    };
    const counts = new Map<number, number>();
    for (const c of placedChanges) if (c.movement !== null) counts.set(c.movement, (counts.get(c.movement) ?? 0) + 1);
    if (barred && !counts.has(movement)) counts.set(movement, 0);
    return (
      <HistoryStrip
        stops={stops}
        at={(onMoment ?? lastMoment).stamp}
        since={newsSince}
        changes={placedChanges}
        current={stepKey}
        parts={Boolean(compare)}
        map={map}
        movements={[...counts].sort((a, b) => a[0] - b[0]).map(([n, count]) => ({ n, label: toRoman(n), count }))}
        movement={movement}
        listOpen={panel === "history"}
        onStop={(stamp) => showStop(stamp, true)}
        onStep={stepTo}
        onMovement={(n) => {
          if (compare) setCompare({ ...compare, movement: n, at: axisOf(n)[0]?.n ?? "1" });
          else setHistMovement(n);
        }}
        onList={() => setPanel((p) => (p === "history" ? null : "history"))}
        onClose={() => showStop(null)}
      />
    );
  };
  /** A blank layer counts once something is on it, and so does another reader's */
  const worthListing = (l: ScoreLayer) => (l.id > 0 ? isMine(l) || l.mark_count > 0 : hasContent(layerPagesById[l.id]));
  /** Layers of one part that share a name are told apart by the day they were made */
  const layerName = (l: ScoreLayer) =>
    l.id > 0 && layers.some((o) => o.id !== l.id && o.title === l.title && o.score_file_id === l.score_file_id && isMine(o) === isMine(l))
      ? `${l.title}, ${shortDate(l.created_at)}`
      : l.title;
  const signsOf = (layerId: number) => signsIn(Object.values(layerPagesById[layerId] ?? {}).flatMap((b) => b.marks));
  const withLayer = (id: number, then: (layer: ScoreLayer) => void) => {
    const layer = layers.find((l) => l.id === id);
    if (layer) then(layer);
  };
  const printSigns = (id: number, print: boolean) =>
    withLayer(id, (l) => {
      if (!isMine(l)) {
        setHandwritten((prev) => {
          const next = new Set(prev);
          if (print) next.delete(id);
          else next.add(id);
          return next;
        });
        return;
      }
      if (!visibleLayerIds.has(id)) toggleLayerVisibility(id);
      void convertLayer(l, print);
    });
  const layerRow = (layer: ScoreLayer): LayerRow => {
    const pagesMap = layerPagesById[layer.id] ?? {};
    const owned = isMine(layer);
    const ink = inkOfLayer(layer.id);
    const signs = signsOf(layer.id);
    return {
      id: layer.id,
      title: layerName(layer),
      type: layer.layer_type,
      author: layer.author_name,
      visible: visibleLayerIds.has(layer.id),
      dot: ink ?? LAYER_COLORS[layer.layer_type] ?? "#d4af6a",
      ink,
      pages: Object.entries(pagesMap)
        .filter(([, b]) => b.marks.some(isCurrent) || liveStrokes(b.strokes).length > 0)
        .map(([n]) => Number(n))
        .sort((a, b) => a - b),
      marks: layerPagesById[layer.id]
        ? Object.values(pagesMap).reduce((n, b) => n + b.marks.filter(isCurrent).length + liveStrokes(b.strokes).length, 0)
        : null,
      photo: lastPhotoOf(layer.id),
      visibility: layer.visibility,
      owned,
      canFork: !owned && Boolean(accessToken),
      // Someone else's pencil can't be printed, but their printed signs can be looked at as pencil
      signs: owned || !signs ? signs : signs.as === "pencil" ? null : { ...signs, as: handwritten.has(layer.id) ? "pencil" : "printed" },
    };
  };
  /** A second layer of one's own doesn't get the name of the first */
  const newLayerTitle = (() => {
    const first = `My markings, ${openPartName || "this part"}`;
    let name = first;
    for (let n = 2; ownedLayers.some((l) => l.id > 0 && l.title === name); n++) name = `${first} (${n})`;
    return name;
  })();
  const togglePanel = (id: ViewerPanelId) => {
    setOpenBarMenu(null);
    setAddingLayer(false);
    setPanel((p) => (p === id ? null : id));
  };
  const railItems: RailItem[] = [
    {
      id: "layers",
      label: "Layers",
      hint: "Whose marks are on the page (L)",
      icon: <Layers className="h-5 w-5" aria-hidden />,
      active: panel === "layers",
      onClick: () => togglePanel("layers"),
      badge: matchingLayers.filter((l) => visibleLayerIds.has(l.id) && worthListing(l)).length || undefined,
    },
    {
      id: "history",
      label: "History",
      hint: "What changed and when, and photos of the paper part",
      icon: <History className="h-5 w-5" aria-hidden />,
      active: panel === "history",
      badge: hist === null && newsCount > 0 ? newsCount : undefined,
      onClick: () => {
        // Opened from a clean page, it lights up the latest changes at once
        if (panel !== "history" && hist === null && lastMoment) {
          if (newsCount) showNews();
          else if (lastMoment.changes.size) showStop(lastMoment.stamp);
        }
        togglePanel("history");
      },
    },
    {
      id: "compare",
      label: "Compare",
      hint: "The same bars of every part, one under the other",
      icon: <Rows3 className="h-5 w-5" aria-hidden />,
      active: showComparison,
      onClick: () => {
        toggleCompare();
        if (isPhone) setPanel(null);
      },
      disabled: pencil.active || busyWithBars,
    },
    ...(barsOffered(barMap)
      ? [
          {
            id: "bars",
            label: "Bars",
            hint: "Bar numbers, the playing bar and syncing",
            icon: <BarsIcon />,
            active: panel === "bars",
            onClick: () => togglePanel("bars"),
          },
        ]
      : []),
    {
      id: "view",
      label: "View",
      hint: "Size and strength of marks, page turning",
      icon: <SlidersHorizontal className="h-5 w-5" aria-hidden />,
      active: panel === "view",
      onClick: () => togglePanel("view"),
      foot: true,
    },
  ];
  // ---- What is being drawn right now, on every picture of that page ----
  const penCursor = tool === "select" ? "default" : tool === "eraser" ? "not-allowed" : "crosshair";
  const draftsOn = (at: { fileId: number; page: number } | null, place: PlacePoint, H: number) => {
    if (spotKey(at) !== spotKey(desk)) return null;
    const xy = (x: number, y: number): [number, number] => {
      const [px, py] = place(x, y);
      return [px * SVG_W, py * H];
    };
    const draft = (mark: OverlayMark, color: string) => renderMarkSvg(mark, color, "scratch", { fixed: true, place, height: H });
    const box = marqueeBox && [xy(marqueeBox.x, marqueeBox.y), xy(marqueeBox.x2, marqueeBox.y2)];
    const tip = sweepState && xy(...sweepState.cursor);
    const wheel = gestureDrag && resolvePdfGesture(gestureProfile, gestureDrag.curClientX - gestureDrag.startClientX, gestureDrag.curClientY - gestureDrag.startClientY);
    const target =
      gestureDrag && wheel?.active
        ? computeSnappedPlacement(gestureDrag.nx, gestureDrag.ny, gestureDrag.snappedNote, wheel.placement)
        : null;
    return (
      <g className="pointer-events-none">
        {sweepState && tip && sweepState.trail.length > 1 && (
          <g>
            <path
              d={sweepState.trail
                .map(([x, y], i) => {
                  const [px, py] = xy(x, y);
                  return `${i === 0 ? "M" : "L"} ${px.toFixed(1)} ${py.toFixed(1)}`;
                })
                .join(" ")}
              fill="none"
              stroke={sweepState.mode === "flip" ? "#f59e0b" : "#d4af6a"}
              strokeWidth={3.2}
              strokeOpacity={0.6}
              strokeLinecap="round"
              strokeDasharray="6 4"
            />
            <g transform={`translate(${tip[0] + 14}, ${tip[1] - 18})`}>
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
        {box && (
          <rect
            x={Math.min(box[0][0], box[1][0])}
            y={Math.min(box[0][1], box[1][1])}
            width={Math.abs(box[1][0] - box[0][0])}
            height={Math.abs(box[1][1] - box[0][1])}
            fill="rgba(212, 175, 106, 0.14)"
            stroke="#d4af6a"
            strokeWidth={1.5}
            strokeDasharray="5 3"
          />
        )}
        {draftSlur &&
          draft(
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
            inkColor
          )}
        {draftSpanner &&
          draft(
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
            inkColor
          )}
        {draftStroke && renderStrokeSvg(draftStroke, "scratch", null, place, H, null)}
        {/* The mark where letting go will put it */}
        {gestureDrag && wheel && target && (
          <g opacity={0.62}>
            <line
              x1={xy(gestureDrag.nx, gestureDrag.ny)[0]}
              y1={xy(gestureDrag.nx, gestureDrag.ny)[1]}
              x2={xy(target.x, target.y)[0]}
              y2={xy(target.x, target.y)[1]}
              stroke="#d4af6a"
              strokeWidth={1.2}
              strokeDasharray="3 3"
            />
            {draft(
              {
                id: "gesture-ghost",
                type: wheel.markType,
                x: target.x,
                y: target.y,
                text: wheel.markType === "down_bow" || wheel.markType === "up_bow" ? undefined : wheel.symbol,
                color: newMarkColor(wheel.markType, markStyle, inkColor),
                scale: 1,
              },
              newMarkColor(wheel.markType, markStyle, inkColor)
            )}
          </g>
        )}
      </g>
    );
  };
  /** The note under the pen and the ring where a mark landed. `spot` gives percentages of the picture, null outside it */
  const floatsOn = (
    at: { fileId: number; page: number } | null,
    spot: (x: number, y: number) => { left: number; top: number } | null
  ) => {
    const key = spotKey(at);
    const note = hoveredSnapNote?.on === key && !gestureDrag && !sweepState ? hoveredSnapNote : null;
    const noteAt = note && spot(note.x, note.y);
    const dropAt = dropRipple?.on === key ? spot(dropRipple.x, dropRipple.y) : null;
    const p = note && noteRecognitionActive ? pitchesByNoteId[note.id] : undefined;
    return (
      <>
        {noteAt && (
          <NoteHoverPulseReticle
            leftPct={noteAt.left}
            topPct={noteAt.top}
            badgeText={p ? (p.aiVerified ? `✦ ${p.pitchName}` : p.pitchName) : undefined}
          />
        )}
        {dropRipple && dropAt && (
          <PlacementRipple key={dropRipple.id} leftPct={dropAt.left} topPct={dropAt.top} color={dropRipple.color} />
        )}
      </>
    );
  };
  const onPage = (x: number, y: number) => {
    const [px, py] = mapPoint(x, y);
    return { left: px * 100, top: py * 100 };
  };
  /** The gesture wheel over the note it started from */
  const gestureWheel = (leftPct: number, topPct: number, labelAbove = false) => {
    if (!gestureDrag) return null;
    const dx = gestureDrag.curClientX - gestureDrag.startClientX;
    const dy = gestureDrag.curClientY - gestureDrag.startClientY;
    const gp = resolvePdfGesture(gestureProfile, dx, dy);
    const inkFor = (t: OverlayMarkType) => newMarkColor(t, markStyle, inkColor);
    const p = noteRecognitionActive && gestureDrag.snappedNote ? pitchesByNoteId[gestureDrag.snappedNote.id] : undefined;
    return (
      <QuickGestureRadialHud
        leftPct={leftPct}
        topPct={topPct}
        labelAbove={labelAbove}
        profile={gestureProfile}
        direction={gp.direction}
        active={gp.active}
        dx={dx}
        dy={dy}
        symbol={gp.symbol}
        label={gp.label}
        accentColor={inkFor(gp.markType)}
        directionColors={
          gestureProfile === "strings"
            ? { down: inkFor("down_bow"), up: inkFor("up_bow"), right: inkFor("fingering"), left: inkFor("thumb") }
            : { down: inkFor("text"), up: inkFor("text"), right: inkFor("fingering"), left: inkFor("fingering") }
        }
        fingerStepPx={gestureProfile === "strings" ? 22 : 20}
        fontFamily={markFont}
        fingerIndex={gp.fingerIndex}
        maxFingers={gp.maxFingers}
        notePitch={p ? (p.aiVerified ? `✦ ${p.pitchName}` : p.pitchName) : undefined}
      />
    );
  };
  const wheelAt = gestureDrag && desk ? desk.toScreen(gestureDrag.nx, gestureDrag.ny) : null;
  /** The tools in hand work on the lines in Compare as well */
  const comparePen: ComparePen | null =
    annotating && !cleanup.active && stampingLandmarkId === null && tool !== "suggest_range"
      ? {
          cursor: penCursor,
          down: penDownRef,
          onDown: handleOverlayPointerDown,
          onMove: handleOverlayPointerMove,
          onUp: handleOverlayPointerUp,
          onCancel: dropPen,
          onLeave: () => {
            if (!penDownRef.current) setHoveredSnapNote(null);
          },
          drafts: draftsOn,
          floats: floatsOn,
        }
      : null;

  const stampingMark = stampingLandmarkId === null ? null : workLandmarks.find((w) => w.id === stampingLandmarkId);
  const ready = Boolean(pdfDoc) && !loadingPdf;
  /** The part the viewer was opened for, as a player would say it */
  const targetTitle =
    (targetPartContext && (partTitle(targetPartContext.partName, targetPartContext.imslpFilename) || partTitle(targetPartContext.title))) ||
    workTitle ||
    "Your score";

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#12110f] text-stone-100 outline-none"
      // The hairline player (36 px) sits along the bottom of the window
      style={{ paddingBottom: globalPlayer.track ? 36 : undefined, colorScheme: "dark" }}
      role="dialog"
      aria-modal="true"
      aria-label={`Score: ${viewerTitle}`}
    >
      {/* Where you are, where the music is, how you look at it */}
      <header className="relative z-40 flex h-[60px] shrink-0 items-center gap-2 px-2 sm:gap-3 sm:px-3 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className={`flex min-w-0 flex-1 items-center gap-1 ${annotating ? "max-sm:hidden" : "max-sm:flex-none"}`}>
          <VIcon label="Back to the work page" hint="Back to the work page (Esc)" onClick={closeViewer} className="!h-11 !w-11">
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </VIcon>
          <div
            className="min-w-0 max-sm:hidden"
            title={pdfFile ? `${pdfFile.name}. The file stays in your browser` : undefined}
          >
            <h1 className="truncate font-serif text-[17px] leading-tight text-[#f3efe6]">
              {pdfFile && !(matchStatus?.matched && matchStatus.scoreFile?.part_name) ? viewerTitle : workTitle}
            </h1>
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-stone-400">
              {!pdfFile ? (
                <span className="truncate">{targetPartContext ? targetTitle : "No PDF open"}</span>
              ) : matchStatus?.matched && matchStatus.scoreFile ? (
                <>
                  <span className="truncate text-stone-300">{partLabel(matchStatus.scoreFile)}</span>
                  <span className="hidden truncate xl:inline">
                    {matchStatus.scoreFile.imslp_file_id ? `IMSLP ${matchStatus.scoreFile.imslp_file_id.replace(/^\D+/, "")}` : "in the archive"}
                  </span>
                </>
              ) : matchStatus ? (
                <span
                  className="truncate text-amber-200"
                  title="Shared layers and bars belong to editions in the archive. You can add this one under View."
                >
                  Not in the archive yet
                </span>
              ) : (
                <span>Checking the edition</span>
              )}
            </p>
          </div>
        </div>

        <div className="relative flex min-w-0 justify-center max-sm:flex-1" ref={jumpMenuRef}>
          {annotating && pdfDoc && !pencil.active ? (
            <div ref={setCapsuleSlot} />
          ) : (
            pdfDoc && (
              <NowCapsule
                bar={soundingBar}
                progress={
                  barMap.active && barMap.timeline ? (barMap.active.pos + 1) / Math.max(1, barMap.timeline.order.length) : 0
                }
                estimated={!barMap.synced}
                movement={barMap.hasMap ? movementName(barMap.shownMovement) : null}
                range={barMap.hasMap ? barsHere : null}
                landmark={activeJumpLandmark ? { mark: activeJumpLandmark.rehearsal_mark ?? null, label: activeJumpLandmark.label } : null}
                open={openBarMenu === "jump"}
                onToggle={() => setOpenBarMenu((m) => (m === "jump" ? null : "jump"))}
                movements={mappedMovements.map((m) => ({ number: m.number, roman: toRoman(m.number), title: movementName(m.number) }))}
                shownMovement={barMap.shownMovement}
                onMovement={(n) => {
                  barMap.setMovement(n);
                  const first = barMap.maps[n]?.bars?.[0];
                  if (first) setCurrentPage(Math.max(1, Math.min(numPages || 1, first.p - pageOffset)));
                }}
                hasBar={(n) => barMap.measures.some((m) => m.n === n)}
                onGoTo={(n) => {
                  setOpenBarMenu(null);
                  findBar(n);
                }}
                onPlayFrom={(n) => {
                  setOpenBarMenu(null);
                  findBar(n);
                  barMap.seekToBar(barMap.measures.findIndex((m) => m.n === n));
                }}
                marks={workLandmarks.map((lm) => {
                  const placed = scoreLandmarkByLandmarkId.get(lm.id);
                  return {
                    id: lm.id,
                    mark: lm.rehearsal_mark ?? null,
                    label: lm.label,
                    where: placed ? `p. ${placed.page_number}` : "not placed",
                    active: activeJumpLandmark?.id === lm.id,
                  };
                })}
                onMark={(id) => {
                  setOpenBarMenu(null);
                  const lm = workLandmarks.find((w) => w.id === id);
                  if (lm) handleJumpToLandmarkInScore(lm);
                }}
              />
            )
          )}
        </div>

        <div className="flex flex-none items-center justify-end gap-1.5 sm:flex-1">
          {pdfDoc && (
            <div className={`flex h-11 items-center p-1 ${CAPSULE}`}>
              <VIcon
                label="Previous page"
                hint="Previous page (←)"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="max-sm:!w-8"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </VIcon>
              <span className="min-w-[3.25rem] text-center text-[13px] font-medium tabular-nums text-[#f3efe6] max-sm:min-w-10" aria-live="polite">
                {currentPage}
                <span className="text-stone-400"> / {numPages}</span>
              </span>
              <VIcon
                label="Next page"
                hint="Next page (→)"
                onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
                disabled={currentPage >= numPages}
                className="max-sm:!w-8"
              >
                <ChevronRight className="h-4 w-4" aria-hidden />
              </VIcon>
              <div className={`relative hidden items-center ${annotating ? "xl:flex" : "md:flex"}`} ref={zoomMenuRef}>
                <VSep />
                <button
                  type="button"
                  onClick={() => setOpenBarMenu((m) => (m === "zoom" ? null : "zoom"))}
                  aria-expanded={openBarMenu === "zoom"}
                  aria-haspopup="menu"
                  title="Zoom (⌘ + and ⌘ −, or pinch)"
                  className={`h-9 min-w-14 rounded-full px-2 text-[13px] font-medium tabular-nums transition-colors duration-150 cursor-pointer ${VFOCUS} ${
                    openBarMenu === "zoom" ? "bg-[#f3efe6] text-[#161411]" : "text-stone-300 hover:bg-white/[0.07] hover:text-stone-50"
                  }`}
                >
                  {Math.round(zoom * 100)}%
                </button>
                {openBarMenu === "zoom" && (
                  <VMenu className="right-0 w-52">
                    <div className="flex items-center justify-between pb-1 pl-1">
                      <VIcon label="Zoom out" onClick={() => setZoom((z) => Math.max(0.3, Number((z / 1.15).toFixed(3))))}>
                        <ZoomOut className="h-4 w-4" aria-hidden />
                      </VIcon>
                      <span className="text-[13px] font-medium tabular-nums text-[#f3efe6]">{Math.round(zoom * 100)}%</span>
                      <VIcon label="Zoom in" onClick={() => setZoom((z) => Math.min(3.0, Number((z * 1.15).toFixed(3))))}>
                        <ZoomIn className="h-4 w-4" aria-hidden />
                      </VIcon>
                    </div>
                    <VMenuRow
                      onClick={() => {
                        fitPageHeight();
                        setOpenBarMenu(null);
                      }}
                    >
                      Whole page
                    </VMenuRow>
                    <VMenuRow
                      onClick={() => {
                        fitPageWidth();
                        setOpenBarMenu(null);
                      }}
                    >
                      Full width
                    </VMenuRow>
                    {[1, 1.5, 2].map((z) => (
                      <VMenuRow
                        key={z}
                        checked={Math.abs(zoom - z) < 0.01}
                        onClick={() => {
                          setZoom(z);
                          setOpenBarMenu(null);
                        }}
                      >
                        {Math.round(z * 100)}%
                      </VMenuRow>
                    ))}
                  </VMenu>
                )}
              </div>
            </div>
          )}

          <div className={`relative ${annotating ? "max-sm:hidden" : ""}`} ref={moreMenuRef}>
            <VIcon
              label="More"
              active={openBarMenu === "more"}
              aria-expanded={openBarMenu === "more"}
              aria-haspopup="menu"
              onClick={() => setOpenBarMenu((m) => (m === "more" ? null : "more"))}
              className={`!h-11 !w-11 ${openBarMenu === "more" ? "" : "bg-[#1c1915]"}`}
            >
              <MoreHorizontal className="h-5 w-5" aria-hidden />
            </VIcon>
            {openBarMenu === "more" && (
              <VMenu className="right-0 w-64">
                {pdfDoc && (
                  <>
                    <VMenuRow
                      icon={<Camera className="h-4 w-4" />}
                      onClick={() => {
                        setOpenBarMenu(null);
                        photoPickerRef.current?.click();
                      }}
                    >
                      Add rehearsal photos
                    </VMenuRow>
                    <VMenuRow
                      icon={<BrushCleaning className="h-4 w-4" />}
                      onClick={() => {
                        setOpenBarMenu(null);
                        startCleanup();
                      }}
                    >
                      Clean up printed markings
                    </VMenuRow>
                    <VMenuRow
                      icon={<Bookmark className="h-4 w-4" />}
                      onClick={() => {
                        setOpenBarMenu(null);
                        if (stampingLandmarkId !== null) setStampingLandmarkId(null);
                        else setShowStampMenu(true);
                      }}
                    >
                      {stampingLandmarkId !== null ? "Cancel placing the mark" : "Place a rehearsal mark"}
                    </VMenuRow>
                    <VRule />
                  </>
                )}
                <VMenuRow
                  icon={<Upload className="h-4 w-4" />}
                  onClick={() => {
                    setOpenBarMenu(null);
                    filePickerRef.current?.click();
                  }}
                >
                  {pdfFile ? "Open another PDF" : "Open a PDF"}
                </VMenuRow>
                {pdfDoc && (
                  <VMenuRow
                    icon={
                      exportProgress ? (
                        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                      ) : (
                        <Download className="h-4 w-4" />
                      )
                    }
                    hint={exportProgress ? `${exportProgress.done} of ${exportProgress.total}` : undefined}
                    onClick={() => {
                      setOpenBarMenu(null);
                      void exportPdfWithLayers();
                    }}
                  >
                    {exportProgress ? "Exporting" : "Export PDF with layers"}
                  </VMenuRow>
                )}
                <VRule />
                {pdfDoc && (
                  <VMenuRow
                    icon={<MoveHorizontal className="h-4 w-4" />}
                    className="md:hidden"
                    onClick={() => {
                      fitPageWidth();
                      setOpenBarMenu(null);
                    }}
                  >
                    Fit the page to the width
                  </VMenuRow>
                )}
                <VMenuRow
                  icon={isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  hint={noteRecognitionActive ? undefined : "F"}
                  onClick={() => {
                    setIsFullscreen((v) => !v);
                    setOpenBarMenu(null);
                  }}
                >
                  {isFullscreen ? "Leave full screen" : "Full screen"}
                </VMenuRow>
              </VMenu>
            )}

            {/* Which rehearsal mark to place (opened from More) */}
            {showStampMenu && (
              <VMenu role="dialog" label="Place a rehearsal mark" className="right-0 w-80 !p-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-serif text-lg leading-tight text-[#f3efe6]">Place a rehearsal mark</h2>
                  <VIcon label="Close" onClick={() => setShowStampMenu(false)} className="-mr-1.5 -mt-1.5">
                    <X className="h-4 w-4" aria-hidden />
                  </VIcon>
                </div>
                {!activeScoreFileId && (
                  <p className="mt-1 text-xs leading-relaxed text-amber-200">
                    This PDF isn&apos;t in the archive yet, so the mark can&apos;t be kept. Add it under View first.
                  </p>
                )}
                {workLandmarks.length > 0 && (
                  <ul className="-mx-2 mt-2 max-h-56 overflow-y-auto">
                    {workLandmarks.map((lm) => {
                      const existing = scoreLandmarkByLandmarkId.get(lm.id);
                      return (
                        <li key={lm.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setShowStampMenu(false);
                              setStampingLandmarkId(lm.id);
                            }}
                            className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-[13px] text-stone-200 transition-colors duration-150 hover:bg-white/[0.07] cursor-pointer ${VFOCUS}`}
                          >
                            <span className="w-6 shrink-0 text-center font-semibold text-[#e3c27d]">{lm.rehearsal_mark ?? ""}</span>
                            <span className="min-w-0 flex-1 truncate">{lm.label}</span>
                            <span className="shrink-0 text-xs tabular-nums text-stone-400">
                              {existing ? `on p. ${existing.page_number}` : ""}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <form
                  className={workLandmarks.length ? "mt-3 border-t border-white/[0.08] pt-3" : "mt-1"}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleCreateAndStartStamping();
                  }}
                >
                  {workLandmarks.length > 0 && <p className="text-[13px] font-medium text-stone-100">A new one</p>}
                  <div className="mt-2 flex gap-2">
                    <input
                      value={newStampMark}
                      onChange={(e) => setNewStampMark(e.target.value)}
                      placeholder="Letter"
                      aria-label="Letter or number"
                      className={`h-10 w-20 rounded-full px-4 text-[13px] text-stone-100 placeholder:text-stone-400 ${WELL} ${VFOCUS}`}
                    />
                    <input
                      value={newStampLabel}
                      onChange={(e) => setNewStampLabel(e.target.value)}
                      placeholder="Section name"
                      aria-label="Section name"
                      className={`h-10 min-w-0 flex-1 rounded-full px-4 text-[13px] text-stone-100 placeholder:text-stone-400 ${WELL} ${VFOCUS}`}
                    />
                  </div>
                  <VButton type="submit" kind="primary" disabled={!newStampLabel.trim() || creatingStampLm} className="mt-2 w-full">
                    {creatingStampLm ? "Creating…" : "Create and place"}
                  </VButton>
                </form>
              </VMenu>
            )}
          </div>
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
            void startPencil([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </header>

      <div className="relative flex min-h-0 flex-1 max-sm:flex-col-reverse">
        {(pdfDoc || (loadingPdf && pdfFile)) &&
          (annotating && pdfDoc && !pencil.active ? (
            <ScorePdfToolbar
              capsuleSlot={capsuleSlot}
              optionsSlot={stampingLandmarkId === null ? optionsSlot : null}
              onDone={() => {
                cleanup.setActive(false);
                setAnnotating(false);
              }}
              cleaningUp={cleanup.active}
              layersOpen={panel === "layers"}
              onToggleLayers={() => togglePanel("layers")}
              onFlyout={setFlyoutOpen}
              tool={tool}
              onSelectTool={(t) => {
                cleanup.setActive(false);
                setTool(t);
              }}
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
              markerColor={markerColor}
              onChangeMarkerColor={changeMarkerColor}
              penWidth={strokeWidths.pen}
              onChangePenWidth={(w) => changeStrokeWidth("pen", w)}
              markerWidth={strokeWidths.highlighter}
              onChangeMarkerWidth={(w) => changeStrokeWidth("highlighter", w)}
              pageWidth={basePageSize.w * zoom}
              markStyle={markStyle}
              onChangeMarkStyle={setMarkStyle}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              activeEditLayerId={onDesk.layerKey}
              partName={showComparison ? (desk ? (partFiles.find((p) => p.file.id === desk.fileId)?.label ?? null) : openPartName) : null}
              ownedLayers={(desk ? layersToWriteOn(desk.fileId) : ownedLayers)
                // Signed out there is one sheet to write on, not a blank layer and the scratch layer as well
                .filter((l) => l.id > 0 || userId || l.id === onDesk.layerKey || hasContent(layerPagesById[l.id]))
                .map((l) => ({
                  id: l.id,
                  title: l.id < 0 && !userId ? "Scratch layer" : layerName(l),
                  photo: lastPhotoOf(l.id) !== null,
                }))}
              onChangeActiveEditLayer={(key) => {
                setOpenBarMenu(null);
                setSelectedMarkIds(new Set());
                if (!desk || desk.fileId === activeScoreFileId) {
                  setActiveEditLayerId(key);
                  if (key !== "scratch") setVisibleLayerIds((prev) => new Set(prev).add(key));
                } else if (key !== "scratch") setPartLayers((prev) => ({ ...prev, [desk.fileId]: key }));
              }}
              allowScratch={
                (!desk || desk.fileId === activeScoreFileId) &&
                (Boolean(userId) || onDesk.layerKey === "scratch" || hasContent(scratchPages) || !ownedLayers.some((l) => hasContent(layerPagesById[l.id])))
              }
              layerMenuOpen={openBarMenu === "write"}
              onToggleLayerMenu={() => setOpenBarMenu((m) => (m === "write" ? null : "write"))}
              onNewLayer={
                cannotSavePencil || (desk && desk.fileId !== activeScoreFileId)
                  ? undefined
                  : () => {
                      setOpenBarMenu(null);
                      setPanel("layers");
                      setAddingLayer(true);
                    }
              }
              onPhoto={
                desk && desk.fileId !== activeScoreFileId
                  ? undefined
                  : () => {
                      setOpenBarMenu(null);
                      photoPickerRef.current?.click();
                    }
              }
              signedOut={!accessToken}
              canSavePage={unsavedPages > 0}
              savingPage={savingPage}
              unsavedPages={unsavedPages}
              onSavePage={handleSaveMarks}
              comparing={showComparison}
              onToggleCompare={busyWithBars ? undefined : toggleCompare}
              selectedCount={selectedMarkIds.size}
              selectedHasBowings={selectedHasBowings}
              onCleanUp={startCleanup}
              onFlipSelectedBowings={handleFlipSelectedBowings}
              selectedPencil={selectedPencil}
              onSelectedAs={showSelectedAs}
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
          ) : (
            <ViewerRail
              items={railItems.map((i) => ({ ...i, disabled: i.disabled || !ready }))}
              annotate={{
                onClick: () => {
                  setPanel((p) => (p === "layers" ? p : null));
                  setAnnotating(true);
                },
                unsaved: unsavedPages > 0,
                disabled: !ready || pencil.active || busyWithBars,
                icon: <PenLine className="h-5 w-5" aria-hidden />,
              }}
            />
          ))}

        <div className="relative flex min-h-0 min-w-0 flex-1">
          {pdfDoc && panel && (panel !== "bars" || barsOffered(barMap)) && (
            <VPanel
              key={panel}
              title={{ layers: "Layers", history: "History", bars: "Bars", view: "View" }[panel]}
              meta={panel === "history" ? (comparing ? "All parts" : (openPartName ?? undefined)) : undefined}
              onClose={() => setPanel(null)}
            >
              {panel === "layers" ? (
                <LayersPanel
                  layers={matchingLayers.filter(worthListing).map(layerRow)}
                  others={otherEditionLayers.filter(worthListing).map((l) => ({ ...layerRow(l), part: l.score_files ? partLabel(l.score_files) : "Other part" }))}
                  writingOn={annotating && !desk ? activeEditLayerId : null}
                  adding={addingLayer}
                  newTitle={newLayerTitle}
                  cannotAdd={cannotSavePencil}
                  photoLayer={photoLayer === null ? null : (layers.find((l) => l.id === photoLayer)?.title ?? null)}
                  onAdding={setAddingLayer}
                  onCreate={addLayer}
                  onChange={changeLayer}
                  onDelete={deleteLayer}
                  onWrite={writeOn}
                  onPhoto={() => photoPickerRef.current?.click()}
                  loading={loadingLayers}
                  unmatched={Boolean(pdfFile && matchStatus && !matchStatus.matched)}
                  signedIn={Boolean(accessToken)}
                  saving={savingPencil}
                  openPage={canonicalPage}
                  onToggle={toggleLayerVisibility}
                  onPage={(p) => numPages > 0 && setCurrentPage(Math.max(1, Math.min(numPages, p - pageOffset)))}
                  onInk={(id, c) => withLayer(id, (l) => void setInkOfLayer(l, c))}
                  onPrintSigns={printSigns}
                  onFork={(id) => withLayer(id, (l) => void handleForkIntoEditable(l))}
                />
              ) : panel === "history" ? (
                <HistoryPanel
                  stops={stops}
                  at={onMoment?.stamp ?? null}
                  news={newsCount ? tally([...news.values()].flat()) : null}
                  since={newsSince}
                  list={
                    <ChangeList
                      changes={placedChanges}
                      current={stepKey}
                      parts={comparing}
                      heading={`${[workTitle, comparing ? null : openPartName].filter(Boolean).join(", ")}: changes ${
                        newsSince ? `since ${shortDate(newsSince)}` : onMoment ? `on ${stopName(stops, onMoment.stamp)}` : ""
                      }`.trim()}
                      onStep={(key) => {
                        stepTo(key);
                        if (isPhone) setPanel(null);
                      }}
                    />
                  }
                  layers={
                    activeScoreFileId === null
                      ? []
                      : photoLayersOf(activeScoreFileId).map((l) => ({ ...l, signs: ownedLayers.some((o) => o.id === l.layerId) ? signsOf(l.layerId) : null, title: layers.filter((x) => x.id === l.layerId).map(layerName)[0] ?? l.title }))
                  }
                  others={partFiles.flatMap(({ file, label }) => {
                    const own = file.id === activeScoreFileId ? [] : photoLayersOf(file.id);
                    return own.length ? [{ fileId: file.id, label, last: own.map((l) => l.last).reduce((x, y) => (stampTime(y) > stampTime(x) ? y : x)) }] : [];
                  })}
                  signedIn={Boolean(accessToken)}
                  saving={savingPencil}
                  comparing={comparing}
                  onStop={(stamp) => {
                    showStop(stamp);
                    if (stamp && isPhone) setPanel(null);
                  }}
                  onNews={() => {
                    if (hist === "news") showStop(null);
                    else showNews();
                  }}
                  onPrintSigns={printSigns}
                  onAdd={() => photoPickerRef.current?.click()}
                  onOpenPart={(id) => void openPart(id)}
                  onCompare={() => {
                    if (!compare) toggleCompare();
                    if (isPhone) setPanel(null);
                  }}
                />
              ) : panel === "bars" ? (
                <BarMapPanel state={barMap} onClose={() => setPanel(null)} />
              ) : (
                <ViewPanel
                  markScale={markScale}
                  onMarkScale={setMarkScale}
                  opacity={overlayOpacity}
                  onOpacity={setOverlayOpacity}
                  autoTurn={autoFollowScore}
                  onAutoTurn={setAutoFollowScore}
                  pageOffset={pageOffset}
                  onPageOffset={setPageOffset}
                  currentPage={currentPage}
                  layerPage={canonicalPage}
                  listing={
                    pdfFile && fileSha256 && accessToken
                      ? {
                          busy: savingFingerprint,
                          matched: Boolean(matchStatus?.matched),
                          onSave: () => void handleSaveFingerprintToRegistry(),
                        }
                      : null
                  }
                  beta={isAdmin ? { on: noteRecognitionBetaEnabled, onChange: handleToggleNoteRecognitionBeta } : null}
                />
              )}
            </VPanel>
          )}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* The page. Working bars, notices and the video float over it */}
        <div ref={scoreAreaRef} className="relative flex min-h-0 min-w-0 flex-1">
        <div
          ref={scrollContainerRef}
          className="min-w-0 flex-1 overflow-auto p-2 sm:px-4 sm:pb-6 sm:pt-1"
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
            dragAtRef.current = { x: e.clientX, y: e.clientY };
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
              droppedAtRef.current = { x: e.clientX, y: e.clientY };
              switchPdf(f);
            } else if (pdfDoc) {
              void startPencil([...(e.dataTransfer.files ?? [])].filter((x) => x.type.startsWith("image/")));
            }
          }}
        >
          {loadingPdf && opening ? null : loadingPdf ? (
            <div role="status" className="flex min-h-full flex-col items-center justify-center gap-4 text-[13px] text-stone-400">
              <Loader2 className="h-6 w-6 animate-spin text-[#d4af6a] motion-reduce:animate-none" aria-hidden />
              Opening the score
            </div>
          ) : !pdfDoc ? (
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center gap-10 px-3 py-8 md:flex-row md:gap-14">
              {/* An empty page on the stand, the way the score will sit here */}
              <StringPage
                title={targetTitle}
                subtitle={targetTitle === workTitle ? "" : (workTitle ?? "")}
                dragging={isDraggingFile}
                dragAt={dragAtRef}
                onChoose={() => filePickerRef.current?.click()}
                buttonRef={emptyPageRef}
              />

              <div className="max-w-sm text-center md:text-left">
                <h2 className="text-balance break-words font-serif text-2xl leading-tight text-[#f3efe6] sm:text-3xl">
                  {/* The page beside it carries the name of the part */}
                  <span className="sr-only">{targetTitle}. </span>
                  Put your copy on the stand
                </h2>
                {targetPartContext && (
                  <p className="mt-2 text-[13px] leading-relaxed text-stone-400">
                    {[
                      targetPartContext.publisher,
                      targetPartContext.imslpFileId?.replace(/^IMSLP\s*(?=\d)/i, "IMSLP "),
                      targetPartContext.layerCount
                        ? `${targetPartContext.layerCount} shared layer${targetPartContext.layerCount === 1 ? "" : "s"}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                )}
                <p className="mt-4 text-sm leading-relaxed text-stone-300">
                  Open the PDF from this device. It is never uploaded, and it stays in this browser so it opens by itself next time.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-2 max-md:justify-center">
                  <VButton size="lg" kind="primary" onClick={() => filePickerRef.current?.click()}>
                    Choose a PDF
                  </VButton>
                  {targetPartContext && (
                    <a
                      href={targetPartContext.imslpUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium text-stone-300 transition-colors duration-150 hover:bg-white/[0.07] hover:text-stone-50 ${VFOCUS}`}
                    >
                      Get it from IMSLP
                      <ExternalLink className="h-4 w-4" aria-hidden />
                    </a>
                  )}
                </div>
                {pdfError && (
                  <p role="alert" className="mt-4 text-[13px] leading-relaxed text-rose-300">
                    {pdfError}
                  </p>
                )}
                <ScoreFolderWait want={targetPartContext ?? {}} onOpen={switchPdf} />
              </div>
            </div>
          ) : (
            <div
              // Behind the opening until the page has arrived exactly here
              className={`mx-auto flex w-fit flex-col items-center ${opening ? "opacity-0" : ""}`}
              // Room to scroll every line clear of the bar at the foot
              style={{ paddingBottom: foot.h ? foot.h + 20 : undefined }}
            >
              {/* Clef and key of the page, and what was suggested for it (admin beta only) */}
              {noteRecognitionActive && annotating && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 pb-3 text-[13px] text-stone-300">
                  {currentNotation && currentNotation.staves.length > 0 && (
                    <>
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
                        className={`h-9 rounded-full bg-[#1c1915] px-3 text-stone-100 cursor-pointer ${VFOCUS}`}
                      >
                        {(["bass", "tenor", "alto", "treble"] as PdfClefType[]).map((c) => (
                          <option key={c} value={c}>
                            {CLEF_META[c].label}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Page key signature"
                        value={staffContexts[0]?.keyFifths ?? defaultKeyFifths}
                        onChange={(ev) => {
                          const nextFifths = Number(ev.target.value);
                          setStaffOverridesByPage((prev) => {
                            const pageMap = { ...(prev[currentPage] ?? {}) };
                            for (const st of currentNotation.staves) {
                              pageMap[st.index] = { ...(pageMap[st.index] ?? {}), keyFifths: nextFifths };
                            }
                            return { ...prev, [currentPage]: pageMap };
                          });
                        }}
                        className={`h-9 rounded-full bg-[#1c1915] px-3 text-stone-100 cursor-pointer ${VFOCUS}`}
                      >
                        {KEY_SIGNATURE_OPTIONS.map((opt) => (
                          <option key={opt.fifths} value={opt.fifths}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                  {(activeGhostSuggestions.length > 0 || aiReadingPassage) && (
                    <>
                      <span className="inline-flex items-center gap-2 px-2 tabular-nums" role="status">
                        {aiReadingPassage && <Loader2 className="h-4 w-4 animate-spin text-[#d4af6a] motion-reduce:animate-none" aria-hidden />}
                        {aiReadingPassage
                          ? "Reading the passage"
                          : `${activeGhostSuggestions.length} fingering${activeGhostSuggestions.length === 1 ? "" : "s"} suggested`}
                      </span>
                      {activeGhostSuggestions.length > 0 && (
                        <VButton size="sm" kind="primary" onClick={handleAcceptAllSuggestions}>
                          Accept all
                        </VButton>
                      )}
                      <VButton size="sm" disabled={aiReadingPassage} onClick={handleAiVerifyPassage} title="Sends only the cut-out passage to be read">
                        Check with AI
                      </VButton>
                      <VButton size="sm" onClick={handleClearSuggestions}>
                        Hide
                      </VButton>
                    </>
                  )}
                </div>
              )}

              <div
                className="relative select-none"
                style={{ width: canvasDims.w, height: canvasDims.h }}
              >
                <div
                  ref={pageBoxRef}
                  className="relative overflow-hidden rounded-[3px] bg-white shadow-[0_24px_70px_-24px_rgba(0,0,0,0.95)]"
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
                    onPointerDown={(e) => handleOverlayPointerDown(e)}
                    onPointerMove={(e) => handleOverlayPointerMove(e)}
                    onPointerUp={handleOverlayPointerUp}
                    onPointerCancel={dropPen}
                    onPointerLeave={() => {
                      if (!gestureDrag && !draftSlur && !draftStroke && !draftSpanner && !sweepState) {
                        setHoveredSnapNote(null);
                      }
                    }}
                    className={`absolute inset-0 ${annotating ? "touch-none" : "pointer-events-none"}`}
                    style={{ cursor: penCursor }}
                  >
                    {/* Pass 1 (Bottom): Whiteout Masking Tape — ALWAYS underneath new markings! */}
                    {visibleLayerBuckets.map(({ key, fallback, marks, fixed }) => (
                      <g key={`whiteout-${key}`} data-export="keep">
                        {marks.filter((m) => m.type === "whiteout").map((m) => renderMarkSvg(m, fallback, key, { fixed }))}
                      </g>
                    ))}

                    {/* Pass 2 (Foreground): Freehand Strokes & Musical Marks */}
                    {visibleLayerBuckets.map((layer) => (
                      // While checking a photo, only its own pencil is on the page
                      <g key={`fg-${layer.key}`} data-export="keep" opacity={pencil.active ? 0 : overlayOpacity}>
                        {drawLayer(layer, mapPoint, SVG_H, { editKey: activeEditLayerId, fixed: layer.fixed })}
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

                    {draftsOn(null, mapPoint, SVG_H)}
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
                            title={`Play from ${[landmark.rehearsal_mark, landmark.label].filter(Boolean).join(", ")}`}
                            className={`pointer-events-auto absolute inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none shadow-[0_4px_12px_-3px_rgba(0,0,0,0.5)] transition-colors duration-150 cursor-pointer ${VFOCUS} ${
                              isActive ? "bg-[#d4af6a] text-[#161411]" : "bg-[#1c1915] text-[#f3efe6] hover:bg-[#2b261f]"
                            }`}
                          >
                            {landmark.rehearsal_mark && (
                              <span className={isActive ? "" : "text-[#e3c27d]"}>{landmark.rehearsal_mark}</span>
                            )}
                            <span className="max-w-24 truncate">{landmark.label}</span>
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
                  {foundHere && foundBar && (
                    <div
                      key={foundBar.id}
                      aria-hidden
                      className="opus-bar-found pointer-events-none absolute z-[26] rounded-md"
                      style={{
                        left: `${foundHere.x0 * 100}%`,
                        top: `${foundHere.y0 * 100}%`,
                        width: `${(foundHere.x1 - foundHere.x0) * 100}%`,
                        height: `${(foundHere.y1 - foundHere.y0) * 100}%`,
                      }}
                    />
                  )}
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
                      className="absolute inset-0 z-30 cursor-crosshair ring-[3px] ring-inset ring-[#d4af6a]"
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
                              className={`inline-flex h-7 items-center gap-1 rounded-full bg-[#1c1915] px-2.5 text-xs font-semibold transition-opacity duration-150 cursor-pointer ${VFOCUS} ${
                                isOpenChip || isStaffOverridden ? "text-[#e3c27d]" : "text-stone-200 opacity-50 hover:opacity-100"
                              }`}
                            >
                              <span className="text-sm leading-none">{clefMeta.symbol}</span>
                              {(st.index === 0 || isStaffOverridden || isOpenChip) && (
                                <span>{formatKeyBadge(ctx.keyFifths)}</span>
                              )}
                            </button>

                            {isOpenChip && (
                              <div
                                role="dialog"
                                aria-label={`Clef and key of staff ${st.index + 1}`}
                                onClick={(ev) => ev.stopPropagation()}
                                className={`opus-viewer-menu absolute left-full top-1/2 z-50 ml-2 w-64 -translate-y-1/2 space-y-3 rounded-3xl p-4 text-[13px] text-stone-300 ${FLOAT}`}
                              >
                                <div className="flex items-center justify-between">
                                  <h3 className="font-medium text-stone-100">Staff {st.index + 1}</h3>
                                  <VIcon label="Close" onClick={() => setEditingStaffChip(null)} className="-my-2 -mr-2">
                                    <X className="h-4 w-4" aria-hidden />
                                  </VIcon>
                                </div>
                                <VSegmented
                                  grow
                                  label="Clef"
                                  value={ctx.clef}
                                  options={(["bass", "tenor", "alto", "treble"] as PdfClefType[]).map((c) => ({
                                    value: c,
                                    label: CLEF_META[c].short,
                                    name: CLEF_META[c].label,
                                  }))}
                                  onChange={(c) => handleUpdateStaffMusic(st.index, { clef: c })}
                                />
                                <select
                                  aria-label="Key signature"
                                  value={ctx.keyFifths}
                                  onChange={(ev) => handleUpdateStaffMusic(st.index, { keyFifths: Number(ev.target.value) })}
                                  className={`h-9 w-full rounded-full px-3 text-stone-100 cursor-pointer ${WELL} ${VFOCUS}`}
                                >
                                  {KEY_SIGNATURE_OPTIONS.map((opt) => (
                                    <option key={opt.fifths} value={opt.fifths}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                                <VSwitch label="Also for the staves below" checked={applyStaffBelow} onChange={setApplyStaffBelow} />
                                <VButton kind="soft" className="w-full" onClick={() => handleSuggestStaff(st.index)}>
                                  Suggest fingerings
                                </VButton>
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
                        className={`pointer-events-none absolute z-40 w-max max-w-64 -translate-x-1/2 -translate-y-full rounded-2xl px-3.5 py-2 text-xs text-stone-300 ${FLOAT}`}
                      >
                        <p className="font-semibold text-[#f3efe6]">
                          {hit.pitchName}, finger {hit.suggestion.finger} on the {hit.suggestion.stringName} string
                        </p>
                        <p className="mt-0.5 leading-relaxed">{hit.suggestion.rationale}. Click to accept.</p>
                      </div>
                    );
                  })()}

                {floatsOn(null, onPage)}
                {gestureDrag && !desk && gestureWheel(onPage(gestureDrag.nx, gestureDrag.ny).left, onPage(gestureDrag.nx, gestureDrag.ny).top)}
              </div>
            </div>
          )}
        </div>

        {/* The foot of the page: whatever is being worked on */}
        {pdfDoc && (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 z-30 flex justify-center sm:inset-x-3 sm:bottom-3">
            <div ref={setFootEl} className="flex max-w-full flex-col items-center gap-2">
              {stampingLandmarkId !== null && (
                <VFloatBar label="Placing a rehearsal mark" className="flex items-center gap-1">
                  <span className="px-3">
                    Click the page where{" "}
                    <span className="font-medium text-[#e3c27d]">
                      {stampingMark ? [stampingMark.rehearsal_mark, stampingMark.label].filter(Boolean).join(", ") : "the mark"}
                    </span>{" "}
                    begins
                  </span>
                  <VButton size="sm" onClick={() => setStampingLandmarkId(null)}>
                    Cancel
                  </VButton>
                </VFloatBar>
              )}
              {pencil.active ? (
                <PencilBar
                  key={pdfFile?.name ?? "none"}
                  state={pencil}
                  layers={ownedLayers.filter((l) => l.id > 0).map((l) => ({ id: l.id, title: layerName(l) }))}
                  defaultTitle={pencilLayerName}
                  signedOut={!accessToken}
                  cannotSave={cannotSavePencil}
                  note={listsPartOnSave && accessToken ? "This IMSLP part is new here, so it is listed in the archive as well." : null}
                  lookingUp={lookingUpLayers && pencil.kept > 0}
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
              ) : cleanup.active ? (
                <CleanupBar
                  state={cleanup}
                  layerName={
                    activeEditLayerId === "scratch"
                      ? "the scratch layer"
                      : `“${ownedLayers.find((l) => l.id === activeEditLayerId)?.title ?? "your layer"}”`
                  }
                />
              ) : (
                <>
                  {annotating && (
                    // Panels lie over the page on narrower windows; the options wait until they close
                    <div ref={setOptionsSlot} className={`flex max-w-full justify-center ${panel ? "max-lg:hidden" : ""}`} />
                  )}
                  {hist !== null && !showComparison && !busyWithBars && !(annotating && isPhone) && (
                    <VFloatBar label="History of this part" className={`w-[680px] !px-1 !pb-0.5 !pt-1 ${panel ? "max-lg:hidden" : ""}`}>
                      {historyStrip()}
                    </VFloatBar>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {(matchToast || statusToast) && (
          <div className="pointer-events-none absolute inset-x-2 top-2 z-30 flex flex-col items-center gap-2" role="status">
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

        {opening && (
          <OpeningStage
            key={opening.id}
            opening={opening}
            title={opening.from ? targetTitle : ""}
            subtitle={opening.from && targetTitle !== workTitle ? (workTitle ?? "") : ""}
            preview={firstPage}
            page={drawnPage}
            ready={!loadingPdf && drawnPage !== null}
            step={openingStep}
            targetRef={pageBoxRef}
            onDone={openingDone}
          />
        )}

        {globalPlayer.track && (
          <ScoreViewerVideoTile
            boundsRef={scoreAreaRef}
            bottomInset={foot.h && foot.tight ? foot.h + 8 : 0}
            panelOpen={panel !== null}
            flyoutOpen={flyoutOpen}
          />
        )}
        </div>

        {pdfDoc && <BarMapEditDock state={barMap} />}
        {pdfDoc && <BarMapSyncDock state={barMap} />}
        {showComparison && compare && pdfDoc && (
          <ComparePanel
            key={workId}
            workId={workId}
            maps={partMaps.maps}
            mapError={partMaps.error}
            history={
              moments.length
                ? {
                    strip: historyStrip(),
                    news: newsCount,
                    onToggle: () => {
                      if (hist !== null) showStop(null);
                      else if (newsCount) showNews();
                      else showStop(lastMoment.stamp);
                    },
                  }
                : null
            }
            rowsRef={compareRowsRef}
            parts={until === null ? compareParts : compareParts.map((p) => ({ ...p, photographed: typeof p.layerKeys[0] === "number" ? photographedOn(p.layerKeys[0], until) : {} }))}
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
            follow={!annotating}
            pen={comparePen}
            marksOn={marksOnPage}
            drawMarks={drawMarksFor}
            isAdmin={isAdmin}
            onMapOpenPart={() => {
              barMap.setMovement(compare.movement);
              setPanel("bars");
            }}
            onOpenPart={(id) => void openPart(id)}
            onOpenOther={() => filePickerRef.current?.click()}
            onClose={() => setCompare(null)}
          />
        )}
          </div>
        </div>
      </div>

      {/* Over a line in Compare the wheel needs more room than the line has */}
      {wheelAt && (
        <div className="pointer-events-none fixed z-[45]" style={{ left: wheelAt[0], top: wheelAt[1] }}>
          {gestureWheel(0, 0, wheelAt[1] + 120 > window.innerHeight)}
        </div>
      )}

      <LitDefs />
      {samePhotos && (
        <SamePhotoAsk
          known={samePhotos.known.filter((k): k is KnownPhoto => k !== null)}
          fresh={samePhotos.known.filter((k) => k === null).length}
          here={samePhotos.known.every((k) => k === null || k.fileId === activeScoreFileId)}
          onCancel={() => setSamePhotos(null)}
          onOpen={() => {
            const k = samePhotos.known.find(Boolean) as KnownPhoto;
            setSamePhotos(null);
            if (k.fileId !== activeScoreFileId) {
              void openPart(k.fileId);
              return;
            }
            const page = Math.max(1, Math.min(numPages, Math.min(...k.pages) - pageOffset));
            if (pencil.active) setCurrentPage(page);
            else showStop(k.stamp);
          }}
          onAgain={
            samePhotos.known.every((k) => k === null || (k.fileId === activeScoreFileId && !k.outdated))
              ? () => {
                  const again = samePhotos.known.flatMap((k) => (k ? [k.stamp] : []));
                  setSamePhotos(null);
                  readPhotos(samePhotos.files, again);
                }
              : null
          }
          onFresh={() => {
            const files = samePhotos.files.filter((_, i) => samePhotos.known[i] === null);
            setSamePhotos(null);
            readPhotos(files);
          }}
        />
      )}
      {leaveAsk && (
        <div className="opus-viewer-fade absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="leave-title"
            aria-describedby="leave-text"
            className={`w-full max-w-md rounded-3xl p-6 text-sm text-stone-300 ${FLOAT}`}
          >
            <h2 id="leave-title" className="font-serif text-xl leading-tight text-[#f3efe6]">
              The pencil from your photo isn&apos;t saved
            </h2>
            <p id="leave-text" className="mt-2 leading-relaxed">
              {!accessToken
                ? "Sign in (it opens in a new tab), then come back here. A photo you are still checking saves itself."
                : (pencilError && `Saving didn't work: ${pencilError}.`) ||
                  cannotSavePencil ||
                  "Finish checking it, or export the PDF to keep a copy."}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setLeaveAsk(null)}
                className={`h-9 rounded-full bg-[#d4af6a] px-4 text-[13px] font-semibold text-[#161411] hover:bg-[#e3c27d] cursor-pointer ${VFOCUS}`}
              >
                Stay here
              </button>
              {!accessToken && (
                <a
                  href="/studio"
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setLeaveAsk(null)}
                  className={`inline-flex h-9 items-center rounded-full bg-white/[0.07] px-4 text-[13px] font-medium text-stone-100 hover:bg-white/[0.12] ${VFOCUS}`}
                >
                  Sign in
                </a>
              )}
              <VButton onClick={() => leaveAsk()}>Leave without saving</VButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** A staff between two barlines */
function BarsIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden>
      <path d="M2.5 4V16M10 4V16M17.5 4V16" strokeWidth="1.8" />
      <path d="M2.5 4H17.5M2.5 8H17.5M2.5 12H17.5M2.5 16H17.5" strokeWidth="1" opacity="0.65" />
    </svg>
  );
}

/** A small notice over the top of the page. */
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
    <div className={`opus-viewer-toast pointer-events-auto flex max-w-[min(560px,100%)] items-center gap-2.5 rounded-[20px] py-1 pl-4 pr-1 text-[13px] text-stone-100 ${FLOAT}`}>
      {tone === "ok" ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden />
      ) : tone === "warn" ? (
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" aria-hidden />
      ) : null}
      <span className="min-w-0 py-1.5 leading-snug">{children}</span>
      {onDismiss ? (
        <VIcon label="Dismiss" onClick={onDismiss} className="!h-8 !w-8">
          <X className="h-4 w-4" aria-hidden />
        </VIcon>
      ) : (
        <span className="w-3" />
      )}
    </div>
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

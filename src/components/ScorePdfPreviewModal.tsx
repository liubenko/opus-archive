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
  PenTool,
  Highlighter,
  Eraser,
  MousePointer2,
  Save,
  CheckCircle2,
  SlidersHorizontal,
  Sparkles,
  Type,
  GitFork,
  Hand,
  Magnet,
} from "lucide-react";
import type { ScoreFile, ScoreLayer, ScoreLayerPage } from "@/types/database";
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

// Minimal pdfjs-dist runtime types to avoid importing browser-only pdfjs-dist at SSR time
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

interface ScorePdfPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  workId: number;
  initialFile?: File | null;
  layers: PreviewLayerItem[];
  scoreFiles: ScoreFile[];
  userId: string | null;
  accessToken: string | null;
  onLayersUpdated?: () => void;
}

type ToolMode =
  | "select"
  | "gesture"
  | "down_bow"
  | "up_bow"
  | "fingering"
  | "slur"
  | "text"
  | "pen"
  | "highlighter"
  | "eraser";

type GestureProfile = "strings" | "piano";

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

function resolvePdfGesture(
  profile: GestureProfile,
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

  // Piano profile: R.H. 1–5 (right), L.H. 1–5 (left), Ped. (down), ✳ (up)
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

const INK_PALETTE = [
  { label: "Crimson", hex: "#b91c1c" },
  { label: "Pencil", hex: "#1c1917" },
  { label: "Cobalt", hex: "#1d4ed8" },
  { label: "Gold", hex: "#9a7432" },
  { label: "Emerald", hex: "#15803d" },
];

const FINGERING_CHOICES = ["0", "1", "2", "3", "4", "ϙ"];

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
  initialFile,
  layers,
  scoreFiles,
  userId,
  accessToken,
  onLayersUpdated,
}: ScorePdfPreviewModalProps) {
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageOffset, setPageOffset] = useState(0);
  const [zoom, setZoom] = useState(1.1);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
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

  // Visual tuning
  const [overlayOpacity, setOverlayOpacity] = useState(0.95);
  const [markScale, setMarkScale] = useState(1.0);
  const [showSidebar, setShowSidebar] = useState(true);

  // Interactive marking & scratch layer
  const [tool, setTool] = useState<ToolMode>("gesture");
  const [gestureProfile, setGestureProfile] = useState<GestureProfile>("strings");
  const [snapToNote, setSnapToNote] = useState(true);
  const [inkColor, setInkColor] = useState("#b91c1c");
  const [fingeringChoice, setFingeringChoice] = useState("1");
  const [textStamp, setTextStamp] = useState("sub. p");
  const [activeEditLayerId, setActiveEditLayerId] = useState<number | "scratch">("scratch");
  const [scratchPages, setScratchPages] = useState<Record<number, PageDataBucket>>({});
  const [dirtyPages, setDirtyPages] = useState<Set<string>>(new Set());
  const [savingPage, setSavingPage] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // Per-page detected staves & noteheads for magnetic note snap
  const [notationByPage, setNotationByPage] = useState<Record<number, PageNotationMap>>({});
  const [hoveredSnapNote, setHoveredSnapNote] = useState<DetectedPdfNote | null>(null);

  // Active Quick Gesture drag state
  const [gestureDrag, setGestureDrag] = useState<{
    startClientX: number;
    startClientY: number;
    curClientX: number;
    curClientY: number;
    nx: number;
    ny: number;
    snappedNote: DetectedPdfNote | null;
  } | null>(null);

  // Selected mark (for slur apex curve reshaping & mark nudging in Preview/Select mode)
  const [selectedMarkId, setSelectedMarkId] = useState<string | null>(null);
  const [draggingSlurId, setDraggingSlurId] = useState<string | null>(null);
  const [draggingMarkId, setDraggingMarkId] = useState<string | null>(null);

  // Dragging state for Slur & Freehand Pen/Highlighter
  const [draftSlur, setDraftSlur] = useState<{
    x: number;
    y: number;
    x2: number;
    y2: number;
    anchorY?: number;
    anchorY2?: number;
    anchorOffset?: number;
  } | null>(null);
  const [draftStroke, setDraftStroke] = useState<OverlayStroke | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const renderTaskRef = useRef<PdfRenderTask | null>(null);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const pdfDocRef = useRef<PdfDocumentProxy | null>(null);

  // Owned editable layers
  const ownedLayers = useMemo(
    () => layers.filter((l) => userId && l.owner_user_id === userId),
    [layers, userId]
  );

  // Lock body scroll & Escape key when modal is open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedMarkId) {
          setSelectedMarkId(null);
          return;
        }
        onClose();
        return;
      }
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA" ||
        document.activeElement?.tagName === "SELECT"
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        setCurrentPage((p) => (numPages > 0 ? Math.min(numPages, p + 1) : p));
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        setCurrentPage((p) => Math.max(1, p - 1));
      } else if (k === "g") {
        setTool("gesture");
      } else if (k === "v") {
        setTool("select");
      } else if (k === "s") {
        setTool("slur");
      } else if (k === "p") {
        setTool("pen");
      } else if (k === "h") {
        setTool("highlighter");
      } else if (k === "e") {
        setTool("eraser");
      } else if (k === "n") {
        setSnapToNote((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose, numPages, selectedMarkId]);

  // Fetch all pages for all available layers when modal opens
  useEffect(() => {
    if (!isOpen || layers.length === 0) return;
    let cancelled = false;
    setLoadingLayers(true);

    // Default all layers visible
    setVisibleLayerIds(new Set(layers.map((l) => l.id)));
    if (ownedLayers.length > 0 && activeEditLayerId === "scratch") {
      setActiveEditLayerId(ownedLayers[0].id);
    }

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
        next[item.id] = pageMap;
      }
      setLayerPagesById(next);
      setLoadingLayers(false);
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, layers, accessToken]);

  // Load a local PDF File in-browser with pdfjs-dist + compute SHA-256 & perceptual dHashes
  const loadLocalPdf = useCallback(
    async (file: File) => {
      setLoadingPdf(true);
      setPdfError(null);
      setPdfFile(file);
      setMatchStatus(null);
      setComputedFingerprints([]);
      setNotationByPage({});
      setHoveredSnapNote(null);
      setSelectedMarkId(null);

      try {
        // Destroy previous PDF document if open
        if (pdfDocRef.current) {
          await pdfDocRef.current.destroy().catch(() => {});
          pdfDocRef.current = null;
        }

        const [sha256, arrayBuf, pdfjs] = await Promise.all([
          computePdfSha256(file),
          file.arrayBuffer(),
          import("pdfjs-dist"),
        ]);
        setFileSha256(sha256);

        // Point worker to our static local asset (no external CDN dependency)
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

        // Compute real per-page perceptual dHashes for up to the first 4 pages offscreen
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

        // Run 3-Tier match against Opus Archive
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
          } else {
            setMatchStatus({ matched: false });
          }
        }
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
    [workId, accessToken]
  );

  // Load initialFile if supplied when modal opens
  useEffect(() => {
    if (isOpen && initialFile && initialFile !== pdfFile) {
      loadLocalPdf(initialFile);
    }
  }, [isOpen, initialFile, pdfFile, loadLocalPdf]);

  // Cleanup PDF doc on unmount
  useEffect(() => {
    return () => {
      if (pdfDocRef.current) {
        pdfDocRef.current.destroy().catch(() => {});
      }
    };
  }, []);

  // Render active PDF page onto high-DPI canvas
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
        // Target a crisp base width of ~760 CSS px * zoom
        const cssScale = (760 / Math.max(1, baseVp.width)) * zoom;
        const cssViewport = page.getViewport({ scale: cssScale });
        const dpr = Math.min(2.5, window.devicePixelRatio || 1);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        setCanvasDims({
          w: Math.floor(cssViewport.width),
          h: Math.floor(cssViewport.height),
        });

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

        // Run fast client-side staff & notehead detection once per page for magnetic snapping
        setNotationByPage((prev) => {
          if (prev[currentPage]) return prev;
          const map = analyzePdfPageNotation(canvas);
          return { ...prev, [currentPage]: map };
        });
      } catch (err) {
        // Ignore expected cancellations during rapid zoom/page turns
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
  }, [pdfDoc, currentPage, numPages, zoom, loadingPdf]);

  const canonicalPage = Math.max(1, currentPage + pageOffset);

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

  // Helper to convert pointer client coordinates into normalized 0..1 page coordinates
  function getNormalizedCoords(e: React.PointerEvent<SVGSVGElement>): [number, number] {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const rect = svg.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return [Number(x.toFixed(4)), Number(y.toFixed(4))];
  }

  function mutateActivePage(updater: (bucket: PageDataBucket) => PageDataBucket) {
    if (activeEditLayerId === "scratch") {
      setScratchPages((prev) => {
        const cur = prev[canonicalPage] ?? { marks: [], strokes: [], page_revision: 0 };
        return { ...prev, [canonicalPage]: updater(cur) };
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
            [canonicalPage]: updater(cur),
          },
        };
      });
      setDirtyPages((prev) => new Set(prev).add(`${lid}:${canonicalPage}`));
    }
  }

  const currentNotation = notationByPage[currentPage] ?? null;
  const pageAspect = canvasDims.w / Math.max(1, canvasDims.h);
  // Canonical zoom-invariant SVG coordinate space (width always 1000 units)
  // so fingerings, bowings, slurs, strokes, and placement gaps scale 100% proportionally with zoom!
  const SVG_W = 1000;
  const SVG_H = Math.round(SVG_W / Math.max(0.4, pageAspect));

  const activeEditableBucket = useMemo((): PageDataBucket => {
    if (activeEditLayerId === "scratch") {
      return scratchPages[canonicalPage] ?? { marks: [], strokes: [], page_revision: 0 };
    }
    return (
      layerPagesById[activeEditLayerId]?.[canonicalPage] ?? {
        marks: [],
        strokes: [],
        page_revision: 0,
      }
    );
  }, [activeEditLayerId, scratchPages, layerPagesById, canonicalPage]);

  /**
   * Computes clean musical placement coordinates for a snapped notehead (or free click),
   * positioning bowings & fingerings cleanly above the staff (or below for piano L.H./Pedal)
   * and auto-stacking when another mark already sits on the same notehead!
   */
  const computeSnappedPlacement = useCallback(
    (
      nx: number,
      ny: number,
      snapped: DetectedPdfNote | null,
      placement: "above_bow" | "above_finger" | "below_staff"
    ): { x: number; y: number } => {
      let fx = snapped ? snapped.x : nx;
      let fy = ny;

      // Consistent horizontal engraving lanes per staff (zoom-invariant in canonical SVG_H units):
      // - Fingerings sit on the inner lane right above the top staff line (cleanly below tempo text)
      // - Bowings sit on the same crisp lane by default, and stack cleanly above a fingering ONLY
      //   when that specific note already has a fingering!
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
            fy = avoidCanvasInk(
              canvasRef.current,
              fx,
              fy,
              "up",
              Math.max(sp * 0.55, 0.006),
              2
            );
          }
        } else if (placement === "above_finger") {
          const staffIdeal = snapped.staffTopY - Math.max(sp * 1.25, minFingerGap);
          const noteIdeal = snapped.y - Math.max(sp * 1.9, minNoteFingerGap);
          fy = isAboveStaff ? Math.min(staffIdeal, noteIdeal) : staffIdeal;
          if (isAboveStaff) {
            fy = avoidCanvasInk(
              canvasRef.current,
              fx,
              fy,
              "up",
              Math.max(sp * 0.55, 0.006),
              2
            );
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

  /**
   * Upserts a musical mark on the active editable layer:
   * - Overwrites any existing bowing (`down_bow`/`up_bow`) on the same note instead of stacking.
   * - Overwrites any existing fingering (`fingering`/`thumb`) on the same note & side instead of stacking.
   * - When a note has BOTH a fingering and a bowing, stacks them cleanly in engraving order
   *   (fingering closer to the staff, bowing cleanly above the fingering).
   */
  const upsertNoteMark = useCallback(
    (
      newMark: OverlayMark,
      snapped: DetectedPdfNote | null,
      placement: "above_bow" | "above_finger" | "below_staff"
    ) => {
      const isBowing = newMark.type === "down_bow" || newMark.type === "up_bow";
      const isFingering = newMark.type === "fingering" || newMark.type === "thumb";
      const sp = snapped ? Math.max(0.006, snapped.staffSpace) : 0.01;
      const stackStep = Math.max((15 * markScale) / Math.max(600, SVG_H), sp * 1.55);

      // Same-note match tolerance (horizontal within ~1 notehead, vertical within the same staff zone)
      const isSameNoteSlot = (m: OverlayMark) =>
        m.type !== "slur" &&
        Math.abs(m.x - newMark.x) < 0.014 &&
        Math.abs(m.y - newMark.y) < Math.max(0.055, sp * 5.2);

      mutateActivePage((b) => {
        const nextMarks = b.marks.slice();

        if (isBowing) {
          const existingBowIdx = nextMarks.findIndex(
            (m) => (m.type === "down_bow" || m.type === "up_bow") && isSameNoteSlot(m)
          );
          const existingFinger = nextMarks.find(
            (m) => (m.type === "fingering" || m.type === "thumb") && isSameNoteSlot(m)
          );

          // If there's a fingering on this note, place the bowing cleanly right above it
          let targetY = newMark.y;
          if (existingFinger) {
            targetY = Number(
              Math.max(0.01, Math.min(targetY, existingFinger.y - stackStep)).toFixed(4)
            );
          }

          const finalMark = { ...newMark, y: targetY };
          if (existingBowIdx >= 0) {
            nextMarks[existingBowIdx] = {
              ...finalMark,
              id: nextMarks[existingBowIdx].id,
            };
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
            nextMarks.push(newMark);
            // If a bowing already sits right on the inner lane, nudge it cleanly above the new fingering!
            if (existingBowIdx >= 0) {
              const bow = nextMarks[existingBowIdx];
              if (bow.y > newMark.y - stackStep * 0.85) {
                nextMarks[existingBowIdx] = {
                  ...bow,
                  y: Number(Math.max(0.01, newMark.y - stackStep).toFixed(4)),
                };
              }
            }
          }
          return { ...b, marks: nextMarks };
        }

        nextMarks.push(newMark);
        return { ...b, marks: nextMarks };
      });
    },
    [markScale, SVG_H, mutateActivePage]
  );

  function handleOverlayPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    const [nx, ny] = getNormalizedCoords(e);

    if (tool === "select") {
      // Clicking empty canvas clears selection
      if (e.target === svgRef.current) {
        setSelectedMarkId(null);
      }
      return;
    }

    e.preventDefault();
    const snapped = snapToNote
      ? findNearestPdfNote(currentNotation, nx, ny, pageAspect)
      : null;

    if (tool === "gesture") {
      e.currentTarget.setPointerCapture(e.pointerId);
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

    if (tool === "down_bow" || tool === "up_bow") {
      const pos = computeSnappedPlacement(nx, ny, snapped, "above_bow");
      const mark: OverlayMark = {
        id: uid("m"),
        type: tool,
        x: pos.x,
        y: pos.y,
        color: inkColor,
        scale: 1,
      };
      upsertNoteMark(mark, snapped, "above_bow");
      return;
    }

    if (tool === "fingering") {
      const pos = computeSnappedPlacement(nx, ny, snapped, "above_finger");
      const mark: OverlayMark = {
        id: uid("f"),
        type: fingeringChoice === "ϙ" ? "thumb" : "fingering",
        x: pos.x,
        y: pos.y,
        text: fingeringChoice,
        color: inkColor,
        scale: 1,
      };
      upsertNoteMark(mark, snapped, "above_finger");
      return;
    }

    if (tool === "text") {
      const label = textStamp.trim() || "note";
      const isDyn = /^(?:ppp|pp|p|mp|mf|f|ff|fff|sfz|fp|sub\.\s*p|cresc\.|dim\.)$/i.test(
        label
      );
      const mark: OverlayMark = {
        id: uid("t"),
        type: (isDyn ? "dynamic" : "text") as OverlayMarkType,
        x: nx,
        y: ny,
        text: label,
        color: inkColor,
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
      return;
    }
  }

  function handleOverlayPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const [nx, ny] = getNormalizedCoords(e);

    // 1. Reshaping a selected Slur's apex control handle
    //    Automatically flips endpoints between TOP of notehead (arch up) & BOTTOM of notehead (arch down)!
    if (draggingSlurId) {
      mutateActivePage((b) => ({
        ...b,
        marks: b.marks.map((m) => {
          if (m.id !== draggingSlurId || typeof m.x2 !== "number" || typeof m.y2 !== "number") {
            return m;
          }

          // Resolve notehead centers (from stored anchorY or live note detection fallback)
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
          // Quadratic Bezier midpoint at t=0.5 is 0.5*mid + 0.5*ctrl -> ctrlOffset = 2*(cursor - mid)
          let curveHeight = Math.max(-0.12, Math.min(0.12, (ny - midY) * 2));
          // Keep a clean minimum arch in the chosen direction so it never flattens through the noteheads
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
      }));
      return;
    }

    // 2. Nudging a selected mark in Preview/Select mode
    if (draggingMarkId) {
      mutateActivePage((b) => ({
        ...b,
        marks: b.marks.map((m) =>
          m.id === draggingMarkId ? { ...m, x: nx, y: ny } : m
        ),
      }));
      return;
    }

    // 3. Active Quick Gesture drag
    if (gestureDrag) {
      setGestureDrag((prev) =>
        prev ? { ...prev, curClientX: e.clientX, curClientY: e.clientY } : null
      );
      return;
    }

    // 4. Active Slur drag (snap endpoint to notehead!)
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

    // 5. Active Freehand / Highlighter stroke
    if (draftStroke) {
      setDraftStroke((prev) => {
        if (!prev) return null;
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(nx - last[0], ny - last[1]) < 0.0025) return prev;
        return { ...prev, points: [...prev.points, [nx, ny]] };
      });
      return;
    }

    // 6. Magnetic hover reticle for note-snappable tools
    if (
      snapToNote &&
      (tool === "gesture" ||
        tool === "down_bow" ||
        tool === "up_bow" ||
        tool === "fingering" ||
        tool === "slur")
    ) {
      const near = findNearestPdfNote(currentNotation, nx, ny, pageAspect);
      setHoveredSnapNote((prev) => (prev?.id === near?.id ? prev : near));
    } else if (hoveredSnapNote) {
      setHoveredSnapNote(null);
    }
  }

  function handleOverlayPointerUp() {
    if (draggingSlurId) {
      setDraggingSlurId(null);
      return;
    }
    if (draggingMarkId) {
      setDraggingMarkId(null);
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
          color: res.color,
          scale: 1,
        };
        upsertNoteMark(mark, gestureDrag.snappedNote, res.placement);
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
          color: inkColor,
        };
        mutateActivePage((b) => ({ ...b, marks: [...b.marks, mark] }));
        setSelectedMarkId(newId);
      }
      setDraftSlur(null);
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
    const bucket = layerPagesById[lid]?.[canonicalPage];
    if (!bucket) return;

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
          page_number: canonicalPage,
          marks: bucket.marks,
          strokes: bucket.strokes,
        }),
      });
      const data = (await res.json()) as { error?: string; pages?: ScoreLayerPage[] };
      if (!res.ok) {
        setStatusToast(data.error || "Could not save page markings.");
      } else {
        setDirtyPages((prev) => {
          const next = new Set(prev);
          next.delete(`${lid}:${canonicalPage}`);
          return next;
        });
        const saved = data.pages?.[0];
        if (saved) {
          setLayerPagesById((prev) => ({
            ...prev,
            [lid]: {
              ...(prev[lid] ?? {}),
              [canonicalPage]: {
                marks: parseMarks(saved.marks),
                strokes: parseStrokes(saved.strokes),
                page_revision: saved.page_revision,
              },
            },
          }));
        }
        setStatusToast(`Saved page ${canonicalPage} to Opus Archive.`);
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

  async function handleSaveFingerprintToRegistry() {
    if (!accessToken || !pdfFile || !fileSha256) {
      setStatusToast("Sign in via My Studio to save PDF fingerprints to the registry.");
      return;
    }
    const targetSf = matchStatus?.scoreFile ?? scoreFiles[0] ?? null;
    setSavingFingerprint(true);
    try {
      const imslpMatch = pdfFile.name.match(/IMSLP\d{4,}/i);
      const res = await fetch("/api/v1/scores/files", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          work_id: workId,
          source: imslpMatch || targetSf?.source === "imslp" ? "imslp" : "publisher_scan",
          imslp_file_id: targetSf?.imslp_file_id ?? (imslpMatch ? imslpMatch[0].toUpperCase() : undefined),
          imslp_filename: targetSf?.imslp_filename ?? pdfFile.name,
          part_name: targetSf?.part_name ?? pdfFile.name.replace(/\.pdf$/i, ""),
          file_sha256: fileSha256,
          page_count: numPages,
          page_fingerprints: computedFingerprints,
        }),
      });
      const data = (await res.json()) as { file?: ScoreFile; error?: string };
      if (!res.ok) {
        setStatusToast(data.error || "Could not save fingerprints.");
      } else {
        setMatchStatus((prev) => ({
          ...(prev ?? { matched: true }),
          matched: true,
          tier: "exact_sha256",
          confidence: 1.0,
          scoreFile: data.file ?? prev?.scoreFile,
        }));
        setStatusToast(
          `Saved SHA-256 + ${computedFingerprints.length} perceptual page hashes to Opus Archive.`
        );
        onLayersUpdated?.();
      }
    } finally {
      setSavingFingerprint(false);
    }
  }

  function toggleLayerVisibility(id: number) {
    setVisibleLayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function renderMarkSvg(
    mark: OverlayMark,
    fallbackColor: string,
    layerKey: number | "scratch"
  ) {
    const [mx, my] = mapPoint(mark.x, mark.y);
    const W = SVG_W;
    const H = SVG_H;
    const px = mx * W;
    const py = my * H;
    const s = (mark.scale ?? 1) * markScale;
    const color = mark.color || fallbackColor;
    const isEditableLayer = layerKey === activeEditLayerId;
    const isErasable = tool === "eraser" && isEditableLayer;
    const isSelectable = (tool === "select" || tool === "slur") && isEditableLayer;
    const isSelected = selectedMarkId === mark.id && isEditableLayer;
    const commonProps = {
      key: `${layerKey}-${mark.id}`,
      onClick: isErasable
        ? (ev: React.MouseEvent) => {
            ev.stopPropagation();
            eraseItem(layerKey, "mark", mark.id);
          }
        : isSelectable
          ? (ev: React.MouseEvent) => {
              ev.stopPropagation();
              setSelectedMarkId(mark.id);
            }
          : undefined,
      onPointerDown:
        tool === "select" && isEditableLayer && mark.type !== "slur"
          ? (ev: React.PointerEvent) => {
              ev.stopPropagation();
              setSelectedMarkId(mark.id);
              setDraggingMarkId(mark.id);
            }
          : undefined,
      style: {
        cursor: isErasable
          ? "pointer"
          : tool === "select" && isEditableLayer
            ? "grab"
            : undefined,
      },
    };

    if (mark.type === "down_bow") {
      // Crisp vector Down-Bow (⊓)
      const hw = 5.8 * s;
      const hh = 7.6 * s;
      return (
        <g {...commonProps} transform={`translate(${px}, ${py})`}>
          <path
            d={`M ${-hw} ${hh * 0.5} L ${-hw} ${-hh * 0.5} L ${hw} ${-hh * 0.5} L ${hw} ${hh * 0.5}`}
            fill="none"
            stroke={color}
            strokeWidth={1.9 * s}
            strokeLinecap="square"
          />
          <rect
            x={-hw}
            y={-hh * 0.5}
            width={hw * 2}
            height={3.2 * s}
            fill={color}
          />
        </g>
      );
    }

    if (mark.type === "up_bow") {
      // Crisp vector Up-Bow (∨)
      const hw = 5.5 * s;
      const hh = 9.2 * s;
      return (
        <g {...commonProps} transform={`translate(${px}, ${py})`}>
          <path
            d={`M ${-hw} ${-hh * 0.55} L 0 ${hh * 0.55} L ${hw} ${-hh * 0.55}`}
            fill="none"
            stroke={color}
            strokeWidth={1.9 * s}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    if (mark.type === "slur" && typeof mark.x2 === "number" && typeof mark.y2 === "number") {
      const [mx2, my2] = mapPoint(mark.x2, mark.y2);
      const x2 = mx2 * W;
      const y2 = my2 * H;
      const shift = mark.curveShift ?? 0;
      const midX = (px + x2) / 2 + (x2 - px) * shift;
      const ch = (mark.curveHeight ?? -0.018) * H;
      const midY = (py + y2) / 2 + ch;
      // Actual apex point on the quadratic curve at t=0.5: 0.25*P0 + 0.5*C + 0.25*P1
      const apexX = 0.25 * px + 0.5 * midX + 0.25 * x2;
      const apexY = 0.25 * py + 0.5 * midY + 0.25 * y2;
      return (
        <g key={`${layerKey}-${mark.id}`}>
          {/* Wider invisible hit target for easy click/erase/selection */}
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
                  setDraggingSlurId(mark.id);
                }}
              />
            </g>
          )}
        </g>
      );
    }

    if (mark.type === "fingering" || mark.type === "thumb") {
      return (
        <text
          {...commonProps}
          x={px}
          y={py}
          fill={color}
          fontSize={12.5 * s}
          fontWeight={700}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          style={{
            cursor: isErasable ? "pointer" : undefined,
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

    if (mark.type === "dynamic") {
      return (
        <text
          {...commonProps}
          x={px}
          y={py}
          fill={color}
          fontSize={16 * s}
          fontWeight={800}
          fontStyle="italic"
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="Georgia, Cambria, serif"
          style={{
            cursor: isErasable ? "pointer" : undefined,
            paintOrder: "stroke",
            stroke: "#ffffff",
            strokeWidth: 3.5,
          }}
        >
          {mark.text || "mf"}
        </text>
      );
    }

    if (mark.type === "breath") {
      return (
        <text
          {...commonProps}
          x={px}
          y={py}
          fill={color}
          fontSize={22 * s}
          fontWeight={700}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="Georgia, serif"
        >
          ,
        </text>
      );
    }

    if (mark.type === "comment") {
      const label = (mark.text || "Note").slice(0, 64);
      const boxW = Math.min(240, Math.max(72, label.length * 6.2 + 16));
      return (
        <g {...commonProps} transform={`translate(${px}, ${py})`}>
          <rect
            x={0}
            y={-12 * s}
            width={boxW}
            height={22 * s}
            rx={6}
            fill="#fffbeb"
            fillOpacity={0.95}
            stroke={color}
            strokeWidth={1.2}
          />
          <text
            x={8}
            y={0}
            fill="#1c1917"
            fontSize={10.5 * s}
            fontWeight={500}
            dominantBaseline="central"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            {label}
          </text>
        </g>
      );
    }

    // String label, rehearsal box, cut, or general text
    return (
      <text
        {...commonProps}
        x={px}
        y={py}
        fill={color}
        fontSize={13 * s}
        fontWeight={700}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
        style={{
          cursor: isErasable ? "pointer" : undefined,
          paintOrder: "stroke",
          stroke: "#ffffff",
          strokeWidth: 3,
        }}
      >
        {mark.text || mark.type}
      </text>
    );
  }

  function renderStrokeSvg(
    stroke: OverlayStroke,
    layerKey: number | "scratch"
  ) {
    if (stroke.points.length < 2) return null;
    const W = SVG_W;
    const H = SVG_H;
    const d = stroke.points
      .map(([x, y], idx) => {
        const [mx, my] = mapPoint(x, y);
        return `${idx === 0 ? "M" : "L"} ${(mx * W).toFixed(1)} ${(my * H).toFixed(1)}`;
      })
      .join(" ");
    const isErasable = tool === "eraser" && layerKey === activeEditLayerId;
    return (
      <path
        key={`${layerKey}-${stroke.id}`}
        d={d}
        fill="none"
        stroke={stroke.color}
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

  if (!isOpen) return null;

  const activeLayerDirty =
    activeEditLayerId !== "scratch" &&
    dirtyPages.has(`${activeEditLayerId}:${canonicalPage}`);

  const totalVisibleMarksOnPage =
    layers.reduce((sum, l) => {
      if (!visibleLayerIds.has(l.id)) return sum;
      const b = layerPagesById[l.id]?.[canonicalPage];
      return sum + (b ? b.marks.length + b.strokes.length : 0);
    }, 0) +
    ((scratchPages[canonicalPage]?.marks.length ?? 0) +
      (scratchPages[canonicalPage]?.strokes.length ?? 0));

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0e0d0b]/95 backdrop-blur-sm flex flex-col text-stone-100"
      role="dialog"
      aria-modal="true"
      aria-label="Live PDF Score & Shared Overlay Preview"
    >
      {/* Top Studio Bar */}
      <div className="px-4 py-2.5 bg-[#171512] border-b border-stone-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setShowSidebar((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-stone-800/80 hover:bg-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-[#d4af6a]" />
            Layers ({visibleLayerIds.size})
          </button>

          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#f3efe6] truncate max-w-[260px] sm:max-w-[380px]">
              {pdfFile ? pdfFile.name : "Local PDF Overlay Previewer"}
            </div>
            <div className="text-[11px] text-stone-400 flex items-center gap-2 flex-wrap">
              <span>Zero upload — PDF stays in your browser</span>
              {matchStatus?.matched && matchStatus.scoreFile && (
                <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3 h-3" />
                  Matched {matchStatus.scoreFile.imslp_file_id || matchStatus.scoreFile.part_name} (
                  {Math.round((matchStatus.confidence ?? 1) * 100)}% · {matchStatus.tier})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={filePickerRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) loadLocalPdf(f);
              if (filePickerRef.current) filePickerRef.current.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => filePickerRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-950/60 border border-amber-700/60 hover:bg-amber-900/50 text-xs font-medium text-[#e3c27d] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {pdfFile ? "Switch PDF" : "Open Local PDF"}
          </button>

          {pdfDoc && (
            <>
              <div className="inline-flex items-center rounded-lg border border-stone-700 bg-stone-900 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="px-2 py-1.5 hover:bg-stone-800 disabled:opacity-40 cursor-pointer"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2.5 text-xs font-mono text-stone-200">
                  p.{currentPage}/{numPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
                  disabled={currentPage >= numPages}
                  className="px-2 py-1.5 hover:bg-stone-800 disabled:opacity-40 cursor-pointer"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="inline-flex items-center rounded-lg border border-stone-700 bg-stone-900 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                  className="px-2 py-1.5 hover:bg-stone-800 cursor-pointer"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-[11px] font-mono text-stone-300">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                  className="px-2 py-1.5 hover:bg-stone-800 cursor-pointer"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-stone-700 hover:bg-stone-800 text-stone-300 cursor-pointer"
            aria-label="Close preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Annotation / Stamp Toolbar (shown when PDF is loaded) */}
      {pdfDoc && (
        <div className="px-4 py-2 bg-[#1c1915] border-b border-stone-800/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "gesture", label: "Quick Gesture", icon: Hand },
                { id: "select", label: "Select", icon: MousePointer2 },
                { id: "slur", label: "⌒ Slur", icon: null },
                { id: "down_bow", label: "⊓", icon: null },
                { id: "up_bow", label: "∨", icon: null },
                { id: "fingering", label: `Finger (${fingeringChoice})`, icon: null },
                { id: "text", label: "Text/Dyn", icon: Type },
                { id: "pen", label: "Pen", icon: PenTool },
                { id: "highlighter", label: "Highlight", icon: Highlighter },
                { id: "eraser", label: "Erase", icon: Eraser },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTool(t.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    tool === t.id
                      ? "bg-[#d4af6a] text-stone-950"
                      : "bg-stone-800/70 text-stone-300 hover:bg-stone-700"
                  }`}
                >
                  {Icon && <Icon className="w-3 h-3" />}
                  {t.label}
                </button>
              );
            })}

            {/* Magnetic Notehead Snap Toggle */}
            <button
              type="button"
              onClick={() => setSnapToNote((v) => !v)}
              title="Snap gestures, bowings, fingerings & slurs magnetically to detected noteheads (N)"
              className={`ml-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                snapToNote
                  ? "bg-amber-950/70 border-amber-600/70 text-[#e3c27d]"
                  : "bg-stone-900 border-stone-700 text-stone-400 hover:text-stone-200"
              }`}
            >
              <Magnet className="w-3 h-3" />
              Snap {snapToNote ? "ON" : "OFF"}
              {snapToNote && currentNotation && (
                <span className="font-mono text-[10px] opacity-80">
                  ({currentNotation.notes.length})
                </span>
              )}
            </button>

            {tool === "gesture" && (
              <div className="inline-flex items-center gap-0.5 ml-1 pl-2 border-l border-stone-700">
                <button
                  type="button"
                  onClick={() => setGestureProfile("strings")}
                  className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                    gestureProfile === "strings"
                      ? "bg-stone-200 text-stone-950"
                      : "bg-stone-800 text-stone-400 hover:text-stone-200"
                  }`}
                >
                  Strings
                </button>
                <button
                  type="button"
                  onClick={() => setGestureProfile("piano")}
                  className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                    gestureProfile === "piano"
                      ? "bg-stone-200 text-stone-950"
                      : "bg-stone-800 text-stone-400 hover:text-stone-200"
                  }`}
                >
                  Piano
                </button>
                <span className="hidden xl:inline text-[10px] font-mono text-stone-400 ml-1.5">
                  {gestureProfile === "strings"
                    ? "↓⊓ ↑∨ →1–4 ←ϙ"
                    : "→1–5(RH) ←1–5(LH) ↓Ped ↑✳"}
                </span>
              </div>
            )}

            {tool === "fingering" && (
              <div className="inline-flex items-center gap-0.5 ml-1 pl-2 border-l border-stone-700">
                {FINGERING_CHOICES.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFingeringChoice(f)}
                    className={`w-6 h-6 rounded text-xs font-bold cursor-pointer ${
                      fingeringChoice === f
                        ? "bg-sky-500 text-white"
                        : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}

            {tool === "text" && (
              <input
                type="text"
                value={textStamp}
                onChange={(e) => setTextStamp(e.target.value)}
                placeholder="sub. p / VI-DE"
                className="ml-1 px-2 py-1 w-28 rounded bg-stone-900 border border-stone-700 text-xs text-stone-100"
              />
            )}

            {tool !== "select" && tool !== "eraser" && tool !== "highlighter" && (
              <div className="inline-flex items-center gap-1 ml-1 pl-2 border-l border-stone-700">
                {INK_PALETTE.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.label}
                    onClick={() => setInkColor(c.hex)}
                    className={`w-4 h-4 rounded-full border-2 cursor-pointer ${
                      inkColor === c.hex ? "border-white scale-110" : "border-stone-600"
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-400">
              <span>Drawing on:</span>
              <select
                value={activeEditLayerId}
                onChange={(e) =>
                  setActiveEditLayerId(
                    e.target.value === "scratch" ? "scratch" : Number(e.target.value)
                  )
                }
                className="px-2 py-1 rounded bg-stone-900 border border-stone-700 text-xs text-stone-200"
              >
                <option value="scratch">Local Scratch Preview</option>
                {ownedLayers.map((ol) => (
                  <option key={ol.id} value={ol.id}>
                    {ol.title} (Owned)
                  </option>
                ))}
              </select>
            </label>

            {activeEditLayerId !== "scratch" && (
              <button
                type="button"
                onClick={handleSaveActivePage}
                disabled={savingPage || !activeLayerDirty}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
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
      )}

      {/* Toast message */}
      {statusToast && (
        <div className="px-4 py-1.5 bg-amber-950/70 border-b border-amber-800/60 text-xs text-[#e3c27d] flex items-center justify-between">
          <span>{statusToast}</span>
          <button
            type="button"
            onClick={() => setStatusToast(null)}
            className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Sidebar: Layers, Alignment & Fingerprint Controls */}
        {showSidebar && (
          <aside className="w-72 sm:w-80 shrink-0 bg-[#151310] border-r border-stone-800 overflow-y-auto p-4 space-y-5">
            {/* Layer Alignment / Offset Controls */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#d4af6a]" />
                Overlay Alignment
              </div>

              <div className="rounded-xl bg-stone-900/80 border border-stone-800 p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-stone-200 font-medium">Page Offset</div>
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
                    <span>Mark Size</span>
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
                    <span>Overlay Opacity</span>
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
            </div>

            {/* Composable Layers Stack */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                  Shared Layers ({layers.length})
                </span>
                {loadingLayers && <Loader2 className="w-3.5 h-3.5 animate-spin text-stone-400" />}
              </div>

              {layers.length === 0 ? (
                <p className="text-xs text-stone-500">
                  No saved layers for this work yet. Use the toolbar above to test stamps & ink on
                  your local scratch layer!
                </p>
              ) : (
                <div className="space-y-2">
                  {layers.map((layer) => {
                    const isVisible = visibleLayerIds.has(layer.id);
                    const pagesMap = layerPagesById[layer.id] ?? {};
                    const annotatedNums = Object.entries(pagesMap)
                      .filter(([, b]) => b.marks.length + b.strokes.length > 0)
                      .map(([n]) => Number(n))
                      .sort((a, b) => a - b);
                    const isOwned = Boolean(userId && layer.owner_user_id === userId);
                    const dotColor = LAYER_COLORS[layer.layer_type] ?? "#d4af6a";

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
                            onClick={() => toggleLayerVisibility(layer.id)}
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
                            onClick={() => toggleLayerVisibility(layer.id)}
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
              )}
            </div>

            {/* Client-Side Fingerprint & Save to Registry */}
            {pdfFile && fileSha256 && (
              <div className="rounded-xl bg-stone-900/70 border border-stone-800 p-3 space-y-2 text-[11px]">
                <div className="font-semibold text-stone-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#d4af6a]" />
                  PDF Fingerprint
                </div>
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
            )}
          </aside>
        )}

        {/* Right Canvas Area: PDF Page + Crisp SVG Overlay */}
        <div
          className="flex-1 overflow-auto bg-[#0b0a09] flex flex-col items-center p-4 sm:p-6"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f && f.name.toLowerCase().endsWith(".pdf")) {
              loadLocalPdf(f);
            }
          }}
        >
          {loadingPdf ? (
            <div className="my-auto flex flex-col items-center gap-3 text-stone-400">
              <Loader2 className="w-7 h-7 animate-spin text-[#d4af6a]" />
              <p className="text-sm">Rendering PDF & computing perceptual ink fingerprints...</p>
            </div>
          ) : !pdfDoc ? (
            <div className="my-auto max-w-md w-full rounded-2xl border-2 border-dashed border-stone-700 bg-[#151310] p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-950/60 border border-amber-800/60 flex items-center justify-center mx-auto">
                <Upload className="w-6 h-6 text-[#d4af6a]" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-serif text-lg font-bold text-[#f3efe6]">
                  Drop or Choose Your IMSLP PDF
                </h3>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Select a downloaded PDF score or orchestral part from your computer. It renders
                  100% locally in your browser (never uploaded) and overlays all toggled{" "}
                  <strong>Bowings, Fingerings, Cuts & Ink</strong> layers live on the sheet music.
                </p>
              </div>
              {pdfError && (
                <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-900/60 rounded-lg px-3 py-2">
                  {pdfError}
                </p>
              )}
              <button
                type="button"
                onClick={() => filePickerRef.current?.click()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#d4af6a] hover:bg-[#e3c27d] text-stone-950 text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Select Local PDF File
              </button>
              <p className="text-[11px] text-stone-500">
                Tip: Download the matched IMSLP PDF from the &ldquo;Matched PDF on IMSLP&rdquo;
                link, then drop it right here!
              </p>
            </div>
          ) : (
            <div className="space-y-3 flex flex-col items-center">
              <div className="text-[11px] text-stone-400 flex items-center gap-3">
                <span>
                  Viewing PDF page <strong className="text-stone-200">{currentPage}</strong> of{" "}
                  {numPages}
                </span>
                <span>·</span>
                <span>
                  Showing <strong className="text-[#e3c27d]">{totalVisibleMarksOnPage}</strong>{" "}
                  overlay marks for canonical page {canonicalPage}
                </span>
              </div>

              {/* Stacked PDF Canvas + Interactive SVG Overlay */}
              <div
                className="relative shadow-2xl rounded-sm overflow-hidden bg-white select-none"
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
                    if (!gestureDrag && !draftSlur && !draftStroke) {
                      setHoveredSnapNote(null);
                    }
                  }}
                  className="absolute inset-0 touch-none"
                  style={{
                    opacity: overlayOpacity,
                    cursor:
                      tool === "select"
                        ? "default"
                        : tool === "eraser"
                          ? "not-allowed"
                          : "crosshair",
                  }}
                >
                  {/* Render all visible database layers */}
                  {layers.map((layer) => {
                    if (!visibleLayerIds.has(layer.id)) return null;
                    const bucket = layerPagesById[layer.id]?.[canonicalPage];
                    if (!bucket) return null;
                    const fallback = LAYER_COLORS[layer.layer_type] ?? "#b91c1c";
                    return (
                      <g key={`layer-${layer.id}`}>
                        {bucket.strokes.map((st) => renderStrokeSvg(st, layer.id))}
                        {bucket.marks.map((mk) => renderMarkSvg(mk, fallback, layer.id))}
                      </g>
                    );
                  })}

                  {/* Render local scratch preview layer */}
                  {scratchPages[canonicalPage] && (
                    <g key="layer-scratch">
                      {scratchPages[canonicalPage].strokes.map((st) =>
                        renderStrokeSvg(st, "scratch")
                      )}
                      {scratchPages[canonicalPage].marks.map((mk) =>
                        renderMarkSvg(mk, inkColor, "scratch")
                      )}
                    </g>
                  )}

                  {/* Magnetic Notehead Hover Reticle */}
                  {hoveredSnapNote && !gestureDrag && (
                    <g
                      transform={`translate(${hoveredSnapNote.x * SVG_W}, ${hoveredSnapNote.y * SVG_H})`}
                      className="pointer-events-none"
                    >
                      <circle
                        r={12}
                        fill="rgba(212, 175, 106, 0.22)"
                        stroke="#9a7432"
                        strokeWidth={1.8}
                        strokeDasharray="3 2"
                      />
                      <circle r={2.5} fill="#9a7432" />
                    </g>
                  )}

                  {/* Active in-progress Slur preview */}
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

                  {/* Active in-progress Freehand Stroke preview */}
                  {draftStroke && renderStrokeSvg(draftStroke, "scratch")}

                  {/* Live Radial HUD for Directional Quick Gesture (Strings & Piano) */}
                  {gestureDrag && (() => {
                    const dx = gestureDrag.curClientX - gestureDrag.startClientX;
                    const dy = gestureDrag.curClientY - gestureDrag.startClientY;
                    const gp = resolvePdfGesture(gestureProfile, dx, dy);
                    const gx = gestureDrag.nx * SVG_W;
                    const gy = gestureDrag.ny * SVG_H;
                    const targetPos = gp.active
                      ? computeSnappedPlacement(
                          gestureDrag.nx,
                          gestureDrag.ny,
                          gestureDrag.snappedNote,
                          gp.placement
                        )
                      : null;

                    return (
                      <g className="pointer-events-none">
                        {/* Dashed guide from snapped notehead to clean above/below-staff landing spot */}
                        {targetPos && (
                          <>
                            <line
                              x1={gx}
                              y1={gy}
                              x2={targetPos.x * SVG_W}
                              y2={targetPos.y * SVG_H}
                              stroke="#9a7432"
                              strokeWidth={1.3}
                              strokeDasharray="3 3"
                            />
                            <circle
                              cx={targetPos.x * SVG_W}
                              cy={targetPos.y * SVG_H}
                              r={4}
                              fill={gp.color}
                              fillOpacity={0.35}
                              stroke={gp.color}
                              strokeWidth={1.2}
                            />
                          </>
                        )}

                        <g transform={`translate(${gx}, ${gy})`}>
                          <circle
                            r={24}
                            fill="rgba(26, 24, 22, 0.08)"
                            stroke="#9a7432"
                            strokeWidth={1.4}
                            strokeDasharray="3 3"
                          />

                          {!gp.active ? (
                            <g
                              fontSize={10.5}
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
                              <text
                                textAnchor="middle"
                                dominantBaseline="central"
                                fill={gp.color}
                                stroke="#fffdf9"
                                strokeWidth={4}
                                paintOrder="stroke"
                                fontSize={22 * markScale}
                                fontWeight={800}
                                fontFamily={
                                  gp.markType === "fingering" || gp.markType === "thumb"
                                    ? "ui-monospace, monospace"
                                    : "Georgia, serif"
                                }
                              >
                                {gp.symbol}
                              </text>

                              {/* Tactile Finger Stepper Rail (1–4 Strings / 1–5 Piano) */}
                              {gp.fingerIndex && gp.maxFingers && (
                                <g
                                  transform={`translate(${
                                    gp.direction === "left" ? -gp.maxFingers * 22 - 22 : 24
                                  }, -12)`}
                                >
                                  <rect
                                    x={0}
                                    y={0}
                                    width={gp.maxFingers * 22 + 8}
                                    height={24}
                                    rx={8}
                                    fill="#1a1816"
                                    fillOpacity={0.94}
                                    stroke="#d4af6a"
                                    strokeWidth={1}
                                  />
                                  {Array.from({ length: gp.maxFingers }).map((_, idx) => {
                                    const num = idx + 1;
                                    const active = num === gp.fingerIndex;
                                    return (
                                      <g
                                        key={num}
                                        transform={`translate(${4 + idx * 22}, 2)`}
                                      >
                                        <rect
                                          width={20}
                                          height={20}
                                          rx={5}
                                          fill={active ? "#d4af6a" : "transparent"}
                                        />
                                        <text
                                          x={10}
                                          y={10.5}
                                          textAnchor="middle"
                                          dominantBaseline="central"
                                          fontSize={11}
                                          fontWeight={700}
                                          fontFamily="ui-monospace, monospace"
                                          fill={active ? "#1a1816" : "#a8a29e"}
                                        >
                                          {num}
                                        </text>
                                      </g>
                                    );
                                  })}
                                </g>
                              )}
                            </>
                          )}
                        </g>
                      </g>
                    );
                  })()}
                </svg>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

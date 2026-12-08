"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  FlipVertical2,
  Copy,
  Layers,
  Sparkles,
} from "lucide-react";
import {
  HIGHLIGHTER_COLORS,
  INK_COLORS,
  MUSIC_STAMPS,
  getAnnotationLayer,
  type AnnotationLayer,
  type AnnotationType,
  type MusicStampDef,
  type ScoreAnnotation,
} from "@/lib/excerpts";

type EditorTool =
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

interface InteractiveScoreStageProps {
  musicxml: string | null;
  scoreImageUrl: string | null;
  annotations: ScoreAnnotation[];
  canEdit: boolean;
  onChangeAnnotations: (next: ScoreAnnotation[]) => void;
  onRequestFork?: () => void;
}

const CANONICAL_WIDTH = 960;

const SIZE_FONT_PX: Record<"sm" | "md" | "lg", number> = {
  sm: 13,
  md: 17,
  lg: 23,
};

interface MeasureBox {
  measureNumber: number;
  x: number; // 0..100
  y: number;
  w: number;
  h: number;
}

function buildSmoothPath(
  points: [number, number][],
  vbW: number,
  vbH: number
): string {
  if (points.length === 0) return "";
  const px = (p: [number, number]) => [(p[0] / 100) * vbW, (p[1] / 100) * vbH];
  if (points.length === 1) {
    const [x, y] = px(points[0]);
    return `M ${x.toFixed(1)} ${y.toFixed(1)} l 0.1 0.1`;
  }
  const [x0, y0] = px(points[0]);
  let d = `M ${x0.toFixed(1)} ${y0.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x1, y1] = px(points[i]);
    const [x2, y2] = px(points[i + 1]);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    d += ` Q ${x1.toFixed(1)} ${y1.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const [xl, yl] = px(points[points.length - 1]);
  d += ` L ${xl.toFixed(1)} ${yl.toFixed(1)}`;
  return d;
}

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

export function InteractiveScoreStage({
  musicxml,
  scoreImageUrl,
  annotations,
  canEdit,
  onChangeAnnotations,
  onRequestFork,
}: InteractiveScoreStageProps) {
  const osmdContainerRef = useRef<HTMLDivElement | null>(null);
  const svgOverlayRef = useRef<SVGSVGElement | null>(null);

  const hasXml = Boolean(musicxml && musicxml.trim().length > 0);
  const hasImage = Boolean(scoreImageUrl && scoreImageUrl.trim().length > 0);

  const [viewMode, setViewMode] = useState<"xml" | "image">(
    hasXml ? "xml" : "image"
  );
  const [zoom, setZoom] = useState<number>(1.0);
  const [rendering, setRendering] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Canonical SVG coordinate space (locked to OSMD's 960px engraving or image aspect ratio)
  const [pageBox, setPageBox] = useState<{ width: number; height: number }>({
    width: CANONICAL_WIDTH,
    height: 460,
  });
  const [measureBoxes, setMeasureBoxes] = useState<MeasureBox[]>([]);

  // Sandbox try-tools toggle for read-only visitors
  const [sandboxOpen, setSandboxOpen] = useState<boolean>(false);
  const editorActive = canEdit || sandboxOpen;

  // Layer visibility toggles (ForScore-style layers)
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

  // Score Reader Editor State
  const [activeTool, setActiveTool] = useState<EditorTool>("stamp");
  const [stampGroup, setStampGroup] =
    useState<MusicStampDef["group"]>("bowings");
  const [activeStamp, setActiveStamp] = useState<MusicStampDef>(
    MUSIC_STAMPS[0]
  );
  const [inkColor, setInkColor] = useState<string>("#b91c1c");
  const [highlightColor, setHighlightColor] = useState<string>("#facc15");
  const [markSize, setMarkSize] = useState<"sm" | "md" | "lg">("md");
  const [strokeWidth, setStrokeWidth] = useState<number>(2.5);
  const [slurFlip, setSlurFlip] = useState<boolean>(false);
  const [customTextDraft, setCustomTextDraft] = useState<string>("with violas");
  const [commentDraft, setCommentDraft] = useState<string>("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<ScoreAnnotation[][]>([]);
  const [redoStack, setRedoStack] = useState<ScoreAnnotation[][]>([]);

  // Live drawing / dragging interaction state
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
    startX: number;
    startY: number;
    orig: ScoreAnnotation;
    moved: boolean;
  } | null>(null);

  // Keep viewMode synced if available formats change
  useEffect(() => {
    if (viewMode === "xml" && !hasXml && hasImage) setViewMode("image");
    else if (viewMode === "image" && !hasImage && hasXml) setViewMode("xml");
  }, [hasXml, hasImage, viewMode]);

  // Render MusicXML at FIXED 960px canonical width -> responsive SVG viewBox (ZERO reflow drift!)
  useEffect(() => {
    if (viewMode !== "xml" || !hasXml || !osmdContainerRef.current) return;

    let cancelled = false;
    const container = osmdContainerRef.current;

    async function renderFixedCanonicalScore() {
      setRendering(true);
      setRenderError(null);
      try {
        const { OpenSheetMusicDisplay } = await import(
          "opensheetmusicdisplay"
        );
        if (cancelled) return;

        // Render inside an isolated fixed-width host so OSMD ALWAYS lays out the exact same systems
        const scratch = document.createElement("div");
        scratch.style.position = "fixed";
        scratch.style.left = "-99999px";
        scratch.style.top = "0";
        scratch.style.width = `${CANONICAL_WIDTH}px`;
        scratch.style.visibility = "hidden";
        document.body.appendChild(scratch);

        try {
          const osmd = new OpenSheetMusicDisplay(scratch, {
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
          osmd.zoom = 1.0;
          osmd.render();
          if (cancelled) return;

          const svg = scratch.querySelector("svg");
          if (svg) {
            const rawW =
              Number(svg.getAttribute("width")) ||
              svg.getBoundingClientRect().width ||
              CANONICAL_WIDTH;
            const rawH =
              Number(svg.getAttribute("height")) ||
              svg.getBoundingClientRect().height ||
              460;

            svg.setAttribute("viewBox", `0 0 ${rawW} ${rawH}`);
            svg.removeAttribute("width");
            svg.removeAttribute("height");
            svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
            svg.style.width = "100%";
            svg.style.height = "auto";
            svg.style.display = "block";

            // Extract measure bounding boxes from OSMD GraphicSheet (1 unit = 10px at zoom 1.0)
            const boxes: MeasureBox[] = [];
            try {
              const measureList = osmd.GraphicSheet?.MeasureList ?? [];
              for (const row of measureList) {
                const gm = row?.[0];
                if (!gm?.PositionAndShape) continue;
                const ps = gm.PositionAndShape;
                const absX = (ps.AbsolutePosition?.x ?? 0) * 10;
                const absY = (ps.AbsolutePosition?.y ?? 0) * 10;
                const bx = absX + (ps.BorderLeft ?? 0) * 10;
                const by = absY + (ps.BorderTop ?? 0) * 10;
                const bw = ((ps.BorderRight ?? 0) - (ps.BorderLeft ?? 0)) * 10;
                const bh = ((ps.BorderBottom ?? 0) - (ps.BorderTop ?? 0)) * 10;
                if (bw > 0 && bh > 0) {
                  boxes.push({
                    measureNumber: gm.MeasureNumber,
                    x: (bx / rawW) * 100,
                    y: (by / rawH) * 100,
                    w: (bw / rawW) * 100,
                    h: (bh / rawH) * 100,
                  });
                }
              }
            } catch {
              // Non-fatal: measure auto-detection is optional
            }

            container.innerHTML = "";
            container.appendChild(svg);
            setPageBox({ width: rawW, height: rawH });
            setMeasureBoxes(boxes);
          }
        } finally {
          document.body.removeChild(scratch);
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

    renderFixedCanonicalScore();

    return () => {
      cancelled = true;
    };
  }, [musicxml, viewMode, hasXml]);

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

  // Keyboard shortcuts when editor is active (skip when typing inside inputs)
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
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedId
      ) {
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
      if (k === "v") setActiveTool("select");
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

  const getNormalizedCoords = (
    clientX: number,
    clientY: number
  ): { x: number; y: number } | null => {
    const svg = svgOverlayRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = Math.max(
      0.5,
      Math.min(99.5, ((clientX - rect.left) / rect.width) * 100)
    );
    const y = Math.max(
      0.5,
      Math.min(99.5, ((clientY - rect.top) / rect.height) * 100)
    );
    return {
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
    };
  };

  const detectMeasureAt = (x: number, y: number): number | undefined => {
    for (const mb of measureBoxes) {
      if (
        x >= mb.x - 1 &&
        x <= mb.x + mb.w + 1 &&
        y >= mb.y - 6 &&
        y <= mb.y + mb.h + 6
      ) {
        return mb.measureNumber;
      }
    }
    return undefined;
  };

  const isDragShapeTool = (t: EditorTool) =>
    t === "slur" ||
    t === "crescendo" ||
    t === "decrescendo" ||
    t === "line" ||
    t === "arrow";

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!editorActive) {
      setActiveCommentId(null);
      return;
    }

    const pos = getNormalizedCoords(e.clientX, e.clientY);
    if (!pos) return;

    if (activeTool === "select") {
      setSelectedId(null);
      setActiveCommentId(null);
      return;
    }

    if (activeTool === "eraser") return;

    if (activeTool === "freehand" || activeTool === "highlighter") {
      e.currentTarget.setPointerCapture(e.pointerId);
      setActiveStrokePoints([[pos.x, pos.y]]);
      return;
    }

    if (isDragShapeTool(activeTool)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setActiveDragShape({ x: pos.x, y: pos.y, x2: pos.x, y2: pos.y });
      return;
    }

    const detectedMeasure = detectMeasureAt(pos.x, pos.y);
    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (activeTool === "stamp") {
      const item: ScoreAnnotation = {
        id,
        type: activeStamp.annotationType,
        x: pos.x,
        y: pos.y,
        text: activeStamp.symbol,
        color: inkColor,
        size: markSize,
        layer: activeStamp.layer,
        measure: detectedMeasure,
      };
      commitAnnotations([...annotations, item]);
      setSelectedId(id);
      return;
    }

    if (activeTool === "text") {
      const item: ScoreAnnotation = {
        id,
        type: "text",
        x: pos.x,
        y: pos.y,
        text: customTextDraft.trim() || "Note",
        color: inkColor,
        size: markSize,
        layer: "cue",
        measure: detectedMeasure,
      };
      commitAnnotations([...annotations, item]);
      setSelectedId(id);
      return;
    }

    if (activeTool === "comment") {
      const item: ScoreAnnotation = {
        id,
        type: "comment",
        x: pos.x,
        y: pos.y,
        text:
          commentDraft.trim() ||
          "Click to edit this masterclass / audition note...",
        color: "#9a7432",
        layer: "comment",
        measure: detectedMeasure,
      };
      commitAnnotations([...annotations, item]);
      setSelectedId(id);
      setActiveCommentId(id);
      setCommentDraft("");
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pos = getNormalizedCoords(e.clientX, e.clientY);
    if (!pos) return;

    if (draggingAnn && editorActive) {
      const dx = pos.x - draggingAnn.startX;
      const dy = pos.y - draggingAnn.startY;
      if (!draggingAnn.moved && Math.hypot(dx, dy) < 0.25) return;

      const orig = draggingAnn.orig;
      const updated: ScoreAnnotation = {
        ...orig,
        x: Math.max(0.5, Math.min(99.5, Math.round((orig.x + dx) * 100) / 100)),
        y: Math.max(0.5, Math.min(99.5, Math.round((orig.y + dy) * 100) / 100)),
        ...(typeof orig.x2 === "number" && typeof orig.y2 === "number"
          ? {
              x2: Math.max(
                0.5,
                Math.min(99.5, Math.round((orig.x2 + dx) * 100) / 100)
              ),
              y2: Math.max(
                0.5,
                Math.min(99.5, Math.round((orig.y2 + dy) * 100) / 100)
              ),
            }
          : {}),
        ...(orig.points
          ? {
              points: orig.points.map(
                ([px, py]) =>
                  [
                    Math.max(0.5, Math.min(99.5, Math.round((px + dx) * 100) / 100)),
                    Math.max(0.5, Math.min(99.5, Math.round((py + dy) * 100) / 100)),
                  ] as [number, number]
              ),
            }
          : {}),
      };

      setDraggingAnn((prev) => (prev ? { ...prev, moved: true } : null));
      onChangeAnnotations(
        annotations.map((a) => (a.id === orig.id ? updated : a))
      );
      return;
    }

    if (activeStrokePoints) {
      const last = activeStrokePoints[activeStrokePoints.length - 1];
      if (Math.hypot(pos.x - last[0], pos.y - last[1]) >= 0.35) {
        setActiveStrokePoints((prev) => (prev ? [...prev, [pos.x, pos.y]] : null));
      }
      return;
    }

    if (activeDragShape) {
      setActiveDragShape((prev) =>
        prev ? { ...prev, x2: pos.x, y2: pos.y } : null
      );
    }
  };

  const handleCanvasPointerUp = () => {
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

    if (activeStrokePoints && activeStrokePoints.length > 0) {
      const isHL = activeTool === "highlighter";
      const [fx, fy] = activeStrokePoints[0];
      const item: ScoreAnnotation = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: isHL ? "highlighter" : "freehand",
        x: fx,
        y: fy,
        points: activeStrokePoints,
        text: isHL ? "highlight" : "pencil",
        color: isHL ? highlightColor : inkColor,
        strokeWidth: isHL ? strokeWidth * 5.5 : strokeWidth,
        layer: "drawing",
        measure: detectMeasureAt(fx, fy),
      };
      commitAnnotations([...annotations, item]);
      setActiveStrokePoints(null);
      return;
    }

    if (activeDragShape) {
      const dist = Math.hypot(
        activeDragShape.x2 - activeDragShape.x,
        activeDragShape.y2 - activeDragShape.y
      );
      if (dist >= 1.2) {
        const shapeType = activeTool as AnnotationType;
        const layer: AnnotationLayer =
          shapeType === "slur"
            ? "bowing"
            : shapeType === "crescendo" || shapeType === "decrescendo"
              ? "dynamic"
              : "drawing";
        const item: ScoreAnnotation = {
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: shapeType,
          x: activeDragShape.x,
          y: activeDragShape.y,
          x2: activeDragShape.x2,
          y2: activeDragShape.y2,
          text: shapeType,
          color: inkColor,
          strokeWidth,
          flip: slurFlip,
          layer,
          measure: detectMeasureAt(activeDragShape.x, activeDragShape.y),
        };
        commitAnnotations([...annotations, item]);
        setSelectedId(item.id);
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
      const pos = getNormalizedCoords(e.clientX, e.clientY);
      if (pos) {
        setDraggingAnn({
          id: ann.id,
          startX: pos.x,
          startY: pos.y,
          orig: ann,
          moved: false,
        });
      }
    }
  };

  const visibleAnnotations = useMemo(
    () =>
      annotations.filter((ann) => visibleLayers[getAnnotationLayer(ann)]),
    [annotations, visibleLayers]
  );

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
  const vbW = pageBox.width;
  const vbH = pageBox.height;

  const renderShapeGeometry = (
    type: AnnotationType,
    x1p: number,
    y1p: number,
    x2p: number,
    y2p: number,
    color: string,
    sw: number,
    flip?: boolean
  ) => {
    const x1 = (x1p / 100) * vbW;
    const y1 = (y1p / 100) * vbH;
    const x2 = (x2p / 100) * vbW;
    const y2 = (y2p / 100) * vbH;

    if (type === "slur") {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      const lift = Math.min(34, Math.max(12, len * 0.22)) * (flip ? 1 : -1);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 + lift;
      return (
        <path
          d={`M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`}
          fill="none"
          stroke={color}
          strokeWidth={Math.max(2, sw)}
          strokeLinecap="round"
        />
      );
    }

    if (type === "crescendo" || type === "decrescendo") {
      const spread = 9;
      if (type === "crescendo") {
        // Opens toward (x2, y2): <
        return (
          <path
            d={`M ${x2} ${y2 - spread} L ${x1} ${y1} L ${x2} ${y2 + spread}`}
            fill="none"
            stroke={color}
            strokeWidth={Math.max(1.8, sw * 0.85)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      }
      // Decrescendo: opens at (x1, y1), closes at (x2, y2): >
      return (
        <path
          d={`M ${x1} ${y1 - spread} L ${x2} ${y2} L ${x1} ${y1 + spread}`}
          fill="none"
          stroke={color}
          strokeWidth={Math.max(1.8, sw * 0.85)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }

    if (type === "arrow") {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = 10;
      const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
      const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
      const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
      const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <g stroke={color} strokeWidth={Math.max(2, sw)} strokeLinecap="round">
          <line x1={x1} y1={y1} x2={x2} y2={y2} />
          <path d={`M ${ax1} ${ay1} L ${x2} ${y2} L ${ax2} ${ay2}`} fill="none" />
        </g>
      );
    }

    // Straight line
    return (
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={Math.max(2, sw)}
        strokeLinecap="round"
      />
    );
  };

  return (
    <div className="space-y-3">
      {/* Top Score Reader Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex flex-wrap items-center gap-2">
          {hasXml && hasImage && (
            <div className="inline-flex rounded-xl bg-stone-100 dark:bg-stone-800/80 p-0.5 border border-stone-200 dark:border-stone-700/80">
              <button
                type="button"
                onClick={() => setViewMode("xml")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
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
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === "image"
                    ? "bg-white dark:bg-[#191714] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                    : "text-stone-500 dark:text-stone-400"
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Score Scan
              </button>
            </div>
          )}

          {/* Layer visibility menu */}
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

          {!canEdit && (
            <button
              type="button"
              onClick={() => setSandboxOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                sandboxOpen
                  ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                  : "border-amber-300/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 text-[#8a6526] dark:text-[#e3c27d] hover:bg-amber-100/70"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {sandboxOpen ? "Close Markup Tools" : "Try Markup Tools"}
            </button>
          )}
        </div>

        {/* Smooth Vector Zoom Controls (zero reflow!) */}
        <div className="inline-flex items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] px-2 py-1">
          <button
            type="button"
            onClick={() =>
              setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))
            }
            className="p-1 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1.0)}
            className="font-mono text-[11px] text-stone-600 dark:text-stone-300 w-11 text-center hover:text-[#9a7432] cursor-pointer"
            title="Reset zoom to 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() =>
              setZoom((z) => Math.min(1.75, Math.round((z + 0.15) * 100) / 100))
            }
            className="p-1 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sandbox banner if trying tools on a read-only official edition */}
      {!canEdit && sandboxOpen && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/60 text-xs text-amber-950 dark:text-amber-100">
          <span>
            <strong>Preview mode:</strong> Test stamps, pencil, highlighter, and
            hairpins right on the score. Fork this edition to save your markings
            permanently.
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

      {/* Mature Score-Reader Editor Dock */}
      {editorActive && (
        <div className="rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/90 dark:border-stone-800/90 p-3 space-y-3 shadow-xs">
          {/* Row 1: Primary Tools + Color Swatches + Undo/Redo */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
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
                {
                  id: "crescendo",
                  label: "Cresc <",
                  hint: "Drag",
                  icon: null,
                },
                {
                  id: "decrescendo",
                  label: "Dim >",
                  hint: "Drag",
                  icon: null,
                },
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

            {/* Divider + Ink / Highlighter Colors + Size + Undo/Redo */}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {/* Color Swatches */}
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

              {/* Size S/M/L or Stroke Width */}
              {activeTool === "freehand" ||
              activeTool === "highlighter" ||
              isDragShapeTool(activeTool) ? (
                <div className="inline-flex items-center gap-1 px-1.5 py-1 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800">
                  {[
                    { label: "Fine", val: 1.8 },
                    { label: "Med", val: 2.8 },
                    { label: "Bold", val: 4.2 },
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

              {/* Undo / Redo / Clear */}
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
                      if (window.confirm("Clear all markings on this edition?")) {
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

          {/* Row 2: Music Stamps Palette (when Stamp tool is active) */}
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
                  Selected stamp:{" "}
                  <strong className="text-stone-900 dark:text-[#f3efe6]">
                    {activeStamp.symbol} ({activeStamp.label})
                  </strong>{" "}
                  — click anywhere on the score to place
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

          {/* Contextual sub-bars for Slur, Text, Comment, Freehand, Eraser */}
          {activeTool === "slur" && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200/80 dark:border-stone-800/80 text-xs text-stone-600 dark:text-stone-300">
              <span>
                Click and drag from the start note to the end note to draw a
                bowing slur arc.
              </span>
              <button
                type="button"
                onClick={() => setSlurFlip((f) => !f)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 font-semibold cursor-pointer"
              >
                <FlipVertical2 className="w-3.5 h-3.5" />
                Curve: {slurFlip ? "Under (∪)" : "Over (⌒)"}
              </button>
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

          {/* Selected Annotation Inspector */}
          {selectedAnnotation && (
            <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-amber-200/80 dark:border-amber-800/50 bg-amber-50/70 dark:bg-amber-950/25 -mx-3 -mb-3 px-3 py-2.5 rounded-b-2xl">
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
                  <input
                    type="text"
                    value={selectedAnnotation.text}
                    onChange={(e) => updateSelected({ text: e.target.value })}
                    className="flex-1 min-w-[160px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
                  />
                )}
              {selectedAnnotation.type === "slur" && (
                <button
                  type="button"
                  onClick={() =>
                    updateSelected({ flip: !selectedAnnotation.flip })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-semibold cursor-pointer"
                >
                  <FlipVertical2 className="w-3.5 h-3.5" />
                  Flip Curve
                </button>
              )}
              <input
                type="number"
                value={selectedAnnotation.measure ?? ""}
                onChange={(e) =>
                  updateSelected({
                    measure: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
                placeholder="m. #"
                className="w-20 px-2 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-mono"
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

      {/* Score Paper Surface — Fixed-Aspect Vector Stage (ZERO drift on resize or zoom!) */}
      <div className="rounded-2xl border border-stone-200 dark:border-stone-700/80 bg-[#fffdf9] shadow-sm overflow-x-auto p-3 sm:p-5">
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
          <div
            className="relative mx-auto transition-[width] duration-150"
            style={{
              width: `${Math.round(zoom * 100)}%`,
              minWidth: zoom > 1 ? `${Math.round(CANONICAL_WIDTH * zoom * 0.72)}px` : undefined,
            }}
          >
            {/* Underlying Score SVG (MusicXML) or Image Scan */}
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
                    setPageBox({
                      width: CANONICAL_WIDTH,
                      height: Math.round(
                        CANONICAL_WIDTH * (img.naturalHeight / img.naturalWidth)
                      ),
                    });
                  }
                }}
              />
            )}

            {/* Locked-Aspect Vector Annotation Layer (exact same viewBox as engraved score!) */}
            <svg
              ref={svgOverlayRef}
              viewBox={`0 0 ${vbW} ${vbH}`}
              preserveAspectRatio="xMidYMid meet"
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              className={`absolute inset-0 w-full h-full z-20 touch-none select-none ${
                !editorActive
                  ? "cursor-default"
                  : activeTool === "select"
                    ? "cursor-default"
                    : activeTool === "eraser"
                      ? "cursor-pointer"
                      : "cursor-crosshair"
              }`}
            >
              {/* Pass 1: Highlighter strokes (behind ink markings, multiply look) */}
              {visibleAnnotations
                .filter((a) => a.type === "highlighter" && a.points?.length)
                .map((ann) => {
                  const isSel = selectedId === ann.id;
                  return (
                    <path
                      key={ann.id}
                      d={buildSmoothPath(ann.points!, vbW, vbH)}
                      fill="none"
                      stroke={defaultColorForAnnotation(ann)}
                      strokeWidth={ann.strokeWidth ?? 16}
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
                .filter((a) => a.type === "freehand" && a.points?.length)
                .map((ann) => {
                  const isSel = selectedId === ann.id;
                  return (
                    <path
                      key={ann.id}
                      d={buildSmoothPath(ann.points!, vbW, vbH)}
                      fill="none"
                      stroke={defaultColorForAnnotation(ann)}
                      strokeWidth={ann.strokeWidth ?? 2.5}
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

              {/* Pass 3: Shapes (Slurs, Hairpins, Lines, Arrows) */}
              {visibleAnnotations
                .filter(
                  (a) =>
                    (a.type === "slur" ||
                      a.type === "crescendo" ||
                      a.type === "decrescendo" ||
                      a.type === "line" ||
                      a.type === "arrow") &&
                    typeof a.x2 === "number" &&
                    typeof a.y2 === "number"
                )
                .map((ann) => {
                  const isSel = selectedId === ann.id;
                  return (
                    <g
                      key={ann.id}
                      onPointerDown={(e) => handleAnnotationPointerDown(e, ann)}
                      className={
                        editorActive &&
                        (activeTool === "select" || activeTool === "eraser")
                          ? "cursor-grab active:cursor-grabbing"
                          : undefined
                      }
                      filter={isSel ? "drop-shadow(0 0 3px #d97706)" : undefined}
                    >
                      {/* Wider invisible hit target for easy grabbing/erasing */}
                      <line
                        x1={(ann.x / 100) * vbW}
                        y1={(ann.y / 100) * vbH}
                        x2={(ann.x2! / 100) * vbW}
                        y2={(ann.y2! / 100) * vbH}
                        stroke="transparent"
                        strokeWidth={14}
                      />
                      {renderShapeGeometry(
                        ann.type,
                        ann.x,
                        ann.y,
                        ann.x2!,
                        ann.y2!,
                        defaultColorForAnnotation(ann),
                        ann.strokeWidth ?? 2.5,
                        ann.flip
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
                  const cx = (ann.x / 100) * vbW;
                  const cy = (ann.y / 100) * vbH;
                  const isSel = selectedId === ann.id;
                  const color = defaultColorForAnnotation(ann);
                  const fontSize = SIZE_FONT_PX[ann.size ?? "md"];

                  if (ann.type === "comment") {
                    const pinIdx =
                      commentAnnotations.findIndex((c) => c.id === ann.id) + 1;
                    const isOpen = activeCommentId === ann.id;
                    return (
                      <g
                        key={ann.id}
                        transform={`translate(${cx}, ${cy})`}
                        onPointerDown={(e) =>
                          handleAnnotationPointerDown(e, ann)
                        }
                        className="cursor-pointer"
                      >
                        <circle
                          r={isOpen || isSel ? 12 : 10.5}
                          fill={isOpen ? "#1a1816" : "#9a7432"}
                          stroke="#fffdf9"
                          strokeWidth={2.2}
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
                          fontSize={11}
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
                    /^[a-z]/i.test(ann.text) && ann.text.length > 2 && !/^[A-Z]{2}$/.test(ann.text);
                  const isMono =
                    ann.type === "fingering" ||
                    /^(WB|UH|LH|Mid|0|1|2|3|4|ϙ|x4|½ pos)/.test(ann.text);

                  const displaySymbol =
                    ann.type === "down_bow"
                      ? "⊓"
                      : ann.type === "up_bow"
                        ? "∨"
                        : ann.text;

                  const effectiveSize =
                    ann.type === "down_bow" || ann.type === "up_bow"
                      ? fontSize + 3
                      : ann.type === "fingering"
                        ? Math.max(12, fontSize - 3)
                        : fontSize;

                  return (
                    <g
                      key={ann.id}
                      transform={`translate(${cx}, ${cy})`}
                      onPointerDown={(e) => handleAnnotationPointerDown(e, ann)}
                      className={
                        editorActive && activeTool === "select"
                          ? "cursor-grab active:cursor-grabbing"
                          : editorActive && activeTool === "eraser"
                            ? "cursor-pointer"
                            : "cursor-default"
                      }
                    >
                      {isSel && (
                        <rect
                          x={-(displaySymbol.length * effectiveSize * 0.36 + 8)}
                          y={-(effectiveSize * 0.65 + 4)}
                          width={displaySymbol.length * effectiveSize * 0.72 + 16}
                          height={effectiveSize * 1.3 + 8}
                          rx={5}
                          fill="rgba(217, 119, 6, 0.12)"
                          stroke="#d97706"
                          strokeWidth={1.5}
                          strokeDasharray="3 2"
                        />
                      )}
                      {/* Crisp parchment halo behind symbol so it reads cleanly over ledger/staff lines */}
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={color}
                        stroke="#fffdf9"
                        strokeWidth={3.5}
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

              {/* Live preview of in-progress Freehand / Highlighter stroke */}
              {activeStrokePoints && activeStrokePoints.length > 0 && (
                <path
                  d={buildSmoothPath(activeStrokePoints, vbW, vbH)}
                  fill="none"
                  stroke={
                    activeTool === "highlighter" ? highlightColor : inkColor
                  }
                  strokeWidth={
                    activeTool === "highlighter"
                      ? strokeWidth * 5.5
                      : strokeWidth
                  }
                  strokeOpacity={activeTool === "highlighter" ? 0.38 : 0.9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Live preview of in-progress dragged Slur / Hairpin / Line / Arrow */}
              {activeDragShape &&
                renderShapeGeometry(
                  activeTool as AnnotationType,
                  activeDragShape.x,
                  activeDragShape.y,
                  activeDragShape.x2,
                  activeDragShape.y2,
                  inkColor,
                  strokeWidth,
                  slurFlip
                )}
            </svg>

            {/* Floating Comment Popover anchored cleanly to the active comment pin */}
            {activeComment && (
              <div
                style={{
                  left: `${Math.min(82, Math.max(18, activeComment.x))}%`,
                  top: `${Math.max(4, activeComment.y)}%`,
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
            )}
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

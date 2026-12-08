"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MousePointer2,
  MessageSquarePlus,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
  Eye,
  EyeOff,
  FileMusic,
  Image as ImageIcon,
  Spline,
  Type,
  Loader2,
  AlertCircle,
  X,
} from "lucide-react";
import type { AnnotationType, ScoreAnnotation } from "@/lib/excerpts";

type EditorTool = "select" | AnnotationType;

interface InteractiveScoreStageProps {
  musicxml: string | null;
  scoreImageUrl: string | null;
  annotations: ScoreAnnotation[];
  canEdit: boolean;
  onChangeAnnotations: (next: ScoreAnnotation[]) => void;
}

const FINGERING_PRESETS = ["0", "1", "2", "3", "4", "ϙ", "1 (A)", "2 (D)", "I", "II", "III", "IV"];
const DYNAMIC_PRESETS = ["p", "pp", "mf", "f", "sfz", "sub. p", "dolce", "cresc.", "dim."];

export function InteractiveScoreStage({
  musicxml,
  scoreImageUrl,
  annotations,
  canEdit,
  onChangeAnnotations,
}: InteractiveScoreStageProps) {
  const osmdContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const hasXml = Boolean(musicxml && musicxml.trim().length > 0);
  const hasImage = Boolean(scoreImageUrl && scoreImageUrl.trim().length > 0);

  const [viewMode, setViewMode] = useState<"xml" | "image">(
    hasXml ? "xml" : "image"
  );
  const [zoom, setZoom] = useState<number>(1.0);
  const [showOverlay, setShowOverlay] = useState<boolean>(true);
  const [rendering, setRendering] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Annotation editor state
  const [activeTool, setActiveTool] = useState<EditorTool>("select");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState<string>("1");
  const [draftMeasure, setDraftMeasure] = useState<string>("");
  const [pendingSlurStart, setPendingSlurStart] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [history, setHistory] = useState<ScoreAnnotation[][]>([]);

  // Dragging state
  const [draggingId, setDraggingId] = useState<string | null>(null);

  // Keep viewMode synced if available formats change (e.g. switching editions)
  useEffect(() => {
    if (viewMode === "xml" && !hasXml && hasImage) {
      setViewMode("image");
    } else if (viewMode === "image" && !hasImage && hasXml) {
      setViewMode("xml");
    }
  }, [hasXml, hasImage, viewMode]);

  // Render MusicXML with OpenSheetMusicDisplay (strictly dynamic client-only import)
  useEffect(() => {
    if (viewMode !== "xml" || !hasXml || !osmdContainerRef.current) return;

    let cancelled = false;
    const container = osmdContainerRef.current;

    async function renderScore() {
      setRendering(true);
      setRenderError(null);
      try {
        const { OpenSheetMusicDisplay } = await import(
          "opensheetmusicdisplay"
        );
        if (cancelled) return;

        container.innerHTML = "";
        const osmd = new OpenSheetMusicDisplay(container, {
          autoResize: true,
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

    renderScore();

    return () => {
      cancelled = true;
    };
  }, [musicxml, viewMode, hasXml, zoom]);

  const commitAnnotations = useCallback(
    (next: ScoreAnnotation[]) => {
      setHistory((prev) => [...prev.slice(-19), annotations]);
      onChangeAnnotations(next);
    },
    [annotations, onChangeAnnotations]
  );

  const handleUndo = () => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    onChangeAnnotations(previous);
    setSelectedId(null);
  };

  const getNormalizedCoords = (clientX: number, clientY: number) => {
    const el = overlayRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = Math.max(1, Math.min(99, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(1, Math.min(99, ((clientY - rect.top) / rect.height) * 100));
    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
    };
  };

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canEdit) {
      setActiveCommentId(null);
      return;
    }

    if (activeTool === "select") {
      setSelectedId(null);
      setActiveCommentId(null);
      return;
    }

    const pos = getNormalizedCoords(e.clientX, e.clientY);
    if (!pos) return;

    if (activeTool === "slur") {
      if (!pendingSlurStart) {
        setPendingSlurStart(pos);
        return;
      }
      const newSlur: ScoreAnnotation = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: "slur",
        x: pendingSlurStart.x,
        y: pendingSlurStart.y,
        x2: pos.x,
        y2: pos.y,
        text: "slur",
        measure: draftMeasure ? Number(draftMeasure) || undefined : undefined,
      };
      commitAnnotations([...annotations, newSlur]);
      setPendingSlurStart(null);
      setSelectedId(newSlur.id);
      return;
    }

    let text = draftText.trim();
    if (activeTool === "down_bow") text = "⊓";
    else if (activeTool === "up_bow") text = "∨";
    else if (activeTool === "breath") text = "ʼ";
    else if (activeTool === "comment") {
      text = text || "Add pedagogical note or bowing rationale...";
    } else if (!text) {
      text = activeTool === "dynamic" ? "p" : "1";
    }

    const newItem: ScoreAnnotation = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: activeTool,
      x: pos.x,
      y: pos.y,
      text,
      measure: draftMeasure ? Number(draftMeasure) || undefined : undefined,
    };

    commitAnnotations([...annotations, newItem]);
    setSelectedId(newItem.id);
    if (activeTool === "comment") {
      setActiveCommentId(newItem.id);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingId || !canEdit) return;
    const pos = getNormalizedCoords(e.clientX, e.clientY);
    if (!pos) return;
    onChangeAnnotations(
      annotations.map((ann) =>
        ann.id === draggingId ? { ...ann, x: pos.x, y: pos.y } : ann
      )
    );
  };

  const handlePointerUp = () => {
    if (draggingId) {
      setDraggingId(null);
    }
  };

  const selectedAnnotation = annotations.find((a) => a.id === selectedId) ?? null;

  const updateSelected = (patch: Partial<ScoreAnnotation>) => {
    if (!selectedId) return;
    onChangeAnnotations(
      annotations.map((ann) =>
        ann.id === selectedId ? { ...ann, ...patch } : ann
      )
    );
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    commitAnnotations(annotations.filter((a) => a.id !== selectedId));
    setSelectedId(null);
    if (activeCommentId === selectedId) setActiveCommentId(null);
  };

  const commentAnnotations = annotations.filter((a) => a.type === "comment");
  const isPdfUrl =
    scoreImageUrl && scoreImageUrl.toLowerCase().includes(".pdf");

  return (
    <div className="space-y-3">
      {/* Top Score Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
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

          <button
            type="button"
            onClick={() => setShowOverlay((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-xs font-medium text-stone-700 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
          >
            {showOverlay ? (
              <Eye className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            {showOverlay
              ? `Markings (${annotations.length})`
              : "Markings Hidden"}
          </button>
        </div>

        {/* Zoom Controls */}
        {viewMode === "xml" && hasXml && (
          <div className="inline-flex items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] px-2 py-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.1) * 10) / 10))}
              className="p-1 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[11px] text-stone-600 dark:text-stone-300 w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 10) / 10))}
              className="p-1 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Interactive Bowing / Fingering / Reduction Annotation Toolbar */}
      {canEdit && (
        <div className="rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/90 dark:border-stone-800/90 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "select", label: "Select / Drag", icon: MousePointer2 },
                { id: "down_bow", label: "⊓ Down-bow", icon: null },
                { id: "up_bow", label: "∨ Up-bow", icon: null },
                { id: "fingering", label: "1-4 Fingering", icon: null },
                { id: "dynamic", label: "Dynamic / Text", icon: Type },
                { id: "slur", label: "Slur Arc", icon: Spline },
                { id: "breath", label: "ʼ Breath", icon: null },
                { id: "comment", label: "Note Pin", icon: MessageSquarePlus },
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              const isActive = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    setActiveTool(tool.id);
                    setPendingSlurStart(null);
                    if (tool.id === "fingering") setDraftText("1");
                    else if (tool.id === "dynamic") setDraftText("dolce");
                    else if (tool.id === "comment") setDraftText("");
                  }}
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

            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                disabled={history.length === 0}
                onClick={handleUndo}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-xs font-medium text-stone-600 dark:text-stone-300 disabled:opacity-40 cursor-pointer"
                title="Undo last marking"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
              {annotations.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    commitAnnotations([]);
                    setSelectedId(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Contextual Tool Options */}
          {activeTool === "fingering" && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-stone-200/70 dark:border-stone-800/70">
              <span className="text-[11px] font-medium text-stone-500 mr-1">
                Label:
              </span>
              <input
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="e.g. 2 (D)"
                className="w-24 px-2 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-mono"
              />
              {FINGERING_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setDraftText(p)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-mono cursor-pointer border ${
                    draftText === p
                      ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                      : "bg-white dark:bg-[#191714] text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700"
                  }`}
                >
                  {p}
                </button>
              ))}
              <span className="text-[11px] text-stone-400 ml-auto">
                Click anywhere on the score to place
              </span>
            </div>
          )}

          {activeTool === "dynamic" && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-stone-200/70 dark:border-stone-800/70">
              <span className="text-[11px] font-medium text-stone-500 mr-1">
                Marking:
              </span>
              <input
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="e.g. sub. p"
                className="w-28 px-2 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs italic font-serif"
              />
              {DYNAMIC_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setDraftText(p)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-serif italic cursor-pointer border ${
                    draftText === p
                      ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                      : "bg-white dark:bg-[#191714] text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          )}

          {activeTool === "comment" && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/70 dark:border-stone-800/70">
              <input
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Type masterclass / bowing comment, then click on the score to pin it..."
                className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              />
              <input
                type="number"
                value={draftMeasure}
                onChange={(e) => setDraftMeasure(e.target.value)}
                placeholder="m. #"
                className="w-20 px-2 py-1.5 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-mono"
              />
            </div>
          )}

          {activeTool === "slur" && (
            <p className="text-[11px] text-[#8a6526] dark:text-[#e3c27d] pt-1 border-t border-stone-200/70 dark:border-stone-800/70">
              {pendingSlurStart
                ? "Now click the end note on the score to complete the bowing slur arc."
                : "Click the starting note on the score, then click the ending note to draw a slur."}
            </p>
          )}

          {/* Selected Annotation Inspector */}
          {selectedAnnotation && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-200/80 dark:border-amber-800/50 bg-amber-50/60 dark:bg-amber-950/20 -mx-3 -mb-3 px-3 py-2.5 rounded-b-2xl">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                Selected ({selectedAnnotation.type.replace("_", " ")}):
              </span>
              {selectedAnnotation.type !== "slur" && (
                <input
                  type="text"
                  value={selectedAnnotation.text}
                  onChange={(e) => updateSelected({ text: e.target.value })}
                  className="flex-1 min-w-[160px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
                />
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
                onClick={deleteSelected}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Remove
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

      {/* Score Paper Surface + Overlay */}
      <div className="relative rounded-2xl border border-stone-200 dark:border-stone-700/80 bg-[#fffdf9] shadow-sm overflow-x-auto">
        {!hasXml && !hasImage ? (
          <div className="p-12 text-center space-y-2 text-stone-600">
            <FileMusic className="w-10 h-10 mx-auto text-stone-400" />
            <p className="font-serif text-lg font-semibold text-stone-800">
              No MusicXML or Score Scan Attached Yet
            </p>
            <p className="text-xs text-stone-500 max-w-md mx-auto">
              Upload a MusicXML score or attach a public-domain score image scan
              in an edition to render the interactive notation and place bowings
              and fingerings.
            </p>
          </div>
        ) : (
          <div className="relative min-w-[680px]">
            {/* Underlying Score (OSMD MusicXML or Image/PDF Scan) */}
            {viewMode === "xml" && hasXml ? (
              <div className="relative p-4 sm:p-6 min-h-[260px]">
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
            ) : isPdfUrl ? (
              <iframe
                src={scoreImageUrl!}
                title="Score PDF Scan"
                className="w-full h-[640px] border-0"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={scoreImageUrl!}
                alt="Orchestral excerpt score scan"
                className="w-full h-auto block select-none"
                draggable={false}
              />
            )}

            {/* Normalized Percentage Interactive Overlay */}
            {showOverlay && !isPdfUrl && (
              <div
                ref={overlayRef}
                onClick={handleOverlayClick}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                className={`absolute inset-0 z-20 ${
                  canEdit && activeTool !== "select"
                    ? "cursor-crosshair"
                    : "cursor-default"
                }`}
              >
                {/* SVG layer for slur arcs */}
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  {annotations
                    .filter(
                      (a) =>
                        a.type === "slur" &&
                        typeof a.x2 === "number" &&
                        typeof a.y2 === "number"
                    )
                    .map((slur) => {
                      const mx = (slur.x + slur.x2!) / 2;
                      const my = Math.min(slur.y, slur.y2!) - 4.5;
                      const isSel = selectedId === slur.id;
                      return (
                        <path
                          key={slur.id}
                          d={`M ${slur.x} ${slur.y} Q ${mx} ${my} ${slur.x2} ${slur.y2}`}
                          fill="none"
                          stroke={isSel ? "#d97706" : "#b91c1c"}
                          strokeWidth={isSel ? "0.65" : "0.45"}
                          strokeLinecap="round"
                          className="pointer-events-auto cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (canEdit) setSelectedId(slur.id);
                          }}
                        />
                      );
                    })}
                  {pendingSlurStart && (
                    <circle
                      cx={pendingSlurStart.x}
                      cy={pendingSlurStart.y}
                      r="0.8"
                      fill="#d97706"
                    />
                  )}
                </svg>

                {/* Point Markings (Bowings, Fingerings, Dynamics, Comments) */}
                {annotations
                  .filter((a) => a.type !== "slur")
                  .map((ann) => {
                    const isSel = selectedId === ann.id;
                    const commentIndex =
                      ann.type === "comment"
                        ? commentAnnotations.findIndex((c) => c.id === ann.id) +
                          1
                        : 0;

                    return (
                      <div
                        key={ann.id}
                        style={{ left: `${ann.x}%`, top: `${ann.y}%` }}
                        onPointerDown={(e) => {
                          if (!canEdit || activeTool !== "select") return;
                          e.stopPropagation();
                          setSelectedId(ann.id);
                          setDraggingId(ann.id);
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (canEdit) setSelectedId(ann.id);
                          if (ann.type === "comment") {
                            setActiveCommentId((prev) =>
                              prev === ann.id ? null : ann.id
                            );
                          }
                        }}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 select-none transition-transform ${
                          canEdit && activeTool === "select"
                            ? "cursor-grab active:cursor-grabbing"
                            : "cursor-pointer"
                        } ${isSel ? "ring-2 ring-amber-500 rounded-md scale-110 z-30" : "z-20"}`}
                      >
                        {ann.type === "down_bow" && (
                          <span
                            title="Down-bow (⊓)"
                            className="inline-flex items-center justify-center px-1 text-base sm:text-lg font-bold leading-none text-red-700 bg-[#fffdf9]/80 rounded shadow-2xs"
                          >
                            ⊓
                          </span>
                        )}

                        {ann.type === "up_bow" && (
                          <span
                            title="Up-bow (∨)"
                            className="inline-flex items-center justify-center px-1 text-base sm:text-lg font-bold leading-none text-blue-700 bg-[#fffdf9]/80 rounded shadow-2xs"
                          >
                            ∨
                          </span>
                        )}

                        {(ann.type === "fingering" || ann.type === "string") && (
                          <span
                            title={`Fingering / String: ${ann.text}`}
                            className="inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-mono font-bold leading-none text-indigo-900 bg-indigo-50/95 border border-indigo-300/90 rounded shadow-2xs whitespace-nowrap"
                          >
                            {ann.text}
                          </span>
                        )}

                        {ann.type === "dynamic" && (
                          <span className="inline-flex items-center justify-center px-1.5 py-0.5 text-xs font-serif italic font-bold leading-none text-rose-800 bg-rose-50/90 border border-rose-200 rounded shadow-2xs whitespace-nowrap">
                            {ann.text}
                          </span>
                        )}

                        {ann.type === "breath" && (
                          <span className="inline-flex items-center justify-center px-1 text-lg font-bold leading-none text-emerald-700 bg-[#fffdf9]/80 rounded">
                            {ann.text || "ʼ"}
                          </span>
                        )}

                        {ann.type === "comment" && (
                          <div className="relative">
                            <button
                              type="button"
                              className={`w-6 h-6 rounded-full text-[11px] font-mono font-bold flex items-center justify-center shadow-md border-2 border-white transition-transform hover:scale-110 cursor-pointer ${
                                activeCommentId === ann.id
                                  ? "bg-[#1a1816] text-[#d4af6a]"
                                  : "bg-[#9a7432] text-white"
                              }`}
                              title={ann.text}
                            >
                              {commentIndex}
                            </button>

                            {activeCommentId === ann.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute left-1/2 -translate-x-1/2 bottom-8 w-64 sm:w-72 p-3 rounded-xl bg-[#1a1816] text-[#f3efe6] text-xs leading-relaxed shadow-xl border border-[#d4af6a]/40 z-40"
                              >
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#d4af6a] font-semibold">
                                    Note #{commentIndex}
                                    {ann.measure ? ` · m. ${ann.measure}` : ""}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setActiveCommentId(null)}
                                    className="text-stone-400 hover:text-white cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                                <p>{ann.text}</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Numbered Measure Comment Pins Summary */}
      {showOverlay && commentAnnotations.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
          {commentAnnotations.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setActiveCommentId((prev) => (prev === c.id ? null : c.id));
                if (canEdit) setSelectedId(c.id);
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

import type { PageNotationMap } from "./pdf-note-snap";
import type { PageAlignmentMapping } from "./score-backbone";

/**
 * How a PDF on this device lines up with the edition it was matched to, remembered from when it was
 * last open, so the part can be cut up without opening it again.
 */
const STORE = "opus_pdf_fit_v1";

interface PdfFit {
  name: string;
  size: number;
  offset: number;
  pages: PageAlignmentMapping[];
}

function all(): Record<string, PdfFit> {
  try {
    return JSON.parse(window.localStorage.getItem(STORE) ?? "{}") as Record<string, PdfFit>;
  } catch {
    return {};
  }
}

export function rememberPdfFit(scoreFileId: number, file: File, offset: number, pages: PageAlignmentMapping[]) {
  try {
    window.localStorage.setItem(
      STORE,
      JSON.stringify({ ...all(), [scoreFileId]: { name: file.name, size: file.size, offset, pages } })
    );
  } catch {
    /* storage full or blocked: the pages are taken to line up exactly */
  }
}

export function readPdfFit(scoreFileId: number, file: File): PdfFit | null {
  const fit = all()[scoreFileId];
  return fit && fit.size === file.size ? fit : null;
}

/** Notes found on this copy of a page, where the edition has them: marks are stored that way */
export function notationInEdition(map: PageNotationMap | null, fit: PageAlignmentMapping["transform"]): PageNotationMap | null {
  if (!map || !fit) return map;
  const x = (v: number) => (v - fit.offsetX) / fit.scaleX;
  const y = (v: number) => (v - fit.offsetY) / fit.scaleY;
  return {
    ...map,
    staves: map.staves.map((s) => ({
      ...s,
      topY: y(s.topY),
      bottomY: y(s.bottomY),
      staffSpace: s.staffSpace / fit.scaleY,
      xStart: x(s.xStart),
      xEnd: x(s.xEnd),
      barlines: s.barlines?.map(x),
    })),
    notes: map.notes.map((n) => ({
      ...n,
      x: x(n.x),
      y: y(n.y),
      w: n.w / fit.scaleX,
      h: n.h / fit.scaleY,
      staffTopY: y(n.staffTopY),
      staffBottomY: y(n.staffBottomY),
      staffSpace: n.staffSpace / fit.scaleY,
    })),
  };
}

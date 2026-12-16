/// <reference lib="webworker" />
import {
  extractPencil,
  locatePage,
  pageFeatures,
  pageInk,
  preparePhoto,
  type PageFeatures,
  type PencilMark,
  type PencilTrace,
  type PreparedPhoto,
} from "./pencil-photo";

/** Keeps the photo matching off the page's own thread. One photo at a time; pages are remembered. */

interface Pixels {
  data: Uint8ClampedArray<ArrayBuffer>;
  w: number;
  h: number;
}

export type PencilRequest =
  | { id: number; op: "photo"; image: Pixels }
  | { id: number; op: "knows"; page: number }
  | { id: number; op: "match"; page: number; image: Pixels | null; sideways: boolean }
  | { id: number; op: "extract"; page: number; image: Pixels };

export interface PencilReplies {
  photo: true;
  knows: boolean;
  /** Corner matches that agree */
  match: number;
  extract: { marks: PencilMark[]; trace: PencilTrace; flat: Pixels; error: number } | null;
}

export type PencilResponse = { id: number; result?: PencilReplies[keyof PencilReplies]; error?: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const features = new Map<number, PageFeatures[]>();
const placed = new Map<number, number[]>();
let photo: PreparedPhoto | null = null;

function handle(req: PencilRequest): { result: PencilReplies[keyof PencilReplies]; transfer?: Transferable[] } {
  switch (req.op) {
    case "photo":
      placed.clear();
      photo = preparePhoto(req.image.data, req.image.w, req.image.h);
      return { result: true };
    case "knows":
      return { result: features.has(req.page) };
    case "match": {
      if (!photo) throw new Error("No photo yet");
      let f = features.get(req.page);
      if (!f && req.image) {
        f = pageFeatures(pageInk(req.image.data, req.image.w, req.image.h));
        features.set(req.page, f);
      }
      if (!f) return { result: 0 };
      const fit = locatePage(photo, f, req.sideways);
      if (fit.H) placed.set(req.page, fit.H);
      return { result: fit.H ? fit.n : 0 };
    }
    case "extract": {
      const H = placed.get(req.page);
      if (!photo || !H) return { result: null };
      const out = extractPencil(photo, pageInk(req.image.data, req.image.w, req.image.h), H);
      return { result: out, transfer: out ? [out.flat.data.buffer, out.trace.data.buffer] : [] };
    }
  }
}

scope.onmessage = (e: MessageEvent<PencilRequest>) => {
  try {
    const { result, transfer } = handle(e.data);
    scope.postMessage({ id: e.data.id, result } satisfies PencilResponse, transfer ?? []);
  } catch (err) {
    scope.postMessage({ id: e.data.id, error: err instanceof Error ? err.message : "Unknown error" } satisfies PencilResponse);
  }
};

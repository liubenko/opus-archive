/**
 * Bar maps: line up a PDF score with the measures of a MusicXML file so the
 * PDF knows where every bar is, and line up a recording with the same measures
 * so playback can highlight the sounding bar and a click on a bar can seek.
 *
 * Bars are keyed by their MusicXML measure number ("0" for a pickup, "1", …),
 * so one recording sync serves every PDF edition mapped to that movement.
 */
import type { DetectedPdfStaff, PageNotationMap } from "./pdf-note-snap";

export interface BarMeasure {
  /** Measure number as printed/encoded ("0" pickup, "1", "12a", …) */
  n: string;
  /** Length in quarter notes (written content for pickups and partial bars) */
  beats: number;
}

export interface BarBox {
  /** Registry (canonical) page number, 1-based */
  p: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Measure index this box was pinned to by hand (printed bar number at a line start) */
  a?: number;
}

export interface BarSyncPoint {
  /** Measure number (BarMeasure.n) whose downbeat was tapped */
  m: string;
  sec: number;
}

export interface ScoreBarMapRow {
  id: number;
  score_file_id: number;
  movement_number: number;
  measures: BarMeasure[];
  bars: BarBox[];
  musicxml_source: string | null;
}

export interface RecordingBarSyncRow {
  id: number;
  recording_id: number;
  movement_number: number;
  points: BarSyncPoint[];
}

// ---------------------------------------------------------------------------
// MusicXML → measure list

const STEP_QUARTERS: Record<string, number> = {
  maxima: 32, long: 16, breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5,
  "16th": 0.25, "32nd": 0.125, "64th": 0.0625, "128th": 0.03125,
};

function elementChildren(el: Element, tag?: string): Element[] {
  return Array.from(el.children).filter((c) => !tag || c.localName === tag);
}

/**
 * Reads the measures of one part (the first part whose name matches `partHint`,
 * otherwise the first part). Lengths come from the notes actually written in
 * each bar, so pickups and cut bars get their true length.
 */
export function measuresFromMusicXml(
  xml: string,
  partHint?: string | null
): { measures: BarMeasure[]; partName: string | null; partNames: string[] } {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) {
    throw new Error("That file is not valid MusicXML.");
  }
  const root = doc.documentElement;
  if (root.localName === "score-timewise") {
    throw new Error("Timewise MusicXML is not supported yet. Export it as partwise MusicXML.");
  }
  if (root.localName !== "score-partwise") {
    throw new Error("That file is not a MusicXML score.");
  }

  const scoreParts = Array.from(doc.getElementsByTagName("score-part")).map((sp) => ({
    id: sp.getAttribute("id") ?? "",
    name: sp.getElementsByTagName("part-name")[0]?.textContent?.trim() ?? "",
  }));
  const hint = (partHint ?? "").toLowerCase();
  const hintWords = hint
    .replace(/violoncell[oi]|cellos?/g, "cello")
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2);
  const scorePart =
    (hintWords.length
      ? scoreParts.find((p) => {
          const name = p.name.toLowerCase().replace(/violoncell[oi]|cellos?/g, "cello");
          return hintWords.some((w) => name.includes(w));
        })
      : undefined) ?? scoreParts[0];
  const partEl =
    Array.from(doc.getElementsByTagName("part")).find(
      (p) => p.getAttribute("id") === scorePart?.id
    ) ?? doc.getElementsByTagName("part")[0];
  if (!partEl) throw new Error("No parts found in that MusicXML.");

  let divisions = 1;
  const measures: BarMeasure[] = [];
  let ordinal = 0;
  for (const m of elementChildren(partEl, "measure")) {
    ordinal++;
    for (const attrs of elementChildren(m, "attributes")) {
      const d = Number(elementChildren(attrs, "divisions")[0]?.textContent);
      if (d > 0) divisions = d;
    }
    // Walk the bar's time cursor through notes, backups and forwards
    let cursor = 0;
    let longest = 0;
    let lastDuration = 0;
    for (const c of elementChildren(m)) {
      if (c.localName === "note") {
        if (elementChildren(c, "grace").length) continue;
        const isChord = elementChildren(c, "chord").length > 0;
        let dur = Number(elementChildren(c, "duration")[0]?.textContent);
        if (!Number.isFinite(dur)) {
          const type = elementChildren(c, "type")[0]?.textContent ?? "";
          dur = (STEP_QUARTERS[type] ?? 0) * divisions;
        }
        if (isChord) {
          longest = Math.max(longest, cursor - lastDuration + dur);
          continue;
        }
        cursor += dur;
        lastDuration = dur;
      } else if (c.localName === "backup") {
        cursor -= Number(elementChildren(c, "duration")[0]?.textContent) || 0;
      } else if (c.localName === "forward") {
        cursor += Number(elementChildren(c, "duration")[0]?.textContent) || 0;
      }
      longest = Math.max(longest, cursor);
    }
    const beats = Math.round((longest / divisions) * 1000) / 1000;
    measures.push({
      n: (m.getAttribute("number") ?? String(ordinal)).trim() || String(ordinal),
      beats: beats > 0 ? beats : 1,
    });
  }
  if (!measures.length) throw new Error("That part has no measures.");
  return {
    measures,
    partName: scorePart?.name ?? null,
    partNames: scoreParts.map((p) => p.name),
  };
}

/** A plain numbered list for when no MusicXML is at hand (equal bar lengths). */
export function measuresFromCount(count: number, firstNumber = 1): BarMeasure[] {
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, i) => ({
    n: String(firstNumber + i),
    beats: 1,
  }));
}

/** Reads .musicxml / .xml text, or unzips a compressed .mxl in the browser. */
export async function readMusicXmlFile(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  if (!isZip) return new TextDecoder().decode(buf);
  const entries = await unzipEntries(buf);
  const container = entries.get("META-INF/container.xml");
  let rootPath: string | undefined;
  if (container) {
    rootPath = new TextDecoder()
      .decode(await container())
      .match(/full-path="([^"]+)"/)?.[1];
  }
  rootPath ??= [...entries.keys()].find(
    (k) => /\.(musicxml|xml)$/i.test(k) && !k.startsWith("META-INF")
  );
  const read = rootPath ? entries.get(rootPath) : undefined;
  if (!read) throw new Error("No MusicXML found inside that .mxl file.");
  return new TextDecoder().decode(await read());
}

async function unzipEntries(buf: Uint8Array): Promise<Map<string, () => Promise<Uint8Array>>> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("That .mxl file is damaged.");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const out = new Map<string, () => Promise<Uint8Array>>();
  for (let n = 0; n < count; n++) {
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = buf.subarray(start, start + compSize);
    out.set(name, async () => {
      if (method === 0) return data;
      const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// ---------------------------------------------------------------------------
// PDF page → candidate bar boxes

/**
 * Turns the staves and barlines found on one page into bar boxes, in reading
 * order. The space before the first barline counts as a bar (clef, key and
 * time signature included); double barlines and repeat signs don't add bars.
 */
export function barBoxesFromNotation(
  map: PageNotationMap,
  page: number,
  /** Page height ÷ width. Staff spacing is measured against height, x against width. */
  aspect: number,
  /** Whether a printed line joins two staves at the left edge (one system) */
  joined?: (upper: DetectedPdfStaff, lower: DetectedPdfStaff) => boolean
): BarBox[] {
  const boxes: BarBox[] = [];
  for (const system of groupSystems(map.staves, aspect, joined)) {
    boxes.push(...boxesForSystem(system, page, aspect));
  }
  return boxes;
}

/**
 * Builds a `joined` test from the rendered page: staves of one system are tied
 * together by a vertical line (system barline or brace) at their left edge,
 * while separate lines of music have white paper between them there.
 */
export function makeJoinTest(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): (upper: DetectedPdfStaff, lower: DetectedPdfStaff) => boolean {
  const dark = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114 < 160;
  };
  return (upper, lower) => {
    const sp = Math.max(upper.staffSpace, lower.staffSpace) * height;
    const yA = Math.round(upper.bottomY * height + sp * 0.6);
    const yB = Math.round(lower.topY * height - sp * 0.6);
    if (yB - yA < 2) return true;
    // Look for the straight system line: one column (±1 px for slight skew)
    // that stays inked across the whole gap. Notes, text and slurs don't.
    const left = Math.min(upper.xStart, lower.xStart) * width;
    const x0 = Math.max(1, Math.round(left - sp * 4));
    const x1 = Math.min(width - 2, Math.round(left + sp * 1));
    const span = yB - yA + 1;
    for (let x = x0; x <= x1; x++) {
      let ink = 0;
      for (let y = yA; y <= yB; y++) {
        if (dark(x, y) || dark(x - 1, y) || dark(x + 1, y)) ink++;
      }
      if (ink / span >= 0.95) return true;
    }
    return false;
  };
}

/**
 * Staves that share their barlines and sit close together are one system
 * (a "Violoncello e Basso" part prints two staves per line). Each system gives
 * one row of bars, not one row per staff.
 */
export function groupSystems(
  staves: DetectedPdfStaff[],
  aspect: number,
  joined?: (upper: DetectedPdfStaff, lower: DetectedPdfStaff) => boolean
): DetectedPdfStaff[][] {
  const sorted = [...staves].sort((a, b) => a.topY - b.topY);
  const systems: DetectedPdfStaff[][] = [];
  for (const st of sorted) {
    const current = systems[systems.length - 1];
    const prev = current?.[current.length - 1];
    // With page pixels, trust the printed system line; without, fall back to shared barlines
    const together = prev && (joined ? joined(prev, st) : sharesBarlines(prev, st, aspect));
    if (together) current.push(st);
    else systems.push([st]);
  }
  return systems;
}

function sharesBarlines(a: DetectedPdfStaff, b: DetectedPdfStaff, aspect: number): boolean {
  const sp = Math.max(a.staffSpace, b.staffSpace);
  const spX = sp * aspect;
  if (b.topY - a.bottomY > sp * 9) return false;
  if (Math.abs(a.xStart - b.xStart) > spX * 2 || Math.abs(a.xEnd - b.xEnd) > spX * 3) return false;
  const ab = a.barlines ?? [];
  const bb = b.barlines ?? [];
  if (!ab.length || !bb.length) return false;
  const tol = spX * 0.8;
  const matched = ab.filter((x) => bb.some((y) => Math.abs(x - y) <= tol)).length;
  return matched / Math.max(ab.length, bb.length) >= 0.6;
}

function boxesForSystem(system: DetectedPdfStaff[], page: number, aspect: number): BarBox[] {
  const top = system[0];
  const bottom = system[system.length - 1];
  const sp = Math.max(...system.map((s) => s.staffSpace));
  const spX = sp * aspect;
  // Even a bar with one short note is wider than this
  const minBar = spX * 3;
  const xStart = Math.min(...system.map((s) => s.xStart));
  const xEnd = Math.max(...system.map((s) => s.xEnd));
  // A barline counts when most staves of the system have it
  const all = system.flatMap((s) => s.barlines ?? []).sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const x of all) {
    const c = clusters[clusters.length - 1];
    if (c && x - c[c.length - 1] <= spX * 0.8) c.push(x);
    else clusters.push([x]);
  }
  // Real barlines run through every staff of a small system (stems don't)
  const need = system.length <= 2 ? system.length : Math.ceil(system.length * 0.6);
  const barlines = clusters
    .filter((c) => c.length >= need)
    .map((c) => c.reduce((s, x) => s + x, 0) / c.length);

  const edges = [xStart];
  for (const bx of barlines) {
    if (bx - edges[edges.length - 1] < minBar) continue;
    if (xEnd - bx < minBar) continue;
    edges.push(bx);
  }
  edges.push(xEnd);
  const y0 = Math.max(0, top.topY - sp * 2.5);
  const y1 = Math.min(1, bottom.bottomY + sp * 2.5);
  const out: BarBox[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    out.push({ p: page, x0: round(edges[i]), x1: round(edges[i + 1]), y0: round(y0), y1: round(y1) });
  }
  return out;
}

/** Splits a box at an x position (a barline the detector missed). */
export function splitBox(box: BarBox, x: number): [BarBox, BarBox] | null {
  const width = box.x1 - box.x0;
  if (x - box.x0 < width * 0.08 || box.x1 - x < width * 0.08) return null;
  return [
    { ...box, x1: round(x) },
    { ...box, x0: round(x) },
  ];
}

/** Joins two neighbouring boxes on the same line (a barline that isn't one). */
export function mergeBoxes(a: BarBox, b: BarBox): BarBox | null {
  if (a.p !== b.p || Math.abs(a.y0 - b.y0) > 0.02) return null;
  return { ...a, x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1) };
}

/**
 * Makes the boxes agree with the pinned bar numbers. Between two pinned boxes
 * there must be exactly as many boxes as bars: extra boxes are merged with a
 * neighbour (narrowest pair on a line first, the usual false barline), missing
 * ones are made by halving the widest box. Returns the fitted list and where
 * the movement's first bar is.
 */
export function fitToAnchors(boxes: BarBox[], start: number): { boxes: BarBox[]; start: number } {
  const out = boxes.map((b) => ({ ...b }));
  const pinned = () =>
    out
      .map((b, i) => ({ i, a: b.a }))
      .filter((p): p is { i: number; a: number } => typeof p.a === "number")
      .sort((x, y) => x.a - y.a);
  let anchors = pinned();
  for (let k = 0; k + 1 < anchors.length; k++) {
    let { i } = anchors[k];
    let j = anchors[k + 1].i;
    const want = anchors[k + 1].a - anchors[k].a;
    if (j <= i || want <= 0) continue;
    let guard = 500;
    while (j - i > want && guard-- > 0) {
      let best = -1;
      let bestW = Infinity;
      for (let q = i; q < j - 1; q++) {
        if (!mergeBoxes(out[q], out[q + 1])) continue;
        const w = out[q + 1].x1 - out[q].x0;
        if (w < bestW) {
          bestW = w;
          best = q;
        }
      }
      if (best < 0) break;
      const merged = mergeBoxes(out[best], out[best + 1])!;
      merged.a = out[best].a;
      out.splice(best, 2, merged);
      j--;
    }
    if (j - i < want) {
      // Missing barlines: share the missing bars out over the widest boxes and
      // cut each of those into equal parts (a whole line with no barlines found
      // becomes evenly spaced bars, which is close enough to fix by eye).
      const pieces = out.slice(i, j).map(() => 1);
      for (let d = want - (j - i); d > 0; d--) {
        let best = 0;
        for (let q = 1; q < pieces.length; q++) {
          const wq = (out[i + q].x1 - out[i + q].x0) / pieces[q];
          const wb = (out[i + best].x1 - out[i + best].x0) / pieces[best];
          if (wq > wb) best = q;
        }
        pieces[best]++;
      }
      const rebuilt: BarBox[] = [];
      out.slice(i, j).forEach((box, q) => {
        const step = (box.x1 - box.x0) / pieces[q];
        for (let r = 0; r < pieces[q]; r++) {
          rebuilt.push({
            ...box,
            x0: round(box.x0 + step * r),
            x1: round(r === pieces[q] - 1 ? box.x1 : box.x0 + step * (r + 1)),
            a: r === 0 ? box.a : undefined,
          });
        }
      });
      out.splice(i, j - i, ...rebuilt);
      j = i + rebuilt.length;
    }
    anchors = pinned();
    i = anchors[k].i;
  }
  const first = pinned()[0];
  return { boxes: out, start: first ? Math.max(0, first.i - first.a) : start };
}

function round(v: number) {
  return Math.round(v * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// Recording time ↔ bar

export interface BarTimeline {
  /** Anchors in time order: measure index and its start time */
  anchors: { index: number; sec: number }[];
  /** Cumulative quarter-note start of each measure, plus the end */
  beatStarts: number[];
  synced: boolean;
}

/**
 * Builds the time map for a movement. Tapped points come first; with none,
 * the movement's start and end in the recording are spread over the bars by
 * their written length (an estimate). A point whose bar is earlier than the
 * previous point's is a repeat: playback jumps back there.
 */
export function buildBarTimeline(
  measures: BarMeasure[],
  points: BarSyncPoint[] | null | undefined,
  movementSpan: { start: number; end: number } | null
): BarTimeline | null {
  if (!measures.length) return null;
  const beatStarts = [0];
  for (const m of measures) beatStarts.push(beatStarts[beatStarts.length - 1] + m.beats);
  const indexOf = new Map<string, number>();
  measures.forEach((m, i) => {
    if (!indexOf.has(m.n)) indexOf.set(m.n, i);
  });

  const anchors = (points ?? [])
    .map((p) => ({ index: indexOf.get(p.m) ?? -1, sec: p.sec }))
    .filter((a) => a.index >= 0 && Number.isFinite(a.sec))
    .sort((a, b) => a.sec - b.sec);

  if (anchors.length >= 2) return { anchors, beatStarts, synced: true };

  if (movementSpan && movementSpan.end > movementSpan.start) {
    const est = [
      { index: 0, sec: movementSpan.start },
      { index: measures.length, sec: movementSpan.end },
    ];
    if (anchors.length === 1) {
      // One tap: keep the estimate's tempo on both sides of it
      const a = anchors[0];
      return {
        anchors: [
          { index: 0, sec: Math.min(a.sec, movementSpan.start) },
          a,
          { index: measures.length, sec: Math.max(a.sec + 1, movementSpan.end) },
        ],
        beatStarts,
        synced: true,
      };
    }
    return { anchors: est, beatStarts, synced: false };
  }
  return anchors.length === 1 ? { anchors, beatStarts, synced: true } : null;
}

/** Index of the bar sounding at `sec`, or null before the first / after the last. */
export function barAtTime(tl: BarTimeline, sec: number): number | null {
  const { anchors, beatStarts } = tl;
  const last = beatStarts.length - 2;
  if (!anchors.length || sec < anchors[0].sec - 0.05) return null;
  let i = 0;
  while (i + 1 < anchors.length && anchors[i + 1].sec <= sec) i++;
  const a = anchors[i];
  const b = anchors[i + 1];
  if (!b) {
    // After the last tap: continue at the previous segment's pace
    const prev = anchors[i - 1];
    if (!prev || prev.index >= a.index) return Math.min(a.index, last);
    const rate = (beatStarts[a.index] - beatStarts[prev.index]) / Math.max(0.01, a.sec - prev.sec);
    const beat = beatStarts[Math.min(a.index, last + 1)] + (sec - a.sec) * rate;
    return beat >= beatStarts[last + 1] ? null : beatIndex(beatStarts, beat);
  }
  if (b.index <= a.index) return Math.min(a.index, last); // repeat: hold until the jump
  const frac = (sec - a.sec) / Math.max(0.01, b.sec - a.sec);
  const beat = beatStarts[a.index] + frac * (beatStarts[b.index] - beatStarts[a.index]);
  const idx = beatIndex(beatStarts, beat);
  return idx > last ? null : idx;
}

/** Start time of a bar (its first pass through the music). */
export function timeAtBar(tl: BarTimeline, index: number): number | null {
  const { anchors, beatStarts } = tl;
  const target = beatStarts[index];
  if (target === undefined) return null;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (a.index === index) return a.sec;
    if (b && b.index > a.index && index > a.index && index < b.index) {
      const frac = (target - beatStarts[a.index]) / (beatStarts[b.index] - beatStarts[a.index]);
      return a.sec + frac * (b.sec - a.sec);
    }
  }
  // Outside the taps: extend from the nearest segment
  const first = anchors[0];
  const second = anchors[1];
  if (first && second && second.index > first.index) {
    const rate = (second.sec - first.sec) / (beatStarts[second.index] - beatStarts[first.index]);
    if (index < first.index) return Math.max(0, first.sec - (beatStarts[first.index] - target) * rate);
    const lastA = anchors[anchors.length - 1];
    const prevA = anchors[anchors.length - 2];
    const lastRate =
      prevA && lastA.index > prevA.index
        ? (lastA.sec - prevA.sec) / (beatStarts[lastA.index] - beatStarts[prevA.index])
        : rate;
    return lastA.sec + (target - beatStarts[lastA.index]) * lastRate;
  }
  return first ? first.sec : null;
}

function beatIndex(beatStarts: number[], beat: number): number {
  let lo = 0;
  let hi = beatStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (beatStarts[mid] <= beat + 1e-6) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

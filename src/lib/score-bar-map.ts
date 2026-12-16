/**
 * Bar maps: line up a PDF score with the measures of a MusicXML file so the
 * PDF knows where every bar is, and line up a recording with the same measures
 * so playback can highlight the sounding bar and a click on a bar can seek.
 *
 * Bars are keyed by their MusicXML measure number ("0" for a pickup, "1", …),
 * so one recording sync serves every PDF edition mapped to that movement.
 */
import type { DetectedPdfNote, DetectedPdfStaff, PageNotationMap } from "./pdf-note-snap";

export interface BarMeasure {
  /** Measure number as printed/encoded ("0" pickup, "1", "12a", …) */
  n: string;
  /** Length in quarter notes (written content for pickups and partial bars) */
  beats: number;
  /** A repeat starts at this bar (‖:) */
  rs?: boolean;
  /** A repeat ends after this bar (:‖); the value is how many times the section is played */
  re?: number;
  /** Volta bracket: the passes this bar is played on (e.g. [1] for a first ending) */
  e?: number[];
  /** Extra beats held here (fermata, general pause, cadenza): only used where no taps exist */
  hold?: number;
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
  /**
   * Part of a multi-bar rest (one printed box standing for several bars):
   * r = how many bars the rest holds, ri = this slice's place in it (0-based).
   * The printed box is cut into r equal slices, one per bar.
   */
  r?: number;
  ri?: number;
}

/** Index range [from, to] of the multi-bar rest that box i belongs to, or null. */
export function restGroup(boxes: BarBox[], i: number): [number, number] | null {
  const b = boxes[i];
  if (!b || !b.r || b.r < 2 || typeof b.ri !== "number") return null;
  const from = i - b.ri;
  const to = from + b.r - 1;
  if (from < 0 || to >= boxes.length) return null;
  for (let k = from; k <= to; k++) {
    const x = boxes[k];
    if (x.r !== b.r || x.ri !== k - from || x.p !== b.p) return null;
  }
  return [from, to];
}

/** Drops the rest marks of any rest that edits have broken apart. */
export function normalizeRests(boxes: BarBox[]): BarBox[] {
  let changed = false;
  const out = boxes.map((b, i) => {
    if (b.r === undefined && b.ri === undefined) return b;
    if (restGroup(boxes, i)) return b;
    changed = true;
    const { r: _r, ri: _ri, ...rest } = b;
    void _r;
    void _ri;
    return rest;
  });
  return changed ? out : boxes;
}

/** Cuts one printed box into a multi-bar rest of n equal slices. */
export function splitRest(box: BarBox, n: number): BarBox[] {
  const { r: _r, ri: _ri, ...base } = box;
  void _r;
  void _ri;
  const step = (box.x1 - box.x0) / n;
  return Array.from({ length: n }, (_, k) => ({
    ...base,
    x0: round(box.x0 + step * k),
    x1: round(k === n - 1 ? box.x1 : box.x0 + step * (k + 1)),
    a: k === 0 ? box.a : undefined,
    r: n,
    ri: k,
  }));
}



export interface BarSyncPoint {
  /** Measure number (BarMeasure.n) whose downbeat was tapped */
  m: string;
  /** Which time through a repeat (1 = first time; missing means 1) */
  k?: number;
  sec: number;
}

export interface RecordingSyncSettings {
  /** Repeats the performers leave out, by the measure number of their :‖ bar */
  skipRepeats?: string[];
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
  settings?: RecordingSyncSettings | null;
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
  let openEnding: number[] | null = null;
  for (const m of elementChildren(partEl, "measure")) {
    ordinal++;
    // Repeat signs and volta brackets live on <barline> elements
    let rs = false;
    let re: number | undefined;
    let ending: number[] | null = openEnding;
    let closeEnding = false;
    let held = false;
    for (const bl of elementChildren(m, "barline")) {
      const rep = elementChildren(bl, "repeat")[0];
      if (rep?.getAttribute("direction") === "forward") rs = true;
      if (rep?.getAttribute("direction") === "backward") {
        re = Math.max(2, Number(rep.getAttribute("times")) || 2);
      }
      const end = elementChildren(bl, "ending")[0];
      if (end) {
        const type = end.getAttribute("type");
        const nums = (end.getAttribute("number") ?? "")
          .split(/[^0-9]+/)
          .map(Number)
          .filter((v) => v > 0);
        if (type === "start" && nums.length) {
          ending = nums;
          openEnding = nums;
        } else if (type === "stop" || type === "discontinue") {
          closeEnding = true;
        }
      }
      if (elementChildren(bl, "fermata").length) held = true;
    }
    if (!held && m.getElementsByTagName("fermata").length) held = true;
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
    const measure: BarMeasure = {
      n: (m.getAttribute("number") ?? String(ordinal)).trim() || String(ordinal),
      beats: beats > 0 ? beats : 1,
    };
    if (rs) measure.rs = true;
    if (re) measure.re = re;
    if (ending) measure.e = ending;
    if (held) measure.hold = 2;
    measures.push(measure);
    if (closeEnding) openEnding = null;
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

/** Where a counted list came from: finished, or still open (its last bar not marked yet). */
export const COUNTED_SOURCE = "Bar count";
export const OPEN_COUNT_SOURCE = "Bar count, not finished";

/** Cuts or extends a counted list to `count` bars; the bars kept keep their repeats and endings. */
export function resizeMeasures(measures: BarMeasure[], count: number): BarMeasure[] {
  if (count <= measures.length) return count === measures.length ? measures : measures.slice(0, Math.max(0, count));
  const last = measures.length ? parseInt(measures[measures.length - 1].n, 10) : 0;
  const next = (Number.isFinite(last) ? last : measures.length) + 1;
  return [...measures, ...measuresFromCount(count - measures.length, next)];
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
    const ids = new Set(system.map((st) => st.index));
    boxes.push(...boxesForSystem(system, page, aspect, map.notes.filter((n) => ids.has(n.staffIndex))));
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

function boxesForSystem(
  system: DetectedPdfStaff[],
  page: number,
  aspect: number,
  notes: DetectedPdfNote[] = []
): BarBox[] {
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
  // Engravers keep noteheads clear of barlines; a "barline" touching one is its stem.
  // A head sits beside its stem: one centred on the line is a tie crossing a barline
  const pad = spX * 0.3;
  const onNotehead = (bx: number) =>
    notes.some((n) => Math.abs(n.x - bx) <= n.w / 2 + pad && Math.abs(n.x - bx) > spX * 0.25);
  const barlines = clusters
    .filter((c) => c.length >= need)
    .map((c) => c.reduce((s, x) => s + x, 0) / c.length)
    .filter((bx) => !onNotehead(bx));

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
  const { r: _r, ri: _ri, ...base } = a;
  void _r;
  void _ri;
  return { ...base, x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1) };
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
        // A multi-bar rest was set by hand: its slices are bars, never false barlines
        if (out[q].r || out[q + 1].r || !mergeBoxes(out[q], out[q + 1])) continue;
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
        let best = out.slice(i, j).findIndex((b) => !b.r);
        if (best < 0) break;
        for (let q = 1; q < pieces.length; q++) {
          if (out[i + q].r) continue;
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
  return { boxes: normalizeRests(out), start: first ? Math.max(0, first.i - first.a) : start };
}

function round(v: number) {
  return Math.round(v * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// Performed order (repeats and endings)

export interface PlayStep {
  /** Index into the measure list */
  i: number;
  /** Which time through (1, 2, …) */
  k: number;
}

export interface RepeatSection {
  /** Measure number of the :‖ bar, the key used to skip it */
  key: string;
  from: string;
  to: string;
  times: number;
}

/** The repeats of a movement, for listing and skipping per recording. */
export function repeatSections(measures: BarMeasure[]): RepeatSection[] {
  const out: RepeatSection[] = [];
  let start = 0;
  measures.forEach((m, i) => {
    if (m.rs) start = i;
    if (m.re) {
      out.push({ key: m.n, from: measures[start]?.n ?? m.n, to: m.n, times: m.re });
      start = i + 1;
    }
  });
  return out;
}

/**
 * The order bars are played in: repeats taken (unless listed in `skip`),
 * first and second endings chosen per pass. A skipped repeat plays straight
 * through to its last ending.
 */
export function playOrder(measures: BarMeasure[], skip?: Iterable<string>): PlayStep[] {
  const skipped = new Set(skip ?? []);
  const n = measures.length;
  const order: PlayStep[] = [];
  let i = 0;
  let pass = 1;
  let repeatStart = 0;
  let jumpedFrom = -1;
  let endingPass: number | null = null;
  const nextRepeatEnd = (from: number) => {
    for (let q = from; q < n; q++) if (measures[q].re) return q;
    return -1;
  };
  let guard = n * 12 + 10;
  while (i < n && guard-- > 0) {
    const m = measures[i];
    if (!m.e) {
      endingPass = null;
      if (pass > 1 && i > jumpedFrom) {
        pass = 1;
        repeatStart = i;
      }
    }
    if (m.rs && pass === 1) repeatStart = i;
    if (m.e) {
      if (endingPass === null && pass === 1) {
        const r = nextRepeatEnd(i);
        if (r >= 0 && skipped.has(measures[r].n)) endingPass = measures[r].re ?? 2;
      }
      const p = endingPass ?? pass;
      if (!m.e.includes(p)) {
        i++;
        continue;
      }
    }
    order.push({ i, k: pass });
    if (m.re) {
      if (!skipped.has(m.n) && pass < m.re) {
        pass++;
        jumpedFrom = i;
        i = repeatStart;
        continue;
      }
      if (!m.e) pass = 1;
      repeatStart = i + 1;
    }
    i++;
  }
  return order;
}

// ---------------------------------------------------------------------------
// Recording time ↔ bar

export interface BarTimeline {
  /** Bars in the order they are played */
  order: PlayStep[];
  /** Start time of each played bar, plus the end of the last one */
  starts: number[];
  /** Fixed points (taps, or the movement's ends for an estimate) by play position */
  anchors: { pos: number; sec: number }[];
  synced: boolean;
}

/** Position in the play order of a measure's k-th time through, or -1. */
export function positionOf(order: PlayStep[], index: number, k = 1): number {
  return order.findIndex((s) => s.i === index && s.k === k);
}

/**
 * Builds the time map for a movement. Bars between fixed points share the time
 * by written length (plus any hold). With fewer than two taps, the movement's
 * start and end in the recording stand in (an estimate). Taps are matched to
 * the play order by measure number and pass, so repeats sync properly.
 */
export function buildBarTimeline(
  measures: BarMeasure[],
  points: BarSyncPoint[] | null | undefined,
  movementSpan: { start: number; end: number } | null,
  skipRepeats?: string[]
): BarTimeline | null {
  if (!measures.length) return null;
  const order = playOrder(measures, skipRepeats);
  if (!order.length) return null;
  const P = order.length;
  const weight = order.map(({ i }) => Math.max(0.25, measures[i].beats + (measures[i].hold ?? 0)));
  const cum = [0];
  for (const w of weight) cum.push(cum[cum.length - 1] + w);

  const posByKey = new Map<string, number>();
  order.forEach((s, p) => posByKey.set(`${measures[s.i].n}|${s.k}`, p));
  const tapped = (points ?? [])
    .map((pt) => ({ pos: posByKey.get(`${pt.m}|${pt.k ?? 1}`) ?? -1, sec: pt.sec }))
    .filter((a) => a.pos >= 0 && Number.isFinite(a.sec))
    .sort((a, b) => a.sec - b.sec);
  // Keep only taps that move forward through the music
  const anchors: { pos: number; sec: number }[] = [];
  for (const a of tapped) {
    const prev = anchors[anchors.length - 1];
    if (!prev || (a.pos > prev.pos && a.sec > prev.sec)) anchors.push(a);
  }
  const synced = anchors.length >= 2;

  let fixed = anchors;
  const span0 = movementSpan && movementSpan.end > movementSpan.start ? movementSpan : null;
  if (synced && span0) {
    // Taps cover part of the movement: its start and end in the recording
    // still bound the bars outside the tapped stretch
    fixed = [...anchors];
    if (fixed[0].pos > 0 && span0.start < fixed[0].sec - 0.5) fixed.unshift({ pos: 0, sec: span0.start });
    const last = fixed[fixed.length - 1];
    if (last.pos < P && span0.end > last.sec + 0.5) fixed.push({ pos: P, sec: span0.end });
  }
  if (!synced) {
    const span =
      movementSpan && movementSpan.end > movementSpan.start ? movementSpan : null;
    if (span) {
      fixed = [{ pos: 0, sec: span.start }, { pos: P, sec: span.end }];
      if (anchors.length === 1) {
        const a = anchors[0];
        fixed = [
          { pos: 0, sec: Math.min(a.sec - 0.01, span.start) },
          a,
          { pos: P, sec: Math.max(a.sec + 1, span.end) },
        ].filter((f, idx, arr) => idx === 0 || f.pos > arr[idx - 1].pos);
      }
    } else if (anchors.length === 1) {
      // One tap and nothing else: assume a moderate pace of half a second a beat
      const a = anchors[0];
      fixed = [a, { pos: P, sec: a.sec + (cum[P] - cum[a.pos]) * 0.5 }];
      if (a.pos === P) fixed = [a];
    } else {
      return null;
    }
  }

  const starts = new Array<number>(P + 1);
  const rate = (a: { pos: number; sec: number }, b: { pos: number; sec: number }) =>
    (b.sec - a.sec) / Math.max(0.001, cum[b.pos] - cum[a.pos]);
  const firstRate = fixed.length >= 2 ? rate(fixed[0], fixed[1]) : 0.5;
  const lastRate =
    fixed.length >= 2 ? rate(fixed[fixed.length - 2], fixed[fixed.length - 1]) : 0.5;
  let seg = 0;
  for (let p = 0; p <= P; p++) {
    while (seg + 1 < fixed.length && fixed[seg + 1].pos <= p) seg++;
    const a = fixed[seg];
    const b = fixed[seg + 1];
    if (p < fixed[0].pos) {
      starts[p] = fixed[0].sec - (cum[fixed[0].pos] - cum[p]) * firstRate;
    } else if (!b) {
      starts[p] = a.sec + (cum[p] - cum[a.pos]) * lastRate;
    } else {
      starts[p] = a.sec + (cum[p] - cum[a.pos]) * rate(a, b);
    }
  }
  return { order, starts, anchors: fixed, synced };
}

/** The bar sounding at `sec`: its play position, measure index and how far through it. */
export function barAtTime(
  tl: BarTimeline,
  sec: number
): { pos: number; index: number; k: number; frac: number } | null {
  const { starts, order } = tl;
  const P = order.length;
  if (sec < starts[0] - 0.05 || sec >= starts[P]) return null;
  let lo = 0;
  let hi = P - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= sec) lo = mid;
    else hi = mid - 1;
  }
  const len = Math.max(0.001, starts[lo + 1] - starts[lo]);
  return {
    pos: lo,
    index: order[lo].i,
    k: order[lo].k,
    frac: Math.min(1, Math.max(0, (sec - starts[lo]) / len)),
  };
}

/** Start time of a measure; with repeats, the pass nearest `near` (or the first). */
export function timeAtBar(tl: BarTimeline, index: number, near?: number): number | null {
  let best: number | null = null;
  tl.order.forEach((s, p) => {
    if (s.i !== index) return;
    const t = tl.starts[p];
    if (best === null || (near !== undefined && Math.abs(t - near) < Math.abs(best - near))) best = t;
  });
  return best;
}

/**
 * Adds or moves the tap for one play position, dropping any other taps that
 * would now run backwards in time (re-tapping a passage replaces it).
 */
export function upsertTap(
  points: BarSyncPoint[],
  measures: BarMeasure[],
  order: PlayStep[],
  pos: number,
  sec: number
): BarSyncPoint[] {
  const step = order[pos];
  if (!step) return points;
  const posByKey = new Map<string, number>();
  order.forEach((s, p) => posByKey.set(`${measures[s.i].n}|${s.k}`, p));
  const m = measures[step.i].n;
  const kept = points.filter((pt) => {
    const p = posByKey.get(`${pt.m}|${pt.k ?? 1}`);
    if (p === undefined) return true;
    if (p === pos) return false;
    if (p > pos && pt.sec <= sec) return false;
    if (p < pos && pt.sec >= sec) return false;
    return true;
  });
  const next: BarSyncPoint = { m, sec: Math.round(sec * 1000) / 1000 };
  if (step.k > 1) next.k = step.k;
  return [...kept, next].sort((a, b) => a.sec - b.sec);
}

/** Removes the tap at one play position. */
export function removeTap(
  points: BarSyncPoint[],
  measures: BarMeasure[],
  order: PlayStep[],
  pos: number
): BarSyncPoint[] {
  const step = order[pos];
  if (!step) return points;
  const m = measures[step.i].n;
  return points.filter((pt) => !(pt.m === m && (pt.k ?? 1) === step.k));
}

/** Ordinal for a pass: "", "2nd time", "3rd time". */
export function passLabel(k: number): string {
  if (k <= 1) return "";
  return `${k}${k === 2 ? "nd" : k === 3 ? "rd" : "th"} time`;
}

/**
 * Reads multi-bar rests: one printed bar that stands for several.
 *
 * Two ways of printing them:
 *  - blocks between the staff lines, which add up to the count: a tall block (from the second to the
 *    fourth line) is 4 bars, a block one space high is 2, a short one hanging from its line is 1;
 *  - one long thick bar on the middle line, with the count as a number above or below the staff.
 */
import { glyphSimilarity, normalizeGlyph, type GlyphTemplate } from "@/lib/pdf-printed-marks";
import type { DetectedPdfNote, DetectedPdfStaff } from "@/lib/pdf-note-snap";
import { fitToAnchors, normalizeRests, splitRest, type BarBox, type BarMeasure } from "@/lib/score-bar-map";

export interface InkPage {
  ink: Uint8Array;
  width: number;
  height: number;
}

interface RestRead {
  /** Bars the rest stands for; null when it is a long rest whose number can't be read */
  bars: number | null;
  /** The printed number was read, and it fits the rest under it */
  sure: boolean;
  /** Where the rest starts and ends, 0..1 across the page */
  from: number;
  to: number;
}

/** The five staff lines around x, found in the ink near where the staff was detected. */
function linesAt(page: InkPage, staff: DetectedPdfStaff, x0: number, x1: number): { top: number; sp: number } {
  const { ink, width: W, height: H } = page;
  const sp = ((staff.bottomY - staff.topY) * H) / 4;
  const midX = (staff.xStart + staff.xEnd) / 2;
  const guess = (staff.topY + (staff.slope ?? 0) * ((x0 + x1) / 2 / W - midX)) * H;
  let best = guess;
  let bestInk = -1;
  for (let d = -sp * 0.6; d <= sp * 0.6; d += 0.5) {
    let n = 0;
    for (let l = 0; l < 5; l++) {
      const y = Math.round(guess + d + l * sp);
      if (y < 0 || y >= H) continue;
      for (let x = x0; x <= x1; x++) n += ink[y * W + x];
    }
    // The nearest of equally good fits
    if (n > bestInk || (n === bestInk && Math.abs(d) < Math.abs(best - guess))) {
      bestInk = n;
      best = guess + d;
    }
  }
  return { top: best, sp };
}

/** What one pixel column of the staff shows. A stroke runs on past the middle of the staff (a stem, a barline); dust is the rough edge of a staff line. */
type Column = "empty" | "four" | "two" | "one" | "bar" | "stroke" | "dust" | "other";

function readStaff(page: InkPage, staff: DetectedPdfStaff, box: BarBox, digits: GlyphTemplate[]): RestRead | null {
  const { ink, width: W, height: H } = page;
  const left = Math.max(0, Math.round(box.x0 * W));
  const right = Math.min(W - 1, Math.round(box.x1 * W));
  if (right - left < 8) return null;
  const { top, sp } = linesAt(page, staff, left, right);
  const line = (l: number) => top + l * sp;
  const pad = Math.max(1.5, sp * 0.16);
  const filled = (x: number, from: number, to: number) => {
    const a = Math.ceil(from);
    const b = Math.floor(to);
    let n = 0;
    for (let y = a; y <= b; y++) if (y >= 0 && y < H) n += ink[y * W + x];
    return n / Math.max(1, b - a + 1);
  };
  const column = (x: number): Column => {
    const s1 = filled(x, line(1) + pad, line(2) - pad);
    const s2 = filled(x, line(2) + pad, line(3) - pad);
    // The number may run into the outer spaces, so only their inner halves have to be white
    const above = filled(x, line(1) - sp * 0.5, line(1) - pad);
    const below = filled(x, line(3) + pad, line(3) + sp * 0.5);
    if (s1 < 0.15 && s2 < 0.15 && above < 0.5) return "empty";
    if (above > 0.7) return "stroke";
    if (above < 0.35) {
      if (s1 > 0.7 && s2 > 0.7) return below < 0.35 ? "four" : "stroke";
      if (s1 > 0.7 && s2 < 0.35 && filled(x, line(2) - sp * 0.3, line(2) - pad) > 0.35) return "two";
      if (s2 < 0.2 && filled(x, line(1) + pad, line(1) + sp * 0.36) > 0.85 && filled(x, line(2) - sp * 0.3, line(2) - pad) < 0.4) return "one";
      // Thick stroke through the middle line, the same on both sides of it
      const upper = filled(x, line(2) - sp * 0.2, line(2));
      const lower = filled(x, line(2), line(2) + sp * 0.2);
      if (below < 0.35 && upper > 0.6 && lower > 0.6 && s1 < 0.6 && s2 < 0.6) return "bar";
    }
    return s1 < 0.4 && s2 < 0.4 && above < 0.35 && below < 0.35 ? "dust" : "other";
  };

  const runs: { kind: Column; a: number; b: number }[] = [];
  for (let x = left; x <= right; x++) {
    const kind = column(x);
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) last.b = x;
    else runs.push({ kind, a: x, b: x });
  }
  // A speck or a pinhole in the print doesn't cut a shape in two
  for (let i = runs.length - 2; i > 0; i--) {
    if (!runs[i + 1] || runs[i - 1].kind !== runs[i + 1].kind || runs[i].b - runs[i].a + 1 > Math.max(1, sp * 0.12)) continue;
    runs[i - 1].b = runs[i + 1].b;
    runs.splice(i, 2);
  }
  const wide = (r: { a: number; b: number }) => (r.b - r.a + 1) / sp;

  // ---- One long bar with a number ----
  let long: { a: number; b: number } | null = null;
  for (const r of runs) {
    if (r.kind !== "bar") continue;
    // Specks on the print break the stroke for a pixel or two
    if (long && r.a - long.b <= Math.max(3, sp * 0.4)) long.b = r.b;
    else if (!long || wide(r) > wide(long)) long = { a: r.a, b: r.b };
  }
  if (long && wide(long) >= 3) {
    // A tie or a beam on the middle line has notes at its ends; a rest has white paper there
    const cap = sp * 0.45;
    const busy = runs.some(
      (r) =>
        r.kind !== "empty" &&
        r.kind !== "dust" &&
        ((r.b > long.b + cap && r.a < Math.min(right - sp * 0.5, long.b + sp * 0.9)) ||
          (r.a < long.a - cap && r.b > Math.max(left + sp * 0.5, long.a - sp * 0.9)))
    );
    const number = busy ? null : findNumber(page, digits, (long.a + long.b) / 2, line(0), line(4), sp);
    return number && { bars: number.value !== null && number.value > 1 ? number.value : null, sure: number.sure, from: long.a / W, to: long.b / W };
  }

  // ---- Blocks ----
  const blocks: { bars: number; a: number; b: number }[] = [];
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    let bars = r.kind === "four" ? 4 : r.kind === "two" ? 2 : r.kind === "one" ? 1 : 0;
    if (!bars) continue;
    if (bars === 2) {
      // Two bars' rest reaches down to the middle line, one bar's rest stops short of it
      let low = 0;
      let high = 0;
      for (let x = r.a; x <= r.b; x++) {
        low += filled(x, line(2) - sp * 0.34, line(2) - pad);
        high += filled(x, line(1) + pad, line(1) + sp * 0.34);
      }
      // …and half a bar's rest stands on the middle line
      if (high / (r.b - r.a + 1) < 0.6) continue;
      if (low / (r.b - r.a + 1) < 0.5) bars = 1;
    }
    const w = wide(r);
    if (bars === 1 ? w < 0.7 || w > 2 : w < 0.3 || w > 1.5) continue;
    // Straight sides: from full to empty within a hair, unlike a notehead or a clef
    const clean = (step: 1 | -1) => {
      let gap = 0;
      let white = 0;
      for (let k = i + step; runs[k]; k += step) {
        const { kind } = runs[k];
        if (kind === "empty" || (kind === "dust" && white)) {
          white += wide(runs[k]);
          // Wider than the hole in a whole note
          if (white > 0.8) return true;
          continue;
        }
        if (white) return white > 0.45 && (runs[k].b < left + sp || runs[k].a > right - sp);
        if (kind === "stroke" || (kind === "four" && bars !== 4)) return false;
        gap += wide(runs[k]);
        if (gap > 0.28) return false;
      }
      return white > 0.45;
    };
    if (clean(-1) && clean(1)) blocks.push({ bars, a: r.a, b: r.b });
  }
  // A clef or a time signature can look like a block. The rest is the last of them with white paper between
  let from = blocks.length - 1;
  while (from > 0 && !runs.some((r) => r.a > blocks[from - 1].b && r.b < blocks[from].a && (r.kind === "stroke" || (r.kind === "other" && wide(r) > 0.28)))) from--;
  const group = blocks.slice(from);
  const tries = group.map((_, k) => {
    const part = group.slice(k);
    const total = part.reduce((s, b) => s + b.bars, 0);
    const number = findNumber(page, digits, (part[0].a + part[part.length - 1].b) / 2, line(0), line(4), sp);
    return { part, total, number };
  });
  if (!tries.length) return null;
  const end = group[group.length - 1].b / W;
  // The blocks and the number say the same thing
  const agreed = tries.find((t) => t.total > 1 && t.number?.value === t.total);
  if (agreed) return { bars: agreed.total, sure: true, from: agreed.part[0].a / W, to: end };
  const { part, total, number } = tries[0];
  if (total < 2 || part.every((b) => b.bars === 1)) return null;
  const start = part[0].a / W;
  // Where the print is worn, a clear number wins
  if (number?.value && number.sure) return number.value > 1 ? { bars: number.value, sure: true, from: start, to: end } : null;
  if (number) return { bars: total, sure: false, from: start, to: end };
  // A number run into the text above it: believe the blocks if nothing else is in the bar
  const alone = runs.every(
    (r) =>
      r.kind === "empty" ||
      r.kind === "dust" ||
      r.b < left + sp * 1.2 ||
      r.a > right - sp * 1.2 ||
      part.some((q) => r.a >= q.a - sp * 0.3 && r.b <= q.b + sp * 0.3)
  );
  return alone ? { bars: total, sure: false, from: start, to: end } : null;
}

/** The number printed over (or under) the middle of a long rest. `value` is null when it can't be read. */
function findNumber(
  page: InkPage,
  digits: GlyphTemplate[],
  cx: number,
  top: number,
  bottom: number,
  sp: number
): { value: number | null; sure: boolean } | null {
  let unread = false;
  let one = false;
  for (const [y0, y1] of [
    [top - sp * 4.2, top - sp * 0.12],
    [bottom + sp * 0.12, bottom + sp * 4.2],
  ]) {
    const blobs = joinPieces(blobsIn(page, Math.round(cx - sp * 4), Math.round(y0), Math.round(cx + sp * 4), Math.round(y1)), sp).filter((b) => {
      const h = (b.y1 - b.y0 + 1) / sp;
      const w = (b.x1 - b.x0 + 1) / sp;
      return h > 1.1 && h < 3 && w > 0.3 && w < 2.2;
    });
    if (!blobs.length) continue;
    // The digits stand side by side, centred over the rest
    const first = blobs.reduce((p, q) => (Math.abs((q.x0 + q.x1) / 2 - cx) < Math.abs((p.x0 + p.x1) / 2 - cx) ? q : p));
    const row = [first];
    for (const b of [...blobs].sort((p, q) => p.x0 - q.x0)) {
      if (b === first) continue;
      const tall = Math.abs(b.y1 - first.y1) < sp * 0.4 && Math.abs(b.y0 - first.y0) < sp * 0.4;
      const near = row.some((r) => b.x0 - r.x1 < sp * 0.6 && r.x0 - b.x1 < sp * 0.6);
      if (tall && near) row.push(b);
    }
    row.sort((p, q) => p.x0 - q.x0);
    const mid = (row[0].x0 + row[row.length - 1].x1) / 2;
    if (Math.abs(mid - cx) > sp || row.length > 3) continue;
    let text = "";
    let sure = true;
    for (const b of row) {
      const w = b.x1 - b.x0 + 1;
      const h = b.y1 - b.y0 + 1;
      const data = normalizeGlyph((x, y) => (b.has(x + b.x0, y + b.y0) ? 1 : 0), w, h);
      const score = new Map<string, number>();
      for (const t of digits) {
        const s = glyphSimilarity(data, w / h, t);
        if (s > (score.get(t.text) ?? -1)) score.set(t.text, s);
      }
      const ranked = [...score].sort((p, q) => q[1] - p[1]);
      const gap = ranked.length ? ranked[0][1] - (ranked[1]?.[1] ?? 0) : 0;
      if (!ranked.length || ranked[0][1] < 0.6 || gap < 0.05) {
        text = "";
        break;
      }
      if (ranked[0][1] < 0.72 || gap < 0.15) sure = false;
      text += ranked[0][0];
    }
    const n = Number(text);
    // Under the staff the next line's signs can be mistaken for it
    if (text && n > 1 && n <= 200) return { value: n, sure: sure && !unread };
    // "1." over the bracket of a first ending: the count may be underneath
    if (n === 1 && sure) one = true;
    else unread = true;
  }
  if (one) return { value: 1, sure: !unread };
  return unread ? { value: null, sure: false } : null;
}

/** Worn print breaks a digit up: a small piece right above or below a bigger one belongs to it. */
function joinPieces(blobs: InkBlob[], sp: number): InkBlob[] {
  const out = [...blobs].sort((p, q) => (q.x1 - q.x0) * (q.y1 - q.y0) - (p.x1 - p.x0) * (p.y1 - p.y0));
  for (let i = 0; i < out.length; i++) {
    for (let k = out.length - 1; k > i; k--) {
      const a = out[i];
      const b = out[k];
      const shared = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1;
      const gap = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
      const tall = Math.max(a.y1, b.y1) - Math.min(a.y0, b.y0);
      if (shared < (b.x1 - b.x0 + 1) * 0.4 || gap > sp * 0.35 || tall > sp * 2.4) continue;
      out[i] = {
        x0: Math.min(a.x0, b.x0),
        x1: Math.max(a.x1, b.x1),
        y0: Math.min(a.y0, b.y0),
        y1: Math.max(a.y1, b.y1),
        has: (x, y) => a.has(x, y) || b.has(x, y),
      };
      out.splice(k, 1);
    }
  }
  return out;
}

/**
 * The heavy old-style numerals parts are engraved with, averaged from printed orchestral parts. System
 * fonts look different enough to confuse a 3 with an 8 and a 4 with a 1. Text, width / height, and a
 * 14 × 20 bitmap in base 36. There was no 0 to sample; the system fonts' 0 reads well.
 */
const ENGRAVED: [string, number, string][] = [
  ["1", 0.5, "03eryzzzztf30005iuzzzzztf30029nxzzzzztf3007ityzzzzztf300hpuwyzzzztf300qnkqxzzzztf300mc9lwzzzztf300a46kwzzzztf300216kwzzzztf300006kwzzzztf300006kwzzzztf300006kwzzzztf300006kwzzzztf300006kwzzzztf300006kwzzzztf300006kwzzzzug400006kwzzzzwma2024bnxzzzzyuka67fntyzzzzzytnkanwxzzzzzzzxwv"],
  ["2", 0.72, "027emruwvri92027ejlmnruvrh838fnmfbafowxsh9gouqg736gtyxqiouywpe53cqyzvqrwzzvj73bqyzxtntyzuj63cryzxtfmtuod44esyzvq6bhic528juzyrk1355327hrxyukb00014airwwtla40015dmqsqmh931016gorngb8422314eopjd84201594bmpkfefd956djajqpnnqsqmiimpiqutuxyyywuurmpttsuxzzzzyvldpojgjpuxzyvmb5kha69govywpe51"],
  ["3", 0.67, "13ahnqtwwslb4138ippmlqvwska48grwshbgqxyukccmwzvj89lvzytncmvyvk86huzzxt7eosoe55gtzzws25bdb636juzytm0136667eowxtld015bghkpvxulb5016fklnswxsh730148aacirxwoe725886338kvywohbglmh825guzyvrnswxsf44ftzzywvxzzvj64guzzyxwyzyth66iuzzxtrvywoc6amwzxslhoutldcjsxwria7dmqpmnsvuph8337emrrtutph930"],
  ["4", 0.76, "0006kuxyxn81000018mwyywna200002bqyzyuog500003eszzvrrm800005ivzxsqup900007nxyvsuxq90001aqywstxzq90003esvqpvyzq90017ktohnwzzq9004dpqfalwzzq9009krj77jwzyp800fnnc47lwzyp911mnh97dpxzzse76rpjfgluyzzvnhfnmkijntyzzwqljabaaaeowzzukca122238kvzzse5300026dmuxxsh950003clruvusoha0004epuuutrpkd"],
  ["5", 0.61, "gmqqrrohefif50imqtvwurpqph60jknswyzyxxtj72iiikouxxvtqj93ffcackrromkhb687534clmkihgeb21126enpolihgg00138hqvvsnjhh00015cnwyyupjh000017isyzyvoj000017hrxzzytm000017hrxzzzwq000017hrxzzzxu000017hrxzzzwr000017hsyzzyri00014bluyyxuk90015cjrvvspkc4125cjoqpmgb84278bfjlkfb63110ddeghkja421000"],
  ["6", 0.76, "0017fjihnurf51004ennfbisvnb302botl96gtyuj728kvsd37mwzwma9jtyr908oxxtj9fqyzq905gopka4ktzzqa37bfe931qwzzrfdhklha42wyzztkhlrvtof7zzzzsg9bjtyxpgzzzxo9229mwzvozzzwl6005jwzyvzzzwk6007mxzzywyzwk6008oyzzzqwzwk6008oyzywiryxm7008oyzvp9jtxq911aqzxpf3akuth99itwpf6139jpnjjormd51003ahklkjid510"],
  ["7", 0.72, "335cksuqh8323558dlswxvqic9adbhpvyzzzyuplkkjqvwxyzzzzxuoiptsnotwxxxxujaooiaaglnoruoc4kia22478dnqg51ie610015eom910b830004eprf400431002anvo9100100018kuui500000016ityrc20000004eryxn800000018kwzwj50000004eryzvi50000029lwzyse3000016gsyzxna200004anwzzwl8100005cmtuvtk71000049illoph610000"],
  ["8", 0.76, "13agd5116ef72038ilc3003bgd638gpm910015dkf8entl7100019mmelsxpc30001aopgovzvmc6446gqndmuzyvqlhginne6gpxzzywuuurh619juyzzzzzzuj724bowzzzzzzyrg828kuyzzzzzzxqj9fnqrstuwyzzwrlpohccehnuyzywuul82235aktyywxuh4000039kvxtwtg4000004ftvppqk8210116isqidjmha6556dmpi949hlkifdehjf83139ipqnkifb621"],
  ["9", 0.8, "03bjqtpkjid51039ksuphdhmkc419itytg64botnb4iryzra108nxvj8rwzzq9007mwxpfxyyzq9006lwyunzyxyq9007mwzwrwxyyq9008nxzwqouyzq902aoxzvpenwzsd56fryzwr5eqvtmgfkuyzws15eklkifjtyzwq016bc977dpxztm15ciib32bpxyqh3cpvul74dqxwmb5huzxn85fswrf56huzvi67isqh724dqxuiceloh72016fospnlje7211026entrjc62112"],
];
let engraved: GlyphTemplate[] | null = null;
function engravedDigits(): GlyphTemplate[] {
  engraved ??= ENGRAVED.map(([text, aspect, map]) => {
    const data = Float32Array.from(map, (c) => parseInt(c, 36));
    const mean = data.reduce((a, b) => a + b, 0) / data.length;
    const norm = Math.sqrt(data.reduce((a, b) => a + (b - mean) ** 2, 0)) || 1;
    return { kind: "digit" as const, text, aspect, data: data.map((v) => (v - mean) / norm) };
  });
  return engraved;
}

interface InkBlob {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  has: (x: number, y: number) => boolean;
}

/** Connected pieces of ink inside a window. */
function blobsIn({ ink, width: W, height: H }: InkPage, x0: number, y0: number, x1: number, y1: number): InkBlob[] {
  const ax = Math.max(0, x0);
  const ay = Math.max(0, y0);
  const bx = Math.min(W - 1, x1);
  const by = Math.min(H - 1, y1);
  const w = bx - ax + 1;
  const h = by - ay + 1;
  if (w < 2 || h < 2) return [];
  const label = new Int32Array(w * h);
  const out: InkBlob[] = [];
  for (let start = 0; start < w * h; start++) {
    if (label[start] || !ink[(ay + Math.floor(start / w)) * W + ax + (start % w)]) continue;
    const id = out.length + 1;
    const stack = [start];
    label[start] = id;
    const b = { x0: w, y0: h, x1: 0, y1: 0 };
    while (stack.length) {
      const q = stack.pop()!;
      const x = q % w;
      const y = (q - x) / w;
      b.x0 = Math.min(b.x0, x);
      b.x1 = Math.max(b.x1, x);
      b.y0 = Math.min(b.y0, y);
      b.y1 = Math.max(b.y1, y);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const n = ny * w + nx;
          if (label[n] || !ink[(ay + ny) * W + ax + nx]) continue;
          label[n] = id;
          stack.push(n);
        }
      }
    }
    out.push({
      x0: b.x0 + ax,
      x1: b.x1 + ax,
      y0: b.y0 + ay,
      y1: b.y1 + ay,
      has: (x, y) => x >= ax && x <= bx && y >= ay && y <= by && label[(y - ay) * w + x - ax] === id,
    });
  }
  return out;
}

/**
 * How many bars each box holds: more than 1 for a multi-bar rest, null for a long rest whose number
 * can't be read (it stays one bar until someone sets it).
 */
export function countRestBars(
  boxes: BarBox[],
  page: InkPage,
  staves: DetectedPdfStaff[],
  notes: DetectedPdfNote[],
  templates: GlyphTemplate[]
): (number | null)[] {
  const digits = [...templates.filter((t) => /^\d$/.test(t.text)), ...engravedDigits()];
  return boxes.map((box) => {
    // Set already
    if (box.r) return 1;
    const own = staves.filter((s) => (s.topY + s.bottomY) / 2 > box.y0 && (s.topY + s.bottomY) / 2 < box.y1);
    const reads = own.map((staff) => {
      const read = readStaff(page, staff, box, digits);
      if (!read) return null;
      const near = notes.filter((n) => n.staffIndex === staff.index && n.x > box.x0 && n.x < box.x1);
      if (read.bars === null) return near.length ? null : read;
      const middle = (read.from + read.to) / 2;
      const space = (staff.staffSpace * page.height) / page.width;
      const played = near.some((n) => {
        // The number itself is sometimes taken for a note
        if (n.staffSlot >= 9 && Math.abs(n.x - middle) < space) return false;
        // So are text and key signatures: those don't outweigh a rest with its number
        return !read.sure || (n.x > read.from && n.staffSlot > -2 && n.staffSlot < 9);
      });
      return played ? null : read;
    });
    // Two staves in one line of music rest together
    if (!reads.length || reads.some((r) => r === null)) return 1;
    const counts = [...new Set(reads.flatMap((r) => (r!.bars === null ? [] : [r!.bars])))];
    return counts.length === 1 ? counts[0] : counts.length ? 1 : null;
  });
}

/** Cuts the boxes that hold a multi-bar rest into their bars. */
export function cutRests(boxes: BarBox[], counts: (number | null)[]): BarBox[] {
  return boxes.flatMap((box, i) => ((counts[i] ?? 1) > 1 ? splitRest(box, counts[i] as number) : [box]));
}

/**
 * Puts the rests found on the page into a map that is already numbered. In a list counted on the page
 * the bars after a rest move up, and their repeats and endings go with them. A list that came with its
 * numbers (MusicXML) keeps them, as do the bars between pinned numbers: there the boxes move instead.
 */
export function putRestsIn(
  boxes: BarBox[],
  start: number,
  measures: BarMeasure[],
  counts: (number | null)[],
  counted: boolean
): { boxes: BarBox[]; start: number; measures: BarMeasure[] } {
  const cut = cutRests(boxes, counts);
  const extra = (to: number) => counts.slice(0, to).reduce<number>((s, c) => s + Math.max(0, (c ?? 1) - 1), 0);
  const shifted = start + extra(start);
  const pins = boxes.filter((b) => typeof b.a === "number" && b.a > 0).length;
  if (pins) return { ...fitToAnchors(cut, shifted), measures };
  const first = parseInt(measures[0]?.n ?? "", 10);
  const plain = measures.length > 0 && measures.every((m, i) => m.n === String(first + i));
  if (!counted || !plain) return { boxes: normalizeRests(cut), start: shifted, measures };
  const grown = measures.flatMap((m, i) => {
    const n = counts[start + i] ?? 1;
    if (n < 2) return [m];
    // A repeat or an ending that closes on the rest closes on its last bar
    const { re, rs, hold, ...plainBar } = m;
    return Array.from({ length: n }, (_, k) => ({
      ...plainBar,
      ...(k === 0 && rs ? { rs } : {}),
      ...(k === n - 1 && re ? { re } : {}),
      ...(k === n - 1 && hold ? { hold } : {}),
    }));
  });
  return { boxes: normalizeRests(cut), start: shifted, measures: grown.map((m, i) => ({ ...m, n: String(first + i) })) };
}

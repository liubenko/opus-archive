/**
 * OMR benchmark: renders synthetic pages with known notes, runs the in-app detector
 * (`analyzeInkBuffer`) + pitch resolver (`resolvePagePitches`), and reports accuracy.
 *
 *   node scripts/omr-bench/bench.mjs            # full suite
 *   node scripts/omr-bench/bench.mjs --png      # also save page images + overlays to scratch
 */
import fs from "node:fs";
import { analyzeInkBuffer } from "../../src/lib/pdf-note-snap.ts";
import { resolvePagePitches } from "../../src/lib/pdf-pitch-recognition.ts";
import { engravePage, toInk, rotatePoint } from "./engrave.mjs";

const SAVE_PNG = process.argv.includes("--png");
const OUT = process.env.OMR_BENCH_OUT || "/tmp/omr-bench";

const CASES = [
  { name: "bass C maj, clean", clef: "bass", fifths: 0 },
  { name: "bass 2♭, clean", clef: "bass", fifths: -2 },
  { name: "bass 3♯, clean", clef: "bass", fifths: 3 },
  { name: "tenor 1♭, clean", clef: "tenor", fifths: -1 },
  { name: "treble 2♯, clean", clef: "treble", fifths: 2 },
  { name: "alto C, clean", clef: "alto", fifths: 0 },
  { name: "bass small staff (11px)", clef: "bass", fifths: 0, space: 11 },
  { name: "bass large staff (22px)", clef: "bass", fifths: 1, space: 22 },
  { name: "bass many accidentals", clef: "bass", fifths: 0, accidentalRate: 0.35 },
  { name: "bass scan: tilt 0.8°", clef: "bass", fifths: -1, degrade: { rotateDeg: 0.8 } },
  { name: "bass scan: tilt 1.8°", clef: "bass", fifths: 0, degrade: { rotateDeg: 1.8 } },
  { name: "bass scan: blur", clef: "bass", fifths: 2, degrade: { blur: 1.2 } },
  { name: "bass scan: speckle", clef: "bass", fifths: 0, degrade: { noise: 0.004 } },
  { name: "bass scan: tilt+blur+speckle", clef: "bass", fifths: -3, degrade: { rotateDeg: 0.6, blur: 0.9, noise: 0.002 } },
];

function evaluate(c, seed) {
  const { canvas, truth } = engravePage({ seed, clef: c.clef, fifths: c.fifths, space: c.space, accidentalRate: c.accidentalRate });
  const deg = c.degrade?.rotateDeg ?? 0;
  const { ink, W, H, src } = toInk(canvas, c.degrade ?? {});
  const t0 = performance.now();
  const map = analyzeInkBuffer(ink, W, H);
  const ms = performance.now() - t0;

  // staves
  const staffHits = truth.staves.filter((ts) => {
    const mid = rotatePoint((ts.x0 + ts.x1) / 2, (ts.top + ts.bottom) / 2, W, H, deg);
    return map.staves.some((d) => Math.abs(((d.topY + d.bottomY) / 2) * H - mid.y) < truth.space);
  }).length;

  // clef detection
  const clefOk = map.staves.filter((d) => d.detectedClef === c.clef && (d.clefConfidence ?? 0) >= 0.72).length;
  const keyOk = map.staves.filter((d) => d.detectedKeyFifths === c.fifths && (d.keyConfidence ?? 0) >= 0.8 || (c.fifths === 0 && d.detectedKeyFifths === 0)).length;

  // pitches (as the UI would: default clef = bass, key from work metadata = truth key)
  const { pitchesByNoteId } = resolvePagePitches(map, "bass", process.env.OMR_KEY_FROM_META ? c.fifths : 0, {});

  const used = new Set();
  let found = 0, slotOk = 0, pitchOk = 0, accTruth = 0, accFound = 0;
  const misses = [];
  for (const tn of truth.notes) {
    const p = rotatePoint(tn.x, tn.y, W, H, deg);
    let best = null, bd = Infinity;
    for (const dn of map.notes) {
      if (used.has(dn.id)) continue;
      const d = Math.hypot(dn.x * W - p.x, dn.y * H - p.y);
      if (d < bd) { bd = d; best = dn; }
    }
    if (tn.accidental) accTruth++;
    if (!best || bd > truth.space * 0.75) { misses.push(tn); continue; }
    used.add(best.id);
    found++;
    if (Math.round(best.staffSlot) === tn.slot) slotOk++;
    const pr = pitchesByNoteId[best.id];
    if (pr && pr.midi === tn.midi) pitchOk++;
    if (tn.accidental && best.detectedAccidental === tn.accidental) accFound++;
  }
  const falsePos = map.notes.length - used.size;
  // classify false positives by what they sit on
  const fpKinds = { accidental: 0, keysig: 0, stemOrFlag: 0, other: 0 };
  const sp = truth.space;
  for (const dn of map.notes) {
    if (used.has(dn.id)) continue;
    const x = dn.x * W, y = dn.y * H;
    const staffNotes = truth.notes.filter((t) => t.staffIndex === truth.notes.find((q) => Math.abs(rotatePoint(q.x, q.y, W, H, deg).y - y) < sp * 6)?.staffIndex);
    const firstX = Math.min(...staffNotes.map((t) => t.x), Infinity);
    if (staffNotes.some((t) => t.accidental && x < t.x - sp * 0.7 && x > t.x - sp * 3 && Math.abs(t.y - y) < sp * 1.8)) fpKinds.accidental++;
    else if (x < firstX - sp * 0.8) fpKinds.keysig++;
    else if (staffNotes.some((t) => Math.abs(t.x - x) < sp * 1.6 && Math.abs(t.y - y) < sp * 4.2)) fpKinds.stemOrFlag++;
    else fpKinds.other++;
  }
  if (SAVE_PNG) {
    fs.mkdirSync(OUT, { recursive: true });
    const g = src.getContext("2d");
    g.lineWidth = 2;
    for (const dn of map.notes) {
      g.strokeStyle = used.has(dn.id) ? "rgba(0,160,0,0.9)" : "rgba(230,0,0,0.9)";
      g.strokeRect(dn.x * W - 8, dn.y * H - 8, 16, 16);
    }
    g.fillStyle = "rgba(0,90,255,0.8)";
    for (const m of misses) { const p = rotatePoint(m.x, m.y, W, H, deg); g.beginPath(); g.arc(p.x, p.y, 6, 0, 7); g.fill(); }
    fs.writeFileSync(`${OUT}/${c.name.replace(/[^a-z0-9]+/gi, "_")}-${seed}.png`, src.toBuffer("image/png"));
  }
  return {
    staves: `${staffHits}/${truth.staves.length}`,
    clef: `${clefOk}/${truth.staves.length}`,
    key: `${keyOk}/${truth.staves.length}`,
    notes: truth.notes.length,
    recall: found / truth.notes.length,
    precision: map.notes.length ? used.size / map.notes.length : 0,
    falsePos,
    slotAcc: found ? slotOk / found : 0,
    pitchAcc: pitchOk / truth.notes.length,
    accRecall: accTruth ? accFound / accTruth : 1,
    ms,
    fpKinds,
  };
}

const pct = (v) => `${(v * 100).toFixed(1)}%`.padStart(6);
const rows = [];
console.log("case".padEnd(30), "staves clef  key  notes recall precis  FP  slot  pitch  acc    ms");
for (const c of CASES.filter((c) => !process.env.OMR_CASE || c.name.includes(process.env.OMR_CASE))) {
  const rs = [1, 2].map((seed) => evaluate(c, seed));
  const avg = (k) => rs.reduce((s, r) => s + r[k], 0) / rs.length;
  const row = { name: c.name, recall: avg("recall"), precision: avg("precision"), slotAcc: avg("slotAcc"), pitchAcc: avg("pitchAcc"), accRecall: avg("accRecall") };
  rows.push(row);
  if (process.env.OMR_FP) {
    const k = {};
    for (const r of rs) for (const [a, b] of Object.entries(r.fpKinds)) k[a] = (k[a] ?? 0) + b;
    console.log("   FP:", JSON.stringify(k));
  }
  console.log(
    c.name.padEnd(30), rs[0].staves.padStart(5), rs[0].clef.padStart(5), rs[0].key.padStart(5), String(rs[0].notes).padStart(5),
    pct(row.recall), pct(row.precision), String(Math.round(avg("falsePos"))).padStart(4),
    pct(row.slotAcc), pct(row.pitchAcc), pct(row.accRecall), String(Math.round(avg("ms"))).padStart(5)
  );
}
if (process.env.OMR_FP) {
  console.log("\nfalse positives by cause (seed 1+2 summed per case):");
}
const mean = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
console.log("\nMEAN".padEnd(31), "".padStart(17), pct(mean("recall")), pct(mean("precision")), "    ", pct(mean("slotAcc")), pct(mean("pitchAcc")), pct(mean("accRecall")));

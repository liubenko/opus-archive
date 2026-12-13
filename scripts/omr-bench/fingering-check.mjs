/**
 * Sanity check for the cello fingering solver on passages with well-known fingerings.
 *   node scripts/omr-bench/fingering-check.mjs
 */
import { solveCelloFingerings, CELLO_STYLE_PRESETS, DEFAULT_CELLO_WEIGHTS } from "../../src/lib/cello-fingering.ts";

const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (p) => {
  const m = p.match(/^([A-G])([#b]?)(\d)$/);
  return (Number(m[3]) + 1) * 12 + NAMES[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
};
const STR = ["C", "G", "D", "A"];
const PASSAGES = [
  {
    name: "Bach Suite 1 Prelude, bar 1",
    notes: "G2 D3 B3 A3 B3 D3 B3 D3",
    expect: "0 0 1 0 1 0 1 0",
  },
  {
    name: "Bach Suite 1 Prelude, bar 2",
    notes: "G2 E3 C4 B3 C4 E3 C4 E3",
    expect: "0 1 2 1 2 1 2 1",
  },
  {
    name: "Bach Suite 1 Prelude, bar 3",
    notes: "G2 F#3 C4 B3 C4 F#3 C4 F#3",
    expect: "0 3 2 1 2 3 2 3",
  },
  {
    name: "C major scale, first position",
    notes: "C2 D2 E2 F2 G2 A2 B2 C3 D3 E3 F3 G3 A3 B3 C4",
    expect: "0 1 3 4 0 1 3 4 0 1 2 4 0 1 2",
  },
  {
    name: "D major scale, 2 octaves from D3",
    notes: "D3 E3 F#3 G3 A3 B3 C#4 D4",
    expect: "0 1 3 4 0 1 3 4",
  },
];

for (const [label, w] of [["default", DEFAULT_CELLO_WEIGHTS], ...Object.entries(CELLO_STYLE_PRESETS).map(([k, v]) => [k, v.weights])]) {
  console.log(`\n== ${label}`);
  for (const p of PASSAGES.filter((p) => !p.lyricalOnly || label === "lyrical")) {
    const ns = p.notes.split(" ").map((n, i) => ({
      noteId: `n${i}`, measureIndex: 0, measureNumber: 1, noteIndex: i, midi: midi(n), pitchName: n,
      durationBeats: p.dur?.[i] ?? 0.25, slurredFromPrev: i % 4 !== 0, tiedFromPrev: false,
      svgX: i * 10, svgY: 0, noteTopY: 0, noteBottomY: 0, staffTop: 0, staffSpace: 1,
    }));
    const out = solveCelloFingerings(ns, {}, w);
    const got = out.map((s) => s.finger ?? s.chosen?.finger ?? "?");
    const strs = out.map((s) => STR[s.stringIndex ?? s.chosen?.stringIndex] ?? "?");
    const match = got.join(" ") === p.expect;
    console.log(`${match ? "✓" : "✗"} ${p.name.padEnd(34)} got ${got.join(" ")}  [${strs.join("")}]${match ? "" : `   expected ${p.expect}`}`);
  }
}

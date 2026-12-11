/**
 * Local in-browser OMR pitch resolution & Web Audio pitch preview for scanned PDF scores.
 *
 * Converts detected noteheads (`staffSlot`, `barlines`, `detectedAccidental`) + per-staff
 * clef & key signature into exact MIDI pitches, readable Unicode note names (e.g. "E♭3"),
 * and `ExtractedScoreNote[]` sequences ready for `solveCelloFingerings()`.
 */

import type { DetectedPdfNote, DetectedPdfStaff, PageNotationMap } from "./pdf-note-snap";
import type { ExtractedScoreNote, PinnedNoteConstraint } from "./cello-fingering";
import type { OverlayMark } from "./score-backbone";

export type PdfClefType = "bass" | "tenor" | "alto" | "treble";

export type PdfAccidentalKind = "sharp" | "flat" | "natural";

export interface StaffMusicContext {
  clef: PdfClefType;
  /** Circle-of-fifths key signature: -7 (C♭ maj / A♭ min) .. 0 (C maj / A min) .. +7 (C♯ maj / A♯ min) */
  keyFifths: number;
}

export interface ResolvedPdfPitch {
  noteId: string;
  midi: number;
  /** Pretty Unicode pitch label, e.g. "E♭3", "G2", "F♯4", "B♮3" */
  pitchName: string;
  /** ASCII-friendly pitch name matching cello-fingering conventions, e.g. "Eb3" */
  asciiPitchName: string;
  letter: "C" | "D" | "E" | "F" | "G" | "A" | "B";
  octave: number;
  /** -1 = flat, 0 = natural, +1 = sharp */
  alter: -1 | 0 | 1;
  /** True when pitch was altered by an in-measure accidental (visual or cautionary mark) */
  hasLocalAccidental: boolean;
  /** Whether the pitch is within standard playable cello range (C2=36 .. E6=88) */
  inCelloRange: boolean;
  measureIndex: number;
  noteIndexInMeasure: number;
  clef: PdfClefType;
  keyFifths: number;
}

export const CLEF_META: Record<
  PdfClefType,
  { symbol: string; label: string; short: string; bottomLineDiatonic: number }
> = {
  // Diatonic index = octave * 7 + step (C=0, D=1, E=2, F=3, G=4, A=5, B=6)
  // Bass clef: bottom line (slot 0) = G2 -> 2*7 + 4 = 18; line 4 (slot 6) = F3
  bass: { symbol: "𝄢", label: "Bass Clef", short: "Bass", bottomLineDiatonic: 18 },
  // Tenor clef: bottom line (slot 0) = D3 -> 3*7 + 1 = 22; line 4 (slot 6) = C4
  tenor: { symbol: "𝄡", label: "Tenor Clef", short: "Tenor", bottomLineDiatonic: 22 },
  // Alto clef: bottom line (slot 0) = F3 -> 3*7 + 3 = 24; line 3 (slot 4) = C4
  alto: { symbol: "𝄡", label: "Alto Clef", short: "Alto", bottomLineDiatonic: 24 },
  // Treble clef: bottom line (slot 0) = E4 -> 4*7 + 2 = 30; line 2 (slot 2) = G4
  treble: { symbol: "𝄞", label: "Treble Clef", short: "Treble", bottomLineDiatonic: 30 },
};

export const KEY_SIGNATURE_OPTIONS: readonly {
  fifths: number;
  badge: string;
  label: string;
}[] = [
  { fifths: -7, badge: "7♭", label: "C♭ maj / A♭ min (7♭)" },
  { fifths: -6, badge: "6♭", label: "G♭ maj / E♭ min (6♭)" },
  { fifths: -5, badge: "5♭", label: "D♭ maj / B♭ min (5♭)" },
  { fifths: -4, badge: "4♭", label: "A♭ maj / F min (4♭)" },
  { fifths: -3, badge: "3♭", label: "E♭ maj / C min (3♭)" },
  { fifths: -2, badge: "2♭", label: "B♭ maj / G min (2♭)" },
  { fifths: -1, badge: "1♭", label: "F maj / D min (1♭)" },
  { fifths: 0, badge: "0♮", label: "C maj / A min (0)" },
  { fifths: 1, badge: "1♯", label: "G maj / E min (1♯)" },
  { fifths: 2, badge: "2♯", label: "D maj / B min (2♯)" },
  { fifths: 3, badge: "3♯", label: "A maj / F♯ min (3♯)" },
  { fifths: 4, badge: "4♯", label: "E maj / C♯ min (4♯)" },
  { fifths: 5, badge: "5♯", label: "B maj / G♯ min (5♯)" },
  { fifths: 6, badge: "6♯", label: "F♯ maj / D♯ min (6♯)" },
  { fifths: 7, badge: "7♯", label: "C♯ maj / A♯ min (7♯)" },
];

const DIATONIC_LETTERS: readonly ("C" | "D" | "E" | "F" | "G" | "A" | "B")[] = [
  "C",
  "D",
  "E",
  "F",
  "G",
  "A",
  "B",
];
const DIATONIC_SEMITONES = [0, 2, 4, 5, 7, 9, 11]; // C, D, E, F, G, A, B

// Order of sharps: F, C, G, D, A, E, B
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];
// Order of flats: B, E, A, D, G, C, F
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];

export function formatKeyBadge(fifths: number): string {
  if (fifths === 0) return "0♮";
  return fifths > 0 ? `${fifths}♯` : `${Math.abs(fifths)}♭`;
}

/**
 * Parses a human-readable work key signature string (e.g. "C minor", "A-flat major",
 * "F# minor", "E♭ major") into a circle-of-fifths integer (-7..+7).
 */
export function parseWorkKeySignature(keySignature?: string | null): number {
  if (!keySignature) return 0;
  const cleaned = keySignature
    .trim()
    .replace(/♭/g, "b")
    .replace(/♯/g, "#")
    .replace(/-flat\b/gi, "b")
    .replace(/\s+flat\b/gi, "b")
    .replace(/-sharp\b/gi, "#")
    .replace(/\s+sharp\b/gi, "#");

  const m = cleaned.match(/\b([A-Ga-g])([b#])?\s*(major|maj|minor|min|m\b)?/i);
  if (!m) return 0;

  const root = `${m[1].toUpperCase()}${m[2] ? m[2].toLowerCase() : ""}`;
  const modeRaw = (m[3] || "major").toLowerCase();
  const isMinor = modeRaw === "minor" || modeRaw === "min" || modeRaw === "m";

  const MAJOR_FIFTHS: Record<string, number> = {
    Cb: -7,
    Gb: -6,
    Db: -5,
    Ab: -4,
    Eb: -3,
    Bb: -2,
    F: -1,
    C: 0,
    G: 1,
    D: 2,
    A: 3,
    E: 4,
    B: 5,
    "F#": 6,
    "C#": 7,
  };

  const MINOR_FIFTHS: Record<string, number> = {
    Ab: -7,
    Eb: -6,
    Bb: -5,
    F: -4,
    C: -3,
    G: -2,
    D: -1,
    A: 0,
    E: 1,
    B: 2,
    "F#": 3,
    "C#": 4,
    "G#": 5,
    "D#": 6,
    "A#": 7,
  };

  const table = isMinor ? MINOR_FIFTHS : MAJOR_FIFTHS;
  return table[root] ?? 0;
}

/**
 * Infers the most likely default clef from a matched score file or local PDF filename.
 */
export function inferDefaultClef(
  instrumentHint?: string | null,
  fileName?: string | null
): PdfClefType {
  const hay = `${instrumentHint || ""} ${fileName || ""}`.toLowerCase();
  if (/\b(cello|violoncello|vcl|bass|contrabass|double.?bass|basso|bassoon|fagott|trombone|tuba)\b/.test(hay)) {
    return "bass";
  }
  if (/\b(viola|vla|bratsche)\b/.test(hay)) {
    return "alto";
  }
  if (/\b(violin|violino|flute|oboe|clarinet|trumpet|horn|soprano)\b/.test(hay)) {
    return "treble";
  }
  return "bass";
}

function getKeyAlterForStep(stepIdx: number, keyFifths: number): -1 | 0 | 1 {
  if (keyFifths > 0) {
    for (let i = 0; i < Math.min(7, keyFifths); i++) {
      if (SHARP_ORDER[i] === stepIdx) return 1;
    }
  } else if (keyFifths < 0) {
    for (let i = 0; i < Math.min(7, -keyFifths); i++) {
      if (FLAT_ORDER[i] === stepIdx) return -1;
    }
  }
  return 0;
}

function accidentalKindToAlter(kind: PdfAccidentalKind): -1 | 0 | 1 {
  if (kind === "sharp") return 1;
  if (kind === "flat") return -1;
  return 0;
}

/**
 * Computes exact pitch for every detected notehead on a page, respecting:
 *   - Per-staff clef (auto-detected high-confidence clef or user override)
 *   - Per-staff key signature (auto-seeded from work metadata or user override)
 *   - Barline boundaries (in-measure accidentals carry within the bar and reset at barlines)
 *   - Both visually detected in-score accidentals AND user-placed cautionary accidental marks!
 */
export function resolvePagePitches(
  notation: PageNotationMap | null,
  defaultClef: PdfClefType,
  defaultKeyFifths: number,
  staffOverrides: Record<number, Partial<StaffMusicContext>>,
  visibleMarks: OverlayMark[] = [],
  noteAccidentalOverrides: Record<string, PdfAccidentalKind | "none"> = {}
): {
  staffContexts: Record<number, StaffMusicContext>;
  pitchesByNoteId: Record<string, ResolvedPdfPitch>;
} {
  if (!notation || notation.staves.length === 0) {
    return { staffContexts: {}, pitchesByNoteId: {} };
  }

  // 1. Resolve per-staff clef & key signature (propagating user overrides down if desired is handled by UI state)
  const staffContexts: Record<number, StaffMusicContext> = {};
  for (const st of notation.staves) {
    const ov = staffOverrides[st.index];
    const autoClef =
      st.detectedClef && (st.clefConfidence ?? 0) >= 0.72
        ? st.detectedClef
        : defaultClef;
    staffContexts[st.index] = {
      clef: ov?.clef ?? autoClef,
      keyFifths: ov?.keyFifths ?? defaultKeyFifths,
    };
  }

  // Collect user-placed accidental marks so stamping a ♯/♭/♮ immediately updates pitch recognition!
  const userAccidentals = visibleMarks.filter(
    (m) => m.type === "accidental" && typeof m.text === "string"
  );

  // 2. Group notes by staff and sort left-to-right to propagate in-measure accidentals cleanly
  const notesByStaff = new Map<number, DetectedPdfNote[]>();
  for (const n of notation.notes) {
    const list = notesByStaff.get(n.staffIndex) ?? [];
    list.push(n);
    notesByStaff.set(n.staffIndex, list);
  }

  const pitchesByNoteId: Record<string, ResolvedPdfPitch> = {};
  let globalMeasureOffset = 0;

  for (const st of notation.staves) {
    const ctx = staffContexts[st.index] ?? {
      clef: defaultClef,
      keyFifths: defaultKeyFifths,
    };
    const staffNotes = (notesByStaff.get(st.index) ?? [])
      .slice()
      .sort((a, b) => a.x - b.x || a.y - b.y);
    const barlines = (st.barlines ?? []).slice().sort((a, b) => a - b);

    const getLocalBarIndex = (x: number): number => {
      let idx = 0;
      for (const bx of barlines) {
        if (x > bx) idx++;
        else break;
      }
      return idx;
    };

    let prevBar = -1;
    let noteIdxInBar = 0;
    // Active accidental overrides within the current measure, keyed by diatonicIndex (octave + step)
    let activeBarAlters = new Map<number, -1 | 0 | 1>();

    for (const note of staffNotes) {
      const localBar = getLocalBarIndex(note.x);
      if (localBar !== prevBar) {
        activeBarAlters = new Map();
        noteIdxInBar = 0;
        prevBar = localBar;
      }

      const bottomDiatonic = CLEF_META[ctx.clef].bottomLineDiatonic;
      const diatonicIndex = bottomDiatonic + note.staffSlot;
      const octave = Math.floor(diatonicIndex / 7);
      const stepIdx = ((diatonicIndex % 7) + 7) % 7;
      const letter = DIATONIC_LETTERS[stepIdx];

      // Determine accidental priority:
      // 1) Explicit per-note manual override
      // 2) User-placed accidental stamp immediately left of this notehead
      // 3) Visually detected in-score accidental (high confidence)
      // 4) Carried accidental from earlier in the same measure
      // 5) Staff key signature
      let alter: -1 | 0 | 1 = getKeyAlterForStep(stepIdx, ctx.keyFifths);
      let hasLocalAccidental = false;

      const manualOv = noteAccidentalOverrides[note.id];
      if (manualOv && manualOv !== "none") {
        alter = accidentalKindToAlter(manualOv);
        activeBarAlters.set(diatonicIndex, alter);
        hasLocalAccidental = true;
      } else {
        // Check user accidental stamp immediately to the left of notehead
        const nearbyStamp = userAccidentals.find(
          (m) =>
            m.x < note.x &&
            note.x - m.x <= Math.max(0.03, st.staffSpace * 3.2) &&
            Math.abs(m.y - note.y) <= Math.max(0.012, st.staffSpace * 1.1)
        );
        if (nearbyStamp?.text) {
          const sym = nearbyStamp.text;
          if (sym.includes("♯") || sym.includes("#")) alter = 1;
          else if (sym.includes("♭") || sym.includes("b")) alter = -1;
          else if (sym.includes("♮")) alter = 0;
          activeBarAlters.set(diatonicIndex, alter);
          hasLocalAccidental = true;
        } else if (
          manualOv !== "none" &&
          note.detectedAccidental &&
          (note.accidentalConfidence ?? 0) >= 0.65
        ) {
          alter = accidentalKindToAlter(note.detectedAccidental);
          activeBarAlters.set(diatonicIndex, alter);
          hasLocalAccidental = true;
        } else if (activeBarAlters.has(diatonicIndex)) {
          alter = activeBarAlters.get(diatonicIndex)!;
          hasLocalAccidental = true;
        }
      }

      const midi = (octave + 1) * 12 + DIATONIC_SEMITONES[stepIdx] + alter;
      const symUni = alter === 1 ? "♯" : alter === -1 ? "♭" : "";
      const symAscii = alter === 1 ? "#" : alter === -1 ? "b" : "";
      const keyAlter = getKeyAlterForStep(stepIdx, ctx.keyFifths);
      const showNatural = hasLocalAccidental && alter === 0 && keyAlter !== 0;

      const pitchName = `${letter}${showNatural ? "♮" : symUni}${octave}`;
      const asciiPitchName = `${letter}${symAscii}${octave}`;

      pitchesByNoteId[note.id] = {
        noteId: note.id,
        midi,
        pitchName,
        asciiPitchName,
        letter,
        octave,
        alter,
        hasLocalAccidental,
        inCelloRange: midi >= 36 && midi <= 87,
        measureIndex: globalMeasureOffset + localBar,
        noteIndexInMeasure: noteIdxInBar,
        clef: ctx.clef,
        keyFifths: ctx.keyFifths,
      };
      noteIdxInBar++;
    }

    globalMeasureOffset += barlines.length + 1;
  }

  return { staffContexts, pitchesByNoteId };
}

/**
 * Converts a chosen ordered list of PDF notes (single staff, selected passage, or whole page)
 * into `ExtractedScoreNote[]` + `pinnedByNoteId` for `solveCelloFingerings()`.
 */
export function buildCelloSolverInputFromPdfNotes(
  notes: DetectedPdfNote[],
  pitchesByNoteId: Record<string, ResolvedPdfPitch>,
  visibleMarks: OverlayMark[],
  svgW: number,
  svgH: number
): {
  extractedNotes: ExtractedScoreNote[];
  pinnedByNoteId: Record<string, PinnedNoteConstraint>;
  noteById: Record<string, DetectedPdfNote>;
} {
  // Sort reading order: staff top-to-bottom, then left-to-right within staff
  const sorted = notes
    .filter((n) => n.kind !== "cue")
    .filter((n) => {
      const p = pitchesByNoteId[n.id];
      return Boolean(p && p.inCelloRange);
    })
    .sort((a, b) => a.staffIndex - b.staffIndex || a.x - b.x || a.y - b.y);

  // Collect visible slurs & user fingerings on the page
  const slurs = visibleMarks.filter(
    (m) => m.type === "slur" && typeof m.x2 === "number" && typeof m.y2 === "number"
  );
  const fingeringMarks = visibleMarks.filter(
    (m) => m.type === "fingering" || m.type === "thumb"
  );

  const extractedNotes: ExtractedScoreNote[] = [];
  const pinnedByNoteId: Record<string, PinnedNoteConstraint> = {};
  const noteById: Record<string, DetectedPdfNote> = {};

  for (let i = 0; i < sorted.length; i++) {
    const n = sorted[i];
    const prev = i > 0 ? sorted[i - 1] : null;
    const pitch = pitchesByNoteId[n.id];
    if (!pitch) continue;

    noteById[n.id] = n;

    // Detect if a visible slur covers both `prev` and `n` on the same staff
    const slurredFromPrev = Boolean(
      prev &&
        prev.staffIndex === n.staffIndex &&
        slurs.some((sl) => {
          const sx1 = Math.min(sl.x, sl.x2!);
          const sx2 = Math.max(sl.x, sl.x2!);
          const syMid = (sl.y + sl.y2!) / 2;
          return (
            prev.x >= sx1 - 0.015 &&
            n.x <= sx2 + 0.015 &&
            Math.abs(syMid - n.staffTopY) < Math.max(0.06, n.staffSpace * 6)
          );
        })
    );

    extractedNotes.push({
      noteId: n.id,
      measureIndex: pitch.measureIndex,
      measureNumber: pitch.measureIndex + 1,
      noteIndex: pitch.noteIndexInMeasure,
      midi: pitch.midi,
      pitchName: pitch.asciiPitchName,
      durationBeats: n.kind === "hollow" ? 2.0 : 0.75,
      slurredFromPrev,
      tiedFromPrev: false,
      svgX: n.x * svgW,
      svgY: n.y * svgH,
      noteTopY: (n.y - n.h / 2) * svgH,
      noteBottomY: (n.y + n.h / 2) * svgH,
      staffTop: n.staffTopY * svgH,
      staffSpace: n.staffSpace * svgH,
    });

    // Check if the musician already placed a fingering/thumb mark for this notehead
    const existingFinger = fingeringMarks.find(
      (m) =>
        Math.abs(m.x - n.x) < 0.013 &&
        Math.abs(m.y - n.staffTopY) < Math.max(0.065, n.staffSpace * 6.2)
    );
    if (existingFinger) {
      const raw = (
        existingFinger.text || (existingFinger.type === "thumb" ? "ϙ" : "")
      ).trim();
      const match = raw.match(/^([0-4]|ϙ)/);
      if (match) {
        pinnedByNoteId[n.id] = {
          finger: match[1] as PinnedNoteConstraint["finger"],
        };
      }
    }
  }

  return { extractedNotes, pinnedByNoteId, noteById };
}

// ---------------------------------------------------------------------------
// Subtle Web Audio API Cello-Timbre Pitch Preview (silent unless enabled)
// ---------------------------------------------------------------------------

let sharedAudioCtx: AudioContext | null = null;
let lastPlayedKey = "";
let lastPlayedAt = 0;

export function playSubtlePitchPreview(midi: number, force = false): void {
  if (typeof window === "undefined") return;
  if (midi < 24 || midi > 108) return;

  const nowMs = Date.now();
  const key = String(midi);
  if (!force && key === lastPlayedKey && nowMs - lastPlayedAt < 260) {
    return;
  }
  lastPlayedKey = key;
  lastPlayedAt = nowMs;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }

    const ctx = sharedAudioCtx;
    const t0 = ctx.currentTime;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);

    // Warm cello-like blend: fundamental triangle + soft low-passed sawtooth overtone
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = "triangle";
    osc2.type = "sawtooth";
    osc1.frequency.setValueAtTime(freq, t0);
    osc2.frequency.setValueAtTime(freq, t0);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.min(2200, freq * 3.4), t0);
    filter.Q.setValueAtTime(1.2, t0);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    const master = ctx.createGain();

    g1.gain.setValueAtTime(0.75, t0);
    g2.gain.setValueAtTime(0.22, t0);

    master.gain.setValueAtTime(0.0001, t0);
    master.gain.linearRampToValueAtTime(0.11, t0 + 0.022);
    master.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.42);

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(filter);
    g2.connect(filter);
    filter.connect(master);
    master.connect(ctx.destination);

    osc1.start(t0);
    osc2.start(t0);
    osc1.stop(t0 + 0.45);
    osc2.stop(t0 + 0.45);
  } catch {
    // Audio playback blocked or unavailable; stay silent gracefully
  }
}

import type { ScoreAnnotation } from "./excerpts";

/**
 * Cello fingerboard physics model (tuned in fifths: C2, G2, D3, A3).
 * Uses Viterbi Dynamic Programming to find globally optimal fingerings & strings
 * respecting hand-frame geometry, extensions, thumb position, slurs, and user taste.
 */

export type CelloStringIndex = 0 | 1 | 2 | 3; // 0=C, 1=G, 2=D, 3=A

export const CELLO_STRINGS: readonly {
  index: CelloStringIndex;
  name: "C" | "G" | "D" | "A";
  roman: "IV" | "III" | "II" | "I";
  openMidi: number; // C2=36, G2=43, D3=50, A3=57
  maxPlayableSemitone: number;
}[] = [
  { index: 0, name: "C", roman: "IV", openMidi: 36, maxPlayableSemitone: 15 },
  { index: 1, name: "G", roman: "III", openMidi: 43, maxPlayableSemitone: 18 },
  { index: 2, name: "D", roman: "II", openMidi: 50, maxPlayableSemitone: 22 },
  { index: 3, name: "A", roman: "I", openMidi: 57, maxPlayableSemitone: 30 },
];

export type CelloFingerSymbol = "0" | "1" | "2" | "3" | "4" | "ϙ";

export interface ExtractedScoreNote {
  noteId: string; // e.g. "m0-n0"
  measureIndex: number;
  measureNumber: number;
  noteIndex: number; // 0-based sounded note index inside measure
  midi: number; // 36 = C2, 60 = C4
  pitchName: string; // e.g. "Eb3", "C4"
  durationBeats: number; // in quarter notes (e.g. 0.5 = 8th, 0.125 = 32nd)
  slurredFromPrev: boolean;
  tiedFromPrev: boolean;
  svgX: number; // exact notehead center X in SVG viewBox units
  svgY: number; // exact notehead center Y in SVG viewBox units
  noteTopY: number; // top of notehead/stem bounding box
  noteBottomY: number;
  staffTop: number;
  staffSpace: number;
}

export interface CelloFingeringWeights {
  /** 0..1: 0 = happily uses open strings; 1 = strongly avoids open strings (dolce/vibrato) */
  avoidOpenStrings: number;
  /** 0..1: 0 = dislikes 1-x2-4 stretches (prefers shifting); 1 = very comfortable with extensions */
  extensionComfort: number;
  /** 0..1: 0 = crosses to higher string early; 1 = stays high on warmer lower strings (sul D/G) */
  warmStringBias: number;
  /** Semitone above open string where thumb position (ϙ) becomes comfortable (9..15, default 12 = octave) */
  thumbThreshold: number;
  /** 0..1: 0 = uses 4th finger freely high up; 1 = strongly prefers 1-2-3 above 4th position */
  fourthFingerHighPenalty: number;
}

export type CelloStylePresetId =
  | "orchestral"
  | "lyrical"
  | "compact"
  | "learned";

export const DEFAULT_CELLO_WEIGHTS: CelloFingeringWeights = {
  avoidOpenStrings: 0.65,
  extensionComfort: 0.55,
  warmStringBias: 0.45,
  thumbThreshold: 12,
  fourthFingerHighPenalty: 0.55,
};

export const CELLO_STYLE_PRESETS: Record<
  Exclude<CelloStylePresetId, "learned">,
  { name: string; description: string; weights: CelloFingeringWeights }
> = {
  orchestral: {
    name: "Orchestral Safe",
    description: "Reliable intonation, shifts aligned to bow changes & lower positions",
    weights: {
      avoidOpenStrings: 0.6,
      extensionComfort: 0.55,
      warmStringBias: 0.4,
      thumbThreshold: 12,
      fourthFingerHighPenalty: 0.55,
    },
  },
  lyrical: {
    name: "Lyrical / Dolce",
    description: "Avoids open strings and keeps phrases on warm D/G strings for unified timbre",
    weights: {
      avoidOpenStrings: 0.92,
      extensionComfort: 0.65,
      warmStringBias: 0.82,
      thumbThreshold: 11,
      fourthFingerHighPenalty: 0.6,
    },
  },
  compact: {
    name: "Compact Hand",
    description: "Minimizes 1–x2–4 stretches in favor of clean closed-position shifts",
    weights: {
      avoidOpenStrings: 0.45,
      extensionComfort: 0.15,
      warmStringBias: 0.35,
      thumbThreshold: 11,
      fourthFingerHighPenalty: 0.7,
    },
  },
};

export interface PinnedNoteConstraint {
  finger?: CelloFingerSymbol;
  stringIndex?: CelloStringIndex;
}

export interface CelloFingeringCandidate {
  stringIndex: CelloStringIndex;
  stringName: "C" | "G" | "D" | "A";
  /** 0 = open string; 1..11 = neck semitone of 1st finger; >=12 = thumb semitone anchor */
  positionSemi: number;
  positionLabel: string;
  finger: CelloFingerSymbol;
  isExtension: boolean;
  isThumbRegion: boolean;
  baseCost: number;
}

export interface CelloFingeringSuggestion {
  noteId: string;
  measureIndex: number;
  noteIndex: number;
  midi: number;
  finger: CelloFingerSymbol;
  stringIndex: CelloStringIndex;
  stringName: "C" | "G" | "D" | "A";
  positionSemi: number;
  positionLabel: string;
  isExtension: boolean;
  isPinned: boolean;
  /** True when the solver recommends showing the string letter (e.g. on string change / shift) */
  showStringHint: boolean;
  /** Short pedagogical rationale shown on hover */
  rationale: string;
}

const NOTE_NAMES_FLAT = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "Gb",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];

export function midiToPitchName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const pc = ((midi % 12) + 12) % 12;
  return `${NOTE_NAMES_FLAT[pc]}${octave}`;
}

export function positionSemiToLabel(
  posSemi: number,
  isThumb: boolean
): string {
  if (posSemi === 0) return "Open";
  if (isThumb) return `Thumb (${posSemi}st)`;
  if (posSemi === 1) return "½ pos";
  if (posSemi === 2) return "1st pos";
  if (posSemi === 3) return "Lower 2nd";
  if (posSemi === 4) return "Upper 2nd";
  if (posSemi === 5) return "3rd pos";
  if (posSemi === 6) return "Upper 3rd";
  if (posSemi === 7) return "4th pos";
  if (posSemi === 8 || posSemi === 9) return "5th pos";
  if (posSemi === 10) return "6th pos";
  return "7th pos";
}

/**
 * Generates all physically valid (string, position, finger) states for a single cello MIDI pitch.
 */
function generateCelloStates(
  midi: number,
  weights: CelloFingeringWeights,
  constraint?: PinnedNoteConstraint,
  durationBeats = 1
): CelloFingeringCandidate[] {
  // Open strings only hurt where vibrato matters: long, sustained notes. In fast passagework
  // (and Baroque bariolage) cellists use them constantly.
  const openDurFactor =
    durationBeats <= 0.26 ? 0.35 : durationBeats <= 0.51 ? 0.7 : durationBeats <= 1.01 ? 1.4 : 2.1;
  const states: CelloFingeringCandidate[] = [];

  for (const str of CELLO_STRINGS) {
    if (
      constraint?.stringIndex !== undefined &&
      constraint.stringIndex !== str.index
    ) {
      continue;
    }

    const semi = midi - str.openMidi;
    if (semi < 0 || semi > str.maxPlayableSemitone) continue;

    // 1. Open string (0)
    if (semi === 0) {
      if (!constraint?.finger || constraint.finger === "0") {
        states.push({
          stringIndex: str.index,
          stringName: str.name,
          positionSemi: 0,
          positionLabel: "Open",
          finger: "0",
          isExtension: false,
          isThumbRegion: false,
          baseCost: 0.1 + weights.avoidOpenStrings * openDurFactor,
        });
      }
      continue;
    }

    // Helper: warm string bias vs height penalty
    // Higher strings (A=3) are easier in upper register; warmStringBias lowers cost of playing up on D/G
    const heightCost =
      semi <= 7
        ? semi * 0.04
        : 0.28 + (semi - 7) * (0.24 - weights.warmStringBias * 0.08);
    const stringColorCost =
      (3 - str.index) * (0.22 - weights.warmStringBias * 0.34);

    // 2. Closed Neck Positions (minor 3rd frame: 1=p, 2=p+1, 3=p+2, 4=p+3)
    const neckFingers: [CelloFingerSymbol, number][] = [
      ["1", 0],
      ["2", 1],
      ["3", 2],
      ["4", 3],
    ];
    for (const [finger, offset] of neckFingers) {
      const posSemi = semi - offset;
      if (posSemi < 1 || posSemi > 11) continue;
      if (constraint?.finger && constraint.finger !== finger) continue;

      // Leaving 1st position has to buy something (a saved crossing or shift): charge for height
      const positionCost = posSemi <= 2 ? 0 : posSemi <= 4 ? (posSemi - 2) * 0.12 : 0.24 + (posSemi - 4) * 0.12;
      let cost = heightCost + stringColorCost + positionCost;
      // 1st position (2) and the neck block / 4th position (7) are natural anchors on cello
      if (posSemi === 2) cost -= 0.18;
      if (posSemi === 7) cost -= 0.1;
      // Above 4th pos (posSemi > 7), 4th finger is less favored unless user likes it
      if (posSemi >= 8 && finger === "4") {
        cost += 0.45 + weights.fourthFingerHighPenalty * 1.4;
      }
      // Subtle preference against finger 3 in 1st pos when 2/4 are equally available
      if (posSemi <= 4 && finger === "3") cost += 0.05;

      states.push({
        stringIndex: str.index,
        stringName: str.name,
        positionSemi: posSemi,
        positionLabel: positionSemiToLabel(posSemi, false),
        finger,
        isExtension: false,
        isThumbRegion: false,
        baseCost: cost,
      });
    }

    // 3. Extended Neck Positions (major 3rd frame: 1=p, x2=p+2, x3=p+3, x4=p+4)
    if (semi <= 11) {
      const extFingers: [CelloFingerSymbol, number][] = [
        ["2", 2],
        ["3", 3],
        ["4", 4],
      ];
      const extPenalty = 0.28 + (1 - weights.extensionComfort) * 1.45;
      for (const [finger, offset] of extFingers) {
        const posSemi = semi - offset;
        if (posSemi < 1 || posSemi > 7) continue;
        if (constraint?.finger && constraint.finger !== finger) continue;

        states.push({
          stringIndex: str.index,
          stringName: str.name,
          positionSemi: posSemi,
          positionLabel: `${positionSemiToLabel(posSemi, false)} (ext.)`,
          finger,
          isExtension: true,
          isThumbRegion: false,
          baseCost: heightCost + stringColorCost + extPenalty,
        });
      }
    }

    // 4. Thumb Position (ϙ at t, 1 at t+2, 2 at t+4, 3 at t+5 — natural around octave harmonic t=12+)
    if (semi >= Math.max(8, weights.thumbThreshold - 2)) {
      const thumbOffsets: [CelloFingerSymbol, number][] = [
        ["ϙ", 0],
        ["1", 2],
        ["2", 3],
        ["2", 4],
        ["3", 5],
      ];
      for (const [finger, offset] of thumbOffsets) {
        const thumbAnchor = semi - offset;
        if (thumbAnchor < Math.max(8, weights.thumbThreshold - 2)) continue;
        if (thumbAnchor > 24) continue;
        if (constraint?.finger && constraint.finger !== finger) continue;

        const belowThresholdPenalty =
          thumbAnchor < weights.thumbThreshold
            ? (weights.thumbThreshold - thumbAnchor) * 1.2
            : 0;
        // Octave harmonic (12) is a classic, rock-solid thumb anchor on cello
        const harmonicBonus = thumbAnchor === 12 ? -0.35 : 0;

        states.push({
          stringIndex: str.index,
          stringName: str.name,
          positionSemi: thumbAnchor,
          positionLabel: positionSemiToLabel(thumbAnchor, true),
          finger,
          isExtension: false,
          isThumbRegion: true,
          baseCost:
            heightCost +
            stringColorCost +
            0.35 +
            belowThresholdPenalty +
            harmonicBonus,
        });
      }
    }
  }

  // Fallback if a user pinned an unusual finger/string combo so DP never dead-ends
  if (states.length === 0 && constraint) {
    return generateCelloStates(midi, weights, undefined);
  }
  return states;
}

/**
 * Ergonomic & musical transition cost from state `prev` on note i-1 to state `curr` on note i.
 */
function transitionCost(
  prev: CelloFingeringCandidate,
  curr: CelloFingeringCandidate,
  prevNote: ExtractedScoreNote,
  currNote: ExtractedScoreNote,
  weights: CelloFingeringWeights
): number {
  // Tied note MUST keep exact same string & finger
  if (currNote.tiedFromPrev) {
    if (
      prev.stringIndex === curr.stringIndex &&
      prev.finger === curr.finger &&
      prev.positionSemi === curr.positionSemi
    ) {
      return 0;
    }
    return 12;
  }

  let cost = 0;
  const sameString = prev.stringIndex === curr.stringIndex;
  const stringJump = Math.abs(curr.stringIndex - prev.stringIndex);

  // 1. String crossing cost (adjacent 5th crossing is cheap; skipping strings is expensive)
  if (!sameString) {
    cost += stringJump === 1 ? 0.3 + weights.warmStringBias * 0.35 : stringJump * 1.9;
  }

  // 2. Position shift cost (open string lets the left hand shift silently!)
  const prevIsOpen = prev.positionSemi === 0;
  const currIsOpen = curr.positionSemi === 0;
  const posDelta =
    prevIsOpen || currIsOpen ? 0 : Math.abs(curr.positionSemi - prev.positionSemi);

  if (posDelta > 0) {
    let shiftCost = 0.85 + posDelta * 0.32;

    // Shifting inside a legato slur is much harder/riskier than on a bow change
    if (currNote.slurredFromPrev) {
      shiftCost += 0.95;
    }
    // Shifting on a fast 16th/32nd note is penalized for agility
    if (currNote.durationBeats <= 0.26 || prevNote.durationBeats <= 0.26) {
      shiftCost += 0.75;
    }
    // Shifting on a repeated pitch is actually a great classical trick (or slight adjustment)
    if (currNote.midi === prevNote.midi && sameString) {
      shiftCost *= 0.55;
    }
    // Simultaneous string crossing + shift is trickier than pure 5th crossing in same position
    if (!sameString) {
      shiftCost += 0.65;
    }

    cost += shiftCost;
  } else if (!sameString && !prevIsOpen && !currIsOpen) {
    // Fifth string-crossing in the SAME position!
    // Reward using the natural fifth tuning across adjacent strings, slight penalty if crossing with same finger (barring)
    if (prev.finger === curr.finger && currNote.slurredFromPrev) {
      cost += 0.35; // rolling a finger across a fifth inside a slur takes care
    }
  }

  // 3. Same-position finger ordering ergonomics on the same string
  if (sameString && posDelta === 0 && !prevIsOpen && !currIsOpen) {
    const pitchDiff = currNote.midi - prevNote.midi;
    const fRank = (f: CelloFingerSymbol) =>
      f === "ϙ" ? 0 : f === "0" ? -1 : Number(f);
    const fingerDiff = fRank(curr.finger) - fRank(prev.finger);

    // Repeating exact same finger on a different pitch in same position (chromatic slide) has small cost
    if (pitchDiff !== 0 && fingerDiff === 0) {
      cost += 0.75;
    }
    // Physically impossible finger inversion within same position (higher pitch with lower finger)
    if (pitchDiff > 0 && fingerDiff < 0) {
      cost += 6.0;
    }
    if (pitchDiff < 0 && fingerDiff > 0) {
      cost += 6.0;
    }
  }

  // 4. Entering/leaving thumb position transition
  if (prev.isThumbRegion !== curr.isThumbRegion && !prevIsOpen && !currIsOpen) {
    cost += 0.7;
  }

  return cost;
}

/**
 * Extracts user-pinned constraints from existing score annotations bound to notes.
 */
export function extractPinnedConstraints(
  annotations: ScoreAnnotation[],
  notes: ExtractedScoreNote[]
): Record<string, PinnedNoteConstraint> {
  const byKey = new Map<string, ExtractedScoreNote>();
  for (const n of notes) {
    byKey.set(`${n.measureIndex}:${n.noteIndex}`, n);
  }

  const pinned: Record<string, PinnedNoteConstraint> = {};
  for (const ann of annotations) {
    if (ann.type !== "fingering" && ann.type !== "string") continue;
    if (
      ann.anchor?.measureIndex === undefined ||
      ann.anchor?.noteIndex === undefined
    ) {
      continue;
    }
    const note = byKey.get(`${ann.anchor.measureIndex}:${ann.anchor.noteIndex}`);
    if (!note) continue;

    const raw = ann.text.trim();
    const cur = pinned[note.noteId] ?? {};

    // Parse finger symbol: "0", "1", "2", "3", "4", "ϙ", or "2 (A)"
    const fingerMatch = raw.match(/^([0-4]|ϙ)/);
    if (fingerMatch) {
      cur.finger = fingerMatch[1] as CelloFingerSymbol;
    }

    // Parse optional string letter or Roman numeral: "(A)", "sul D", "I".."IV"
    const strMatch = raw.match(/\b(A|D|G|C)\b|\((A|D|G|C)\)/i);
    if (strMatch) {
      const letter = (strMatch[1] || strMatch[2]).toUpperCase();
      const found = CELLO_STRINGS.find((s) => s.name === letter);
      if (found) cur.stringIndex = found.index;
    } else if (/^IV$/i.test(raw)) cur.stringIndex = 0;
    else if (/^III$/i.test(raw)) cur.stringIndex = 1;
    else if (/^II$/i.test(raw)) cur.stringIndex = 2;
    else if (/^I$/i.test(raw)) cur.stringIndex = 3;

    if (cur.finger || cur.stringIndex !== undefined) {
      pinned[note.noteId] = cur;
    }
  }

  return pinned;
}

/**
 * Solves globally optimal Cello fingerings across the excerpt using Viterbi DP.
 * Respects any user-pinned fingerings as hard constraints and re-solves smoothly around them!
 */
export function solveCelloFingerings(
  notes: ExtractedScoreNote[],
  pinnedByNoteId: Record<string, PinnedNoteConstraint>,
  weights: CelloFingeringWeights = DEFAULT_CELLO_WEIGHTS
): CelloFingeringSuggestion[] {
  if (notes.length === 0) return [];

  const layers: CelloFingeringCandidate[][] = notes.map((n) =>
    generateCelloStates(n.midi, weights, pinnedByNoteId[n.noteId], n.durationBeats)
  );

  const dpCost: number[][] = [];
  const backPtr: number[][] = [];

  // Initialize t = 0
  dpCost[0] = layers[0].map((s) => s.baseCost);
  backPtr[0] = layers[0].map(() => -1);

  // Viterbi forward pass
  for (let i = 1; i < notes.length; i++) {
    const prevStates = layers[i - 1];
    const currStates = layers[i];
    const costs = new Array<number>(currStates.length).fill(Infinity);
    const ptrs = new Array<number>(currStates.length).fill(0);

    for (let c = 0; c < currStates.length; c++) {
      const curr = currStates[c];
      let bestCost = Infinity;
      let bestPrev = 0;
      for (let p = 0; p < prevStates.length; p++) {
        const total =
          dpCost[i - 1][p] +
          transitionCost(prevStates[p], curr, notes[i - 1], notes[i], weights) +
          curr.baseCost;
        if (total < bestCost) {
          bestCost = total;
          bestPrev = p;
        }
      }
      costs[c] = bestCost;
      ptrs[c] = bestPrev;
    }

    dpCost[i] = costs;
    backPtr[i] = ptrs;
  }

  // Backtrack best final state
  const lastIdx = notes.length - 1;
  let bestEnd = 0;
  let bestEndCost = Infinity;
  for (let c = 0; c < dpCost[lastIdx].length; c++) {
    if (dpCost[lastIdx][c] < bestEndCost) {
      bestEndCost = dpCost[lastIdx][c];
      bestEnd = c;
    }
  }

  const chosen: CelloFingeringCandidate[] = new Array(notes.length);
  let curIdx = bestEnd;
  for (let i = lastIdx; i >= 0; i--) {
    chosen[i] = layers[i][curIdx];
    curIdx = backPtr[i][curIdx] ?? 0;
  }

  // Build musical suggestions with clear string-change hints and rationales
  return notes.map((note, i) => {
    const st = chosen[i];
    const prev = i > 0 ? chosen[i - 1] : null;
    const isPinned = Boolean(pinnedByNoteId[note.noteId]?.finger);
    const stringChanged = prev !== null && prev.stringIndex !== st.stringIndex;
    const posChanged =
      prev !== null &&
      prev.positionSemi !== st.positionSemi &&
      st.positionSemi !== 0 &&
      prev.positionSemi !== 0;

    let rationale = `${st.stringName} string · ${st.positionLabel}`;
    if (isPinned) {
      rationale = `Pinned by you (${st.stringName} string · ${st.positionLabel})`;
    } else if (st.isThumbRegion) {
      rationale = `${st.stringName} string · ${st.positionLabel} (thumb anchor)`;
    } else if (stringChanged && !posChanged) {
      rationale = `Cross to ${st.stringName} string in ${st.positionLabel} (same position fifth)`;
    } else if (posChanged) {
      rationale = note.slurredFromPrev
        ? `Expressive shift to ${st.positionLabel} on ${st.stringName} string`
        : `Shift on bow change → ${st.positionLabel} (${st.stringName} string)`;
    } else if (st.isExtension) {
      rationale = `Extension on ${st.stringName} string (${st.positionLabel}) to avoid shifting`;
    } else if (prev) {
      rationale = `Stays in ${st.positionLabel} on ${st.stringName} string`;
    }

    return {
      noteId: note.noteId,
      measureIndex: note.measureIndex,
      noteIndex: note.noteIndex,
      midi: note.midi,
      finger: st.finger,
      stringIndex: st.stringIndex,
      stringName: st.stringName,
      positionSemi: st.positionSemi,
      positionLabel: st.positionLabel,
      isExtension: st.isExtension,
      isPinned,
      showStringHint: i === 0 || stringChanged,
      rationale,
    };
  });
}

/**
 * Learns/adapts a musician's personal cello fingering weights from their saved note-bound fingerings!
 * Transparent exponential moving average update so preferences evolve smoothly over multiple editions.
 */
export function learnCelloProfileFromAnnotations(
  notes: ExtractedScoreNote[],
  annotations: ScoreAnnotation[],
  currentWeights: CelloFingeringWeights,
  currentSamplesCount: number
): {
  weights: CelloFingeringWeights;
  samplesCount: number;
  learnedNotesDelta: number;
  summary: string[];
} {
  const pinned = extractPinnedConstraints(annotations, notes);
  const pinnedEntries = Object.entries(pinned).filter(([, c]) => Boolean(c.finger));
  if (pinnedEntries.length === 0) {
    return {
      weights: currentWeights,
      samplesCount: currentSamplesCount,
      learnedNotesDelta: 0,
      summary: [],
    };
  }

  // Run solver constrained to the user's choices to infer implied positions & strings
  const inferred = solveCelloFingerings(notes, pinned, currentWeights);

  let openOpportunities = 0;
  let openAvoided = 0;
  let extUsed = 0;
  let extOpportunities = 0;
  let warmStringChosen = 0;
  let warmOpportunities = 0;
  let highFourthCount = 0;
  let highRegionCount = 0;
  let minThumbSemi: number | null = null;

  for (const sug of inferred) {
    if (!sug.isPinned) continue;

    // 1. Open string preference
    const isOpenPitch = CELLO_STRINGS.some((s) => s.openMidi === sug.midi);
    if (isOpenPitch && sug.midi > 36) {
      openOpportunities++;
      if (sug.finger !== "0") openAvoided++;
    }

    // 2. Extension preference
    if (sug.positionSemi >= 1 && sug.positionSemi <= 7) {
      extOpportunities++;
      if (sug.isExtension) extUsed++;
    }

    // 3. Warm lower-string vs higher-string bias (e.g. playing >= A3 on D/G instead of A)
    if (sug.midi >= 57 && sug.midi <= 67) {
      warmOpportunities++;
      if (sug.stringIndex < 3) warmStringChosen++;
    }

    // 4. 4th finger above 4th position
    if (sug.positionSemi >= 8 && !sug.isExtension) {
      highRegionCount++;
      if (sug.finger === "4") highFourthCount++;
    }

    // 5. Earliest thumb usage
    if (sug.finger === "ϙ") {
      const semi = sug.midi - CELLO_STRINGS[sug.stringIndex].openMidi;
      if (minThumbSemi === null || semi < minThumbSemi) {
        minThumbSemi = semi;
      }
    }
  }

  const next: CelloFingeringWeights = { ...currentWeights };
  const summary: string[] = [];
  const lr = 0.25; // smooth adaptation rate

  if (openOpportunities > 0) {
    const ratio = openAvoided / openOpportunities;
    next.avoidOpenStrings = clamp01(
      next.avoidOpenStrings * (1 - lr) + ratio * lr
    );
    summary.push(
      ratio >= 0.5 ? "prefers stopped notes over open strings" : "comfortable with open strings"
    );
  }

  if (extOpportunities >= 2) {
    const extRate = Math.min(1, (extUsed / extOpportunities) * 2.2);
    next.extensionComfort = clamp01(
      next.extensionComfort * (1 - lr) + extRate * lr
    );
    if (extUsed > 0) summary.push("comfortable using 1–x2–4 extensions");
  }

  if (warmOpportunities >= 2) {
    const warmRate = warmStringChosen / warmOpportunities;
    next.warmStringBias = clamp01(
      next.warmStringBias * (1 - lr) + warmRate * lr
    );
    if (warmRate >= 0.5) summary.push("favors warmer lower-string timbre");
  }

  if (highRegionCount >= 2) {
    const avoid4 = 1 - highFourthCount / highRegionCount;
    next.fourthFingerHighPenalty = clamp01(
      next.fourthFingerHighPenalty * (1 - lr) + avoid4 * lr
    );
  }

  if (minThumbSemi !== null && minThumbSemi >= 9 && minThumbSemi <= 15) {
    next.thumbThreshold = Math.round(
      next.thumbThreshold * (1 - lr) + minThumbSemi * lr
    );
    summary.push(`thumb position comfort around ${next.thumbThreshold} semitones`);
  }

  return {
    weights: {
      avoidOpenStrings: Math.round(next.avoidOpenStrings * 100) / 100,
      extensionComfort: Math.round(next.extensionComfort * 100) / 100,
      warmStringBias: Math.round(next.warmStringBias * 100) / 100,
      thumbThreshold: next.thumbThreshold,
      fourthFingerHighPenalty: Math.round(next.fourthFingerHighPenalty * 100) / 100,
    },
    samplesCount: currentSamplesCount + pinnedEntries.length,
    learnedNotesDelta: pinnedEntries.length,
    summary,
  };
}

function clamp01(v: number): number {
  return Math.max(0.05, Math.min(0.95, v));
}

export function parseCelloWeights(raw: unknown): CelloFingeringWeights {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_CELLO_WEIGHTS };
  const obj = raw as Record<string, unknown>;
  return {
    avoidOpenStrings:
      typeof obj.avoidOpenStrings === "number"
        ? clamp01(obj.avoidOpenStrings)
        : DEFAULT_CELLO_WEIGHTS.avoidOpenStrings,
    extensionComfort:
      typeof obj.extensionComfort === "number"
        ? clamp01(obj.extensionComfort)
        : DEFAULT_CELLO_WEIGHTS.extensionComfort,
    warmStringBias:
      typeof obj.warmStringBias === "number"
        ? clamp01(obj.warmStringBias)
        : DEFAULT_CELLO_WEIGHTS.warmStringBias,
    thumbThreshold:
      typeof obj.thumbThreshold === "number"
        ? Math.max(9, Math.min(15, Math.round(obj.thumbThreshold)))
        : DEFAULT_CELLO_WEIGHTS.thumbThreshold,
    fourthFingerHighPenalty:
      typeof obj.fourthFingerHighPenalty === "number"
        ? clamp01(obj.fourthFingerHighPenalty)
        : DEFAULT_CELLO_WEIGHTS.fourthFingerHighPenalty,
  };
}

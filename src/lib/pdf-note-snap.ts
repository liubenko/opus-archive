/**
 * Fast, zero-dependency browser computer-vision detector for music staves & noteheads
 * on rendered PDF `<canvas>` pages.
 *
 * Pipeline:
 *   1. Adaptive horizontal projection to locate 5-line staves & exact `staffSpace`.
 *   2. Surgical staff-line erasure (erases bare staff lines while preserving touching notes/stems).
 *   3. O(1) Integral-Image (Summed-Area Table) matched filters for:
 *      - Solid noteheads (quarter / eighth / sixteenth / beamed / slurred / cue notes)
 *      - Hollow noteheads (half notes & whole notes with bright interior core + dark ring)
 *   4. Non-Maximum Suppression (NMS) so every notehead gets one clean snap center.
 */

export interface DetectedPdfStaff {
  index: number;
  /** Normalized 0..1 Y coordinate of top staff line */
  topY: number;
  /** Normalized 0..1 Y coordinate of bottom staff line */
  bottomY: number;
  /** Normalized 0..1 vertical distance between adjacent staff lines */
  staffSpace: number;
  /** Normalized 0..1 horizontal span of the staff */
  xStart: number;
  xEnd: number;
  /** Normalized 0..1 X positions of detected vertical barlines on this staff */
  barlines?: number[];
  /** Visually inferred clef at the start of this staff */
  detectedClef?: "bass" | "tenor" | "alto" | "treble";
  /** Confidence (0..1) of the visual clef classification */
  clefConfidence?: number;
}

export interface DetectedPdfNote {
  id: string;
  /** Normalized 0..1 center X of the notehead */
  x: number;
  /** Normalized 0..1 center Y of the notehead */
  y: number;
  /** Normalized 0..1 notehead width & height */
  w: number;
  h: number;
  /** Parent staff index & geometry (normalized 0..1) */
  staffIndex: number;
  staffTopY: number;
  staffBottomY: number;
  staffSpace: number;
  /** Approximate half-steps on staff from bottom line (0 = line 1, 8 = line 5) */
  staffSlot: number;
  kind?: "solid" | "hollow" | "cue";
  /** Visually detected in-measure accidental immediately left of the notehead */
  detectedAccidental?: "sharp" | "flat" | "natural";
  /** Confidence (0..1) of the visual accidental classification */
  accidentalConfidence?: number;
}

export interface PageNotationMap {
  staves: DetectedPdfStaff[];
  notes: DetectedPdfNote[];
  analysisMs: number;
}

/**
 * Pure pixel-buffer notation detector (`ink` = 0/1 array of size W*H).
 * Exported separately so it can be unit-tested outside the DOM as well.
 */
export function analyzeInkBuffer(
  rawInk: Uint8Array,
  W: number,
  H: number
): PageNotationMap {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (W < 60 || H < 60) {
    return { staves: [], notes: [], analysisMs: 0 };
  }

  // Row ink totals for horizontal staff-line projection
  const rowSum = new Int32Array(H);
  for (let y = 0; y < H; y++) {
    let rs = 0;
    const off = y * W;
    for (let x = 0; x < W; x++) rs += rawInk[off + x];
    rowSum[y] = rs;
  }

  // ------------------------------------------------------------------
  // Pass 1: Detect horizontal staff lines via local-prominence peaks
  // (Immune to dense beamed eighth-note rows and thick beams!)
  // ------------------------------------------------------------------
  const minLineInk = Math.floor(W * 0.28);
  const minProminence = Math.floor(W * 0.16);
  const rawPeaks: { y: number; thickness: number }[] = [];

  for (let y = 2; y < H - 2; y++) {
    const cur = rowSum[y];
    if (cur < minLineInk) continue;
    // Must be a local peak within ±2 rows (tie-break to first row of a 2px plateau)
    if (cur < rowSum[y - 1] || cur < rowSum[y + 1]) continue;
    if (cur === rowSum[y - 1] && y >= 2 && rowSum[y - 1] >= rowSum[y - 2]) continue;
    if (cur < rowSum[y - 2] || cur < rowSum[y + 2]) continue;

    // Measure local valley above & below (3..5px away) to reject flat thick beams/note rows
    const aboveMin = Math.min(
      rowSum[Math.max(0, y - 3)],
      rowSum[Math.max(0, y - 4)],
      rowSum[Math.max(0, y - 5)]
    );
    const belowMin = Math.min(
      rowSum[Math.min(H - 1, y + 3)],
      rowSum[Math.min(H - 1, y + 4)],
      rowSum[Math.min(H - 1, y + 5)]
    );
    const prom = cur - Math.max(aboveMin, belowMin);
    if (prom < minProminence) continue;

    // Estimate staff line thickness (contiguous rows >= 70% of peak)
    const halfThr = cur * 0.65;
    let top = y;
    let bot = y;
    while (top > 0 && rowSum[top - 1] >= halfThr && y - top < 4) top--;
    while (bot < H - 1 && rowSum[bot + 1] >= halfThr && bot - y < 4) bot++;
    const thickness = bot - top + 1;
    if (thickness <= 5) {
      const centerY = Math.round((top + bot) / 2);
      if (rawPeaks.length === 0 || centerY - rawPeaks[rawPeaks.length - 1].y >= 4) {
        rawPeaks.push({ y: centerY, thickness });
      }
    }
  }

  // Group sets of 5 evenly-spaced peaks into 5-line staves
  const stavesPx: {
    lineYs: number[];
    topY: number;
    bottomY: number;
    staffSpace: number;
    lineThick: number;
    xStart: number;
    xEnd: number;
  }[] = [];

  let pi = 0;
  while (pi + 4 < rawPeaks.length) {
    const g1 = rawPeaks[pi + 1].y - rawPeaks[pi].y;
    const g2 = rawPeaks[pi + 2].y - rawPeaks[pi + 1].y;
    const g3 = rawPeaks[pi + 3].y - rawPeaks[pi + 2].y;
    const g4 = rawPeaks[pi + 4].y - rawPeaks[pi + 3].y;
    const avg = (g1 + g2 + g3 + g4) / 4;

    const validSpacing = avg >= 4.5 && avg <= Math.max(36, H * 0.14);
    const maxDev = Math.max(
      Math.abs(g1 - avg),
      Math.abs(g2 - avg),
      Math.abs(g3 - avg),
      Math.abs(g4 - avg)
    );

    if (validSpacing && maxDev <= Math.max(2.2, avg * 0.3)) {
      const lineYs = [
        rawPeaks[pi].y,
        rawPeaks[pi + 1].y,
        rawPeaks[pi + 2].y,
        rawPeaks[pi + 3].y,
        rawPeaks[pi + 4].y,
      ];
      const lineThick = Math.max(
        1,
        Math.round(
          (rawPeaks[pi].thickness +
            rawPeaks[pi + 1].thickness +
            rawPeaks[pi + 2].thickness +
            rawPeaks[pi + 3].thickness +
            rawPeaks[pi + 4].thickness) /
            5
        )
      );

      let xStart = W;
      let xEnd = 0;
      for (const ly of lineYs) {
        const rowOff = ly * W;
        for (let x = 0; x < W; x++) {
          if (rawInk[rowOff + x]) {
            if (x < xStart) xStart = x;
            break;
          }
        }
        for (let x = W - 1; x >= 0; x--) {
          if (rawInk[rowOff + x]) {
            if (x > xEnd) xEnd = x;
            break;
          }
        }
      }

      if (xEnd - xStart > W * 0.25) {
        stavesPx.push({
          lineYs,
          topY: lineYs[0],
          bottomY: lineYs[4],
          staffSpace: avg,
          lineThick,
          xStart,
          xEnd,
        });
        pi += 5;
        continue;
      }
    }
    pi++;
  }

  const staves: DetectedPdfStaff[] = stavesPx.map((s, idx) => ({
    index: idx,
    topY: Number((s.topY / H).toFixed(5)),
    bottomY: Number((s.bottomY / H).toFixed(5)),
    staffSpace: Number((s.staffSpace / H).toFixed(5)),
    xStart: Number((s.xStart / W).toFixed(5)),
    xEnd: Number((s.xEnd / W).toFixed(5)),
  }));

  if (stavesPx.length === 0) {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    return { staves: [], notes: [], analysisMs: Math.round(now - t0) };
  }

  // ------------------------------------------------------------------
  // Pass 2: Surgical Staff-Line Removal (keeps every notehead & stem intact!)
  // ------------------------------------------------------------------
  const cleanInk = new Uint8Array(rawInk);
  for (const st of stavesPx) {
    const probeDist = Math.max(2, Math.min(4, Math.ceil(st.lineThick * 0.8) + 1));
    const eraseHalf = Math.max(1, Math.ceil(st.lineThick * 0.6));
    for (const ly of st.lineYs) {
      const yAbove = Math.max(0, ly - probeDist);
      const yBelow = Math.min(H - 1, ly + probeDist);
      for (let x = st.xStart; x <= st.xEnd; x++) {
        // Erase bare staff-line ink ONLY when BOTH above and below are clear paper
        if (!rawInk[yAbove * W + x] && !rawInk[yBelow * W + x]) {
          for (let dy = -eraseHalf; dy <= eraseHalf; dy++) {
            const yy = ly + dy;
            if (yy >= 0 && yy < H) {
              cleanInk[yy * W + x] = 0;
            }
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // Pass 3: Build 2D Integral Image (Summed-Area Table) for O(1) box density
  // ------------------------------------------------------------------
  const stride = W + 1;
  const sat = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let rowAcc = 0;
    const inOff = y * W;
    const satRow = (y + 1) * stride;
    const satPrev = y * stride;
    for (let x = 0; x < W; x++) {
      rowAcc += cleanInk[inOff + x];
      sat[satRow + x + 1] = sat[satPrev + x + 1] + rowAcc;
    }
  }

  function rectDensity(x0: number, y0: number, x1: number, y1: number): number {
    const cx0 = Math.max(0, Math.min(W, Math.round(x0)));
    const cy0 = Math.max(0, Math.min(H, Math.round(y0)));
    const cx1 = Math.max(cx0, Math.min(W, Math.round(x1)));
    const cy1 = Math.max(cy0, Math.min(H, Math.round(y1)));
    const area = (cx1 - cx0) * (cy1 - cy0);
    if (area <= 0) return 0;
    const sum =
      sat[cy1 * stride + cx1] -
      sat[cy0 * stride + cx1] -
      sat[cy1 * stride + cx0] +
      sat[cy0 * stride + cx0];
    return sum / area;
  }

  /**
   * Checks if there is a straight vertical note stem (continuous vertical ink run)
   * rising from the right edge OR dropping from the left edge of a candidate notehead.
   * Every solid notehead in Western notation (quarter, 8th, 16th, cue) has a stem!
   */
  function hasAttachedStem(cx: number, cy: number, halfW: number, halfH: number, minLen: number): boolean {
    const req = Math.max(4, Math.round(minLen));
    const maxGap = 2; // tolerate 1–2px scan break

    // 1. Stem going UP from right side of notehead (rejects flat signs ♭ whose stem is on the LEFT!)
    const upXStart = Math.max(0, Math.round(cx + halfW * 0.48));
    const upXEnd = Math.min(W - 1, Math.round(cx + halfW * 1.38));
    const upYStart = Math.max(0, Math.round(cy - halfH * 0.35));
    const upYEnd = Math.max(0, Math.round(cy - halfH - req * 1.35));

    for (let sx = upXStart; sx <= upXEnd; sx++) {
      let dark = 0;
      let gap = 0;
      let total = 0;
      for (let sy = upYStart; sy >= upYEnd; sy--) {
        total++;
        if (cleanInk[sy * W + sx]) {
          dark++;
          gap = 0;
        } else {
          gap++;
          if (gap > maxGap) break;
        }
      }
      if (dark >= req && total >= req) {
        // Reject full-height barlines passing right beside the candidate
        let belowRun = 0;
        for (let sy = Math.min(H - 1, Math.round(cy + halfH)); sy < Math.min(H, Math.round(cy + halfH + req * 1.4)); sy++) {
          if (cleanInk[sy * W + sx]) belowRun++;
          else break;
        }
        if (belowRun < req * 0.9) return true;
      }
    }

    // 2. Stem going DOWN from left side of notehead
    const dnXStart = Math.max(0, Math.round(cx - halfW * 1.38));
    const dnXEnd = Math.min(W - 1, Math.round(cx - halfW * 0.48));
    const dnYStart = Math.min(H - 1, Math.round(cy + halfH * 0.35));
    const dnYEnd = Math.min(H - 1, Math.round(cy + halfH + req * 1.35));

    for (let sx = dnXStart; sx <= dnXEnd; sx++) {
      let dark = 0;
      let gap = 0;
      let total = 0;
      for (let sy = dnYStart; sy <= dnYEnd; sy++) {
        total++;
        if (cleanInk[sy * W + sx]) {
          dark++;
          gap = 0;
        } else {
          gap++;
          if (gap > maxGap) break;
        }
      }
      if (dark >= req && total >= req) {
        let aboveRun = 0;
        for (let sy = Math.max(0, Math.round(cy - halfH)); sy > Math.max(0, Math.round(cy - halfH - req * 1.4)); sy--) {
          if (cleanInk[sy * W + sx]) aboveRun++;
          else break;
        }
        if (aboveRun < req * 0.9) return true;
      }
    }

    return false;
  }

  // ------------------------------------------------------------------
  // Pass 4: Solid, Hollow (Half/Whole), and Cue Notehead Matched Filters + NMS
  // ------------------------------------------------------------------
  interface Candidate {
    cx: number;
    cy: number;
    w: number;
    h: number;
    score: number;
    staffIndex: number;
    kind: "solid" | "hollow" | "cue";
  }

  const notes: DetectedPdfNote[] = [];

  for (let si = 0; si < stavesPx.length; si++) {
    const st = stavesPx[si];
    const sp = st.staffSpace;
    const prevStaff = si > 0 ? stavesPx[si - 1] : null;
    const nextStaff = si + 1 < stavesPx.length ? stavesPx[si + 1] : null;

    // Never bleed across into an adjacent staff (crucial for Cello/Bass paired staves & piano grand staves!)
    const maxAbove = prevStaff
      ? Math.max(st.topY - sp * 1.4, Math.floor((prevStaff.bottomY + st.topY) * 0.5))
      : Math.floor(st.topY - sp * 4.2);
    const maxBelow = nextStaff
      ? Math.min(st.bottomY + sp * 1.4, Math.ceil((st.bottomY + nextStaff.topY) * 0.5))
      : Math.ceil(st.bottomY + sp * 3.8);

    const bandTop = Math.max(4, Math.max(Math.floor(st.topY - sp * 4.2), maxAbove));
    const bandBot = Math.min(H - 5, Math.min(Math.ceil(st.bottomY + sp * 3.8), maxBelow));
    const bandLeft = Math.max(4, Math.floor(st.xStart + sp * 0.8));
    const bandRight = Math.min(W - 5, Math.ceil(st.xEnd - sp * 0.5));

    const candidates: Candidate[] = [];
    const stepX = Math.max(1, Math.round(sp * 0.22));
    const stepY = Math.max(1, Math.round(sp * 0.22));

    // Standard solid & hollow notehead geometry (relative to staffSpace)
    const nw = sp * 1.14;
    const nh = sp * 0.86;
    const hw = nw * 0.5;
    const hh = nh * 0.5;

    // Smaller cue-note geometry (~68% of standard notehead)
    const cueHw = sp * 0.39;
    const cueHh = sp * 0.31;

    for (let y = bandTop; y <= bandBot; y += stepY) {
      for (let x = bandLeft; x <= bandRight; x += stepX) {
        // ---- 4A. Solid Notehead Filter (quarter, beamed eighth, 16th, etc.) ----
        const coreD = rectDensity(x - hw, y - hh, x + hw, y + hh);
        if (coreD >= 0.56) {
          // Both upper and lower halves must contain real notehead ink (rejects thin beams & flat rests!)
          const topHalfD = rectDensity(x - hw * 0.8, y - hh, x + hw * 0.8, y);
          const botHalfD = rectDensity(x - hw * 0.8, y, x + hw * 0.8, y + hh);
          if (topHalfD < 0.44 || botHalfD < 0.44) continue;

          // Reject horizontal beams (both middle AND endpoints!):
          // Check a narrow horizontal band extending left and right at this exact Y
          const beamLeft = rectDensity(x - hw - sp * 1.35, y - hh * 0.38, x - hw - 1, y + hh * 0.38);
          const beamRight = rectDensity(x + hw + 1, y - hh * 0.38, x + hw + sp * 1.35, y + hh * 0.38);
          if (beamLeft > 0.44 || beamRight > 0.44) continue;

          const leftD = rectDensity(x - hw - sp * 0.5, y - hh * 0.85, x - hw - 1, y + hh * 0.85);
          const rightD = rectDensity(x + hw + 1, y - hh * 0.85, x + hw + sp * 0.5, y + hh * 0.85);
          const aboveD = rectDensity(x - hw * 0.7, y - hh - sp * 0.55, x + hw * 0.7, y - hh - 1);
          const belowD = rectDensity(x - hw * 0.7, y + hh + 1, x + hw * 0.7, y + hh + sp * 0.55);

          if (aboveD > 0.52 && belowD > 0.52) continue;

          // Every solid notehead has a straight vertical stem attached on its right (up) or left (down)
          if (!hasAttachedStem(x, y, hw, hh, sp * 1.25)) continue;

          const sideContrast = 1 - (leftD + rightD) * 0.5;
          const vertContrast = 1 - Math.min(aboveD, belowD) * 0.7 - Math.max(aboveD, belowD) * 0.3;
          const score = coreD * 0.55 + sideContrast * 0.25 + vertContrast * 0.2;
          if (score >= 0.66) {
            candidates.push({
              cx: x,
              cy: y,
              w: nw,
              h: nh,
              score,
              staffIndex: si,
              kind: "solid",
            });
          }
          continue;
        }

        // ---- 4B. Hollow Notehead Filter (half notes & whole notes) ----
        const innerHole = rectDensity(
          x - hw * 0.44,
          y - hh * 0.4,
          x + hw * 0.44,
          y + hh * 0.4
        );
        if (innerHole <= 0.22) {
          const topRim = rectDensity(x - hw * 0.72, y - hh * 1.12, x + hw * 0.72, y - hh * 0.35);
          const botRim = rectDensity(x - hw * 0.72, y + hh * 0.35, x + hw * 0.72, y + hh * 1.12);
          const leftRim = rectDensity(x - hw * 1.12, y - hh * 0.7, x - hw * 0.35, y + hh * 0.7);
          const rightRim = rectDensity(x + hw * 0.35, y - hh * 0.7, x + hw * 1.12, y + hh * 0.7);

          if (topRim >= 0.4 && botRim >= 0.4 && leftRim >= 0.34 && rightRim >= 0.34) {
            const outAbove = rectDensity(x - hw * 0.6, y - hh - sp * 0.55, x + hw * 0.6, y - hh - 2);
            const outBelow = rectDensity(x - hw * 0.6, y + hh + 2, x + hw * 0.6, y + hh + sp * 0.55);
            const outLeft = rectDensity(x - hw - sp * 0.5, y - hh * 0.6, x - hw - 2, y + hh * 0.6);
            const outRight = rectDensity(x + hw + 2, y - hh * 0.6, x + hw + sp * 0.5, y + hh * 0.6);
            // Reject treble clef loops (lots of surrounding ink above & below!)
            if (outAbove < 0.34 && outBelow < 0.34 && outLeft < 0.38 && outRight < 0.38) {
              const rimAvg = (topRim + botRim + leftRim + rightRim) / 4;
              const score = (1 - innerHole) * 0.38 + rimAvg * 0.62;
              if (score >= 0.65) {
                candidates.push({
                  cx: x,
                  cy: y,
                  w: nw * 1.08,
                  h: nh * 1.02,
                  score,
                  staffIndex: si,
                  kind: "hollow",
                });
              }
            }
          }
        }

        // ---- 4C. Small Cue Notehead Filter (e.g., Fl. I / Viol. I cues) ----
        const cueCore = rectDensity(x - cueHw, y - cueHh, x + cueHw, y + cueHh);
        if (cueCore >= 0.62) {
          const cLeft = rectDensity(x - cueHw - sp * 0.45, y - cueHh, x - cueHw - 1, y + cueHh);
          const cRight = rectDensity(x + cueHw + 1, y - cueHh, x + cueHw + sp * 0.45, y + cueHh);
          const cAbove = rectDensity(x - cueHw * 0.7, y - cueHh - sp * 0.45, x + cueHw * 0.7, y - cueHh - 1);
          const cBelow = rectDensity(x - cueHw * 0.7, y + cueHh + 1, x + cueHw * 0.7, y + cueHh + sp * 0.45);
          const cBeamL = rectDensity(x - cueHw - sp * 0.9, y - cueHh * 0.5, x - cueHw - 1, y + cueHh * 0.5);
          const cBeamR = rectDensity(x + cueHw + 1, y - cueHh * 0.5, x + cueHw + sp * 0.9, y + cueHh * 0.5);

          if (
            cBeamL < 0.5 &&
            cBeamR < 0.5 &&
            cLeft < 0.36 &&
            cRight < 0.36 &&
            !(cAbove > 0.42 && cBelow > 0.42) &&
            hasAttachedStem(x, y, cueHw, cueHh, sp * 1.0)
          ) {
            const score = cueCore * 0.6 + (1 - (cLeft + cRight) * 0.5) * 0.25 + 0.08;
            if (score >= 0.65) {
              candidates.push({
                cx: x,
                cy: y,
                w: cueHw * 2,
                h: cueHh * 2,
                score: score * 0.92,
                staffIndex: si,
                kind: "cue",
              });
            }
          }
        }
      }
    }

    // ---- Non-Maximum Suppression (NMS) per staff ----
    candidates.sort((a, b) => b.score - a.score);
    const kept: Candidate[] = [];
    const nmsRadX = sp * 0.9;
    const nmsRadY = sp * 0.72;

    for (const cand of candidates) {
      let suppressed = false;
      for (const k of kept) {
        if (Math.abs(cand.cx - k.cx) < nmsRadX && Math.abs(cand.cy - k.cy) < nmsRadY) {
          suppressed = true;
          break;
        }
      }
      if (!suppressed) {
        kept.push(cand);
      }
    }

    for (const k of kept) {
      // If a note sits in the ledger zone between two paired staves, check if its stem reaches
      // into the staff above (e.g. low Cello half note above a Bass staff) and assign to that staff!
      let ownerIdx = si;
      if (k.cy < st.topY && si > 0) {
        const upStaff = stavesPx[si - 1];
        const stemIntoUpper = rectDensity(
          k.cx + k.w * 0.15,
          upStaff.bottomY - sp * 0.8,
          k.cx + k.w * 0.7,
          k.cy - k.h * 0.4
        );
        if (stemIntoUpper >= 0.12) {
          ownerIdx = si - 1;
        }
      }
      const ownerPx = stavesPx[ownerIdx];
      const ownerNorm = staves[ownerIdx];
      const staffSlot = Math.round(((ownerPx.bottomY - k.cy) / ownerPx.staffSpace) * 2);
      notes.push({
        id: `n-${ownerIdx}-${notes.length}`,
        x: Number((k.cx / W).toFixed(5)),
        y: Number((k.cy / H).toFixed(5)),
        w: Number((k.w / W).toFixed(5)),
        h: Number((k.h / H).toFixed(5)),
        staffIndex: ownerIdx,
        staffTopY: ownerNorm.topY,
        staffBottomY: ownerNorm.bottomY,
        staffSpace: ownerNorm.staffSpace,
        staffSlot,
        kind: k.kind,
      });
    }
  }

  // ------------------------------------------------------------------
  // Pass 5: Detect Barlines & Staff-Start Clefs per Staff
  // ------------------------------------------------------------------
  const barlinesPxByStaff: number[][] = [];
  for (let si = 0; si < stavesPx.length; si++) {
    const st = stavesPx[si];
    const sp = st.staffSpace;
    const spanH = Math.max(1, st.bottomY - st.topY + 1);
    const maxBarWidth = Math.max(4, Math.round(sp * 0.48));
    const barXs: number[] = [];

    let x = Math.max(0, Math.round(st.xStart + sp * 2.2));
    const xMax = Math.min(W - 2, Math.round(st.xEnd - sp * 0.3));
    while (x <= xMax) {
      let colInk = 0;
      for (let y = st.topY; y <= st.bottomY; y++) {
        colInk += rawInk[y * W + x];
      }
      if (colInk / spanH >= 0.86) {
        let xEndRun = x;
        while (xEndRun + 1 <= xMax && xEndRun - x < maxBarWidth + 2) {
          let nextInk = 0;
          for (let y = st.topY; y <= st.bottomY; y++) {
            nextInk += rawInk[y * W + (xEndRun + 1)];
          }
          if (nextInk / spanH >= 0.82) xEndRun++;
          else break;
        }
        const width = xEndRun - x + 1;
        if (width <= maxBarWidth) {
          // Verify clear paper on at least one side in staff spaces (reject solid blocks)
          const leftSide = Math.max(0, x - 2);
          const rightSide = Math.min(W - 1, xEndRun + 2);
          let leftSpaceInk = 0;
          let rightSpaceInk = 0;
          const probeYs = [
            Math.round(st.topY + sp * 0.5),
            Math.round(st.topY + sp * 1.5),
            Math.round(st.topY + sp * 2.5),
            Math.round(st.topY + sp * 3.5),
          ];
          for (const py of probeYs) {
            if (py >= 0 && py < H) {
              leftSpaceInk += cleanInk[py * W + leftSide];
              rightSpaceInk += cleanInk[py * W + rightSide];
            }
          }
          if (leftSpaceInk <= 2 || rightSpaceInk <= 2) {
            barXs.push((x + xEndRun) * 0.5);
            x = xEndRun + Math.max(4, Math.round(sp * 1.1));
            continue;
          }
        }
        x = xEndRun + 1;
        continue;
      }
      x++;
    }

    barlinesPxByStaff.push(barXs);
    staves[si].barlines = barXs.map((bx) => Number((bx / W).toFixed(5)));

    // Visual Clef Heuristic at left start of staff
    const cx0 = st.xStart + sp * 0.12;
    const cx1 = Math.min(st.xEnd, st.xStart + sp * 3.15);
    const aboveStaff = rectDensity(cx0, st.topY - sp * 1.85, cx1, st.topY - sp * 0.28);
    const belowStaff = rectDensity(cx0, st.bottomY + sp * 0.28, cx1, st.bottomY + sp * 1.75);
    const upperHalf = rectDensity(cx0, st.topY, cx1, st.topY + sp * 2.15);
    const lowerHalf = rectDensity(cx0, st.topY + sp * 2.15, cx1, st.bottomY);
    const leftBar = rectDensity(cx0, st.topY + sp * 0.1, cx0 + sp * 0.95, st.bottomY - sp * 0.1);

    if (aboveStaff >= 0.08 && belowStaff >= 0.07) {
      staves[si].detectedClef = "treble";
      staves[si].clefConfidence = 0.85;
    } else if (
      aboveStaff < 0.06 &&
      belowStaff < 0.06 &&
      upperHalf >= 0.15 &&
      upperHalf > lowerHalf * 1.45
    ) {
      staves[si].detectedClef = "bass";
      staves[si].clefConfidence = 0.82;
    } else if (
      aboveStaff < 0.05 &&
      belowStaff < 0.05 &&
      leftBar >= 0.34 &&
      upperHalf >= 0.15 &&
      lowerHalf >= 0.15 &&
      Math.abs(upperHalf - lowerHalf) < 0.14
    ) {
      const pinchLine4 = rectDensity(
        cx0 + sp * 1.0,
        st.topY + sp * 0.65,
        cx1,
        st.topY + sp * 1.35
      );
      const pinchLine3 = rectDensity(
        cx0 + sp * 1.0,
        st.topY + sp * 1.65,
        cx1,
        st.topY + sp * 2.35
      );
      if (pinchLine4 < pinchLine3 * 0.85) {
        staves[si].detectedClef = "tenor";
        staves[si].clefConfidence = 0.74;
      } else {
        staves[si].detectedClef = "alto";
        staves[si].clefConfidence = 0.72;
      }
    }
  }

  // ------------------------------------------------------------------
  // Pass 6: Local In-Measure Accidental Detection (♯, ♭, ♮) Left of Noteheads
  // ------------------------------------------------------------------
  const falseCueIds = new Set<string>();

  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.kind === "cue") continue;
    const st = stavesPx[n.staffIndex];
    if (!st) continue;
    const sp = st.staffSpace;
    const cx = n.x * W;
    const cy = n.y * H;

    // Skip clef/key-signature zone at the very start of the staff
    if (cx < st.xStart + sp * 3.4) continue;

    let ax0 = Math.max(0, Math.round(cx - sp * 2.45));
    const ax1 = Math.max(ax0 + 2, Math.round(cx - sp * 0.88));
    const ay0 = Math.max(0, Math.round(cy - sp * 1.85));
    const ay1 = Math.min(H - 1, Math.round(cy + sp * 1.75));

    // Clip left edge past any barline sitting in the search window
    const barXs = barlinesPxByStaff[n.staffIndex] ?? [];
    for (const bx of barXs) {
      if (bx >= ax0 - 2 && bx <= ax1) {
        ax0 = Math.min(ax1 - 2, Math.round(bx + Math.max(2, sp * 0.28)));
      }
    }
    if (ax1 - ax0 < Math.max(3, sp * 0.42)) continue;

    // Guard: skip if another REAL (solid/hollow) notehead sits inside or overlaps this left strip
    let blockedByPrevNote = false;
    for (let j = 0; j < notes.length; j++) {
      if (j === i || notes[j].staffIndex !== n.staffIndex || notes[j].kind === "cue") continue;
      const ox = notes[j].x * W;
      const oy = notes[j].y * H;
      if (ox >= ax0 - sp * 0.55 && ox <= cx - sp * 0.35 && Math.abs(oy - cy) <= sp * 2.1) {
        blockedByPrevNote = true;
        break;
      }
    }
    if (blockedByPrevNote) continue;

    // Find tight ink bounding box inside [ax0..ax1, ay0..ay1]
    let minX = ax1;
    let maxX = ax0;
    let minY = ay1;
    let maxY = ay0;
    let inkCount = 0;
    for (let y = ay0; y <= ay1; y++) {
      const off = y * W;
      for (let x = ax0; x <= ax1; x++) {
        if (cleanInk[off + x]) {
          inkCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (
      inkCount < Math.max(8, sp * sp * 0.28) ||
      bw < sp * 0.45 ||
      bw > sp * 1.55 ||
      bh < sp * 1.3 ||
      bh > sp * 3.5
    ) {
      continue;
    }

    // Accidental MUST have a solid core/belly right at the notehead's Y height (rejects stems/fermatas!)
    const centerBandD = rectDensity(minX, cy - sp * 0.5, maxX + 1, cy + sp * 0.5);
    if (centerBandD < 0.22) continue;

    // Reject a bare thin vertical line/stem (accidentals have real horizontal width in both halves)
    const midX = (minX + maxX) * 0.5;
    const centerLeft = rectDensity(minX, cy - sp * 0.5, midX, cy + sp * 0.5);
    const centerRight = rectDensity(midX, cy - sp * 0.5, maxX + 1, cy + sp * 0.5);
    if (centerLeft < 0.14 || centerRight < 0.14) continue;

    const topExt = cy - minY;
    const botExt = maxY - cy;

    // Quadrant densities relative to the glyph's horizontal midpoint & notehead center Y
    const topLeft = rectDensity(minX, Math.max(ay0, cy - sp * 1.75), midX, cy - sp * 0.25);
    const topRight = rectDensity(midX, Math.max(ay0, cy - sp * 1.75), maxX + 1, cy - sp * 0.25);
    const botLeft = rectDensity(minX, cy + sp * 0.25, midX, Math.min(ay1 + 1, cy + sp * 1.65));
    const botRight = rectDensity(midX, cy + sp * 0.25, maxX + 1, Math.min(ay1 + 1, cy + sp * 1.65));

    if (
      topExt >= sp * 0.8 &&
      botExt <= sp * 0.72 &&
      topLeft >= 0.14 &&
      topLeft > topRight * 1.35 &&
      topLeft > botRight * 1.45
    ) {
      n.detectedAccidental = "flat";
      n.accidentalConfidence = 0.78;
    } else if (
      topLeft >= 0.14 &&
      botRight >= 0.14 &&
      topLeft > topRight * 1.35 &&
      botRight > botLeft * 1.35 &&
      topExt >= sp * 0.65 &&
      botExt >= sp * 0.58
    ) {
      n.detectedAccidental = "natural";
      n.accidentalConfidence = 0.82;
    } else if (
      topExt >= sp * 0.7 &&
      botExt >= sp * 0.7 &&
      topLeft >= 0.12 &&
      topRight >= 0.12 &&
      botLeft >= 0.12 &&
      botRight >= 0.12
    ) {
      n.detectedAccidental = "sharp";
      n.accidentalConfidence = 0.76;
    }

    if (n.detectedAccidental) {
      // Remove any spurious cue-note false positive sitting inside this accidental glyph!
      for (let j = 0; j < notes.length; j++) {
        if (notes[j].kind !== "cue" || notes[j].staffIndex !== n.staffIndex) continue;
        const ox = notes[j].x * W;
        const oy = notes[j].y * H;
        if (ox >= minX - 4 && ox <= maxX + 4 && oy >= minY - 4 && oy <= maxY + 4) {
          falseCueIds.add(notes[j].id);
        }
      }
    }
  }

  const finalNotes =
    falseCueIds.size > 0 ? notes.filter((n) => !falseCueIds.has(n.id)) : notes;

  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    staves,
    notes: finalNotes,
    analysisMs: Math.round(now - t0),
  };
}

/**
 * Analyzes a rendered PDF `<canvas>` to detect 5-line musical staves and notehead centers.
 */
export function analyzePdfPageNotation(canvas: HTMLCanvasElement): PageNotationMap {
  const srcW = canvas.width;
  const srcH = canvas.height;
  if (srcW < 80 || srcH < 80) {
    return { staves: [], notes: [], analysisMs: 0 };
  }

  const targetW = Math.min(1100, srcW);
  const scale = targetW / srcW;
  const W = Math.max(80, Math.round(srcW * scale));
  const H = Math.max(80, Math.round(srcH * scale));

  const work = document.createElement("canvas");
  work.width = W;
  work.height = H;
  const ctx = work.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { staves: [], notes: [], analysisMs: 0 };

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(canvas, 0, 0, W, H);

  const rgba = ctx.getImageData(0, 0, W, H).data;
  const ink = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const p = i * 4;
    const lum = rgba[p] * 0.299 + rgba[p + 1] * 0.587 + rgba[p + 2] * 0.114;
    if (lum < 192) ink[i] = 1;
  }

  return analyzeInkBuffer(ink, W, H);
}

/**
 * Finds the nearest detected notehead within a staff-space-aware snap radius.
 */
export function findNearestPdfNote(
  map: PageNotationMap | null,
  nx: number,
  ny: number,
  aspectRatio: number,
  maxRadiusNorm?: number
): DetectedPdfNote | null {
  if (!map || map.notes.length === 0) return null;
  const avgSp =
    map.staves.length > 0
      ? map.staves.reduce((acc, s) => acc + s.staffSpace, 0) / map.staves.length
      : 0.011;
  const radius = maxRadiusNorm ?? Math.max(0.022, Math.min(0.045, avgSp * 2.6));
  let best: DetectedPdfNote | null = null;
  let bestD = radius;

  for (const n of map.notes) {
    const dx = (n.x - nx) * aspectRatio;
    const dy = n.y - ny;
    const d = Math.hypot(dx, dy);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

/**
 * Finds the parent staff for an arbitrary Y coordinate when clicking outside a notehead.
 */
export function findNearestPdfStaff(
  map: PageNotationMap | null,
  ny: number
): DetectedPdfStaff | null {
  if (!map || map.staves.length === 0) return null;
  let best: DetectedPdfStaff | null = null;
  let bestD = 0.12;
  for (const s of map.staves) {
    const mid = (s.topY + s.bottomY) / 2;
    const d = Math.abs(ny - mid);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/**
 * Checks whether a small box centered at (nx, ny) on the PDF canvas is clear white paper.
 */
function isCanvasSpotClear(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  nx: number,
  ny: number
): boolean {
  const halfBoxW = Math.max(4, Math.round(W * 0.0065));
  const halfBoxH = Math.max(4, Math.round(H * 0.005));
  const cx = Math.round(nx * W);
  const cy = Math.round(ny * H);
  const x0 = Math.max(0, cx - halfBoxW);
  const y0 = Math.max(0, cy - halfBoxH);
  const bw = Math.min(W - x0, halfBoxW * 2);
  const bh = Math.min(H - y0, halfBoxH * 2);
  if (bw <= 0 || bh <= 0) return true;

  const data = ctx.getImageData(x0, y0, bw, bh).data;
  let dark = 0;
  const total = bw * bh;
  for (let p = 0; p < data.length; p += 4) {
    const lum = data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
    if (lum < 200) dark++;
  }
  return dark / total < 0.08;
}

/**
 * Steps a proposed normalized Y coordinate cleanly away from local ink (ledger lines,
 * stems, beams, or slurs) while staying close to the staff so markings sit BELOW
 * tempo markings / rehearsal text rather than leaping over them.
 */
export function avoidCanvasInk(
  canvas: HTMLCanvasElement | null,
  nx: number,
  startNy: number,
  direction: "up" | "down",
  stepNorm: number,
  maxSteps = 2,
  closerFallbackNy?: number
): number {
  if (!canvas || canvas.width < 40 || canvas.height < 40) return startNy;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return startNy;

  const W = canvas.width;
  const H = canvas.height;

  // 1. If the ideal spot is already clear white space, keep it!
  if (isCanvasSpotClear(ctx, W, H, nx, startNy)) {
    return startNy;
  }

  // 2. Before climbing higher (which might leap over a tempo mark!), check if a slightly
  //    closer slot right above the staff is clean white paper (sits neatly BELOW tempo text!)
  if (
    typeof closerFallbackNy === "number" &&
    isCanvasSpotClear(ctx, W, H, nx, closerFallbackNy)
  ) {
    return closerFallbackNy;
  }

  // 3. Otherwise step gently outward (bounded to maxSteps so we never jump above tempo headers)
  let ny = startNy;
  for (let i = 1; i <= maxSteps; i++) {
    ny =
      direction === "up"
        ? Math.max(0.015, startNy - stepNorm * i)
        : Math.min(0.985, startNy + stepNorm * i);
    if (isCanvasSpotClear(ctx, W, H, nx, ny)) {
      return ny;
    }
  }

  // If still obstructed (e.g. thick tempo header), prefer the closer-to-staff position
  return typeof closerFallbackNy === "number" ? closerFallbackNy : startNy;
}

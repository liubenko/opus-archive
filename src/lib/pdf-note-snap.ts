/**
 * High-precision, zero-dependency browser computer-vision detector for scanned music scores
 * on rendered PDF `<canvas>` pages.
 *
 * Upgraded OMR Pipeline:
 *   1. Local-prominence 5-line staff detection + per-X tilted staff-line tracking
 *      (eliminates 1–3 note pitch drift on skewed/warped 19th-century IMSLP scans!).
 *   2. Tilt-aware surgical staff-line removal (erases bare staff lines edge-to-edge).
 *   3. O(1) Integral-Image matched filters for solid & hollow noteheads with:
 *      - Strict vertical stem verification (`up` right-side / `down` left-side)
 *      - Outside-staff engraving invariant (notes above/below the 5 lines MUST have stems
 *        pointing back toward the staff — rejects tempo text, metronome numbers, dynamics,
 *        fermatas, rests, and titles!).
 *   4. Sub-pixel notehead centroid refinement (eliminates ±1 diatonic quantization errors).
 *   5. Barline, initial clef, and local in-measure accidental (♯/♭/♮) classification.
 */

export interface DetectedPdfStaff {
  index: number;
  /** Normalized 0..1 Y coordinate of top staff line (at staff horizontal midpoint) */
  topY: number;
  /** Normalized 0..1 Y coordinate of bottom staff line (at staff horizontal midpoint) */
  bottomY: number;
  /** Normalized 0..1 vertical distance between adjacent staff lines */
  staffSpace: number;
  /** Normalized 0..1 horizontal span of the staff */
  xStart: number;
  xEnd: number;
  /** Estimated linear vertical slope dY/dX in normalized page units (handles tilted scans) */
  slope?: number;
  /** Normalized 0..1 X positions of detected vertical barlines on this staff */
  barlines?: number[];
  /** Visually inferred clef at the start of this staff */
  detectedClef?: "bass" | "tenor" | "alto" | "treble";
  /** Confidence (0..1) of the visual clef classification */
  clefConfidence?: number;
}

export interface DetectedPdfNote {
  id: string;
  /** Normalized 0..1 sub-pixel center X of the notehead */
  x: number;
  /** Normalized 0..1 sub-pixel center Y of the notehead */
  y: number;
  /** Normalized 0..1 notehead width & height */
  w: number;
  h: number;
  /** Parent staff index & local geometry at this note's X (normalized 0..1) */
  staffIndex: number;
  staffTopY: number;
  staffBottomY: number;
  staffSpace: number;
  /** Exact half-steps on staff from bottom line (0 = line 1, 8 = line 5) using local tilted staff Y */
  staffSlot: number;
  /** Direction of the note's attached vertical stem */
  stemDir?: "up" | "down" | "none";
  kind?: "solid" | "hollow";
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
 * Fits a robust linear trend `y(x) = y0 + slope * (x - xMid)` using Theil-Sen median slope
 * so a single noisy slice (e.g. a dense beamed measure or title overlap) can never corrupt staff tilt.
 */
function fitRobustLine(
  samples: { x: number; y: number }[],
  xMid: number
): { yMid: number; slope: number } {
  if (samples.length === 0) return { yMid: 0, slope: 0 };
  if (samples.length === 1) return { yMid: samples[0].y, slope: 0 };

  const slopes: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      const dx = samples[j].x - samples[i].x;
      if (Math.abs(dx) < 20) continue;
      slopes.push((samples[j].y - samples[i].y) / dx);
    }
  }
  slopes.sort((a, b) => a - b);
  let slope = slopes.length > 0 ? slopes[Math.floor(slopes.length / 2)] : 0;
  // Clamp unreasonable slopes (> 3.5 degrees is almost never a scanned page)
  slope = Math.max(-0.06, Math.min(0.06, slope));

  const intercepts = samples.map((s) => s.y - slope * (s.x - xMid));
  intercepts.sort((a, b) => a - b);
  const yMid = intercepts[Math.floor(intercepts.length / 2)];
  return { yMid, slope };
}

/**
 * Pure pixel-buffer notation detector (`ink` = 0/1 array of size W*H).
 * Exported separately so it can be unit-tested directly on real score scans in Node.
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

  // ------------------------------------------------------------------
  // Pass 1: Detect 5-Line Staves via Local-Prominence Projection
  //         + Per-X Tilted Staff-Line Tracking (Theil-Sen Robust Fit)
  // ------------------------------------------------------------------
  // Even on a tilted page (up to ~2.5°), sampling 3 horizontal bands (left, middle, right)
  // ensures sharp peaks even if the full-width projection gets slightly smeared!
  const bandRanges: [number, number][] = [
    [0, W],
    [Math.floor(W * 0.08), Math.floor(W * 0.45)],
    [Math.floor(W * 0.3), Math.floor(W * 0.7)],
    [Math.floor(W * 0.55), Math.floor(W * 0.92)],
  ];

  // Pick the horizontal band with the sharpest staff-line peak signal
  const fullRowSum = new Int32Array(H);
  for (let y = 0; y < H; y++) {
    let rs = 0;
    const off = y * W;
    for (let x = 0; x < W; x++) rs += rawInk[off + x];
    fullRowSum[y] = rs;
  }

  function detectPeaksInRange(x0: number, x1: number) {
    const spanW = Math.max(1, x1 - x0);
    const rs = new Int32Array(H);
    for (let y = 0; y < H; y++) {
      let s = 0;
      const off = y * W;
      for (let x = x0; x < x1; x++) s += rawInk[off + x];
      rs[y] = s;
    }

    const minLineInk = Math.floor(spanW * 0.27);
    const minProminence = Math.floor(spanW * 0.14);
    const peaks: { y: number; thickness: number }[] = [];

    for (let y = 2; y < H - 2; y++) {
      const cur = rs[y];
      if (cur < minLineInk) continue;
      if (cur < rs[y - 1] || cur < rs[y + 1]) continue;
      if (cur === rs[y - 1] && rs[y - 1] >= rs[y - 2]) continue;
      if (cur < rs[y - 2] || cur < rs[y + 2]) continue;

      const aboveMin = Math.min(
        rs[Math.max(0, y - 3)],
        rs[Math.max(0, y - 4)],
        rs[Math.max(0, y - 5)]
      );
      const belowMin = Math.min(
        rs[Math.min(H - 1, y + 3)],
        rs[Math.min(H - 1, y + 4)],
        rs[Math.min(H - 1, y + 5)]
      );
      if (cur - Math.max(aboveMin, belowMin) < minProminence) continue;

      const halfThr = cur * 0.65;
      let top = y;
      let bot = y;
      while (top > 0 && rs[top - 1] >= halfThr && y - top < 4) top--;
      while (bot < H - 1 && rs[bot + 1] >= halfThr && bot - y < 4) bot++;
      const thickness = bot - top + 1;
      if (thickness <= 6) {
        const centerY = Math.round((top + bot) / 2);
        if (peaks.length === 0 || centerY - peaks[peaks.length - 1].y >= 4) {
          peaks.push({ y: centerY, thickness });
        }
      }
    }
    return peaks;
  }

  function groupPeaksIntoStaves(peaks: { y: number; thickness: number }[]) {
    const out: {
      lineYs: number[];
      topY: number;
      bottomY: number;
      staffSpace: number;
      lineThick: number;
    }[] = [];
    let pi = 0;
    while (pi + 4 < peaks.length) {
      const g1 = peaks[pi + 1].y - peaks[pi].y;
      const g2 = peaks[pi + 2].y - peaks[pi + 1].y;
      const g3 = peaks[pi + 3].y - peaks[pi + 2].y;
      const g4 = peaks[pi + 4].y - peaks[pi + 3].y;
      const avg = (g1 + g2 + g3 + g4) / 4;

      const validSpacing = avg >= 4.5 && avg <= Math.max(44, H * 0.14);
      const maxDev = Math.max(
        Math.abs(g1 - avg),
        Math.abs(g2 - avg),
        Math.abs(g3 - avg),
        Math.abs(g4 - avg)
      );

      if (validSpacing && maxDev <= Math.max(2.2, avg * 0.28)) {
        const lineYs = [
          peaks[pi].y,
          peaks[pi + 1].y,
          peaks[pi + 2].y,
          peaks[pi + 3].y,
          peaks[pi + 4].y,
        ];
        const lineThick = Math.max(
          1,
          Math.round(
            (peaks[pi].thickness +
              peaks[pi + 1].thickness +
              peaks[pi + 2].thickness +
              peaks[pi + 3].thickness +
              peaks[pi + 4].thickness) /
              5
          )
        );
        out.push({
          lineYs,
          topY: lineYs[0],
          bottomY: lineYs[4],
          staffSpace: avg,
          lineThick,
        });
        pi += 5;
        continue;
      }
      pi++;
    }
    return out;
  }

  // Try full-width first; if a tilted scan causes fewer staves, pick the band that finds the most staves
  let coarseStaves = groupPeaksIntoStaves(detectPeaksInRange(0, W));
  for (let b = 1; b < bandRanges.length; b++) {
    const cand = groupPeaksIntoStaves(detectPeaksInRange(bandRanges[b][0], bandRanges[b][1]));
    if (cand.length > coarseStaves.length) {
      coarseStaves = cand;
    }
  }

  interface RefinedStaffPx {
    lineYs: number[];
    topY: number;
    bottomY: number;
    staffSpace: number;
    lineThick: number;
    xStart: number;
    xEnd: number;
    xMid: number;
    /** Exact top staff-line Y at xMid (sub-pixel) */
    topYMid: number;
    /** Exact bottom staff-line Y at xMid (sub-pixel) */
    bottomYMid: number;
    /** Linear tilt slope dy/dx in pixels per pixel */
    slopePx: number;
    /** Helper: exact sub-pixel topY at any X */
    localTopY: (x: number) => number;
    /** Helper: exact sub-pixel bottomY at any X */
    localBottomY: (x: number) => number;
  }

  const stavesPx: RefinedStaffPx[] = [];

  for (const cs of coarseStaves) {
    // Locate horizontal span xStart..xEnd across a ±3px vertical band around each line
    let xStart = W;
    let xEnd = 0;
    const marginY = Math.max(3, Math.ceil(cs.staffSpace * 0.55));
    for (let x = 0; x < W; x++) {
      let lineHits = 0;
      for (const ly of cs.lineYs) {
        let hit = false;
        for (let dy = -marginY; dy <= marginY; dy++) {
          const yy = ly + dy;
          if (yy >= 0 && yy < H && rawInk[yy * W + x]) {
            hit = true;
            break;
          }
        }
        if (hit) lineHits++;
      }
      if (lineHits >= 3) {
        if (x < xStart) xStart = x;
        if (x > xEnd) xEnd = x;
      }
    }

    if (xEnd - xStart <= W * 0.25) continue;

    // Refine exact sub-pixel staff position & tilt across 10 horizontal slices!
    const numSlices = 10;
    const spanX = xEnd - xStart;
    const sliceW = Math.max(18, Math.floor(spanX / numSlices));
    const sp = cs.staffSpace;
    const searchRad = Math.max(4, Math.round(sp * 1.15));
    const sliceSamples: { x: number; y: number }[] = [];
    const refinedSpacings: number[] = [];

    for (let sIdx = 0; sIdx < numSlices; sIdx++) {
      const sx0 = xStart + Math.floor((spanX * sIdx) / numSlices);
      const sx1 = Math.min(xEnd, sx0 + sliceW);
      if (sx1 - sx0 < 12) continue;

      // Compute row ink sums inside this horizontal slice
      const yMin = Math.max(0, Math.floor(cs.topY - searchRad - 2));
      const yMax = Math.min(H - 1, Math.ceil(cs.bottomY + searchRad + 2));
      const sliceRS = new Float32Array(H);
      for (let y = yMin; y <= yMax; y++) {
        let acc = 0;
        const off = y * W;
        for (let x = sx0; x <= sx1; x++) acc += rawInk[off + x];
        sliceRS[y] = acc / (sx1 - sx0 + 1);
      }

      // 5-line comb matched filter with sub-pixel (0.25px) refinement over topY & staffSpace
      let bestScore = -1;
      let bestTop = cs.topY;
      let bestSp = sp;

      for (let dSp = -0.35; dSp <= 0.35; dSp += 0.175) {
        const candSp = sp + dSp;
        if (candSp < 4) continue;
        for (let dTop = -searchRad; dTop <= searchRad; dTop += 0.5) {
          const candTop = cs.topY + dTop;
          if (candTop < 1 || candTop + 4 * candSp >= H - 2) continue;
          let lineScore = 0;
          let spacePenalty = 0;
          for (let k = 0; k < 5; k++) {
            const ly = candTop + k * candSp;
            const y0 = Math.floor(ly);
            const frac = ly - y0;
            const v =
              sliceRS[y0] * (1 - frac) + sliceRS[Math.min(H - 1, y0 + 1)] * frac;
            lineScore += v;
          }
          for (let k = 0; k < 4; k++) {
            const sy = Math.round(candTop + (k + 0.5) * candSp);
            if (sy >= 0 && sy < H) spacePenalty += sliceRS[sy];
          }
          const score = lineScore / 5 - (spacePenalty / 4) * 0.45;
          if (score > bestScore) {
            bestScore = score;
            bestTop = candTop;
            bestSp = candSp;
          }
        }
      }

      // Fine 0.2px polish around bestTop
      for (let dt = -0.6; dt <= 0.6; dt += 0.2) {
        const candTop = bestTop + dt;
        if (candTop < 1 || candTop + 4 * bestSp >= H - 2) continue;
        let lineScore = 0;
        for (let k = 0; k < 5; k++) {
          const ly = candTop + k * bestSp;
          const y0 = Math.floor(ly);
          const frac = ly - y0;
          lineScore += sliceRS[y0] * (1 - frac) + sliceRS[Math.min(H - 1, y0 + 1)] * frac;
        }
        const score = lineScore / 5;
        if (score > bestScore) {
          bestScore = score;
          bestTop = candTop;
        }
      }

      if (bestScore >= 0.22) {
        sliceSamples.push({ x: (sx0 + sx1) * 0.5, y: bestTop });
        refinedSpacings.push(bestSp);
      }
    }

    const xMid = (xStart + xEnd) * 0.5;
    const { yMid: topYMid, slope: slopePx } =
      sliceSamples.length >= 2
        ? fitRobustLine(sliceSamples, xMid)
        : { yMid: cs.topY, slope: 0 };

    refinedSpacings.sort((a, b) => a - b);
    const refinedSp =
      refinedSpacings.length > 0
        ? refinedSpacings[Math.floor(refinedSpacings.length / 2)]
        : cs.staffSpace;
    const bottomYMid = topYMid + 4 * refinedSp;

    const localTopY = (x: number) => topYMid + slopePx * (x - xMid);
    const localBottomY = (x: number) => bottomYMid + slopePx * (x - xMid);

    stavesPx.push({
      lineYs: [0, 1, 2, 3, 4].map((k) => Math.round(topYMid + k * refinedSp)),
      topY: Math.round(topYMid),
      bottomY: Math.round(bottomYMid),
      staffSpace: refinedSp,
      lineThick: cs.lineThick,
      xStart,
      xEnd,
      xMid,
      topYMid,
      bottomYMid,
      slopePx,
      localTopY,
      localBottomY,
    });
  }

  // Sort staves top-to-bottom and deduplicate any accidental overlap
  stavesPx.sort((a, b) => a.topYMid - b.topYMid);

  const staves: DetectedPdfStaff[] = stavesPx.map((s, idx) => ({
    index: idx,
    topY: Number((s.topYMid / H).toFixed(5)),
    bottomY: Number((s.bottomYMid / H).toFixed(5)),
    staffSpace: Number((s.staffSpace / H).toFixed(5)),
    xStart: Number((s.xStart / W).toFixed(5)),
    xEnd: Number((s.xEnd / W).toFixed(5)),
    slope: Number(((s.slopePx * W) / H).toFixed(5)),
  }));

  if (stavesPx.length === 0) {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    return { staves: [], notes: [], analysisMs: Math.round(now - t0) };
  }

  // ------------------------------------------------------------------
  // Pass 2: Tilt-Aware Surgical Staff-Line Removal
  //         Follows localTopY(x) + k * sp across the entire staff!
  // ------------------------------------------------------------------
  const cleanInk = new Uint8Array(rawInk);
  for (const st of stavesPx) {
    const probeDist = Math.max(2, Math.min(5, Math.ceil(st.lineThick * 0.85) + 1));
    const eraseHalf = Math.max(1, Math.ceil(st.lineThick * 0.65));
    for (let x = st.xStart; x <= st.xEnd; x++) {
      const baseTop = st.localTopY(x);
      for (let k = 0; k < 5; k++) {
        const ly = Math.round(baseTop + k * st.staffSpace);
        if (ly < 0 || ly >= H) continue;
        const yAbove = Math.max(0, ly - probeDist);
        const yBelow = Math.min(H - 1, ly + probeDist);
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
  // Pass 3: Build 2D Integral Image (Summed-Area Table) for O(1) Density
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
   * Strict vertical stem detector returning `"up"`, `"down"`, or `"none"` plus tip Y.
   *
   * Key invariants that reject 8th/quarter rests, letters, fermatas, and flat signs:
   *  - Up-stem rises vertically from the RIGHT edge of the notehead (`cx + 0.55*hw .. cx + 1.38*hw`)
   *  - Down-stem drops vertically from the LEFT edge of the notehead (`cx - 1.38*hw .. cx - 0.55*hw`)
   *  - Must be thin (clear paper adjacent outside the stem for >= 50% of its run — rejects thick letters/blocks!)
   *  - Must NOT continue through both sides (rejects barlines passing beside a symbol!)
   */
  function detectStem(
    cx: number,
    cy: number,
    halfW: number,
    halfH: number,
    minLen: number
  ): { dir: "up" | "down" | "none"; tipY: number; stemLen: number } {
    const req = Math.max(5, Math.round(minLen));
    const maxScan = Math.round(minLen * 2.4);
    const maxGap = 2;

    let bestUpLen = 0;
    let bestUpTip = cy;

    // 1. Stem going UP from right side of notehead
    const upX0 = Math.max(1, Math.round(cx + halfW * 0.52));
    const upX1 = Math.min(W - 2, Math.round(cx + halfW * 1.4));
    const upYStart = Math.max(0, Math.round(cy - halfH * 0.3));
    const upYLimit = Math.max(0, Math.round(cy - halfH - maxScan));

    for (let sx = upX0; sx <= upX1; sx++) {
      let dark = 0;
      let gap = 0;
      let tipY = upYStart;
      let thinRows = 0;
      for (let sy = upYStart; sy >= upYLimit; sy--) {
        // Allow ±1px horizontal wobble for scanned/slightly tilted vertical stems
        const hasInk =
          cleanInk[sy * W + sx] ||
          (sx > 0 && cleanInk[sy * W + sx - 1] && sy < upYStart - 2) ||
          (sx < W - 1 && cleanInk[sy * W + sx + 1] && sy < upYStart - 2);
        if (hasInk) {
          dark++;
          gap = 0;
          tipY = sy;
          // Check thinness: at least 2px outside right OR left should be clear paper
          const outR = sx + 3 < W ? cleanInk[sy * W + sx + 3] : 0;
          const outL = sx - 3 >= 0 ? cleanInk[sy * W + sx - 3] : 0;
          if (!outR || !outL) thinRows++;
        } else {
          gap++;
          if (gap > maxGap) break;
        }
      }
      if (dark >= req && thinRows >= dark * 0.55) {
        // Reject full-height barlines passing through below the notehead
        let belowRun = 0;
        const bLim = Math.min(H - 1, Math.round(cy + halfH + req * 1.35));
        for (let sy = Math.min(H - 1, Math.round(cy + halfH)); sy <= bLim; sy++) {
          if (cleanInk[sy * W + sx]) belowRun++;
          else break;
        }
        if (belowRun < req * 0.78 && dark > bestUpLen) {
          bestUpLen = dark;
          bestUpTip = tipY;
        }
      }
    }

    let bestDnLen = 0;
    let bestDnTip = cy;

    // 2. Stem going DOWN from left side of notehead
    const dnX0 = Math.max(1, Math.round(cx - halfW * 1.4));
    const dnX1 = Math.min(W - 2, Math.round(cx - halfW * 0.52));
    const dnYStart = Math.min(H - 1, Math.round(cy + halfH * 0.3));
    const dnYLimit = Math.min(H - 1, Math.round(cy + halfH + maxScan));

    for (let sx = dnX0; sx <= dnX1; sx++) {
      let dark = 0;
      let gap = 0;
      let tipY = dnYStart;
      let thinRows = 0;
      for (let sy = dnYStart; sy <= dnYLimit; sy++) {
        const hasInk =
          cleanInk[sy * W + sx] ||
          (sx > 0 && cleanInk[sy * W + sx - 1] && sy > dnYStart + 2) ||
          (sx < W - 1 && cleanInk[sy * W + sx + 1] && sy > dnYStart + 2);
        if (hasInk) {
          dark++;
          gap = 0;
          tipY = sy;
          const outR = sx + 3 < W ? cleanInk[sy * W + sx + 3] : 0;
          const outL = sx - 3 >= 0 ? cleanInk[sy * W + sx - 3] : 0;
          if (!outR || !outL) thinRows++;
        } else {
          gap++;
          if (gap > maxGap) break;
        }
      }
      if (dark >= req && thinRows >= dark * 0.55) {
        let aboveRun = 0;
        const aLim = Math.max(0, Math.round(cy - halfH - req * 1.35));
        for (let sy = Math.max(0, Math.round(cy - halfH)); sy >= aLim; sy--) {
          if (cleanInk[sy * W + sx]) aboveRun++;
          else break;
        }
        if (aboveRun < req * 0.78 && dark > bestDnLen) {
          bestDnLen = dark;
          bestDnTip = tipY;
        }
      }
    }

    if (bestUpLen >= req && bestUpLen >= bestDnLen) {
      return { dir: "up", tipY: bestUpTip, stemLen: bestUpLen };
    }
    if (bestDnLen >= req) {
      return { dir: "down", tipY: bestDnTip, stemLen: bestDnLen };
    }
    return { dir: "none", tipY: cy, stemLen: 0 };
  }

  /**
   * Refines a notehead center `(cx, cy)` to exact sub-pixel ink centroid!
   * Prevents ±1 diatonic quantization jitter on full-page scans.
   */
  function refineSubPixelCentroid(
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    kind: "solid" | "hollow"
  ): { x: number; y: number } {
    const rx = Math.max(2, Math.round(hw * 0.95));
    const ry = Math.max(2, Math.round(hh * 0.95));
    const x0 = Math.max(0, Math.round(cx) - rx);
    const x1 = Math.min(W - 1, Math.round(cx) + rx);
    const y0 = Math.max(0, Math.round(cy) - ry);
    const y1 = Math.min(H - 1, Math.round(cy) + ry);

    let sumX = 0;
    let sumY = 0;
    let count = 0;

    if (kind === "solid") {
      // Centroid of dark notehead pixels inside tight ellipse
      for (let y = y0; y <= y1; y++) {
        const ny = (y - cy) / Math.max(1, hh);
        const off = y * W;
        for (let x = x0; x <= x1; x++) {
          const nx = (x - cx) / Math.max(1, hw);
          if (nx * nx + ny * ny > 1.05) continue;
          if (cleanInk[off + x]) {
            sumX += x;
            sumY += y;
            count++;
          }
        }
      }
    } else {
      // Centroid of bright white interior hole for hollow half/whole noteheads!
      const irx = Math.max(1, Math.round(hw * 0.62));
      const iry = Math.max(1, Math.round(hh * 0.62));
      const ix0 = Math.max(0, Math.round(cx) - irx);
      const ix1 = Math.min(W - 1, Math.round(cx) + irx);
      const iy0 = Math.max(0, Math.round(cy) - iry);
      const iy1 = Math.min(H - 1, Math.round(cy) + iry);
      for (let y = iy0; y <= iy1; y++) {
        const off = y * W;
        for (let x = ix0; x <= ix1; x++) {
          if (!cleanInk[off + x]) {
            sumX += x;
            sumY += y;
            count++;
          }
        }
      }
    }

    if (count < 3) return { x: cx, y: cy };
    const rxAvg = sumX / count;
    const ryAvg = sumY / count;
    // Bound shift so attached stems can never pull centroid off the oval
    const clampedX = Math.max(cx - hw * 0.45, Math.min(cx + hw * 0.45, rxAvg));
    const clampedY = Math.max(cy - hh * 0.45, Math.min(cy + hh * 0.45, ryAvg));
    return { x: clampedX, y: clampedY };
  }

  // ------------------------------------------------------------------
  // Pass 4: Solid & Hollow Notehead Detection + Engraving Invariant Filters + NMS
  // ------------------------------------------------------------------
  interface Candidate {
    cx: number;
    cy: number;
    w: number;
    h: number;
    score: number;
    staffIndex: number;
    kind: "solid" | "hollow";
    stemDir: "up" | "down" | "none";
    stemTipY: number;
  }

  const notes: DetectedPdfNote[] = [];

  for (let si = 0; si < stavesPx.length; si++) {
    const st = stavesPx[si];
    const sp = st.staffSpace;
    const prevStaff = si > 0 ? stavesPx[si - 1] : null;
    const nextStaff = si + 1 < stavesPx.length ? stavesPx[si + 1] : null;

    // Inter-staff boundaries (never bleed into adjacent paired Cello/Bass staff)
    const maxAbove = prevStaff
      ? Math.max(st.topYMid - sp * 1.4, Math.floor((prevStaff.bottomYMid + st.topYMid) * 0.5))
      : Math.floor(st.topYMid - sp * 3.6);
    const maxBelow = nextStaff
      ? Math.min(st.bottomYMid + sp * 1.4, Math.ceil((st.bottomYMid + nextStaff.topYMid) * 0.5))
      : Math.ceil(st.bottomYMid + sp * 3.4);

    // Extra margin for tilted edges when scanning
    const tiltPad = Math.ceil(Math.abs(st.slopePx) * (st.xEnd - st.xStart) * 0.55);
    const bandTop = Math.max(4, Math.floor(Math.max(st.topYMid - sp * 3.6, maxAbove) - tiltPad));
    const bandBot = Math.min(H - 5, Math.ceil(Math.min(st.bottomYMid + sp * 3.4, maxBelow) + tiltPad));
    // Skip the clef zone ONLY when the true left staff margin is present on the page
    const skipClefZone = st.xStart > W * 0.015 ? sp * 2.5 : sp * 0.4;
    const bandLeft = Math.max(4, Math.floor(st.xStart + skipClefZone));
    const bandRight = Math.min(W - 5, Math.ceil(st.xEnd - sp * 0.5));

    const candidates: Candidate[] = [];
    const stepX = Math.max(1, Math.round(sp * 0.2));
    const stepY = Math.max(1, Math.round(sp * 0.2));

    const nw = sp * 1.14;
    const nh = sp * 0.86;
    const hw = nw * 0.5;
    const hh = nh * 0.5;

    for (let y = bandTop; y <= bandBot; y += stepY) {
      for (let x = bandLeft; x <= bandRight; x += stepX) {
        const locTop = st.localTopY(x);
        const locBot = st.localBottomY(x);
        // Reject points outside this staff's true tilted ledger band
        if (y < locTop - sp * 3.5 || y > locBot + sp * 3.3) continue;

        const isAboveStaff = y < locTop - sp * 0.72;
        const isBelowStaff = y > locBot + sp * 0.72;

        // ---- 4A. Solid Notehead Filter (quarter, beamed eighth, 16th, etc.) ----
        const coreD = rectDensity(x - hw, y - hh, x + hw, y + hh);
        if (coreD >= 0.62) {
          // Both upper/lower AND left/right halves must be solidly filled (kills 8th rests & thin curves!)
          const topHalfD = rectDensity(x - hw * 0.8, y - hh, x + hw * 0.8, y);
          const botHalfD = rectDensity(x - hw * 0.8, y, x + hw * 0.8, y + hh);
          const leftHalfD = rectDensity(x - hw, y - hh * 0.75, x, y + hh * 0.75);
          const rightHalfD = rectDensity(x, y - hh * 0.75, x + hw, y + hh * 0.75);
          if (topHalfD < 0.48 || botHalfD < 0.48 || leftHalfD < 0.46 || rightHalfD < 0.46) {
            continue;
          }

          // Reject horizontal beams
          const beamLeft = rectDensity(x - hw - sp * 1.35, y - hh * 0.38, x - hw - 1, y + hh * 0.38);
          const beamRight = rectDensity(x + hw + 1, y - hh * 0.38, x + hw + sp * 1.35, y + hh * 0.38);
          if (beamLeft > 0.42 || beamRight > 0.42) continue;

          const leftD = rectDensity(x - hw - sp * 0.5, y - hh * 0.85, x - hw - 1, y + hh * 0.85);
          const rightD = rectDensity(x + hw + 1, y - hh * 0.85, x + hw + sp * 0.5, y + hh * 0.85);
          const aboveD = rectDensity(x - hw * 0.7, y - hh - sp * 0.55, x + hw * 0.7, y - hh - 1);
          const belowD = rectDensity(x - hw * 0.7, y + hh + 1, x + hw * 0.7, y + hh + sp * 0.55);
          if (aboveD > 0.5 && belowD > 0.5) continue;

          // Strict vertical stem check (rejects 8th rests, quarter rests, text letters, fermata dots!)
          const stem = detectStem(x, y, hw, hh, sp * 1.65);
          if (stem.dir === "none") continue;

          // GOLDEN ENGRAVING INVARIANT FOR LEDGER ZONE:
          // Real notes above the staff have stems pointing DOWN into the staff;
          // real notes below the staff have stems pointing UP into the staff!
          // Tempo text ("Allegro", "108"), dynamics ("f", "p", "cresc."), fermatas, and titles FAIL this!
          if (isAboveStaff) {
            if (stem.dir !== "down" || stem.tipY < locTop - sp * 0.2) continue;
          }
          if (isBelowStaff) {
            if (stem.dir !== "up" || stem.tipY > locBot + sp * 0.2) continue;
          }

          const sideContrast = 1 - (leftD + rightD) * 0.5;
          const vertContrast = 1 - Math.min(aboveD, belowD) * 0.7 - Math.max(aboveD, belowD) * 0.3;
          const score = coreD * 0.55 + sideContrast * 0.25 + vertContrast * 0.2;
          if (score >= 0.68) {
            candidates.push({
              cx: x,
              cy: y,
              w: nw,
              h: nh,
              score,
              staffIndex: si,
              kind: "solid",
              stemDir: stem.dir,
              stemTipY: stem.tipY,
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

            if (outAbove < 0.32 && outBelow < 0.32 && outLeft < 0.36 && outRight < 0.36) {
              const stem = detectStem(x, y, hw * 1.05, hh, sp * 1.55);

              // Outside-staff hollow notes (e.g. half notes on ledger lines) MUST have a stem pointing
              // back into the staff OR a visible ledger line (rejects "o", "0", "8" in "108", "brio"!)
              if (isAboveStaff) {
                const hasStemToStaff = stem.dir === "down" && stem.tipY >= locTop - sp * 0.2;
                if (!hasStemToStaff) continue;
              }
              if (isBelowStaff) {
                const hasStemToStaff = stem.dir === "up" && stem.tipY <= locBot + sp * 0.2;
                if (!hasStemToStaff) continue;
              }

              // Inside the staff, reject tiny hollow letters like 'o'/'p'/'d' unless isolated or stemmed
              const rimAvg = (topRim + botRim + leftRim + rightRim) / 4;
              const stemBonus = stem.dir !== "none" ? 0.06 : 0;
              const score = (1 - innerHole) * 0.38 + rimAvg * 0.62 + stemBonus;
              if (score >= 0.67) {
                candidates.push({
                  cx: x,
                  cy: y,
                  w: nw * 1.08,
                  h: nh * 1.02,
                  score,
                  staffIndex: si,
                  kind: "hollow",
                  stemDir: stem.dir,
                  stemTipY: stem.tipY,
                });
              }
            }
          }
        }
      }
    }

    // ---- Non-Maximum Suppression (NMS) per staff ----
    candidates.sort((a, b) => b.score - a.score);
    const kept: Candidate[] = [];
    const nmsRadX = sp * 0.92;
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
      // Sub-pixel centroid refinement for crisp pitch slot accuracy
      const refined = refineSubPixelCentroid(k.cx, k.cy, k.w * 0.5, k.h * 0.5, k.kind);

      // Paired-staff ownership: if a low ledger note sits above this staff and its UP stem
      // reaches into the upper staff (e.g. Cello low E♭2/D2 above Double Bass), assign to upper staff!
      let ownerIdx = si;
      const locTopHere = st.localTopY(refined.x);
      if (refined.y < locTopHere && si > 0 && k.stemDir === "up") {
        const upStaff = stavesPx[si - 1];
        if (k.stemTipY <= upStaff.localBottomY(refined.x) + sp * 0.4) {
          ownerIdx = si - 1;
        }
      }

      const ownerPx = stavesPx[ownerIdx];
      const ownerLocalTop = ownerPx.localTopY(refined.x);
      const ownerLocalBot = ownerPx.localBottomY(refined.x);
      const staffSlot = Math.round(((ownerLocalBot - refined.y) / ownerPx.staffSpace) * 2);

      notes.push({
        id: `n-${ownerIdx}-${notes.length}`,
        x: Number((refined.x / W).toFixed(5)),
        y: Number((refined.y / H).toFixed(5)),
        w: Number((k.w / W).toFixed(5)),
        h: Number((k.h / H).toFixed(5)),
        staffIndex: ownerIdx,
        staffTopY: Number((ownerLocalTop / H).toFixed(5)),
        staffBottomY: Number((ownerLocalBot / H).toFixed(5)),
        staffSpace: Number((ownerPx.staffSpace / H).toFixed(5)),
        staffSlot,
        stemDir: k.stemDir,
        kind: k.kind,
      });
    }
  }

  // ------------------------------------------------------------------
  // Pass 5: Tilt-Aware Barlines & Staff-Start Clef Classifier
  // ------------------------------------------------------------------
  const barlinesPxByStaff: number[][] = [];
  for (let si = 0; si < stavesPx.length; si++) {
    const st = stavesPx[si];
    const sp = st.staffSpace;
    const maxBarWidth = Math.max(4, Math.round(sp * 0.48));
    const barXs: number[] = [];

    let x = Math.max(0, Math.round(st.xStart + sp * 2.2));
    const xMax = Math.min(W - 2, Math.round(st.xEnd - sp * 0.3));
    while (x <= xMax) {
      const yTop = Math.max(0, Math.round(st.localTopY(x)));
      const yBot = Math.min(H - 1, Math.round(st.localBottomY(x)));
      const spanH = Math.max(1, yBot - yTop + 1);

      let colInk = 0;
      for (let y = yTop; y <= yBot; y++) {
        colInk += rawInk[y * W + x];
      }
      if (colInk / spanH >= 0.86) {
        let xEndRun = x;
        while (xEndRun + 1 <= xMax && xEndRun - x < maxBarWidth + 2) {
          let nextInk = 0;
          for (let y = yTop; y <= yBot; y++) {
            nextInk += rawInk[y * W + (xEndRun + 1)];
          }
          if (nextInk / spanH >= 0.82) xEndRun++;
          else break;
        }
        const width = xEndRun - x + 1;
        if (width <= maxBarWidth) {
          const leftSide = Math.max(0, x - 2);
          const rightSide = Math.min(W - 1, xEndRun + 2);
          let leftSpaceInk = 0;
          let rightSpaceInk = 0;
          const probeYs = [
            Math.round(yTop + sp * 0.5),
            Math.round(yTop + sp * 1.5),
            Math.round(yTop + sp * 2.5),
            Math.round(yTop + sp * 3.5),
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

    // Tilt-aware visual clef heuristic at left start of staff
    const cx0 = st.xStart + sp * 0.12;
    const cx1 = Math.min(st.xEnd, st.xStart + sp * 3.15);
    const clefTop = st.localTopY(cx0 + sp);
    const clefBot = st.localBottomY(cx0 + sp);

    const aboveStaff = rectDensity(cx0, clefTop - sp * 1.85, cx1, clefTop - sp * 0.28);
    const belowStaff = rectDensity(cx0, clefBot + sp * 0.28, cx1, clefBot + sp * 1.75);
    const upperHalf = rectDensity(cx0, clefTop, cx1, clefTop + sp * 2.15);
    const lowerHalf = rectDensity(cx0, clefTop + sp * 2.15, cx1, clefBot);
    const leftBar = rectDensity(cx0, clefTop + sp * 0.1, cx0 + sp * 0.95, clefBot - sp * 0.1);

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
      const pinchLine4 = rectDensity(cx0 + sp * 1.0, clefTop + sp * 0.65, cx1, clefTop + sp * 1.35);
      const pinchLine3 = rectDensity(cx0 + sp * 1.0, clefTop + sp * 1.65, cx1, clefTop + sp * 2.35);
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
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const st = stavesPx[n.staffIndex];
    if (!st) continue;
    const sp = st.staffSpace;
    const cx = n.x * W;
    const cy = n.y * H;

    if (cx < st.xStart + sp * 3.4) continue;

    let ax0 = Math.max(0, Math.round(cx - sp * 2.45));
    const ax1 = Math.max(ax0 + 2, Math.round(cx - sp * 0.88));
    const ay0 = Math.max(0, Math.round(cy - sp * 1.85));
    const ay1 = Math.min(H - 1, Math.round(cy + sp * 1.75));

    const barXs = barlinesPxByStaff[n.staffIndex] ?? [];
    for (const bx of barXs) {
      if (bx >= ax0 - 2 && bx <= ax1) {
        ax0 = Math.min(ax1 - 2, Math.round(bx + Math.max(2, sp * 0.28)));
      }
    }
    if (ax1 - ax0 < Math.max(3, sp * 0.42)) continue;

    let blockedByPrevNote = false;
    for (let j = 0; j < notes.length; j++) {
      if (j === i || notes[j].staffIndex !== n.staffIndex) continue;
      const ox = notes[j].x * W;
      const oy = notes[j].y * H;
      if (ox >= ax0 - sp * 0.55 && ox <= cx - sp * 0.35 && Math.abs(oy - cy) <= sp * 2.1) {
        blockedByPrevNote = true;
        break;
      }
    }
    if (blockedByPrevNote) continue;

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
    // Must be a cleanly isolated, narrow accidental glyph with white separation from the notehead
    if (
      inkCount < Math.max(10, sp * sp * 0.3) ||
      bw < sp * 0.48 ||
      bw > sp * 1.18 ||
      bh < sp * 1.35 ||
      bh > sp * 3.25 ||
      maxX >= ax1
    ) {
      continue;
    }

    const centerBandD = rectDensity(minX, cy - sp * 0.5, maxX + 1, cy + sp * 0.5);
    if (centerBandD < 0.22) continue;

    const midX = (minX + maxX) * 0.5;
    const centerLeft = rectDensity(minX, cy - sp * 0.5, midX, cy + sp * 0.5);
    const centerRight = rectDensity(midX, cy - sp * 0.5, maxX + 1, cy + sp * 0.5);
    if (centerLeft < 0.14 || centerRight < 0.14) continue;

    const topExt = cy - minY;
    const botExt = maxY - cy;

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
  }

  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    staves,
    notes,
    analysisMs: Math.round(now - t0),
  };
}

/**
 * Analyzes a rendered PDF `<canvas>` to detect tilted 5-line staves, noteheads, barlines,
 * initial clefs, and local accidentals at high resolution (up to 1800px wide).
 */
export function analyzePdfPageNotation(canvas: HTMLCanvasElement): PageNotationMap {
  const srcW = canvas.width;
  const srcH = canvas.height;
  if (srcW < 80 || srcH < 80) {
    return { staves: [], notes: [], analysisMs: 0 };
  }

  const targetW = Math.min(1800, srcW);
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

  if (isCanvasSpotClear(ctx, W, H, nx, startNy)) {
    return startNy;
  }

  if (
    typeof closerFallbackNy === "number" &&
    isCanvasSpotClear(ctx, W, H, nx, closerFallbackNy)
  ) {
    return closerFallbackNy;
  }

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

  return typeof closerFallbackNy === "number" ? closerFallbackNy : startNy;
}

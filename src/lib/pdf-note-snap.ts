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
  /** Key signature read from the ♯/♭ glyphs after the clef (circle of fifths, -7..7) */
  detectedKeyFifths?: number;
  /** Confidence (0..1) of the key-signature reading */
  keyConfidence?: number;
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

  // Estimate the page's global skew first: scanned pages are routinely tilted 0.5–2°, which smears
  // a horizontal projection so badly that no staff line survives as a peak. We pick the shear that
  // makes the row projection sharpest (max sum of squares), coarse-to-fine over ±3°.
  function estimateSkew(): number {
    const x0 = Math.floor(W * 0.08);
    const x1 = Math.floor(W * 0.92);
    const xc = (x0 + x1) * 0.5;
    const colStep = 2;
    const sharpness = (slope: number) => {
      const rs = new Float64Array(H + 400);
      const pad = 200;
      for (let x = x0; x < x1; x += colStep) {
        const off = Math.round(slope * (x - xc));
        for (let y = 0; y < H; y++) {
          if (rawInk[y * W + x]) rs[y - off + pad] += 1;
        }
      }
      let sum = 0;
      for (let i = 0; i < rs.length; i++) sum += rs[i] * rs[i];
      return sum;
    };
    let best = 0;
    let bestScore = sharpness(0);
    for (let deg = -3; deg <= 3.001; deg += 0.25) {
      if (Math.abs(deg) < 1e-6) continue;
      const sl = Math.tan((deg * Math.PI) / 180);
      const sc = sharpness(sl);
      if (sc > bestScore) {
        bestScore = sc;
        best = sl;
      }
    }
    const center = best;
    for (let d = -0.2; d <= 0.2001; d += 0.04) {
      if (Math.abs(d) < 1e-6) continue;
      const sl = center + Math.tan((d * Math.PI) / 180);
      const sc = sharpness(sl);
      if (sc > bestScore) {
        bestScore = sc;
        best = sl;
      }
    }
    return best;
  }
  const globalSlope = estimateSkew();
  const shearCx = W * 0.5;
  /** Row offset of the staff line at column x relative to the page centre column. */
  const shearOff = (x: number) => Math.round(globalSlope * (x - shearCx));

  function detectPeaksInRange(x0: number, x1: number) {
    const spanW = Math.max(1, x1 - x0);
    const rs = new Int32Array(H);
    for (let x = x0; x < x1; x++) {
      const off = shearOff(x);
      for (let y = 0; y < H; y++) {
        const yy = y + off;
        if (yy >= 0 && yy < H && rawInk[yy * W + x]) rs[y]++;
      }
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
      const so = shearOff(x);
      for (const ly of cs.lineYs) {
        let hit = false;
        for (let dy = -marginY; dy <= marginY; dy++) {
          const yy = ly + so + dy;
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

      // Compute row ink sums inside this horizontal slice (centred on the skew-predicted staff position)
      const sliceShift = shearOff((sx0 + sx1) * 0.5);
      const csTop = cs.topY + sliceShift;
      const yMin = Math.max(0, Math.floor(csTop - searchRad - 2));
      const yMax = Math.min(H - 1, Math.ceil(cs.bottomY + sliceShift + searchRad + 2));
      const sliceRS = new Float32Array(H);
      for (let y = yMin; y <= yMax; y++) {
        let acc = 0;
        const off = y * W;
        for (let x = sx0; x <= sx1; x++) acc += rawInk[off + x];
        sliceRS[y] = acc / (sx1 - sx0 + 1);
      }

      // 5-line comb matched filter with sub-pixel (0.25px) refinement over topY & staffSpace
      let bestScore = -1;
      let bestTop = csTop;
      let bestSp = sp;

      for (let dSp = -0.35; dSp <= 0.35; dSp += 0.175) {
        const candSp = sp + dSp;
        if (candSp < 4) continue;
        for (let dTop = -searchRad; dTop <= searchRad; dTop += 0.5) {
          const candTop = csTop + dTop;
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
        : { yMid: cs.topY + shearOff(xMid), slope: globalSlope };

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
  /**
   * Longest vertical ink run (gaps ≤ 1px) in columns [xa, xb], starting at yStart and walking
   * `dir` (-1 = up, +1 = down) for at most maxLen px. Used to tell stems/accidental strokes apart.
   */
  function strokeRun(xa: number, xb: number, yStart: number, dir: -1 | 1, maxLen: number): number {
    const c0 = Math.max(0, Math.round(xa));
    const c1 = Math.min(W - 1, Math.round(xb));
    const y0 = Math.round(yStart);
    let best = 0;
    for (let x = c0; x <= c1; x++) {
      let run = 0;
      let gap = 0;
      for (let k = 0; k <= maxLen; k++) {
        const y = y0 + dir * k;
        if (y < 0 || y >= H) break;
        if (cleanInk[y * W + x]) {
          run = k + 1;
          gap = 0;
        } else if (++gap > 1) break;
      }
      if (run > best) best = run;
    }
    return best;
  }

  interface VStroke {
    x0: number;
    x1: number;
    top: number;
    bottom: number;
  }
  /**
   * Vertical strokes in columns [xa, xb]: for each column, the longest ink run (gaps ≤ 1px, raw ink so
   * staff lines never cut a stroke) that passes through rows [ya, yb] and is at least minLen tall.
   * Adjacent stroke columns are merged into one stroke.
   */
  function findStrokes(xa: number, xb: number, ya: number, yb: number, minLen: number, maxLen: number): VStroke[] {
    const c0 = Math.max(0, Math.round(xa));
    const c1 = Math.min(W - 1, Math.round(xb));
    const r0 = Math.max(0, Math.round(ya));
    const r1 = Math.min(H - 1, Math.round(yb));
    const cols: { x: number; top: number; bottom: number }[] = [];
    for (let x = c0; x <= c1; x++) {
      let bestTop = 0;
      let bestBot = -1;
      let y = r0;
      while (y <= r1) {
        if (!rawInk[y * W + x]) {
          y++;
          continue;
        }
        let top = y;
        let gap = 0;
        for (let yy = y - 1; yy >= 0 && y - yy <= maxLen; yy--) {
          if (rawInk[yy * W + x]) {
            top = yy;
            gap = 0;
          } else if (++gap > 1) break;
        }
        let bot = y;
        gap = 0;
        for (let yy = y + 1; yy < H && yy - top <= maxLen; yy++) {
          if (rawInk[yy * W + x]) {
            bot = yy;
            gap = 0;
          } else if (++gap > 1) break;
        }
        if (bot - top > bestBot - bestTop) {
          bestTop = top;
          bestBot = bot;
        }
        y = bot + 2;
      }
      const len = bestBot - bestTop + 1;
      // Only count a column whose run is a thin stroke (not the middle of a filled blob)
      if (len >= minLen && len <= maxLen) cols.push({ x, top: bestTop, bottom: bestBot });
    }
    const out: VStroke[] = [];
    for (const c of cols) {
      const last = out[out.length - 1];
      if (last && c.x - last.x1 <= 1) {
        last.x1 = c.x;
        last.top = Math.min(last.top, c.top);
        last.bottom = Math.max(last.bottom, c.bottom);
      } else out.push({ x0: c.x, x1: c.x, top: c.top, bottom: c.bottom });
    }
    return out;
  }

  /**
   * Reads an accidental whose ink ends at xRight, for a note centred at cy.
   *  ♯ = two strokes of similar height both crossing the note line
   *  ♮ = two strokes, the left one higher and the right one lower
   *  ♭ = one stroke rising well above the note with a bowl on its lower right
   */
  function readAccidental(
    xLeft: number,
    xRight: number,
    cy: number,
    sp: number
  ): { kind: "sharp" | "flat" | "natural"; conf: number } | null {
    const strokes = findStrokes(xLeft, xRight, cy - sp * 0.55, cy + sp * 0.55, sp * 1.25, sp * 3.6);
    if (strokes.length === 0) return null;
    const rightmost = strokes[strokes.length - 1];
    const glyph = strokes.filter((st) => st.x0 >= rightmost.x1 - sp * 1.15);
    // A stroke wider than a glyph (a beam or smudge) leaves nothing to read
    if (glyph.length === 0) return null;
    const cxOf = (st: VStroke) => (st.x0 + st.x1) * 0.5;
    if (glyph.length >= 2) {
      const a = glyph[glyph.length - 2];
      const b = glyph[glyph.length - 1];
      const dx = cxOf(b) - cxOf(a);
      if (dx < sp * 0.22 || dx > sp * 1.05) return null;
      const topDiff = b.top - a.top;
      const botDiff = b.bottom - a.bottom;
      // ♮: left stroke clearly higher AND right stroke lower (crossbars blur the exact ends)
      if (topDiff >= sp * 0.35 && botDiff >= sp * 0.15 && topDiff + botDiff >= sp * 0.75)
        return { kind: "natural", conf: 0.84 };
      const crosses = (st: VStroke) => st.top < cy - sp * 0.6 && st.bottom > cy + sp * 0.6;
      if (crosses(a) && crosses(b) && topDiff < sp * 0.35) return { kind: "sharp", conf: 0.86 };
      return null;
    }
    const st = glyph[0];
    const width = st.x1 - st.x0 + 1;
    // Blurred sharp: both strokes merged into one wide bar crossing the note
    if (width >= sp * 0.45 && st.top < cy - sp * 0.8 && st.bottom > cy + sp * 0.8) return { kind: "sharp", conf: 0.7 };
    if (st.top < cy - sp * 0.85 && st.bottom <= cy + sp * 1.0 && st.bottom >= cy + sp * 0.05) {
      const bowl = rectDensity(st.x1 + 1, cy - sp * 0.4, st.x1 + sp * 0.7, st.bottom - sp * 0.05);
      if (bowl >= 0.16) return { kind: "flat", conf: 0.82 };
    }
    return null;
  }

  /** True when a thick band continues diagonally away from (x, y) on either side: a slanted beam. */
  function onSlantedBeam(x: number, y: number, hw: number, sp: number): boolean {
    const bh = sp * 0.18;
    for (const side of [-1, 1]) {
      for (const slope of [-0.55, -0.3, 0.3, 0.55]) {
        let hits = 0;
        for (const d of [0.75, 1.15, 1.55]) {
          const bx = x + side * (hw + d * sp);
          const by = y + side * slope * (hw + d * sp);
          if (rectDensity(bx - sp * 0.15, by - bh, bx + sp * 0.15, by + bh) > 0.62) hits++;
        }
        if (hits === 3) return true;
      }
    }
    return false;
  }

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

          // A notehead has a stem on ONE side only. Long vertical strokes in both halves of the box
          // mean a sharp, natural or key-signature glyph (blurred scans fill their middle in).
          const strokeMin = hh + sp * 0.6;
          const strokeMax = Math.round(sp * 2.4);
          const leftStroke = Math.max(
            strokeRun(x - hw - sp * 0.1, x - sp * 0.12, y, -1, strokeMax),
            strokeRun(x - hw - sp * 0.1, x - sp * 0.12, y, 1, strokeMax)
          );
          const rightStroke = Math.max(
            strokeRun(x + sp * 0.12, x + hw + sp * 0.1, y, -1, strokeMax),
            strokeRun(x + sp * 0.12, x + hw + sp * 0.1, y, 1, strokeMax)
          );
          if (leftStroke >= strokeMin && rightStroke >= strokeMin) continue;

          // Slanted beams (horizontal ones are caught above)
          if (onSlantedBeam(x, y, hw, sp)) continue;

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
  // A stem joining a notehead to a beam can span the whole staff just like a
  // barline (beamed eighths do). A barline stops at the outer staff lines or
  // runs on into the next staff of its system; a stem pokes out a little way
  // to its beam or notehead and stops.
  const inkRun = (x0: number, x1: number, yFrom: number, dir: 1 | -1, limit: number) => {
    let run = 0;
    let gap = 0;
    for (let k = 1; k <= limit; k++) {
      const y = yFrom + dir * k;
      if (y < 0 || y >= H) break;
      let dark = false;
      for (let x = Math.max(0, x0 - 1); x <= Math.min(W - 1, x1 + 1) && !dark; x++) {
        if (rawInk[y * W + x]) dark = true;
      }
      if (dark) {
        run = k;
        gap = 0;
      } else if (++gap > 1) break;
    }
    return run;
  };
  const isStemThrough = (si: number, x0: number, x1: number, yTop: number, yBot: number, sp: number) => {
    const xm = Math.round((x0 + x1) / 2);
    const reach = Math.round(sp * 4);
    const poke = sp * 0.85;
    const up = inkRun(x0, x1, yTop, -1, reach);
    const down = inkRun(x0, x1, yBot, 1, reach);
    if (up < poke && down < poke) return false;
    // Longer than any stem: a line running on through the gap between staves
    if (up >= reach - 1 || down >= reach - 1) return false;
    // Runs on into a neighbouring staff: a barline connecting the system
    const above = si > 0 ? stavesPx[si - 1] : null;
    const below = si + 1 < stavesPx.length ? stavesPx[si + 1] : null;
    if (up >= poke && above && yTop - up <= above.localBottomY(xm) + 2) return false;
    if (down >= poke && below && yBot + down >= below.localTopY(xm) - 2) return false;
    return true;
  };
  // A barline fills the outer spaces right up to the top and bottom lines; a
  // half-note stem standing on the bottom line stops half a space short of the top
  const reachesOuterLines = (x0: number, x1: number, yTop: number, yBot: number, sp: number) => {
    const filled = (ya: number, yb: number) => {
      let ink = 0;
      let n = 0;
      for (let y = Math.max(0, ya); y <= Math.min(H - 1, yb); y++) {
        n++;
        for (let x = x0; x <= x1; x++) {
          if (rawInk[y * W + x]) {
            ink++;
            break;
          }
        }
      }
      return n > 0 && ink / n >= 0.9;
    };
    const d0 = Math.max(1, Math.round(sp * 0.12));
    const d1 = Math.max(d0 + 1, Math.round(sp * 0.45));
    return filled(yTop + d0, yTop + d1) && filled(yBot - d1, yBot - d0);
  };
  // A filled notehead on one side of the line makes it a stem. A slur or a beam lying on a
  // staff line is thinner, or runs past on both sides
  const headBeside = (x0: number, x1: number, yTop: number, yBot: number, sp: number) => {
    const w = Math.max(3, Math.round(sp * 0.7));
    const h = Math.max(3, Math.round(sp * 0.62));
    const solid = (xa: number) => {
      for (let y = Math.max(0, Math.round(yTop - sp * 0.5)); y + h <= Math.min(H, yBot + sp * 0.5); y++) {
        let ink = 0;
        for (let yy = y; yy < y + h; yy++) for (let x = xa; x < xa + w; x++) ink += rawInk[yy * W + x] ?? 0;
        if (ink / (w * h) >= 0.88) return true;
      }
      return false;
    };
    return solid(x0 - 1 - w) !== solid(x1 + 2);
  };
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
          let leftOfEdge = 0;
          let rightOfEdge = 0;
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
              // A line that leans a little on the page is beside its own column on some rows:
              // look past its edge there, not past the column's
              const row = py * W;
              let a = x;
              let b = xEndRun;
              while (a > 0 && b - a < maxBarWidth && rawInk[row + a - 1]) a--;
              while (b < W - 1 && b - a < maxBarWidth && rawInk[row + b + 1]) b++;
              const leans = b - a + 1 <= Math.min(maxBarWidth, width + 3);
              leftOfEdge += cleanInk[row + (leans ? Math.max(0, a - 2) : leftSide)];
              rightOfEdge += cleanInk[row + (leans ? Math.min(W - 1, b + 2) : rightSide)];
            }
          }
          // Clear paper on both sides (one slur or tie crossing allowed per side):
          // a stem has its notehead beside it, a time signature its digits
          if (
            ((leftSpaceInk <= 1 && rightSpaceInk <= 1) ||
              (leftOfEdge <= 1 && rightOfEdge <= 1 && !headBeside(x, xEndRun, yTop, yBot, sp))) &&
            reachesOuterLines(x, xEndRun, yTop, yBot, sp) &&
            !isStemThrough(si, x, xEndRun, yTop, yBot, sp)
          ) {
            barXs.push((x + xEndRun) * 0.5);
            x = xEndRun + Math.max(4, Math.round(sp * 1.1));
            continue;
          }
        }
        // The thick line of a repeat sign or a final barline, with its thin one beside it
        let thickEnd = xEndRun;
        const full = (cx: number) => {
          let ink = 0;
          for (let y = yTop; y <= yBot; y++) ink += rawInk[y * W + cx];
          return ink / spanH >= 0.86;
        };
        while (thickEnd + 1 <= xMax && thickEnd - x < sp * 1.2 && full(thickEnd + 1)) thickEnd++;
        const thick = thickEnd - x + 1;
        if (thick >= sp * 0.4 && thick <= sp * 1.1 && reachesOuterLines(x, thickEnd, yTop, yBot, sp)) {
          const thinNear = (from: number, dir: 1 | -1) => {
            let clear = false;
            for (let k = 1; k <= Math.round(sp * 0.9); k++) {
              const on = full(from + dir * k);
              if (on && clear) return true;
              if (!on) clear = true;
            }
            return false;
          };
          if (thinNear(thickEnd, 1) || thinNear(x, -1)) {
            const last = barXs[barXs.length - 1];
            if (last === undefined || x - last > sp * 1.5) barXs.push((x + thickEnd) * 0.5);
            x = thickEnd + Math.max(4, Math.round(sp * 1.1));
            continue;
          }
        }
        x = xEndRun + 1;
        continue;
      }
      x++;
    }

    // The stem of a worn half note can look like a barline, but it is much thinner than its neighbours
    const thickness = barXs.map((bx) => {
      const yTop = st.localTopY(bx);
      const widths: number[] = [];
      for (let y = Math.round(yTop + sp * 0.25); y < st.localBottomY(bx); y += 2) {
        if (cleanInk[y * W + Math.round(bx)] === 0) continue;
        let a = Math.round(bx);
        let b = a;
        while (a > 0 && b - a < sp && rawInk[y * W + a - 1]) a--;
        while (b < W - 1 && b - a < sp && rawInk[y * W + b + 1]) b++;
        widths.push(b - a + 1);
      }
      widths.sort((a, b) => a - b);
      return widths[widths.length >> 1] ?? 0;
    });
    // Wider than any barline: a stem measured along its beams
    const lines = thickness.filter((t) => t > 0 && t <= maxBarWidth).sort((a, b) => a - b);
    const usual = lines[lines.length >> 1] ?? 0;
    if (usual >= 3 && lines.length >= 4) {
      for (let i = barXs.length - 1; i >= 0; i--) {
        if (thickness[i] > 0 && thickness[i] <= usual * 0.5) barXs.splice(i, 1);
      }
    }

    barlinesPxByStaff.push(barXs);
    staves[si].barlines = barXs.map((bx) => Number((bx / W).toFixed(5)));

    // ---- Clef: read from the glyph's vertical extent (staff lines removed) ----
    // Skip an initial system barline/brace if the staff starts with one.
    let cx0 = Math.round(st.xStart + sp * 0.1);
    for (let k = 0; k < Math.round(sp * 0.8); k++) {
      const yT = Math.round(st.localTopY(cx0));
      const yB = Math.round(st.localBottomY(cx0));
      let ink = 0;
      for (let y = yT; y <= yB; y++) ink += rawInk[y * W + cx0];
      if (ink / Math.max(1, yB - yT + 1) >= 0.85) cx0++;
      else break;
    }
    // The clef ends at the first clear vertical gap (≥ 0.3 sp) after some ink.
    const bandTopAt = (x: number) => Math.round(st.localTopY(x) - sp * 2.4);
    const bandBotAt = (x: number) => Math.round(st.localBottomY(x) + sp * 2.2);
    let clefEnd = Math.round(st.xStart + sp * 3.6);
    {
      let seen = 0;
      let blank = 0;
      for (let x = cx0; x < Math.min(st.xEnd, st.xStart + sp * 5); x++) {
        let ink = 0;
        for (let y = Math.max(0, bandTopAt(x)); y <= Math.min(H - 1, bandBotAt(x)); y++) ink += cleanInk[y * W + x];
        if (ink >= 2) {
          seen++;
          blank = 0;
        } else if (seen >= sp * 0.9 && ++blank >= sp * 0.3) {
          clefEnd = x - blank;
          break;
        }
      }
    }
    staves[si].detectedClef = undefined;
    staves[si].clefConfidence = 0;
    {
      const x0c = cx0;
      const x1c = Math.max(x0c + 3, Math.min(clefEnd, Math.round(st.xStart + sp * 4)));
      const refTop = st.localTopY((x0c + x1c) * 0.5);
      const minRowInk = Math.max(2, Math.round((x1c - x0c) * 0.06));
      let runTop = -1;
      let runBot = -1;
      let bestTop = 0;
      let bestBot = -1;
      let gapRows = 0;
      const yStart = Math.max(0, Math.round(refTop - sp * 2.6));
      const yEnd = Math.min(H - 1, Math.round(refTop + sp * 6.6));
      for (let y = yStart; y <= yEnd; y++) {
        let ink = 0;
        for (let x = x0c; x <= x1c; x++) ink += cleanInk[y * W + x];
        if (ink >= minRowInk) {
          if (runTop < 0) runTop = y;
          runBot = y;
          gapRows = 0;
        } else if (runTop >= 0 && ++gapRows > Math.max(2, sp * 0.3)) {
          if (runBot - runTop > bestBot - bestTop) {
            bestTop = runTop;
            bestBot = runBot;
          }
          runTop = -1;
          gapRows = 0;
        }
      }
      if (runTop >= 0 && runBot - runTop > bestBot - bestTop) {
        bestTop = runTop;
        bestBot = runBot;
      }
      if (bestBot > bestTop) {
        const top = (bestTop - refTop) / sp; // in staff spaces from the top line
        const bot = (bestBot - refTop) / sp;
        const span = bot - top;
        const centre = (top + bot) / 2;
        if (top <= -0.7 && bot >= 4.5 && span >= 5.6) {
          staves[si].detectedClef = "treble";
          staves[si].clefConfidence = 0.9;
        } else if (span >= 2.2 && span <= 3.7 && top >= -0.7 && top <= 0.6 && bot <= 3.6) {
          staves[si].detectedClef = "bass";
          staves[si].clefConfidence = 0.86;
        } else if (span >= 3.2 && span <= 4.9) {
          if (Math.abs(centre - 2) <= 0.45) {
            staves[si].detectedClef = "alto";
            staves[si].clefConfidence = 0.82;
          } else if (Math.abs(centre - 1) <= 0.45) {
            staves[si].detectedClef = "tenor";
            staves[si].clefConfidence = 0.82;
          }
        }
      }
    }

    // ---- Key signature: ♯/♭ glyphs between the clef and the first note ----
    {
      const firstNoteX = notes
        .filter((n) => n.staffIndex === si)
        .reduce((m, n) => Math.min(m, n.x * W), Infinity);
      const ksEnd = Math.min(firstNoteX - sp * 0.75, clefEnd + sp * 9, st.xEnd);
      const strokes =
        ksEnd > clefEnd + sp * 0.5
          ? findStrokes(
              clefEnd + 1,
              ksEnd,
              st.localTopY(clefEnd) - sp * 1.2,
              st.localBottomY(clefEnd) + sp * 1.0,
              sp * 1.6,
              sp * 3.6
            )
          : [];
      let sharps = 0;
      let flats = 0;
      let i = 0;
      let prevRight = -1;
      while (i < strokes.length) {
        const a = strokes[i];
        const b = strokes[i + 1];
        // Key-signature glyphs are packed tightly; a wide gap means we've reached a note's accidental
        if (prevRight >= 0 && a.x0 - prevRight > sp * 1.1) break;
        // …and it starts right after the clef; anything further right is a note's own accidental
        if (prevRight < 0 && a.x0 - clefEnd > sp * 1.6) break;
        const len = (q: VStroke) => q.bottom - q.top;
        if (
          b &&
          b.x0 - a.x1 <= sp * 0.85 &&
          // a sharp's right stroke sits level with or a little higher than its left one
          b.top - a.top <= sp * 0.35 &&
          b.top - a.top >= -sp * 0.85 &&
          b.bottom - a.bottom <= sp * 0.35 &&
          b.bottom - a.bottom >= -sp * 0.85 &&
          len(a) >= sp * 2 &&
          len(b) >= sp * 2
        ) {
          sharps++;
          prevRight = b.x1;
          i += 2;
          continue;
        }
        // Blurred sharp: both strokes merged into one wide bar
        if (a.x1 - a.x0 + 1 >= sp * 0.42 && len(a) >= sp * 2 && (!b || b.x0 - a.x1 >= sp * 0.2)) {
          sharps++;
          prevRight = a.x1;
          i++;
          continue;
        }
        const bowl = rectDensity(a.x1 + 1, a.bottom - sp * 0.9, a.x1 + sp * 0.7, a.bottom - sp * 0.05);
        if (len(a) >= sp * 1.6 && bowl >= 0.16 && (!b || b.x0 - a.x1 >= sp * 0.4)) {
          flats++;
          prevRight = a.x1 + sp * 0.6;
          i++;
          continue;
        }
        break; // time signature or something else: the key signature is over
      }
      if (sharps > 0 && flats === 0) {
        staves[si].detectedKeyFifths = Math.min(7, sharps);
        staves[si].keyConfidence = 0.85;
      } else if (flats > 0 && sharps === 0) {
        staves[si].detectedKeyFifths = -Math.min(7, flats);
        staves[si].keyConfidence = 0.85;
      } else if (sharps === 0 && flats === 0 && strokes.length === 0) {
        staves[si].detectedKeyFifths = 0;
        staves[si].keyConfidence = 0.6;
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

    // Right bound stops short of the notehead's own left-side stem (stem-down notes)
    const acc = readAccidental(ax0, cx - sp * 0.78, cy, sp);
    if (acc) {
      n.detectedAccidental = acc.kind;
      n.accidentalConfidence = acc.conf;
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

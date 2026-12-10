/**
 * Fast, zero-dependency browser computer-vision detector for music staves & noteheads
 * on rendered PDF `<canvas>` pages. Enables magnetic notehead snapping and clean
 * above-staff / below-staff placement for bowings, fingerings, pedals, and slurs.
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
}

export interface PageNotationMap {
  staves: DetectedPdfStaff[];
  notes: DetectedPdfNote[];
  analysisMs: number;
}

/**
 * Analyzes a rendered PDF `<canvas>` to detect 5-line musical staves and notehead centers.
 * Runs entirely on a downsampled grayscale buffer in ~15–35 ms.
 */
export function analyzePdfPageNotation(canvas: HTMLCanvasElement): PageNotationMap {
  const t0 = performance.now();
  const srcW = canvas.width;
  const srcH = canvas.height;
  if (srcW < 80 || srcH < 80) {
    return { staves: [], notes: [], analysisMs: 0 };
  }

  // Downsample to ~840px wide so staff lines are crisp (1–2px) & detection stays <30ms
  const targetW = Math.min(840, srcW);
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

  // Build adaptive binary ink map (1 = dark ink, 0 = paper)
  // Using luminance < 192 handles both crisp vector PDFs and slightly gray/yellowed IMSLP scans
  const ink = new Uint8Array(W * H);
  const rowSum = new Int32Array(H);

  for (let y = 0; y < H; y++) {
    let rs = 0;
    const rowOff = y * W;
    for (let x = 0; x < W; x++) {
      const p = (rowOff + x) * 4;
      const lum = rgba[p] * 0.299 + rgba[p + 1] * 0.587 + rgba[p + 2] * 0.114;
      if (lum < 192) {
        ink[rowOff + x] = 1;
        rs++;
      }
    }
    rowSum[y] = rs;
  }

  // ------------------------------------------------------------------
  // Pass 1: Detect horizontal staff lines via row projection peaks
  // ------------------------------------------------------------------
  const minLineInk = Math.floor(W * 0.24);
  const rawPeaks: number[] = [];

  let y = 2;
  while (y < H - 2) {
    if (rowSum[y] >= minLineInk) {
      // Collapse contiguous thick line rows (1–4px) into weighted center Y
      let bestY = y;
      let bestVal = rowSum[y];
      let endY = y;
      while (endY + 1 < H - 1 && rowSum[endY + 1] >= minLineInk * 0.72 && endY - y < 5) {
        endY++;
        if (rowSum[endY] > bestVal) {
          bestVal = rowSum[endY];
          bestY = endY;
        }
      }
      // Verify it's actually a thin horizontal line (not a solid thick black banner)
      if (endY - y <= 4) {
        rawPeaks.push(bestY);
      }
      y = endY + 2;
    } else {
      y++;
    }
  }

  // Group sets of 5 evenly-spaced peaks into 5-line staves
  const stavesPx: {
    topY: number;
    bottomY: number;
    staffSpace: number;
    xStart: number;
    xEnd: number;
  }[] = [];

  let pi = 0;
  while (pi + 4 < rawPeaks.length) {
    const g1 = rawPeaks[pi + 1] - rawPeaks[pi];
    const g2 = rawPeaks[pi + 2] - rawPeaks[pi + 1];
    const g3 = rawPeaks[pi + 3] - rawPeaks[pi + 2];
    const g4 = rawPeaks[pi + 4] - rawPeaks[pi + 3];
    const avg = (g1 + g2 + g3 + g4) / 4;

    const validSpacing = avg >= 4.5 && avg <= Math.max(24, H * 0.025);
    const maxDev = Math.max(
      Math.abs(g1 - avg),
      Math.abs(g2 - avg),
      Math.abs(g3 - avg),
      Math.abs(g4 - avg)
    );

    if (validSpacing && maxDev <= Math.max(2.2, avg * 0.3)) {
      const topY = rawPeaks[pi];
      const bottomY = rawPeaks[pi + 4];
      // Find horizontal extent of this staff
      let xStart = W;
      let xEnd = 0;
      for (let li = 0; li < 5; li++) {
        const ly = rawPeaks[pi + li];
        const rowOff = ly * W;
        for (let x = 0; x < W; x++) {
          if (ink[rowOff + x]) {
            if (x < xStart) xStart = x;
            break;
          }
        }
        for (let x = W - 1; x >= 0; x--) {
          if (ink[rowOff + x]) {
            if (x > xEnd) xEnd = x;
            break;
          }
        }
      }
      if (xEnd - xStart > W * 0.25) {
        stavesPx.push({
          topY,
          bottomY,
          staffSpace: avg,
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
    return { staves: [], notes: [], analysisMs: Math.round(performance.now() - t0) };
  }

  // ------------------------------------------------------------------
  // Pass 2: Detect notehead cores inside each staff's pitch band
  // ------------------------------------------------------------------
  const notes: DetectedPdfNote[] = [];

  for (let si = 0; si < stavesPx.length; si++) {
    const st = stavesPx[si];
    const sp = st.staffSpace;
    const bandTop = Math.max(1, Math.floor(st.topY - sp * 3.2));
    const bandBot = Math.min(H - 2, Math.ceil(st.bottomY + sp * 3.2));
    const bandLeft = Math.max(1, Math.floor(st.xStart + sp * 2.2)); // skip clef margin
    const bandRight = Math.min(W - 2, Math.ceil(st.xEnd));
    const bw = bandRight - bandLeft + 1;
    const bh = bandBot - bandTop + 1;
    if (bw < 20 || bh < 10) continue;

    // Step 2a: Morphological core filter!
    // A pixel belongs to a notehead core if it sits inside a vertical dark run >= 0.45*sp
    // (eliminates thin horizontal staff lines & ledger lines!) AND a horizontal dark run >= 0.5*sp
    // (eliminates thin vertical stems & barlines!).
    const minVRun = Math.max(3, Math.round(sp * 0.46));
    const maxVRun = Math.max(minVRun + 4, Math.round(sp * 2.1));
    const minHRun = Math.max(3, Math.round(sp * 0.52));
    const maxHRun = Math.max(minHRun + 5, Math.round(sp * 2.5));

    const vPass = new Uint8Array(bw * bh);
    // Vertical run-length check per column
    for (let x = 0; x < bw; x++) {
      const gx = bandLeft + x;
      let run = 0;
      for (let y = 0; y <= bh; y++) {
        const isDark = y < bh && ink[(bandTop + y) * W + gx] === 1;
        if (isDark) {
          run++;
        } else {
          if (run >= minVRun && run <= maxVRun) {
            for (let k = y - run; k < y; k++) {
              vPass[k * bw + x] = 1;
            }
          }
          run = 0;
        }
      }
    }

    // Horizontal run-length check on vPass pixels
    const core = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      let run = 0;
      const rowOff = y * bw;
      for (let x = 0; x <= bw; x++) {
        const isDark = x < bw && vPass[rowOff + x] === 1;
        if (isDark) {
          run++;
        } else {
          if (run >= minHRun && run <= maxHRun) {
            for (let k = x - run; k < x; k++) {
              core[rowOff + k] = 1;
            }
          }
          run = 0;
        }
      }
    }

    // Step 2b: Connected components (BFS) on `core` to extract discrete noteheads
    const visited = new Uint8Array(bw * bh);
    const queue = new Int32Array(bw * bh);
    const minClusterW = sp * 0.58;
    const maxClusterW = sp * 2.5;
    const minClusterH = sp * 0.48;
    const maxClusterH = sp * 2.2;

    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const startIdx = y * bw + x;
        if (!core[startIdx] || visited[startIdx]) continue;

        let qHead = 0;
        let qTail = 0;
        queue[qTail++] = startIdx;
        visited[startIdx] = 1;

        let cMinX = x;
        let cMaxX = x;
        let cMinY = y;
        let cMaxY = y;
        let sumX = 0;
        let sumY = 0;
        let count = 0;

        while (qHead < qTail) {
          const cur = queue[qHead++];
          const cy = Math.floor(cur / bw);
          const cx = cur - cy * bw;
          sumX += cx;
          sumY += cy;
          count++;
          if (cx < cMinX) cMinX = cx;
          if (cx > cMaxX) cMaxX = cx;
          if (cy < cMinY) cMinY = cy;
          if (cy > cMaxY) cMaxY = cy;

          // 4-neighbors
          if (cx > 0 && core[cur - 1] && !visited[cur - 1]) {
            visited[cur - 1] = 1;
            queue[qTail++] = cur - 1;
          }
          if (cx + 1 < bw && core[cur + 1] && !visited[cur + 1]) {
            visited[cur + 1] = 1;
            queue[qTail++] = cur + 1;
          }
          if (cy > 0 && core[cur - bw] && !visited[cur - bw]) {
            visited[cur - bw] = 1;
            queue[qTail++] = cur - bw;
          }
          if (cy + 1 < bh && core[cur + bw] && !visited[cur + bw]) {
            visited[cur + bw] = 1;
            queue[qTail++] = cur + bw;
          }
        }

        const cw = cMaxX - cMinX + 1;
        const ch = cMaxY - cMinY + 1;
        const fill = count / (cw * ch);
        const aspect = cw / Math.max(1, ch);

        if (
          cw >= minClusterW &&
          cw <= maxClusterW &&
          ch >= minClusterH &&
          ch <= maxClusterH &&
          fill >= 0.34 &&
          aspect >= 0.62 &&
          aspect <= 2.2
        ) {
          const cx = bandLeft + sumX / count;
          const cy = bandTop + sumY / count;
          const staffSlot = Math.round(((st.bottomY - cy) / sp) * 2);

          notes.push({
            id: `n-${si}-${notes.length}`,
            x: Number((cx / W).toFixed(5)),
            y: Number((cy / H).toFixed(5)),
            w: Number((cw / W).toFixed(5)),
            h: Number((ch / H).toFixed(5)),
            staffIndex: si,
            staffTopY: staves[si].topY,
            staffBottomY: staves[si].bottomY,
            staffSpace: staves[si].staffSpace,
            staffSlot,
          });
        }
      }
    }
  }

  return {
    staves,
    notes,
    analysisMs: Math.round(performance.now() - t0),
  };
}

/**
 * Finds the nearest detected notehead within `maxDistNorm` (in page-height-normalized units).
 */
export function findNearestPdfNote(
  map: PageNotationMap | null,
  nx: number,
  ny: number,
  aspectRatio: number,
  maxRadiusNorm = 0.042
): DetectedPdfNote | null {
  if (!map || map.notes.length === 0) return null;
  let best: DetectedPdfNote | null = null;
  let bestD = maxRadiusNorm;

  for (const n of map.notes) {
    // Normalize X/Y into isotropic visual units (aspectRatio = width / height)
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

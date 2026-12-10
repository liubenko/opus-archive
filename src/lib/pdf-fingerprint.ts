import type { PageFingerprint } from "@/lib/score-backbone";

/**
 * Computes SHA-256 hex digest of a local PDF File entirely client-side (zero upload).
 */
export async function computePdfSha256(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Computes a margin-invariant 64-bit perceptual ink dHash and normalized ink bounding box
 * directly from a rendered PDF page canvas.
 */
export function computeCanvasPageFingerprint(
  canvas: HTMLCanvasElement,
  pageNumber: number,
  widthPt?: number,
  heightPt?: number
): PageFingerprint {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || w < 16 || h < 16) {
    return { page: pageNumber, dhash: "0000000000000000" };
  }

  const { data } = ctx.getImageData(0, 0, w, h);

  // 1. Detect normalized ink bounding box (pixels darker than luminance 230)
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  const step = Math.max(1, Math.floor(Math.min(w, h) / 160));

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const idx = (y * w + x) * 4;
      const lum = data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
      if (lum < 228) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  let inkBox: [number, number, number, number] = [0.05, 0.05, 0.95, 0.95];
  if (maxX - minX > w * 0.1 && maxY - minY > h * 0.1) {
    inkBox = [
      Number((minX / w).toFixed(4)),
      Number((minY / h).toFixed(4)),
      Number((maxX / w).toFixed(4)),
      Number((maxY / h).toFixed(4)),
    ];
  } else {
    minX = Math.floor(w * 0.05);
    minY = Math.floor(h * 0.05);
    maxX = Math.floor(w * 0.95);
    maxY = Math.floor(h * 0.95);
  }

  // 2. Downsample the ink bounding box onto a 9x8 grayscale grid for 64-bit dHash
  const grid = document.createElement("canvas");
  grid.width = 9;
  grid.height = 8;
  const gCtx = grid.getContext("2d", { willReadFrequently: true });
  if (!gCtx) {
    return {
      page: pageNumber,
      dhash: "0000000000000000",
      width_pt: widthPt,
      height_pt: heightPt,
      ink_box: inkBox,
    };
  }

  gCtx.fillStyle = "#ffffff";
  gCtx.fillRect(0, 0, 9, 8);
  gCtx.drawImage(
    canvas,
    minX,
    minY,
    Math.max(1, maxX - minX),
    Math.max(1, maxY - minY),
    0,
    0,
    9,
    8
  );

  const gData = gCtx.getImageData(0, 0, 9, 8).data;
  const lumGrid: number[] = [];
  for (let i = 0; i < 9 * 8; i++) {
    const o = i * 4;
    lumGrid.push(gData[o] * 0.299 + gData[o + 1] * 0.587 + gData[o + 2] * 0.114);
  }

  // Build 64-bit dHash (8 rows x 8 horizontal comparisons) as 16 lowercase hex characters
  let hex = "";
  let nibble = 0;
  let bitCount = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const bit = lumGrid[y * 9 + x] > lumGrid[y * 9 + x + 1] ? 1 : 0;
      nibble = (nibble << 1) | bit;
      bitCount++;
      if (bitCount === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bitCount = 0;
      }
    }
  }

  return {
    page: pageNumber,
    dhash: hex,
    width_pt: widthPt ? Math.round(widthPt) : undefined,
    height_pt: heightPt ? Math.round(heightPt) : undefined,
    ink_box: inkBox,
  };
}

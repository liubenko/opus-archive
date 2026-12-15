/**
 * A local copy of a recording, used only inside the browser while syncing
 * bars: a waveform to see the beats, note attacks to snap taps to, smooth
 * scrubbing and very slow playback. Nothing is uploaded.
 */

export interface LocalAudioAnalysis {
  name: string;
  duration: number;
  /** Peak level per bin, 0..1 */
  peaks: Float32Array;
  /** Bins per second in `peaks` */
  binRate: number;
  /** Note attacks in file seconds, with a 0..1 strength */
  onsets: { t: number; s: number }[];
}

const PEAK_RATE = 200; // bins per second
const HOP = 0.01; // onset envelope step, seconds

export async function analyzeAudioFile(file: File): Promise<LocalAudioAnalysis> {
  const bytes = await file.arrayBuffer();
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(bytes);
  } finally {
    void ctx.close();
  }
  const sr = buffer.sampleRate;
  const n = buffer.length;
  const mono = new Float32Array(n);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += ch[i] / buffer.numberOfChannels;
  }

  // Waveform peaks
  const binLen = Math.max(1, Math.round(sr / PEAK_RATE));
  const peaks = new Float32Array(Math.ceil(n / binLen));
  let maxPeak = 0;
  for (let b = 0; b < peaks.length; b++) {
    let m = 0;
    const end = Math.min(n, (b + 1) * binLen);
    for (let i = b * binLen; i < end; i++) {
      const v = Math.abs(mono[i]);
      if (v > m) m = v;
    }
    peaks[b] = m;
    if (m > maxPeak) maxPeak = m;
  }
  if (maxPeak > 0) for (let b = 0; b < peaks.length; b++) peaks[b] /= maxPeak;

  return {
    name: file.name,
    duration: buffer.duration,
    peaks,
    binRate: sr / binLen,
    onsets: detectOnsets(mono, sr),
  };
}

/**
 * Note attacks from the rise in short-time energy, split into a low and a
 * high band so both bass entries and bowed/tongued attacks register.
 * Peaks above a local adaptive threshold, at least 60 ms apart.
 */
function detectOnsets(x: Float32Array, sr: number): { t: number; s: number }[] {
  const hop = Math.round(sr * HOP);
  const win = hop * 2;
  const frames = Math.max(0, Math.floor((x.length - win) / hop));
  if (frames < 3) return [];
  const lo = new Float32Array(frames);
  const hi = new Float32Array(frames);
  // One-pole low-pass ~ 300 Hz splits the bands
  const a = Math.exp((-2 * Math.PI * 300) / sr);
  let lp = 0;
  const low = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    lp = (1 - a) * x[i] + a * lp;
    low[i] = lp;
  }
  for (let f = 0; f < frames; f++) {
    let el = 0;
    let eh = 0;
    const s0 = f * hop;
    for (let i = s0; i < s0 + win; i++) {
      el += low[i] * low[i];
      const h = x[i] - low[i];
      eh += h * h;
    }
    lo[f] = Math.log1p(el * 1000);
    hi[f] = Math.log1p(eh * 4000);
  }
  const flux = new Float32Array(frames);
  for (let f = 1; f < frames; f++) {
    flux[f] = Math.max(0, lo[f] - lo[f - 1]) + Math.max(0, hi[f] - hi[f - 1]) * 1.5;
  }
  // Adaptive threshold: local mean + 1.4 standard deviations over ±0.4 s
  const half = Math.round(0.4 / HOP);
  const out: { t: number; s: number }[] = [];
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  const add = (v: number, d: 1 | -1) => {
    sum += v * d;
    sumSq += v * v * d;
    count += d;
  };
  for (let f = 0; f < Math.min(frames, half); f++) add(flux[f], 1);
  let maxFlux = 0;
  for (let f = 0; f < frames; f++) if (flux[f] > maxFlux) maxFlux = flux[f];
  const minGap = Math.round(0.06 / HOP);
  let last = -minGap;
  for (let f = 0; f < frames; f++) {
    if (f + half < frames) add(flux[f + half], 1);
    if (f - half - 1 >= 0) add(flux[f - half - 1], -1);
    const mean = sum / Math.max(1, count);
    const sd = Math.sqrt(Math.max(0, sumSq / Math.max(1, count) - mean * mean));
    const v = flux[f];
    if (v <= mean + sd * 1.4 || v < maxFlux * 0.04) continue;
    if (v < flux[f - 1] || (f + 1 < frames && v < flux[f + 1])) continue;
    if (f - last < minGap) {
      const prev = out[out.length - 1];
      if (prev && v > prev.s) {
        prev.t = (f * hop + win / 2) / sr;
        prev.s = v;
        last = f;
      }
      continue;
    }
    out.push({ t: (f * hop + win / 2) / sr, s: v });
    last = f;
  }
  if (maxFlux > 0) for (const o of out) o.s = Math.min(1, o.s / maxFlux);
  return out;
}

/**
 * Where file time 0 sits in the recording (recording sec = file sec + offset).
 * Taps, when there are some, settle it: the offset that puts the most taps on
 * an attack. Otherwise the file's length tells whether it's the whole
 * recording or just this movement.
 */
export function estimateOffset(
  analysis: LocalAudioAnalysis,
  opts: {
    recordingDuration?: number | null;
    movementSpan?: { start: number; end: number } | null;
    taps?: number[];
  }
): { offset: number; how: "taps" | "whole" | "movement" | "guess" } {
  const taps = (opts.taps ?? []).slice().sort((x, y) => x - y);
  if (taps.length >= 4 && analysis.onsets.length >= 4) {
    const best = alignTapsToOnsets(taps, analysis.onsets.map((o) => o.t));
    if (best) return { offset: best, how: "taps" };
  }
  const d = analysis.duration;
  if (opts.recordingDuration && Math.abs(opts.recordingDuration - d) < 4) return { offset: 0, how: "whole" };
  const span = opts.movementSpan;
  if (span && Math.abs(span.end - span.start - d) < 6) return { offset: span.start, how: "movement" };
  return { offset: span?.start ?? 0, how: "guess" };
}

function alignTapsToOnsets(taps: number[], onsets: number[]): number | null {
  // Candidate offsets: every tap paired with nearby attacks (tap - onset)
  const score = (off: number) => {
    let hit = 0;
    let err = 0;
    for (const t of taps) {
      const target = t - off;
      let lo = 0;
      let hi = onsets.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (onsets[mid] < target) lo = mid + 1;
        else hi = mid;
      }
      let d = Math.abs(onsets[lo] - target);
      if (lo > 0) d = Math.min(d, Math.abs(onsets[lo - 1] - target));
      if (d < 0.08) {
        hit++;
        err += d;
      }
    }
    return hit - err;
  };
  const candidates = new Set<number>();
  const sample = taps.length > 40 ? taps.filter((_, i) => i % Math.ceil(taps.length / 40) === 0) : taps;
  for (const t of sample) for (const o of onsets) candidates.add(Math.round((t - o) * 100) / 100);
  let best: number | null = null;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const s = score(c);
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }
  if (best === null || bestScore < Math.max(3, taps.length * 0.5)) return null;
  // Refine in 5 ms steps
  let fine = best;
  for (let d = -0.05; d <= 0.05; d += 0.005) {
    const s = score(best + d);
    if (s > bestScore) {
      bestScore = s;
      fine = best + d;
    }
  }
  return Math.round(fine * 1000) / 1000;
}

/** The attack to snap a time to: slightly favours earlier ones, since taps run late. */
export function nearestOnset(onsets: { t: number }[], fileSec: number): number | null {
  let best: number | null = null;
  let bestCost = Infinity;
  for (const o of onsets) {
    const d = o.t - fileSec;
    if (d < -0.12) continue;
    if (d > 0.06) break;
    const cost = d < 0 ? -d * 0.8 : d;
    if (cost < bestCost) {
      bestCost = cost;
      best = o.t;
    }
  }
  return best;
}

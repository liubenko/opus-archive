export interface TempoSuggestion {
  label: string;
  bpm: number;
  minBpm: number;
  maxBpm: number;
  unitLabel: string; // e.g. "♩" or "♪" or "♩."
  beatsPerBar: number;
  timeSignature?: string;
  historicalNote?: string;
  presets: { label: string; bpm: number }[];
}

const EXCERPT_TEMPO_OVERRIDES: Record<string, TempoSuggestion> = {
  "beethoven-symphony-5-mvt-2-cello": {
    label: "Andante con moto",
    bpm: 92,
    minBpm: 78,
    maxBpm: 96,
    unitLabel: "♪",
    beatsPerBar: 3,
    timeSignature: "3/8",
    historicalNote:
      "Beethoven's published metronome mark is ♪ = 92. Modern symphonic auditions typically sit between ♪ = 82 and ♪ = 92.",
    presets: [
      { label: "Slow Practice", bpm: 68 },
      { label: "Modern Symphonic", bpm: 84 },
      { label: "Beethoven Urtext", bpm: 92 },
    ],
  },
  "brahms-symphony-4-mvt-2-cello": {
    label: "Andante moderato",
    bpm: 108,
    minBpm: 92,
    maxBpm: 118,
    unitLabel: "♪",
    beatsPerBar: 6,
    timeSignature: "6/8",
    historicalNote:
      "Practice subdividing in 6 (♪ = 104–112) for rhythmic poise, then shape into two broad, singing dotted-quarter beats per bar.",
    presets: [
      { label: "Slow Study", bpm: 84 },
      { label: "Standard ♪", bpm: 108 },
      { label: "Broad ♩.", bpm: 38 },
    ],
  },
  "strauss-don-juan-opening-strings": {
    label: "Allegro molto con brio",
    bpm: 84,
    minBpm: 76,
    maxBpm: 92,
    unitLabel: "𝅗𝅥",
    beatsPerBar: 2,
    timeSignature: "2/2",
    historicalNote:
      "Felt in a blazing 2 (half-note ≈ 80–88 BPM). Work up the opening 16th-note runs slowly with crisp string crossings.",
    presets: [
      { label: "Slow Practice", bpm: 60 },
      { label: "Audition Tempo", bpm: 84 },
      { label: "Virtuoso", bpm: 90 },
    ],
  },
};

const TEMPO_TABLE: {
  pattern: RegExp;
  label: string;
  bpm: number;
  minBpm: number;
  maxBpm: number;
  unitLabel?: string;
}[] = [
  { pattern: /andante\s+con\s+moto/i, label: "Andante con moto", bpm: 92, minBpm: 80, maxBpm: 98 },
  { pattern: /andante\s+moderato/i, label: "Andante moderato", bpm: 84, minBpm: 76, maxBpm: 92 },
  { pattern: /andante\s+cantabile/i, label: "Andante cantabile", bpm: 78, minBpm: 70, maxBpm: 86 },
  { pattern: /allegro\s+molto\s+con\s+brio/i, label: "Allegro molto con brio", bpm: 152, minBpm: 140, maxBpm: 164 },
  { pattern: /allegro\s+con\s+brio/i, label: "Allegro con brio", bpm: 140, minBpm: 128, maxBpm: 152 },
  { pattern: /allegro\s+ma\s+non\s+troppo/i, label: "Allegro ma non troppo", bpm: 116, minBpm: 108, maxBpm: 126 },
  { pattern: /allegro\s+moderato/i, label: "Allegro moderato", bpm: 116, minBpm: 108, maxBpm: 124 },
  { pattern: /allegro\s+molto/i, label: "Allegro molto", bpm: 148, minBpm: 136, maxBpm: 160 },
  { pattern: /allegretto/i, label: "Allegretto", bpm: 108, minBpm: 100, maxBpm: 116 },
  { pattern: /allegro/i, label: "Allegro", bpm: 132, minBpm: 120, maxBpm: 144 },
  { pattern: /andantino/i, label: "Andantino", bpm: 88, minBpm: 78, maxBpm: 96 },
  { pattern: /andante/i, label: "Andante", bpm: 78, minBpm: 72, maxBpm: 88 },
  { pattern: /moderato/i, label: "Moderato", bpm: 104, minBpm: 96, maxBpm: 112 },
  { pattern: /larghetto/i, label: "Larghetto", bpm: 64, minBpm: 58, maxBpm: 70 },
  { pattern: /adagio/i, label: "Adagio", bpm: 58, minBpm: 50, maxBpm: 66 },
  { pattern: /lento/i, label: "Lento", bpm: 52, minBpm: 44, maxBpm: 60 },
  { pattern: /largo/i, label: "Largo", bpm: 48, minBpm: 42, maxBpm: 56 },
  { pattern: /grave/i, label: "Grave", bpm: 42, minBpm: 36, maxBpm: 48 },
  { pattern: /vivace/i, label: "Vivace", bpm: 156, minBpm: 144, maxBpm: 168 },
  { pattern: /prestissimo/i, label: "Prestissimo", bpm: 196, minBpm: 184, maxBpm: 208 },
  { pattern: /presto/i, label: "Presto", bpm: 176, minBpm: 164, maxBpm: 188 },
  { pattern: /maestoso/i, label: "Maestoso", bpm: 76, minBpm: 66, maxBpm: 84 },
];

export function isTempoMarkingText(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 4) return false;
  return TEMPO_TABLE.some((t) => t.pattern.test(clean));
}

export function getTempoSuggestion(
  text: string,
  excerptSlug?: string
): TempoSuggestion | null {
  const clean = text.trim();
  if (!clean) return null;

  if (excerptSlug && EXCERPT_TEMPO_OVERRIDES[excerptSlug]) {
    const override = EXCERPT_TEMPO_OVERRIDES[excerptSlug];
    if (
      clean.toLowerCase().includes(override.label.toLowerCase().split(" ")[0]) ||
      isTempoMarkingText(clean)
    ) {
      return override;
    }
  }

  for (const row of TEMPO_TABLE) {
    if (row.pattern.test(clean)) {
      return {
        label: row.label,
        bpm: row.bpm,
        minBpm: row.minBpm,
        maxBpm: row.maxBpm,
        unitLabel: row.unitLabel ?? "♩",
        beatsPerBar: 4,
        presets: [
          { label: "Slow Practice", bpm: Math.max(36, Math.round(row.bpm * 0.75)) },
          { label: "Standard", bpm: row.bpm },
          { label: "Brisk", bpm: row.maxBpm },
        ],
      };
    }
  }
  return null;
}

/**
 * Sample-accurate Web Audio API lookahead metronome (never drifts like setInterval).
 */
export class MetronomeEngine {
  private ctx: AudioContext | null = null;
  private timerId: number | null = null;
  private nextNoteTime = 0;
  private currentStep = 0;
  private running = false;

  private bpm = 92;
  private beatsPerBar = 3;
  private accentDownbeat = true;
  private subdivide = false;
  private volume = 0.65;
  private onBeatCb?: (beat: number, isSubdivision: boolean) => void;

  configure(opts: {
    bpm?: number;
    beatsPerBar?: number;
    accentDownbeat?: boolean;
    subdivide?: boolean;
    volume?: number;
    onBeat?: (beat: number, isSubdivision: boolean) => void;
  }) {
    if (opts.bpm !== undefined) this.bpm = Math.max(24, Math.min(240, opts.bpm));
    if (opts.beatsPerBar !== undefined)
      this.beatsPerBar = Math.max(1, Math.min(12, opts.beatsPerBar));
    if (opts.accentDownbeat !== undefined)
      this.accentDownbeat = opts.accentDownbeat;
    if (opts.subdivide !== undefined) this.subdivide = opts.subdivide;
    if (opts.volume !== undefined) this.volume = opts.volume;
    if (opts.onBeat !== undefined) this.onBeatCb = opts.onBeat;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private scheduleClick(time: number, step: number) {
    const ctx = this.ctx;
    if (!ctx) return;

    const stepsPerBeat = this.subdivide ? 2 : 1;
    const isSub = this.subdivide && step % 2 === 1;
    const beatIndex = Math.floor(step / stepsPerBeat) % this.beatsPerBar;
    const isDownbeat = !isSub && beatIndex === 0 && this.accentDownbeat;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = isSub ? "sine" : "triangle";
    const freq = isDownbeat ? 1120 : isSub ? 540 : 780;
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, time + 0.035);

    const peak = this.volume * (isDownbeat ? 0.95 : isSub ? 0.28 : 0.62);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.045);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.05);

    const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
    if (this.onBeatCb) {
      const cb = this.onBeatCb;
      window.setTimeout(() => {
        if (this.running) cb(beatIndex, isSub);
      }, delayMs);
    }
  }

  private scheduler = () => {
    const ctx = this.ctx;
    if (!ctx || !this.running) return;

    const scheduleAheadTime = 0.1;
    const stepsPerBeat = this.subdivide ? 2 : 1;
    const secondsPerStep = 60 / this.bpm / stepsPerBeat;

    while (this.nextNoteTime < ctx.currentTime + scheduleAheadTime) {
      this.scheduleClick(this.nextNoteTime, this.currentStep);
      this.nextNoteTime += secondsPerStep;
      this.currentStep =
        (this.currentStep + 1) % (this.beatsPerBar * stepsPerBeat);
    }
  };

  start() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.running) return;
    this.running = true;
    this.currentStep = 0;
    this.nextNoteTime = ctx.currentTime + 0.04;
    this.scheduler();
    this.timerId = window.setInterval(this.scheduler, 25);
  }

  stop() {
    this.running = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  dispose() {
    this.stop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

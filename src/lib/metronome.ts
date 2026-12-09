export type MetronomeSound =
  | "wittner"
  | "woodblock"
  | "rim"
  | "marimba"
  | "ping";

export type SubdivisionMode =
  | "quarter"
  | "eighth"
  | "triplet"
  | "sixteenth"
  | "dotted8_16";

export type BeatAccentLevel = "accent" | "normal" | "soft" | "mute";

export type DroneTimbre = "cello" | "organ" | "sine";

export interface MetronomeSoundOption {
  id: MetronomeSound;
  name: string;
  short: string;
  description: string;
}

export const METRONOME_SOUNDS: MetronomeSoundOption[] = [
  {
    id: "wittner",
    name: "Mechanical Wittner",
    short: "Wittner",
    description: "Classic pyramid wooden click with crisp mechanical transient",
  },
  {
    id: "woodblock",
    name: "Concert Woodblock",
    short: "Woodblock",
    description: "Warm orchestral woodblock resonance",
  },
  {
    id: "rim",
    name: "Studio Rimshot",
    short: "Rim",
    description: "Tight, dry percussion stick snap that cuts through loud passages",
  },
  {
    id: "marimba",
    name: "Soft Marimba",
    short: "Marimba",
    description: "Gentle pitched wooden mallet — easy on the ears for long sessions",
  },
  {
    id: "ping",
    name: "Digital Ping",
    short: "Ping",
    description: "Clean crystalline studio tone",
  },
];

export const SUBDIVISION_OPTIONS: {
  id: SubdivisionMode;
  symbol: string;
  label: string;
}[] = [
  { id: "quarter", symbol: "♩", label: "Main Beat" },
  { id: "eighth", symbol: "♫", label: "Eighths (÷2)" },
  { id: "triplet", symbol: "3", label: "Triplets (÷3)" },
  { id: "sixteenth", symbol: "♬", label: "Sixteenths (÷4)" },
  { id: "dotted8_16", symbol: "♪.𝅘𝅥𝅯", label: "Dotted 8th + 16th" },
];

export const CHROMATIC_NOTES = [
  { name: "C", semitone: 0 },
  { name: "Db", semitone: 1 },
  { name: "D", semitone: 2 },
  { name: "Eb", semitone: 3 },
  { name: "E", semitone: 4 },
  { name: "F", semitone: 5 },
  { name: "Gb", semitone: 6 },
  { name: "G", semitone: 7 },
  { name: "Ab", semitone: 8 },
  { name: "A", semitone: 9 },
  { name: "Bb", semitone: 10 },
  { name: "B", semitone: 11 },
] as const;

export interface TempoSuggestion {
  label: string;
  bpm: number;
  minBpm: number;
  maxBpm: number;
  unitLabel: string; // e.g. "♩" or "♪" or "𝅗𝅥"
  beatsPerBar: number;
  timeSignature?: string;
  historicalNote?: string;
  defaultSubdivision?: SubdivisionMode;
  defaultDroneNote?: { note: string; octave: number; label: string };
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
    defaultSubdivision: "quarter",
    defaultDroneNote: { note: "Ab", octave: 2, label: "Ab Major Tonic (Ab2)" },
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
    defaultSubdivision: "quarter",
    defaultDroneNote: { note: "E", octave: 2, label: "E Major Tonic (E2)" },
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
    defaultSubdivision: "quarter",
    defaultDroneNote: { note: "E", octave: 3, label: "E Major Tonic (E3)" },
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

export function noteToFrequency(
  noteName: string,
  octave: number,
  a4Hz = 442
): number {
  const found = CHROMATIC_NOTES.find((n) => n.name === noteName);
  const semitone = found ? found.semitone : 9; // default A
  const midi = (octave + 1) * 12 + semitone;
  // A4 = MIDI 69
  return a4Hz * Math.pow(2, (midi - 69) / 12);
}

export interface BeatTickEvent {
  beatIndex: number; // 0..beatsPerBar-1
  subIndex: number; // 0 = main beat, >0 = subdivision
  isSubdivision: boolean;
  isDownbeat: boolean;
  barNumber: number; // 1-based
  isSilentBar: boolean;
  accentLevel: BeatAccentLevel;
}

export interface MetronomeConfig {
  bpm: number;
  beatsPerBar: number;
  sound: MetronomeSound;
  subdivision: SubdivisionMode;
  beatAccents: BeatAccentLevel[];
  volume: number; // 0..1
  subVolume: number; // 0..1
  silentAudio: boolean; // Silent visual-only mode (blinking edges + LEDs only)
  // Speed Trainer (Auto-Accelerando)
  speedTrainerEnabled: boolean;
  speedStepBpm: number;
  speedEveryNBars: number;
  speedTargetBpm: number;
  // Gap Click / Silent Bar Trainer
  gapEnabled: boolean;
  gapPlayBars: number;
  gapSilentBars: number;
  // Callbacks
  onBeat?: (evt: BeatTickEvent) => void;
  onAutoBpmChange?: (nextBpm: number) => void;
}

/**
 * Sample-accurate Web Audio API lookahead studio metronome with:
 * - 5 synthesized acoustic/studio voices (Wittner, Woodblock, Rim, Marimba, Ping)
 * - Rich subdivisions (quarter, eighth, triplet, sixteenth, dotted-8th+16th)
 * - Per-beat custom accents (accent / normal / soft / mute)
 * - Speed Trainer (auto-accelerando every N bars up to target BPM)
 * - Gap Click / Silent Bar Trainer (play X bars, mute Y bars)
 * - Silent Visual-Only mode
 */
export class MetronomeEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private timerId: number | null = null;
  private nextEventTime = 0;
  private currentBeat = 0;
  private currentSub = 0;
  private currentBar = 1;
  private running = false;

  private cfg: MetronomeConfig = {
    bpm: 92,
    beatsPerBar: 3,
    sound: "wittner",
    subdivision: "quarter",
    beatAccents: ["accent", "normal", "normal"],
    volume: 0.72,
    subVolume: 0.45,
    silentAudio: false,
    speedTrainerEnabled: false,
    speedStepBpm: 2,
    speedEveryNBars: 4,
    speedTargetBpm: 108,
    gapEnabled: false,
    gapPlayBars: 2,
    gapSilentBars: 1,
  };

  configure(partial: Partial<MetronomeConfig>) {
    this.cfg = {
      ...this.cfg,
      ...partial,
      bpm:
        partial.bpm !== undefined
          ? Math.max(24, Math.min(240, partial.bpm))
          : this.cfg.bpm,
      beatsPerBar:
        partial.beatsPerBar !== undefined
          ? Math.max(1, Math.min(12, partial.beatsPerBar))
          : this.cfg.beatsPerBar,
    };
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
    if (!this.noiseBuffer && this.ctx) {
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * 0.06);
      const buf = this.ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.008));
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  /**
   * Returns fractional durations within 1 beat (sum === 1.0) for each subdivision mode.
   */
  private getSubdivisionRatios(mode: SubdivisionMode): number[] {
    switch (mode) {
      case "eighth":
        return [0.5, 0.5];
      case "triplet":
        return [1 / 3, 1 / 3, 1 / 3];
      case "sixteenth":
        return [0.25, 0.25, 0.25, 0.25];
      case "dotted8_16":
        return [0.75, 0.25];
      case "quarter":
      default:
        return [1];
    }
  }

  private synthesizeClick(
    time: number,
    accent: BeatAccentLevel,
    isSub: boolean
  ) {
    const ctx = this.ctx;
    if (!ctx || this.cfg.silentAudio || this.cfg.volume <= 0.001) return;
    if (accent === "mute" && !isSub) return;

    const levelMult = isSub
      ? this.cfg.subVolume * 0.55
      : accent === "accent"
        ? 1.0
        : accent === "soft"
          ? 0.42
          : 0.72;
    const gainPeak = Math.max(0.001, this.cfg.volume * levelMult);
    const sound = this.cfg.sound;

    if (sound === "wittner") {
      // Classic mechanical wooden pyramid metronome: crisp filtered noise transient + resonant woody knock
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(
          isSub ? 2800 : accent === "accent" ? 2350 : 1750,
          time
        );
        bp.Q.setValueAtTime(3.2, time);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(gainPeak * 1.15, time);
        ng.gain.exponentialRampToValueAtTime(0.001, time + 0.022);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(ctx.destination);
        src.start(time);
      }

      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      const baseFreq = isSub ? 1280 : accent === "accent" ? 1180 : 860;
      osc.frequency.setValueAtTime(baseFreq, time);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.48, time + 0.024);
      g.gain.setValueAtTime(0.001, time);
      g.gain.linearRampToValueAtTime(gainPeak * 0.85, time + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0008, time + 0.032);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.036);
      return;
    }

    if (sound === "woodblock") {
      // Warm orchestral woodblock (dual resonant sine partials)
      const f1 = isSub ? 1120 : accent === "accent" ? 960 : 720;
      const f2 = f1 * 2.42;
      for (const [freq, amp, dur] of [
        [f1, gainPeak * 0.9, 0.055],
        [f2, gainPeak * 0.35, 0.025],
      ] as [number, number, number][]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, time);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.93, time + dur);
        g.gain.setValueAtTime(0.001, time);
        g.gain.linearRampToValueAtTime(amp, time + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0008, time + dur);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(time);
        osc.stop(time + dur + 0.005);
      }
      return;
    }

    if (sound === "rim") {
      // Tight studio rimshot: sharp highpass noise crack + dry woody body
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.setValueAtTime(isSub ? 3200 : 1900, time);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(gainPeak * 1.1, time);
        ng.gain.exponentialRampToValueAtTime(0.001, time + 0.018);
        src.connect(hp);
        hp.connect(ng);
        ng.connect(ctx.destination);
        src.start(time);
      }
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "square";
      const freq = isSub ? 640 : accent === "accent" ? 560 : 410;
      osc.frequency.setValueAtTime(freq, time);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.4, time + 0.018);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(1600, time);
      g.gain.setValueAtTime(0.001, time);
      g.gain.linearRampToValueAtTime(gainPeak * 0.55, time + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0008, time + 0.022);
      osc.connect(lp);
      lp.connect(g);
      g.connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.025);
      return;
    }

    if (sound === "marimba") {
      // Gentle resonant marimba (fundamental + soft 4x harmonic overtone)
      const f1 = isSub ? 659.25 : accent === "accent" ? 587.33 : 440; // E5 / D5 / A4
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g1 = ctx.createGain();
      const g2 = ctx.createGain();

      osc1.type = "sine";
      osc1.frequency.setValueAtTime(f1, time);
      g1.gain.setValueAtTime(0.001, time);
      g1.gain.linearRampToValueAtTime(gainPeak * 0.85, time + 0.004);
      g1.gain.exponentialRampToValueAtTime(0.0008, time + 0.14);

      osc2.type = "sine";
      osc2.frequency.setValueAtTime(f1 * 3.98, time);
      g2.gain.setValueAtTime(0.001, time);
      g2.gain.linearRampToValueAtTime(gainPeak * 0.22, time + 0.002);
      g2.gain.exponentialRampToValueAtTime(0.0008, time + 0.032);

      osc1.connect(g1);
      g1.connect(ctx.destination);
      osc2.connect(g2);
      g2.connect(ctx.destination);

      osc1.start(time);
      osc1.stop(time + 0.15);
      osc2.start(time);
      osc2.stop(time + 0.04);
      return;
    }

    // Default: crisp digital studio ping
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isSub ? "sine" : "triangle";
    const freq = isSub ? 660 : accent === "accent" ? 1320 : 880;
    osc.frequency.setValueAtTime(freq, time);
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(gainPeak * 0.85, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0008, time + 0.055);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.06);
  }

  private isBarSilent(barNum: number): boolean {
    if (!this.cfg.gapEnabled) return false;
    const play = Math.max(1, this.cfg.gapPlayBars);
    const silent = Math.max(1, this.cfg.gapSilentBars);
    const cycle = play + silent;
    const pos = (barNum - 1) % cycle;
    return pos >= play;
  }

  private scheduler = () => {
    const ctx = this.ctx;
    if (!ctx || !this.running) return;

    const scheduleAheadTime = 0.1;

    while (this.nextEventTime < ctx.currentTime + scheduleAheadTime) {
      const ratios = this.getSubdivisionRatios(this.cfg.subdivision);
      const subIdx = this.currentSub % ratios.length;
      const isSub = subIdx > 0;
      const beatIdx = this.currentBeat % this.cfg.beatsPerBar;
      const barNum = this.currentBar;

      const accentLevel: BeatAccentLevel =
        this.cfg.beatAccents[beatIdx] ??
        (beatIdx === 0 ? "accent" : "normal");
      const isSilentBar = this.isBarSilent(barNum);

      // Play audio unless silent bar or silent visual-only mode
      if (!isSilentBar) {
        this.synthesizeClick(this.nextEventTime, accentLevel, isSub);
      }

      // Schedule UI visual beat & edge pulse callback in exact sync with audio
      const delayMs = Math.max(0, (this.nextEventTime - ctx.currentTime) * 1000);
      if (this.cfg.onBeat) {
        const cb = this.cfg.onBeat;
        const evt: BeatTickEvent = {
          beatIndex: beatIdx,
          subIndex: subIdx,
          isSubdivision: isSub,
          isDownbeat: !isSub && beatIdx === 0 && accentLevel !== "mute",
          barNumber: barNum,
          isSilentBar,
          accentLevel,
        };
        window.setTimeout(() => {
          if (this.running) cb(evt);
        }, delayMs);
      }

      // Advance time by this subdivision's duration
      const secondsPerBeat = 60 / this.cfg.bpm;
      this.nextEventTime += secondsPerBeat * ratios[subIdx];

      // Advance counters
      this.currentSub += 1;
      if (this.currentSub >= ratios.length) {
        this.currentSub = 0;
        this.currentBeat += 1;
        if (this.currentBeat >= this.cfg.beatsPerBar) {
          this.currentBeat = 0;
          this.currentBar += 1;

          // Speed Trainer: bump BPM every N bars up to speedTargetBpm
          if (
            this.cfg.speedTrainerEnabled &&
            this.cfg.speedEveryNBars > 0 &&
            (this.currentBar - 1) % this.cfg.speedEveryNBars === 0
          ) {
            const target = this.cfg.speedTargetBpm;
            const step = Math.max(1, this.cfg.speedStepBpm);
            if (this.cfg.bpm < target) {
              const nextBpm = Math.min(target, this.cfg.bpm + step);
              this.cfg.bpm = nextBpm;
              const autoCb = this.cfg.onAutoBpmChange;
              if (autoCb) {
                window.setTimeout(() => {
                  if (this.running) autoCb(nextBpm);
                }, delayMs);
              }
            }
          }
        }
      }
    }
  };

  start() {
    const ctx = this.ensureContext();
    if (!ctx || this.running) return;
    this.running = true;
    this.currentBeat = 0;
    this.currentSub = 0;
    this.currentBar = 1;
    this.nextEventTime = ctx.currentTime + 0.04;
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
      this.noiseBuffer = null;
    }
  }
}

/**
 * Warm continuous orchestral Tuning Reference & String Drone Engine (A=440..444 Hz).
 * Supports single tonic or Root + Perfect Fifth dyad with smooth fade-in/out.
 */
export class DroneEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private oscs: OscillatorNode[] = [];
  private playing = false;

  private freq = 442;
  private timbre: DroneTimbre = "cello";
  private addFifth = false;
  private volume = 0.28;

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

  private tearDownNodes(immediate = false) {
    const ctx = this.ctx;
    if (!ctx) return;
    const oldOscs = this.oscs;
    const oldGain = this.masterGain;
    this.oscs = [];
    this.masterGain = null;
    this.filter = null;

    if (oldGain && !immediate) {
      const now = ctx.currentTime;
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.setValueAtTime(Math.max(0.0001, oldGain.gain.value), now);
      oldGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      window.setTimeout(() => {
        oldOscs.forEach((o) => {
          try {
            o.stop();
            o.disconnect();
          } catch {
            // already stopped
          }
        });
        try {
          oldGain.disconnect();
        } catch {
          // ignore
        }
      }, 170);
    } else {
      oldOscs.forEach((o) => {
        try {
          o.stop();
          o.disconnect();
        } catch {
          // ignore
        }
      });
    }
  }

  private buildVoices() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.tearDownNodes(false);

    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(Math.max(0.001, this.volume), now + 0.18);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(
      this.timbre === "cello"
        ? Math.max(700, this.freq * 4.5)
        : this.timbre === "organ"
          ? Math.max(1200, this.freq * 6)
          : 4000,
      now
    );
    filter.Q.setValueAtTime(0.8, now);

    filter.connect(master);
    master.connect(ctx.destination);

    const freqs = this.addFifth ? [this.freq, this.freq * 1.498307] : [this.freq];
    const created: OscillatorNode[] = [];

    for (let idx = 0; idx < freqs.length; idx++) {
      const f = freqs[idx];
      const weight = idx === 0 ? 1.0 : 0.42;

      if (this.timbre === "cello") {
        // Warm bowed string: slightly detuned sawtooth pair + warm triangle fundamental
        const specs: [OscillatorType, number, number][] = [
          ["sawtooth", -1.6, 0.24 * weight],
          ["sawtooth", +1.6, 0.24 * weight],
          ["triangle", 0, 0.48 * weight],
        ];
        for (const [type, detune, gainVal] of specs) {
          const osc = ctx.createOscillator();
          const vg = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(f, now);
          osc.detune.setValueAtTime(detune, now);
          vg.gain.setValueAtTime(gainVal, now);
          osc.connect(vg);
          vg.connect(filter);
          osc.start(now);
          created.push(osc);
        }
      } else if (this.timbre === "organ") {
        const specs: [OscillatorType, number, number][] = [
          ["sine", 1, 0.55 * weight],
          ["triangle", 2, 0.22 * weight],
          ["sine", 3, 0.08 * weight],
        ];
        for (const [type, mult, gainVal] of specs) {
          const osc = ctx.createOscillator();
          const vg = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(f * mult, now);
          vg.gain.setValueAtTime(gainVal, now);
          osc.connect(vg);
          vg.connect(filter);
          osc.start(now);
          created.push(osc);
        }
      } else {
        const osc = ctx.createOscillator();
        const vg = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, now);
        vg.gain.setValueAtTime(0.85 * weight, now);
        osc.connect(vg);
        vg.connect(filter);
        osc.start(now);
        created.push(osc);
      }
    }

    this.oscs = created;
    this.masterGain = master;
    this.filter = filter;
  }

  configure(opts: {
    freq?: number;
    timbre?: DroneTimbre;
    addFifth?: boolean;
    volume?: number;
  }) {
    const needsRebuild =
      (opts.timbre !== undefined && opts.timbre !== this.timbre) ||
      (opts.addFifth !== undefined && opts.addFifth !== this.addFifth) ||
      (opts.freq !== undefined && Math.abs(opts.freq - this.freq) > 0.05);

    if (opts.freq !== undefined) this.freq = opts.freq;
    if (opts.timbre !== undefined) this.timbre = opts.timbre;
    if (opts.addFifth !== undefined) this.addFifth = opts.addFifth;
    if (opts.volume !== undefined) this.volume = opts.volume;

    if (!this.playing) return;

    if (needsRebuild) {
      this.buildVoices();
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        Math.max(0.001, this.volume),
        this.ctx.currentTime,
        0.04
      );
    }
  }

  start() {
    if (this.playing) return;
    this.playing = true;
    this.buildVoices();
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    this.tearDownNodes(false);
  }

  dispose() {
    this.playing = false;
    this.tearDownNodes(true);
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

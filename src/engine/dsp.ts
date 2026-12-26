/**
 * The listening engine: pure signal processing with no browser APIs, so the exact code
 * that runs in the app also runs in the test suite against synthesized guitar audio.
 *
 * Three jobs:
 *  1. find strums and metronome clicks in a stream of mic samples (`Listener`),
 *  2. decide which chord a strum was (`chordModel`, `classify`, `wrongChord`),
 *  3. read the pitch of one ringing string (`detectPitch`), for the tuner and string check.
 */

/** Open strings, thickest first, as MIDI notes: E2 A2 D3 G3 B3 E4. */
export const TUNING = [40, 45, 50, 55, 59, 64] as const;
const NOTE_LO = 52; // E3
const NOTE_HI = 88; // E6: the range a phone or laptop mic hears well
const HARMONIC_WEIGHT = [1, 0.7, 0.5, 0.35, 0.25];

export const midiHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
export const hzMidi = (hz: number): number => Math.round(69 + 12 * Math.log2(hz / 440));

function normalize(v: Float32Array): Float32Array {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= s;
  return v;
}

/**
 * The pitch-class profile a chord shape should produce, built from its real voicing
 * (which string sounds which note) plus the first few harmonics of each string.
 * `frets` is six numbers, thickest string first; -1 means the string is not played.
 */
export function chordTemplate(frets: readonly number[]): Float32Array {
  const v = new Float32Array(12);
  for (let s = 0; s < 6; s++) {
    if (frets[s] < 0) continue;
    const f0 = midiHz(TUNING[s] + frets[s]);
    for (let h = 1; h <= HARMONIC_WEIGHT.length; h++) {
      const m = Math.round(69 + 12 * Math.log2((f0 * h) / 440));
      if (m < NOTE_LO || m > NOTE_HI) continue;
      v[((m % 12) + 12) % 12] += HARMONIC_WEIGHT[h - 1];
    }
  }
  return normalize(v);
}

/** A chord as the engine knows it: one template per accepted fingering. */
export interface ChordModel {
  name: string;
  templates: Float32Array[];
}

/** Build a model from every fingering that should count as this chord. */
export function chordModel(name: string, voicings: readonly (readonly number[])[]): ChordModel {
  return { name, templates: voicings.map(chordTemplate) };
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < 12; i++) s += a[i] * b[i];
  return s;
}

/** How well a strum matches a chord, 0 to 1: the best match over its fingerings. */
export function match(chroma: Float32Array, model: ChordModel): number {
  let best = 0;
  for (const t of model.templates) best = Math.max(best, dot(chroma, t));
  return best;
}

/** Two chords one note apart sound too alike through a phone mic to be told apart fairly. */
export function alike(a: ChordModel, b: ChordModel): boolean {
  for (const x of a.templates) for (const y of b.templates) if (1 - dot(x, y) < 0.12) return true;
  return false;
}

export type Label = 'A' | 'B' | '?' | 'X';

/** Which of two known chords is this? 'A', 'B', or '?' when it is too close to call. */
export function classify(chroma: Float32Array, a: ChordModel, b: ChordModel, margin = 0.035) {
  const d = match(chroma, a) - match(chroma, b);
  const label: Label = d > margin ? 'A' : d < -margin ? 'B' : '?';
  return { label, d };
}

/** Every chord ranked by how well it matches, best first. */
export function identify(chroma: Float32Array, library: readonly ChordModel[]) {
  return library.map((c) => ({ name: c.name, score: match(chroma, c) })).sort((x, y) => y.score - x.score);
}

export const WRONG_MARGIN = 0.09;

/**
 * Is this strum clearly some other chord than the one wanted? Returns its name, or null.
 * It has to beat the wanted chord by a clear margin, and near-twins of the wanted chord
 * never count as wrong.
 */
export function wrongChord(
  chroma: Float32Array,
  want: ChordModel,
  library: readonly ChordModel[],
  skip: ChordModel | null = null,
  margin = WRONG_MARGIN,
): string | null {
  const wanted = match(chroma, want);
  let best: { name: string; score: number } | null = null;
  for (const c of library) {
    if (c === want || c === skip || c.name === want.name || alike(c, want)) continue;
    const score = match(chroma, c);
    if (score - wanted > margin && (!best || score > best.score)) best = { name: c.name, score };
  }
  return best ? best.name : null;
}

// ---------------------------------------------------------------------------------------
// Spectrum
// ---------------------------------------------------------------------------------------

function hann(n: number): Float32Array {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

/** Goertzel magnitude of one frequency over a windowed slice of a ring buffer. */
function goertzel(
  ring: Float32Array,
  mask: number,
  start: number,
  n: number,
  win: Float32Array,
  freq: number,
  sr: number,
): number {
  const c = 2 * Math.cos((2 * Math.PI * freq) / sr);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const s0 = ring[(start + i) & mask] * win[i] + c * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const p = s1 * s1 + s2 * s2 - c * s1 * s2;
  return Math.sqrt(p > 0 ? p : 0);
}

function chromaOf(ring: Float32Array, mask: number, start: number, n: number, win: Float32Array, sr: number) {
  const v = new Float32Array(12);
  for (let m = NOTE_LO; m <= NOTE_HI; m++) v[m % 12] += goertzel(ring, mask, start, n, win, midiHz(m), sr);
  return normalize(v);
}

/** Chroma of a plain buffer, for tests and one-off checks. */
export function chromaOfBuffer(buf: Float32Array, sr: number, start = 0, len = WINDOW): Float32Array {
  const ring = new Float32Array(RING);
  for (let i = 0; i < len; i++) ring[i] = buf[start + i] ?? 0;
  return chromaOf(ring, RING - 1, 0, len, hann(len), sr);
}

// ---------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

function biquad(type: 'lp' | 'hp' | 'bp', fc: number, q: number, sr: number): Biquad {
  const w = (2 * Math.PI * fc) / sr;
  const cs = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  const a0 = 1 + al;
  let b0: number, b1: number, b2: number;
  if (type === 'lp') [b0, b1, b2] = [(1 - cs) / 2, 1 - cs, (1 - cs) / 2];
  else if (type === 'hp') [b0, b1, b2] = [(1 + cs) / 2, -(1 + cs), (1 + cs) / 2];
  else [b0, b1, b2] = [al, 0, -al];
  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: (-2 * cs) / a0,
    a2: (1 - al) / a0,
    x1: 0,
    x2: 0,
    y1: 0,
    y2: 0,
  };
}

function step(f: Biquad, x: number): number {
  const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
  f.x2 = f.x1;
  f.x1 = x;
  f.y2 = f.y1;
  f.y1 = y;
  return y;
}

// ---------------------------------------------------------------------------------------
// Streaming listener
// ---------------------------------------------------------------------------------------

const SUB = 256; // samples per energy reading at 48 kHz: about 5 ms
/** The engine's sizes are written for 48 kHz and scaled to whatever rate the device really runs at. */
const REF_RATE = 48000;
const RING = 65536;
/** Samples analysed per strum. Shorter answers sooner; this length scored the same as twice as long. */
export const WINDOW = 8192;

export interface Strum {
  /** Mic-clock time of the strum's onset. */
  t: number;
  /** 'A' wanted chord, 'B' the chord before it, 'X' clearly a third chord, '?' too close to call. */
  label: Label;
  /** For 'X': the chord it sounded like. */
  other: string | null;
  /** Best match across the whole library, whatever was wanted. */
  heard: string | null;
  d: number;
  energy: number;
  /** The strum's pitch-class profile, when it was analysed. */
  chroma: Float32Array | null;
}

export interface Click {
  t: number;
}

export interface Wanted {
  a: ChordModel | null;
  b: ChordModel | null;
}

export interface ListenerOptions {
  /** Which chord should a strum at time t be, and which one came before it? */
  wantedAt: (t: number) => Wanted;
  library?: readonly ChordModel[];
  window?: number;
  onStrum?: (s: Strum) => void;
  onClick?: (c: Click) => void;
  /** Fires the instant a strum starts, before the chord is known. */
  onOnset?: (t: number) => void;
}

interface Pending {
  t: number;
  at: number;
  energy: number;
}

/**
 * Feed it mic buffers with the clock time of their first sample. It reports strums
 * (with the chord it heard) and any metronome clicks the mic overheard.
 */
export class Listener {
  /** Loudness of the strum band right now, for a level meter. */
  level = 0;

  private readonly sr: number;
  private readonly opts: ListenerOptions;
  private readonly ring = new Float32Array(RING);
  private readonly mask = RING - 1;
  private readonly size: number;
  /** Samples per energy reading: always about 5 ms, whatever the sample rate. */
  private readonly sub: number;
  private readonly win: Float32Array;
  private readonly lo: Biquad[];
  private readonly hi: Biquad;
  private n = 0;
  private accLo = 0;
  private accHi = 0;
  private accN = 0;
  private subAt = 0;
  private histLo: number[] = [];
  private histHi: number[] = [];
  private noiseLo = 1e-7;
  private noiseHi = 1e-7;
  private lastStrum = -1;
  private lastClick = -1;
  private pending: Pending[] = [];
  private tBase: number | null = null;
  private bleedFloor = 0;
  private bleedWatch = 0;
  private bleedMax = 0;
  private bleedSamples: number[] = [];

  constructor(sampleRate: number, opts: ListenerOptions) {
    this.sr = sampleRate;
    this.opts = opts;
    const scale = sampleRate / REF_RATE;
    // A Bluetooth mic can run at 16 kHz: the same stretch of time is then far fewer samples.
    this.size = Math.max(1024, Math.min(RING / 2, Math.round((opts.window ?? WINDOW) * scale)));
    this.sub = Math.max(48, Math.round(SUB * scale));
    this.win = hann(this.size);
    this.lo = [
      biquad('hp', 70, 0.707, sampleRate),
      biquad('lp', 900, 0.707, sampleRate),
      biquad('lp', 900, 0.707, sampleRate),
    ];
    this.hi = biquad('bp', 2000, 2, sampleRate);
  }

  process(buf: Float32Array, t0: number): void {
    // Keep one steady clock: re-anchor only if the caller's clock jumps.
    if (this.tBase == null || Math.abs(this.tBase + this.n / this.sr - t0) > 0.08)
      this.tBase = t0 - this.n / this.sr;
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i];
      this.ring[this.n & this.mask] = x;
      const l = step(this.lo[2], step(this.lo[1], step(this.lo[0], x)));
      const h = step(this.hi, x);
      this.accLo += l * l;
      this.accHi += h * h;
      if (this.accN === 0) this.subAt = this.n;
      this.accN++;
      this.n++;
      if (this.accN === this.sub) this.reading();
    }
    this.flush();
  }

  /** Call after a count-in: strums must then be clearly louder than the click's leak into the mic. */
  calibrateBleed(): number {
    const m = median(this.bleedSamples);
    this.bleedFloor = m == null ? 0 : m * 4;
    return this.bleedFloor;
  }

  private reading(): void {
    const eLo = this.accLo / this.sub;
    const eHi = this.accHi / this.sub;
    const t = (this.tBase ?? 0) + this.subAt / this.sr;
    this.accLo = this.accHi = this.accN = 0;
    this.level = Math.sqrt(eLo);
    if (this.bleedWatch > 0) {
      if (eLo > this.bleedMax) this.bleedMax = eLo;
      if (--this.bleedWatch === 0) this.bleedSamples.push(this.bleedMax);
    }
    // Slow floor trackers: drop at once, creep up.
    this.noiseLo = eLo < this.noiseLo ? eLo : this.noiseLo * 1.002 + 1e-12;
    this.noiseHi = eHi < this.noiseHi ? eHi : this.noiseHi * 1.002 + 1e-12;

    // Compare with the 8 readings before the previous one: about 45 ms of context.
    const hl = this.histLo;
    const hh = this.histHi;
    const from = Math.max(0, hl.length - 9);
    const to = hl.length - 1;
    let pl = 0;
    let ph = 0;
    let cnt = 0;
    for (let k = from; k < to; k++) {
      pl += hl[k];
      ph += hh[k];
      cnt++;
    }
    if (cnt) {
      pl /= cnt;
      ph /= cnt;
    }
    if (cnt >= 4) {
      const floorLo = Math.max(2e-7, this.noiseLo * 12, this.bleedFloor);
      if (eLo > floorLo && eLo > pl * 2.2 && t - this.lastStrum > 0.18) {
        this.lastStrum = t;
        this.opts.onOnset?.(t);
        this.pending.push({ t, at: this.subAt + Math.round(0.03 * this.sr), energy: eLo });
      }
      const floorHi = Math.max(1e-7, this.noiseHi * 20);
      if (eHi > floorHi && eHi > ph * 5 && eHi > eLo * 0.5 && t - this.lastClick > 0.12) {
        this.lastClick = t;
        this.bleedWatch = 5;
        this.bleedMax = eLo;
        this.opts.onClick?.({ t });
      }
    }
    hl.push(eLo);
    hh.push(eHi);
    if (hl.length > 24) {
      hl.shift();
      hh.shift();
    }
  }

  /** Once enough sound has arrived after a strum, work out which chord it was. */
  private flush(): void {
    while (this.pending.length && this.n >= this.pending[0].at + this.size) {
      const p = this.pending.shift()!;
      const { a, b } = this.opts.wantedAt(p.t);
      const lib = this.opts.library;
      let label: Label = '?';
      let d = 0;
      let other: string | null = null;
      let heard: string | null = null;
      const chroma =
        a && (b || lib) ? chromaOf(this.ring, this.mask, p.at, this.size, this.win, this.sr) : null;
      if (a && b && chroma) ({ label, d } = classify(chroma, a, b));
      else if (a) label = 'A';
      if (chroma && a && lib?.length) {
        heard = identify(chroma, lib)[0].name;
        // Whichever of the two it leans towards, a third chord that clearly beats that one wins.
        const ref = label === 'B' && b ? b : a;
        other = wrongChord(chroma, ref, lib, ref === a ? b : a);
        if (other) label = 'X';
      }
      this.opts.onStrum?.({ t: p.t, label, d, other, heard, energy: p.energy, chroma });
    }
  }
}

// ---------------------------------------------------------------------------------------
// Timing
// ---------------------------------------------------------------------------------------

export function median(a: readonly number[]): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * The delay between "click scheduled" and "click heard by the mic", measured on the
 * count-in. A strum played exactly with the click reaches the mic with the same delay.
 */
export function latencyFromClicks(scheduled: readonly number[], heard: readonly Click[]): number | null {
  const offs: number[] = [];
  for (const ts of scheduled) {
    let best: number | null = null;
    for (const h of heard) {
      const o = h.t - ts;
      if (o > -0.02 && o < 0.4 && (best == null || o < best)) best = o;
    }
    if (best != null) offs.push(best);
  }
  if (offs.length < 3) return null;
  const med = median(offs)!;
  const spread = median(offs.map((o) => Math.abs(o - med)))!;
  return spread < 0.03 ? med : null;
}

/** How far from the beat still counts as on it: tighter at fast tempos, never under 90 ms. */
export const tolerance = (beat: number): number => Math.min(0.17, Math.max(0.09, 0.16 * beat));

export type BarStatus = 'on' | 'late' | 'early' | 'miss' | 'unsure';

export interface BarResult {
  status: BarStatus;
  /** Seconds from beat 1; negative is early. */
  offset: number | null;
  /** A miss with no strum heard at all. */
  silent?: boolean;
  /** A miss because a different chord landed on the beat: its name. */
  wrong?: string | null;
}

/** Judge one bar: did the wanted chord arrive, and where against beat 1 (at clock time T)? */
export function scoreBar(
  T: number,
  barDur: number,
  beat: number,
  strums: readonly Strum[],
  latency: number,
): BarResult {
  const tol = tolerance(beat);
  const from = T - Math.min(0.3 * beat, 0.25);
  const to = T + barDur - 0.3 * beat;
  let sawOther = false;
  let sawUnsure = false;
  let first: number | null = null;
  let best: number | null = null;
  let wrong: string | null = null;
  for (const s of strums) {
    const t = s.t - latency;
    if (t < from || t >= to) continue;
    if (s.label === 'A') {
      const off = t - T;
      if (first == null) first = off;
      // An early brush of the strings does not spoil a strum that then lands on the beat.
      if (Math.abs(off) <= tol && (best == null || Math.abs(off) < Math.abs(best))) best = off;
    } else if (s.label === '?') sawUnsure = true;
    else {
      sawOther = true;
      if (s.label === 'X' && s.other && Math.abs(t - T) <= tol * 1.6) wrong = s.other;
    }
  }
  if (best != null) return { status: 'on', offset: best };
  if (first != null) return { status: first > tol ? 'late' : 'early', offset: first };
  if (sawUnsure && !sawOther) return { status: 'unsure', offset: null };
  return { status: 'miss', offset: null, silent: !sawOther && !sawUnsure, wrong };
}

// ---------------------------------------------------------------------------------------
// Pitch of one string
// ---------------------------------------------------------------------------------------

export interface Pitch {
  hz: number;
  /** 0 to 1: how cleanly periodic the sound is. A single ringing string is above 0.85. */
  clarity: number;
}

/** Pitch of a single ringing string, by the YIN method. Null when there is no clear pitch. */
export function detectPitch(buf: Float32Array, sr: number, fMin = 65, fMax = 420): Pitch | null {
  const n = buf.length;
  const tMin = Math.floor(sr / fMax);
  const tMax = Math.min(Math.floor(sr / fMin), (n >> 1) - 1);
  const d = new Float32Array(tMax + 2);
  const w = n - tMax - 1;
  let e = 0;
  for (let i = 0; i < w; i++) e += buf[i] * buf[i];
  if (e / w < 1e-6) return null; // too quiet
  for (let t = 1; t <= tMax + 1; t++) {
    let s = 0;
    for (let i = 0; i < w; i++) {
      const x = buf[i] - buf[i + t];
      s += x * x;
    }
    d[t] = s;
  }
  let run = 0;
  for (let t = 1; t <= tMax + 1; t++) {
    run += d[t];
    d[t] = run ? (d[t] * t) / run : 1;
  }
  let best = -1;
  for (let t = tMin; t <= tMax; t++) {
    if (d[t] < 0.15 && d[t] <= d[t + 1]) {
      while (t + 1 <= tMax && d[t + 1] < d[t]) t++;
      best = t;
      break;
    }
  }
  if (best < 0) {
    // Nothing under the strict line: take the deepest dip if it is deep enough.
    let lo = 1;
    for (let t = tMin; t <= tMax; t++) {
      if (d[t] < lo && d[t] <= d[t - 1] && d[t] <= d[t + 1]) {
        lo = d[t];
        best = t;
      }
    }
    if (best < 0 || lo > 0.4) return null;
  }
  const a = d[best - 1];
  const b = d[best];
  const c = d[best + 1];
  const den = a - 2 * b + c;
  const shift = den ? (0.5 * (a - c)) / den : 0;
  return { hz: sr / (best + shift), clarity: 1 - b };
}

export const STRING_HZ = TUNING.map(midiHz);

/** The open string nearest to a pitch, and how far off in cents (negative is flat). */
export function nearestString(hz: number): { string: number; cents: number } {
  let string = 0;
  let cents = 1e9;
  STRING_HZ.forEach((f, i) => {
    const c = 1200 * Math.log2(hz / f);
    if (Math.abs(c) < Math.abs(cents)) {
      cents = c;
      string = i;
    }
  });
  return { string, cents };
}

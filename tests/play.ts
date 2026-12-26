/** Plays a whole simulated run through the listening engine, the way the app does it live. */
import { Listener, latencyFromClicks, type BarResult, type Click, type Strum } from '../src/engine/dsp';
import { CHORDS, library, piece, type ChordName } from '../src/music/chords';
import {
  barStart,
  judge,
  makeTimeline,
  tally,
  wantedAt,
  type Tally,
  type Timeline,
} from '../src/run/timeline';
import { SR, addClick, addNoise, addStrum, rng } from './synth';

export interface Bar {
  /** Chord actually played. Default: the right one. */
  chord?: ChordName;
  /** Seconds off beat 1. */
  offset?: number;
  /** Nothing played. */
  skip?: boolean;
  drop?: number[];
}

export interface Play {
  key: string;
  bpm: number;
  bars: number;
  beats?: 2 | 4;
  /** Speaker-to-mic delay. */
  latency?: number;
  /** How loudly the mic overhears the click. 0: headphones. */
  click?: number;
  /** Strum on every beat, not only beat 1. */
  everyBeat?: boolean;
  noise?: number;
  amp?: number;
  seed?: number;
  /** Seconds per set; breathers go between sets. */
  setLen?: number;
  /** Sample rate the mic runs at: 48000, 24000 or 16000. */
  rate?: number;
  /** Hats and shaker playing through the speaker while the mic listens. */
  hats?: number;
  bar?: (k: number, want: ChordName) => Bar;
}

export interface Played {
  tl: Timeline;
  results: (BarResult | undefined)[];
  tally: Tally;
  latency: number;
  strums: Strum[];
}

export function play(p: Play): Played {
  const rand = rng(p.seed ?? 3);
  const pc = piece(p.key)!;
  const beats = p.beats ?? 4;
  const beat = 60 / p.bpm;
  const cfg = {
    bpm: p.bpm,
    beats,
    len: p.bars * beats * beat,
    sound: 'click' as const,
    mic: true,
    rec: false,
    demo: true,
    setLen: p.setLen,
  };
  const tl = makeTimeline(pc, cfg, 0.6);
  const lat = p.latency ?? 0.11;
  const clickAmp = p.click ?? 0.08;
  const buf = new Float32Array(Math.ceil((tl.Tend + 2) * SR));
  const scheduled: number[] = [];
  for (let k = 0; k < tl.total; k++) {
    const t = tl.T0 + k * beat;
    if (k < 4) scheduled.push(t);
    if (clickAmp) addClick(buf, t + lat, k % beats === 0 ? 2200 : 1700, clickAmp);
  }
  for (let k = 0; k < tl.bars; k++) {
    const want = tl.seq[k % tl.seq.length];
    const b = p.bar?.(k, want) ?? {};
    if (b.skip) continue;
    const T = barStart(tl, k);
    const frets = CHORDS[b.chord ?? want].frets;
    addStrum(buf, T + lat + (b.offset ?? 0), frets, rand, { drop: b.drop, amp: p.amp });
    if (p.everyBeat)
      for (let j = 1; j < beats; j++)
        addStrum(buf, T + lat + j * beat, frets, rand, { amp: (p.amp ?? 0.12) * 0.7 });
  }
  addNoise(buf, p.noise ?? 0.004, rand);

  const strums: Strum[] = [];
  const clicks: Click[] = [];
  let latency = 0.08;
  // The app's mic-safe groove: bursts of hiss above 6 kHz on every eighth note.
  if (p.hats) for (let t = tl.Tb0; t < tl.Tend; t += beat / 2) addHat(buf, t + lat, p.hats, rand);
  // A mic that runs slower than 48 kHz, as Bluetooth headsets do.
  const rate = p.rate ?? SR;
  const step = SR / rate;
  const mic = step === 1 ? buf : Number.isInteger(step) ? decimate(buf, step) : resample(buf, step);
  const L = new Listener(rate, {
    library: library(),
    wantedAt: (t) => wantedAt(tl, t, latency),
    onStrum: (s) => strums.push(s),
    onClick: (c) => clicks.push(c),
  });
  const results: (BarResult | undefined)[] = [];
  let calibrated = false;
  for (let pos = 0; pos + 1024 <= mic.length; pos += 1024) {
    const now = (pos + 1024) / rate;
    L.process(mic.subarray(pos, pos + 1024), pos / rate);
    if (!calibrated && now > tl.Tl0 - 0.06) {
      calibrated = true;
      const l = latencyFromClicks(scheduled, clicks);
      if (l != null) latency = l;
      L.calibrateBleed();
    }
    judge(tl, strums, latency, now, results);
  }
  judge(tl, strums, latency, tl.Tend + 2, results, tl.bars, true);
  return { tl, results, tally: tally(tl, results, strums, latency), latency, strums };
}

/** A crude low-pass and drop: enough to stand in for a mic that samples more slowly. */
function decimate(buf: Float32Array, step: number): Float32Array {
  const out = new Float32Array(Math.floor(buf.length / step));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let j = 0; j < step; j++) s += buf[i * step + j];
    out[i] = s / step;
  }
  return out;
}

/** A hi-hat as a mic hears it: 40 ms of hiss with nothing below about 6 kHz. */
function addHat(buf: Float32Array, t: number, amp: number, rand: () => number): void {
  const st = Math.floor(t * SR);
  let a = 0;
  let b = 0;
  for (let n = 0; n < SR * 0.04 && st + n < buf.length; n++) {
    if (st + n < 0) continue;
    // White noise through two differences: a steep high-pass.
    const x = rand() * 2 - 1;
    const d1 = x - a;
    a = x;
    const d2 = d1 - b;
    b = d1;
    buf[st + n] += amp * 0.5 * d2 * Math.exp((-n / SR) * 70);
  }
}

/** Straight-line resampling for rates that do not divide 48 kHz evenly, such as 44.1 kHz. */
function resample(buf: Float32Array, step: number): Float32Array {
  const out = new Float32Array(Math.floor((buf.length - 1) / step));
  for (let i = 0; i < out.length; i++) {
    const x = i * step;
    const k = Math.floor(x);
    out[i] = buf[k] + (buf[k + 1] - buf[k]) * (x - k);
  }
  return out;
}

/**
 * A stand-in guitar and metronome for the tests: enough like the real thing, through a
 * phone mic, to exercise the listening engine. Deterministic, so failures reproduce.
 */
import { TUNING, midiHz } from '../src/engine/dsp';

export const SR = 48000;

export function rng(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface StrumOptions {
  /** Detune in cents. */
  cents?: number;
  /** Strings (0 thickest) that fail to ring. */
  drop?: number[];
  amp?: number;
}

/** Add one strummed chord to a buffer at time t (seconds from the buffer's start). */
export function addStrum(
  buf: Float32Array,
  t: number,
  frets: readonly number[],
  rand: () => number,
  o: StrumOptions = {},
): void {
  const amp = o.amp ?? 0.12;
  let k = 0;
  frets.forEach((f, i) => {
    if (f < 0 || o.drop?.includes(i)) return;
    const f0 = midiHz(TUNING[i] + f) * Math.pow(2, ((o.cents ?? 0) + (rand() - 0.5) * 8) / 1200);
    const st = Math.floor((t + k++ * 0.012) * SR);
    for (let h = 1; h <= 8; h++) {
      const fr = f0 * h;
      if (fr > 6000) break;
      let a = (amp / Math.pow(h, 1.1)) * (0.6 + rand() * 0.8);
      // A phone mic barely hears the bottom octave.
      if (fr < 150) a *= 0.15;
      else if (fr < 250) a *= 0.5;
      const dec = 2 + h * 1.2;
      const ph = rand() * 6.28;
      for (let n = 0; st + n < buf.length && n < SR * 1.5; n++) {
        if (st + n < 0) continue;
        const x = n / SR;
        buf[st + n] +=
          a * Math.exp(-dec * x) * Math.sin(2 * Math.PI * fr * x + ph) * (1 - Math.exp(-x * 400));
      }
    }
  });
}

/** A metronome click as the mic overhears it. */
export function addClick(buf: Float32Array, t: number, hz: number, amp: number): void {
  const st = Math.floor(t * SR);
  for (let n = 0; n < SR * 0.05 && st + n < buf.length; n++) {
    if (st + n < 0) continue;
    const x = n / SR;
    buf[st + n] += amp * Math.exp(-x * 90) * Math.sin(2 * Math.PI * hz * x);
  }
}

/** One plucked string, weak at the bottom the way a small mic hears it. */
export function pluck(hz: number, secs: number, rand: () => number, amp = 0.15): Float32Array {
  const buf = new Float32Array(Math.floor(secs * SR));
  for (let h = 1; h <= 8; h++) {
    const fr = hz * h;
    let a = amp / Math.pow(h, 1.1);
    if (fr < 150) a *= 0.15;
    else if (fr < 250) a *= 0.5;
    const dec = 0.8 + h * 0.5;
    for (let n = 0; n < buf.length; n++) {
      const x = n / SR;
      buf[n] += a * Math.exp(-dec * x) * Math.sin(2 * Math.PI * fr * x + h) * (1 - Math.exp(-x * 300));
    }
  }
  addNoise(buf, 0.004, rand);
  return buf;
}

export function addNoise(buf: Float32Array, amp: number, rand: () => number): void {
  for (let i = 0; i < buf.length; i++) buf[i] += (rand() - 0.5) * amp;
}

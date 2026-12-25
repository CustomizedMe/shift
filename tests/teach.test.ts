/**
 * "Teach the mic your chord": a player's own version of a chord is accepted once taught,
 * and teaching it does not make the app deaf to real mistakes.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { chromaOfBuffer, wrongChord } from '../src/engine/dsp';
import { CHORDS, ORDER, library, model, setVoices, tooAlike } from '../src/music/chords';
import { SR, addNoise, addStrum, rng } from './synth';

/** G with the high E string left open: a very common way to play it "wrong but steady". */
const MY_G = [3, 2, 0, 0, 0, 0];

function heard(frets: readonly number[], rand: () => number, cents = 0): Float32Array {
  const buf = new Float32Array(SR * 0.6);
  addStrum(buf, 0.01, frets, rand, { cents });
  addNoise(buf, 0.004, rand);
  return chromaOfBuffer(buf, SR, Math.floor(0.04 * SR));
}

/** What the Teach screen stores: the average of three strums, normalised and rounded. */
function learn(takes: Float32Array[]): number[] {
  const avg = new Float32Array(12);
  for (const t of takes) for (let i = 0; i < 12; i++) avg[i] += t[i];
  const norm = Math.hypot(...avg) || 1;
  return Array.from(avg, (x) => Math.round((x / norm) * 1000) / 1000);
}

afterEach(() => setVoices({}));

describe('a taught chord', () => {
  it('is flagged before it is taught and accepted after', () => {
    const rand = rng(21);
    expect(wrongChord(heard(MY_G, rand), model('G'), library())).not.toBeNull();

    setVoices({ G: [learn([heard(MY_G, rand), heard(MY_G, rand), heard(MY_G, rand)])] });
    for (const cents of [0, 10, -10]) {
      expect(wrongChord(heard(MY_G, rand, cents), model('G'), library())).toBeNull();
    }
    // The textbook G still counts.
    expect(wrongChord(heard(CHORDS.G.frets, rand), model('G'), library())).toBeNull();
  });

  it('does not hide real mistakes', () => {
    const rand = rng(22);
    const count = () => {
      let n = 0,
        caught = 0,
        falseFlags = 0;
      for (const played of ORDER) {
        const c = heard(CHORDS[played].frets, rand);
        if (wrongChord(c, model(played), library())) falseFlags++;
        for (const want of ORDER) {
          if (want === played || tooAlike(want, played)) continue;
          n++;
          if (wrongChord(c, model(want), library())) caught++;
        }
      }
      return { rate: caught / n, falseFlags };
    };
    const before = count();
    setVoices({ G: [learn([heard(MY_G, rand), heard(MY_G, rand), heard(MY_G, rand)])] });
    const after = count();
    console.log(
      `wrong chords caught: ${(before.rate * 100).toFixed(1)}% before teaching, ${(after.rate * 100).toFixed(1)}% after`,
    );
    expect(after.rate).toBeGreaterThan(0.95);
    expect(after.falseFlags).toBeLessThanOrEqual(before.falseFlags);
    // Wanting G and playing a clean C or D is still caught.
    expect(wrongChord(heard(CHORDS.C.frets, rand), model('G'), library())).toBe('C');
    expect(wrongChord(heard(CHORDS.D.frets, rand), model('G'), library())).toBe('D');
  });
});

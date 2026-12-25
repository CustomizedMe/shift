/**
 * How well does the engine name chords? Every chord is strummed clean and rough (out of
 * tune, noisy, strings missing, other fingerings) and judged against every wanted chord.
 * The numbers printed here are the ones quoted in the README.
 */
import { describe, expect, it } from 'vitest';
import { chromaOfBuffer, identify, wrongChord } from '../src/engine/dsp';
import { CHORDS, ORDER, library, model, tooAlike, type Chord, type ChordName } from '../src/music/chords';
import { SR, addNoise, addStrum, rng } from './synth';

type Rough = { cents?: number; noise?: number; drop?: number[] };
const ROUGH: Rough[] = [
  {},
  { cents: 12 },
  { cents: -12 },
  { noise: 0.02 },
  { drop: [5] },
  { drop: [0] },
  { drop: [4] },
  { cents: 8, noise: 0.012 },
];

function heard(frets: readonly number[], o: Rough, rand: () => number): Float32Array {
  const buf = new Float32Array(SR * 0.6);
  addStrum(buf, 0.01, frets, rand, o);
  addNoise(buf, o.noise ?? 0.004, rand);
  return chromaOfBuffer(buf, SR, Math.floor(0.04 * SR));
}

describe('naming chords', () => {
  it('catches a wrong chord and leaves a right chord alone', () => {
    const rand = rng(11);
    const lib = library();
    let rightN = 0,
      falseWrong = 0,
      wrongN = 0,
      caught = 0,
      top1 = 0;
    const flags: string[] = [];
    for (const played of ORDER) {
      for (const o of ROUGH) {
        const c = heard(CHORDS[played].frets, o, rand);
        if (identify(c, lib)[0].name === played) top1++;
        for (const want of ORDER) {
          if (want === played) {
            rightN++;
            const w = wrongChord(c, model(want), lib);
            if (w) {
              falseWrong++;
              flags.push(`${want} heard as ${w} ${JSON.stringify(o)}`);
            }
          } else if (!tooAlike(want, played)) {
            wrongN++;
            if (wrongChord(c, model(want), lib)) caught++;
          }
        }
      }
    }
    console.log(
      `right chord wrongly flagged: ${falseWrong} of ${rightN}${flags.length ? ' (' + flags.join('; ') + ')' : ''}`,
    );
    console.log(`wrong chord caught: ${caught} of ${wrongN} (${((caught / wrongN) * 100).toFixed(1)}%)`);
    console.log(`best match is the chord played: ${top1} of ${ORDER.length * ROUGH.length}`);
    expect(falseWrong).toBeLessThanOrEqual(2);
    expect(caught / wrongN).toBeGreaterThan(0.95);
  });

  it('accepts the other common fingerings of a chord, even played roughly', () => {
    const rand = rng(5);
    const lib = library();
    let n = 0,
      flagged = 0,
      named = 0;
    const bad: string[] = [];
    for (const name of ORDER) {
      const ch: Chord = CHORDS[name];
      for (const frets of ch.also ?? []) {
        for (const o of ROUGH) {
          const c = heard(frets, o, rand);
          n++;
          const w = wrongChord(c, model(name), lib);
          if (w) {
            flagged++;
            bad.push(`${name} ${frets.join('')} as ${w}`);
          }
          if (identify(c, lib)[0].name === name) named++;
        }
      }
    }
    console.log(
      `other fingerings wrongly flagged: ${flagged} of ${n}; named correctly: ${named} of ${n} ${bad.slice(0, 6).join('; ')}`,
    );
    expect(flagged).toBeLessThanOrEqual(1);
  });

  it('still hears G when it is not hit perfectly', () => {
    // Strums that catch only some of the strings, every fingering of G, against the chords it is usually paired with.
    const rand = rng(9);
    const lib = library();
    const partial: number[][] = [[], [0], [5], [0, 1], [4, 5], [0, 5], [1], [0, 1, 5], [3], [2]];
    const voicings = [CHORDS.G.frets, ...CHORDS.G.also];
    let n = 0,
      flagged = 0,
      asG = 0;
    const versus: ChordName[] = ['Em', 'C', 'D', 'Am'];
    const lost: Record<string, number> = {};
    for (const frets of voicings)
      for (const drop of partial)
        for (const cents of [0, 10, -10]) {
          const c = heard(frets, { drop, cents }, rand);
          n++;
          if (wrongChord(c, model('G'), lib)) flagged++;
          const best = identify(c, lib)[0].name;
          if (best === 'G' || tooAlike('G', best as ChordName)) asG++;
          else lost[best] = (lost[best] ?? 0) + 1;
          for (const v of versus)
            if (wrongChord(c, model('G'), lib, model(v)))
              lost['flag vs ' + v] = (lost['flag vs ' + v] ?? 0) + 1;
        }
    console.log(`rough G: wrongly flagged ${flagged} of ${n}; best match is G in ${asG} of ${n}`, lost);
    expect(flagged / n).toBeLessThan(0.05);
  });
});

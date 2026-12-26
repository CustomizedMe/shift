/** The tuner and the string check, fed simulated strings 40 ms at a time. */
import { describe, expect, it } from 'vitest';
import { readPitch } from '../src/audio/mic';
import { STRING_HZ, TUNING, midiHz } from '../src/engine/dsp';
import { StringCheck, Tuner, type TunerView } from '../src/engine/tuner';
import { CHORDS } from '../src/music/chords';
import { SR, addNoise, pluck, rng } from './synth';

const cents = (hz: number, c: number) => hz * Math.pow(2, c / 1200);
const HOP = Math.floor(0.04 * SR);

/** Step through a sound in 40 ms hops, the way the live meter reads it. */
function* windows(buf: Float32Array, fMax: number) {
  for (let end = HOP; end <= buf.length; end += HOP) {
    const win = new Float32Array(4096);
    const st = Math.max(0, end - 4096);
    win.set(buf.subarray(st, end), 4096 - (end - st));
    yield readPitch(win, SR, 65, fMax);
  }
}
function tune(t: Tuner, buf: Float32Array): (TunerView | null)[] {
  return [...windows(buf, 420)].map((p) => t.feed(p));
}
const settled = (views: (TunerView | null)[]): TunerView => views.filter(Boolean).at(-1)!;

describe('tuner', () => {
  const rand = rng(2);

  it('shows nothing for room noise', () => {
    const buf = new Float32Array(SR);
    addNoise(buf, 0.04, rand);
    expect(tune(new Tuner(), buf).every((v) => v === null || v.string < 0)).toBe(true);
  });

  it('reads every string to within 2 cents, and answers within about 100 ms', () => {
    for (let s = 0; s < 6; s++) {
      const views = tune(new Tuner(), pluck(cents(STRING_HZ[s], 9), 0.8, rand));
      const first = views.findIndex(Boolean);
      const v = settled(views);
      expect(first).toBeLessThanOrEqual(3);
      expect(v.string).toBe(s);
      expect(Math.abs(v.cents - 9)).toBeLessThan(2);
      expect(v.message).toMatch(/too high/);
    }
  });

  it('ticks a string off once it holds in tune', () => {
    const t = new Tuner();
    const v = settled(tune(t, pluck(STRING_HZ[1], 1, rand)));
    expect(v.inTune).toBe(true);
    expect(v.done[1]).toBe(true);
    expect(v.message).toMatch(/5 to go/);
  });

  it('still gives a direction for a string that is far out', () => {
    const v = settled(tune(new Tuner(), pluck(cents(STRING_HZ[2], -100), 0.8, rand)));
    expect(v.string).toBe(2);
    expect(v.message).toMatch(/too low/);
  });

  it('follows a string while it is being tuned up', () => {
    const buf = new Float32Array(SR * 2);
    let ph = 0;
    for (let n = 0; n < buf.length; n++) {
      const hz = cents(STRING_HZ[4], -40 + 40 * Math.min(1, n / (SR * 1.5)));
      ph += (2 * Math.PI * hz) / SR;
      buf[n] = 0.1 * Math.sin(ph) + 0.05 * Math.sin(2 * ph) + 0.03 * Math.sin(3 * ph);
    }
    const views = tune(new Tuner(), buf);
    const at = (sec: number) => views[Math.round(sec / 0.04) - 1]!;
    expect(at(0.5).cents).toBeLessThan(-20);
    const arrived = views.findIndex((v, i) => i > 37 && v?.inTune);
    expect((arrived + 1) * 40 - 1500).toBeLessThanOrEqual(200);
  });

  it('can be locked to one string', () => {
    const t = new Tuner();
    t.setLock(5);
    const v = settled(tune(t, pluck(cents(STRING_HZ[5], -30), 0.8, rand)));
    expect(v.string).toBe(5);
    expect(Math.abs(v.cents + 30)).toBeLessThan(3);
  });
});

describe('check every string', () => {
  const rand = rng(4);
  const G = CHORDS.G.frets;
  const note = (s: number, fret: number) => pluck(midiHz(TUNING[s] + fret), 0.6, rand);
  const feed = (c: StringCheck, buf: Float32Array) =>
    [...windows(buf, 1100)].map((p) => c.feed(p)).filter((x) => x >= 0);

  it('passes each string at its exact pitch, in any order of picking', () => {
    const c = new StringCheck(G);
    for (let s = 0; s < 6; s++) expect(feed(c, note(s, G[s]))).toEqual([s]);
    expect(c.done).toBe(true);
    expect(c.message).toMatch(/clean/);
  });

  it('names a finger on the wrong fret', () => {
    const c = new StringCheck(G);
    feed(c, note(0, 3));
    feed(c, note(1, 2));
    expect(feed(c, note(2, 2))).toEqual([]);
    expect(c.message).toMatch(/On the D string I hear E, fret 2\. It should be D, open/);
    expect(c.states()[2]).toBe('next');
  });

  it('calls out a string that is hit but does not ring', () => {
    const c = new StringCheck(G);
    const thud = new Float32Array(Math.floor(SR * 1.2));
    for (let i = 0; i < thud.length; i++) thud[i] = (rand() - 0.5) * 0.1 * Math.exp(-i / (SR * 0.5));
    feed(c, thud);
    expect(c.message).toMatch(/no clear note/);
    expect(c.done).toBe(false);
  });

  it('leaves out strings the chord does not use', () => {
    const c = new StringCheck(CHORDS.D.frets);
    expect(c.states().slice(0, 2)).toEqual(['skip', 'skip']);
    expect(c.next()).toBe(2);
  });

  it('does not credit a string that was never played', () => {
    // Em: asked for the low E, the player hits the D string (E3, an octave up) instead.
    const c = new StringCheck(CHORDS.Em.frets);
    const e3 = { hz: midiHz(TUNING[2] + 2), clarity: 0.95, level: 0.05 };
    expect(c.feed(e3)).toBe(-1);
    expect(c.feed(e3)).toBe(2); // the D string is credited: it really rang
    c.feed({ hz: 0, clarity: 0.2, level: 0.05 }); // one unclear reading while it rings on
    c.feed(e3);
    c.feed(e3);
    c.feed(e3);
    expect(c.states()[0]).toBe('next'); // the low E has still not been heard
  });

  it('accepts a thick string heard an octave up when no other string has that note', () => {
    // E7: the open low E, read as E3 by a small mic. No other string of E7 sounds an E3.
    const c = new StringCheck(CHORDS.E7.frets);
    const e3 = { hz: midiHz(TUNING[0] + 12), clarity: 0.95, level: 0.05 };
    c.feed(e3);
    expect(c.feed(e3)).toBe(0);
  });
});

/** Whole runs, simulated end to end: is each bar scored the way it was played? */
import { describe, expect, it } from 'vitest';
import { play } from './play';

describe('scoring a run', () => {
  it('scores a clean run as all on the beat, and measures the speaker-to-mic delay', () => {
    const r = play({ key: 'Em|G', bpm: 60, bars: 12, latency: 0.11 });
    expect(r.tally.on).toBe(12);
    expect(Math.abs(r.latency - 0.11)).toBeLessThan(0.02);
  });

  it('tells late, missing and wrong-chord bars apart', () => {
    const r = play({
      key: 'Em|G',
      bpm: 60,
      bars: 16,
      bar: (k) =>
        k === 3
          ? { offset: 0.32 }
          : k === 6
            ? { skip: true }
            : k === 9
              ? { chord: 'D' }
              : k === 13
                ? { chord: 'Em' }
                : {},
    });
    const s = r.results.map((x) => x!.status);
    expect(s[3]).toBe('late');
    expect(s[6]).toBe('miss');
    expect(r.results[6]!.silent).toBe(true);
    expect(s[9]).toBe('miss');
    expect(r.results[9]!.wrong).toBe('D');
    expect(s[13]).toBe('miss'); // still on the old chord
    expect(r.tally.on).toBe(12);
    expect(r.tally.wrong).toEqual({ G: { D: 1 } });
    expect(r.tally.kept).toBe(14); // every bar but the silent one and the late one had a strum on beat 1
  });

  it('keeps up when the player strums every beat at 120 BPM', () => {
    const r = play({ key: 'G|C', bpm: 120, bars: 16, everyBeat: true });
    expect(r.tally.on).toBeGreaterThanOrEqual(15);
  });

  it('follows a four-chord loop bar by bar', () => {
    const r = play({ key: 'loop:four', bpm: 72, bars: 16, bar: (k) => (k === 5 ? { chord: 'G' } : {}) });
    expect(r.tally.on).toBeGreaterThanOrEqual(14);
    expect(r.results[5]!.status).toBe('miss');
  });

  it('works through headphones, with no click for the mic to hear', () => {
    const r = play({ key: 'A|D', bpm: 66, bars: 12, click: 0, latency: 0.08 });
    expect(r.tally.on).toBeGreaterThanOrEqual(11);
  });

  it('survives a loud click, a quiet guitar and a noisy room', () => {
    expect(play({ key: 'Em|G', bpm: 60, bars: 12, click: 0.3 }).tally.on).toBeGreaterThanOrEqual(11);
    expect(play({ key: 'A|D', bpm: 60, bars: 12, amp: 0.05, noise: 0.012 }).tally.on).toBeGreaterThanOrEqual(
      11,
    );
    expect(play({ key: 'E|Am', bpm: 60, bars: 12, latency: 0.22 }).tally.on).toBeGreaterThanOrEqual(11);
  });

  it('accepts a G played with the four-finger shape or with strings missing', () => {
    const r = play({
      key: 'Em|G',
      bpm: 60,
      bars: 12,
      bar: (k) => (k % 2 ? { drop: k % 4 === 1 ? [1] : [0, 5] } : {}),
    });
    expect(r.tally.on).toBeGreaterThanOrEqual(11);
    expect(r.tally.wrongN).toBe(0);
  });
});

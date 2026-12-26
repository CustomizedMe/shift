/** How practice is shaped: sets with breathers, the tempo ladder, the headphone check, the mic-safe groove. */
import { describe, expect, it } from 'vitest';
import { piece } from '../src/music/chords';
import { delayFrom } from '../src/run/calibrate';
import { clears, ladderMove } from '../src/run/coach';
import {
  barStart,
  barsBy,
  chordAt,
  makeTimeline,
  setsIn,
  slotAt,
  slotsIn,
  wantedAt,
} from '../src/run/timeline';
import type { PieceStat } from '../src/state/store';
import { play } from './play';

const cfg = {
  bpm: 60,
  beats: 4 as const,
  len: 180,
  sound: 'click' as const,
  mic: true,
  rec: false,
  demo: false,
};
const stat0 = (): PieceStat => ({ bpm: 60, cleared: [], runs: 0, last: 0, lastPct: null, lastText: '' });

describe('sets with breathers', () => {
  const tl = makeTimeline(piece('Em|G')!, { ...cfg, setLen: 60 }, 0);

  it('cuts a three-minute pair drill into one-minute sets with two-bar breathers', () => {
    expect(tl.bars).toBe(45);
    expect(tl.set).toBe(16);
    expect(tl.rest).toBe(2);
    expect(setsIn(tl)).toBe(3);
    expect(slotsIn(tl)).toBe(45 + 2 * 2);
    expect(tl.Tend).toBeCloseTo(tl.Tb0 + 49 * 4);
  });

  it('knows which slot is playing and which is a breather', () => {
    expect(slotAt(tl, 15)).toMatchObject({ k: 15, rest: false, setNo: 0 });
    expect(slotAt(tl, 16)).toMatchObject({ k: 16, rest: true, restLeft: 2 });
    expect(slotAt(tl, 17)).toMatchObject({ k: 16, rest: true, restLeft: 1 });
    expect(slotAt(tl, 18)).toMatchObject({ k: 16, rest: false, setNo: 1 });
    expect(barStart(tl, 16)).toBeCloseTo(tl.Tb0 + 18 * 4);
    // During a breather the screen shows the chord the next set starts on.
    expect(chordAt(tl, 16)).toBe(tl.seq[16 % 2]);
    expect(wantedAt(tl, barStart(tl, 17) + 0.1, 0).a?.name).toBe(tl.seq[17 % 2]);
    expect(barsBy(tl, barStart(tl, 16) - 0.1)).toBe(16);
    expect(barsBy(tl, tl.Tend)).toBe(45);
  });

  it('plays loops and short runs straight through', () => {
    expect(makeTimeline(piece('loop:four')!, { ...cfg, setLen: 60 }, 0).set).toBe(0);
    expect(makeTimeline(piece('Em|G')!, { ...cfg, len: 60, setLen: 60 }, 0).set).toBe(0);
    expect(makeTimeline(piece('Em|G')!, cfg, 0).set).toBe(0);
  });

  it('scores every bar across the breathers', () => {
    const r = play({
      key: 'Em|G',
      bpm: 120,
      bars: 60,
      setLen: 30,
      bar: (k) => (k === 20 ? { skip: true } : {}),
    });
    expect(r.tl.set).toBeGreaterThan(0);
    expect(r.tally.scored).toBe(60);
    expect(r.tally.on).toBe(59);
    expect(r.results[20]!.status).toBe('miss');
  });
});

describe('the tempo ladder', () => {
  it('takes two clean runs in a row to move up', () => {
    const s = stat0();
    expect(clears(s, 1, 60)).toBe(false);
    expect(ladderMove(s, 60, 'pair', 1)).toMatch(/One more/);
    expect(s.bpm).toBe(60);
    expect(s.cleared).toEqual([]);
    expect(clears(s, 1, 60)).toBe(true);
    expect(ladderMove(s, 60, 'pair', 1)).toMatch(/Cleared 60/);
    expect(s.bpm).toBe(66);
    expect(s.cleared).toEqual([60]);
  });

  it('takes two rough runs in a row to move down, and a clean one in between resets it', () => {
    const s = stat0();
    ladderMove(s, 60, 'pair', -1);
    expect(s.bpm).toBe(60);
    ladderMove(s, 60, 'pair', 1);
    ladderMove(s, 60, 'pair', -1);
    expect(s.bpm).toBe(60);
    ladderMove(s, 60, 'pair', -1);
    expect(s.bpm).toBe(56);
  });

  it('counts runs at one tempo only', () => {
    const s = stat0();
    ladderMove(s, 60, 'pair', 1);
    // The player then picks a much faster tempo by hand: the clean run at 60 does not carry over.
    expect(clears(s, 1, 104)).toBe(false);
    expect(ladderMove(s, 104, 'pair', 1)).toMatch(/One more/);
    expect(s.cleared).toEqual([]);
    const t = { ...stat0(), bpm: 40, fails: 1 };
    ladderMove(t, 50, 'pair', -1);
    expect(t.bpm).toBe(50);
  });

  it('means in a row: a middling run in between starts the count again', () => {
    const s = stat0();
    ladderMove(s, 60, 'pair', 1);
    ladderMove(s, 60, 'pair', 0);
    expect(ladderMove(s, 60, 'pair', 1)).toMatch(/One more/);
    expect(s.bpm).toBe(60);
    const t = stat0();
    ladderMove(t, 60, 'pair', -1);
    ladderMove(t, 60, 'pair', 0);
    ladderMove(t, 60, 'pair', -1);
    expect(t.bpm).toBe(60);
    // A run too short to count changes nothing.
    const u = stat0();
    ladderMove(u, 60, 'pair', 1);
    ladderMove(u, 60, 'pair', 0, { counted: false });
    expect(ladderMove(u, 60, 'pair', 1)).toMatch(/Cleared 60/);
  });

  it('drops at once when a run was far too fast', () => {
    const s = stat0();
    expect(ladderMove(s, 60, 'pair', -1, { hard: true })).toMatch(/drops to 56/);
    expect(s.bpm).toBe(56);
  });

  it('never drops below the slowest step', () => {
    const s = { ...stat0(), bpm: 40 };
    ladderMove(s, 40, 'pair', -1);
    ladderMove(s, 40, 'pair', -1);
    expect(s.bpm).toBe(40);
  });

  it('marks a tempo cleared on the player’s own word', () => {
    const s = stat0();
    ladderMove(s, 60, 'pair', 1, { self: true });
    expect(ladderMove(s, 60, 'pair', 1, { self: true })).toMatch(/your own rating/);
    expect(s.self).toEqual([60]);
  });
});

describe('the headphone timing check', () => {
  const clicks = [1, 1.75, 2.5, 3.25, 4, 4.75, 5.5, 6.25];
  it('finds the delay from strums played along', () => {
    const strums = clicks.map((c, i) => c + 0.18 + (i % 3) * 0.01);
    expect(delayFrom(clicks, strums)).toBeCloseTo(0.19, 2);
  });
  it('refuses when too few strums were heard or they do not agree', () => {
    expect(delayFrom(clicks, [1.2, 2.7])).toBeNull();
    expect(
      delayFrom(
        clicks,
        clicks.map((c, i) => c + (i % 2 ? 0.02 : 0.3)),
      ),
    ).toBeNull();
  });
});

describe('real-world mics', () => {
  it('scores the same run at 44.1, 24 and 16 kHz as at 48 kHz', () => {
    const bar = (k: number) => (k === 5 ? { chord: 'D' as const } : k === 8 ? { offset: 0.3 } : {});
    for (const rate of [48000, 44100, 24000, 16000]) {
      const r = play({ key: 'Em|G', bpm: 80, bars: 16, rate, everyBeat: true, bar });
      expect(r.tally.on, `${rate} Hz`).toBe(14);
      expect(r.results[5]!.wrong, `${rate} Hz`).toBe('D');
      expect(r.results[8]!.status, `${rate} Hz`).toBe('late');
    }
  });

  it('is not thrown by hats and a shaker playing through the speaker', () => {
    const bar = (k: number) => (k === 4 ? { skip: true } : k === 9 ? { chord: 'C' as const } : {});
    const quiet = play({ key: 'Em|G', bpm: 80, bars: 16, bar });
    const hats = play({ key: 'Em|G', bpm: 80, bars: 16, bar, hats: 0.25 });
    expect(hats.results.map((x) => x!.status)).toEqual(quiet.results.map((x) => x!.status));
    expect(hats.tally.on).toBe(14);
    expect(hats.results[4]!.silent).toBe(true);
    expect(Math.abs(hats.latency - quiet.latency)).toBeLessThan(0.02);
  });

  it('still knows a silent guitar is silent when the hats are loud', () => {
    const r = play({ key: 'Em|G', bpm: 80, bars: 12, hats: 0.6, bar: () => ({ skip: true }) });
    expect(r.strums.filter((x) => x.t > r.tl.Tb0)).toHaveLength(0);
    expect(r.tally.silent).toBe(12);
  });
});

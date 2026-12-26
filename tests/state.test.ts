/** Saved data is read defensively, and the daily plan is built from what the player knows. */
import { describe, expect, it } from 'vitest';
import { LADDER, LOOPS, pairKey, pairsIn, parseSong, piece } from '../src/music/chords';
import { adopt, fresh } from '../src/state/store';
import {
  allPairs,
  currentStage,
  dayKey,
  doneToday,
  milestones,
  nextChord,
  plan,
  streak,
} from '../src/state/stats';

const DAY = 86400000;
const NOW = new Date(2026, 5, 10, 12).getTime();

describe('saved data', () => {
  it('survives junk', () => {
    for (const junk of [null, 7, 'x', [], { known: 'Em', stats: 3, settings: [] }]) {
      const s = adopt(junk);
      expect(s.v).toBe(2);
      expect(s.known).toEqual([]);
      expect(s.settings.goal).toBe(fresh().settings.goal);
    }
  });

  it('keeps what is valid and drops what is not', () => {
    const s = adopt({
      known: ['Em', 'G', 'Em', 'H7', 5],
      onboarded: 1,
      settings: { goal: 15, volume: 'loud', latency: 'abc' },
      voices: {
        G: [
          [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
          [1, 2],
        ],
        Zz: [[]],
      },
      sessions: [
        { id: 'a', ts: NOW, key: 'seq:four', secs: 60, bpm: 60 },
        { id: 'b', ts: 'yesterday' },
      ],
    });
    expect(s.known).toEqual(['Em', 'G']);
    expect(s.onboarded).toBe(true);
    expect(s.settings.goal).toBe(15);
    expect(s.settings.volume).toBe(fresh().settings.volume);
    expect(Object.keys(s.voices)).toEqual(['G']);
    expect(s.voices.G).toHaveLength(1);
    expect(s.sessions).toHaveLength(1);
    expect(s.sessions[0].key).toBe('loop:four');
  });
});

describe('pieces', () => {
  it('names pairs the same way from either side', () => {
    expect(pairKey('G', 'Em')).toBe(pairKey('Em', 'G'));
    expect(piece(pairKey('G', 'Em'))?.kind).toBe('pair');
    expect(piece('loop:' + LOOPS[0].id)?.seq).toEqual(LOOPS[0].seq);
    expect(piece('loop:nope')).toBeNull();
    expect(piece('Em|H7')).toBeNull();
  });

  it('finds every change inside a song, including the turnaround', () => {
    expect(pairsIn(['G', 'C', 'G', 'D']).sort()).toEqual([pairKey('G', 'C'), pairKey('G', 'D')].sort());
    expect(pairsIn(['Em', 'Em'])).toEqual([]);
  });

  it('reads typed songs', () => {
    expect(parseSong('G  D | em, C').seq).toEqual(['G', 'D', 'Em', 'C']);
    expect(parseSong('G H7 D').unknown).toEqual(['H7']);
  });
});

describe('the daily plan', () => {
  const player = () => {
    const s = fresh();
    s.known = ['Em', 'Am', 'D', 'G', 'C'];
    s.onboarded = true;
    return s;
  };

  it('fits the daily goal and only uses chords the player knows', () => {
    for (const goal of [5, 10, 15, 20]) {
      const s = player();
      s.settings.goal = goal;
      const blocks = plan(s, NOW);
      expect(blocks.length).toBeGreaterThan(0);
      expect(blocks.reduce((n, b) => n + b.mins, 0)).toBeLessThanOrEqual(goal);
      for (const b of blocks) {
        const p = piece(b.key, s.songs);
        expect(p, b.key).not.toBeNull();
        // The one exception is a look ahead at the next chord, which is new by design.
        if (p!.kind !== 'shape') for (const c of p!.seq) expect(s.known).toContain(c);
        expect(b.mins).toBeLessThanOrEqual(3);
      }
      expect(new Set(blocks.map((b) => b.key)).size).toBe(blocks.length);
    }
  });

  it('starts a new chord with shape reps', () => {
    const s = player();
    s.learning = 'Dm';
    expect(plan(s, NOW)[0].key).toBe('shape:Dm');
  });

  it('gives a two-chord player variety instead of ten minutes of one change', () => {
    const s = fresh();
    s.known = ['Em', 'Am'];
    const blocks = plan(s, NOW);
    expect(blocks.map((b) => b.key)).toEqual(['Em|Am', 'loop:two-minor', 'shape:E']);
    expect(blocks[0].mins).toBeLessThanOrEqual(3);
  });

  it('never plans past the goal, with or without a song or an open loop', () => {
    for (const goal of [5, 10, 15, 20]) {
      const s = fresh();
      s.known = ['Em', 'G', 'D'];
      s.settings.goal = goal;
      s.songs = [{ id: 'x', name: 'Mine', seq: ['Em', 'G', 'D', 'G'] }];
      for (const now of [NOW, NOW + DAY]) {
        const total = plan(s, now).reduce((n, b) => n + b.mins, 0);
        expect(total, `goal ${goal}`).toBeLessThanOrEqual(goal);
        expect(total).toBeGreaterThan(0);
      }
    }
  });

  it('gives a longer goal more pairs, not longer ones', () => {
    const s = fresh();
    s.known = ['Em', 'Am', 'E', 'A', 'D', 'G', 'C'];
    s.settings.goal = 20;
    const blocks = plan(s, NOW);
    expect(blocks.length).toBeGreaterThanOrEqual(5);
    expect(blocks.reduce((n, b) => n + b.mins, 0)).toBeGreaterThanOrEqual(15);
  });

  it('never leaves a player with nothing to do', () => {
    const none = fresh();
    expect(allPairs(none)).toEqual([]);
    expect(plan(none, NOW).map((b) => b.key)).toEqual(['shape:Em']);
    const one = fresh();
    one.known = ['Em'];
    expect(plan(one, NOW).map((b) => b.key)).toEqual(['shape:Am']);
  });

  it('suggests easy shapes before barre chords', () => {
    const s = fresh();
    s.known = ['Em', 'Am', 'E', 'A', 'D', 'G', 'C', 'Dm', 'Fmaj7', 'Cadd9'];
    expect(['F', 'Bm', 'F#m']).not.toContain(nextChord(s)!.chord);
  });

  it('counts a block as done once half of it is played today', () => {
    const s = player();
    const b = { key: 'Em|G', mins: 2, why: '' };
    s.sessions.push({ ts: NOW - DAY, key: 'Em|G', secs: 120, bpm: 60 } as never);
    expect(doneToday(s, b, NOW)).toBe(false);
    s.sessions.push({ ts: NOW, key: 'Em|G', secs: 60, bpm: 60 } as never);
    expect(doneToday(s, b, NOW)).toBe(true);
  });

  it('points at a stage and a next chord', () => {
    const s = player();
    expect(currentStage(s)).not.toBeNull();
    const next = nextChord(s);
    expect(next && s.known.includes(next.chord)).toBe(false);
  });
});

describe('the streak', () => {
  it('counts back through consecutive days and forgives today', () => {
    const s = fresh();
    const add = (daysAgo: number) =>
      s.sessions.push({ ts: NOW - daysAgo * DAY, key: 'Em|G', secs: 120, bpm: 60 } as never);
    expect(streak(s, NOW)).toBe(0);
    [1, 2, 3].forEach(add);
    expect(streak(s, NOW)).toBe(3);
    add(0);
    expect(streak(s, NOW)).toBe(4);
    add(6);
    expect(streak(s, NOW)).toBe(4);
  });

  it('forgives one missed day, not two', () => {
    const s = fresh();
    const add = (daysAgo: number) =>
      s.sessions.push({ ts: NOW - daysAgo * DAY, key: 'Em|G', secs: 120, bpm: 60 } as never);
    [0, 1, 3, 4, 5].forEach(add);
    expect(streak(s, NOW)).toBe(5);
    [8, 9].forEach(add);
    expect(streak(s, NOW)).toBe(5);
    expect(dayKey(NOW)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('milestones', () => {
  const at = (daysAgo: number, id: string, plus = 0) =>
    ({ id, ts: NOW - daysAgo * DAY + plus, key: 'Em|G', secs: 120, bpm: 60 }) as never;
  it('marks the third day in a row once, not on every run that day', () => {
    const s = fresh();
    s.sessions.push(at(2, 'a'), at(1, 'b'), at(0, 'c'));
    expect(milestones(s, NOW, NOW)).toContain('3 days in a row');
    s.sessions.push(at(0, 'd', 1000));
    expect(milestones(s, NOW + 1000, NOW + 1000)).not.toContain('3 days in a row');
  });
  it('marks the first run and the first ten minutes', () => {
    const s = fresh();
    s.sessions.push(at(0, 'a'));
    expect(milestones(s, NOW, NOW)).toContain('Your first run');
    for (let i = 1; i <= 4; i++) s.sessions.push(at(0, 'x' + i, i));
    expect(milestones(s, NOW + 4, NOW + 4)).toContain('10 minutes of playing in total');
  });
});

describe('the tempo ladder', () => {
  it('only climbs', () => {
    for (let i = 1; i < LADDER.length; i++) expect(LADDER[i]).toBeGreaterThan(LADDER[i - 1]);
  });
});

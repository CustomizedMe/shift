/** Saved data is read defensively, and the daily plan is built from what the player knows. */
import { describe, expect, it } from 'vitest';
import { LADDER, LOOPS, pairKey, pairsIn, parseSong, piece } from '../src/music/chords';
import { adopt, fresh } from '../src/state/store';
import { allPairs, currentStage, dayKey, doneToday, nextChord, plan, streak } from '../src/state/stats';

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
        for (const c of p!.seq) expect(s.known).toContain(c);
      }
      expect(new Set(blocks.map((b) => b.key)).size).toBe(blocks.length);
    }
  });

  it('starts a new chord with shape reps', () => {
    const s = player();
    s.learning = 'Dm';
    expect(plan(s, NOW)[0].key).toBe('shape:Dm');
  });

  it('has nothing to plan before two chords are known', () => {
    const s = fresh();
    s.known = ['Em'];
    expect(allPairs(s)).toEqual([]);
    expect(plan(s, NOW)).toEqual([]);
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
    expect(dayKey(NOW)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('the tempo ladder', () => {
  it('only climbs', () => {
    for (let i = 1; i < LADDER.length; i++) expect(LADDER[i]).toBeGreaterThan(LADDER[i - 1]);
  });
});

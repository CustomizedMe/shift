/**
 * What the stored history means: streaks, minutes, where each pair stands on the tempo
 * ladder, and today's session plan. All pure functions of the state.
 */
import {
  FIRST_CHORDS,
  LOOPS,
  ORDER,
  STARTER_PAIRS,
  isChord,
  pairKey,
  pairsIn,
  piece,
  type ChordName,
  type Loop,
} from '../music/chords';
import type { Block, PieceStat, State } from './store';

export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const minutesOn = (s: State, day: string): number =>
  s.sessions.reduce((n, x) => (dayKey(x.ts) === day ? n + x.secs : n), 0) / 60;
export const totalMinutes = (s: State): number => s.sessions.reduce((n, x) => n + x.secs, 0) / 60;

export function secsToday(s: State, key: string, now = Date.now()): number {
  const today = dayKey(now);
  return s.sessions.reduce((n, x) => (x.key === key && dayKey(x.ts) === today ? n + x.secs : n), 0);
}
/** A block counts as done once at least half its minutes were played, not after a 20 second attempt. */
export const doneToday = (s: State, b: Block, now = Date.now()): boolean =>
  secsToday(s, b.key, now) >= b.mins * 30;

export function streak(s: State, now = Date.now()): number {
  const days = new Set(s.sessions.map((x) => dayKey(x.ts)));
  const d = new Date(now);
  const has = () => days.has(dayKey(d.getTime()));
  const back = () => d.setDate(d.getDate() - 1);
  // Today does not count against the streak until it is over.
  if (!has()) back();
  let n = 0;
  let sinceGrace = 7;
  for (;;) {
    if (has()) {
      n++;
      sinceGrace++;
      back();
      continue;
    }
    // One missed day is forgiven, as long as the week before it was played: life happens.
    back();
    if (sinceGrace >= 7 && has() && n > 0) {
      sinceGrace = 0;
      continue;
    }
    if (n === 0 && has()) {
      // Yesterday was missed and today is not played yet: the streak is still alive.
      sinceGrace = 0;
      continue;
    }
    return n;
  }
}

/** Marks worth a moment: total minutes played and days in a row. */
const MINUTE_MARKS = [10, 30, 60, 120, 300, 600, 1200];
const STREAK_MARKS = [3, 7, 14, 30, 60, 100];
const hours = (m: number): string => (m < 60 ? `${m} minutes` : m === 60 ? 'One hour' : `${m / 60} hours`);

/** Milestones passed by the playing done since `since` (a timestamp). */
export function milestones(s: State, since: number, now = Date.now()): string[] {
  const out: string[] = [];
  const before = { ...s, sessions: s.sessions.filter((x) => x.ts < since) };
  const [m0, m1] = [totalMinutes(before), totalMinutes(s)];
  const m = [...MINUTE_MARKS].reverse().find((x) => m0 < x && m1 >= x);
  if (m) out.push(`${hours(m)} of playing in total`);
  const [s0, s1] = [streak(before, now), streak(s, now)];
  const st = [...STREAK_MARKS].reverse().find((x) => s0 < x && s1 >= x);
  if (st) out.push(`${st} days in a row`);
  if (!before.sessions.length && s.sessions.length) out.push('Your first run');
  return out;
}

export const mmss = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const EMPTY: PieceStat = { bpm: 60, cleared: [], runs: 0, last: 0, lastPct: null, lastText: '' };
/** A piece's standing. One never played starts at the tempo the player chose when setting up. */
export const stat = (s: State, key: string): PieceStat =>
  s.stats[key] ?? (s.settings.startBpm === 60 ? EMPTY : { ...EMPTY, bpm: s.settings.startBpm });
export const best = (s: State, key: string): number => Math.max(0, ...stat(s, key).cleared);
export const knows = (s: State, c: ChordName): boolean => s.known.includes(c);

/** Every pair of chords the player knows, the most useful ones first. */
export function allPairs(s: State): string[] {
  const out: string[] = [];
  for (const k of STARTER_PAIRS) {
    const [a, b] = k.split('|');
    if (isChord(a) && isChord(b) && knows(s, a) && knows(s, b)) {
      const kk = pairKey(a, b);
      if (!out.includes(kk)) out.push(kk);
    }
  }
  for (let i = 0; i < ORDER.length; i++)
    for (let j = i + 1; j < ORDER.length; j++) {
      const k = `${ORDER[i]}|${ORDER[j]}`;
      if (knows(s, ORDER[i]) && knows(s, ORDER[j]) && !out.includes(k)) out.push(k);
    }
  return out;
}

export type StageStatus = 'locked' | 'training' | 'ready' | 'done';
export interface Stage {
  loop: Loop;
  /** Chords in it the player has not ticked yet. */
  missing: ChordName[];
  pairs: string[];
  /** Pairs cleared at 60 BPM or better. */
  ready: number;
  top: number;
  status: StageStatus;
}

export function stage(s: State, loop: Loop): Stage {
  const missing = loop.seq.filter((c, i) => loop.seq.indexOf(c) === i && !knows(s, c));
  const pairs = pairsIn(loop.seq);
  const ready = pairs.filter((k) => best(s, k) >= 60).length;
  const top = best(s, `loop:${loop.id}`);
  const status: StageStatus = missing.length
    ? 'locked'
    : top >= (loop.easy ? 60 : 72)
      ? 'done'
      : ready === pairs.length
        ? 'ready'
        : 'training';
  return { loop, missing, pairs, ready, top, status };
}
export const stages = (s: State): Stage[] => LOOPS.map((l) => stage(s, l));
/** The first loop the player can work on that is not finished. */
export const currentStage = (s: State): Stage | null =>
  stages(s).find((x) => x.status === 'ready' || x.status === 'training') ?? null;

const BARRE: ChordName[] = ['F', 'Bm', 'F#m'];
const hard = (missing: ChordName[]): number => (missing.some((c) => BARRE.includes(c)) ? 1 : 0);

/** The chord to learn next: the usual first shapes early on, later whichever unlocks the nearest loop. */
export function nextChord(s: State): { chord: ChordName; unlocks: Loop | null } | null {
  if (s.known.length < 5) {
    const c = FIRST_CHORDS.find((x) => !knows(s, x));
    if (c) return { chord: c, unlocks: null };
  }
  const locked = stages(s)
    .filter((x) => x.status === 'locked')
    // Easy shapes before barre chords, then whichever loop is nearest.
    .sort((a, b) => hard(a.missing) - hard(b.missing) || a.missing.length - b.missing.length);
  return locked.length ? { chord: locked[0].missing[0], unlocks: locked[0].loop } : null;
}

/**
 * Today's session: shape reps for a chord being learned, up to two pair drills chosen for a
 * reason, and one loop played end to end. Playing something whole is the point of the rest.
 */
export function plan(s: State, now = Date.now()): Block[] {
  const blocks: Block[] = [];
  const cur = currentStage(s);
  let rest = s.settings.goal;
  if (s.learning && !knows(s, s.learning)) {
    blocks.push({
      key: `shape:${s.learning}`,
      mins: 1,
      why: 'New chord: build the shape before it joins your pairs.',
    });
    rest -= 1;
  }
  const all = allPairs(s);
  const played = all.filter((k) => stat(s, k).runs > 0);
  const unplayed = all.filter((k) => !stat(s, k).runs);
  // No block runs longer than this: a beginner's hand needs variety more than volume.
  const CAP = 3;
  // The player's own songs and the built-in loops take turns, day by day.
  const mine = s.songs.filter((x) => x.seq.every((c) => knows(s, c)));
  const dayN = Math.floor(now / 864e5);
  const song = mine.length && (!cur || dayN % 2 === 0) ? mine[Math.floor(dayN / 2) % mine.length] : null;
  const closing = song || cur ? Math.min(CAP, Math.max(1, Math.round(rest * 0.4))) : 0;
  const pairMins = Math.max(0, rest - closing);
  // A longer daily goal means more pairs, not longer ones.
  const maxPicks = Math.max(1, Math.min(5, Math.ceil(pairMins / CAP)));

  const pick: Block[] = [];
  const add = (k: string | undefined, why: string, ifSolid?: string) => {
    if (!k || pick.length >= Math.max(2, maxPicks) || pick.some((p) => p.key === k)) return;
    pick.push({ key: k, mins: 1, why: ifSolid && (stat(s, k).lastPct ?? 0) >= 0.85 ? ifSolid : why });
  };
  if (cur) {
    const need = [...cur.pairs].sort((a, b) => best(s, a) - best(s, b) || stat(s, a).runs - stat(s, b).runs);
    if (best(s, need[0]) < 80) add(need[0], `The slowest change inside ${cur.loop.name}.`);
  }
  const pct = (k: string) => stat(s, k).lastPct ?? 0.6;
  add(
    [...played].sort((a, b) => pct(a) - pct(b) || stat(s, a).bpm - stat(s, b).bpm)[0],
    'Your weakest pair last time.',
    'Solid last time. On to the next tempo.',
  );
  add(unplayed[0], 'A new pair.');
  add([...played].sort((a, b) => stat(s, a).last - stat(s, b).last)[0], 'Left alone the longest.');
  unplayed.forEach((k) => add(k, 'A new pair.'));

  // Share the pair minutes out, a minute at a time, never past the cap and never past the goal.
  if (pairMins < pick.length) pick.length = Math.max(pairMins > 0 ? 1 : 0, pairMins);
  let left = pairMins - pick.length;
  for (let i = 0; left > 0 && pick.some((p) => p.mins < CAP); i = (i + 1) % pick.length)
    if (pick[i].mins < CAP) {
      pick[i].mins++;
      left--;
    }
  blocks.push(...pick);

  if (song)
    blocks.push({
      key: `song:${song.id}`,
      mins: closing,
      why: 'Your song. Play it end to end with the band, and do not stop for mistakes.',
    });
  else if (cur)
    blocks.push({
      key: `loop:${cur.loop.id}`,
      mins: closing,
      why: 'Play it end to end with the band. Do not stop for mistakes.',
    });
  // With only a couple of chords the plan runs out before the goal does. The best use of the
  // spare minutes is the next shape, not ten minutes of one change.
  const planned = blocks.reduce((n, b) => n + b.mins, 0);
  const ahead = nextChord(s);
  if (planned > 0 && planned <= s.settings.goal - 2 && !s.learning && ahead && all.length <= 3)
    blocks.push({
      key: `shape:${ahead.chord}`,
      mins: 1,
      why: `A look ahead: one minute on ${ahead.chord}, the next chord worth learning.`,
    });
  // One chord known and nothing being learned: the next shape is the whole plan, not a dead end.
  else if (!blocks.length && !s.learning && ahead)
    blocks.push({
      key: `shape:${ahead.chord}`,
      mins: 1,
      why: `Your next shape: ${ahead.chord}. Two chords make your first change.`,
    });
  return blocks;
}

/** The plan is fixed for the day once started, so finishing a block does not reshuffle the rest. */
export function planFor(s: State, now = Date.now()): { blocks: Block[]; changed: State['plan'] } {
  const day = dayKey(now);
  const sig = [s.known.join(','), s.learning ?? '', s.settings.goal, s.songs.map((x) => x.id).join(',')].join(
    '|',
  );
  const started = !!s.plan && s.plan.day === day && s.plan.blocks.some((b) => secsToday(s, b.key, now) > 0);
  let p = s.plan;
  let changed: State['plan'] = null;
  if (!p || p.day !== day || (p.sig !== sig && !started)) p = changed = { day, sig, blocks: plan(s, now) };
  return { blocks: p.blocks.filter((b) => piece(b.key, s.songs)), changed };
}

/** Which landing is weakest across the last two weeks of mic-scored runs. */
export function weakestLanding(s: State, now = Date.now()): { chord: string; rate: number } | null {
  const agg: Record<string, [number, number]> = {};
  for (const x of s.sessions) {
    if (x.ts < now - 14 * 864e5 || !x.into) continue;
    for (const k of Object.keys(x.into)) {
      const a = (agg[k] ??= [0, 0]);
      a[0] += x.into[k][0];
      a[1] += x.into[k][1];
    }
  }
  let worst: { chord: string; rate: number } | null = null;
  for (const c of Object.keys(agg)) {
    if (agg[c][1] < 10) continue;
    const rate = agg[c][0] / agg[c][1];
    if (!worst || rate < worst.rate) worst = { chord: c, rate };
  }
  return worst;
}

/** The two chords used to introduce the mic: the first two known that are not near-twins. */
export function hearPair(
  s: State,
  alike: (a: ChordName, b: ChordName) => boolean,
): [ChordName, ChordName] | null {
  for (let i = 0; i < s.known.length; i++)
    for (let j = i + 1; j < s.known.length; j++)
      if (!alike(s.known[i], s.known[j])) return [s.known[i], s.known[j]];
  return null;
}

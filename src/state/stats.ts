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
  if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d.getTime()))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export const mmss = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const EMPTY: PieceStat = { bpm: 60, cleared: [], runs: 0, last: 0, lastPct: null, lastText: '' };
export const stat = (s: State, key: string): PieceStat => s.stats[key] ?? EMPTY;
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
    : top >= 80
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

/** The chord to learn next: the usual first shapes early on, later whichever unlocks the nearest loop. */
export function nextChord(s: State): { chord: ChordName; unlocks: Loop | null } | null {
  if (s.known.length < 5) {
    const c = FIRST_CHORDS.find((x) => !knows(s, x));
    if (c) return { chord: c, unlocks: null };
  }
  const locked = stages(s)
    .filter((x) => x.status === 'locked')
    .sort((a, b) => a.missing.length - b.missing.length);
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
  const pick: Block[] = [];
  const add = (k: string | undefined, why: string, ifSolid?: string) => {
    if (!k || pick.length >= 2 || pick.some((p) => p.key === k)) return;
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

  const loopMins = cur ? Math.max(1, Math.round(rest * 0.4)) : 0;
  const pairMins = rest - loopMins;
  if (pick.length === 1) pick[0].mins = Math.max(1, pairMins);
  else if (pick.length === 2) {
    pick[0].mins = Math.max(1, Math.ceil(pairMins / 2));
    pick[1].mins = Math.max(1, Math.floor(pairMins / 2));
  }
  blocks.push(...pick);

  // The player's own songs and the built-in loops take turns, day by day.
  const mine = s.songs.filter((x) => x.seq.every((c) => knows(s, c)));
  const dayN = Math.floor(now / 864e5);
  const song = mine.length && (!cur || dayN % 2 === 0) ? mine[Math.floor(dayN / 2) % mine.length] : null;
  if (song)
    blocks.push({
      key: `song:${song.id}`,
      mins: loopMins || Math.max(1, Math.round(rest * 0.4)),
      why: 'Your song. Play it end to end with the band, and do not stop for mistakes.',
    });
  else if (cur)
    blocks.push({
      key: `loop:${cur.loop.id}`,
      mins: loopMins,
      why: 'Play it end to end with the band. Do not stop for mistakes.',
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

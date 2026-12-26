/**
 * What Shift says after a run: one correction, the most important one, said the way a
 * teacher would say it, and where the tempo goes next.
 */
import { LADDER, type PieceKind } from '../music/chords';
import type { PieceStat } from '../state/store';
import type { Tally } from './timeline';

/** 1: a clean run at this tempo. -1: too fast. 0: neither. Needs 45 seconds and 8 scored bars to count. */
export function direction(onShare: number, secs: number, scored: number): -1 | 0 | 1 {
  if (secs < 45 || scored < 8) return 0;
  return onShare >= 0.8 ? 1 : onShare < 0.5 ? -1 : 0;
}

export function coachLine(t: Tally, kind: PieceKind, dir: -1 | 0 | 1): string | null {
  let top: [string, string, number] | null = null;
  for (const want of Object.keys(t.wrong))
    for (const got of Object.keys(t.wrong[want]))
      if (!top || t.wrong[want][got] > top[2]) top = [want, got, t.wrong[want][got]];
  if (top && t.wrongN >= Math.max(2, t.scored * 0.2))
    return `In ${t.wrongN} of ${t.scored} bars the strum landed but it was not the right chord. Most often I heard ${top[1]} where ${top[0]} should be. Open ${top[0]} in Chords and use "Check every string" to find the finger that is off.`;
  if (kind === 'shape') return null;
  if (t.scored && t.kept / t.scored < 0.75)
    return `In ${t.scored - t.kept} of ${t.scored} bars I heard no strum on beat 1. That matters more than a clean chord. Keep the right hand moving on every beat and let the left hand arrive late if it has to. A messy chord on time beats a perfect chord late.`;
  let worst: { c: string; r: number } | null = null;
  let best = 0;
  for (const c of Object.keys(t.into)) {
    if (!t.into[c][1]) continue;
    const r = t.into[c][0] / t.into[c][1];
    best = Math.max(best, r);
    if (!worst || r < worst.r) worst = { c, r };
  }
  if (worst && best - worst.r > 0.15)
    return `Your landing on ${worst.c} is the weak one. Let go of the old chord a beat sooner and start reaching for it, even if the last strum of the bar rings on open strings. Your strumming hand does not wait for it.`;
  if (t.scored && t.on / t.scored >= 0.8)
    return `That was steady. You kept the beat and the chords arrived with it.${dir > 0 ? ' Next time, one step faster.' : ' Do that once more and the tempo moves up.'}`;
  if (t.off > 60)
    return 'You are landing a little behind the beat all the way through. Picture the next shape during beats 3 and 4, so the hand is already on its way.';
  return 'Most of these were close. Aim to put all the fingers down as one shape, not one finger at a time.';
}

export interface MoveOptions {
  /** A rating the player gave with no mic to confirm it. */
  self?: boolean;
  /** False when the run was too short to mean anything: it then changes nothing. */
  counted?: boolean;
  /** Fewer than 3 in 10 landed: far too fast, so the tempo drops now instead of after a second try. */
  hard?: boolean;
}

/** Clean runs so far at this tempo. A run at any other tempo starts the count again. */
const passesAt = (stat: PieceStat, bpm: number): number => (stat.bpm === bpm ? (stat.passes ?? 0) : 0);

/** True when this run is the one that clears the tempo: the second clean run in a row at it. */
export const clears = (stat: PieceStat, dir: -1 | 0 | 1, bpm: number): boolean =>
  dir > 0 && passesAt(stat, bpm) >= 1;

/**
 * Move a piece along the tempo ladder. One run is a noisy sample, so it takes two clean runs
 * in a row at a tempo to go up, and two rough ones in a row to come down (one, if it was far
 * too fast). Changes `stat` and returns the sentence shown to the player.
 */
export function ladderMove(
  stat: PieceStat,
  bpm: number,
  kind: PieceKind,
  dir: -1 | 0 | 1,
  { self = false, counted = true, hard = false }: MoveOptions = {},
): string {
  if (kind === 'shape') {
    stat.bpm = 60;
    if (dir > 0) {
      if (!stat.cleared.includes(60)) stat.cleared = [...stat.cleared, 60];
      return 'You are getting back onto the strings in time, and the strums sounded like the right chord. To be sure every string rings, use "Check every string" on this chord, then tick it as known and it joins your pairs.';
    }
    return dir < 0
      ? 'You are not back on the strings in time yet. That is normal for a new chord. Do one minute of this a day until your fingers go down together.'
      : 'Getting there. Keep doing one minute a day until it lands on beat 1 nearly every time.';
  }
  let i = LADDER.indexOf(bpm);
  if (i < 0) {
    i = 0;
    while (i < LADDER.length - 1 && LADDER[i] < bpm) i++;
  }
  const what = kind === 'loop' ? 'loop' : 'pair';
  const mine = self ? ' That is on your own rating; turn the mic on to have it checked.' : '';
  // The counts belong to one tempo: picking another tempo by hand starts them again.
  if (stat.bpm !== bpm) stat.passes = stat.fails = 0;
  stat.bpm = bpm;
  if (dir > 0) {
    stat.fails = 0;
    stat.passes = (stat.passes ?? 0) + 1;
    if (stat.passes < 2)
      return `A clean run at ${bpm} BPM. One more like it and this ${what} moves up a step.${mine}`;
    stat.passes = 0;
    if (!stat.cleared.includes(bpm)) stat.cleared = [...stat.cleared, bpm];
    if (self && !(stat.self ?? []).includes(bpm)) stat.self = [...(stat.self ?? []), bpm];
    if (i < LADDER.length - 1) {
      stat.bpm = LADDER[i + 1];
      return `Cleared ${bpm} BPM, twice in a row. Your next run on this ${what} is at ${stat.bpm}.${mine}`;
    }
    return `Cleared ${bpm} BPM, the top of the ladder.${kind === 'pair' ? ' Try switching every 2 beats.' : ' That is song speed.'}${mine}`;
  }
  if (dir < 0) {
    stat.passes = 0;
    stat.fails = (stat.fails ?? 0) + 1;
    if (i === 0)
      return `This is the slowest step. Stay at ${bpm} BPM and let each change take the whole bar.`;
    if (stat.fails < 2 && !hard)
      return `That one got away from you. Same tempo next time; if it happens again the tempo drops a step.`;
    stat.fails = 0;
    stat.bpm = LADDER[i - 1];
    return `Too fast for now. Your next run drops to ${stat.bpm} BPM so each change can land on the beat.`;
  }
  // A middling run breaks the row in both directions. A run too short to count changes nothing.
  if (counted) stat.passes = stat.fails = 0;
  return `Stay at ${bpm} BPM. You move up after two runs where 8 of every 10 changes land on the beat, over at least 45 seconds each.`;
}

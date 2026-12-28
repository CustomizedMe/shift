/**
 * Everything Shift remembers, kept in this browser's local storage and nowhere else.
 * Stored data is never trusted: it is rebuilt field by field on load, so a damaged or
 * hand-edited backup cannot break a screen.
 */
import { useSyncExternalStore } from 'react';
import { LADDER, isChord, type ChordName, type Song } from '../music/chords';
import type { Volume } from '../audio/engine';

export type Feel = 'rough' | 'ok' | 'solid';

export interface PieceStat {
  /** Tempo the next run starts at. */
  bpm: number;
  /** Tempos passed. */
  cleared: number[];
  runs: number;
  last: number;
  /** Share of changes on the beat last time, 0 to 1. */
  lastPct: number | null;
  lastText: string;
  /** Clean runs in a row at the current tempo. Two move it up. */
  passes?: number;
  /** Runs in a row that were too fast. Two move it down. */
  fails?: number;
  /** Best count of clean changes in one minute with no beat. */
  cpm?: number;
  /** Tempos cleared on the player's own rating, with no mic to confirm. */
  self?: number[];
}

export interface Session {
  id: string;
  ts: number;
  key: string;
  bpm: number;
  beats: number;
  secs: number;
  /** True when the mic scored it. */
  mic: boolean;
  feel: Feel | null;
  on?: number;
  late?: number;
  early?: number;
  miss?: number;
  unsure?: number;
  /** Bars with any strum on beat 1. */
  kept?: number;
  /** Typical timing, ms; positive is behind the beat. */
  off?: number;
  /** Per chord landed on: [on the beat, scored]. */
  into?: Record<string, [number, number]>;
  wrong?: number;
}

export interface Block {
  key: string;
  mins: number;
  why: string;
}

export interface Settings {
  /** Default run length, seconds. */
  len: number;
  /** Beats per chord. */
  beats: 2 | 4;
  sound: 'band' | 'click';
  /** Wearing headphones: the band can play while the mic listens. */
  phones: boolean;
  volume: Volume;
  mic: boolean;
  /** Measured speaker-to-mic delay, seconds. */
  latency: number | null;
  /** Measured delay through headphones, seconds: found by strumming along to a click. */
  phonesLatency: number | null;
  /** Cut long pair drills into one-minute sets with a breather between. */
  sets: boolean;
  /** Buzz the phone on each verdict, where the phone can. */
  haptics: boolean;
  /** The tempo a pair starts at before it has been played: set by how the player's changes feel. */
  startBpm: number;
  /** The first-weeks advice has been read and put away. */
  tipsSeen: boolean;
  /** The neck drawn in 3D with real light, or the simple flat one. */
  neck: '3d' | 'simple';
  /** Manual timing correction, ms. */
  nudge: number;
  /** Minutes a day. */
  goal: number;
  leftHanded: boolean;
}

export interface State {
  v: 2;
  known: ChordName[];
  learning: ChordName | null;
  onboarded: boolean;
  songs: Song[];
  stats: Record<string, PieceStat>;
  sessions: Session[];
  plan: { day: string; sig: string; blocks: Block[] } | null;
  /** When each chord last passed the string-by-string check. */
  clean: Record<string, number>;
  /** How this player's own guitar sounds on each chord, taught through the mic. */
  voices: Record<string, number[][]>;
  settings: Settings;
}

const KEY = 'shift.v2';

export function fresh(): State {
  return {
    v: 2,
    known: [],
    learning: null,
    onboarded: false,
    songs: [],
    stats: {},
    sessions: [],
    plan: null,
    clean: {},
    voices: {},
    settings: {
      len: 180,
      beats: 4,
      sound: 'band',
      phones: false,
      volume: 'med',
      mic: false,
      latency: null,
      phonesLatency: null,
      sets: true,
      haptics: true,
      startBpm: 60,
      tipsSeen: false,
      neck: '3d',
      nudge: 0,
      goal: 10,
      leftHanded: false,
    },
  };
}

const num = (v: unknown, lo: number, hi: number, dflt: number): number =>
  typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : dflt;
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function cleanStat(v: unknown): PieceStat | null {
  if (!v || typeof v !== 'object') return null;
  const x = obj(v);
  return {
    bpm: LADDER.includes(x.bpm as number) ? (x.bpm as number) : 60,
    cleared: arr(x.cleared).filter((b): b is number => LADDER.includes(b as number)),
    runs: num(x.runs, 0, 1e6, 0),
    last: num(x.last, 0, 1e14, 0),
    lastPct: typeof x.lastPct === 'number' ? num(x.lastPct, 0, 1, 0) : null,
    lastText: typeof x.lastText === 'string' ? x.lastText.slice(0, 60) : '',
    passes: num(x.passes, 0, 2, 0),
    cpm: num(x.cpm, 0, 200, 0),
    fails: num(x.fails, 0, 2, 0),
    self: arr(x.self).filter((b): b is number => LADDER.includes(b as number)),
  };
}

/** Rebuild a state from anything: a stored copy, a backup file, or junk. */
export function adopt(input: unknown): State {
  const o = obj(input);
  const s = fresh();
  const st = obj(o.settings);
  const known = arr(o.known);
  s.known = known.filter((c, i): c is ChordName => isChord(c) && known.indexOf(c) === i);
  s.learning = isChord(o.learning) ? o.learning : null;
  s.onboarded = !!o.onboarded;
  s.songs = arr(o.songs)
    .map(obj)
    .filter(
      (x) =>
        typeof x.id === 'string' &&
        typeof x.name === 'string' &&
        arr(x.seq).length > 1 &&
        arr(x.seq).length <= 16 &&
        arr(x.seq).every(isChord),
    )
    .slice(0, 30)
    .map((x) => ({
      id: x.id as string,
      name: (x.name as string).slice(0, 40),
      seq: x.seq as ChordName[],
      ...(LADDER.includes(x.bpm as number) ? { bpm: x.bpm as number } : {}),
    }));
  // Version 1 kept these under "pairs", with "pair" naming the piece in each session.
  const stats = obj(o.stats ?? o.pairs);
  for (const k of Object.keys(stats)) {
    const c = cleanStat(stats[k]);
    if (c) s.stats[renameKey(k)] = c;
  }
  s.sessions = arr(o.sessions)
    .map(obj)
    .filter(
      (x) =>
        typeof x.id === 'string' &&
        typeof (x.key ?? x.pair) === 'string' &&
        typeof x.ts === 'number' &&
        typeof x.secs === 'number',
    )
    .slice(-600)
    .map((x) => ({
      ...(x as unknown as Session),
      key: renameKey((x.key ?? x.pair) as string),
      beats: num(x.beats ?? x.bpc, 2, 4, 4),
    }));
  const plan = obj(o.plan);
  if (Array.isArray(plan.blocks))
    s.plan = {
      day: String(plan.day ?? ''),
      sig: String(plan.sig ?? ''),
      blocks: plan.blocks
        .map(obj)
        .filter((b) => typeof b.key === 'string' && typeof b.mins === 'number')
        .map((b) => ({ key: renameKey(b.key as string), mins: b.mins as number, why: String(b.why ?? '') })),
    };
  const clean = obj(o.clean);
  for (const k of Object.keys(clean))
    if (isChord(k) && typeof clean[k] === 'number') s.clean[k] = clean[k] as number;
  const voices = obj(o.voices);
  for (const k of Object.keys(voices)) {
    const v = arr(voices[k]).filter(
      (t): t is number[] =>
        Array.isArray(t) && t.length === 12 && t.every((n) => typeof n === 'number' && isFinite(n)),
    );
    if (isChord(k) && v.length) s.voices[k] = v.slice(-3);
  }
  s.settings = {
    len: num(st.len, 60, 900, 180),
    beats: (st.beats ?? st.bpc) === 2 ? 2 : 4,
    sound: st.sound === 'click' ? 'click' : 'band',
    phones: !!st.phones,
    volume:
      st.volume === 'low' || st.volume === 'high'
        ? st.volume
        : st.vol === 'low' || st.vol === 'high'
          ? st.vol
          : 'med',
    mic: !!st.mic,
    latency: typeof st.latency === 'number' ? num(st.latency, 0, 0.6, 0.08) : null,
    phonesLatency: typeof st.phonesLatency === 'number' ? num(st.phonesLatency, 0, 0.6, 0.1) : null,
    sets: st.sets !== false,
    haptics: st.haptics !== false,
    startBpm: [50, 60, 80].includes(st.startBpm as number) ? (st.startBpm as number) : 60,
    tipsSeen: st.tipsSeen === true,
    neck: st.neck === 'simple' ? 'simple' : '3d',
    nudge: num(st.nudge, -200, 300, 0),
    goal: [5, 10, 15, 20].includes(st.goal as number) ? (st.goal as number) : 10,
    leftHanded: !!st.leftHanded,
  };
  return s;
}

/** Version 1 keys: "seq:four" and "form:D" became "loop:four" and "shape:D". */
const renameKey = (k: string): string => k.replace(/^seq:/, 'loop:').replace(/^form:/, 'shape:');

function load(): State {
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem('shift.v1');
    return raw ? adopt(JSON.parse(raw)) : fresh();
  } catch {
    return fresh();
  }
}

let state: State = typeof localStorage === 'undefined' ? fresh() : load();
const listeners = new Set<() => void>();

export const getState = (): State => state;

/** Replace the state, save it, and tell every screen. */
export function setState(next: State): void {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode or a full disk: carry on in memory */
  }
  listeners.forEach((l) => l());
}

/** Change the state by editing a copy. */
export function update(change: (draft: State) => void): void {
  const draft = structuredClone(state);
  change(draft);
  setState(draft);
}

export function useStore(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getState,
    getState,
  );
}

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

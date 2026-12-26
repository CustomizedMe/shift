/**
 * The chords Shift teaches, the pairs worth drilling, and the loops real songs are built from.
 * Everything a screen says about fingers is derived from the fingerings here.
 */
import { alike, chordModel, type ChordModel } from '../engine/dsp';

export interface Chord {
  /** Spoken name. */
  label: string;
  /** Fret per string, thickest first. -1: not played. 0: open. */
  frets: readonly number[];
  /** Finger per string (1 index to 4 little), 0 for open or unplayed. */
  fingers: readonly number[];
  /** Other common fingerings that count as the same chord when the mic listens. */
  also?: readonly (readonly number[])[];
}

const X = -1;

export const CHORDS = {
  Em: { label: 'E minor', frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0] },
  Am: { label: 'A minor', frets: [X, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0] },
  E: { label: 'E major', frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0] },
  A: { label: 'A major', frets: [X, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0] },
  D: { label: 'D major', frets: [X, X, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], also: [[X, 0, 0, 2, 3, 2]] },
  G: {
    label: 'G major',
    frets: [3, 2, 0, 0, 0, 3],
    fingers: [2, 1, 0, 0, 0, 3],
    // The four-finger G, and the G with the A string left out: both are taught and both are G.
    also: [
      [3, 2, 0, 0, 3, 3],
      [3, X, 0, 0, 0, 3],
      [3, X, 0, 0, 3, 3],
    ],
  },
  C: { label: 'C major', frets: [X, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0], also: [[3, 3, 2, 0, 1, 0]] },
  Dm: {
    label: 'D minor',
    frets: [X, X, 0, 2, 3, 1],
    fingers: [0, 0, 0, 2, 3, 1],
    also: [[X, 0, 0, 2, 3, 1]],
  },
  A7: { label: 'A seventh', frets: [X, 0, 2, 0, 2, 0], fingers: [0, 0, 1, 0, 3, 0] },
  E7: { label: 'E seventh', frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0] },
  D7: { label: 'D seventh', frets: [X, X, 0, 2, 1, 2], fingers: [0, 0, 0, 2, 1, 3] },
  G7: { label: 'G seventh', frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1] },
  C7: { label: 'C seventh', frets: [X, 3, 2, 3, 1, 0], fingers: [0, 3, 2, 4, 1, 0] },
  B7: { label: 'B seventh', frets: [X, 2, 1, 2, 0, 2], fingers: [0, 2, 1, 3, 0, 4] },
  Fmaj7: { label: 'F major seventh', frets: [X, X, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0] },
  Cadd9: { label: 'C add nine', frets: [X, 3, 2, 0, 3, 3], fingers: [0, 2, 1, 0, 3, 4] },
  Asus2: { label: 'A suspended second', frets: [X, 0, 2, 2, 0, 0], fingers: [0, 0, 1, 2, 0, 0] },
  Dsus4: { label: 'D suspended fourth', frets: [X, X, 0, 2, 3, 3], fingers: [0, 0, 0, 1, 3, 4] },
  F: {
    label: 'F major (barre)',
    frets: [1, 3, 3, 2, 1, 1],
    fingers: [1, 3, 4, 2, 1, 1],
    also: [[X, X, 3, 2, 1, 1]],
  },
  Bm: {
    label: 'B minor (barre)',
    frets: [X, 2, 4, 4, 3, 2],
    fingers: [0, 1, 3, 4, 2, 1],
    also: [[X, X, 4, 4, 3, 2]],
  },
  'F#m': { label: 'F sharp minor (barre)', frets: [2, 4, 4, 2, 2, 2], fingers: [1, 3, 4, 1, 1, 1] },
} as const satisfies Record<string, Chord>;

export type ChordName = keyof typeof CHORDS;
export const ORDER = Object.keys(CHORDS) as ChordName[];
export const isChord = (c: unknown): c is ChordName => typeof c === 'string' && c in CHORDS;
export const chord = (c: ChordName): Chord => CHORDS[c];

export const STRING_NAMES = ['low E', 'A', 'D', 'G', 'B', 'high E'] as const;
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FINGER = ['', 'index', 'middle', 'ring', 'little'];

/** The first shapes most teachers start with, in the order Shift suggests them. */
export const FIRST_CHORDS: ChordName[] = ['Em', 'Am', 'E', 'A', 'D', 'G', 'C', 'Dm'];

/** Tempos a pair climbs through, in beats per minute. */
export const LADDER = [40, 50, 56, 60, 66, 72, 80, 88, 96, 104, 112, 120];

// ---------------------------------------------------------------------------------------
// What the mic compares against
// ---------------------------------------------------------------------------------------

const MODELS = new Map<ChordName, ChordModel>();
export function model(c: ChordName): ChordModel {
  let m = MODELS.get(c);
  if (!m) {
    const ch: Chord = CHORDS[c];
    m = chordModel(c, [ch.frets, ...(ch.also ?? [])]);
    for (const v of VOICES[c] ?? []) m.templates.push(Float32Array.from(v));
    MODELS.set(c, m);
  }
  return m;
}
let LIBRARY: ChordModel[] | null = null;
let VOICES: Record<string, number[][]> = {};
/**
 * Add what the player's own guitar sounds like on each chord, as taught through the mic.
 * These sit alongside the built-in fingerings; they never replace them.
 */
export function setVoices(voices: Record<string, number[][]>): void {
  VOICES = voices;
  MODELS.clear();
  LIBRARY = null;
}
/** Every chord, so any strum can be named. */
export const library = (): ChordModel[] => (LIBRARY ??= ORDER.map(model));
/** Chords one note apart: the mic cannot judge a change between them fairly. */
export const tooAlike = (a: ChordName, b: ChordName): boolean => alike(model(a), model(b));

// ---------------------------------------------------------------------------------------
// Things to practise
// ---------------------------------------------------------------------------------------

export interface Loop {
  id: string;
  name: string;
  seq: ChordName[];
  why: string;
  /** A first play-through: finished at 60 BPM, not 80. */
  easy?: boolean;
}

/** Chord loops that real songs are made of, easiest first. Pairs exist to serve these. */
export const LOOPS: Loop[] = [
  {
    id: 'two-minor',
    name: 'Two-chord song: Em and Am',
    seq: ['Em', 'Em', 'Am', 'Am'],
    why: 'Two bars each, like a real verse. Plenty of songs never use more than this.',
    easy: true,
  },
  {
    id: 'two-major',
    name: 'Two-chord song: A and D',
    seq: ['A', 'A', 'D', 'D'],
    why: 'The same idea in a bright key. Hold each chord for two bars and keep the strum going.',
    easy: true,
  },
  {
    id: 'campfire',
    name: 'Campfire three',
    seq: ['G', 'C', 'G', 'D'],
    why: 'Three chords that carry a huge share of folk, country and pop.',
  },
  {
    id: 'minor3',
    name: 'Minor three',
    seq: ['Am', 'Dm', 'Am', 'E'],
    why: 'The same idea in a minor key: darker, slower songs.',
  },
  {
    id: 'rockA',
    name: 'Rock in A',
    seq: ['A', 'D', 'A', 'E'],
    why: 'The three-chord engine of early rock and roll.',
  },
  {
    id: 'four',
    name: 'The four-chord loop',
    seq: ['G', 'D', 'Em', 'C'],
    why: 'The most reused loop in modern pop. Once this flows, hundreds of songs open up.',
  },
  {
    id: 'emloop',
    name: 'Em loop',
    seq: ['Em', 'C', 'G', 'D'],
    why: 'The same four chords starting from the minor: a different mood, no new shapes.',
  },
  {
    id: 'doowop',
    name: 'Doo-wop loop',
    seq: ['C', 'Am', 'Dm', 'G'],
    why: 'The sound of a thousand slow dances. C to Am shares two fingers; the other changes are clean lifts.',
  },
  {
    id: 'blues',
    name: 'Blues in A',
    seq: ['A7', 'D7', 'A7', 'E7'],
    why: 'Seventh chords and the sound of the blues.',
  },
  {
    id: 'ballad',
    name: 'Slow ballad',
    seq: ['Am', 'Fmaj7', 'C', 'G'],
    why: 'A gentle way toward F without the barre.',
  },
  {
    id: 'bright',
    name: 'Bright loop',
    seq: ['G', 'Cadd9', 'Em', 'D'],
    why: 'A brighter take on the four-chord loop, with Cadd9 in place of C.',
  },
  {
    id: 'barreF',
    name: 'First barre: F',
    seq: ['C', 'G', 'Am', 'F'],
    why: 'The barre chord wall. Getting through it unlocks every key.',
  },
  {
    id: 'barreBm',
    name: 'Second barre: Bm',
    seq: ['D', 'A', 'Bm', 'G'],
    why: 'The other barre shape that songs in D and G keep asking for.',
  },
];

/** Pairs worth drilling first, most useful first. Any two known chords can also be paired. */
export const STARTER_PAIRS = [
  'Em|Am', 'Em|G', 'Am|E', 'A|D', 'E|A', 'E|D', 'Am|C', 'G|C', 'D|G', 'D|C', 'Em|D', 'Em|C', 'Am|D', 'Am|G', 'Am|Dm',
  'C|Dm', 'G|Dm', 'A|A7', 'D|A7', 'E|E7', 'A|E7', 'D|D7', 'G|D7', 'G|G7', 'C|G7', 'E|B7', 'Em|B7', 'C|Fmaj7', 'G|Cadd9',
  'D|Cadd9', 'Em|Cadd9', 'A|Asus2', 'D|Dsus4', 'C|F', 'Am|F', 'G|F', 'D|Bm', 'G|Bm', 'A|Bm',
]; // prettier-ignore

export interface Song {
  id: string;
  name: string;
  seq: ChordName[];
  /** The tempo the real song is played at, if the player set one. */
  bpm?: number;
}

export type PieceKind = 'pair' | 'loop' | 'shape';

/** Anything that can be run: two chords, a loop, or one shape on its own. */
export interface Piece {
  key: string;
  kind: PieceKind;
  seq: ChordName[];
  title: string;
  sub: string;
}

export const pairKey = (a: ChordName, b: ChordName): string =>
  ORDER.indexOf(a) <= ORDER.indexOf(b) ? `${a}|${b}` : `${b}|${a}`;

/**
 * Every practice item has a key: "Em|G" (pair), "loop:four", "song:<id>" (yours), "shape:D".
 * Returns null for a key that no longer points at anything, such as a removed song.
 */
export function piece(key: string, songs: readonly Song[] = []): Piece | null {
  if (key.startsWith('song:')) {
    const s = songs.find((x) => x.id === key.slice(5));
    return s ? { key, kind: 'loop', seq: s.seq, title: s.name, sub: s.seq.join('  ') } : null;
  }
  if (key.startsWith('loop:')) {
    const l = LOOPS.find((x) => x.id === key.slice(5));
    return l ? { key, kind: 'loop', seq: l.seq, title: l.name, sub: l.seq.join('  ') } : null;
  }
  if (key.startsWith('shape:')) {
    const c = key.slice(6);
    return isChord(c)
      ? { key, kind: 'shape', seq: [c], title: `${c} shape reps`, sub: 'Land it, lift off, land it again' }
      : null;
  }
  const [a, b] = key.split('|');
  return isChord(a) && isChord(b) ? { key, kind: 'pair', seq: [a, b], title: `${a} / ${b}`, sub: '' } : null;
}

/** The distinct changes inside a loop, as pair keys. */
export function pairsIn(seq: readonly ChordName[]): string[] {
  const out: string[] = [];
  seq.forEach((c, i) => {
    const n = seq[(i + 1) % seq.length];
    if (n === c) return;
    const k = pairKey(c, n);
    if (!out.includes(k)) out.push(k);
  });
  return out;
}

/** Can the mic score this fairly? Not when two neighbours are near-twins. */
export function micFair(p: Piece): boolean {
  return p.seq.every((c, i) => {
    const n = p.seq[(i + 1) % p.seq.length];
    return n === c || !tooAlike(c, n);
  });
}

/** Read "G D Em C" (any separators) into chords. Unknown names are returned so they can be shown. */
export function parseSong(text: string): { seq: ChordName[]; unknown: string[] } {
  const seq: ChordName[] = [];
  const unknown: string[] = [];
  for (const raw of text.split(/[\s,|/>-]+/).filter(Boolean)) {
    const name = raw.charAt(0).toUpperCase() + raw.slice(1);
    const hit = ORDER.find((c) => c.toLowerCase() === name.toLowerCase());
    if (hit) seq.push(hit);
    else unknown.push(raw);
  }
  return { seq, unknown };
}

// ---------------------------------------------------------------------------------------
// Coaching, derived from the fingerings
// ---------------------------------------------------------------------------------------

type Spot = { s: number; f: number };

function fingerMap(c: ChordName): Record<number, Spot[]> {
  const ch: Chord = CHORDS[c];
  const m: Record<number, Spot[]> = {};
  ch.fingers.forEach((g, s) => {
    if (g) (m[g] ??= []).push({ s, f: ch.frets[s] });
  });
  return m;
}

const list = (a: string[]): string =>
  a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;

/** The one thing worth knowing about moving between two shapes. */
export function changeTip(a: ChordName, b: ChordName): string {
  const A = fingerMap(a);
  const B = fingerMap(b);
  const stay: string[] = [];
  const slide: string[] = [];
  const both: string[] = [];
  const only: string[] = [];
  let shift: number | null = null;
  let block = true;
  for (let g = 1; g <= 4; g++) {
    if (!A[g] && !B[g]) continue;
    if (!A[g] || !B[g]) {
      only.push(FINGER[g]);
      continue;
    }
    if (A[g].length > 1 || B[g].length > 1) {
      block = false; // a barre: no simple rule
      continue;
    }
    const x = A[g][0];
    const y = B[g][0];
    both.push(FINGER[g]);
    if (x.s === y.s && x.f === y.f) stay.push(FINGER[g]);
    else if (x.s === y.s) slide.push(`${FINGER[g]} finger along the ${STRING_NAMES[x.s]} string`);
    if (x.f !== y.f) block = false;
    else if (shift == null) shift = y.s - x.s;
    else if (shift !== y.s - x.s) block = false;
  }
  const extra = only.length
    ? ` Only your ${list(only)} finger${only.length > 1 ? 's come and go.' : ' comes and goes.'}`
    : '';
  if (stay.length) {
    const many = stay.length > 1;
    return (
      `Keep your ${list(stay)} finger${many ? 's' : ''} planted. ${many ? 'They do not' : 'It does not'} move between ${a} and ${b}` +
      (stay.length === both.length
        ? `.${extra}`
        : `, so the rest of the hand pivots around ${many ? 'them.' : 'it.'}`)
    );
  }
  if (block && shift && both.length >= 2)
    return `Your ${list(both)} fingers keep the same shape and move across one string together. Do not rebuild it: move the shape as a block.${extra}`;
  if (slide.length)
    return `Slide your ${slide[0]} without lifting it. It guides the rest of the hand into place.`;
  return `No finger stays put between ${a} and ${b}. Lift them all at once, keep them close to the strings, and land them together, not one by one.`;
}

/** Where each finger goes, in words. */
export function fingering(c: ChordName): string[] {
  const ch: Chord = CHORDS[c];
  const out: string[] = [];
  const barre = [1, 2, 3, 4].find((g) => ch.fingers.filter((x) => x === g).length > 1);
  if (barre)
    out.push(
      `${cap(FINGER[barre])} finger lies across fret ${ch.frets[ch.fingers.indexOf(barre)]} (the barre), rolled slightly onto its bony edge`,
    );
  ch.fingers.forEach((g, s) => {
    if (g && g !== barre)
      out.push(`${cap(FINGER[g])} finger: ${STRING_NAMES[s]} string, fret ${ch.frets[s]}`);
  });
  const mute = STRING_NAMES.filter((_, s) => ch.frets[s] < 0);
  if (mute.length) out.push(`Do not play the ${list([...mute])} string${mute.length > 1 ? 's' : ''}`);
  return out;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

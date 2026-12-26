/**
 * The tuner and the string-by-string chord check, as plain state machines fed one pitch
 * reading at a time. No browser APIs, so both are tested against simulated strings.
 */
import { STRING_HZ, TUNING, hzMidi, nearestString } from './dsp';

export interface PitchInput {
  hz: number;
  clarity: number;
  level: number;
}

const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (midi: number): string => NOTE[((midi % 12) + 12) % 12];
const STRING = ['low E', 'A', 'D', 'G', 'B', 'high E'];
/** Open-string note names, thickest first. */
export const OPEN = ['E', 'A', 'D', 'G', 'B', 'E'];

export interface TunerView {
  /** String being tuned, 0 thickest; -1 when nothing is heard. */
  string: number;
  /** Cents from in tune; negative is flat. */
  cents: number;
  inTune: boolean;
  /** More than a semitone and a half out: the note name is shown instead of cents. */
  far: boolean;
  heard: string;
  /** Strings that have held in tune. */
  done: boolean[];
  /** True on the reading that completes a string. */
  justDone: boolean;
  message: string;
}

const IDLE: Omit<TunerView, 'done'> = {
  string: -1,
  cents: 0,
  inTune: false,
  far: false,
  heard: '',
  justDone: false,
  message: 'Pluck one open string and let it ring.',
};

/**
 * One reading every 40 ms goes in; what the needle should show comes out. The needle shows
 * the middle of the last three readings, so it moves at once but does not twitch.
 */
export class Tuner {
  /** Tune one string only (0 thickest), or -1 to follow whichever string is plucked. */
  lock = -1;
  private string = -1;
  private candidate = -1;
  private recent: number[] = [];
  private quiet = 0;
  private held = 0;
  private done = [false, false, false, false, false, false];

  setLock(s: number): void {
    this.lock = this.lock === s ? -1 : s;
    this.string = this.candidate = -1;
    this.recent = [];
  }

  feed(p: PitchInput): TunerView | null {
    if (!(p.hz > 0) || p.clarity < 0.7) {
      // Hold the last reading while a note fades, then clear after about a second of nothing.
      if (++this.quiet === 30) {
        this.recent = [];
        this.candidate = this.string = -1;
        return { ...IDLE, done: [...this.done] };
      }
      return null;
    }
    this.quiet = 0;
    // A small mic often hears a thick string an octave up. Try the reading as it is and an
    // octave down, and keep the octave only when it lands close to a string and the plain one does not.
    let best: { string: number; cents: number; hz: number } | null = null;
    for (const div of [1, 2]) {
      const hz = p.hz / div;
      const ns =
        this.lock >= 0
          ? { string: this.lock, cents: 1200 * Math.log2(hz / STRING_HZ[this.lock]) }
          : nearestString(hz);
      const better =
        !best ||
        (this.lock >= 0
          ? Math.abs(ns.cents) < Math.abs(best.cents) - 1
          : Math.abs(ns.cents) <= 50 && Math.abs(best.cents) > 100);
      if (better) best = { ...ns, hz };
    }
    const b = best!;
    // A new string has to be heard twice in a row before the display jumps to it.
    if (b.string !== this.string) {
      if (this.candidate === b.string || this.string < 0) {
        this.string = b.string;
        this.recent = [];
        this.held = 0;
      } else {
        this.candidate = b.string;
        return null;
      }
    }
    this.candidate = b.string;
    this.recent.push(b.cents);
    if (this.recent.length > 3) this.recent.shift();
    const cents = [...this.recent].sort((x, y) => x - y)[this.recent.length >> 1];
    const inTune = Math.abs(cents) <= 5;
    const far = Math.abs(cents) > 150;
    this.held = inTune ? this.held + 1 : 0;
    let justDone = false;
    // Steady for a third of a second: that string is done.
    if (this.held === 8 && !this.done[this.string]) justDone = this.done[this.string] = true;
    const left = this.done.filter((d) => !d).length;
    const s = this.string;
    const message =
      `String ${6 - s} (${OPEN[s]}): ` +
      (inTune
        ? this.done[s]
          ? left
            ? `in tune. ${left} to go.`
            : 'in tune. All six strings are done.'
          : 'hold it there.'
        : cents < 0
          ? 'too low. Tighten the peg slowly.'
          : 'too high. Loosen the peg slowly.');
    return {
      string: s,
      cents,
      inTune,
      far,
      heard: noteName(hzMidi(b.hz)),
      done: [...this.done],
      justDone,
      message,
    };
  }
}

export type StringState = 'skip' | 'wait' | 'next' | 'ok';

/**
 * Hold a chord and pick one string at a time. A strum can hide a dead string; one string
 * at a time cannot: each note is the right pitch, the wrong pitch, or no note at all.
 */
export class StringCheck {
  message: string;
  done = false;
  private readonly frets: readonly number[];
  private ok = [false, false, false, false, false, false];
  private last = -1;
  private count = 0;
  private stuck = 0;

  constructor(frets: readonly number[]) {
    this.frets = frets;
    this.message = `Listening. Start with the ${STRING[this.next()]} string.`;
  }

  /** The string to pick now, or -1 when every string has rung. */
  next(): number {
    return this.frets.findIndex((f, s) => f >= 0 && !this.ok[s]);
  }

  states(): StringState[] {
    const n = this.next();
    return this.frets.map((f, s) => (f < 0 ? 'skip' : this.ok[s] ? 'ok' : s === n ? 'next' : 'wait'));
  }

  private want(s: number): number {
    return TUNING[s] + this.frets[s];
  }

  /** Returns the string that just passed, or -1. */
  feed(p: PitchInput): number {
    const s = this.next();
    if (s < 0) return -1;
    if (p.clarity < 0.85) {
      // Sound but no single clear pitch: a muted or buzzing string, or more than one string at once.
      this.count = 0;
      this.last = -1;
      if (p.level > 0.012) {
        if (++this.stuck === 3)
          this.message = `I hear a string being hit but no clear note. Pick only the ${STRING[s]} string. If you did, a finger is touching it or it is not pressed hard enough: arch the fingers and press just behind the fret.`;
      } else this.stuck = 0;
      return -1;
    }
    this.stuck = 0;
    const midi = hzMidi(p.hz);
    if (midi === this.last) this.count++;
    else {
      this.last = midi;
      this.count = 1;
    }
    if (this.count !== 2) return -1;
    let hit = this.frets.findIndex((f, k) => f >= 0 && !this.ok[k] && this.want(k) === midi);
    // A small mic often hears a thick string an octave up (its overtone is louder than the note
    // itself). For the string being asked for, that still means the right fret.
    // Not when another string of this chord really is that note: then it was most likely that
    // other string ringing on, and the asked-for string has still not been heard.
    const elsewhere = this.frets.some((f, k) => k !== s && f >= 0 && this.want(k) === midi);
    if (hit < 0 && s <= 3 && midi === this.want(s) + 12 && !elsewhere) hit = s;
    if (hit >= 0) {
      this.ok[hit] = true;
      const n = this.next();
      this.done = n < 0;
      this.message = this.done
        ? 'Every string rings at the right pitch. This chord is clean.'
        : `The ${STRING[hit]} string rings. Now the ${STRING[n]} string.`;
      return hit;
    }
    // Read the fret on the asked-for string, allowing for the same octave slip.
    const direct = midi - TUNING[s];
    const onString = direct > 5 && direct - 12 >= 0 ? direct - 12 : direct;
    if (onString >= 0 && onString <= 5 && onString !== this.frets[s]) {
      const f = this.frets[s];
      this.message = `On the ${STRING[s]} string I hear ${noteName(midi)}${onString ? `, fret ${onString}` : ', the open string'}. It should be ${noteName(this.want(s))}${f ? `, fret ${f}` : ', open'}. Check which fret that finger is on.`;
    } else if (!this.frets.some((f, k) => f >= 0 && this.ok[k] && this.want(k) === midi)) {
      this.message = `I hear ${noteName(midi)}, which is not the ${STRING[s]} string of this chord. Pick only the ${STRING[s]} string.`;
    }
    return -1;
  }
}

/**
 * A run laid out on the audio clock, and how it is scored. No browser APIs here: the same
 * code is driven by the live app and by the tests.
 *
 *   T0        count-in, four clicks
 *   Tl0       "listen" bars: the app plays the change first
 *   Tb0       the player's bars begin; these are the ones scored
 *   Tend      a last chord is left ringing
 */
import {
  median,
  scoreBar,
  tolerance,
  type BarResult,
  type BarStatus,
  type Strum,
  type Wanted,
} from '../engine/dsp';
import { model, type ChordName, type Piece, type PieceKind } from '../music/chords';

export interface RunConfig {
  bpm: number;
  /** Beats each chord lasts. */
  beats: 2 | 4;
  /** Seconds of playing. */
  len: number;
  sound: 'band' | 'click';
  /** Score with the mic. */
  mic: boolean;
  /** Record the take. */
  rec: boolean;
  /** Play the change before the player's turn. */
  demo: boolean;
}

export interface Timeline {
  key: string;
  kind: PieceKind;
  seq: ChordName[];
  title: string;
  bpm: number;
  beats: number;
  beat: number;
  barDur: number;
  /** Bars the app plays first. */
  intro: number;
  /** Bars the player plays. */
  bars: number;
  T0: number;
  Tl0: number;
  Tb0: number;
  Tend: number;
  /** Beats in all, count-in included. */
  total: number;
}

export function makeTimeline(p: Piece, cfg: RunConfig, startAt: number): Timeline {
  const beat = 60 / cfg.bpm;
  const barDur = cfg.beats * beat;
  const intro = p.kind === 'shape' || !cfg.demo ? 0 : Math.min(p.seq.length, 4);
  let bars = Math.max(2, Math.round(cfg.len / barDur));
  // A loop always ends at the end of the loop.
  if (p.kind === 'loop') bars = Math.max(p.seq.length, Math.round(bars / p.seq.length) * p.seq.length);
  const T0 = startAt;
  const Tl0 = T0 + 4 * beat;
  const Tb0 = Tl0 + intro * barDur;
  return {
    key: p.key,
    kind: p.kind,
    seq: p.seq,
    title: p.title,
    bpm: cfg.bpm,
    beats: cfg.beats,
    beat,
    barDur,
    intro,
    bars,
    T0,
    Tl0,
    Tb0,
    Tend: Tb0 + bars * barDur,
    total: 4 + (intro + bars) * cfg.beats,
  };
}

/** The chord of a bar counted from the first listen bar. */
export function chordAt(tl: Timeline, bar: number): ChordName {
  const n = tl.seq.length;
  return bar < tl.intro ? tl.seq[bar % n] : tl.seq[(((bar - tl.intro) % n) + n) % n];
}

/** For a strum the mic heard at time t: which chord should it be, and which came before? */
export function wantedAt(tl: Timeline, t: number, latency: number): Wanted {
  const n = tl.seq.length;
  const early = Math.min(0.3 * tl.beat, 0.25);
  const k = Math.max(0, Math.floor((t - latency - tl.Tb0 + early) / tl.barDur));
  const want = tl.seq[k % n];
  const prev = tl.seq[(k - 1 + n) % n];
  return { a: model(want), b: want === prev ? null : model(prev) };
}

/**
 * Score every bar whose time has come. A bar that landed is final at once; anything else
 * waits until the bar is nearly over, in case a late strum still rescues it.
 * Returns the bars that were decided in this call.
 */
export function judge(
  tl: Timeline,
  strums: readonly Strum[],
  latency: number,
  now: number,
  results: (BarResult | undefined)[],
  bars = tl.bars,
  force = false,
): number[] {
  const decided: number[] = [];
  for (let k = 0; k < bars; k++) {
    if (results[k]) continue;
    const T = tl.Tb0 + k * tl.barDur;
    if (!force && now < T - 0.3) break;
    const r = scoreBar(T, tl.barDur, tl.beat, strums, latency);
    const deadline = T + tl.barDur - 0.3 * tl.beat + latency + 0.55;
    if (r.status === 'on' || now > deadline || force) {
      results[k] = r;
      decided.push(k);
    }
  }
  return decided;
}

export interface Tally {
  on: number;
  late: number;
  early: number;
  miss: number;
  unsure: number;
  /** Bars that count: everything but 'unsure'. */
  scored: number;
  /** Bars with any strum at all around beat 1, whatever chord came out. */
  kept: number;
  /** Bars with no sound at all. */
  silent: number;
  /** Typical timing in ms; positive is behind the beat. */
  off: number;
  /** Per chord landed on: [on the beat, scored]. */
  into: Record<string, [number, number]>;
  /** One status per bar, in order. */
  strip: BarStatus[];
  /** wanted chord -> chord heard instead -> how often. */
  wrong: Record<string, Record<string, number>>;
  wrongN: number;
}

export function tally(
  tl: Timeline,
  results: readonly (BarResult | undefined)[],
  strums: readonly Strum[],
  latency: number,
): Tally {
  const out: Tally = {
    on: 0,
    late: 0,
    early: 0,
    miss: 0,
    unsure: 0,
    scored: 0,
    kept: 0,
    silent: 0,
    off: 0,
    into: {},
    strip: [],
    wrong: {},
    wrongN: 0,
  };
  const offs: number[] = [];
  const near = tolerance(tl.beat) * 1.6;
  results.forEach((r, k) => {
    if (!r) return;
    const name = tl.seq[k % tl.seq.length];
    const T = tl.Tb0 + k * tl.barDur;
    const into = (out.into[name] ??= [0, 0]);
    out[r.status]++;
    out.strip.push(r.status);
    if (r.offset != null) offs.push(r.offset);
    if (r.silent) out.silent++;
    if (r.wrong) {
      const w = (out.wrong[name] ??= {});
      w[r.wrong] = (w[r.wrong] ?? 0) + 1;
      out.wrongN++;
    }
    if (r.status === 'unsure') return;
    into[1]++;
    if (r.status === 'on') into[0]++;
    if (strums.some((s) => Math.abs(s.t - latency - T) <= near)) out.kept++;
  });
  out.scored = out.on + out.late + out.early + out.miss;
  out.off = Math.round((median(offs) ?? 0) * 1000);
  return out;
}

/** Plays a whole simulated run through the listening engine, the way the app does it live. */
import { Listener, latencyFromClicks, type BarResult, type Click, type Strum } from '../src/engine/dsp';
import { CHORDS, library, piece, type ChordName } from '../src/music/chords';
import { judge, makeTimeline, tally, wantedAt, type Tally, type Timeline } from '../src/run/timeline';
import { SR, addClick, addNoise, addStrum, rng } from './synth';

export interface Bar {
  /** Chord actually played. Default: the right one. */
  chord?: ChordName;
  /** Seconds off beat 1. */
  offset?: number;
  /** Nothing played. */
  skip?: boolean;
  drop?: number[];
}

export interface Play {
  key: string;
  bpm: number;
  bars: number;
  beats?: 2 | 4;
  /** Speaker-to-mic delay. */
  latency?: number;
  /** How loudly the mic overhears the click. 0: headphones. */
  click?: number;
  /** Strum on every beat, not only beat 1. */
  everyBeat?: boolean;
  noise?: number;
  amp?: number;
  seed?: number;
  bar?: (k: number, want: ChordName) => Bar;
}

export interface Played {
  tl: Timeline;
  results: (BarResult | undefined)[];
  tally: Tally;
  latency: number;
  strums: Strum[];
}

export function play(p: Play): Played {
  const rand = rng(p.seed ?? 3);
  const pc = piece(p.key)!;
  const beats = p.beats ?? 4;
  const beat = 60 / p.bpm;
  const cfg = {
    bpm: p.bpm,
    beats,
    len: p.bars * beats * beat,
    sound: 'click' as const,
    mic: true,
    rec: false,
    demo: true,
  };
  const tl = makeTimeline(pc, cfg, 0.6);
  const lat = p.latency ?? 0.11;
  const clickAmp = p.click ?? 0.08;
  const buf = new Float32Array(Math.ceil((tl.Tend + 2) * SR));
  const scheduled: number[] = [];
  for (let k = 0; k < tl.total; k++) {
    const t = tl.T0 + k * beat;
    if (k < 4) scheduled.push(t);
    if (clickAmp) addClick(buf, t + lat, k % beats === 0 ? 2200 : 1700, clickAmp);
  }
  for (let k = 0; k < tl.bars; k++) {
    const want = tl.seq[k % tl.seq.length];
    const b = p.bar?.(k, want) ?? {};
    if (b.skip) continue;
    const T = tl.Tb0 + k * tl.barDur;
    const frets = CHORDS[b.chord ?? want].frets;
    addStrum(buf, T + lat + (b.offset ?? 0), frets, rand, { drop: b.drop, amp: p.amp });
    if (p.everyBeat)
      for (let j = 1; j < beats; j++)
        addStrum(buf, T + lat + j * beat, frets, rand, { amp: (p.amp ?? 0.12) * 0.7 });
  }
  addNoise(buf, p.noise ?? 0.004, rand);

  const strums: Strum[] = [];
  const clicks: Click[] = [];
  let latency = 0.08;
  const L = new Listener(SR, {
    library: library(),
    wantedAt: (t) => wantedAt(tl, t, latency),
    onStrum: (s) => strums.push(s),
    onClick: (c) => clicks.push(c),
  });
  const results: (BarResult | undefined)[] = [];
  let calibrated = false;
  for (let pos = 0; pos + 1024 <= buf.length; pos += 1024) {
    const now = (pos + 1024) / SR;
    L.process(buf.subarray(pos, pos + 1024), pos / SR);
    if (!calibrated && now > tl.Tl0 - 0.06) {
      calibrated = true;
      const l = latencyFromClicks(scheduled, clicks);
      if (l != null) latency = l;
      L.calibrateBleed();
    }
    judge(tl, strums, latency, now, results);
  }
  judge(tl, strums, latency, tl.Tend + 2, results, tl.bars, true);
  return { tl, results, tally: tally(tl, results, strums, latency), latency, strums };
}

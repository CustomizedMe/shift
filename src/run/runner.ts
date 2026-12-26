/**
 * One live run: schedules the sound a little ahead of the audio clock, listens through the
 * mic, scores each bar as it passes, and writes the result into the store when it ends.
 * The screen asks `frame()` what to show on every animation frame.
 */
import { audio } from '../audio/engine';
import { closeMic, micNote, micPossible, openMic, recorder, tap } from '../audio/mic';
import { Listener, latencyFromClicks, type BarResult, type Click, type Strum } from '../engine/dsp';
import { library, micFair, type ChordName, type Piece } from '../music/chords';
import { milestones, stat } from '../state/stats';
import { getState, newId, update, type Feel, type PieceStat, type Session } from '../state/store';
import { mmss } from '../state/stats';
import { clears, coachLine, direction, ladderMove } from './coach';
import {
  barStart,
  barsBy,
  chordAt,
  judge,
  setsIn,
  slotAt,
  slotsIn,
  makeTimeline,
  tally,
  wantedAt,
  type RunConfig,
  type Tally,
  type Timeline,
} from './timeline';

export type Phase = 'ready' | 'count' | 'listen' | 'play' | 'rest' | 'done';

export interface RunView {
  phase: Phase;
  /** Beat counter from the first count-in click; negative before it. */
  beatIndex: number;
  /** Beat inside the bar, 0 first; -1 outside a bar. */
  pos: number;
  /** Slot on screen, counted from the first listen bar. */
  bar: number;
  /** The played bar, from 0: what the bar counter and the verdicts use. */
  k: number;
  /** Which set, from 0, and how many there are. */
  setNo: number;
  sets: number;
  /** Beats left in a breather. */
  restBeats: number;
  now: ChordName;
  next: ChordName;
  /** Chord the neck should be showing: the hand moves a fifth of a second early. */
  hand: ChordName;
  handBar: number;
  lastBar: boolean;
  secondsLeft: number;
  over: boolean;
}

export interface Outcome {
  tl: Timeline;
  session: Session;
  /** Null when the mic did not score this run. */
  tally: Tally | null;
  micTried: boolean;
  /** Why the mic could not score, when it tried. */
  why: '' | 'quiet' | 'unsure' | 'short';
  band: boolean;
  dir: -1 | 0 | 1;
  verdict: string | null;
  coach: string | null;
  blob: Blob | null;
  /** The piece's standing before this run, so a self-rating can be changed cleanly. */
  base: PieceStat;
  /** This run cleared its tempo: worth a moment. */
  cleared: boolean;
  /** Milestones this run crossed. */
  marks: string[];
}

export class Runner {
  readonly piece: Piece;
  readonly cfg: RunConfig;
  tl!: Timeline;
  band = false;
  /** Hats and shaker only: what can play through a speaker while the mic scores. */
  light = false;
  guide = false;
  /** Something the player should know about how this device treats the mic. */
  micNote: string | null = null;
  mic = false;
  recording = false;
  micRefused = false;
  results: (BarResult | undefined)[] = [];
  /** Called the instant any strum starts. */
  onOnset: (() => void) | null = null;
  /** Called when a bar's result is decided. */
  onBar: ((bar: number, result: BarResult, chord: ChordName) => void) | null = null;

  private latency = 0.08;
  private strums: Strum[] = [];
  private clicks: Click[] = [];
  private scheduled: number[] = [];
  private i = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private stream: MediaStream | null = null;
  private untap: (() => void) | null = null;
  private rec: ReturnType<typeof recorder> = null;
  private recOn = false;
  private listener: Listener | null = null;
  private calibrated = false;
  private endHit = false;
  private wake: WakeLockSentinel | null = null;
  private finished = false;

  constructor(piece: Piece, cfg: RunConfig) {
    this.piece = piece;
    this.cfg = cfg;
  }

  /** Open the mic if wanted, lay out the timeline, and start the count-in. */
  async start(): Promise<void> {
    const ac = audio.context();
    const s = getState().settings;
    audio.setVolume(s.volume);
    const wantScore = this.cfg.mic && micPossible() && micFair(this.piece);
    const wantRec = (wantScore || this.cfg.rec) && micPossible();
    if (wantScore || wantRec) {
      try {
        this.stream = await openMic();
        this.rec = recorder(this.stream);
        this.recording = !!this.rec;
        this.mic = wantScore;
      } catch {
        this.micRefused = wantScore;
      }
    }
    if (this.mic && this.stream) this.micNote = micNote(this.stream);
    // A full band through a speaker would drown the guitar in the mic. Then only the hats and
    // shaker play, which sit far above anything the scoring listens to; through headphones,
    // or with the mic off, the whole band plays.
    this.band = this.cfg.sound === 'band';
    this.light = this.band && this.mic && !s.phones;
    this.guide = this.band && !this.light && this.piece.kind === 'loop';
    // Through headphones the mic cannot hear the click, so the delay is the one measured by
    // strumming along (Settings), or failing that what the browser reports.
    this.latency =
      (s.phones ? (s.phonesLatency ?? audio.reportedLatency + 0.03) : (s.latency ?? 0.08)) + s.nudge / 1000;
    if (this.mic && this.stream) {
      const L = (this.listener = new Listener(ac.sampleRate, {
        library: library(),
        wantedAt: (t) => (this.tl ? wantedAt(this.tl, t, this.latency) : { a: null, b: null }),
        onStrum: (x) => this.strums.push(x),
        onClick: (c) => this.clicks.push(c),
        onOnset: () => this.onOnset?.(),
      }));
      try {
        this.untap = await tap(this.stream, (buf, t) => L.process(buf, t));
      } catch {
        // The mic opened but could not be read: carry on unscored instead of hanging.
        this.listener = null;
        this.mic = false;
        this.micRefused = true;
        this.light = false;
        this.guide = this.band && this.piece.kind === 'loop';
      }
    }
    if (this.finished) return;
    // Only now, with the mic really flowing, is the count-in placed on the clock: a slow first
    // load can no longer eat into it.
    this.tl = makeTimeline(this.piece, this.cfg, ac.currentTime + 0.6);
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
    try {
      this.wake = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      /* the screen may dim; the run still works */
    }
  }

  /** Queue every sound due in the next 150 ms. */
  private schedule(): void {
    const tl = this.tl;
    const now = audio.now;
    while (this.i < tl.total) {
      const t = tl.T0 + this.i * tl.beat;
      if (t > now + 0.15) break;
      const j = this.i - 4;
      if (j < 0) {
        audio.tick(t, this.i === 0);
        this.scheduled.push(t);
      } else {
        const bar = Math.floor(j / tl.beats);
        const pos = j % tl.beats;
        const name = chordAt(tl, bar);
        const slot = bar < tl.intro ? null : slotAt(tl, bar - tl.intro);
        if (slot?.rest) {
          // A breather: keep the pulse quietly, and count the last bar in out loud.
          if (this.band && !this.light) audio.drums(t, pos, tl.beat, tl.beats);
          else if (this.light) audio.hats(t, pos, tl.beat);
          if (slot.restLeft === 1) audio.tick(t, pos === 0, 0.8);
          else if (!this.band) audio.tick(t, pos === 0, 0.35);
        } else if (bar < tl.intro) {
          // The demo strums on every beat, because that is what the player is asked to do.
          audio.tick(t, pos === 0, 0.6);
          audio.strum(name, t, pos === 0 ? 0.9 : 0.55);
        } else if (this.light) {
          audio.hats(t, pos, tl.beat);
          audio.tick(t, pos === 0, pos === 0 ? 0.6 : 0.3);
        } else if (this.band) {
          audio.drums(t, pos, tl.beat, tl.beats);
          if (pos === 0 || (tl.beats === 4 && pos === 2)) audio.bass(t, name);
          if (pos === 0) audio.tick(t, true, 0.22);
          if (this.guide) audio.strum(name, t, pos === 0 ? 0.45 : 0.28);
        } else audio.tick(t, pos === 0);
      }
      this.i++;
    }
    // Finish on a chord left ringing, not on a click that just stops.
    if (this.i >= tl.total && !this.endHit && tl.Tend < now + 0.15) {
      this.endHit = true;
      audio.strum(tl.seq[0], tl.Tend, 0.9);
    }
  }

  /** Advance the bookkeeping and say what the screen should show right now. */
  frame(): RunView {
    const tl = this.tl;
    const now = audio.now;
    const vis = now - audio.outputDelay;
    if (!this.calibrated && now > tl.Tl0 - 0.06) {
      this.calibrated = true;
      if (this.listener) {
        const l = latencyFromClicks(this.scheduled, this.clicks);
        if (l != null) {
          const nudge = getState().settings.nudge;
          // Through headphones the mic hears no click; a stray reading must not replace the measured delay.
          if (!getState().settings.phones) {
            this.latency = l + nudge / 1000;
            update((d) => void (d.settings.latency = Math.round(l * 1000) / 1000));
          }
        }
        this.listener.calibrateBleed();
      }
    }
    // The take starts with the player, not with the demo.
    if (this.rec && !this.recOn && now > tl.Tb0 - 0.35) {
      this.recOn = true;
      this.rec.start();
    }
    if (this.mic)
      for (const k of judge(tl, this.strums, this.latency, now, this.results))
        this.onBar?.(k, this.results[k]!, tl.seq[k % tl.seq.length]);

    const total = tl.intro + slotsIn(tl);
    const beatIndex = Math.floor((vis - tl.T0) / tl.beat + 1e-6);
    const j = beatIndex - 4;
    const done = j >= total * tl.beats;
    const bar = Math.max(0, Math.min(total - 1, Math.floor(j / tl.beats)));
    const handBar = Math.max(0, Math.min(total - 1, Math.floor((vis + 0.2 - tl.Tl0) / tl.barDur)));
    const slot = slotAt(tl, Math.max(0, bar - tl.intro));
    const resting = !done && j >= 0 && bar >= tl.intro && slot.rest;
    return {
      phase:
        beatIndex < 0
          ? 'ready'
          : j < 0
            ? 'count'
            : done
              ? 'done'
              : bar < tl.intro
                ? 'listen'
                : resting
                  ? 'rest'
                  : 'play',
      beatIndex,
      pos: j < 0 || done ? -1 : j % tl.beats,
      bar,
      k: Math.min(tl.bars - 1, slot.k),
      setNo: slot.setNo + (resting ? 1 : 0),
      sets: setsIn(tl),
      restBeats: resting ? slot.restLeft * tl.beats - (j % tl.beats) : 0,
      now: chordAt(tl, bar),
      next: chordAt(tl, bar + 1),
      hand: chordAt(tl, handBar),
      handBar,
      lastBar: bar === total - 1,
      // Playing time left: breathers are not on the clock.
      secondsLeft: Math.max(
        0,
        (tl.bars - slot.k) * tl.barDur -
          (resting || bar < tl.intro || j < 0 ? 0 : Math.max(0, vis - barStart(tl, slot.k))),
      ),
      over: now > tl.Tend + (this.mic ? 1.1 : 0.9),
    };
  }

  /** How many scored bars so far were silent: used for the "I cannot hear you" hint. */
  silentSoFar(): { scored: number; silent: number } {
    let scored = 0;
    let silent = 0;
    for (const r of this.results) {
      if (!r) continue;
      if (r.status !== 'unsure') scored++;
      if (r.silent) silent++;
    }
    return { scored, silent };
  }

  private stopEngines(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.untap?.();
    this.untap = null;
    void this.wake?.release().catch(() => undefined);
    this.wake = null;
  }

  /** Stop without saving anything. */
  cancel(): void {
    // Safe to call twice: a run cancelled while its mic was still opening is cleaned up when it arrives.
    this.finished = true;
    this.stopEngines();
    void this.rec?.stop();
    closeMic(this.stream);
    audio.damp(audio.now, 0.05);
  }

  /**
   * End the run and record it. Returns null when it lasted under 20 seconds: too short to
   * mean anything, so nothing is saved.
   */
  async finish(early: boolean): Promise<Outcome | null> {
    if (this.finished) return null;
    // Asked to end before the count-in was even placed (the phone was locked while the mic
    // was still opening): there is nothing to score, so simply stop.
    if (!this.tl) {
      this.cancel();
      return null;
    }
    this.finished = true;
    const tl = this.tl;
    const now = audio.now;
    // Time actually played: breathers do not count.
    const barsDone = early ? barsBy(tl, now) : tl.bars;
    const elapsed = barsDone * tl.barDur;
    this.stopEngines();
    const blobP = this.rec && this.recOn ? this.rec.stop() : Promise.resolve(null);
    if (early) audio.damp(now, 0.05);
    let t: Tally | null = null;
    if (this.mic) {
      const bars = barsDone;
      judge(tl, this.strums, this.latency, now, this.results, bars, true);
      t = tally(tl, this.results.slice(0, bars), this.strums, this.latency);
    }
    const blob = await blobP;
    closeMic(this.stream);
    if (elapsed < 20) return null;

    // The mic's verdict only counts when it clearly heard a guitar.
    const heard = !!t && t.scored >= 6 && t.silent < t.scored * 0.7;
    const why: Outcome['why'] =
      !this.mic || heard || !t
        ? ''
        : t.silent >= t.scored * 0.7 && t.scored >= 6
          ? 'quiet'
          : t.unsure > t.scored
            ? 'unsure'
            : 'short';
    const session: Session = {
      id: newId(),
      ts: Date.now(),
      key: tl.key,
      bpm: tl.bpm,
      beats: tl.beats,
      secs: Math.round(elapsed),
      mic: heard,
      feel: null,
    };
    const base = structuredClone(stat(getState(), tl.key));
    const next: PieceStat = { ...base, cleared: [...base.cleared], runs: base.runs + 1, last: session.ts };
    let verdict: string | null = null;
    let coach: string | null = null;
    let dir: -1 | 0 | 1 = 0;
    let cleared = false;
    if (heard && t) {
      Object.assign(session, {
        on: t.on,
        late: t.late,
        early: t.early,
        miss: t.miss,
        unsure: t.unsure,
        kept: t.kept,
        off: t.off,
        into: t.into,
        ...(t.wrongN ? { wrong: t.wrongN } : {}),
      });
      next.lastPct = t.scored ? t.on / t.scored : null;
      next.lastText = `${t.on} of ${t.scored} on the beat`;
      const share = t.on / t.scored;
      const counted = session.secs >= 45 && t.scored >= 8;
      dir = direction(share, session.secs, t.scored);
      cleared = tl.kind !== 'shape' && clears(next, dir, tl.bpm);
      verdict = ladderMove(next, tl.bpm, tl.kind, dir, { counted, hard: dir < 0 && share < 0.3 });
      // "One step faster" is only said when the tempo really moves.
      coach = coachLine(t, tl.kind, cleared ? 1 : 0);
    } else next.lastText = `${mmss(session.secs)} at ${tl.bpm} BPM`;
    update((d) => {
      d.sessions.push(session);
      if (d.sessions.length > 600) d.sessions = d.sessions.slice(-600);
      d.stats[tl.key] = next;
    });
    const marks = milestones(getState(), session.ts);
    return {
      cleared,
      marks,
      tl,
      session,
      tally: heard ? t : null,
      micTried: this.mic,
      why,
      band: this.band,
      dir,
      verdict,
      coach,
      blob,
      base: { ...base, runs: base.runs + 1, last: session.ts, lastText: next.lastText },
    };
  }
}

/** The player's own rating. When the mic did not score the run, this is what moves the tempo. */
export function rate(o: Outcome, feel: Feel): Outcome {
  let verdict = o.verdict;
  let cleared = o.cleared;
  update((d) => {
    const s = d.sessions.find((x) => x.id === o.session.id);
    if (s) s.feel = feel;
    if (!o.tally) {
      // Start again from how things stood before any rating, so changing your mind leaves no trace.
      const p: PieceStat = { ...o.base, cleared: [...o.base.cleared] };
      p.lastPct = feel === 'solid' ? 0.9 : feel === 'ok' ? 0.65 : 0.35;
      const dir = o.session.secs >= 45 ? (feel === 'solid' ? 1 : feel === 'rough' ? -1 : 0) : 0;
      cleared = o.tl.kind !== 'shape' && clears(p, dir, o.tl.bpm);
      verdict = ladderMove(p, o.tl.bpm, o.tl.kind, dir, { self: true, counted: o.session.secs >= 45 });
      d.stats[o.tl.key] = p;
    }
  });
  return { ...o, verdict, cleared, session: { ...o.session, feel } };
}

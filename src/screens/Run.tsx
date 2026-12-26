/**
 * The run: a count-in, the app playing the change, then the player's turn. The neck is the
 * centre of the screen, the light swells on every beat, and each bar gets its verdict as it
 * passes, so the player knows how the last change went before the next one arrives.
 */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import type { BarResult, BarStatus } from '../engine/dsp';
import { piece } from '../music/chords';
import { Runner, type Outcome, type RunView } from '../run/runner';
import type { RunConfig } from '../run/timeline';
import { mmss } from '../state/stats';
import { getState } from '../state/store';
import { buzz } from '../ui/haptics';
import { Neck, type NeckHandle } from '../ui/Neck';
import { Stage } from '../ui/parts';

interface Verdict {
  bar: number;
  status: BarStatus;
  text: string;
  good: boolean;
}

function say(r: BarResult): { text: string; good: boolean } {
  if (r.status === 'on')
    return { text: Math.abs(r.offset ?? 0) < 0.04 ? 'Right on it' : 'On the beat', good: true };
  if (r.wrong) return { text: `Heard ${r.wrong}`, good: false };
  if (r.status === 'late') return { text: 'Late', good: false };
  if (r.status === 'early') return { text: 'Early', good: false };
  if (r.status === 'unsure') return { text: 'Could not tell', good: false };
  return { text: r.silent ? 'No strum heard' : 'Still the old chord', good: false };
}

export function Run({
  pieceKey,
  cfg,
  onDone,
}: {
  pieceKey: string;
  cfg: RunConfig;
  onDone: (o: Outcome | null) => void;
}) {
  const app = useApp();
  const settings = getState().settings;
  const neck = useRef<NeckHandle>(null);
  const [runner, setRunner] = useState<Runner | null>(null);
  const [view, setView] = useState<RunView | null>(null);
  const [verdicts, setVerdicts] = useState<Verdict[]>([]);
  const [quiet, setQuiet] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    const p = piece(pieceKey, getState().songs);
    if (!p) {
      done.current(null);
      return;
    }
    const r = new Runner(p, cfg);
    let raf = 0;
    let alive = true;
    let last = { beat: -99, hand: -1, secs: -1 };
    let ending = false;
    r.onOnset = () => neck.current?.strum(false, 1);
    r.onBar = (bar, result) => {
      const s = say(result);
      if (result.status !== 'unsure') buzz(s.good ? 14 : [26, 60, 26]);
      setVerdicts((v) => [...v.slice(-11), { bar, status: result.status, ...s }]);
      const q = r.silentSoFar();
      setQuiet(q.scored >= 3 && q.silent === q.scored);
    };
    const loop = () => {
      if (!alive) return;
      const v = r.frame();
      const secs = Math.ceil(v.secondsLeft);
      if (v.beatIndex !== last.beat) {
        // On each new beat the pick moves; the strings ring when the app is the one playing.
        if (v.pos >= 0) {
          if (v.phase === 'listen') neck.current?.strum(false, v.pos === 0 ? 1 : 0.6);
          else if (!r.mic && v.pos === 0) neck.current?.strum(false, 0.9);
          else neck.current?.pick(v.pos === 0);
        }
      }
      if (v.beatIndex !== last.beat || v.handBar !== last.hand || secs !== last.secs) {
        last = { beat: v.beatIndex, hand: v.handBar, secs };
        setView(v);
      }
      if (v.over && !ending) {
        ending = true;
        void r.finish(false).then((o) => alive && done.current(o));
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    void r.start().then(() => {
      if (!alive) return r.cancel();
      setRunner(r);
      if (r.micRefused)
        app.toast(
          'The mic is not available here, so this run is not scored. You can still rate it yourself.',
          5000,
        );
      else if (r.micNote) app.toast(r.micNote, 7000);
      raf = requestAnimationFrame(loop);
    });
    // Leaving the page or locking the phone ends the run where it stands.
    const hidden = () => {
      if (document.hidden && !ending) {
        ending = true;
        void r.finish(true).then((o) => alive && done.current(o));
      }
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', hidden);
      r.cancel();
    };
    // A run is set up once, from the props it was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stop = () => {
    if (runner) void runner.finish(true).then((o) => done.current(o));
  };

  const r = runner;
  if (!view || !r) {
    return (
      <Stage label="Practice">
        <p className="muted" style={{ marginTop: '40vh', textAlign: 'center' }}>
          Getting ready
        </p>
      </Stage>
    );
  }
  const tl = r.tl;
  const shape = tl.kind === 'shape';
  const soon = view.pos === tl.beats - 1;
  const listen = view.phase === 'listen';
  const playing = view.phase === 'play';
  const resting = view.phase === 'rest';
  // What is coming: this bar and the next three, so the eyes can stay ahead of the hands.
  const ahead = playing ? Array.from({ length: 4 }, (_, i) => tl.seq[(view.k + i) % tl.seq.length]) : [];
  const progress = playing || resting ? Math.min(1, view.k / tl.bars) : view.phase === 'done' ? 1 : 0;
  const q = app.queue;
  const showGhost =
    !shape &&
    view.pos >= Math.max(1, tl.beats - 2) &&
    !view.lastBar &&
    view.handBar === view.bar &&
    view.phase !== 'count' &&
    !resting;
  const lastVerdict = verdicts.at(-1);

  let line: React.ReactNode;
  if (view.phase === 'ready' || view.phase === 'count') line = shape ? 'Strum on beat 1, lift off on beat 3, land again.' : tl.intro ? 'First I play it. Then it is your turn.' : 'Strum down on every beat. Change chord on beat 1.';
  else if (view.phase === 'done') line = 'Let it ring.';
  else if (resting)
    line = view.restBeats <= tl.beats ? <>Ready. Start on <b>{view.now}</b></> : 'Let go of the neck. Shake the hand out.'; // prettier-ignore
  else if (shape)
    line = view.pos === 0 ? 'Strum. Does every string ring?' : view.pos < tl.beats - 2 ? 'Let it ring.' : view.pos === tl.beats - 2 ? <><b>Lift</b> your whole hand off</> : <>Land all fingers <b>together</b></>; // prettier-ignore
  else if (listen) line = view.bar === tl.intro - 1 && soon ? <>Your turn. Start on <b>{view.next}</b></> : 'Watch the fingers. Hear the change.'; // prettier-ignore
  else line = view.lastBar ? 'Last bar' : soon ? <>Move now to <b>{view.next}</b></> : <>Next: <b>{view.next}</b>. Picture the shape.</>; // prettier-ignore

  const hint = shape
    ? 'One strum on beat 1. Hand off on beat 3. Whole shape back down for the next beat 1.'
    : quiet
      ? 'I cannot hear the guitar. Move the mic closer, or turn the click down.'
      : r.light
        ? 'Listening. Only the hats play while the mic scores; switch on Headphones in Settings for the whole band.'
        : r.mic
          ? 'Listening. The strings move when I hear you.'
          : 'Strum down on every beat: 1, 2, 3, 4. Keep that hand moving even when the chord is late.';

  return (
    <Stage
      label="Practice"
      className={listen ? 'listen' : ''}
      light={
        <div
          key={view.beatIndex}
          className={`stage-light ${view.beatIndex < 0 ? '' : view.pos === 0 ? 'p1' : 'p'}${lastVerdict && !lastVerdict.good && playing && view.pos === 0 && lastVerdict.bar === view.k - 1 ? ' bad' : ''}`}
        />
      }
    >
      <div className="sr-only" aria-live="polite">
        {resting
          ? `Breather. Set ${view.setNo + 1} of ${view.sets} is next.`
          : playing && lastVerdict
            ? `Bar ${lastVerdict.bar + 1}: ${lastVerdict.text}`
            : listen
              ? 'Listen first.'
              : ''}
      </div>
      <div className="run-progress" aria-hidden="true">
        <i style={{ transform: `scaleX(${progress})` }} />
      </div>
      <div className="row">
        <span className="pill on num">{tl.bpm} BPM</span>
        <span className="small muted" style={{ textAlign: 'center' }}>
          {q ? `Part ${q.i + 1} of ${q.items.length} · ` : ''}
          {tl.title}
        </span>
        <span className="num" style={{ fontSize: 20, fontWeight: 600 }}>
          {mmss(view.secondsLeft)}
        </span>
      </div>
      <div>
        <div className="row" style={{ justifyContent: 'flex-start' }}>
          <span className={`tag${playing ? ' live' : ''}`}>
            {view.phase === 'done'
              ? 'Done'
              : listen
                ? 'Listen'
                : playing
                  ? 'Your turn'
                  : resting
                    ? 'Breathe'
                    : 'Count in'}
          </span>
          <span className="nxt" style={{ margin: 0 }}>
            {view.phase === 'ready'
              ? 'Get ready'
              : view.phase === 'count'
                ? view.beatIndex + 1
                : listen
                  ? `bar ${view.bar + 1} of ${tl.intro}`
                  : playing
                    ? `bar ${view.k + 1} of ${tl.bars}${view.sets > 1 ? ` · set ${view.setNo + 1} of ${view.sets}` : ''}`
                    : resting
                      ? `then set ${view.setNo + 1} of ${view.sets}`
                      : ''}
          </span>
        </div>
        <div className="now-row">
          <div key={view.now} className={`now swap${resting ? ' dim' : ''}`}>
            {view.now}
          </div>
          {ahead.length ? (
            <div className="ahead" role="group" aria-label={`Coming up: ${ahead.slice(1).join(', ')}`}>
              {ahead.slice(1).map((c, i) => (
                <span key={`${view.k}-${i}`} className={i === 0 && soon ? 'go' : ''}>
                  {c}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <div className={`nxt${soon && view.phase !== 'count' && !resting ? ' go' : ''}`}>{line}</div>
      </div>
      <div className="neck-wrap">
        {r.mic && lastVerdict && playing ? (
          <div
            key={lastVerdict.bar}
            className={`flash ${lastVerdict.good ? 'good' : 'bad'}`}
            aria-hidden="true"
          >
            {lastVerdict.text}
          </div>
        ) : null}
        {resting ? (
          <div className="rest-count" aria-hidden="true">
            {view.restBeats}
          </div>
        ) : null}
        <Neck
          ref={neck}
          big
          chord={view.hand}
          ghost={showGhost ? view.next : null}
          lifted={(shape && view.pos >= tl.beats - 2) || resting}
          leftHanded={settings.leftHanded}
        />
      </div>
      <div className="beats" aria-hidden="true">
        {Array.from({ length: tl.beats }, (_, i) => (
          <i
            key={i}
            className={(view.phase === 'count' ? view.beatIndex % tl.beats : view.pos) === i ? 'on' : ''}
          >
            {i + 1}
          </i>
        ))}
      </div>
      {r.mic ? (
        <div className="live" aria-hidden="true">
          <div className="chips">
            {verdicts.map((v) => (
              <i key={v.bar} className={`chip-${v.status}`} />
            ))}
          </div>
          <span className="say">
            {verdicts.length
              ? `${verdicts.filter((v) => v.good).length} of ${verdicts.length} recent on the beat`
              : 'Each bar gets a mark here'}
          </span>
        </div>
      ) : null}
      <p className="small muted run-hint" style={{ minHeight: 36 }}>
        {playing && view.k >= 2 && !quiet && !shape ? '' : hint}
        {r.recording && !r.mic && view.k < 2 ? ' Recording this take so you can hear it back.' : ''}
      </p>
      <div className="grow" />
      <button className="btn wide" onClick={stop}>
        Stop early
      </button>
    </Stage>
  );
}

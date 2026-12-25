/** Today: the day's session, laid out and ready to start. */
import { useEffect, useState } from 'react';
import { useApp, type Queue } from '../app/ctx';
import { micPossible } from '../audio/mic';
import { piece, tooAlike } from '../music/chords';
import { configFor } from '../run/config';
import {
  currentStage,
  dayKey,
  doneToday,
  hearPair,
  minutesOn,
  nextChord,
  planFor,
  stat,
  streak,
  weakestLanding,
} from '../state/stats';
import { update, useStore } from '../state/store';
import { Ring } from '../ui/parts';

export function Today() {
  const app = useApp();
  const s = useStore();
  const [now] = useState(() => Date.now());
  const { blocks, changed } = planFor(s, now);
  // A new day or a changed set of chords gets a fresh plan; store it so it stays put once started.
  useEffect(() => {
    if (changed) update((d) => void (d.plan = changed));
  }, [changed]);

  const mins = minutesOn(s, dayKey(now));
  const left = blocks.filter((b) => !doneToday(s, b));
  const total = blocks.reduce((n, b) => n + b.mins, 0);
  const st = streak(s);
  const cur = currentStage(s);
  const nc = nextChord(s);
  const weak = weakestLanding(s);
  const pair = hearPair(s, tooAlike);

  const start = () => {
    const items = left.length ? left : blocks;
    if (!items.length) return;
    const q: Queue = { items, i: 0, done: [] };
    app.run(items[0].key, configFor(s, items[0].key, items[0].mins), q);
  };

  const headline = !blocks.length
    ? 'Learn your first chord'
    : !left.length
      ? 'Done for today'
      : mins > 0
        ? 'Keep going'
        : 'Ready when you are';
  return (
    <div className="enter">
      <div className="top">
        <span className="brand">Shift</span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="pill" onClick={() => app.show({ t: 'tuner' })}>
            Tune
          </button>
          <span className="pill num" style={{ display: 'inline-flex', alignItems: 'center' }}>
            {st ? `${st} day streak` : 'Day 1'}
          </span>
        </span>
      </div>
      <div className="hero">
        <Ring value={mins} goal={s.settings.goal} />
        <div>
          <h1 className="lede">{headline}</h1>
          <p className="muted">
            {!blocks.length
              ? 'One shape at a time. Start in Chords.'
              : !left.length
                ? 'Every part of today’s session is played. Anything more is a bonus.'
                : `${left.length} part${left.length > 1 ? 's' : ''} left · about ${left.reduce((n, b) => n + b.mins, 0)} min`}
          </p>
        </div>
      </div>

      <div className="sec">
        <h2>Today’s session · {total} min</h2>
        <div className="stack">
          {blocks.map((b, i) => {
            const p = piece(b.key, s.songs)!;
            const done = doneToday(s, b);
            return (
              <button
                key={b.key}
                className={`card${done ? ' done' : ''}`}
                onClick={() => app.open({ t: 'setup', key: b.key })}
              >
                <span>
                  <span className="small muted num">
                    {i + 1} ·{' '}
                    {p.kind === 'pair' ? 'Pair drill' : p.kind === 'loop' ? 'Play-through' : 'New shape'} ·{' '}
                    {b.mins} min · {stat(s, b.key).bpm} BPM
                  </span>
                  <br />
                  <span className="title">{p.title}</span>
                  <br />
                  <span className="small muted">{b.why}</span>
                </span>
                <span className={`pill${done ? ' on' : ''}`}>{done ? 'Done' : 'Open'}</span>
              </button>
            );
          })}
          {blocks.length ? (
            <button className="btn solid wide" onClick={start}>
              {left.length && left.length < blocks.length
                ? 'Continue session'
                : left.length
                  ? `Start session · ${total} min`
                  : 'Play it again'}
            </button>
          ) : (
            <button className="btn solid wide" onClick={() => app.go('chords')}>
              Open Chords
            </button>
          )}
          {s.known.length >= 2 ? (
            <button className="btn wide" onClick={() => app.open({ t: 'pairs' })}>
              Pick any pair
            </button>
          ) : null}
        </div>
      </div>

      <div className="sec">
        <h2>Listening</h2>
        <div className="card">
          <span>
            <b>{s.settings.mic ? 'The mic checks every change' : 'Nothing is checking your chords yet'}</b>
            <br />
            <span className="small muted">
              {s.settings.mic
                ? 'Right chord, on beat 1. A wrong chord is named.'
                : micPossible()
                  ? 'Turn it on and Shift listens to every change. Sound never leaves this device.'
                  : 'This view has no microphone. Open Shift in a browser tab to be scored.'}
            </span>
          </span>
          {s.settings.mic ? (
            <button
              className="pill"
              onClick={() =>
                pair
                  ? app.show({ t: 'hear', a: pair[0], b: pair[1], intro: false })
                  : update((d) => void (d.settings.mic = false))
              }
            >
              Check
            </button>
          ) : (
            <button
              className="pill on"
              disabled={!micPossible() || !pair}
              onClick={() => pair && app.show({ t: 'hear', a: pair[0], b: pair[1], intro: true })}
            >
              Turn on
            </button>
          )}
        </div>
        {weak && weak.rate < 0.75 ? (
          <div className="note" style={{ marginTop: 10 }}>
            Over the last two weeks your landing on <b>{weak.chord}</b> is the one that slips:{' '}
            {Math.round(weak.rate * 100)}% on the beat. Open it in Chords and check every string.
          </div>
        ) : null}
      </div>

      <div className="sec">
        <h2>Where this is going</h2>
        <div className="stack">
          {cur ? (
            <button className="card" onClick={() => app.go('songs')}>
              <span>
                <b>{cur.loop.name}</b>
                <br />
                <span className="small muted">
                  {cur.loop.seq.join(' ')} · {cur.loop.why}
                </span>
              </span>
              <span className="small num muted" style={{ whiteSpace: 'nowrap' }}>
                {cur.ready} of {cur.pairs.length} changes ready
              </span>
            </button>
          ) : null}
          {nc ? (
            <button className="card" onClick={() => app.open({ t: 'chord', chord: nc.chord })}>
              <span>
                <b>Next chord: {nc.chord}</b>
                <br />
                <span className="small muted">
                  {nc.unlocks
                    ? `It unlocks ${nc.unlocks.name}.`
                    : 'One of the first shapes everything else is built on.'}
                </span>
              </span>
              <span className="pill">Learn</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

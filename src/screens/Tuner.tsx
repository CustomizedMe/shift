/** The tuner: pluck a string, follow the needle. Six ticks and the guitar is in tune. */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import { audio } from '../audio/engine';
import { closeMic, openMic, pitchMeter } from '../audio/mic';
import { STRING_HZ } from '../engine/dsp';
import { OPEN, Tuner as TunerState, type TunerView } from '../engine/tuner';
import { Stage } from '../ui/parts';

const NO_MIC =
  'The mic is not available in this view. Tap a string below and tune by ear until the two notes match.';

export function Tuner() {
  const app = useApp();
  const tuner = useRef(new TunerState());
  const [v, setV] = useState<TunerView | null>(null);
  const [lock, setLock] = useState(-1);
  const [done, setDone] = useState<boolean[]>([]);
  const [note, setNote] = useState('Starting the mic. Pluck one open string and let it ring.');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop: (() => void) | null = null;
    let alive = true;
    audio.context();
    openMic().then(
      (st) => {
        if (!alive) return closeMic(st);
        stream = st;
        setNote('Pluck one open string and let it ring.');
        stop = pitchMeter(
          st,
          (p) => {
            const view = tuner.current.feed(p);
            if (!view) return;
            if (view.justDone) audio.tick(audio.now + 0.01, true, 0.35);
            setV(view);
            if (view.justDone) setDone(view.done);
          },
          { fMax: 420 },
        );
      },
      () => alive && setNote(NO_MIC),
    );
    return () => {
      alive = false;
      stop?.();
      closeMic(stream);
    };
  }, []);

  const pick = (i: number) => {
    tuner.current.setLock(i);
    const now = tuner.current.lock;
    setLock(now);
    setV(null);
    if (now >= 0) {
      audio.tone(STRING_HZ[i]);
      setNote(
        `Tuning string ${6 - i} (${OPEN[i]}) only. Pluck it and follow the needle. Tap it again to go back to automatic.`,
      );
    } else setNote('Automatic: pluck any open string and let it ring.');
  };

  const active = !!v && v.string >= 0;
  const cents = active ? v.cents : 0;
  return (
    <Stage label="Tuner">
      <div className="row">
        <button className="back" onClick={() => app.show(null)}>
          &larr; Back
        </button>
        <span className="small muted">Standard tuning</span>
      </div>
      <div style={{ textAlign: 'center' }}>
        <div className={`tn${active && v.inTune ? ' ok' : ''}`}>{active ? OPEN[v.string] : '·'}</div>
        <div className="num" style={{ fontSize: 20, marginTop: 8, minHeight: 28 }}>
          {!active
            ? ''
            : v.inTune
              ? 'in tune'
              : v.far
                ? `hearing ${v.heard} · far too ${cents < 0 ? 'low' : 'high'}`
                : `${cents > 0 ? '+' : ''}${Math.round(cents)} cents`}
        </div>
      </div>
      <div>
        <div className="gauge" role="img" aria-label="Tuning gauge">
          <div
            className={`needle${active ? (v.inTune ? ' ok' : '') : ' idle'}`}
            style={{ left: `${50 + Math.max(-50, Math.min(50, cents)) * 0.9}%` }}
          />
        </div>
        <div className="row small muted" style={{ marginTop: 6 }}>
          <span>too low</span>
          <span>in tune</span>
          <span>too high</span>
        </div>
      </div>
      <div className="note" aria-live="polite">
        {active ? v.message : note}
      </div>
      <div>
        <div className="sec" style={{ marginTop: 0 }}>
          <h2>Tap a string to hear it and tune just that one</h2>
        </div>
        <div className="strs">
          {OPEN.map((n, i) => (
            <button
              key={i}
              aria-pressed={lock === i}
              className={`${active && v.string === i ? 'hit' : ''}${done[i] ? ' done' : ''}`}
              onClick={() => pick(i)}
            >
              {n}
              <small>{6 - i}</small>
            </button>
          ))}
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>
          6 is the thickest string, 1 the thinnest.
        </p>
      </div>
      <div className="grow" />
    </Stage>
  );
}

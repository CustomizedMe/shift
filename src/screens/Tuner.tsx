/** The tuner: pluck a string, follow the needle. Six ticks and the guitar is in tune. */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import { audio } from '../audio/engine';
import { closeMic, openMic, pitchMeter } from '../audio/mic';
import { STRING_HZ } from '../engine/dsp';
import { OPEN, Tuner as TunerState, type TunerView } from '../engine/tuner';
import { Stage } from '../ui/parts';

const TICKS = Array.from({ length: 21 }, (_, i) => (i - 10) * 5);
/** An SVG arc around (cx, cy), angles in degrees with 0 pointing up. */
function arc(cx: number, cy: number, r: number, from: number, to: number): string {
  const p = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;
  };
  return `M${p(from)}A${r} ${r} 0 0 1 ${p(to)}`;
}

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
      <div className={`dial${active ? '' : ' idle'}${active && v.inTune ? ' ok' : ''}`}>
        <svg viewBox="0 0 300 176" role="img" aria-label="Tuning dial">
          <path className="dial-arc" d={arc(150, 168, 132, -72, 72)} />
          <path className="dial-zone" d={arc(150, 168, 132, -7.2, 7.2)} />
          {TICKS.map((c) => {
            const a = ((c * 1.44 - 90) * Math.PI) / 180;
            const r0 = c % 25 === 0 ? 106 : 118;
            return (
              <line
                key={c}
                className={c === 0 ? 'mid' : ''}
                x1={150 + r0 * Math.cos(a)}
                y1={168 + r0 * Math.sin(a)}
                x2={150 + 128 * Math.cos(a)}
                y2={168 + 128 * Math.sin(a)}
              />
            );
          })}
          <g
            className="dial-needle"
            style={{ transform: `rotate(${Math.max(-50, Math.min(50, cents)) * 1.44}deg)` }}
          >
            <path d="M150 168L147.5 60L150 40L152.5 60Z" />
          </g>
          <circle className="dial-hub" cx="150" cy="168" r="9" />
        </svg>
        <div className="dial-note">{active ? OPEN[v.string] : ''}</div>
        <div
          className={`strobe${active && !v.inTune ? (cents < 0 ? ' flat' : ' sharp') : ''}`}
          style={{ animationDuration: `${Math.max(0.25, Math.min(4, 14 / Math.max(1, Math.abs(cents))))}s` }}
          aria-hidden="true"
        />
      </div>
      <div style={{ textAlign: 'center' }}>
        <div className="num" style={{ fontSize: 20, minHeight: 28 }}>
          {!active
            ? 'Pluck a string'
            : v.inTune
              ? 'in tune'
              : v.far
                ? `hearing ${v.heard} · far too ${cents < 0 ? 'low' : 'high'}`
                : `${cents > 0 ? '+' : ''}${Math.round(cents)} cents`}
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

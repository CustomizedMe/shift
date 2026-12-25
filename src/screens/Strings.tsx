/** Check every string: hold a chord, pick one string at a time, and see each one pass or not. */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import { audio } from '../audio/engine';
import { closeMic, openMic, pitchMeter } from '../audio/mic';
import { TUNING } from '../engine/dsp';
import { StringCheck, type StringState } from '../engine/tuner';
import { CHORDS, NOTE_NAMES, STRING_NAMES, type ChordName } from '../music/chords';
import { getState, newId, update } from '../state/store';
import { Neck, type NeckHandle } from '../ui/Neck';
import { Stage } from '../ui/parts';

const NO_MIC = 'The mic is not available in this view. Open the app in a browser to use this check.';

export function Strings({ chord }: { chord: ChordName }) {
  const app = useApp();
  const frets = CHORDS[chord].frets;
  const neck = useRef<NeckHandle>(null);
  const [view, setView] = useState<{ states: StringState[]; message: string; done: boolean }>(() => {
    const c = new StringCheck(frets);
    return { states: c.states(), message: c.message, done: false };
  });
  const [note, setNote] = useState<string | null>('Starting the mic.');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop: (() => void) | null = null;
    let alive = true;
    const t0 = Date.now();
    audio.context();
    openMic().then(
      (st) => {
        if (!alive) return closeMic(st);
        stream = st;
        setNote(null);
        let shown = '';
        const c = new StringCheck(frets);
        stop = pitchMeter(st, (p) => {
          const hit = c.feed(p);
          if (hit >= 0) neck.current?.ring(hit, 1);
          if (hit >= 0 && c.done) {
            audio.tick(audio.now + 0.01, true, 0.5);
            const secs = Math.max(5, Math.round((Date.now() - t0) / 1000));
            update((d) => {
              d.clean[chord] = Date.now();
              d.sessions.push({
                id: newId(),
                ts: Date.now(),
                key: `shape:${chord}`,
                bpm: 0,
                beats: 4,
                secs,
                mic: false,
                feel: null,
              });
            });
          }
          if (hit >= 0 || c.message !== shown) {
            shown = c.message;
            setView({ states: c.states(), message: c.message, done: c.done });
          }
        });
      },
      () => alive && setNote(NO_MIC),
    );
    return () => {
      alive = false;
      stop?.();
      closeMic(stream);
    };
  }, [chord, frets]);

  const c = view;
  const states = view.states;
  return (
    <Stage label="Check every string">
      <div className="row">
        <button className="back" onClick={() => app.show(null)}>
          &larr; Back
        </button>
        <span className="small muted">Check every string</span>
      </div>
      <div>
        <div className="now sm">{chord}</div>
        <div className="nxt">
          Hold the chord. Pick one string at a time, thickest first, and let each ring.
        </div>
      </div>
      <Neck ref={neck} chord={chord} leftHanded={getState().settings.leftHanded} />
      <div className="srows">
        {states.map((st, s) => (
          <div key={s} className={`srow ${st}`}>
            <span className="sdot" aria-hidden="true" />
            <span>
              <b>{STRING_NAMES[s]} string</b>{' '}
              <span className="muted small">
                {frets[s] < 0
                  ? 'not played'
                  : `${frets[s] ? `fret ${frets[s]}` : 'open'} · ${NOTE_NAMES[(TUNING[s] + frets[s]) % 12]}`}
              </span>
            </span>
            <span className="small num">{st === 'ok' ? 'rings' : st === 'next' ? 'pick it' : ''}</span>
          </div>
        ))}
      </div>
      <div className="note" aria-live="polite">
        {note ?? (c.done ? `Every string rings at the right pitch. Your ${chord} is clean.` : c.message)}
      </div>
      <div className="grow" />
      <button className={`btn wide${c.done ? ' solid' : ''}`} onClick={() => app.show(null)}>
        Done
      </button>
    </Stage>
  );
}

/**
 * One-minute changes: no beat, no band. Change as soon as the chord is ready and the app
 * counts how many clean changes fit in a minute. It is the classic teacher's drill, and the
 * number is easy to beat tomorrow.
 */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import { audio } from '../audio/engine';
import { useStrums } from '../audio/useStrums';
import { model, type ChordName } from '../music/chords';
import { stat } from '../state/stats';
import { getState, newId, update, useStore } from '../state/store';
import { buzz } from '../ui/haptics';
import { Neck, type NeckHandle } from '../ui/Neck';
import { Stage } from '../ui/parts';

const LEN = 60;

export function Free({ pairKey }: { pairKey: string }) {
  const app = useApp();
  const s = useStore();
  const [a, b] = pairKey.split('|') as [ChordName, ChordName];
  const neck = useRef<NeckHandle>(null);
  const lastAt = useRef(0);
  const want = useRef<ChordName>(a);
  const [now, setNow] = useState<ChordName>(a);
  const [count, setCount] = useState(0);
  const [left, setLeft] = useState(LEN);
  const [phase, setPhase] = useState<'ready' | 'going' | 'done'>('ready');
  const startAt = useRef(0);
  const [before] = useState(() => stat(getState(), pairKey).cpm ?? 0);

  const land = () => {
    const t = performance.now();
    if (phase === 'done' || t - lastAt.current < 350) return;
    lastAt.current = t;
    neck.current?.strum(false, 0.8);
    buzz(12);
    if (phase === 'ready') {
      startAt.current = t;
      setPhase('going');
    } else setCount((n) => n + 1);
    want.current = want.current === a ? b : a;
    setNow(want.current);
  };

  // The mic counts a change when it hears the chord being asked for. The other chord of the
  // pair (still the old shape) and anything unclear are ignored.
  const { mic, level } = useStrums(
    () => ({ a: model(want.current), b: model(want.current === a ? b : a) }),
    (x) => {
      if (x.label === 'A') land();
    },
  );

  useEffect(() => {
    if (phase !== 'going') return;
    const id = window.setInterval(() => {
      const rest = LEN - (performance.now() - startAt.current) / 1000;
      setLeft(Math.max(0, Math.ceil(rest)));
      if (rest <= 0) setPhase('done');
    }, 200);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'done') return;
    audio.setVolume(getState().settings.volume);
    if (count > before) {
      audio.flourish(a, 0.8);
      buzz([18, 50, 18]);
    }
    update((d) => {
      const p = { ...stat(d, pairKey) };
      p.cpm = Math.max(p.cpm ?? 0, count);
      p.last = Date.now();
      d.stats[pairKey] = p;
      d.sessions.push({
        id: newId(),
        ts: Date.now(),
        key: pairKey,
        bpm: 0,
        beats: 4,
        secs: LEN,
        mic: mic === 'on',
        feel: null,
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const byHand = mic === 'off';
  return (
    <Stage label="One-minute changes">
      <div className="row">
        <button className="back" onClick={() => app.show(null)}>
          &larr; Back
        </button>
        <span className="num" style={{ fontSize: 20 }}>
          0:{String(left).padStart(2, '0')}
        </span>
      </div>
      {phase === 'done' ? (
        <>
          <div>
            <div className="big num">{count}</div>
            <div className="muted">
              changes in one minute, {a} and {b}
            </div>
          </div>
          <div className="coach">
            {count > before && before
              ? `A new best: ${count - before} more than before.`
              : count > before
                ? 'That is your number to beat. Tomorrow, one more.'
                : `Your best is ${before}. Some days are slower; the hands still learned.`}
          </div>
          <div className="note">
            Around 30 clean changes a minute is the point where a pair starts to work inside a song at a slow
            tempo.{byHand ? ' Counted by your taps, so be strict with yourself.' : ''}
          </div>
          <div className="grow" />
          <button className="btn solid wide" onClick={() => app.show(null)}>
            Done
          </button>
        </>
      ) : (
        <>
          <div>
            <div className="now-row">
              <div key={now} className="now swap">
                {now}
              </div>
              <div className="ahead">
                <span className="num">{count}</span>
              </div>
            </div>
            <div className="nxt">
              {phase === 'ready'
                ? byHand
                  ? 'Fret it, strum once, tap the button. The clock starts on your first tap.'
                  : 'Fret it and strum once. The clock starts on your first strum.'
                : 'Change as soon as every string rings. No beat to keep.'}
            </div>
          </div>
          <Neck ref={neck} chord={now} big leftHanded={s.settings.leftHanded} />
          {byHand ? (
            <button className="btn solid wide" style={{ height: 76, fontSize: 20 }} onClick={land}>
              It rang clean
            </button>
          ) : (
            <div className="meter" aria-hidden="true">
              <i style={{ width: `${level * 100}%` }} />
            </div>
          )}
          <p className="small muted">
            {byHand
              ? 'The mic is not available here, so you count: tap after each clean change.'
              : 'Only the chord on screen counts. A muffled or half-changed chord is not counted, so make each one ring.'}
          </p>
          <div className="grow" />
        </>
      )}
    </Stage>
  );
}

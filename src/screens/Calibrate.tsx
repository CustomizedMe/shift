/**
 * Headphone timing check. Through headphones the mic cannot hear the click, so the app cannot
 * measure the delay by itself, and Bluetooth can add a fifth of a second. The player strums
 * along to eight clicks; the typical gap between click and strum is the delay to allow for.
 */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import { audio } from '../audio/engine';
import { useStrums } from '../audio/useStrums';
import { delayFrom } from '../run/calibrate';
import { update, useStore } from '../state/store';
import { Stage } from '../ui/parts';

const BEAT = 0.75;
const COUNT = 4;
const HITS = 8;

export function Calibrate() {
  const app = useApp();
  const s = useStore();
  const strums = useRef<number[]>([]);
  const clicks = useRef<number[]>([]);
  const timer = useRef(0);
  const [phase, setPhase] = useState<'idle' | 'going' | 'done' | 'retry'>('idle');
  const [beat, setBeat] = useState(-1);
  const [found, setFound] = useState<number | null>(null);

  const { mic, level } = useStrums(
    () => ({ a: null, b: null }),
    (x) => void strums.current.push(x.t),
  );
  useEffect(() => () => clearInterval(timer.current), []);

  const go = () => {
    const ac = audio.context();
    audio.setVolume(s.settings.volume);
    const t0 = ac.currentTime + 0.4;
    strums.current = [];
    clicks.current = [];
    let next = 0;
    // Clicks are placed a moment ahead, not all at once, so leaving the screen silences them.
    const place = () => {
      while (next < COUNT + HITS && t0 + next * BEAT < ac.currentTime + 0.2) {
        const t = t0 + next * BEAT;
        audio.tick(t, next % 4 === 0, next < COUNT ? 0.6 : 1);
        if (next >= COUNT) clicks.current.push(t);
        next++;
      }
    };
    place();
    setPhase('going');
    setBeat(-1);
    clearInterval(timer.current);
    timer.current = window.setInterval(() => {
      place();
      const i = Math.floor((ac.currentTime - t0) / BEAT);
      setBeat(i);
      if (ac.currentTime > t0 + (COUNT + HITS) * BEAT + 0.5) {
        clearInterval(timer.current);
        const d = delayFrom(clicks.current, strums.current);
        if (d == null) return setPhase('retry');
        update((st) => void (st.settings.phonesLatency = Math.round(d * 1000) / 1000));
        setFound(d);
        setPhase('done');
      }
    }, 40);
  };

  const counting = phase === 'going' && beat < COUNT;
  return (
    <Stage label="Timing check">
      <div className="row">
        <button className="back" onClick={() => app.show(null)}>
          &larr; Back
        </button>
        <span className="small muted">Headphones timing check</span>
      </div>
      <div>
        <h1 className="lede">Strum along to eight clicks</h1>
        <p className="muted">
          Headphones, and Bluetooth ones most of all, play the click a little late. Strum any chord exactly
          with each click and Shift learns how late, so on-time changes stop being marked late.
        </p>
      </div>
      <div className="cal" aria-live="polite">
        {phase === 'going' ? (
          <>
            <div className="big num">
              {counting ? COUNT - Math.max(0, beat) : Math.min(HITS, beat - COUNT + 1)}
            </div>
            <div className="muted">
              {counting ? 'Count in. Get ready.' : `of ${HITS}. Strum with each click.`}
            </div>
          </>
        ) : phase === 'done' && found != null ? (
          <>
            <div className="big num">
              {Math.round(found * 1000)}
              <small> ms</small>
            </div>
            <div className="muted">
              {found < 0.06
                ? 'Almost no delay. Wired headphones, most likely.'
                : 'That is how far behind your headphones run. Saved, and allowed for from now on.'}
            </div>
          </>
        ) : phase === 'retry' ? (
          <div className="note">
            I could not get a steady reading. Strum once per click, firmly, and keep the phone close to the
            guitar. Then try again.
          </div>
        ) : (
          <div className="note">
            {mic === 'off'
              ? 'The mic is not available here, so the timing cannot be checked.'
              : 'Put your headphones on first. Four clicks count you in, then eight to strum along with.'}
          </div>
        )}
      </div>
      <div className="meter" aria-hidden="true">
        <i style={{ width: `${level * 100}%` }} />
      </div>
      <div className="grow" />
      {phase === 'done' ? (
        <button className="btn solid wide" onClick={() => app.show(null)}>
          Done
        </button>
      ) : (
        <button className="btn solid wide" disabled={mic !== 'on' || phase === 'going'} onClick={go}>
          {phase === 'retry' ? 'Try again' : phase === 'going' ? 'Listening' : 'Start'}
        </button>
      )}
    </Stage>
  );
}

/**
 * "Let Shift hear you": the mic's introduction, and the mic check. Strum a chord and the app
 * names it, with the neck showing what it heard. In the introduction, hearing both of the
 * player's first two chords is what turns scoring on.
 */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import { useStrums } from '../audio/useStrums';
import { isChord, model, type ChordName } from '../music/chords';
import { getState, update } from '../state/store';
import { Neck, type NeckHandle } from '../ui/Neck';
import { Stage } from '../ui/parts';

export function Hear({ a, b, intro }: { a: ChordName; b: ChordName; intro: boolean }) {
  const app = useApp();
  const neck = useRef<NeckHandle>(null);
  const [heard, setHeard] = useState<{ name: ChordName | null; n: number }>({ name: null, n: 0 });
  const [got, setGot] = useState<Record<string, number>>({});

  const { mic, level } = useStrums(
    () => ({ a: model(a), b: model(b) }),
    (s) => {
      const name =
        s.label === 'A' ? a : s.label === 'B' ? b : s.label === 'X' && isChord(s.other) ? s.other : null;
      setHeard((h) => ({ name, n: h.n + 1 }));
      if (name === a || name === b) setGot((g) => ({ ...g, [name]: (g[name] ?? 0) + 1 }));
    },
    () => neck.current?.strum(false, 1),
  );
  // Permission given: scoring is on from here, whether or not the introduction is finished.
  useEffect(() => {
    if (mic === 'on' && intro) update((d) => void (d.settings.mic = true));
  }, [mic, intro]);

  const both = !!got[a] && !!got[b];
  const mine = heard.name === a || heard.name === b;
  const sub =
    heard.n === 0
      ? `Play ${a}, then ${b}. No beat, no rush.`
      : !heard.name
        ? 'Not sure which chord that was. Strum all the strings of the chord, closer to the mic.'
        : !mine
          ? `That sounded like ${heard.name}, not ${a} or ${b}. Check your fingers against the neck.`
          : both
            ? 'I can hear both chords.'
            : `That sounded like ${heard.name}.${intro ? ` Now ${got[a] ? b : a}.` : ''}`;
  const note =
    mic === 'starting'
      ? 'Starting the mic. Your browser will ask for permission.'
      : mic === 'off'
        ? 'The mic is not available in this view. Open the app in a browser tab to use mic scoring.'
        : both && intro
          ? 'Both chords heard and told apart. From now on every run checks that the right chord lands on beat 1.'
          : intro
            ? `Strum ${a} once. Then ${b}. I name each chord as I hear it. Sound is analysed on this device and never leaves it.`
            : 'Play any chord you know: I will name the one I hear. If it names the wrong chord or nothing, move the mic closer, turn down other sound, and check your tuning.';

  return (
    <Stage label="Mic check">
      <div className="row">
        <button className="back" onClick={() => app.show(null)}>
          &larr; Back
        </button>
        <span className="small muted">
          {intro ? 'Let Shift hear you' : 'Mic check'} · {a} / {b}
        </span>
      </div>
      <div>
        <div className="nxt" style={{ marginTop: 0 }}>
          I heard
        </div>
        <div key={heard.n} className={`now${heard.n ? ' swap' : ''}`}>
          {heard.n === 0 ? '·' : (heard.name ?? '?')}
        </div>
        <div className="nxt">{sub}</div>
      </div>
      <Neck ref={neck} chord={heard.name ?? a} leftHanded={getState().settings.leftHanded} />
      <div>
        <div className="row small muted" style={{ marginBottom: 6 }}>
          <span>Mic level</span>
          <span>
            {heard.n} strum{heard.n === 1 ? '' : 's'} heard
          </span>
        </div>
        <div className="meter">
          <i style={{ width: `${level * 100}%` }} />
        </div>
      </div>
      <div className="note" aria-live="polite">
        {note}
      </div>
      <div className="grow" />
      <button className={`btn wide${both && intro ? ' solid' : ''}`} onClick={() => app.show(null)}>
        {!intro
          ? 'Done'
          : both
            ? 'Start training'
            : mic === 'off'
              ? 'Continue without the mic'
              : 'Skip for now'}
      </button>
    </Stage>
  );
}

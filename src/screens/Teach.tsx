/**
 * Teach Shift your chord. Every guitar, hand and microphone colours a chord a little
 * differently. Three steady strums let the app learn how this player's version sounds, and
 * that is then accepted alongside the textbook fingerings.
 */
import { useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import { useStrums } from '../audio/useStrums';
import { match } from '../engine/dsp';
import { model, setVoices, type ChordName } from '../music/chords';
import { getState, update } from '../state/store';
import { Neck, type NeckHandle } from '../ui/Neck';
import { Stage } from '../ui/parts';

const NEEDED = 3;

/** Cosine similarity of two profiles. */
function similar(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < 12; i++) s += a[i] * b[i];
  return s;
}

export function Teach({ chord }: { chord: ChordName }) {
  const app = useApp();
  const neck = useRef<NeckHandle>(null);
  const takes = useRef<Float32Array[]>([]);
  const [n, setN] = useState(0);
  const [msg, setMsg] = useState(
    `Hold ${chord} and strum all its strings once. Let it ring, then strum again. Three good strums and I know your ${chord}.`,
  );
  const [done, setDone] = useState(false);

  const { mic, level } = useStrums(
    () => ({ a: model(chord), b: null }),
    (s) => {
      if (done || !s.chroma) return;
      const fit = match(s.chroma, model(chord));
      // Nothing like this chord at all: more likely a slip than a personal version of it.
      if (fit < 0.55)
        return setMsg(
          `That did not sound like ${chord}${s.heard && s.heard !== chord ? `; it was closer to ${s.heard}` : ''}. Check the shape against the neck and strum again.`,
        );
      // The three strums have to agree with each other, or there is nothing steady to learn.
      if (takes.current.length && similar(takes.current[0], s.chroma) < 0.85) {
        takes.current = [s.chroma];
        setN(1);
        return setMsg(
          'That one sounded different from the last. Starting the count again: strum the same way each time.',
        );
      }
      takes.current.push(s.chroma);
      setN(takes.current.length);
      if (takes.current.length < NEEDED) return setMsg(`Got it. ${NEEDED - takes.current.length} more.`);
      const avg = new Float32Array(12);
      for (const t of takes.current) for (let i = 0; i < 12; i++) avg[i] += t[i];
      const norm = Math.hypot(...avg) || 1;
      const voice = Array.from(avg, (x) => Math.round((x / norm) * 1000) / 1000);
      update((d) => {
        d.voices[chord] = [...(d.voices[chord] ?? []), voice].slice(-3);
      });
      setVoices(getState().voices);
      setDone(true);
      setMsg(
        `Learned. From now on your ${chord} is recognised the way you play it, on this guitar and this mic.`,
      );
    },
    () => neck.current?.strum(false, 1),
  );

  return (
    <Stage label={`Teach the mic ${chord}`}>
      <div className="row">
        <button className="back" onClick={() => app.show(null)}>
          &larr; Back
        </button>
        <span className="small muted">Teach the mic your {chord}</span>
      </div>
      <div>
        <div className="now sm">{chord}</div>
        <div className="nxt">
          <span className="num">
            {n} / {NEEDED}
          </span>{' '}
          strums learned
        </div>
      </div>
      <Neck ref={neck} chord={chord} leftHanded={getState().settings.leftHanded} />
      <div className="meter">
        <i style={{ width: `${level * 100}%` }} />
      </div>
      <div className="note" aria-live="polite">
        {mic === 'off'
          ? 'The mic is not available in this view. Open the app in a browser tab to use this.'
          : mic === 'starting'
            ? 'Starting the mic.'
            : msg}
      </div>
      <p className="small muted">
        Use this when a chord you are sure of keeps being marked wrong. Tune first: a guitar that is out of
        tune would teach the wrong sound.
      </p>
      <div className="grow" />
      <button className={`btn wide${done ? ' solid' : ''}`} onClick={() => app.show(null)}>
        Done
      </button>
    </Stage>
  );
}

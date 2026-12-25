/** Open the mic and report each strum with the chord it sounded like, until the screen closes. */
import { useEffect, useRef, useState } from 'react';
import { Listener, type Strum, type Wanted } from '../engine/dsp';
import { library } from '../music/chords';
import { audio } from './engine';
import { closeMic, openMic, tap } from './mic';

export type MicState = 'starting' | 'on' | 'off';

export function useStrums(
  wanted: () => Wanted,
  onStrum: (s: Strum) => void,
  onOnset?: () => void,
): { mic: MicState; level: number } {
  const [mic, setMic] = useState<MicState>('starting');
  const [level, setLevel] = useState(0);
  const cb = useRef({ wanted, onStrum, onOnset });
  useEffect(() => {
    cb.current = { wanted, onStrum, onOnset };
  });

  useEffect(() => {
    let stream: MediaStream | null = null;
    let untap: (() => void) | null = null;
    let alive = true;
    let meter = 0;
    const ac = audio.context();
    openMic().then(
      async (st) => {
        if (!alive) return closeMic(st);
        stream = st;
        // A shorter slice of sound than a scored run uses: the answer comes back about twice as fast.
        const L = new Listener(ac.sampleRate, {
          library: library(),
          window: 6144,
          wantedAt: () => cb.current.wanted(),
          onStrum: (s) => cb.current.onStrum(s),
          onOnset: () => cb.current.onOnset?.(),
        });
        untap = await tap(st, (buf, t) => L.process(buf, t));
        if (!alive) return untap();
        setMic('on');
        meter = window.setInterval(() => setLevel(Math.min(1, Math.sqrt(L.level) * 3.2)), 70);
      },
      () => alive && setMic('off'),
    );
    return () => {
      alive = false;
      clearInterval(meter);
      untap?.();
      closeMic(stream);
    };
  }, []);
  return { mic, level };
}

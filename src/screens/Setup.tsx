/** Before a run: see and hear the change, then choose the tempo and how it is played. */
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import { audio } from '../audio/engine';
import { micPossible } from '../audio/mic';
import { LADDER, changeTip, micFair, piece, type ChordName } from '../music/chords';
import { configFor } from '../run/config';
import type { RunConfig } from '../run/timeline';
import { stat } from '../state/stats';
import { update, useStore } from '../state/store';
import { Neck, type NeckHandle } from '../ui/Neck';
import { Field, Ladder, Seg } from '../ui/parts';

export function Setup({ pieceKey }: { pieceKey: string }) {
  const app = useApp();
  const s = useStore();
  const p = piece(pieceKey, s.songs);
  const neck = useRef<NeckHandle>(null);
  const [cfg, setCfg] = useState<RunConfig>(() => configFor(s, pieceKey));
  const [shown, setShown] = useState<ChordName | null>(p?.seq[0] ?? null);
  const [ghost, setGhost] = useState<ChordName | null>(null);
  const timers = useRef<number[]>([]);
  const sources = useRef<AudioBufferSourceNode[]>([]);

  const hush = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    sources.current.forEach((x) => {
      try {
        x.stop();
      } catch {
        /* already ended */
      }
    });
    sources.current = [];
  };
  useEffect(() => hush, []);
  if (!p) return null;

  /** Play through the shapes out loud with the neck following, so the change is heard before it is tried. */
  const hear = () => {
    hush();
    const ac = audio.context();
    audio.setVolume(s.settings.volume);
    const t0 = ac.currentTime + 0.08;
    const gap = 1.1;
    const n = Math.max(4, p.seq.length);
    sources.current = audio.collect(() => {
      for (let i = 0; i < n; i++) audio.strum(p.seq[i % p.seq.length], t0 + i * gap, 0.85);
    });
    for (let i = 0; i < n; i++) {
      const name = p.seq[i % p.seq.length];
      timers.current.push(
        window.setTimeout(
          () => {
            setShown(name);
            setGhost(null);
            neck.current?.strum(false, 1);
          },
          80 + i * gap * 1000,
        ),
      );
      if (i < n - 1)
        timers.current.push(
          window.setTimeout(() => setGhost(p.seq[(i + 1) % p.seq.length]), 80 + (i + 0.55) * gap * 1000),
        );
    }
  };

  const st = stat(s, pieceKey);
  const fair = micFair(p);
  const step = (d: number) => {
    const i = LADDER.indexOf(cfg.bpm);
    const next = LADDER[Math.max(0, Math.min(LADDER.length - 1, (i < 0 ? 2 : i) + d))];
    setCfg({ ...cfg, bpm: next });
  };
  const first = p.kind === 'shape' ? `4 clicks, then ${p.seq[0]}` : `4 clicks, then ${p.seq[0]}`;
  const start = () => {
    hush();
    update((d) => {
      d.settings.sound = cfg.sound;
      if (p.kind !== 'shape') d.settings.beats = cfg.beats;
    });
    app.run(pieceKey, cfg, null);
  };

  return (
    <div className="enter">
      <button className="back" onClick={() => app.open(null)}>
        &larr; Back
      </button>
      <h1 className="lede">{p.title}</h1>
      <p className="muted">
        {p.kind === 'pair'
          ? changeTip(p.seq[0], p.seq[1])
          : p.kind === 'loop'
            ? `${p.seq.join('  ')} · one chord per bar, round and round.`
            : 'Land the shape, lift the whole hand off, land it again. One minute a day builds it.'}
      </p>
      <Neck ref={neck} chord={shown} ghost={ghost} leftHanded={s.settings.leftHanded} onTap={hear} />
      <button className="btn wide sm" onClick={hear}>
        Hear the change
      </button>

      <Field
        label="Tempo"
        hint={
          st.cleared.length
            ? `Cleared up to ${Math.max(...st.cleared)} BPM. ${st.lastText ? `Last time: ${st.lastText}.` : ''}`
            : 'Start slow enough that every change can land. The app moves you up when you are ready.'
        }
      >
        <div className="step">
          <button className="btn" onClick={() => step(-1)} aria-label="Slower">
            &minus;
          </button>
          <span>
            <span className="v num">{cfg.bpm}</span> <span className="muted">BPM</span>
          </span>
          <button className="btn" onClick={() => step(1)} aria-label="Faster">
            +
          </button>
        </div>
        <Ladder cleared={st.cleared} next={cfg.bpm} />
      </Field>
      <Field label="Length">
        <Seg
          value={cfg.len}
          options={[
            [60, '1 min'],
            [120, '2 min'],
            [180, '3 min'],
            [300, '5 min'],
          ]}
          onChange={(len) => setCfg({ ...cfg, len })}
          label="Length"
        />
      </Field>
      {p.kind === 'shape' ? null : (
        <Field label="Change chord every">
          <Seg<2 | 4>
            value={cfg.beats}
            options={[
              [4, '4 beats'],
              [2, '2 beats'],
            ]}
            onChange={(beats) => setCfg({ ...cfg, beats })}
            label="Beats per chord"
          />
        </Field>
      )}
      <Field
        label="Play with"
        hint={
          cfg.mic && cfg.sound === 'band' && !s.settings.phones
            ? 'Through a speaker, only the hats play while the mic scores, so it can hear your guitar. With headphones the whole band plays.'
            : undefined
        }
      >
        <Seg
          value={cfg.sound}
          options={[
            ['band', 'A band'],
            ['click', 'A click'],
          ]}
          onChange={(sound) => setCfg({ ...cfg, sound })}
          label="Backing"
        />
      </Field>
      <Field
        label="Scoring"
        hint={
          !micPossible()
            ? 'This view has no microphone. Open Shift in a browser tab to be scored.'
            : !s.settings.mic
              ? 'Turn the mic on from Today and every change is checked.'
              : !fair
                ? 'These two chords are one note apart, too close for a mic to judge fairly. You rate this one yourself.'
                : cfg.mic
                  ? 'The mic checks each change: right chord, on beat 1.'
                  : 'You rate the run yourself afterwards.'
        }
      >
        <Seg<'mic' | 'self'>
          value={cfg.mic ? 'mic' : 'self'}
          options={[
            ['mic', 'The mic'],
            ['self', 'Myself'],
          ]}
          onChange={(v) => setCfg({ ...cfg, mic: v === 'mic' && s.settings.mic && fair && micPossible() })}
          label="Scoring"
        />
      </Field>
      {cfg.mic ? (
        <Field label="Listening through">
          <Seg<'no' | 'yes'>
            value={s.settings.phones ? 'yes' : 'no'}
            options={[
              ['no', 'Speaker'],
              ['yes', 'Headphones'],
            ]}
            onChange={(v) => update((d) => void (d.settings.phones = v === 'yes'))}
            label="Listening through"
          />
          {s.settings.phones && s.settings.phonesLatency == null ? (
            <button className="btn wide sm" onClick={() => app.show({ t: 'calibrate' })}>
              Do the 20 second timing check first
            </button>
          ) : null}
        </Field>
      ) : null}
      {p.kind === 'pair' ? (
        <button
          className="btn wide sm"
          style={{ marginTop: 18 }}
          onClick={() => app.show({ t: 'free', key: p.key })}
        >
          One-minute changes, no beat{stat(s, p.key).cpm ? ` · best ${stat(s, p.key).cpm}` : ''}
        </button>
      ) : null}
      <button className="btn solid wide" style={{ marginTop: 22 }} onClick={start}>
        Start · {first}
      </button>
    </div>
  );
}

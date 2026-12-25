/** The chord library, and one chord up close. */
import { useRef } from 'react';
import { useApp } from '../app/ctx';
import { audio } from '../audio/engine';
import { micPossible } from '../audio/mic';
import { CHORDS, ORDER, fingering, setVoices, type ChordName } from '../music/chords';
import { configFor } from '../run/config';
import { knows, nextChord } from '../state/stats';
import { getState, update, useStore } from '../state/store';
import { Neck, type NeckHandle } from '../ui/Neck';
import { Diagram } from '../ui/parts';

export function Chords() {
  const app = useApp();
  const s = useStore();
  const nc = nextChord(s);
  return (
    <div className="enter">
      <div className="top">
        <span className="brand">Chords</span>
        <span className="pill num">{s.known.length} known</span>
      </div>
      <p className="muted" style={{ marginTop: 8 }}>
        Tap a chord to see it on the neck, hear it, and check that every string rings.
      </p>
      {nc ? (
        <button
          className="card"
          style={{ marginTop: 16 }}
          onClick={() => app.open({ t: 'chord', chord: nc.chord })}
        >
          <span>
            <span className="small muted">Learn next</span>
            <br />
            <span className="title">{nc.chord}</span>
            <br />
            <span className="small muted">
              {nc.unlocks
                ? `It unlocks ${nc.unlocks.name}.`
                : 'One of the first shapes everything else is built on.'}
            </span>
          </span>
          <span className="pill on">Open</span>
        </button>
      ) : null}
      <div className="grid" style={{ marginTop: 16 }}>
        {ORDER.map((c) => (
          <button
            key={c}
            className="ch"
            aria-pressed={knows(s, c)}
            onClick={() => app.open({ t: 'chord', chord: c })}
          >
            <Diagram chord={c} />
            <b>{c}</b>
            <small>{knows(s, c) ? 'I know it' : s.learning === c ? 'Learning' : CHORDS[c].label}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export function ChordPage({ chord }: { chord: ChordName }) {
  const app = useApp();
  const s = useStore();
  const neck = useRef<NeckHandle>(null);
  const known = knows(s, chord);
  const taught = s.voices[chord]?.length ?? 0;
  const hear = () => {
    audio.context();
    audio.setVolume(s.settings.volume);
    audio.strum(chord, audio.now + 0.05, 0.9);
    neck.current?.strum(false, 1);
  };
  const setKnown = (yes: boolean) =>
    update((d) => {
      d.known = yes
        ? ORDER.filter((c) => d.known.includes(c) || c === chord)
        : d.known.filter((c) => c !== chord);
      if (yes && d.learning === chord) d.learning = null;
    });
  return (
    <div className="enter">
      <button className="back" onClick={() => app.open(null)}>
        &larr; Chords
      </button>
      <div className="row" style={{ marginTop: 6 }}>
        <h1 className="lede" style={{ margin: 0, fontSize: 44 }}>
          {chord}
        </h1>
        <span className="muted">{CHORDS[chord].label}</span>
      </div>
      <Neck ref={neck} chord={chord} leftHanded={s.settings.leftHanded} onTap={hear} />
      <button className="btn wide sm" onClick={hear}>
        Hear this chord
      </button>
      <div className="sec">
        <h2>Fingering</h2>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}>
            {fingering(chord).map((line) => (
              <div key={line} className="kv" style={{ minHeight: 40 }}>
                <span>{line}</span>
              </div>
            ))}
          </div>
          <div
            style={{
              width: 96,
              flex: 'none',
              border: '1px solid var(--line)',
              borderRadius: 12,
              padding: 6,
              background: 'var(--card)',
            }}
          >
            <Diagram chord={chord} />
          </div>
        </div>
      </div>
      <div className="sec">
        <h2>Checks</h2>
        <div className="note">
          Press just behind the fret, with the fingertips, fingers arched so they do not touch the string
          below. Then pick one string at a time: every string that should ring must ring.
        </div>
        <div className="stack" style={{ marginTop: 10 }}>
          <button
            className="btn wide"
            disabled={!micPossible()}
            onClick={() => app.show({ t: 'strings', chord })}
          >
            Check every string with the mic{s.clean[chord] ? ' · clean last time' : ''}
          </button>
          <button
            className="btn wide sm"
            disabled={!micPossible()}
            onClick={() => app.show({ t: 'teach', chord })}
          >
            {taught ? `The mic knows your ${chord} · teach it again` : `Teach the mic your ${chord}`}
          </button>
          {taught ? (
            <button
              className="btn wide sm"
              onClick={() => {
                update((d) => void delete d.voices[chord]);
                setVoices(getState().voices);
                app.toast(`Forgot what it learned about your ${chord}.`);
              }}
            >
              Forget what it learned
            </button>
          ) : null}
        </div>
      </div>
      <div className="stack" style={{ marginTop: 22 }}>
        <button
          className="btn solid wide"
          onClick={() => app.run(`shape:${chord}`, { ...configFor(s, `shape:${chord}`), len: 60 }, null)}
        >
          Shape reps · 1 min
        </button>
        {known ? (
          <button className="btn wide" onClick={() => setKnown(false)}>
            Take {chord} out of my training
          </button>
        ) : (
          <>
            <button className="btn wide" onClick={() => setKnown(true)}>
              I can fret {chord}: add it to my chords
            </button>
            {s.learning !== chord ? (
              <button
                className="btn wide"
                onClick={() => {
                  update((d) => void (d.learning = chord));
                  app.toast(`${chord} shape reps join your daily session.`);
                }}
              >
                Learn {chord} next
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

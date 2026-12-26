/** First run: what Shift is for, then which chords the player already has. */
import { useState } from 'react';
import { useApp } from '../app/ctx';
import { micPossible } from '../audio/mic';
import { CHORDS, FIRST_CHORDS, ORDER, tooAlike, type ChordName } from '../music/chords';
import { hearPair } from '../state/stats';
import { getState, update } from '../state/store';
import { Diagram, Field, Seg } from '../ui/parts';

export function Welcome() {
  const app = useApp();
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<ChordName[]>([]);
  const [feel, setFeel] = useState<50 | 60 | 80>(60);
  const toggle = (c: ChordName) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));

  const begin = (known: ChordName[]) => {
    update((d) => {
      d.known = ORDER.filter((c) => known.includes(c));
      d.learning = known.length < 2 ? (FIRST_CHORDS.find((c) => !known.includes(c)) ?? null) : null;
      d.onboarded = true;
      d.settings.startBpm = known.length >= 2 ? feel : 60;
    });
    app.go('today');
    const pair = hearPair(getState(), tooAlike);
    if (pair && micPossible()) app.show({ t: 'hear', a: pair[0], b: pair[1], intro: true });
  };

  if (step === 0)
    return (
      <div className="enter welcome">
        <div className="top">
          <span className="brand">Shift</span>
        </div>
        <h1>
          Changing chords <em>on the beat</em> is the whole game.
        </h1>
        <p className="muted" style={{ marginTop: 14, fontSize: 17 }}>
          Most people who pick up a guitar can hold a chord within a week. What stops them is getting to the
          next one in time. Shift trains exactly that.
        </p>
        <div className="points">
          <div>
            <b>1</b>
            <span>
              <strong>Two chords, back and forth, without stopping.</strong>{' '}
              <span className="muted">
                The app plays the change first, then it is your turn with a band behind you.
              </span>
            </span>
          </div>
          <div>
            <b>2</b>
            <span>
              <strong>The mic checks every change.</strong>{' '}
              <span className="muted">
                Right chord, on beat 1. A wrong chord is named. Nothing you play leaves this device.
              </span>
            </span>
          </div>
          <div>
            <b>3</b>
            <span>
              <strong>The tempo climbs when you are ready.</strong>{' '}
              <span className="muted">
                Eight of ten changes on the beat, two runs in a row, moves you up a step. Pairs become loops,
                loops become songs.
              </span>
            </span>
          </div>
        </div>
        <button className="btn solid wide" onClick={() => setStep(1)}>
          Start
        </button>
        <p className="small muted" style={{ marginTop: 14, textAlign: 'center' }}>
          Free and open source. No account, no ads.
        </p>
      </div>
    );

  return (
    <div className="enter">
      <button className="back" onClick={() => setStep(0)}>
        &larr; Back
      </button>
      <h1 className="lede">Which chords can you already fret?</h1>
      <p className="muted">
        Tick the ones you can hold, even slowly. Shift builds your pairs from these. You can change this any
        time.
      </p>
      <div className="grid" style={{ marginTop: 16 }}>
        {ORDER.slice(0, 12).map((c) => (
          <button key={c} className="ch" aria-pressed={picked.includes(c)} onClick={() => toggle(c)}>
            <Diagram chord={c} />
            <b>{c}</b>
            <small>{picked.includes(c) ? 'I know it' : CHORDS[c].label}</small>
          </button>
        ))}
      </div>
      {picked.length >= 2 ? (
        <Field
          label="Changing between them feels"
          hint={
            feel === 50
              ? 'Pairs start at 50 BPM. There is a 40 below it if you need it.'
              : feel === 80
                ? 'Pairs start at 80 BPM, so you are not held back. A rough run brings it down.'
                : 'Pairs start at 60 BPM, one change every four slow beats.'
          }
        >
          <Seg<'50' | '60' | '80'>
            value={String(feel) as '50' | '60' | '80'}
            options={[
              ['50', 'New to me'],
              ['60', 'Slow'],
              ['80', 'Comfortable'],
            ]}
            onChange={(v) => setFeel(Number(v) as 50 | 60 | 80)}
            label="Changing between them feels"
          />
        </Field>
      ) : null}
      <div className="stack" style={{ marginTop: 18 }}>
        <button className="btn solid wide" disabled={picked.length < 2} onClick={() => begin(picked)}>
          {picked.length < 2 ? 'Tick at least two' : `Start with ${picked.length} chords`}
        </button>
        <button className="btn wide" onClick={() => begin([])}>
          I do not know any chords yet
        </button>
      </div>
    </div>
  );
}

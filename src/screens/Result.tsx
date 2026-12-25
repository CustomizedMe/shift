/** After a run: one correction, two numbers, where the tempo goes next, and the take to hear back. */
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../app/ctx';
import { piece } from '../music/chords';
import { configFor } from '../run/config';
import { rate, type Outcome } from '../run/runner';
import { knows, mmss } from '../state/stats';
import { getState, update, useStore, type Feel } from '../state/store';
import { allTapes, saveTape } from '../state/tapes';
import { CountUp, Field, KV, Seg, Stage } from '../ui/parts';

const WHY = {
  quiet:
    "The mic was on but I could barely hear the guitar, so I did not score this run. Bring the phone or laptop within arm's reach of the sound hole.",
  unsure:
    'I heard you strumming but could not tell these chords apart often enough to score fairly. Check your tuning and strum all the strings of each chord.',
  short: 'That was too short to score fairly. A minute or more gives a real number.',
  '': '',
};

export function Result({ outcome: first }: { outcome: Outcome }) {
  const app = useApp();
  const s = useStore();
  const [o, setO] = useState(first);
  const [kept, setKept] = useState(false);
  const url = useMemo(() => (o.blob ? URL.createObjectURL(o.blob) : null), [o.blob]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const keep = async (auto: boolean) => {
    if (!o.blob || kept) return;
    const t = o.tally;
    const ok = await saveTape({
      id: o.session.id,
      ts: o.session.ts,
      title: o.tl.title,
      bpm: o.tl.bpm,
      text: t ? `${t.on} of ${t.scored} on the beat` : mmss(o.session.secs),
      blob: o.blob,
    });
    if (ok) setKept(true);
    if (!auto)
      app.toast(
        ok ? 'Kept. Find it under Progress, in your tapes.' : 'This browser would not store the recording.',
      );
  };
  // The very first take is kept without asking: it is the "before".
  useEffect(() => {
    if (o.blob)
      void allTapes().then((all) => {
        if (!all.length) void keep(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const q = app.queue;
  const nextItem = q && q.i + 1 < q.items.length ? q.items[q.i + 1] : null;
  const t = o.tally;
  const sess = o.session;
  const shape = o.tl.kind === 'shape';
  const chord = o.tl.seq[0];

  const feel = (f: Feel) => {
    const rated = rate(o, f);
    setO(rated);
    // The session summary should show the rating too.
    if (q) app.setQueue({ ...q, done: q.done.map((x) => (x.session.id === rated.session.id ? rated : x)) });
  };
  const finish = () => app.show(q ? { t: 'session-end' } : null);
  const again = () =>
    app.run(
      o.tl.key,
      {
        ...configFor(getState(), o.tl.key),
        len: Math.max(60, Math.round(o.tl.bars * o.tl.barDur)),
        demo: false,
      },
      q,
    );
  const next = () => {
    if (!q || !nextItem) return;
    const nq = { ...q, i: q.i + 1 };
    app.run(nextItem.key, configFor(getState(), nextItem.key, nextItem.mins), nq);
  };

  const take = url ? (
    <Field
      label="Listen back"
      hint={
        kept
          ? 'Kept in your tapes, on this device. One day this is the "before".'
          : 'This is what the mic heard. It is gone when you leave this screen unless you keep it.'
      }
    >
      <audio controls src={url} />
      {kept ? null : (
        <button className="btn sm wide" onClick={() => void keep(false)}>
          Keep this take
        </button>
      )}
    </Field>
  ) : null;

  return (
    <Stage label="Result">
      <div className="row">
        <span className="pill num">{sess.bpm} BPM</span>
        <span className="muted small">
          {o.tl.title} · {mmss(sess.secs)}
        </span>
      </div>
      {t ? (
        <>
          {o.coach ? <div className="coach">{o.coach}</div> : null}
          {shape ? (
            <div>
              <div className="big num">
                <CountUp to={t.on} />
                <small> / {t.scored}</small>
              </div>
              <div style={{ fontSize: 18, fontWeight: 500, marginTop: 6 }}>
                times you were back on the strings by beat 1
              </div>
            </div>
          ) : (
            <div className="duo">
              <div>
                <div className="v">
                  <CountUp to={t.kept} />
                  <span> / {t.scored}</span>
                </div>
                <div className="l">bars with a strum on beat 1</div>
              </div>
              <div>
                <div className="v">
                  <CountUp to={t.on} />
                  <span> / {t.scored}</span>
                </div>
                <div className="l">changes that landed on beat 1</div>
              </div>
            </div>
          )}
          <div className="note">{o.verdict}</div>
          {take}
          <details className="more">
            <summary>Bar by bar</summary>
            <div className="strip" style={{ marginTop: 12 }}>
              {t.strip.map((st, i) => (
                <i
                  key={i}
                  className={`chip-${st}`}
                  style={{ animationDelay: `${Math.min(900, i * 22)}ms` }}
                />
              ))}
            </div>
            <div className="small muted" style={{ margin: '6px 0 10px' }}>
              One block per bar, in order. Solid: on the beat. Outline: late or early. Dashed: no change
              heard, or the wrong chord. Dotted: could not tell.
            </div>
            {shape
              ? null
              : Object.keys(t.into).map((c) => (
                  <KV key={c} k={`Into ${c}`} v={`${t.into[c][0]} of ${t.into[c][1]} on the beat`} />
                ))}
            <KV
              k="Typical timing"
              v={
                Math.abs(t.off) < 25
                  ? 'right on the beat'
                  : `${(Math.abs(t.off) / 1000).toFixed(2)} s ${t.off > 0 ? 'behind' : 'ahead'}`
              }
            />
            {t.wrongN ? <KV k="Bars with a different chord" v={t.wrongN} /> : null}
            {t.unsure ? <KV k="Bars I could not tell" v={t.unsure} /> : null}
          </details>
        </>
      ) : (
        <>
          <div>
            <div className="big num">{mmss(sess.secs)}</div>
            <div style={{ fontSize: 18, fontWeight: 500, marginTop: 6 }}>
              {shape
                ? 'of shape reps'
                : o.band
                  ? 'played with the band, start to finish'
                  : 'of switching without stopping'}
            </div>
          </div>
          {o.micTried && o.why ? <div className="note">{WHY[o.why]}</div> : null}
          {o.verdict ? <div className="note">{o.verdict}</div> : null}
          {take}
        </>
      )}
      <Field
        label={t ? 'How did it feel to you?' : 'Stop and ask: how did I do?'}
        hint={
          t
            ? undefined
            : 'Rough: I kept losing the beat. Okay: most landed. Solid: nearly every one was on beat 1.'
        }
      >
        <Seg<Feel | ''>
          value={sess.feel ?? ''}
          options={[
            ['rough', 'Rough'],
            ['ok', 'Okay'],
            ['solid', 'Solid'],
          ]}
          onChange={(f) => f && feel(f)}
          label="How it felt"
        />
      </Field>
      {shape && !knows(s, chord) ? (
        <button
          className="btn wide sm"
          onClick={() => {
            update((d) => {
              if (!d.known.includes(chord)) d.known.push(chord);
              if (d.learning === chord) d.learning = null;
            });
            app.toast(`${chord} added. It now shows up in your pairs.`);
          }}
        >
          I can fret {chord} now: add it to my chords
        </button>
      ) : null}
      <div className="grow" />
      {nextItem ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" onClick={finish}>
            End session
          </button>
          <button className="btn solid" style={{ flex: 1 }} onClick={next}>
            Next: {piece(nextItem.key, s.songs)?.title ?? 'next part'}
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" onClick={again}>
            Again
          </button>
          <button className="btn solid" style={{ flex: 1 }} onClick={finish}>
            {q ? 'Finish session' : 'Done'}
          </button>
        </div>
      )}
    </Stage>
  );
}

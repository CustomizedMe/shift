/** Loops real songs are built from, and the player's own songs. */
import { useState } from 'react';
import { useApp } from '../app/ctx';
import { LADDER, parseSong } from '../music/chords';
import { best, knows, stages, stat } from '../state/stats';
import { newId, update, useStore } from '../state/store';
import { Ladder } from '../ui/parts';

export function Songs() {
  const app = useApp();
  const s = useStore();
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [tempo, setTempo] = useState(0);
  const [confirm, setConfirm] = useState<string | null>(null);
  const parsed = parseSong(text);

  const add = () => {
    if (parsed.unknown.length) return app.toast(`Shift does not have ${parsed.unknown.join(', ')} yet.`);
    if (parsed.seq.length < 2) return app.toast('Type at least two chords, like G D Em C.');
    if (parsed.seq.length > 16) return app.toast('Keep it to 16 bars or fewer: one verse or one chorus.');
    update(
      (d) =>
        void d.songs.push({
          id: newId(),
          name: name.trim().slice(0, 40) || parsed.seq.join(' '),
          seq: parsed.seq,
          ...(tempo ? { bpm: tempo } : {}),
        }),
    );
    setName('');
    setText('');
    setTempo(0);
    app.toast('Added. It will take turns with the built-in loops in your session.');
  };

  return (
    <div className="enter">
      <div className="top">
        <span className="brand">Songs</span>
      </div>
      <p className="muted" style={{ marginTop: 8 }}>
        Pairs exist to serve these. A loop opens once you know its chords, and you can play it through from
        day one. It is ready for speed once each change inside it has cleared 60 BPM.
      </p>

      <div className="sec">
        <h2>Your songs</h2>
        <div className="stack">
          {s.songs.map((sg) => {
            const key = `song:${sg.id}`;
            const missing = sg.seq.filter((c, i) => sg.seq.indexOf(c) === i && !knows(s, c));
            return (
              <div key={sg.id} className="card" style={{ display: 'block' }}>
                <div className="row">
                  <span>
                    <b>{sg.name}</b>
                    <br />
                    <span className="small muted num">{sg.seq.join(' ')}</span>
                  </span>
                  <span className="small muted num">
                    {best(s, key)
                      ? sg.bpm
                        ? `${best(s, key)} of ${sg.bpm} BPM`
                        : `${best(s, key)} BPM`
                      : missing.length
                        ? `Needs ${missing.join(', ')}`
                        : 'New'}
                  </span>
                </div>
                {sg.bpm ? (
                  <div className="to-song" role="img" aria-label={`${best(s, key)} of ${sg.bpm} BPM`}>
                    <i style={{ width: `${Math.min(100, (best(s, key) / sg.bpm) * 100)}%` }} />
                    <span className="small muted">
                      {best(s, key) >= sg.bpm
                        ? 'You are at song speed.'
                        : `The song runs at ${sg.bpm}. You have cleared ${best(s, key) || 'nothing yet'}.`}
                    </span>
                  </div>
                ) : null}
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button
                    className="btn sm solid"
                    style={{ flex: 1 }}
                    onClick={() => app.open({ t: 'setup', key })}
                  >
                    Play
                  </button>
                  <button
                    className="btn sm"
                    onClick={() => {
                      if (confirm !== sg.id) return setConfirm(sg.id);
                      update((d) => void (d.songs = d.songs.filter((x) => x.id !== sg.id)));
                      setConfirm(null);
                    }}
                  >
                    {confirm === sg.id ? 'Tap again to remove' : 'Remove'}
                  </button>
                </div>
              </div>
            );
          })}
          <div className="card" style={{ display: 'block' }}>
            <b>Add a song you want to play</b>
            <p className="small muted" style={{ margin: '4px 0 12px' }}>
              Type the chords of one verse or chorus, one per bar. Repeat a chord to hold it for two bars.
            </p>
            <div className="stack">
              <input
                className="txt"
                placeholder="Name (optional)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="Song name"
              />
              <input
                className="txt"
                placeholder="G D Em C"
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-label="Chords, one per bar"
                autoCapitalize="characters"
              />
              {text ? (
                <span className="small muted num">
                  {parsed.seq.join('  ') || '...'}
                  {parsed.unknown.length ? ` · not known: ${parsed.unknown.join(', ')}` : ''}
                </span>
              ) : null}
              <label className="small muted" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                Song speed
                <select
                  className="txt"
                  style={{ flex: 1 }}
                  value={tempo}
                  onChange={(e) => setTempo(Number(e.target.value))}
                >
                  <option value={0}>Not sure</option>
                  {LADDER.filter((b) => b >= 60).map((b) => (
                    <option key={b} value={b}>
                      about {b} BPM
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn wide sm" onClick={add}>
                Add song
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="sec">
        <h2>The path</h2>
        <div className="stack">
          {stages(s).map((st) => {
            const key = `loop:${st.loop.id}`;
            const locked = st.status === 'locked';
            return (
              <button
                key={st.loop.id}
                className={`card${locked ? ' done' : ''}`}
                style={{ display: 'block' }}
                onClick={() =>
                  locked ? app.open({ t: 'chord', chord: st.missing[0] }) : app.open({ t: 'setup', key })
                }
              >
                <span className="row">
                  <span>
                    <b style={{ fontSize: 18 }}>{st.loop.name}</b>
                    <br />
                    <span className="small muted num">{st.loop.seq.join('  ')}</span>
                  </span>
                  <span className={`pill${st.status === 'done' ? ' on' : ''}`}>
                    {locked
                      ? `Learn ${st.missing[0]}`
                      : st.status === 'done'
                        ? 'Song speed'
                        : st.status === 'ready'
                          ? 'Ready'
                          : `${st.ready} of ${st.pairs.length}`}
                  </span>
                </span>
                <span className="small muted" style={{ display: 'block', marginTop: 6 }}>
                  {st.loop.why}
                </span>
                {locked ? null : <Ladder cleared={stat(s, key).cleared} next={stat(s, key).bpm} />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

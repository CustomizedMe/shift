/** Every pair the player's chords can make, with where each stands. */
import { useApp } from '../app/ctx';
import { allPairs, stat } from '../state/stats';
import { useStore } from '../state/store';
import { Ladder } from '../ui/parts';

export function Pairs() {
  const app = useApp();
  const s = useStore();
  const pairs = allPairs(s);
  return (
    <div className="enter">
      <button className="back" onClick={() => app.open(null)}>
        &larr; Back
      </button>
      <h1 className="lede">Pick a pair</h1>
      <p className="muted">{pairs.length} pairs from the chords you know. The most useful ones come first.</p>
      <div className="stack" style={{ marginTop: 16 }}>
        {pairs.map((k) => {
          const st = stat(s, k);
          return (
            <button
              key={k}
              className="card"
              style={{ display: 'block' }}
              onClick={() => app.open({ t: 'setup', key: k })}
            >
              <span className="row">
                <span className="title">{k.replace('|', ' / ')}</span>
                <span className="small muted num">{st.runs ? `${st.bpm} BPM next` : 'New'}</span>
              </span>
              <Ladder cleared={st.cleared} next={st.bpm} />
              {st.lastText ? (
                <span className="small muted" style={{ display: 'block', marginTop: 6 }}>
                  Last time: {st.lastText}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

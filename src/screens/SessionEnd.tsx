/** The whole session at a glance, shown once when a guided session ends. */
import { useApp } from '../app/ctx';
import { mmss, streak } from '../state/stats';
import { useStore } from '../state/store';
import { CountUp, Stage } from '../ui/parts';

export function SessionEnd() {
  const app = useApp();
  const s = useStore();
  const q = app.queue;
  if (!q) return null;
  const secs = q.done.reduce((n, o) => n + o.session.secs, 0);
  const on = q.done.reduce((n, o) => n + (o.tally?.on ?? 0), 0);
  const scored = q.done.reduce((n, o) => n + (o.tally?.scored ?? 0), 0);
  // Counted by piece, so playing one part twice does not hide a part that is still waiting.
  const left = q.items.filter((b) => !q.done.some((o) => o.tl.key === b.key)).length;
  const marks = [...new Set(q.done.flatMap((o) => o.marks))];
  const cleared = q.done.filter((o) => o.cleared);
  const close = () => {
    app.setQueue(null);
    app.show(null);
  };
  return (
    <Stage label="Session summary">
      <div className="row">
        <span className="pill on num">{streak(s)} day streak</span>
        <span className="small muted">
          {left > 0 ? `${left} part${left > 1 ? 's' : ''} left for today` : 'Session complete'}
        </span>
      </div>
      <div>
        <div className="big num">
          <CountUp to={Math.round(secs / 60)} />
          <small> min</small>
        </div>
        <div style={{ fontSize: 18, fontWeight: 500, marginTop: 6 }}>
          {scored ? `${on} of ${scored} changes landed on the beat` : 'of playing without stopping'}
        </div>
      </div>
      {marks.length || cleared.length ? (
        <div className="marks">
          {cleared.map((o) => (
            <span key={o.session.id} className="pill on">
              {o.tl.title}: {o.session.bpm} BPM cleared
            </span>
          ))}
          {marks.map((m) => (
            <span key={m} className="pill on">
              {m}
            </span>
          ))}
        </div>
      ) : null}
      <div>
        {q.done.map((o, i) => (
          <div key={o.session.id} className="sum-row" style={{ animationDelay: `${0.15 + i * 0.1}s` }}>
            <span>
              <b>{o.tl.title}</b>
              <span className="small muted">
                {o.verdict ??
                  (o.session.feel
                    ? `You called it ${o.session.feel}.`
                    : `${mmss(o.session.secs)} at ${o.session.bpm} BPM.`)}
              </span>
            </span>
            <span className="num">{o.tally ? `${o.tally.on}/${o.tally.scored}` : mmss(o.session.secs)}</span>
          </div>
        ))}
      </div>
      <div className="note">
        {left > 0
          ? 'The rest of today’s session is still waiting on the Today screen.'
          : 'That is today done. The plan for tomorrow is built from how these went.'}
      </div>
      <div className="grow" />
      <button className="btn solid wide" onClick={close}>
        Done
      </button>
    </Stage>
  );
}

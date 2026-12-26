import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext, type App as AppApi, type Page, type Queue, type StageView, type Tab } from './app/ctx';
import type { Outcome } from './run/runner';
import { Calibrate } from './screens/Calibrate';
import { ChordPage, Chords } from './screens/Chords';
import { Free } from './screens/Free';
import { Hear } from './screens/Hear';
import { Pairs } from './screens/Pairs';
import { Progress } from './screens/Progress';
import { Result } from './screens/Result';
import { Run } from './screens/Run';
import { SessionEnd } from './screens/SessionEnd';
import { Setup } from './screens/Setup';
import { Songs } from './screens/Songs';
import { Strings } from './screens/Strings';
import { Teach } from './screens/Teach';
import { Today } from './screens/Today';
import { Tuner } from './screens/Tuner';
import { Welcome } from './screens/Welcome';
import { useStore } from './state/store';

const TABS: [Tab, string][] = [
  ['today', 'Today'],
  ['songs', 'Songs'],
  ['chords', 'Chords'],
  ['progress', 'Progress'],
];
const tabFromHash = (): Tab => {
  const h = location.hash.slice(1);
  return TABS.some(([t]) => t === h) ? (h as Tab) : 'today';
};

export function App() {
  const s = useStore();
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [page, setPage] = useState<Page>(null);
  const [stage, setStage] = useState<StageView>(null);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef(0);
  const runs = useRef(0);

  const go = useCallback((t: Tab) => {
    setTab(t);
    setPage(null);
    if (location.hash.slice(1) !== t) history.replaceState(null, '', `#${t}`);
    window.scrollTo(0, 0);
  }, []);
  const open = useCallback((p: Page) => {
    setPage(p);
    window.scrollTo(0, 0);
  }, []);
  const say = useCallback((text: string, ms = 3200) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  }, []);
  const run = useCallback<AppApi['run']>((key, cfg, q = null) => {
    setQueue(q);
    setStage({ t: 'run', key, cfg, n: ++runs.current });
  }, []);

  useEffect(() => {
    const onHash = () => {
      setTab(tabFromHash());
      setPage(null);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Escape backs out of anything except a run in progress, which has its own Stop button.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (stage && stage.t !== 'run' && stage.t !== 'result') setStage(null);
      else if (!stage && page) setPage(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage, page]);

  const finished = (o: Outcome | null) => {
    if (!o) {
      say(
        queue
          ? 'Under 20 seconds, so that one was not saved. The rest of your session is still on Today.'
          : 'Under 20 seconds, so nothing was saved.',
        4200,
      );
      if (queue?.done.length) setStage({ t: 'session-end' });
      else {
        setQueue(null);
        setStage(null);
      }
      return;
    }
    if (queue) setQueue({ ...queue, done: [...queue.done, o] });
    setStage({ t: 'result', outcome: o });
  };

  const api = useMemo<AppApi>(
    () => ({ tab, page, stage, queue, go, open, show: setStage, run, setQueue, toast: say }),
    [tab, page, stage, queue, go, open, run, say],
  );

  let body: React.ReactNode;
  if (!s.onboarded) body = <Welcome />;
  else if (page?.t === 'setup') body = <Setup key={page.key} pieceKey={page.key} />;
  else if (page?.t === 'chord') body = <ChordPage key={page.chord} chord={page.chord} />;
  else if (page?.t === 'pairs') body = <Pairs />;
  else if (tab === 'songs') body = <Songs />;
  else if (tab === 'chords') body = <Chords />;
  else if (tab === 'progress') body = <Progress />;
  else body = <Today />;

  let over: React.ReactNode = null;
  if (stage?.t === 'run') over = <Run key={stage.n} pieceKey={stage.key} cfg={stage.cfg} onDone={finished} />;
  else if (stage?.t === 'result') over = <Result key={stage.outcome.session.id} outcome={stage.outcome} />;
  else if (stage?.t === 'session-end') over = <SessionEnd />;
  else if (stage?.t === 'tuner') over = <Tuner />;
  else if (stage?.t === 'calibrate') over = <Calibrate />;
  else if (stage?.t === 'free') over = <Free pairKey={stage.key} />;
  else if (stage?.t === 'hear') over = <Hear a={stage.a} b={stage.b} intro={stage.intro} />;
  else if (stage?.t === 'teach') over = <Teach chord={stage.chord} />;
  else if (stage?.t === 'strings') over = <Strings chord={stage.chord} />;

  const at = TABS.findIndex(([t]) => t === tab);
  return (
    <AppContext.Provider value={api}>
      <div inert={!!over}>
        <main className="app">{body}</main>
        {s.onboarded ? (
          <nav className="tabs" aria-label="Sections">
            <div>
              <span className="glider" style={{ transform: `translateX(${at * 100}%)` }} />
              {TABS.map(([t, label]) => (
                <button key={t} aria-current={t === tab && !page ? 'page' : undefined} onClick={() => go(t)}>
                  {label}
                </button>
              ))}
            </div>
          </nav>
        ) : null}
      </div>
      {over}
      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </AppContext.Provider>
  );
}

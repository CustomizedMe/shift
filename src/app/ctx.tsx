/** Where the player is in the app, and the handful of moves every screen can make. */
import { createContext, useContext } from 'react';
import type { ChordName } from '../music/chords';
import type { Outcome } from '../run/runner';
import type { RunConfig } from '../run/timeline';
import type { Block } from '../state/store';

export type Tab = 'today' | 'songs' | 'chords' | 'progress';

/** A page inside the tabbed app. */
export type Page = { t: 'setup'; key: string } | { t: 'chord'; chord: ChordName } | { t: 'pairs' } | null;

/** A full-screen surface over the app. */
export type StageView =
  | { t: 'run'; key: string; cfg: RunConfig; n: number }
  | { t: 'result'; outcome: Outcome }
  | { t: 'session-end' }
  | { t: 'tuner' }
  | { t: 'calibrate' }
  | { t: 'free'; key: string }
  | { t: 'hear'; a: ChordName; b: ChordName; intro: boolean }
  | { t: 'teach'; chord: ChordName }
  | { t: 'strings'; chord: ChordName }
  | null;

/** A guided session in progress: today's blocks, played one after another. */
export interface Queue {
  items: Block[];
  i: number;
  done: Outcome[];
}

export interface App {
  tab: Tab;
  page: Page;
  stage: StageView;
  queue: Queue | null;
  go(tab: Tab): void;
  open(page: Page): void;
  show(stage: StageView): void;
  /** Start one piece. With `queue`, it is part of a guided session. */
  run(key: string, cfg: RunConfig, queue?: Queue | null): void;
  setQueue(q: Queue | null): void;
  toast(text: string, ms?: number): void;
}

export const AppContext = createContext<App | null>(null);
export function useApp(): App {
  const a = useContext(AppContext);
  if (!a) throw new Error('useApp outside the app');
  return a;
}

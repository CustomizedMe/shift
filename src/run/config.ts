/** How a run of a piece should be set up by default, from the player's settings and history. */
import { micPossible } from '../audio/mic';
import { micFair, piece } from '../music/chords';
import { secsToday, stat } from '../state/stats';
import type { State } from '../state/store';
import type { RunConfig } from './timeline';

export function configFor(s: State, key: string, mins?: number): RunConfig {
  const p = piece(key, s.songs);
  const canScore = s.settings.mic && micPossible() && !!p && micFair(p);
  return {
    bpm: stat(s, key).bpm,
    beats: p?.kind === 'shape' ? 4 : s.settings.beats,
    len: mins ? mins * 60 : s.settings.len,
    sound: s.settings.sound,
    mic: canScore,
    rec: s.settings.mic && micPossible(),
    // Hear it first, once a day per piece; after that, straight in.
    demo: secsToday(s, key) === 0,
    setLen: s.settings.sets ? 60 : 0,
  };
}

/** A short buzz on phones that can (Android; iPhones ignore it). Off in Settings turns it off. */
import { getState } from '../state/store';

export function buzz(pattern: number | number[]): void {
  if (!getState().settings.haptics) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not allowed here: nothing lost */
  }
}

/** True when the player has asked the system for less motion. */
export const calm = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

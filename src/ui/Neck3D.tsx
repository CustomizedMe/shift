/**
 * The 3D neck as a React component. It takes the same props and answers the same calls as the
 * simple neck, so every screen can use either. The scene itself (and three.js with it) lives in
 * its own file and is only downloaded when a 3D neck is first shown.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { CHORDS } from '../music/chords';
import { calm } from './haptics';
import type { NeckHandle, NeckProps } from './Neck';
import { NeckScene } from './neck3d/scene';

/** `?neckLevel=5` draws only the first five layers: used to look at each step on its own. */
function levelFromUrl(): number | undefined {
  const v = new URLSearchParams(location.search).get('neckLevel');
  return v == null ? undefined : Math.max(0, Math.min(12, Number(v) || 0));
}
const patient = (): boolean => new URLSearchParams(location.search).get('neck3d') === 'force';

const Neck3D = forwardRef<NeckHandle, NeckProps & { onSlow: () => void }>(function Neck3D(
  { chord, ghost = null, lifted = false, leftHanded = false, big = false, onTap, onSlow },
  ref,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<NeckScene | null>(null);
  const slow = useRef(onSlow);
  useEffect(() => {
    slow.current = onSlow;
  });

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let made: NeckScene;
    try {
      made = new NeckScene(el, {
        level: levelFromUrl(),
        calm: calm(),
        patient: patient(),
        onSlow: () => slow.current(),
      });
    } catch {
      // The graphics context could not be created after all: use the simple neck.
      slow.current();
      return;
    }
    scene.current = made;
    const ro = new ResizeObserver(() => made.resize(el.clientWidth, el.clientHeight));
    ro.observe(el);
    const lost = (): void => slow.current();
    el.addEventListener('webglcontextlost', lost);
    return () => {
      ro.disconnect();
      el.removeEventListener('webglcontextlost', lost);
      made.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => scene.current?.setLeftHanded(leftHanded), [leftHanded]);
  useEffect(() => scene.current?.setChord(chord), [chord]);
  useEffect(() => scene.current?.setGhost(ghost && ghost !== chord ? ghost : null), [ghost, chord]);
  useEffect(() => scene.current?.setLifted(lifted), [lifted]);

  useImperativeHandle(ref, () => ({
    strum: (up, strength) => scene.current?.strum(up, strength),
    pick: () => undefined,
    ring: (s, strength) => scene.current?.ring(s, strength),
  }));

  const label = chord
    ? `${CHORDS[chord].label} on the guitar neck, seen from the player's side${onTap ? '. Press to hear it' : ''}`
    : 'Guitar neck';
  return (
    <div className={`neck-host${big ? ' big' : ''}`}>
      <div
        className={`neck3d${onTap ? ' tap' : ''}`}
        role={onTap ? 'button' : 'img'}
        tabIndex={onTap ? 0 : undefined}
        aria-label={label}
        onClick={onTap}
        onKeyDown={
          onTap ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onTap()) : undefined
        }
      >
        <canvas ref={canvas} />
      </div>
    </div>
  );
});

export default Neck3D;

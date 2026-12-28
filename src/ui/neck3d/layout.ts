/**
 * Where things sit on the 3D neck. No rendering here, so it can be tested on its own.
 * Units are inches along a 25.5 inch scale: x runs from the nut up the neck, z across the
 * strings (thickest string at negative z, the top of the picture), y up off the board.
 */
import { CHORDS, type ChordName } from '../../music/chords';

export const SCALE = 25.5;
/** Distance from the nut to fret n. */
export const fretX = (n: number): number => SCALE * (1 - Math.pow(2, -n / 12));
/** Left and right ends of the piece of neck that is drawn. */
export const X0 = -1.25;
export const X1 = 7.05;
/** Radius of the board's curve across its width. */
export const RADIUS = 9.5;
/** A real neck is too narrow to read six strings on a phone, so it is drawn this much wider. */
export const WIDEN = 1.9;

/** Half the board's width at x: necks get wider up the neck. */
export const halfWidth = (x: number): number => 0.86 + 0.022 * x;
/** How far the curved board dips at z. */
export const crown = (z: number): number => Math.sqrt(RADIUS * RADIUS - z * z) - RADIUS;
/** Where string s (0 = thickest) lies at x. */
export const stringZ = (s: number, x: number): number => (-0.72 + s * 0.288) * (halfWidth(x) / halfWidth(0));
/** Height of string s above y = 0 at x: the action rises a little up the neck. */
export const stringY = (s: number, x: number): number => crown(stringZ(s, x)) + 0.07 + 0.02 * (x / 7);
/** Just behind the fret, where a fingertip belongs. */
export const fingerX = (fret: number): number => fretX(fret - 1) + (fretX(fret) - fretX(fret - 1)) * 0.62;

export interface Press {
  fret: number;
  /** First and last string the finger covers: different when it is a barre. */
  from: number;
  to: number;
}

/** Which finger presses where, for a chord. Finger numbers 1 to 4. */
export function shape(name: ChordName | null): Record<number, Press> {
  const out: Record<number, Press> = {};
  if (!name) return out;
  const c = CHORDS[name];
  c.fingers.forEach((g, s) => {
    if (!g) return;
    const p = out[g];
    if (!p) out[g] = { fret: c.frets[s], from: s, to: s };
    else {
      p.from = Math.min(p.from, s);
      p.to = Math.max(p.to, s);
    }
  });
  return out;
}

/** Centre of a fingertip and how far it reaches across the strings. */
export function padAt(p: Press): { x: number; y: number; z: number; reach: number } {
  const x = fingerX(p.fret);
  const z0 = stringZ(p.from, x);
  const z1 = stringZ(p.to, x);
  const z = (z0 + z1) / 2;
  return { x, y: crown(z) + 0.13, z, reach: Math.abs(z1 - z0) / 2 };
}

/** Vertical field of view (degrees) that keeps a fixed horizontal view at any shape of canvas. */
export function fovFor(aspect: number, horizontal = 66): number {
  const h = (horizontal * Math.PI) / 180;
  return (2 * Math.atan(Math.tan(h / 2) / aspect) * 180) / Math.PI;
}

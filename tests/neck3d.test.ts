/** Where things sit on the 3D neck. The drawing itself needs a graphics card; this maths does not. */
import { describe, expect, it } from 'vitest';
import { CHORDS, ORDER } from '../src/music/chords';
import { X0, X1, fingerX, fovFor, fretX, halfWidth, padAt, shape, stringZ } from '../src/ui/neck3d/layout';

describe('the 3D neck layout', () => {
  it('spaces frets the way a real neck does: each gap a little shorter than the last', () => {
    for (let n = 1; n < 5; n++) {
      const gap = fretX(n) - fretX(n - 1);
      const next = fretX(n + 1) - fretX(n);
      expect(next).toBeLessThan(gap);
      expect(next / gap).toBeCloseTo(Math.pow(2, -1 / 12), 5);
    }
    expect(fretX(12)).toBeCloseTo(25.5 / 2, 5);
    expect(fretX(5)).toBeLessThan(X1);
    expect(X0).toBeLessThan(0);
  });

  it('puts a fingertip between its two frets, nearer the one it plays', () => {
    for (let f = 1; f <= 5; f++) {
      expect(fingerX(f)).toBeGreaterThan((fretX(f - 1) + fretX(f)) / 2);
      expect(fingerX(f)).toBeLessThan(fretX(f));
    }
  });

  it('keeps six strings in order and inside the board all the way up', () => {
    for (const x of [X0, 0, 3, X1]) {
      for (let s = 1; s < 6; s++) expect(stringZ(s, x)).toBeGreaterThan(stringZ(s - 1, x));
      expect(Math.abs(stringZ(0, x))).toBeLessThan(halfWidth(x));
      expect(Math.abs(stringZ(5, x))).toBeLessThan(halfWidth(x));
    }
  });

  it('places every finger of every chord on its own string, on the board', () => {
    for (const name of ORDER) {
      const presses = shape(name);
      const c = CHORDS[name];
      for (const [g, p] of Object.entries(presses)) {
        const at = padAt(p);
        expect(at.x, `${name} finger ${g}`).toBeGreaterThan(0);
        expect(at.x).toBeLessThan(fretX(5));
        expect(Math.abs(at.z) + at.reach).toBeLessThan(halfWidth(at.x));
        // The finger really is fretting the strings it covers at that fret.
        expect(c.frets[p.from]).toBe(p.fret);
        expect(c.frets[p.to]).toBe(p.fret);
      }
      // Every fretted string has a finger on it.
      c.frets.forEach((f, s) => {
        if (f > 0)
          expect(Object.values(presses).some((p) => p.fret === f && p.from <= s && p.to >= s)).toBe(true);
      });
    }
  });

  it('gives a barre a reach and a single fingertip none', () => {
    expect(padAt(shape('F')[1]).reach).toBeGreaterThan(0.3);
    expect(padAt(shape('Em')[2]).reach).toBe(0);
  });

  it('keeps the same width of neck in view whatever the shape of the canvas', () => {
    for (const aspect of [1.2, 1.5, 1.8, 2.4]) {
      const v = (fovFor(aspect) * Math.PI) / 180;
      const h = 2 * Math.atan(Math.tan(v / 2) * aspect);
      expect((h * 180) / Math.PI).toBeCloseTo(66, 5);
    }
  });
});

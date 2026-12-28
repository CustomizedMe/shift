/**
 * The guitar neck, drawn the way players see their own guitar: nut on the left, thickest
 * string on top, frets narrowing up the neck. Fingers glide between shapes, and the strings
 * are drawn on a canvas so each one really vibrates when it is hit: a blurred spindle from
 * the fretting finger outward that settles as the note dies away.
 */
import {
  Suspense,
  forwardRef,
  lazy,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { CHORDS, type ChordName } from '../music/chords';
import { useStore } from '../state/store';
import { calm } from './haptics';

const NUT = 12; // percent of width
const SPAN = 100 - NUT;
const FRET = [0, 0.2237, 0.435, 0.6344, 0.8226, 1]; // real fret spacing, first five frets
const Y0 = 10; // percent of height
const DY = 16;
const DISC = 13.5;
const LABEL = ['E', 'A', 'D', 'G', 'B', 'e'];

const wireX = (n: number): number => NUT + FRET[n] * SPAN;
/** Just behind the fret, where a finger belongs. */
const fingerX = (f: number): number => NUT + (FRET[f - 1] + (FRET[f] - FRET[f - 1]) * 0.62) * SPAN;
const rowY = (row: number): number => Y0 + row * DY;

interface Press {
  fret: number;
  from: number;
  to: number;
}
function shape(name: ChordName | null): Record<number, Press> {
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
const place = (p: Press): React.CSSProperties => ({
  left: `${fingerX(p.fret)}%`,
  top: `${rowY(p.from) - DISC / 2}%`,
  height: `${(p.to - p.from) * DY + DISC}%`,
});

export interface NeckHandle {
  /** Set the strings of the current chord ringing. A down stroke goes thickest first. */
  strum(up?: boolean, strength?: number): void;
  /** Sweep the pick across without sounding anything. */
  pick(strong?: boolean): void;
  /** Ring one string. */
  ring(string: number, strength?: number): void;
}

export interface NeckProps {
  chord: ChordName | null;
  /** Hollow rings showing where the fingers go next. */
  ghost?: ChordName | null;
  /** Hand lifted off the strings. */
  lifted?: boolean;
  leftHanded?: boolean;
  big?: boolean;
  onTap?: () => void;
}

const Neck2D = forwardRef<NeckHandle, NeckProps>(function Neck2D(
  { chord, ghost = null, lifted = false, leftHanded = false, big = false, onTap },
  ref,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pickEl = useRef<HTMLDivElement>(null);
  const fingerEls = useRef<(HTMLDivElement | null)[]>([]);
  const was = useRef<Record<number, string>>({});
  // Per-string motion, kept out of React state: it changes sixty times a second.
  const motion = useRef({
    amp: [0, 0, 0, 0, 0, 0],
    at: [0, 0, 0, 0, 0, 0],
    raf: 0,
    frets: [0, 0, 0, 0, 0, 0] as number[],
  });

  const frets = chord ? CHORDS[chord].frets : null;

  // Draw the strings. Runs every frame only while something is moving.
  const draw = (now: number): void => {
    const cv = canvas.current;
    if (!cv) return;
    const m = motion.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = cv.clientWidth;
    const H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    const g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const scale = H / 184; // strings thicken with the neck
    let moving = false;
    for (let s = 0; s < 6; s++) {
      const y = (rowY(s) / 100) * H;
      const thick = (1 + (5 - s) * 0.46) * Math.max(1, scale * 0.9);
      const fret = m.frets[s];
      const dead = fret < 0;
      const x0 = fret > 0 ? (fingerX(fret) / 100) * W : (NUT / 100) * W;
      const wound = s <= 2;
      // how far it swings now: starts after its place in the strum, then dies away
      const since = (now - m.at[s]) / 1000;
      const tau = 0.55 + (5 - s) * 0.09;
      const a = since >= 0 ? m.amp[s] * Math.exp(-since / tau) : 0;
      if (since < 0 || a > 0.12) moving = true;

      // the string's shadow on the wood
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = thick;
      g.beginPath();
      g.moveTo(0, y + thick * 0.9 + 1.5);
      g.lineTo(W, y + thick * 0.9 + 1.5);
      g.stroke();

      g.globalAlpha = dead ? 0.3 : 1;
      const colour = g.createLinearGradient(0, y - thick, 0, y + thick);
      if (wound) {
        colour.addColorStop(0, '#f3dba6');
        colour.addColorStop(0.5, '#c79f5c');
        colour.addColorStop(1, '#7d6230');
      } else {
        colour.addColorStop(0, '#ffffff');
        colour.addColorStop(0.5, '#d9d9d2');
        colour.addColorStop(1, '#8f8f88');
      }
      // the still part, nut side of the finger
      g.strokeStyle = colour;
      g.lineWidth = thick;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(x0, y);
      g.stroke();

      const bridge = W * 1.35; // the string runs on past the picture to the bridge
      const swing = a * (2.2 + (5 - s) * 0.5) * scale;
      if (swing > 0.15) {
        // a vibrating string looks like a blurred spindle: draw its envelope, then where it is right now
        const steps = 28;
        g.fillStyle = wound ? 'rgba(214,180,110,0.22)' : 'rgba(240,240,235,0.2)';
        g.beginPath();
        for (let i = 0; i <= steps; i++) {
          const x = x0 + ((W - x0) * i) / steps;
          g.lineTo(x, y - swing * Math.sin((Math.PI * (x - x0)) / (bridge - x0)) - thick / 2);
        }
        for (let i = steps; i >= 0; i--) {
          const x = x0 + ((W - x0) * i) / steps;
          g.lineTo(x, y + swing * Math.sin((Math.PI * (x - x0)) / (bridge - x0)) + thick / 2);
        }
        g.closePath();
        g.fill();
        const phase = Math.sin((now / 1000) * 2 * Math.PI * (17 + s * 2.3));
        // A soft glow drawn as one wide faint stroke: a canvas blur per string is costly on phones.
        g.strokeStyle = 'rgba(198,244,50,0.16)';
        g.lineWidth = thick + Math.min(10, swing * 2.4);
        g.beginPath();
        g.moveTo(x0, y);
        g.lineTo(W, y);
        g.stroke();
        g.strokeStyle = colour;
        g.lineWidth = thick;
        g.beginPath();
        for (let i = 0; i <= steps; i++) {
          const x = x0 + ((W - x0) * i) / steps;
          const yy = y + phase * swing * Math.sin((Math.PI * (x - x0)) / (bridge - x0));
          if (i) g.lineTo(x, yy);
          else g.moveTo(x, yy);
        }
        g.stroke();
      } else {
        g.beginPath();
        g.moveTo(x0, y);
        g.lineTo(W, y);
        g.stroke();
      }
      // wound strings: the winding catches the light
      if (wound && !dead && swing <= 0.15) {
        g.strokeStyle = 'rgba(60,40,10,0.35)';
        g.lineWidth = 1;
        g.beginPath();
        for (let x = 0; x < W; x += 3) {
          g.moveTo(x, y - thick / 2);
          g.lineTo(x + 1, y + thick / 2);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    m.raf = moving ? requestAnimationFrame(draw) : 0;
  };
  const kick = (): void => {
    const m = motion.current;
    if (!m.raf) m.raf = requestAnimationFrame(draw);
  };

  useLayoutEffect(() => {
    motion.current.frets = frets ? [...frets] : [0, 0, 0, 0, 0, 0];
    draw(performance.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chord]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw(performance.now()));
    ro.observe(cv);
    const m = motion.current;
    return () => {
      ro.disconnect();
      cancelAnimationFrame(m.raf);
      m.raf = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A finger that leaves the strings fades out where it was, instead of jumping away.
  const fingers = shape(chord);
  const [held, setHeld] = useState<{ chord: ChordName | null; at: Record<number, Press> }>({
    chord,
    at: fingers,
  });
  if (held.chord !== chord) setHeld({ chord, at: { ...held.at, ...fingers } });
  const spot = (g: number): React.CSSProperties | undefined =>
    fingers[g] ? place(fingers[g]) : held.at[g] ? place(held.at[g]) : undefined;

  // A finger that has just arrived somewhere new flashes a ring as it lands.
  useEffect(() => {
    for (let g = 1; g <= 4; g++) {
      const p = fingers[g];
      const key = p ? `${p.fret}:${p.from}:${p.to}` : '';
      const el = fingerEls.current[g];
      if (el && key && was.current[g] !== key) {
        el.classList.remove('land');
        void el.offsetWidth;
        el.classList.add('land');
      }
      was.current[g] = key;
    }
  });

  const sweep = (strong: boolean): void => {
    const el = pickEl.current;
    if (!el) return;
    el.classList.remove('go', 'soft');
    void el.offsetWidth;
    el.classList.add('go');
    if (!strong) el.classList.add('soft');
  };

  useImperativeHandle(ref, () => ({
    strum(up = false, strength = 1) {
      if (calm()) return;
      const m = motion.current;
      const now = performance.now();
      let k = 0;
      for (let q = 0; q < 6; q++) {
        const s = up ? 5 - q : q;
        if (m.frets[s] < 0 || (up && q > 3)) continue;
        m.amp[s] = strength;
        m.at[s] = now + k++ * 14;
      }
      sweep(strength > 0.7);
      kick();
    },
    pick: sweep,
    ring(s, strength = 1) {
      if (calm()) return;
      const m = motion.current;
      m.amp[s] = strength;
      m.at[s] = performance.now();
      kick();
    },
  }));

  const ghosts = ghost && ghost !== chord ? shape(ghost) : {};
  const label = chord
    ? `${CHORDS[chord].label} on the guitar neck, seen from the player's side${onTap ? '. Press to hear it' : ''}`
    : 'Guitar neck';
  return (
    <div className={`neck-host${big ? ' big' : ''}`}>
      <div
        className={`neck${lifted ? ' lift' : ''}${leftHanded ? ' lefty' : ''}${onTap ? ' tap' : ''}`}
        role={onTap ? 'button' : 'img'}
        tabIndex={onTap ? 0 : undefined}
        aria-label={label}
        onClick={onTap}
        onKeyDown={
          onTap ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onTap()) : undefined
        }
      >
        <div className="neck-board">
          <div className="neck-nut" style={{ left: `${NUT - 2.2}%` }} />
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="neck-fret" style={{ left: `${wireX(n)}%` }} />
          ))}
          {[3, 5].map((f) => (
            <div
              key={f}
              className="neck-inlay"
              style={{ left: `${NUT + ((FRET[f - 1] + FRET[f]) / 2) * SPAN}%` }}
            />
          ))}
          <canvas ref={canvas} className="neck-strings" />
          {LABEL.map((n, s) => (
            <span key={s} className="neck-label" style={{ top: `${rowY(s)}%` }}>
              {n}
            </span>
          ))}
          {[0, 1, 2, 3, 4, 5].map((s) => (
            <div
              key={s}
              className={`neck-mark${frets ? (frets[s] === 0 ? ' open' : frets[s] < 0 ? ' mute' : '') : ''}`}
              style={{ top: `${rowY(s)}%` }}
            />
          ))}
          {[1, 2, 3, 4].map((g) => (
            <div
              key={g}
              className={`neck-ghost${ghosts[g] ? ' on' : ''}`}
              style={ghosts[g] ? place(ghosts[g]) : undefined}
            />
          ))}
          {[1, 2, 3, 4].map((g) => (
            <div
              key={g}
              ref={(el) => {
                fingerEls.current[g] = el;
              }}
              className={`neck-finger${fingers[g] ? ' on' : ''}`}
              style={spot(g)}
            >
              <b>{g}</b>
            </div>
          ))}
          <div ref={pickEl} className="neck-pick" />
        </div>
      </div>
    </div>
  );
});

const Neck3D = lazy(() => import('./Neck3D'));
const SLOW_KEY = 'shift.neck3d';

/** Can this browser draw the 3D neck, and has this device not already proved too slow for it? */
function able(): boolean {
  try {
    if (new URLSearchParams(location.search).get('neck3d') === 'force') return true;
    if (localStorage.getItem(SLOW_KEY) === 'slow') return false;
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/**
 * The neck every screen uses. It is the 3D one where the device can draw it and the player has
 * not chosen the simple one; otherwise, and while the 3D code is still arriving, the simple one.
 */
export const Neck = forwardRef<NeckHandle, NeckProps>(function Neck(props, ref) {
  const wanted = useStore().settings.neck === '3d';
  const [ok, setOk] = useState(able);
  if (!wanted || !ok) return <Neck2D ref={ref} {...props} />;
  const giveUp = (): void => {
    try {
      localStorage.setItem(SLOW_KEY, 'slow');
    } catch {
      /* it will simply be tried again next time */
    }
    setOk(false);
  };
  return (
    <Suspense fallback={<Neck2D ref={ref} {...props} />}>
      <Neck3D ref={ref} {...props} onSlow={giveUp} />
    </Suspense>
  );
});

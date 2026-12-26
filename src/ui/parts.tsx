/** Small pieces shared by the screens. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CHORDS, LADDER, type ChordName } from '../music/chords';
import { calm } from './haptics';

/** The daily ring: minutes played against the goal. */
export function Ring({ value, goal }: { value: number; goal: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const [shown, setShown] = useState(0);
  // Start empty so the ring sweeps up to its value when the screen arrives.
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(Math.min(1, value / goal)));
    return () => cancelAnimationFrame(id);
  }, [value, goal]);
  return (
    <div className="ring" role="img" aria-label={`${Math.round(value)} of ${goal} minutes today`}>
      <svg viewBox="0 0 112 112">
        <circle className="bg" cx="56" cy="56" r={r} />
        <circle className="fg" cx="56" cy="56" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - shown)} />
      </svg>
      <div>
        <b>
          <CountUp to={Math.round(value)} />
        </b>
        <span>of {goal} min</span>
      </div>
    </div>
  );
}

/** A number that counts up to its value. */
export function CountUp({ to, ms = 700 }: { to: number; ms?: number }) {
  const [n, setN] = useState(() => (calm() ? to : 0));
  useEffect(() => {
    // Asked for less motion: the number is simply there.
    if (calm()) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setN(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return <>{calm() ? to : n}</>;
}

/** The tempo ladder: lit for tempos passed, grey for the next one. */
export function Ladder({ cleared, next, fresh }: { cleared: number[]; next: number; fresh?: number }) {
  return (
    <div
      className="ladder"
      role="img"
      aria-label={cleared.length ? `Cleared up to ${Math.max(...cleared)} BPM` : 'No tempo cleared yet'}
    >
      {LADDER.map((b) => (
        <i
          key={b}
          className={`${cleared.includes(b) ? 'c' : b === next ? 'n' : ''}${b === fresh ? ' new' : ''}`}
        />
      ))}
    </div>
  );
}

export function Seg<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="field">
      <span className="lab">{label}</span>
      {children}
      {hint ? <span className="small muted">{hint}</span> : null}
    </div>
  );
}

export function KV({ k, v }: { k: ReactNode; v: ReactNode }) {
  return (
    <div className="kv">
      <span>{k}</span>
      <b>{v}</b>
    </div>
  );
}

/** A chord box diagram: the classic grid seen with the nut on top. */
export function Diagram({ chord }: { chord: ChordName }) {
  const c = CHORDS[chord];
  return (
    <svg
      viewBox="0 0 100 112"
      role="img"
      aria-label={`${c.label} chord diagram`}
      fill="none"
      stroke="currentColor"
    >
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path key={`s${i}`} d={`M${10 + 16 * i} 22V102`} strokeWidth="1.2" />
      ))}
      {[1, 2, 3, 4].map((i) => (
        <path key={`f${i}`} d={`M10 ${22 + 20 * i}H90`} strokeWidth="1.2" />
      ))}
      <path d="M9 22H91" strokeWidth="4" />
      {barres(c.frets, c.fingers).map((b) => (
        <path
          key={`b${b.fret}`}
          d={`M${10 + 16 * b.from} ${22 + 20 * (b.fret - 0.5)}H${10 + 16 * b.to}`}
          strokeWidth="13.6"
          strokeLinecap="round"
        />
      ))}
      {c.frets.map((f, i) => {
        const x = 10 + 16 * i;
        if (f === 0) return <circle key={i} cx={x} cy="10" r="3.6" strokeWidth="1.4" />;
        if (f < 0)
          return <path key={i} d={`M${x - 3.2} 6.8l6.4 6.4M${x + 3.2} 6.8l-6.4 6.4`} strokeWidth="1.4" />;
        const y = 22 + 20 * (f - 0.5);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="6.8" fill="currentColor" stroke="none" />
            {c.fingers[i] ? (
              <text
                x={x}
                y={y + 3}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="700"
                stroke="none"
                style={{ fill: 'var(--bg)' }}
              >
                {c.fingers[i]}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

/** One finger laid flat across several strings: drawn as a bar, the way chord books draw it. */
function barres(
  frets: readonly number[],
  fingers: readonly number[],
): { fret: number; from: number; to: number }[] {
  const out: { fret: number; from: number; to: number }[] = [];
  for (let g = 1; g <= 4; g++) {
    const on = fingers.map((f, i) => (f === g && frets[i] > 0 ? i : -1)).filter((i) => i >= 0);
    if (on.length >= 2 && on.every((i) => frets[i] === frets[on[0]]))
      out.push({ fret: frets[on[0]], from: on[0], to: on[on.length - 1] });
  }
  return out;
}

const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, audio, summary, [tabindex="0"]';

/** A full-screen practice surface that behaves as a dialog. */
export function Stage({
  label,
  className = '',
  children,
  light,
}: {
  label: string;
  className?: string;
  children: ReactNode;
  light?: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Keyboard and screen-reader focus moves into the dialog, stays inside it, and goes back
    // to where it was when the dialog closes.
    const before = document.activeElement as HTMLElement | null;
    const box = el.current;
    box?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !box) return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return e.preventDefault();
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === box)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    box?.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      box?.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);
  return (
    <div
      ref={el}
      tabIndex={-1}
      className={`stage ${className}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      {light ?? <div className="stage-light" />}
      <div className="in">{children}</div>
    </div>
  );
}

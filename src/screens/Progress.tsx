/** Progress you can see and hear, the settings, and the player's data: backup, restore, erase. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app/ctx';
import { setVoices, piece } from '../music/chords';
import { dayKey, minutesOn, stat, streak, totalMinutes } from '../state/stats';
import { adopt, fresh, getState, setState, update, useStore } from '../state/store';
import { allTapes, clearTapes, deleteTape, type Tape } from '../state/tapes';
import { CountUp, Field, KV, Ladder, Seg } from '../ui/parts';

function TapeRow({ tape, onDelete }: { tape: Tape; onDelete: () => void }) {
  const url = useMemo(() => URL.createObjectURL(tape.blob), [tape.blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className="card" style={{ display: 'block' }}>
      <div className="row">
        <span>
          <b>{tape.title}</b>
          <br />
          <span className="small muted">
            {new Date(tape.ts).toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}{' '}
            · {tape.bpm} BPM · {tape.text}
          </span>
        </span>
        <button className="pill" onClick={onDelete}>
          Delete
        </button>
      </div>
      <audio controls src={url} style={{ marginTop: 10 }} />
    </div>
  );
}

export function Progress() {
  const app = useApp();
  const s = useStore();
  const [tapes, setTapes] = useState<Tape[]>([]);
  const [confirm, setConfirm] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const loadTapes = () => void allTapes().then(setTapes);
  useEffect(loadTapes, []);

  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (13 - i));
    return minutesOn(s, dayKey(d.getTime()));
  });
  const peak = Math.max(s.settings.goal, ...days);
  const pieces = Object.keys(s.stats)
    .filter((k) => piece(k, s.songs) && s.stats[k].runs > 0)
    .sort((a, b) => s.stats[b].last - s.stats[a].last);
  const recent = [...s.sessions].reverse().slice(0, 8);

  const backup = () => {
    const blob = new Blob([JSON.stringify(getState(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `shift-backup-${dayKey(Date.now())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const restore = async (f: File | undefined) => {
    if (!f) return;
    try {
      const next = adopt(JSON.parse(await f.text()));
      if (!next.onboarded && !next.sessions.length)
        return app.toast('That file does not look like a Shift backup.');
      if (
        !window.confirm(
          `Replace what is on this device with the backup (${next.sessions.length} runs, ${next.known.length} chords)?`,
        )
      )
        return;
      setState(next);
      setVoices(next.voices);
      app.toast('Restored.');
    } catch {
      app.toast('That file could not be read.');
    }
  };
  const erase = async () => {
    if (!confirm) return setConfirm(true);
    await clearTapes();
    setState(fresh());
    setVoices({});
    setConfirm(false);
  };

  return (
    <div className="enter">
      <div className="top">
        <span className="brand">Progress</span>
        <span className="pill num">{streak(s)} day streak</span>
      </div>
      <div style={{ marginTop: 18 }}>
        <div className="big num">
          <CountUp to={Math.round(totalMinutes(s))} />
          <small> min</small>
        </div>
        <p className="muted" style={{ marginTop: 6 }}>
          {s.sessions.length
            ? `of practice across ${s.sessions.length} runs`
            : 'Your first run shows up here.'}
        </p>
      </div>

      <div className="sec">
        <h2>Last 14 days</h2>
        <div className="days" role="img" aria-label="Minutes per day over the last two weeks">
          {days.map((m, i) => (
            <i
              key={i}
              className={m ? '' : 'z'}
              style={{ height: `${Math.max(2, (m / peak) * 100)}%`, animationDelay: `${i * 30}ms` }}
            />
          ))}
        </div>
      </div>

      {pieces.length ? (
        <div className="sec">
          <h2>Where each piece stands</h2>
          {pieces.map((k) => (
            <div key={k} className="kv" style={{ display: 'block', padding: '10px 0' }}>
              <div className="row">
                <span>{piece(k, s.songs)!.title}</span>
                <b className="num">{Math.max(0, ...stat(s, k).cleared) || '–'} BPM</b>
              </div>
              <Ladder cleared={stat(s, k).cleared} next={stat(s, k).bpm} />
            </div>
          ))}
        </div>
      ) : null}

      {tapes.length ? (
        <div className="sec">
          <h2>Your tapes</h2>
          <p className="small muted" style={{ marginBottom: 10 }}>
            Takes kept on this device. The first one stays for good: play it next to the latest.
          </p>
          <div className="stack">
            {tapes.map((t) => (
              <TapeRow key={t.id} tape={t} onDelete={() => void deleteTape(t.id).then(loadTapes)} />
            ))}
          </div>
        </div>
      ) : null}

      {recent.length ? (
        <div className="sec">
          <h2>Recent runs</h2>
          {recent.map((x) => (
            <KV
              key={x.id}
              k={`${new Date(x.ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${piece(x.key, s.songs)?.title ?? 'Removed song'}${x.bpm ? ` · ${x.bpm}` : ''}`}
              v={
                x.mic
                  ? `${x.on} of ${(x.on ?? 0) + (x.late ?? 0) + (x.early ?? 0) + (x.miss ?? 0)}`
                  : (x.feel ?? `${Math.round(x.secs / 60)} min`)
              }
            />
          ))}
        </div>
      ) : null}

      <div className="sec" id="settings">
        <h2>Settings</h2>
        <Field label="Daily goal">
          <Seg
            value={s.settings.goal}
            options={[
              [5, '5 min'],
              [10, '10 min'],
              [15, '15 min'],
              [20, '20 min'],
            ]}
            onChange={(goal) => update((d) => void (d.settings.goal = goal))}
            label="Daily goal"
          />
        </Field>
        <Field label="Volume">
          <Seg
            value={s.settings.volume}
            options={[
              ['low', 'Low'],
              ['med', 'Medium'],
              ['high', 'High'],
            ]}
            onChange={(volume) => update((d) => void (d.settings.volume = volume))}
            label="Volume"
          />
        </Field>
        <Field
          label="Listening through"
          hint={
            s.settings.phones
              ? s.settings.phonesLatency != null
                ? `The whole band plays while the mic listens. Timing checked: your headphones run ${Math.round(s.settings.phonesLatency * 1000)} ms behind.`
                : 'The whole band plays while the mic listens. Bluetooth headphones run late, so do the timing check once.'
              : 'Through a speaker, only the hats play while the mic scores, so it can hear your guitar.'
          }
        >
          <Seg<'no' | 'yes'>
            value={s.settings.phones ? 'yes' : 'no'}
            options={[
              ['no', 'Speaker'],
              ['yes', 'Headphones'],
            ]}
            onChange={(v) => update((d) => void (d.settings.phones = v === 'yes'))}
            label="Listening through"
          />
          {s.settings.phones && s.settings.mic ? (
            <button className="btn wide sm" onClick={() => app.show({ t: 'calibrate' })}>
              {s.settings.phonesLatency != null ? 'Redo the timing check' : 'Timing check: 20 seconds'}
            </button>
          ) : null}
        </Field>
        <Field
          label="Neck"
          hint="3D draws the neck with real light and shadow. It switches itself to Simple on a phone that cannot keep up; choose Simple to save battery."
        >
          <Seg<'3d' | 'simple'>
            value={s.settings.neck}
            options={[
              ['3d', '3D'],
              ['simple', 'Simple'],
            ]}
            onChange={(v) => {
              try {
                localStorage.removeItem('shift.neck3d');
              } catch {
                /* nothing stored */
              }
              update((d) => void (d.settings.neck = v));
            }}
            label="Neck"
          />
        </Field>
        <Field
          label="Long drills"
          hint="Sets: a pair drill is cut into one-minute sets with a few seconds to let the hand go between them."
        >
          <Seg<'sets' | 'straight'>
            value={s.settings.sets ? 'sets' : 'straight'}
            options={[
              ['sets', 'In sets'],
              ['straight', 'Straight through'],
            ]}
            onChange={(v) => update((d) => void (d.settings.sets = v === 'sets'))}
            label="Long drills"
          />
        </Field>
        <Field
          label="Buzz on each verdict"
          hint="A short buzz when a change lands, a double buzz when it does not. Android phones only."
        >
          <Seg<'on' | 'off'>
            value={s.settings.haptics ? 'on' : 'off'}
            options={[
              ['on', 'On'],
              ['off', 'Off'],
            ]}
            onChange={(v) => update((d) => void (d.settings.haptics = v === 'on'))}
            label="Buzz on each verdict"
          />
        </Field>
        <Field label="Playing hand">
          <Seg<'r' | 'l'>
            value={s.settings.leftHanded ? 'l' : 'r'}
            options={[
              ['r', 'Right-handed'],
              ['l', 'Left-handed'],
            ]}
            onChange={(v) => update((d) => void (d.settings.leftHanded = v === 'l'))}
            label="Playing hand"
          />
        </Field>
        <Field
          label="Timing correction"
          hint="If on-time changes keep being marked late, move this later; if early, earlier."
        >
          <div className="step">
            <button
              className="btn"
              onClick={() => update((d) => void (d.settings.nudge = Math.max(-200, d.settings.nudge - 10)))}
              aria-label="Earlier"
            >
              &minus;
            </button>
            <span className="num">
              {s.settings.nudge > 0 ? '+' : ''}
              {s.settings.nudge} ms
            </span>
            <button
              className="btn"
              onClick={() => update((d) => void (d.settings.nudge = Math.min(300, d.settings.nudge + 10)))}
              aria-label="Later"
            >
              +
            </button>
          </div>
        </Field>
        {s.settings.mic ? (
          <button
            className="btn wide sm"
            style={{ marginTop: 18 }}
            onClick={() => update((d) => void (d.settings.mic = false))}
          >
            Turn mic scoring off
          </button>
        ) : null}
      </div>

      <div className="sec">
        <h2>Your data</h2>
        <div className="note">
          Everything is stored in this browser, on this device. Mic sound is analysed here and never uploaded.
          There is no account and nothing to sign in to.
        </div>
        <div className="stack" style={{ marginTop: 10 }}>
          <button className="btn wide sm" onClick={backup}>
            Save a backup file
          </button>
          <button className="btn wide sm" onClick={() => file.current?.click()}>
            Restore from a backup
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => void restore(e.target.files?.[0]).then(() => (e.target.value = ''))}
          />
          <button className="btn wide sm" onClick={() => void erase()}>
            {confirm ? 'Tap again to erase everything, tapes included' : 'Erase everything'}
          </button>
        </div>
      </div>
    </div>
  );
}

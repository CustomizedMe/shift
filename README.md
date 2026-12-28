# Shift

**A chord-change trainer for guitar. It listens to you play and tells you, bar by bar, whether the right chord landed on the beat.**

**Try it: https://customizedme.github.io/shift/** (open it on your phone, next to your guitar)

![Shift: today's plan, a live run with a verdict, a tempo cleared, and the tuner](docs/screens.png)

Free, open source, no account. It runs in the browser, works offline once loaded, and your microphone audio never leaves your device.

## The problem

Most people who pick up a guitar can hold a chord within a week or two. What stops them is getting from one chord to the next in time. A song does not wait while your fingers find G, so the song falls apart, practice stops being fun, and the guitar goes back in its case. Fender has said publicly that around 90% of new players give up within their first year.

Lesson apps mostly teach _what_ a chord is. Very few train the one skill that decides whether you can play a song: **changing chords on the beat, without stopping**.

Shift trains exactly that, and nothing else.

## How it works

1. **Two chords, back and forth, without stopping.** The app plays the change first so you can watch the fingers and hear it. Then it is your turn, with a band or a click behind you.
2. **The mic checks every change.** Each bar is marked on the beat, late, early or missed. If you played a different chord, the app names it ("that was Em, not G").
3. **The tempo climbs when you are ready.** Land at least 8 of 10 changes on the beat for 45 seconds, twice in a row, and the pair moves up a step (40 to 120 BPM). Two rough runs in a row and it steps back down. One run is a noisy sample; two is a pattern.
4. **Pairs become loops, loops become songs.** With just Em and Am you already get a two-chord song to play through. Once every change inside a loop has cleared 60 BPM, the loop opens. You can add your own songs by typing their chords, with the speed the real song runs at as the target.

Around that core:

- **A plan for today.** A 5 to 20 minute session built from your weakest change, a new pair, and a play-through. No block is longer than three minutes, and long drills are cut into one-minute sets with a few seconds to let the hand go.
- **Feedback you can read from behind a guitar.** Each verdict flashes across the neck, the next chords are lined up beside the current one, and Android phones buzz on every bar.
- **A band that stays out of the mic's way.** Through a speaker, only hats play while the mic scores. With headphones the whole band plays, and a 20 second strum-along check measures how late Bluetooth headphones run.
- **A neck drawn in real 3D.** Rosewood grain made in code, round fret wires, one warm low light with soft shadows, strings that smear as they ring. It loads only when a neck is on screen, steps its own quality down on a phone that cannot keep up, and falls back to a simple flat neck; there is a switch in Settings.
- **One-minute changes.** No beat: change as soon as the chord rings and the mic counts how many clean changes fit in a minute. A number to beat tomorrow.
- **A tuner** with a dial and a strobe that stands still when the string is in tune. Its first reading takes roughly a tenth of a second.
- **A string check.** Hold a chord, pick each string, and it tells you which one is muted or on the wrong fret.
- **Teach the mic your chord.** Every guitar, hand and microphone colours a chord differently. Three strums and the app accepts your version alongside the textbook fingerings.
- **Takes.** Record a run and listen back.
- **Left-handed mode**, 21 open and beginner barre chords, 13 loops.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
```

The microphone only works on `localhost` or over HTTPS. To try it on a phone, deploy it (see below) or run `npm run dev -- --host` behind an HTTPS tunnel.

| Command           | What it does                                  |
| ----------------- | --------------------------------------------- |
| `npm run dev`     | Start the dev server                          |
| `npm run build`   | Typecheck and build to `dist/`                |
| `npm run preview` | Serve the built app                           |
| `npm test`        | Run the test suite                            |
| `npm run lint`    | ESLint, including the React Compiler rules    |
| `npm run format`  | Prettier                                      |
| `npm run check`   | Typecheck, lint, test and build: what CI runs |

## Deploy

The repo ships with a GitHub Pages workflow. In the repository settings, set **Pages → Source** to **GitHub Actions**; every push to `main` then builds and publishes the app. The build uses relative paths, so it works at any URL.

## How the listening works

Everything runs in the browser, in TypeScript, with no model download and no server.

- **Which chord.** Each strum is turned into a 12-number pitch-class profile (which of the twelve notes are ringing, and how strongly) and compared against a template for every fingering of every chord. A strum counts as wrong only when another chord fits clearly better than the one asked for. Chords that share almost all their notes are never called against each other.
- **When.** Strum onsets are found on the audio clock, and the app measures its own speaker-to-mic delay from the count-in clicks, so "late" means late and not "speaker lag". Through headphones the mic cannot hear the clicks, so the delay comes from a short strum-along check.
- **Any mic speed.** Window sizes are set in time, not samples, so a Bluetooth mic running at 16 kHz is read the same way as a phone mic at 48 kHz.
- **Which string.** The tuner and string check use the YIN pitch algorithm on a short window.

More detail in [docs/how-listening-works.md](docs/how-listening-works.md).

### How accurate is it?

These numbers come from the test suite, which plays a **synthesised** guitar into the engine: clean, 12 cents sharp and flat, noisy, and with single strings missing. They are not measurements of real guitars in real rooms.

| Test                                                                           | Result               |
| ------------------------------------------------------------------------------ | -------------------- |
| Wrong chord caught                                                             | 3139 of 3200 (98.1%) |
| Right chord wrongly called wrong                                               | 2 of 168             |
| Other common fingerings wrongly called wrong                                   | 0 of 64              |
| Rough G (the chord most often reported as hard to detect) wrongly called wrong | 0 of 120             |
| Same run scored at 48, 24 and 16 kHz                                           | identical            |
| Same run scored with and without the hats playing                              | identical            |

Run `npm run accuracy` to reproduce them. Real-world reports, good or bad, are the most useful contribution you can make: please open an issue with the chord, the device and what the app said.

## Privacy

- Mic audio is analysed on your device and is never uploaded. There is no server to upload it to.
- Progress, settings and recorded takes are stored in your browser (localStorage and IndexedDB). You can save a backup file, restore it, or erase everything from the Progress tab.
- No account, no analytics, no ads, no third-party requests. Fonts are bundled.

## Project layout

```
src/
  engine/    Listening: chord profiles, strum detection, timing, pitch, tuner logic (no browser APIs)
  music/     Chords, fingerings, loops, change tips
  audio/     Sound out (strings, drums, bass, room) and mic in
  run/       A practice run: timeline, judging, coaching lines, tempo ladder
  state/     Saved data, daily plan, streaks, recorded takes
  ui/        The fretboard and shared components
  screens/   One file per screen
tests/       Engine, run, tuner, planner and app tests, with a synthetic guitar
```

Built with React 19, TypeScript (strict), Vite and Vitest. No UI framework and no audio library: the sound is the Web Audio API. The 3D neck uses three.js, loaded on demand; the simple neck is canvas and DOM.

## Roadmap

- Strumming patterns beyond straight down-strums
- Capo and alternative tunings
- More chords: sevenths up the neck, power chords
- Installable iOS and Android builds
- A set of real recordings to test accuracy against

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports about detection on real guitars are especially welcome.

## License

[MIT](LICENSE)

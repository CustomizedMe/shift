# Contributing

Thanks for helping. Shift is small on purpose: it trains chord changes, and features that do not serve that are likely to be declined.

## Getting set up

```bash
npm install
npm run dev
```

Before opening a pull request, run `npm run check`. It typechecks, lints, runs the tests and builds; CI runs the same thing.

## Reporting a detection problem

This is the most valuable kind of report. Please include:

- the chord you played and the chord the app asked for
- what the app said
- your device and browser, and whether you were on speakers or headphones
- whether "Teach the mic your chord" on that chord's page fixed it

## Ground rules

- **The engine stays testable.** Nothing in `src/engine/` may touch the DOM or Web Audio. If you change detection, add or update a test in `tests/` and quote the before and after numbers from `npm run accuracy` in the pull request.
- **Audio never leaves the device.** No pull request that uploads audio, adds analytics, or adds a third-party request will be merged.
- **No copyrighted teaching material.** Chord shapes and common progressions are fine. Lesson text, charts or song transcriptions from books and courses are not.
- **Plain language in the app.** Write for someone in their first month of guitar.

## Style

Prettier and ESLint decide. `npm run format` fixes formatting.

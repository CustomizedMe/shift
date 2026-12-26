# How the listening works

All of this lives in `src/engine/` and runs on plain arrays of samples, so it can be tested without a browser.

## 1. From sound to a chord profile

A strum is a few hundred milliseconds of audio. The engine takes a window of about 170 ms (8192 samples at 48 kHz, scaled to the rate the mic really runs at), applies a Hann window, and measures the energy at every semitone from E3 to E6 with the Goertzel algorithm. That range is what phone and laptop mics hear well; the bottom octave of the guitar barely registers on them, so the engine relies on its overtones instead.

Energies are folded into 12 pitch classes (C, C#, D, ...) and normalised. The result is a 12-number profile: which notes are ringing, and how strongly.

## 2. From a profile to a chord

Every fingering of every chord has a template: the profile that fingering should produce, including the first five overtones of each string. A chord is a small set of templates: the standard fingering, common alternatives (the three-finger and four-finger G, for example), and anything the player has taught it.

A strum's fit to a chord is its best match against any of that chord's templates.

- During a pair drill the strum is labelled A or B, whichever fits better, or "unsure" when they are too close to call.
- A strum is called **wrong** only when some third chord fits better than the wanted chord by a clear margin. Chords whose templates are nearly identical (Am and Am7, say) are never called against each other, because a mic cannot reliably tell them apart.

The bias is deliberate: it is better to miss a wrong chord than to tell a beginner that a correct chord was wrong.

## 3. Timing

- Strums are found as sharp rises in a band between 70 and 900 Hz, with a noise floor that adapts to the room.
- During the count-in the app listens for its own clicks in a separate, higher band. The gap between when a click was scheduled and when the mic heard it is the round-trip delay of that speaker, room and mic. It is subtracted from every strum, so Bluetooth speakers and slow sound cards do not make you "late".
- With speakers, the band bleeds into the mic. The engine learns how loud that bleed is and ignores onsets it explains. Headphones remove the problem.
- Through headphones none of that works, because the mic never hears the click. The delay then comes from a strum-along check in Settings (eight clicks, the typical gap between click and strum), and falls back to what the browser reports.
- While the mic scores through a speaker, the band is reduced to hats and a shaker above 6 kHz. Strums are found below 900 Hz and chords are read below 1.4 kHz, so the two do not meet. This is tested against a simulated hat, not yet against real phone speakers.
- A bar is on the beat when the right chord's strum falls inside a tolerance window around beat 1. The window narrows a little as the tempo rises.

## 4. Single strings

The tuner and the string check use YIN, a standard pitch detector for a single note, on a short window so a reading arrives roughly every 40 ms. Tuner logic (`src/engine/tuner.ts`) smooths three readings, guards against octave errors, and decides which string you are on. The string check knows which note each string of the chord should sound and names a wrong fret or a muted string.

## 5. Teaching it your chord

If your version of a chord keeps being called wrong, the chord's page offers "Teach the mic". Three consistent strums are averaged into a new template stored on your device. It is added next to the built-in fingerings and never replaces them. A strum that sounds nothing like the chord is refused, so a slip cannot be learned as the chord. `tests/teach.test.ts` checks that a taught chord is accepted and that real mistakes are still caught afterwards.

## Limits

- Accuracy figures in the README come from a synthetic guitar. Real instruments, rooms and mics vary.
- Loud rooms, a second instrument, or singing along will confuse it.
- It hears which notes ring, not which fingers you used. Two fingerings with the same notes are the same chord to it.

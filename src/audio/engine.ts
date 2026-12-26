/**
 * Everything Shift plays: a plucked-string guitar, a bass, a small drum kit and a click.
 * All of it is synthesized in the browser, so the app ships no audio files and works offline.
 *
 * The guitar is a Karplus-Strong string (a burst of noise circulating in a short delay that
 * loses a little brightness on each pass, which is very nearly what a real string does),
 * shaped by where the pick hits, sent through two resonances that stand in for a wooden
 * body, spread slightly across the stereo field, and placed in a small room.
 */
import { TUNING, midiHz } from '../engine/dsp';
import { CHORDS, type ChordName } from '../music/chords';

export type Volume = 'low' | 'med' | 'high';
const VOLUME: Record<Volume, number> = { low: 0.3, med: 0.65, high: 1 };

interface StringSample {
  buffer: AudioBuffer;
  rate: number;
}

export class AudioEngine {
  private ac: AudioContext | null = null;
  private master!: GainNode;
  private guitar!: GainNode;
  private room!: GainNode;
  private noiseBuffer: AudioBuffer | null = null;
  private samples = new Map<number, StringSample>();
  private ringing: GainNode[] = [];
  private keep: AudioBufferSourceNode[] | null = null;
  private volume: Volume = 'med';

  setVolume(v: Volume): void {
    this.volume = v;
    if (this.ac) this.master.gain.value = VOLUME[v];
  }

  /** The audio context, created on first use (browsers require a tap first) and woken if asleep. */
  context(): AudioContext {
    if (!this.ac) {
      const AC: typeof AudioContext =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ac = (this.ac = new AC({ latencyHint: 'interactive' }));
      // Coming back to the tab, or the end of a phone call, should bring the sound back by itself.
      const wake = () => {
        if (!document.hidden && ac.state !== 'running') void ac.resume().catch(() => undefined);
      };
      document.addEventListener('visibilitychange', wake);
      ac.addEventListener?.('statechange', wake);
      this.master = ac.createGain();
      // A gentle limiter so a full strum plus the band never clips.
      const lim = ac.createDynamicsCompressor();
      lim.threshold.value = -10;
      lim.ratio.value = 6;
      lim.attack.value = 0.003;
      lim.release.value = 0.15;
      this.master.connect(lim);
      lim.connect(ac.destination);

      // The wooden body: two broad resonances, as on an acoustic guitar's top and air cavity.
      const air = ac.createBiquadFilter();
      air.type = 'peaking';
      air.frequency.value = 105;
      air.Q.value = 1.2;
      air.gain.value = 5;
      const top = ac.createBiquadFilter();
      top.type = 'peaking';
      top.frequency.value = 220;
      top.Q.value = 1.4;
      top.gain.value = 3.5;
      const sheen = ac.createBiquadFilter();
      sheen.type = 'highshelf';
      sheen.frequency.value = 5200;
      sheen.gain.value = -4;
      this.guitar = ac.createGain();
      this.guitar.gain.value = 0.9;
      this.guitar.connect(air);
      air.connect(top);
      top.connect(sheen);
      sheen.connect(this.master);

      // A small room, so the guitar is somewhere instead of inside the speaker.
      this.room = ac.createGain();
      this.room.gain.value = 0.16;
      if (typeof ac.createConvolver === 'function') {
        const conv = ac.createConvolver();
        conv.buffer = this.roomImpulse(ac);
        sheen.connect(this.room);
        this.room.connect(conv);
        conv.connect(this.master);
      }
    }
    // 'suspended' before the first tap; 'interrupted' on an iPhone after a call or Siri.
    if (this.ac.state !== 'running') void this.ac.resume().catch(() => undefined);
    this.master.gain.value = VOLUME[this.volume];
    return this.ac;
  }

  get now(): number {
    return this.ac ? this.ac.currentTime : 0;
  }
  /** Sound leaving the speaker lags the clock by this much; visuals are delayed to match. */
  get outputDelay(): number {
    return this.ac ? (this.ac.outputLatency ?? 0) : 0;
  }
  get reportedLatency(): number {
    return this.ac ? (this.ac.outputLatency ?? 0) + (this.ac.baseLatency ?? 0) : 0;
  }

  private roomImpulse(ac: AudioContext): AudioBuffer {
    const len = Math.floor(ac.sampleRate * 0.9);
    const buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // Decaying noise that darkens as it fades, like a carpeted room.
        lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.4 * t);
        d[i] = lp * Math.pow(1 - t, 3.2) * (i < 400 ? i / 400 : 1);
      }
    }
    return buf;
  }

  private env(g: GainNode, t: number, peak: number, dur: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  /** The metronome: a short high blip, higher on beat 1. */
  tick(t: number, accent = false, vol = 1): void {
    const ac = this.context();
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = 'sine';
    o.frequency.value = accent ? 2200 : 1700;
    this.env(g, t, vol * (accent ? 0.7 : 0.45), 0.045);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.06);
  }

  private noise(t: number, type: BiquadFilterType, freq: number, peak: number, dur: number): void {
    const ac = this.context();
    if (!this.noiseBuffer) {
      this.noiseBuffer = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.3), ac.sampleRate);
      const d = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = ac.createBufferSource();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    s.buffer = this.noiseBuffer;
    f.type = type;
    f.frequency.value = freq;
    this.env(g, t, peak, dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.master);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  private kick(t: number): void {
    const ac = this.context();
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.12);
    this.env(g, t, 0.8, 0.2);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.22);
  }

  /** One beat of a plain rock pattern: kick on 1 and 3, snare on 2 and 4, hats on the eighths. */
  drums(t: number, pos: number, beat: number, beatsPerBar: number): void {
    if (pos === 0 || (beatsPerBar === 4 && pos === 2)) this.kick(t);
    if ((beatsPerBar === 4 && (pos === 1 || pos === 3)) || (beatsPerBar === 2 && pos === 1)) {
      this.noise(t, 'bandpass', 1800, 0.4, 0.14);
      this.noise(t, 'highpass', 4000, 0.12, 0.09);
    }
    this.noise(t, 'highpass', 7000, 0.13, 0.04);
    this.noise(t + beat / 2, 'highpass', 7000, 0.07, 0.03);
  }

  /**
   * A groove the mic can ignore: hats and a shaker only, all above 6 kHz. Strums are found
   * below 900 Hz and chords are read below 1.4 kHz, so this can play through the speaker
   * while the mic scores, where a kick, snare and bass would drown the guitar.
   */
  hats(t: number, pos: number, beat: number): void {
    this.noise(t, 'highpass', 8000, pos === 0 ? 0.2 : 0.13, 0.045);
    this.noise(t + beat / 2, 'highpass', 9000, 0.08, 0.03);
    if (pos % 2 === 1) this.noise(t, 'highpass', 6500, 0.1, 0.12);
  }

  /** A short rising figure on the notes of a chord: the sound of a tempo cleared. */
  flourish(name: ChordName, strength = 1): void {
    const ac = this.context();
    const frets = CHORDS[name].frets;
    const t0 = ac.currentTime + 0.05;
    let k = 0;
    for (let s = 0; s < 6; s++) {
      if (frets[s] < 0) continue;
      const v = this.voice(TUNING[s] + frets[s], t0 + k * 0.07, 0.3 * strength, (s - 2.5) * 0.12);
      this.ringing.push(v.g);
      k++;
    }
    if (strength >= 1 && frets[5] >= 0) {
      const top = this.voice(TUNING[5] + frets[5] + 12, t0 + k * 0.07, 0.26, 0.2);
      this.ringing.push(top.g);
    }
  }

  /** One string, rendered once per pitch and then reused. */
  private string(midi: number): StringSample {
    const hit = this.samples.get(midi);
    if (hit) return hit;
    const ac = this.context();
    const sr = ac.sampleRate;
    const f = midiHz(midi);
    const N = Math.max(2, Math.round(sr / f));
    const len = Math.floor(sr * 2.8);
    const buffer = ac.createBuffer(1, len, sr);
    const d = buffer.getChannelData(0);
    const ring = new Float32Array(N);
    for (let i = 0; i < N; i++) ring[i] = Math.random() * 2 - 1;
    for (let i = 1; i < N; i++) ring[i] = ring[i] * 0.5 + ring[i - 1] * 0.5; // a softer pick
    // Picking a fifth of the way along the string cancels every fifth harmonic: the "plucked near the hole" colour.
    const pickAt = Math.max(1, Math.round(N * 0.2));
    const shaped = new Float32Array(N);
    for (let i = 0; i < N; i++) shaped[i] = ring[i] - ring[(i + N - pickAt) % N] * 0.85;
    const damp = 0.9965 - Math.max(0, midi - 40) * 0.00011;
    const fade = Math.floor(sr * 0.08);
    let p = 0;
    for (let i = 0; i < len; i++) {
      const x = shaped[p];
      const q = p + 1 === N ? 0 : p + 1;
      d[i] = i > len - fade ? (x * (len - i)) / fade : x;
      shaped[p] = (x + shaped[q]) * 0.5 * damp;
      p = q;
    }
    // The averaging shortens the loop by half a sample; this rate lands the exact pitch.
    const sample = { buffer, rate: (f * (N - 0.5)) / sr };
    this.samples.set(midi, sample);
    return sample;
  }

  private voice(
    midi: number,
    t: number,
    gain: number,
    pan: number,
    to: AudioNode = this.guitar,
  ): { src: AudioBufferSourceNode; g: GainNode } {
    const ac = this.context();
    const s = this.string(midi);
    const src = ac.createBufferSource();
    const g = ac.createGain();
    src.buffer = s.buffer;
    src.playbackRate.value = s.rate;
    g.gain.setValueAtTime(gain, t);
    src.connect(g);
    if (typeof ac.createStereoPanner === 'function') {
      const p = ac.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      p.connect(to);
    } else g.connect(to);
    src.start(t);
    src.stop(t + 3);
    return { src, g };
  }

  /**
   * Strum a chord. A down stroke goes thickest string first, a few milliseconds apart; an up
   * stroke comes back across the thin strings only. Whatever was ringing is damped as the new
   * chord starts, the way a hand lifting off the strings stops them.
   */
  strum(name: ChordName, t: number, velocity = 0.8, up = false): void {
    const ac = this.context();
    const frets = CHORDS[name].frets;
    t = Math.max(t, ac.currentTime);
    this.damp(t, 0.025);
    let k = 0;
    for (let q = 0; q < 6; q++) {
      const s = up ? 5 - q : q;
      if (frets[s] < 0 || (up && q > 3)) continue;
      // Slightly uneven timing and loudness: no hand is a machine.
      const when = t + k * (0.013 + Math.random() * 0.005);
      const v = this.voice(
        TUNING[s] + frets[s],
        when,
        velocity * (0.25 + Math.random() * 0.08),
        (s - 2.5) * 0.09,
      );
      this.ringing.push(v.g);
      this.keep?.push(v.src);
      k++;
    }
  }

  /** One plucked note. */
  pluck(midi: number, t: number, velocity = 0.7): void {
    const ac = this.context();
    t = Math.max(t, ac.currentTime);
    const v = this.voice(midi, t, velocity * 0.42, 0);
    v.g.gain.setTargetAtTime(0.0001, t + 1.6, 0.25);
    this.ringing.push(v.g);
    if (this.ringing.length > 40) this.ringing.splice(0, 20);
  }

  /** The root of a chord, an octave or two down. */
  bass(t: number, name: string): void {
    const ac = this.context();
    const ROOT: Record<string, number> = { E: 28, F: 29, G: 31, A: 33, B: 35, C: 36, D: 38 };
    let midi = (ROOT[name.charAt(0)] ?? 28) + (name.charAt(1) === '#' ? 1 : name.charAt(1) === 'b' ? -1 : 0);
    if (midi < 28) midi += 12;
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 420;
    f.connect(this.master);
    const v = this.voice(midi, t, 0.55, 0, f);
    v.g.gain.setTargetAtTime(0.0001, t + 0.5, 0.12);
    v.src.stop(t + 1.4);
  }

  /** A plain reference tone for tuning by ear. */
  tone(hz: number): void {
    const ac = this.context();
    const o = ac.createOscillator();
    const g = ac.createGain();
    const t = ac.currentTime;
    o.type = 'triangle';
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 2.3);
  }

  /** Stop whatever strings are ringing. */
  damp(t = this.now, tau = 0.03): void {
    for (const g of this.ringing) {
      try {
        g.gain.cancelScheduledValues(t);
        g.gain.setTargetAtTime(0.0001, t, tau);
      } catch {
        /* a voice that already ended */
      }
    }
    this.ringing = [];
  }

  /** Collect the sources started inside `fn` so they can be cut short later. */
  collect(fn: () => void): AudioBufferSourceNode[] {
    this.keep = [];
    fn();
    const out = this.keep;
    this.keep = null;
    return out;
  }
}

/** One engine for the whole app. */
export const audio = new AudioEngine();

/**
 * The microphone. Sound is only ever analysed on this device: nothing is uploaded.
 * Echo cancelling, noise suppression and auto gain are switched off, because all three
 * are built for speech and would mangle a guitar.
 */
import { detectPitch, type Pitch } from '../engine/dsp';
import { audio } from './engine';

const CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
};

export const micPossible = (): boolean =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

export function openMic(): Promise<MediaStream> {
  if (!micPossible()) return Promise.reject(new Error('This browser gives pages no microphone.'));
  return navigator.mediaDevices.getUserMedia(CONSTRAINTS);
}

/**
 * Phones do not always honour the request to leave the sound alone. Returns a sentence for
 * the player when the mic is still processing the sound in a way that hurts scoring, or null.
 */
export function micNote(stream: MediaStream): string | null {
  const track = stream.getAudioTracks()[0];
  const got = track?.getSettings?.();
  if (!got) return null;
  if (got.echoCancellation === true)
    return 'This device is still filtering the mic for calls (echo cancelling is on), which can swallow strums while the click plays. Headphones avoid it.';
  if (got.autoGainControl === true)
    return 'This device is adjusting the mic level by itself, so quiet and loud strums may be judged unevenly.';
  return null;
}

export function closeMic(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((t) => t.stop());
}

let workletReady: Promise<boolean> | null = null;
function loadWorklet(ac: AudioContext): Promise<boolean> {
  if (!ac.audioWorklet) return Promise.resolve(false);
  return (workletReady ??= ac.audioWorklet
    .addModule(new URL('capture-worklet.js', document.baseURI).href)
    .then(() => true)
    .catch(() => false));
}

/**
 * Hand every block of mic samples to `onBlock` with the audio-clock time of its first sample.
 * Uses an audio-thread worklet where the browser has one. Returns a function that stops it.
 */
export async function tap(
  stream: MediaStream,
  onBlock: (samples: Float32Array, t: number) => void,
): Promise<() => void> {
  const ac = audio.context();
  const src = ac.createMediaStreamSource(stream);
  if (await loadWorklet(ac)) {
    const node = new AudioWorkletNode(ac, 'shift-capture', { numberOfInputs: 1, numberOfOutputs: 0 });
    node.port.onmessage = (e: MessageEvent<{ t: number; samples: Float32Array }>) =>
      onBlock(e.data.samples, e.data.t);
    src.connect(node);
    return () => {
      node.port.onmessage = null;
      node.port.postMessage('stop');
      src.disconnect();
      node.disconnect();
    };
  }
  // Older browsers: the same thing on the main thread.
  const node = ac.createScriptProcessor(1024, 1, 1);
  const sink = ac.createGain();
  sink.gain.value = 0;
  node.onaudioprocess = (e) => onBlock(e.inputBuffer.getChannelData(0), e.playbackTime || ac.currentTime);
  src.connect(node);
  node.connect(sink);
  sink.connect(ac.destination);
  return () => {
    node.onaudioprocess = null;
    src.disconnect();
    node.disconnect();
    sink.disconnect();
  };
}

export interface PitchReading extends Pitch {
  /** Loudness of the last 40 ms, 0 to about 0.5. */
  level: number;
}

/**
 * A reading of the pitch every 40 ms, for the tuner and the string check. Rumble and hiss are
 * filtered out first, and the newest sound is read straight from an analyser, so the reading
 * follows the string with nothing queued behind it. Returns a function that stops it.
 */
export function pitchMeter(
  stream: MediaStream,
  onReading: (p: PitchReading) => void,
  opts: { fMin?: number; fMax?: number; every?: number } = {},
): () => void {
  const ac = audio.context();
  const fMax = opts.fMax ?? 1100;
  const src = ac.createMediaStreamSource(stream);
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 60;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = fMax * 1.8;
  const an = ac.createAnalyser();
  // About 85 ms of sound whatever the device's rate: enough for two cycles of the low E.
  let size = 2048;
  while (size < 32768 && size < (4096 * ac.sampleRate) / 48000) size *= 2;
  an.fftSize = size;
  an.smoothingTimeConstant = 0;
  src.connect(hp);
  hp.connect(lp);
  lp.connect(an);
  const buf = new Float32Array(size);
  const timer = setInterval(() => {
    an.getFloatTimeDomainData(buf);
    onReading(readPitch(buf, ac.sampleRate, opts.fMin ?? 65, fMax));
  }, opts.every ?? 40);
  return () => {
    clearInterval(timer);
    src.disconnect();
    hp.disconnect();
    lp.disconnect();
  };
}

/** Pitch and loudness of one window of sound. Split out so tests can feed it directly. */
export function readPitch(buf: Float32Array, sr: number, fMin = 65, fMax = 1100): PitchReading {
  const p = detectPitch(buf, sr, fMin, fMax) ?? { hz: 0, clarity: 0 };
  let e = 0;
  const from = Math.max(0, buf.length - 2048);
  for (let i = from; i < buf.length; i++) e += buf[i] * buf[i];
  return { ...p, level: Math.sqrt(e / (buf.length - from)) };
}

/** Record what the mic hears, to play back after a run. Null where the browser cannot record. */
export function recorder(stream: MediaStream): { start(): void; stop(): Promise<Blob | null> } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  try {
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data?.size) chunks.push(e.data);
    };
    return {
      start: () => {
        try {
          if (rec.state === 'inactive') rec.start();
        } catch {
          /* a second start is harmless */
        }
      },
      stop: () =>
        new Promise((resolve) => {
          if (rec.state === 'inactive') return resolve(null);
          rec.onstop = () => {
            const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
            resolve(blob.size ? blob : null);
          };
          rec.stop();
        }),
    };
  } catch {
    return null;
  }
}

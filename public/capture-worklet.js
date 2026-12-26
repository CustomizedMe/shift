// Runs on the audio thread: gathers mic samples into blocks and posts each one to the page
// with the audio-clock time of its first sample. Keeping this off the main thread means a
// busy screen can never drop or delay what the mic heard.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 1024;
    this.buf = new Float32Array(this.size);
    this.n = 0;
    this.t0 = 0;
    this.live = true;
    // The page says when it is done; returning false then lets the browser free this processor.
    this.port.onmessage = (e) => {
      if (e.data === 'stop') this.live = false;
    };
  }
  process(inputs) {
    if (!this.live) return false;
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      if (this.n === 0) this.t0 = currentTime + i / sampleRate;
      this.buf[this.n++] = ch[i];
      if (this.n === this.size) {
        this.port.postMessage({ t: this.t0, samples: this.buf }, [this.buf.buffer]);
        this.buf = new Float32Array(this.size);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('shift-capture', Capture);

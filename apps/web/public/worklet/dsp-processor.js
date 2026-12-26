/**
 * AudioWorkletProcessor running raw Rust WASM DSP Core (ARC-01, ARC-02, ARC-09, M0-02, SYN-08).
 * Zero TextDecoder / wasm-bindgen dependency. Compiles raw ArrayBuffer bytes internally.
 */
class DspCoreProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.exports = null;
    this.ptr = 0;
    this.mode = 'idle'; // 'idle' | 'sine' | 'synth'
    this.activeTrack = 0;
    this.captureRemaining = 0;
    this.captureOffset = 0;
    this.captureL = null;
    this.captureR = null;
    this.meterCounter = 0;
    this.scopeBuf = new Float32Array(128);

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'init') {
        void this.initWasm(msg.wasmBytes, msg.sampleRate || sampleRate, msg.seed >>> 0);
      } else if (!this.exports || !this.ptr) {
        return;
      } else if (msg.type === 'setSine') {
        this.exports.dsp_set_sine(this.ptr, msg.freqHz, msg.gain);
      } else if (msg.type === 'play') {
        this.mode = 'sine';
      } else if (msg.type === 'stop') {
        this.mode = 'idle';
      } else if (msg.type === 'setEngine') {
        this.activeTrack = msg.trackIdx | 0;
        this.exports.dsp_set_track_engine(this.ptr, this.activeTrack, msg.engineKind | 0, (msg.seed || 42) >>> 0);
        this.mode = 'synth';
      } else if (msg.type === 'setMacro') {
        this.exports.dsp_set_track_macro(this.ptr, msg.trackIdx | 0, msg.macroIdx | 0, +msg.value);
      } else if (msg.type === 'setSongTuning') {
        this.exports.dsp_set_song_tuning(this.ptr, +msg.detuneCents, msg.tuneDrums ? 1 : 0);
      } else if (msg.type === 'noteOn') {
        this.mode = 'synth';
        this.exports.dsp_note_on(
          this.ptr,
          msg.trackIdx | 0,
          msg.midiNote | 0,
          msg.velocity | 0,
          +(msg.fineTuneCents || 0),
          +(msg.pan || 0),
        );
      } else if (msg.type === 'noteOff') {
        this.exports.dsp_note_off(this.ptr, msg.trackIdx | 0, msg.midiNote | 0);
      } else if (msg.type === 'capture') {
        const frames = Math.max(128, msg.frames | 0);
        this.exports.dsp_destroy(this.ptr);
        this.ptr = this.exports.dsp_create(msg.sampleRate || 48000, msg.seed >>> 0, 0);
        this.exports.dsp_set_sine(this.ptr, msg.freqHz || 440, msg.gain ?? 0.25);
        this.captureL = new Float32Array(frames);
        this.captureR = new Float32Array(frames);
        this.captureOffset = 0;
        this.captureRemaining = frames;
        this.mode = 'sine';
      }
    };
  }

  async initWasm(wasmBytes, sr, seed) {
    try {
      const { instance } = await WebAssembly.instantiate(new Uint8Array(wasmBytes), {});
      const ex = instance.exports;
      if (ex.dsp_abi_version() !== 1) {
        throw new Error('ABI version mismatch');
      }
      this.exports = ex;
      this.ptr = ex.dsp_create(sr, seed >>> 0, 0);
      this.port.postMessage({ type: 'ready', abiVersion: ex.dsp_abi_version() });
    } catch (err) {
      this.port.postMessage({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out[1] || out[0];
    const frames = outL.length;

    if (!this.exports || !this.ptr || this.mode === 'idle') {
      outL.fill(0);
      if (outR !== outL) outR.fill(0);
      return true;
    }

    if (this.mode === 'sine') {
      this.exports.dsp_process_sine(this.ptr, frames);
    } else {
      this.exports.dsp_process_all(this.ptr, frames);
    }

    const memBuf = this.exports.memory.buffer;
    const lPtr = this.exports.dsp_out_l_ptr(this.ptr);
    const rPtr = this.exports.dsp_out_r_ptr(this.ptr);
    const srcL = new Float32Array(memBuf, lPtr, frames);
    const srcR = new Float32Array(memBuf, rPtr, frames);

    outL.set(srcL);
    if (outR !== outL) outR.set(srcR);

    if (this.captureRemaining > 0 && this.captureL && this.captureR) {
      const take = Math.min(frames, this.captureRemaining);
      this.captureL.set(srcL.subarray(0, take), this.captureOffset);
      this.captureR.set(srcR.subarray(0, take), this.captureOffset);
      this.captureOffset += take;
      this.captureRemaining -= take;
      if (this.captureRemaining === 0) {
        const capL = this.captureL;
        const capR = this.captureR;
        this.captureL = null;
        this.captureR = null;
        this.mode = 'idle';
        this.port.postMessage(
          { type: 'captured', left: capL.buffer, right: capR.buffer },
          [capL.buffer, capR.buffer],
        );
      }
    }

    this.meterCounter += 1;
    if (this.meterCounter >= 12) {
      this.meterCounter = 0;
      let peak = 0;
      const scopeLen = Math.min(frames, this.scopeBuf.length);
      for (let i = 0; i < frames; i += 1) {
        const s = srcL[i];
        const a = Math.abs(s);
        if (a > peak) peak = a;
        if (i < scopeLen) this.scopeBuf[i] = s;
      }
      this.port.postMessage({ type: 'meter', peak, scope: Array.from(this.scopeBuf) });
    }

    return true;
  }
}

registerProcessor('dsp-core-processor', DspCoreProcessor);

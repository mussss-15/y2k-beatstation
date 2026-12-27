/**
 * AudioWorkletProcessor running raw Rust WASM DSP Core (ARC-01, ARC-02, ARC-07, ARC-09, MOB-08).
 * Zero TextDecoder / wasm-bindgen dependency. Compiles raw ArrayBuffer bytes internally.
 */
class DspCoreProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.exports = null;
    this.ptr = 0;
    this.mode = 'idle'; // 'idle' | 'sine' | 'synth' | 'song'
    this.activeTrack = 0;
    this.captureRemaining = 0;
    this.captureOffset = 0;
    this.captureL = null;
    this.captureR = null;
    this.meterCounter = 0;
    this.scopeBuf = new Float32Array(128);
    this.planVersion = 1;
    this.isTransportPlaying = false;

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
        this.isTransportPlaying = false;
        this.exports.dsp_transport(this.ptr, 0, -1, 0, 0, 0);
      } else if (msg.type === 'setEngine') {
        this.activeTrack = msg.trackIdx | 0;
        this.exports.dsp_set_track_engine(this.ptr, this.activeTrack, msg.engineKind | 0, (msg.seed || 42) >>> 0);
        this.mode = 'synth';
      } else if (msg.type === 'setMacro') {
        this.exports.dsp_set_track_macro(this.ptr, msg.trackIdx | 0, msg.macroIdx | 0, +msg.value);
      } else if (msg.type === 'setSongTuning') {
        this.exports.dsp_set_song_tuning(this.ptr, +msg.detuneCents, msg.tuneDrums ? 1 : 0);
      } else if (msg.type === 'setStripMix') {
        this.exports.dsp_set_strip_mix(
          this.ptr,
          msg.trackIdx | 0,
          +msg.faderDb,
          +msg.pan,
          +msg.sendA,
          +msg.sendB,
          +msg.width,
          msg.mute ? 1 : 0,
          msg.solo ? 1 : 0,
        );
      } else if (msg.type === 'setStripEq') {
        this.exports.dsp_set_strip_eq(
          this.ptr,
          msg.trackIdx | 0,
          msg.bandIdx | 0,
          +msg.freq,
          +msg.gainDb,
          +msg.q,
        );
      } else if (msg.type === 'setStripColor') {
        this.exports.dsp_set_strip_color(
          this.ptr,
          msg.trackIdx | 0,
          msg.slotIdx | 0,
          msg.moduleId | 0,
          +msg.amount,
        );
      } else if (msg.type === 'setMasterMode') {
        this.exports.dsp_set_master_mode(this.ptr, msg.loudDemo ? 1 : 0, msg.bypassed ? 1 : 0);
        if (typeof msg.makeupDb === 'number') {
          this.exports.dsp_set_master_makeup(this.ptr, +msg.makeupDb, +(msg.ceilingDbtp ?? -1.0));
        }
      } else if (msg.type === 'loadConfig') {
        this.applyConfig(msg.config);
      } else if (msg.type === 'loadPlan') {
        this.commitBinaryPlan(new Uint8Array(msg.planBytes));
      } else if (msg.type === 'transport') {
        this.isTransportPlaying = Boolean(msg.playing);
        this.mode = 'song';
        this.exports.dsp_transport(
          this.ptr,
          msg.playing ? 1 : 0,
          typeof msg.seekSample === 'number' ? msg.seekSample | 0 : -1,
          (msg.loopStart | 0) >>> 0,
          (msg.loopEnd | 0) >>> 0,
          msg.looping ? 1 : 0,
        );
      } else if (msg.type === 'noteOn') {
        if (this.mode === 'idle') this.mode = 'synth';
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

  applyConfig(cfg) {
    if (!this.exports || !this.ptr || !cfg) return;
    const ex = this.exports;
    ex.dsp_set_quality(this.ptr, 0); // live mode (2x OS, low latency)
    ex.dsp_set_song_tuning(this.ptr, +(cfg.detuneCents || 0), cfg.tuneDrums ? 1 : 0);
    if (cfg.sends) {
      ex.dsp_set_sends(
        this.ptr,
        +cfg.sends.reverbDecayS,
        +cfg.sends.reverbDamp,
        +cfg.sends.delayBpm,
        +cfg.sends.delayBeats,
        +cfg.sends.delayFeedback,
      );
    }
    if (cfg.master) {
      ex.dsp_set_master_mode(this.ptr, cfg.master.loudDemo ? 1 : 0, cfg.master.bypassed ? 1 : 0);
      ex.dsp_set_master_makeup(this.ptr, +cfg.master.makeupDb, +cfg.master.ceilingDbtp);
    }
    if (Array.isArray(cfg.tracks)) {
      for (const tr of cfg.tracks) {
        const idx = tr.trackIdx | 0;
        ex.dsp_set_track_engine(this.ptr, idx, tr.engineKind | 0, (tr.seed || 42) >>> 0);
        if (Array.isArray(tr.macros)) {
          for (let m = 0; m < tr.macros.length; m += 1) {
            ex.dsp_set_track_macro(this.ptr, idx, m, +tr.macros[m]);
          }
        }
        if (Array.isArray(tr.eq)) {
          for (let b = 0; b < tr.eq.length; b += 1) {
            const band = tr.eq[b];
            ex.dsp_set_strip_eq(this.ptr, idx, b, +band.freq, +band.gainDb, +band.q);
          }
        }
        if (Array.isArray(tr.colorSlots)) {
          for (let s = 0; s < 3; s += 1) {
            ex.dsp_set_strip_color(this.ptr, idx, s, 0, 0);
          }
          for (const sl of tr.colorSlots) {
            ex.dsp_set_strip_color(this.ptr, idx, sl.slotIdx | 0, sl.moduleId | 0, +sl.amount);
          }
        }
        if (tr.comp) {
          ex.dsp_set_strip_comp(
            this.ptr,
            idx,
            tr.comp.enabled ? 1 : 0,
            +tr.comp.thresholdDb,
            +tr.comp.ratio,
            +tr.comp.attackMs,
            +tr.comp.releaseMs,
            tr.comp.scSrc | 0,
          );
        }
        ex.dsp_set_strip_mix(
          this.ptr,
          idx,
          +tr.faderDb,
          +tr.pan,
          +tr.sendA,
          +tr.sendB,
          +tr.width,
          tr.mute ? 1 : 0,
          tr.solo ? 1 : 0,
        );
      }
    }
    if (this.mode === 'idle') this.mode = 'song';
  }

  commitBinaryPlan(planBytes) {
    if (!this.exports || !this.ptr) return;
    const dstPtr = this.exports.dsp_alloc_plan_buf(this.ptr, planBytes.byteLength);
    const dst = new Uint8Array(this.exports.memory.buffer, dstPtr, planBytes.byteLength);
    dst.set(planBytes);
    this.planVersion += 1;
    this.exports.dsp_commit_plan(this.ptr, this.planVersion);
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
      let sumSq = 0;
      const scopeLen = Math.min(frames, this.scopeBuf.length);
      for (let i = 0; i < frames; i += 1) {
        const sl = srcL[i];
        const sr = srcR[i];
        const a = Math.max(Math.abs(sl), Math.abs(sr));
        if (a > peak) peak = a;
        sumSq += 0.5 * (sl * sl + sr * sr);
        if (i < scopeLen) this.scopeBuf[i] = sl;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, frames));
      const playheadSample = this.exports.dsp_get_playhead_sample(this.ptr);
      const mPtr = this.exports.dsp_meters_ptr(this.ptr);
      const meters = new Float32Array(this.exports.memory.buffer, mPtr, 6);
      this.port.postMessage({
        type: 'meter',
        peak,
        rms,
        playheadSample,
        lufsIntegrated: meters[0],
        lufsShortTerm: meters[1],
        truePeakDbtp: meters[2],
        scope: Array.from(this.scopeBuf),
      });
    }

    return true;
  }
}

registerProcessor('dsp-core-processor', DspCoreProcessor);

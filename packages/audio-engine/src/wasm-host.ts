import {
  assertDspExports,
  DSP_MAX_BLOCK_FRAMES,
  packBinaryRenderPlan,
  type BinaryPlanEvent,
  type EngineKindId,
  type RawDspExports,
} from '@y2k/contracts';

export interface StemRenderBlock {
  masterL: Float32Array;
  masterR: Float32Array;
  preL: Float32Array;
  preR: Float32Array;
  dryL: Float32Array[];
  dryR: Float32Array[];
  wetL: Float32Array[];
  wetR: Float32Array[];
}

export class DspWasmInstance {
  private readonly raw: RawDspExports;
  private ptr: number;
  private disposed = false;

  private constructor(raw: RawDspExports, ptr: number) {
    this.raw = raw;
    this.ptr = ptr;
  }

  static async fromBytes(
    wasmBytes: ArrayBuffer | Uint8Array,
    sampleRate: number,
    seed: number,
  ): Promise<DspWasmInstance> {
    const ab = new ArrayBuffer(wasmBytes.byteLength);
    const dst = new Uint8Array(ab);
    if (wasmBytes instanceof Uint8Array) {
      dst.set(wasmBytes);
    } else {
      dst.set(new Uint8Array(wasmBytes));
    }
    const result = await WebAssembly.instantiate(ab, {});
    const raw = assertDspExports(result.instance.exports);
    const seedLo = seed >>> 0;
    const seedHi = 0;
    const ptr = raw.dsp_create(sampleRate, seedLo, seedHi);
    if (ptr === 0) {
      throw new Error('dsp_create returned null pointer');
    }
    return new DspWasmInstance(raw, ptr);
  }

  setSine(freqHz: number, gain: number): void {
    this.ensureAlive();
    this.raw.dsp_set_sine(this.ptr, freqHz, gain);
  }

  setTrackEngine(trackIdx: number, engineKind: EngineKindId, seed: number): void {
    this.ensureAlive();
    this.raw.dsp_set_track_engine(this.ptr, trackIdx, engineKind, seed >>> 0);
  }

  setTrackMacro(trackIdx: number, macroIdx: number, value: number): void {
    this.ensureAlive();
    this.raw.dsp_set_track_macro(this.ptr, trackIdx, macroIdx, value);
  }

  setTrackLayerMask(trackIdx: number, mask: number): void {
    this.ensureAlive();
    this.raw.dsp_set_track_layer_mask(this.ptr, trackIdx, mask);
  }

  setQuality(hq: boolean): void {
    this.ensureAlive();
    this.raw.dsp_set_quality(this.ptr, hq ? 1 : 0);
  }

  setSongTuning(detuneCents: number, tuneDrums = false): void {
    this.ensureAlive();
    this.raw.dsp_set_song_tuning(this.ptr, detuneCents, tuneDrums ? 1 : 0);
  }

  setStripMix(
    trackIdx: number,
    faderDb: number,
    pan: number,
    sendA: number,
    sendB: number,
    width: number,
    mute: boolean,
    solo: boolean,
  ): void {
    this.ensureAlive();
    this.raw.dsp_set_strip_mix(
      this.ptr,
      trackIdx,
      faderDb,
      pan,
      sendA,
      sendB,
      width,
      mute ? 1 : 0,
      solo ? 1 : 0,
    );
  }

  setStripEq(trackIdx: number, bandIdx: number, freq: number, gainDb: number, q: number): void {
    this.ensureAlive();
    this.raw.dsp_set_strip_eq(this.ptr, trackIdx, bandIdx, freq, gainDb, q);
  }

  setStripComp(
    trackIdx: number,
    enabled: boolean,
    thresholdDb: number,
    ratio: number,
    attackMs: number,
    releaseMs: number,
    scSrc = -1,
  ): void {
    this.ensureAlive();
    this.raw.dsp_set_strip_comp(
      this.ptr,
      trackIdx,
      enabled ? 1 : 0,
      thresholdDb,
      ratio,
      attackMs,
      releaseMs,
      scSrc,
    );
  }

  setStripColor(trackIdx: number, slotIdx: number, moduleId: number, amount: number): void {
    this.ensureAlive();
    this.raw.dsp_set_strip_color(this.ptr, trackIdx, slotIdx, moduleId, amount);
  }

  setSends(
    reverbDecayS: number,
    reverbDamp: number,
    delayBpm: number,
    delayBeats: number,
    delayFeedback: number,
  ): void {
    this.ensureAlive();
    this.raw.dsp_set_sends(
      this.ptr,
      reverbDecayS,
      reverbDamp,
      delayBpm,
      delayBeats,
      delayFeedback,
    );
  }

  setMasterMode(loudDemo: boolean, bypassed = false): void {
    this.ensureAlive();
    this.raw.dsp_set_master_mode(this.ptr, loudDemo ? 1 : 0, bypassed ? 1 : 0);
  }

  setMasterMakeup(makeupDb: number, ceilingDbtp: number): void {
    this.ensureAlive();
    this.raw.dsp_set_master_makeup(this.ptr, makeupDb, ceilingDbtp);
  }

  enableStemTap(enable: boolean): void {
    this.ensureAlive();
    this.raw.dsp_enable_stem_tap(this.ptr, enable ? 1 : 0);
  }

  loadPlan(events: readonly BinaryPlanEvent[], version = 1): void {
    this.ensureAlive();
    const packed = packBinaryRenderPlan(events);
    const dstPtr = this.raw.dsp_alloc_plan_buf(this.ptr, packed.byteLength);
    if (packed.byteLength > 0 && dstPtr !== 0) {
      new Uint8Array(this.raw.memory.buffer, dstPtr, packed.byteLength).set(packed);
    }
    this.raw.dsp_commit_plan(this.ptr, version);
  }

  setTransport(
    playing: boolean,
    seekSample = -1,
    loopStart = 0,
    loopEnd = 0,
    looping = false,
  ): void {
    this.ensureAlive();
    this.raw.dsp_transport(
      this.ptr,
      playing ? 1 : 0,
      seekSample,
      loopStart,
      loopEnd,
      looping ? 1 : 0,
    );
  }

  getPlayheadSample(): number {
    this.ensureAlive();
    return this.raw.dsp_get_playhead_sample(this.ptr) >>> 0;
  }

  noteOn(
    trackIdx: number,
    midiNote: number,
    velocity: number,
    fineTuneCents = 0,
    pan = 0,
  ): void {
    this.ensureAlive();
    this.raw.dsp_note_on(this.ptr, trackIdx, midiNote, velocity, fineTuneCents, pan);
  }

  noteOff(trackIdx: number, midiNote: number): void {
    this.ensureAlive();
    this.raw.dsp_note_off(this.ptr, trackIdx, midiNote);
  }

  renderSine(totalFrames: number, blockSize = 128): { left: Float32Array; right: Float32Array } {
    return this.renderLoop(totalFrames, blockSize, (n) => this.raw.dsp_process_sine(this.ptr, n));
  }

  renderTrack(
    trackIdx: number,
    totalFrames: number,
    blockSize = 128,
  ): { left: Float32Array; right: Float32Array } {
    return this.renderLoop(totalFrames, blockSize, (n) =>
      this.raw.dsp_process_track(this.ptr, trackIdx, n),
    );
  }

  renderAll(totalFrames: number, blockSize = 128): { left: Float32Array; right: Float32Array } {
    return this.renderLoop(totalFrames, blockSize, (n) => this.raw.dsp_process_all(this.ptr, n));
  }

  /**
   * Single-pass simultaneous block processor returning Master + Pre-Master + 16 Dry + 16 Wet (PERF-03).
   */
  processStemsChunk(frames: number): StemRenderBlock {
    this.ensureAlive();
    const n = Math.min(Math.max(1, frames), DSP_MAX_BLOCK_FRAMES);
    this.raw.dsp_process_all(this.ptr, n);
    const buf = this.raw.memory.buffer;
    const copy = (ptr: number) => new Float32Array(new Float32Array(buf, ptr, n));
    const dryL: Float32Array[] = [];
    const dryR: Float32Array[] = [];
    const wetL: Float32Array[] = [];
    const wetR: Float32Array[] = [];
    for (let t = 0; t < 16; t += 1) {
      dryL.push(copy(this.raw.dsp_dry_l_ptr(this.ptr, t)));
      dryR.push(copy(this.raw.dsp_dry_r_ptr(this.ptr, t)));
      wetL.push(copy(this.raw.dsp_wet_l_ptr(this.ptr, t)));
      wetR.push(copy(this.raw.dsp_wet_r_ptr(this.ptr, t)));
    }
    return {
      masterL: copy(this.raw.dsp_out_l_ptr(this.ptr)),
      masterR: copy(this.raw.dsp_out_r_ptr(this.ptr)),
      preL: copy(this.raw.dsp_pre_l_ptr(this.ptr)),
      preR: copy(this.raw.dsp_pre_r_ptr(this.ptr)),
      dryL,
      dryR,
      wetL,
      wetR,
    };
  }

  getMeters(): Float32Array {
    this.ensureAlive();
    const ptr = this.raw.dsp_meters_ptr(this.ptr);
    return new Float32Array(new Float32Array(this.raw.memory.buffer, ptr, 64));
  }

  private renderLoop(
    totalFrames: number,
    blockSize: number,
    stepFn: (frames: number) => void,
  ): { left: Float32Array; right: Float32Array } {
    this.ensureAlive();
    const step = Math.min(Math.max(1, blockSize), DSP_MAX_BLOCK_FRAMES);
    const left = new Float32Array(totalFrames);
    const right = new Float32Array(totalFrames);
    const lPtr = this.raw.dsp_out_l_ptr(this.ptr);
    const rPtr = this.raw.dsp_out_r_ptr(this.ptr);

    let offset = 0;
    while (offset < totalFrames) {
      const n = Math.min(step, totalFrames - offset);
      stepFn(n);
      const memBuf = this.raw.memory.buffer;
      const srcL = new Float32Array(memBuf, lPtr, n);
      const srcR = new Float32Array(memBuf, rPtr, n);
      left.set(srcL, offset);
      right.set(srcR, offset);
      offset += n;
    }

    return { left, right };
  }

  nextRand(): number {
    this.ensureAlive();
    return this.raw.dsp_next_rand(this.ptr) >>> 0;
  }

  dispose(): void {
    if (!this.disposed) {
      this.raw.dsp_destroy(this.ptr);
      this.ptr = 0;
      this.disposed = true;
    }
  }

  private ensureAlive(): void {
    if (this.disposed || this.ptr === 0) {
      throw new Error('DspWasmInstance has been disposed');
    }
  }
}

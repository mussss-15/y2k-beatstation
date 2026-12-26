import {
  assertDspExports,
  DSP_MAX_BLOCK_FRAMES,
  type EngineKindId,
  type RawDspExports,
} from '@y2k/contracts';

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

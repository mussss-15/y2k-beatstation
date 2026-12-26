import { assertDspExports, DSP_MAX_BLOCK_FRAMES, type RawDspExports } from '@y2k/contracts';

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

  renderSine(totalFrames: number, blockSize = 128): { left: Float32Array; right: Float32Array } {
    this.ensureAlive();
    const step = Math.min(Math.max(1, blockSize), DSP_MAX_BLOCK_FRAMES);
    const left = new Float32Array(totalFrames);
    const right = new Float32Array(totalFrames);
    const lPtr = this.raw.dsp_out_l_ptr(this.ptr);
    const rPtr = this.raw.dsp_out_r_ptr(this.ptr);

    let offset = 0;
    while (offset < totalFrames) {
      const n = Math.min(step, totalFrames - offset);
      this.raw.dsp_process_sine(this.ptr, n);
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

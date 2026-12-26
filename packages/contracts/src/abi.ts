/**
 * Shared ABI constants between TypeScript and Rust `crates/dsp-core` (ARC-01, ARC-02).
 */
export const DSP_ABI_VERSION = 1 as const;
export const DSP_MAX_BLOCK_FRAMES = 1024 as const;
export const DSP_WORKLET_QUANTUM = 128 as const;
export const DSP_DEFAULT_SAMPLE_RATE = 48_000 as const;

export interface RawDspExports {
  memory: WebAssembly.Memory;
  dsp_abi_version(): number;
  dsp_create(sampleRate: number, seedLo: number, seedHi: number): number;
  dsp_destroy(ptr: number): void;
  dsp_set_sine(ptr: number, freqHz: number, gain: number): void;
  dsp_process_sine(ptr: number, frames: number): void;
  dsp_out_l_ptr(ptr: number): number;
  dsp_out_r_ptr(ptr: number): number;
  dsp_next_rand(ptr: number): number;
}

export function assertDspExports(exports: WebAssembly.Exports): RawDspExports {
  const required = [
    'memory',
    'dsp_abi_version',
    'dsp_create',
    'dsp_destroy',
    'dsp_set_sine',
    'dsp_process_sine',
    'dsp_out_l_ptr',
    'dsp_out_r_ptr',
    'dsp_next_rand',
  ] as const;
  for (const key of required) {
    if (!(key in exports)) {
      throw new Error(`DSP WASM missing required export: ${key}`);
    }
  }
  const raw = exports as unknown as RawDspExports;
  const ver = raw.dsp_abi_version();
  if (ver !== DSP_ABI_VERSION) {
    throw new Error(`DSP WASM ABI mismatch: expected ${DSP_ABI_VERSION}, got ${ver}`);
  }
  return raw;
}

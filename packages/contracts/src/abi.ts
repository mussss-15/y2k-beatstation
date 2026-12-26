/**
 * Shared ABI constants between TypeScript and Rust `crates/dsp-core` (ARC-01, ARC-02).
 */
export const DSP_ABI_VERSION = 1 as const;
export const DSP_MAX_BLOCK_FRAMES = 1024 as const;
export const DSP_WORKLET_QUANTUM = 128 as const;
export const DSP_DEFAULT_SAMPLE_RATE = 48_000 as const;

export const ENGINE_KIND = {
  VintageEp: 0,
  GFunkLead: 1,
  PluckClav: 2,
  BalladStrings: 3,
  AnalogBass: 4,
  ProDrums: 5,
} as const;

export type EngineKindId = (typeof ENGINE_KIND)[keyof typeof ENGINE_KIND];

export interface RawDspExports {
  memory: WebAssembly.Memory;
  dsp_abi_version(): number;
  dsp_create(sampleRate: number, seedLo: number, seedHi: number): number;
  dsp_destroy(ptr: number): void;
  dsp_set_sine(ptr: number, freqHz: number, gain: number): void;
  dsp_process_sine(ptr: number, frames: number): void;
  dsp_set_track_engine(ptr: number, trackIdx: number, engineKind: number, seed: number): void;
  dsp_set_track_macro(ptr: number, trackIdx: number, macroIdx: number, value: number): void;
  dsp_set_track_layer_mask(ptr: number, trackIdx: number, mask: number): void;
  dsp_set_quality(ptr: number, hq: number): void;
  dsp_set_song_tuning(ptr: number, detuneCents: number, tuneDrums: number): void;
  dsp_note_on(
    ptr: number,
    trackIdx: number,
    midiNote: number,
    velocity: number,
    fineTuneCents: number,
    pan: number,
  ): void;
  dsp_note_off(ptr: number, trackIdx: number, midiNote: number): void;
  dsp_process_track(ptr: number, trackIdx: number, frames: number): void;
  dsp_process_all(ptr: number, frames: number): void;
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
    'dsp_set_track_engine',
    'dsp_set_track_macro',
    'dsp_set_track_layer_mask',
    'dsp_set_quality',
    'dsp_set_song_tuning',
    'dsp_note_on',
    'dsp_note_off',
    'dsp_process_track',
    'dsp_process_all',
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

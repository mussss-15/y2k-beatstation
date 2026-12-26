/**
 * Shared ABI constants between TypeScript and Rust `crates/dsp-core` (ARC-01, ARC-02).
 */
export const DSP_ABI_VERSION = 1 as const;
export const DSP_MAX_BLOCK_FRAMES = 1024 as const;
export const DSP_WORKLET_QUANTUM = 128 as const;
export const DSP_DEFAULT_SAMPLE_RATE = 48_000 as const;
export const PLAN_EVENT_STRIDE_BYTES = 16 as const;

export const ENGINE_KIND = {
  VintageEp: 0,
  GFunkLead: 1,
  PluckClav: 2,
  BalladStrings: 3,
  AnalogBass: 4,
  ProDrums: 5,
} as const;

export type EngineKindId = (typeof ENGINE_KIND)[keyof typeof ENGINE_KIND];

export interface BinaryPlanEvent {
  sampleOffset: number;
  trackIdx: number; // 0..15
  kind: 0 | 1 | 2;  // 0=noteOff, 1=noteOn, 2=setMacro
  data1: number;    // midiNote or macroIdx
  data2: number;    // velocity or 0
  val1?: number;    // fineTuneCents or macroValue
  val2?: number;    // pan
}

/**
 * Packs sorted sample-accurate sequencer events into a transferable binary RenderPlan (ARC-07).
 */
export function packBinaryRenderPlan(events: readonly BinaryPlanEvent[]): Uint8Array {
  const sorted = [...events].sort((a, b) => a.sampleOffset - b.sampleOffset);
  const out = new Uint8Array(sorted.length * PLAN_EVENT_STRIDE_BYTES);
  const view = new DataView(out.buffer);
  for (let i = 0; i < sorted.length; i += 1) {
    const ev = sorted[i];
    if (!ev) continue;
    const off = i * PLAN_EVENT_STRIDE_BYTES;
    view.setUint32(off, Math.max(0, Math.round(ev.sampleOffset)) >>> 0, true);
    out[off + 4] = ev.trackIdx & 0x0f;
    out[off + 5] = ev.kind;
    out[off + 6] = ev.data1 & 0x7f;
    out[off + 7] = ev.data2 & 0x7f;
    view.setFloat32(off + 8, ev.val1 ?? 0, true);
    view.setFloat32(off + 12, ev.val2 ?? 0, true);
  }
  return out;
}

export interface WasmMemoryLike {
  readonly buffer: ArrayBufferLike;
}

export type WasmExportsLike = Record<string, unknown>;

export interface RawDspExports {
  memory: WasmMemoryLike;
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
  dsp_set_strip_mix(
    ptr: number,
    trackIdx: number,
    faderDb: number,
    pan: number,
    sendA: number,
    sendB: number,
    width: number,
    mute: number,
    solo: number,
  ): void;
  dsp_set_strip_eq(
    ptr: number,
    trackIdx: number,
    bandIdx: number,
    freq: number,
    gainDb: number,
    q: number,
  ): void;
  dsp_set_strip_comp(
    ptr: number,
    trackIdx: number,
    enabled: number,
    thresholdDb: number,
    ratio: number,
    attackMs: number,
    releaseMs: number,
    scSrc: number,
  ): void;
  dsp_set_strip_color(
    ptr: number,
    trackIdx: number,
    slotIdx: number,
    moduleId: number,
    amount: number,
  ): void;
  dsp_set_sends(
    ptr: number,
    reverbDecayS: number,
    reverbDamp: number,
    delayBpm: number,
    delayBeats: number,
    delayFeedback: number,
  ): void;
  dsp_set_master_mode(ptr: number, loudDemo: number, bypassed: number): void;
  dsp_set_master_makeup(ptr: number, makeupDb: number, ceilingDbtp: number): void;
  dsp_enable_stem_tap(ptr: number, enable: number): void;
  dsp_alloc_plan_buf(ptr: number, byteLen: number): number;
  dsp_commit_plan(ptr: number, version: number): void;
  dsp_transport(
    ptr: number,
    playing: number,
    seekSample: number,
    loopStart: number,
    loopEnd: number,
    looping: number,
  ): void;
  dsp_get_playhead_sample(ptr: number): number;
  dsp_process_track(ptr: number, trackIdx: number, frames: number): void;
  dsp_process_all(ptr: number, frames: number): void;
  dsp_out_l_ptr(ptr: number): number;
  dsp_out_r_ptr(ptr: number): number;
  dsp_pre_l_ptr(ptr: number): number;
  dsp_pre_r_ptr(ptr: number): number;
  dsp_dry_l_ptr(ptr: number, trackIdx: number): number;
  dsp_dry_r_ptr(ptr: number, trackIdx: number): number;
  dsp_wet_l_ptr(ptr: number, trackIdx: number): number;
  dsp_wet_r_ptr(ptr: number, trackIdx: number): number;
  dsp_meters_ptr(ptr: number): number;
  dsp_next_rand(ptr: number): number;
}

export function assertDspExports(exports: WasmExportsLike): RawDspExports {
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
    'dsp_set_strip_mix',
    'dsp_set_strip_eq',
    'dsp_set_strip_comp',
    'dsp_set_strip_color',
    'dsp_set_sends',
    'dsp_set_master_mode',
    'dsp_set_master_makeup',
    'dsp_enable_stem_tap',
    'dsp_alloc_plan_buf',
    'dsp_commit_plan',
    'dsp_transport',
    'dsp_get_playhead_sample',
    'dsp_process_track',
    'dsp_process_all',
    'dsp_out_l_ptr',
    'dsp_out_r_ptr',
    'dsp_pre_l_ptr',
    'dsp_pre_r_ptr',
    'dsp_dry_l_ptr',
    'dsp_dry_r_ptr',
    'dsp_wet_l_ptr',
    'dsp_wet_r_ptr',
    'dsp_meters_ptr',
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

# Architecture: `y2k-beatstation` (`M0-05`)

## 1. Core Architectural Principle: One DSP Core, Three Runtimes (`ARC-01`..`ARC-05`)

`crates/dsp-core` compiles once to a single `wasm32-unknown-unknown` SIMD binary (`dsp_core.wasm`) with raw `extern "C"` exports (no `wasm-bindgen`, no `TextDecoder` dependency). The exact same `.wasm` bytes run in:

1. **AudioWorklet (`apps/web/public/worklet/dsp-processor.js`)**: Real-time 128-frame live playback with zero allocation in `process()`, receiving raw `.wasm` `ArrayBuffer` bytes via `postMessage`.
2. **Web Worker (`apps/web/src/workers/*`)**: Offline HQ rendering, freeze/bounce, and single-pass multi-stem streaming export into OPFS.
3. **Node.js (`qa/audio-gate.mjs`, Vitest)**: Deterministic QA gate, negative controls, ablation testing, golden hashes, and RTF benchmarks.

Determinism (`ARC-05`) is guaranteed by:
- Identical PCG32 PRNG (`crates/dsp-core::rng::Pcg32` and `packages/music-engine/src/rng.ts`).
- Self-contained polynomial math compiled inside WASM (no host `Math.sin`/`libm` drift, no relaxed SIMD).
- Sample-accurate internal sequencer executing binary `RenderPlan` events inside the WASM engine (`ARC-06`, `ARC-07`).

---

## 2. Thread & Data Flow Diagram (`ARC-06`..`ARC-11`)

```mermaid
flowchart LR
  UI["Main Thread (React + Canvas UI)"] -->|"Binary RenderPlan (Transferable)"| AW["AudioWorklet (dsp_core.wasm LIVE)"]
  UI -->|"Batched Param Updates (<=60 Hz)"| AW
  AW -->|"Metering 30 Hz (MessagePort pool)"| UI
  UI -->|"Song Gen Request"| MW["Music Engine Worker (Pure TS)"]
  MW -->|"ProjectV1 + Notes"| UI
  UI -->|"Export Request"| EW["Export Worker Pool (dsp_core.wasm HQ)"]
  EW -->|"Streaming 16 Wet + 16 Dry + Master"| OPFS["OPFS SyncAccessHandle"]
  OPFS -->|"ZIP64 STORE Stream -> File"| UI
  UI -->|"Reference Audio"| ANW["Analyzer Worker (Local Only)"]
  ANW -->|"BPM/Key/Tuning/Structure"| UI
```

- **No COOP/COEP dependency (`ARC-09`)**: Works on GitHub Pages without `SharedArrayBuffer`. Metering uses reusable `Float32Array` buffers over `MessagePort` at 30 Hz; SAB is strictly optional when `crossOriginIsolated === true`.
- **Render Worker Pool (`ARC-11`)**: Caps concurrency at `min(4, hardwareConcurrency)` on desktop and `1..2` on mobile based on `deviceMemory` and `hardwareConcurrency`.

---

## 3. WASM Raw C ABI (`packages/contracts/src/abi.ts` <-> `crates/dsp-core/src/lib.rs`)

| Export | Signature | Purpose |
|---|---|---|
| `memory` | `WebAssembly.Memory` | Shared linear memory for zero-copy float32 PCM buffers and binary RenderPlan upload |
| `dsp_abi_version` | `() -> u32` | Contract version guard (currently `1`) |
| `dsp_create` | `(sample_rate: f32, seed_lo: u32, seed_hi: u32) -> *mut DspEngine` | Allocates engine state outside audio callback |
| `dsp_destroy` | `(ptr: *mut DspEngine)` | Frees engine state |
| `dsp_set_sine` | `(ptr, freq_hz: f32, gain: f32)` | M0 Spike A tone configuration |
| `dsp_process_sine` | `(ptr, frames: u32)` | M0 Spike A zero-alloc block processor |
| `dsp_out_l_ptr` / `dsp_out_r_ptr` | `(ptr) -> *const f32` | Pointers to stereo output buffers (`MAX_BLOCK_FRAMES = 1024`) |
| `dsp_next_rand` | `(ptr) -> u32` | Exposes internal PCG32 for cross-language determinism tests |

*M1–M3 extend this ABI monotonically with `dsp_load_plan`, `dsp_set_param`, `dsp_trigger_note`, `dsp_process_mix`, `dsp_render_stems_block`, `dsp_upload_sample`, `dsp_upload_ir`, and `dsp_get_meters`.*

---

## 4. Project Format & Migrations (`ARC-12`)

- Canonical schema lives in `packages/contracts/src/project.ts` (`ProjectV1Schema`, `schemaVersion: 1`).
- Every persisted `.y2kproj.json`, IndexedDB auto-save, and `.y2kpack` manifest passes through `parseAndMigrateProject()`, which:
  1. Upgrades older `schemaVersion` payloads sequentially (`0 -> 1`).
  2. Rejects unsupported future versions or corrupt JSON with typed `ProjectLoadError` containing a Thai user-facing message (`userMessageTh`).
- Binary audio assets (user `.wav`/`.sf2` files and recorded vocal guides) live in OPFS keyed by SHA-256 content hash, never inline in IndexedDB JSON.

---

## 5. Monorepo Package Boundaries (`§3.2`)

| Path | Responsibility | Constraints |
|---|---|---|
| `crates/dsp-core` | Rust DSP: oscillators, filters, 6 synths, sampler voices, 16-track mixer, master, meters | Zero alloc in `process()`, no `wasm-bindgen`, deterministic |
| `packages/contracts` | Shared types, Zod schemas, WASM ABI, 16-track specs, migrations | Zero runtime DOM dependency |
| `packages/audio-engine` | WASM host, Worklet/Worker bridge, SF2 parser, WAV I/O, procedural IR | Strict TS |
| `packages/music-engine` | Harmony, voicing DP, melody motifs, bass, drums, MPC swing, Genre DNA, arrangement | Pure TS (`lib: ["ES2022"]`), zero DOM |
| `packages/analyzer` | Onset BPM, tuned chroma key, cents offset, self-similarity structure, BS.1770 LUFS | Local Worker-safe, zero network |
| `packages/exporter` | Single-pass stem tapper, sinc resampler, TPDF dither, ZIP64 STORE, SMF Type-1, HTML sheet | Streaming, bounded RAM (<= 350 MB) |
| `packages/presets` | 12 song templates, 36 instruments, 8 drum kits, 16 FX/master, 24 fills | Verified separation (`PRE-05`) & loudness parity (`PRE-06`) |
| `packages/ui-kit` | "Kati & Lukchup" tokens, Knob, Fader, Pad, StepCell, Sheet, Meter, EQ curve | >= 44px touch targets, verified WCAG contrast |
| `apps/web` | React + Vite PWA under `/y2k-beatstation/`, 5 views, Sound Lab, `/ui`, `/bench`, `/listen` | Hash routing, offline SW, CSP meta |

---

## 6. Milestone REQ Breakdown

| Milestone | Scope | Key REQ-IDs |
|---|---|---|
| **M0** | Monorepo, CI, Pages, Architecture, Traceability, Spikes A/B/C | `GIT-01..06`, `ARC-01..05`, `ARC-12`, `M0-01..06` |
| **M1** | DSP building blocks, 6 multi-layer synth engines, Sound Lab, ablation tests | `DSP-01..06`, `SYN-01..08`, `ARC-06..10` |
| **M2** | Custom SF2.04 parser, fuzzing, WAV/Chopper, WSOLA/PV, Procedural IR, Micro-tuning | `SMP-01..11` |
| **M3** | 16-track locked channel strip, Sidechain, Color Rack, Sends, Master + BS.1770, Mix Doctor | `MIX-01..08`, `MST-01..06` |
| **M4** | Harmony DP, Motifs, Vocal Pocket, Bass/Drums/Groove, Genre DNA, 88/64-bar Arrangement, 12 Templates | `HAR-01..05`, `MEL-01..03`, `BAS-01`, `DRM-01`, `GRV-01..03`, `GEN-01..03`, `ARR-01..06` |
| **M5** | 12/36/8/16/24 Presets, z-score separation (`PRE-05`), loudness match (`PRE-06`), 2-pass sound design loop | `PRE-01..07` |
| **M6** | Kati & Lukchup UI Kit, self-hosted Thai fonts, `/ui`, mobile-first 390x844 shell, iOS audio, PWA | `UI-01..05`, `MOB-01..11` |
| **M7** | 5 Views (Beat/Arrange/Notes/Mix/Listen), 13 beat-making tools, Undo/Redo 200+, Auto-save, `.y2kpack` | `VIEW-01..05`, `TOOL-01..13`, `PRJ-01..04`, `ARC-11` |
| **M8** | Local Reference Analyzer (BPM, Key, Cents, Structure, Apply DNA, 60-song accuracy table) | `ANA-01..07` |
| **M9** | Streaming OPFS Export Suite (6 packs, Null test <= -80 dBFS, 48->44.1 sinc + TPDF, SMF+RPN, HTML Sheet) | `EXP-01..08`, `MID-01..04`, `SHT-01..03` |
| **M10** | Full Audio QA Gate + Negative Controls + Cross-tool checks + 5-profile E2E + UI review + Docs + Live Pages check | `QA-01..13`, `E2E-01..07`, `SEC-01..02`, `EAR-01..03`, `DOC-01..03`, `PERF-01..13` |
| **Loops** | Measured optimization loops L1–L7 | `LOOP-01..02` |

# Architecture Decision Records (ADRs)

## ADR-001: DSP Core Language and WASM ABI (`ARC-01`, `ARC-02`, `ARC-03`)
- **Problem**: The DSP engine must run identically (bit-exact deterministic PCM hash) across three environments: `AudioWorklet`, `Web Worker`, and `Node.js` QA, without requiring `TextDecoder` or `SharedArrayBuffer` in AudioWorklet or Safari.
- **Options**:
  1. Rust compiled to `wasm32-unknown-unknown` with `simd128` and raw `extern "C"` exports (no `wasm-bindgen`).
  2. AssemblyScript compiled to WASM.
  3. Pure TypeScript over typed arrays.
- **Chosen**: Option 1 — Rust (`crates/dsp-core`) targeting `wasm32-unknown-unknown` with `+simd128` (`-C target-feature=+simd128`), `opt-level=3`, `lto="fat"`, `codegen-units=1`, `panic="abort"`, post-processed with `wasm-opt -O3`, exporting raw `extern "C"` functions and linear memory.
- **Rationale**: `rustup target add wasm32-unknown-unknown` and `binaryen` (`wasm-opt`) installed cleanly in this environment. Raw `extern "C"` avoids `wasm-bindgen`'s `TextDecoder` dependency inside `AudioWorkletGlobalScope`. Sending raw `.wasm` `ArrayBuffer` bytes into worklets/workers works reliably in both Chromium and WebKit/Safari.
- **Accepted Trade-offs**: Manual ABI struct packing / pointer offsets between TS and Rust (`packages/contracts/src/abi.ts` <-> `crates/dsp-core/src/abi.rs`), mitigated by automated ABI contract tests.

## ADR-002: T02 Template Lead Instrument Override
- **Problem**: User explicitly requested: "T02 ใช้ strings นำแบบ 90s ballad" while SPEC defines T02 (`Skytrain 2003`) as R&B in F# major at 95 BPM.
- **Options**:
  1. Keep T02 with a standard R&B bell/synth lead.
  2. Keep T02's exact SPEC chord progression, key (F# major), BPM (95), swing (54%), and drum grid, while assigning the primary melodic lead role to `BalladStringsPadEngine` ("90s Velvet Strings" / "Solo Bow") with 90s ballad phrasing.
- **Chosen**: Option 2.
- **Rationale**: Preserves 100% of SPEC's harmonic/rhythmic constraints for T02 while directly honoring the user's musical direction.
- **Accepted Trade-offs**: T02 has a lusher string-led top line than T01/T03, which also increases timbral variety across the R&B templates.

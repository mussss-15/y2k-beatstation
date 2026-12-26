# Project State (`y2k-beatstation`)

- **Current Milestone**: M1 Complete -> Starting M2 (Sampler, SF2.04 Parser, Procedural IR, Micro-tuning)
- **Active Branch**: `feat/v1`
- **Draft PR**: https://github.com/mussss-15/y2k-beatstation/pull/1
- **Live GitHub Pages**: https://mussss-15.github.io/y2k-beatstation/ (verified HTTP 200 + `application/wasm`)
- **In Progress**:
  - Committing & pushing M1 DSP Core + 6 Synth Engines + Sound Lab
  - Starting M2 (`SMP-01`..`SMP-11`)
- **Next 3 Tasks**:
  1. M2.1: Custom TypeScript SF2.04 parser + partial `File.slice()` loader + 500-case fuzz suite (`SMP-01`..`SMP-04`)
  2. M2.2: WAV/SMPL/CUE reader, Sample Chopper (spectral flux transient + zero-crossing), WSOLA/Phase Vocoder time-stretch/pitch-shift, Vintage 12/16-bit sampler (`SMP-05`..`SMP-09`)
  3. M2.3: Procedural IR generator (Room, Warm Plate, 90s Hall, Vintage Spring, Dark Chamber with Schroeder RT60 ±10% & ±0.5 dB energy normalization) + Micro-tuning A4 −50c = 427.47 Hz verification (`SMP-10`, `SMP-11`)
- **Upcoming M4–M5 Reference Notes**:
  - T02 (`Skytrain 2003`): strings-led 90s ballad lead (`ADR-002`)
  - T01 (`Siam Velvet`): add 64-bar short arrangement option alongside 88-bar structure per `docs/REFERENCE_T01.md` (`ARR-03`, `ARR-04`, `MEL-03`)
- **Commands Run & Results**:
  - `pnpm verify` (11 Rust tests, 13 Vitest tests, 8-pkg typecheck, lint, nostub, trace, wasm 115 KB, web build): PASS
  - `pnpm size-limit` (JS 86.8 kB gzip, WASM 37.08 kB brotli): PASS
  - `pnpm bench` (6-engine combined LIVE RTF = 0.0834 <= 0.15): PASS
  - GitHub Actions CI + Pages deploy (`51983342131`, `51983344106`) + live curl `GIT-06`: PASS
- **Open Issues / Blockers**: None

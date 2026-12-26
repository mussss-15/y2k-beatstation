# Project State (`y2k-beatstation`)

- **Current Milestone**: M0 Complete (pending CI + live Pages URL check `GIT-06`) -> Transitioning to M1
- **Active Branch**: `feat/v1`
- **Draft PR**: https://github.com/mussss-15/y2k-beatstation/pull/1
- **GitHub Pages Target**: https://mussss-15.github.io/y2k-beatstation/
- **In Progress**:
  - Pushing M0 foundation + Spikes A/B/C + CI workflow to `feat/v1`
  - Verifying GitHub Actions CI green + live Pages deployment (`GIT-06`)
- **Next 3 Tasks**:
  1. Verify M0 CI run & live Pages URL (`GIT-06`), append SHA/output to `docs/EVIDENCE/M0.md`
  2. M1.1: Implement DSP building blocks in `crates/dsp-core` (`DSP-01`..`DSP-06`: band-limited osc, AHDSR, ZDF SVF + 4-pole ladder, 2x/8x oversampled nonlinear, LFO + 8-slot mod matrix, voice manager)
  3. M1.2: Implement 6 multi-layer synth engines (`SYN-01`..`SYN-06`) + ablation tests + `docs/SOUND_DESIGN.md` + Sound Lab (`SYN-07`, `SYN-08`)
- **Upcoming M4–M5 Reference Notes**:
  - T02 (`Skytrain 2003`): strings-led 90s ballad lead (`ADR-002`)
  - T01 (`Siam Velvet`): add 64-bar short arrangement option alongside 88-bar structure per `docs/REFERENCE_T01.md` (`ARR-03`, `ARR-04`, `MEL-03`)
- **Commands Run & Results**:
  - `pnpm verify` (trace 195 REQs, nostub, lint, typecheck 8 pkgs, rust 3 tests, wasm 13.99 KB, vitest 7 tests, web build): PASS
  - `pnpm size-limit` (JS 84.67 kB gzip / 220 kB, WASM 6.11 kB brotli / 450 kB): PASS
  - `pnpm qa:audio` + `pnpm bench` (RTF=0.00046): PASS
  - `pnpm qa:e2e` (10/10 PASS — Spike A Node=Worker=Worklet Chromium+WebKit, Spike B 1.5 GB OPFS in 7.68s): PASS
- **Open Issues / Blockers**: None

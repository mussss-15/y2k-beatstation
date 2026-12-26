# Project State (`y2k-beatstation`)

- **Current Milestone**: M2 Complete -> Starting M3 (16-Track Mixer, Sidechain, Color Rack, Master Chain & BS.1770)
- **Active Branch**: `feat/v1`
- **Draft PR**: https://github.com/mussss-15/y2k-beatstation/pull/1
- **Live GitHub Pages**: https://mussss-15.github.io/y2k-beatstation/
- **In Progress**:
  - Committing & pushing M2 (`SMP-01`..`SMP-11`)
  - Starting M3 (`MIX-01`..`MIX-08`, `MST-01`..`MST-06`, `ARC-06`, `ARC-07`)
- **Next 3 Tasks**:
  1. M3.1: Rust `crates/dsp-core` 16-track locked channel strip (`MIX-01`..`MIX-08`: 4-band EQ, log-domain compressor + real sidechain, reorderable Color Rack, linear Send A/B reverb & synced delay, PDC, groups, meters)
  2. M3.2: Master chain (`MST-01`..`MST-06`: EQ, Glue Comp, Tape, M/S Imager, 4x oversampled True-Peak Limiter −1.0 dBTP, ITU-R BS.1770 LUFS meter verified against `ffmpeg ebur128` ±0.2 LU, Vocal-Ready/Loud Demo, loudness-matched A/B, Thai Mix Doctor)
  3. M3.3: Sample-accurate binary `RenderPlan` sequencer in core (`ARC-06`, `ARC-07`), LIVE vs HQ parity test (<= 1 dB/band, <= 0.3 LU), `docs/EVIDENCE/M3.md`
- **Upcoming M4–M5 Reference Notes**:
  - T02 (`Skytrain 2003`): strings-led 90s ballad lead (`ADR-002`)
  - T01 (`Siam Velvet`): 64-bar short arrangement option per `docs/REFERENCE_T01.md`
- **Commands Run & Results**:
  - `pnpm verify` (11 Rust tests, 20 Vitest tests incl. M2 24-bit SF2, 520 fuzz, WSOLA/PV, 5 IRs RT60, A4 −50c): PASS
- **Open Issues / Blockers**: None

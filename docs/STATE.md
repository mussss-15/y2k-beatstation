# y2k-beatstation — Project State

- **Active Branch**: `feat/v1` (Draft PR #1 -> `main`; never push to `main`)
- **Live Pages**: https://mussss-15.github.io/y2k-beatstation/
- **Trace Status**: `138 / 195 REQ-IDs pass` (`0 blocked`)
- **Thresholds**: `qa/thresholds.json` locked (`"locked": true`)

## Completed Milestones
- **M0 (`6635803`)**: Monorepo, CI, Pages, Spikes A/B/C verified.
- **M1 (`1d36c06`)**: `dsp-core` building blocks + 6 synth engines (`DSP-01..06`, `SYN-01..08`), `SoundLab.tsx`.
- **M2 (`b1f09a5`)**: SF2/WAV Sampler, Chopper, WSOLA/PV, Vintage 12/16-bit, 5 Procedural IRs, Micro-tuning (`SMP-01..06`, `IR-01..02`, `TUN-01..04`).
- **M3 (`da6d905`)**: 16-Track Mixer, Color Rack, Master BS.1770/True-Peak, ffmpeg parity <= 0.2 LU, single-pass 16-stem null <= -80 dBFS, Mix Doctor (`MIX-01..08`, `MST-01..06`, `ARC-06..07`).
- **M4 (`e582c64`)**: Pure TS `music-engine` (`HAR-01..05`, `MEL-01..03`, `BAS-01`, `DRM-01`, `GRV-01..03`, `GEN-01..03`, `ARR-01..06`), T01 64-bar option (`docs/REFERENCE_T01.md`), T02 strings lead (`ADR-002`), T12 key lift, 200-seed sweep.
- **M5 (`6755a1f`)**: Full preset library (12/36/8/16/24), `PRE-01..07`, `PERF-02` (5.28x–6.77x RT across all 12 full 88-bar template WAVs).
- **M6 (`e2e4a56`)**: "Kati & Lukchup" UI Kit (`UI-01..05`), self-hosted Thai/Latin fonts, `/ui` showcase, `LiveAudioEngine` iOS recovery (`MOB-08`), offline SW (`MOB-09`), mobile-first 390x844 shell verified across 5 profiles.
- **M7 (`e76debd`)**: All 5 Core Views (`VIEW-01..05`), all 13 Beat Tools (`TOOL-01..13`), Canvas Piano Roll (`MOB-04`), 500-action Undo/Redo + IndexedDB/Snapshots + `.y2kproj.json`/`.y2kpack` PCM-hash round-trip + `#share=` URL link (`PRJ-01..04`), Worker pool (`ARC-11`), `/listen` & `/bench` (`PERF-12`).
- **M8 (in commit)**: Local Reference Analyzer (`ANA-01..07`) in dedicated Worker (zero network), 60-song synthesized benchmark **BPM 60/60 (100.0%), Tuning 60/60 (100.0%), Key/Relative 53/60 (88.3%)**, 10-min audio < 2.5s, `"ค่าประมาณ"` badge & melody-free DNA transfer.

## Next Steps
1. **M9**: Finish Streaming Export Suite (`EXP-01..08`, `MID-01..04`, `SHT-01..03`), wire Export UI + Worker, verify externally via `unzip -t`, `ffprobe`, Python `wave`/`zipfile`, null test <= -80 dBFS, 96-bar RAM delta <= 350 MB.
2. **M10**: Full QA Gauntlet (`QA-01..13` incl. 11 negative controls), full E2E across all 5 profiles (`E2E-01..07`), visual review via `browser` subagent (`docs/UI_REVIEW.md`), Thai docs via `kien-thai` (`DOC-01..03`), live Pages check (`GIT-06`).
3. **Excellence Loops (§12 `LOOP-01..02`) & Final Report (§13)**: Run measured optimization loops, verify CI green, update Draft PR #1, emit `<!-- GOAL_COMPLETE -->`.

## Human-Ear / Real-Device Pending (`รอหูคน`)
- `EAR-01` (12-template listening score), `EAR-02` (real BandLab import), `EAR-03` (real iOS/Android test).

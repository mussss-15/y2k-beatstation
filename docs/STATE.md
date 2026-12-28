# y2k-beatstation — Project State

- **Active Branch**: `feat/v1` (Draft PR #1 -> `main`; never push to `main`)
- **Live Pages**: https://mussss-15.github.io/y2k-beatstation/
- **Trace Status**: `190 / 195 REQ-IDs pass` (`3 blocked` รอหูคน `EAR-01..03`, `2 todo` `LOOP-01..02` skipped per user)
- **Thresholds**: `qa/thresholds.json` locked (`"locked": true`)

## Completed Milestones
- **M0–M5**: Monorepo, Spikes A/B/C, 6 Synth Engines (`DSP-01..06`, `SYN-01..08`), Sampler/Chopper/IR/Tuning (`SMP-01..06`, `IR-01..02`, `TUN-01..04`), 16-Track Mixer/Master (`MIX-01..08`, `MST-01..06`), Music Engine (`HAR/MEL/BAS/DRM/GRV/GEN/ARR`, incl. T01 64-bar option & T02 strings-led ballad), Preset Library & 12 Template WAVs (`PRE-01..07`).
- **M6 (`e2e4a56`)**: "Kati & Lukchup" UI Kit (`UI-01..05`), self-hosted subset fonts, `/ui` showcase, `LiveAudioEngine` iOS recovery (`MOB-08`), offline SW (`MOB-09`), mobile-first shell.
- **M7 (`e76debd`)**: 5 Core Views (`VIEW-01..05`), 13 Beat Tools (`TOOL-01..13`), Canvas Piano Roll (`MOB-04`), 500-action Undo/Redo + IndexedDB + `.y2kproj.json`/`.y2kpack` + `#share=` (`PRJ-01..04`), `/listen` & `/bench` (`PERF-12`).
- **M8 (`8202edf`)**: Local Reference Analyzer (`ANA-01..07`) in Worker (zero network), 60-song synthesized benchmark **BPM 60/60 (100%), Tuning 60/60 (100%), Key/Relative 53/60 (88.3%)**.
- **M9 (`5d61650`)**: Streaming ZIP64 Export (`EXP-01..08`, `MID-01..04`, `SHT-01..03`) — 6 packs, 147/160 polyphase resampler, TPDF 16/24-bit WAV, SMF Type-1 PPQ 960, offline `Production_Sheet.html`.
- **M10**: DSP hot-loop & export RAM perf (`PERF-01` RTF 0.1021 / 9.80x RT, `PERF-02` 9.51x RT, `PERF-03/04` +71.7 MB, `PERF-05` 164.42 kB JS / 53.45 kB WASM, `PERF-10` 21.7 ms, `PERF-11` 10-min 0 non-finite, `PERF-13` eco mode), full Audio QA Gauntlet (`QA-01..13` 12 templates + 20 random + 11/11 negative controls + external tools + SF2 render), `SEC-01..02` hardening + `docs/LICENSES.md`, 5-profile E2E + Axe + 1,000-tap Monkey Test (`E2E-01..07`, `PERF-06..09` CLS 0), 1-round browser UI review & mobile 390px grid-overflow fix (`docs/UI_REVIEW.md`), Thai docs (`README.md`, `docs/USER_GUIDE_TH.md`, `docs/AUDIO_QA_REPORT.md`, `docs/PERFORMANCE.md`, in-app `HelpSheet`).

## Skipped / Pending
- **Excellence Loops (`LOOP-01..02`)**: ตัดออกตามคำสั่งผู้ใช้
- **Human-Ear / Real-Device (`รอหูคน`)**: `EAR-01` (UI พร้อมในแท็บฟัง), `EAR-02` (นำเข้า BandLab จริง), `EAR-03` (ทดสอบมือถือจริง 5 นาทีตามเช็กลิสต์ใน `docs/USER_GUIDE_TH.md`)

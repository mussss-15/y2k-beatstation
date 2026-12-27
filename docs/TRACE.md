# Requirement Traceability Matrix (`docs/TRACE.md`)

Status values: `todo` | `doing` | `pass` | `blocked`

| REQ-ID | Files | Tests | Evidence | Status |
|---|---|---|---|---|
| GIT-01 | `README.md`, `LICENSE`, `.gitignore` | `scripts/trace-check.mjs` | `docs/EVIDENCE/M0.md` | pass |
| GIT-02 | `.github/workflows/ci.yml` | `scripts/trace-check.mjs` | `docs/EVIDENCE/M0.md` | pass |
| GIT-03 | `.github/workflows/ci.yml`, `package.json` | `scripts/trace-check.mjs` | `docs/EVIDENCE/M0.md` | pass |
| GIT-04 | `.github/workflows/ci.yml` | `scripts/trace-check.mjs` | `docs/EVIDENCE/M0.md` | pass |
| GIT-05 | `apps/web/vite.config.ts`, `apps/web/public/manifest.webmanifest`, `apps/web/public/sw.js` | `qa/e2e/m0-spikes.spec.ts` | `docs/EVIDENCE/M0.md` | pass |
| GIT-06 | `.github/workflows/ci.yml` | `qa/e2e/m0-spikes.spec.ts` | `docs/EVIDENCE/M0.md` | pass |
| ARC-01 | `crates/dsp-core/src/lib.rs`, `scripts/build-wasm.mjs` | `packages/audio-engine/src/wasm-host.test.ts` | `docs/EVIDENCE/M0.md` | pass |
| ARC-02 | `crates/dsp-core/src/lib.rs`, `apps/web/public/worklet/dsp-processor.js`, `packages/contracts/src/abi.ts` | `qa/e2e/m0-spikes.spec.ts` | `docs/EVIDENCE/M0.md` | pass |
| ARC-03 | `docs/DECISIONS.md`, `crates/dsp-core/Cargo.toml` | `crates/dsp-core/src/lib.rs` | `docs/EVIDENCE/M0.md` | pass |
| ARC-04 | `tsconfig.base.json`, `eslint.config.js` | `package.json` | `docs/EVIDENCE/M0.md` | pass |
| ARC-05 | `crates/dsp-core/src/lib.rs`, `packages/music-engine/src/rng.ts`, `packages/audio-engine/src/pcm-hash.ts` | `packages/audio-engine/src/wasm-host.test.ts`, `qa/e2e/m0-spikes.spec.ts` | `docs/EVIDENCE/M0.md` | pass |
| ARC-06 | `crates/dsp-core/src/sequencer.rs`, `crates/dsp-core/src/lib.rs` | `packages/analyzer/src/m3-mixer-master.test.ts` | `docs/EVIDENCE/M3.md` | pass |
| ARC-07 | `packages/contracts/src/abi.ts`, `crates/dsp-core/src/sequencer.rs` | `packages/analyzer/src/m3-mixer-master.test.ts` | `docs/EVIDENCE/M3.md` | pass |
| ARC-08 | `crates/dsp-core/src/math.rs`, `apps/web/public/worklet/dsp-processor.js` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M1.md` | pass |
| ARC-09 | `apps/web/public/worklet/dsp-processor.js`, `apps/web/src/App.tsx` | `qa/e2e/m0-spikes.spec.ts` | `docs/EVIDENCE/M1.md` | pass |
| ARC-10 | `crates/dsp-core/src/lib.rs`, `crates/dsp-core/src/math.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M1.md` | pass |
| ARC-11 | `apps/web/src/state/project-store.ts` | `apps/web/src/state/m7-persistence.test.ts` | `docs/EVIDENCE/M7.md` | pass |
| ARC-12 | `packages/contracts/src/project.ts` | `packages/contracts/src/project.test.ts` | `docs/EVIDENCE/M0.md` | pass |
| PERF-01 | - | - | - | todo |
| PERF-02 | - | - | - | todo |
| PERF-03 | - | - | - | todo |
| PERF-04 | - | - | - | todo |
| PERF-05 | - | - | - | todo |
| PERF-06 | - | - | - | todo |
| PERF-07 | - | - | - | todo |
| PERF-08 | - | - | - | todo |
| PERF-09 | - | - | - | todo |
| PERF-10 | - | - | - | todo |
| PERF-11 | - | - | - | todo |
| PERF-12 | `apps/web/src/views/ListenView.tsx`, `apps/web/src/App.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| PERF-13 | - | - | - | todo |
| M0-01 | `package.json`, `pnpm-workspace.yaml`, `.github/workflows/ci.yml`, `.size-limit.json`, `.agents/environment.json` | `scripts/trace-check.mjs`, `scripts/qa-nostub.mjs` | `docs/EVIDENCE/M0.md` | pass |
| M0-02 | `crates/dsp-core/src/lib.rs`, `apps/web/public/worklet/dsp-processor.js`, `apps/web/src/workers/spike-worker.ts` | `qa/e2e/m0-spikes.spec.ts`, `packages/audio-engine/src/wasm-host.test.ts` | `docs/EVIDENCE/M0.md` | pass |
| M0-03 | `apps/web/src/workers/spike-worker.ts`, `apps/web/src/App.tsx` | `qa/e2e/m0-spikes.spec.ts` | `docs/EVIDENCE/M0.md` | pass |
| M0-04 | `packages/exporter/src/zip64.ts`, `packages/exporter/src/crc32.ts` | `packages/exporter/src/zip64.test.ts` | `docs/EVIDENCE/M0.md` | pass |
| M0-05 | `docs/ARCHITECTURE.md` | `scripts/trace-check.mjs` | `docs/EVIDENCE/M0.md` | pass |
| M0-06 | `scripts/trace-check.mjs`, `docs/TRACE.md` | `scripts/trace-check.mjs` | `docs/EVIDENCE/M0.md` | pass |
| DSP-01 | `crates/dsp-core/src/osc.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M1.md` | pass |
| DSP-02 | `crates/dsp-core/src/env.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M1.md` | pass |
| DSP-03 | `crates/dsp-core/src/filter.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M1.md` | pass |
| DSP-04 | `crates/dsp-core/src/nonlinear.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M1.md` | pass |
| DSP-05 | `crates/dsp-core/src/modulation.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M1.md` | pass |
| DSP-06 | `crates/dsp-core/src/voice.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M1.md` | pass |
| SYN-01 | `crates/dsp-core/src/synths/ep.rs` | `crates/dsp-core/src/tests.rs`, `packages/audio-engine/src/m1-synths.test.ts` | `docs/EVIDENCE/M1.md` | pass |
| SYN-02 | `crates/dsp-core/src/synths/gfunk.rs` | `crates/dsp-core/src/tests.rs`, `packages/audio-engine/src/m1-synths.test.ts` | `docs/EVIDENCE/M1.md` | pass |
| SYN-03 | `crates/dsp-core/src/synths/pluck.rs` | `crates/dsp-core/src/tests.rs`, `packages/audio-engine/src/m1-synths.test.ts` | `docs/EVIDENCE/M1.md` | pass |
| SYN-04 | `crates/dsp-core/src/synths/strings.rs` | `crates/dsp-core/src/tests.rs`, `packages/audio-engine/src/m1-synths.test.ts` | `docs/EVIDENCE/M1.md` | pass |
| SYN-05 | `crates/dsp-core/src/synths/bass.rs` | `crates/dsp-core/src/tests.rs`, `packages/audio-engine/src/m1-synths.test.ts` | `docs/EVIDENCE/M1.md` | pass |
| SYN-06 | `crates/dsp-core/src/synths/drums.rs` | `crates/dsp-core/src/tests.rs`, `packages/audio-engine/src/m1-synths.test.ts` | `docs/EVIDENCE/M1.md` | pass |
| SYN-07 | `docs/SOUND_DESIGN.md` | `scripts/trace-check.mjs` | `docs/EVIDENCE/M1.md` | pass |
| SYN-08 | `apps/web/src/SoundLab.tsx`, `apps/web/src/App.tsx` | `packages/audio-engine/src/m1-synths.test.ts` | `docs/EVIDENCE/M1.md` | pass |
| SMP-01 | `packages/audio-engine/src/sf2-parser.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-02 | `packages/audio-engine/src/sf2-parser.ts`, `packages/audio-engine/src/sf2-sampler.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-03 | `packages/audio-engine/src/sf2-parser.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-04 | `packages/audio-engine/src/sf2-parser.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-05 | `packages/audio-engine/src/wav-io.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-06 | `packages/audio-engine/src/user-sample-intake.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-07 | `packages/audio-engine/src/sample-chopper.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-08 | `packages/audio-engine/src/time-stretch.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-09 | `packages/audio-engine/src/vintage-sampler.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-10 | `packages/audio-engine/src/procedural-ir.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| SMP-11 | `crates/dsp-core/src/lib.rs`, `packages/audio-engine/src/sf2-sampler.ts` | `packages/audio-engine/src/m2-sampler.test.ts` | `docs/EVIDENCE/M2.md` | pass |
| MIX-01 | `crates/dsp-core/src/mixer.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M3.md` | pass |
| MIX-02 | `crates/dsp-core/src/mixer.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M3.md` | pass |
| MIX-03 | `crates/dsp-core/src/mixer.rs`, `crates/dsp-core/src/lib.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M3.md` | pass |
| MIX-04 | `crates/dsp-core/src/mixer.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M3.md` | pass |
| MIX-05 | `crates/dsp-core/src/mixer.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M3.md` | pass |
| MIX-06 | `crates/dsp-core/src/mixer.rs`, `crates/dsp-core/src/lib.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M3.md` | pass |
| MIX-07 | `crates/dsp-core/src/mixer.rs`, `crates/dsp-core/src/master.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M3.md` | pass |
| MIX-08 | `crates/dsp-core/src/mixer.rs`, `crates/dsp-core/src/lib.rs` | `packages/analyzer/src/m3-mixer-master.test.ts` | `docs/EVIDENCE/M3.md` | pass |
| MST-01 | `crates/dsp-core/src/master.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M3.md` | pass |
| MST-02 | `crates/dsp-core/src/master.rs`, `packages/analyzer/src/loudness.ts` | `crates/dsp-core/src/tests.rs`, `packages/analyzer/src/m3-mixer-master.test.ts` | `docs/EVIDENCE/M3.md` | pass |
| MST-03 | `packages/analyzer/src/loudness.ts` | `packages/analyzer/src/m3-mixer-master.test.ts` | `docs/EVIDENCE/M3.md` | pass |
| MST-04 | `crates/dsp-core/src/master.rs` | `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M3.md` | pass |
| MST-05 | `packages/analyzer/src/loudness.ts` | `packages/analyzer/src/m3-mixer-master.test.ts` | `docs/EVIDENCE/M3.md` | pass |
| MST-06 | `packages/analyzer/src/mix-doctor.ts` | `packages/analyzer/src/m3-mixer-master.test.ts` | `docs/EVIDENCE/M3.md` | pass |
| HAR-01 | `packages/music-engine/src/harmony.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| HAR-02 | `packages/music-engine/src/harmony.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| HAR-03 | `packages/music-engine/src/harmony.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| HAR-04 | `packages/music-engine/src/harmony.ts`, `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| HAR-05 | `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| MEL-01 | `packages/music-engine/src/melody-bass.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| MEL-02 | `packages/music-engine/src/melody-bass.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| MEL-03 | `packages/music-engine/src/melody-bass.ts`, `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| BAS-01 | `packages/music-engine/src/melody-bass.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| DRM-01 | `packages/music-engine/src/drums.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| GRV-01 | `packages/music-engine/src/groove.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| GRV-02 | `packages/music-engine/src/groove.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| GRV-03 | `packages/music-engine/src/groove.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| GEN-01 | `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| GEN-02 | `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| GEN-03 | `packages/music-engine/src/templates.ts`, `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| ARR-01 | `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| ARR-02 | `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| ARR-03 | `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| ARR-04 | `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| ARR-05 | `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| ARR-06 | `packages/music-engine/src/arrangement.ts` | `packages/music-engine/src/m4-music-engine.test.ts` | `docs/EVIDENCE/M4.md` | pass |
| PRE-01 | `packages/music-engine/src/templates.ts`, `packages/presets/src/index.ts`, `scripts/render-templates.ts` | `packages/presets/src/m5-presets.test.ts` | `docs/EVIDENCE/M5.md` | pass |
| PRE-02 | `packages/presets/src/instruments.ts` | `packages/presets/src/m5-presets.test.ts` | `docs/EVIDENCE/M5.md` | pass |
| PRE-03 | `packages/presets/src/drum-kits.ts` | `packages/presets/src/m5-presets.test.ts` | `docs/EVIDENCE/M5.md` | pass |
| PRE-04 | `packages/presets/src/fx-presets.ts` | `packages/presets/src/m5-presets.test.ts` | `docs/EVIDENCE/M5.md` | pass |
| PRE-05 | `packages/presets/src/instruments.ts`, `packages/presets/src/drum-kits.ts` | `packages/presets/src/m5-presets.test.ts` | `docs/EVIDENCE/M5.md` | pass |
| PRE-06 | `packages/presets/src/instruments.ts`, `packages/presets/src/drum-kits.ts`, `packages/presets/src/fx-presets.ts` | `packages/presets/src/m5-presets.test.ts` | `docs/EVIDENCE/M5.md` | pass |
| PRE-07 | `packages/presets/src/instruments.ts`, `packages/presets/src/drum-kits.ts`, `docs/SOUND_DESIGN.md` | `packages/presets/src/m5-presets.test.ts` | `docs/EVIDENCE/M5.md` | pass |
| UI-01 | `packages/ui-kit/src/tokens.ts`, `packages/ui-kit/src/theme.css` | `packages/ui-kit/src/m6-design-system.test.ts` | `docs/EVIDENCE/M6.md` | pass |
| UI-02 | `packages/ui-kit/src/tokens.ts`, `apps/web/src/App.tsx` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| UI-03 | `apps/web/src/main.tsx`, `apps/web/src/UiShowcase.tsx` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| UI-04 | `packages/ui-kit/src/theme.css` | `packages/ui-kit/src/m6-design-system.test.ts` | `docs/EVIDENCE/M6.md` | pass |
| UI-05 | `packages/ui-kit/src/components.tsx`, `apps/web/src/UiShowcase.tsx` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| MOB-01 | `packages/ui-kit/src/theme.css`, `apps/web/src/App.tsx` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| MOB-02 | `packages/ui-kit/src/theme.css`, `packages/ui-kit/src/components.tsx` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| MOB-03 | `apps/web/src/App.tsx`, `packages/ui-kit/src/components.tsx` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| MOB-04 | `apps/web/src/views/NotesView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| MOB-05 | `packages/ui-kit/src/components.tsx` | `apps/web/src/UiShowcase.tsx` | `docs/EVIDENCE/M6.md` | pass |
| MOB-06 | `packages/ui-kit/src/components.tsx`, `packages/ui-kit/src/theme.css` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| MOB-07 | `packages/ui-kit/src/theme.css`, `packages/ui-kit/src/components.tsx`, `apps/web/src/audio/live-engine.ts` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| MOB-08 | `apps/web/src/audio/live-engine.ts`, `apps/web/public/worklet/dsp-processor.js` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| MOB-09 | `apps/web/public/sw.js`, `apps/web/src/main.tsx`, `apps/web/src/App.tsx` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| MOB-10 | `apps/web/src/App.tsx` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| MOB-11 | `apps/web/src/App.tsx` | `qa/e2e/m6-shell-ui.spec.ts` | `docs/EVIDENCE/M6.md` | pass |
| VIEW-01 | `apps/web/src/views/BeatView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| VIEW-02 | `apps/web/src/views/ArrangeView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| VIEW-03 | `apps/web/src/views/NotesView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| VIEW-04 | `apps/web/src/views/MixView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| VIEW-05 | `apps/web/src/views/ListenView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-01 | `apps/web/src/views/BeatView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-02 | `apps/web/src/views/BeatView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-03 | `apps/web/src/views/NotesView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-04 | `apps/web/src/views/NotesView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-05 | `apps/web/src/views/MixView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-06 | `apps/web/src/views/ArrangeView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-07 | `apps/web/src/views/ArrangeView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-08 | `apps/web/src/views/ArrangeView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-09 | `apps/web/src/views/BeatView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-10 | `apps/web/src/views/MixView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-11 | `apps/web/src/views/MixView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-12 | `apps/web/src/components/CommandPalette.tsx`, `apps/web/src/App.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| TOOL-13 | `apps/web/src/views/BeatView.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| PRJ-01 | `apps/web/src/state/project-store.ts`, `apps/web/src/App.tsx` | `apps/web/src/state/m7-persistence.test.ts` | `docs/EVIDENCE/M7.md` | pass |
| PRJ-02 | `apps/web/src/state/project-store.ts`, `apps/web/src/App.tsx` | `qa/e2e/m7-studio-flow.spec.ts` | `docs/EVIDENCE/M7.md` | pass |
| PRJ-03 | `apps/web/src/state/project-store.ts`, `apps/web/src/App.tsx` | `apps/web/src/state/m7-persistence.test.ts` | `docs/EVIDENCE/M7.md` | pass |
| PRJ-04 | `apps/web/src/state/project-store.ts`, `apps/web/src/App.tsx` | `apps/web/src/state/m7-persistence.test.ts` | `docs/EVIDENCE/M7.md` | pass |
| ANA-01 | `apps/web/src/workers/analyzer-worker.ts`, `apps/web/src/views/ListenView.tsx` | `qa/e2e/m8-analyzer.spec.ts` | `docs/EVIDENCE/M8.md` | pass |
| ANA-02 | `packages/analyzer/src/reference-analyzer.ts` | `packages/presets/src/m8-analyzer.test.ts`, `scripts/bench-analyzer-60.ts` | `docs/EVIDENCE/M8.md` | pass |
| ANA-03 | `packages/analyzer/src/reference-analyzer.ts` | `packages/presets/src/m8-analyzer.test.ts`, `scripts/bench-analyzer-60.ts` | `docs/EVIDENCE/M8.md` | pass |
| ANA-04 | `packages/analyzer/src/reference-analyzer.ts` | `packages/presets/src/m8-analyzer.test.ts`, `scripts/bench-analyzer-60.ts` | `docs/EVIDENCE/M8.md` | pass |
| ANA-05 | `packages/analyzer/src/reference-analyzer.ts` | `packages/presets/src/m8-analyzer.test.ts` | `docs/EVIDENCE/M8.md` | pass |
| ANA-06 | `packages/analyzer/src/reference-analyzer.ts`, `scripts/bench-analyzer-60.ts` | `packages/presets/src/m8-analyzer.test.ts`, `scripts/bench-analyzer-60.ts` | `docs/EVIDENCE/M8.md` | pass |
| ANA-07 | `packages/analyzer/src/reference-analyzer.ts`, `apps/web/src/views/ListenView.tsx` | `packages/presets/src/m8-analyzer.test.ts`, `qa/e2e/m8-analyzer.spec.ts` | `docs/EVIDENCE/M8.md` | pass |
| EXP-01 | `packages/exporter/src/export-pipeline.ts`, `apps/web/src/components/ExportSheet.tsx` | `packages/exporter/src/m9-exporter.test.ts`, `qa/e2e/m9-export.spec.ts` | `docs/EVIDENCE/M9.md` | pass |
| EXP-02 | `packages/exporter/src/export-pipeline.ts`, `apps/web/src/workers/export-worker.ts`, `packages/exporter/src/zip64.ts` | `packages/exporter/src/m9-exporter.test.ts`, `qa/e2e/m9-export.spec.ts` | `docs/EVIDENCE/M9.md` | pass |
| EXP-03 | `packages/exporter/src/export-pipeline.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| EXP-04 | `packages/exporter/src/export-pipeline.ts`, `crates/dsp-core/src/mixer.rs` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| EXP-05 | `packages/exporter/src/export-pipeline.ts`, `crates/dsp-core/src/mixer.rs` | `packages/exporter/src/m9-exporter.test.ts`, `crates/dsp-core/src/tests.rs` | `docs/EVIDENCE/M9.md` | pass |
| EXP-06 | `packages/exporter/src/export-pipeline.ts`, `packages/exporter/src/production-sheet.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| EXP-07 | `packages/exporter/src/resampler.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| EXP-08 | `packages/exporter/src/resampler.ts`, `packages/exporter/src/export-pipeline.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| MID-01 | `packages/exporter/src/smf.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| MID-02 | `packages/exporter/src/smf.ts`, `packages/exporter/src/production-sheet.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| MID-03 | `packages/exporter/src/smf.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| MID-04 | `packages/exporter/src/smf.ts`, `packages/exporter/src/export-pipeline.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| SHT-01 | `packages/exporter/src/production-sheet.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| SHT-02 | `packages/exporter/src/production-sheet.ts` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| SHT-03 | `packages/exporter/src/production-sheet.ts`, `apps/web/src/components/ExportSheet.tsx` | `packages/exporter/src/m9-exporter.test.ts` | `docs/EVIDENCE/M9.md` | pass |
| QA-01 | - | - | - | todo |
| QA-02 | - | - | - | todo |
| QA-03 | - | - | - | todo |
| QA-04 | - | - | - | todo |
| QA-05 | - | - | - | todo |
| QA-06 | - | - | - | todo |
| QA-07 | - | - | - | todo |
| QA-08 | - | - | - | todo |
| QA-09 | - | - | - | todo |
| QA-10 | - | - | - | todo |
| QA-11 | - | - | - | todo |
| QA-13 | - | - | - | todo |
| QA-12 | - | - | - | todo |
| E2E-01 | - | - | - | todo |
| E2E-02 | - | - | - | todo |
| E2E-03 | - | - | - | todo |
| E2E-04 | - | - | - | todo |
| E2E-05 | - | - | - | todo |
| E2E-06 | - | - | - | todo |
| E2E-07 | - | - | - | todo |
| SEC-01 | - | - | - | todo |
| SEC-02 | - | - | - | todo |
| EAR-01 | - | - | - | todo |
| EAR-02 | - | - | - | todo |
| EAR-03 | - | - | - | todo |
| DOC-01 | - | - | - | todo |
| DOC-02 | - | - | - | todo |
| DOC-03 | - | - | - | todo |
| LOOP-01 | - | - | - | todo |
| LOOP-02 | - | - | - | todo |

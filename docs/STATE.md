# Project State (`y2k-beatstation`)

- **Current Milestone**: M0 (Foundation, Repo/PR, Toolchain, Architecture & Spikes A/B/C)
- **Active Branch**: `feat/v1`
- **Draft PR**: Opening immediately after initial docs commit
- **In Progress**:
  - Setting up persistent memory files (`SPEC.md`, `STATE.md`, `TRACE.md`, `DECISIONS.md`)
  - Opening Draft PR and configuring GitHub Pages (`GIT-01`, `GIT-02`)
- **Next 3 Tasks**:
  1. Scaffold pnpm monorepo + Rust `crates/dsp-core` + `scripts/trace-check.mjs` + `qa/nostub.mjs` + `qa/thresholds.json` (`M0-01`, `M0-06`)
  2. Write `docs/ARCHITECTURE.md` and `env-setup` config (`.agents/environment.json`) (`M0-05`)
  3. Build and verify Spike A (WASM AudioWorklet/Worker/Node parity), Spike B (OPFS 1.5 GB streaming), Spike C (ZIP64 STORE) + CI + Pages deploy (`M0-02`, `M0-03`, `M0-04`, `GIT-03..06`)
- **Commands Run & Results**:
  - `rustup target add wasm32-unknown-unknown` + `apt-get install ffmpeg binaryen zip unzip`: PASS
  - `git push -u origin main` (single initial commit `573390b`): PASS
  - `cp` master prompt -> `docs/SPEC.md` (`cmp` verified exact match): PASS
- **Open Issues / Blockers**: None

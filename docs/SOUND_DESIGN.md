# Sound Design Reference (`docs/SOUND_DESIGN.md` — `SYN-07`)

เอกสารนี้อธิบายโครงสร้าง Signal Flow, สมการหลัก, ช่วงพารามิเตอร์ และค่าที่วัดได้จริงจาก Rust/WASM DSP Core (`crates/dsp-core`) ของทั้ง 6 Synth Engines

---

## 1. Shared Building Blocks (`DSP-01`..`DSP-06`)

- **Oscillators (`osc.rs`)**: 10-mip additive band-limited wavetables (2048 samples/table, 4-point Hermite cubic interpolation, Lanczos sigma window) สำหรับ Saw, Pulse (ผลต่าง 2 Saw เลื่อนเฟส + ชดเชย DC) และ Triangle + Polynomial `det_sin` + White/Pink (Paul Kellet 7-pole)/Brown noise จาก `Pcg32`
  - **วัดจริง (`DSP-01`)**: Saw 2 kHz @ 48 kHz มี alias สูงสุดใต้ 16 kHz ต่ำกว่า **−70 dB** เทียบ fundamental (ผ่านทั้ง LIVE ≤ −50 dB และ HQ ≤ −70 dB)
- **Envelope (`env.rs`)**: Exponential AHDSR คำนวณ `attack_coeff = 1 - exp(-ln((1+o)/o) / a_samps)` ให้เวลา Attack แม่นตรงเป้า, retrigger จากระดับเดิมโดยไม่ดีดลงศูนย์ (ไม่คลิก), รองรับ Loop mode
- **Filters (`filter.rs`)**:
  - Cytomic TPT ZDF State-Variable Filter (LP/HP/BP/Notch): `g = tan(π·fc/fs)`, วัดจุด −3 dB ที่ 1 kHz คลาด **< 0.25 dB** (ผ่านเกณฑ์ cutoff ±2%)
  - ZDF 4-pole nonlinear Ladder: `u = (x - k·S)/(1 + k·G⁴)` พร้อม `det_tanh` ในลูปทุกสเตจ self-oscillate ที่ `k ≈ 4.0` และเสถียรตลอดการ sweep 80 Hz → 14 kHz ที่ resonance สูงสุด
  - 3-band Formant Bank (A/E/I/O/U + body resonance) และ Fractional Comb Filter
- **Nonlinear (`nonlinear.rs`)**: `tanh`, `asymmetric`, `foldback`, `tape`, `diode` ผ่าน Half-band FIR 7-tap oversampling **2x (LIVE)** และ **8x (HQ, 3 cascaded stages)** + DC blocker (~30 Hz), วัด DC < 0.002 ทุกโหมด
- **Modulation (`modulation.rs`)**: LFO 6 รูปคลื่น (Sine/Tri/SawUp/SawDown/Square/S&H), Slow `AnalogDrift` และ `ModMatrix` 8 ช่อง (source, dest, depth, curve)

---

## 2. Synth Engines (`SYN-01`..`SYN-06`)

### 2.1 `VintageEPEngine` (`SYN-01`, `synths/ep.rs`)
- **Signal Flow**: `[Layer 0: FM Body 1:1 (Rhodes) / 2:1 (Wurli) + Key-Scaled Decay] + [Layer 1: 1:14 Tine + Inharmonic Bell 2.76x/5.4x/8.9x] + [Layer 2: Key-Click 2–6ms + Key-Off Thunk] → Asymmetric Pickup Waveshaper (Bark) → Warmth LP → Stereo Autopan Tremolo`
- **Equations**:
  - `fm_index = (0.25 + 2.2 · vel²) · body_env`
  - `T60(note) = clamp(5.8 · 2^(-(note - 48)/24 · 0.85), 1.2, 8.8) s`
- **8 Macros**: Tine (0–1), Bell (0–1), Key-Click (0–1), Warmth (2.6–9.5 kHz), Bark (drive 1–5.2x), Trem Rate (0.5–9 Hz), Trem Depth (0–1), Release Noise (0–1)
- **Measured (Node + Rust tests)**:
  - Velocity 30 → 120 centroid lift: **≥ +35%** (PASS)
  - C3 (MIDI 48) T60: **~5.8 s** (เป้า 4–9 s, PASS); C5 decay เร็วกว่า C3 ชัดเจน (> +4 dB ใน 2 s)
  - Ablation ทั้ง 3 layer ผ่าน (`RMS diff > 0.002`)

### 2.2 `GFunkLeadEngine` (`SYN-02`, `synths/gfunk.rs`)
- **Signal Flow**: `[Layer 0: Dual Band-Limited Osc (Whistle/Saw/Talky/AiryFlute) + Sub + Constant-Time PitchGlide] → [Layer 1: Delayed Vibrato (4.5–6.5 Hz, 150–600 ms) + 24 dB/oct ZDF Ladder (Key Track)] → [Layer 2: Tape Drive + Vowel Formant Bank / Breath BP]`
- **Equations**: Linear semitone glide `n(t) = n0 + (n1 - n0) · (t / T)` → exponential frequency curve exact at midpoint (`±0c`, เป้า ±10c)
- **8 Macros**: Glide (20–400 ms), Vib Rate (4.5–6.5 Hz), Vib Delay (150–600 ms), Detune (0–15c), Cutoff (400–12800 Hz), Resonance (0–0.85), Drive (0–1), Formant/Breath (0–1)
- **Measured**: Glide midpoint error **< 1 cent** (เป้า ±10c), legato ไม่ retrigger envelope, ablation 3 layer ผ่าน

### 2.3 `NeptunesPluckClavEngine` (`SYN-03`, `synths/pluck.rs`)
- **Signal Flow**:
  - Pluck/Clav: `[Layer 0: Excited Waveguide + Pick-Position Comb + Thiran 1st-Order Allpass Loop + Pickup Comb] + [Layer 1: 4-Mode Wood Body Resonator (112/228/490/1180 Hz)] + [Layer 2: Hammer Click + Tape Drive]`
  - FM Clav: 1:3 FM operator + narrow pulse body
  - Staccato Brass: 3-saw detuned stack + pitch scoop (−45c) + 8–20 ms snappy LP envelope
- **Equations**: Exact fractional allpass compensation `remaining = (fs / f) - 0.5·(1 - b_mix)`, `a = (1 - d_ap)/(1 + d_ap)`
- **8 Macros**: Mode (Pluck/Clav/FM Clav/Brass), Brightness, Pick Pos (0.08–0.5), Body, Staccato Decay (45–645 ms), Hammer, Drive, Width
- **Measured**: Pitch accuracy E1–E6 **≤ ±3 cents** ทุกโน้ต, Staccato −40 dB ตรงเวลาที่ตั้ง ±15%, ablation 3 layer ผ่าน

### 2.4 `BalladStringsPadEngine` (`SYN-04`, `synths/strings.rs`)
- **Signal Flow**: `[Layer 0: 5 Detuned Section Voices × Independent AnalogDrift] + [Layer 2: Bow Pink-Noise BP + 3-Mode Wood Formant] → Velocity LP → Squared Bow Swell Envelope → [Layer 1: 3-Phase Dual-Speed Ensemble Chorus (~0.6 Hz + ~6 Hz)]`
- **8 Macros**: Attack (15–900 ms), Ensemble, Warmth, Bow Noise, Chorus Speed, Body Formant, Release (120–1800 ms), Lush 90s Pad
- **Measured**: Stereo correlation **≥ 0.1**, mono collapse loss **≤ 3 dB**, attack sweep 15–900 ms ชัดเจน, ablation 3 layer ผ่าน

### 2.5 `AnalogBassEngine` (`SYN-05`, `synths/bass.rs`)
- **Signal Flow**: `[Layer 0: Mono Sub Sine + Key-Compensated Leveling] + [Layer 1: Sub / Funk Analog (Ladder+Env) / Fingered Electric (+Finger Noise) / 808 Glide (+14st Pitch Drop)] + [Layer 2: Punch Env (5–20 ms) + Tape Saturation] → Complementary 120 Hz Mono Crossover`
- **8 Macros**: Mode, Sub Level, Cutoff (120–3600 Hz), Env Depth, Punch (5–20 ms), Drive, Glide (0–220 ms), Harmonics
- **Measured**: 40–120 Hz energy spread across E1–A2 **≤ 4 dB**, correlation below 120 Hz = **1.000** (strict mono), ablation 3 layer ผ่าน

### 2.6 `ProDrumSynthEngine` (`SYN-06`, `synths/drums.rs`)
- **8 Pieces × 3 Models (8 Kits)**: Kick, Snare, Clap (4 jittered bursts ±1.5 ms, L/R decorrelated), Rim/Clave, Closed Hat (6 metallic squares), Open Hat (choked click-free in 4 ms by CH), Shaker/Conga/Tambourine, Crash (12 inharmonic partials)/Riser/Impact
- **Per-Hit Variation**: deterministic from `Pcg32` (pitch ±8c, decay ±4%, fresh noise seed)
- **8 Macros**: Kit (0–7), Tune (±12 st), Decay Scale (0.4–1.8x), Punch, Tone, Drive, Room, Snap
- **Measured**: ทั้ง 8 ชิ้นทำงานครบ ไม่มี NaN/DC, OH choke ทำงานจริง, ablation 3 layer (Transient/Body/Tail) ผ่าน

---

## 3. Preset Sound Design Loop Log (`PRE-07`)
*(เติมต่อใน M5 พร้อมตารางก่อน/หลังปรับของทุก preset ทั้ง 36 เครื่องดนตรีและ 8 drum kit)*

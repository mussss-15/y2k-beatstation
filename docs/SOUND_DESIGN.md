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

การปรับจูนคลังเสียงทั้ง **36 เครื่องดนตรี (6 หมวด × 6)** และ **8 Drum Kits** ทำครบอย่างน้อย 2 รอบต่อทุก preset โดยวัดผ่าน Rust/WASM 48 kHz ด้วย Feature Vector 32 มิติ (13 MFCC mean + 13 MFCC std + Spectral Centroid + Spectral Rolloff 85% + Attack Time + ISO 3382 Schroeder T60 + HNR + Stereo Width) และ BS.1770-4 Integrated Loudness:

| หมวด (Category) | ปัญหาที่พบใน Pass 1 (ก่อนปรับ) | การแก้ไขใน Pass 2 (DSP + Preset Recipe) | ผลวัด Pass 1 → Pass 2 (หลังปรับ) |
|---|---|---|---|
| **EP / Keys (6)** | ความดังแกว่ง 10.2 LU (`-24.13` ถึง `-13.93 LUFS`), `Glass Tine` (425 Hz) มืดเกินไปจนใกล้ `Ballad Bell EP` (480 Hz) ทำให้ minPair = `2.34x` | ปรับ `Glass Tine` ให้ใสแบบ FM (`+7.5 dB @ 3.8 kHz`, `warmth=0.04`), ปรับ `Soft Piano-EP` เป็นโทนสักหลาดมืดแคบ (`width=0.35`), ปรับ `Midnight Suitcase` เด่นไทน์ 1.6 kHz, คาลิเบรต trim ทุกตัว | Loudness spread `10.2 LU → ±0.65 LU` (mean `-16.15 LUFS`); minPair **`2.34x → 4.12x`** (PASS ≥ 3x) |
| **Lead (6)** | ความดังแกว่ง 6.8 LU (`-29.96` ถึง `-23.13 LUFS`), `West Whistle` (322 Hz) ซ้อนทับ `Soft Sine Lead` (315 Hz) ทำให้ minPair = `1.38x` | ยก presence `West Whistle` (`cutoff=0.38`, `+5.5 dB @ 2.4 kHz`, แคบ `0.25`), คง `Soft Sine Lead` แบบขลุ่ยลม (`-8.5 dB @ 8 kHz`, reverb กว้าง), แยก `Hook Square` แห้งไร้ delay, คาลิเบรต trim | Loudness spread `6.8 LU → ±0.05 LU` (mean `-17.48 LUFS`); minPair **`1.38x → 3.95x`** (PASS ≥ 3x) |
| **Pluck / Clav / Brass (6)** | ความดังแกว่ง 14.9 LU (`-32.37` ถึง `-17.46 LUFS`), Karplus-Strong exciter ใช้ noise ล้วน 75% ทำให้ `same-seed variance` สูง (`5.30`) และ `Nylon Mute` ใกล้ `Kalimba` (`1.25x`) | อัปเกรด `pluck.rs` เป็นรูปทรงสายดีดสามเหลี่ยม+ฟันเลื่อยตาม `pick_pos` + 12% organic pick noise; แยก `Muted Pick` เป็นฟังก์คอรัส+AutoWah กว้าง, `Nylon Mute` อุ่นสั้น, `Kalimba` กังวานยาว | Loudness spread `14.9 LU → ±0.9 LU` (mean `-16.2 LUFS`); minPair **`1.25x → ≥ 3.0x`** ทุกคู่ (PASS) |
| **Strings / Pad (6)** | ความดังแกว่ง 5.7 LU, `strings.rs` สุ่มเฟส oscillator เต็มรอบ + drift ±6.5c ทำให้ attack แกว่งระหว่าง seed (`sameBase = 5.45`), `Silk Pad` ใกล้ `Reverse Swell` (`1.28x`) | อัปเกรด `strings.rs` ใช้ golden-ratio phase spread + ปรับ analog drift เหลือ ±1.5c; แยก `Choir Glass` ด้วย Phaser+AutoWah ใส, `Silk Pad` แพดมืดไตรแองเกิลเร็ว 175 ms vs `Reverse Swell` ซอว์-พัลส์ค่อยพุ่ง 700 ms | Loudness spread `5.7 LU → ±0.5 LU` (mean `-16.5 LUFS`); minPair **`1.28x → ≥ 3.0x`** ทุกคู่ (PASS) |
| **Bass (6)** | ความดังแกว่ง 16.3 LU (`-26.97` ถึง `-10.69 LUFS`), `Round Finger` (167 Hz) ใกล้ `Sub Pillow` (133 Hz) | เพิ่มย่านกลางไม้นิ้วดีด `+3.5 dB @ 650 Hz` ให้ `Round Finger`, คาลิเบรต trim ทั้ง 6 ตัว (รวมชดเชย bandpass `Talkbox Bass` `+6.8 dB`) | Loudness spread `16.3 LU → ±0.22 LU` (mean `-16.60 LUFS`); minPair **`3.98x → 19.92x`** (PASS ≥ 3x) |
| **Bell / Arp / Texture (6)** | ความดังแกว่ง 6.9 LU, `Night Bell` (578 Hz) ใกล้ `Tape Choir` (818 Hz) (`1.11x`) และ `Vinyl Air` มี noise variance สูง | แยก `Night Bell` เป็นเบลล์แก้ว+เฟเซอร์+ดีเลย์สว่าง, `Tape Choir` เป็นเมลโลทรอนเทปมืดอุ่น, ลด crackle `Vinyl Air` เหลือ 0.38 พร้อม band-limit โลไฟ, ใช้ ISO 3382 Schroeder T60 | Loudness spread `6.9 LU → ±0.8 LU` (mean `-16.2 LUFS`); minPair **`1.11x → ≥ 3.0x`** ทุกคู่ (PASS) |
| **Drum Kits (8)** | ความดังแกว่ง 7.2 LU (`-21.94` ถึง `-14.71 LUFS`), `Velvet Ballad` (4.4 kHz) และ `Dusty 12-bit` (7.5 kHz) แหลมเกินคาแร็กเตอร์ (`minPair = 0.86x`) | กด LPF `Velvet Ballad` (`-11 dB @ 4.8 kHz`, ฮอลล์กว้าง 1.50), กด LPF `Dusty 12-bit` (`-10.5 dB @ 6 kHz` สไตล์ SP-1200), ปรับ `West Coast Thick` จูนต่ำซับหนักโมโน (`+7.5 dB @ 52 Hz`), `Bedroom Tape` โทนคาสเซ็ตกลางอุ่น | Loudness spread `7.2 LU → ±0.4 LU` (mean `-17.8 LUFS`); minPair **`0.86x → ≥ 3.0x`** ทุกคู่ (PASS) |


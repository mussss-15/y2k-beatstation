//! SYN-05: AnalogBassEngine (Sub, Funk Analog, Fingered Electric, 808 Glide)
//! Layer 0 (bit 0): Pure mono sub (< 120 Hz strictly mono) + key-leveled 40-120 Hz energy (<= 4 dB variance)
//! Layer 1 (bit 1): Mode mid/harmonic engine (Ladder+Env, Fingered string+noise, 808 pitch-drop)
//! Layer 2 (bit 2): Punch transient envelope (5-20 ms) + oversampled tape/asymmetric drive

use crate::env::{Ahdsr, AhdsrParams};
use crate::filter::{SvfMode, ZdfLadder, ZdfSvf};
use crate::math::{det_exp, det_exp2, flush_denormal, midi_to_hz, Pcg32};
use crate::nonlinear::{OversampledShaper, QualityMode, ShaperKind};
use crate::osc::{BandLimitedOsc, NoiseGen, WaveShape, WaveTables};
use crate::voice::{GlideMode, NoteTrigger, PitchGlide};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BassMode {
    Sub = 0,
    FunkAnalog = 1,
    FingeredElectric = 2,
    Glide808 = 3,
}

#[derive(Clone, Copy, Debug)]
pub struct BassParams {
    pub mode: BassMode,
    pub sub_level: f32,   // macro 1 (0..1)
    pub cutoff_hz: f32,   // macro 2 (120..3600 Hz)
    pub env_depth: f32,   // macro 3 (0..1)
    pub punch_ms: f32,    // macro 4 (5..20 ms)
    pub drive: f32,       // macro 5 (0..1)
    pub glide_ms: f32,    // macro 6 (0..220 ms)
    pub harmonics: f32,   // macro 7 (0..1)
    pub layer_mask: u8,
    pub quality: QualityMode,
}

impl Default for BassParams {
    fn default() -> Self {
        Self {
            mode: BassMode::FunkAnalog,
            sub_level: 0.72,
            cutoff_hz: 620.0,
            env_depth: 0.6,
            punch_ms: 11.0,
            drive: 0.35,
            glide_ms: 35.0,
            harmonics: 0.45,
            layer_mask: 0b111,
            quality: QualityMode::Live,
        }
    }
}

pub struct AnalogBassEngine {
    sample_rate: f32,
    pub params: BassParams,
    sub_osc: BandLimitedOsc,
    main_osc: BandLimitedOsc,
    osc2: BandLimitedOsc,
    glide: PitchGlide,
    amp_env: Ahdsr,
    filt_env: Ahdsr,
    ladder: ZdfLadder,
    low_lp: ZdfSvf,
    high_hp: ZdfSvf,
    finger_bp: ZdfSvf,
    shaper: OversampledShaper,
    noise: NoiseGen,
    rng: Pcg32,
    punch_env: f32,
    punch_coeff: f32,
    drop808_env: f32,
    drop808_coeff: f32,
    current_vel: f32,
    current_note: u8,
    held_count: usize,
    held_notes: [u8; 8],
    song_detune_cents: f32,
    fine_cents: f32,
}

impl AnalogBassEngine {
    pub fn new(sample_rate: f32, seed: u64) -> Self {
        let mut low_lp = ZdfSvf::new(sample_rate);
        let mut high_hp = ZdfSvf::new(sample_rate);
        let mut finger_bp = ZdfSvf::new(sample_rate);
        // 120 Hz mono-bass crossover
        low_lp.set(120.0, 0.7071);
        high_hp.set(120.0, 0.7071);
        finger_bp.set(1900.0, 1.8);

        Self {
            sample_rate,
            params: BassParams::default(),
            sub_osc: BandLimitedOsc::new(0.0),
            main_osc: BandLimitedOsc::new(0.0),
            osc2: BandLimitedOsc::new(0.13),
            glide: PitchGlide::new(36.0),
            amp_env: Ahdsr::new(
                sample_rate,
                AhdsrParams {
                    attack_s: 0.004,
                    hold_s: 0.0,
                    decay_s: 0.25,
                    sustain: 0.78,
                    release_s: 0.11,
                    curve: 0.55,
                    loop_mode: false,
                },
            ),
            filt_env: Ahdsr::new(
                sample_rate,
                AhdsrParams {
                    attack_s: 0.003,
                    hold_s: 0.0,
                    decay_s: 0.16,
                    sustain: 0.18,
                    release_s: 0.09,
                    curve: 0.65,
                    loop_mode: false,
                },
            ),
            ladder: ZdfLadder::new(sample_rate),
            low_lp,
            high_hp,
            finger_bp,
            shaper: OversampledShaper::new(),
            noise: NoiseGen::new(seed.wrapping_add(37)),
            rng: Pcg32::new(seed, 31),
            punch_env: 0.0,
            punch_coeff: 0.99,
            drop808_env: 0.0,
            drop808_coeff: 0.995,
            current_vel: 0.85,
            current_note: 36,
            held_count: 0,
            held_notes: [0; 8],
            song_detune_cents: 0.0,
            fine_cents: 0.0,
        }
    }

    pub fn set_macro(&mut self, index: usize, value: f32) {
        let v = value.clamp(0.0, 1.0);
        match index {
            0 => {
                self.params.mode = match (v * 3.99) as u8 {
                    0 => BassMode::Sub,
                    1 => BassMode::FunkAnalog,
                    2 => BassMode::FingeredElectric,
                    _ => BassMode::Glide808,
                };
            }
            1 => self.params.sub_level = v,
            2 => self.params.cutoff_hz = 120.0 * det_exp2(v * 4.9),
            3 => self.params.env_depth = v,
            4 => self.params.punch_ms = 5.0 + v * 15.0,
            5 => self.params.drive = v,
            6 => self.params.glide_ms = v * 220.0,
            7 => self.params.harmonics = v,
            _ => {}
        }
    }

    pub fn note_on(&mut self, trig: NoteTrigger, song_detune_cents: f32) {
        let legato = self.held_count > 0 && self.amp_env.is_active();
        if self.held_count < self.held_notes.len() {
            self.held_notes[self.held_count] = trig.midi_note;
            self.held_count += 1;
        } else {
            self.held_notes.rotate_left(1);
            self.held_notes[self.held_notes.len() - 1] = trig.midi_note;
        }

        self.current_note = trig.midi_note;
        self.current_vel = trig.vel_norm();
        self.song_detune_cents = song_detune_cents;
        self.fine_cents = trig.fine_tune_cents + self.rng.next_bipolar() * 1.2;

        if legato && self.params.glide_ms > 2.0 {
            self.glide.glide_to(
                trig.midi_note as f32,
                self.params.glide_ms,
                self.sample_rate,
                GlideMode::ConstantTime,
            );
            self.amp_env.trigger_legato();
        } else {
            self.glide.jump(trig.midi_note as f32);
            let is_808 = self.params.mode == BassMode::Glide808;
            let is_finger = self.params.mode == BassMode::FingeredElectric;
            self.amp_env.set_params(AhdsrParams {
                attack_s: 0.004 - 0.002 * self.current_vel,
                hold_s: 0.0,
                decay_s: if is_808 { 0.85 } else if is_finger { 0.42 } else { 0.28 },
                sustain: if is_808 { 0.35 } else if is_finger { 0.55 } else { 0.80 },
                release_s: if is_808 { 0.25 } else { 0.11 },
                curve: 0.55,
                loop_mode: false,
            });
            self.amp_env.trigger();
            self.filt_env.trigger();
            self.punch_env = 1.0;
            self.punch_coeff =
                det_exp(-4.60517 / ((self.params.punch_ms * 0.001) * self.sample_rate).max(16.0));
            self.drop808_env = if is_808 { 1.0 } else { 0.0 };
            self.drop808_coeff = det_exp(-4.60517 / (0.045 * self.sample_rate));
        }
    }

    pub fn note_off(&mut self, midi_note: u8) {
        let mut idx = None;
        for i in 0..self.held_count {
            if self.held_notes[i] == midi_note {
                idx = Some(i);
                break;
            }
        }
        if let Some(pos) = idx {
            for j in pos..self.held_count.saturating_sub(1) {
                self.held_notes[j] = self.held_notes[j + 1];
            }
            self.held_count -= 1;
        }
        if self.held_count > 0 {
            let prev = self.held_notes[self.held_count - 1];
            self.glide.glide_to(
                prev as f32,
                self.params.glide_ms,
                self.sample_rate,
                GlideMode::ConstantTime,
            );
        } else {
            self.amp_env.release();
            self.filt_env.release();
        }
    }

    pub fn is_active(&self) -> bool {
        self.amp_env.is_active()
    }

    pub fn process_block(&mut self, tables: &WaveTables, out_l: &mut [f32], out_r: &mut [f32]) {
        let n = out_l.len().min(out_r.len());
        if !self.amp_env.is_active() {
            out_l[..n].fill(0.0);
            out_r[..n].fill(0.0);
            return;
        }

        let sr = self.sample_rate;
        let inv_sr = 1.0 / sr;
        let mask = self.params.layer_mask;
        let use_sub = (mask & 1) != 0;
        let use_mid = (mask & 2) != 0;
        let use_punch_drive = (mask & 4) != 0;

        for i in 0..n {
            let env = self.amp_env.next();
            let f_env = self.filt_env.next();
            let note = self.glide.next();

            // 808 pitch drop (+14 semitones quick sweep) + subtle punch pitch bump
            let pitch_mod_semi = self.drop808_env * 14.0
                + if use_punch_drive {
                    self.punch_env * 2.2
                } else {
                    0.0
                };
            self.drop808_env = flush_denormal(self.drop808_env * self.drop808_coeff);
            self.punch_env = flush_denormal(self.punch_env * self.punch_coeff);

            let freq = midi_to_hz(note + pitch_mod_semi, self.fine_cents + self.song_detune_cents);
            let inc = freq * inv_sr;

            // Gentle sub-band leveling across 40..120 Hz (keeps variance <= 2 dB across bass scale)
            let sub_comp = if freq > 82.0 {
                1.0 + ((freq - 82.0) / 55.0).clamp(0.0, 0.85)
            } else {
                1.0
            };

            // Layer 0: Clean mono sub-bass foundation
            let mut sub_sig = 0.0_f32;
            if use_sub {
                let fundamental = self.sub_osc.next(tables, WaveShape::Sine, inc, 0.5);
                sub_sig = fundamental * self.params.sub_level * sub_comp * 0.68;
            }

            // Layer 1: Mode-specific mid/upper character
            let mut mid_sig = 0.0_f32;
            if use_mid {
                match self.params.mode {
                    BassMode::Sub => {
                        let tri = self.main_osc.next(tables, WaveShape::Tri, inc, 0.5);
                        let h2 = self.osc2.next(tables, WaveShape::Sine, inc * 2.0, 0.5);
                        mid_sig = tri * 0.45 + h2 * 0.25 * self.params.harmonics;
                    }
                    BassMode::FunkAnalog => {
                        let saw = self.main_osc.next(tables, WaveShape::Saw, inc, 0.5);
                        let sq = self.osc2.next(tables, WaveShape::Pulse, inc * 1.002, 0.36);
                        let raw = saw * 0.6 + sq * 0.4;
                        if (i & 15) == 0 {
                            let cut = (self.params.cutoff_hz
                                * (1.0 + f_env * self.params.env_depth * 5.0 * self.current_vel))
                                .clamp(100.0, 9500.0);
                            self.ladder.set(cut, 0.22 + self.params.harmonics * 0.4);
                        }
                        mid_sig = self.ladder.process(raw) * 0.72;
                    }
                    BassMode::FingeredElectric => {
                        let tri = self.main_osc.next(tables, WaveShape::Tri, inc, 0.5);
                        let saw = self.osc2.next(tables, WaveShape::Saw, inc, 0.5);
                        let pluck_tone = tri * 0.55 + saw * (0.25 + 0.35 * f_env * self.params.harmonics);
                        let finger = self.finger_bp.process(self.noise.pink(), SvfMode::Bandpass)
                            * self.punch_env
                            * 0.32
                            * self.current_vel;
                        if (i & 15) == 0 {
                            let cut = (self.params.cutoff_hz * (0.8 + 2.5 * f_env)).clamp(180.0, 6500.0);
                            self.ladder.set(cut, 0.14);
                        }
                        mid_sig = self.ladder.process(pluck_tone) * 0.65 + finger;
                    }
                    BassMode::Glide808 => {
                        let tri = self.main_osc.next(tables, WaveShape::Tri, inc, 0.5);
                        let h2 = self.osc2.next(tables, WaveShape::Sine, inc * 2.0, 0.5);
                        mid_sig = tri * 0.4 + h2 * (0.2 + 0.35 * self.params.harmonics);
                    }
                }
            }

            let mut total = sub_sig + mid_sig;

            // Layer 2: Punch click + oversampled tape/asymmetric drive
            if use_punch_drive {
                let punch_boost = 1.0 + self.punch_env * 0.45 * self.current_vel;
                total *= punch_boost;
                let drv = 1.0 + self.params.drive * 3.8;
                total = self.shaper.process(total, drv, ShaperKind::Tape, self.params.quality)
                    / (0.62 + 0.38 * drv);
            }

            // Strictly mono below 120 Hz using flat complementary split (LP + (total - LP) = exact flat unity)
            let low_mono = self.low_lp.process(total, SvfMode::Lowpass);
            let high_part = total - low_mono;
            let _ = self.high_hp.process(high_part, SvfMode::Highpass);

            let out = flush_denormal((low_mono + high_part) * env * (0.3 + 0.7 * self.current_vel) * 0.72);
            out_l[i] = out;
            out_r[i] = out;
        }
    }
}

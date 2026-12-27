//! SYN-02: GFunkLeadEngine (Mono dual-oscillator lead: Whistle, Saw, Talky Formant, Airy Flute)
//! Layer 0 (bit 0): Dual band-limited osc + sub, detune 0-15c, glide 20-400ms, true legato
//! Layer 1 (bit 1): Delayed vibrato (4.5-6.5 Hz, delay 150-600ms) + 24dB/oct ZDF ladder + key tracking
//! Layer 2 (bit 2): Oversampled drive + Talky formant bank / Airy flute breath layer

use crate::env::{Ahdsr, AhdsrParams};
use crate::filter::{FormantBank, SvfMode, ZdfLadder, ZdfSvf};
use crate::math::{det_exp2, det_sin, flush_denormal, midi_to_hz, Pcg32};
use crate::nonlinear::{OversampledShaper, QualityMode, ShaperKind};
use crate::osc::{BandLimitedOsc, NoiseGen, WaveShape, WaveTables};
use crate::voice::{equal_power_pan, GlideMode, NoteTrigger, PitchGlide};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GFunkMode {
    Whistle = 0,
    SawLead = 1,
    Talky = 2,
    AiryFlute = 3,
}

#[derive(Clone, Copy, Debug)]
pub struct GFunkParams {
    pub mode: GFunkMode,
    pub glide_ms: f32,      // macro 0 (20..400 ms)
    pub vib_rate_hz: f32,   // macro 1 (4.5..6.5 Hz)
    pub vib_delay_ms: f32,  // macro 2 (150..600 ms)
    pub detune_cents: f32,  // macro 3 (0..15 c)
    pub cutoff_hz: f32,     // macro 4 (400..12000 Hz)
    pub resonance: f32,     // macro 5 (0..0.85)
    pub drive: f32,         // macro 6 (0..1)
    pub formant_mix: f32,   // macro 7 (0..1) — formant/breath intensity
    pub vib_depth_cents: f32,
    pub layer_mask: u8,
    pub quality: QualityMode,
}

impl Default for GFunkParams {
    fn default() -> Self {
        Self {
            mode: GFunkMode::Whistle,
            glide_ms: 95.0,
            vib_rate_hz: 5.5,
            vib_delay_ms: 260.0,
            detune_cents: 6.0,
            cutoff_hz: 3600.0,
            resonance: 0.28,
            drive: 0.25,
            formant_mix: 0.35,
            vib_depth_cents: 18.0,
            layer_mask: 0b111,
            quality: QualityMode::Live,
        }
    }
}

pub struct GFunkLeadEngine {
    sample_rate: f32,
    pub params: GFunkParams,
    osc1: BandLimitedOsc,
    osc2: BandLimitedOsc,
    sub_osc: BandLimitedOsc,
    glide: PitchGlide,
    amp_env: Ahdsr,
    ladder: ZdfLadder,
    formant: FormantBank,
    breath_bp: ZdfSvf,
    shaper: OversampledShaper,
    noise: NoiseGen,
    rng: Pcg32,
    vib_phase: f32,
    note_age_samples: u32,
    held_notes: [u8; 8],
    held_count: usize,
    current_vel: f32,
    current_pan: f32,
    current_fine_cents: f32,
    song_detune_cents: f32,
}

impl GFunkLeadEngine {
    pub fn new(sample_rate: f32, seed: u64) -> Self {
        let mut amp_env = Ahdsr::new(
            sample_rate,
            AhdsrParams {
                attack_s: 0.012,
                hold_s: 0.0,
                decay_s: 0.18,
                sustain: 0.85,
                release_s: 0.14,
                curve: 0.5,
                loop_mode: false,
            },
        );
        amp_env.release();
        let mut breath_bp = ZdfSvf::new(sample_rate);
        breath_bp.set(2800.0, 2.2);

        Self {
            sample_rate,
            params: GFunkParams::default(),
            osc1: BandLimitedOsc::new(0.0),
            osc2: BandLimitedOsc::new(0.17),
            sub_osc: BandLimitedOsc::new(0.0),
            glide: PitchGlide::new(72.0),
            amp_env,
            ladder: ZdfLadder::new(sample_rate),
            formant: FormantBank::new(sample_rate),
            breath_bp,
            shaper: OversampledShaper::new(),
            noise: NoiseGen::new(seed.wrapping_add(17)),
            rng: Pcg32::new(seed, 13),
            vib_phase: 0.0,
            note_age_samples: 0,
            held_notes: [0; 8],
            held_count: 0,
            current_vel: 0.8,
            current_pan: 0.0,
            current_fine_cents: 0.0,
            song_detune_cents: 0.0,
        }
    }

    pub fn set_macro(&mut self, index: usize, value: f32) {
        let v = value.clamp(0.0, 1.0);
        match index {
            0 => self.params.glide_ms = 20.0 + v * 380.0,
            1 => self.params.vib_rate_hz = 4.5 + v * 2.0,
            2 => self.params.vib_delay_ms = 150.0 + v * 450.0,
            3 => self.params.detune_cents = v * 15.0,
            4 => self.params.cutoff_hz = 400.0 * det_exp2(v * 5.0), // 400..12800 Hz
            5 => self.params.resonance = v * 0.85,
            6 => self.params.drive = v,
            7 => self.params.formant_mix = v,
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

        self.current_vel = trig.vel_norm();
        self.current_pan = trig.pan;
        self.current_fine_cents = trig.fine_tune_cents + self.rng.next_bipolar() * 1.5;
        self.song_detune_cents = song_detune_cents;

        if legato {
            self.glide.glide_to(
                trig.midi_note as f32,
                self.params.glide_ms,
                self.sample_rate,
                GlideMode::ConstantTime,
            );
            // Legato: do NOT retrigger amp envelope!
            self.amp_env.trigger_legato();
        } else {
            self.glide.jump(trig.midi_note as f32);
            self.note_age_samples = 0;
            self.vib_phase = 0.0;
            // Airy flute gets softer attack
            let atk = match self.params.mode {
                GFunkMode::AiryFlute => 0.038 - self.current_vel * 0.018,
                _ => 0.015 - self.current_vel * 0.011,
            };
            self.amp_env.set_params(AhdsrParams {
                attack_s: atk.max(0.002),
                hold_s: 0.0,
                decay_s: 0.18,
                sustain: 0.86,
                release_s: 0.14,
                curve: 0.5,
                loop_mode: false,
            });
            self.amp_env.trigger();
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
            // Last-note priority return glide
            let prev = self.held_notes[self.held_count - 1];
            self.glide.glide_to(
                prev as f32,
                self.params.glide_ms,
                self.sample_rate,
                GlideMode::ConstantTime,
            );
        } else {
            self.amp_env.release();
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
        let use_osc = (mask & 1) != 0;
        let use_vib_filt = (mask & 2) != 0;
        let use_drive_formant = (mask & 4) != 0;
        let delay_samps = (self.params.vib_delay_ms * 0.001 * sr).max(1.0);
        let ramp_samps = (0.18 * sr).max(1.0);
        let (pl, pr) = equal_power_pan(self.current_pan);

        let (shape1, shape2, sub_mix) = match self.params.mode {
            GFunkMode::Whistle => (WaveShape::Sine, WaveShape::Tri, 0.14),
            GFunkMode::SawLead => (WaveShape::Saw, WaveShape::Saw, 0.22),
            GFunkMode::Talky => (WaveShape::Saw, WaveShape::Pulse, 0.18),
            GFunkMode::AiryFlute => (WaveShape::Tri, WaveShape::Sine, 0.08),
        };

        for i in 0..n {
            let env = self.amp_env.next();
            let note = self.glide.next();
            self.note_age_samples = self.note_age_samples.saturating_add(1);

            // Delayed vibrato (ramp in smoothly after vib_delay_ms)
            let vib_cents = if use_vib_filt {
                let age_f = self.note_age_samples as f32;
                let vib_env = ((age_f - delay_samps) / ramp_samps).clamp(0.0, 1.0);
                let lfo = det_sin(self.vib_phase);
                self.vib_phase += self.params.vib_rate_hz * inv_sr;
                if self.vib_phase >= 1.0 {
                    self.vib_phase -= 1.0;
                }
                lfo * vib_env * self.params.vib_depth_cents
            } else {
                0.0
            };

            let base_cents = self.current_fine_cents + self.song_detune_cents + vib_cents;
            let f1 = midi_to_hz(note, base_cents - self.params.detune_cents * 0.5);
            let f2 = f1 * det_exp2(self.params.detune_cents * (1.0 / 1200.0));
            let f_sub = f1 * 0.5;

            let mut sig = 0.0_f32;
            if use_osc {
                let s1 = self.osc1.next(tables, shape1, f1 * inv_sr, 0.38);
                let s2 = self.osc2.next(tables, shape2, f2 * inv_sr, 0.62);
                let sub = self.sub_osc.next(tables, WaveShape::Sine, f_sub * inv_sr, 0.5);
                sig = s1 * 0.52 + s2 * 0.42 + sub * sub_mix;
            }

            // Airy flute breath noise layer (also active in Talky/AiryFlute)
            if use_drive_formant && self.params.mode == GFunkMode::AiryFlute {
                if (i & 15) == 0 {
                    self.breath_bp.set((f1 * 2.2).clamp(1200.0, 5200.0), 1.8);
                }
                let breath = self.breath_bp.process(self.noise.pink(), SvfMode::Bandpass);
                sig += breath * (0.14 + 0.28 * self.params.formant_mix);
            }

            // Layer 1: 24 dB/oct ZDF Ladder with key tracking & velocity brightness
            if use_vib_filt {
                if (i & 15) == 0 {
                    let key_mult = det_exp2(((note - 60.0) / 12.0) * 0.65);
                    let vel_mult = 0.55 + 0.75 * self.current_vel;
                    let cut = (self.params.cutoff_hz * key_mult * vel_mult).clamp(180.0, 16_000.0);
                    self.ladder.set(cut, self.params.resonance);
                }
                sig = self.ladder.process(sig);
            }

            // Layer 2: Oversampled drive + optional Talky formant bank
            if use_drive_formant {
                if self.params.mode == GFunkMode::Talky || self.params.formant_mix > 0.05 {
                    if (i & 31) == 0 {
                        let vowel = (self.params.formant_mix * 0.8 + self.current_vel * 0.2).clamp(0.0, 1.0);
                        self.formant.set_vowel(vowel);
                    }
                    let form_sig = self.formant.process(sig) * 1.6;
                    let fm = if self.params.mode == GFunkMode::Talky {
                        0.45 + 0.45 * self.params.formant_mix
                    } else {
                        self.params.formant_mix * 0.22
                    };
                    sig = sig * (1.0 - fm) + form_sig * fm;
                }
                let drv = 1.0 + self.params.drive * 4.0;
                sig = self.shaper.process(sig, drv, ShaperKind::Tape, self.params.quality)
                    / (0.65 + 0.35 * drv);
            }

            let out = flush_denormal(sig * env * (0.25 + 0.75 * self.current_vel) * 0.55);
            out_l[i] = out * pl;
            out_r[i] = out * pr;
        }
    }
}

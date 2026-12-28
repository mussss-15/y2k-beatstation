//! SYN-01: VintageEPEngine (Rhodes & Wurlitzer modes)
//! Layer 0 (bit 0): FM body 1:1 (vel-scaled index 0.4-2.2) + key-scaled decay (C3 T60 in 4-9s)
//! Layer 1 (bit 1): Tine 1:14 (decay 80-250ms) + inharmonic bell partials (2.76x, 5.4x, 8.9x)
//! Layer 2 (bit 2): Key-click noise (2-6ms) + asymmetric pickup waveshaper + key-off thunk + stereo tremolo

use crate::filter::{SvfMode, ZdfSvf};
use crate::math::{det_exp, det_exp2, det_sin, flush_denormal, midi_to_hz, Pcg32};
use crate::nonlinear::{OversampledShaper, QualityMode, ShaperKind};
use crate::osc::NoiseGen;
use crate::voice::{equal_power_pan, NoteTrigger};

const MAX_EP_VOICES: usize = 12;

#[derive(Clone, Copy, Debug)]
pub struct EpParams {
    pub wurli_mode: bool,
    pub tine: f32,          // macro 0 (0..1)
    pub bell: f32,          // macro 1 (0..1)
    pub key_click: f32,     // macro 2 (0..1)
    pub warmth: f32,        // macro 3 (0..1)
    pub bark: f32,          // macro 4 (0..1)
    pub trem_rate_hz: f32,  // macro 5 (0.5..9 Hz)
    pub trem_depth: f32,    // macro 6 (0..1)
    pub release_noise: f32, // macro 7 (0..1)
    pub layer_mask: u8,     // bit 0: body, bit 1: tine+bell, bit 2: click+bark+thunk
    pub quality: QualityMode,
}

impl Default for EpParams {
    fn default() -> Self {
        Self {
            wurli_mode: false,
            tine: 0.55,
            bell: 0.45,
            key_click: 0.4,
            warmth: 0.55,
            bark: 0.45,
            trem_rate_hz: 3.8,
            trem_depth: 0.25,
            release_noise: 0.35,
            layer_mask: 0b111,
            quality: QualityMode::Live,
        }
    }
}

#[derive(Clone, Copy)]
struct EpVoice {
    active: bool,
    midi_note: u8,
    age: u64,
    freq: f32,
    vel: f32,
    pan: f32,
    body_phase: f32,
    mod_phase: f32,
    tine_phase: f32,
    bell_p1: f32,
    bell_p2: f32,
    bell_p3: f32,
    body_env: f32,
    body_decay_coeff: f32,
    tine_env: f32,
    tine_decay_coeff: f32,
    bell_env: f32,
    bell_decay_coeff: f32,
    attack_env: f32,
    attack_inc: f32,
    click_samples: u32,
    click_total: u32,
    released: bool,
    release_coeff: f32,
    thunk_env: f32,
    thunk_phase: f32,
    noise: NoiseGen,
}

impl EpVoice {
    fn new(seed: u64) -> Self {
        Self {
            active: false,
            midi_note: 60,
            age: 0,
            freq: 261.63,
            vel: 0.8,
            pan: 0.0,
            body_phase: 0.0,
            mod_phase: 0.0,
            tine_phase: 0.0,
            bell_p1: 0.0,
            bell_p2: 0.0,
            bell_p3: 0.0,
            body_env: 0.0,
            body_decay_coeff: 0.9999,
            tine_env: 0.0,
            tine_decay_coeff: 0.999,
            bell_env: 0.0,
            bell_decay_coeff: 0.9995,
            attack_env: 0.0,
            attack_inc: 0.01,
            click_samples: 0,
            click_total: 1,
            released: false,
            release_coeff: 0.998,
            thunk_env: 0.0,
            thunk_phase: 0.0,
            noise: NoiseGen::new(seed),
        }
    }
}

pub struct VintageEPEngine {
    sample_rate: f32,
    pub params: EpParams,
    voices: [EpVoice; MAX_EP_VOICES],
    shaper_l: OversampledShaper,
    shaper_r: OversampledShaper,
    tone_l: ZdfSvf,
    tone_r: ZdfSvf,
    trem_phase: f32,
    rng: Pcg32,
    clock: u64,
}

impl VintageEPEngine {
    pub fn new(sample_rate: f32, seed: u64) -> Self {
        let mut voices = [EpVoice::new(seed); MAX_EP_VOICES];
        for (i, v) in voices.iter_mut().enumerate() {
            v.noise = NoiseGen::new(seed.wrapping_add((i as u64 + 1) * 131));
        }
        let mut eng = Self {
            sample_rate,
            params: EpParams::default(),
            voices,
            shaper_l: OversampledShaper::new(),
            shaper_r: OversampledShaper::new(),
            tone_l: ZdfSvf::new(sample_rate),
            tone_r: ZdfSvf::new(sample_rate),
            trem_phase: 0.0,
            rng: Pcg32::new(seed, 11),
            clock: 0,
        };
        eng.update_filters();
        eng
    }

    pub fn set_macro(&mut self, index: usize, value: f32) {
        let v = value.clamp(0.0, 1.0);
        match index {
            0 => self.params.tine = v,
            1 => self.params.bell = v,
            2 => self.params.key_click = v,
            3 => {
                self.params.warmth = v;
                self.update_filters();
            }
            4 => self.params.bark = v,
            5 => self.params.trem_rate_hz = 0.5 + v * 8.5,
            6 => self.params.trem_depth = v,
            7 => self.params.release_noise = v,
            _ => {}
        }
    }

    fn update_filters(&mut self) {
        // Warmth 0 -> bright (9.5 kHz), Warmth 1 -> warm (2.6 kHz)
        let cutoff = 9500.0 - self.params.warmth * 6900.0;
        self.tone_l.set(cutoff, 0.72);
        self.tone_r.set(cutoff, 0.72);
    }

    pub fn note_on(&mut self, trig: NoteTrigger, song_detune_cents: f32) {
        self.clock += 1;
        // Find free voice or steal oldest
        let mut slot = 0;
        let mut oldest = u64::MAX;
        for (i, v) in self.voices.iter().enumerate() {
            if !v.active {
                slot = i;
                break;
            }
            if v.age < oldest {
                oldest = v.age;
                slot = i;
            }
        }

        let vel = trig.vel_norm();
        // Subtle deterministic repeat variation (±2.5 cents, slight timbre drift)
        let micro_cents = self.rng.next_bipolar() * 2.5;
        let freq = midi_to_hz(
            trig.midi_note as f32,
            trig.fine_tune_cents + song_detune_cents + micro_cents,
        );

        // Key scaling: C3 (MIDI 48) T60 ~ 5.8s (within 4-9s spec); higher notes decay faster
        let note_rel = (trig.midi_note as f32 - 48.0) / 24.0;
        let t60_body = (5.8 * det_exp2(-note_rel * 0.85)).clamp(1.2, 8.8);
        // -60 dB = exp(-6.907755)
        let body_decay_coeff = det_exp(-6.907755 / (t60_body * self.sample_rate));

        // Tine decay 80..250 ms scaled by key & velocity
        let tine_s = (0.09 + (1.0 - vel) * 0.08 + self.params.tine * 0.08)
            * det_exp2(-note_rel * 0.35);
        let tine_decay_coeff = det_exp(-6.907755 / (tine_s.clamp(0.06, 0.28) * self.sample_rate));

        let bell_s = (0.35 + self.params.bell * 0.45) * det_exp2(-note_rel * 0.45);
        let bell_decay_coeff = det_exp(-6.907755 / (bell_s.clamp(0.12, 1.2) * self.sample_rate));

        // Attack sharper at high velocity (1.2 ms at vel=1.0, 7 ms at vel=0.1)
        let attack_s = 0.007 - vel * 0.0058;
        let attack_inc = 1.0 / (attack_s * self.sample_rate).max(4.0);

        // Key-click 2..6 ms
        let click_ms = 2.0 + self.params.key_click * 4.0;
        let click_total = (click_ms * 0.001 * self.sample_rate) as u32;

        // Release decay ~ 90 ms
        let release_coeff = det_exp(-6.907755 / (0.09 * self.sample_rate));

        let v = &mut self.voices[slot];
        v.active = true;
        v.midi_note = trig.midi_note;
        v.age = self.clock;
        v.freq = freq;
        v.vel = vel;
        // Subtle stereo key-spread (low slightly left, high slightly right) + per-note pan
        let key_pan = ((trig.midi_note as f32 - 60.0) / 48.0).clamp(-0.35, 0.35);
        v.pan = (trig.pan + key_pan).clamp(-1.0, 1.0);
        v.body_phase = 0.0;
        v.mod_phase = 0.0;
        v.tine_phase = 0.0;
        v.bell_p1 = 0.0;
        v.bell_p2 = 0.0;
        v.bell_p3 = 0.0;
        v.body_env = 1.0;
        v.body_decay_coeff = body_decay_coeff;
        v.tine_env = 1.0;
        v.tine_decay_coeff = tine_decay_coeff;
        v.bell_env = 1.0;
        v.bell_decay_coeff = bell_decay_coeff;
        v.attack_env = 0.0;
        v.attack_inc = attack_inc;
        v.click_samples = click_total.max(1);
        v.click_total = click_total.max(1);
        v.released = false;
        v.release_coeff = release_coeff;
        v.thunk_env = 0.0;
        v.thunk_phase = 0.0;
        v.noise.reseed(self.rng.next_u32() as u64);
    }

    pub fn note_off(&mut self, midi_note: u8) {
        for v in &mut self.voices {
            if v.active && !v.released && v.midi_note == midi_note {
                v.released = true;
                v.thunk_env = 0.16 * self.params.release_noise * (0.4 + 0.6 * v.vel);
            }
        }
    }

    pub fn is_active(&self) -> bool {
        self.voices.iter().any(|v| v.active)
    }

    pub fn process_block(&mut self, out_l: &mut [f32], out_r: &mut [f32]) {
        let n = out_l.len().min(out_r.len());
        let sr = self.sample_rate;
        let inv_sr = 1.0 / sr;
        let mask = self.params.layer_mask;
        let use_body = (mask & 1) != 0;
        let use_tine = (mask & 2) != 0;
        let use_click_bark = (mask & 4) != 0;
        let wurli = self.params.wurli_mode;

        let mut voice_pan_l = [0.7071_f32; MAX_EP_VOICES];
        let mut voice_pan_r = [0.7071_f32; MAX_EP_VOICES];
        for (vi, v) in self.voices.iter().enumerate() {
            if v.active {
                let (pl, pr) = equal_power_pan(v.pan);
                voice_pan_l[vi] = pl;
                voice_pan_r[vi] = pr;
            }
        }

        for i in 0..n {
            let mut sum_l = 0.0_f32;
            let mut sum_r = 0.0_f32;

            for (vi, v) in self.voices.iter_mut().enumerate() {
                if !v.active {
                    continue;
                }

                if v.attack_env < 1.0 {
                    v.attack_env = (v.attack_env + v.attack_inc).min(1.0);
                }

                let inc = v.freq * inv_sr;
                let vel_amp = 0.18 + 0.82 * v.vel * v.vel;

                // Layer 0: FM body (1:1 Rhodes, 2:1 gritty overtone in Wurli)
                let mut sig = 0.0_f32;
                if use_body {
                    let fm_index = (0.25 + 2.2 * v.vel * v.vel) * v.body_env;
                    let mod_ratio = if wurli { 2.0 } else { 1.0 };
                    let modulator = det_sin(v.mod_phase) * fm_index * (1.0 / core::f32::consts::TAU);
                    let carrier = det_sin(v.body_phase + modulator);
                    let sub_warmth = det_sin(v.body_phase) * (0.48 - 0.25 * v.vel);
                    sig += (carrier * 0.78 + sub_warmth) * v.body_env * v.attack_env;
                    v.mod_phase += inc * mod_ratio;
                    if v.mod_phase >= 1.0 {
                        v.mod_phase -= v.mod_phase.floor();
                    }
                    v.body_phase += inc;
                    if v.body_phase >= 1.0 {
                        v.body_phase -= 1.0;
                    }
                }

                // Layer 1: 1:14 Tine + inharmonic bell partials (2.76x, 5.4x, 8.9x), velocity-sensitive
                if use_tine && (v.tine_env > 1.0e-5 || v.bell_env > 1.0e-5) {
                    let vel_bright = v.vel * v.vel * v.vel; // strong brightness scaling for 30->120 centroid lift
                    let tine = if v.tine_env > 1.0e-5 {
                        let tine_freq = v.freq * 14.0;
                        let tine_gain = if tine_freq < sr * 0.44 {
                            self.params.tine * (0.015 + 0.65 * vel_bright)
                        } else {
                            0.0
                        };
                        let t = if tine_gain > 0.0 {
                            det_sin(v.tine_phase) * v.tine_env * tine_gain
                        } else {
                            0.0
                        };
                        v.tine_phase += (tine_freq * inv_sr).min(0.45);
                        if v.tine_phase >= 1.0 {
                            v.tine_phase -= v.tine_phase.floor();
                        }
                        t
                    } else {
                        0.0
                    };

                    let bell = if v.bell_env > 1.0e-5 {
                        let b1 = if v.freq * 2.76 < sr * 0.44 {
                            det_sin(v.bell_p1) * 0.55
                        } else {
                            0.0
                        };
                        let b2 = if v.freq * 5.40 < sr * 0.44 {
                            det_sin(v.bell_p2) * 0.30
                        } else {
                            0.0
                        };
                        let b3 = if v.freq * 8.90 < sr * 0.44 {
                            det_sin(v.bell_p3) * 0.15
                        } else {
                            0.0
                        };
                        v.bell_p1 += (v.freq * 2.76 * inv_sr).min(0.45);
                        v.bell_p2 += (v.freq * 5.40 * inv_sr).min(0.45);
                        v.bell_p3 += (v.freq * 8.90 * inv_sr).min(0.45);
                        if v.bell_p1 >= 1.0 {
                            v.bell_p1 -= v.bell_p1.floor();
                        }
                        if v.bell_p2 >= 1.0 {
                            v.bell_p2 -= v.bell_p2.floor();
                        }
                        if v.bell_p3 >= 1.0 {
                            v.bell_p3 -= v.bell_p3.floor();
                        }
                        let bell_gain = self.params.bell * (0.01 + 0.55 * vel_bright);
                        (b1 + b2 + b3) * v.bell_env * bell_gain
                    } else {
                        0.0
                    };

                    sig += (tine + bell) * v.attack_env;
                }

                // Layer 2: Key-click noise burst + key-off damper thunk
                if use_click_bark {
                    if v.click_samples > 0 {
                        let frac = v.click_samples as f32 / v.click_total as f32;
                        let click = v.noise.white() * frac * frac * self.params.key_click * 0.16 * (0.3 + 0.7 * v.vel);
                        sig += click;
                        v.click_samples -= 1;
                    }
                    if v.thunk_env > 1e-4 {
                        let thunk = (det_sin(v.thunk_phase) * 0.7 + v.noise.brown() * 0.3) * v.thunk_env;
                        sig += thunk;
                        v.thunk_phase += 95.0 * inv_sr;
                        if v.thunk_phase >= 1.0 {
                            v.thunk_phase -= 1.0;
                        }
                        v.thunk_env = flush_denormal(v.thunk_env * 0.996);
                    }
                }

                let scaled = sig * vel_amp * 0.45;
                sum_l += scaled * voice_pan_l[vi];
                sum_r += scaled * voice_pan_r[vi];

                // Advance envelopes
                let decay_mult = if v.released {
                    v.release_coeff
                } else {
                    v.body_decay_coeff
                };
                v.body_env = flush_denormal(v.body_env * decay_mult);
                v.tine_env = flush_denormal(v.tine_env * v.tine_decay_coeff);
                v.bell_env = flush_denormal(v.bell_env * v.bell_decay_coeff);

                if v.body_env < 1.0e-4 && v.tine_env < 1.0e-4 && v.thunk_env < 1.0e-4 {
                    v.active = false;
                }
            }

            // Shared pickup bark waveshaper (asymmetric) + warmth tone + stereo tremolo
            let (proc_l, proc_r) = if use_click_bark {
                let drive = 1.0 + self.params.bark * (if wurli { 4.2 } else { 2.8 });
                let sl = self.shaper_l.process(sum_l, drive, ShaperKind::Asymmetric, self.params.quality)
                    / (0.65 + 0.35 * drive);
                let sr_v = self.shaper_r.process(sum_r, drive, ShaperKind::Asymmetric, self.params.quality)
                    / (0.65 + 0.35 * drive);
                (sl, sr_v)
            } else {
                (sum_l, sum_r)
            };

            let filt_l = self.tone_l.process(proc_l, SvfMode::Lowpass);
            let filt_r = self.tone_r.process(proc_r, SvfMode::Lowpass);

            // Stereo autopan tremolo (opposite phases L/R)
            let trem = det_sin(self.trem_phase);
            self.trem_phase += self.params.trem_rate_hz * inv_sr;
            if self.trem_phase >= 1.0 {
                self.trem_phase -= 1.0;
            }
            let td = self.params.trem_depth * 0.45;
            let gain_l = 1.0 - td * (0.5 + 0.5 * trem);
            let gain_r = 1.0 - td * (0.5 - 0.5 * trem);

            out_l[i] = flush_denormal(filt_l * gain_l);
            out_r[i] = flush_denormal(filt_r * gain_r);
        }
    }
}

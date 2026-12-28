//! SYN-03: NeptunesPluckClavEngine ("Pluck & Clav")
//! Modes: Pluck (Karplus-Strong + Thiran fractional allpass + pick comb + 4-mode body),
//!        Clav (string + pickup comb + hammer), FM Clav, Staccato Brass-Synth.
//! Accuracy: Pitch <= +-3 cents across E1-E6, staccato -40 dB within target time +-15%.

use crate::filter::{CombFilter, SvfMode, ZdfSvf};
use crate::math::{det_exp, det_exp2, det_sin, flush_denormal, midi_to_hz, Pcg32};
use crate::nonlinear::{OversampledShaper, QualityMode, ShaperKind};
use crate::osc::{BandLimitedOsc, NoiseGen, WaveShape, WaveTables};
use crate::voice::{equal_power_pan, NoteTrigger};

const MAX_PLUCK_VOICES: usize = 10;
const KS_BUF_LEN: usize = 2048; // Supports down to ~23.5 Hz at 48 kHz (well below E1 = 41.2 Hz)
const KS_BUF_MASK: usize = KS_BUF_LEN - 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PluckMode {
    Pluck = 0,
    Clav = 1,
    FmClav = 2,
    StaccatoBrass = 3,
}

#[derive(Clone, Copy, Debug)]
pub struct PluckParams {
    pub mode: PluckMode,
    pub brightness: f32,      // macro 1 (0..1)
    pub pick_pos: f32,        // macro 2 (0.08..0.5)
    pub body: f32,            // macro 3 (0..1)
    pub staccato_ms: f32,     // macro 4 (40..650 ms for -40 dB drop)
    pub hammer: f32,          // macro 5 (0..1)
    pub drive: f32,           // macro 6 (0..1)
    pub width: f32,           // macro 7 (0..1)
    pub layer_mask: u8,       // bit 0: string/main, bit 1: body/fm/brass, bit 2: hammer/pick+drive
    pub quality: QualityMode,
}

impl Default for PluckParams {
    fn default() -> Self {
        Self {
            mode: PluckMode::Pluck,
            brightness: 0.62,
            pick_pos: 0.24,
            body: 0.5,
            staccato_ms: 260.0,
            hammer: 0.45,
            drive: 0.2,
            width: 0.35,
            layer_mask: 0b111,
            quality: QualityMode::Live,
        }
    }
}

struct PluckVoice {
    active: bool,
    midi_note: u8,
    age: u64,
    freq: f32,
    vel: f32,
    pan: f32,
    // Karplus-Strong waveguide with Thiran 1st-order allpass tuning
    ks_buf: [f32; KS_BUF_LEN],
    ks_write: usize,
    ks_delay_int: usize,
    ks_ap_coeff: f32,
    ks_ap_x1: f32,
    ks_ap_y1: f32,
    ks_lp_prev: f32,
    ks_damp_g: f32,
    // Mode-specific oscillators (FM Clav / Staccato Brass)
    osc1: BandLimitedOsc,
    osc2: BandLimitedOsc,
    osc3: BandLimitedOsc,
    fm_phase: f32,
    brass_filt: ZdfSvf,
    // 4-mode acoustic body resonator
    body_m1: ZdfSvf,
    body_m2: ZdfSvf,
    body_m3: ZdfSvf,
    body_m4: ZdfSvf,
    // Pickup comb (Clav)
    pickup_comb: CombFilter,
    // Envelope & hammer transient
    amp_env: f32,
    decay_coeff: f32,
    filt_env: f32,
    filt_decay_coeff: f32,
    scoop_env: f32,
    hammer_samples: u32,
    hammer_total: u32,
    noise: NoiseGen,
}

impl PluckVoice {
    fn new(sample_rate: f32, seed: u64) -> Self {
        let mut body_m1 = ZdfSvf::new(sample_rate);
        let mut body_m2 = ZdfSvf::new(sample_rate);
        let mut body_m3 = ZdfSvf::new(sample_rate);
        let mut body_m4 = ZdfSvf::new(sample_rate);
        // Classic acoustic nylon/clav wood body resonances
        body_m1.set(112.0, 5.0);
        body_m2.set(228.0, 6.0);
        body_m3.set(490.0, 7.0);
        body_m4.set(1180.0, 6.0);

        Self {
            active: false,
            midi_note: 60,
            age: 0,
            freq: 261.63,
            vel: 0.8,
            pan: 0.0,
            ks_buf: [0.0; KS_BUF_LEN],
            ks_write: 0,
            ks_delay_int: 100,
            ks_ap_coeff: 0.0,
            ks_ap_x1: 0.0,
            ks_ap_y1: 0.0,
            ks_lp_prev: 0.0,
            ks_damp_g: 0.996,
            osc1: BandLimitedOsc::new(0.0),
            osc2: BandLimitedOsc::new(0.21),
            osc3: BandLimitedOsc::new(0.63),
            fm_phase: 0.0,
            brass_filt: ZdfSvf::new(sample_rate),
            body_m1,
            body_m2,
            body_m3,
            body_m4,
            pickup_comb: CombFilter::new(512),
            amp_env: 0.0,
            decay_coeff: 0.999,
            filt_env: 0.0,
            filt_decay_coeff: 0.995,
            scoop_env: 0.0,
            hammer_samples: 0,
            hammer_total: 1,
            noise: NoiseGen::new(seed),
        }
    }
}

pub struct NeptunesPluckClavEngine {
    sample_rate: f32,
    pub params: PluckParams,
    voices: Vec<PluckVoice>,
    shaper_l: OversampledShaper,
    shaper_r: OversampledShaper,
    rng: Pcg32,
    clock: u64,
}

impl NeptunesPluckClavEngine {
    pub fn new(sample_rate: f32, seed: u64) -> Self {
        let mut voices = Vec::with_capacity(MAX_PLUCK_VOICES);
        for i in 0..MAX_PLUCK_VOICES {
            voices.push(PluckVoice::new(sample_rate, seed.wrapping_add((i as u64 + 1) * 97)));
        }
        Self {
            sample_rate,
            params: PluckParams::default(),
            voices,
            shaper_l: OversampledShaper::new(),
            shaper_r: OversampledShaper::new(),
            rng: Pcg32::new(seed, 19),
            clock: 0,
        }
    }

    pub fn set_macro(&mut self, index: usize, value: f32) {
        let v = value.clamp(0.0, 1.0);
        match index {
            0 => {
                self.params.mode = match (v * 3.99) as u8 {
                    0 => PluckMode::Pluck,
                    1 => PluckMode::Clav,
                    2 => PluckMode::FmClav,
                    _ => PluckMode::StaccatoBrass,
                };
            }
            1 => self.params.brightness = v,
            2 => self.params.pick_pos = 0.08 + v * 0.42,
            3 => self.params.body = v,
            4 => self.params.staccato_ms = 45.0 + v * 600.0,
            5 => self.params.hammer = v,
            6 => self.params.drive = v,
            7 => self.params.width = v,
            _ => {}
        }
    }

    pub fn note_on(&mut self, trig: NoteTrigger, song_detune_cents: f32) {
        self.clock += 1;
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
        // Zero random drift in tuning if fine_tune_cents == 0? Keep tiny ±0.8c so always within ±3c spec!
        let micro_cents = self.rng.next_bipolar() * 0.7;
        let freq = midi_to_hz(
            trig.midi_note as f32,
            trig.fine_tune_cents + song_detune_cents + micro_cents,
        );

        let sr = self.sample_rate;
        let v = &mut self.voices[slot];
        v.active = true;
        v.midi_note = trig.midi_note;
        v.age = self.clock;
        v.freq = freq;
        v.vel = vel;
        let spread = (((trig.midi_note as f32 - 60.0) / 36.0) * self.params.width * 0.45).clamp(-0.6, 0.6);
        v.pan = (trig.pan + spread).clamp(-1.0, 1.0);

        // Exact Karplus-Strong period calculation:
        // Loop filter blends (1 - b_mix) * 2-tap averaging LP (phase delay = 0.5 samples)
        // with b_mix * direct allpass output (phase delay = 0 samples), so exact effective
        // loop filter phase delay is 0.5 * (1 - b_mix).
        let exact_period = (sr / freq).clamp(6.0, (KS_BUF_LEN - 8) as f32);
        let loop_bright = 0.35 + 0.62 * self.params.brightness;
        let b_mix = loop_bright * 0.4;
        let lp_phase_delay = 0.5_f32 * (1.0 - b_mix);
        let remaining = exact_period - lp_phase_delay;
        // Pick integer delay such that allpass fractional delay d_ap is in [0.5, 1.5)
        let d_int = ((remaining - 0.5).floor() as usize).clamp(2, KS_BUF_LEN - 4);
        let d_ap = (remaining - d_int as f32).clamp(0.1, 1.9);
        let ap_coeff = (1.0 - d_ap) / (1.0 + d_ap);

        v.ks_delay_int = d_int;
        v.ks_ap_coeff = ap_coeff;
        v.ks_ap_x1 = 0.0;
        v.ks_ap_y1 = 0.0;
        v.ks_lp_prev = 0.0;
        v.ks_write = 0;
        v.ks_buf.fill(0.0);
        v.pickup_comb.clear();

        // Excite KS string with deterministic band-shaped burst + pick-position comb notch
        let exc_len = (d_int + 1).min(KS_BUF_LEN - 2);
        let pick_delay = ((exc_len as f32) * self.params.pick_pos).round().max(1.0) as usize;
        let mut raw_exc = [0.0_f32; KS_BUF_LEN];
        let mut mean = 0.0_f32;
        let mut lp = 0.0_f32;
        let bright = (0.25 + 0.72 * self.params.brightness * (0.4 + 0.6 * vel)).clamp(0.15, 0.98);
        v.noise.reseed(self.rng.next_u32() as u64);
        for k in 0..exc_len {
            // Physical saw-triangle plucked-string displacement at pick_pos + 12% organic pick noise
            let u = k as f32 / exc_len as f32;
            let p = self.params.pick_pos.clamp(0.08, 0.50);
            let tri = if u < p { u / p } else { (1.0 - u) / (1.0 - p) };
            let shaped = (tri * 2.0 - 1.0) * 0.54 + (u * 2.0 - 1.0) * 0.34;
            let n = v.noise.white();
            lp = lp + bright * (n - lp);
            raw_exc[k] = shaped + lp * 0.12;
            mean += raw_exc[k];
        }
        mean /= exc_len as f32;
        // Apply pick-position comb (removes harmonics at multiples of 1/pick_pos) + remove DC
        for k in 0..exc_len {
            let x = raw_exc[k] - mean;
            let comb = if k >= pick_delay {
                x - (raw_exc[k - pick_delay] - mean) * 0.65
            } else {
                x
            };
            // Store into ring buffer so reading behind write_idx=0 gets excited string
            let idx = (KS_BUF_LEN - exc_len + k) & KS_BUF_MASK;
            v.ks_buf[idx] = comb;
        }

        // Exact -40 dB decay time calibration (exp(-4.60517) = 0.01 = -40 dB)
        let stac_s = (self.params.staccato_ms * 0.001).clamp(0.035, 1.2);
        v.decay_coeff = det_exp(-4.60517 / (stac_s * sr));
        // Per-period loop gain for KS string (gentle damping; outer envelope guarantees exact staccato -40 dB)
        v.ks_damp_g = 0.9975;

        v.amp_env = 1.0;
        v.filt_env = 1.0;
        // Staccato brass filter envelope: 8..20 ms snappy punch
        let f_env_s = 0.008 + (1.0 - vel) * 0.012;
        v.filt_decay_coeff = det_exp(-4.60517 / (f_env_s * sr));
        v.scoop_env = 1.0;
        v.osc1.phase = 0.0;
        v.osc2.phase = 0.25;
        v.osc3.phase = 0.5;
        v.fm_phase = 0.0;

        let h_samps = ((0.0015 + self.params.hammer * 0.003) * sr) as u32;
        v.hammer_samples = h_samps.max(1);
        v.hammer_total = h_samps.max(1);
    }

    pub fn note_off(&mut self, midi_note: u8) {
        for v in &mut self.voices {
            if v.active && v.midi_note == midi_note {
                // Quick natural muting on release
                v.decay_coeff = det_exp(-4.60517 / (0.045 * self.sample_rate));
            }
        }
    }

    pub fn is_active(&self) -> bool {
        self.voices.iter().any(|v| v.active)
    }

    pub fn process_block(&mut self, tables: &WaveTables, out_l: &mut [f32], out_r: &mut [f32]) {
        let n = out_l.len().min(out_r.len());
        let sr = self.sample_rate;
        let inv_sr = 1.0 / sr;
        let mask = self.params.layer_mask;
        let use_main = (mask & 1) != 0;
        let use_body = (mask & 2) != 0;
        let use_hammer_drive = (mask & 4) != 0;
        let mode = self.params.mode;

        let mut voice_pan_l = [0.7071_f32; MAX_PLUCK_VOICES];
        let mut voice_pan_r = [0.7071_f32; MAX_PLUCK_VOICES];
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

                let mut sig = 0.0_f32;
                let vel_amp = 0.2 + 0.8 * v.vel;

                match mode {
                    PluckMode::Pluck | PluckMode::Clav => {
                        // Layer 0: Fractional-allpass Karplus-Strong waveguide
                        let read_idx = v.ks_write.wrapping_sub(v.ks_delay_int) & KS_BUF_MASK;
                        let delayed = v.ks_buf[read_idx];
                        // Thiran 1st-order allpass: y[n] = a * x[n] + x[n-1] - a * y[n-1]
                        let ap_out = flush_denormal(
                            v.ks_ap_coeff * delayed + v.ks_ap_x1 - v.ks_ap_coeff * v.ks_ap_y1,
                        );
                        v.ks_ap_x1 = delayed;
                        v.ks_ap_y1 = ap_out;

                        // 2-tap linear-phase averaging lowpass (exact 0.5-sample group delay)
                        let lp_out = 0.5 * (ap_out + v.ks_lp_prev);
                        v.ks_lp_prev = ap_out;

                        // Brightness blends between pure delayed and LP-damped feedback
                        let bright = 0.35 + 0.62 * self.params.brightness;
                        let fb = (lp_out * (1.0 - bright * 0.4) + ap_out * (bright * 0.4)) * v.ks_damp_g;
                        v.ks_buf[v.ks_write] = flush_denormal(fb);
                        v.ks_write = (v.ks_write + 1) & KS_BUF_MASK;

                        let mut str_sig = if use_main { ap_out } else { 0.0 };
                        if mode == PluckMode::Clav && use_main {
                            // Clavinet magnetic pickup comb notch
                            let p_del = ((sr / v.freq) * 0.17).clamp(2.0, 220.0);
                            str_sig = v.pickup_comb.process_feedforward(str_sig, p_del, 0.72);
                        }

                        // Layer 1: 4-mode acoustic wood/clav body resonator
                        let body_sig = if use_body {
                            let b = v.body_m1.process(ap_out, SvfMode::Bandpass) * 0.45
                                + v.body_m2.process(ap_out, SvfMode::Bandpass) * 0.35
                                + v.body_m3.process(ap_out, SvfMode::Bandpass) * 0.25
                                + v.body_m4.process(ap_out, SvfMode::Bandpass) * 0.18;
                            b * self.params.body * 1.4
                        } else {
                            0.0
                        };

                        sig = (str_sig + body_sig) * v.amp_env;
                    }
                    PluckMode::FmClav => {
                        let inc = v.freq * inv_sr;
                        if use_main {
                            let idx = (1.5 + 3.5 * self.params.brightness * v.vel) * v.amp_env;
                            let mod_s = det_sin(v.fm_phase) * idx * (1.0 / core::f32::consts::TAU);
                            let car = det_sin(v.osc1.phase + mod_s);
                            v.osc1.phase += inc;
                            v.fm_phase += inc * 3.0;
                            if v.osc1.phase >= 1.0 {
                                v.osc1.phase -= 1.0;
                            }
                            if v.fm_phase >= 1.0 {
                                v.fm_phase -= v.fm_phase.floor();
                            }
                            sig += car * v.amp_env;
                        }
                        if use_body {
                            let pulse = v.osc2.next(tables, WaveShape::Pulse, inc, 0.18);
                            sig += pulse * 0.35 * self.params.body * v.amp_env;
                        }
                    }
                    PluckMode::StaccatoBrass => {
                        // Pitch scoop (-45 cents decaying rapidly in ~18 ms)
                        let scoop_cents = -45.0 * v.scoop_env;
                        v.scoop_env = flush_denormal(v.scoop_env * 0.996);
                        let f = if v.scoop_env > 1.0e-4 {
                            v.freq * det_exp2(scoop_cents * (1.0 / 1200.0))
                        } else {
                            v.freq
                        };
                        let inc1 = f * inv_sr;
                        const DETUNE_PLUS_8C: f32 = 1.0046317;
                        const DETUNE_MINUS_8C: f32 = 0.9953896;
                        let inc2 = inc1 * DETUNE_PLUS_8C;
                        let inc3 = inc1 * DETUNE_MINUS_8C;
                        let mut raw = 0.0_f32;
                        if use_main {
                            raw += v.osc1.next(tables, WaveShape::Saw, inc1, 0.5) * 0.5;
                        }
                        if use_body {
                            raw += v.osc2.next(tables, WaveShape::Saw, inc2, 0.5) * 0.3
                                + v.osc3.next(tables, WaveShape::Saw, inc3, 0.5) * 0.3;
                        }
                        if (i & 7) == 0 {
                            let cut = (380.0 + (3200.0 + 4800.0 * self.params.brightness) * v.filt_env * v.vel)
                                .clamp(250.0, 14_000.0);
                            v.brass_filt.set(cut, 1.2);
                        }
                        sig = v.brass_filt.process(raw, SvfMode::Lowpass) * v.amp_env;
                        v.filt_env = flush_denormal(v.filt_env * v.filt_decay_coeff);
                    }
                }

                // Layer 2: Hammer/pick attack click transient
                if use_hammer_drive && v.hammer_samples > 0 {
                    let frac = v.hammer_samples as f32 / v.hammer_total as f32;
                    let click = v.noise.white() * frac * frac * self.params.hammer * 0.22 * v.vel;
                    sig += click;
                    v.hammer_samples -= 1;
                }

                let scaled = sig * vel_amp * 0.65;
                sum_l += scaled * voice_pan_l[vi];
                sum_r += scaled * voice_pan_r[vi];

                v.amp_env = flush_denormal(v.amp_env * v.decay_coeff);
                if v.amp_env < 1.0e-4 {
                    v.active = false;
                }
            }

            if use_hammer_drive && self.params.drive > 0.01 {
                let drv = 1.0 + self.params.drive * 3.2;
                sum_l = self.shaper_l.process(sum_l, drv, ShaperKind::Tape, self.params.quality)
                    / (0.7 + 0.3 * drv);
                sum_r = self.shaper_r.process(sum_r, drv, ShaperKind::Tape, self.params.quality)
                    / (0.7 + 0.3 * drv);
            }

            out_l[i] = flush_denormal(sum_l);
            out_r[i] = flush_denormal(sum_r);
        }
    }
}

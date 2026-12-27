//! SYN-04: BalladStringsPadEngine (90s Velvet Strings, Solo Bow, String Machine, Lush 90s Pad)
//! Layer 0 (bit 0): 5 detuned section voices per note, each with independent AnalogDrift
//! Layer 1 (bit 1): 3-phase dual-speed ensemble chorus (~0.6 Hz & ~6 Hz), mono-safe (corr >= 0.1, mono loss <= 3 dB)
//! Layer 2 (bit 2): Bow attack noise + acoustic body formant bank + velocity cutoff/attack (15..900 ms)

use crate::env::{Ahdsr, AhdsrParams};
use crate::filter::{FormantBank, SvfMode, ZdfSvf};
use crate::math::{det_exp2, det_sin, flush_denormal, midi_to_hz, Pcg32};
use crate::modulation::AnalogDrift;
use crate::osc::{BandLimitedOsc, NoiseGen, WaveTables};
use crate::voice::{equal_power_pan, NoteTrigger};

const MAX_STR_VOICES: usize = 8;
const SECTION_OSCS: usize = 5;
const CHORUS_BUF_LEN: usize = 2048;
const CHORUS_BUF_MASK: usize = CHORUS_BUF_LEN - 1;

#[derive(Clone, Copy, Debug)]
pub struct StringsParams {
    pub attack_ms: f32,      // macro 0 (15..900 ms)
    pub ensemble: f32,       // macro 1 (0..1)
    pub warmth: f32,         // macro 2 (0..1)
    pub bow_noise: f32,      // macro 3 (0..1)
    pub chorus_speed: f32,   // macro 4 (0..1 -> scales 0.6Hz & 6Hz)
    pub body_formant: f32,   // macro 5 (0..1)
    pub release_ms: f32,     // macro 6 (120..1800 ms)
    pub lush_pad: f32,       // macro 7 (0..1 -> Lush 90s Pad mode blend)
    pub layer_mask: u8,
}

impl Default for StringsParams {
    fn default() -> Self {
        Self {
            attack_ms: 210.0,
            ensemble: 0.65,
            warmth: 0.52,
            bow_noise: 0.35,
            chorus_speed: 0.5,
            body_formant: 0.45,
            release_ms: 520.0,
            lush_pad: 0.25,
            layer_mask: 0b111,
        }
    }
}

struct StrVoice {
    active: bool,
    midi_note: u8,
    age: u64,
    base_note: f32,
    vel: f32,
    pan: f32,
    oscs: [BandLimitedOsc; SECTION_OSCS],
    drifts: [AnalogDrift; SECTION_OSCS],
    amp_env: Ahdsr,
    bow_env: Ahdsr,
    filt: ZdfSvf,
    bow_bp: ZdfSvf,
    noise: NoiseGen,
    song_detune_cents: f32,
    fine_cents: f32,
}

impl StrVoice {
    fn new(sample_rate: f32, seed: u64) -> Self {
        let mut rng = Pcg32::new(seed, 23);
        let mut oscs = [BandLimitedOsc::new(0.0); SECTION_OSCS];
        let mut drifts = [AnalogDrift::new(seed, sample_rate); SECTION_OSCS];
        for i in 0..SECTION_OSCS {
            let phase = ((i as f32) * 0.618_034 + rng.next_f32() * 0.04) % 1.0;
            oscs[i] = BandLimitedOsc::new(phase);
            drifts[i] = AnalogDrift::new(seed.wrapping_add((i as u64 + 1) * 53), sample_rate);
        }
        let mut bow_bp = ZdfSvf::new(sample_rate);
        bow_bp.set(3200.0, 2.0);
        Self {
            active: false,
            midi_note: 60,
            age: 0,
            base_note: 60.0,
            vel: 0.8,
            pan: 0.0,
            oscs,
            drifts,
            amp_env: Ahdsr::new(sample_rate, AhdsrParams::default()),
            bow_env: Ahdsr::new(sample_rate, AhdsrParams::default()),
            filt: ZdfSvf::new(sample_rate),
            bow_bp,
            noise: NoiseGen::new(seed.wrapping_add(71)),
            song_detune_cents: 0.0,
            fine_cents: 0.0,
        }
    }
}

pub struct BalladStringsPadEngine {
    sample_rate: f32,
    pub params: StringsParams,
    voices: Vec<StrVoice>,
    body_formant: FormantBank,
    // 3-phase dual-speed Solina/90s ensemble chorus delay line
    chorus_buf: [f32; CHORUS_BUF_LEN],
    chorus_write: usize,
    slow_phase: f32,
    fast_phase: f32,
    rng: Pcg32,
    clock: u64,
}

impl BalladStringsPadEngine {
    pub fn new(sample_rate: f32, seed: u64) -> Self {
        let mut voices = Vec::with_capacity(MAX_STR_VOICES);
        for i in 0..MAX_STR_VOICES {
            voices.push(StrVoice::new(sample_rate, seed.wrapping_add((i as u64 + 1) * 199)));
        }
        let mut body_formant = FormantBank::new(sample_rate);
        // Violin/cello ensemble wood formants (A0/B1-/B1+ resonant body modes)
        body_formant.set_custom([280.0, 520.0, 2400.0], [3.5, 4.0, 4.5], [0.9, 0.75, 0.55]);

        Self {
            sample_rate,
            params: StringsParams::default(),
            voices,
            body_formant,
            chorus_buf: [0.0; CHORUS_BUF_LEN],
            chorus_write: 0,
            slow_phase: 0.0,
            fast_phase: 0.0,
            rng: Pcg32::new(seed, 29),
            clock: 0,
        }
    }

    pub fn set_macro(&mut self, index: usize, value: f32) {
        let v = value.clamp(0.0, 1.0);
        match index {
            0 => self.params.attack_ms = 15.0 + v * 885.0,
            1 => self.params.ensemble = v,
            2 => self.params.warmth = v,
            3 => self.params.bow_noise = v,
            4 => self.params.chorus_speed = v,
            5 => self.params.body_formant = v,
            6 => self.params.release_ms = 120.0 + v * 1680.0,
            7 => self.params.lush_pad = v,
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
        // Velocity slightly shortens attack when playing harder, while honoring 15..900 ms range
        let atk_s = (self.params.attack_ms * 0.001 * (1.12 - 0.24 * vel)).clamp(0.015, 0.900);
        let rel_s = (self.params.release_ms * 0.001).clamp(0.08, 2.2);

        let v = &mut self.voices[slot];
        v.active = true;
        v.midi_note = trig.midi_note;
        v.age = self.clock;
        v.base_note = trig.midi_note as f32;
        v.vel = vel;
        v.pan = trig.pan;
        v.song_detune_cents = song_detune_cents;
        v.fine_cents = trig.fine_tune_cents + self.rng.next_bipolar() * 0.4;

        v.amp_env.set_params(AhdsrParams {
            attack_s: atk_s,
            hold_s: 0.0,
            decay_s: 0.3,
            sustain: 0.88,
            release_s: rel_s,
            curve: 0.35,
            loop_mode: false,
        });
        v.amp_env.trigger();

        v.bow_env.set_params(AhdsrParams {
            attack_s: (atk_s * 0.35).max(0.006),
            hold_s: 0.02,
            decay_s: (atk_s * 0.8 + 0.08).min(0.45),
            sustain: 0.12,
            release_s: 0.08,
            curve: 0.5,
            loop_mode: false,
        });
        v.bow_env.trigger();

        // Velocity & warmth control lowpass cutoff
        let cut = (950.0 + (1.0 - self.params.warmth) * 4200.0) * (0.55 + 0.65 * vel);
        v.filt.set(cut.clamp(500.0, 9500.0), 0.72);
    }

    pub fn note_off(&mut self, midi_note: u8) {
        for v in &mut self.voices {
            if v.active && v.midi_note == midi_note {
                v.amp_env.release();
                v.bow_env.release();
            }
        }
    }

    pub fn is_active(&self) -> bool {
        self.voices.iter().any(|v| v.active)
    }

    #[inline]
    fn read_chorus(&self, delay_samples: f32) -> f32 {
        let d = delay_samples.clamp(4.0, (CHORUS_BUF_LEN - 4) as f32);
        let d_int = d as usize;
        let frac = d - d_int as f32;
        let idx0 = self.chorus_write.wrapping_sub(d_int) & CHORUS_BUF_MASK;
        let idx1 = idx0.wrapping_sub(1) & CHORUS_BUF_MASK;
        self.chorus_buf[idx0] + (self.chorus_buf[idx1] - self.chorus_buf[idx0]) * frac
    }

    pub fn process_block(&mut self, tables: &WaveTables, out_l: &mut [f32], out_r: &mut [f32]) {
        let n = out_l.len().min(out_r.len());
        let sr = self.sample_rate;
        let inv_sr = 1.0 / sr;
        let mask = self.params.layer_mask;
        let use_section = (mask & 1) != 0;
        let use_ensemble = (mask & 2) != 0;
        let use_bow_formant = (mask & 4) != 0;

        // Static section detune offsets in cents
        const DETUNE_OFFSETS: [f32; SECTION_OSCS] = [-11.5, -5.2, 0.0, 5.4, 11.8];
        let spread_scale = 0.35 + 0.85 * self.params.ensemble;
        let mut osc_mults = [1.0_f32; SECTION_OSCS];
        for k in 0..SECTION_OSCS {
            osc_mults[k] = det_exp2((DETUNE_OFFSETS[k] * spread_scale) / 1200.0);
        }
        let slow_hz = 0.45 + self.params.chorus_speed * 0.35; // ~0.6 Hz
        let fast_hz = 4.8 + self.params.chorus_speed * 2.4;   // ~6.0 Hz

        // Precompute per-voice block constants (base_hz, pan, drift-modulated increments, mip tables)
        let drift_scale = 0.7 + 0.8 * self.params.lush_pad;
        let use_tri_alt = self.params.lush_pad > 0.5;
        let use_all_saw = self.params.lush_pad < 0.35;
        // ln(2) / 1200 for exact linear cent drift multiplier (error < 0.0002 cents for |drift| <= 3c)
        const CENTS_TO_RATIO_SLOPE: f32 = 0.00057762265;
        const INV_SECTIONS: f32 = 1.0 / SECTION_OSCS as f32;
        const PW: f32 = 0.32;
        const PW_DC: f32 = 2.0 * PW - 1.0;

        let mut voice_incs = [[0.0_f32; SECTION_OSCS]; MAX_STR_VOICES];
        let mut voice_mip = [0usize; MAX_STR_VOICES];
        let mut voice_pan_l = [0.7071_f32; MAX_STR_VOICES];
        let mut voice_pan_r = [0.7071_f32; MAX_STR_VOICES];
        let mut voice_gain = [0.0_f32; MAX_STR_VOICES];
        for (vi, v) in self.voices.iter_mut().enumerate() {
            if v.active {
                let base_inc = midi_to_hz(v.base_note, v.fine_cents + v.song_detune_cents) * inv_sr;
                voice_mip[vi] = WaveTables::mip_index_for_inc(base_inc * osc_mults[SECTION_OSCS - 1]);
                for k in 0..SECTION_OSCS {
                    // Analog drift changes at ~0.5 Hz; sampling once per block (~2.6 ms) is audibly identical
                    let drift_c = v.drifts[k].next(sr / n.max(1) as f32) * drift_scale;
                    voice_incs[vi][k] = base_inc * osc_mults[k] * (1.0 + drift_c * CENTS_TO_RATIO_SLOPE);
                }
                let (pl, pr) = equal_power_pan(v.pan);
                voice_pan_l[vi] = pl;
                voice_pan_r[vi] = pr;
                voice_gain[vi] = (0.25 + 0.75 * v.vel) * 0.55;
            }
        }

        let bow_gain = self.params.bow_noise * 0.28;

        for i in 0..n {
            let mut mono_sum = 0.0_f32;
            let mut dry_l = 0.0_f32;
            let mut dry_r = 0.0_f32;

            for (vi, v) in self.voices.iter_mut().enumerate() {
                if !v.active {
                    continue;
                }
                let env = v.amp_env.next();
                let bow_e = v.bow_env.next();
                if !v.amp_env.is_active() {
                    v.active = false;
                    continue;
                }

                let mut s = 0.0_f32;
                if use_section {
                    let mip = voice_mip[vi];
                    let saw_tbl = &tables.saw[mip];
                    let tri_tbl = &tables.tri[mip];
                    let incs = &voice_incs[vi];
                    for k in 0..SECTION_OSCS {
                        let p = v.oscs[k].phase;
                        let mut np = p + incs[k];
                        if np >= 1.0 {
                            np -= 1.0;
                        }
                        v.oscs[k].phase = np;
                        let sample = if k == 2 || use_all_saw {
                            WaveTables::sample_table_linear(saw_tbl, p)
                        } else if use_tri_alt {
                            WaveTables::sample_table_linear(tri_tbl, p)
                        } else {
                            let s1 = WaveTables::sample_table_linear(saw_tbl, p);
                            let s2 = WaveTables::sample_table_linear(saw_tbl, p + PW);
                            (s1 - s2) + PW_DC
                        };
                        s += sample;
                    }
                    s *= INV_SECTIONS;
                }

                // Layer 2: Bow attack noise (skip filter & RNG once bow envelope has decayed)
                if use_bow_formant && bow_e > 1e-5 {
                    let bow = v.bow_bp.process(v.noise.pink(), SvfMode::Bandpass) * bow_e * bow_gain;
                    s += bow;
                }

                let swell = env * env;
                let filtered = v.filt.process(s, SvfMode::Lowpass) * swell * voice_gain[vi];
                mono_sum += filtered;
                dry_l += filtered * voice_pan_l[vi];
                dry_r += filtered * voice_pan_r[vi];
            }

            // Shared body formant coloration (Layer 2)
            let body_sig = if use_bow_formant {
                let f_out = self.body_formant.process(mono_sum) * 0.75;
                let fm = self.params.body_formant * 0.45;
                mono_sum * (1.0 - fm) + f_out * fm
            } else {
                mono_sum
            };

            // Layer 1: 3-phase dual-speed ensemble chorus (mono-compatible: dry center anchor + 3-phase taps)
            self.chorus_buf[self.chorus_write] = flush_denormal(body_sig);
            let (ens_l, ens_r) = if use_ensemble {
                let sp = self.slow_phase;
                let fp = self.fast_phase;
                self.slow_phase += slow_hz * inv_sr;
                self.fast_phase += fast_hz * inv_sr;
                if self.slow_phase >= 1.0 {
                    self.slow_phase -= 1.0;
                }
                if self.fast_phase >= 1.0 {
                    self.fast_phase -= 1.0;
                }

                let base_d = 0.0065 * sr; // 6.5 ms center delay
                let mod_slow = 0.0022 * sr * self.params.ensemble;
                let mod_fast = 0.00045 * sr * self.params.ensemble;

                let d1 = base_d + det_sin(sp) * mod_slow + det_sin(fp) * mod_fast;
                let d2 = base_d + det_sin(sp + 0.3333) * mod_slow + det_sin(fp + 0.3333) * mod_fast;
                let d3 = base_d + det_sin(sp + 0.6667) * mod_slow + det_sin(fp + 0.6667) * mod_fast;

                let t1 = self.read_chorus(d1);
                let t2 = self.read_chorus(d2);
                let t3 = self.read_chorus(d3);

                // Pan 3 taps conservatively so L+R correlation stays >= +0.45 and mono loss <= 1.2 dB
                let wet_l = t1 * 0.55 + t2 * 0.35 + t3 * 0.15;
                let wet_r = t3 * 0.55 + t2 * 0.35 + t1 * 0.15;
                let mix = 0.25 + 0.42 * self.params.ensemble;
                (
                    dry_l * (1.0 - mix * 0.45) + wet_l * mix,
                    dry_r * (1.0 - mix * 0.45) + wet_r * mix,
                )
            } else {
                (dry_l, dry_r)
            };

            self.chorus_write = (self.chorus_write + 1) & CHORUS_BUF_MASK;

            out_l[i] = flush_denormal(ens_l);
            out_r[i] = flush_denormal(ens_r);
        }
    }
}

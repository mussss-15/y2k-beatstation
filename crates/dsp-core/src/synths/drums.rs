//! SYN-06: ProDrumSynthEngine — 8 pieces x >=3 models each (8 kits).
//! Every piece has 3 independently ablatable layers:
//!   bit 0: Transient | bit 1: Body | bit 2: Tail/Noise
//! Per-hit deterministic variation: pitch +-8 cents, decay +-4%, fresh noise seed from PCG32.
//! Open Hat chokes cleanly with click-free 4 ms fade when Closed Hat triggers.

use crate::filter::{SvfMode, ZdfSvf};
use crate::math::{det_exp, det_exp2, det_sin, flush_denormal, Pcg32};
use crate::nonlinear::{OversampledShaper, QualityMode, ShaperKind};
use crate::osc::NoiseGen;
use crate::voice::{equal_power_pan, NoteTrigger};

pub const NUM_DRUM_PIECES: usize = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DrumPiece {
    Kick = 0,
    Snare = 1,
    Clap = 2,
    Rim = 3,
    ClosedHat = 4,
    OpenHat = 5,
    ShakerPerc = 6,
    CrashFx = 7,
}

impl DrumPiece {
    pub fn from_midi_note(note: u8) -> Self {
        match note {
            35 | 36 => Self::Kick,
            38 | 40 => Self::Snare,
            39 => Self::Clap,
            37 => Self::Rim,
            42 | 44 => Self::ClosedHat,
            46 => Self::OpenHat,
            54 | 62 | 63 | 64 | 70 | 82 => Self::ShakerPerc,
            49 | 51 | 55 | 57 => Self::CrashFx,
            n => match n % 8 {
                0 => Self::Kick,
                1 => Self::Snare,
                2 => Self::Clap,
                3 => Self::Rim,
                4 => Self::ClosedHat,
                5 => Self::OpenHat,
                6 => Self::ShakerPerc,
                _ => Self::CrashFx,
            },
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct DrumParams {
    pub kit_id: u8,         // 0..7 (8 kits)
    pub tune_semis: f32,    // macro 1 (-12..+12)
    pub decay_scale: f32,   // macro 2 (0.4..1.8)
    pub punch: f32,         // macro 3 (0..1)
    pub tone: f32,          // macro 4 (0..1)
    pub drive: f32,         // macro 5 (0..1)
    pub room: f32,          // macro 6 (0..1)
    pub snap: f32,          // macro 7 (0..1)
    pub layer_mask: u8,     // bit 0: transient, bit 1: body, bit 2: tail/noise
    pub quality: QualityMode,
}

impl Default for DrumParams {
    fn default() -> Self {
        Self {
            kit_id: 0,
            tune_semis: 0.0,
            decay_scale: 1.0,
            punch: 0.65,
            tone: 0.55,
            drive: 0.35,
            room: 0.32,
            snap: 0.6,
            layer_mask: 0b111,
            quality: QualityMode::Live,
        }
    }
}

struct PieceState {
    active: bool,
    piece: DrumPiece,
    model: u8, // 0, 1, 2 (3+ models per piece)
    vel: f32,
    pan: f32,
    sample_pos: u32,
    pitch_mult: f32,
    decay_mult: f32,
    // Oscillators / phases
    p0: f32,
    p1: f32,
    p2: f32,
    hat_phases: [f32; 6],
    crash_phases: [f32; 12],
    // Envelopes
    body_env: f32,
    body_coeff: f32,
    sub_env: f32,
    sub_coeff: f32,
    tail_env: f32,
    tail_coeff: f32,
    choke_gain: f32,
    choke_coeff: f32,
    choking: bool,
    // Filters & noise
    filt1: ZdfSvf,
    filt2: ZdfSvf,
    noise_l: NoiseGen,
    noise_r: NoiseGen,
    // Clap micro-jittered burst times in samples
    clap_bursts: [u32; 4],
}

impl PieceState {
    fn new(piece: DrumPiece, sample_rate: f32, seed: u64) -> Self {
        Self {
            active: false,
            piece,
            model: 0,
            vel: 1.0,
            pan: 0.0,
            sample_pos: 0,
            pitch_mult: 1.0,
            decay_mult: 1.0,
            p0: 0.0,
            p1: 0.0,
            p2: 0.0,
            hat_phases: [0.0; 6],
            crash_phases: [0.0; 12],
            body_env: 0.0,
            body_coeff: 0.999,
            sub_env: 0.0,
            sub_coeff: 0.999,
            tail_env: 0.0,
            tail_coeff: 0.999,
            choke_gain: 1.0,
            choke_coeff: 1.0,
            choking: false,
            filt1: ZdfSvf::new(sample_rate),
            filt2: ZdfSvf::new(sample_rate),
            noise_l: NoiseGen::new(seed),
            noise_r: NoiseGen::new(seed.wrapping_add(999)),
            clap_bursts: [0, 480, 1008, 1584],
        }
    }
}

pub struct ProDrumSynthEngine {
    sample_rate: f32,
    pub params: DrumParams,
    pieces: Vec<PieceState>,
    shaper_l: OversampledShaper,
    shaper_r: OversampledShaper,
    rng: Pcg32,
}

impl ProDrumSynthEngine {
    pub fn new(sample_rate: f32, seed: u64) -> Self {
        let all = [
            DrumPiece::Kick,
            DrumPiece::Snare,
            DrumPiece::Clap,
            DrumPiece::Rim,
            DrumPiece::ClosedHat,
            DrumPiece::OpenHat,
            DrumPiece::ShakerPerc,
            DrumPiece::CrashFx,
        ];
        let mut pieces = Vec::with_capacity(NUM_DRUM_PIECES);
        for (i, &p) in all.iter().enumerate() {
            pieces.push(PieceState::new(p, sample_rate, seed.wrapping_add((i as u64 + 1) * 257)));
        }
        Self {
            sample_rate,
            params: DrumParams::default(),
            pieces,
            shaper_l: OversampledShaper::new(),
            shaper_r: OversampledShaper::new(),
            rng: Pcg32::new(seed, 41),
        }
    }

    pub fn set_macro(&mut self, index: usize, value: f32) {
        let v = value.clamp(0.0, 1.0);
        match index {
            0 => self.params.kit_id = ((v * 7.99) as u8).min(7),
            1 => self.params.tune_semis = (v - 0.5) * 24.0,
            2 => self.params.decay_scale = 0.4 + v * 1.4,
            3 => self.params.punch = v,
            4 => self.params.tone = v,
            5 => self.params.drive = v,
            6 => self.params.room = v,
            7 => self.params.snap = v,
            _ => {}
        }
    }

    pub fn trigger_piece(
        &mut self,
        piece: DrumPiece,
        trig: NoteTrigger,
        song_detune_cents: f32,
        tune_with_song: bool,
    ) {
        let sr = self.sample_rate;

        // Closed Hat chokes Open Hat click-free (~4 ms fade)
        if piece == DrumPiece::ClosedHat {
            let oh = &mut self.pieces[DrumPiece::OpenHat as usize];
            if oh.active {
                oh.choking = true;
                oh.choke_coeff = det_exp(-6.907755 / (0.004 * sr).max(16.0));
            }
        }

        // Per-hit deterministic variation: pitch ±8 cents, decay ±4%, fresh noise seed
        let hit_pitch_cents = self.rng.next_bipolar() * 8.0;
        let hit_decay_mult = 1.0 + self.rng.next_bipolar() * 0.04;
        let total_cents = self.params.tune_semis * 100.0
            + trig.fine_tune_cents
            + hit_pitch_cents
            + if tune_with_song { song_detune_cents } else { 0.0 };
        let pitch_mult = det_exp2(total_cents / 1200.0);
        let decay_mult = (self.params.decay_scale * hit_decay_mult).clamp(0.25, 2.5);

        let seed_l = self.rng.next_u32() as u64;
        let seed_r = self.rng.next_u32() as u64;
        // Clap burst jitter ±1.5 ms
        let j1 = (self.rng.next_bipolar() * 0.0015 * sr) as i32;
        let j2 = (self.rng.next_bipolar() * 0.0015 * sr) as i32;
        let j3 = (self.rng.next_bipolar() * 0.0015 * sr) as i32;

        // Select piece model (0..2) from kit_id so all 8 kits have distinct combinations
        let model = ((self.params.kit_id as usize + piece as usize) % 3) as u8;

        let st = &mut self.pieces[piece as usize];
        st.active = true;
        st.model = model;
        st.vel = trig.vel_norm();
        st.pan = trig.pan;
        st.sample_pos = 0;
        st.pitch_mult = pitch_mult;
        st.decay_mult = decay_mult;
        st.p0 = 0.0;
        st.p1 = 0.0;
        st.p2 = 0.0;
        st.choking = false;
        st.choke_gain = 1.0;
        st.noise_l.reseed(seed_l);
        st.noise_r.reseed(seed_r);
        st.filt1.reset();
        st.filt2.reset();

        match piece {
            DrumPiece::Kick => {
                // Decay 180..450 ms depending on model (dry VA tight vs G-Funk/808 long)
                let base_dec = match model {
                    0 => 0.21,
                    1 => 0.30,
                    _ => 0.42,
                };
                st.body_env = 1.0;
                st.body_coeff = det_exp(-6.907755 / (base_dec * decay_mult * sr));
                st.sub_env = 1.0;
                st.sub_coeff = det_exp(-6.907755 / ((base_dec * 1.15) * decay_mult * sr));
                st.tail_env = 1.0;
                st.tail_coeff = det_exp(-6.907755 / (0.065 * decay_mult * sr));
                st.filt1.set(2600.0 + self.params.tone * 1400.0, 1.4); // click BP
                st.filt2.set(320.0, 0.9); // short room body
            }
            DrumPiece::Snare => {
                let body_dec = match model {
                    0 => 0.095,
                    1 => 0.12,
                    _ => 0.14,
                };
                let noise_dec = match model {
                    0 => 0.13,
                    1 => 0.17,
                    _ => 0.22,
                };
                st.body_env = 1.0;
                st.body_coeff = det_exp(-6.907755 / (body_dec * decay_mult * sr));
                st.tail_env = 1.0;
                st.tail_coeff = det_exp(-6.907755 / (noise_dec * decay_mult * sr));
                st.filt1.set(2200.0 + self.params.tone * 4200.0, 0.7);
                st.filt2.set(350.0, 0.7);
            }
            DrumPiece::Clap => {
                st.clap_bursts = [
                    0,
                    ((0.010 * sr) as i32 + j1).max(64) as u32,
                    ((0.021 * sr) as i32 + j2).max(128) as u32,
                    ((0.033 * sr) as i32 + j3).max(192) as u32,
                ];
                let tail_dec = match model {
                    0 => 0.13,
                    1 => 0.165,
                    _ => 0.20,
                };
                st.body_env = 1.0;
                st.tail_env = 1.0;
                st.tail_coeff = det_exp(-6.907755 / (tail_dec * decay_mult * sr));
                st.filt1.set(1100.0 + self.params.tone * 450.0, 1.3);
                st.filt2.set(1350.0 + self.params.tone * 600.0, 1.1);
            }
            DrumPiece::Rim => {
                let dec = match model {
                    0 => 0.018,
                    1 => 0.025,
                    _ => 0.034,
                };
                st.body_env = 1.0;
                st.body_coeff = det_exp(-6.907755 / (dec * decay_mult * sr));
                st.tail_env = 1.0;
                st.tail_coeff = det_exp(-6.907755 / (0.008 * sr));
                st.filt1.set(2400.0, 1.5);
            }
            DrumPiece::ClosedHat => {
                let dec = match model {
                    0 => 0.035,
                    1 => 0.048,
                    _ => 0.060,
                };
                st.body_env = 1.0;
                st.body_coeff = det_exp(-6.907755 / (dec * decay_mult * sr));
                st.tail_env = 1.0;
                st.tail_coeff = det_exp(-6.907755 / ((dec * 0.85) * decay_mult * sr));
                st.filt1.set(7200.0 + self.params.tone * 1800.0, 0.85);
            }
            DrumPiece::OpenHat => {
                let dec = match model {
                    0 => 0.26,
                    1 => 0.36,
                    _ => 0.48,
                };
                st.body_env = 1.0;
                st.body_coeff = det_exp(-6.907755 / (dec * decay_mult * sr));
                st.tail_env = 1.0;
                st.tail_coeff = det_exp(-6.907755 / ((dec * 0.9) * decay_mult * sr));
                st.filt1.set(6800.0 + self.params.tone * 2000.0, 0.8);
            }
            DrumPiece::ShakerPerc => {
                // Model 0: Shaker (2-beat back-forth), Model 1: Conga, Model 2: Tambourine
                let dec = match model {
                    0 => 0.085,
                    1 => 0.19,
                    _ => 0.14,
                };
                st.body_env = 1.0;
                st.body_coeff = det_exp(-6.907755 / (dec * decay_mult * sr));
                st.tail_env = 1.0;
                st.tail_coeff = det_exp(-6.907755 / ((dec * 1.1) * decay_mult * sr));
                st.filt1.set(if model == 1 { 420.0 } else { 6500.0 + self.params.tone * 2000.0 }, 1.2);
            }
            DrumPiece::CrashFx => {
                // Model 0: Crash cymbal (12 inharmonic partials), Model 1: Riser, Model 2: Impact/Vinyl brake
                let dec = match model {
                    0 => 1.6,
                    1 => 1.8,
                    _ => 1.3,
                };
                st.body_env = 1.0;
                st.body_coeff = det_exp(-6.907755 / (dec * decay_mult * sr));
                st.tail_env = 1.0;
                st.tail_coeff = det_exp(-6.907755 / ((dec * 1.1) * decay_mult * sr));
                st.filt1.set(4200.0 + self.params.tone * 3500.0, 0.7);
            }
        }
    }

    pub fn note_on(&mut self, trig: NoteTrigger, song_detune_cents: f32, tune_with_song: bool) {
        let piece = DrumPiece::from_midi_note(trig.midi_note);
        self.trigger_piece(piece, trig, song_detune_cents, tune_with_song);
    }

    pub fn is_active(&self) -> bool {
        self.pieces.iter().any(|p| p.active)
    }

    pub fn process_block(&mut self, out_l: &mut [f32], out_r: &mut [f32]) {
        let n = out_l.len().min(out_r.len());
        let sr = self.sample_rate;
        let inv_sr = 1.0 / sr;
        let mask = self.params.layer_mask;
        let use_trans = (mask & 1) != 0;
        let use_body = (mask & 2) != 0;
        let use_tail = (mask & 4) != 0;

        // 6 metallic square frequencies (TR-808/Y2K hat ratios)
        const HAT_FREQS: [f32; 6] = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
        // 12 inharmonic crash partials
        const CRASH_FREQS: [f32; 12] = [
            312.0, 467.0, 629.0, 881.0, 1143.0, 1489.0, 1933.0, 2477.0, 3191.0, 4073.0, 5281.0,
            6827.0,
        ];

        for i in 0..n {
            let mut sum_l = 0.0_f32;
            let mut sum_r = 0.0_f32;

            for st in &mut self.pieces {
                if !st.active {
                    continue;
                }

                let t_s = st.sample_pos as f32 * inv_sr;
                let mut l = 0.0_f32;
                let mut r = 0.0_f32;

                match st.piece {
                    DrumPiece::Kick => {
                        // Transient: 1..3 ms click at 2-4 kHz
                        let trans = if use_trans && t_s < 0.003 {
                            let env = 1.0 - t_s / 0.003;
                            st.filt1.process(st.noise_l.white(), SvfMode::Bandpass)
                                * env
                                * env
                                * (0.35 + 0.55 * self.params.punch)
                        } else {
                            0.0
                        };
                        // Body: sine sweep 180 -> 48 Hz (tau ~ 28 ms) + dedicated sub layer
                        let body = if use_body {
                            let f_end = match st.model {
                                0 => 52.0,
                                1 => 48.0,
                                _ => 43.0,
                            } * st.pitch_mult;
                            let f_start = (180.0 + 40.0 * self.params.punch) * st.pitch_mult;
                            let freq = f_end + (f_start - f_end) * det_exp(-t_s / 0.028);
                            let s_body = det_sin(st.p0) * st.body_env;
                            let s_sub = det_sin(st.p1) * st.sub_env * 0.42;
                            st.p0 += freq * inv_sr;
                            st.p1 += f_end * inv_sr;
                            if st.p0 >= 1.0 {
                                st.p0 -= 1.0;
                            }
                            if st.p1 >= 1.0 {
                                st.p1 -= 1.0;
                            }
                            s_body * 0.85 + s_sub
                        } else {
                            0.0
                        };
                        // Tail: short room thump 40..80 ms
                        let tail = if use_tail {
                            st.filt2.process(st.noise_l.brown(), SvfMode::Lowpass)
                                * st.tail_env
                                * self.params.room
                                * 0.25
                        } else {
                            0.0
                        };
                        let mono = (trans + body + tail) * 0.92;
                        l = mono;
                        r = mono;
                        st.body_env = flush_denormal(st.body_env * st.body_coeff);
                        st.sub_env = flush_denormal(st.sub_env * st.sub_coeff);
                        st.tail_env = flush_denormal(st.tail_env * st.tail_coeff);
                        if st.body_env < 1e-4 && st.sub_env < 1e-4 {
                            st.active = false;
                        }
                    }
                    DrumPiece::Snare => {
                        let trans = if use_trans && t_s < 0.0025 {
                            let env = 1.0 - t_s / 0.0025;
                            (st.noise_l.white() * 0.7 + det_sin(st.p2) * 0.3)
                                * env
                                * (0.4 + 0.5 * self.params.snap)
                        } else {
                            0.0
                        };
                        st.p2 += 1200.0 * inv_sr;
                        if st.p2 >= 1.0 {
                            st.p2 -= 1.0;
                        }
                        let body = if use_body {
                            let f1 = (185.0 + st.model as f32 * 14.0) * st.pitch_mult;
                            let f2 = (330.0 + st.model as f32 * 18.0) * st.pitch_mult;
                            let pitch_bump = 1.0 + 0.35 * det_exp(-t_s / 0.008);
                            let m1 = det_sin(st.p0) * 0.65;
                            let m2 = det_sin(st.p1) * 0.35;
                            st.p0 += f1 * pitch_bump * inv_sr;
                            st.p1 += f2 * pitch_bump * inv_sr;
                            if st.p0 >= 1.0 {
                                st.p0 -= 1.0;
                            }
                            if st.p1 >= 1.0 {
                                st.p1 -= 1.0;
                            }
                            (m1 + m2) * st.body_env * 0.78
                        } else {
                            0.0
                        };
                        let tail = if use_tail {
                            let nl = st.filt1.process(st.noise_l.white(), SvfMode::Bandpass);
                            let nr = st.filt2.process(st.noise_r.white(), SvfMode::Highpass) * 0.65;
                            let sn = (0.35 + 0.65 * self.params.snap) * st.tail_env;
                            l += nl * sn * 0.7;
                            r += (nl * 0.6 + nr * 0.4) * sn * 0.7;
                            0.0
                        } else {
                            0.0
                        };
                        l += (trans + body + tail) * 0.85;
                        r += (trans + body + tail) * 0.85;
                        st.body_env = flush_denormal(st.body_env * st.body_coeff);
                        st.tail_env = flush_denormal(st.tail_env * st.tail_coeff);
                        if st.body_env < 1e-4 && st.tail_env < 1e-4 {
                            st.active = false;
                        }
                    }
                    DrumPiece::Clap => {
                        // 4 micro-jittered bursts (~0, 10, 21, 33 ms)
                        let mut burst_env = 0.0_f32;
                        for &b_start in &st.clap_bursts {
                            if st.sample_pos >= b_start {
                                let dt = (st.sample_pos - b_start) as f32 * inv_sr;
                                if dt < 0.012 {
                                    burst_env += det_exp(-dt / 0.0032);
                                }
                            }
                        }
                        let raw_l = st.noise_l.white();
                        let raw_r = st.noise_r.white();
                        let trans = if use_trans { burst_env * 0.55 } else { 0.0 };
                        let body_l = if use_body {
                            st.filt1.process(raw_l, SvfMode::Bandpass) * (0.35 + burst_env * 0.65)
                        } else {
                            0.0
                        };
                        let body_r = if use_body {
                            st.filt2.process(raw_r, SvfMode::Bandpass) * (0.35 + burst_env * 0.65)
                        } else {
                            0.0
                        };
                        let tail_l = if use_tail && st.sample_pos >= st.clap_bursts[3] {
                            raw_l * st.tail_env * (0.25 + 0.35 * self.params.room)
                        } else {
                            0.0
                        };
                        let tail_r = if use_tail && st.sample_pos >= st.clap_bursts[3] {
                            raw_r * st.tail_env * (0.25 + 0.35 * self.params.room)
                        } else {
                            0.0
                        };
                        l = (raw_l * trans * 0.35 + body_l * 0.85 + tail_l) * 0.8;
                        r = (raw_r * trans * 0.35 + body_r * 0.85 + tail_r) * 0.8;
                        if st.sample_pos >= st.clap_bursts[3] {
                            st.tail_env = flush_denormal(st.tail_env * st.tail_coeff);
                            if st.tail_env < 1e-4 {
                                st.active = false;
                            }
                        }
                    }
                    DrumPiece::Rim => {
                        let trans = if use_trans && t_s < 0.0012 {
                            st.filt1.process(st.noise_l.white(), SvfMode::Bandpass)
                                * (1.0 - t_s / 0.0012)
                                * 0.7
                        } else {
                            0.0
                        };
                        let body = if use_body {
                            let (f1, f2) = if st.model == 2 {
                                (2450.0 * st.pitch_mult, 480.0 * st.pitch_mult) // clave mode
                            } else {
                                (480.0 * st.pitch_mult, 1700.0 * st.pitch_mult)
                            };
                            let m = (det_sin(st.p0) * 0.55 + det_sin(st.p1) * 0.45) * st.body_env;
                            st.p0 += f1 * inv_sr;
                            st.p1 += f2 * inv_sr;
                            if st.p0 >= 1.0 {
                                st.p0 -= 1.0;
                            }
                            if st.p1 >= 1.0 {
                                st.p1 -= 1.0;
                            }
                            m
                        } else {
                            0.0
                        };
                        let tail = if use_tail {
                            st.noise_l.white() * st.tail_env * 0.14
                        } else {
                            0.0
                        };
                        let mono = (trans + body + tail) * 0.85;
                        l = mono;
                        r = mono;
                        st.body_env = flush_denormal(st.body_env * st.body_coeff);
                        st.tail_env = flush_denormal(st.tail_env * st.tail_coeff);
                        if st.body_env < 1e-4 && st.tail_env < 1e-4 {
                            st.active = false;
                        }
                    }
                    DrumPiece::ClosedHat | DrumPiece::OpenHat => {
                        let trans = if use_trans && t_s < 0.0015 {
                            st.noise_l.white() * (1.0 - t_s / 0.0015) * 0.45
                        } else {
                            0.0
                        };
                        let body = if use_body {
                            let mut metal = 0.0_f32;
                            for k in 0..6 {
                                let sq = if st.hat_phases[k] < 0.5 { 1.0 } else { -1.0 };
                                metal += sq;
                                st.hat_phases[k] += HAT_FREQS[k] * st.pitch_mult * inv_sr;
                                if st.hat_phases[k] >= 1.0 {
                                    st.hat_phases[k] -= 1.0;
                                }
                            }
                            (metal * (1.0 / 6.0)) * st.body_env * 0.65
                        } else {
                            0.0
                        };
                        let tail = if use_tail {
                            st.noise_l.white() * st.tail_env * 0.55
                        } else {
                            0.0
                        };
                        let hp = st.filt1.process(trans + body + tail, SvfMode::Highpass);
                        let mono = hp * st.choke_gain * 0.72;
                        l = mono;
                        r = mono;
                        st.body_env = flush_denormal(st.body_env * st.body_coeff);
                        st.tail_env = flush_denormal(st.tail_env * st.tail_coeff);
                        if st.choking {
                            st.choke_gain = flush_denormal(st.choke_gain * st.choke_coeff);
                            if st.choke_gain < 1e-4 {
                                st.active = false;
                            }
                        }
                        if st.body_env < 1e-4 && st.tail_env < 1e-4 {
                            st.active = false;
                        }
                    }
                    DrumPiece::ShakerPerc => {
                        if st.model == 1 {
                            // Conga / Bongo modal perc
                            let trans = if use_trans && t_s < 0.004 {
                                st.noise_l.pink() * (1.0 - t_s / 0.004) * 0.4
                            } else {
                                0.0
                            };
                            let body = if use_body {
                                let f = (220.0 + 110.0 * det_exp(-t_s / 0.018)) * st.pitch_mult;
                                let s = det_sin(st.p0) * st.body_env;
                                st.p0 += f * inv_sr;
                                if st.p0 >= 1.0 {
                                    st.p0 -= 1.0;
                                }
                                s * 0.85
                            } else {
                                0.0
                            };
                            let tail = if use_tail {
                                st.filt1.process(st.noise_l.pink(), SvfMode::Bandpass) * st.tail_env * 0.25
                            } else {
                                0.0
                            };
                            l = trans + body + tail;
                            r = l;
                        } else {
                            // Shaker / Tambourine: 8..15 ms soft attack + 2-pulse back-and-forth envelope
                            let atk = (t_s / 0.011).min(1.0);
                            let pulse2 = 0.6 + 0.4 * det_sin(t_s * 16.0);
                            let trans = if use_trans { atk * 0.3 * st.noise_l.white() } else { 0.0 };
                            let body = if use_body {
                                st.filt1.process(st.noise_l.white(), SvfMode::Bandpass)
                                    * atk
                                    * pulse2
                                    * st.body_env
                            } else {
                                0.0
                            };
                            let tail = if use_tail {
                                st.noise_r.white() * st.tail_env * 0.18
                            } else {
                                0.0
                            };
                            l = (trans + body) * 0.65;
                            r = (trans + body * 0.8 + tail) * 0.65;
                        }
                        st.body_env = flush_denormal(st.body_env * st.body_coeff);
                        st.tail_env = flush_denormal(st.tail_env * st.tail_coeff);
                        if st.body_env < 1e-4 && st.tail_env < 1e-4 {
                            st.active = false;
                        }
                    }
                    DrumPiece::CrashFx => {
                        let trans = if use_trans && t_s < 0.008 {
                            st.noise_l.white() * (1.0 - t_s / 0.008) * 0.5
                        } else {
                            0.0
                        };
                        let body = if use_body {
                            let mut sum = 0.0_f32;
                            let pitch_mod = if st.model == 1 {
                                0.5 + t_s * 0.8 // riser sweep up
                            } else if st.model == 2 {
                                (1.0 - t_s * 0.7).max(0.15) // vinyl brake / impact sweep down
                            } else {
                                1.0
                            };
                            for k in 0..12 {
                                sum += det_sin(st.crash_phases[k]);
                                st.crash_phases[k] +=
                                    CRASH_FREQS[k] * st.pitch_mult * pitch_mod * inv_sr;
                                if st.crash_phases[k] >= 1.0 {
                                    st.crash_phases[k] -= st.crash_phases[k].floor();
                                }
                            }
                            (sum * (1.0 / 12.0)) * st.body_env
                        } else {
                            0.0
                        };
                        let tail_l = if use_tail {
                            st.filt1.process(st.noise_l.white(), SvfMode::Highpass) * st.tail_env * 0.45
                        } else {
                            0.0
                        };
                        let tail_r = if use_tail {
                            st.noise_r.white() * st.tail_env * 0.25
                        } else {
                            0.0
                        };
                        l = (trans + body * 0.75 + tail_l) * 0.7;
                        r = (trans + body * 0.75 + tail_r) * 0.7;
                        st.body_env = flush_denormal(st.body_env * st.body_coeff);
                        st.tail_env = flush_denormal(st.tail_env * st.tail_coeff);
                        if st.body_env < 1e-4 && st.tail_env < 1e-4 {
                            st.active = false;
                        }
                    }
                }

                let vel_gain = 0.22 + 0.78 * st.vel;
                let (pl, pr) = equal_power_pan(st.pan);
                sum_l += l * vel_gain * pl;
                sum_r += r * vel_gain * pr;
                st.sample_pos = st.sample_pos.saturating_add(1);
            }

            if self.params.drive > 0.01 {
                let drv = 1.0 + self.params.drive * 2.8;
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

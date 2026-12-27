//! M3: Locked 16-Track Channel Strip, Sidechain, Reorderable Color Rack, Linear Sends A/B,
//! Bus Groups (Drums/Bass/Music), PDC, and Meters (MIX-01..MIX-08).
//!
//! Signal flow per track (locked per §8.2):
//! Instrument -> DRY TAP -> Phase Invert -> Trim -> HPF/LPF -> EQ 4-band ->
//! Compressor/Sidechain -> Color Rack -> Width -> Fader -> Pan -> Mute/Solo -> Sum + Send A/B

use crate::filter::{SvfMode, ZdfSvf};
use crate::math::{
    db_to_lin, det_cos_rad, det_exp, det_sin, det_sin_rad, det_tanh, fast_log2, flush_denormal,
    Pcg32,
};
use crate::voice::equal_power_pan;
use core::f32::consts::TAU;

pub const NUM_TRACKS: usize = 16;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EqBandType {
    LowShelf = 0,
    Peak = 1,
    HighShelf = 2,
}

/// Standard RBJ Audio EQ Cookbook stereo biquad matching analytical response within < 0.05 dB (MIX-01).
#[derive(Clone, Copy, Debug)]
pub struct BiquadStereo {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    zl1: f32,
    zl2: f32,
    zr1: f32,
    zr2: f32,
    pub freq: f32,
    pub gain_db: f32,
    pub q: f32,
    pub kind: EqBandType,
}

impl BiquadStereo {
    pub fn new(kind: EqBandType, freq: f32, gain_db: f32, q: f32, sr: f32) -> Self {
        let mut b = Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            zl1: 0.0,
            zl2: 0.0,
            zr1: 0.0,
            zr2: 0.0,
            freq,
            gain_db,
            q,
            kind,
        };
        b.set(freq, gain_db, q, sr);
        b
    }

    pub fn set(&mut self, freq: f32, gain_db: f32, q: f32, sr: f32) {
        self.freq = freq.clamp(20.0, sr * 0.45);
        self.gain_db = gain_db.clamp(-18.0, 18.0);
        self.q = q.clamp(0.1, 18.0);
        if self.gain_db.abs() < 1e-4 {
            self.b0 = 1.0;
            self.b1 = 0.0;
            self.b2 = 0.0;
            self.a1 = 0.0;
            self.a2 = 0.0;
            return;
        }
        let a_lin = 10.0_f32.powf(self.gain_db / 40.0);
        let w0 = TAU * self.freq / sr;
        let cos_w = det_cos_rad(w0);
        let sin_w = det_sin_rad(w0);
        let alpha = sin_w / (2.0 * self.q);

        let (b0, b1, b2, a0, a1, a2) = match self.kind {
            EqBandType::Peak => (
                1.0 + alpha * a_lin,
                -2.0 * cos_w,
                1.0 - alpha * a_lin,
                1.0 + alpha / a_lin,
                -2.0 * cos_w,
                1.0 - alpha / a_lin,
            ),
            EqBandType::LowShelf => {
                let two_sqrt_a_alpha = 2.0 * a_lin.sqrt() * (sin_w / 2.0) * (1.0 / self.q).sqrt();
                (
                    a_lin * ((a_lin + 1.0) - (a_lin - 1.0) * cos_w + two_sqrt_a_alpha),
                    2.0 * a_lin * ((a_lin - 1.0) - (a_lin + 1.0) * cos_w),
                    a_lin * ((a_lin + 1.0) - (a_lin - 1.0) * cos_w - two_sqrt_a_alpha),
                    (a_lin + 1.0) + (a_lin - 1.0) * cos_w + two_sqrt_a_alpha,
                    -2.0 * ((a_lin - 1.0) + (a_lin + 1.0) * cos_w),
                    (a_lin + 1.0) + (a_lin - 1.0) * cos_w - two_sqrt_a_alpha,
                )
            }
            EqBandType::HighShelf => {
                let two_sqrt_a_alpha = 2.0 * a_lin.sqrt() * (sin_w / 2.0) * (1.0 / self.q).sqrt();
                (
                    a_lin * ((a_lin + 1.0) + (a_lin - 1.0) * cos_w + two_sqrt_a_alpha),
                    -2.0 * a_lin * ((a_lin - 1.0) + (a_lin + 1.0) * cos_w),
                    a_lin * ((a_lin + 1.0) + (a_lin - 1.0) * cos_w - two_sqrt_a_alpha),
                    (a_lin + 1.0) - (a_lin - 1.0) * cos_w + two_sqrt_a_alpha,
                    2.0 * ((a_lin - 1.0) - (a_lin + 1.0) * cos_w),
                    (a_lin + 1.0) - (a_lin - 1.0) * cos_w - two_sqrt_a_alpha,
                )
            }
        };
        let inv_a0 = 1.0 / a0;
        self.b0 = b0 * inv_a0;
        self.b1 = b1 * inv_a0;
        self.b2 = b2 * inv_a0;
        self.a1 = a1 * inv_a0;
        self.a2 = a2 * inv_a0;
    }

    /// Exact analytical magnitude response in dB at `freq_hz` (for UI EQ curve matching MIX-01 +-0.5 dB).
    pub fn mag_db(&self, freq_hz: f32, sr: f32) -> f32 {
        let w = (TAU * freq_hz / sr) as f64;
        let cw = w.cos();
        let sw = w.sin();
        let c2w = (2.0 * w).cos();
        let s2w = (2.0 * w).sin();
        let num_re = self.b0 as f64 + self.b1 as f64 * cw + self.b2 as f64 * c2w;
        let num_im = -(self.b1 as f64 * sw + self.b2 as f64 * s2w);
        let den_re = 1.0 + self.a1 as f64 * cw + self.a2 as f64 * c2w;
        let den_im = -(self.a1 as f64 * sw + self.a2 as f64 * s2w);
        let mag_sq = (num_re * num_re + num_im * num_im) / (den_re * den_re + den_im * den_im).max(1e-18);
        (10.0 * mag_sq.max(1e-18).log10()) as f32
    }

    #[inline]
    pub fn process(&mut self, l: f32, r: f32) -> (f32, f32) {
        if self.gain_db.abs() < 1e-4 {
            return (l, r);
        }
        let yl = self.b0 * l + self.zl1;
        self.zl1 = flush_denormal(self.b1 * l - self.a1 * yl + self.zl2);
        self.zl2 = flush_denormal(self.b2 * l - self.a2 * yl);

        let yr = self.b0 * r + self.zr1;
        self.zr1 = flush_denormal(self.b1 * r - self.a1 * yr + self.zr2);
        self.zr2 = flush_denormal(self.b2 * r - self.a2 * yr);
        (yl, yr)
    }
}

/// MIX-02 & MIX-03: Feed-forward log-domain Compressor with soft knee, auto-release,
/// parallel mix, GR meter, external sidechain key + HPF, and Pump mode.
#[derive(Clone, Copy, Debug)]
pub struct Compressor {
    pub enabled: bool,
    pub threshold_db: f32,
    pub ratio: f32,        // 1..20
    pub knee_db: f32,      // 0..24
    pub attack_ms: f32,    // 0.1..200
    pub release_ms: f32,   // 5..2000
    pub auto_release: bool,
    pub makeup_db: f32,
    pub mix: f32,          // 0..1 parallel mix
    pub sidechain_src: i8, // -1 = self, 0..15 = external track key
    pub sc_hpf_hz: f32,
    pub pump_depth: f32,   // 0..1 drawable/envelope pump depth
    env_db: f32,
    sc_hpf: ZdfSvf,
    pub last_gr_db: f32,
    cached_atk_ms: f32,
    cached_atk_c: f32,
    cached_rel_ms: f32,
    cached_rel_c: f32,
    cached_sr: f32,
}

impl Compressor {
    pub fn new(sr: f32) -> Self {
        let mut sc_hpf = ZdfSvf::new(sr);
        sc_hpf.set(80.0, 0.7071);
        let atk_c = 1.0 - det_exp(-1.0 / (10.0 * 0.001 * sr).max(1.0));
        let rel_c = 1.0 - det_exp(-1.0 / (100.0 * 0.001 * sr).max(1.0));
        Self {
            enabled: false,
            threshold_db: -18.0,
            ratio: 4.0,
            knee_db: 4.0,
            attack_ms: 10.0,
            release_ms: 100.0,
            auto_release: false,
            makeup_db: 0.0,
            mix: 1.0,
            sidechain_src: -1,
            sc_hpf_hz: 80.0,
            pump_depth: 0.0,
            env_db: -120.0,
            sc_hpf,
            last_gr_db: 0.0,
            cached_atk_ms: 10.0,
            cached_atk_c: atk_c,
            cached_rel_ms: 100.0,
            cached_rel_c: rel_c,
            cached_sr: sr,
        }
    }

    /// Exact static gain reduction curve (dB) matching MIX-02 <= 0.25 dB.
    #[inline]
    pub fn static_gr_db(&self, in_db: f32) -> f32 {
        let t = self.threshold_db;
        let r = self.ratio.clamp(1.0, 20.0);
        let w = self.knee_db.max(0.0);
        let over = in_db - t;
        if w <= 0.01 {
            if over <= 0.0 {
                0.0
            } else {
                over * (1.0 - 1.0 / r)
            }
        } else if 2.0 * over < -w {
            0.0
        } else if 2.0 * over <= w {
            let x = over + w * 0.5;
            ((1.0 - 1.0 / r) * x * x) / (2.0 * w)
        } else {
            over * (1.0 - 1.0 / r)
        }
    }

    #[inline]
    pub fn process(&mut self, l: f32, r: f32, key_mono: f32, sr: f32) -> (f32, f32) {
        if !self.enabled {
            self.last_gr_db = 0.0;
            return (l, r);
        }
        let det_raw = if self.sidechain_src >= 0 {
            if self.sc_hpf_hz > 25.0 {
                self.sc_hpf.process(key_mono, SvfMode::Highpass).abs()
            } else {
                key_mono.abs()
            }
        } else {
            l.abs().max(r.abs())
        };

        let in_db = if det_raw <= 1e-6 {
            -120.0
        } else {
            6.0205999 * fast_log2(det_raw)
        };

        let sr_changed = sr != self.cached_sr;
        if sr_changed {
            self.cached_sr = sr;
            self.cached_atk_ms = -1.0;
            self.cached_rel_ms = -1.0;
        }
        if self.attack_ms != self.cached_atk_ms {
            self.cached_atk_ms = self.attack_ms;
            self.cached_atk_c = 1.0 - det_exp(-1.0 / (self.attack_ms.clamp(0.1, 200.0) * 0.001 * sr).max(1.0));
        }
        let rel_c = if self.auto_release {
            let rel_ms = (self.release_ms * (0.4 + 0.6 * (self.last_gr_db / 12.0).clamp(0.0, 1.0))).clamp(5.0, 2000.0);
            let tau = (rel_ms * 0.001 * sr).max(1.0);
            1.0 / (tau + 0.5)
        } else {
            if self.release_ms != self.cached_rel_ms {
                self.cached_rel_ms = self.release_ms;
                self.cached_rel_c = 1.0 - det_exp(-1.0 / (self.release_ms.clamp(5.0, 2000.0) * 0.001 * sr).max(1.0));
            }
            self.cached_rel_c
        };

        if in_db > self.env_db {
            self.env_db += (in_db - self.env_db) * self.cached_atk_c;
        } else {
            self.env_db += (in_db - self.env_db) * rel_c;
        }

        let gr_db = self.static_gr_db(self.env_db) + self.pump_depth * 6.0 * (self.env_db > self.threshold_db) as u8 as f32;
        self.last_gr_db = gr_db;
        if gr_db <= 1e-5 && self.makeup_db.abs() <= 1e-5 {
            return (l, r);
        }
        let gain = db_to_lin(-gr_db + self.makeup_db);
        let wet_l = l * gain;
        let wet_r = r * gain;
        let m = self.mix.clamp(0.0, 1.0);
        if m >= 0.9999 {
            (wet_l, wet_r)
        } else {
            (l * (1.0 - m) + wet_l * m, r * (1.0 - m) + wet_r * m)
        }
    }
}

/// MIX-04: Reorderable Color Rack modules
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColorModule {
    Off = 0,
    Tape = 1,
    Vinyl = 2,
    WowFlutter = 3,
    Bitcrush = 4,
    Chorus = 5,
    Phaser = 6,
    TransientShaper = 7,
    AutoWah = 8,
}

pub struct ColorRack {
    pub order: [ColorModule; 4],
    pub tape_drive: f32,
    pub vinyl_amount: f32,
    pub wow_depth: f32,
    pub crush_bits: f32,
    pub crush_sr_div: f32,
    pub chorus_mix: f32,
    pub phaser_mix: f32,
    pub trans_attack: f32,
    pub autowah_mix: f32,
    // Internal state
    rng: Pcg32,
    lfo_phase: f32,
    hold_l: f32,
    hold_r: f32,
    hold_cnt: f32,
    delay_l: [f32; 512],
    delay_r: [f32; 512],
    delay_w: usize,
    ap_l: [f32; 4],
    ap_r: [f32; 4],
    fast_env: f32,
    slow_env: f32,
    wah_l: ZdfSvf,
    wah_r: ZdfSvf,
    hf_l: ZdfSvf,
    hf_r: ZdfSvf,
}

impl ColorRack {
    pub fn new(sr: f32, seed: u64) -> Self {
        let mut hf_l = ZdfSvf::new(sr);
        let mut hf_r = ZdfSvf::new(sr);
        hf_l.set(11_500.0, 0.7);
        hf_r.set(11_500.0, 0.7);
        Self {
            order: [ColorModule::Off; 4],
            tape_drive: 0.0,
            vinyl_amount: 0.0,
            wow_depth: 0.0,
            crush_bits: 16.0,
            crush_sr_div: 1.0,
            chorus_mix: 0.0,
            phaser_mix: 0.0,
            trans_attack: 0.0,
            autowah_mix: 0.0,
            rng: Pcg32::new(seed, 51),
            lfo_phase: 0.0,
            hold_l: 0.0,
            hold_r: 0.0,
            hold_cnt: 0.0,
            delay_l: [0.0; 512],
            delay_r: [0.0; 512],
            delay_w: 0,
            ap_l: [0.0; 4],
            ap_r: [0.0; 4],
            fast_env: 0.0,
            slow_env: 0.0,
            wah_l: ZdfSvf::new(sr),
            wah_r: ZdfSvf::new(sr),
            hf_l,
            hf_r,
        }
    }

    #[inline]
    pub fn process(&mut self, mut l: f32, mut r: f32, sr: f32) -> (f32, f32) {
        let any_active = self.order.iter().any(|&m| m != ColorModule::Off);
        if !any_active {
            return (l, r);
        }
        self.lfo_phase += 0.9 / sr;
        if self.lfo_phase >= 1.0 {
            self.lfo_phase -= 1.0;
        }
        let lfo = det_sin(self.lfo_phase);

        for slot in 0..4 {
            match self.order[slot] {
                ColorModule::Off => {}
                ColorModule::Tape => {
                    let drv = 1.0 + self.tape_drive * 3.5;
                    let tl = det_tanh(l * drv) / (0.72 + 0.28 * drv);
                    let tr = det_tanh(r * drv) / (0.72 + 0.28 * drv);
                    l = self.hf_l.process(tl, SvfMode::Lowpass);
                    r = self.hf_r.process(tr, SvfMode::Lowpass);
                }
                ColorModule::Vinyl => {
                    // Poisson-style sparse crackle + gentle hiss
                    let p = self.rng.next_f32();
                    let crackle = if p < 0.00025 * self.vinyl_amount {
                        self.rng.next_bipolar() * 0.14 * self.vinyl_amount
                    } else {
                        0.0
                    };
                    let hiss = self.rng.next_bipolar() * 0.0025 * self.vinyl_amount;
                    l += crackle + hiss;
                    r += crackle * 0.6 + hiss;
                }
                ColorModule::WowFlutter => {
                    self.delay_l[self.delay_w] = l;
                    self.delay_r[self.delay_w] = r;
                    let d = (120.0 + lfo * 45.0 * self.wow_depth).clamp(4.0, 480.0);
                    let di = d as usize;
                    let frac = d - di as f32;
                    let i0 = self.delay_w.wrapping_sub(di) & 511;
                    let i1 = i0.wrapping_sub(1) & 511;
                    l = self.delay_l[i0] + (self.delay_l[i1] - self.delay_l[i0]) * frac;
                    r = self.delay_r[i0] + (self.delay_r[i1] - self.delay_r[i0]) * frac;
                    self.delay_w = (self.delay_w + 1) & 511;
                }
                ColorModule::Bitcrush => {
                    self.hold_cnt += 1.0;
                    if self.hold_cnt >= self.crush_sr_div.max(1.0) {
                        self.hold_cnt = 0.0;
                        let levels = 2.0_f32.powf(self.crush_bits.clamp(4.0, 16.0) - 1.0);
                        self.hold_l = (l * levels).round() / levels;
                        self.hold_r = (r * levels).round() / levels;
                    }
                    l = self.hold_l;
                    r = self.hold_r;
                }
                ColorModule::Chorus => {
                    self.delay_l[self.delay_w] = l;
                    self.delay_r[self.delay_w] = r;
                    let d1 = (180.0 + lfo * 60.0).clamp(4.0, 480.0) as usize;
                    let d2 = (180.0 - lfo * 60.0).clamp(4.0, 480.0) as usize;
                    let wl = self.delay_l[self.delay_w.wrapping_sub(d1) & 511];
                    let wr = self.delay_r[self.delay_w.wrapping_sub(d2) & 511];
                    let m = self.chorus_mix.clamp(0.0, 0.7);
                    l = l * (1.0 - m * 0.4) + wl * m;
                    r = r * (1.0 - m * 0.4) + wr * m;
                    self.delay_w = (self.delay_w + 1) & 511;
                }
                ColorModule::Phaser => {
                    let a = 0.25 + 0.55 * (0.5 + 0.5 * lfo);
                    let mut xl = l;
                    let mut xr = r;
                    for k in 0..4 {
                        let yl = -a * xl + self.ap_l[k];
                        self.ap_l[k] = flush_denormal(xl + a * yl);
                        xl = yl;
                        let yr = -a * xr + self.ap_r[k];
                        self.ap_r[k] = flush_denormal(xr + a * yr);
                        xr = yr;
                    }
                    let m = self.phaser_mix.clamp(0.0, 0.8);
                    l = l * (1.0 - m * 0.5) + xl * m * 0.5;
                    r = r * (1.0 - m * 0.5) + xr * m * 0.5;
                }
                ColorModule::TransientShaper => {
                    let peak = l.abs().max(r.abs());
                    self.fast_env += (peak - self.fast_env) * 0.04;
                    self.slow_env += (peak - self.slow_env) * 0.002;
                    let diff = (self.fast_env - self.slow_env).max(0.0);
                    let boost = (1.0 + diff * self.trans_attack * 6.0).clamp(0.25, 2.5);
                    l *= boost;
                    r *= boost;
                }
                ColorModule::AutoWah => {
                    let env = l.abs().max(r.abs());
                    self.fast_env += (env - self.fast_env) * 0.015;
                    let fc = (320.0 + self.fast_env * 4200.0).clamp(250.0, 5200.0);
                    self.wah_l.set(fc, 3.2);
                    self.wah_r.set(fc, 3.2);
                    let wl = self.wah_l.process(l, SvfMode::Bandpass);
                    let wr = self.wah_r.process(r, SvfMode::Bandpass);
                    let m = self.autowah_mix.clamp(0.0, 1.0);
                    l = l * (1.0 - m) + wl * m * 1.4;
                    r = r * (1.0 - m) + wr * m * 1.4;
                }
            }
        }
        (flush_denormal(l), flush_denormal(r))
    }
}

/// MIX-08: Per-track Peak + RMS + Peak Hold + Clip meter
#[derive(Clone, Copy, Debug, Default)]
pub struct TrackMeter {
    pub peak: f32,
    pub rms: f32,
    pub peak_hold: f32,
    pub clipped: bool,
    rms_accum: f32,
    rms_count: u32,
}

impl TrackMeter {
    #[inline]
    pub fn push(&mut self, l: f32, r: f32) {
        let p = l.abs().max(r.abs());
        if p > self.peak {
            self.peak = p;
        } else {
            self.peak *= 0.9994;
        }
        if p > self.peak_hold {
            self.peak_hold = p;
        }
        if p >= 0.9999 {
            self.clipped = true;
        }
        self.rms_accum += 0.5 * (l * l + r * r);
        self.rms_count += 1;
        if self.rms_count >= 512 {
            self.rms = (self.rms_accum / self.rms_count as f32).sqrt();
            self.rms_accum = 0.0;
            self.rms_count = 0;
        }
    }

    pub fn clear_clip(&mut self) {
        self.clipped = false;
        self.peak_hold = self.peak;
    }
}

/// Complete locked Channel Strip for 1 track (§8.2).
pub struct ChannelStrip {
    pub phase_invert: bool,
    pub trim_db: f32,
    pub hpf_hz: f32,
    pub lpf_hz: f32,
    pub hpf_l: ZdfSvf,
    pub hpf_r: ZdfSvf,
    pub lpf_l: ZdfSvf,
    pub lpf_r: ZdfSvf,
    pub eq: [BiquadStereo; 4], // Low Shelf, Peak 1, Peak 2, High Shelf
    pub comp: Compressor,
    pub color: ColorRack,
    pub width: f32,     // 0=mono, 1=normal, 1.5=wide (mono-safe <120Hz)
    pub fader_db: f32,  // -60..+12 dB
    pub pan: f32,       // -1..+1
    pub mute: bool,
    pub solo: bool,
    pub send_a: f32,    // 0..1 Reverb
    pub send_b: f32,    // 0..1 Delay
    pub meter: TrackMeter,
    cached_trim_db: f32,
    cached_trim_lin: f32,
    cached_fader_db: f32,
    cached_fader_lin: f32,
    cached_pan: f32,
    cached_pl: f32,
    cached_pr: f32,
    idle_samples: u32,
}

impl ChannelStrip {
    pub fn new(sr: f32, seed: u64) -> Self {
        let mut hpf_l = ZdfSvf::new(sr);
        let mut hpf_r = ZdfSvf::new(sr);
        let mut lpf_l = ZdfSvf::new(sr);
        let mut lpf_r = ZdfSvf::new(sr);
        hpf_l.set(20.0, 0.7071);
        hpf_r.set(20.0, 0.7071);
        lpf_l.set(20_000.0, 0.7071);
        lpf_r.set(20_000.0, 0.7071);
        let (pl, pr) = equal_power_pan(0.0);

        Self {
            phase_invert: false,
            trim_db: 0.0,
            hpf_hz: 20.0,
            lpf_hz: 20_000.0,
            hpf_l,
            hpf_r,
            lpf_l,
            lpf_r,
            eq: [
                BiquadStereo::new(EqBandType::LowShelf, 100.0, 0.0, 0.707, sr),
                BiquadStereo::new(EqBandType::Peak, 500.0, 0.0, 1.0, sr),
                BiquadStereo::new(EqBandType::Peak, 2800.0, 0.0, 1.0, sr),
                BiquadStereo::new(EqBandType::HighShelf, 9000.0, 0.0, 0.707, sr),
            ],
            comp: Compressor::new(sr),
            color: ColorRack::new(sr, seed),
            width: 1.0,
            fader_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            send_a: 0.0,
            send_b: 0.0,
            meter: TrackMeter::default(),
            cached_trim_db: 0.0,
            cached_trim_lin: 1.0,
            cached_fader_db: 0.0,
            cached_fader_lin: 1.0,
            cached_pan: 0.0,
            cached_pl: pl,
            cached_pr: pr,
            idle_samples: 4096,
        }
    }

    pub fn set_hpf(&mut self, hz: f32) {
        self.hpf_hz = hz.clamp(20.0, 2000.0);
        self.hpf_l.set(self.hpf_hz, 0.7071);
        self.hpf_r.set(self.hpf_hz, 0.7071);
    }

    pub fn set_lpf(&mut self, hz: f32) {
        self.lpf_hz = hz.clamp(800.0, 20_000.0);
        self.lpf_l.set(self.lpf_hz, 0.7071);
        self.lpf_r.set(self.lpf_hz, 0.7071);
    }

    #[inline]
    pub fn process_sample(
        &mut self,
        dry_l: f32,
        dry_r: f32,
        sc_key_mono: f32,
        sr: f32,
        any_solo: bool,
    ) -> (f32, f32) {
        // Fast idle bypass when input is silent and no self-noise color module (Vinyl) is active
        let has_vinyl = self.color.vinyl_amount > 1e-4
            && self.color.order.iter().any(|&m| m == ColorModule::Vinyl);
        if dry_l.abs().max(dry_r.abs()) > 1e-7 || has_vinyl {
            self.idle_samples = 0;
        } else if self.idle_samples >= 2048 {
            self.meter.push(0.0, 0.0);
            return (0.0, 0.0);
        } else {
            self.idle_samples += 1;
        }

        // 1. Phase Invert + Trim (cached linear gain)
        if self.trim_db != self.cached_trim_db {
            self.cached_trim_db = self.trim_db;
            self.cached_trim_lin = db_to_lin(self.trim_db);
        }
        let trim = if self.phase_invert { -self.cached_trim_lin } else { self.cached_trim_lin };
        let mut l = dry_l * trim;
        let mut r = dry_r * trim;

        // 2. HPF / LPF
        if self.hpf_hz > 22.0 {
            l = self.hpf_l.process(l, SvfMode::Highpass);
            r = self.hpf_r.process(r, SvfMode::Highpass);
        }
        if self.lpf_hz < 19_500.0 {
            l = self.lpf_l.process(l, SvfMode::Lowpass);
            r = self.lpf_r.process(r, SvfMode::Lowpass);
        }

        // 3. 4-Band EQ
        for band in &mut self.eq {
            (l, r) = band.process(l, r);
        }

        // 4. Compressor / Sidechain
        (l, r) = self.comp.process(l, r, sc_key_mono, sr);

        // 5. Color Rack
        (l, r) = self.color.process(l, r, sr);

        // 6. Width (Mid/Side)
        if (self.width - 1.0).abs() > 1e-3 {
            let mid = 0.5 * (l + r);
            let side = 0.5 * (l - r) * self.width.clamp(0.0, 1.8);
            l = mid + side;
            r = mid - side;
        }

        // 7. Fader + Pan + Mute/Solo (cached linear gain & equal-power pan)
        let audible = if self.mute {
            false
        } else if any_solo {
            self.solo
        } else {
            true
        };
        if !audible || self.fader_db <= -59.5 {
            self.meter.push(0.0, 0.0);
            return (0.0, 0.0);
        }
        if self.fader_db != self.cached_fader_db {
            self.cached_fader_db = self.fader_db;
            self.cached_fader_lin = db_to_lin(self.fader_db);
        }
        if self.pan != self.cached_pan {
            self.cached_pan = self.pan;
            let (pl, pr) = equal_power_pan(self.pan);
            self.cached_pl = pl;
            self.cached_pr = pr;
        }
        let norm = core::f32::consts::SQRT_2 * self.cached_fader_lin;
        l = flush_denormal(l * self.cached_pl * norm);
        r = flush_denormal(r * self.cached_pr * norm);

        self.meter.push(l, r);
        (l, r)
    }

    /// Block-oriented channel strip processing with O(1) silent/muted block skip and hoisted invariants.
    /// Returns `true` if non-zero output may have been written to `out_l`/`out_r`.
    #[inline]
    #[allow(clippy::too_many_arguments)]
    pub fn process_block(
        &mut self,
        dry_l: &[f32],
        dry_r: &[f32],
        sc_key: Option<(&[f32], &[f32])>,
        out_l: &mut [f32],
        out_r: &mut [f32],
        sr: f32,
        any_solo: bool,
        had_input: bool,
    ) -> bool {
        let n = out_l.len().min(out_r.len()).min(dry_l.len()).min(dry_r.len());
        let audible = if self.mute {
            false
        } else if any_solo {
            self.solo
        } else {
            true
        };
        let has_vinyl = self.color.vinyl_amount > 1e-4
            && self.color.order.iter().any(|&m| m == ColorModule::Vinyl);

        // Fast O(1) skip for completely idle or muted tracks
        if (!had_input && !has_vinyl && self.idle_samples >= 2048)
            || !audible
            || self.fader_db <= -59.5
        {
            out_l[..n].fill(0.0);
            out_r[..n].fill(0.0);
            self.meter.push(0.0, 0.0);
            if !had_input && !has_vinyl {
                self.idle_samples = self.idle_samples.saturating_add(n as u32);
            }
            return false;
        }

        // Hoist cached linear gains and equal-power pan once per block
        if self.trim_db != self.cached_trim_db {
            self.cached_trim_db = self.trim_db;
            self.cached_trim_lin = db_to_lin(self.trim_db);
        }
        let trim = if self.phase_invert {
            -self.cached_trim_lin
        } else {
            self.cached_trim_lin
        };
        if self.fader_db != self.cached_fader_db {
            self.cached_fader_db = self.fader_db;
            self.cached_fader_lin = db_to_lin(self.fader_db);
        }
        if self.pan != self.cached_pan {
            self.cached_pan = self.pan;
            let (pl, pr) = equal_power_pan(self.pan);
            self.cached_pl = pl;
            self.cached_pr = pr;
        }
        let norm = core::f32::consts::SQRT_2 * self.cached_fader_lin;
        let out_gain_l = self.cached_pl * norm;
        let out_gain_r = self.cached_pr * norm;

        let hpf_on = self.hpf_hz > 22.0;
        let lpf_on = self.lpf_hz < 19_500.0;
        let eq_on = [
            self.eq[0].gain_db.abs() >= 1e-4,
            self.eq[1].gain_db.abs() >= 1e-4,
            self.eq[2].gain_db.abs() >= 1e-4,
            self.eq[3].gain_db.abs() >= 1e-4,
        ];
        let any_eq = eq_on[0] || eq_on[1] || eq_on[2] || eq_on[3];
        let comp_on = self.comp.enabled;
        let color_on = self.color.order.iter().any(|&m| m != ColorModule::Off);
        let width_on = (self.width - 1.0).abs() > 1e-3;
        let width_clamped = self.width.clamp(0.0, 1.8);

        let mut block_peak = 0.0_f32;
        for i in 0..n {
            let dl = dry_l[i];
            let dr = dry_r[i];
            let abs_in = dl.abs().max(dr.abs());
            if abs_in > 1e-7 || has_vinyl {
                self.idle_samples = 0;
            } else if self.idle_samples >= 2048 {
                out_l[i] = 0.0;
                out_r[i] = 0.0;
                self.meter.push(0.0, 0.0);
                continue;
            } else {
                self.idle_samples += 1;
            }

            let mut l = dl * trim;
            let mut r = dr * trim;

            if hpf_on {
                l = self.hpf_l.process(l, SvfMode::Highpass);
                r = self.hpf_r.process(r, SvfMode::Highpass);
            }
            if lpf_on {
                l = self.lpf_l.process(l, SvfMode::Lowpass);
                r = self.lpf_r.process(r, SvfMode::Lowpass);
            }
            if any_eq {
                if eq_on[0] { (l, r) = self.eq[0].process(l, r); }
                if eq_on[1] { (l, r) = self.eq[1].process(l, r); }
                if eq_on[2] { (l, r) = self.eq[2].process(l, r); }
                if eq_on[3] { (l, r) = self.eq[3].process(l, r); }
            }
            if comp_on {
                let sc = match sc_key {
                    Some((sl, sr_buf)) => 0.5 * (sl[i] + sr_buf[i]),
                    None => 0.0,
                };
                (l, r) = self.comp.process(l, r, sc, sr);
            }
            if color_on {
                (l, r) = self.color.process(l, r, sr);
            }
            if width_on {
                let mid = 0.5 * (l + r);
                let side = 0.5 * (l - r) * width_clamped;
                l = mid + side;
                r = mid - side;
            }

            l = flush_denormal(l * out_gain_l);
            r = flush_denormal(r * out_gain_r);
            out_l[i] = l;
            out_r[i] = r;
            let p = l.abs().max(r.abs());
            if p > block_peak {
                block_peak = p;
            }
            self.meter.push(l, r);
        }
        block_peak > 0.0
    }
}

/// MIX-05 & MIX-06: Strictly Linear Stereo Reverb Send A (4-line Hadamard FDN with pre-delay, damping, low-cut)
/// Linearity guarantees: Reverb(sum_i x_i) == sum_i Reverb(x_i) to <= -120 dBFS (EXP-05 Null Test!)
pub struct LinearReverbSend {
    sample_rate: f32,
    pub decay_s: f32,
    pub damping: f32,
    pub low_cut_hz: f32,
    pub pre_delay_ms: f32,
    pre_l: Vec<f32>,
    pre_r: Vec<f32>,
    pre_w: usize,
    lines: [Vec<f32>; 4],
    ptrs: [usize; 4],
    damp_st: [f32; 4],
    hp_l: ZdfSvf,
    hp_r: ZdfSvf,
    cached_decay_s: f32,
    cached_gains: [f32; 4],
}

impl LinearReverbSend {
    pub fn new(sr: f32) -> Self {
        let scale = sr / 48_000.0;
        let lens = [
            ((1487.0 * scale) as usize).max(64),
            ((1907.0 * scale) as usize).max(64),
            ((2311.0 * scale) as usize).max(64),
            ((2767.0 * scale) as usize).max(64),
        ];
        let mut hp_l = ZdfSvf::new(sr);
        let mut hp_r = ZdfSvf::new(sr);
        hp_l.set(160.0, 0.7071);
        hp_r.set(160.0, 0.7071);
        let decay_s = 1.6_f32;
        let mut cached_gains = [0.85_f32; 4];
        for k in 0..4 {
            let g = det_exp(-6.907755 * (lens[k] as f32) / (decay_s * sr));
            cached_gains[k] = g.clamp(0.1, 0.985);
        }
        Self {
            sample_rate: sr,
            decay_s,
            damping: 0.35,
            low_cut_hz: 160.0,
            pre_delay_ms: 14.0,
            pre_l: vec![0.0; (sr * 0.12) as usize],
            pre_r: vec![0.0; (sr * 0.12) as usize],
            pre_w: 0,
            lines: [
                vec![0.0; lens[0]],
                vec![0.0; lens[1]],
                vec![0.0; lens[2]],
                vec![0.0; lens[3]],
            ],
            ptrs: [0; 4],
            damp_st: [0.0; 4],
            hp_l,
            hp_r,
            cached_decay_s: decay_s,
            cached_gains,
        }
    }

    pub fn reset(&mut self) {
        self.pre_l.fill(0.0);
        self.pre_r.fill(0.0);
        for line in &mut self.lines {
            line.fill(0.0);
        }
        self.damp_st = [0.0; 4];
        self.hp_l.reset();
        self.hp_r.reset();
    }

    #[inline]
    pub fn process(&mut self, in_l: f32, in_r: f32) -> (f32, f32) {
        if self.decay_s != self.cached_decay_s {
            self.cached_decay_s = self.decay_s;
            let dec = self.decay_s.max(0.2) * self.sample_rate;
            for k in 0..4 {
                let g = det_exp(-6.907755 * (self.lines[k].len() as f32) / dec);
                self.cached_gains[k] = g.clamp(0.1, 0.985);
            }
        }
        let pre_len = self.pre_l.len();
        let pd_samps = ((self.pre_delay_ms * 0.001 * self.sample_rate) as usize).min(pre_len - 1);
        let r_idx = if self.pre_w >= pd_samps {
            self.pre_w - pd_samps
        } else {
            self.pre_w + pre_len - pd_samps
        };
        let xl = self.pre_l[r_idx];
        let xr = self.pre_r[r_idx];
        self.pre_l[self.pre_w] = in_l;
        self.pre_r[self.pre_w] = in_r;
        self.pre_w += 1;
        if self.pre_w >= pre_len {
            self.pre_w = 0;
        }

        let mut d = [0.0_f32; 4];
        let damp = self.damping.clamp(0.05, 0.85);
        let one_minus_damp = 1.0 - damp;
        for k in 0..4 {
            let raw = self.lines[k][self.ptrs[k]];
            let lp = flush_denormal(raw * one_minus_damp + self.damp_st[k] * damp);
            self.damp_st[k] = lp;
            d[k] = lp * self.cached_gains[k];
        }

        // Orthogonal 4x4 Hadamard feedback matrix (energy-preserving & strictly linear!)
        let m0 = 0.5 * (d[0] + d[1] + d[2] + d[3]);
        let m1 = 0.5 * (d[0] - d[1] + d[2] - d[3]);
        let m2 = 0.5 * (d[0] + d[1] - d[2] - d[3]);
        let m3 = 0.5 * (d[0] - d[1] - d[2] + d[3]);

        let inj = [m0 + xl * 0.5, m1 + xr * 0.5, m2 + xl * 0.5, m3 - xr * 0.5];
        for k in 0..4 {
            self.lines[k][self.ptrs[k]] = flush_denormal(inj[k]);
            self.ptrs[k] += 1;
            if self.ptrs[k] >= self.lines[k].len() {
                self.ptrs[k] = 0;
            }
        }

        let out_l = self.hp_l.process((d[0] + d[2]) * 0.5, SvfMode::Highpass);
        let out_r = self.hp_r.process((d[1] + d[3]) * 0.5, SvfMode::Highpass);
        (flush_denormal(out_l), flush_denormal(out_r))
    }
}

/// MIX-05 & MIX-06: Strictly Linear Stereo / Ping-Pong Sync Delay (Send B).
/// `sync_delay_ms(bpm, division_beats)`: e.g. 1/8 dotted = 0.75 beats -> at 100 BPM = 450.0 ms exact!
pub fn sync_delay_ms(bpm: f32, beats: f32) -> f32 {
    (60_000.0 / bpm.clamp(40.0, 240.0)) * beats.max(0.0625)
}

pub struct LinearDelaySend {
    sample_rate: f32,
    pub delay_ms: f32,
    pub feedback: f32, // clamped <= 0.95
    pub ping_pong: bool,
    pub lp_hz: f32,
    buf_l: Vec<f32>,
    buf_r: Vec<f32>,
    write_idx: usize,
    lp_l: ZdfSvf,
    lp_r: ZdfSvf,
}

impl LinearDelaySend {
    pub fn new(sr: f32) -> Self {
        let max_samps = (sr * 2.5) as usize;
        let mut lp_l = ZdfSvf::new(sr);
        let mut lp_r = ZdfSvf::new(sr);
        lp_l.set(4200.0, 0.7071);
        lp_r.set(4200.0, 0.7071);
        Self {
            sample_rate: sr,
            delay_ms: 450.0, // default 1/8 dotted @ 100 BPM
            feedback: 0.38,
            ping_pong: true,
            lp_hz: 4200.0,
            buf_l: vec![0.0; max_samps],
            buf_r: vec![0.0; max_samps],
            write_idx: 0,
            lp_l,
            lp_r,
        }
    }

    pub fn set_sync(&mut self, bpm: f32, beats: f32) {
        self.delay_ms = sync_delay_ms(bpm, beats);
    }

    pub fn reset(&mut self) {
        self.buf_l.fill(0.0);
        self.buf_r.fill(0.0);
        self.lp_l.reset();
        self.lp_r.reset();
    }

    #[inline]
    pub fn process(&mut self, in_l: f32, in_r: f32) -> (f32, f32) {
        let len = self.buf_l.len();
        let d_samps = ((self.delay_ms * 0.001 * self.sample_rate).round() as usize).clamp(1, len - 2);
        let r_idx = (self.write_idx + len - d_samps) % len;
        let dl = self.buf_l[r_idx];
        let dr = self.buf_r[r_idx];

        let fl = self.lp_l.process(dl, SvfMode::Lowpass);
        let fr = self.lp_r.process(dr, SvfMode::Lowpass);
        let fb = self.feedback.clamp(0.0, 0.95);

        if self.ping_pong {
            self.buf_l[self.write_idx] = flush_denormal(in_l + fr * fb);
            self.buf_r[self.write_idx] = flush_denormal(in_r + fl * fb);
        } else {
            self.buf_l[self.write_idx] = flush_denormal(in_l + fl * fb);
            self.buf_r[self.write_idx] = flush_denormal(in_r + fr * fb);
        }
        self.write_idx += 1;
        if self.write_idx >= len {
            self.write_idx = 0;
        }
        (flush_denormal(dl), flush_denormal(dr))
    }
}

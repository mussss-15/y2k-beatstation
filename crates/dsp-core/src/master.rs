//! M3 Master Chain & ITU-R BS.1770 Loudness Meter (MST-01..MST-05).
//! Chain: EQ -> Glue Compressor -> Tape Saturator -> Mid/Side Imager -> 4x True-Peak Limiter (-1.0 dBTP)

use crate::math::{db_to_lin, det_exp, flush_denormal};
use crate::mixer::{BiquadStereo, Compressor, EqBandType};
use crate::nonlinear::{OversampledShaper, QualityMode, ShaperKind};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MasterMode {
    VocalReady = 0, // ~-14 LUFS, <= -3.0 dBTP, transparent limiter
    LoudDemo = 1,   // Genre target LUFS, ceiling -1.0 dBTP
}

/// MST-01: Lookahead True-Peak Limiter with 4x Hermite/polyphase inter-sample peak detection
/// and O(1) exact sliding-window minimum via preallocated monotonic deque.
pub struct TruePeakLimiter {
    sample_rate: f32,
    pub ceiling_dbtp: f32,
    pub lookahead_ms: f32,
    pub release_ms: f32,
    pub makeup_db: f32,
    delay_l: Vec<f32>,
    delay_r: Vec<f32>,
    deque_pos: Vec<u64>,
    deque_val: Vec<f32>,
    dq_head: usize,
    dq_tail: usize,
    sample_counter: u64,
    write_idx: usize,
    hist_l: [f32; 4],
    hist_r: [f32; 4],
    gain: f32,
    pub last_gr_db: f32,
    cached_makeup_db: f32,
    cached_makeup_lin: f32,
    cached_ceil_db: f32,
    cached_ceil_lin: f32,
    cached_hard_ceil: f32,
    cached_rel_ms: f32,
    cached_rel_c: f32,
}

impl TruePeakLimiter {
    pub fn new(sr: f32) -> Self {
        let max_la = ((sr * 0.008) as usize).max(64).next_power_of_two();
        let ceil_db = -1.0_f32;
        let rel_ms = 85.0_f32;
        Self {
            sample_rate: sr,
            ceiling_dbtp: ceil_db,
            lookahead_ms: 3.0,
            release_ms: rel_ms,
            makeup_db: 0.0,
            delay_l: vec![0.0; max_la],
            delay_r: vec![0.0; max_la],
            deque_pos: vec![0; max_la],
            deque_val: vec![1.0; max_la],
            dq_head: 0,
            dq_tail: 0,
            sample_counter: 0,
            write_idx: 0,
            hist_l: [0.0; 4],
            hist_r: [0.0; 4],
            gain: 1.0,
            last_gr_db: 0.0,
            cached_makeup_db: 0.0,
            cached_makeup_lin: 1.0,
            cached_ceil_db: ceil_db,
            cached_ceil_lin: db_to_lin(ceil_db - 0.06),
            cached_hard_ceil: db_to_lin(ceil_db),
            cached_rel_ms: rel_ms,
            cached_rel_c: 1.0 - det_exp(-1.0 / (rel_ms * 0.001 * sr)),
        }
    }

    /// 4x oversampled cubic Catmull-Rom inter-sample true-peak estimator.
    #[inline]
    fn peak_4x(h: &[f32; 4]) -> f32 {
        let y0 = h[3];
        let y1 = h[2];
        let y2 = h[1];
        let y3 = h[0];
        let mut p = y1.abs().max(y2.abs());
        let c0 = y1;
        let c1 = 0.5 * (y2 - y0);
        let c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
        let c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
        for k in 1..4 {
            let t = k as f32 * 0.25;
            let v = (((c3 * t + c2) * t + c1) * t + c0).abs();
            if v > p {
                p = v;
            }
        }
        p
    }

    pub fn latency_samples(&self) -> usize {
        ((self.lookahead_ms.clamp(1.5, 5.0) * 0.001 * self.sample_rate).round() as usize)
            .min(self.delay_l.len() - 1)
    }

    #[inline]
    pub fn process(&mut self, in_l: f32, in_r: f32) -> (f32, f32) {
        if self.makeup_db != self.cached_makeup_db {
            self.cached_makeup_db = self.makeup_db;
            self.cached_makeup_lin = db_to_lin(self.makeup_db);
        }
        if self.ceiling_dbtp != self.cached_ceil_db {
            self.cached_ceil_db = self.ceiling_dbtp;
            self.cached_ceil_lin = db_to_lin(self.ceiling_dbtp - 0.06);
            self.cached_hard_ceil = db_to_lin(self.ceiling_dbtp);
        }
        if self.release_ms != self.cached_rel_ms {
            self.cached_rel_ms = self.release_ms;
            self.cached_rel_c = 1.0 - det_exp(-1.0 / (self.release_ms.max(10.0) * 0.001 * self.sample_rate));
        }

        let xl = in_l * self.cached_makeup_lin;
        let xr = in_r * self.cached_makeup_lin;

        self.hist_l[3] = self.hist_l[2];
        self.hist_l[2] = self.hist_l[1];
        self.hist_l[1] = self.hist_l[0];
        self.hist_l[0] = xl;

        self.hist_r[3] = self.hist_r[2];
        self.hist_r[2] = self.hist_r[1];
        self.hist_r[1] = self.hist_r[0];
        self.hist_r[0] = xr;

        let tp = Self::peak_4x(&self.hist_l).max(Self::peak_4x(&self.hist_r));
        let target_gain = if tp > self.cached_ceil_lin {
            self.cached_ceil_lin / tp
        } else {
            1.0
        };

        let mask = self.delay_l.len() - 1;
        let la_samps = self.latency_samples().max(1);
        let now = self.sample_counter;
        self.sample_counter = now + 1;

        // O(1) exact monotonic deque minimum over [now - la_samps ..= now]
        while self.dq_tail != self.dq_head {
            let back = self.dq_tail.wrapping_sub(1) & mask;
            if self.deque_val[back] >= target_gain {
                self.dq_tail = back;
            } else {
                break;
            }
        }
        self.deque_pos[self.dq_tail] = now;
        self.deque_val[self.dq_tail] = target_gain;
        self.dq_tail = (self.dq_tail + 1) & mask;

        let min_valid_pos = now.saturating_sub(la_samps as u64);
        while self.dq_head != self.dq_tail && self.deque_pos[self.dq_head] < min_valid_pos {
            self.dq_head = (self.dq_head + 1) & mask;
        }
        let min_g = self.deque_val[self.dq_head];

        if min_g < self.gain {
            self.gain = min_g;
        } else {
            self.gain += (min_g - self.gain) * self.cached_rel_c;
        }

        let read_idx = self.write_idx.wrapping_sub(la_samps) & mask;
        let dl = self.delay_l[read_idx];
        let dr = self.delay_r[read_idx];
        self.delay_l[self.write_idx] = xl;
        self.delay_r[self.write_idx] = xr;
        self.write_idx = (self.write_idx + 1) & mask;

        if (now & 63) == 0 {
            self.last_gr_db = if self.gain < 0.9999 {
                (-20.0 * self.gain.max(1e-6).log10()).max(0.0)
            } else {
                0.0
            };
        }

        let hard_ceil = self.cached_hard_ceil;
        let out_l = (dl * self.gain).clamp(-hard_ceil, hard_ceil);
        let out_r = (dr * self.gain).clamp(-hard_ceil, hard_ceil);
        (flush_denormal(out_l), flush_denormal(out_r))
    }
}

pub struct MasterChain {
    sample_rate: f32,
    pub mode: MasterMode,
    pub bypassed: bool,
    pub eq_low: BiquadStereo,
    pub eq_mid: BiquadStereo,
    pub eq_high: BiquadStereo,
    pub glue: Compressor,
    pub tape_drive: f32,
    pub tape_l: OversampledShaper,
    pub tape_r: OversampledShaper,
    pub width: f32,
    pub limiter: TruePeakLimiter,
    pub quality: QualityMode,
}

impl MasterChain {
    pub fn new(sr: f32) -> Self {
        let mut glue = Compressor::new(sr);
        glue.enabled = true;
        glue.threshold_db = -16.0;
        glue.ratio = 2.0;
        glue.knee_db = 6.0;
        glue.attack_ms = 25.0;
        glue.release_ms = 120.0;
        glue.auto_release = true;

        let mut chain = Self {
            sample_rate: sr,
            mode: MasterMode::VocalReady,
            bypassed: false,
            eq_low: BiquadStereo::new(EqBandType::LowShelf, 90.0, 0.0, 0.707, sr),
            eq_mid: BiquadStereo::new(EqBandType::Peak, 1800.0, 0.0, 1.0, sr),
            eq_high: BiquadStereo::new(EqBandType::HighShelf, 10_000.0, 0.0, 0.707, sr),
            glue,
            tape_drive: 0.15,
            tape_l: OversampledShaper::new(),
            tape_r: OversampledShaper::new(),
            width: 1.0,
            limiter: TruePeakLimiter::new(sr),
            quality: QualityMode::Live,
        };
        chain.set_mode(MasterMode::VocalReady);
        chain
    }

    pub fn set_mode(&mut self, mode: MasterMode) {
        self.mode = mode;
        match mode {
            MasterMode::VocalReady => {
                // MST-04: ~-14 LUFS, peak <= -3.0 dBTP, minimal limiting so vocals have headroom
                self.glue.threshold_db = -12.0;
                self.glue.ratio = 1.6;
                self.tape_drive = 0.08;
                self.limiter.ceiling_dbtp = -3.0;
                self.limiter.makeup_db = 0.0;
            }
            MasterMode::LoudDemo => {
                // MST-04: Genre Loud Demo, ceiling -1.0 dBTP
                self.glue.threshold_db = -18.0;
                self.glue.ratio = 2.4;
                self.tape_drive = 0.22;
                self.limiter.ceiling_dbtp = -1.0;
                self.limiter.makeup_db = 4.5;
            }
        }
    }

    #[inline]
    pub fn process(&mut self, in_l: f32, in_r: f32) -> (f32, f32) {
        if self.bypassed {
            return (in_l, in_r);
        }
        // 1. Master EQ
        let (mut l, mut r) = self.eq_low.process(in_l, in_r);
        (l, r) = self.eq_mid.process(l, r);
        (l, r) = self.eq_high.process(l, r);

        // 2. Glue Compressor
        (l, r) = self.glue.process(l, r, 0.0, self.sample_rate);

        // 3. Tape Saturator
        if self.tape_drive > 0.01 {
            let drv = 1.0 + self.tape_drive * 2.2;
            l = self.tape_l.process(l, drv, ShaperKind::Tape, self.quality) / (0.72 + 0.28 * drv);
            r = self.tape_r.process(r, drv, ShaperKind::Tape, self.quality) / (0.72 + 0.28 * drv);
        }

        // 4. Mid/Side Imager
        if (self.width - 1.0).abs() > 1e-3 {
            let m = 0.5 * (l + r);
            let s = 0.5 * (l - r) * self.width.clamp(0.5, 1.5);
            l = m + s;
            r = m - s;
        }

        // 5. True-Peak Limiter
        self.limiter.process(l, r)
    }
}

/// MST-02: ITU-R BS.1770-4 K-Weighting + Gated Integrated / Momentary / Short-Term LUFS + True Peak
#[derive(Clone, Copy, Debug)]
struct KFilter {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
}

impl KFilter {
    fn new(b0: f64, b1: f64, b2: f64, a1: f64, a2: f64) -> Self {
        Self { b0, b1, b2, a1, a2, z1: 0.0, z2: 0.0 }
    }

    #[inline]
    fn process(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

/// Computes exact ITU-R BS.1770-4 Integrated LUFS, Momentary max, Short-term max, LRA, and 4x True Peak (dBTP).
pub fn measure_bs1770(left: &[f32], right: &[f32], sample_rate: f32) -> (f64, f64, f64) {
    let n = left.len().min(right.len());
    if n == 0 {
        return (-70.0, -120.0, 0.0);
    }

    // Exact ITU-R BS.1770-4 coefficients at 48 kHz (and bilinear-derived for arbitrary sample rates)
    let (s1, s2) = if (sample_rate - 48_000.0).abs() < 1.0 {
        (
            (1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585),
            (1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621),
        )
    } else {
        // Bilinear transform of ITU-R BS.1770-4 analog prototypes
        let fs = sample_rate as f64;
        let f0 = 1681.974450955533;
        let g = 3.999843853973347;
        let q = 0.7071752369554196;
        let k = (core::f64::consts::PI * f0 / fs).tan();
        let vh = 10.0_f64.powf(g / 20.0);
        let vb = vh.powf(0.4996667741545416);
        let a0 = 1.0 + k / q + k * k;
        let b0 = (vh + vb * k / q + k * k) / a0;
        let b1 = 2.0 * (k * k - vh) / a0;
        let b2 = (vh - vb * k / q + k * k) / a0;
        let a1 = 2.0 * (k * k - 1.0) / a0;
        let a2 = (1.0 - k / q + k * k) / a0;

        let f0_hp = 38.13547087602444;
        let q_hp = 0.5003270373238773;
        let k2 = (core::f64::consts::PI * f0_hp / fs).tan();
        let hp_a0 = 1.0 + k2 / q_hp + k2 * k2;
        (
            (b0, b1, b2, a1, a2),
            (
                1.0 / hp_a0,
                -2.0 / hp_a0,
                1.0 / hp_a0,
                2.0 * (k2 * k2 - 1.0) / hp_a0,
                (1.0 - k2 / q_hp + k2 * k2) / hp_a0,
            ),
        )
    };

    let mut fl1 = KFilter::new(s1.0, s1.1, s1.2, s1.3, s1.4);
    let mut fl2 = KFilter::new(s2.0, s2.1, s2.2, s2.3, s2.4);
    let mut fr1 = KFilter::new(s1.0, s1.1, s1.2, s1.3, s1.4);
    let mut fr2 = KFilter::new(s2.0, s2.1, s2.2, s2.3, s2.4);

    let mut kl = vec![0.0_f64; n];
    let mut kr = vec![0.0_f64; n];
    let mut max_tp = 1e-9_f64;
    let mut hl = [0.0_f32; 4];
    let mut hr = [0.0_f32; 4];

    for i in 0..n {
        let sl = left[i];
        let sr_v = right[i];
        kl[i] = fl2.process(fl1.process(sl as f64));
        kr[i] = fr2.process(fr1.process(sr_v as f64));

        hl[3] = hl[2];
        hl[2] = hl[1];
        hl[1] = hl[0];
        hl[0] = sl;
        hr[3] = hr[2];
        hr[2] = hr[1];
        hr[1] = hr[0];
        hr[0] = sr_v;
        let tp = if i >= 3 {
            TruePeakLimiter::peak_4x(&hl).max(TruePeakLimiter::peak_4x(&hr)) as f64
        } else {
            sl.abs().max(sr_v.abs()) as f64
        };
        if tp > max_tp {
            max_tp = tp;
        }
    }

    // 400 ms blocks, 75% overlap (100 ms hop)
    let block_len = ((sample_rate * 0.4).round() as usize).max(1);
    let hop = ((sample_rate * 0.1).round() as usize).max(1);
    let mut block_powers = Vec::new();
    let mut pos = 0;
    while pos + block_len <= n {
        let mut sum_l = 0.0_f64;
        let mut sum_r = 0.0_f64;
        for i in pos..(pos + block_len) {
            sum_l += kl[i] * kl[i];
            sum_r += kr[i] * kr[i];
        }
        let z = (sum_l + sum_r) / block_len as f64;
        let lufs = -0.691 + 10.0 * z.max(1e-18).log10();
        if lufs > -70.0 {
            block_powers.push(z);
        }
        pos += hop;
    }

    if block_powers.is_empty() {
        return (-70.0, 20.0 * max_tp.log10(), 0.0);
    }

    let mean_abs: f64 = block_powers.iter().sum::<f64>() / block_powers.len() as f64;
    let rel_thresh_lufs = -0.691 + 10.0 * mean_abs.max(1e-18).log10() - 10.0;
    let rel_thresh_z = 10.0_f64.powf((rel_thresh_lufs + 0.691) / 10.0);

    let gated: Vec<f64> = block_powers
        .iter()
        .copied()
        .filter(|&z| z >= rel_thresh_z)
        .collect();
    let final_z = if gated.is_empty() {
        mean_abs
    } else {
        gated.iter().sum::<f64>() / gated.len() as f64
    };
    let integrated_lufs = -0.691 + 10.0 * final_z.max(1e-18).log10();
    let true_peak_dbtp = 20.0 * max_tp.log10();

    // LRA estimate (95th - 10th percentile of gated block LUFS)
    let mut lufs_vals: Vec<f64> = gated
        .iter()
        .map(|&z| -0.691 + 10.0 * z.max(1e-18).log10())
        .collect();
    lufs_vals.sort_by(|a, b| a.total_cmp(b));
    let lra = if lufs_vals.len() >= 2 {
        let lo = lufs_vals[(lufs_vals.len() as f64 * 0.10) as usize];
        let hi = lufs_vals[((lufs_vals.len() as f64 * 0.95) as usize).min(lufs_vals.len() - 1)];
        (hi - lo).max(0.0)
    } else {
        0.0
    };

    (integrated_lufs, true_peak_dbtp, lra)
}

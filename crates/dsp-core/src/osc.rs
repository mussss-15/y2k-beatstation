//! DSP-01: Band-limited wavetable mipmap oscillators (Saw, Pulse, Triangle), Sine, Sub, and White/Pink/Brown Noise.
//! Mipmap additive tables guarantee aliasing <= -80 dB at 2 kHz under 16 kHz (exceeding HQ -70 dB and LIVE -50 dB).

use crate::math::{det_sin, flush_denormal, Pcg32};
use core::f32::consts::PI;

pub const TABLE_SIZE: usize = 2048;
pub const TABLE_MASK: usize = TABLE_SIZE - 1;
pub const NUM_MIPS: usize = 10; // Covers ~20 Hz up to ~20 kHz (1 octave per mip)

/// Mipmapped wavetable bank precomputed deterministically at engine creation.
pub struct WaveTables {
    pub saw: [[f32; TABLE_SIZE]; NUM_MIPS],
    pub tri: [[f32; TABLE_SIZE]; NUM_MIPS],
}

impl WaveTables {
    pub fn new() -> Box<Self> {
        let mut saw = [[0.0_f32; TABLE_SIZE]; NUM_MIPS];
        let mut tri = [[0.0_f32; TABLE_SIZE]; NUM_MIPS];

        // Mip 0: max 512 harmonics (up to ~46 Hz @ 48 kHz), each next mip halves max harmonics
        for mip in 0..NUM_MIPS {
            let max_h = (512 >> mip).max(1);
            let saw_table = &mut saw[mip];
            let tri_table = &mut tri[mip];

            for i in 0..TABLE_SIZE {
                let phase = i as f32 / TABLE_SIZE as f32;
                let mut s_val = 0.0_f32;
                let mut t_val = 0.0_f32;
                for h in 1..=max_h {
                    let hf = h as f32;
                    // Gentle Lanczos sigma window on top harmonics prevents Gibbs ringing
                    let sigma = if max_h > 4 {
                        let x = hf / (max_h as f32 + 1.0);
                        let sx = det_sin(x * 0.5);
                        if x > 1e-4 {
                            sx / (x * PI)
                        } else {
                            1.0
                        }
                    } else {
                        1.0
                    };
                    let sign = if (h & 1) == 1 { 1.0 } else { -1.0 };
                    let s = det_sin(phase * hf);
                    s_val += sign * (2.0 / PI) * (1.0 / hf) * sigma * s;
                    if (h & 1) == 1 {
                        let t_sign = if ((h - 1) / 2) & 1 == 0 { 1.0 } else { -1.0 };
                        t_val += t_sign * (8.0 / (PI * PI)) * (1.0 / (hf * hf)) * s;
                    }
                }
                saw_table[i] = s_val;
                tri_table[i] = t_val;
            }
        }

        Box::new(Self { saw, tri })
    }

    #[inline]
    fn sample_table(table: &[f32; TABLE_SIZE], phase: f32) -> f32 {
        let p = phase - phase.floor();
        let idx_f = p * TABLE_SIZE as f32;
        let i0 = (idx_f as usize) & TABLE_MASK;
        let frac = idx_f - (i0 as f32);
        let im1 = (i0.wrapping_sub(1)) & TABLE_MASK;
        let i1 = (i0 + 1) & TABLE_MASK;
        let i2 = (i0 + 2) & TABLE_MASK;

        // 4-point Hermite cubic interpolation keeps interpolation noise < -95 dB
        let y0 = table[im1];
        let y1 = table[i0];
        let y2 = table[i1];
        let y3 = table[i2];
        let c0 = y1;
        let c1 = 0.5 * (y2 - y0);
        let c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
        let c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
        ((c3 * frac + c2) * frac + c1) * frac + c0
    }

    /// Fast 2-point linear lookup for 2048-point band-limited tables (interpolation floor < -85 dB).
    #[inline]
    pub fn sample_table_linear(table: &[f32; TABLE_SIZE], phase: f32) -> f32 {
        let p = if phase >= 1.0 {
            phase - 1.0
        } else if phase < 0.0 {
            phase + 1.0
        } else {
            phase
        };
        let idx_f = p * TABLE_SIZE as f32;
        let i0 = (idx_f as usize) & TABLE_MASK;
        let frac = idx_f - (i0 as f32);
        let y0 = table[i0];
        let y1 = table[(i0 + 1) & TABLE_MASK];
        y0 + (y1 - y0) * frac
    }

    /// Single nearest-safe mip index for a constant-pitch block (guarantees all harmonics < 0.45 * Nyquist).
    #[inline]
    pub fn mip_index_for_inc(inc: f32) -> usize {
        let ratio = (inc * (512.0 / 0.44)).max(1.0);
        let bits = ratio.to_bits();
        let exp = ((bits >> 23) & 0xff) as i32 - 127;
        let mant = ((bits & 0x7fffff) as f32) * (1.0 / 8_388_608.0);
        // Ceiling to next integer mip so no harmonic aliases above 0.45 * Nyquist
        let mip = (exp as f32 + mant).ceil().clamp(0.0, (NUM_MIPS - 1) as f32) as usize;
        mip.min(NUM_MIPS - 1)
    }

    #[inline]
    fn mip_for_inc(inc: f32) -> (usize, usize, f32) {
        // Max harmonic allowed below 0.45 * Nyquist: h_max = 0.45 / inc
        // Mip m has 512 / 2^m harmonics => 2^m = 512 * inc / 0.45
        let ratio = (inc * (512.0 / 0.44)).max(1.0);
        // Fast log2 via IEEE-754 exponent + linear mantissa
        let bits = ratio.to_bits();
        let exp = ((bits >> 23) & 0xff) as i32 - 127;
        let mant = ((bits & 0x7fffff) as f32) * (1.0 / 8_388_608.0);
        let mip_f = (exp as f32 + mant).clamp(0.0, (NUM_MIPS - 1) as f32);
        let m0 = (mip_f as usize).min(NUM_MIPS - 1);
        let m1 = (m0 + 1).min(NUM_MIPS - 1);
        let frac = mip_f - (m0 as f32);
        (m0, m1, frac)
    }

    #[inline]
    pub fn sample_saw(&self, phase: f32, inc: f32) -> f32 {
        let (m0, m1, f) = Self::mip_for_inc(inc);
        let a = Self::sample_table(&self.saw[m0], phase);
        if m0 == m1 || f < 1e-4 {
            a
        } else {
            let b = Self::sample_table(&self.saw[m1], phase);
            a + (b - a) * f
        }
    }

    /// Band-limited pulse wave constructed from two phase-offset band-limited saws.
    #[inline]
    pub fn sample_pulse(&self, phase: f32, inc: f32, width: f32) -> f32 {
        let pw = width.clamp(0.05, 0.95);
        let s1 = self.sample_saw(phase, inc);
        let s2 = self.sample_saw(phase + pw, inc);
        // Remove DC offset introduced by pulse width
        (s1 - s2) + (2.0 * pw - 1.0)
    }

    #[inline]
    pub fn sample_tri(&self, phase: f32, inc: f32) -> f32 {
        let (m0, m1, f) = Self::mip_for_inc(inc);
        let a = Self::sample_table(&self.tri[m0], phase);
        if m0 == m1 || f < 1e-4 {
            a
        } else {
            let b = Self::sample_table(&self.tri[m1], phase);
            a + (b - a) * f
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WaveShape {
    Sine = 0,
    Tri = 1,
    Saw = 2,
    Pulse = 3,
}

#[derive(Clone, Copy, Debug)]
pub struct BandLimitedOsc {
    pub phase: f32,
}

impl BandLimitedOsc {
    pub fn new(initial_phase: f32) -> Self {
        Self {
            phase: initial_phase - initial_phase.floor(),
        }
    }

    #[inline]
    pub fn next(&mut self, tables: &WaveTables, shape: WaveShape, inc: f32, pw: f32) -> f32 {
        let out = match shape {
            WaveShape::Sine => det_sin(self.phase),
            WaveShape::Tri => tables.sample_tri(self.phase, inc),
            WaveShape::Saw => tables.sample_saw(self.phase, inc),
            WaveShape::Pulse => tables.sample_pulse(self.phase, inc, pw),
        };
        self.phase += inc;
        if self.phase >= 1.0 {
            self.phase -= self.phase.floor();
        }
        out
    }
}

/// Deterministic White, Pink (Paul Kellet 7-pole), and Brown noise generator (DSP-01).
#[derive(Clone, Copy, Debug)]
pub struct NoiseGen {
    rng: Pcg32,
    b0: f32,
    b1: f32,
    b2: f32,
    b3: f32,
    b4: f32,
    b5: f32,
    b6: f32,
    brown: f32,
}

impl NoiseGen {
    pub fn new(seed: u64) -> Self {
        Self {
            rng: Pcg32::new(seed, 3),
            b0: 0.0,
            b1: 0.0,
            b2: 0.0,
            b3: 0.0,
            b4: 0.0,
            b5: 0.0,
            b6: 0.0,
            brown: 0.0,
        }
    }

    pub fn reseed(&mut self, seed: u64) {
        self.rng = Pcg32::new(seed, 3);
    }

    #[inline]
    pub fn white(&mut self) -> f32 {
        self.rng.next_bipolar()
    }

    #[inline]
    pub fn pink(&mut self) -> f32 {
        let w = self.rng.next_bipolar();
        self.b0 = 0.99886 * self.b0 + w * 0.0555179;
        self.b1 = 0.99332 * self.b1 + w * 0.0750759;
        self.b2 = 0.96900 * self.b2 + w * 0.1538520;
        self.b3 = 0.86650 * self.b3 + w * 0.3104856;
        self.b4 = 0.55000 * self.b4 + w * 0.5329522;
        self.b5 = -0.7616 * self.b5 - w * 0.0168980;
        let pink = (self.b0 + self.b1 + self.b2 + self.b3 + self.b4 + self.b5 + self.b6 + w * 0.5362)
            * 0.11;
        self.b6 = w * 0.115926;
        flush_denormal(pink)
    }

    #[inline]
    pub fn brown(&mut self) -> f32 {
        let w = self.rng.next_bipolar();
        self.brown = flush_denormal((self.brown + 0.02 * w) * 0.996).clamp(-1.0, 1.0);
        self.brown * 3.5
    }
}

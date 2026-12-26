//! DSP-03: Zero-Delay Feedback (ZDF) filters:
//! - Cytomic TPT State-Variable Filter (LP/HP/BP/Notch)
//! - ZDF 4-pole nonlinear Ladder filter with tanh in loop & clean self-oscillation
//! - 3-band Formant filter bank
//! - Fractional-delay Comb filter

use crate::math::{det_tan_rad, det_tanh, flush_denormal, pi_ratio};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SvfMode {
    Lowpass,
    Highpass,
    Bandpass,
    Notch,
}

/// Cytomic ZDF/TPT State-Variable Filter: exact cutoff within <0.5%, unconditionally stable on sweeps.
#[derive(Clone, Copy, Debug)]
pub struct ZdfSvf {
    ic1eq: f32,
    ic2eq: f32,
    g: f32,
    k: f32,
    a1: f32,
    a2: f32,
    a3: f32,
    sample_rate: f32,
}

impl ZdfSvf {
    pub fn new(sample_rate: f32) -> Self {
        let mut f = Self {
            ic1eq: 0.0,
            ic2eq: 0.0,
            g: 0.1,
            k: 1.0,
            a1: 0.0,
            a2: 0.0,
            a3: 0.0,
            sample_rate,
        };
        f.set(1000.0, 0.7071);
        f
    }

    pub fn reset(&mut self) {
        self.ic1eq = 0.0;
        self.ic2eq = 0.0;
    }

    #[inline]
    pub fn set(&mut self, cutoff_hz: f32, q: f32) {
        let g = det_tan_rad(pi_ratio(cutoff_hz, self.sample_rate));
        let k = 1.0 / q.clamp(0.1, 25.0);
        let a1 = 1.0 / (1.0 + g * (g + k));
        let a2 = g * a1;
        let a3 = g * a2;
        self.g = g;
        self.k = k;
        self.a1 = a1;
        self.a2 = a2;
        self.a3 = a3;
    }

    #[inline]
    pub fn process(&mut self, v0: f32, mode: SvfMode) -> f32 {
        let v3 = v0 - self.ic2eq;
        let v1 = self.a1 * self.ic1eq + self.a2 * v3;
        let v2 = self.ic2eq + self.a2 * self.ic1eq + self.a3 * v3;
        self.ic1eq = flush_denormal(2.0 * v1 - self.ic1eq);
        self.ic2eq = flush_denormal(2.0 * v2 - self.ic2eq);

        match mode {
            SvfMode::Lowpass => v2,
            SvfMode::Bandpass => v1,
            SvfMode::Highpass => v0 - self.k * v1 - v2,
            SvfMode::Notch => v0 - self.k * v1,
        }
    }
}

/// ZDF 4-pole nonlinear Ladder filter with tanh in the feedback loop.
/// Self-oscillates cleanly at resonance >= 0.98 and remains bounded on rapid sweeps.
#[derive(Clone, Copy, Debug)]
pub struct ZdfLadder {
    s: [f32; 4],
    g: f32,
    k: f32, // 0..4.15 (self-oscillation near 4.0)
    sample_rate: f32,
}

impl ZdfLadder {
    pub fn new(sample_rate: f32) -> Self {
        let mut l = Self {
            s: [0.0; 4],
            g: 0.1,
            k: 0.0,
            sample_rate,
        };
        l.set(1000.0, 0.0);
        l
    }

    pub fn reset(&mut self) {
        self.s = [0.0; 4];
    }

    #[inline]
    pub fn set(&mut self, cutoff_hz: f32, resonance_0_1: f32) {
        // Cutoff compensation for 4-pole cascade: -3 dB point of 4 cascaded 1-pole is at f_c / sqrt(2^(1/4)-1)
        // Wait: standard musical ladder cutoff matches pole frequency (where phase shift is 180 deg = self-oscillation freq!)
        self.g = det_tan_rad(pi_ratio(cutoff_hz, self.sample_rate));
        self.k = resonance_0_1.clamp(0.0, 1.0) * 4.12;
    }

    #[inline]
    pub fn process(&mut self, input: f32) -> f32 {
        let g = self.g;
        let big_g = g / (1.0 + g);
        let g2 = big_g * big_g;
        let g3 = g2 * big_g;
        let g4 = g2 * g2;

        // Zero-delay feedback prediction
        let s_sum = g3 * self.s[0] + g2 * self.s[1] + big_g * self.s[2] + self.s[3];
        let u_lin = (input - self.k * s_sum) / (1.0 + self.k * g4);
        // Saturate drive input inside the loop for warm analog limiting & stable self-oscillation
        let mut x = det_tanh(u_lin);

        for i in 0..4 {
            let v = (x - self.s[i]) * big_g;
            let y = det_tanh(v + self.s[i]);
            self.s[i] = flush_denormal(y + v);
            x = y;
        }
        x
    }
}

/// 3-formant parallel resonant filter bank for Talky lead & instrument body resonances.
#[derive(Clone, Copy, Debug)]
pub struct FormantBank {
    f1: ZdfSvf,
    f2: ZdfSvf,
    f3: ZdfSvf,
    gains: [f32; 3],
}

impl FormantBank {
    pub fn new(sample_rate: f32) -> Self {
        let mut bank = Self {
            f1: ZdfSvf::new(sample_rate),
            f2: ZdfSvf::new(sample_rate),
            f3: ZdfSvf::new(sample_rate),
            gains: [1.0, 0.7, 0.45],
        };
        bank.set_vowel(0.0);
        bank
    }

    pub fn set_custom(&mut self, freqs: [f32; 3], qs: [f32; 3], gains: [f32; 3]) {
        self.f1.set(freqs[0], qs[0]);
        self.f2.set(freqs[1], qs[1]);
        self.f3.set(freqs[2], qs[2]);
        self.gains = gains;
    }

    /// Morph smoothly across vocal formants A -> E -> I -> O -> U (morph in [0, 1]).
    pub fn set_vowel(&mut self, morph: f32) {
        const VOWELS: [[f32; 3]; 5] = [
            [730.0, 1090.0, 2440.0], // A
            [530.0, 1840.0, 2480.0], // E
            [270.0, 2290.0, 3010.0], // I
            [570.0, 840.0, 2410.0],  // O
            [300.0, 870.0, 2240.0],  // U
        ];
        let pos = morph.clamp(0.0, 1.0) * 4.0;
        let idx = (pos as usize).min(3);
        let frac = pos - idx as f32;
        let a = VOWELS[idx];
        let b = VOWELS[idx + 1];
        let freqs = [
            a[0] + (b[0] - a[0]) * frac,
            a[1] + (b[1] - a[1]) * frac,
            a[2] + (b[2] - a[2]) * frac,
        ];
        self.set_custom(freqs, [6.0, 8.0, 10.0], [1.0, 0.75, 0.45]);
    }

    #[inline]
    pub fn process(&mut self, x: f32) -> f32 {
        self.f1.process(x, SvfMode::Bandpass) * self.gains[0]
            + self.f2.process(x, SvfMode::Bandpass) * self.gains[1]
            + self.f3.process(x, SvfMode::Bandpass) * self.gains[2]
    }
}

/// Fractional-delay Comb filter (used in pick-position comb, Clav pickup comb, and FX).
pub struct CombFilter {
    buf: Vec<f32>,
    write_idx: usize,
    lp_state: f32,
}

impl CombFilter {
    pub fn new(max_delay_samples: usize) -> Self {
        let len = max_delay_samples.next_power_of_two().max(64);
        Self {
            buf: vec![0.0; len],
            write_idx: 0,
            lp_state: 0.0,
        }
    }

    pub fn clear(&mut self) {
        self.buf.fill(0.0);
        self.lp_state = 0.0;
    }

    #[inline]
    pub fn process_feedforward(&mut self, x: f32, delay_samples: f32, mix: f32) -> f32 {
        let len = self.buf.len();
        let mask = len - 1;
        let d = delay_samples.clamp(1.0, (len - 2) as f32);
        let d_int = d as usize;
        let frac = d - d_int as f32;

        let idx0 = self.write_idx.wrapping_sub(d_int) & mask;
        let idx1 = idx0.wrapping_sub(1) & mask;
        let delayed = self.buf[idx0] + (self.buf[idx1] - self.buf[idx0]) * frac;

        self.buf[self.write_idx] = x;
        self.write_idx = (self.write_idx + 1) & mask;

        x - delayed * mix
    }

    #[inline]
    pub fn process_feedback(&mut self, x: f32, delay_samples: f32, feedback: f32, damp: f32) -> f32 {
        let len = self.buf.len();
        let mask = len - 1;
        let d = delay_samples.clamp(1.0, (len - 2) as f32);
        let d_int = d as usize;
        let frac = d - d_int as f32;

        let idx0 = self.write_idx.wrapping_sub(d_int) & mask;
        let idx1 = idx0.wrapping_sub(1) & mask;
        let delayed = self.buf[idx0] + (self.buf[idx1] - self.buf[idx0]) * frac;
        self.lp_state = flush_denormal(delayed * (1.0 - damp) + self.lp_state * damp);

        let out = x + self.lp_state * feedback.clamp(-0.995, 0.995);
        self.buf[self.write_idx] = flush_denormal(out);
        self.write_idx = (self.write_idx + 1) & mask;
        out
    }
}

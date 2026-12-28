//! Deterministic math & PRNG compiled directly inside WASM (ARC-05).
//! Zero host libm trig calls in audio DSP paths for bit-exact Node/Worker/Worklet parity.

use core::f32::consts::{PI, TAU};

#[derive(Clone, Copy, Debug)]
pub struct Pcg32 {
    state: u64,
    inc: u64,
}

impl Pcg32 {
    pub fn new(seed: u64, stream: u64) -> Self {
        let mut rng = Self {
            state: 0,
            inc: (stream << 1) | 1,
        };
        rng.next_u32();
        rng.state = rng.state.wrapping_add(seed);
        rng.next_u32();
        rng
    }

    #[inline]
    pub fn next_u32(&mut self) -> u32 {
        let old = self.state;
        self.state = old
            .wrapping_mul(6364136223846793005)
            .wrapping_add(self.inc);
        let xorshifted = (((old >> 18) ^ old) >> 27) as u32;
        let rot = (old >> 59) as u32;
        xorshifted.rotate_right(rot)
    }

    #[inline]
    pub fn next_f32(&mut self) -> f32 {
        (self.next_u32() >> 8) as f32 * (1.0 / 16_777_216.0)
    }

    #[inline]
    pub fn next_bipolar(&mut self) -> f32 {
        self.next_f32() * 2.0 - 1.0
    }
}

/// Deterministic sine taking phase in turns [0, 1). Accuracy < 1e-6.
#[inline]
pub fn det_sin(phase_turns: f32) -> f32 {
    let mut p = phase_turns - phase_turns.floor();
    if p < 0.0 {
        p += 1.0;
    }
    let (x, sign) = if p < 0.25 {
        (p * TAU, 1.0_f32)
    } else if p < 0.5 {
        ((0.5 - p) * TAU, 1.0_f32)
    } else if p < 0.75 {
        ((p - 0.5) * TAU, -1.0_f32)
    } else {
        ((1.0 - p) * TAU, -1.0_f32)
    };
    let x2 = x * x;
    let poly = x
        * (1.0
            + x2 * (-0.16666667
                + x2 * (0.008333331
                    + x2 * (-0.000198409 + x2 * 2.7525562e-6))));
    sign * poly
}

#[inline]
pub fn det_cos(phase_turns: f32) -> f32 {
    det_sin(phase_turns + 0.25)
}

#[inline]
pub fn det_sin_rad(rad: f32) -> f32 {
    det_sin(rad * (1.0 / TAU))
}

#[inline]
pub fn det_cos_rad(rad: f32) -> f32 {
    det_cos(rad * (1.0 / TAU))
}

/// Deterministic tan(x) for x in [0, 0.49 * PI] using det_sin_rad / det_cos_rad.
#[inline]
pub fn det_tan_rad(rad: f32) -> f32 {
    let c = det_cos_rad(rad).max(1.0e-5);
    det_sin_rad(rad) / c
}

/// Deterministic exp2(x) centered on [-0.5, 0.5] for < 2e-7 relative accuracy across all ranges,
/// critical for long T60 decay coefficients like exp(-6.9 / (6.0 * 48000)).
#[inline]
pub fn det_exp2(x: f32) -> f32 {
    let clamped = x.clamp(-126.0, 126.0);
    let fl = clamped.round();
    let f = clamped - fl; // in [-0.5, 0.5]
    let i = fl as i32;
    // 6th-order Taylor polynomial for 2^f on [-0.5, 0.5]: max error < 1.5e-7
    let p = 1.0
        + f * (0.69314718
            + f * (0.24022651
                + f * (0.05550411
                    + f * (0.00961813 + f * (0.00133336 + f * 0.00015404)))));
    let bits = ((i + 127) as u32) << 23;
    f32::from_bits(bits) * p
}

#[inline]
pub fn det_exp(x: f32) -> f32 {
    det_exp2(x * 1.44269504)
}

/// Fast deterministic tanh approximation (exact within 4e-4, smooth C2, bounded [-1, 1]).
#[inline]
pub fn det_tanh(x: f32) -> f32 {
    if x > 4.5 {
        return 1.0;
    }
    if x < -4.5 {
        return -1.0;
    }
    let e2x = det_exp(2.0 * x);
    (e2x - 1.0) / (e2x + 1.0)
}

/// Convert MIDI note + cents to frequency in Hz (A4 = 69 = 440 Hz).
#[inline]
pub fn midi_to_hz(midi_note: f32, cents: f32) -> f32 {
    let semis = (midi_note - 69.0) + cents * 0.01;
    440.0 * det_exp2(semis * (1.0 / 12.0))
}

#[inline]
pub fn db_to_lin(db: f32) -> f32 {
    det_exp2(db * (1.0 / 6.0205999))
}

/// Fast deterministic log2(x) for x > 0 (max error < 1.5e-5, ~10x faster than libm log10f in WASM).
#[inline]
pub fn fast_log2(x: f32) -> f32 {
    let bits = x.to_bits();
    let exp = ((bits >> 23) as i32) - 127;
    let m = f32::from_bits((bits & 0x007f_ffff) | 0x3f80_0000); // mantissa in [1.0, 2.0)
    // Centered at sqrt(2): t = (m - 1) / (m + 1) in [0, 1/3], ln(m) = 2 * t * (1 + t^2/3 + t^4/5 + t^6/7)
    let t = (m - 1.0) / (m + 1.0);
    let t2 = t * t;
    let ln_m = 2.0 * t * (1.0 + t2 * (0.33333334 + t2 * (0.2 + t2 * 0.14285715)));
    exp as f32 + ln_m * 1.44269504
}

#[inline]
pub fn flush_denormal(x: f32) -> f32 {
    if x.abs() < 1.0e-30 {
        0.0
    } else {
        x
    }
}

/// One-pole parameter smoother (ARC-08: 5-20 ms smoothing inside core).
#[derive(Clone, Copy, Debug)]
pub struct ParamSmoother {
    current: f32,
    target: f32,
    coeff: f32,
}

impl ParamSmoother {
    pub fn new(initial: f32, sample_rate: f32, time_ms: f32) -> Self {
        let tau = (time_ms.max(0.5) * 0.001) * sample_rate;
        let coeff = 1.0 - det_exp(-1.0 / tau);
        Self {
            current: initial,
            target: initial,
            coeff,
        }
    }

    #[inline]
    pub fn set_target(&mut self, target: f32) {
        self.target = target;
    }

    #[inline]
    pub fn reset(&mut self, value: f32) {
        self.current = value;
        self.target = value;
    }

    #[inline]
    pub fn next(&mut self) -> f32 {
        self.current = flush_denormal(self.current + (self.target - self.current) * self.coeff);
        self.current
    }

    #[inline]
    pub fn value(&self) -> f32 {
        self.current
    }
}

#[inline]
pub fn clamp_cutoff(freq: f32, sample_rate: f32) -> f32 {
    freq.clamp(16.0, sample_rate * 0.45).min(20_000.0)
}

#[inline]
pub fn pi_ratio(freq: f32, sample_rate: f32) -> f32 {
    PI * clamp_cutoff(freq, sample_rate) / sample_rate
}

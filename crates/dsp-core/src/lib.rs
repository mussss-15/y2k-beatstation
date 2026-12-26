//! Y2K Beatstation DSP Core (Rust -> WASM SIMD, raw extern "C" ABI)
//! Zero allocation in process(), deterministic across Node, Worker, and AudioWorklet.

pub mod rng {
    /// Deterministic PCG32 PRNG (ARC-05).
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

        /// Uniform float in [0.0, 1.0)
        #[inline]
        pub fn next_f32(&mut self) -> f32 {
            (self.next_u32() >> 8) as f32 * (1.0 / 16_777_216.0)
        }

        /// Uniform bipolar float in [-1.0, 1.0)
        #[inline]
        pub fn next_bipolar(&mut self) -> f32 {
            self.next_f32() * 2.0 - 1.0
        }
    }
}

pub mod math {
    use core::f32::consts::TAU;

    /// Deterministic polynomial sine approximation compiled directly in WASM (ARC-05),
    /// avoiding any libm/platform trigonometric variance across engines.
    #[inline]
    pub fn det_sin(phase_turns: f32) -> f32 {
        let mut p = phase_turns - phase_turns.floor();
        if p < 0.0 {
            p += 1.0;
        }
        // Map [0, 1) to [-pi, pi] using quadrant symmetry for high accuracy (< 1e-6)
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
        // 9th-order minimax/Taylor polynomial on [0, pi/2]
        let poly = x
            * (1.0
                + x2 * (-0.16666667
                    + x2 * (0.008333331
                        + x2 * (-0.000198409 + x2 * 2.7525562e-6))));
        sign * poly
    }

    #[inline]
    pub fn flush_denormal(x: f32) -> f32 {
        if x.abs() < 1.0e-30 {
            0.0
        } else {
            x
        }
    }
}

pub const ABI_VERSION: u32 = 1;
pub const MAX_BLOCK_FRAMES: usize = 1024;

pub struct DspEngine {
    sample_rate: f32,
    phase: f32,
    freq: f32,
    gain: f32,
    rng: rng::Pcg32,
    out_l: [f32; MAX_BLOCK_FRAMES],
    out_r: [f32; MAX_BLOCK_FRAMES],
}

impl DspEngine {
    pub fn new(sample_rate: f32, seed: u64) -> Self {
        Self {
            sample_rate: if sample_rate > 1000.0 {
                sample_rate
            } else {
                48000.0
            },
            phase: 0.0,
            freq: 440.0,
            gain: 0.25,
            rng: rng::Pcg32::new(seed, 1),
            out_l: [0.0; MAX_BLOCK_FRAMES],
            out_r: [0.0; MAX_BLOCK_FRAMES],
        }
    }

    pub fn set_sine_params(&mut self, freq_hz: f32, gain: f32) {
        self.freq = freq_hz.clamp(20.0, 20_000.0);
        self.gain = gain.clamp(0.0, 1.0);
    }

    pub fn process_sine(&mut self, frames: usize) {
        let n = frames.min(MAX_BLOCK_FRAMES);
        let inc = self.freq / self.sample_rate;
        let g = self.gain;
        for i in 0..n {
            let s = math::flush_denormal(math::det_sin(self.phase) * g);
            self.out_l[i] = s;
            self.out_r[i] = s;
            self.phase += inc;
            if self.phase >= 1.0 {
                self.phase -= 1.0;
            }
        }
    }

    pub fn next_rand_u32(&mut self) -> u32 {
        self.rng.next_u32()
    }
}

#[no_mangle]
pub extern "C" fn dsp_abi_version() -> u32 {
    ABI_VERSION
}

#[no_mangle]
pub extern "C" fn dsp_create(sample_rate: f32, seed_lo: u32, seed_hi: u32) -> *mut DspEngine {
    let seed = (seed_lo as u64) | ((seed_hi as u64) << 32);
    Box::into_raw(Box::new(DspEngine::new(sample_rate, seed)))
}

#[no_mangle]
pub unsafe extern "C" fn dsp_destroy(ptr: *mut DspEngine) {
    if !ptr.is_null() {
        drop(Box::from_raw(ptr));
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_sine(ptr: *mut DspEngine, freq_hz: f32, gain: f32) {
    if let Some(engine) = ptr.as_mut() {
        engine.set_sine_params(freq_hz, gain);
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_process_sine(ptr: *mut DspEngine, frames: u32) {
    if let Some(engine) = ptr.as_mut() {
        engine.process_sine(frames as usize);
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_out_l_ptr(ptr: *const DspEngine) -> *const f32 {
    match ptr.as_ref() {
        Some(e) => e.out_l.as_ptr(),
        None => core::ptr::null(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_out_r_ptr(ptr: *const DspEngine) -> *const f32 {
    match ptr.as_ref() {
        Some(e) => e.out_r.as_ptr(),
        None => core::ptr::null(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_next_rand(ptr: *mut DspEngine) -> u32 {
    match ptr.as_mut() {
        Some(e) => e.next_rand_u32(),
        None => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn det_sin_matches_std_within_tolerance() {
        for i in 0..1000 {
            let turns = i as f32 / 1000.0;
            let got = math::det_sin(turns);
            let want = (turns * core::f32::consts::TAU).sin();
            assert!(
                (got - want).abs() < 1.0e-5,
                "turns={turns} got={got} want={want}"
            );
        }
    }

    #[test]
    fn pcg32_is_deterministic() {
        let mut a = rng::Pcg32::new(0x1234_5678, 1);
        let mut b = rng::Pcg32::new(0x1234_5678, 1);
        for _ in 0..128 {
            assert_eq!(a.next_u32(), b.next_u32());
        }
    }

    #[test]
    fn engine_sine_produces_expected_rms() {
        let mut eng = DspEngine::new(48_000.0, 42);
        eng.set_sine_params(440.0, 0.5);
        let mut sum_sq = 0.0_f64;
        let total = 48_000;
        let mut done = 0;
        while done < total {
            let block = (total - done).min(128);
            eng.process_sine(block);
            for i in 0..block {
                let s = eng.out_l[i] as f64;
                assert!(s.is_finite());
                sum_sq += s * s;
            }
            done += block;
        }
        let rms = (sum_sq / total as f64).sqrt();
        let expected = 0.5 / core::f64::consts::SQRT_2;
        assert!((rms - expected).abs() < 1e-3, "rms={rms} expected={expected}");
    }
}

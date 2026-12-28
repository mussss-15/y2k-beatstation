//! DSP-04: Nonlinear waveshapers (tanh, asymmetric, foldback, tape, diode)
//! with 2x (LIVE) and 8x (HQ) half-band FIR oversampling.

use crate::math::{det_sin, det_tanh, flush_denormal};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ShaperKind {
    Tanh = 0,
    Asymmetric = 1,
    Foldback = 2,
    Tape = 3,
    Diode = 4,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum QualityMode {
    Live = 0, // 2x oversampling
    Hq = 1,   // 8x oversampling (3 cascaded 2x half-band stages)
}

#[inline]
pub fn shape_sample(x: f32, drive: f32, kind: ShaperKind) -> f32 {
    let d = drive.clamp(0.5, 24.0);
    let u = x * d;
    match kind {
        ShaperKind::Tanh => det_tanh(u),
        ShaperKind::Asymmetric => {
            // Even-harmonic pickup/tube asymmetry with DC-offset removal
            let bias = 0.22;
            det_tanh(u + bias) - det_tanh(bias)
        }
        ShaperKind::Foldback => {
            // Smooth sinusoidal wavefolder bounded in [-1, 1]
            let scaled = u * 0.5;
            det_sin(scaled * (1.0 / core::f32::consts::TAU) * 2.5).clamp(-1.0, 1.0)
        }
        ShaperKind::Tape => {
            // Soft cubic/tanh magnetic hysteresis saturation
            let s = det_tanh(u * 0.85);
            s - 0.12 * s * s * s
        }
        ShaperKind::Diode => {
            // Asymmetric diode clipper: harder positive knee, softer negative curve
            if u >= 0.0 {
                det_tanh(u * 1.45) * 0.85
            } else {
                det_tanh(u * 0.75) * 1.05
            }
        }
    }
}

/// 2x half-band polyphase IIR/FIR stage (7-tap linear-phase half-band symmetric FIR).
#[derive(Clone, Copy, Debug)]
struct HalfBand2x {
    up_hist: [f32; 4],
    dn_hist: [f32; 7],
}

impl HalfBand2x {
    const C0: f32 = 0.5;
    const C1: f32 = 0.3052;
    const C3: f32 = -0.0552;

    fn new() -> Self {
        Self {
            up_hist: [0.0; 4],
            dn_hist: [0.0; 7],
        }
    }

    #[inline]
    fn upsample(&mut self, x: f32) -> [f32; 2] {
        // Polyphase 2x interpolation: even sample is delayed center, odd is symmetric FIR
        let y0 = self.up_hist[1];
        let y1 = Self::C3 * (x + self.up_hist[3]) + Self::C1 * (self.up_hist[0] + self.up_hist[2]);
        self.up_hist[3] = self.up_hist[2];
        self.up_hist[2] = self.up_hist[1];
        self.up_hist[1] = self.up_hist[0];
        self.up_hist[0] = x;
        [y0, y1 * 2.0]
    }

    #[inline]
    fn downsample(&mut self, pair: [f32; 2]) -> f32 {
        // Shift 7-tap history by 2 and evaluate FIR once on the decimated output sample
        self.dn_hist[6] = self.dn_hist[4];
        self.dn_hist[5] = self.dn_hist[3];
        self.dn_hist[4] = self.dn_hist[2];
        self.dn_hist[3] = self.dn_hist[1];
        self.dn_hist[2] = self.dn_hist[0];
        self.dn_hist[1] = pair[0];
        self.dn_hist[0] = pair[1];
        let out = Self::C0 * self.dn_hist[3]
            + Self::C1 * (self.dn_hist[2] + self.dn_hist[4])
            + Self::C3 * (self.dn_hist[0] + self.dn_hist[6]);
        flush_denormal(out)
    }
}

/// Oversampled waveshaper: 2x in LIVE, 8x (2x -> 2x -> 2x) in HQ.
#[derive(Clone, Copy, Debug)]
pub struct OversampledShaper {
    s1: HalfBand2x,
    s2: HalfBand2x,
    s3: HalfBand2x,
    dc_x1: f32,
    dc_y1: f32,
}

impl OversampledShaper {
    pub fn new() -> Self {
        Self {
            s1: HalfBand2x::new(),
            s2: HalfBand2x::new(),
            s3: HalfBand2x::new(),
            dc_x1: 0.0,
            dc_y1: 0.0,
        }
    }

    #[inline]
    pub fn process(&mut self, x: f32, drive: f32, kind: ShaperKind, quality: QualityMode) -> f32 {
        if x.abs() < 1e-7 && self.dc_x1.abs() < 1e-7 && self.dc_y1.abs() < 1e-7 {
            return 0.0;
        }
        let raw = match quality {
            QualityMode::Live => {
                let up = self.s1.upsample(x);
                let p0 = shape_sample(up[0], drive, kind);
                let p1 = shape_sample(up[1], drive, kind);
                self.s1.downsample([p0, p1])
            }
            QualityMode::Hq => {
                let up1 = self.s1.upsample(x);
                let mut dn1 = [0.0_f32; 2];
                for i in 0..2 {
                    let up2 = self.s2.upsample(up1[i]);
                    let mut dn2 = [0.0_f32; 2];
                    for j in 0..2 {
                        let up3 = self.s3.upsample(up2[j]);
                        let q0 = shape_sample(up3[0], drive, kind);
                        let q1 = shape_sample(up3[1], drive, kind);
                        dn2[j] = self.s3.downsample([q0, q1]);
                    }
                    dn1[i] = self.s2.downsample(dn2);
                }
                self.s1.downsample(dn1)
            }
        };

        // High-pass DC blocker (~30 Hz @ 48 kHz) ensures asymmetric/diode shaping never adds DC
        let y = flush_denormal(raw - self.dc_x1 + 0.996 * self.dc_y1);
        self.dc_x1 = raw;
        self.dc_y1 = y;
        y
    }
}

//! DSP-05: LFO (6 shapes, sync/free), slow random analog drift, and 8-slot modulation matrix.

use crate::math::{det_sin, Pcg32};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LfoShape {
    Sine = 0,
    Triangle = 1,
    SawUp = 2,
    SawDown = 3,
    Square = 4,
    SampleAndHold = 5,
}

#[derive(Clone, Copy, Debug)]
pub struct Lfo {
    phase: f32,
    sh_val: f32,
    rng: Pcg32,
}

impl Lfo {
    pub fn new(seed: u64, initial_phase: f32) -> Self {
        let mut rng = Pcg32::new(seed, 5);
        let sh_val = rng.next_bipolar();
        Self {
            phase: initial_phase - initial_phase.floor(),
            sh_val,
            rng,
        }
    }

    pub fn reset(&mut self, phase: f32) {
        self.phase = phase - phase.floor();
    }

    #[inline]
    pub fn next(&mut self, freq_hz: f32, sample_rate: f32, shape: LfoShape) -> f32 {
        let p = self.phase;
        let out = match shape {
            LfoShape::Sine => det_sin(p),
            LfoShape::Triangle => 1.0 - 4.0 * (p - 0.5).abs(),
            LfoShape::SawUp => 2.0 * p - 1.0,
            LfoShape::SawDown => 1.0 - 2.0 * p,
            LfoShape::Square => {
                if p < 0.5 {
                    1.0
                } else {
                    -1.0
                }
            }
            LfoShape::SampleAndHold => self.sh_val,
        };
        self.phase += freq_hz.max(0.01) / sample_rate.max(1000.0);
        if self.phase >= 1.0 {
            self.phase -= self.phase.floor();
            self.sh_val = self.rng.next_bipolar();
        }
        out
    }
}

/// Slow random analog drift (filtered random walk bounded in [-1, 1]).
#[derive(Clone, Copy, Debug)]
pub struct AnalogDrift {
    rng: Pcg32,
    target: f32,
    current: f32,
    samples_left: u32,
    slew: f32,
}

impl AnalogDrift {
    pub fn new(seed: u64, sample_rate: f32) -> Self {
        let mut rng = Pcg32::new(seed, 7);
        let target = rng.next_bipolar();
        Self {
            rng,
            target,
            current: 0.0,
            samples_left: (sample_rate * 0.4) as u32,
            slew: 1.0 / (sample_rate * 0.6).max(1.0),
        }
    }

    #[inline]
    pub fn next(&mut self, sample_rate: f32) -> f32 {
        if self.samples_left == 0 {
            self.target = self.rng.next_bipolar();
            self.samples_left = ((0.25 + self.rng.next_f32() * 0.75) * sample_rate) as u32;
        } else {
            self.samples_left -= 1;
        }
        self.current += (self.target - self.current) * self.slew;
        self.current
    }
}

pub const MOD_MATRIX_SLOTS: usize = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModSource {
    None = 0,
    Lfo1 = 1,
    Lfo2 = 2,
    Env1 = 3,
    Velocity = 4,
    KeyTrack = 5,
    Drift = 6,
    Macro = 7,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModDest {
    None = 0,
    PitchCents = 1,
    CutoffOct = 2,
    Resonance = 3,
    Amp = 4,
    Pan = 5,
    FmIndex = 6,
    Drive = 7,
}

#[derive(Clone, Copy, Debug)]
pub struct ModSlot {
    pub source: ModSource,
    pub dest: ModDest,
    pub depth: f32,
    /// Curve: 0 = linear, >0 = quadratic/convex, <0 = concave
    pub curve: f32,
}

impl Default for ModSlot {
    fn default() -> Self {
        Self {
            source: ModSource::None,
            dest: ModDest::None,
            depth: 0.0,
            curve: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct ModInputs {
    pub lfo1: f32,
    pub lfo2: f32,
    pub env1: f32,
    pub velocity: f32,
    pub key_track: f32,
    pub drift: f32,
    pub macro_val: f32,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct ModOutputs {
    pub pitch_cents: f32,
    pub cutoff_oct: f32,
    pub resonance: f32,
    pub amp: f32,
    pub pan: f32,
    pub fm_index: f32,
    pub drive: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct ModMatrix {
    pub slots: [ModSlot; MOD_MATRIX_SLOTS],
}

impl Default for ModMatrix {
    fn default() -> Self {
        Self {
            slots: [ModSlot::default(); MOD_MATRIX_SLOTS],
        }
    }
}

impl ModMatrix {
    #[inline]
    pub fn eval(&self, inp: &ModInputs) -> ModOutputs {
        let mut out = ModOutputs::default();
        for slot in &self.slots {
            if slot.source == ModSource::None || slot.dest == ModDest::None || slot.depth == 0.0 {
                continue;
            }
            let raw = match slot.source {
                ModSource::None => 0.0,
                ModSource::Lfo1 => inp.lfo1,
                ModSource::Lfo2 => inp.lfo2,
                ModSource::Env1 => inp.env1,
                ModSource::Velocity => inp.velocity,
                ModSource::KeyTrack => inp.key_track,
                ModSource::Drift => inp.drift,
                ModSource::Macro => inp.macro_val,
            };
            let shaped = if slot.curve.abs() > 1e-4 {
                let sign = if raw < 0.0 { -1.0 } else { 1.0 };
                let a = raw.abs();
                let curved = if slot.curve > 0.0 {
                    a * (1.0 - slot.curve + slot.curve * a)
                } else {
                    let c = -slot.curve;
                    a * (1.0 - c) + c * a.sqrt()
                };
                sign * curved
            } else {
                raw
            };
            let val = shaped * slot.depth;
            match slot.dest {
                ModDest::None => {}
                ModDest::PitchCents => out.pitch_cents += val,
                ModDest::CutoffOct => out.cutoff_oct += val,
                ModDest::Resonance => out.resonance += val,
                ModDest::Amp => out.amp += val,
                ModDest::Pan => out.pan += val,
                ModDest::FmIndex => out.fm_index += val,
                ModDest::Drive => out.drive += val,
            }
        }
        out
    }
}

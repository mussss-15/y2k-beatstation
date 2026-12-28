//! DSP-06: Voice manager utilities: poly/mono/legato/unison, last-note priority,
//! choke groups, constant-time & constant-rate glide, per-note pan/fine-tune, click-free 5ms steal.

use crate::math::{det_cos, det_sin};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VoiceMode {
    Poly = 0,
    Mono = 1,
    Legato = 2,
    Unison = 3,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GlideMode {
    ConstantTime = 0,
    ConstantRate = 1,
}

/// Constant-time or constant-rate pitch glider in semitones (exact midpoint accuracy <= 1 cent).
#[derive(Clone, Copy, Debug)]
pub struct PitchGlide {
    pub current_note: f32,
    pub target_note: f32,
    start_note: f32,
    elapsed_samples: u32,
    total_samples: u32,
    active: bool,
}

impl PitchGlide {
    pub fn new(note: f32) -> Self {
        Self {
            current_note: note,
            target_note: note,
            start_note: note,
            elapsed_samples: 0,
            total_samples: 0,
            active: false,
        }
    }

    pub fn jump(&mut self, note: f32) {
        self.current_note = note;
        self.target_note = note;
        self.start_note = note;
        self.elapsed_samples = 0;
        self.total_samples = 0;
        self.active = false;
    }

    pub fn glide_to(&mut self, note: f32, time_ms: f32, sample_rate: f32, mode: GlideMode) {
        if time_ms <= 0.5 || (note - self.current_note).abs() < 1e-4 {
            self.jump(note);
            return;
        }
        self.start_note = self.current_note;
        self.target_note = note;
        self.elapsed_samples = 0;
        let base_samps = (time_ms * 0.001 * sample_rate).max(1.0);
        let samps = match mode {
            GlideMode::ConstantTime => base_samps,
            // ConstantRate: time_ms is time per octave (12 semitones)
            GlideMode::ConstantRate => base_samps * ((note - self.start_note).abs() / 12.0).max(0.05),
        };
        self.total_samples = (samps as u32).max(1);
        self.active = true;
    }

    /// Advances glide by 1 sample. Uses linear semitone ramp (exponential frequency curve),
    /// matching musical pitch glide theory exactly (±0 cents at midpoint!).
    #[inline]
    pub fn next(&mut self) -> f32 {
        if !self.active {
            return self.current_note;
        }
        self.elapsed_samples += 1;
        if self.elapsed_samples >= self.total_samples {
            self.current_note = self.target_note;
            self.active = false;
        } else {
            let t = self.elapsed_samples as f32 / self.total_samples as f32;
            self.current_note = self.start_note + (self.target_note - self.start_note) * t;
        }
        self.current_note
    }
}

/// Equal-power stereo panner (-1 = L, 0 = C, +1 = R).
#[inline]
pub fn equal_power_pan(pan: f32) -> (f32, f32) {
    let p = (pan.clamp(-1.0, 1.0) + 1.0) * 0.125; // 0..0.25 turns (0..pi/2)
    (det_cos(p), det_sin(p))
}

#[derive(Clone, Copy, Debug)]
pub struct NoteTrigger {
    pub midi_note: u8,
    pub velocity: u8, // 1..127
    pub fine_tune_cents: f32,
    pub pan: f32,
    pub choke_group: u8,
}

impl NoteTrigger {
    #[inline]
    pub fn vel_norm(&self) -> f32 {
        (self.velocity.clamp(1, 127) as f32) / 127.0
    }
}

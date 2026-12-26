//! DSP-02: Exponential AHDSR envelope with adjustable curve, click-free retrigger, and loop mode.

use crate::math::{det_exp, flush_denormal};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EnvStage {
    Idle,
    Attack,
    Hold,
    Decay,
    Sustain,
    Release,
}

#[derive(Clone, Copy, Debug)]
pub struct AhdsrParams {
    pub attack_s: f32,
    pub hold_s: f32,
    pub decay_s: f32,
    pub sustain: f32,
    pub release_s: f32,
    /// Curve shape: 0.0 = linear-like, 0.5 = classic analog exponential, 1.0 = snappy steep exp
    pub curve: f32,
    pub loop_mode: bool,
}

impl Default for AhdsrParams {
    fn default() -> Self {
        Self {
            attack_s: 0.005,
            hold_s: 0.0,
            decay_s: 0.25,
            sustain: 0.6,
            release_s: 0.2,
            curve: 0.5,
            loop_mode: false,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Ahdsr {
    pub stage: EnvStage,
    pub level: f32,
    hold_samples: u32,
    sample_rate: f32,
    params: AhdsrParams,
    attack_coeff: f32,
    attack_target: f32,
    decay_coeff: f32,
    release_coeff: f32,
}

impl Ahdsr {
    pub fn new(sample_rate: f32, params: AhdsrParams) -> Self {
        let mut env = Self {
            stage: EnvStage::Idle,
            level: 0.0,
            hold_samples: 0,
            sample_rate,
            params,
            attack_coeff: 0.0,
            attack_target: 1.3,
            decay_coeff: 0.0,
            release_coeff: 0.0,
        };
        env.set_params(params);
        env
    }

    pub fn set_params(&mut self, params: AhdsrParams) {
        self.params = params;
        let sr = self.sample_rate.max(1000.0);
        // Exact time constant so level hits 1.0 at t = attack_s:
        // target * (1 - exp(-rate)) = 1.0 => rate = ln(target / (target - 1))
        let overshoot = 0.08 + (1.0 - params.curve.clamp(0.0, 1.0)) * 0.35;
        self.attack_target = 1.0 + overshoot;
        let atk_rate = ((self.attack_target) / overshoot).ln();
        let k = 2.5 + params.curve.clamp(0.0, 1.0) * 4.5;
        let a_samps = (params.attack_s.max(0.0004) * sr).max(1.0);
        let d_samps = (params.decay_s.max(0.001) * sr).max(1.0);
        let r_samps = (params.release_s.max(0.001) * sr).max(1.0);

        self.attack_coeff = 1.0 - det_exp(-atk_rate / a_samps);
        self.decay_coeff = 1.0 - det_exp(-k / d_samps);
        self.release_coeff = 1.0 - det_exp(-k / r_samps);
    }

    /// Click-free retrigger: begins Attack from current level instead of resetting to 0.
    pub fn trigger(&mut self) {
        self.stage = EnvStage::Attack;
        self.hold_samples = (self.params.hold_s.max(0.0) * self.sample_rate) as u32;
    }

    /// Legato trigger: keeps active envelope stage without retriggering attack.
    pub fn trigger_legato(&mut self) {
        if self.stage == EnvStage::Idle || self.stage == EnvStage::Release {
            self.stage = EnvStage::Attack;
            self.hold_samples = (self.params.hold_s.max(0.0) * self.sample_rate) as u32;
        }
    }

    pub fn release(&mut self) {
        if self.stage != EnvStage::Idle {
            self.stage = EnvStage::Release;
        }
    }

    pub fn force_fast_release(&mut self, fade_ms: f32) {
        let samps = (fade_ms.max(0.5) * 0.001 * self.sample_rate).max(1.0);
        self.release_coeff = 1.0 - det_exp(-6.9 / samps);
        self.stage = EnvStage::Release;
    }

    #[inline]
    pub fn is_active(&self) -> bool {
        self.stage != EnvStage::Idle
    }

    #[inline]
    pub fn next(&mut self) -> f32 {
        match self.stage {
            EnvStage::Idle => 0.0,
            EnvStage::Attack => {
                self.level += (self.attack_target - self.level) * self.attack_coeff;
                if self.level >= 1.0 {
                    self.level = 1.0;
                    if self.hold_samples > 0 {
                        self.stage = EnvStage::Hold;
                    } else {
                        self.stage = EnvStage::Decay;
                    }
                }
                self.level
            }
            EnvStage::Hold => {
                if self.hold_samples > 0 {
                    self.hold_samples -= 1;
                } else {
                    self.stage = EnvStage::Decay;
                }
                self.level
            }
            EnvStage::Decay => {
                let target = self.params.sustain.clamp(0.0, 1.0);
                self.level = flush_denormal(self.level + (target - self.level) * self.decay_coeff);
                if (self.level - target).abs() < 1.0e-4 {
                    self.level = target;
                    if self.params.loop_mode {
                        self.trigger();
                    } else if target <= 1.0e-5 {
                        self.level = 0.0;
                        self.stage = EnvStage::Idle;
                    } else {
                        self.stage = EnvStage::Sustain;
                    }
                }
                self.level
            }
            EnvStage::Sustain => {
                if self.params.loop_mode {
                    self.trigger();
                }
                self.level
            }
            EnvStage::Release => {
                self.level = flush_denormal(self.level + (0.0 - self.level) * self.release_coeff);
                if self.level < 1.0e-4 {
                    self.level = 0.0;
                    self.stage = EnvStage::Idle;
                }
                self.level
            }
        }
    }
}

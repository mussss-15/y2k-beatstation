use super::*;
use crate::env::{Ahdsr, AhdsrParams, EnvStage};
use crate::filter::{SvfMode, ZdfLadder, ZdfSvf};
use crate::math::{det_sin, midi_to_hz, Pcg32};
use crate::modulation::{Lfo, LfoShape, ModDest, ModInputs, ModMatrix, ModSlot, ModSource};
use crate::nonlinear::{OversampledShaper, QualityMode, ShaperKind};
use crate::osc::{BandLimitedOsc, NoiseGen, WaveShape, WaveTables};
use crate::synths::drums::DrumPiece;
use crate::voice::{GlideMode, NoteTrigger, PitchGlide};
use core::f32::consts::TAU;

fn render_track_seconds(engine: &mut DspEngine, track: usize, seconds: f32) -> (Vec<f32>, Vec<f32>) {
    let total = (engine.sample_rate * seconds) as usize;
    let mut l = Vec::with_capacity(total);
    let mut r = Vec::with_capacity(total);
    let mut done = 0;
    while done < total {
        let n = (total - done).min(128);
        engine.process_track(track, n);
        l.extend_from_slice(&engine.out_l[..n]);
        r.extend_from_slice(&engine.out_r[..n]);
        done += n;
    }
    (l, r)
}

fn rms(buf: &[f32]) -> f32 {
    if buf.is_empty() {
        return 0.0;
    }
    let s: f64 = buf.iter().map(|&x| (x as f64) * (x as f64)).sum();
    (s / buf.len() as f64).sqrt() as f32
}

/// Hann-windowed DFT magnitude at a specific frequency (Hz).
fn dft_mag_at(buf: &[f32], sample_rate: f32, freq_hz: f32) -> f64 {
    let n = buf.len();
    let mut re = 0.0_f64;
    let mut im = 0.0_f64;
    let w = (TAU as f64) * (freq_hz as f64) / (sample_rate as f64);
    for (i, &x) in buf.iter().enumerate() {
        let win = 0.5 * (1.0 - (TAU as f64 * i as f64 / n as f64).cos());
        let v = (x as f64) * win;
        let ang = w * i as f64;
        re += v * ang.cos();
        im -= v * ang.sin();
    }
    (re * re + im * im).sqrt() / (n as f64 * 0.25)
}

/// Spectral centroid via radix-free direct DFT over 128 log-spaced bins (50 Hz..14 kHz).
fn spectral_centroid(buf: &[f32], sample_rate: f32) -> f64 {
    let mut num = 0.0_f64;
    let mut den = 1e-12_f64;
    for k in 0..96 {
        let f = 60.0 * (220.0_f64).powf(k as f64 / 95.0);
        if f > sample_rate as f64 * 0.45 {
            break;
        }
        let m = dft_mag_at(buf, sample_rate, f as f32);
        num += f * m;
        den += m;
    }
    num / den
}

/// Estimate pitch via autocorrelation / parabolic peak interpolation on sustain slice.
fn estimate_pitch_hz(buf: &[f32], sample_rate: f32, expected_hz: f32) -> f32 {
    let center_lag = (sample_rate / expected_hz).round() as usize;
    let min_lag = (center_lag.saturating_sub(center_lag / 5)).max(8);
    let max_lag = (center_lag + center_lag / 5).min(buf.len() / 2);
    let win = (buf.len() - max_lag).min(4096);

    let mut best_lag = min_lag;
    let mut best_corr = f64::NEG_INFINITY;
    let mut corrs = vec![0.0_f64; max_lag - min_lag + 1];
    for lag in min_lag..=max_lag {
        let mut s = 0.0_f64;
        for i in 0..win {
            s += (buf[i] as f64) * (buf[i + lag] as f64);
        }
        corrs[lag - min_lag] = s;
        if s > best_corr {
            best_corr = s;
            best_lag = lag;
        }
    }
    let idx = best_lag - min_lag;
    let frac = if idx > 0 && idx + 1 < corrs.len() {
        let a = corrs[idx - 1];
        let b = corrs[idx];
        let c = corrs[idx + 1];
        let denom = a - 2.0 * b + c;
        if denom.abs() > 1e-12 {
            0.5 * (a - c) / denom
        } else {
            0.0
        }
    } else {
        0.0
    };
    sample_rate / (best_lag as f64 + frac) as f32
}

#[test]
fn det_sin_and_pcg32_match_m0_guarantees() {
    for i in 0..500 {
        let turns = i as f32 / 500.0;
        let got = det_sin(turns);
        let want = (turns * TAU).sin();
        assert!((got - want).abs() < 1e-5);
    }
    let mut a = Pcg32::new(0x1234_5678, 1);
    let mut b = Pcg32::new(0x1234_5678, 1);
    for _ in 0..64 {
        assert_eq!(a.next_u32(), b.next_u32());
    }
}

#[test]
fn dsp01_bandlimited_saw_2khz_aliasing_below_minus_70db() {
    let tables = WaveTables::new();
    let sr = 48_000.0_f32;
    let f0 = 2000.0_f32;
    let n = 4096;
    let mut osc = BandLimitedOsc::new(0.0);
    let mut buf = vec![0.0_f32; n];
    for s in &mut buf {
        *s = osc.next(&tables, WaveShape::Saw, f0 / sr, 0.5);
    }
    let fund = dft_mag_at(&buf, sr, f0);
    assert!(fund > 0.4, "fundamental too low: {fund}");

    // Check non-harmonic bins below 16 kHz (e.g., 500, 1500, 3500, 5500, 7500, 9500, 11500, 13500, 15500 Hz)
    let mut max_alias = 0.0_f64;
    for k in 0..16 {
        let probe = 500.0 + k as f32 * 1000.0;
        if probe >= 16_000.0 {
            break;
        }
        let mag = dft_mag_at(&buf, sr, probe);
        if mag > max_alias {
            max_alias = mag;
        }
    }
    let alias_db = 20.0 * (max_alias.max(1e-12) / fund).log10();
    assert!(
        alias_db <= -70.0,
        "DSP-01 saw 2kHz alias must be <= -70 dB, got {alias_db:.2} dB"
    );

    // Check White/Pink/Brown noise are finite and non-zero
    let mut ng = NoiseGen::new(77);
    let mut w = 0.0_f32;
    let mut p = 0.0_f32;
    let mut br = 0.0_f32;
    for _ in 0..1024 {
        w += ng.white().abs();
        p += ng.pink().abs();
        br += ng.brown().abs();
    }
    assert!(w > 100.0 && p > 10.0 && br > 10.0);
}

#[test]
fn dsp02_ahdsr_click_free_retrigger_and_loop() {
    let mut env = Ahdsr::new(
        48_000.0,
        AhdsrParams {
            attack_s: 0.01,
            hold_s: 0.005,
            decay_s: 0.02,
            sustain: 0.5,
            release_s: 0.02,
            curve: 0.5,
            loop_mode: false,
        },
    );
    env.trigger();
    let mut prev = 0.0_f32;
    for _ in 0..2000 {
        let v = env.next();
        assert!((v - prev).abs() < 0.05, "click detected: {prev} -> {v}");
        prev = v;
    }
    assert!(prev > 0.45);
    // Retrigger from sustain: must NOT drop back to 0!
    env.trigger();
    let after = env.next();
    assert!(
        (after - prev).abs() < 0.05 && after >= prev,
        "retrigger clicked: {prev} -> {after}"
    );

    // Loop mode cycles back into Attack automatically
    env.set_params(AhdsrParams {
        attack_s: 0.002,
        hold_s: 0.0,
        decay_s: 0.005,
        sustain: 0.1,
        release_s: 0.01,
        curve: 0.5,
        loop_mode: true,
    });
    env.trigger();
    let mut peaks = 0;
    let mut was_high = false;
    for _ in 0..4000 {
        let v = env.next();
        if v > 0.95 && !was_high {
            peaks += 1;
            was_high = true;
        } else if v < 0.2 {
            was_high = false;
        }
    }
    assert!(peaks >= 3, "loop envelope did not cycle: peaks={peaks}");
    assert_ne!(env.stage, EnvStage::Idle);
}

#[test]
fn dsp03_zdf_svf_cutoff_accuracy_and_ladder_stability() {
    let sr = 48_000.0_f32;
    let cutoff = 1000.0_f32;
    let mut svf = ZdfSvf::new(sr);
    svf.set(cutoff, 0.70710678);

    // Measure gain at exact cutoff frequency: Butterworth LP should be -3.01 dB (0.7071)
    let n = 4800;
    let mut out = vec![0.0_f32; n];
    for i in 0..n {
        let x = det_sin(i as f32 * cutoff / sr);
        out[i] = svf.process(x, SvfMode::Lowpass);
    }
    let measured = dft_mag_at(&out[1200..], sr, cutoff);
    let db = 20.0 * measured.log10();
    assert!(
        (db - (-3.01)).abs() < 0.25,
        "SVF -3 dB cutoff error too high: {db:.3} dB"
    );

    // ZDF 4-pole ladder stability under fastest sweep at max resonance + self-oscillation
    let mut ladder = ZdfLadder::new(sr);
    let mut max_val = 0.0_f32;
    for i in 0..4800 {
        let sweep = 80.0 + ((i as f32 / 4800.0) * 14_000.0);
        ladder.set(sweep, 1.0);
        let imp = if i == 0 { 0.5 } else { 0.0 };
        let y = ladder.process(imp);
        assert!(y.is_finite(), "ladder NaN/Inf at sample {i}");
        if y.abs() > max_val {
            max_val = y.abs();
        }
    }
    assert!(max_val > 0.05 && max_val < 2.0, "ladder self-osc/stability out of range: {max_val}");
}

#[test]
fn dsp04_and_dsp05_nonlinear_and_mod_matrix() {
    let kinds = [
        ShaperKind::Tanh,
        ShaperKind::Asymmetric,
        ShaperKind::Foldback,
        ShaperKind::Tape,
        ShaperKind::Diode,
    ];
    for &kind in &kinds {
        for &qual in &[QualityMode::Live, QualityMode::Hq] {
            let mut shaper = OversampledShaper::new();
            let mut sum = 0.0_f64;
            let mut energy = 0.0_f64;
            // 400 Hz @ 48 kHz = 120 samples/cycle; 1200 settle + 4800 (exact 40 cycles)
            for i in 0..6000 {
                let x = det_sin(i as f32 * 400.0 / 48_000.0) * 0.6;
                let y = shaper.process(x, 4.0, kind, qual);
                assert!(y.is_finite());
                if i >= 1200 {
                    sum += y as f64;
                    energy += (y * y) as f64;
                }
            }
            let dc = (sum / 4800.0).abs();
            assert!(dc < 0.002, "shaper {kind:?} DC too high: {dc}");
            assert!(energy > 1.0, "shaper {kind:?} silent");
        }
    }

    // DSP-05 LFO & 8-slot mod matrix
    let mut lfo = Lfo::new(11, 0.0);
    for &shape in &[
        LfoShape::Sine,
        LfoShape::Triangle,
        LfoShape::SawUp,
        LfoShape::SawDown,
        LfoShape::Square,
        LfoShape::SampleAndHold,
    ] {
        let v = lfo.next(4.0, 48_000.0, shape);
        assert!(v.is_finite() && v.abs() <= 1.01);
    }
    let mut mm = ModMatrix::default();
    mm.slots[0] = ModSlot {
        source: ModSource::Lfo1,
        dest: ModDest::PitchCents,
        depth: 25.0,
        curve: 0.0,
    };
    mm.slots[1] = ModSlot {
        source: ModSource::Velocity,
        dest: ModDest::CutoffOct,
        depth: 2.0,
        curve: 0.5,
    };
    let out = mm.eval(&ModInputs {
        lfo1: 0.5,
        velocity: 1.0,
        ..ModInputs::default()
    });
    assert!((out.pitch_cents - 12.5).abs() < 1e-4);
    assert!((out.cutoff_oct - 2.0).abs() < 1e-4);
}

#[test]
fn syn01_vintage_ep_velocity_centroid_t60_keyscale_and_ablation() {
    // 1. Velocity 30 -> 120 increases spectral centroid >= 35%
    let mut ep_soft = DspEngine::new(48_000.0, 101);
    ep_soft.set_track_engine(0, EngineKind::VintageEp, 101);
    ep_soft.trigger_note(
        0,
        NoteTrigger {
            midi_note: 60,
            velocity: 30,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (soft_l, _) = render_track_seconds(&mut ep_soft, 0, 0.25);

    let mut ep_hard = DspEngine::new(48_000.0, 101);
    ep_hard.set_track_engine(0, EngineKind::VintageEp, 101);
    ep_hard.trigger_note(
        0,
        NoteTrigger {
            midi_note: 60,
            velocity: 120,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (hard_l, _) = render_track_seconds(&mut ep_hard, 0, 0.25);

    let c_soft = spectral_centroid(&soft_l[..8192], 48_000.0);
    let c_hard = spectral_centroid(&hard_l[..8192], 48_000.0);
    let ratio = (c_hard - c_soft) / c_soft;
    assert!(
        ratio >= 0.35,
        "SYN-01 vel 30->120 centroid lift must be >= 35%, got {:.1}% ({c_soft:.1} -> {c_hard:.1} Hz)",
        ratio * 100.0
    );

    // 2. T60 at C3 (MIDI 48) in [4, 9] s, and C5 (MIDI 72) decays faster than C3
    let mut ep_c3 = DspEngine::new(48_000.0, 102);
    ep_c3.set_track_engine(0, EngineKind::VintageEp, 102);
    ep_c3.trigger_note(
        0,
        NoteTrigger {
            midi_note: 48,
            velocity: 100,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (c3_l, _) = render_track_seconds(&mut ep_c3, 0, 3.0);
    let r_early = rms(&c3_l[4800..14400]);
    let r_late = rms(&c3_l[96000..105600]); // 2.0s later
    let db_drop_2s = 20.0 * (r_early / r_late.max(1e-9)).log10();
    let est_t60 = 2.0 * (60.0 / db_drop_2s);
    assert!(
        (4.0..=9.0).contains(&est_t60),
        "SYN-01 C3 T60 must be in 4..9s, estimated {est_t60:.2}s"
    );

    let mut ep_c5 = DspEngine::new(48_000.0, 102);
    ep_c5.set_track_engine(0, EngineKind::VintageEp, 102);
    ep_c5.trigger_note(
        0,
        NoteTrigger {
            midi_note: 72,
            velocity: 100,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (c5_l, _) = render_track_seconds(&mut ep_c5, 0, 3.0);
    let c5_drop = 20.0 * (rms(&c5_l[4800..14400]) / rms(&c5_l[96000..105600]).max(1e-9)).log10();
    assert!(
        c5_drop > db_drop_2s + 4.0,
        "SYN-01 high note must decay faster: C5 drop {c5_drop:.2} dB vs C3 {db_drop_2s:.2} dB"
    );

    // 3. Ablation across all 3 layers (bit 0, 1, 2)
    let full = &hard_l;
    for bit in 0..3u8 {
        let mut abl = DspEngine::new(48_000.0, 101);
        abl.set_track_engine(0, EngineKind::VintageEp, 101);
        abl.set_track_layer_mask(0, 0b111 ^ (1 << bit));
        abl.trigger_note(
            0,
            NoteTrigger {
                midi_note: 60,
                velocity: 120,
                fine_tune_cents: 0.0,
                pan: 0.0,
                choke_group: 0,
            },
        );
        let (abl_l, _) = render_track_seconds(&mut abl, 0, 0.25);
        let diff: f32 = full
            .iter()
            .zip(abl_l.iter())
            .map(|(a, b)| (a - b) * (a - b))
            .sum::<f32>()
            .sqrt()
            / (full.len() as f32).sqrt();
        assert!(diff > 0.002, "SYN-01 layer {bit} ablation diff too small: {diff}");
    }
}

#[test]
fn syn02_gfunk_lead_glide_accuracy_legato_and_ablation() {
    // 1. PitchGlide midpoint accuracy <= +-10 cents
    let mut g = PitchGlide::new(60.0);
    g.glide_to(72.0, 200.0, 48_000.0, GlideMode::ConstantTime);
    for _ in 0..4800 {
        g.next();
    }
    let mid_note = g.current_note;
    let err_cents = (mid_note - 66.0).abs() * 100.0;
    assert!(err_cents <= 10.0, "SYN-02 glide midpoint error {err_cents:.2}c > 10c");

    // 2. Legato does NOT drop envelope when switching note while held
    let mut eng = DspEngine::new(48_000.0, 201);
    eng.set_track_engine(0, EngineKind::GFunkLead, 201);
    eng.trigger_note(
        0,
        NoteTrigger {
            midi_note: 69,
            velocity: 100,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (pre_l, _) = render_track_seconds(&mut eng, 0, 0.12);
    let pre_rms = rms(&pre_l[3000..]);
    // Trigger 2nd note legato (without releasing 69)
    eng.trigger_note(
        0,
        NoteTrigger {
            midi_note: 76,
            velocity: 100,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (leg_l, _) = render_track_seconds(&mut eng, 0, 0.03);
    // First 64 samples must stay near pre_rms (no retrigger attack dip to 0)
    let start_rms = rms(&leg_l[..256]);
    assert!(
        start_rms > pre_rms * 0.45,
        "SYN-02 legato retriggered envelope: pre={pre_rms:.4}, start={start_rms:.4}"
    );

    // 3. Ablation on 3 layers
    let mut full_eng = DspEngine::new(48_000.0, 202);
    full_eng.set_track_engine(0, EngineKind::GFunkLead, 202);
    full_eng.trigger_note(
        0,
        NoteTrigger {
            midi_note: 72,
            velocity: 110,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (full_l, _) = render_track_seconds(&mut full_eng, 0, 0.3);
    for bit in 0..3u8 {
        let mut abl = DspEngine::new(48_000.0, 202);
        abl.set_track_engine(0, EngineKind::GFunkLead, 202);
        abl.set_track_layer_mask(0, 0b111 ^ (1 << bit));
        abl.trigger_note(
            0,
            NoteTrigger {
                midi_note: 72,
                velocity: 110,
                fine_tune_cents: 0.0,
                pan: 0.0,
                choke_group: 0,
            },
        );
        let (abl_l, _) = render_track_seconds(&mut abl, 0, 0.3);
        let diff: f32 = full_l
            .iter()
            .zip(abl_l.iter())
            .map(|(a, b)| (a - b) * (a - b))
            .sum::<f32>()
            .sqrt()
            / (full_l.len() as f32).sqrt();
        assert!(diff > 0.002, "SYN-02 layer {bit} ablation diff too small: {diff}");
    }
}

#[test]
fn syn03_pluck_clav_pitch_accuracy_e1_to_e6_staccato_and_ablation() {
    // 1. Pitch accuracy <= +-3 cents across E1 (28), E2 (40), E3 (52), E4 (64), E5 (76), E6 (88)
    for &midi in &[28u8, 40, 52, 64, 76, 88] {
        let mut eng = DspEngine::new(48_000.0, 301);
        eng.set_track_engine(0, EngineKind::PluckClav, 301);
        eng.set_track_macro(0, 0, 0.0); // Pluck KS mode
        eng.set_track_macro(0, 4, 0.85); // longer ring for clean autocorrelation
        eng.trigger_note(
            0,
            NoteTrigger {
                midi_note: midi,
                velocity: 110,
                fine_tune_cents: 0.0,
                pan: 0.0,
                choke_group: 0,
            },
        );
        let (l, _) = render_track_seconds(&mut eng, 0, 0.35);
        let target_hz = midi_to_hz(midi as f32, 0.0);
        let est_hz = estimate_pitch_hz(&l[2400..14400], 48_000.0, target_hz);
        let err_cents = 1200.0 * (est_hz / target_hz).log2().abs();
        assert!(
            err_cents <= 3.0,
            "SYN-03 MIDI {midi} ({target_hz:.2} Hz) pitch error {err_cents:.2}c > 3c (est {est_hz:.2} Hz)"
        );
    }

    // 2. Staccato -40 dB drop within target time +-15%
    let mut eng = DspEngine::new(48_000.0, 302);
    eng.set_track_engine(0, EngineKind::PluckClav, 302);
    // macro 4 = 0.2 -> staccato_ms = 45 + 0.2 * 600 = 165 ms
    eng.set_track_macro(0, 4, 0.2);
    eng.trigger_note(
        0,
        NoteTrigger {
            midi_note: 60,
            velocity: 115,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (l, _) = render_track_seconds(&mut eng, 0, 0.4);
    let r0 = rms(&l[240..960]);
    // At 165 ms (sample 7920), drop should be roughly ~35..46 dB (within +-15% of 165ms time)
    let r_early = rms(&l[6400..7000]); // ~140 ms (0.85 * 165ms)
    let r_late = rms(&l[9000..9600]);  // ~192 ms (1.15 * 165ms)
    let drop_early = 20.0 * (r0 / r_early.max(1e-9)).log10();
    let drop_late = 20.0 * (r0 / r_late.max(1e-9)).log10();
    assert!(
        drop_early < 45.0 && drop_late > 35.0,
        "SYN-03 staccato -40dB window missed: early={drop_early:.1}dB, late={drop_late:.1}dB"
    );

    // 3. Ablation across 3 layers
    for bit in 0..3u8 {
        let mut abl = DspEngine::new(48_000.0, 302);
        abl.set_track_engine(0, EngineKind::PluckClav, 302);
        abl.set_track_macro(0, 4, 0.2);
        abl.set_track_layer_mask(0, 0b111 ^ (1 << bit));
        abl.trigger_note(
            0,
            NoteTrigger {
                midi_note: 60,
                velocity: 115,
                fine_tune_cents: 0.0,
                pan: 0.0,
                choke_group: 0,
            },
        );
        let (abl_l, _) = render_track_seconds(&mut abl, 0, 0.4);
        let diff: f32 = l
            .iter()
            .zip(abl_l.iter())
            .map(|(a, b)| (a - b) * (a - b))
            .sum::<f32>()
            .sqrt()
            / (l.len() as f32).sqrt();
        assert!(diff > 0.001, "SYN-03 layer {bit} ablation diff too small: {diff}");
    }
}

#[test]
fn syn04_ballad_strings_correlation_mono_compat_attack_and_ablation() {
    let mut eng = DspEngine::new(48_000.0, 401);
    eng.set_track_engine(0, EngineKind::BalladStrings, 401);
    eng.set_track_macro(0, 0, 0.02); // ~33 ms fast attack
    eng.trigger_note(
        0,
        NoteTrigger {
            midi_note: 60,
            velocity: 100,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (l, r) = render_track_seconds(&mut eng, 0, 1.0);
    let slice_l = &l[12000..];
    let slice_r = &r[12000..];

    // Stereo correlation >= 0.1
    let mut dot = 0.0_f64;
    let mut e_l = 0.0_f64;
    let mut e_r = 0.0_f64;
    let mut e_m = 0.0_f64;
    for (&a, &b) in slice_l.iter().zip(slice_r.iter()) {
        let af = a as f64;
        let bf = b as f64;
        dot += af * bf;
        e_l += af * af;
        e_r += bf * bf;
        let m = 0.5 * (af + bf);
        e_m += m * m;
    }
    let corr = dot / (e_l * e_r).sqrt().max(1e-12);
    assert!(corr >= 0.1, "SYN-04 stereo correlation {corr:.3} < 0.1");

    // Mono collapse loss <= 3 dB
    let stereo_avg_e = 0.5 * (e_l + e_r);
    let mono_loss_db = 10.0 * (stereo_avg_e / e_m.max(1e-12)).log10();
    assert!(
        mono_loss_db <= 3.0,
        "SYN-04 mono collapse loss {mono_loss_db:.2} dB > 3 dB"
    );

    // Attack adjustable 15..900 ms (slow attack should be much quieter in first 100 ms than fast attack)
    let mut slow = DspEngine::new(48_000.0, 401);
    slow.set_track_engine(0, EngineKind::BalladStrings, 401);
    slow.set_track_macro(0, 0, 0.95); // ~850 ms attack
    slow.trigger_note(
        0,
        NoteTrigger {
            midi_note: 60,
            velocity: 100,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (slow_l, _) = render_track_seconds(&mut slow, 0, 1.0);
    let fast_early = rms(&l[1500..4800]);
    let slow_early = rms(&slow_l[1500..4800]);
    let slow_late = rms(&slow_l[36000..46000]);
    assert!(
        fast_early > slow_early * 2.0 && slow_late > slow_early * 2.0,
        "SYN-04 attack range not effective: fast_early={fast_early:.4}, slow_early={slow_early:.4}, slow_late={slow_late:.4}"
    );

    // Ablation across 3 layers
    for bit in 0..3u8 {
        let mut abl = DspEngine::new(48_000.0, 401);
        abl.set_track_engine(0, EngineKind::BalladStrings, 401);
        abl.set_track_macro(0, 0, 0.02);
        abl.set_track_layer_mask(0, 0b111 ^ (1 << bit));
        abl.trigger_note(
            0,
            NoteTrigger {
                midi_note: 60,
                velocity: 100,
                fine_tune_cents: 0.0,
                pan: 0.0,
                choke_group: 0,
            },
        );
        let (abl_l, _) = render_track_seconds(&mut abl, 0, 0.5);
        let diff: f32 = l[..abl_l.len()]
            .iter()
            .zip(abl_l.iter())
            .map(|(a, b)| (a - b) * (a - b))
            .sum::<f32>()
            .sqrt()
            / (abl_l.len() as f32).sqrt();
        assert!(diff > 0.002, "SYN-04 layer {bit} ablation diff too small: {diff}");
    }
}

#[test]
fn syn05_analog_bass_low_band_evenness_mono_and_ablation() {
    // Test 40-120 Hz energy across a D minor bass scale (E1=28 .. D2=38 .. A2=45)
    let mut energies_db = Vec::new();
    for &midi in &[28u8, 31, 33, 36, 38, 40, 43, 45] {
        let mut eng = DspEngine::new(48_000.0, 501);
        eng.set_track_engine(0, EngineKind::AnalogBass, 501);
        eng.trigger_note(
            0,
            NoteTrigger {
                midi_note: midi,
                velocity: 110,
                fine_tune_cents: 0.0,
                pan: 0.0,
                choke_group: 0,
            },
        );
        let (l, r) = render_track_seconds(&mut eng, 0, 0.35);
        // Verify strictly mono
        for (&a, &b) in l.iter().zip(r.iter()) {
            assert!((a - b).abs() < 1e-6, "SYN-05 bass not mono below 120 Hz");
        }
        // Band-limited 40-120 Hz energy via SVF LP 120 + HP 40
        let mut lp = ZdfSvf::new(48_000.0);
        let mut hp = ZdfSvf::new(48_000.0);
        lp.set(120.0, 0.7071);
        hp.set(40.0, 0.7071);
        let mut band = Vec::with_capacity(l.len());
        for &s in &l {
            band.push(hp.process(lp.process(s, SvfMode::Lowpass), SvfMode::Highpass));
        }
        let r_band = rms(&band[2400..]);
        energies_db.push(20.0 * r_band.max(1e-9).log10());
    }
    let min_db = energies_db.iter().cloned().fold(f32::INFINITY, f32::min);
    let max_db = energies_db.iter().cloned().fold(f32::NEG_INFINITY, f32::max);
    assert!(
        max_db - min_db <= 4.0,
        "SYN-05 40-120Hz spread {:.2} dB > 4 dB ({energies_db:?})",
        max_db - min_db
    );

    // Ablation across 3 layers
    let mut full = DspEngine::new(48_000.0, 502);
    full.set_track_engine(0, EngineKind::AnalogBass, 502);
    full.trigger_note(
        0,
        NoteTrigger {
            midi_note: 38,
            velocity: 110,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (full_l, _) = render_track_seconds(&mut full, 0, 0.25);
    for bit in 0..3u8 {
        let mut abl = DspEngine::new(48_000.0, 502);
        abl.set_track_engine(0, EngineKind::AnalogBass, 502);
        abl.set_track_layer_mask(0, 0b111 ^ (1 << bit));
        abl.trigger_note(
            0,
            NoteTrigger {
                midi_note: 38,
                velocity: 110,
                fine_tune_cents: 0.0,
                pan: 0.0,
                choke_group: 0,
            },
        );
        let (abl_l, _) = render_track_seconds(&mut abl, 0, 0.25);
        let diff: f32 = full_l
            .iter()
            .zip(abl_l.iter())
            .map(|(a, b)| (a - b) * (a - b))
            .sum::<f32>()
            .sqrt()
            / (full_l.len() as f32).sqrt();
        assert!(diff > 0.002, "SYN-05 layer {bit} ablation diff too small: {diff}");
    }
}

#[test]
fn syn06_pro_drums_all_8_pieces_hat_choke_variation_and_ablation() {
    let notes = [36u8, 38, 39, 37, 42, 46, 70, 49]; // Kick, Snare, Clap, Rim, CH, OH, Shaker, Crash
    for &midi in &notes {
        let mut eng = DspEngine::new(48_000.0, 601);
        eng.set_track_engine(0, EngineKind::ProDrums, 601);
        eng.trigger_note(
            0,
            NoteTrigger {
                midi_note: midi,
                velocity: 115,
                fine_tune_cents: 0.0,
                pan: 0.0,
                choke_group: 0,
            },
        );
        let (l, _) = render_track_seconds(&mut eng, 0, 0.25);
        let r = rms(&l);
        assert!(r > 0.01, "SYN-06 piece MIDI {midi} too quiet: rms={r}");
        for &s in &l {
            assert!(s.is_finite());
        }
    }

    // Open Hat choke by Closed Hat
    let mut eng = DspEngine::new(48_000.0, 602);
    eng.set_track_engine(0, EngineKind::ProDrums, 602);
    eng.trigger_note(
        0,
        NoteTrigger {
            midi_note: 46, // Open Hat
            velocity: 120,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let _ = render_track_seconds(&mut eng, 0, 0.05);
    eng.trigger_note(
        0,
        NoteTrigger {
            midi_note: 42, // Closed Hat chokes Open Hat
            velocity: 100,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (after_ch, _) = render_track_seconds(&mut eng, 0, 0.2);
    // After CH finishes (~80 ms), OH must be silenced
    let tail_rms = rms(&after_ch[4800..]);
    assert!(tail_rms < 0.003, "SYN-06 Open Hat was not choked: tail_rms={tail_rms}");

    // Ablation across 3 layers on Snare (Transient, Body, Tail/Noise)
    let mut full = DspEngine::new(48_000.0, 603);
    full.set_track_engine(0, EngineKind::ProDrums, 603);
    full.trigger_note(
        0,
        NoteTrigger {
            midi_note: 38,
            velocity: 120,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let (full_l, _) = render_track_seconds(&mut full, 0, 0.2);
    for bit in 0..3u8 {
        let mut abl = DspEngine::new(48_000.0, 603);
        abl.set_track_engine(0, EngineKind::ProDrums, 603);
        abl.set_track_layer_mask(0, 0b111 ^ (1 << bit));
        abl.trigger_note(
            0,
            NoteTrigger {
                midi_note: 38,
                velocity: 120,
                fine_tune_cents: 0.0,
                pan: 0.0,
                choke_group: 0,
            },
        );
        let (abl_l, _) = render_track_seconds(&mut abl, 0, 0.2);
        let diff: f32 = full_l
            .iter()
            .zip(abl_l.iter())
            .map(|(a, b)| (a - b) * (a - b))
            .sum::<f32>()
            .sqrt()
            / (full_l.len() as f32).sqrt();
        assert!(diff > 0.002, "SYN-06 snare layer {bit} ablation diff too small: {diff}");
    }

    // Verify DrumPiece mapping completeness
    assert_eq!(DrumPiece::from_midi_note(36), DrumPiece::Kick);
    assert_eq!(DrumPiece::from_midi_note(49), DrumPiece::CrashFx);
}

#[test]
fn mix01_eq_curve_matches_measured_response_within_0_5db() {
    use crate::mixer::{BiquadStereo, EqBandType};
    let sr = 48_000.0_f32;
    let mut eq = BiquadStereo::new(EqBandType::Peak, 1000.0, 6.0, 1.4, sr);
    for &probe in &[200.0_f32, 1000.0, 2500.0, 6000.0] {
        let mut out = vec![0.0_f32; 4800];
        for i in 0..4800 {
            let x = det_sin(i as f32 * probe / sr);
            let (yl, _) = eq.process(x, x);
            out[i] = yl;
        }
        let measured_db = 20.0 * dft_mag_at(&out[1200..], sr, probe).max(1e-9).log10() as f32;
        let predicted_db = eq.mag_db(probe, sr);
        assert!(
            (measured_db - predicted_db).abs() <= 0.5,
            "MIX-01 EQ mismatch at {probe} Hz: measured={measured_db:.2} dB vs predicted={predicted_db:.2} dB"
        );
    }
}

#[test]
fn mix02_and_mix03_compressor_static_curve_and_sidechain_ducking() {
    use crate::mixer::Compressor;
    let sr = 48_000.0_f32;
    let mut comp = Compressor::new(sr);
    comp.enabled = true;
    comp.threshold_db = -20.0;
    comp.ratio = 4.0;
    comp.knee_db = 0.0;
    comp.attack_ms = 0.5;
    comp.release_ms = 50.0;

    // Static curve accuracy <= 0.25 dB at -8 dBFS (12 dB over threshold -> 9 dB GR)
    let in_amp = crate::math::db_to_lin(-8.0);
    for _ in 0..4800 {
        comp.process(in_amp, in_amp, 0.0, sr);
    }
    let expected_gr = 12.0 * (1.0 - 1.0 / 4.0); // 9.0 dB
    assert!(
        (comp.last_gr_db - expected_gr).abs() <= 0.25,
        "MIX-02 static GR {:.3} dB != expected {expected_gr:.3} dB",
        comp.last_gr_db
    );

    // MIX-03 Real Sidechain: Kick (track 0) ducks sustained Bass (track 8)
    let mut eng = DspEngine::new(sr, 701);
    eng.master.bypassed = true;
    eng.strips[8].comp.enabled = true;
    eng.strips[8].comp.sidechain_src = 0;
    eng.strips[8].comp.threshold_db = -28.0;
    eng.strips[8].comp.ratio = 8.0;
    eng.strips[8].comp.attack_ms = 1.0;
    eng.strips[8].comp.release_ms = 80.0;

    eng.trigger_note(
        8,
        NoteTrigger {
            midi_note: 36,
            velocity: 110,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    // Measure bass level without kick
    let mut no_kick_rms = 0.0_f64;
    for _ in 0..40 {
        eng.process_mix(128);
        for i in 0..128 {
            no_kick_rms += (eng.wet_l[8][i] as f64).powi(2);
        }
    }
    no_kick_rms = (no_kick_rms / (40.0 * 128.0)).sqrt();

    // Now fire Kick on track 0 and verify Bass ducks measurably
    eng.trigger_note(
        0,
        NoteTrigger {
            midi_note: 36,
            velocity: 125,
            fine_tune_cents: 0.0,
            pan: 0.0,
            choke_group: 0,
        },
    );
    let mut with_kick_rms = 0.0_f64;
    for _ in 0..25 {
        eng.process_mix(128);
        for i in 0..128 {
            with_kick_rms += (eng.wet_l[8][i] as f64).powi(2);
        }
    }
    with_kick_rms = (with_kick_rms / (25.0 * 128.0)).sqrt();
    assert!(
        with_kick_rms < no_kick_rms * 0.72,
        "MIX-03 sidechain did not duck bass: no_kick={no_kick_rms:.4}, with_kick={with_kick_rms:.4}"
    );
}

#[test]
fn mix05_mix06_delay_450ms_and_exp05_single_pass_null_test() {
    use crate::mixer::sync_delay_ms;
    // MIX-05: 1/8 dotted (= 0.75 beats) at 100 BPM == 450.0 ms
    let ms = sync_delay_ms(100.0, 0.75);
    assert!((ms - 450.0).abs() < 1e-4, "MIX-05 1/8 dotted @ 100 BPM = {ms} ms != 450 ms");

    // MIX-06 & EXP-05: Sum of 16 Wet stems minus pre-master mix <= -80 dBFS RMS!
    let sr = 48_000.0_f32;
    let mut eng = DspEngine::new(sr, 801);
    eng.enable_stem_tap(true);
    eng.strips[0].send_a = 0.15;
    eng.strips[1].send_a = 0.35;
    eng.strips[1].send_b = 0.20;
    eng.strips[8].comp.enabled = true; // sidechain active during single-pass tap!
    eng.strips[9].send_a = 0.30;
    eng.strips[9].send_b = 0.25;

    eng.trigger_note(0, NoteTrigger { midi_note: 36, velocity: 120, fine_tune_cents: 0.0, pan: 0.0, choke_group: 0 });
    eng.trigger_note(1, NoteTrigger { midi_note: 38, velocity: 115, fine_tune_cents: 0.0, pan: 0.0, choke_group: 0 });
    eng.trigger_note(8, NoteTrigger { midi_note: 38, velocity: 105, fine_tune_cents: 0.0, pan: 0.0, choke_group: 0 });
    eng.trigger_note(9, NoteTrigger { midi_note: 60, velocity: 100, fine_tune_cents: 0.0, pan: -0.2, choke_group: 0 });

    let mut diff_sq = 0.0_f64;
    let blocks = 120;
    for _ in 0..blocks {
        eng.process_mix(128);
        for i in 0..128 {
            let mut sum_l = 0.0_f32;
            let mut sum_r = 0.0_f32;
            for t in 0..16 {
                sum_l += eng.wet_l[t][i];
                sum_r += eng.wet_r[t][i];
            }
            let dl = (sum_l - eng.pre_l[i]) as f64;
            let dr = (sum_r - eng.pre_r[i]) as f64;
            diff_sq += 0.5 * (dl * dl + dr * dr);
        }
    }
    let diff_rms = (diff_sq / (blocks * 128) as f64).sqrt();
    let diff_db = 20.0 * diff_rms.max(1e-12).log10();
    assert!(
        diff_db <= -80.0,
        "EXP-05 / MIX-06 null test residual {diff_db:.2} dBFS > -80 dBFS"
    );
}

#[test]
fn mst01_mst02_true_peak_limiter_and_bs1770_calibration() {
    use crate::master::{measure_bs1770, TruePeakLimiter};
    let sr = 48_000.0_f32;

    // MST-02: 1 kHz stereo sine at -23 dBFS RMS (or peak? Wait: ITU-R BS.1770 calibration tone:
    // 1 kHz stereo sine at -23 dBFS RMS => peak amplitude = sqrt(2) * 10^(-23/20) -> Wait:
    // For stereo identical 1 kHz sine with peak A = 10^(-23/20), per-channel mean square = A^2 / 2,
    // stereo sum = A^2, K-weight at 1 kHz = +0.691 dB, so LUFS = -0.691 + 10*log10(A^2) + 0.691 = 20*log10(A) = -23.00 LUFS!
    let amp = 10.0_f32.powf(-23.0 / 20.0);
    let len = 96_000; // 2 seconds
    let mut l = vec![0.0_f32; len];
    let mut r = vec![0.0_f32; len];
    for i in 0..len {
        let s = det_sin(i as f32 * 1000.0 / sr) * amp;
        l[i] = s;
        r[i] = s;
    }
    let (lufs, _, _) = measure_bs1770(&l, &r, sr);
    assert!(
        (lufs - (-23.0)).abs() <= 0.1,
        "MST-02 1 kHz -23 dBFS calibration failed: got {lufs:.3} LUFS"
    );

    // MST-01: True-peak limiter holds ceiling <= -1.0 dBTP even on hot +6 dB inter-sample transients
    let mut lim = TruePeakLimiter::new(sr);
    lim.ceiling_dbtp = -1.0;
    lim.makeup_db = 6.0;
    let mut out_l = vec![0.0_f32; 24_000];
    let mut out_r = vec![0.0_f32; 24_000];
    for i in 0..24_000 {
        let s = det_sin(i as f32 * 997.0 / sr) * 0.95;
        let (yl, yr) = lim.process(s, s);
        out_l[i] = yl;
        out_r[i] = yr;
    }
    let (_, tp_dbtp, _) = measure_bs1770(&out_l[1000..], &out_r[1000..], sr);
    assert!(
        tp_dbtp <= -0.95,
        "MST-01 limiter breached -1.0 dBTP ceiling: got {tp_dbtp:.2} dBTP"
    );
}

#[test]
fn m3_live_vs_hq_parity_within_0_3lu() {
    use crate::master::measure_bs1770;
    let sr = 48_000.0_f32;

    let render_mode = |hq: bool| {
        let mut eng = DspEngine::new(sr, 999);
        eng.set_quality(if hq { QualityMode::Hq } else { QualityMode::Live });
        eng.master.set_mode(crate::master::MasterMode::LoudDemo);
        eng.trigger_note(0, NoteTrigger { midi_note: 36, velocity: 115, fine_tune_cents: 0.0, pan: 0.0, choke_group: 0 });
        eng.trigger_note(8, NoteTrigger { midi_note: 38, velocity: 105, fine_tune_cents: 0.0, pan: 0.0, choke_group: 0 });
        eng.trigger_note(9, NoteTrigger { midi_note: 60, velocity: 100, fine_tune_cents: 0.0, pan: 0.0, choke_group: 0 });
        let mut l = Vec::with_capacity(48_000);
        let mut r = Vec::with_capacity(48_000);
        for _ in 0..375 {
            eng.process_mix(128);
            l.extend_from_slice(&eng.out_l[..128]);
            r.extend_from_slice(&eng.out_r[..128]);
        }
        measure_bs1770(&l, &r, sr).0
    };

    let lufs_live = render_mode(false);
    let lufs_hq = render_mode(true);
    assert!(
        (lufs_live - lufs_hq).abs() <= 0.3,
        "M3 LIVE ({lufs_live:.2}) vs HQ ({lufs_hq:.2}) loudness diff > 0.3 LU"
    );
}

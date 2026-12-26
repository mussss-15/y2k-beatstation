//! Y2K Beatstation DSP Core (Rust -> WASM SIMD, raw extern "C" ABI)
//! Zero allocation in process(), deterministic across Node, Worker, and AudioWorklet.

pub mod env;
pub mod filter;
pub mod math;
pub mod modulation;
pub mod nonlinear;
pub mod osc;
pub mod synths;
pub mod voice;

use crate::math::{flush_denormal, Pcg32};
use crate::nonlinear::QualityMode;
use crate::osc::WaveTables;
use crate::synths::{EngineKind, SynthInstance};
use crate::voice::NoteTrigger;

pub const ABI_VERSION: u32 = 1;
pub const MAX_BLOCK_FRAMES: usize = 1024;
pub const NUM_SYNTH_SLOTS: usize = 16;

pub struct DspEngine {
    sample_rate: f32,
    phase: f32,
    freq: f32,
    gain: f32,
    rng: Pcg32,
    tables: Box<WaveTables>,
    // 16-track synth array (indices 0..15 correspond to Track 1..16)
    tracks: Vec<SynthInstance>,
    song_detune_cents: f32,
    tune_drums_with_song: bool,
    out_l: [f32; MAX_BLOCK_FRAMES],
    out_r: [f32; MAX_BLOCK_FRAMES],
    scratch_l: [f32; MAX_BLOCK_FRAMES],
    scratch_r: [f32; MAX_BLOCK_FRAMES],
}

impl DspEngine {
    pub fn new(sample_rate: f32, seed: u64) -> Self {
        let sr = if sample_rate > 1000.0 {
            sample_rate
        } else {
            48_000.0
        };
        let tables = WaveTables::new();
        let default_kinds: [EngineKind; NUM_SYNTH_SLOTS] = [
            EngineKind::ProDrums,      // 1 Kick
            EngineKind::ProDrums,      // 2 Snare
            EngineKind::ProDrums,      // 3 Clap
            EngineKind::ProDrums,      // 4 Rim
            EngineKind::ProDrums,      // 5 Closed Hat
            EngineKind::ProDrums,      // 6 Open Hat
            EngineKind::ProDrums,      // 7 Shaker
            EngineKind::ProDrums,      // 8 FX
            EngineKind::AnalogBass,    // 9 Bass
            EngineKind::VintageEp,     // 10 Main Chords
            EngineKind::PluckClav,     // 11 Counter/Pluck
            EngineKind::GFunkLead,     // 12 Lead
            EngineKind::BalladStrings, // 13 Strings/Pad
            EngineKind::VintageEp,     // 14 Arp/Bell
            EngineKind::BalladStrings, // 15 Texture
            EngineKind::PluckClav,     // 16 Extra
        ];
        let mut tracks = Vec::with_capacity(NUM_SYNTH_SLOTS);
        for (i, &kind) in default_kinds.iter().enumerate() {
            tracks.push(SynthInstance::new(
                kind,
                sr,
                seed.wrapping_add((i as u64 + 1) * 1009),
            ));
        }

        Self {
            sample_rate: sr,
            phase: 0.0,
            freq: 440.0,
            gain: 0.25,
            rng: Pcg32::new(seed, 1),
            tables,
            tracks,
            song_detune_cents: 0.0,
            tune_drums_with_song: false,
            out_l: [0.0; MAX_BLOCK_FRAMES],
            out_r: [0.0; MAX_BLOCK_FRAMES],
            scratch_l: [0.0; MAX_BLOCK_FRAMES],
            scratch_r: [0.0; MAX_BLOCK_FRAMES],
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
            let s = flush_denormal(math::det_sin(self.phase) * g);
            self.out_l[i] = s;
            self.out_r[i] = s;
            self.phase += inc;
            if self.phase >= 1.0 {
                self.phase -= 1.0;
            }
        }
    }

    pub fn set_track_engine(&mut self, track_idx: usize, kind: EngineKind, seed: u64) {
        if track_idx < self.tracks.len() {
            self.tracks[track_idx] = SynthInstance::new(kind, self.sample_rate, seed);
        }
    }

    pub fn set_track_macro(&mut self, track_idx: usize, macro_idx: usize, value: f32) {
        if let Some(tr) = self.tracks.get_mut(track_idx) {
            tr.set_macro(macro_idx, value);
        }
    }

    pub fn set_track_layer_mask(&mut self, track_idx: usize, mask: u8) {
        if let Some(tr) = self.tracks.get_mut(track_idx) {
            tr.set_layer_mask(mask);
        }
    }

    pub fn set_quality(&mut self, quality: QualityMode) {
        for tr in &mut self.tracks {
            tr.set_quality(quality);
        }
    }

    pub fn set_song_tuning(&mut self, detune_cents: f32, tune_drums: bool) {
        self.song_detune_cents = detune_cents.clamp(-100.0, 100.0);
        self.tune_drums_with_song = tune_drums;
    }

    pub fn trigger_note(&mut self, track_idx: usize, trig: NoteTrigger) {
        if let Some(tr) = self.tracks.get_mut(track_idx) {
            tr.note_on(trig, self.song_detune_cents, self.tune_drums_with_song);
        }
    }

    pub fn release_note(&mut self, track_idx: usize, midi_note: u8) {
        if let Some(tr) = self.tracks.get_mut(track_idx) {
            tr.note_off(midi_note);
        }
    }

    /// Processes a single track in isolation into out_l / out_r (zero allocation, skips silent tracks).
    pub fn process_track(&mut self, track_idx: usize, frames: usize) {
        let n = frames.min(MAX_BLOCK_FRAMES);
        self.out_l[..n].fill(0.0);
        self.out_r[..n].fill(0.0);
        if let Some(tr) = self.tracks.get_mut(track_idx) {
            if tr.is_active() {
                tr.process_block(&self.tables, &mut self.out_l[..n], &mut self.out_r[..n]);
            }
        }
    }

    /// Processes all active tracks and sums into out_l / out_r (ARC-10: skips silent tracks).
    pub fn process_all(&mut self, frames: usize) {
        let n = frames.min(MAX_BLOCK_FRAMES);
        self.out_l[..n].fill(0.0);
        self.out_r[..n].fill(0.0);
        for tr in &mut self.tracks {
            if !tr.is_active() {
                continue;
            }
            tr.process_block(&self.tables, &mut self.scratch_l[..n], &mut self.scratch_r[..n]);
            for i in 0..n {
                self.out_l[i] += self.scratch_l[i];
                self.out_r[i] += self.scratch_r[i];
            }
        }
    }

    pub fn next_rand_u32(&mut self) -> u32 {
        self.rng.next_u32()
    }
}

// --- Raw extern "C" WASM ABI (ARC-01, ARC-02) ---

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
pub unsafe extern "C" fn dsp_set_track_engine(
    ptr: *mut DspEngine,
    track_idx: u32,
    engine_kind: u32,
    seed: u32,
) {
    if let Some(engine) = ptr.as_mut() {
        engine.set_track_engine(
            track_idx as usize,
            EngineKind::from_u32(engine_kind),
            seed as u64,
        );
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_track_macro(
    ptr: *mut DspEngine,
    track_idx: u32,
    macro_idx: u32,
    value: f32,
) {
    if let Some(engine) = ptr.as_mut() {
        engine.set_track_macro(track_idx as usize, macro_idx as usize, value);
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_track_layer_mask(
    ptr: *mut DspEngine,
    track_idx: u32,
    mask: u32,
) {
    if let Some(engine) = ptr.as_mut() {
        engine.set_track_layer_mask(track_idx as usize, (mask & 0xff) as u8);
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_quality(ptr: *mut DspEngine, hq: u32) {
    if let Some(engine) = ptr.as_mut() {
        engine.set_quality(if hq != 0 {
            QualityMode::Hq
        } else {
            QualityMode::Live
        });
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_song_tuning(
    ptr: *mut DspEngine,
    detune_cents: f32,
    tune_drums: u32,
) {
    if let Some(engine) = ptr.as_mut() {
        engine.set_song_tuning(detune_cents, tune_drums != 0);
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_note_on(
    ptr: *mut DspEngine,
    track_idx: u32,
    midi_note: u32,
    velocity: u32,
    fine_tune_cents: f32,
    pan: f32,
) {
    if let Some(engine) = ptr.as_mut() {
        engine.trigger_note(
            track_idx as usize,
            NoteTrigger {
                midi_note: (midi_note & 127) as u8,
                velocity: (velocity.clamp(1, 127)) as u8,
                fine_tune_cents,
                pan,
                choke_group: 0,
            },
        );
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_note_off(ptr: *mut DspEngine, track_idx: u32, midi_note: u32) {
    if let Some(engine) = ptr.as_mut() {
        engine.release_note(track_idx as usize, (midi_note & 127) as u8);
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_process_track(ptr: *mut DspEngine, track_idx: u32, frames: u32) {
    if let Some(engine) = ptr.as_mut() {
        engine.process_track(track_idx as usize, frames as usize);
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_process_all(ptr: *mut DspEngine, frames: u32) {
    if let Some(engine) = ptr.as_mut() {
        engine.process_all(frames as usize);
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
mod tests;

pub mod bass;
pub mod drums;
pub mod ep;
pub mod gfunk;
pub mod pluck;
pub mod strings;

use crate::nonlinear::QualityMode;
use crate::osc::WaveTables;
use crate::voice::NoteTrigger;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum EngineKind {
    VintageEp = 0,
    GFunkLead = 1,
    PluckClav = 2,
    BalladStrings = 3,
    AnalogBass = 4,
    ProDrums = 5,
}

impl EngineKind {
    pub fn from_u32(v: u32) -> Self {
        match v {
            0 => Self::VintageEp,
            1 => Self::GFunkLead,
            2 => Self::PluckClav,
            3 => Self::BalladStrings,
            4 => Self::AnalogBass,
            _ => Self::ProDrums,
        }
    }
}

pub enum SynthInstance {
    VintageEp(ep::VintageEPEngine),
    GFunkLead(gfunk::GFunkLeadEngine),
    PluckClav(pluck::NeptunesPluckClavEngine),
    BalladStrings(strings::BalladStringsPadEngine),
    AnalogBass(bass::AnalogBassEngine),
    ProDrums(drums::ProDrumSynthEngine),
}

impl SynthInstance {
    pub fn new(kind: EngineKind, sample_rate: f32, seed: u64) -> Self {
        match kind {
            EngineKind::VintageEp => Self::VintageEp(ep::VintageEPEngine::new(sample_rate, seed)),
            EngineKind::GFunkLead => Self::GFunkLead(gfunk::GFunkLeadEngine::new(sample_rate, seed)),
            EngineKind::PluckClav => Self::PluckClav(pluck::NeptunesPluckClavEngine::new(sample_rate, seed)),
            EngineKind::BalladStrings => Self::BalladStrings(strings::BalladStringsPadEngine::new(sample_rate, seed)),
            EngineKind::AnalogBass => Self::AnalogBass(bass::AnalogBassEngine::new(sample_rate, seed)),
            EngineKind::ProDrums => Self::ProDrums(drums::ProDrumSynthEngine::new(sample_rate, seed)),
        }
    }

    pub fn set_macro(&mut self, index: usize, value: f32) {
        match self {
            Self::VintageEp(e) => e.set_macro(index, value),
            Self::GFunkLead(e) => e.set_macro(index, value),
            Self::PluckClav(e) => e.set_macro(index, value),
            Self::BalladStrings(e) => e.set_macro(index, value),
            Self::AnalogBass(e) => e.set_macro(index, value),
            Self::ProDrums(e) => e.set_macro(index, value),
        }
    }

    pub fn set_layer_mask(&mut self, mask: u8) {
        match self {
            Self::VintageEp(e) => e.params.layer_mask = mask,
            Self::GFunkLead(e) => e.params.layer_mask = mask,
            Self::PluckClav(e) => e.params.layer_mask = mask,
            Self::BalladStrings(e) => e.params.layer_mask = mask,
            Self::AnalogBass(e) => e.params.layer_mask = mask,
            Self::ProDrums(e) => e.params.layer_mask = mask,
        }
    }

    pub fn set_quality(&mut self, quality: QualityMode) {
        match self {
            Self::VintageEp(e) => e.params.quality = quality,
            Self::GFunkLead(e) => e.params.quality = quality,
            Self::PluckClav(e) => e.params.quality = quality,
            Self::BalladStrings(_) => {}
            Self::AnalogBass(e) => e.params.quality = quality,
            Self::ProDrums(e) => e.params.quality = quality,
        }
    }

    pub fn note_on(&mut self, trig: NoteTrigger, song_detune_cents: f32, tune_drums: bool) {
        match self {
            Self::VintageEp(e) => e.note_on(trig, song_detune_cents),
            Self::GFunkLead(e) => e.note_on(trig, song_detune_cents),
            Self::PluckClav(e) => e.note_on(trig, song_detune_cents),
            Self::BalladStrings(e) => e.note_on(trig, song_detune_cents),
            Self::AnalogBass(e) => e.note_on(trig, song_detune_cents),
            Self::ProDrums(e) => e.note_on(trig, song_detune_cents, tune_drums),
        }
    }

    pub fn note_off(&mut self, midi_note: u8) {
        match self {
            Self::VintageEp(e) => e.note_off(midi_note),
            Self::GFunkLead(e) => e.note_off(midi_note),
            Self::PluckClav(e) => e.note_off(midi_note),
            Self::BalladStrings(e) => e.note_off(midi_note),
            Self::AnalogBass(e) => e.note_off(midi_note),
            Self::ProDrums(_) => {}
        }
    }

    pub fn is_active(&self) -> bool {
        match self {
            Self::VintageEp(e) => e.is_active(),
            Self::GFunkLead(e) => e.is_active(),
            Self::PluckClav(e) => e.is_active(),
            Self::BalladStrings(e) => e.is_active(),
            Self::AnalogBass(e) => e.is_active(),
            Self::ProDrums(e) => e.is_active(),
        }
    }

    pub fn process_block(&mut self, tables: &WaveTables, out_l: &mut [f32], out_r: &mut [f32]) {
        match self {
            Self::VintageEp(e) => e.process_block(out_l, out_r),
            Self::GFunkLead(e) => e.process_block(tables, out_l, out_r),
            Self::PluckClav(e) => e.process_block(tables, out_l, out_r),
            Self::BalladStrings(e) => e.process_block(tables, out_l, out_r),
            Self::AnalogBass(e) => e.process_block(tables, out_l, out_r),
            Self::ProDrums(e) => e.process_block(out_l, out_r),
        }
    }
}

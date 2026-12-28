//! Y2K Beatstation DSP Core (Rust -> WASM SIMD, raw extern "C" ABI)
//! Zero allocation in process(), deterministic across Node, Worker, and AudioWorklet.

pub mod env;
pub mod filter;
pub mod master;
pub mod math;
pub mod mixer;
pub mod modulation;
pub mod nonlinear;
pub mod osc;
pub mod sequencer;
pub mod synths;
pub mod voice;

use crate::master::{MasterChain, MasterMode};
use crate::math::{flush_denormal, Pcg32};
use crate::mixer::{ChannelStrip, ColorModule, LinearDelaySend, LinearReverbSend, NUM_TRACKS};
use crate::nonlinear::QualityMode;
use crate::osc::WaveTables;
use crate::sequencer::Sequencer;
use crate::synths::{EngineKind, SynthInstance};
use crate::voice::NoteTrigger;

pub const ABI_VERSION: u32 = 1;
pub const MAX_BLOCK_FRAMES: usize = 1024;
pub const NUM_SYNTH_SLOTS: usize = NUM_TRACKS;

pub struct DspEngine {
    pub sample_rate: f32,
    phase: f32,
    freq: f32,
    gain: f32,
    rng: Pcg32,
    tables: Box<WaveTables>,
    pub tracks: Vec<SynthInstance>,
    pub strips: Vec<ChannelStrip>,
    pub send_a: LinearReverbSend,
    pub send_b: LinearDelaySend,
    pub master: MasterChain,
    pub seq: Sequencer,
    song_detune_cents: f32,
    tune_drums_with_song: bool,
    // Staging buffer for binary RenderPlan upload from JS
    plan_staging: Vec<u8>,
    // Pre-allocated zero-alloc block buffers (ARC-10, heap-backed to keep WASM stack tiny)
    pub out_l: [f32; MAX_BLOCK_FRAMES],
    pub out_r: [f32; MAX_BLOCK_FRAMES],
    pub pre_l: [f32; MAX_BLOCK_FRAMES],
    pub pre_r: [f32; MAX_BLOCK_FRAMES],
    pub dry_l: Vec<[f32; MAX_BLOCK_FRAMES]>,
    pub dry_r: Vec<[f32; MAX_BLOCK_FRAMES]>,
    pub wet_l: Vec<[f32; MAX_BLOCK_FRAMES]>,
    pub wet_r: Vec<[f32; MAX_BLOCK_FRAMES]>,
    // Optional per-track linear sends for single-pass exact Wet stem tapping (PERF-03, EXP-04, EXP-05)
    stem_tap_enabled: bool,
    stem_send_a: Vec<LinearReverbSend>,
    stem_send_b: Vec<LinearDelaySend>,
    // Packed 16-track meter snapshot [peak, rms, peak_hold, clipped] x 16 = 64 f32
    meter_snapshot: [f32; NUM_TRACKS * 4],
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
        let mut strips = Vec::with_capacity(NUM_SYNTH_SLOTS);
        for (i, &kind) in default_kinds.iter().enumerate() {
            tracks.push(SynthInstance::new(
                kind,
                sr,
                seed.wrapping_add((i as u64 + 1) * 1009),
            ));
            let mut st = ChannelStrip::new(sr, seed.wrapping_add((i as u64 + 1) * 2027));
            // Default sidechain routing per MIX-03: Kick (0) -> Bass (8) & Strings/Pad (12)
            if i == 8 || i == 12 {
                st.comp.sidechain_src = 0;
                st.comp.sc_hpf_hz = 40.0;
                st.comp.threshold_db = -20.0;
                st.comp.ratio = 4.0;
                st.comp.attack_ms = 3.0;
                st.comp.release_ms = 95.0;
            }
            strips.push(st);
        }

        Self {
            sample_rate: sr,
            phase: 0.0,
            freq: 440.0,
            gain: 0.25,
            rng: Pcg32::new(seed, 1),
            tables,
            tracks,
            strips,
            send_a: LinearReverbSend::new(sr),
            send_b: LinearDelaySend::new(sr),
            master: MasterChain::new(sr),
            seq: Sequencer::new(),
            song_detune_cents: 0.0,
            tune_drums_with_song: false,
            plan_staging: Vec::new(),
            out_l: [0.0; MAX_BLOCK_FRAMES],
            out_r: [0.0; MAX_BLOCK_FRAMES],
            pre_l: [0.0; MAX_BLOCK_FRAMES],
            pre_r: [0.0; MAX_BLOCK_FRAMES],
            dry_l: vec![[0.0; MAX_BLOCK_FRAMES]; NUM_TRACKS],
            dry_r: vec![[0.0; MAX_BLOCK_FRAMES]; NUM_TRACKS],
            wet_l: vec![[0.0; MAX_BLOCK_FRAMES]; NUM_TRACKS],
            wet_r: vec![[0.0; MAX_BLOCK_FRAMES]; NUM_TRACKS],
            stem_tap_enabled: false,
            stem_send_a: Vec::new(),
            stem_send_b: Vec::new(),
            meter_snapshot: [0.0; NUM_TRACKS * 4],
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

    pub fn enable_stem_tap(&mut self, enable: bool) {
        self.stem_tap_enabled = enable;
        if enable && self.stem_send_a.len() != NUM_TRACKS {
            self.stem_send_a.clear();
            self.stem_send_b.clear();
            for _ in 0..NUM_TRACKS {
                let mut ra = LinearReverbSend::new(self.sample_rate);
                ra.decay_s = self.send_a.decay_s;
                ra.damping = self.send_a.damping;
                ra.low_cut_hz = self.send_a.low_cut_hz;
                ra.pre_delay_ms = self.send_a.pre_delay_ms;
                self.stem_send_a.push(ra);

                let mut rb = LinearDelaySend::new(self.sample_rate);
                rb.delay_ms = self.send_b.delay_ms;
                rb.feedback = self.send_b.feedback;
                rb.ping_pong = self.send_b.ping_pong;
                rb.lp_hz = self.send_b.lp_hz;
                self.stem_send_b.push(rb);
            }
        }
    }

    pub fn sync_send_params_to_stems(&mut self) {
        for ra in &mut self.stem_send_a {
            ra.decay_s = self.send_a.decay_s;
            ra.damping = self.send_a.damping;
            ra.low_cut_hz = self.send_a.low_cut_hz;
            ra.pre_delay_ms = self.send_a.pre_delay_ms;
        }
        for rb in &mut self.stem_send_b {
            rb.delay_ms = self.send_b.delay_ms;
            rb.feedback = self.send_b.feedback;
            rb.ping_pong = self.send_b.ping_pong;
            rb.lp_hz = self.send_b.lp_hz;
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
        self.master.quality = quality;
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

    /// Releases every active note on all 16 tracks (used when stopping transport so no voices hang).
    pub fn all_notes_off(&mut self) {
        for tr in &mut self.tracks {
            for midi in 0u8..=127u8 {
                tr.note_off(midi);
            }
        }
    }

    /// Processes a single track's raw synth (used by M1 Sound Lab & unit tests).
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

    /// Sums raw synth tracks (kept for backwards compatibility).
    pub fn process_all(&mut self, frames: usize) {
        self.process_mix(frames);
    }

    /// Full 16-track sample-accurate sequencer + locked channel strips + linear Send A/B + Master Chain.
    /// Zero allocations in process_mix() (ARC-10).
    pub fn process_mix(&mut self, frames: usize) {
        let n = frames.min(MAX_BLOCK_FRAMES);
        let sr = self.sample_rate;
        let any_solo = self.strips.iter().any(|s| s.solo);

        // 1. Sample-accurate sequencer dispatch & synth generation (splits block at exact event samples!)
        for t in 0..NUM_TRACKS {
            self.dry_l[t][..n].fill(0.0);
            self.dry_r[t][..n].fill(0.0);
        }

        let mut had_synth = [false; NUM_TRACKS];
        let mut offset = 0usize;
        while offset < n {
            // Dispatch any sequencer events scheduled at current sample_pos
            if self.seq.playing {
                while self.seq.cursor < self.seq.events.len() {
                    let ev = self.seq.events[self.seq.cursor];
                    if (ev.sample_offset as u64) > self.seq.sample_pos {
                        break;
                    }
                    let t = (ev.track_idx as usize).min(NUM_TRACKS - 1);
                    match ev.kind {
                        0 => self.tracks[t].note_off(ev.data1),
                        1 => self.tracks[t].note_on(
                            NoteTrigger {
                                midi_note: ev.data1,
                                velocity: ev.data2.max(1),
                                fine_tune_cents: ev.val1,
                                pan: ev.val2,
                                choke_group: 0,
                            },
                            self.song_detune_cents,
                            self.tune_drums_with_song,
                        ),
                        2 => self.tracks[t].set_macro(ev.data1 as usize, ev.val1),
                        _ => {}
                    }
                    self.seq.cursor += 1;
                }
            }

            // Compute sub-slice length until next event, loop boundary, or end of block
            let mut step = n - offset;
            if self.seq.playing {
                if self.seq.cursor < self.seq.events.len() {
                    let next_ev = self.seq.events[self.seq.cursor].sample_offset as u64;
                    if next_ev > self.seq.sample_pos {
                        step = step.min((next_ev - self.seq.sample_pos) as usize);
                    }
                }
                if self.seq.looping && self.seq.loop_end > self.seq.loop_start {
                    if self.seq.sample_pos < self.seq.loop_end {
                        step = step.min((self.seq.loop_end - self.seq.sample_pos) as usize);
                    }
                }
            }
            step = step.max(1);

            for t in 0..NUM_TRACKS {
                if self.tracks[t].is_active() {
                    had_synth[t] = true;
                    self.tracks[t].process_block(
                        &self.tables,
                        &mut self.dry_l[t][offset..offset + step],
                        &mut self.dry_r[t][offset..offset + step],
                    );
                }
            }

            offset += step;
            if self.seq.playing {
                self.seq.sample_pos += step as u64;
                if self.seq.looping
                    && self.seq.loop_end > self.seq.loop_start
                    && self.seq.sample_pos >= self.seq.loop_end
                {
                    let target = self.seq.loop_start;
                    self.seq.seek(target);
                }
            }
        }

        // 2. Run locked Channel Strips (block-oriented per track) + Sidechain + Linear Sends + Master
        self.pre_l[..n].fill(0.0);
        self.pre_r[..n].fill(0.0);
        let mut sa_in_l = [0.0_f32; MAX_BLOCK_FRAMES];
        let mut sa_in_r = [0.0_f32; MAX_BLOCK_FRAMES];
        let mut sb_in_l = [0.0_f32; MAX_BLOCK_FRAMES];
        let mut sb_in_r = [0.0_f32; MAX_BLOCK_FRAMES];
        let tap_active = self.stem_tap_enabled && self.stem_send_a.len() == NUM_TRACKS;

        for t in 0..NUM_TRACKS {
            let sc_src = self.strips[t].comp.sidechain_src;
            let sc_slice = if sc_src >= 0 && (sc_src as usize) < NUM_TRACKS && had_synth[sc_src as usize] {
                let s = sc_src as usize;
                Some((&self.dry_l[s][..n], &self.dry_r[s][..n]))
            } else {
                None
            };
            let active_out = self.strips[t].process_block(
                &self.dry_l[t][..n],
                &self.dry_r[t][..n],
                sc_slice,
                &mut self.wet_l[t][..n],
                &mut self.wet_r[t][..n],
                sr,
                any_solo,
                had_synth[t],
            );

            let sa = self.strips[t].send_a.clamp(0.0, 1.0);
            let sb = self.strips[t].send_b.clamp(0.0, 1.0);
            if active_out {
                let wl_buf = &self.wet_l[t];
                let wr_buf = &self.wet_r[t];
                for i in 0..n {
                    self.pre_l[i] += wl_buf[i];
                    self.pre_r[i] += wr_buf[i];
                }
                if sa > 1e-6 {
                    for i in 0..n {
                        sa_in_l[i] += wl_buf[i] * sa;
                        sa_in_r[i] += wr_buf[i] * sa;
                    }
                }
                if sb > 1e-6 {
                    for i in 0..n {
                        sb_in_l[i] += wl_buf[i] * sb;
                        sb_in_r[i] += wr_buf[i] * sb;
                    }
                }
            }
            if tap_active {
                let wl_buf = &mut self.wet_l[t];
                let wr_buf = &mut self.wet_r[t];
                for i in 0..n {
                    let wl = wl_buf[i];
                    let wr = wr_buf[i];
                    let (ra_l, ra_r) = self.stem_send_a[t].process(wl * sa, wr * sa);
                    let (rb_l, rb_r) = self.stem_send_b[t].process(wl * sb, wr * sb);
                    wl_buf[i] = wl + ra_l + rb_l;
                    wr_buf[i] = wr + ra_r + rb_r;
                }
            }
        }

        for i in 0..n {
            let (rev_l, rev_r) = self.send_a.process(sa_in_l[i], sa_in_r[i]);
            let (del_l, del_r) = self.send_b.process(sb_in_l[i], sb_in_r[i]);

            let pre_l = flush_denormal(self.pre_l[i] + rev_l + del_l);
            let pre_r = flush_denormal(self.pre_r[i] + rev_r + del_r);
            self.pre_l[i] = pre_l;
            self.pre_r[i] = pre_r;

            let (ml, mr) = self.master.process(pre_l, pre_r);
            self.out_l[i] = ml;
            self.out_r[i] = mr;
        }

        // Update packed meter snapshot
        for t in 0..NUM_TRACKS {
            let m = &self.strips[t].meter;
            self.meter_snapshot[t * 4] = m.peak;
            self.meter_snapshot[t * 4 + 1] = m.rms;
            self.meter_snapshot[t * 4 + 2] = m.peak_hold;
            self.meter_snapshot[t * 4 + 3] = if m.clipped { 1.0 } else { 0.0 };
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
pub unsafe extern "C" fn dsp_set_strip_mix(
    ptr: *mut DspEngine,
    track_idx: u32,
    fader_db: f32,
    pan: f32,
    send_a: f32,
    send_b: f32,
    width: f32,
    mute: u32,
    solo: u32,
) {
    if let Some(engine) = ptr.as_mut() {
        if let Some(st) = engine.strips.get_mut(track_idx as usize) {
            st.fader_db = fader_db.clamp(-60.0, 12.0);
            st.pan = pan.clamp(-1.0, 1.0);
            st.send_a = send_a.clamp(0.0, 1.0);
            st.send_b = send_b.clamp(0.0, 1.0);
            st.width = width.clamp(0.0, 1.8);
            st.mute = mute != 0;
            st.solo = solo != 0;
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_strip_eq(
    ptr: *mut DspEngine,
    track_idx: u32,
    band_idx: u32,
    freq: f32,
    gain_db: f32,
    q: f32,
) {
    if let Some(engine) = ptr.as_mut() {
        let sr = engine.sample_rate;
        if let Some(st) = engine.strips.get_mut(track_idx as usize) {
            if let Some(b) = st.eq.get_mut(band_idx as usize) {
                b.set(freq, gain_db, q, sr);
            }
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_strip_comp(
    ptr: *mut DspEngine,
    track_idx: u32,
    enabled: u32,
    threshold_db: f32,
    ratio: f32,
    attack_ms: f32,
    release_ms: f32,
    sc_src: i32,
) {
    if let Some(engine) = ptr.as_mut() {
        if let Some(st) = engine.strips.get_mut(track_idx as usize) {
            st.comp.enabled = enabled != 0;
            st.comp.threshold_db = threshold_db.clamp(-60.0, 0.0);
            st.comp.ratio = ratio.clamp(1.0, 20.0);
            st.comp.attack_ms = attack_ms.clamp(0.1, 200.0);
            st.comp.release_ms = release_ms.clamp(5.0, 2000.0);
            st.comp.sidechain_src = sc_src.clamp(-1, 15) as i8;
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_strip_color(
    ptr: *mut DspEngine,
    track_idx: u32,
    slot_idx: u32,
    module_id: u32,
    amount: f32,
) {
    if let Some(engine) = ptr.as_mut() {
        if let Some(st) = engine.strips.get_mut(track_idx as usize) {
            if (slot_idx as usize) < 4 {
                let m = match module_id {
                    1 => ColorModule::Tape,
                    2 => ColorModule::Vinyl,
                    3 => ColorModule::WowFlutter,
                    4 => ColorModule::Bitcrush,
                    5 => ColorModule::Chorus,
                    6 => ColorModule::Phaser,
                    7 => ColorModule::TransientShaper,
                    8 => ColorModule::AutoWah,
                    _ => ColorModule::Off,
                };
                st.color.order[slot_idx as usize] = m;
                let a = amount.clamp(0.0, 1.0);
                match m {
                    ColorModule::Tape => st.color.tape_drive = a,
                    ColorModule::Vinyl => st.color.vinyl_amount = a,
                    ColorModule::WowFlutter => st.color.wow_depth = a,
                    ColorModule::Bitcrush => {
                        st.color.crush_bits = 16.0 - a * 10.0;
                        st.color.crush_sr_div = 1.0 + a * 6.0;
                    }
                    ColorModule::Chorus => st.color.chorus_mix = a,
                    ColorModule::Phaser => st.color.phaser_mix = a,
                    ColorModule::TransientShaper => st.color.trans_attack = a,
                    ColorModule::AutoWah => st.color.autowah_mix = a,
                    ColorModule::Off => {}
                }
            }
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_sends(
    ptr: *mut DspEngine,
    reverb_decay_s: f32,
    reverb_damp: f32,
    delay_bpm: f32,
    delay_beats: f32,
    delay_feedback: f32,
) {
    if let Some(engine) = ptr.as_mut() {
        engine.send_a.decay_s = reverb_decay_s.clamp(0.2, 4.5);
        engine.send_a.damping = reverb_damp.clamp(0.05, 0.85);
        engine.send_b.set_sync(delay_bpm, delay_beats);
        engine.send_b.feedback = delay_feedback.clamp(0.0, 0.95);
        engine.sync_send_params_to_stems();
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_master_mode(ptr: *mut DspEngine, loud_demo: u32, bypassed: u32) {
    if let Some(engine) = ptr.as_mut() {
        engine.master.set_mode(if loud_demo != 0 {
            MasterMode::LoudDemo
        } else {
            MasterMode::VocalReady
        });
        engine.master.bypassed = bypassed != 0;
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_set_master_makeup(ptr: *mut DspEngine, makeup_db: f32, ceiling_dbtp: f32) {
    if let Some(engine) = ptr.as_mut() {
        engine.master.limiter.makeup_db = makeup_db.clamp(-12.0, 18.0);
        engine.master.limiter.ceiling_dbtp = ceiling_dbtp.clamp(-6.0, -0.3);
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_enable_stem_tap(ptr: *mut DspEngine, enable: u32) {
    if let Some(engine) = ptr.as_mut() {
        engine.enable_stem_tap(enable != 0);
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_alloc_plan_buf(ptr: *mut DspEngine, byte_len: u32) -> *mut u8 {
    match ptr.as_mut() {
        Some(e) => {
            e.plan_staging.resize(byte_len as usize, 0);
            e.plan_staging.as_mut_ptr()
        }
        None => core::ptr::null_mut(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_commit_plan(ptr: *mut DspEngine, version: u32) {
    if let Some(e) = ptr.as_mut() {
        let staging = core::mem::take(&mut e.plan_staging);
        e.seq.load_binary_plan(&staging, version);
        e.plan_staging = staging;
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_transport(
    ptr: *mut DspEngine,
    playing: u32,
    seek_sample: i32,
    loop_start: u32,
    loop_end: u32,
    looping: u32,
) {
    if let Some(e) = ptr.as_mut() {
        let next_playing = playing != 0;
        if !next_playing {
            e.all_notes_off();
        }
        e.seq.playing = next_playing;
        e.seq.loop_start = loop_start as u64;
        e.seq.loop_end = loop_end as u64;
        e.seq.looping = looping != 0;
        if seek_sample >= 0 {
            e.seq.seek(seek_sample as u64);
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_get_playhead_sample(ptr: *const DspEngine) -> u32 {
    match ptr.as_ref() {
        Some(e) => e.seq.sample_pos as u32,
        None => 0,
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
        engine.process_mix(frames as usize);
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
pub unsafe extern "C" fn dsp_pre_l_ptr(ptr: *const DspEngine) -> *const f32 {
    match ptr.as_ref() {
        Some(e) => e.pre_l.as_ptr(),
        None => core::ptr::null(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_pre_r_ptr(ptr: *const DspEngine) -> *const f32 {
    match ptr.as_ref() {
        Some(e) => e.pre_r.as_ptr(),
        None => core::ptr::null(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_dry_l_ptr(ptr: *const DspEngine, track_idx: u32) -> *const f32 {
    match ptr.as_ref() {
        Some(e) if (track_idx as usize) < NUM_TRACKS => e.dry_l[track_idx as usize].as_ptr(),
        _ => core::ptr::null(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_dry_r_ptr(ptr: *const DspEngine, track_idx: u32) -> *const f32 {
    match ptr.as_ref() {
        Some(e) if (track_idx as usize) < NUM_TRACKS => e.dry_r[track_idx as usize].as_ptr(),
        _ => core::ptr::null(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_wet_l_ptr(ptr: *const DspEngine, track_idx: u32) -> *const f32 {
    match ptr.as_ref() {
        Some(e) if (track_idx as usize) < NUM_TRACKS => e.wet_l[track_idx as usize].as_ptr(),
        _ => core::ptr::null(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_wet_r_ptr(ptr: *const DspEngine, track_idx: u32) -> *const f32 {
    match ptr.as_ref() {
        Some(e) if (track_idx as usize) < NUM_TRACKS => e.wet_r[track_idx as usize].as_ptr(),
        _ => core::ptr::null(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn dsp_meters_ptr(ptr: *const DspEngine) -> *const f32 {
    match ptr.as_ref() {
        Some(e) => e.meter_snapshot.as_ptr(),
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

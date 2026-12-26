//! ARC-06 & ARC-07: Sample-accurate internal binary RenderPlan sequencer.
//! Packed 16-byte binary events sorted by `sample_offset`:
//!   [0..4]  sample_offset: u32 (LE)
//!   [4]     track_idx: u8 (0..15)
//!   [5]     event_kind: u8 (0=noteOff, 1=noteOn, 2=setMacro)
//!   [6]     data1: u8 (midi_note or macro_idx)
//!   [7]     data2: u8 (velocity or 0)
//!   [8..12] val1: f32 (fine_tune_cents or macro_value)
//!   [12..16] val2: f32 (pan)
//!
//! Plans swap cleanly at block boundaries without clicks (ARC-07).

pub const EVENT_STRIDE_BYTES: usize = 16;

#[derive(Clone, Copy, Debug)]
pub struct PlanEvent {
    pub sample_offset: u32,
    pub track_idx: u8,
    pub kind: u8, // 0=noteOff, 1=noteOn, 2=setMacro
    pub data1: u8,
    pub data2: u8,
    pub val1: f32,
    pub val2: f32,
}

pub struct Sequencer {
    pub events: Vec<PlanEvent>,
    pub cursor: usize,
    pub sample_pos: u64,
    pub loop_start: u64,
    pub loop_end: u64,
    pub looping: bool,
    pub playing: bool,
    pub plan_version: u32,
}

impl Sequencer {
    pub fn new() -> Self {
        Self {
            events: Vec::new(),
            cursor: 0,
            sample_pos: 0,
            loop_start: 0,
            loop_end: 0,
            looping: false,
            playing: false,
            plan_version: 0,
        }
    }

    pub fn load_binary_plan(&mut self, bytes: &[u8], version: u32) {
        let count = bytes.len() / EVENT_STRIDE_BYTES;
        self.events.clear();
        self.events.reserve(count);
        for i in 0..count {
            let off = i * EVENT_STRIDE_BYTES;
            let sample_offset = u32::from_le_bytes([
                bytes[off],
                bytes[off + 1],
                bytes[off + 2],
                bytes[off + 3],
            ]);
            let val1 = f32::from_le_bytes([
                bytes[off + 8],
                bytes[off + 9],
                bytes[off + 10],
                bytes[off + 11],
            ]);
            let val2 = f32::from_le_bytes([
                bytes[off + 12],
                bytes[off + 13],
                bytes[off + 14],
                bytes[off + 15],
            ]);
            self.events.push(PlanEvent {
                sample_offset,
                track_idx: bytes[off + 4],
                kind: bytes[off + 5],
                data1: bytes[off + 6],
                data2: bytes[off + 7],
                val1,
                val2,
            });
        }
        // Keep sorted by sample_offset for O(1) dispatch
        self.events.sort_by_key(|e| e.sample_offset);
        self.plan_version = version;
        // Re-align cursor to current sample_pos so hot-swapping during playback never misses or clicks
        self.seek(self.sample_pos);
    }

    pub fn seek(&mut self, pos: u64) {
        self.sample_pos = pos;
        self.cursor = self
            .events
            .partition_point(|e| (e.sample_offset as u64) < pos);
    }
}

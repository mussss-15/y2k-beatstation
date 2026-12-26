/**
 * DRM-01: Exact 2-bar 16-step drum pattern parser (§9.5), ghost notes, accent curve,
 * 4-bar variation guarantee, and 24-fill library (6 per genre).
 */

import type { GenreId, NoteEvent } from '@y2k/contracts';
import { mpcSwingOffsetMs, TICKS_PER_16TH, TICKS_PER_BAR, truncatedGaussian } from './groove.js';
import type { Pcg32 } from './rng.js';

export interface DrumPatternGrid {
  K: string; // 2 bars separated by '|' (16 chars each)
  S: string;
  H: string;
  R: string;
}

export interface DrumFillSpec {
  readonly id: string;
  readonly genre: GenreId;
  readonly nameEn: string;
  readonly nameTh: string;
  /** Steps within the last bar (0..15) */
  readonly hits: ReadonlyArray<{
    step: number;
    trackIndex: number; // 1..8
    midiNote: number;
    velocity: number;
  }>;
}

/**
 * 24-fill library (6 per genre) per DRM-01 & PRE-01/M5 gate.
 */
export const DRUM_FILLS: readonly DrumFillSpec[] = [
  // --- 2000s Thai/Classic R&B (6 fills) ---
  {
    id: 'fill_rnb_1', genre: 'rnb', nameEn: 'R&B Rim Roll', nameTh: 'รัวริม R&B',
    hits: [
      { step: 10, trackIndex: 4, midiNote: 37, velocity: 82 },
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 108 },
      { step: 13, trackIndex: 2, midiNote: 38, velocity: 78 },
      { step: 14, trackIndex: 3, midiNote: 39, velocity: 112 },
      { step: 15, trackIndex: 1, midiNote: 36, velocity: 104 },
    ],
  },
  {
    id: 'fill_rnb_2', genre: 'rnb', nameEn: 'T01 4-Kick Pre-Climb', nameTh: 'คิก 4 ครั้งเข้า Pre',
    hits: [
      { step: 12, trackIndex: 1, midiNote: 36, velocity: 100 },
      { step: 13, trackIndex: 1, midiNote: 36, velocity: 106 },
      { step: 14, trackIndex: 1, midiNote: 36, velocity: 114 },
      { step: 15, trackIndex: 1, midiNote: 36, velocity: 122 },
    ],
  },
  {
    id: 'fill_rnb_3', genre: 'rnb', nameEn: 'Silky Snare Flam', nameTh: 'สแนร์แฟลมเด้ง',
    hits: [
      { step: 11, trackIndex: 2, midiNote: 38, velocity: 65 },
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 116 },
      { step: 14, trackIndex: 6, midiNote: 46, velocity: 98 },
      { step: 15, trackIndex: 2, midiNote: 38, velocity: 118 },
    ],
  },
  {
    id: 'fill_rnb_4', genre: 'rnb', nameEn: 'Shaker Pickup', nameTh: 'เชคเกอร์ปูทาง',
    hits: [
      { step: 12, trackIndex: 7, midiNote: 70, velocity: 96 },
      { step: 13, trackIndex: 7, midiNote: 70, velocity: 104 },
      { step: 14, trackIndex: 2, midiNote: 38, velocity: 108 },
      { step: 15, trackIndex: 3, midiNote: 39, velocity: 116 },
    ],
  },
  {
    id: 'fill_rnb_5', genre: 'rnb', nameEn: '2-Beat Stutter', nameTh: 'สตักเกอร์ 2 จังหวะ',
    hits: [
      { step: 8, trackIndex: 1, midiNote: 36, velocity: 114 },
      { step: 10, trackIndex: 2, midiNote: 38, velocity: 110 },
      { step: 12, trackIndex: 1, midiNote: 36, velocity: 118 },
      { step: 14, trackIndex: 2, midiNote: 38, velocity: 120 },
    ],
  },
  {
    id: 'fill_rnb_6', genre: 'rnb', nameEn: 'Hat Open Lift', nameTh: 'เปิดแฮตยกท่อน',
    hits: [
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 110 },
      { step: 14, trackIndex: 6, midiNote: 46, velocity: 114 },
      { step: 15, trackIndex: 8, midiNote: 49, velocity: 96 },
    ],
  },
  // --- 2000s Swag (6 fills) ---
  {
    id: 'fill_swag_1', genre: 'swag', nameEn: 'VA 4-Count Stutter', nameTh: 'สแวก 4 จังหวะต้นท่อน',
    hits: [
      { step: 0, trackIndex: 1, midiNote: 36, velocity: 122 },
      { step: 4, trackIndex: 1, midiNote: 36, velocity: 120 },
      { step: 8, trackIndex: 1, midiNote: 36, velocity: 124 },
      { step: 12, trackIndex: 1, midiNote: 36, velocity: 126 },
    ],
  },
  {
    id: 'fill_swag_2', genre: 'swag', nameEn: 'Dry Rim Syncopation', nameTh: 'ริมขัดจังหวะแห้ง',
    hits: [
      { step: 10, trackIndex: 4, midiNote: 37, velocity: 110 },
      { step: 12, trackIndex: 4, midiNote: 37, velocity: 116 },
      { step: 13, trackIndex: 2, midiNote: 38, velocity: 102 },
      { step: 15, trackIndex: 4, midiNote: 37, velocity: 120 },
    ],
  },
  {
    id: 'fill_swag_3', genre: 'swag', nameEn: 'Double Kick Drop', nameTh: 'ดับเบิลคิกหยุดอากาศ',
    hits: [
      { step: 10, trackIndex: 1, midiNote: 36, velocity: 122 },
      { step: 11, trackIndex: 1, midiNote: 36, velocity: 116 },
      { step: 14, trackIndex: 3, midiNote: 39, velocity: 120 },
    ],
  },
  {
    id: 'fill_swag_4', genre: 'swag', nameEn: 'Clap Triple', nameTh: 'แคลปรัวสาม',
    hits: [
      { step: 12, trackIndex: 3, midiNote: 39, velocity: 112 },
      { step: 13, trackIndex: 3, midiNote: 39, velocity: 116 },
      { step: 14, trackIndex: 3, midiNote: 39, velocity: 122 },
    ],
  },
  {
    id: 'fill_swag_5', genre: 'swag', nameEn: 'Snare Ghost Snap', nameTh: 'สแนร์สแนป',
    hits: [
      { step: 11, trackIndex: 2, midiNote: 38, velocity: 62 },
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 122 },
      { step: 14, trackIndex: 2, midiNote: 38, velocity: 118 },
      { step: 15, trackIndex: 5, midiNote: 42, velocity: 105 },
    ],
  },
  {
    id: 'fill_swag_6', genre: 'swag', nameEn: 'Stop-Time Break', nameTh: 'หยุดแล้วกระแทก',
    hits: [
      { step: 12, trackIndex: 1, midiNote: 36, velocity: 124 },
      { step: 12, trackIndex: 3, midiNote: 39, velocity: 124 },
      { step: 15, trackIndex: 2, midiNote: 38, velocity: 118 },
    ],
  },
  // --- West Coast G-Funk (6 fills) ---
  {
    id: 'fill_gfunk_1', genre: 'gfunk', nameEn: 'Laid-Back Snare Roll', nameTh: 'รัวสแนร์ลากหลัง',
    hits: [
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 108 },
      { step: 13, trackIndex: 2, midiNote: 38, velocity: 92 },
      { step: 14, trackIndex: 2, midiNote: 38, velocity: 114 },
      { step: 15, trackIndex: 2, midiNote: 38, velocity: 122 },
    ],
  },
  {
    id: 'fill_gfunk_2', genre: 'gfunk', nameEn: 'West Clap Bounce', nameTh: 'แคลปเด้งเวสต์โคสต์',
    hits: [
      { step: 10, trackIndex: 3, midiNote: 39, velocity: 104 },
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 118 },
      { step: 14, trackIndex: 3, midiNote: 39, velocity: 116 },
      { step: 15, trackIndex: 1, midiNote: 36, velocity: 112 },
    ],
  },
  {
    id: 'fill_gfunk_3', genre: 'gfunk', nameEn: 'Conga Walk', nameTh: 'คองกาเดินเข้าฮุก',
    hits: [
      { step: 10, trackIndex: 7, midiNote: 62, velocity: 102 },
      { step: 12, trackIndex: 7, midiNote: 63, velocity: 108 },
      { step: 14, trackIndex: 7, midiNote: 64, velocity: 114 },
      { step: 15, trackIndex: 2, midiNote: 38, velocity: 118 },
    ],
  },
  {
    id: 'fill_gfunk_4', genre: 'gfunk', nameEn: 'Open Hat Cruise', nameTh: 'แฮตเปิดครูซ',
    hits: [
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 115 },
      { step: 14, trackIndex: 6, midiNote: 46, velocity: 110 },
      { step: 15, trackIndex: 1, midiNote: 36, velocity: 116 },
    ],
  },
  {
    id: 'fill_gfunk_5', genre: 'gfunk', nameEn: 'Double Snare Pickup', nameTh: 'ดับเบิลสแนร์',
    hits: [
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 114 },
      { step: 14, trackIndex: 1, midiNote: 36, velocity: 112 },
      { step: 15, trackIndex: 2, midiNote: 38, velocity: 120 },
    ],
  },
  {
    id: 'fill_gfunk_6', genre: 'gfunk', nameEn: 'Crash Swell Entry', nameTh: 'แครชเปิดท่อน',
    hits: [
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 112 },
      { step: 14, trackIndex: 8, midiNote: 49, velocity: 106 },
      { step: 15, trackIndex: 1, midiNote: 36, velocity: 118 },
    ],
  },
  // --- 90s R&B Ballad (6 fills) ---
  {
    id: 'fill_ballad_1', genre: 'ballad', nameEn: 'Velvet Snare Tail', nameTh: 'สแนร์นุ่มเปิดฮุก',
    hits: [
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 110 },
      { step: 14, trackIndex: 2, midiNote: 38, velocity: 94 },
      { step: 15, trackIndex: 2, midiNote: 38, velocity: 112 },
    ],
  },
  {
    id: 'fill_ballad_2', genre: 'ballad', nameEn: 'Soft Rim & Hat', nameTh: 'ริมและแฮตเบา',
    hits: [
      { step: 10, trackIndex: 4, midiNote: 37, velocity: 78 },
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 104 },
      { step: 14, trackIndex: 6, midiNote: 46, velocity: 92 },
    ],
  },
  {
    id: 'fill_ballad_3', genre: 'ballad', nameEn: 'Slow Kick Breath', nameTh: 'คิกช้าเว้นลมหายใจ',
    hits: [
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 106 },
      { step: 14, trackIndex: 1, midiNote: 36, velocity: 96 },
      { step: 15, trackIndex: 1, midiNote: 36, velocity: 104 },
    ],
  },
  {
    id: 'fill_ballad_4', genre: 'ballad', nameEn: 'Ballad Crash Bloom', nameTh: 'แครชบานรับฮุก',
    hits: [
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 108 },
      { step: 14, trackIndex: 7, midiNote: 70, velocity: 88 },
      { step: 15, trackIndex: 8, midiNote: 49, velocity: 102 },
    ],
  },
  {
    id: 'fill_ballad_5', genre: 'ballad', nameEn: 'Ghost Snare Turn', nameTh: 'โกสต์สแนร์เลี้ยวท่อน',
    hits: [
      { step: 11, trackIndex: 2, midiNote: 38, velocity: 52 },
      { step: 12, trackIndex: 2, midiNote: 38, velocity: 108 },
      { step: 13, trackIndex: 2, midiNote: 38, velocity: 56 },
      { step: 15, trackIndex: 2, midiNote: 38, velocity: 110 },
    ],
  },
  {
    id: 'fill_ballad_6', genre: 'ballad', nameEn: 'Clap & Shaker Lift', nameTh: 'แคลปเชคเกอร์นุ่ม',
    hits: [
      { step: 12, trackIndex: 3, midiNote: 39, velocity: 98 },
      { step: 14, trackIndex: 7, midiNote: 70, velocity: 90 },
      { step: 15, trackIndex: 3, midiNote: 39, velocity: 104 },
    ],
  },
] as const;

export function charToVelocity(ch: string, rng: Pcg32): number {
  if (ch === 'X') return rng.nextInt(110, 127);
  if (ch === 'x') return rng.nextInt(85, 109);
  if (ch === 'o') return rng.nextInt(30, 60);
  return 0;
}

export function genreSnareTimingMs(genre: GenreId, laidBackSlider = 0.5): number {
  // §9.3 exact snare timing ranges: R&B 0..+6, Swag -3..+3, G-Funk +6..+18, Ballad +2..+10
  const t = Math.max(0, Math.min(1, laidBackSlider));
  switch (genre) {
    case 'rnb': return t * 6;
    case 'swag': return -3 + t * 6;
    case 'gfunk': return 6 + t * 12;
    case 'ballad': return 2 + t * 8;
  }
}

/**
 * Generates drum NoteEvents over `lengthBars` from a 2-bar grid with automatic 4-bar variation,
 * ghost notes, MPC swing, humanize, clap layering, open-hat accents, and section fills (DRM-01).
 */
export function renderDrumSection(options: {
  grid: DrumPatternGrid;
  startBar: number;
  lengthBars: number;
  bpm: number;
  swingPercent: number;
  genre: GenreId;
  laidBack: number;
  density: number;
  humanizeMs: number;
  activeTracks: ReadonlySet<number>;
  addFillAtEnd: boolean;
  fillSpec?: DrumFillSpec;
  dropoutLastBeats?: number; // 0, 1, or 2 beats dropout for ARR-03
  variationSeedOffset: number;
  rng: Pcg32;
}): { notes: NoteEvent[]; kickTicks: number[] } {
  const {
    grid, startBar, lengthBars, bpm, swingPercent, genre, laidBack, density,
    humanizeMs, activeTracks, addFillAtEnd, fillSpec, dropoutLastBeats = 0, rng,
  } = options;

  const parse2Bar = (line: string): [string, string] => {
    const [b0 = '................', b1 = '................'] = line.split('|');
    return [b0.padEnd(16, '.'), b1.padEnd(16, '.')];
  };

  const kBars = parse2Bar(grid.K);
  const sBars = parse2Bar(grid.S);
  const hBars = parse2Bar(grid.H);
  const rBars = parse2Bar(grid.R);

  const notes: NoteEvent[] = [];
  const kickTicks: number[] = [];
  const snareDelayMs = genreSnareTimingMs(genre, laidBack);
  let idCounter = 0;

  const pushHit = (
    trackIndex: number,
    bar: number,
    step: number,
    midiNote: number,
    vel: number,
    extraMs = 0,
    pan = 0,
  ) => {
    if (!activeTracks.has(trackIndex)) return;
    const swMs = mpcSwingOffsetMs(step, bpm, swingPercent);
    const hum = truncatedGaussian(rng, 0.35) * humanizeMs;
    const tick = bar * TICKS_PER_BAR + step * TICKS_PER_16TH;
    notes.push({
      id: `d_${startBar}_${bar}_${trackIndex}_${step}_${idCounter++}`,
      trackIndex,
      tick,
      durationTicks: TICKS_PER_16TH,
      pitch: midiNote,
      velocity: Math.max(1, Math.min(127, Math.round(vel))),
      microTimingMs: Math.max(-40, Math.min(40, swMs + extraMs + hum)),
      fineTuneCents: 0,
      pan,
      probability: 1,
      ratchet: 1,
    });
    if (trackIndex === 1) kickTicks.push(tick);
  };

  for (let b = 0; b < lengthBars; b += 1) {
    const absBar = startBar + b;
    const isLastBar = b === lengthBars - 1;
    const patIdx = b & 1;
    const isEvery4th = (b % 4) === 3;
    const dropoutStartStep = isLastBar && dropoutLastBeats > 0 ? 16 - dropoutLastBeats * 4 : 99;

    const kRow = kBars[patIdx] ?? '................';
    const sRow = sBars[patIdx] ?? '................';
    const hRow = hBars[patIdx] ?? '................';
    const rRow = rBars[patIdx] ?? '................';

    for (let step = 0; step < 16; step += 1) {
      if (step >= dropoutStartStep) continue;
      if (isLastBar && addFillAtEnd && fillSpec && step >= 10) continue;

      const kv = charToVelocity(kRow[step] ?? '.', rng);
      if (kv > 0) pushHit(1, absBar, step, 36, kv, 0, 0);

      const sv = charToVelocity(sRow[step] ?? '.', rng);
      if (sv > 0) {
        pushHit(2, absBar, step, 38, sv, snareDelayMs, 0);
        // Layer clap on primary backbeats (step 4 & 12) when Clap track is active
        if ((step === 4 || step === 12) && sv >= 90) {
          pushHit(3, absBar, step, 39, Math.round(sv * 0.88), snareDelayMs + 1.5, 0.06);
        }
      }

      const hv = charToVelocity(hRow[step] ?? '.', rng);
      if (hv > 0) {
        // Every 4th bar at step 14 opens the hat for rhythmic lift (DRM-01 variation every 4 bars)
        if (isEvery4th && step === 14 && activeTracks.has(6)) {
          pushHit(6, absBar, step, 46, Math.min(120, hv + 10), 2, 0.14);
        } else {
          pushHit(5, absBar, step, 42, hv, 1, -0.12);
        }
      }

      const rv = charToVelocity(rRow[step] ?? '.', rng);
      if (rv > 0) {
        pushHit(4, absBar, step, 37, rv, 1.5, 0.22);
      }

      // Subtle shaker pan left/right when track 7 is active
      if (activeTracks.has(7) && (step % 2 === 0 || density > 0.65)) {
        const shVel = step % 4 === 0 ? 74 : 46;
        pushHit(7, absBar, step, 70, shVel, 2, step % 4 === 0 ? -0.25 : 0.25);
      }
    }

    // Guarantee >= 1 rhythmic variation on every 4th bar (DRM-01 + ARR-04)
    if (isEvery4th && !isLastBar && dropoutStartStep > 15) {
      const varKind = (b + options.variationSeedOffset) % 3;
      if (varKind === 0) {
        pushHit(2, absBar, 15, 38, 52, snareDelayMs, 0); // ghost snare pickup
      } else if (varKind === 1) {
        pushHit(1, absBar, 14, 36, 98, 0, 0); // kick pickup
      } else {
        pushHit(4, absBar, 15, 37, 86, 1, 0.2); // rim turnaround
      }
    }

    // Optional Crash/FX on bar 0 of high-energy sections
    if (b === 0 && activeTracks.has(8)) {
      pushHit(8, absBar, 0, 49, 102, 0, 0);
    }

    // Place fill on last bar if requested
    if (isLastBar && addFillAtEnd && fillSpec) {
      for (const h of fillSpec.hits) {
        if (h.step < dropoutStartStep) {
          pushHit(h.trackIndex, absBar, h.step, h.midiNote, h.velocity, snareDelayMs * 0.5, 0);
        }
      }
    }
  }

  return { notes, kickTicks };
}

/**
 * GRV-01..GRV-03: MPC Swing (50-75%), Per-Track Micro-Timing (-40..+40 ms),
 * Truncated Gaussian Humanization, 12 Groove Templates, and Groove Lab Extraction/Application.
 */

import type { NoteEvent } from '@y2k/contracts';
import type { Pcg32 } from './rng.js';

export const PPQ = 960 as const;
export const TICKS_PER_16TH = PPQ / 4; // 240
export const TICKS_PER_BAR = PPQ * 4;  // 3840

/**
 * GRV-01: Exact MPC Swing offset in ms for a 16th-note step index (0..15).
 * 2nd 16th of each 8th-note pair (odd step indices 1, 3, 5, ...) starts at `swing * eighthLength`.
 * Test check: swing = 58% at 100 BPM -> eighth = 300 ms -> 2nd 16th starts at 0.58 * 300 = 174.0 ms
 * (offset from straight 150 ms = +24.0 ms).
 */
export function mpcSwing16thStartMs(bpm: number, swingPercent: number): number {
  const eighthMs = (60_000 / bpm) * 0.5;
  const sw = Math.max(50, Math.min(75, swingPercent)) / 100;
  return sw * eighthMs;
}

export function mpcSwingOffsetMs(stepInBar16: number, bpm: number, swingPercent: number): number {
  if ((stepInBar16 & 1) === 0) return 0;
  const straight16thMs = (60_000 / bpm) * 0.25;
  return mpcSwing16thStartMs(bpm, swingPercent) - straight16thMs;
}

/**
 * Truncated Gaussian sample in [-1, 1] using deterministic Box-Muller from Pcg32 (GRV-02).
 */
export function truncatedGaussian(rng: Pcg32, sigma = 0.35): number {
  const u1 = Math.max(1e-6, rng.nextFloat());
  const u2 = rng.nextFloat();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return Math.max(-1, Math.min(1, z * sigma));
}

export interface GrooveTemplate {
  readonly id: string;
  readonly nameEn: string;
  readonly nameTh: string;
  readonly swingPercent: number;
  /** 16-step micro-timing offsets in ms (-40..+40) */
  readonly stepTimingMs: readonly number[];
  /** 16-step velocity multipliers (0.5..1.25) */
  readonly stepVelScale: readonly number[];
}

export const GROOVE_TEMPLATES: readonly GrooveTemplate[] = [
  {
    id: 'mpc_50_straight',
    nameEn: 'MPC 50% Straight',
    nameTh: 'ตรงเป๊ะ 50%',
    swingPercent: 50,
    stepTimingMs: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    stepVelScale: [1.08, 0.72, 0.92, 0.76, 1.05, 0.74, 0.9, 0.78, 1.06, 0.72, 0.92, 0.76, 1.05, 0.74, 0.9, 0.82],
  },
  {
    id: 'va_dry_52',
    nameEn: 'Virginia Dry 52%',
    nameTh: 'สแวกแห้ง 52%',
    swingPercent: 52,
    stepTimingMs: [0, 1, -1, 2, -2, 1, 0, 2, 0, 1, -1, 2, -2, 1, 0, 3],
    stepVelScale: [1.12, 0.68, 0.96, 0.72, 1.1, 0.66, 0.94, 0.75, 1.1, 0.68, 0.96, 0.72, 1.1, 0.66, 0.94, 0.8],
  },
  {
    id: 'thai_rnb_55',
    nameEn: '2000s R&B Pocket 55%',
    nameTh: 'อาร์แอนด์บีเด้ง 55%',
    swingPercent: 55,
    stepTimingMs: [0, 3, 1, 4, 4, 3, 2, 5, 0, 3, 1, 4, 4, 3, 2, 6],
    stepVelScale: [1.06, 0.7, 0.94, 0.78, 1.08, 0.72, 0.92, 0.8, 1.05, 0.7, 0.94, 0.78, 1.08, 0.72, 0.92, 0.84],
  },
  {
    id: 'thai_rnb_57',
    nameEn: 'Silky Bounce 57%',
    nameTh: 'เด้งนุ่ม 57%',
    swingPercent: 57,
    stepTimingMs: [0, 4, 2, 5, 5, 4, 2, 6, 0, 4, 2, 5, 5, 4, 2, 6],
    stepVelScale: [1.08, 0.66, 0.92, 0.8, 1.06, 0.68, 0.9, 0.82, 1.08, 0.66, 0.92, 0.8, 1.06, 0.68, 0.9, 0.84],
  },
  {
    id: 'gfunk_58_laid',
    nameEn: 'West Coast Laid 58%',
    nameTh: 'จี-ฟังก์ลากหลัง 58%',
    swingPercent: 58,
    stepTimingMs: [0, 6, 3, 8, 11, 6, 4, 9, 0, 6, 3, 8, 12, 6, 4, 10],
    stepVelScale: [1.1, 0.72, 0.95, 0.82, 1.08, 0.7, 0.94, 0.84, 1.1, 0.72, 0.95, 0.82, 1.08, 0.7, 0.94, 0.86],
  },
  {
    id: 'gfunk_61_lowrider',
    nameEn: 'Lowrider Crawl 61%',
    nameTh: 'โลว์ไรเดอร์ 61%',
    swingPercent: 61,
    stepTimingMs: [0, 8, 4, 10, 15, 8, 5, 11, 0, 8, 4, 10, 16, 8, 5, 12],
    stepVelScale: [1.12, 0.7, 0.96, 0.8, 1.1, 0.72, 0.95, 0.84, 1.12, 0.7, 0.96, 0.8, 1.1, 0.72, 0.95, 0.88],
  },
  {
    id: 'ballad_52_velvet',
    nameEn: '90s Ballad Velvet 52%',
    nameTh: 'บัลลาดนุ่ม 52%',
    swingPercent: 52,
    stepTimingMs: [0, 2, 1, 3, 6, 2, 1, 3, 0, 2, 1, 3, 7, 2, 1, 4],
    stepVelScale: [1.02, 0.64, 0.88, 0.7, 1.04, 0.64, 0.88, 0.72, 1.02, 0.64, 0.88, 0.7, 1.04, 0.64, 0.88, 0.74],
  },
  {
    id: 'ballad_54_sway',
    nameEn: 'Slow Dance Sway 54%',
    nameTh: 'สโลว์แดนซ์ 54%',
    swingPercent: 54,
    stepTimingMs: [0, 3, 2, 4, 8, 3, 2, 4, 0, 3, 2, 4, 9, 3, 2, 5],
    stepVelScale: [1.04, 0.66, 0.9, 0.72, 1.05, 0.66, 0.9, 0.74, 1.04, 0.66, 0.9, 0.72, 1.05, 0.66, 0.9, 0.76],
  },
  {
    id: 'dilla_drunk_63',
    nameEn: 'Off-Grid Pocket 63%',
    nameTh: 'ออฟกริดหนึบ 63%',
    swingPercent: 63,
    stepTimingMs: [0, 12, -4, 14, 10, 11, -3, 15, 1, 12, -5, 13, 12, 10, -2, 16],
    stepVelScale: [1.1, 0.65, 0.92, 0.78, 1.08, 0.68, 0.9, 0.82, 1.1, 0.65, 0.92, 0.78, 1.08, 0.68, 0.9, 0.85],
  },
  {
    id: 'push_ahead_53',
    nameEn: 'Urgent Push 53%',
    nameTh: 'ดันจังหวะหน้า 53%',
    swingPercent: 53,
    stepTimingMs: [-2, 1, -3, 0, -2, 1, -2, 1, -2, 1, -3, 0, -2, 1, -2, 2],
    stepVelScale: [1.1, 0.76, 0.96, 0.8, 1.1, 0.76, 0.96, 0.82, 1.1, 0.76, 0.96, 0.8, 1.1, 0.76, 0.96, 0.86],
  },
  {
    id: 'triplet_feel_66',
    nameEn: 'Triplet Shuffle 66%',
    nameTh: 'ชัฟเฟิลทริปเลต 66%',
    swingPercent: 66,
    stepTimingMs: [0, 10, 0, 10, 6, 10, 0, 10, 0, 10, 0, 10, 6, 10, 0, 10],
    stepVelScale: [1.08, 0.68, 0.92, 0.84, 1.08, 0.68, 0.92, 0.84, 1.08, 0.68, 0.92, 0.84, 1.08, 0.68, 0.92, 0.86],
  },
  {
    id: 'heavy_mpc_70',
    nameEn: 'Heavy Swing 70%',
    nameTh: 'สวิงหนัก 70%',
    swingPercent: 70,
    stepTimingMs: [0, 14, 2, 14, 8, 14, 2, 14, 0, 14, 2, 14, 8, 14, 2, 14],
    stepVelScale: [1.12, 0.66, 0.94, 0.82, 1.1, 0.66, 0.94, 0.82, 1.12, 0.66, 0.94, 0.82, 1.1, 0.66, 0.94, 0.86],
  },
] as const;

/**
 * GRV-03: Groove Lab — extracts a 16-step GrooveTemplate from NoteEvents or onset times (in seconds).
 */
export function extractGrooveFromOnsets(
  onsetsSec: readonly number[],
  velocities: readonly number[],
  bpm: number,
  name = 'Extracted Groove',
): GrooveTemplate {
  const stepMs = (60_000 / bpm) * 0.25;
  const timingSum = new Array<number>(16).fill(0);
  const velSum = new Array<number>(16).fill(0);
  const counts = new Array<number>(16).fill(0);

  for (let i = 0; i < onsetsSec.length; i += 1) {
    const ms = (onsetsSec[i] ?? 0) * 1000;
    const gridPos = Math.round(ms / stepMs);
    const step = ((gridPos % 16) + 16) % 16;
    const errMs = Math.max(-40, Math.min(40, ms - gridPos * stepMs));
    timingSum[step] = (timingSum[step] ?? 0) + errMs;
    velSum[step] = (velSum[step] ?? 0) + ((velocities[i] ?? 100) / 100);
    counts[step] = (counts[step] ?? 0) + 1;
  }

  const stepTimingMs = timingSum.map((s, idx) => {
    const c = counts[idx] ?? 0;
    return c > 0 ? s / c : 0;
  });
  const stepVelScale = velSum.map((s, idx) => {
    const c = counts[idx] ?? 0;
    return c > 0 ? Math.max(0.5, Math.min(1.25, s / c)) : 1.0;
  });

  // Estimate MPC swing from average odd-step delay
  let oddSum = 0;
  let oddCnt = 0;
  for (let s = 1; s < 16; s += 2) {
    if ((counts[s] ?? 0) > 0) {
      oddSum += stepTimingMs[s] ?? 0;
      oddCnt += 1;
    }
  }
  const avgOdd = oddCnt > 0 ? oddSum / oddCnt : 0;
  const eighthMs = stepMs * 2;
  const swingPercent = Math.max(50, Math.min(75, ((stepMs + avgOdd) / eighthMs) * 100));

  return {
    id: `extracted_${Math.round(bpm)}`,
    nameEn: name,
    nameTh: name,
    swingPercent,
    stepTimingMs,
    stepVelScale,
  };
}

/**
 * GRV-03: Applies a GrooveTemplate to any track's NoteEvents with strength in [0, 1].
 */
export function applyGrooveToNotes(
  notes: readonly NoteEvent[],
  groove: GrooveTemplate,
  strength: number,
): NoteEvent[] {
  const s = Math.max(0, Math.min(1, strength));
  return notes.map((n) => {
    const step = Math.round(n.tick / TICKS_PER_16TH) % 16;
    const tOff = (groove.stepTimingMs[step] ?? 0) * s;
    const vScale = 1 + ((groove.stepVelScale[step] ?? 1) - 1) * s;
    return {
      ...n,
      microTimingMs: Math.max(-40, Math.min(40, n.microTimingMs + tOff)),
      velocity: Math.max(1, Math.min(127, Math.round(n.velocity * vScale))),
    };
  });
}

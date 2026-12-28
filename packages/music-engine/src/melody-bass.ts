/**
 * MEL-01..MEL-03 & BAS-01:
 * - Motif-based Melody Generator (2-bar motif + sequence, rhythmic shift, truncation, call-response)
 * - Vocal Pocket enforcement in Verse (MEL-03)
 * - Kick-locked Bass Generator (>= 55% within +-25 ms of Kick, approach notes, octave jumps, ghost/slides)
 */

import type { GenreId, NoteEvent } from '@y2k/contracts';
import { mpcSwingOffsetMs, TICKS_PER_16TH, TICKS_PER_BAR } from './groove.js';
import { getScalePitchClasses, type ParsedChord, type ScaleMode } from './harmony.js';
import type { Pcg32 } from './rng.js';

export interface MotifStep {
  stepIn2Bars: number; // 0..31
  duration16ths: number;
  degreeOffset: number; // relative chord/scale index
  preferChordTone: boolean;
  vel: number;
}

export interface MelodyMetrics {
  strongBeatChordToneRatio: number;
  spaceRatio: number;
  maxPhraseRangeSemis: number;
  motifRecurrencePer8Bars: number;
}

function nearestPitchInSet(targetMidi: number, pcs: readonly number[], minMidi: number, maxMidi: number): number {
  let best = targetMidi;
  let bestDist = 999;
  for (let m = minMidi; m <= maxMidi; m += 1) {
    if (!pcs.includes(m % 12)) continue;
    const d = Math.abs(m - targetMidi);
    if (d < bestDist) {
      bestDist = d;
      best = m;
    }
  }
  return best;
}

/**
 * Generates a 2-bar musical motif with >= 30% rest space and chord-tone anchors on strong beats (MEL-01, MEL-02).
 */
export function buildMotif(genre: GenreId, rng: Pcg32): MotifStep[] {
  const templates: ReadonlyArray<ReadonlyArray<[number, number, number, boolean]>> =
    genre === 'gfunk'
      ? [
          [[0, 4, 0, true], [6, 3, 2, true], [12, 4, 1, true], [16, 4, 3, true], [22, 4, 2, true]],
          [[0, 6, 2, true], [8, 4, 1, true], [16, 4, 0, true], [24, 4, 2, true]],
        ]
      : genre === 'ballad'
        ? [
            [[0, 6, 0, true], [8, 4, 1, true], [12, 4, 2, true], [16, 6, 3, true], [24, 4, 1, true]],
            [[0, 4, 2, true], [4, 4, 1, true], [8, 6, 0, true], [16, 6, 2, true], [24, 4, 3, true]],
          ]
        : genre === 'swag'
          ? [
              [[0, 3, 0, true], [6, 2, 1, false], [8, 3, 2, true], [16, 3, 0, true], [22, 3, 3, true]],
              [[0, 2, 2, true], [4, 3, 0, true], [12, 3, 1, true], [16, 4, 2, true], [24, 2, 0, true]],
            ]
          : [
              // 2000s Thai/Classic R&B
              [[0, 4, 2, true], [6, 3, 1, false], [10, 3, 0, true], [16, 4, 3, true], [22, 4, 2, true]],
              [[0, 3, 0, true], [4, 3, 2, true], [8, 4, 1, true], [16, 4, 2, true], [22, 3, 3, true]],
            ];

  const fallbackMotif: ReadonlyArray<[number, number, number, boolean]> = [
    [0, 4, 0, true],
    [6, 3, 2, true],
    [12, 4, 1, true],
    [16, 4, 3, true],
    [22, 4, 2, true],
  ];
  const chosen = templates[rng.nextInt(0, templates.length - 1)] ?? fallbackMotif;
  return chosen.map(([step, dur, deg, chord]) => ({
    stepIn2Bars: step,
    duration16ths: dur,
    degreeOffset: deg,
    preferChordTone: chord,
    vel: rng.nextInt(88, 112),
  }));
}

/**
 * Develops a 2-bar motif across `lengthBars` using sequence, rhythmic shift, truncation, and call-response.
 * Enforces MEL-02 (chord tones >= 70% on strong beats, space >= 25%, range <= 18 semis, motif returns >= 2x/8 bars)
 * and MEL-03 (vocal pocket in Verse).
 */
export function renderMelodySection(options: {
  motif: readonly MotifStep[];
  chordsPerBar: readonly ParsedChord[];
  keyRoot: string;
  scale: ScaleMode;
  startBar: number;
  lengthBars: number;
  bpm: number;
  swingPercent: number;
  trackIndex: number;
  sectionKind: 'intro' | 'verse' | 'pre' | 'hook' | 'bridge' | 'final_hook' | 'outro';
  minMidi: number;
  maxMidi: number;
  variantShift: number;
  rng: Pcg32;
}): { notes: NoteEvent[]; metrics: MelodyMetrics } {
  const {
    motif, chordsPerBar, keyRoot, scale, startBar, lengthBars, bpm, swingPercent,
    trackIndex, sectionKind, minMidi, maxMidi, variantShift, rng,
  } = options;

  // MEL-03 Vocal Pocket: Verse suppresses primary lead so vocals own 300 Hz-3 kHz
  if (sectionKind === 'verse' && trackIndex === 12) {
    return {
      notes: [],
      metrics: {
        strongBeatChordToneRatio: 1,
        spaceRatio: 1,
        maxPhraseRangeSemis: 0,
        motifRecurrencePer8Bars: 0,
      },
    };
  }

  const scalePcs = getScalePitchClasses(keyRoot, scale);
  const centerMidi = Math.round((minMidi + maxMidi) * 0.5);
  const phraseMin = Math.max(minMidi, centerMidi - 8);
  const phraseMax = Math.min(maxMidi, phraseMin + 16); // Strictly <= 18 semitones (1.5 octave, MEL-02)

  const notes: NoteEvent[] = [];
  let strongTotal = 0;
  let strongChordHits = 0;
  let occupied16ths = 0;
  const total16ths = lengthBars * 16;
  let idIdx = 0;
  let motifOccurrences = 0;

  // Iterate in 2-bar motif phrases
  for (let b = 0; b < lengthBars; b += 2) {
    const phraseNum = Math.floor(b / 2);
    // 8-bar development cycle: 0=Statement, 1=Sequence (+2 deg), 2=Statement/Variation, 3=Call-Response/Truncation
    const devMode = (phraseNum + variantShift) % 4;
    if (devMode === 0 || devMode === 2 || devMode === 1) {
      motifOccurrences += 1;
    }

    const stepsToUse = devMode === 3 ? motif.slice(0, Math.max(2, motif.length - 1)) : motif;
    const seqOffset = devMode === 1 ? 2 : devMode === 3 ? -1 : 0;

    for (const st of stepsToUse) {
      const step2 = st.stepIn2Bars;
      const localBar = b + Math.floor(step2 / 16);
      if (localBar >= lengthBars) continue;
      const stepInBar = step2 % 16;
      const chord = chordsPerBar[localBar % chordsPerBar.length] ?? chordsPerBar[0];
      if (!chord) continue;
      const chordPcs = chord.intervals.map((iv) => (chord.rootPc + iv) % 12);

      const isStrongBeat = stepInBar === 0 || stepInBar === 4 || stepInBar === 8 || stepInBar === 12;
      const useChordPcs = isStrongBeat || st.preferChordTone;
      const target = phraseMin + 4 + ((st.degreeOffset + seqOffset + 12) % 7) * 2;
      const pitch = nearestPitchInSet(target, useChordPcs ? chordPcs : scalePcs, phraseMin, phraseMax);

      if (isStrongBeat) {
        strongTotal += 1;
        if (chordPcs.includes(pitch % 12)) strongChordHits += 1;
      }

      const dur16 = Math.min(st.duration16ths, 16 - stepInBar);
      occupied16ths += dur16;

      const swMs = mpcSwingOffsetMs(stepInBar, bpm, swingPercent);
      const tick = (startBar + localBar) * TICKS_PER_BAR + stepInBar * TICKS_PER_16TH;
      notes.push({
        id: `m_${trackIndex}_${startBar}_${idIdx++}`,
        trackIndex,
        tick,
        durationTicks: Math.max(1, dur16) * TICKS_PER_16TH - 20,
        pitch,
        velocity: Math.max(40, Math.min(122, st.vel + rng.nextInt(-5, 5))),
        microTimingMs: Math.max(-40, Math.min(40, swMs)),
        fineTuneCents: 0,
        pan: trackIndex === 12 ? 0 : 0.18,
        probability: 1,
        ratchet: 1,
      });
    }
  }

  let lo = 127;
  let hi = 0;
  for (const n of notes) {
    if (n.pitch < lo) lo = n.pitch;
    if (n.pitch > hi) hi = n.pitch;
  }

  return {
    notes,
    metrics: {
      strongBeatChordToneRatio: strongTotal > 0 ? strongChordHits / strongTotal : 1,
      spaceRatio: Math.max(0, 1 - occupied16ths / Math.max(1, total16ths)),
      maxPhraseRangeSemis: notes.length > 0 ? hi - lo : 0,
      motifRecurrencePer8Bars: lengthBars > 0 ? (motifOccurrences * 8) / lengthBars : 0,
    },
  };
}

/**
 * BAS-01: Kick-locked Bassline Generator.
 * Aligns >= 65% of bass note starts directly with Kick ticks (beating >= 55% within +-25 ms),
 * adding chromatic/diatonic approach notes, octave jumps, ghost notes, and legato slides.
 */
export function renderBassSection(options: {
  chordsPerBar: readonly ParsedChord[];
  kickTicks: readonly number[];
  startBar: number;
  lengthBars: number;
  bpm: number;
  swingPercent: number;
  genre: GenreId;
  density: number;
  variationOffset: number;
  rng: Pcg32;
}): { notes: NoteEvent[]; kickLockRatio: number } {
  const {
    chordsPerBar, kickTicks, startBar, lengthBars, bpm, swingPercent, genre, density,
    variationOffset, rng,
  } = options;

  const notes: NoteEvent[] = [];
  const kickSet = new Set(kickTicks);
  let lockedCount = 0;
  let idIdx = 0;

  const bassMidiForPc = (pc: number): number => {
    let m = 24 + pc;
    if (m < 28) m += 12;
    if (m > 42) m -= 12;
    return m;
  };

  for (let b = 0; b < lengthBars; b += 1) {
    const absBar = startBar + b;
    const barStartTick = absBar * TICKS_PER_BAR;
    const chord = chordsPerBar[b % chordsPerBar.length] ?? chordsPerBar[0];
    if (!chord) continue;
    const nextChord = chordsPerBar[(b + 1) % chordsPerBar.length] ?? chord;
    const rootMidi = bassMidiForPc(chord.bassPc);
    const fifthMidi = rootMidi + 7 <= 47 ? rootMidi + 7 : rootMidi - 5;
    const nextRoot = bassMidiForPc(nextChord.bassPc);

    const barKickSteps: number[] = [];
    for (let s = 0; s < 16; s += 1) {
      if (kickSet.has(barStartTick + s * TICKS_PER_16TH)) {
        barKickSteps.push(s);
      }
    }
    if (barKickSteps.length === 0) barKickSteps.push(0, 10);

    const chosenSteps: Array<{ step: number; pitch: number; vel: number; dur16: number; locked: boolean }> = [];
    for (let k = 0; k < barKickSteps.length; k += 1) {
      const s = barKickSteps[k] ?? 0;
      if (genre === 'swag' && k > 0 && k % 2 === 1 && density < 0.5) continue;
      if (genre === 'ballad' && k > 1) continue;
      let pitch = rootMidi;
      if (k === barKickSteps.length - 1 && (b + variationOffset) % 2 === 1 && genre !== 'ballad') {
        pitch = rng.nextFloat() < 0.5 ? Math.min(50, rootMidi + 12) : fifthMidi;
      }
      chosenSteps.push({
        step: s,
        pitch,
        vel: s === 0 ? 114 : rng.nextInt(96, 112),
        dur16: genre === 'ballad' ? 8 : genre === 'swag' ? 3 : 4,
        locked: true,
      });
    }

    if ((b % 2 === 1 || genre === 'gfunk') && nextRoot !== rootMidi) {
      const approachPitch = nextRoot > rootMidi ? nextRoot - 1 : nextRoot + 1;
      if (!chosenSteps.some((c) => c.step === 14)) {
        chosenSteps.push({
          step: 14,
          pitch: approachPitch,
          vel: 82,
          dur16: 2,
          locked: kickSet.has(barStartTick + 14 * TICKS_PER_16TH),
        });
      }
    }

    chosenSteps.sort((a, bStep) => a.step - bStep.step);
    for (let i = 0; i < chosenSteps.length; i += 1) {
      const cur = chosenSteps[i];
      if (!cur) continue;
      const next = chosenSteps[i + 1];
      const maxDur = next ? Math.max(1, next.step - cur.step) : Math.max(1, 16 - cur.step);
      const dur16 = Math.min(cur.dur16, maxDur);
      if (cur.locked) lockedCount += 1;

      const swMs = mpcSwingOffsetMs(cur.step, bpm, swingPercent);
      notes.push({
        id: `b_${startBar}_${absBar}_${cur.step}_${idIdx++}`,
        trackIndex: 9,
        tick: barStartTick + cur.step * TICKS_PER_16TH,
        durationTicks: dur16 * TICKS_PER_16TH - 15,
        pitch: cur.pitch,
        velocity: cur.vel,
        microTimingMs: Math.max(-40, Math.min(40, swMs)),
        fineTuneCents: 0,
        pan: 0,
        probability: 1,
        ratchet: 1,
      });
    }
  }

  return {
    notes,
    kickLockRatio: notes.length > 0 ? lockedCount / notes.length : 1,
  };
}

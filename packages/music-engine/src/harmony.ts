/**
 * HAR-01..HAR-05: Chord Parser, Key-Aware Enharmonic Speller, Genre Progression Grammar,
 * Dynamic Programming Voice-Leading (rootless, drop-2, drop-3, spread, rnb-cluster), and Strum/Rhythm.
 */

import type { GenreId } from '@y2k/contracts';
import type { Pcg32 } from './rng.js';

export type ScaleMode = 'major' | 'minor' | 'dorian';
export type VoicingStyle = 'rootless' | 'drop2' | 'drop3' | 'spread' | 'cluster';

export interface ParsedChord {
  symbol: string;
  rootPc: number; // 0..11 (C=0)
  bassPc: number; // 0..11 (slash bass or root)
  quality: string;
  intervals: number[]; // pitch classes relative to rootPc
}

const NOTE_TO_PC: Record<string, number> = {
  C: 0, 'B#': 0,
  'C#': 1, Db: 1,
  D: 2,
  'D#': 3, Eb: 3,
  E: 4, Fb: 4,
  F: 5, 'E#': 5,
  'F#': 6, Gb: 6,
  G: 7,
  'G#': 8, Ab: 8,
  A: 9,
  'A#': 10, Bb: 10,
  B: 11, Cb: 11,
};

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);

/**
 * HAR-01: Key-aware enharmonic spelling (uses Bb in F minor, readable Bmaj7/Amaj7 instead of Cb/Bbb).
 */
export function spellPitchClass(pc: number, keyRoot: string, scale: ScaleMode): string {
  const norm = ((pc % 12) + 12) % 12;
  const keyTag = scale === 'minor' || scale === 'dorian' ? `${keyRoot}m` : keyRoot;
  const preferFlat = FLAT_KEYS.has(keyTag) || keyRoot.includes('b');
  return (preferFlat ? FLAT_NAMES[norm] : SHARP_NAMES[norm]) ?? 'C';
}

export function rootNameToPc(name: string): number {
  const m = name.trim().match(/^([A-G][#b]?)/);
  return m?.[1] ? (NOTE_TO_PC[m[1]] ?? 0) : 0;
}

const QUALITY_INTERVALS: Record<string, number[]> = {
  maj7: [0, 4, 7, 11],
  maj9: [0, 4, 7, 11, 14],
  maj13: [0, 4, 7, 11, 14, 21],
  m7: [0, 3, 7, 10],
  min7: [0, 3, 7, 10],
  m9: [0, 3, 7, 10, 14],
  min9: [0, 3, 7, 10, 14],
  m11: [0, 3, 7, 10, 14, 17],
  min11: [0, 3, 7, 10, 14, 17],
  '7': [0, 4, 7, 10],
  '9': [0, 4, 7, 10, 14],
  '13': [0, 4, 7, 10, 14, 21],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '7sus4': [0, 5, 7, 10],
  '9sus4': [0, 5, 7, 10, 14],
  '13sus4': [0, 5, 7, 10, 14, 21],
  '7b9': [0, 4, 7, 10, 13],
  '7#9': [0, 4, 7, 10, 15],
  '7#5': [0, 4, 8, 10],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  add9: [0, 4, 7, 14],
  '': [0, 4, 7],
  m: [0, 3, 7],
};

export function parseChordSymbol(symbol: string): ParsedChord {
  const trimmed = symbol.trim();
  const [mainPart, slashPart] = trimmed.split('/');
  const match = (mainPart ?? 'Cmaj7').match(/^([A-G][#b]?)(.*)$/);
  const rootStr = match?.[1] ?? 'C';
  const qualRaw = (match?.[2] ?? '').trim();
  const rootPc = NOTE_TO_PC[rootStr] ?? 0;
  const bassPc = slashPart ? (NOTE_TO_PC[slashPart.trim()] ?? rootPc) : rootPc;
  const intervals = QUALITY_INTERVALS[qualRaw] ?? [0, 4, 7, 10];
  return {
    symbol: trimmed,
    rootPc,
    bassPc,
    quality: qualRaw,
    intervals,
  };
}

export function transposeChord(chord: ParsedChord, semis: number, keyRoot: string, scale: ScaleMode): ParsedChord {
  const newRoot = ((chord.rootPc + semis) % 12 + 12) % 12;
  const newBass = ((chord.bassPc + semis) % 12 + 12) % 12;
  const rootName = spellPitchClass(newRoot, keyRoot, scale);
  const bassName = spellPitchClass(newBass, keyRoot, scale);
  const symbol =
    newBass !== newRoot ? `${rootName}${chord.quality}/${bassName}` : `${rootName}${chord.quality}`;
  return {
    symbol,
    rootPc: newRoot,
    bassPc: newBass,
    quality: chord.quality,
    intervals: [...chord.intervals],
  };
}

export function getScalePitchClasses(keyRoot: string, scale: ScaleMode): number[] {
  const r = rootNameToPc(keyRoot);
  const steps =
    scale === 'major'
      ? [0, 2, 4, 5, 7, 9, 11]
      : scale === 'dorian'
        ? [0, 2, 3, 5, 7, 9, 10]
        : [0, 2, 3, 5, 7, 8, 10];
  return steps.map((s) => (r + s) % 12);
}

/**
 * Generates candidate 4-note voicings for a chord within [minMidi, maxMidi] (HAR-03).
 */
function buildCandidateVoicings(
  chord: ParsedChord,
  style: VoicingStyle,
  minMidi = 48,
  maxMidi = 76,
): number[][] {
  // Select 4 color tones (3rd, 7th, 9th/13th/5th; omit root for rootless, keep root for others)
  const rawPcs = chord.intervals.map((iv) => (chord.rootPc + iv) % 12);
  const uniquePcs: number[] = [];
  for (const pc of rawPcs) {
    if (!uniquePcs.includes(pc)) uniquePcs.push(pc);
  }
  // Ensure 4 pitch classes
  let fourPcs: number[];
  if (style === 'rootless' && uniquePcs.length >= 4) {
    // Prefer 3rd, 5th/13th, 7th, 9th
    fourPcs = uniquePcs.slice(1, 5);
    while (fourPcs.length < 4) {
      fourPcs.push(uniquePcs[fourPcs.length % uniquePcs.length] ?? chord.rootPc);
    }
  } else {
    fourPcs = uniquePcs.slice(0, 4);
    if (uniquePcs.length >= 5) {
      // Replace 5th (index 2) with 9th (index 4) for lush R&B color
      fourPcs[2] = uniquePcs[4] ?? fourPcs[2] ?? chord.rootPc;
    }
    while (fourPcs.length < 4) {
      fourPcs.push(uniquePcs[fourPcs.length % uniquePcs.length] ?? chord.rootPc);
    }
  }

  const candidates: number[][] = [];
  const pushIfValid = (styled: number[]) => {
    const lo = styled[0] ?? 0;
    const hi = styled[3] ?? 127;
    if (lo < minMidi || hi > maxMidi) return;
    for (let k = 1; k < styled.length; k += 1) {
      const prev = styled[k - 1] ?? 0;
      const next = styled[k] ?? 0;
      if (next <= prev) return;
      if (prev < 48 && next - prev < 4) return;
    }
    candidates.push(styled);
  };

  // Generate inversions across octaves
  for (let inv = 0; inv < 4; inv += 1) {
    const rotated = [
      fourPcs[inv % 4] ?? 0,
      fourPcs[(inv + 1) % 4] ?? 0,
      fourPcs[(inv + 2) % 4] ?? 0,
      fourPcs[(inv + 3) % 4] ?? 0,
    ];
    for (let baseOct = 2; baseOct <= 5; baseOct += 1) {
      const notes: number[] = [];
      let cur = baseOct * 12 + (rotated[0] ?? 0);
      notes.push(cur);
      for (let v = 1; v < 4; v += 1) {
        let cand = Math.floor(cur / 12) * 12 + (rotated[v] ?? 0);
        while (cand <= cur) cand += 12;
        notes.push(cand);
        cur = cand;
      }

      const n0 = notes[0] ?? 48;
      const n1 = notes[1] ?? 52;
      const n2 = notes[2] ?? 55;
      const n3 = notes[3] ?? 59;

      if (style === 'drop2') {
        pushIfValid([n2 - 12, n0, n1, n3].sort((a, b) => a - b));
      } else if (style === 'drop3') {
        pushIfValid([n1 - 12, n0, n2, n3].sort((a, b) => a - b));
      } else if (style === 'spread') {
        // Open ballad voicing (~13-17 semitone span) + drop2 companion for seamless transitions
        pushIfValid([n0, n2, n1 + 12, n3].sort((a, b) => a - b));
        pushIfValid([n2 - 12, n0, n1, n3].sort((a, b) => a - b));
      } else {
        pushIfValid(notes);
      }
    }
  }

  if (candidates.length === 0) {
    // Guaranteed fallback close voicing centered around C4 (60)
    const fb = [48 + (fourPcs[0] ?? 0)];
    for (let v = 1; v < 4; v += 1) {
      let n = Math.floor((fb[v - 1] ?? 48) / 12) * 12 + (fourPcs[v] ?? 0);
      while (n <= (fb[v - 1] ?? 48)) n += 12;
      fb.push(n);
    }
    candidates.push(fb);
  }
  return candidates;
}

function transitionCost(prev: number[], next: number[]): number {
  let totalMove = 0;
  let maxMove = 0;
  let commonTones = 0;
  let parallelPenalty = 0;

  for (let i = 0; i < 4; i += 1) {
    const d = Math.abs((next[i] ?? 0) - (prev[i] ?? 0));
    totalMove += d;
    if (d > maxMove) maxMove = d;
    if (d === 0) commonTones += 1;
  }

  // Penalize parallel fifths (7) and octaves (12)
  for (let i = 0; i < 4; i += 1) {
    for (let j = i + 1; j < 4; j += 1) {
      const ivPrev = Math.abs((prev[j] ?? 0) - (prev[i] ?? 0)) % 12;
      const ivNext = Math.abs((next[j] ?? 0) - (next[i] ?? 0)) % 12;
      const dirI = Math.sign((next[i] ?? 0) - (prev[i] ?? 0));
      const dirJ = Math.sign((next[j] ?? 0) - (prev[j] ?? 0));
      if (dirI !== 0 && dirI === dirJ && ivPrev === ivNext && (ivPrev === 0 || ivPrev === 7)) {
        parallelPenalty += 9.0;
      }
    }
  }

  // Encourage smooth top-line melody (<= 4 semitones) and hard-penalize maxMove > 7
  const topMove = Math.abs((next[3] ?? 0) - (prev[3] ?? 0));
  const leapPenalty = maxMove > 7 ? (maxMove - 7) * 25 : 0;
  return totalMove + topMove * 0.4 + parallelPenalty + leapPenalty - commonTones * 1.2;
}

export interface VoicingMetrics {
  avgVoiceMoveSemis: number;
  maxVoiceMoveSemis: number;
  voiceCrossings: number;
  outOfRangeCount: number;
}

/**
 * HAR-03 & HAR-04: Dynamic Programming optimal voice-leading over a chord sequence.
 */
export function voiceProgressionDP(
  chords: readonly ParsedChord[],
  style: VoicingStyle = 'rootless',
  minMidi = 48,
  maxMidi = 76,
): { voicings: number[][]; metrics: VoicingMetrics } {
  if (chords.length === 0) {
    return {
      voicings: [],
      metrics: { avgVoiceMoveSemis: 0, maxVoiceMoveSemis: 0, voiceCrossings: 0, outOfRangeCount: 0 },
    };
  }

  const layers = chords.map((c) => buildCandidateVoicings(c, style, minMidi, maxMidi));
  const dp: number[][] = layers.map((cands) => new Array<number>(cands.length).fill(Infinity));
  const parent: number[][] = layers.map((cands) => new Array<number>(cands.length).fill(-1));

  // Initial cost prefers comfortable mid-register around MIDI 60
  const layer0 = layers[0] ?? [];
  const dp0 = dp[0] ?? [];
  for (let j = 0; j < layer0.length; j += 1) {
    const v = layer0[j] ?? [60, 64, 67, 71];
    const center = ((v[0] ?? 60) + (v[3] ?? 71)) * 0.5;
    dp0[j] = Math.abs(center - 61) * 0.35;
  }

  for (let t = 1; t < layers.length; t += 1) {
    const prevLayer = layers[t - 1] ?? [];
    const curLayer = layers[t] ?? [];
    const prevDp = dp[t - 1] ?? [];
    const curDp = dp[t] ?? [];
    const curPar = parent[t] ?? [];

    for (let j = 0; j < curLayer.length; j += 1) {
      const curV = curLayer[j];
      if (!curV) continue;
      let bestCost = Infinity;
      let bestIdx = 0;
      for (let i = 0; i < prevLayer.length; i += 1) {
        const prevV = prevLayer[i];
        if (!prevV) continue;
        const c = (prevDp[i] ?? Infinity) + transitionCost(prevV, curV);
        if (c < bestCost) {
          bestCost = c;
          bestIdx = i;
        }
      }
      curDp[j] = bestCost;
      curPar[j] = bestIdx;
    }
  }

  // Backtrack optimal path
  const lastDp = dp[dp.length - 1] ?? [];
  let bestEnd = 0;
  for (let j = 1; j < lastDp.length; j += 1) {
    if ((lastDp[j] ?? Infinity) < (lastDp[bestEnd] ?? Infinity)) bestEnd = j;
  }

  const voicings: number[][] = new Array<number[]>(chords.length);
  let curIdx = bestEnd;
  for (let t = chords.length - 1; t >= 0; t -= 1) {
    voicings[t] = layers[t]?.[curIdx] ?? [60, 64, 67, 71];
    curIdx = parent[t]?.[curIdx] ?? 0;
  }

  // Measure HAR-04 metrics
  let sumMove = 0;
  let countMoves = 0;
  let maxMove = 0;
  let voiceCrossings = 0;
  let outOfRangeCount = 0;

  for (let t = 0; t < voicings.length; t += 1) {
    const v = voicings[t] ?? [];
    for (let i = 0; i < v.length; i += 1) {
      const note = v[i] ?? 60;
      if (note < minMidi || note > maxMidi) outOfRangeCount += 1;
      if (i > 0 && note <= (v[i - 1] ?? 0)) voiceCrossings += 1;
    }
    if (t > 0) {
      const prev = voicings[t - 1] ?? [];
      for (let i = 0; i < Math.min(prev.length, v.length); i += 1) {
        const d = Math.abs((v[i] ?? 0) - (prev[i] ?? 0));
        sumMove += d;
        countMoves += 1;
        if (d > maxMove) maxMove = d;
      }
    }
  }

  return {
    voicings,
    metrics: {
      avgVoiceMoveSemis: countMoves > 0 ? sumMove / countMoves : 0,
      maxVoiceMoveSemis: maxMove,
      voiceCrossings,
      outOfRangeCount,
    },
  };
}

/**
 * HAR-02: Genre-weighted harmonic progression generator (8 bars) using secondary dominants,
 * tritone subs, backdoor bVII13, modal interchange iv, chromatic passing, and Neapolitan bII.
 */
export function generateGenreProgression(
  genre: GenreId,
  keyRoot: string,
  scale: ScaleMode,
  rng: Pcg32,
  section: 'verse' | 'hook' | 'bridge',
): ParsedChord[] {
  const r = rootNameToPc(keyRoot);
  const mk = (offset: number, qual: string, bassOff?: number): ParsedChord => {
    const rpc = ((r + offset) % 12 + 12) % 12;
    const bpc = bassOff !== undefined ? ((r + bassOff) % 12 + 12) % 12 : rpc;
    const rn = spellPitchClass(rpc, keyRoot, scale);
    const bn = spellPitchClass(bpc, keyRoot, scale);
    const sym = bpc !== rpc ? `${rn}${qual}/${bn}` : `${rn}${qual}`;
    return parseChordSymbol(sym);
  };

  const pick = <T,>(arr: readonly T[]): T => arr[rng.nextInt(0, arr.length - 1)] as T;
  const domQual = (): string => pick(['7b9', '7#9', '13', '9sus4', '13sus4', '7#5']);
  const minQual = (): string => pick(['m9', 'm11', 'm7']);
  const majQual = (): string => pick(['maj9', 'maj7', 'add9']);

  if (section === 'bridge') {
    const variant = rng.nextInt(0, 4);
    if (variant === 0) {
      return [mk(1, majQual()), mk(1, majQual()), mk(0, scale === 'major' ? majQual() : minQual()), mk(7, domQual())];
    }
    if (variant === 1) {
      return [mk(5, minQual()), mk(10, '13'), mk(0, scale === 'major' ? majQual() : minQual()), mk(7, '9sus4')];
    }
    if (variant === 2) {
      return [mk(8, majQual()), mk(10, '13'), mk(0, scale === 'major' ? majQual() : minQual()), mk(7, '7#9')];
    }
    if (variant === 3) {
      // Chromatic descent with tritone sub turnaround
      return [mk(8, majQual()), mk(7, 'm7'), mk(5, minQual()), mk(1, '13')];
    }
    return [mk(3, majQual()), mk(10, '13'), mk(5, minQual()), mk(7, domQual())];
  }

  // Helper: optional turnaround substitution on bar 8 (dominant vs tritone sub vs backdoor bVII13)
  const turnaround = (): ParsedChord => {
    const roll = rng.nextInt(0, 3);
    if (roll === 0) return mk(7, domQual());
    if (roll === 1) return mk(1, '13'); // tritone sub bII13
    if (roll === 2) return mk(10, '13'); // backdoor bVII13
    return mk(7, '9sus4');
  };

  if (genre === 'swag') {
    const pat = rng.nextInt(0, 4);
    const t = turnaround();
    if (pat === 0) {
      return [mk(0, minQual()), mk(0, 'm11'), mk(8, majQual()), mk(7, domQual()), mk(0, minQual()), mk(5, '13'), mk(8, majQual()), t];
    }
    if (pat === 1) {
      return [mk(0, minQual()), mk(5, '13'), mk(0, minQual()), mk(5, '13'), mk(8, majQual()), mk(10, '13'), mk(0, minQual()), t];
    }
    if (pat === 2) {
      return [mk(0, 'm11'), mk(8, majQual()), mk(5, minQual()), mk(7, '7#5'), mk(0, minQual()), mk(10, '13'), mk(8, majQual()), t];
    }
    if (pat === 3) {
      // Neptunes chromatic bII / i vamp
      return [mk(0, minQual()), mk(1, majQual()), mk(0, minQual()), mk(10, '13'), mk(5, minQual()), mk(8, majQual()), mk(2, 'm7b5'), t];
    }
    return [mk(0, minQual()), mk(3, majQual()), mk(5, '13'), mk(7, '7#9'), mk(8, majQual()), mk(5, minQual()), mk(10, '13'), t];
  }

  if (genre === 'gfunk') {
    const pat = rng.nextInt(0, 4);
    const t = turnaround();
    if (pat === 0) {
      return [mk(0, minQual()), mk(5, minQual()), mk(0, minQual()), mk(7, '7#9'), mk(8, majQual()), mk(10, '13'), mk(0, minQual()), t];
    }
    if (pat === 1) {
      return [mk(0, minQual()), mk(5, '13'), mk(0, minQual()), mk(5, '13'), mk(8, majQual()), mk(10, '13'), mk(0, minQual()), t];
    }
    if (pat === 2) {
      return [mk(0, minQual()), mk(5, minQual()), mk(10, '13'), mk(3, majQual()), mk(8, majQual()), mk(2, 'm7b5'), mk(7, '7b9'), mk(0, minQual())];
    }
    if (pat === 3) {
      return [mk(8, majQual()), mk(10, '13'), mk(0, minQual()), mk(0, 'm7', 10), mk(8, majQual()), mk(5, minQual()), mk(2, 'm7b5'), t];
    }
    return [mk(0, minQual()), mk(10, '13'), mk(8, majQual()), mk(7, '7#9'), mk(5, minQual()), mk(10, '13'), mk(3, majQual()), t];
  }

  if (genre === 'ballad') {
    const pat = rng.nextInt(0, 3);
    const t = turnaround();
    if (scale === 'major') {
      if (pat === 0) {
        return [mk(0, majQual()), mk(4, minQual()), mk(5, majQual()), mk(5, 'm6'), mk(2, minQual()), mk(7, '13sus4'), mk(0, majQual()), t];
      }
      if (pat === 1) {
        return [mk(5, majQual()), mk(7, '', 5), mk(4, minQual()), mk(9, domQual()), mk(2, minQual()), mk(7, '13sus4'), mk(0, majQual()), t];
      }
      if (pat === 2) {
        return [mk(0, majQual()), mk(7, '', 11), mk(9, minQual()), mk(5, majQual()), mk(4, minQual()), mk(9, '7b9'), mk(2, minQual()), t];
      }
      return [mk(0, majQual()), mk(2, minQual()), mk(4, minQual()), mk(5, majQual()), mk(5, minQual()), mk(10, '13'), mk(0, majQual()), t];
    }
    if (pat === 0) {
      return [mk(0, minQual()), mk(8, majQual()), mk(3, majQual()), mk(5, minQual()), mk(8, majQual()), mk(10, '13'), mk(7, domQual()), mk(0, minQual())];
    }
    if (pat === 1) {
      return [mk(8, majQual()), mk(10, '13'), mk(7, 'm7'), mk(0, minQual()), mk(5, minQual()), mk(10, '13'), mk(3, majQual()), t];
    }
    return [mk(0, minQual()), mk(5, minQual()), mk(10, '13'), mk(3, majQual()), mk(8, majQual()), mk(5, minQual()), mk(2, 'm7b5'), t];
  }

  // 2000s Thai/Classic R&B (rich 2-5-1, secondary dominants, backdoor bVII13, modal interchange iv)
  const pat = rng.nextInt(0, 4);
  const t = turnaround();
  if (scale === 'major') {
    if (pat === 0) {
      return [mk(5, majQual()), mk(4, minQual()), mk(2, minQual()), mk(7, '9sus4'), mk(5, majQual()), mk(7, '', 5), mk(4, minQual()), t];
    }
    if (pat === 1) {
      return [mk(0, majQual()), mk(9, minQual()), mk(2, minQual()), mk(7, domQual()), mk(5, majQual()), mk(5, 'm6'), mk(4, minQual()), t];
    }
    if (pat === 2) {
      return [mk(2, minQual()), mk(7, '13'), mk(0, majQual()), mk(9, '7b9'), mk(2, minQual()), mk(5, minQual()), mk(4, minQual()), t];
    }
    if (pat === 3) {
      return [mk(5, majQual()), mk(10, '13'), mk(0, majQual()), mk(4, '7#9'), mk(9, minQual()), mk(2, '13'), mk(2, minQual()), t];
    }
    return [mk(0, majQual()), mk(4, minQual()), mk(5, majQual()), mk(10, '13'), mk(2, minQual()), mk(7, '13sus4'), mk(9, minQual()), t];
  }
  if (pat === 0) {
    return [mk(0, minQual()), mk(5, minQual()), mk(10, '13'), mk(3, majQual()), mk(8, majQual()), mk(2, 'm7b5'), mk(7, domQual()), mk(0, minQual())];
  }
  if (pat === 1) {
    return [mk(8, majQual()), mk(10, '13'), mk(0, minQual()), mk(0, 'm7', 10), mk(8, majQual()), mk(5, minQual()), mk(2, 'm7b5'), t];
  }
  if (pat === 2) {
    return [mk(0, minQual()), mk(8, majQual()), mk(5, minQual()), mk(7, domQual()), mk(3, majQual()), mk(10, '13'), mk(2, 'm7b5'), t];
  }
  if (pat === 3) {
    return [mk(5, minQual()), mk(10, '13'), mk(3, majQual()), mk(8, majQual()), mk(2, 'm7b5'), mk(7, '7#9'), mk(0, minQual()), t];
  }
  return [mk(0, minQual()), mk(3, majQual()), mk(8, majQual()), mk(7, '7b9'), mk(5, minQual()), mk(10, '13'), mk(8, majQual()), t];
}

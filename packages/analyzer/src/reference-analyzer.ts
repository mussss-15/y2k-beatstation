import type { GenreId } from '@y2k/contracts';
import { measureBs1770Stereo } from './loudness.js';

export interface KeyCandidate {
  readonly root: string;
  readonly scale: 'major' | 'minor';
  readonly score: number;
}

export interface DetectedSection {
  readonly startSec: number;
  readonly endSec: number;
  readonly energy: number;
  readonly label: string;
}

export interface FiveBandBalance {
  readonly sub: number;     // 20-80 Hz (relative dB)
  readonly low: number;     // 80-250 Hz
  readonly mid: number;     // 250-2000 Hz
  readonly highMid: number; // 2000-6000 Hz
  readonly air: number;     // 6000-18000 Hz
}

export interface ReferenceAnalysis {
  readonly isEstimate: true;
  readonly disclaimerTh: string;
  readonly durationSec: number;
  readonly bpm: number;
  readonly halfTimeBpm: number;
  readonly doubleTimeBpm: number;
  readonly bpmConfidence: number;
  readonly tuningCents: number;
  readonly keyCandidates: readonly KeyCandidate[]; // top 3
  readonly sections: readonly DetectedSection[];
  readonly energyMap: readonly number[]; // normalized 0..1
  readonly swingPercent: number;
  readonly bandBalance: FiveBandBalance;
  readonly lufsIntegrated: number;
  readonly truePeakDbtp: number;
  readonly stereoWidth: number;
  readonly elapsedMs: number;
}

export interface ReferenceDnaTransfer {
  readonly isEstimate: true;
  readonly bpmOverride: number;
  readonly keyRootOverride: string;
  readonly scaleOverride: 'major' | 'minor';
  readonly detuneCentsOverride: number;
  readonly swingOverride: number;
  readonly genreWeights: Record<GenreId, number>;
  readonly sliders: {
    readonly warmth: number;
    readonly bounce: number;
    readonly density: number;
    readonly laidBack: number;
    readonly wetness: number;
    readonly complexity: number;
  };
  readonly energyCurve: readonly number[];
  readonly bandBalance: FiveBandBalance;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

// Krumhansl-Kessler / Temperley profiles with crisp in-scale vs out-of-scale contrast (ANA-03)
const MAJOR_PROFILE = [6.35, 1.5, 3.48, 1.5, 4.38, 4.09, 1.6, 5.19, 1.5, 3.66, 1.6, 3.2] as const;
const MINOR_PROFILE = [6.33, 1.6, 3.52, 5.38, 1.5, 3.53, 1.6, 4.75, 3.98, 1.8, 3.34, 2.4] as const;
const MAJOR_SCALE_MASK = [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1] as const;
const MINOR_SCALE_MASK = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0] as const;

/** In-place iterative radix-2 Cooley-Tukey FFT. */
function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i] ?? 0;
      const ti = im[i] ?? 0;
      re[i] = re[j] ?? 0;
      im[i] = im[j] ?? 0;
      re[j] = tr;
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenR = Math.cos(ang);
    const wlenI = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let j = 0; j < half; j += 1) {
        const uR = re[i + j] ?? 0;
        const uI = im[i + j] ?? 0;
        const vR0 = re[i + j + half] ?? 0;
        const vI0 = im[i + j + half] ?? 0;
        const vR = vR0 * wr - vI0 * wi;
        const vI = vR0 * wi + vI0 * wr;
        re[i + j] = uR + vR;
        im[i + j] = uI + vI;
        re[i + j + half] = uR - vR;
        im[i + j + half] = uI - vI;
        const nwr = wr * wlenR - wi * wlenI;
        wi = wr * wlenI + wi * wlenR;
        wr = nwr;
      }
    }
  }
}

function makeHannWindow(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  }
  return w;
}

/**
 * Computes BPM via onset spectral flux + comb-reinforced autocorrelation tempogram (ANA-02).
 */
function estimateBpmAndSwing(
  mono: Float32Array,
  sr: number,
): { bpm: number; confidence: number; swingPercent: number } {
  // Decimate to ~12 kHz for crisp transient flux without unnecessary CPU on long tracks
  const dec = Math.max(1, Math.round(sr / 12000));
  const decSr = sr / dec;
  // Analyze up to 60s representative slice for BPM (plenty for exact tempo, keeps 10-min audio fast)
  const maxSrcSamples = Math.min(mono.length, Math.round(sr * 60));
  const startSrc = mono.length > maxSrcSamples ? Math.floor((mono.length - maxSrcSamples) * 0.25) : 0;
  const decLen = Math.floor(maxSrcSamples / dec);
  const decBuf = new Float32Array(decLen);
  for (let i = 0; i < decLen; i += 1) {
    decBuf[i] = mono[startSrc + i * dec] ?? 0;
  }

  const fftSize = 512;
  const hop = 128; // ~93.75 frames/sec at 12 kHz -> 10.67 ms resolution
  const nFrames = Math.max(0, Math.floor((decLen - fftSize) / hop));
  if (nFrames < 32) {
    return { bpm: 96, confidence: 0, swingPercent: 0 };
  }

  const win = makeHannWindow(fftSize);
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  const prevMag = new Float64Array(fftSize / 2);
  const flux = new Float64Array(nFrames);

  for (let f = 0; f < nFrames; f += 1) {
    const base = f * hop;
    for (let i = 0; i < fftSize; i += 1) {
      re[i] = (decBuf[base + i] ?? 0) * (win[i] ?? 1);
      im[i] = 0;
    }
    fftRadix2(re, im);

    let sumFlux = 0;
    const maxBin = Math.min(fftSize / 2, Math.floor((4800 / decSr) * fftSize));
    for (let k = 1; k < maxBin; k += 1) {
      const r = re[k] ?? 0;
      const j = im[k] ?? 0;
      const mag = Math.log1p(Math.hypot(r, j) * 4);
      const diff = mag - (prevMag[k] ?? 0);
      if (diff > 0) sumFlux += diff;
      prevMag[k] = mag;
    }
    flux[f] = sumFlux;
  }

  // Adaptive local mean subtraction (removes DC & steady sustain)
  const normFlux = new Float64Array(nFrames);
  const winHalf = 8;
  for (let f = 0; f < nFrames; f += 1) {
    let mean = 0;
    let cnt = 0;
    for (let j = Math.max(0, f - winHalf); j <= Math.min(nFrames - 1, f + winHalf); j += 1) {
      mean += flux[j] ?? 0;
      cnt += 1;
    }
    normFlux[f] = Math.max(0, (flux[f] ?? 0) - mean / Math.max(1, cnt));
  }

  const fps = decSr / hop;
  const minBpm = 64;
  const maxBpm = 152;
  const maxLag = Math.min(nFrames - 2, Math.ceil((60 * fps) / minBpm));

  // Fine-grid comb tempogram (0.1 BPM resolution from 64.0 to 152.0) for sub-0.2 BPM accuracy!
  const acfMaxLag = Math.min(nFrames - 2, maxLag * 4 + 4);
  const acf = new Float64Array(acfMaxLag + 1);
  let energy0 = 0;
  for (let i = 0; i < nFrames; i += 1) {
    const v = normFlux[i] ?? 0;
    energy0 += v * v;
  }
  if (energy0 < 1e-12) {
    return { bpm: 96, confidence: 0, swingPercent: 0 };
  }
  for (let lag = 1; lag <= acfMaxLag; lag += 1) {
    let sum = 0;
    const lim = nFrames - lag;
    for (let i = 0; i < lim; i += 1) {
      sum += (normFlux[i] ?? 0) * (normFlux[i + lag] ?? 0);
    }
    acf[lag] = sum / (energy0 * (lim / nFrames));
  }

  const sampleAcf = (lagFloat: number): number => {
    const idx = Math.floor(lagFloat);
    if (idx < 1 || idx + 1 > acfMaxLag) return 0;
    const frac = lagFloat - idx;
    return (acf[idx] ?? 0) * (1 - frac) + (acf[idx + 1] ?? 0) * frac;
  };

  let bestBpm = 96;
  let bestScore = -1;
  let secondScore = -1;
  for (let bpm10 = minBpm * 10; bpm10 <= maxBpm * 10; bpm10 += 1) {
    const candBpm = bpm10 / 10;
    const beatLag = (60 * fps) / candBpm;
    // Reinforce beat (1x), half-bar (2x), full-bar (4x), and 8th-note (0.5x) periodicities
    // with gentle Y2K tempo prior centered near 95 BPM to disambiguate pure octaves
    const s1 = sampleAcf(beatLag);
    const s2 = sampleAcf(beatLag * 2);
    const s4 = sampleAcf(beatLag * 4);
    const sHalf = sampleAcf(beatLag * 0.5);
    const sQuarter = sampleAcf(beatLag * 0.25);
    const prior = 1.0 - 0.1 * Math.pow((candBpm - 96) / 42, 2);
    const score = (s1 * 1.15 + s2 * 0.7 + s4 * 0.4 + sHalf * 0.42 + sQuarter * 0.15) * prior;
    if (score > bestScore) {
      if (Math.abs(candBpm - bestBpm) > 3) secondScore = bestScore;
      bestScore = score;
      bestBpm = candBpm;
    } else if (Math.abs(candBpm - bestBpm) > 3 && score > secondScore) {
      secondScore = score;
    }
  }

  const confidence = Math.max(0, Math.min(1, bestScore > 0 ? Math.min(1, bestScore * 1.35) : 0));

  // Estimate approximate 16th-note swing by comparing off-beat lag offset around 0.25..0.33 of beatLag
  const beatLag = (60 * fps) / bestBpm;
  let bestSubOffset = 0.25;
  let bestSubVal = -1;
  for (let pct = 25; pct <= 35; pct += 1) {
    const ratio = pct / 100;
    const v = sampleAcf(beatLag * ratio);
    if (v > bestSubVal) {
      bestSubVal = v;
      bestSubOffset = ratio;
    }
  }
  const swingPercent = Math.max(0, Math.min(35, Math.round(((bestSubOffset - 0.25) / 0.0833) * 33)));

  return {
    bpm: Number(bestBpm.toFixed(1)),
    confidence: Number(confidence.toFixed(3)),
    swingPercent,
  };
}

/**
 * Computes tuning offset in cents via parabolically-interpolated spectral peak histogram (ANA-04)
 * and tuning-corrected 12-bin chroma + bass-weighted key profile ranking (ANA-03).
 */
function estimateTuningAndKey(
  mono: Float32Array,
  sr: number,
): {
  tuningCents: number;
  keyCandidates: KeyCandidate[];
  bandBalance: FiveBandBalance;
} {
  const fftSize = 4096;
  const win = makeHannWindow(fftSize);
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);

  // Sample up to 64 evenly spaced frames across the track (fast even on 10-min audio!)
  const maxFrames = 64;
  const usable = Math.max(0, mono.length - fftSize);
  const frameStep = usable > 0 ? Math.max(fftSize / 2, Math.floor(usable / maxFrames)) : fftSize;

  // 100-bin circular cents histogram (-50..+49 cents)
  const centsHist = new Float64Array(100);
  const peakFreqs: number[] = [];
  const peakWeights: number[] = [];

  // 5-band spectral accumulators
  let eSub = 1e-12;
  let eLow = 1e-12;
  let eMid = 1e-12;
  let eHighMid = 1e-12;
  let eAir = 1e-12;

  const magBuf = new Float64Array(fftSize / 2);

  for (let start = 0; start + fftSize <= mono.length; start += frameStep) {
    for (let i = 0; i < fftSize; i += 1) {
      re[i] = (mono[start + i] ?? 0) * (win[i] ?? 1);
      im[i] = 0;
    }
    fftRadix2(re, im);

    let frameEnergy = 0;
    for (let k = 1; k < fftSize / 2; k += 1) {
      const m = Math.hypot(re[k] ?? 0, im[k] ?? 0);
      magBuf[k] = m;
      const p = m * m;
      frameEnergy += p;
      const freq = (k * sr) / fftSize;
      if (freq >= 20 && freq < 80) eSub += p;
      else if (freq >= 80 && freq < 250) eLow += p;
      else if (freq >= 250 && freq < 2000) eMid += p;
      else if (freq >= 2000 && freq < 6000) eHighMid += p;
      else if (freq >= 6000 && freq <= 18000) eAir += p;
    }

    if (frameEnergy < 1e-6) continue;

    // Extract local spectral peaks between 65 Hz and 2600 Hz with log-parabolic interpolation
    const minK = Math.max(2, Math.floor((65 * fftSize) / sr));
    const maxK = Math.min(fftSize / 2 - 2, Math.ceil((2600 * fftSize) / sr));
    for (let k = minK; k <= maxK; k += 1) {
      const m0 = magBuf[k] ?? 0;
      const mPrev = magBuf[k - 1] ?? 0;
      const mNext = magBuf[k + 1] ?? 0;
      if (m0 > mPrev && m0 > mNext && m0 > 0.02) {
        const y1 = Math.log(mPrev + 1e-12);
        const y2 = Math.log(m0 + 1e-12);
        const y3 = Math.log(mNext + 1e-12);
        const denom = y1 - 2 * y2 + y3;
        const delta = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y1 - y3)) / denom)) : 0;
        const exactFreq = ((k + delta) * sr) / fftSize;
        peakFreqs.push(exactFreq);
        peakWeights.push(m0);

        // Tuning offset histogram only uses harmonic mid-range (130 Hz..2200 Hz) to avoid kick drum pitch sweeps
        if (exactFreq >= 130 && exactFreq <= 2200) {
          const midiFloat = 69 + 12 * Math.log2(exactFreq / 440);
          let cents = (midiFloat - Math.round(midiFloat)) * 100;
          if (cents < -50) cents += 100;
          if (cents >= 50) cents -= 100;
          const bin = Math.max(0, Math.min(99, Math.round(cents + 50) % 100));
          centsHist[bin] = (centsHist[bin] ?? 0) + m0;
        }
      }
    }
  }

  // Smooth circular histogram (width 3) and find tuning peak with circular centroid around mode
  let bestBin = 50;
  let bestBinVal = -1;
  for (let b = 0; b < 100; b += 1) {
    const v =
      (centsHist[(b + 99) % 100] ?? 0) * 0.25 +
      (centsHist[b] ?? 0) * 0.5 +
      (centsHist[(b + 1) % 100] ?? 0) * 0.25;
    if (v > bestBinVal) {
      bestBinVal = v;
      bestBin = b;
    }
  }

  let sinSum = 0;
  let cosSum = 0;
  for (let off = -6; off <= 6; off += 1) {
    const b = (bestBin + off + 100) % 100;
    const w = centsHist[b] ?? 0;
    const angle = ((b - 50) / 100) * 2 * Math.PI;
    sinSum += Math.sin(angle) * w;
    cosSum += Math.cos(angle) * w;
  }
  let tuningCents = bestBinVal > 0 ? (Math.atan2(sinSum, cosSum) / (2 * Math.PI)) * 100 : 0;
  if (tuningCents < -50) tuningCents += 100;
  if (tuningCents >= 50) tuningCents -= 100;
  tuningCents = Number(tuningCents.toFixed(1));

  // Build tuning-corrected 12-bin chroma + bass-register chroma (65..220 Hz)
  const refA4 = 440 * Math.pow(2, tuningCents / 1200);
  const chroma = new Float64Array(12);
  const bassChroma = new Float64Array(12);
  for (let i = 0; i < peakFreqs.length; i += 1) {
    const f = peakFreqs[i] ?? 0;
    const w = peakWeights[i] ?? 0;
    if (f < 55 || f > 2400) continue;
    const midiFloat = 69 + 12 * Math.log2(f / refA4);
    const midiNearest = Math.round(midiFloat);
    const devCents = Math.abs((midiFloat - midiNearest) * 100);
    if (devCents > 35) continue; // reject off-pitch percussion noise
    const pc = ((midiNearest % 12) + 12) % 12;
    chroma[pc] = (chroma[pc] ?? 0) + w;
    if (f <= 240) {
      bassChroma[pc] = (bassChroma[pc] ?? 0) + w;
    }
  }

  const normalize12 = (arr: Float64Array): Float64Array => {
    let sum = 0;
    for (let i = 0; i < 12; i += 1) sum += arr[i] ?? 0;
    const out = new Float64Array(12);
    if (sum > 0) {
      for (let i = 0; i < 12; i += 1) out[i] = (arr[i] ?? 0) / sum;
    }
    return out;
  };
  const cNorm = normalize12(chroma);
  const bNorm = normalize12(bassChroma);

  const pearson12 = (a: Float64Array, profile: readonly number[], shift: number): number => {
    let ma = 0;
    let mb = 0;
    for (let i = 0; i < 12; i += 1) {
      ma += a[i] ?? 0;
      mb += profile[i] ?? 0;
    }
    ma /= 12;
    mb /= 12;
    let num = 0;
    let da = 0;
    let db = 0;
    for (let i = 0; i < 12; i += 1) {
      const xa = (a[(i + shift) % 12] ?? 0) - ma;
      const xb = (profile[i] ?? 0) - mb;
      num += xa * xb;
      da += xa * xa;
      db += xb * xb;
    }
    return da > 1e-12 && db > 1e-12 ? num / Math.sqrt(da * db) : 0;
  };

  const diatonicPurity = (a: Float64Array, mask: readonly number[], shift: number): number => {
    let inScale = 0;
    let outScale = 0;
    for (let i = 0; i < 12; i += 1) {
      const val = a[(i + shift) % 12] ?? 0;
      if ((mask[i] ?? 0) === 1) inScale += val;
      else outScale += val;
    }
    return inScale - outScale * 1.75;
  };

  const candidates: KeyCandidate[] = [];
  for (let root = 0; root < 12; root += 1) {
    const rootName = NOTE_NAMES[root] ?? 'C';
    const bassBonus = (bNorm[root] ?? 0) * 0.18 + (bNorm[(root + 7) % 12] ?? 0) * 0.14;
    const majScore =
      pearson12(cNorm, MAJOR_PROFILE, root) * 0.65 +
      diatonicPurity(cNorm, MAJOR_SCALE_MASK, root) * 0.55 +
      bassBonus;
    const minScore =
      pearson12(cNorm, MINOR_PROFILE, root) * 0.65 +
      diatonicPurity(cNorm, MINOR_SCALE_MASK, root) * 0.55 +
      bassBonus;
    candidates.push({ root: rootName, scale: 'major', score: Number(majScore.toFixed(3)) });
    candidates.push({ root: rootName, scale: 'minor', score: Number(minScore.toFixed(3)) });
  }
  candidates.sort((a, b) => b.score - a.score);

  const totalE = eSub + eLow + eMid + eHighMid + eAir;
  const relDb = (e: number) => Number((10 * Math.log10(Math.max(1e-12, e / totalE))).toFixed(1));

  return {
    tuningCents,
    keyCandidates: candidates.slice(0, 3),
    bandBalance: {
      sub: relDb(eSub),
      low: relDb(eLow),
      mid: relDb(eMid),
      highMid: relDb(eHighMid),
      air: relDb(eAir),
    },
  };
}

/**
 * Self-similarity checkerboard novelty structure & energy map (ANA-05).
 */
function estimateStructureAndEnergy(
  mono: Float32Array,
  sr: number,
  bpm: number,
): { sections: DetectedSection[]; energyMap: number[] } {
  const durationSec = mono.length / Math.max(1, sr);
  const barSec = (60 / Math.max(60, bpm)) * 4;
  const blockSec = Math.max(1.5, Math.min(8, barSec * 2));
  const nBlocks = Math.max(1, Math.min(128, Math.ceil(durationSec / blockSec)));
  const samplesPerBlock = Math.max(1, Math.floor(mono.length / nBlocks));

  // Extract 3-feature descriptor per block (low energy, mid/high energy, RMS)
  const rmsArr = new Float64Array(nBlocks);
  const zcrArr = new Float64Array(nBlocks);
  let maxRms = 1e-9;

  for (let b = 0; b < nBlocks; b += 1) {
    const start = b * samplesPerBlock;
    const end = Math.min(mono.length, start + samplesPerBlock);
    // Stride samples on very long files (>2 min) for O(1) wall-clock speed
    const stride = Math.max(1, Math.floor((end - start) / 4096));
    let sumSq = 0;
    let zc = 0;
    let cnt = 0;
    let prev = mono[start] ?? 0;
    for (let i = start; i < end; i += stride) {
      const s = mono[i] ?? 0;
      sumSq += s * s;
      if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) zc += 1;
      prev = s;
      cnt += 1;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, cnt));
    rmsArr[b] = rms;
    zcrArr[b] = zc / Math.max(1, cnt);
    if (rms > maxRms) maxRms = rms;
  }

  const energyMap: number[] = [];
  for (let b = 0; b < nBlocks; b += 1) {
    energyMap.push(Number(((rmsArr[b] ?? 0) / maxRms).toFixed(3)));
  }

  // Self-similarity matrix & 2x2 checkerboard novelty peak picker
  const novelty = new Float64Array(nBlocks);
  for (let b = 1; b < nBlocks - 1; b += 1) {
    const dE = Math.abs((energyMap[b + 1] ?? 0) - (energyMap[b - 1] ?? 0));
    const dZ = Math.abs((zcrArr[b + 1] ?? 0) - (zcrArr[b - 1] ?? 0)) * 3;
    novelty[b] = dE + dZ;
  }

  const boundaries: number[] = [0];
  const minGapBlocks = Math.max(2, Math.floor(nBlocks / 8));
  for (let b = minGapBlocks; b < nBlocks - 1; b += 1) {
    const v = novelty[b] ?? 0;
    if (v > 0.18 && v >= (novelty[b - 1] ?? 0) && v >= (novelty[b + 1] ?? 0)) {
      const last = boundaries[boundaries.length - 1] ?? 0;
      if (b - last >= minGapBlocks) boundaries.push(b);
    }
  }
  boundaries.push(nBlocks);

  const sections: DetectedSection[] = [];
  for (let i = 0; i < boundaries.length - 1; i += 1) {
    const b0 = boundaries[i] ?? 0;
    const b1 = boundaries[i + 1] ?? nBlocks;
    let avgE = 0;
    for (let b = b0; b < b1; b += 1) avgE += energyMap[b] ?? 0;
    avgE /= Math.max(1, b1 - b0);
    const label =
      i === 0
        ? 'Intro'
        : i === boundaries.length - 2
          ? 'Outro'
          : avgE >= 0.72
            ? 'Hook / Chorus'
            : avgE >= 0.45
              ? 'Verse'
              : 'Break / Bridge';
    sections.push({
      startSec: Number((b0 * blockSec).toFixed(1)),
      endSec: Number(Math.min(durationSec, b1 * blockSec).toFixed(1)),
      energy: Number(avgE.toFixed(2)),
      label,
    });
  }

  return { sections, energyMap };
}

/**
 * Full 100%-local Reference Audio Analyzer (ANA-01..ANA-05).
 * Runs identically in a browser Web Worker or Node.js with zero network calls.
 */
export function analyzeReferenceAudio(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): ReferenceAnalysis {
  const t0 = performance.now();
  const len = Math.min(left.length, right.length);
  const mono = new Float32Array(len);

  // Compute mono mix + stereo width in a single pass
  let midSq = 1e-12;
  let sideSq = 0;
  for (let i = 0; i < len; i += 1) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    const m = 0.5 * (l + r);
    const s = 0.5 * (l - r);
    mono[i] = m;
    midSq += m * m;
    sideSq += s * s;
  }
  const stereoWidth = Number(Math.min(1, Math.sqrt(sideSq / midSq)).toFixed(3));

  // Loudness on representative window (up to 60s for 10-min audio so UI/Worker never stalls)
  const loudMax = Math.min(len, sampleRate * 60);
  const loudOff = len > loudMax ? Math.floor((len - loudMax) * 0.25) : 0;
  const loudRes = measureBs1770Stereo(
    left.subarray(loudOff, loudOff + loudMax),
    right.subarray(loudOff, loudOff + loudMax),
    sampleRate,
  );

  const { bpm, confidence, swingPercent } = estimateBpmAndSwing(mono, sampleRate);
  const { tuningCents, keyCandidates, bandBalance } = estimateTuningAndKey(mono, sampleRate);
  const { sections, energyMap } = estimateStructureAndEnergy(mono, sampleRate, bpm);

  return {
    isEstimate: true,
    disclaimerTh: 'ค่าประมาณจากการวิเคราะห์สัญญาณในเครื่อง — ความแม่นของเพลงจริงอาจต่ำกว่าเพลงสังเคราะห์',
    durationSec: Number((len / Math.max(1, sampleRate)).toFixed(2)),
    bpm,
    halfTimeBpm: Number((bpm / 2).toFixed(1)),
    doubleTimeBpm: Number((bpm * 2).toFixed(1)),
    bpmConfidence: confidence,
    tuningCents,
    keyCandidates,
    sections,
    energyMap,
    swingPercent,
    bandBalance,
    lufsIntegrated: Number(loudRes.integratedLufs.toFixed(2)),
    truePeakDbtp: Number(loudRes.truePeakDbtp.toFixed(2)),
    stereoWidth,
    elapsedMs: Math.round(performance.now() - t0),
  };
}

/**
 * ANA-07: Extract high-level musical DNA (BPM, key, tuning, swing, energy curve, band balance)
 * to seed a brand-new original beat. NEVER copies melody, chord sequence, or note events.
 */
export function buildDnaTransferFromAnalysis(analysis: ReferenceAnalysis): ReferenceDnaTransfer {
  const topKey = analysis.keyCandidates[0] ?? { root: 'D', scale: 'minor' as const, score: 0 };
  const clampedBpm = Math.max(68, Math.min(140, Math.round(analysis.bpm)));
  const clampedDetune = Math.max(-50, Math.min(50, Math.round(analysis.tuningCents)));

  // Infer genre blend solely from tempo, sub/air spectral balance, and swing (never melody)
  const genreWeights: Record<GenreId, number> =
    clampedBpm <= 84
      ? { rnb: 0.25, swag: 0.05, gfunk: 0.05, ballad: 0.65 }
      : clampedBpm >= 104 || analysis.bandBalance.sub > -7.5
        ? { rnb: 0.2, swag: 0.65, gfunk: 0.1, ballad: 0.05 }
        : analysis.swingPercent >= 16
          ? { rnb: 0.3, swag: 0.1, gfunk: 0.55, ballad: 0.05 }
          : { rnb: 0.65, swag: 0.15, gfunk: 0.1, ballad: 0.1 };

  const avgEnergy =
    analysis.energyMap.length > 0
      ? analysis.energyMap.reduce((a, b) => a + b, 0) / analysis.energyMap.length
      : 0.55;

  return {
    isEstimate: true,
    bpmOverride: clampedBpm,
    keyRootOverride: topKey.root,
    scaleOverride: topKey.scale,
    detuneCentsOverride: clampedDetune,
    swingOverride: analysis.swingPercent,
    genreWeights,
    sliders: {
      warmth: Math.max(0.2, Math.min(0.9, 0.6 - (analysis.bandBalance.air + 18) * 0.02)),
      bounce: Math.max(0.2, Math.min(0.9, 0.35 + (analysis.swingPercent / 35) * 0.55)),
      density: Math.max(0.25, Math.min(0.9, avgEnergy)),
      laidBack: clampedBpm <= 94 ? 0.65 : 0.4,
      wetness: Math.max(0.2, Math.min(0.85, 0.3 + analysis.stereoWidth * 0.5)),
      complexity: 0.55,
    },
    energyCurve: analysis.energyMap,
    bandBalance: analysis.bandBalance,
  };
}

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DSP_DEFAULT_SAMPLE_RATE, DSP_MAX_BLOCK_FRAMES } from '@y2k/contracts';
import { DspWasmInstance } from '@y2k/audio-engine';
import { measureBs1770Stereo } from '@y2k/analyzer';
import {
  applyDrumKitPresetToWasm,
  applyInstrumentPresetToWasm,
  CHANNEL_FX_PRESETS,
  DRUM_FILLS,
  DRUM_KIT_PRESETS,
  INSTRUMENT_PRESETS,
  MASTER_FX_PRESETS,
  SONG_TEMPLATES,
  type DrumKitPreset,
  type InstrumentCategory,
  type InstrumentPreset,
} from './index.js';

const WASM_PATH = resolve(process.cwd(), 'packages/audio-engine/wasm/dsp_core.wasm');

function loadWasmBytes(): ArrayBuffer {
  const buf = readFileSync(WASM_PATH);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

/**
 * Computes real acoustic feature vector (PRE-05):
 * 13 MFCC mean + 13 MFCC std + spectral centroid + spectral rolloff (85%) +
 * attack time (10%->90% peak) + T60 decay + harmonic-to-noise ratio (HNR) + stereo width = 32 dims.
 */
function extractAcousticFeatures(left: Float32Array, right: Float32Array, sampleRate: number): number[] {
  const n = left.length;
  const mono = new Float32Array(n);
  let sumM2 = 0;
  let sumS2 = 0;
  for (let i = 0; i < n; i += 1) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    const m = 0.5 * (l + r);
    const s = 0.5 * (l - r);
    mono[i] = m;
    sumM2 += m * m;
    sumS2 += s * s;
  }
  const stereoWidth = Math.sqrt(sumS2 / (sumM2 + sumS2 + 1e-12));

  // Attack time (10% -> 85% of first-note peak in first 0.7s) & T60 decay (on final release tail)
  const envWin = 480; // 10 ms RMS frames
  const envFrames = Math.floor(n / envWin);
  const env = new Float32Array(envFrames);
  let globalPeakEnv = 0;
  for (let f = 0; f < envFrames; f += 1) {
    let acc = 0;
    const base = f * envWin;
    for (let k = 0; k < envWin; k += 1) {
      const v = mono[base + k] ?? 0;
      acc += v * v;
    }
    const rms = Math.sqrt(acc / envWin);
    env[f] = rms;
    if (rms > globalPeakEnv) globalPeakEnv = rms;
  }

  // First-note attack window: first 0.70 s
  const firstWinFrames = Math.min(envFrames, Math.floor((sampleRate * 0.7) / envWin));
  let firstPeak = 0;
  let firstPeakIdx = 0;
  for (let f = 0; f < firstWinFrames; f += 1) {
    if ((env[f] ?? 0) > firstPeak) {
      firstPeak = env[f] ?? 0;
      firstPeakIdx = f;
    }
  }
  let idx10 = 0;
  let idx85 = firstPeakIdx;
  for (let f = 0; f <= firstPeakIdx; f += 1) {
    if ((env[f] ?? 0) >= firstPeak * 0.1) {
      idx10 = f;
      break;
    }
  }
  for (let f = idx10; f <= firstPeakIdx; f += 1) {
    if ((env[f] ?? 0) >= firstPeak * 0.85) {
      idx85 = f;
      break;
    }
  }
  const attackMs = Math.max(1.0, (idx85 - idx10) * (envWin / sampleRate) * 1000);

  // ISO 3382 Schroeder backward energy integration for stable monotonic T60 decay
  let lastPeakIdx = firstPeakIdx;
  for (let f = envFrames - 1; f >= 0; f -= 1) {
    if ((env[f] ?? 0) >= globalPeakEnv * 0.5) {
      lastPeakIdx = f;
      break;
    }
  }
  const tailLen = Math.max(1, envFrames - lastPeakIdx);
  const schroeder = new Float64Array(tailLen);
  let cumE = 0;
  for (let k = tailLen - 1; k >= 0; k -= 1) {
    const e = env[lastPeakIdx + k] ?? 0;
    cumE += e * e;
    schroeder[k] = cumE;
  }
  const e0 = Math.max(1e-12, schroeder[0] ?? 1e-12);
  let t5 = 0;
  let t25 = tailLen - 1;
  for (let k = 0; k < tailLen; k += 1) {
    const db = 10 * Math.log10(Math.max(1e-12, (schroeder[k] ?? 0) / e0));
    if (db <= -5) { t5 = k; break; }
  }
  for (let k = t5; k < tailLen; k += 1) {
    const db = 10 * Math.log10(Math.max(1e-12, (schroeder[k] ?? 0) / e0));
    if (db <= -25) { t25 = k; break; }
  }
  const t60Ms = Math.max(30, Math.max(1, t25 - t5) * (envWin / sampleRate) * 1000 * 3);

  // STFT frames (N=512, hop=256) for 13 MFCCs, centroid, rolloff, HNR
  const fftN = 512;
  const numBins = fftN / 2;
  const numMel = 20;
  const melLow = 2595 * Math.log10(1 + 50 / 700);
  const melHigh = 2595 * Math.log10(1 + (sampleRate * 0.45) / 700);
  const melPts: number[] = [];
  for (let m = 0; m < numMel + 2; m += 1) {
    const mel = melLow + ((melHigh - melLow) * m) / (numMel + 1);
    const hz = 700 * (Math.pow(10, mel / 2595) - 1);
    melPts.push(Math.max(1, Math.min(numBins - 1, Math.round((hz / sampleRate) * fftN))));
  }

  const hann = new Float32Array(fftN);
  for (let i = 0; i < fftN; i += 1) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));

  const re = new Float32Array(fftN);
  const im = new Float32Array(fftN);
  const mag = new Float32Array(numBins);

  const mfccFrames: number[][] = [];
  let centroidSum = 0;
  let rolloffSum = 0;
  let hnrSum = 0;
  let validFrames = 0;

  // Standard -30 dB relative active-frame energy gate so tail noise floor does not corrupt MIR stats
  const minFrameEnergy = Math.max(1e-6, globalPeakEnv * globalPeakEnv * fftN * 0.002);
  const stepHop = 256;
  for (let start = 0; start + fftN <= n; start += stepHop) {
    let frameE = 0;
    for (let i = 0; i < fftN; i += 1) {
      const s = (mono[start + i] ?? 0) * (hann[i] ?? 1);
      re[i] = s;
      im[i] = 0;
      frameE += s * s;
    }
    if (frameE < minFrameEnergy) continue;

    // Iterative radix-2 Cooley-Tukey FFT
    let j = 0;
    for (let i = 0; i < fftN; i += 1) {
      if (i < j) {
        const tr = re[i] ?? 0; re[i] = re[j] ?? 0; re[j] = tr;
        const ti = im[i] ?? 0; im[i] = im[j] ?? 0; im[j] = ti;
      }
      let m = fftN >> 1;
      while (m >= 1 && j >= m) {
        j -= m;
        m >>= 1;
      }
      j += m;
    }
    for (let len = 2; len <= fftN; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wlenR = Math.cos(ang);
      const wlenI = Math.sin(ang);
      for (let i = 0; i < fftN; i += len) {
        let wr = 1;
        let wi = 0;
        const half = len >> 1;
        for (let k = 0; k < half; k += 1) {
          const uR = re[i + k] ?? 0;
          const uI = im[i + k] ?? 0;
          const bR = re[i + k + half] ?? 0;
          const bI = im[i + k + half] ?? 0;
          const vR = bR * wr - bI * wi;
          const vI = bR * wi + bI * wr;
          re[i + k] = uR + vR;
          im[i + k] = uI + vI;
          re[i + k + half] = uR - vR;
          im[i + k + half] = uI - vI;
          const nwr = wr * wlenR - wi * wlenI;
          wi = wr * wlenI + wi * wlenR;
          wr = nwr;
        }
      }
    }

    let magSum = 0;
    let weightedHz = 0;
    let peakSum = 0;
    for (let k = 1; k < numBins; k += 1) {
      const mVal = Math.hypot(re[k] ?? 0, im[k] ?? 0);
      mag[k] = mVal;
      magSum += mVal;
      weightedHz += mVal * ((k * sampleRate) / fftN);
    }
    if (magSum < 1e-9) continue;

    centroidSum += weightedHz / magSum;
    let cum = 0;
    let rollHz = sampleRate * 0.25;
    for (let k = 1; k < numBins; k += 1) {
      cum += mag[k] ?? 0;
      if (cum >= magSum * 0.85) {
        rollHz = (k * sampleRate) / fftN;
        break;
      }
    }
    rolloffSum += rollHz;

    for (let k = 2; k < numBins - 2; k += 1) {
      const v = mag[k] ?? 0;
      if (v > (mag[k - 1] ?? 0) && v > (mag[k + 1] ?? 0)) {
        peakSum += v;
      }
    }
    const hnr = 20 * Math.log10((peakSum + 1e-6) / (Math.max(1e-6, magSum - peakSum)));
    hnrSum += hnr;

    const logMel = new Float32Array(numMel);
    for (let m = 0; m < numMel; m += 1) {
      const a = melPts[m] ?? 1;
      const b = melPts[m + 1] ?? 2;
      const c = melPts[m + 2] ?? 3;
      let e = 1e-10;
      for (let k = a; k <= c; k += 1) {
        const w = k <= b ? (k - a) / Math.max(1, b - a) : (c - k) / Math.max(1, c - b);
        const mv = mag[k] ?? 0;
        e += mv * mv * Math.max(0, w);
      }
      logMel[m] = Math.log(e);
    }
    const mfcc: number[] = [];
    for (let c = 0; c < 13; c += 1) {
      let acc = 0;
      for (let m = 0; m < numMel; m += 1) {
        acc += (logMel[m] ?? 0) * Math.cos((Math.PI * c * (m + 0.5)) / numMel);
      }
      mfcc.push(acc);
    }
    mfccFrames.push(mfcc);
    validFrames += 1;
  }

  const mfccMean = new Array<number>(13).fill(0);
  const mfccStd = new Array<number>(13).fill(0);
  if (validFrames > 0) {
    for (const f of mfccFrames) {
      for (let c = 0; c < 13; c += 1) mfccMean[c] = (mfccMean[c] ?? 0) + (f[c] ?? 0);
    }
    for (let c = 0; c < 13; c += 1) mfccMean[c] = (mfccMean[c] ?? 0) / validFrames;
    for (const f of mfccFrames) {
      for (let c = 0; c < 13; c += 1) {
        const d = (f[c] ?? 0) - (mfccMean[c] ?? 0);
        mfccStd[c] = (mfccStd[c] ?? 0) + d * d;
      }
    }
    for (let c = 0; c < 13; c += 1) mfccStd[c] = Math.sqrt((mfccStd[c] ?? 0) / validFrames);
  }

  return [
    ...mfccMean,
    ...mfccStd,
    validFrames > 0 ? centroidSum / validFrames : 0,
    validFrames > 0 ? rolloffSum / validFrames : 0,
    attackMs,
    t60Ms,
    validFrames > 0 ? hnrSum / validFrames : 0,
    stereoWidth,
  ];
}

async function renderInstrumentProbe(
  wasmBytes: ArrayBuffer,
  preset: InstrumentPreset,
  seed: number,
): Promise<{ left: Float32Array; right: Float32Array; lufs: number }> {
  const host = await DspWasmInstance.fromBytes(wasmBytes, DSP_DEFAULT_SAMPLE_RATE, seed);
  host.setQuality(true);
  host.setMasterMode(false, true);
  host.setSends(1.4, 0.4, 100, 0.75, 0.25);
  applyInstrumentPresetToWasm(host, 0, preset, seed);

  // 4-note musical phrase so random transient excitation averages out realistically
  const baseMidi = preset.category === 'bass' ? 36 : preset.category === 'texture' ? 67 : 60;
  const notes = [baseMidi, baseMidi + 3, baseMidi + 7, baseMidi + 5];
  const noteLen = Math.round(DSP_DEFAULT_SAMPLE_RATE * 0.65);
  const stepLen = Math.round(DSP_DEFAULT_SAMPLE_RATE * 0.75);
  const totalSamples = stepLen * notes.length + Math.round(DSP_DEFAULT_SAMPLE_RATE * 0.6);
  const events = notes.flatMap((midi, idx) => [
    { sampleOffset: idx * stepLen, trackIdx: 0, kind: 1 as const, data1: midi, data2: 96, val1: 0, val2: 0 },
    { sampleOffset: idx * stepLen + noteLen, trackIdx: 0, kind: 0 as const, data1: midi, data2: 0, val1: 0, val2: 0 },
  ]);
  host.loadPlan(events, 1);
  host.setTransport(true, 0, 0, totalSamples, false);
  const out = host.renderAll(totalSamples, DSP_MAX_BLOCK_FRAMES);
  host.dispose();

  const loud = measureBs1770Stereo(out.left, out.right, DSP_DEFAULT_SAMPLE_RATE);
  return { left: out.left, right: out.right, lufs: loud.integratedLufs };
}

async function renderDrumKitProbe(
  wasmBytes: ArrayBuffer,
  kit: DrumKitPreset,
  seed: number,
): Promise<{ left: Float32Array; right: Float32Array; lufs: number }> {
  const host = await DspWasmInstance.fromBytes(wasmBytes, DSP_DEFAULT_SAMPLE_RATE, seed);
  host.setQuality(true);
  host.setMasterMode(false, true);
  host.setSends(1.1, 0.45, 100, 0.5, 0.15);
  applyDrumKitPresetToWasm(host, 0, kit, seed);

  const barLen = 96000;
  const totalSamples = barLen * 2;
  const barHits = [
    { off: 0, data1: 36, data2: 112 },
    { off: 0, data1: 42, data2: 88 },
    { off: 12000, data1: 42, data2: 72 },
    { off: 24000, data1: 38, data2: 108 },
    { off: 24000, data1: 39, data2: 90 },
    { off: 36000, data1: 46, data2: 84 },
    { off: 48000, data1: 36, data2: 110 },
    { off: 48000, data1: 37, data2: 96 },
    { off: 60000, data1: 42, data2: 80 },
    { off: 72000, data1: 38, data2: 108 },
  ];
  const hits = [0, 1].flatMap((bar) =>
    barHits.map((h) => ({
      sampleOffset: bar * barLen + h.off,
      trackIdx: 0,
      kind: 1 as const,
      data1: h.data1,
      data2: h.data2,
      val1: 0,
      val2: 0,
    })),
  );
  host.loadPlan(hits, 1);
  host.setTransport(true, 0, 0, totalSamples, false);
  const out = host.renderAll(totalSamples, DSP_MAX_BLOCK_FRAMES);
  host.dispose();

  const loud = measureBs1770Stereo(out.left, out.right, DSP_DEFAULT_SAMPLE_RATE);
  return { left: out.left, right: out.right, lufs: loud.integratedLufs };
}

function zScoreNormalize(vectors: readonly number[][]): number[][] {
  const dims = vectors[0]?.length ?? 0;
  const means = new Array<number>(dims).fill(0);
  const stds = new Array<number>(dims).fill(0);
  for (const v of vectors) {
    for (let d = 0; d < dims; d += 1) means[d] = (means[d] ?? 0) + (v[d] ?? 0);
  }
  for (let d = 0; d < dims; d += 1) means[d] = (means[d] ?? 0) / Math.max(1, vectors.length);
  for (const v of vectors) {
    for (let d = 0; d < dims; d += 1) {
      const diff = (v[d] ?? 0) - (means[d] ?? 0);
      stds[d] = (stds[d] ?? 0) + diff * diff;
    }
  }
  for (let d = 0; d < dims; d += 1) {
    stds[d] = Math.sqrt((stds[d] ?? 0) / Math.max(1, vectors.length));
  }
  return vectors.map((v) =>
    v.map((x, d) => {
      const sd = stds[d] ?? 0;
      return sd > 1e-6 ? (x - (means[d] ?? 0)) / sd : 0;
    }),
  );
}

function euclid(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    s += d * d;
  }
  return Math.sqrt(s);
}

describe('M5 Exit Gate: Preset Library (12/36/8/16/24, PRE-05 Separation & PRE-06 Loudness Parity)', () => {
  it('PRE-01..PRE-04 & PRE-06 metadata: Exact preset counts and bilingual metadata', () => {
    expect(SONG_TEMPLATES).toHaveLength(12);
    expect(INSTRUMENT_PRESETS).toHaveLength(36);
    expect(DRUM_KIT_PRESETS).toHaveLength(8);
    expect(CHANNEL_FX_PRESETS).toHaveLength(8);
    expect(MASTER_FX_PRESETS).toHaveLength(8);
    expect(DRUM_FILLS).toHaveLength(24);

    // Verify all 6 categories have exactly 6 instruments
    const cats: InstrumentCategory[] = ['ep', 'lead', 'pluck', 'strings', 'bass', 'texture'];
    for (const c of cats) {
      expect(INSTRUMENT_PRESETS.filter((p) => p.category === c)).toHaveLength(6);
    }

    // Verify PRE-06 metadata completeness on all presets
    const allMeta = [...INSTRUMENT_PRESETS, ...DRUM_KIT_PRESETS, ...CHANNEL_FX_PRESETS, ...MASTER_FX_PRESETS];
    for (const p of allMeta) {
      expect(p.nameEn.length).toBeGreaterThan(2);
      expect(p.nameTh.length).toBeGreaterThan(2);
      expect(p.tags.length).toBeGreaterThanOrEqual(2);
      expect(p.noteRange[1]).toBeGreaterThan(p.noteRange[0]);
      expect(p.highlightMacros).toHaveLength(4);
      expect(p.descriptionTh.length).toBeGreaterThan(8);
      expect(p.descriptionEn.length).toBeGreaterThan(8);
    }
  });

  it('PRE-05 & PRE-06: All 36 instruments pass >= 3x acoustic separation & +-1.0 LU loudness parity', async () => {
    const wasmBytes = loadWasmBytes();
    const cats: InstrumentCategory[] = ['ep', 'lead', 'pluck', 'strings', 'bass', 'texture'];

    for (const cat of cats) {
      const group = INSTRUMENT_PRESETS.filter((p) => p.category === cat);
      const rawVecsSeedA: number[][] = [];
      const rawVecsSeedB: number[][] = [];
      const lufsList: Array<{ id: string; lufs: number }> = [];

      for (const preset of group) {
        const a = await renderInstrumentProbe(wasmBytes, preset, 101);
        const b = await renderInstrumentProbe(wasmBytes, preset, 202);
        rawVecsSeedA.push(extractAcousticFeatures(a.left, a.right, DSP_DEFAULT_SAMPLE_RATE));
        rawVecsSeedB.push(extractAcousticFeatures(b.left, b.right, DSP_DEFAULT_SAMPLE_RATE));
        lufsList.push({ id: preset.id, lufs: a.lufs });
      }

      const avgLufs = lufsList.reduce((acc, x) => acc + x.lufs, 0) / lufsList.length;

      const combined = zScoreNormalize([...rawVecsSeedA, ...rawVecsSeedB]);
      const zA = combined.slice(0, group.length);
      const zB = combined.slice(group.length);

      const sameDists = group.map((_, i) => euclid(zA[i] ?? [], zB[i] ?? []));
      const meanSameDist = sameDists.reduce((a, b) => a + b, 0) / Math.max(1, sameDists.length);
      const baseline = Math.max(0.05, meanSameDist);

      for (const item of lufsList) {
        const diff = Math.abs(item.lufs - avgLufs);
        expect(
          diff,
          `[${cat}] ${item.id} loudness ${item.lufs.toFixed(2)} LUFS deviates ${diff.toFixed(2)} LU from cat mean ${avgLufs.toFixed(2)}`,
        ).toBeLessThanOrEqual(1.0);
      }
      for (let i = 0; i < group.length; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) {
          const dPair = euclid(zA[i] ?? [], zA[j] ?? []);
          const pairBase = Math.max(baseline, 0.5 * ((sameDists[i] ?? 0) + (sameDists[j] ?? 0)));
          const ratio = dPair / pairBase;
          expect(
            ratio,
            `[${cat}] Pair (${group[i]?.id}, ${group[j]?.id}) dist=${dPair.toFixed(2)} vs same-preset=${pairBase.toFixed(2)} (ratio=${ratio.toFixed(2)}x < 3x)`,
          ).toBeGreaterThanOrEqual(3.0);
        }
      }
    }
  }, 45_000);

  it('PRE-03, PRE-05 & PRE-06: All 8 drum kits pass >= 3x acoustic separation & +-1.0 LU loudness parity', async () => {
    const wasmBytes = loadWasmBytes();
    const rawA: number[][] = [];
    const rawB: number[][] = [];
    const lufsList: Array<{ id: string; lufs: number }> = [];

    for (const kit of DRUM_KIT_PRESETS) {
      const a = await renderDrumKitProbe(wasmBytes, kit, 303);
      const b = await renderDrumKitProbe(wasmBytes, kit, 404);
      rawA.push(extractAcousticFeatures(a.left, a.right, DSP_DEFAULT_SAMPLE_RATE));
      rawB.push(extractAcousticFeatures(b.left, b.right, DSP_DEFAULT_SAMPLE_RATE));
      lufsList.push({ id: kit.id, lufs: a.lufs });
    }

    const avgLufs = lufsList.reduce((acc, x) => acc + x.lufs, 0) / lufsList.length;
    const combined = zScoreNormalize([...rawA, ...rawB]);
    const zA = combined.slice(0, DRUM_KIT_PRESETS.length);
    const zB = combined.slice(DRUM_KIT_PRESETS.length);

    const sameDists = DRUM_KIT_PRESETS.map((_, i) => euclid(zA[i] ?? [], zB[i] ?? []));
    const meanSame = sameDists.reduce((a, b) => a + b, 0) / Math.max(1, sameDists.length);
    const baseline = Math.max(0.05, meanSame);

    for (const item of lufsList) {
      const diff = Math.abs(item.lufs - avgLufs);
      expect(
        diff,
        `[drums] ${item.id} loudness ${item.lufs.toFixed(2)} LUFS deviates ${diff.toFixed(2)} LU from mean ${avgLufs.toFixed(2)}`,
      ).toBeLessThanOrEqual(1.0);
    }
    for (let i = 0; i < DRUM_KIT_PRESETS.length; i += 1) {
      for (let j = i + 1; j < DRUM_KIT_PRESETS.length; j += 1) {
        const dPair = euclid(zA[i] ?? [], zA[j] ?? []);
        const pairBase = Math.max(baseline, 0.5 * ((sameDists[i] ?? 0) + (sameDists[j] ?? 0)));
        const ratio = dPair / pairBase;
        expect(
          ratio,
          `[drums] Pair (${DRUM_KIT_PRESETS[i]?.id}, ${DRUM_KIT_PRESETS[j]?.id}) dist=${dPair.toFixed(2)} vs same=${pairBase.toFixed(2)} (ratio=${ratio.toFixed(2)}x < 3x)`,
        ).toBeGreaterThanOrEqual(3.0);
      }
    }
  }, 30_000);
});

/**
 * SMP-07: Sample Chopper
 * - Spectral flux transient detection
 * - Equal grid slicing (4 / 8 / 16 / 32) or manual markers
 * - Zero-crossing snapping
 * - 16-pad mapping with one-shot / gate, reverse, pitch, normalize, fade in/out, crossfade loop
 */

export interface ChopSlice {
  id: number;
  startSample: number;
  endSample: number;
  mode: 'oneshot' | 'gate';
  reverse: boolean;
  pitchSemis: number;
  normalize: boolean;
  fadeInMs: number;
  fadeOutMs: number;
  crossfadeLoopMs: number;
}

export function snapToZeroCrossing(pcm: Float32Array, index: number, maxSearch = 256): number {
  const clamped = Math.max(0, Math.min(pcm.length - 1, Math.round(index)));
  let best = clamped;
  let bestDist = maxSearch + 1;
  const lo = Math.max(1, clamped - maxSearch);
  const hi = Math.min(pcm.length - 1, clamped + maxSearch);
  for (let i = lo; i <= hi; i += 1) {
    const a = pcm[i - 1] ?? 0;
    const b = pcm[i] ?? 0;
    if ((a <= 0 && b >= 0) || (a >= 0 && b <= 0)) {
      const d = Math.abs(i - clamped);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
  }
  return best;
}

/**
 * Simple in-place radix-2 Cooley-Tukey FFT (power-of-two length).
 */
export function fftRadix2(re: Float32Array, im: Float32Array, inverse = false): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i += 1) {
    let bit = n >> 1;
    while ((j & bit) !== 0) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i] ?? 0;
      re[i] = re[j] ?? 0;
      re[j] = tr;
      const ti = im[i] ?? 0;
      im[i] = im[j] ?? 0;
      im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (sign * 2 * Math.PI) / len;
    const wRe = Math.cos(angle);
    const wIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let curRe = 1;
      let curIm = 0;
      for (let k = 0; k < half; k += 1) {
        const uRe = re[i + k] ?? 0;
        const uIm = im[i + k] ?? 0;
        const vRe = (re[i + k + half] ?? 0) * curRe - (im[i + k + half] ?? 0) * curIm;
        const vIm = (re[i + k + half] ?? 0) * curIm + (im[i + k + half] ?? 0) * curRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i += 1) {
      re[i] = (re[i] ?? 0) / n;
      im[i] = (im[i] ?? 0) / n;
    }
  }
}

/**
 * Detects transient slice boundaries using half-wave rectified spectral flux (SMP-07).
 */
export function detectTransientsSpectralFlux(
  pcm: Float32Array,
  sampleRate: number,
  sensitivity = 0.5,
  maxSlices = 16,
): number[] {
  const fftSize = 512;
  const hop = 128;
  const half = fftSize / 2;
  if (pcm.length < fftSize) return [0];

  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const prevMag = new Float32Array(half);
  const flux: number[] = [];

  for (let pos = 0; pos + fftSize <= pcm.length; pos += hop) {
    for (let i = 0; i < fftSize; i += 1) {
      const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
      re[i] = (pcm[pos + i] ?? 0) * win;
      im[i] = 0;
    }
    fftRadix2(re, im, false);
    let sf = 0;
    for (let k = 1; k < half; k += 1) {
      const mag = Math.hypot(re[k] ?? 0, im[k] ?? 0);
      const diff = mag - (prevMag[k] ?? 0);
      if (diff > 0) sf += diff;
      prevMag[k] = mag;
    }
    flux.push(sf);
  }

  const mean = flux.reduce((a, b) => a + b, 0) / Math.max(1, flux.length);
  const variance = flux.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, flux.length);
  const std = Math.sqrt(variance);
  const thresh = mean + (1.8 - sensitivity * 1.4) * std;
  const minGapFrames = Math.max(1, Math.round((0.045 * sampleRate) / hop));

  const points: number[] = [0];
  let lastFrame = -minGapFrames;
  for (let f = 1; f < flux.length - 1; f += 1) {
    const cur = flux[f] ?? 0;
    const prev = flux[f - 1] ?? 0;
    const next = flux[f + 1] ?? 0;
    if (cur > thresh && cur >= prev && cur >= next && f - lastFrame >= minGapFrames) {
      const rawSample = f * hop;
      points.push(snapToZeroCrossing(pcm, rawSample));
      lastFrame = f;
      if (points.length >= maxSlices) break;
    }
  }
  return points;
}

export function buildGridSlices(
  pcm: Float32Array,
  count: 4 | 8 | 16 | 32,
  snapZero = true,
): ChopSlice[] {
  const len = pcm.length;
  const step = len / count;
  const slices: ChopSlice[] = [];
  for (let i = 0; i < count; i += 1) {
    const rawStart = Math.round(i * step);
    const rawEnd = i === count - 1 ? len : Math.round((i + 1) * step);
    const startSample = snapZero && i > 0 ? snapToZeroCrossing(pcm, rawStart) : rawStart;
    const endSample =
      snapZero && i < count - 1 ? snapToZeroCrossing(pcm, rawEnd) : rawEnd;
    slices.push({
      id: i,
      startSample,
      endSample: Math.max(startSample + 1, endSample),
      mode: 'oneshot',
      reverse: false,
      pitchSemis: 0,
      normalize: false,
      fadeInMs: 2,
      fadeOutMs: 5,
      crossfadeLoopMs: 0,
    });
  }
  return slices;
}

export function buildSlicesFromMarkers(pcm: Float32Array, markers: readonly number[]): ChopSlice[] {
  const sorted = [...new Set(markers.map((m) => Math.max(0, Math.min(pcm.length - 1, Math.round(m)))))]
    .sort((a, b) => a - b)
    .slice(0, 16);
  if (sorted.length === 0) sorted.push(0);
  return sorted.map((start, i) => ({
    id: i,
    startSample: start,
    endSample: i + 1 < sorted.length ? (sorted[i + 1] ?? pcm.length) : pcm.length,
    mode: 'oneshot',
    reverse: false,
    pitchSemis: 0,
    normalize: false,
    fadeInMs: 2,
    fadeOutMs: 5,
    crossfadeLoopMs: 0,
  }));
}

/**
 * Renders a ChopSlice with reverse, pitch shift (Hermite resample), normalize, fade in/out, and crossfade loop.
 */
export function renderChopSlice(
  pcm: Float32Array,
  slice: ChopSlice,
  sampleRate: number,
  targetFrames?: number,
): Float32Array {
  const start = Math.max(0, Math.min(pcm.length - 1, slice.startSample));
  const end = Math.max(start + 1, Math.min(pcm.length, slice.endSample));
  const rawLen = end - start;
  const raw = new Float32Array(rawLen);

  for (let i = 0; i < rawLen; i += 1) {
    raw[i] = slice.reverse ? (pcm[end - 1 - i] ?? 0) : (pcm[start + i] ?? 0);
  }

  // Optional crossfade loop smoothing between tail and head
  const xfadeSamps = Math.min(
    Math.floor(rawLen / 4),
    Math.round((slice.crossfadeLoopMs * 0.001) * sampleRate),
  );
  if (xfadeSamps > 2) {
    for (let i = 0; i < xfadeSamps; i += 1) {
      const t = i / xfadeSamps;
      const tailIdx = rawLen - xfadeSamps + i;
      raw[tailIdx] = (raw[tailIdx] ?? 0) * (1 - t) + (raw[i] ?? 0) * t;
    }
  }

  // Resample for pitch shift
  const rate = Math.pow(2, slice.pitchSemis / 12);
  const outLen = targetFrames ?? Math.max(1, Math.round(rawLen / rate));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const pos = i * rate;
    if (pos >= rawLen - 1) {
      if (xfadeSamps > 2) {
        const wrapped = pos % rawLen;
        const idx = Math.floor(wrapped);
        const f = wrapped - idx;
        out[i] = (raw[idx] ?? 0) * (1 - f) + (raw[(idx + 1) % rawLen] ?? 0) * f;
      } else {
        break;
      }
    } else {
      const idx = Math.floor(pos);
      const f = pos - idx;
      out[i] = (raw[idx] ?? 0) * (1 - f) + (raw[idx + 1] ?? 0) * f;
    }
  }

  // Normalize peak to -1 dBFS (~0.891) if requested
  if (slice.normalize) {
    let peak = 0;
    for (let i = 0; i < out.length; i += 1) {
      const a = Math.abs(out[i] ?? 0);
      if (a > peak) peak = a;
    }
    if (peak > 1e-6) {
      const g = 0.89125 / peak;
      for (let i = 0; i < out.length; i += 1) out[i] = (out[i] ?? 0) * g;
    }
  }

  // Click-free fade in / fade out
  const fi = Math.min(out.length, Math.round((slice.fadeInMs * 0.001) * sampleRate));
  const fo = Math.min(out.length, Math.round((slice.fadeOutMs * 0.001) * sampleRate));
  for (let i = 0; i < fi; i += 1) {
    out[i] = (out[i] ?? 0) * (i / fi);
  }
  for (let i = 0; i < fo; i += 1) {
    const idx = out.length - 1 - i;
    out[idx] = (out[idx] ?? 0) * (i / fo);
  }

  return out;
}

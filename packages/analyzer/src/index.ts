export * from './loudness.js';
export * from './mix-doctor.js';
export * from './reference-analyzer.js';

export function computeRmsDbfs(samples: Float32Array): number {
  if (samples.length === 0) return -Infinity;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return rms <= 1e-12 ? -240 : 20 * Math.log10(rms);
}

export function computePeakLinear(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const a = Math.abs(samples[i] ?? 0);
    if (a > peak) peak = a;
  }
  return peak;
}

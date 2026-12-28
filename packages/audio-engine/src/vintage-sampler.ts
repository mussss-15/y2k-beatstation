/**
 * SMP-09: Vintage Sampler Mode
 * - '12bit_26k': Classic 12-bit / 26.04 kHz (SP-1200 / MPC60 style) intentional ZOH aliasing + warm output LPF
 * - '16bit_22k': Classic 16-bit / 22.05 kHz (MPC3000 / 90s rack style) intentional aliasing + output LPF
 */

export type VintageSamplerMode = 'clean' | '12bit_26k' | '16bit_22k';

export function processVintageSampler(
  input: Float32Array,
  sampleRate: number,
  mode: VintageSamplerMode,
): Float32Array {
  if (mode === 'clean') return input.slice();

  const targetRate = mode === '12bit_26k' ? 26_040 : 22_050;
  const bits = mode === '12bit_26k' ? 12 : 16;
  const lpfCutoff = mode === '12bit_26k' ? 10_500 : 9_800;

  const levels = Math.pow(2, bits - 1) - 1;
  const holdStep = Math.max(1, sampleRate / targetRate);
  const out = new Float32Array(input.length);

  // 2-pole Butterworth output reconstruction/smoothing filter after intentional ZOH aliasing
  const w0 = (2 * Math.PI * Math.min(lpfCutoff, sampleRate * 0.44)) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / Math.SQRT2;
  const a0 = 1 + alpha;
  const b0 = ((1 - cosW) / 2) / a0;
  const b1 = (1 - cosW) / a0;
  const b2 = b0;
  const a1 = (-2 * cosW) / a0;
  const a2 = (1 - alpha) / a0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  let accum = 0;
  let held = 0;

  for (let i = 0; i < input.length; i += 1) {
    if (accum <= 0) {
      const s = Math.max(-1, Math.min(1, input[i] ?? 0));
      held = Math.round(s * levels) / levels;
      accum += holdStep;
    }
    accum -= 1;

    const y = b0 * held + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = held;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }

  return out;
}

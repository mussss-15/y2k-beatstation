import type { Sf2ParsedFile, Sf2ResolvedZone } from './sf2-parser.js';

/**
 * Extracts Float32 sample PCM (16-bit or 24-bit via smpl + sm24) from an in-memory Sf2ParsedFile.
 */
export function extractSf2SampleFloat32(parsed: Sf2ParsedFile, sampleIndex: number): Float32Array {
  const sh = parsed.samples[sampleIndex];
  if (!sh || !parsed.smplData) {
    throw new Error(`Sample ${sampleIndex} unavailable in parsed SF2`);
  }
  const len = sh.end - sh.start;
  const out = new Float32Array(len);
  const sm24 = parsed.sm24Data;
  for (let i = 0; i < len; i += 1) {
    const hi16 = parsed.smplData[sh.start + i] ?? 0;
    if (sm24) {
      const lo8 = sm24[sh.start + i] ?? 0;
      const val24 = (hi16 << 8) | lo8;
      out[i] = val24 / 8_388_608;
    } else {
      out[i] = hi16 / 32_768;
    }
  }
  return out;
}

/**
 * Selects all matching SF2 zones for a given MIDI note and velocity (SMP-02),
 * respecting stereo-linked pairs, velocity layers, and key splits.
 */
export function selectSf2Zones(
  parsed: Sf2ParsedFile,
  presetIndex: number,
  midiNote: number,
  velocity: number,
): Sf2ResolvedZone[] {
  const preset = parsed.presets[presetIndex];
  if (!preset) return [];
  return preset.zones.filter(
    (z) =>
      midiNote >= z.keyLow &&
      midiNote <= z.keyHigh &&
      velocity >= z.velLow &&
      velocity <= z.velHigh,
  );
}

/**
 * Renders an SF2 note with accurate pitch transposition (rootKey, coarseTune, fineTune, scaleTuning,
 * song/track/note micro-tuning), cubic Hermite interpolation, loop points, volume envelope,
 * default velocity-to-attenuation modulator, and stereo panning (SMP-02, SMP-11).
 */
export function renderSf2Note(options: {
  parsed: Sf2ParsedFile;
  presetIndex: number;
  midiNote: number;
  velocity: number;
  durationSec: number;
  releaseAfterSec?: number;
  sampleRate?: number;
  detuneCents?: number;
  sampleCache?: Map<number, Float32Array>;
}): { left: Float32Array; right: Float32Array; matchedZones: number } {
  const sr = options.sampleRate ?? 48_000;
  const totalFrames = Math.max(1, Math.round(options.durationSec * sr));
  const releaseFrame = Math.round((options.releaseAfterSec ?? options.durationSec * 0.8) * sr);
  const left = new Float32Array(totalFrames);
  const right = new Float32Array(totalFrames);

  const zones = selectSf2Zones(options.parsed, options.presetIndex, options.midiNote, options.velocity);
  const detuneCents = options.detuneCents ?? 0;
  const velNorm = Math.max(1, Math.min(127, options.velocity)) / 127;
  // SF2.04 default modulator: concave velocity -> attenuation
  const velGain = velNorm * velNorm;

  for (const z of zones) {
    const pcm =
      options.sampleCache?.get(z.sampleIndex) ??
      extractSf2SampleFloat32(options.parsed, z.sampleIndex);
    const len = pcm.length;
    if (len < 4) continue;

    // Exact playback step rate (SMP-02 + SMP-11)
    const semiDiff = (options.midiNote - z.rootKey) * (z.scaleTuning / 100) + z.coarseTune;
    const totalCents = semiDiff * 100 + z.fineTune + detuneCents;
    const ratio = (z.sample.sampleRate / sr) * Math.pow(2, totalCents / 1200);

    const loopStart = Math.max(0, z.sample.loopStart - z.sample.start + z.loopStartOffset);
    const loopEnd = Math.min(len - 1, z.sample.loopEnd - z.sample.start + z.loopEndOffset);
    const canLoop = (z.loopMode === 1 || z.loopMode === 3) && loopEnd > loopStart + 2;

    // Attenuation (centibels) -> linear
    const attGain = Math.pow(10, -z.attenuationCb / 200) * velGain;
    // Stereo pan (honors SF2 left=4 / right=2 sample types when pan is centered)
    let pan = z.pan;
    if (z.sample.sampleType === 4 && Math.abs(pan) < 0.01) pan = -1;
    if (z.sample.sampleType === 2 && Math.abs(pan) < 0.01) pan = 1;
    const angle = ((pan + 1) * Math.PI) / 4;
    const panL = Math.cos(angle);
    const panR = Math.sin(angle);

    const atkSamps = Math.max(1, z.volEnv.attackS * sr);
    const relSamps = Math.max(1, z.volEnv.releaseS * sr);

    let pos = Math.max(0, z.startOffset);
    for (let i = 0; i < totalFrames; i += 1) {
      const released = i >= releaseFrame;
      if (canLoop && (z.loopMode === 1 || !released)) {
        const loopLen = loopEnd - loopStart;
        while (pos >= loopEnd) {
          pos -= loopLen;
        }
      } else if (pos >= len - 2) {
        break;
      }

      // 4-point Hermite interpolation
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const ym1 = pcm[Math.max(0, i0 - 1)] ?? 0;
      const y0 = pcm[i0] ?? 0;
      const y1 = pcm[Math.min(len - 1, i0 + 1)] ?? 0;
      const y2 = pcm[Math.min(len - 1, i0 + 2)] ?? 0;
      const c0 = y0;
      const c1 = 0.5 * (y1 - ym1);
      const c2 = ym1 - 2.5 * y0 + 2.0 * y1 - 0.5 * y2;
      const c3 = 0.5 * (y2 - ym1) + 1.5 * (y0 - y1);
      const sample = ((c3 * frac + c2) * frac + c1) * frac + c0;

      let env = i < atkSamps ? i / atkSamps : 1.0;
      if (released) {
        const relPos = (i - releaseFrame) / relSamps;
        if (relPos >= 1) break;
        env *= Math.exp(-6.907755 * relPos);
      }

      const out = sample * env * attGain;
      left[i] = (left[i] ?? 0) + out * panL;
      right[i] = (right[i] ?? 0) + out * panR;
      pos += ratio;
    }
  }

  return { left, right, matchedZones: zones.length };
}

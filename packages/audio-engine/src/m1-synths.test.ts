import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ENGINE_KIND, type EngineKindId } from '@y2k/contracts';
import { DspWasmInstance } from './index.js';

const wasmPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../wasm/dsp_core.wasm',
);

const ENGINE_SWEEPS: ReadonlyArray<{
  name: string;
  kind: EngineKindId;
  notes: readonly number[];
  velocities: readonly number[];
}> = [
  { name: 'VintageEPEngine', kind: ENGINE_KIND.VintageEp, notes: [36, 48, 60, 72, 84], velocities: [35, 80, 120] },
  { name: 'GFunkLeadEngine', kind: ENGINE_KIND.GFunkLead, notes: [48, 60, 72, 84], velocities: [35, 80, 120] },
  { name: 'NeptunesPluckClavEngine', kind: ENGINE_KIND.PluckClav, notes: [36, 48, 60, 72, 84], velocities: [35, 80, 120] },
  { name: 'BalladStringsPadEngine', kind: ENGINE_KIND.BalladStrings, notes: [36, 48, 60, 72, 84], velocities: [35, 80, 120] },
  { name: 'AnalogBassEngine', kind: ENGINE_KIND.AnalogBass, notes: [28, 36, 48], velocities: [35, 80, 120] },
  { name: 'ProDrumSynthEngine', kind: ENGINE_KIND.ProDrums, notes: [36, 38, 39, 37, 42, 46, 70, 49], velocities: [35, 80, 120] },
];

function computeStats(buf: Float32Array): { rms: number; dc: number; peak: number; allFinite: boolean } {
  let sum = 0;
  let sumSq = 0;
  let peak = 0;
  let allFinite = true;
  for (let i = 0; i < buf.length; i += 1) {
    const s = buf[i] ?? 0;
    if (!Number.isFinite(s)) {
      allFinite = false;
      break;
    }
    sum += s;
    sumSq += s * s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }
  return {
    rms: Math.sqrt(sumSq / Math.max(1, buf.length)),
    dc: Math.abs(sum / Math.max(1, buf.length)),
    peak,
    allFinite,
  };
}

describe('M1 Exit Gate: 6 Synth Engines C2-C6 x 3 velocities in Node WASM (SYN-01..SYN-06)', () => {
  const wasmBytes = fs.readFileSync(wasmPath);

  for (const spec of ENGINE_SWEEPS) {
    it(`${spec.name}: finite, low DC, velocity-responsive, and fast RTF across C2-C6`, async () => {
      const sr = 48_000;
      const frames = Math.floor(sr * 0.25);

      for (const note of spec.notes) {
        let prevRms = -1;
        for (const vel of spec.velocities) {
          const inst = await DspWasmInstance.fromBytes(wasmBytes, sr, 700 + note);
          inst.setTrackEngine(0, spec.kind, 700 + note);
          if (spec.kind === ENGINE_KIND.BalladStrings) {
            inst.setTrackMacro(0, 0, 0.05); // fast attack for 250ms render window
          }
          inst.noteOn(0, note, vel, 0, 0);
          const t0 = performance.now();
          const { left, right } = inst.renderTrack(0, frames, 128);
          const elapsedMs = performance.now() - t0;
          inst.dispose();

          const stL = computeStats(left);
          const stR = computeStats(right);
          expect(stL.allFinite).toBe(true);
          expect(stR.allFinite).toBe(true);
          expect(stL.dc).toBeLessThanOrEqual(0.005);
          expect(stR.dc).toBeLessThanOrEqual(0.005);
          expect(stL.rms).toBeGreaterThan(0.001);
          expect(stL.peak).toBeLessThanOrEqual(2.0);
          // Velocity monotonicity: louder velocity -> higher RMS
          if (prevRms > 0) {
            expect(stL.rms).toBeGreaterThan(prevRms * 1.1);
          }
          prevRms = stL.rms;

          const rtf = elapsedMs / 250;
          expect(rtf).toBeLessThan(0.2);
        }
      }
    });
  }
});

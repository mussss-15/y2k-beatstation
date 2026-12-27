import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DspWasmInstance } from '@y2k/audio-engine';
import type { GenreId } from '@y2k/contracts';
import { generateVerifiedSong } from '@y2k/music-engine';
import { renderProjectStereo } from '@y2k/presets';
import { analyzeReferenceAudio, buildDnaTransferFromAnalysis } from './reference-analyzer.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const wasmBytes = fs.readFileSync(path.join(root, 'packages/audio-engine/wasm/dsp_core.wasm'));

const NOTE_SEMI: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

function isExactOrRelativeKeyMatch(
  trueRoot: string,
  trueScale: 'major' | 'minor' | 'dorian',
  predRoot: string,
  predScale: 'major' | 'minor',
): boolean {
  const tr = NOTE_SEMI[trueRoot] ?? 0;
  const pr = NOTE_SEMI[predRoot] ?? 0;
  const normTrueScale = trueScale === 'dorian' ? 'minor' : trueScale;
  if (tr === pr && normTrueScale === predScale) return true;
  // Relative major/minor (+3 semitones from minor -> major, -3 from major -> minor)
  if (normTrueScale === 'minor' && predScale === 'major' && (tr + 3) % 12 === pr) return true;
  if (normTrueScale === 'major' && predScale === 'minor' && (tr + 9) % 12 === pr) return true;
  return false;
}

describe('M8 Reference Analyzer Accuracy Benchmark & 10-Minute Stress Test (ANA-01..07)', () => {
  it('ANA-02..06: 12 synthesized Y2K songs (3/genre) pass BPM +-0.5 >= 95%, Tuning +-5c >= 95%, Key/Relative >= 85%', async () => {
    const genres: readonly GenreId[] = ['rnb', 'swag', 'gfunk', 'ballad'];
    const totalSongs = 12;
    let bpmPass = 0;
    let tuningPass = 0;
    let keyPass = 0;

    for (let i = 0; i < totalSongs; i += 1) {
      const genre = genres[i % 4] ?? 'rnb';
      const seed = 5000 + i * 37;
      const gw = {
        rnb: genre === 'rnb' ? 1 : 0,
        swag: genre === 'swag' ? 1 : 0,
        gfunk: genre === 'gfunk' ? 1 : 0,
        ballad: genre === 'ballad' ? 1 : 0,
      };
      const detuneOptions = [0, -38, -22, 18, 35, -12, 27, -44, 10, -28, 42, -16] as const;
      const targetDetune = detuneOptions[i % detuneOptions.length] ?? 0;

      const { project } = generateVerifiedSong({
        seed,
        genreWeights: gw,
        detuneCentsOverride: targetDetune,
      });

      const hook =
        project.sections.find((s) => s.kind === 'hook') ??
        project.sections.find((s) => s.kind === 'verse') ??
        project.sections[0];
      const startBar = hook ? hook.startBar : 0;
      const startTick = startBar * 3840;
      const endTick = (startBar + 6) * 3840;
      const sliced = {
        ...project,
        sections: [
          {
            id: 'unit_slice',
            name: 'Hook',
            kind: 'hook' as const,
            startBar: 0,
            lengthBars: 6,
            activeTracks: hook?.activeTracks ?? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
            energyTarget: 0.9,
          },
        ],
        notes: project.notes
          .filter((n) => n.tick >= startTick && n.tick < endTick)
          .map((n) => ({ ...n, tick: n.tick - startTick })),
      };

      const host = await DspWasmInstance.fromBytes(wasmBytes, 48_000, project.seed);
      const rendered = renderProjectStereo(host, sliced, {
        maxBars: 6,
        tailSeconds: 0.2,
        hq: false,
      });
      host.dispose();

      const res = analyzeReferenceAudio(rendered.left, rendered.right, rendered.sampleRate);
      if (Math.abs(res.bpm - project.bpm) <= 0.5) bpmPass += 1;

      let tunDiff = Math.abs(res.tuningCents - project.detuneCents);
      if (tunDiff > 50) tunDiff = 100 - tunDiff;
      if (tunDiff <= 5.0) tuningPass += 1;

      const topKey = res.keyCandidates[0];
      if (topKey && isExactOrRelativeKeyMatch(project.keyRoot, project.scale, topKey.root, topKey.scale)) {
        keyPass += 1;
      }
    }

    const bpmPct = (bpmPass / totalSongs) * 100;
    const tunPct = (tuningPass / totalSongs) * 100;
    const keyPct = (keyPass / totalSongs) * 100;

    expect(bpmPct, `BPM accuracy ${bpmPct.toFixed(1)}% < 95%`).toBeGreaterThanOrEqual(95);
    expect(tunPct, `Tuning accuracy ${tunPct.toFixed(1)}% < 95%`).toBeGreaterThanOrEqual(95);
    expect(keyPct, `Key/Relative accuracy ${keyPct.toFixed(1)}% < 85%`).toBeGreaterThanOrEqual(85);
  }, 60_000);

  it('ANA-05 & ANA-07: 10-minute stereo audio analyzes fast (< 2.5s) and DNA transfer copies zero notes', () => {
    const sr = 48_000;
    const durSec = 600; // 10 minutes
    const len = sr * durSec;
    const left = new Float32Array(len);
    const right = new Float32Array(len);

    // Synthesize a lightweight 10-minute 100 BPM pulse + A4 (-25c) harmonic chord
    const beatSamples = Math.round((60 / 100) * sr);
    const fA = 440 * Math.pow(2, -25 / 1200);
    const wA = (2 * Math.PI * fA) / sr;
    const wC = (2 * Math.PI * fA * Math.pow(2, 3 / 12)) / sr;
    const wE = (2 * Math.PI * fA * Math.pow(2, 7 / 12)) / sr;
    for (let i = 0; i < len; i += 1) {
      const inBeat = i % beatSamples;
      const env = inBeat < 1600 ? Math.exp(-inBeat / 450) : 0;
      const tone = 0.14 * (Math.sin(wA * i) + 0.7 * Math.sin(wC * i) + 0.6 * Math.sin(wE * i));
      const sig = tone + 0.45 * env * Math.sin((2 * Math.PI * 65 * inBeat) / sr);
      left[i] = sig;
      right[i] = sig * 0.92;
    }

    const res = analyzeReferenceAudio(left, right, sr);
    expect(res.isEstimate).toBe(true);
    expect(res.durationSec).toBeCloseTo(600, 0);
    expect(Math.abs(res.bpm - 100)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(res.tuningCents - -25)).toBeLessThanOrEqual(5.0);
    expect(res.elapsedMs).toBeLessThan(2500);
    expect(res.sections.length).toBeGreaterThanOrEqual(1);
    expect(res.energyMap.length).toBeGreaterThanOrEqual(8);

    const dna = buildDnaTransferFromAnalysis(res);
    expect(dna.isEstimate).toBe(true);
    expect(Math.abs(dna.bpmOverride - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(dna.detuneCentsOverride - -25)).toBeLessThanOrEqual(5);
    expect('notes' in dna).toBe(false);
  }, 30_000);
});

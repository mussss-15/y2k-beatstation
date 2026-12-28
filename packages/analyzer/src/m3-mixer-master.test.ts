import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DspWasmInstance, encodeWavPcm } from '@y2k/audio-engine';
import { computeLoudnessMatchGain, measureBs1770Stereo, runMixDoctor } from './index.js';

const wasmPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../audio-engine/wasm/dsp_core.wasm',
);

describe('M3 Exit Gate: BS.1770 vs ffmpeg ebur128, Binary Sequencer, Mix Doctor', () => {
  it('MST-02: 1 kHz stereo sine -23 dBFS reads -23.0 +-0.1 LUFS and matches ffmpeg ebur128 <= 0.2 LU', async () => {
    const sr = 48_000;
    const len = sr * 3; // 3 seconds
    const amp = Math.pow(10, -23 / 20);
    const l = new Float32Array(len);
    const r = new Float32Array(len);
    for (let i = 0; i < len; i += 1) {
      const s = Math.sin((2 * Math.PI * 1000 * i) / sr) * amp;
      l[i] = s;
      r[i] = s;
    }

    const cal = measureBs1770Stereo(l, r, sr);
    expect(Math.abs(cal.integratedLufs - -23.0)).toBeLessThanOrEqual(0.1);

    // Render a real multi-track beat via WASM Binary Sequencer (ARC-06, ARC-07) and cross-check vs ffmpeg ebur128!
    const wasmBytes = fs.readFileSync(wasmPath);
    const inst = await DspWasmInstance.fromBytes(wasmBytes, sr, 303);
    inst.setMasterMode(true, false);
    inst.setSends(1.4, 0.35, 100, 0.75, 0.35);
    inst.setStripMix(0, 0, 0, 0.1, 0, 1, false, false);
    inst.setStripMix(1, -1, 0, 0.25, 0.15, 1, false, false);
    inst.setStripMix(8, -2, 0, 0, 0, 1, false, false);
    inst.setStripMix(9, -4, 0, 0.25, 0.1, 1, false, false);

    // 2 seconds of rhythmic events at 100 BPM (beat = 28800 samples)
    const beat = Math.round((60 / 100) * sr);
    inst.loadPlan(
      [
        { sampleOffset: 0, trackIdx: 0, kind: 1, data1: 36, data2: 120 },
        { sampleOffset: 0, trackIdx: 8, kind: 1, data1: 38, data2: 110 },
        { sampleOffset: 0, trackIdx: 9, kind: 1, data1: 62, data2: 100 },
        { sampleOffset: 0, trackIdx: 9, kind: 1, data1: 65, data2: 95 },
        { sampleOffset: 0, trackIdx: 9, kind: 1, data1: 69, data2: 95 },
        { sampleOffset: beat, trackIdx: 1, kind: 1, data1: 38, data2: 115 },
        { sampleOffset: beat * 2, trackIdx: 0, kind: 1, data1: 36, data2: 118 },
        { sampleOffset: beat * 3, trackIdx: 1, kind: 1, data1: 38, data2: 115 },
      ],
      1,
    );
    inst.setTransport(true, 0, 0, beat * 4, true);
    const rendered = inst.renderAll(sr * 3, 128);
    expect(inst.getPlayheadSample()).toBeGreaterThan(0);
    inst.dispose();

    const ours = measureBs1770Stereo(rendered.left, rendered.right, sr);
    expect(ours.truePeakDbtp).toBeLessThanOrEqual(-0.8);

    // External cross-check via ffmpeg ebur128 (MST-02 <= 0.2 LU)
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'y2k-ebur128-'));
    const wavPath = path.join(tmpDir, 'mix.wav');
    fs.writeFileSync(wavPath, encodeWavPcm([rendered.left, rendered.right], sr, 24));
    try {
      const stderr = execFileSync(
        'ffmpeg',
        ['-hide_banner', '-nostats', '-i', wavPath, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      // ffmpeg writes ebur128 summary to stderr; capture via shell redirection or spawnSync
      void stderr;
    } catch {
      // ignore
    }
    const { spawnSync } = await import('node:child_process');
    const res = spawnSync(
      'ffmpeg',
      ['-hide_banner', '-i', wavPath, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'],
      { encoding: 'utf8' },
    );
    const match = res.stderr.match(/Integrated loudness:\s*\n\s*I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/);
    expect(match).not.toBeNull();
    const ffmpegLufs = Number(match?.[1] ?? NaN);
    expect(Number.isFinite(ffmpegLufs)).toBe(true);
    expect(
      Math.abs(ours.integratedLufs - ffmpegLufs),
      `BS.1770 mismatch: ours=${ours.integratedLufs.toFixed(2)} vs ffmpeg=${ffmpegLufs.toFixed(2)}`,
    ).toBeLessThanOrEqual(0.2);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('MST-05 & MST-06: Loudness-matched A/B gain and Thai Mix Doctor diagnoses measured issues', () => {
    const g = computeLoudnessMatchGain(-14, -10);
    expect(g).toBeCloseTo(Math.pow(10, -4 / 20), 4);

    const issues = runMixDoctor({
      loudness: {
        integratedLufs: -11,
        momentaryMaxLufs: -9,
        shortTermMaxLufs: -10,
        lra: 4,
        truePeakDbtp: -1.5,
        rmsDbfs: -12,
        correlation: 0.12,
        lowBandCorrelation120Hz: 0.72,
        monoCollapseLossLu: 3.5,
      },
      bands: { sub: -8, low: -5, mid: -7, hiMid: -6.0, air: -16 },
      kickLowOverlapDb: -10.5,
      masterMode: 'vocal_ready',
      dcOffset: 0.005,
    });

    const ids = issues.map((i) => i.id);
    expect(ids).toContain('kick-bass-collision');
    expect(ids).toContain('sub-stereo-width');
    expect(ids).toContain('stereo-phase');
    expect(ids).toContain('himid-harsh');
    expect(ids).toContain('true-peak-ceiling');
    expect(ids).toContain('dc-offset');
    for (const issue of issues) {
      expect(issue.messageTh.length).toBeGreaterThan(10);
      expect(issue.fix.labelTh.length).toBeGreaterThan(4);
    }
  });
});

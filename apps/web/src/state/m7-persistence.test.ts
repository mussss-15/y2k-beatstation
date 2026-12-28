import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DspWasmInstance, hashStereoPcmF32 } from '@y2k/audio-engine';
import type { ProjectV1 } from '@y2k/contracts';
import { generateVerifiedSong } from '@y2k/music-engine';
import { renderProjectStereo } from '@y2k/presets';
import {
  decodeProjectShareFragment,
  encodeProjectShareFragment,
  exportProjectJson,
  exportProjectPack,
  getRecommendedRenderWorkerCount,
  HistoryStore,
  importProjectJson,
  importProjectPack,
} from './project-store.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const wasmBytes = fs.readFileSync(path.join(root, 'packages/audio-engine/wasm/dsp_core.wasm'));

function makeTestProject(): ProjectV1 {
  return generateVerifiedSong({
    seed: 1101,
    genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
    templateId: 'T01',
    arrangementMode: 'short64',
  }).project;
}

describe('M7 Persistence, Undo/Redo & Worker Pool (PRJ-01, PRJ-03, PRJ-04, ARC-11)', () => {
  it('PRJ-01: 500 random edits + gesture coalescing -> full undo restores byte-identical initial state & redo restores final', () => {
    const initial = makeTestProject();
    const initialJson = JSON.stringify(initial);
    const store = new HistoryStore(initial, 600);

    // Simple deterministic LCG for reproducible 500-action property test
    let rng = 0x51a7b3c9;
    const nextRand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 0xffffffff;
    };

    for (let step = 0; step < 500; step += 1) {
      const prev = store.current;
      const kind = step % 6;
      if (kind === 0) {
        // Continuous knob drag coalesced into ONE undo step (5 intermediate moves)
        store.beginGesture(`knob_${step}`);
        for (let k = 1; k <= 5; k += 1) {
          const idx = step % prev.tracks.length;
          const nextVol = Number((-12 + nextRand() * 14).toFixed(2));
          const tracks = prev.tracks.map((tr, i) => (i === idx ? { ...tr, volumeDb: nextVol } : tr));
          store.updateGesture({ ...prev, tracks });
        }
        store.commitGesture();
      } else if (kind === 1) {
        store.apply({ ...prev, bpm: Math.round(74 + nextRand() * 44) }, `bpm_${step}`);
      } else if (kind === 2) {
        store.apply({ ...prev, detuneCents: Math.round(-50 + nextRand() * 100) }, `detune_${step}`);
      } else if (kind === 3) {
        const idx = step % prev.tracks.length;
        const nextPan = Number((-0.8 + nextRand() * 1.6).toFixed(2));
        const tracks = prev.tracks.map((tr, i) => (i === idx ? { ...tr, mute: !tr.mute, pan: nextPan } : tr));
        store.apply({ ...prev, tracks }, `mix_${step}`);
      } else if (kind === 4) {
        const notes = [
          ...prev.notes,
          {
            id: `prop_note_${step}`,
            trackIndex: 10,
            tick: (step % 32) * 240,
            durationTicks: 480,
            pitch: 60 + (step % 12),
            velocity: 95,
            microTimingMs: 0,
            fineTuneCents: 0,
            pan: 0,
            probability: 1,
            ratchet: 1,
          },
        ];
        store.apply({ ...prev, notes }, `note_add_${step}`);
      } else {
        const idx = step % prev.sections.length;
        const nextEnergy = Number((0.2 + nextRand() * 0.8).toFixed(2));
        const sections = prev.sections.map((sec, i) => (i === idx ? { ...sec, energyTarget: nextEnergy } : sec));
        store.apply({ ...prev, sections }, `sec_${step}`);
      }
    }

    expect(store.undoCount).toBe(500);
    const finalJson = JSON.stringify(store.current);
    expect(finalJson).not.toBe(initialJson);

    let undone = 0;
    while (store.canUndo) {
      store.undo();
      undone += 1;
    }
    expect(undone).toBe(500);
    expect(JSON.stringify(store.current)).toBe(initialJson);

    let redone = 0;
    while (store.canRedo) {
      store.redo();
      redone += 1;
    }
    expect(redone).toBe(500);
    expect(JSON.stringify(store.current)).toBe(finalJson);
  });

  it('PRJ-03: .y2kproj.json and .y2kpack ZIP64 round-trip produce identical WASM PCM SHA-256 hash', async () => {
    const project = makeTestProject();

    // Render 4 bars from original project
    const host1 = await DspWasmInstance.fromBytes(wasmBytes, 48_000, project.seed);
    const out1 = renderProjectStereo(host1, project, { maxBars: 4, tailSeconds: 0.5, hq: false });
    const hashOriginal = hashStereoPcmF32(out1.left, out1.right);
    host1.dispose();

    // Round-trip .y2kproj.json
    const fromJson = importProjectJson(exportProjectJson(project));
    const host2 = await DspWasmInstance.fromBytes(wasmBytes, 48_000, fromJson.seed);
    const out2 = renderProjectStereo(host2, fromJson, { maxBars: 4, tailSeconds: 0.5, hq: false });
    const hashJson = hashStereoPcmF32(out2.left, out2.right);
    host2.dispose();
    expect(hashJson).toBe(hashOriginal);

    // Round-trip .y2kpack ZIP64 with a custom sample asset
    const dummyWav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00]);
    const packBytes = await exportProjectPack(project, [
      { id: 'vox_chop', filename: 'vox_chop.wav', bytes: dummyWav },
    ]);
    const unpacked = importProjectPack(packBytes);
    expect(unpacked.samples).toHaveLength(1);
    expect(unpacked.samples[0]?.filename).toBe('vox_chop.wav');
    expect(Array.from(unpacked.samples[0]?.bytes ?? [])).toEqual(Array.from(dummyWav));

    const host3 = await DspWasmInstance.fromBytes(wasmBytes, 48_000, unpacked.project.seed);
    const out3 = renderProjectStereo(host3, unpacked.project, { maxBars: 4, tailSeconds: 0.5, hq: false });
    const hashPack = hashStereoPcmF32(out3.left, out3.right);
    host3.dispose();
    expect(hashPack).toBe(hashOriginal);
  }, 30_000);

  it('PRJ-04: URL fragment share link compresses & restores exact project, and rejects custom samples', async () => {
    const project = makeTestProject();
    const frag = await encodeProjectShareFragment(project, false);
    expect(frag.startsWith('#share=')).toBe(true);
    const restored = await decodeProjectShareFragment(frag);
    expect(restored).not.toBeNull();
    expect(JSON.stringify(restored)).toBe(JSON.stringify(project));

    await expect(encodeProjectShareFragment(project, true)).rejects.toThrow(/y2kpack/);
  });

  it('ARC-11: Render worker pool caps desktop <= 4 and mobile 1..2', () => {
    expect(getRecommendedRenderWorkerCount({ isMobile: false, hardwareConcurrency: 16, deviceMemoryGb: 16 })).toBe(4);
    expect(getRecommendedRenderWorkerCount({ isMobile: false, hardwareConcurrency: 4, deviceMemoryGb: 8 })).toBe(2);
    expect(getRecommendedRenderWorkerCount({ isMobile: true, hardwareConcurrency: 8, deviceMemoryGb: 6 })).toBe(2);
    expect(getRecommendedRenderWorkerCount({ isMobile: true, hardwareConcurrency: 4, deviceMemoryGb: 2 })).toBe(1);
  });
});

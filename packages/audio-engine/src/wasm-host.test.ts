import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Pcg32 } from '@y2k/music-engine';
import { DspWasmInstance, hashStereoPcmF32 } from './index.js';

const wasmPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../wasm/dsp_core.wasm',
);

describe('DspWasmInstance & Spike A Node determinism (ARC-01, ARC-05, M0-02)', () => {
  it('renders identical deterministic PCM hashes across repeated runs', async () => {
    const bytes = fs.readFileSync(wasmPath);
    const a = await DspWasmInstance.fromBytes(bytes, 48_000, 42);
    a.setSine(440, 0.25);
    const outA = a.renderSine(4096, 128);
    const hashA = hashStereoPcmF32(outA.left, outA.right);
    a.dispose();

    const b = await DspWasmInstance.fromBytes(bytes, 48_000, 42);
    b.setSine(440, 0.25);
    const outB = b.renderSine(4096, 128);
    const hashB = hashStereoPcmF32(outB.left, outB.right);
    b.dispose();

    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[0-9a-f]{16}$/);
  });

  it('matches TypeScript Pcg32 bit-for-bit with Rust WASM Pcg32', async () => {
    const bytes = fs.readFileSync(wasmPath);
    const inst = await DspWasmInstance.fromBytes(bytes, 48_000, 0x12345678);
    const tsRng = new Pcg32(0x12345678, 1);

    for (let i = 0; i < 64; i += 1) {
      expect(inst.nextRand()).toBe(tsRng.nextU32());
    }
    inst.dispose();
  });
});

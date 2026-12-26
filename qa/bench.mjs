import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmPath = path.join(root, 'packages', 'audio-engine', 'wasm', 'dsp_core.wasm');

const wasmBytes = fs.readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(wasmBytes, {});
const ex = instance.exports;

const sr = 48_000;
const durationSec = 10;
const totalFrames = sr * durationSec;
const ptr = ex.dsp_create(sr, 42, 0);
ex.dsp_set_sine(ptr, 440, 0.25);

const t0 = performance.now();
let done = 0;
while (done < totalFrames) {
  const n = Math.min(128, totalFrames - done);
  ex.dsp_process_sine(ptr, n);
  done += n;
}
const elapsedMs = performance.now() - t0;
ex.dsp_destroy(ptr);

const rtf = elapsedMs / 1000 / durationSec;
console.log(
  `[bench] M0 DSP baseline — rendered ${durationSec}s in ${elapsedMs.toFixed(2)} ms (RTF=${rtf.toFixed(5)}, ${(1 / rtf).toFixed(1)}x realtime)`,
);

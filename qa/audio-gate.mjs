import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmPath = path.join(root, 'packages', 'audio-engine', 'wasm', 'dsp_core.wasm');

const wasmBytes = fs.readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(wasmBytes, {});
const ex = instance.exports;

const abi = ex.dsp_abi_version();
if (abi !== 1) {
  throw new Error(`ABI mismatch: ${abi}`);
}

const sr = 48_000;
const totalFrames = sr * 1;
const ptr = ex.dsp_create(sr, 42, 0);
ex.dsp_set_sine(ptr, 440, 0.25);

const lPtr = ex.dsp_out_l_ptr(ptr);
let sumSq = 0;
let sum = 0;
let done = 0;
while (done < totalFrames) {
  const n = Math.min(128, totalFrames - done);
  ex.dsp_process_sine(ptr, n);
  const view = new Float32Array(ex.memory.buffer, lPtr, n);
  for (let i = 0; i < n; i += 1) {
    const s = view[i] ?? 0;
    if (!Number.isFinite(s)) {
      throw new Error(`Non-finite sample detected at frame ${done + i}`);
    }
    sum += s;
    sumSq += s * s;
  }
  done += n;
}
ex.dsp_destroy(ptr);

const dc = Math.abs(sum / totalFrames);
const rmsDbfs = 20 * Math.log10(Math.sqrt(sumSq / totalFrames));
if (dc > 0.001) {
  throw new Error(`DC offset too high: ${dc}`);
}

console.log(
  `[qa:audio] M0 baseline PASS — ABI=${abi}, frames=${totalFrames}, dc=${dc.toExponential(2)}, rms=${rmsDbfs.toFixed(2)} dBFS`,
);

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmPath = path.join(root, 'packages', 'audio-engine', 'wasm', 'dsp_core.wasm');
const wasmBytes = fs.readFileSync(wasmPath);

const engines = [
  { name: 'VintageEPEngine', kind: 0, note: 60 },
  { name: 'GFunkLeadEngine', kind: 1, note: 72 },
  { name: 'NeptunesPluckClavEngine', kind: 2, note: 60 },
  { name: 'BalladStringsPadEngine', kind: 3, note: 60 },
  { name: 'AnalogBassEngine', kind: 4, note: 38 },
  { name: 'ProDrumSynthEngine', kind: 5, note: 38 },
];

const sr = 48_000;
const durationSec = 4;
const totalFrames = sr * durationSec;
let sumRtfLive = 0;

console.log(`[bench] Measuring 6 M1 synth engines (${durationSec}s @ ${sr} Hz, block=128)...`);
for (const eng of engines) {
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const ex = instance.exports;
  const ptr = ex.dsp_create(sr, 42, 0);
  ex.dsp_set_track_engine(ptr, 0, eng.kind, 42);
  ex.dsp_set_quality(ptr, 0);
  ex.dsp_note_on(ptr, 0, eng.note, 110, 0, 0);

  const t0 = performance.now();
  let done = 0;
  while (done < totalFrames) {
    const n = Math.min(128, totalFrames - done);
    if (done > 0 && done % 24_000 === 0) {
      ex.dsp_note_on(ptr, 0, eng.note, 105, 0, 0);
    }
    ex.dsp_process_track(ptr, 0, n);
    done += n;
  }
  const elapsedMs = performance.now() - t0;
  ex.dsp_destroy(ptr);

  const rtf = elapsedMs / 1000 / durationSec;
  sumRtfLive += rtf;
  console.log(
    `  - ${eng.name.padEnd(25)} LIVE: ${elapsedMs.toFixed(2)} ms | RTF=${rtf.toFixed(4)} (${(1 / rtf).toFixed(1)}x realtime)`,
  );
}

console.log(`[bench] Combined 6-engine LIVE sum RTF = ${sumRtfLive.toFixed(4)} (budget <= 0.15)`);
if (sumRtfLive > 0.15) {
  throw new Error(`PERF-01 warning: combined 6-engine RTF ${sumRtfLive.toFixed(4)} > 0.15`);
}

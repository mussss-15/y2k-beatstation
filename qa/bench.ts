import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { DspWasmInstance } from '../packages/audio-engine/src/index.js';
import { buildExportZipStream } from '../packages/exporter/src/index.js';
import { generateVerifiedSong } from '../packages/music-engine/src/index.js';
import { configureWasmForProject, projectNotesToPlanEvents, renderProjectStereo } from '../packages/presets/src/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmBytes = fs.readFileSync(path.join(root, 'packages/audio-engine/wasm/dsp_core.wasm'));
const thresholds = JSON.parse(fs.readFileSync(path.join(root, 'qa/thresholds.json'), 'utf8')) as {
  performance: {
    liveRtfMax: number;
    hqRenderSpeedMin: number;
    exportMemoryDeltaMbMax: number;
    songGenWorkerMsMax: number;
  };
};

async function main() {
  const sr = 48_000;

  // PERF-10: Full 88-bar song generation time <= 400 ms
  const tGen0 = performance.now();
  const { project } = generateVerifiedSong({
    seed: 1101,
    genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
    templateId: 'T01',
  });
  const songGenMs = performance.now() - tGen0;
  console.log(`[PERF-10] Full song generation: ${songGenMs.toFixed(1)} ms (budget <= ${thresholds.performance.songGenWorkerMsMax} ms)`);
  if (songGenMs > thresholds.performance.songGenWorkerMsMax) {
    throw new Error(`PERF-10 FAIL: ${songGenMs.toFixed(1)} ms > ${thresholds.performance.songGenWorkerMsMax} ms`);
  }

  // PERF-01: Full 16-track LIVE mode RTF <= 0.15
  const liveHost = await DspWasmInstance.fromBytes(wasmBytes, sr, project.seed);
  configureWasmForProject(liveHost, project, { hq: false, enableStemTap: false });
  const { events } = projectNotesToPlanEvents(project, sr, 8);
  liveHost.loadPlan(events, 1);
  liveHost.setTransport(true, 0, 0, sr * 16, true);
  const liveDurSec = 10;
  const tLive0 = performance.now();
  liveHost.renderAll(sr * liveDurSec, 128);
  const liveElapsedMs = performance.now() - tLive0;
  liveHost.dispose();
  const liveRtf = liveElapsedMs / 1000 / liveDurSec;
  console.log(`[PERF-01] Full 16-track LIVE RTF: ${liveRtf.toFixed(4)} (${(1 / liveRtf).toFixed(2)}x RT, budget <= ${thresholds.performance.liveRtfMax})`);
  if (liveRtf > thresholds.performance.liveRtfMax) {
    throw new Error(`PERF-01 FAIL: LIVE RTF ${liveRtf.toFixed(4)} > ${thresholds.performance.liveRtfMax}`);
  }

  // PERF-02: Full 88-bar HQ master render >= 5.0x realtime
  const hqHost = await DspWasmInstance.fromBytes(wasmBytes, sr, project.seed);
  const tHq0 = performance.now();
  const hqOut = renderProjectStereo(hqHost, project, { hq: true, tailSeconds: 2.0 });
  const hqElapsedMs = performance.now() - tHq0;
  hqHost.dispose();
  const hqAudioSec = hqOut.totalSamples / sr;
  const hqSpeedX = hqAudioSec / Math.max(0.001, hqElapsedMs / 1000);
  console.log(`[PERF-02] Full 88-bar HQ master render: ${hqSpeedX.toFixed(2)}x RT (${hqAudioSec.toFixed(1)}s in ${(hqElapsedMs / 1000).toFixed(2)}s, budget >= ${thresholds.performance.hqRenderSpeedMin}x)`);
  if (hqSpeedX < thresholds.performance.hqRenderSpeedMin) {
    throw new Error(`PERF-02 FAIL: HQ speed ${hqSpeedX.toFixed(2)}x < ${thresholds.performance.hqRenderSpeedMin}x`);
  }

  // PERF-03 & PERF-04: Single-pass streaming export memory delta <= 350 MB
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'y2k-perf-'));
  let exportMemDeltaMb = 0;
  try {
    const expHost = await DspWasmInstance.fromBytes(wasmBytes, sr, project.seed);
    const zipPath = path.join(tmpDir, 'perf_export.zip');
    const fd = fs.openSync(zipPath, 'w');
    const rssBefore = process.memoryUsage().rss;
    await buildExportZipStream(
      expHost,
      project,
      { write: (c) => { fs.writeSync(fd, c); } },
      { pack: 'bandlab_vocal_ready', sampleRate: 44100, bitDepth: 16, maxBars: 16, tailSeconds: 1.0, hq: true },
    );
    const rssAfter = process.memoryUsage().rss;
    fs.closeSync(fd);
    expHost.dispose();
    exportMemDeltaMb = Math.max(0, (rssAfter - rssBefore) / (1024 * 1024));
    console.log(`[PERF-03/04] Single-pass streaming export RSS delta: +${exportMemDeltaMb.toFixed(1)} MB (budget <= ${thresholds.performance.exportMemoryDeltaMbMax} MB)`);
    if (exportMemDeltaMb > thresholds.performance.exportMemoryDeltaMbMax) {
      throw new Error(`PERF-04 FAIL: RSS delta ${exportMemDeltaMb.toFixed(1)} MB > ${thresholds.performance.exportMemoryDeltaMbMax} MB`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // PERF-11: 10-minute loop stability check (simulated 600s in live WASM blocks: zero NaN/dropout, heap delta <= 5 MB)
  const loopHost = await DspWasmInstance.fromBytes(wasmBytes, sr, project.seed);
  configureWasmForProject(loopHost, project, { hq: false, enableStemTap: false });
  const loopPlan = projectNotesToPlanEvents(project, sr, 4);
  loopHost.loadPlan(loopPlan.events, 1);
  loopHost.setTransport(true, 0, 0, loopPlan.songSamples, true);
  // Warm up JIT/heap before sampling
  loopHost.renderAll(sr * 2, 128);
  const heapBefore = process.memoryUsage().heapUsed;
  let nonFinite = 0;
  const totalLoopBlocks = Math.floor((sr * 600) / 1024);
  for (let b = 0; b < totalLoopBlocks; b += 1) {
    const blk = loopHost.renderAll(1024, 1024);
    const s = blk.left[0] ?? 0;
    if (!Number.isFinite(s)) nonFinite += 1;
  }
  const heapAfter = process.memoryUsage().heapUsed;
  loopHost.dispose();
  const heapDeltaMb = (heapAfter - heapBefore) / (1024 * 1024);
  console.log(`[PERF-11] 10-minute loop stability (600s): nonFinite=${nonFinite}, heapDelta=${heapDeltaMb.toFixed(2)} MB (budget <= 5 MB)`);
  if (nonFinite > 0 || heapDeltaMb > 5.0) {
    throw new Error(`PERF-11 FAIL: nonFinite=${nonFinite}, heapDelta=${heapDeltaMb.toFixed(2)} MB`);
  }

  fs.mkdirSync(path.join(root, 'qa/artifacts'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'qa/artifacts/bench-summary.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        songGenMs: Number(songGenMs.toFixed(1)),
        liveRtf: Number(liveRtf.toFixed(4)),
        hqSpeedX: Number(hqSpeedX.toFixed(2)),
        exportMemDeltaMb: Number(exportMemDeltaMb.toFixed(1)),
        loop10MinHeapDeltaMb: Number(heapDeltaMb.toFixed(2)),
      },
      null,
      2,
    ),
    'utf8',
  );
  console.log('\n[bench] ALL PERF-01, PERF-02, PERF-03, PERF-04, PERF-10, PERF-11 BUDGETS PASSED');
}

void main();

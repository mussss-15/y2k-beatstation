import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { DSP_DEFAULT_SAMPLE_RATE } from '../packages/contracts/src/index.js';
import { DspWasmInstance, encodeWavPcm } from '../packages/audio-engine/src/index.js';
import { generateVerifiedSong, SONG_TEMPLATES } from '../packages/music-engine/src/index.js';
import { renderProjectStereo } from '../packages/presets/src/index.js';
import { measureBs1770Stereo } from '../packages/analyzer/src/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmPath = path.join(root, 'packages', 'audio-engine', 'wasm', 'dsp_core.wasm');
const outDir = path.join(root, 'qa', 'artifacts', 'templates');
fs.mkdirSync(outDir, { recursive: true });

const wasmBuf = fs.readFileSync(wasmPath);
const wasmBytes = wasmBuf.buffer.slice(wasmBuf.byteOffset, wasmBuf.byteOffset + wasmBuf.byteLength);

interface TemplateRenderSummary {
  id: string;
  name: string;
  genre: string;
  bpm: number;
  detuneCents: number;
  bars: number;
  durationSec: number;
  renderSec: number;
  speedX: number;
  lufs: number;
  truePeakDbtp: number;
  correlation: number;
  lowCorr120Hz: number;
  monoLossLu: number;
  dcOffset: number;
  wavPath: string;
  wavBytes: number;
}

const results: TemplateRenderSummary[] = [];

for (let i = 0; i < SONG_TEMPLATES.length; i += 1) {
  const tpl = SONG_TEMPLATES[i];
  if (!tpl) continue;
  const song = generateVerifiedSong({
    seed: 2026 + i * 37,
    genreWeights: {
      rnb: tpl.genre === 'rnb' ? 1 : 0,
      swag: tpl.genre === 'swag' ? 1 : 0,
      gfunk: tpl.genre === 'gfunk' ? 1 : 0,
      ballad: tpl.genre === 'ballad' ? 1 : 0,
    },
    templateId: tpl.id,
  });

  if (!song.audit.passed) {
    throw new Error(`Template ${tpl.id} failed music audit: ${song.audit.failures.join('; ')}`);
  }

  const host = await DspWasmInstance.fromBytes(wasmBytes, DSP_DEFAULT_SAMPLE_RATE, song.project.seed);
  const t0 = performance.now();
  const rendered = renderProjectStereo(host, song.project, {
    sampleRate: DSP_DEFAULT_SAMPLE_RATE,
    hq: true,
    tailSeconds: 2.0,
  });
  const renderSec = (performance.now() - t0) / 1000;
  host.dispose();

  // Check finiteness & DC offset
  let dcSum = 0;
  for (let s = 0; s < rendered.totalSamples; s += 1) {
    const l = rendered.left[s] ?? 0;
    const r = rendered.right[s] ?? 0;
    if (!Number.isFinite(l) || !Number.isFinite(r)) {
      throw new Error(`Non-finite sample in ${tpl.id} at frame ${s}`);
    }
    dcSum += 0.5 * (l + r);
  }
  const dcOffset = Math.abs(dcSum / rendered.totalSamples);

  const loud = measureBs1770Stereo(rendered.left, rendered.right, DSP_DEFAULT_SAMPLE_RATE);
  const durationSec = rendered.totalSamples / DSP_DEFAULT_SAMPLE_RATE;
  const speedX = durationSec / Math.max(1e-6, renderSec);

  const safeName = `${tpl.id}_${tpl.name.replace(/[^A-Za-z0-9]+/g, '_')}.wav`;
  const wavPath = path.join(outDir, safeName);
  const wavData = encodeWavPcm([rendered.left, rendered.right], DSP_DEFAULT_SAMPLE_RATE, 16);
  fs.writeFileSync(wavPath, wavData);

  const summary: TemplateRenderSummary = {
    id: tpl.id,
    name: tpl.name,
    genre: tpl.genre,
    bpm: tpl.bpm,
    detuneCents: tpl.detuneCents,
    bars: song.project.sections.reduce((a, s) => Math.max(a, s.startBar + s.lengthBars), 0),
    durationSec: Number(durationSec.toFixed(2)),
    renderSec: Number(renderSec.toFixed(2)),
    speedX: Number(speedX.toFixed(2)),
    lufs: Number(loud.integratedLufs.toFixed(2)),
    truePeakDbtp: Number(loud.truePeakDbtp.toFixed(2)),
    correlation: Number(loud.correlation.toFixed(3)),
    lowCorr120Hz: Number(loud.lowBandCorrelation120Hz.toFixed(3)),
    monoLossLu: Number(loud.monoCollapseLossLu.toFixed(2)),
    dcOffset: Number(dcOffset.toExponential(2)),
    wavPath: path.relative(root, wavPath),
    wavBytes: wavData.byteLength,
  };
  results.push(summary);
  console.log(
    `[render-templates] ${summary.id} ${summary.name.padEnd(18)} | ${summary.bars}b (${summary.durationSec}s in ${summary.renderSec}s = ${summary.speedX}x RT) | LUFS=${summary.lufs} | TP=${summary.truePeakDbtp} dBTP | corr=${summary.correlation} | low120=${summary.lowCorr120Hz} | monoLoss=${summary.monoLossLu} LU`,
  );

  if (summary.dcOffset > 0.001) throw new Error(`${tpl.id} DC offset ${summary.dcOffset} > 0.001`);
  if (summary.truePeakDbtp > -0.3) throw new Error(`${tpl.id} True Peak ${summary.truePeakDbtp} > -0.3 dBTP`);
}

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(results, null, 2));
console.log(`[render-templates] Rendered all ${results.length} canonical templates to ${path.relative(root, outDir)}/`);

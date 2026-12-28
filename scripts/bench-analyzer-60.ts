import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeReferenceAudio } from '../packages/analyzer/src/index.js';
import { DspWasmInstance } from '../packages/audio-engine/src/index.js';
import type { GenreId, ProjectV1 } from '../packages/contracts/src/index.js';
import { generateVerifiedSong, TICKS_PER_BAR } from '../packages/music-engine/src/index.js';
import { renderProjectStereo } from '../packages/presets/src/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
  const normTrue = trueScale === 'dorian' ? 'minor' : trueScale;
  if (tr === pr && normTrue === predScale) return true;
  if (normTrue === 'minor' && predScale === 'major' && (tr + 3) % 12 === pr) return true;
  if (normTrue === 'major' && predScale === 'minor' && (tr + 9) % 12 === pr) return true;
  return false;
}

/** Slices a 6-bar Hook/Chorus window from a generated song so all instruments, drums, and bass are active. */
function sliceHookWindow(project: ProjectV1, bars = 6): ProjectV1 {
  const hook =
    project.sections.find((s) => s.kind === 'hook') ??
    project.sections.find((s) => s.kind === 'verse') ??
    project.sections[0];
  const startBar = hook ? hook.startBar : 0;
  const startTick = startBar * TICKS_PER_BAR;
  const endTick = (startBar + bars) * TICKS_PER_BAR;
  const notes = project.notes
    .filter((n) => n.tick >= startTick && n.tick < endTick)
    .map((n) => ({ ...n, tick: n.tick - startTick }));
  return {
    ...project,
    sections: [
      {
        id: 'bench_slice',
        name: 'Hook Slice',
        kind: 'hook',
        startBar: 0,
        lengthBars: bars,
        activeTracks: hook?.activeTracks ?? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        energyTarget: 0.9,
      },
    ],
    notes,
  };
}

async function main() {
  const genres: readonly GenreId[] = ['rnb', 'swag', 'gfunk', 'ballad'];
  const detuneOptions = [0, -38, -22, 18, 35, -12, 27, -44, 10, -28, 42, -16] as const;
  const totalSongs = 60;

  let bpmPass = 0;
  let tunPass = 0;
  let keyPass = 0;
  const perGenre: Record<GenreId, { n: number; bpm: number; tun: number; key: number }> = {
    rnb: { n: 0, bpm: 0, tun: 0, key: 0 },
    swag: { n: 0, bpm: 0, tun: 0, key: 0 },
    gfunk: { n: 0, bpm: 0, tun: 0, key: 0 },
    ballad: { n: 0, bpm: 0, tun: 0, key: 0 },
  };
  const misses: string[] = [];

  const t0 = performance.now();
  for (let i = 0; i < totalSongs; i += 1) {
    const genre = genres[i % 4] ?? 'rnb';
    const seed = 5000 + i * 37;
    const gw = {
      rnb: genre === 'rnb' ? 1 : 0,
      swag: genre === 'swag' ? 1 : 0,
      gfunk: genre === 'gfunk' ? 1 : 0,
      ballad: genre === 'ballad' ? 1 : 0,
    };
    const targetDetune = detuneOptions[i % detuneOptions.length] ?? 0;

    const { project } = generateVerifiedSong({
      seed,
      genreWeights: gw,
      detuneCentsOverride: targetDetune,
    });
    const sliced = sliceHookWindow(project, 6);

    const host = await DspWasmInstance.fromBytes(wasmBytes, 48_000, project.seed);
    const rendered = renderProjectStereo(host, sliced, {
      maxBars: 6,
      tailSeconds: 0.2,
      hq: false,
    });
    host.dispose();

    const res = analyzeReferenceAudio(rendered.left, rendered.right, rendered.sampleRate);
    const bpmOk = Math.abs(res.bpm - project.bpm) <= 0.5;
    let tunDiff = Math.abs(res.tuningCents - project.detuneCents);
    if (tunDiff > 50) tunDiff = 100 - tunDiff;
    const tunOk = tunDiff <= 5.0;
    const topKey = res.keyCandidates[0];
    const keyOk =
      topKey !== undefined &&
      isExactOrRelativeKeyMatch(project.keyRoot, project.scale, topKey.root, topKey.scale);

    perGenre[genre].n += 1;
    if (bpmOk) {
      bpmPass += 1;
      perGenre[genre].bpm += 1;
    }
    if (tunOk) {
      tunPass += 1;
      perGenre[genre].tun += 1;
    }
    if (keyOk) {
      keyPass += 1;
      perGenre[genre].key += 1;
    }
    if (!bpmOk || !tunOk || !keyOk) {
      misses.push(
        `#${String(i + 1).padStart(2, '0')} [${genre}] BPM ${project.bpm}->${res.bpm} (${bpmOk ? 'ok' : 'MISS'}), Tun ${project.detuneCents}c->${res.tuningCents}c (${tunOk ? 'ok' : 'MISS'}), Key ${project.keyRoot} ${project.scale}->${topKey?.root ?? '-'} ${topKey?.scale ?? '-'} (${keyOk ? 'ok' : 'MISS'})`,
      );
    }
  }

  const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
  const bpmPct = (bpmPass / totalSongs) * 100;
  const tunPct = (tunPass / totalSongs) * 100;
  const keyPct = (keyPass / totalSongs) * 100;

  console.log(`\n=== ANA-06 60-Song Synthesized Benchmark (${elapsedSec}s) ===`);
  console.log(`BPM ±0.5     : ${bpmPass}/${totalSongs} (${bpmPct.toFixed(1)}%) [target >= 95%]`);
  console.log(`Tuning ±5c   : ${tunPass}/${totalSongs} (${tunPct.toFixed(1)}%) [target >= 95%]`);
  console.log(`Key/Relative : ${keyPass}/${totalSongs} (${keyPct.toFixed(1)}%) [target >= 85%]`);
  console.log('\nPer-genre breakdown:');
  for (const g of genres) {
    const s = perGenre[g];
    console.log(
      `  ${g.padEnd(7)}: BPM ${s.bpm}/${s.n} (${((s.bpm / s.n) * 100).toFixed(1)}%), Tun ${s.tun}/${s.n} (${((s.tun / s.n) * 100).toFixed(1)}%), Key ${s.key}/${s.n} (${((s.key / s.n) * 100).toFixed(1)}%)`,
    );
  }
  if (misses.length > 0) {
    console.log(`\nMisses (${misses.length}):`);
    for (const m of misses) console.log(' ', m);
  }

  if (bpmPct < 95 || tunPct < 95 || keyPct < 85) {
    process.exitCode = 1;
  }
}

void main();

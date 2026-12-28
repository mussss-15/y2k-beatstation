import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawWasm = path.join(root, 'target', 'wasm32-unknown-unknown', 'release', 'dsp_core.wasm');
const outTargets = [
  path.join(root, 'packages', 'audio-engine', 'wasm', 'dsp_core.wasm'),
  path.join(root, 'apps', 'web', 'public', 'wasm', 'dsp_core.wasm'),
];

console.log('[build:wasm] Compiling crates/dsp-core for wasm32-unknown-unknown (+simd128)...');
execFileSync(
  'cargo',
  ['build', '--manifest-path', path.join(root, 'Cargo.toml'), '-p', 'dsp-core', '--target', 'wasm32-unknown-unknown', '--release'],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      RUSTFLAGS: '-C target-feature=+simd128',
    },
  },
);

if (!fs.existsSync(rawWasm)) {
  throw new Error(`Expected WASM output missing: ${rawWasm}`);
}

const optWasm = path.join(root, 'target', 'wasm32-unknown-unknown', 'release', 'dsp_core.opt.wasm');
try {
  execFileSync(
    'wasm-opt',
    [
      '-O3',
      '--enable-simd',
      '--enable-bulk-memory',
      '--enable-sign-ext',
      '--enable-nontrapping-float-to-int',
      '--enable-mutable-globals',
      rawWasm,
      '-o',
      optWasm,
    ],
    {
      cwd: root,
      stdio: 'inherit',
    },
  );
} catch {
  console.warn('[build:wasm] wasm-opt failed or unavailable, falling back to unoptimized release wasm');
  fs.copyFileSync(rawWasm, optWasm);
}

const finalBytes = fs.readFileSync(optWasm);
for (const dest of outTargets) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, finalBytes);
  console.log(`[build:wasm] Wrote ${dest} (${finalBytes.byteLength} bytes)`);
}

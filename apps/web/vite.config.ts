import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, '../..');

export default defineConfig({
  base: '/y2k-beatstation/',
  plugins: [react()],
  resolve: {
    alias: {
      '@y2k/contracts': path.resolve(root, 'packages/contracts/src/index.ts'),
      '@y2k/audio-engine': path.resolve(root, 'packages/audio-engine/src/index.ts'),
      '@y2k/music-engine': path.resolve(root, 'packages/music-engine/src/index.ts'),
      '@y2k/analyzer': path.resolve(root, 'packages/analyzer/src/index.ts'),
      '@y2k/exporter': path.resolve(root, 'packages/exporter/src/index.ts'),
      '@y2k/presets': path.resolve(root, 'packages/presets/src/index.ts'),
      '@y2k/ui-kit/theme.css': path.resolve(root, 'packages/ui-kit/src/theme.css'),
      '@y2k/ui-kit': path.resolve(root, 'packages/ui-kit/src/index.ts'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
  },
});

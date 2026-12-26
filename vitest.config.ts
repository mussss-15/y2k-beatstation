import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@y2k/contracts': path.resolve(root, 'packages/contracts/src/index.ts'),
      '@y2k/audio-engine': path.resolve(root, 'packages/audio-engine/src/index.ts'),
      '@y2k/music-engine': path.resolve(root, 'packages/music-engine/src/index.ts'),
      '@y2k/analyzer': path.resolve(root, 'packages/analyzer/src/index.ts'),
      '@y2k/exporter': path.resolve(root, 'packages/exporter/src/index.ts'),
      '@y2k/presets': path.resolve(root, 'packages/presets/src/index.ts'),
      '@y2k/ui-kit': path.resolve(root, 'packages/ui-kit/src/index.ts'),
    },
  },
  test: {
    include: ['packages/**/*.test.{ts,tsx}', 'apps/**/*.test.{ts,tsx}', 'qa/**/*.test.{ts,tsx}'],
    exclude: ['qa/e2e/**', '**/node_modules/**', '**/dist/**'],
    environment: 'node',
    globals: false,
  },
});

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { DspWasmInstance, hashStereoPcmF32 } from '../../packages/audio-engine/src/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const wasmPath = path.join(root, 'packages', 'audio-engine', 'wasm', 'dsp_core.wasm');

test.describe('M0 Spikes Verification (M0-02, M0-03)', () => {
  test('Spike A: WASM sine PCM hash matches across Node, Worker, and AudioWorklet', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    // Compute ground-truth Node PCM hash using the exact same WASM binary
    const wasmBytes = fs.readFileSync(wasmPath);
    const nodeInst = await DspWasmInstance.fromBytes(wasmBytes, 48_000, 42);
    nodeInst.setSine(440, 0.25);
    const nodeOut = nodeInst.renderSine(4096, 128);
    const nodeHash = hashStereoPcmF32(nodeOut.left, nodeOut.right);
    nodeInst.dispose();

    await page.goto('./');
    // User gesture click to ensure AudioContext is unlocked even in WebKit
    await page.getByTestId('create-beat-cta').click();
    const playToggle = page.getByTestId('transport-play');
    await expect(playToggle).toHaveAttribute('data-state', 'playing');
    await playToggle.click();

    const browserRes = await page.evaluate(async () => {
      const api = (
        window as unknown as {
          __Y2K_SPIKES__?: {
            runSpikeA: (frames?: number) => Promise<{
              workletHash: string;
              workerHash: string;
              match: boolean;
              frames: number;
            }>;
          };
        }
      ).__Y2K_SPIKES__;
      if (!api) throw new Error('__Y2K_SPIKES__ not attached');
      return api.runSpikeA(4096);
    });

    expect(consoleErrors).toEqual([]);
    expect(browserRes.match).toBe(true);
    expect(browserRes.workerHash).toBe(nodeHash);
    expect(browserRes.workletHash).toBe(nodeHash);
  });

  test('Spike B: Stream 1.5 GB to OPFS via createSyncAccessHandle and read back as File', async ({
    browserName,
  }, testInfo) => {
    // Only run the full 1.5 GB test once on chromium-desktop and a 64 MB disk-backed check on webkit-iphone
    // (other chromium viewports share the same Chromium storage engine)
    if (
      testInfo.project.name !== 'chromium-desktop' &&
      testInfo.project.name !== 'webkit-iphone'
    ) {
      return;
    }

    const os = await import('node:os');
    const { chromium, webkit } = await import('@playwright/test');
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `y2k-opfs-${browserName}-`));
    const targetBytes =
      testInfo.project.name === 'chromium-desktop' ? 1_536 * 1024 * 1024 : 64 * 1024 * 1024;

    const launcher = browserName === 'webkit' ? webkit : chromium;
    const context = await launcher.launchPersistentContext(userDataDir, {
      viewport: { width: 1280, height: 720 },
    });

    try {
      const page = context.pages()[0] ?? (await context.newPage());
      await page.goto('http://127.0.0.1:4173/y2k-beatstation/');

      const memBefore = await page.evaluate(() => {
        const perf = performance as unknown as { memory?: { usedJSHeapSize: number } };
        return perf.memory?.usedJSHeapSize ?? 0;
      });

      const result = await page.evaluate(async (bytes) => {
        const api = (
          window as unknown as {
            __Y2K_SPIKES__?: {
              runSpikeB: (targetBytes?: number) => Promise<{
                written: number;
                fileSize: number;
                headValid: boolean;
                tailValid: boolean;
                elapsedMs: number;
              }>;
            };
          }
        ).__Y2K_SPIKES__;
        if (!api) throw new Error('__Y2K_SPIKES__ not attached');
        return api.runSpikeB(bytes);
      }, targetBytes);

      const memAfter = await page.evaluate(() => {
        const perf = performance as unknown as { memory?: { usedJSHeapSize: number } };
        return perf.memory?.usedJSHeapSize ?? 0;
      });

      expect(result.written).toBe(targetBytes);
      expect(result.fileSize).toBe(targetBytes);
      expect(result.headValid).toBe(true);
      expect(result.tailValid).toBe(true);
      if (memBefore > 0 && memAfter > 0) {
        const deltaMb = (memAfter - memBefore) / (1024 * 1024);
        expect(deltaMb).toBeLessThan(100);
      }
      console.log(
        `[Spike B ${testInfo.project.name}] streamed ${(targetBytes / (1024 * 1024)).toFixed(0)} MiB in ${result.elapsedMs.toFixed(0)} ms`,
      );
    } finally {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});

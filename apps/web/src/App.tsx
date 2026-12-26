import { useCallback, useEffect, useRef, useState } from 'react';
import { hashStereoPcmF32 } from '@y2k/audio-engine';
import { KATI_TOKENS, LUKCHUP_TOKENS } from '@y2k/ui-kit';
import { SoundLab } from './SoundLab.js';

interface SpikeAResult {
  workletHash: string;
  workerHash: string;
  match: boolean;
  frames: number;
}

interface SpikeBResult {
  written: number;
  fileSize: number;
  headValid: boolean;
  tailValid: boolean;
  elapsedMs: number;
}

declare global {
  interface Window {
    __Y2K_SPIKES__?: {
      runSpikeA: (frames?: number) => Promise<SpikeAResult>;
      runSpikeB: (targetBytes?: number) => Promise<SpikeBResult>;
    };
  }
}

export function App() {
  const [playing, setPlaying] = useState(false);
  const [peak, setPeak] = useState(0);
  const [scopeSamples, setScopeSamples] = useState<number[]>([]);
  const [status, setStatus] = useState('พร้อมทดสอบ WASM DSP Core');
  const [spikeAResult, setSpikeAResult] = useState<SpikeAResult | null>(null);
  const [spikeBResult, setSpikeBResult] = useState<SpikeBResult | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const nodeRef = useRef<AudioWorkletNode | null>(null);
  const wasmBytesRef = useRef<ArrayBuffer | null>(null);

  const loadWasmBytes = useCallback(async (): Promise<ArrayBuffer> => {
    if (wasmBytesRef.current) {
      return wasmBytesRef.current.slice(0);
    }
    const resp = await fetch(`${import.meta.env.BASE_URL}wasm/dsp_core.wasm`);
    if (!resp.ok) {
      throw new Error(`Failed to fetch dsp_core.wasm: HTTP ${resp.status}`);
    }
    const buf = await resp.arrayBuffer();
    wasmBytesRef.current = buf;
    return buf.slice(0);
  }, []);

  const ensureWorklet = useCallback(async (): Promise<{
    ctx: AudioContext;
    node: AudioWorkletNode;
  }> => {
    if (ctxRef.current && nodeRef.current) {
      if (ctxRef.current.state === 'suspended') {
        await ctxRef.current.resume();
      }
      return { ctx: ctxRef.current, node: nodeRef.current };
    }

    const ctx = new AudioContext({ sampleRate: 48_000 });
    await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}worklet/dsp-processor.js`);
    const node = new AudioWorkletNode(ctx, 'dsp-core-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    node.connect(ctx.destination);

    const wasmBytes = await loadWasmBytes();
    await new Promise<void>((resolve, reject) => {
      const onMsg = (ev: MessageEvent) => {
        const data = ev.data as { type?: string; message?: string };
        if (data.type === 'ready') {
          node.port.removeEventListener('message', onMsg);
          resolve();
        } else if (data.type === 'error') {
          node.port.removeEventListener('message', onMsg);
          reject(new Error(data.message ?? 'Worklet init failed'));
        }
      };
      node.port.addEventListener('message', onMsg);
      node.port.start();
      node.port.postMessage(
        { type: 'init', wasmBytes, sampleRate: 48_000, seed: 42 },
        [wasmBytes],
      );
    });

    node.port.addEventListener('message', (ev: MessageEvent) => {
      const data = ev.data as { type?: string; peak?: number; scope?: number[] };
      if (data.type === 'meter') {
        if (typeof data.peak === 'number') setPeak(data.peak);
        if (Array.isArray(data.scope)) setScopeSamples(data.scope);
      }
    });

    ctxRef.current = ctx;
    nodeRef.current = node;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return { ctx, node };
  }, [loadWasmBytes]);

  const runSpikeA = useCallback(
    async (frames = 4096): Promise<SpikeAResult> => {
      const wasmForWorker = await loadWasmBytes();

      const workerHash = await new Promise<string>((resolve, reject) => {
        const worker = new Worker(new URL('./workers/spike-worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (ev: MessageEvent) => {
          const data = ev.data as { type?: string; hash?: string; message?: string };
          worker.terminate();
          if (data.type === 'spikeA:ok' && data.hash) {
            resolve(data.hash);
          } else {
            reject(new Error(data.message ?? 'Spike A worker failed'));
          }
        };
        worker.onerror = (err) => {
          worker.terminate();
          reject(new Error(err.message));
        };
        worker.postMessage(
          {
            type: 'spikeA',
            wasmBytes: wasmForWorker,
            sampleRate: 48_000,
            seed: 42,
            freqHz: 440,
            gain: 0.25,
            frames,
          },
          [wasmForWorker],
        );
      });

      const { node } = await ensureWorklet();
      const workletHash = await new Promise<string>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Worklet capture timeout')), 15_000);
        const onMsg = (ev: MessageEvent) => {
          const data = ev.data as { type?: string; left?: ArrayBuffer; right?: ArrayBuffer };
          if (data.type === 'captured' && data.left && data.right) {
            window.clearTimeout(timer);
            node.port.removeEventListener('message', onMsg);
            const hash = hashStereoPcmF32(new Float32Array(data.left), new Float32Array(data.right));
            resolve(hash);
          }
        };
        node.port.addEventListener('message', onMsg);
        node.port.postMessage({
          type: 'capture',
          sampleRate: 48_000,
          seed: 42,
          freqHz: 440,
          gain: 0.25,
          frames,
        });
      });

      const res: SpikeAResult = {
        workletHash,
        workerHash,
        match: workletHash === workerHash,
        frames,
      };
      setSpikeAResult(res);
      return res;
    },
    [ensureWorklet, loadWasmBytes],
  );

  const runSpikeB = useCallback(async (targetBytes = 1_536 * 1024 * 1024): Promise<SpikeBResult> => {
    const res = await new Promise<SpikeBResult>((resolve, reject) => {
      const worker = new Worker(new URL('./workers/spike-worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent) => {
        const data = ev.data as {
          type?: string;
          written?: number;
          fileSize?: number;
          headValid?: boolean;
          tailValid?: boolean;
          elapsedMs?: number;
          message?: string;
        };
        worker.terminate();
        if (
          data.type === 'spikeB:ok' &&
          typeof data.written === 'number' &&
          typeof data.fileSize === 'number' &&
          typeof data.headValid === 'boolean' &&
          typeof data.tailValid === 'boolean' &&
          typeof data.elapsedMs === 'number'
        ) {
          resolve({
            written: data.written,
            fileSize: data.fileSize,
            headValid: data.headValid,
            tailValid: data.tailValid,
            elapsedMs: data.elapsedMs,
          });
        } else {
          reject(new Error(data.message ?? 'Spike B worker failed'));
        }
      };
      worker.onerror = (err) => {
        worker.terminate();
        reject(new Error(err.message));
      };
      worker.postMessage({
        type: 'spikeB',
        targetBytes,
        chunkBytes: 4 * 1024 * 1024,
      });
    });
    setSpikeBResult(res);
    return res;
  }, []);

  useEffect(() => {
    window.__Y2K_SPIKES__ = { runSpikeA, runSpikeB };
    return () => {
      delete window.__Y2K_SPIKES__;
    };
  }, [runSpikeA, runSpikeB]);

  const togglePlay = async () => {
    try {
      const { node } = await ensureWorklet();
      if (playing) {
        node.port.postMessage({ type: 'stop' });
        setPlaying(false);
        setStatus('หยุดเสียงแล้ว');
      } else {
        node.port.postMessage({ type: 'setSine', freqHz: 440, gain: 0.25 });
        node.port.postMessage({ type: 'play' });
        setPlaying(true);
        setStatus('กำลังเล่น WASM AudioWorklet (440 Hz)');
      }
    } catch (err) {
      setStatus(`เกิดข้อผิดพลาด: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <main
      style={{
        minHeight: '100dvh',
        backgroundColor: KATI_TOKENS.kati50,
        color: KATI_TOKENS.ink900,
        fontFamily: 'system-ui, sans-serif',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        maxWidth: '480px',
        margin: '0 auto',
      }}
    >
      <header
        style={{
          backgroundColor: KATI_TOKENS.kati0,
          border: `1.5px solid ${KATI_TOKENS.kati200}`,
          borderRadius: '14px',
          padding: '16px',
        }}
      >
        <h1 style={{ margin: 0, fontSize: '22px' }}>y2k-beatstation</h1>
        <p style={{ margin: '6px 0 0', color: KATI_TOKENS.ink700, fontSize: '14px' }}>
          M0 Foundation — Rust/WASM DSP Core, OPFS Streaming & ZIP64 Verified
        </p>
      </header>

      <section
        style={{
          backgroundColor: KATI_TOKENS.kati0,
          border: `1.5px solid ${KATI_TOKENS.kati200}`,
          borderRadius: '14px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <button
          type="button"
          onClick={() => void togglePlay()}
          style={{
            minHeight: '48px',
            borderRadius: '999px',
            border: `1.5px solid ${LUKCHUP_TOKENS.mint.deep}`,
            backgroundColor: playing ? LUKCHUP_TOKENS.daeng.fill : LUKCHUP_TOKENS.mint.fill,
            color: KATI_TOKENS.ink900,
            fontWeight: 700,
            fontSize: '16px',
            cursor: 'pointer',
            boxShadow: `0 2px 0 ${LUKCHUP_TOKENS.mint.deep}`,
          }}
        >
          {playing ? 'หยุดเสียง (STOP)' : 'เล่นทดสอบ WASM (PLAY)'}
        </button>

        <div style={{ fontSize: '14px', color: KATI_TOKENS.ink700 }} data-testid="audio-status">
          {status} | Peak: {peak.toFixed(3)}
        </div>
      </section>

      <SoundLab ensureWorklet={ensureWorklet} scopeSamples={scopeSamples} peak={peak} />

      {spikeAResult && (
        <pre
          data-testid="spike-a-result"
          style={{
            backgroundColor: KATI_TOKENS.kati100,
            padding: '12px',
            borderRadius: '8px',
            fontSize: '12px',
            overflowX: 'auto',
          }}
        >
          {JSON.stringify(spikeAResult, null, 2)}
        </pre>
      )}

      {spikeBResult && (
        <pre
          data-testid="spike-b-result"
          style={{
            backgroundColor: KATI_TOKENS.kati100,
            padding: '12px',
            borderRadius: '8px',
            fontSize: '12px',
            overflowX: 'auto',
          }}
        >
          {JSON.stringify(spikeBResult, null, 2)}
        </pre>
      )}
    </main>
  );
}

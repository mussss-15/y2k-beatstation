import { analyzeReferenceAudio, type ReferenceAnalysis } from '@y2k/analyzer';

interface AnalyzeRequest {
  readonly type: 'analyze';
  readonly left: ArrayBuffer;
  readonly right: ArrayBuffer;
  readonly sampleRate: number;
}

/**
 * ANA-01: Dedicated Web Worker for 100%-local reference audio analysis.
 * Zero network calls — audio never leaves the device, and even 10-minute files never block UI.
 */
self.onmessage = (event: MessageEvent<AnalyzeRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'analyze') return;
  try {
    const left = new Float32Array(msg.left);
    const right = new Float32Array(msg.right);
    const analysis: ReferenceAnalysis = analyzeReferenceAudio(left, right, msg.sampleRate);
    self.postMessage({ type: 'analyze:ok', analysis });
  } catch (err) {
    self.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};

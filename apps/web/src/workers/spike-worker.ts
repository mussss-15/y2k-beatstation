import { DspWasmInstance, hashStereoPcmF32 } from '@y2k/audio-engine';

interface SpikeARequest {
  type: 'spikeA';
  wasmBytes: ArrayBuffer;
  sampleRate: number;
  seed: number;
  freqHz: number;
  gain: number;
  frames: number;
}

interface SpikeBRequest {
  type: 'spikeB';
  targetBytes: number;
  chunkBytes: number;
}

type WorkerRequest = SpikeARequest | SpikeBRequest;

interface SyncAccessHandleLike {
  truncate(newSize: number): void;
  write(buffer: ArrayBufferView, options?: { at?: number }): number;
  read(buffer: ArrayBufferView, options?: { at?: number }): number;
  flush(): void;
  getSize(): number;
  close(): void;
}

interface FileHandleWithSync extends FileSystemFileHandle {
  createSyncAccessHandle(): Promise<SyncAccessHandleLike>;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'spikeA') {
      const inst = await DspWasmInstance.fromBytes(msg.wasmBytes, msg.sampleRate, msg.seed);
      inst.setSine(msg.freqHz, msg.gain);
      const { left, right } = inst.renderSine(msg.frames, 128);
      const hash = hashStereoPcmF32(left, right);
      inst.dispose();
      self.postMessage({ type: 'spikeA:ok', hash, frames: msg.frames });
      return;
    }

    if (msg.type === 'spikeB') {
      const root = await navigator.storage.getDirectory();
      const fileName = 'spike-b-stream-test.bin';
      const handle = (await root.getFileHandle(fileName, { create: true })) as FileHandleWithSync;
      const syncHandle = await handle.createSyncAccessHandle();

      const t0 = performance.now();
      const chunkBytes = Math.max(65_536, msg.chunkBytes);
      const chunk = new Uint8Array(chunkBytes);
      // Fill with deterministic non-zero pattern
      for (let i = 0; i < chunkBytes; i += 1) {
        chunk[i] = (i * 31 + 17) & 0xff;
      }

      syncHandle.truncate(0);
      let written = 0;
      while (written < msg.targetBytes) {
        const toWrite = Math.min(chunkBytes, msg.targetBytes - written);
        const view = toWrite === chunkBytes ? chunk : chunk.subarray(0, toWrite);
        const n = syncHandle.write(view, { at: written });
        if (n !== toWrite) {
          throw new Error(`Short OPFS write at ${written}: wrote ${n}, expected ${toWrite}`);
        }
        written += n;
      }
      syncHandle.flush();
      const sizeOnDisk = syncHandle.getSize();
      syncHandle.close();

      // Read back via File without loading full file into RAM
      const file = await handle.getFile();
      const headBytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
      const tailOffset = Math.max(0, file.size - 64);
      const tailBytes = new Uint8Array(await file.slice(tailOffset, file.size).arrayBuffer());

      let headValid = true;
      for (let i = 0; i < headBytes.length; i += 1) {
        if (headBytes[i] !== ((i * 31 + 17) & 0xff)) {
          headValid = false;
          break;
        }
      }
      let tailValid = true;
      for (let i = 0; i < tailBytes.length; i += 1) {
        const idxInChunk = (tailOffset + i) % chunkBytes;
        if (tailBytes[i] !== ((idxInChunk * 31 + 17) & 0xff)) {
          tailValid = false;
          break;
        }
      }

      const elapsedMs = performance.now() - t0;
      await root.removeEntry(fileName);

      self.postMessage({
        type: 'spikeB:ok',
        written,
        sizeOnDisk,
        fileSize: file.size,
        headValid,
        tailValid,
        elapsedMs,
      });
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};

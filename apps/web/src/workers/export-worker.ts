import { DspWasmInstance } from '@y2k/audio-engine';
import type { ProjectV1 } from '@y2k/contracts';
import {
  buildExportZipStream,
  type ExportOptions,
  type ExportPackId,
  type ExportResultSummary,
  type Zip64Sink,
} from '@y2k/exporter';

interface ExportWorkerStartMsg {
  readonly type: 'start';
  readonly wasmBytes: ArrayBuffer;
  readonly project: ProjectV1;
  readonly pack: ExportPackId;
  readonly sampleRate: 44100 | 48000;
  readonly bitDepth: 16 | 24;
  readonly monoEligibleStems: boolean;
  readonly forceZeroDetune: boolean;
  readonly track16BandLabGroup: number;
  readonly filename: string;
}

interface ExportWorkerCancelMsg {
  readonly type: 'cancel';
}

type ExportWorkerMsg = ExportWorkerStartMsg | ExportWorkerCancelMsg;

interface SyncAccessHandleLike {
  truncate(newSize: number): void;
  write(buffer: ArrayBufferView, options?: { at?: number }): number;
  read(buffer: ArrayBufferView, options?: { at?: number }): number;
  getSize(): number;
  flush(): void;
  close(): void;
}

interface FileHandleWithSync extends FileSystemFileHandle {
  createSyncAccessHandle(): Promise<SyncAccessHandleLike>;
}

let activeController: AbortController | null = null;

/**
 * EXP-01, EXP-02: Dedicated Streaming Export Worker.
 * Writes ZIP64 STORE chunks directly into OPFS via createSyncAccessHandle when available
 * (returning a disk-backed File without keeping GBs in RAM), with safe fallback to Blob chunks
 * when OPFS sync access is unavailable. Supports cancellation via AbortController.
 */
self.onmessage = async (event: MessageEvent<ExportWorkerMsg>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'cancel') {
    activeController?.abort();
    return;
  }

  if (msg.type === 'start') {
    activeController = new AbortController();
    const signal = activeController.signal;
    let opfsRoot: FileSystemDirectoryHandle | null = null;
    let opfsFileName: string | null = null;
    let syncHandle: SyncAccessHandleLike | null = null;

    try {
      const host = await DspWasmInstance.fromBytes(msg.wasmBytes, 48_000, msg.project.seed);

      let sink: Zip64Sink;
      const fallbackChunks: Uint8Array[] = [];
      let useOpfs = false;
      let opfsOffset = 0;

      // Attempt OPFS streaming first (EXP-02)
      try {
        if (navigator.storage && 'getDirectory' in navigator.storage) {
          opfsRoot = await navigator.storage.getDirectory();
          opfsFileName = `y2k-export-${Date.now()}.zip`;
          const fh = (await opfsRoot.getFileHandle(opfsFileName, { create: true })) as FileHandleWithSync;
          if ('createSyncAccessHandle' in fh) {
            syncHandle = await fh.createSyncAccessHandle();
            syncHandle.truncate(0);
            useOpfs = true;
          }
        }
      } catch {
        useOpfs = false;
      }

      if (useOpfs && syncHandle) {
        const handle = syncHandle;
        sink = {
          write(chunk: Uint8Array) {
            const n = handle.write(chunk, { at: opfsOffset });
            opfsOffset += n;
          },
        };
      } else {
        sink = {
          write(chunk: Uint8Array) {
            fallbackChunks.push(chunk.slice());
          },
        };
      }

      const opts: ExportOptions = {
        pack: msg.pack,
        sampleRate: msg.sampleRate,
        bitDepth: msg.bitDepth,
        monoEligibleStems: msg.monoEligibleStems,
        forceZeroDetune: msg.forceZeroDetune,
        track16BandLabGroup: msg.track16BandLabGroup,
        hq: true,
        signal,
        onProgress: (p) => {
          self.postMessage({ type: 'progress', phase: p.phase, percent: p.percent });
        },
      };

      const summary: ExportResultSummary = await buildExportZipStream(host, msg.project, sink, opts);
      host.dispose();

      if (useOpfs && syncHandle && opfsRoot && opfsFileName) {
        syncHandle.flush();
        syncHandle.close();
        syncHandle = null;
        const fh = await opfsRoot.getFileHandle(opfsFileName);
        const file = await fh.getFile();
        // Post disk-backed File reference + cleanup handle name so UI can download & remove temp file
        self.postMessage({
          type: 'done',
          file,
          opfsFileName,
          filename: msg.filename,
          summary: {
            totalZipBytes: Number(summary.totalZipBytes),
            fileCount: summary.fileCount,
            integratedLufs: summary.integratedLufs,
            truePeakDbtp: summary.truePeakDbtp,
            uniformTrimDb: summary.uniformTrimDb,
            nullTestRmsDbfs: summary.nullTestRmsDbfs,
          },
        });
      } else {
        const blobParts = fallbackChunks.map((c) => {
          const ab = new ArrayBuffer(c.byteLength);
          new Uint8Array(ab).set(c);
          return ab;
        });
        const blob = new Blob(blobParts, { type: 'application/zip' });
        self.postMessage({
          type: 'done',
          file: blob,
          opfsFileName: null,
          filename: msg.filename,
          summary: {
            totalZipBytes: Number(summary.totalZipBytes),
            fileCount: summary.fileCount,
            integratedLufs: summary.integratedLufs,
            truePeakDbtp: summary.truePeakDbtp,
            uniformTrimDb: summary.uniformTrimDb,
            nullTestRmsDbfs: summary.nullTestRmsDbfs,
          },
        });
      }
    } catch (err) {
      if (syncHandle) {
        try {
          syncHandle.close();
        } catch {
          // ignore
        }
      }
      if (opfsRoot && opfsFileName) {
        await opfsRoot.removeEntry(opfsFileName).catch(() => undefined);
      }
      self.postMessage({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      activeController = null;
    }
  }
};

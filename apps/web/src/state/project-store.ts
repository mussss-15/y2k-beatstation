import { parseAndMigrateProject, PROJECT_SCHEMA_VERSION, type ProjectV1 } from '@y2k/contracts';
import { StreamingZip64Writer } from '@y2k/exporter';

export interface HistoryEntry {
  readonly project: ProjectV1;
  readonly label: string;
  readonly timestamp: number;
}

/**
 * PRJ-01: Immutable Undo/Redo history manager supporting >= 250 steps (spec >= 200)
 * with gesture coalescing so continuous knob/fader drags count as a single undo step.
 */
export class HistoryStore {
  private past: HistoryEntry[] = [];
  private present: HistoryEntry;
  private future: HistoryEntry[] = [];
  private readonly maxSteps: number;
  private gestureSnapshot: HistoryEntry | null = null;
  private gestureLabel = '';

  constructor(initial: ProjectV1, maxSteps = 600) {
    this.maxSteps = Math.max(250, maxSteps);
    this.present = {
      project: initial,
      label: 'init',
      timestamp: Date.now(),
    };
  }

  get current(): ProjectV1 {
    return this.present.project;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoCount(): number {
    return this.past.length;
  }

  get redoCount(): number {
    return this.future.length;
  }

  /** Replace current state cleanly (e.g. loading another project). */
  reset(next: ProjectV1, label = 'load'): void {
    this.past = [];
    this.future = [];
    this.gestureSnapshot = null;
    this.present = {
      project: next,
      label,
      timestamp: Date.now(),
    };
  }

  /** Record a discrete edit into Undo history. */
  apply(next: ProjectV1, label: string): ProjectV1 {
    this.past.push(this.present);
    if (this.past.length > this.maxSteps) {
      this.past.shift();
    }
    this.present = {
      project: next,
      label,
      timestamp: Date.now(),
    };
    this.future = [];
    return this.present.project;
  }

  /** Begin a continuous gesture (knob/fader/piano-roll drag). */
  beginGesture(label: string): void {
    if (!this.gestureSnapshot) {
      this.gestureSnapshot = this.present;
      this.gestureLabel = label;
    }
  }

  /** Update live state during drag without pushing intermediate undo frames. */
  updateGesture(next: ProjectV1): ProjectV1 {
    if (!this.gestureSnapshot) {
      this.gestureSnapshot = this.present;
      this.gestureLabel = 'drag';
    }
    this.present = {
      project: next,
      label: this.gestureLabel,
      timestamp: Date.now(),
    };
    return this.present.project;
  }

  /** Commit drag gesture as ONE single Undo step if anything changed. */
  commitGesture(): ProjectV1 {
    if (!this.gestureSnapshot) return this.present.project;
    const before = this.gestureSnapshot;
    this.gestureSnapshot = null;
    if (before.project !== this.present.project) {
      this.past.push(before);
      if (this.past.length > this.maxSteps) {
        this.past.shift();
      }
      this.future = [];
    }
    return this.present.project;
  }

  undo(): ProjectV1 | null {
    if (this.gestureSnapshot) {
      this.commitGesture();
    }
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(this.present);
    this.present = prev;
    return this.present.project;
  }

  redo(): ProjectV1 | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(this.present);
    this.present = next;
    return this.present.project;
  }
}

/**
 * ARC-11: Render worker pool sizing — desktop max 4, mobile 1–2 based on cores & deviceMemory.
 */
export function getRecommendedRenderWorkerCount(opts?: {
  readonly isMobile?: boolean;
  readonly hardwareConcurrency?: number;
  readonly deviceMemoryGb?: number;
}): number {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const isMobile =
    opts?.isMobile ??
    (typeof window !== 'undefined' ? window.innerWidth <= 844 && 'ontouchstart' in window : false);
  const cores = Math.max(1, opts?.hardwareConcurrency ?? nav?.hardwareConcurrency ?? 4);
  const mem = opts?.deviceMemoryGb ?? ((nav as unknown as { deviceMemory?: number } | undefined)?.deviceMemory ?? 4);

  if (isMobile) {
    if (mem <= 3 || cores <= 2) return 1;
    return Math.min(2, Math.max(1, Math.floor(cores / 2)));
  }
  if (mem <= 2) return 1;
  return Math.max(1, Math.min(4, Math.floor(cores / 2) || 1));
}

export interface UserSampleAsset {
  readonly id: string;
  readonly filename: string;
  readonly bytes: Uint8Array;
}

/**
 * PRJ-03: Serialize ProjectV1 into canonical `.y2kproj.json` string.
 */
export function exportProjectJson(project: ProjectV1): string {
  return JSON.stringify(project, null, 2);
}

const MAX_PROJECT_JSON_BYTES = 16 * 1024 * 1024;
const MAX_ZIP_EXTRACT_BYTES = 128 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 512;

/**
 * PRJ-03 / SEC-01: Parse and validate `.y2kproj.json` with size cap and schema check.
 */
export function importProjectJson(raw: string): ProjectV1 {
  if (raw.length > MAX_PROJECT_JSON_BYTES) {
    throw new Error(`Project JSON exceeds ${MAX_PROJECT_JSON_BYTES} byte safety limit (SEC-01)`);
  }
  const parsed: unknown = JSON.parse(raw);
  return parseAndMigrateProject(parsed);
}

/**
 * PRJ-03: Bundle ProjectV1 + user sample binaries into a standard `.y2kpack` (ZIP64 STORE).
 */
export async function exportProjectPack(
  project: ProjectV1,
  samples: readonly UserSampleAsset[] = [],
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = new StreamingZip64Writer({
    write(chunk: Uint8Array) {
      chunks.push(chunk.slice());
    },
  });

  const enc = new TextEncoder();
  await writer.beginFile('project.y2kproj.json');
  await writer.writeChunk(enc.encode(exportProjectJson(project)));
  await writer.endFile();

  for (const s of samples) {
    const safeName = s.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    await writer.beginFile(`samples/${safeName}`);
    await writer.writeChunk(s.bytes);
    await writer.endFile();
  }

  await writer.finalize();
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/**
 * Minimal standards-compliant ZIP/ZIP64 STORE reader using Central Directory records (PRJ-03, SEC-01).
 * Guards against ZIP bombs (entry count, uncompressed total size, out-of-bounds slices) and path traversal.
 */
export function parseZipStoreEntries(zipBytes: Uint8Array): Map<string, Uint8Array> {
  if (zipBytes.byteLength > MAX_ZIP_EXTRACT_BYTES) {
    throw new Error(`.y2kpack exceeds ${MAX_ZIP_EXTRACT_BYTES} byte safety cap (SEC-01)`);
  }
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const dec = new TextDecoder();
  const entries = new Map<string, Uint8Array>();

  // Locate End of Central Directory (0x06054b50) scanning backwards from end
  let eocdOff = -1;
  const minOff = Math.max(0, zipBytes.byteLength - 65557);
  for (let i = zipBytes.byteLength - 22; i >= minOff; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) {
    throw new Error('Invalid .y2kpack archive: EOCD signature not found');
  }

  let cdOffset = view.getUint32(eocdOff + 16, true);
  let cdCount = view.getUint16(eocdOff + 10, true);

  // Check ZIP64 EOCD Locator immediately before EOCD (20 bytes)
  if (eocdOff >= 20 && view.getUint32(eocdOff - 20, true) === 0x07064b50) {
    const z64Off = Number(view.getBigUint64(eocdOff - 12, true));
    if (z64Off >= 0 && z64Off + 56 <= zipBytes.byteLength && view.getUint32(z64Off, true) === 0x06064b50) {
      cdCount = Number(view.getBigUint64(z64Off + 32, true));
      cdOffset = Number(view.getBigUint64(z64Off + 48, true));
    }
  }

  if (cdCount > MAX_ZIP_ENTRIES) {
    throw new Error(`.y2kpack entry count ${cdCount} exceeds limit ${MAX_ZIP_ENTRIES} (SEC-01)`);
  }

  let totalExtractedBytes = 0;
  let pos = cdOffset;
  for (let idx = 0; idx < cdCount; idx += 1) {
    if (pos + 46 > zipBytes.byteLength || view.getUint32(pos, true) !== 0x02014b50) {
      throw new Error(`Invalid .y2kpack central directory entry at index ${idx}`);
    }
    const method = view.getUint16(pos + 10, true);
    if (method !== 0) {
      throw new Error(`Unsupported compression method ${method} in .y2kpack (expected STORE=0)`);
    }
    let compSize = view.getUint32(pos + 20, true);
    let uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    let localOff = view.getUint32(pos + 42, true);

    const name = dec.decode(zipBytes.subarray(pos + 46, pos + 46 + nameLen));
    if (!name || name.startsWith('/') || name.includes('..') || name.includes('\\')) {
      throw new Error(`Unsafe archive entry path rejected: ${name} (SEC-01)`);
    }
    const extraStart = pos + 46 + nameLen;
    const extraEnd = extraStart + extraLen;

    // Parse ZIP64 extended information extra field (0x0001) if needed
    let ep = extraStart;
    while (ep + 4 <= extraEnd) {
      const headerId = view.getUint16(ep, true);
      const dataSize = view.getUint16(ep + 2, true);
      ep += 4;
      if (headerId === 0x0001) {
        let fp = ep;
        if (uncompSize === 0xffffffff && fp + 8 <= ep + dataSize) {
          uncompSize = Number(view.getBigUint64(fp, true));
          fp += 8;
        }
        if (compSize === 0xffffffff && fp + 8 <= ep + dataSize) {
          compSize = Number(view.getBigUint64(fp, true));
          fp += 8;
        }
        if (localOff === 0xffffffff && fp + 8 <= ep + dataSize) {
          localOff = Number(view.getBigUint64(fp, true));
        }
      }
      ep += dataSize;
    }

    if (compSize !== uncompSize || compSize < 0) {
      throw new Error(`Corrupt STORE size mismatch for ${name} (SEC-01)`);
    }
    totalExtractedBytes += uncompSize;
    if (totalExtractedBytes > MAX_ZIP_EXTRACT_BYTES) {
      throw new Error(`.y2kpack uncompressed size exceeds ${MAX_ZIP_EXTRACT_BYTES} byte cap (SEC-01)`);
    }

    // Read Local File Header to locate actual payload bytes
    if (localOff + 30 > zipBytes.byteLength || view.getUint32(localOff, true) !== 0x04034b50) {
      throw new Error(`Invalid local file header for ${name}`);
    }
    const lfhNameLen = view.getUint16(localOff + 26, true);
    const lfhExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lfhNameLen + lfhExtraLen;
    if (dataStart + compSize > zipBytes.byteLength) {
      throw new Error(`Out-of-bounds payload slice for ${name} (SEC-01)`);
    }
    entries.set(name, zipBytes.slice(dataStart, dataStart + compSize));

    pos = extraEnd + commentLen;
  }
  return entries;
}

/**
 * PRJ-03: Import `.y2kpack` back into ProjectV1 + user samples.
 */
export function importProjectPack(zipBytes: Uint8Array): {
  project: ProjectV1;
  samples: UserSampleAsset[];
} {
  const entries = parseZipStoreEntries(zipBytes);
  const projBytes = entries.get('project.y2kproj.json');
  if (!projBytes) {
    throw new Error('.y2kpack missing project.y2kproj.json');
  }
  const project = importProjectJson(new TextDecoder().decode(projBytes));
  const samples: UserSampleAsset[] = [];
  for (const [path, bytes] of entries.entries()) {
    if (path.startsWith('samples/') && bytes.byteLength > 0) {
      const filename = path.slice('samples/'.length);
      samples.push({ id: filename, filename, bytes });
    }
  }
  return { project, samples };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    bin += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * PRJ-04: Compress ProjectV1 into a URL fragment (`#share=z1.<b64url>`) when no user samples exist.
 * Starts reading the TransformStream before writing to prevent backpressure deadlock on >64KB JSON.
 */
export async function encodeProjectShareFragment(
  project: ProjectV1,
  hasUserSamples = false,
): Promise<string> {
  if (hasUserSamples) {
    throw new Error('Cannot create URL share link when project includes custom user samples — export .y2kpack instead');
  }
  const rawBytes = new TextEncoder().encode(JSON.stringify(project));
  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('deflate-raw');
    const readPromise = new Response(cs.readable).arrayBuffer();
    const writer = cs.writable.getWriter();
    void writer.write(rawBytes).then(() => writer.close());
    const compressed = new Uint8Array(await readPromise);
    return `#share=z1.${bytesToBase64Url(compressed)}`;
  }
  return `#share=u1.${bytesToBase64Url(rawBytes)}`;
}

export async function decodeProjectShareFragment(fragment: string): Promise<ProjectV1 | null> {
  const match = /^#?share=(z1|u1)\.([A-Za-z0-9_-]+)$/.exec(fragment.trim());
  if (!match) return null;
  const mode = match[1];
  const payload = match[2];
  if (!payload) return null;
  const bytes = base64UrlToBytes(payload);
  let jsonStr: string;
  if (mode === 'z1') {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('DecompressionStream unavailable to decode shared project');
    }
    const ds = new DecompressionStream('deflate-raw');
    const readPromise = new Response(ds.readable).arrayBuffer();
    const writer = ds.writable.getWriter();
    const ab = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(ab).set(bytes);
    void writer.write(new Uint8Array(ab)).then(() => writer.close());
    const inflated = new Uint8Array(await readPromise);
    jsonStr = new TextDecoder().decode(inflated);
  } else {
    jsonStr = new TextDecoder().decode(bytes);
  }
  return importProjectJson(jsonStr);
}

export interface StoredSnapshot {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly createdAt: string;
  readonly project: ProjectV1;
}

export interface ProjectSummary {
  readonly id: string;
  readonly title: string;
  readonly bpm: number;
  readonly keyRoot: string;
  readonly updatedAt: string;
}

const DB_NAME = 'y2k-beatstation-db';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('snapshots')) {
        db.createObjectStore('snapshots', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

/**
 * PRJ-02: IndexedDB persistence for multi-project storage, <1s auto-save, crash recovery, and named snapshots.
 */
export const projectDb = {
  async saveProject(project: ProjectV1): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['projects', 'meta'], 'readwrite');
      tx.objectStore('projects').put(project);
      tx.objectStore('meta').put({
        key: 'autosave_latest',
        projectId: project.id,
        schemaVersion: PROJECT_SCHEMA_VERSION,
        savedAt: new Date().toISOString(),
        project,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB save failed'));
    });
    db.close();
  },

  async loadLatestAutosave(): Promise<ProjectV1 | null> {
    try {
      const db = await openDb();
      const rec = await new Promise<{ project?: unknown } | undefined>((resolve, reject) => {
        const tx = db.transaction('meta', 'readonly');
        const req = tx.objectStore('meta').get('autosave_latest');
        req.onsuccess = () => resolve(req.result as { project?: unknown } | undefined);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (rec?.project) {
        return parseAndMigrateProject(rec.project);
      }
      return null;
    } catch {
      return null;
    }
  },

  async listProjects(): Promise<ProjectSummary[]> {
    try {
      const db = await openDb();
      const all = await new Promise<ProjectV1[]>((resolve, reject) => {
        const tx = db.transaction('projects', 'readonly');
        const req = tx.objectStore('projects').getAll();
        req.onsuccess = () => resolve((req.result as ProjectV1[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return all
        .map((p) => ({
          id: p.id,
          title: p.title,
          bpm: p.bpm,
          keyRoot: p.keyRoot,
          updatedAt: p.updatedAt,
        }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      return [];
    }
  },

  async loadProjectById(id: string): Promise<ProjectV1 | null> {
    try {
      const db = await openDb();
      const rec = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction('projects', 'readonly');
        const req = tx.objectStore('projects').get(id);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rec ? parseAndMigrateProject(rec) : null;
    } catch {
      return null;
    }
  },

  async saveSnapshot(project: ProjectV1, name: string): Promise<StoredSnapshot> {
    const snap: StoredSnapshot = {
      id: `snap_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      projectId: project.id,
      name: name.trim() || `Snapshot ${new Date().toLocaleTimeString()}`,
      createdAt: new Date().toISOString(),
      project: structuredClone(project),
    };
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('snapshots', 'readwrite');
      tx.objectStore('snapshots').put(snap);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Snapshot save failed'));
    });
    db.close();
    return snap;
  },

  async listSnapshots(projectId: string): Promise<StoredSnapshot[]> {
    try {
      const db = await openDb();
      const all = await new Promise<StoredSnapshot[]>((resolve, reject) => {
        const tx = db.transaction('snapshots', 'readonly');
        const req = tx.objectStore('snapshots').getAll();
        req.onsuccess = () => resolve((req.result as StoredSnapshot[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return all
        .filter((s) => s.projectId === projectId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch {
      return [];
    }
  },
};

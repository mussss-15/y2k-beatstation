import { StreamingCrc32 } from './crc32.js';

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const DATA_DESCRIPTOR_SIG = 0x08074b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const ZIP64_EOCD_LOCATOR_SIG = 0x07064b50;
const EOCD_SIG = 0x06054b50;
const ZIP64_EXTRA_ID = 0x0001;
const VERSION_NEEDED_ZIP64 = 45;
const VERSION_MADE_BY = (3 << 8) | 45; // UNIX + 4.5
const METHOD_STORE = 0;
const FLAG_DATA_DESCRIPTOR = 0x0008;
const FLAG_UTF8 = 0x0800;

export interface Zip64Sink {
  write(chunk: Uint8Array): Promise<void> | void;
}

interface CentralEntry {
  nameBytes: Uint8Array;
  crc: number;
  size: bigint;
  localHeaderOffset: bigint;
  dosTime: number;
  dosDate: number;
}

function encodeDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getUTCFullYear()));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function writeU64LE(view: DataView, offset: number, val: bigint): void {
  view.setBigUint64(offset, val, true);
}

/**
 * Streaming ZIP64 STORE archive writer (M0-04, EXP-02).
 * Streams file entries directly into a Zip64Sink without buffering full files in RAM.
 * Always writes ZIP64 headers + 64-bit data descriptors so archives of any size (>4 GiB)
 * remain valid under `unzip -t` and Python `zipfile`.
 */
export class StreamingZip64Writer {
  private readonly sink: Zip64Sink;
  private readonly encoder = new TextEncoder();
  private readonly entries: CentralEntry[] = [];
  private bytesWritten = 0n;
  private activeEntry: {
    nameBytes: Uint8Array;
    localHeaderOffset: bigint;
    crc: StreamingCrc32;
    size: bigint;
    dosTime: number;
    dosDate: number;
  } | null = null;
  private finalized = false;

  constructor(sink: Zip64Sink) {
    this.sink = sink;
  }

  get totalBytesWritten(): bigint {
    return this.bytesWritten;
  }

  private async emit(buf: Uint8Array): Promise<void> {
    await this.sink.write(buf);
    this.bytesWritten += BigInt(buf.byteLength);
  }

  async beginFile(name: string, mtime: Date = new Date(Date.UTC(2026, 0, 1, 0, 0, 0))): Promise<void> {
    if (this.finalized) {
      throw new Error('Cannot add file to finalized ZIP64 archive');
    }
    if (this.activeEntry !== null) {
      throw new Error('Previous ZIP64 entry was not ended before beginning a new one');
    }

    const normalizedName = name.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBytes = this.encoder.encode(normalizedName);
    const { dosTime, dosDate } = encodeDosDateTime(mtime);
    const localHeaderOffset = this.bytesWritten;

    // Local File Header (30 bytes) + name + ZIP64 extra field (20 bytes: header 4 + uncomp 8 + comp 8)
    // When FLAG_DATA_DESCRIPTOR is set with ZIP64, LFH sizes are 0xFFFFFFFF and ZIP64 extra holds 0, 0;
    // actual 64-bit sizes + CRC follow in the 24-byte ZIP64 Data Descriptor.
    const extraLen = 20;
    const header = new Uint8Array(30 + nameBytes.byteLength + extraLen);
    const v = new DataView(header.buffer);
    v.setUint32(0, LOCAL_FILE_HEADER_SIG, true);
    v.setUint16(4, VERSION_NEEDED_ZIP64, true);
    v.setUint16(6, FLAG_DATA_DESCRIPTOR | FLAG_UTF8, true);
    v.setUint16(8, METHOD_STORE, true);
    v.setUint16(10, dosTime, true);
    v.setUint16(12, dosDate, true);
    v.setUint32(14, 0, true); // CRC-32 in data descriptor
    v.setUint32(18, 0xffffffff, true); // Compressed size in ZIP64 extra / descriptor
    v.setUint32(22, 0xffffffff, true); // Uncompressed size in ZIP64 extra / descriptor
    v.setUint16(26, nameBytes.byteLength, true);
    v.setUint16(28, extraLen, true);
    header.set(nameBytes, 30);

    const extraOff = 30 + nameBytes.byteLength;
    v.setUint16(extraOff, ZIP64_EXTRA_ID, true);
    v.setUint16(extraOff + 2, 16, true);
    writeU64LE(v, extraOff + 4, 0n);
    writeU64LE(v, extraOff + 12, 0n);

    await this.emit(header);

    this.activeEntry = {
      nameBytes,
      localHeaderOffset,
      crc: new StreamingCrc32(),
      size: 0n,
      dosTime,
      dosDate,
    };
  }

  async writeChunk(chunk: Uint8Array): Promise<void> {
    if (this.activeEntry === null) {
      throw new Error('No active ZIP64 file entry');
    }
    if (chunk.byteLength === 0) return;
    this.activeEntry.crc.update(chunk);
    this.activeEntry.size += BigInt(chunk.byteLength);
    await this.emit(chunk);
  }

  async endFile(): Promise<{ crc32: number; size: bigint }> {
    if (this.activeEntry === null) {
      throw new Error('No active ZIP64 file entry to end');
    }
    const entry = this.activeEntry;
    this.activeEntry = null;

    const digest = entry.crc.digest();

    // ZIP64 Data Descriptor (24 bytes): sig(4) + crc(4) + compSize(8) + uncompSize(8)
    const dd = new Uint8Array(24);
    const dv = new DataView(dd.buffer);
    dv.setUint32(0, DATA_DESCRIPTOR_SIG, true);
    dv.setUint32(4, digest, true);
    writeU64LE(dv, 8, entry.size);
    writeU64LE(dv, 16, entry.size);
    await this.emit(dd);

    this.entries.push({
      nameBytes: entry.nameBytes,
      crc: digest,
      size: entry.size,
      localHeaderOffset: entry.localHeaderOffset,
      dosTime: entry.dosTime,
      dosDate: entry.dosDate,
    });

    return { crc32: digest, size: entry.size };
  }

  async addFile(name: string, data: Uint8Array, mtime?: Date): Promise<{ crc32: number; size: bigint }> {
    await this.beginFile(name, mtime);
    await this.writeChunk(data);
    return this.endFile();
  }

  async finalize(): Promise<bigint> {
    if (this.finalized) {
      throw new Error('ZIP64 archive already finalized');
    }
    if (this.activeEntry !== null) {
      throw new Error('Cannot finalize ZIP64 archive while a file entry is still open');
    }
    this.finalized = true;

    const cdStartOffset = this.bytesWritten;

    for (const entry of this.entries) {
      // ZIP64 Extra field in Central Directory: 4 + 8 (uncomp) + 8 (comp) + 8 (offset) = 28 bytes
      const extraLen = 28;
      const cd = new Uint8Array(46 + entry.nameBytes.byteLength + extraLen);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, CENTRAL_DIR_HEADER_SIG, true);
      cv.setUint16(4, VERSION_MADE_BY, true);
      cv.setUint16(6, VERSION_NEEDED_ZIP64, true);
      cv.setUint16(8, FLAG_DATA_DESCRIPTOR | FLAG_UTF8, true);
      cv.setUint16(10, METHOD_STORE, true);
      cv.setUint16(12, entry.dosTime, true);
      cv.setUint16(14, entry.dosDate, true);
      cv.setUint32(16, entry.crc, true);
      cv.setUint32(20, 0xffffffff, true);
      cv.setUint32(24, 0xffffffff, true);
      cv.setUint16(28, entry.nameBytes.byteLength, true);
      cv.setUint16(30, extraLen, true);
      cv.setUint16(32, 0, true); // file comment length
      cv.setUint16(34, 0, true); // disk number start
      cv.setUint16(36, 0, true); // internal file attrs
      cv.setUint32(38, 0o100644 << 16, true); // external file attrs (-rw-r--r--)
      cv.setUint32(42, 0xffffffff, true); // relative offset in ZIP64 extra
      cd.set(entry.nameBytes, 46);

      const extraOff = 46 + entry.nameBytes.byteLength;
      cv.setUint16(extraOff, ZIP64_EXTRA_ID, true);
      cv.setUint16(extraOff + 2, 24, true);
      writeU64LE(cv, extraOff + 4, entry.size);
      writeU64LE(cv, extraOff + 12, entry.size);
      writeU64LE(cv, extraOff + 20, entry.localHeaderOffset);

      await this.emit(cd);
    }

    const cdSize = this.bytesWritten - cdStartOffset;
    const zip64EocdOffset = this.bytesWritten;
    const entryCount = BigInt(this.entries.length);

    // ZIP64 End of Central Directory Record (56 bytes)
    const z64Eocd = new Uint8Array(56);
    const z64v = new DataView(z64Eocd.buffer);
    z64v.setUint32(0, ZIP64_EOCD_SIG, true);
    writeU64LE(z64v, 4, 44n); // size of remaining record
    z64v.setUint16(12, VERSION_MADE_BY, true);
    z64v.setUint16(14, VERSION_NEEDED_ZIP64, true);
    z64v.setUint32(16, 0, true); // disk number
    z64v.setUint32(20, 0, true); // disk with CD start
    writeU64LE(z64v, 24, entryCount);
    writeU64LE(z64v, 32, entryCount);
    writeU64LE(z64v, 40, cdSize);
    writeU64LE(z64v, 48, cdStartOffset);
    await this.emit(z64Eocd);

    // ZIP64 End of Central Directory Locator (20 bytes)
    const locator = new Uint8Array(20);
    const lv = new DataView(locator.buffer);
    lv.setUint32(0, ZIP64_EOCD_LOCATOR_SIG, true);
    lv.setUint32(4, 0, true); // disk with ZIP64 EOCD
    writeU64LE(lv, 8, zip64EocdOffset);
    lv.setUint32(16, 1, true); // total disks
    await this.emit(locator);

    // Standard EOCD (22 bytes) with ZIP64 sentinel values
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, EOCD_SIG, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, 0xffff, true);
    ev.setUint16(10, 0xffff, true);
    ev.setUint32(12, 0xffffffff, true);
    ev.setUint32(16, 0xffffffff, true);
    ev.setUint16(20, 0, true);
    await this.emit(eocd);

    return this.bytesWritten;
  }
}

export class MemoryZip64Sink implements Zip64Sink {
  private readonly chunks: Uint8Array[] = [];
  private total = 0;

  write(chunk: Uint8Array): void {
    const copy = new Uint8Array(chunk.byteLength);
    copy.set(chunk);
    this.chunks.push(copy);
    this.total += copy.byteLength;
  }

  toUint8Array(): Uint8Array {
    const out = new Uint8Array(this.total);
    let off = 0;
    for (const c of this.chunks) {
      out.set(c, off);
      off += c.byteLength;
    }
    return out;
  }
}

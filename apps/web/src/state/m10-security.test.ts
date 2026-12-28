import { describe, expect, it } from 'vitest';
import { importProjectJson, parseZipStoreEntries } from './project-store.js';

function makeMinimalZipEntry(name: string, payload: Uint8Array, spoofUncompSize?: number): Uint8Array {
  const enc = new TextEncoder();
  const nameBytes = enc.encode(name);
  const lfh = new Uint8Array(30 + nameBytes.length + payload.length);
  const lv = new DataView(lfh.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(8, 0, true); // STORE
  lv.setUint32(18, payload.length, true);
  lv.setUint32(22, spoofUncompSize ?? payload.length, true);
  lv.setUint16(26, nameBytes.length, true);
  lfh.set(nameBytes, 30);
  lfh.set(payload, 30 + nameBytes.length);

  const cd = new Uint8Array(46 + nameBytes.length);
  const cv = new DataView(cd.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(10, 0, true);
  cv.setUint32(20, payload.length, true);
  cv.setUint32(24, spoofUncompSize ?? payload.length, true);
  cv.setUint16(28, nameBytes.length, true);
  cv.setUint32(42, 0, true);
  cd.set(nameBytes, 46);

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, cd.length, true);
  ev.setUint32(16, lfh.length, true);

  const out = new Uint8Array(lfh.length + cd.length + eocd.length);
  out.set(lfh, 0);
  out.set(cd, lfh.length);
  out.set(eocd, lfh.length + cd.length);
  return out;
}

describe('SEC-01: Safe local file import (ZIP bomb, path traversal, oversized JSON)', () => {
  it('rejects path-traversal entry names inside .y2kpack', () => {
    const evil = makeMinimalZipEntry('../etc/passwd', new TextEncoder().encode('nope'));
    expect(() => parseZipStoreEntries(evil)).toThrow(/SEC-01/);
  });

  it('rejects STORE size mismatch / ZIP-bomb header spoofing', () => {
    const bomb = makeMinimalZipEntry('project.y2kproj.json', new Uint8Array(16), 256 * 1024 * 1024);
    expect(() => parseZipStoreEntries(bomb)).toThrow(/SEC-01/);
  });

  it('rejects malformed or oversized project JSON without crashing', () => {
    expect(() => importProjectJson('{bad json')).toThrow();
    const huge = ' '.repeat(17 * 1024 * 1024);
    expect(() => importProjectJson(huge)).toThrow(/SEC-01/);
  });
});

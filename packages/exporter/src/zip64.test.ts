import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryZip64Sink, StreamingZip64Writer } from './index.js';

describe('Spike C: StreamingZip64Writer STORE validation (M0-04)', () => {
  it('creates a valid ZIP64 STORE archive verified by unzip -t and Python zipfile', async () => {
    const sink = new MemoryZip64Sink();
    const writer = new StreamingZip64Writer(sink);

    const file1 = new TextEncoder().encode('y2k-beatstation spike C ZIP64 check\n');
    await writer.addFile('README.txt', file1);

    // Multi-chunk streaming entry
    const chunkA = new Uint8Array(65_536);
    const chunkB = new Uint8Array(32_768);
    for (let i = 0; i < chunkA.length; i += 1) chunkA[i] = (i * 13 + 7) & 0xff;
    for (let i = 0; i < chunkB.length; i += 1) chunkB[i] = (i * 29 + 3) & 0xff;

    await writer.beginFile('stems/01_Kick_100bpm_Dm_0c_WET.bin');
    await writer.writeChunk(chunkA);
    await writer.writeChunk(chunkB);
    await writer.endFile();

    const empty = new Uint8Array(0);
    await writer.addFile('empty.txt', empty);

    const totalSize = await writer.finalize();
    const bytes = sink.toUint8Array();
    expect(BigInt(bytes.byteLength)).toBe(totalSize);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'y2k-zip64-'));
    const zipPath = path.join(tmpDir, 'spike-c.zip');
    fs.writeFileSync(zipPath, bytes);

    try {
      // External verification #1: unzip -t
      const unzipOut = execFileSync('unzip', ['-t', zipPath], { encoding: 'utf8' });
      expect(unzipOut).toContain('No errors detected');

      // External verification #2: Python zipfile
      const pyScript = `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    bad = zf.testzip()
    assert bad is None, f"CRC mismatch on {bad}"
    names = zf.namelist()
    assert names == ['README.txt', 'stems/01_Kick_100bpm_Dm_0c_WET.bin', 'empty.txt'], names
    assert zf.read('README.txt') == b'y2k-beatstation spike C ZIP64 check\\n'
    data = zf.read('stems/01_Kick_100bpm_Dm_0c_WET.bin')
    assert len(data) == ${chunkA.length + chunkB.length}, len(data)
    assert zf.read('empty.txt') == b''
print("PYTHON_ZIPFILE_OK")
`;
      const pyOut = execFileSync('python3', ['-c', pyScript, zipPath], { encoding: 'utf8' });
      expect(pyOut).toContain('PYTHON_ZIPFILE_OK');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

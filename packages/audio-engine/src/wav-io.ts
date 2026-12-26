/**
 * SMP-05: Custom WAV reader & writer supporting:
 * - PCM 8 / 16 / 24 / 32-bit integer
 * - IEEE Float 32-bit
 * - WAVE_FORMAT_EXTENSIBLE (0xFFFE) SubFormat GUID decoding
 * - `smpl` chunk (root MIDI note, fine tune, loop points)
 * - `cue ` chunk (marker positions)
 */

export interface WavLoopPoint {
  id: number;
  type: number;
  start: number;
  end: number;
}

export interface WavCuePoint {
  id: number;
  sampleOffset: number;
}

export interface DecodedWav {
  sampleRate: number;
  channels: Float32Array[];
  bitDepth: number;
  audioFormat: 'pcm' | 'float';
  rootKey?: number;
  fineTuneCents?: number;
  loops: WavLoopPoint[];
  cues: WavCuePoint[];
}

export class WavParseError extends Error {
  readonly userMessageTh: string;

  constructor(message: string, userMessageTh: string) {
    super(message);
    this.name = 'WavParseError';
    this.userMessageTh = userMessageTh;
  }
}

function fourCC(bytes: Uint8Array, off: number): string {
  return String.fromCharCode(
    bytes[off] ?? 0,
    bytes[off + 1] ?? 0,
    bytes[off + 2] ?? 0,
    bytes[off + 3] ?? 0,
  );
}

export function parseWav(buffer: ArrayBuffer | Uint8Array): DecodedWav {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 44) {
    throw new WavParseError('WAV smaller than 44 bytes', 'ไฟล์ WAV สั้นเกินไปหรือเสียหาย');
  }
  if (fourCC(bytes, 0) !== 'RIFF' || fourCC(bytes, 8) !== 'WAVE') {
    throw new WavParseError('Missing RIFF/WAVE header', 'ไฟล์นี้ไม่ใช่ไฟล์ WAV ที่ถูกต้อง');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  let fmtTag = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = 0;
  let dataSize = 0;
  let rootKey: number | undefined;
  let fineTuneCents: number | undefined;
  const loops: WavLoopPoint[] = [];
  const cues: WavCuePoint[] = [];

  while (pos + 8 <= bytes.byteLength) {
    const id = fourCC(bytes, pos);
    const size = view.getUint32(pos + 4, true);
    const start = pos + 8;
    const end = Math.min(bytes.byteLength, start + size);

    if (id === 'fmt ' && size >= 16) {
      fmtTag = view.getUint16(start, true);
      numChannels = view.getUint16(start + 2, true);
      sampleRate = view.getUint32(start + 4, true);
      bitsPerSample = view.getUint16(start + 14, true);
      if (fmtTag === 0xfffe && size >= 40) {
        // WAVE_FORMAT_EXTENSIBLE: SubFormat GUID first 2 bytes hold actual format tag (1=PCM, 3=Float)
        fmtTag = view.getUint16(start + 24, true);
      }
    } else if (id === 'data') {
      dataOffset = start;
      dataSize = Math.min(size, bytes.byteLength - start);
    } else if (id === 'smpl' && size >= 36) {
      rootKey = view.getUint32(start + 12, true);
      const pitchFrac = view.getUint32(start + 16, true);
      fineTuneCents = (pitchFrac / 0x100000000) * 100;
      const numLoops = view.getUint32(start + 28, true);
      let lpos = start + 36;
      for (let i = 0; i < numLoops && lpos + 24 <= end; i += 1) {
        loops.push({
          id: view.getUint32(lpos, true),
          type: view.getUint32(lpos + 4, true),
          start: view.getUint32(lpos + 8, true),
          end: view.getUint32(lpos + 12, true),
        });
        lpos += 24;
      }
    } else if (id === 'cue ' && size >= 4) {
      const numCues = view.getUint32(start, true);
      let cpos = start + 4;
      for (let i = 0; i < numCues && cpos + 24 <= end; i += 1) {
        cues.push({
          id: view.getUint32(cpos, true),
          sampleOffset: view.getUint32(cpos + 20, true),
        });
        cpos += 24;
      }
    }

    pos = start + size + (size & 1);
  }

  if (numChannels < 1 || sampleRate < 1000 || dataSize === 0) {
    throw new WavParseError('Incomplete WAV fmt/data chunks', 'ไฟล์ WAV ไม่มีข้อมูลเสียงหรือข้อมูลหัวไฟล์ไม่ครบ');
  }
  if (fmtTag !== 1 && fmtTag !== 3) {
    throw new WavParseError(
      `Unsupported WAV format tag: 0x${fmtTag.toString(16)}`,
      'ไม่รองรับรูปแบบการบีบอัดในไฟล์ WAV นี้ (รองรับ PCM และ IEEE Float)',
    );
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameSize = bytesPerSample * numChannels;
  const numFrames = Math.floor(dataSize / frameSize);
  const channels: Float32Array[] = Array.from({ length: numChannels }, () => new Float32Array(numFrames));

  for (let f = 0; f < numFrames; f += 1) {
    const fOff = dataOffset + f * frameSize;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sOff = fOff + ch * bytesPerSample;
      let val = 0;
      if (fmtTag === 3 && bitsPerSample === 32) {
        val = view.getFloat32(sOff, true);
      } else if (fmtTag === 1 && bitsPerSample === 8) {
        val = ((bytes[sOff] ?? 128) - 128) / 128;
      } else if (fmtTag === 1 && bitsPerSample === 16) {
        val = view.getInt16(sOff, true) / 32_768;
      } else if (fmtTag === 1 && bitsPerSample === 24) {
        const b0 = bytes[sOff] ?? 0;
        const b1 = bytes[sOff + 1] ?? 0;
        const b2 = bytes[sOff + 2] ?? 0;
        let v = b0 | (b1 << 8) | (b2 << 16);
        if ((v & 0x800000) !== 0) v |= 0xff000000;
        val = v / 8_388_608;
      } else if (fmtTag === 1 && bitsPerSample === 32) {
        val = view.getInt32(sOff, true) / 2_147_483_648;
      } else {
        throw new WavParseError(
          `Unsupported bit depth: ${bitsPerSample}`,
          `ไม่รองรับความละเอียด ${bitsPerSample}-bit`,
        );
      }
      const target = channels[ch];
      if (target) target[f] = val;
    }
  }

  const res: DecodedWav = {
    sampleRate,
    channels,
    bitDepth: bitsPerSample,
    audioFormat: fmtTag === 3 ? 'float' : 'pcm',
    loops,
    cues,
  };
  if (rootKey !== undefined) res.rootKey = rootKey;
  if (fineTuneCents !== undefined) res.fineTuneCents = fineTuneCents;
  return res;
}

/**
 * Encodes stereo or mono Float32Array channels into a standard PCM WAV (16-bit or 24-bit)
 * with optional TPDF dithering for 16-bit (EXP-07).
 */
export function encodeWavPcm(
  channels: readonly Float32Array[],
  sampleRate: number,
  bitDepth: 16 | 24 = 24,
  ditherSeed = 1,
): Uint8Array {
  const numChannels = channels.length;
  const numFrames = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth / 8;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const out = new Uint8Array(44 + dataSize);
  const v = new DataView(out.buffer);

  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  v.setUint32(4, 36 + dataSize, true);
  out.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  out.set([0x66, 0x6d, 0x74, 0x20], 12); // fmt
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, numChannels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  v.setUint16(32, numChannels * bytesPerSample, true);
  v.setUint16(34, bitDepth, true);
  out.set([0x64, 0x61, 0x74, 0x61], 36); // data
  v.setUint32(40, dataSize, true);

  // Deterministic LCG for TPDF dither (1 LSB triangular noise on 16-bit export)
  let rng = (ditherSeed >>> 0) || 1;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4_294_967_296;
  };

  let offset = 44;
  for (let f = 0; f < numFrames; f += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const s = Math.max(-1, Math.min(1, channels[ch]?.[f] ?? 0));
      if (bitDepth === 16) {
        const tpdf = nextRand() - nextRand(); // [-1, 1] triangular 1 LSB
        const q = Math.max(-32768, Math.min(32767, Math.round(s * 32767 + tpdf)));
        v.setInt16(offset, q, true);
        offset += 2;
      } else {
        const q = Math.max(-8388608, Math.min(8388607, Math.round(s * 8388607)));
        out[offset] = q & 0xff;
        out[offset + 1] = (q >> 8) & 0xff;
        out[offset + 2] = (q >> 16) & 0xff;
        offset += 3;
      }
    }
  }
  return out;
}

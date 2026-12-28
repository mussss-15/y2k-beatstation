/**
 * SMP-01, SMP-02, SMP-03, SMP-04: Custom TypeScript SoundFont 2.04 parser & partial Blob/File loader.
 * Supports RIFF 'sfbk', INFO, sdta (smpl 16-bit + sm24 24-bit), and all 9 pdta sub-chunks
 * (phdr, pbag, pmod, pgen, inst, ibag, imod, igen, shdr).
 */

export type Sf2ErrorCode =
  | 'INVALID_HEADER'
  | 'UNSUPPORTED_SF3'
  | 'TRUNCATED_FILE'
  | 'INVALID_CHUNK_SIZE'
  | 'INVALID_PDTA'
  | 'INVALID_LOOP_RANGE'
  | 'MEMORY_LIMIT_EXCEEDED';

export class Sf2ParseError extends Error {
  readonly code: Sf2ErrorCode;
  readonly userMessageTh: string;

  constructor(code: Sf2ErrorCode, message: string, userMessageTh: string) {
    super(message);
    this.name = 'Sf2ParseError';
    this.code = code;
    this.userMessageTh = userMessageTh;
  }
}

export const SF2_GEN = {
  startAddrsOffset: 0,
  endAddrsOffset: 1,
  startloopAddrsOffset: 2,
  endloopAddrsOffset: 3,
  startAddrsCoarseOffset: 4,
  modLfoToPitch: 5,
  vibLfoToPitch: 6,
  modEnvToPitch: 7,
  initialFilterFc: 8,
  initialFilterQ: 9,
  modLfoToFilterFc: 10,
  modEnvToFilterFc: 11,
  endAddrsCoarseOffset: 12,
  modLfoToVolume: 13,
  pan: 17,
  delayModLFO: 21,
  freqModLFO: 22,
  delayVibLFO: 23,
  freqVibLFO: 24,
  delayModEnv: 25,
  attackModEnv: 26,
  holdModEnv: 27,
  decayModEnv: 28,
  sustainModEnv: 29,
  releaseModEnv: 30,
  delayVolEnv: 33,
  attackVolEnv: 34,
  holdVolEnv: 35,
  decayVolEnv: 36,
  sustainVolEnv: 37,
  releaseVolEnv: 38,
  instrument: 41,
  keyRange: 43,
  velRange: 44,
  startloopAddrsCoarseOffset: 45,
  initialAttenuation: 48,
  endloopAddrsCoarseOffset: 50,
  coarseTune: 51,
  fineTune: 52,
  sampleID: 53,
  sampleModes: 54,
  scaleTuning: 56,
  exclusiveClass: 57,
  overridingRootKey: 58,
} as const;

export interface Sf2Info {
  name: string;
  soundEngine: string;
  versionMajor: number;
  versionMinor: number;
  copyright: string;
}

export interface Sf2Modulator {
  srcOper: number;
  destOper: number;
  amount: number;
  amtSrcOper: number;
  transOper: number;
}

export interface Sf2SampleHeader {
  name: string;
  start: number;
  end: number;
  loopStart: number;
  loopEnd: number;
  sampleRate: number;
  originalPitch: number;
  pitchCorrection: number;
  sampleLink: number;
  sampleType: number; // 1=mono, 2=right, 4=left, 8=linked, 0x10=Ogg(SF3)
}

export interface Sf2ResolvedZone {
  sampleIndex: number;
  sample: Sf2SampleHeader;
  keyLow: number;
  keyHigh: number;
  velLow: number;
  velHigh: number;
  loopMode: 0 | 1 | 3; // 0=none, 1=continuous, 3=until release
  rootKey: number;
  coarseTune: number;
  fineTune: number;
  scaleTuning: number;
  attenuationCb: number;
  pan: number; // -1..+1
  filterFcHz: number;
  filterQDb: number;
  volEnv: {
    delayS: number;
    attackS: number;
    holdS: number;
    decayS: number;
    sustainCb: number;
    releaseS: number;
  };
  modEnv: {
    delayS: number;
    attackS: number;
    holdS: number;
    decayS: number;
    sustainPct: number;
    releaseS: number;
    toPitchCents: number;
    toFilterCents: number;
  };
  vibLfo: { delayS: number; freqHz: number; toPitchCents: number };
  modLfo: { delayS: number; freqHz: number; toPitchCents: number; toFilterCents: number; toVolCb: number };
  exclusiveClass: number;
  startOffset: number;
  endOffset: number;
  loopStartOffset: number;
  loopEndOffset: number;
  modulators: Sf2Modulator[];
}

export interface Sf2Preset {
  name: string;
  presetNumber: number;
  bank: number;
  zones: Sf2ResolvedZone[];
}

export interface Sf2ParsedFile {
  info: Sf2Info;
  presets: Sf2Preset[];
  samples: Sf2SampleHeader[];
  smplOffset: number;
  smplLength: number;
  sm24Offset: number;
  sm24Length: number;
  /** Populated when parsed from full buffer; for partial Blob loads use loadPresetSamples() */
  smplData?: Int16Array;
  sm24Data?: Uint8Array;
}

export function timecentsToSeconds(tc: number): number {
  if (tc <= -12000) return 0.001;
  return Math.pow(2, tc / 1200);
}

export function absCentsToHz(cents: number): number {
  return Math.min(20_000, Math.max(20, 8.1757989156 * Math.pow(2, cents / 1200)));
}

function readFourCC(bytes: Uint8Array, offset: number): string {
  if (offset + 4 > bytes.byteLength) return '';
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

function readCString(bytes: Uint8Array, offset: number, maxLen: number): string {
  const end = Math.min(bytes.byteLength, offset + maxLen);
  let len = 0;
  while (offset + len < end && bytes[offset + len] !== 0) {
    len += 1;
  }
  return new TextDecoder('ascii').decode(bytes.subarray(offset, offset + len)).trim();
}

interface RawGen {
  oper: number;
  amount: number; // signed int16
  uAmount: number; // unsigned uint16
}

interface ChunkRange {
  offset: number;
  size: number;
}

function scanSubChunks(
  bytes: Uint8Array,
  start: number,
  end: number,
): Map<string, ChunkRange> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const map = new Map<string, ChunkRange>();
  let pos = start;
  while (pos + 8 <= end) {
    const id = readFourCC(bytes, pos);
    const size = view.getUint32(pos + 4, true);
    const dataStart = pos + 8;
    const dataEnd = dataStart + size;
    if (size > bytes.byteLength || dataEnd > end) {
      throw new Sf2ParseError(
        'INVALID_CHUNK_SIZE',
        `Chunk "${id}" size ${size} exceeds parent bounds (${end - dataStart} remaining)`,
        `ไฟล์ SoundFont เสียหาย (ขนาดบล็อก ${id} เกินขอบเขตไฟล์)`,
      );
    }
    map.set(id, { offset: dataStart, size });
    pos = dataEnd + (size & 1);
  }
  return map;
}

function parsePdta(
  bytes: Uint8Array,
  pdtaRange: ChunkRange,
  totalSamplePoints: number,
): { presets: Sf2Preset[]; samples: Sf2SampleHeader[] } {
  const sub = scanSubChunks(bytes, pdtaRange.offset, pdtaRange.offset + pdtaRange.size);
  const required = ['phdr', 'pbag', 'pmod', 'pgen', 'inst', 'ibag', 'imod', 'igen', 'shdr'] as const;
  for (const name of required) {
    if (!sub.has(name)) {
      throw new Sf2ParseError(
        'INVALID_PDTA',
        `Missing required pdta sub-chunk: ${name}`,
        `ไฟล์ SoundFont ไม่สมบูรณ์ (ขาดข้อมูล ${name})`,
      );
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const getChunk = (name: string): ChunkRange => {
    const c = sub.get(name);
    if (!c) {
      throw new Sf2ParseError('INVALID_PDTA', `Missing ${name}`, `ขาดข้อมูล ${name}`);
    }
    return c;
  };

  // 1. shdr (46 bytes each)
  const shdrC = getChunk('shdr');
  if (shdrC.size < 46 || shdrC.size % 46 !== 0) {
    throw new Sf2ParseError('INVALID_PDTA', 'Invalid shdr size', 'ตาราง sample (shdr) เสียหาย');
  }
  const shdrCount = shdrC.size / 46;
  const samples: Sf2SampleHeader[] = [];
  for (let i = 0; i < shdrCount - 1; i += 1) {
    const off = shdrC.offset + i * 46;
    const name = readCString(bytes, off, 20);
    const start = view.getUint32(off + 20, true);
    const end = view.getUint32(off + 24, true);
    const loopStart = view.getUint32(off + 28, true);
    const loopEnd = view.getUint32(off + 32, true);
    const sampleRate = view.getUint32(off + 36, true);
    const originalPitch = view.getUint8(off + 40);
    const pitchCorrection = view.getInt8(off + 41);
    const sampleLink = view.getUint16(off + 42, true);
    const sampleType = view.getUint16(off + 44, true);

    if ((sampleType & 0x0010) !== 0) {
      throw new Sf2ParseError(
        'UNSUPPORTED_SF3',
        `Compressed SF3 Ogg sample detected in "${name}"`,
        'ไฟล์นี้เป็น SoundFont 3 (.sf3 บีบอัด Ogg) ซึ่งยังไม่รองรับ กรุณาแปลงเป็น .sf2 ด้วย Polyphone แล้วนำเข้าใหม่',
      );
    }
    if (start > end || end > totalSamplePoints) {
      throw new Sf2ParseError(
        'INVALID_LOOP_RANGE',
        `Sample "${name}" bounds [${start}, ${end}] exceed sdta length ${totalSamplePoints}`,
        `ตำแหน่งเสียงของ sample "${name}" เกินขนาดไฟล์`,
      );
    }
    if (loopStart > loopEnd || (loopEnd > 0 && (loopStart < start || loopEnd > end))) {
      throw new Sf2ParseError(
        'INVALID_LOOP_RANGE',
        `Sample "${name}" loop [${loopStart}, ${loopEnd}] out of sample bounds [${start}, ${end}]`,
        `จุดวนลูปของ sample "${name}" อยู่นอกขอบเขตเสียง`,
      );
    }
    samples.push({
      name,
      start,
      end,
      loopStart,
      loopEnd,
      sampleRate: sampleRate > 0 ? sampleRate : 44100,
      originalPitch: originalPitch <= 127 ? originalPitch : 60,
      pitchCorrection,
      sampleLink,
      sampleType,
    });
  }

  // Helper to read bags (4 bytes), gens (4 bytes), mods (10 bytes)
  const readBags = (c: ChunkRange) => {
    if (c.size < 4 || c.size % 4 !== 0) {
      throw new Sf2ParseError('INVALID_PDTA', 'Invalid bag chunk', 'โครงสร้าง zone bag เสียหาย');
    }
    const count = c.size / 4;
    const out: Array<{ genIdx: number; modIdx: number }> = [];
    for (let i = 0; i < count; i += 1) {
      const off = c.offset + i * 4;
      out.push({
        genIdx: view.getUint16(off, true),
        modIdx: view.getUint16(off + 2, true),
      });
    }
    return out;
  };

  const readGens = (c: ChunkRange): RawGen[] => {
    if (c.size % 4 !== 0) {
      throw new Sf2ParseError('INVALID_PDTA', 'Invalid gen chunk', 'โครงสร้าง generator เสียหาย');
    }
    const count = c.size / 4;
    const out: RawGen[] = [];
    for (let i = 0; i < count; i += 1) {
      const off = c.offset + i * 4;
      out.push({
        oper: view.getUint16(off, true),
        amount: view.getInt16(off + 2, true),
        uAmount: view.getUint16(off + 2, true),
      });
    }
    return out;
  };

  const readMods = (c: ChunkRange): Sf2Modulator[] => {
    if (c.size % 10 !== 0) {
      throw new Sf2ParseError('INVALID_PDTA', 'Invalid mod chunk', 'โครงสร้าง modulator เสียหาย');
    }
    const count = c.size / 10;
    const out: Sf2Modulator[] = [];
    for (let i = 0; i < count; i += 1) {
      const off = c.offset + i * 10;
      out.push({
        srcOper: view.getUint16(off, true),
        destOper: view.getUint16(off + 2, true),
        amount: view.getInt16(off + 4, true),
        amtSrcOper: view.getUint16(off + 6, true),
        transOper: view.getUint16(off + 8, true),
      });
    }
    return out;
  };

  const pbags = readBags(getChunk('pbag'));
  const pgens = readGens(getChunk('pgen'));
  const pmods = readMods(getChunk('pmod'));
  const ibags = readBags(getChunk('ibag'));
  const igens = readGens(getChunk('igen'));
  const imods = readMods(getChunk('imod'));

  // Instruments (22 bytes each)
  const instC = getChunk('inst');
  if (instC.size < 22 || instC.size % 22 !== 0) {
    throw new Sf2ParseError('INVALID_PDTA', 'Invalid inst chunk', 'ตารางเครื่องดนตรี (inst) เสียหาย');
  }
  const instCount = instC.size / 22;
  const instHeaders: Array<{ name: string; bagIdx: number }> = [];
  for (let i = 0; i < instCount; i += 1) {
    const off = instC.offset + i * 22;
    instHeaders.push({
      name: readCString(bytes, off, 20),
      bagIdx: view.getUint16(off + 20, true),
    });
  }

  // Presets (38 bytes each)
  const phdrC = getChunk('phdr');
  if (phdrC.size < 38 || phdrC.size % 38 !== 0) {
    throw new Sf2ParseError('INVALID_PDTA', 'Invalid phdr chunk', 'ตารางพรีเซ็ต (phdr) เสียหาย');
  }
  const phdrCount = phdrC.size / 38;
  const phdrs: Array<{ name: string; preset: number; bank: number; bagIdx: number }> = [];
  for (let i = 0; i < phdrCount; i += 1) {
    const off = phdrC.offset + i * 38;
    phdrs.push({
      name: readCString(bytes, off, 20),
      preset: view.getUint16(off + 20, true),
      bank: view.getUint16(off + 22, true),
      bagIdx: view.getUint16(off + 24, true),
    });
  }

  // Build resolved instrument zones
  interface RawInstZone {
    gens: Map<number, RawGen>;
    mods: Sf2Modulator[];
    sampleIndex: number;
  }

  const instZonesByInst: RawInstZone[][] = [];
  for (let i = 0; i < instCount - 1; i += 1) {
    const h = instHeaders[i];
    const next = instHeaders[i + 1];
    if (!h || !next || h.bagIdx > next.bagIdx || next.bagIdx >= ibags.length) {
      throw new Sf2ParseError('INVALID_PDTA', `Invalid ibag range for inst ${i}`, 'index ของ ibag ผิดพลาด');
    }
    let globalGens = new Map<number, RawGen>();
    let globalMods: Sf2Modulator[] = [];
    const zones: RawInstZone[] = [];

    for (let b = h.bagIdx; b < next.bagIdx; b += 1) {
      const bCur = ibags[b];
      const bNext = ibags[b + 1];
      if (!bCur || !bNext || bCur.genIdx > bNext.genIdx || bNext.genIdx > igens.length) {
        throw new Sf2ParseError('INVALID_PDTA', `Invalid igen range in ibag ${b}`, 'index ของ igen ผิดพลาด');
      }
      if (bCur.modIdx > bNext.modIdx || bNext.modIdx > imods.length) {
        throw new Sf2ParseError('INVALID_PDTA', `Invalid imod range in ibag ${b}`, 'index ของ imod ผิดพลาด');
      }
      const gMap = new Map<number, RawGen>();
      for (let g = bCur.genIdx; g < bNext.genIdx; g += 1) {
        const gen = igens[g];
        if (gen) gMap.set(gen.oper, gen);
      }
      const mList = imods.slice(bCur.modIdx, bNext.modIdx);
      const sampleGen = gMap.get(SF2_GEN.sampleID);
      if (sampleGen === undefined) {
        if (b === h.bagIdx) {
          globalGens = gMap;
          globalMods = mList;
        }
        continue;
      }
      const sIdx = sampleGen.uAmount;
      if (sIdx >= samples.length) {
        throw new Sf2ParseError('INVALID_PDTA', `Sample index ${sIdx} out of bounds`, 'index ของ sample เกินขอบเขต');
      }
      const merged = new Map<number, RawGen>(globalGens);
      for (const [k, v] of gMap.entries()) merged.set(k, v);
      zones.push({
        gens: merged,
        mods: [...globalMods, ...mList],
        sampleIndex: sIdx,
      });
    }
    instZonesByInst.push(zones);
  }

  // Build resolved presets (merging preset global + preset zone additively onto instrument zone per SF2.04 §9.4)
  const presets: Sf2Preset[] = [];
  for (let p = 0; p < phdrCount - 1; p += 1) {
    const h = phdrs[p];
    const next = phdrs[p + 1];
    if (!h || !next || h.bagIdx > next.bagIdx || next.bagIdx >= pbags.length) {
      throw new Sf2ParseError('INVALID_PDTA', `Invalid pbag range for preset ${p}`, 'index ของ pbag ผิดพลาด');
    }

    let pGlobalGens = new Map<number, RawGen>();
    let pGlobalMods: Sf2Modulator[] = [];
    const resolvedZones: Sf2ResolvedZone[] = [];

    for (let b = h.bagIdx; b < next.bagIdx; b += 1) {
      const bCur = pbags[b];
      const bNext = pbags[b + 1];
      if (!bCur || !bNext || bCur.genIdx > bNext.genIdx || bNext.genIdx > pgens.length) {
        throw new Sf2ParseError('INVALID_PDTA', `Invalid pgen range in pbag ${b}`, 'index ของ pgen ผิดพลาด');
      }
      if (bCur.modIdx > bNext.modIdx || bNext.modIdx > pmods.length) {
        throw new Sf2ParseError('INVALID_PDTA', `Invalid pmod range in pbag ${b}`, 'index ของ pmod ผิดพลาด');
      }
      const pMap = new Map<number, RawGen>();
      for (let g = bCur.genIdx; g < bNext.genIdx; g += 1) {
        const gen = pgens[g];
        if (gen) pMap.set(gen.oper, gen);
      }
      const pModList = pmods.slice(bCur.modIdx, bNext.modIdx);
      const instGen = pMap.get(SF2_GEN.instrument);
      if (instGen === undefined) {
        if (b === h.bagIdx) {
          pGlobalGens = pMap;
          pGlobalMods = pModList;
        }
        continue;
      }

      const instZones = instZonesByInst[instGen.uAmount];
      if (!instZones) {
        throw new Sf2ParseError('INVALID_PDTA', `Instrument index ${instGen.uAmount} out of bounds`, 'index ของ instrument เกินขอบเขต');
      }

      const pMerged = new Map<number, RawGen>(pGlobalGens);
      for (const [k, v] of pMap.entries()) pMerged.set(k, v);

      const pKey = pMerged.get(SF2_GEN.keyRange);
      const pKeyLo = pKey ? pKey.uAmount & 0xff : 0;
      const pKeyHi = pKey ? (pKey.uAmount >> 8) & 0xff : 127;
      const pVel = pMerged.get(SF2_GEN.velRange);
      const pVelLo = pVel ? pVel.uAmount & 0xff : 0;
      const pVelHi = pVel ? (pVel.uAmount >> 8) & 0xff : 127;

      for (const iz of instZones) {
        const sample = samples[iz.sampleIndex];
        if (!sample) continue;

        const iKey = iz.gens.get(SF2_GEN.keyRange);
        const keyLow = Math.max(pKeyLo, iKey ? iKey.uAmount & 0xff : 0);
        const keyHigh = Math.min(pKeyHi, iKey ? (iKey.uAmount >> 8) & 0xff : 127);
        const iVel = iz.gens.get(SF2_GEN.velRange);
        const velLow = Math.max(pVelLo, iVel ? iVel.uAmount & 0xff : 0);
        const velHigh = Math.min(pVelHi, iVel ? (iVel.uAmount >> 8) & 0xff : 127);
        if (keyLow > keyHigh || velLow > velHigh) continue;

        const getAdd = (oper: number, def: number): number => {
          const iVal = iz.gens.get(oper)?.amount ?? def;
          const pVal = pMerged.get(oper)?.amount ?? 0;
          return iVal + pVal;
        };

        const rawLoop = iz.gens.get(SF2_GEN.sampleModes)?.uAmount ?? 0;
        const loopMode: 0 | 1 | 3 = rawLoop === 1 ? 1 : rawLoop === 3 ? 3 : 0;
        const rootOverride = iz.gens.get(SF2_GEN.overridingRootKey)?.amount;
        const rootKey =
          rootOverride !== undefined && rootOverride >= 0 && rootOverride <= 127
            ? rootOverride
            : sample.originalPitch;

        const startOffset =
          (iz.gens.get(SF2_GEN.startAddrsOffset)?.amount ?? 0) +
          (iz.gens.get(SF2_GEN.startAddrsCoarseOffset)?.amount ?? 0) * 32768;
        const endOffset =
          (iz.gens.get(SF2_GEN.endAddrsOffset)?.amount ?? 0) +
          (iz.gens.get(SF2_GEN.endAddrsCoarseOffset)?.amount ?? 0) * 32768;
        const loopStartOffset =
          (iz.gens.get(SF2_GEN.startloopAddrsOffset)?.amount ?? 0) +
          (iz.gens.get(SF2_GEN.startloopAddrsCoarseOffset)?.amount ?? 0) * 32768;
        const loopEndOffset =
          (iz.gens.get(SF2_GEN.endloopAddrsOffset)?.amount ?? 0) +
          (iz.gens.get(SF2_GEN.endloopAddrsCoarseOffset)?.amount ?? 0) * 32768;

        resolvedZones.push({
          sampleIndex: iz.sampleIndex,
          sample,
          keyLow,
          keyHigh,
          velLow,
          velHigh,
          loopMode,
          rootKey,
          coarseTune: getAdd(SF2_GEN.coarseTune, 0),
          fineTune: getAdd(SF2_GEN.fineTune, 0) + sample.pitchCorrection,
          scaleTuning: Math.max(0, getAdd(SF2_GEN.scaleTuning, 100)),
          attenuationCb: Math.max(0, getAdd(SF2_GEN.initialAttenuation, 0)),
          pan: Math.max(-1, Math.min(1, getAdd(SF2_GEN.pan, 0) / 500)),
          filterFcHz: absCentsToHz(getAdd(SF2_GEN.initialFilterFc, 13500)),
          filterQDb: Math.max(0, getAdd(SF2_GEN.initialFilterQ, 0) / 10),
          volEnv: {
            delayS: timecentsToSeconds(getAdd(SF2_GEN.delayVolEnv, -12000)),
            attackS: timecentsToSeconds(getAdd(SF2_GEN.attackVolEnv, -12000)),
            holdS: timecentsToSeconds(getAdd(SF2_GEN.holdVolEnv, -12000)),
            decayS: timecentsToSeconds(getAdd(SF2_GEN.decayVolEnv, -12000)),
            sustainCb: Math.max(0, getAdd(SF2_GEN.sustainVolEnv, 0)),
            releaseS: timecentsToSeconds(getAdd(SF2_GEN.releaseVolEnv, -12000)),
          },
          modEnv: {
            delayS: timecentsToSeconds(getAdd(SF2_GEN.delayModEnv, -12000)),
            attackS: timecentsToSeconds(getAdd(SF2_GEN.attackModEnv, -12000)),
            holdS: timecentsToSeconds(getAdd(SF2_GEN.holdModEnv, -12000)),
            decayS: timecentsToSeconds(getAdd(SF2_GEN.decayModEnv, -12000)),
            sustainPct: Math.max(0, Math.min(100, getAdd(SF2_GEN.sustainModEnv, 0) / 10)),
            releaseS: timecentsToSeconds(getAdd(SF2_GEN.releaseModEnv, -12000)),
            toPitchCents: getAdd(SF2_GEN.modEnvToPitch, 0),
            toFilterCents: getAdd(SF2_GEN.modEnvToFilterFc, 0),
          },
          vibLfo: {
            delayS: timecentsToSeconds(getAdd(SF2_GEN.delayVibLFO, -12000)),
            freqHz: absCentsToHz(getAdd(SF2_GEN.freqVibLFO, 0)),
            toPitchCents: getAdd(SF2_GEN.vibLfoToPitch, 0),
          },
          modLfo: {
            delayS: timecentsToSeconds(getAdd(SF2_GEN.delayModLFO, -12000)),
            freqHz: absCentsToHz(getAdd(SF2_GEN.freqModLFO, 0)),
            toPitchCents: getAdd(SF2_GEN.modLfoToPitch, 0),
            toFilterCents: getAdd(SF2_GEN.modLfoToFilterFc, 0),
            toVolCb: getAdd(SF2_GEN.modLfoToVolume, 0),
          },
          exclusiveClass: iz.gens.get(SF2_GEN.exclusiveClass)?.uAmount ?? 0,
          startOffset,
          endOffset,
          loopStartOffset,
          loopEndOffset,
          modulators: [...iz.mods, ...pGlobalMods, ...pModList],
        });
      }
    }

    presets.push({
      name: h.name,
      presetNumber: h.preset,
      bank: h.bank,
      zones: resolvedZones,
    });
  }

  return { presets, samples };
}

/**
 * Parses a SoundFont 2.04 buffer in memory (SMP-01, SMP-02, SMP-04).
 */
export function parseSf2Buffer(buffer: ArrayBuffer | Uint8Array): Sf2ParsedFile {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 12) {
    throw new Sf2ParseError(
      'TRUNCATED_FILE',
      'File smaller than 12-byte RIFF header',
      'ไฟล์ SoundFont สั้นเกินไปหรือถูกตัดทอน',
    );
  }
  const riff = readFourCC(bytes, 0);
  const form = readFourCC(bytes, 8);
  if (riff !== 'RIFF' || form !== 'sfbk') {
    throw new Sf2ParseError(
      'INVALID_HEADER',
      `Expected RIFF/sfbk header, got ${riff}/${form}`,
      'ไฟล์นี้ไม่ใช่ SoundFont (.sf2) ที่ถูกต้อง (header ไม่ใช่ RIFF sfbk)',
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffSize = view.getUint32(4, true);
  if (riffSize + 8 > bytes.byteLength) {
    throw new Sf2ParseError(
      'TRUNCATED_FILE',
      `RIFF size ${riffSize + 8} exceeds actual buffer length ${bytes.byteLength}`,
      'ไฟล์ SoundFont ถูกตัดทอนไม่ครบทั้งไฟล์',
    );
  }

  let infoRange: ChunkRange | null = null;
  let sdtaRange: ChunkRange | null = null;
  let pdtaRange: ChunkRange | null = null;
  let pos = 12;
  const end = Math.min(bytes.byteLength, 8 + riffSize);

  while (pos + 12 <= end) {
    const id = readFourCC(bytes, pos);
    const size = view.getUint32(pos + 4, true);
    const listType = readFourCC(bytes, pos + 8);
    const dataEnd = pos + 8 + size;
    if (size < 4 || dataEnd > end) {
      throw new Sf2ParseError(
        'INVALID_CHUNK_SIZE',
        `Top-level chunk ${id}/${listType} size ${size} invalid`,
        'ขนาดบล็อกข้อมูลในไฟล์ SoundFont ไม่ถูกต้อง',
      );
    }
    if (id === 'LIST') {
      const range = { offset: pos + 12, size: size - 4 };
      if (listType === 'INFO') infoRange = range;
      else if (listType === 'sdta') sdtaRange = range;
      else if (listType === 'pdta') pdtaRange = range;
    }
    pos = dataEnd + (size & 1);
  }

  if (!infoRange || !sdtaRange || !pdtaRange) {
    throw new Sf2ParseError(
      'INVALID_PDTA',
      'Missing INFO, sdta, or pdta LIST chunk',
      'ไฟล์ SoundFont ขาดส่วน INFO, sdta หรือ pdta',
    );
  }

  const infoChunks = scanSubChunks(bytes, infoRange.offset, infoRange.offset + infoRange.size);
  const readInfoStr = (tag: string, fallback: string) => {
    const c = infoChunks.get(tag);
    return c ? readCString(bytes, c.offset, c.size) : fallback;
  };
  let versionMajor = 2;
  let versionMinor = 4;
  const ifil = infoChunks.get('ifil');
  if (ifil && ifil.size >= 4) {
    versionMajor = view.getUint16(ifil.offset, true);
    versionMinor = view.getUint16(ifil.offset + 2, true);
    if (versionMajor >= 3) {
      throw new Sf2ParseError(
        'UNSUPPORTED_SF3',
        `SoundFont version ${versionMajor}.${versionMinor} (SF3) is not supported`,
        'ไม่รองรับไฟล์ SoundFont 3 (.sf3) กรุณาแปลงเป็น .sf2 (uncompressed) ก่อนนำเข้า',
      );
    }
  }

  const info: Sf2Info = {
    name: readInfoStr('INAM', 'Untitled SoundFont'),
    soundEngine: readInfoStr('isng', 'EMU8000'),
    versionMajor,
    versionMinor,
    copyright: readInfoStr('ICOP', ''),
  };

  const sdtaChunks = scanSubChunks(bytes, sdtaRange.offset, sdtaRange.offset + sdtaRange.size);
  const smplC = sdtaChunks.get('smpl');
  if (!smplC || smplC.size % 2 !== 0) {
    throw new Sf2ParseError('INVALID_CHUNK_SIZE', 'Missing or misaligned smpl chunk', 'ไม่พบข้อมูลเสียง smpl ในไฟล์ SoundFont');
  }
  const sm24C = sdtaChunks.get('sm24');
  const totalSamplePoints = smplC.size / 2;

  const { presets, samples } = parsePdta(bytes, pdtaRange, totalSamplePoints);

  // Copy aligned Int16Array for smpl + optional sm24
  const smplCopy = new Int16Array(totalSamplePoints);
  for (let i = 0; i < totalSamplePoints; i += 1) {
    smplCopy[i] = view.getInt16(smplC.offset + i * 2, true);
  }
  const result: Sf2ParsedFile = {
    info,
    presets,
    samples,
    smplOffset: smplC.offset,
    smplLength: smplC.size,
    sm24Offset: sm24C ? sm24C.offset : 0,
    sm24Length: sm24C ? sm24C.size : 0,
    smplData: smplCopy,
  };
  if (sm24C && sm24C.size >= totalSamplePoints) {
    result.sm24Data = bytes.slice(sm24C.offset, sm24C.offset + totalSamplePoints);
  }
  return result;
}

/**
 * SMP-03: Partial File/Blob SF2 loader for large mobile SoundFonts.
 * Scans top-level RIFF headers via Blob.slice() without loading `sdta`, parses only `INFO` + `pdta`,
 * and loads ONLY the exact sample byte ranges required by a chosen preset under a RAM cap.
 */
export async function parseSf2StructureFromBlob(
  blob: Blob,
  onProgress?: (loadedBytes: number, totalBytes: number) => void,
): Promise<Sf2ParsedFile> {
  if (blob.size < 12) {
    throw new Sf2ParseError('TRUNCATED_FILE', 'Blob too small', 'ไฟล์ SoundFont สั้นเกินไป');
  }
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const headView = new DataView(head.buffer);
  if (readFourCC(head, 0) !== 'RIFF' || readFourCC(head, 8) !== 'sfbk') {
    throw new Sf2ParseError('INVALID_HEADER', 'Not RIFF sfbk', 'ไฟล์ไม่ใช่ SoundFont (.sf2) ที่ถูกต้อง');
  }
  const riffSize = headView.getUint32(4, true);
  const end = Math.min(blob.size, 8 + riffSize);

  let pos = 12;
  let infoBytes: Uint8Array | null = null;
  let pdtaBytes: Uint8Array | null = null;
  let smplOffset = 0;
  let smplLength = 0;
  let sm24Offset = 0;
  let sm24Length = 0;

  while (pos + 12 <= end) {
    const ch = new Uint8Array(await blob.slice(pos, pos + 12).arrayBuffer());
    const cv = new DataView(ch.buffer);
    const id = readFourCC(ch, 0);
    const size = cv.getUint32(4, true);
    const listType = readFourCC(ch, 8);
    const dataEnd = pos + 8 + size;
    if (size < 4 || dataEnd > end) {
      throw new Sf2ParseError('INVALID_CHUNK_SIZE', `Bad LIST ${listType}`, 'ขนาดบล็อกข้อมูลผิดพลาด');
    }
    if (id === 'LIST' && listType === 'INFO') {
      infoBytes = new Uint8Array(await blob.slice(pos + 12, dataEnd).arrayBuffer());
    } else if (id === 'LIST' && listType === 'sdta') {
      // Scan sdta sub-chunk headers without reading PCM body!
      let spos = pos + 12;
      while (spos + 8 <= dataEnd) {
        const sh = new Uint8Array(await blob.slice(spos, spos + 8).arrayBuffer());
        const sv = new DataView(sh.buffer);
        const sid = readFourCC(sh, 0);
        const ssize = sv.getUint32(4, true);
        if (spos + 8 + ssize > dataEnd) {
          throw new Sf2ParseError('INVALID_CHUNK_SIZE', `Bad sdta subchunk ${sid}`, 'ข้อมูลเสียง sdta เสียหาย');
        }
        if (sid === 'smpl') {
          smplOffset = spos + 8;
          smplLength = ssize;
        } else if (sid === 'sm24') {
          sm24Offset = spos + 8;
          sm24Length = ssize;
        }
        spos = spos + 8 + ssize + (ssize & 1);
      }
    } else if (id === 'LIST' && listType === 'pdta') {
      pdtaBytes = new Uint8Array(await blob.slice(pos + 12, dataEnd).arrayBuffer());
    }
    pos = dataEnd + (size & 1);
    onProgress?.(pos, end);
  }

  if (!infoBytes || !pdtaBytes || smplLength === 0) {
    throw new Sf2ParseError('INVALID_PDTA', 'Missing INFO, sdta/smpl, or pdta', 'ไฟล์ SoundFont ขาดโครงสร้างหลัก');
  }

  const infoChunks = scanSubChunks(infoBytes, 0, infoBytes.byteLength);
  const readInfoStr = (tag: string, fallback: string) => {
    const c = infoChunks.get(tag);
    return c ? readCString(infoBytes, c.offset, c.size) : fallback;
  };
  let versionMajor = 2;
  let versionMinor = 4;
  const ifil = infoChunks.get('ifil');
  if (ifil && ifil.size >= 4) {
    const iv = new DataView(infoBytes.buffer, infoBytes.byteOffset);
    versionMajor = iv.getUint16(ifil.offset, true);
    versionMinor = iv.getUint16(ifil.offset + 2, true);
    if (versionMajor >= 3) {
      throw new Sf2ParseError('UNSUPPORTED_SF3', 'SF3 unsupported', 'ไม่รองรับ .sf3 กรุณาแปลงเป็น .sf2');
    }
  }

  const { presets, samples } = parsePdta(
    pdtaBytes,
    { offset: 0, size: pdtaBytes.byteLength },
    Math.floor(smplLength / 2),
  );

  return {
    info: {
      name: readInfoStr('INAM', 'Untitled SoundFont'),
      soundEngine: readInfoStr('isng', 'EMU8000'),
      versionMajor,
      versionMinor,
      copyright: readInfoStr('ICOP', ''),
    },
    presets,
    samples,
    smplOffset,
    smplLength,
    sm24Offset,
    sm24Length,
  };
}

/**
 * Loads ONLY the Float32 PCM buffers for samples used by a single SF2 preset via Blob.slice() (SMP-03).
 * Supports both 16-bit (`smpl`) and 24-bit (`smpl` + `sm24`) samples and enforces `maxRamBytes`.
 */
export async function loadPresetSamplesFromBlob(
  blob: Blob,
  parsed: Sf2ParsedFile,
  presetIndex: number,
  maxRamBytes = 64 * 1024 * 1024,
  onProgress?: (loadedBytes: number, totalBytes: number) => void,
): Promise<Map<number, Float32Array>> {
  const preset = parsed.presets[presetIndex];
  if (!preset) {
    throw new Sf2ParseError('INVALID_PDTA', `Preset index ${presetIndex} out of bounds`, 'ไม่พบพรีเซ็ตที่เลือกใน SoundFont');
  }

  const uniqueSampleIndices = new Set<number>();
  for (const z of preset.zones) {
    uniqueSampleIndices.add(z.sampleIndex);
  }

  let totalFloats = 0;
  for (const idx of uniqueSampleIndices) {
    const s = parsed.samples[idx];
    if (s) totalFloats += Math.max(0, s.end - s.start);
  }
  const estimatedBytes = totalFloats * 4;
  if (estimatedBytes > maxRamBytes) {
    throw new Sf2ParseError(
      'MEMORY_LIMIT_EXCEEDED',
      `Preset requires ${(estimatedBytes / 1e6).toFixed(1)} MB > cap ${(maxRamBytes / 1e6).toFixed(1)} MB`,
      'พรีเซ็ตนี้ใช้หน่วยความจำเกินขีดจำกัดของอุปกรณ์',
    );
  }

  const map = new Map<number, Float32Array>();
  let loaded = 0;
  const has24 = parsed.sm24Length >= Math.floor(parsed.smplLength / 2);

  for (const idx of uniqueSampleIndices) {
    const s = parsed.samples[idx];
    if (!s) continue;
    const count = s.end - s.start;
    const pcm = new Float32Array(count);

    const bStart = parsed.smplOffset + s.start * 2;
    const bEnd = parsed.smplOffset + s.end * 2;
    const raw16 = new Uint8Array(await blob.slice(bStart, bEnd).arrayBuffer());
    const v16 = new DataView(raw16.buffer, raw16.byteOffset, raw16.byteLength);

    let raw24: Uint8Array | null = null;
    if (has24) {
      raw24 = new Uint8Array(
        await blob.slice(parsed.sm24Offset + s.start, parsed.sm24Offset + s.end).arrayBuffer(),
      );
    }

    for (let i = 0; i < count; i += 1) {
      const hi16 = v16.getInt16(i * 2, true);
      if (raw24) {
        const lo8 = raw24[i] ?? 0;
        const val24 = (hi16 << 8) | lo8;
        pcm[i] = val24 / 8_388_608;
      } else {
        pcm[i] = hi16 / 32_768;
      }
    }

    map.set(idx, pcm);
    loaded += count * 4;
    onProgress?.(loaded, estimatedBytes);
  }

  return map;
}

import { SF2_GEN } from './sf2-parser.js';

/**
 * Builds a genuine synthetic SoundFont 2.04 file in memory with:
 * - 2 velocity layers: Soft (vel 0..64, 440 Hz sine) & Hard Stereo L/R (vel 65..127, 880 Hz sine)
 * - Continuous loop points
 * - Full 24-bit precision (`smpl` + `sm24`)
 */
export function buildSyntheticSf2(opts?: { asSf3?: boolean }): Uint8Array {
  const sr = 48_000;
  // Exact 440 Hz period = 48000 / 440 = 109.0909 -> 11 periods = 1200 samples exact!
  const sLen = 2400;
  const totalSamples = sLen * 3; // sample 0 (soft mono), sample 1 (hard L), sample 2 (hard R)
  const smplBytes = new Uint8Array(totalSamples * 2);
  const sm24Bytes = new Uint8Array(totalSamples);
  const sv = new DataView(smplBytes.buffer);

  const writeSample24 = (globalIdx: number, valFloat: number) => {
    const v24 = Math.max(-8_388_608, Math.min(8_388_607, Math.round(valFloat * 8_388_607)));
    sv.setInt16(globalIdx * 2, v24 >> 8, true);
    sm24Bytes[globalIdx] = v24 & 0xff;
  };

  for (let i = 0; i < sLen; i += 1) {
    const t = i / sr;
    // Soft layer: 440 Hz @ 0.45 amp (with non-zero 24-bit LSBs)
    writeSample24(i, Math.sin(2 * Math.PI * 440 * t) * 0.45 + 0.000015);
    // Hard stereo L: 440 Hz + 2nd harmonic
    writeSample24(sLen + i, Math.sin(2 * Math.PI * 440 * t) * 0.7 + Math.sin(2 * Math.PI * 880 * t) * 0.25);
    // Hard stereo R: 440 Hz + 3rd harmonic
    writeSample24(sLen * 2 + i, Math.sin(2 * Math.PI * 440 * t) * 0.7 + Math.sin(2 * Math.PI * 1320 * t) * 0.2);
  }

  const chunk = (id: string, body: Uint8Array): Uint8Array => {
    const pad = body.byteLength & 1;
    const out = new Uint8Array(8 + body.byteLength + pad);
    for (let i = 0; i < 4; i += 1) out[i] = id.charCodeAt(i);
    new DataView(out.buffer).setUint32(4, body.byteLength, true);
    out.set(body, 8);
    return out;
  };

  const concat = (parts: Uint8Array[]): Uint8Array => {
    const total = parts.reduce((a, b) => a + b.byteLength, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) {
      out.set(p, off);
      off += p.byteLength;
    }
    return out;
  };

  const list = (type: string, children: Uint8Array[]): Uint8Array => {
    const tag = new TextEncoder().encode(type);
    return chunk('LIST', concat([tag, ...children]));
  };

  const cstr = (s: string, len: number): Uint8Array => {
    const b = new Uint8Array(len);
    const enc = new TextEncoder().encode(s);
    b.set(enc.subarray(0, len - 1));
    return b;
  };

  // INFO
  const ifil = new Uint8Array(4);
  const iv = new DataView(ifil.buffer);
  iv.setUint16(0, opts?.asSf3 ? 3 : 2, true);
  iv.setUint16(2, 4, true);
  const info = list('INFO', [
    chunk('ifil', ifil),
    chunk('isng', new TextEncoder().encode('EMU8000\0')),
    chunk('INAM', new TextEncoder().encode('Y2K Synthetic Fixture\0')),
  ]);

  // sdta
  const sdta = list('sdta', [chunk('smpl', smplBytes), chunk('sm24', sm24Bytes)]);

  // pdta helpers
  const gen = (oper: number, val: number): Uint8Array => {
    const b = new Uint8Array(4);
    const dv = new DataView(b.buffer);
    dv.setUint16(0, oper, true);
    dv.setInt16(2, val, true);
    return b;
  };
  const genU = (oper: number, val: number): Uint8Array => {
    const b = new Uint8Array(4);
    const dv = new DataView(b.buffer);
    dv.setUint16(0, oper, true);
    dv.setUint16(2, val, true);
    return b;
  };
  const bag = (genIdx: number, modIdx: number): Uint8Array => {
    const b = new Uint8Array(4);
    const dv = new DataView(b.buffer);
    dv.setUint16(0, genIdx, true);
    dv.setUint16(2, modIdx, true);
    return b;
  };
  const mod = (): Uint8Array => new Uint8Array(10);

  // phdr: 1 preset ("Velvet Keys") + EOP
  const phdrEntry = (name: string, preset: number, bank: number, bagIdx: number) => {
    const b = new Uint8Array(38);
    b.set(cstr(name, 20), 0);
    const dv = new DataView(b.buffer);
    dv.setUint16(20, preset, true);
    dv.setUint16(22, bank, true);
    dv.setUint16(24, bagIdx, true);
    return b;
  };
  const phdr = chunk('phdr', concat([phdrEntry('Velvet Keys', 0, 0, 0), phdrEntry('EOP', 0, 0, 1)]));
  const pbag = chunk('pbag', concat([bag(0, 0), bag(1, 0)]));
  const pmod = chunk('pmod', mod());
  const pgen = chunk('pgen', concat([genU(SF2_GEN.instrument, 0), genU(0, 0)]));

  // inst: 1 instrument ("MainEP") + EOI
  const instEntry = (name: string, bagIdx: number) => {
    const b = new Uint8Array(22);
    b.set(cstr(name, 20), 0);
    new DataView(b.buffer).setUint16(20, bagIdx, true);
    return b;
  };
  const inst = chunk('inst', concat([instEntry('MainEP', 0), instEntry('EOI', 3)]));

  // 3 instrument zones:
  // Zone 0: vel 0..64 -> sample 0 (soft mono, looped, root=69 A4)
  // Zone 1: vel 65..127 -> sample 1 (hard left, looped, root=69)
  // Zone 2: vel 65..127 -> sample 2 (hard right, looped, root=69)
  const z0Gens = [
    genU(SF2_GEN.velRange, (64 << 8) | 0),
    genU(SF2_GEN.sampleModes, 1),
    gen(SF2_GEN.overridingRootKey, 69),
    genU(SF2_GEN.sampleID, 0),
  ];
  const z1Gens = [
    genU(SF2_GEN.velRange, (127 << 8) | 65),
    genU(SF2_GEN.sampleModes, 1),
    gen(SF2_GEN.overridingRootKey, 69),
    gen(SF2_GEN.pan, -500),
    genU(SF2_GEN.sampleID, 1),
  ];
  const z2Gens = [
    genU(SF2_GEN.velRange, (127 << 8) | 65),
    genU(SF2_GEN.sampleModes, 1),
    gen(SF2_GEN.overridingRootKey, 69),
    gen(SF2_GEN.pan, 500),
    genU(SF2_GEN.sampleID, 2),
  ];
  const ibag = chunk('ibag', concat([bag(0, 0), bag(4, 0), bag(9, 0), bag(14, 0)]));
  const imod = chunk('imod', mod());
  const igen = chunk('igen', concat([...z0Gens, ...z1Gens, ...z2Gens, genU(0, 0)]));

  const shdrEntry = (
    name: string,
    start: number,
    end: number,
    loopStart: number,
    loopEnd: number,
    link: number,
    type: number,
  ) => {
    const b = new Uint8Array(46);
    b.set(cstr(name, 20), 0);
    const dv = new DataView(b.buffer);
    dv.setUint32(20, start, true);
    dv.setUint32(24, end, true);
    dv.setUint32(28, loopStart, true);
    dv.setUint32(32, loopEnd, true);
    dv.setUint32(36, sr, true);
    dv.setUint8(40, 69);
    dv.setInt8(41, 0);
    dv.setUint16(42, link, true);
    dv.setUint16(44, type, true);
    return b;
  };
  // Exact 11-period loop at 440 Hz @ 48 kHz = 1200 samples
  const shdr = chunk(
    'shdr',
    concat([
      shdrEntry('Soft_Mono', 0, sLen, 600, 1800, 0, 1),
      shdrEntry('Hard_L', sLen, sLen * 2, sLen + 600, sLen + 1800, 2, 4),
      shdrEntry('Hard_R', sLen * 2, sLen * 3, sLen * 2 + 600, sLen * 2 + 1800, 1, 2),
      shdrEntry('EOS', 0, 0, 0, 0, 0, 0),
    ]),
  );

  const pdta = list('pdta', [phdr, pbag, pmod, pgen, inst, ibag, imod, igen, shdr]);
  const sfbkBody = concat([new TextEncoder().encode('sfbk'), info, sdta, pdta]);
  return chunk('RIFF', sfbkBody);
}

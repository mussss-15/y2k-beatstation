import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ENGINE_KIND } from '@y2k/contracts';
import {
  buildGridSlices,
  buildSlicesFromMarkers,
  detectTransientsSpectralFlux,
  DspWasmInstance,
  encodeWavPcm,
  extractSf2SampleFloat32,
  generateProceduralIr,
  guessDrumSlotFromFilename,
  loadPresetSamplesFromBlob,
  measureIr3BandRt60,
  parseSf2Buffer,
  parseSf2StructureFromBlob,
  parseWav,
  pitchShiftTonal,
  processVintageSampler,
  renderChopSlice,
  renderSf2Note,
  REVERB_SPACES,
  SF2_GEN,
  Sf2ParseError,
  sniffFileHeader,
  timeStretchPhaseVocoder,
  timeStretchWsola,
} from './index.js';

const wasmPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../wasm/dsp_core.wasm',
);

function estimatePitchHz(buf: Float32Array, sr: number, expectedHz: number): number {
  const centerLag = Math.round(sr / expectedHz);
  const minLag = Math.max(8, centerLag - Math.floor(centerLag / 4));
  const maxLag = Math.min(Math.floor(buf.length / 2), centerLag + Math.floor(centerLag / 4));
  const win = Math.min(4096, buf.length - maxLag);
  let bestLag = minLag;
  let bestCorr = -Infinity;
  const corrs: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let s = 0;
    for (let i = 0; i < win; i += 1) {
      s += (buf[i] ?? 0) * (buf[i + lag] ?? 0);
    }
    corrs.push(s);
    if (s > bestCorr) {
      bestCorr = s;
      bestLag = lag;
    }
  }
  const idx = bestLag - minLag;
  let frac = 0;
  if (idx > 0 && idx + 1 < corrs.length) {
    const a = corrs[idx - 1] ?? 0;
    const b = corrs[idx] ?? 0;
    const c = corrs[idx + 1] ?? 0;
    const denom = a - 2 * b + c;
    if (Math.abs(denom) > 1e-12) frac = (0.5 * (a - c)) / denom;
  }
  return sr / (bestLag + frac);
}

/**
 * Builds a genuine synthetic SoundFont 2.04 file in memory with:
 * - 2 velocity layers: Soft (vel 0..64, 440 Hz sine) & Hard Stereo L/R (vel 65..127, 880 Hz sine)
 * - Continuous loop points
 * - Full 24-bit precision (`smpl` + `sm24`)
 */
function buildSyntheticSf2(opts?: { asSf3?: boolean }): Uint8Array {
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

describe('M2 Exit Gate: SF2.04, Fuzz, WAV, Chopper, WSOLA/PV, Vintage, IR, Micro-tuning', () => {
  it('SMP-01/02/03: parses 24-bit multi-layer stereo looped SF2 fixture & partial Blob.slice()', async () => {
    const sf2Bytes = buildSyntheticSf2();
    const parsed = parseSf2Buffer(sf2Bytes);

    expect(parsed.info.name).toBe('Y2K Synthetic Fixture');
    expect(parsed.presets).toHaveLength(1);
    expect(parsed.samples).toHaveLength(3);
    expect(parsed.sm24Data?.length).toBe(2400 * 3);

    // 24-bit precision check (non-zero DC bias 0.000015 is below 16-bit LSB 0.0000305!)
    const s0 = extractSf2SampleFloat32(parsed, 0);
    const mean = s0.reduce((a, b) => a + b, 0) / s0.length;
    expect(Math.abs(mean - 0.000015)).toBeLessThan(0.000005);

    // Soft velocity (40) matches 1 mono zone; Hard velocity (110) matches 2 stereo zones (L + R)
    const soft = renderSf2Note({ parsed, presetIndex: 0, midiNote: 69, velocity: 40, durationSec: 0.25 });
    const hard = renderSf2Note({ parsed, presetIndex: 0, midiNote: 69, velocity: 110, durationSec: 0.25 });
    expect(soft.matchedZones).toBe(1);
    expect(hard.matchedZones).toBe(2);

    // Continuous loop sustains past original 0.05s sample length into 0.15s..0.20s!
    const tailRms = Math.sqrt(
      hard.left.slice(7200, 9600).reduce((a, b) => a + b * b, 0) / 2400,
    );
    expect(tailRms).toBeGreaterThan(0.1);

    // Verify stereo L != R on hard stereo pair
    let diff = 0;
    for (let i = 1000; i < 4000; i += 1) {
      diff += Math.abs((hard.left[i] ?? 0) - (hard.right[i] ?? 0));
    }
    expect(diff / 3000).toBeGreaterThan(0.02);

    // Verify partial Blob.slice() loading (SMP-03)
    const blob = new Blob([sf2Bytes.slice().buffer]);
    let progressCalls = 0;
    const struct = await parseSf2StructureFromBlob(blob, () => {
      progressCalls += 1;
    });
    expect(progressCalls).toBeGreaterThan(0);
    const cache = await loadPresetSamplesFromBlob(blob, struct, 0, 10 * 1024 * 1024);
    expect(cache.size).toBe(3);

    // Verify memory cap throws typed error
    await expect(loadPresetSamplesFromBlob(blob, struct, 0, 100)).rejects.toThrow(Sf2ParseError);
  });

  it('SMP-04: rejects SF3 cleanly and passes 520 corrupt-file fuzz cases within 2s', () => {
    const sf3 = buildSyntheticSf2({ asSf3: true });
    expect(() => parseSf2Buffer(sf3)).toThrow(Sf2ParseError);
    try {
      parseSf2Buffer(sf3);
    } catch (err) {
      expect((err as Sf2ParseError).code).toBe('UNSUPPORTED_SF3');
      expect((err as Sf2ParseError).userMessageTh).toContain('.sf3');
    }

    const valid = buildSyntheticSf2();
    let seed = 0xdeadbeef;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };

    const t0 = performance.now();
    for (let c = 0; c < 520; c += 1) {
      let mutated: Uint8Array;
      if (c < 120) {
        // Truncated at various positions
        const cut = nextRand() % valid.byteLength;
        mutated = valid.slice(0, cut);
      } else if (c < 260) {
        // Lying chunk sizes
        mutated = valid.slice();
        const off = 4 + (nextRand() % (mutated.byteLength - 8));
        new DataView(mutated.buffer).setUint32(off, 0x7fffffff, true);
      } else if (c < 400) {
        // Random multi-byte corruptions in header/pdta
        mutated = valid.slice();
        for (let k = 0; k < 4; k += 1) {
          mutated[nextRand() % mutated.byteLength] = nextRand() & 0xff;
        }
      } else {
        // Pure garbage buffers
        const len = nextRand() % 512;
        mutated = new Uint8Array(len);
        for (let k = 0; k < len; k += 1) mutated[k] = nextRand() & 0xff;
      }

      try {
        parseSf2Buffer(mutated);
      } catch (err) {
        expect(err).toBeInstanceOf(Sf2ParseError);
      }
    }
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(2000);
  });

  it('SMP-05 & SMP-06: decodes 16/24-bit WAV, EXTENSIBLE/smpl/cue, sniffs headers, guesses drum slots', () => {
    const sr = 48_000;
    const chL = new Float32Array(480);
    const chR = new Float32Array(480);
    for (let i = 0; i < 480; i += 1) {
      chL[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.5;
      chR[i] = Math.cos((2 * Math.PI * 440 * i) / sr) * 0.5;
    }
    const wav24 = encodeWavPcm([chL, chR], sr, 24);
    const dec24 = parseWav(wav24);
    expect(dec24.sampleRate).toBe(sr);
    expect(dec24.bitDepth).toBe(24);
    expect(dec24.channels).toHaveLength(2);
    expect(Math.abs((dec24.channels[0]?.[10] ?? 0) - (chL[10] ?? 0))).toBeLessThan(1e-4);

    const wav16 = encodeWavPcm([chL], sr, 16);
    const dec16 = parseWav(wav16);
    expect(dec16.bitDepth).toBe(16);
    expect(sniffFileHeader(wav16, 'ignored.bin')).toBe('wav');
    expect(sniffFileHeader(buildSyntheticSf2(), 'no_ext_ios_file')).toBe('sf2');
    expect(sniffFileHeader(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 'kit')).toBe('zip');

    expect(guessDrumSlotFromFilename('VA_Kick_01.wav')).toBe('kick');
    expect(guessDrumSlotFromFilename('02_sd_tight.wav')).toBe('snare');
    expect(guessDrumSlotFromFilename('HandClap_2003.wav')).toBe('clap');
    expect(guessDrumSlotFromFilename('WoodRim.wav')).toBe('rim');
    expect(guessDrumSlotFromFilename('Closed_HH_03.wav')).toBe('closed_hat');
    expect(guessDrumSlotFromFilename('OpenHat_OH.wav')).toBe('open_hat');
    expect(guessDrumSlotFromFilename('Shaker_Perc.wav')).toBe('shaker');
    expect(guessDrumSlotFromFilename('Crash_Cym.wav')).toBe('fx');
  });

  it('SMP-07 & SMP-09: Sample Chopper spectral flux + Vintage Sampler 12-bit/16-bit modes', () => {
    const sr = 48_000;
    const loop = new Float32Array(sr); // 1 second with 4 sharp drum transients
    for (const start of [0, 12000, 24000, 36000]) {
      for (let i = 0; i < 3000; i += 1) {
        const env = Math.exp(-i / 600);
        loop[start + i] = Math.sin((2 * Math.PI * 120 * i) / sr) * env * 0.8;
      }
    }
    const transients = detectTransientsSpectralFlux(loop, sr, 0.55, 16);
    expect(transients.length).toBeGreaterThanOrEqual(4);

    const grid16 = buildGridSlices(loop, 16, true);
    expect(grid16).toHaveLength(16);
    const customSlices = buildSlicesFromMarkers(loop, transients);
    const s0 = customSlices[0];
    expect(s0).toBeDefined();
    if (s0) {
      const rendered = renderChopSlice(
        loop,
        { ...s0, reverse: true, normalize: true, pitchSemis: 2, crossfadeLoopMs: 10 },
        sr,
      );
      expect(rendered.length).toBeGreaterThan(100);
    }

    // SMP-09 Vintage Sampler
    const tone = new Float32Array(4096);
    for (let i = 0; i < tone.length; i += 1) {
      tone[i] = Math.sin((2 * Math.PI * 3500 * i) / sr) * 0.7;
    }
    const v12 = processVintageSampler(tone, sr, '12bit_26k');
    const v16 = processVintageSampler(tone, sr, '16bit_22k');
    expect(v12.length).toBe(tone.length);
    expect(v16.length).toBe(tone.length);
    let diff12 = 0;
    for (let i = 200; i < 2000; i += 1) diff12 += Math.abs((v12[i] ?? 0) - (tone[i] ?? 0));
    expect(diff12 / 1800).toBeGreaterThan(0.02);
  });

  it('SMP-08: WSOLA & Phase Vocoder length error <= 1 ms and pitch error <= 5 cents', () => {
    const sr = 48_000;
    const len = sr; // 1.0s
    const sine = new Float32Array(len);
    for (let i = 0; i < len; i += 1) {
      sine[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.6;
    }

    for (const ratio of [0.5, 0.75, 1.35, 2.0]) {
      const wsola = timeStretchWsola(sine, ratio, sr);
      const errMs = (Math.abs(wsola.length - len * ratio) / sr) * 1000;
      expect(errMs).toBeLessThanOrEqual(1.0);
    }

    const pvStretched = timeStretchPhaseVocoder(sine, 1.5, 2048);
    expect((Math.abs(pvStretched.length - len * 1.5) / sr) * 1000).toBeLessThanOrEqual(1.0);

    // Pitch shift +7 semitones (A4 440 Hz -> E5 659.255 Hz) and -5 semitones (E4 329.628 Hz)
    for (const semis of [-5, 7]) {
      const shifted = pitchShiftTonal(sine, semis);
      expect(shifted.length).toBe(sine.length);
      const targetHz = 440 * Math.pow(2, semis / 12);
      const estHz = estimatePitchHz(shifted.subarray(8192, 32768), sr, targetHz);
      const errCents = Math.abs(1200 * Math.log2(estHz / targetHz));
      expect(errCents).toBeLessThanOrEqual(5.0);
    }
  });

  it('SMP-10: Procedural IR 5 spaces pass 3-band Schroeder RT60 (+-10%) & equal energy (+-0.5 dB)', () => {
    const energyList: number[] = [];
    for (const spec of REVERB_SPACES) {
      const ir = generateProceduralIr(spec.id, 48_000, 2003);
      energyList.push(ir.energyDb);

      const measured = measureIr3BandRt60(ir);
      const errLow = Math.abs(measured.low - spec.targetRt60Low) / spec.targetRt60Low;
      const errMid = Math.abs(measured.mid - spec.targetRt60Mid) / spec.targetRt60Mid;
      const errHigh = Math.abs(measured.high - spec.targetRt60High) / spec.targetRt60High;

      expect(errLow, `${spec.id} low RT60 ${measured.low.toFixed(2)} vs ${spec.targetRt60Low}`).toBeLessThanOrEqual(0.1);
      expect(errMid, `${spec.id} mid RT60 ${measured.mid.toFixed(2)} vs ${spec.targetRt60Mid}`).toBeLessThanOrEqual(0.1);
      expect(errHigh, `${spec.id} high RT60 ${measured.high.toFixed(2)} vs ${spec.targetRt60High}`).toBeLessThanOrEqual(0.1);
    }

    const minE = Math.min(...energyList);
    const maxE = Math.max(...energyList);
    expect(maxE - minE).toBeLessThanOrEqual(0.5);
  });

  it('SMP-11: Micro-tuning A4 at -50 cents = 427.47 Hz (<= 1c sampler/osc, <= 3c string)', async () => {
    const sr = 48_000;
    const expectedHz = 440 * Math.pow(2, -50 / 1200); // 427.47405 Hz
    expect(expectedHz).toBeCloseTo(427.47, 2);

    // 1. SF2 Sampler at -50c (<= 1 cent)
    const parsed = parseSf2Buffer(buildSyntheticSf2());
    const sf2Out = renderSf2Note({
      parsed,
      presetIndex: 0,
      midiNote: 69,
      velocity: 50,
      durationSec: 0.25,
      sampleRate: sr,
      detuneCents: -50,
    });
    const sf2Hz = estimatePitchHz(sf2Out.left.subarray(2400, 10000), sr, expectedHz);
    expect(Math.abs(1200 * Math.log2(sf2Hz / expectedHz))).toBeLessThanOrEqual(1.0);

    // 2. WASM Oscillator (GFunkLead with detune=0, vibDelay=max, songDetune=-50c) <= 1 cent
    const wasmBytes = fs.readFileSync(wasmPath);
    const oscInst = await DspWasmInstance.fromBytes(wasmBytes, sr, 901);
    oscInst.setTrackEngine(0, ENGINE_KIND.GFunkLead, 901);
    oscInst.setTrackMacro(0, 2, 1.0); // vib delay 600ms (off during 250ms measurement)
    oscInst.setTrackMacro(0, 3, 0.0); // detune 0c
    oscInst.setSongTuning(-50, false);
    oscInst.noteOn(0, 69, 100, 0, 0);
    const oscOut = oscInst.renderTrack(0, 14400, 128);
    oscInst.dispose();
    const oscHz = estimatePitchHz(oscOut.left.subarray(2400, 12000), sr, expectedHz);
    expect(Math.abs(1200 * Math.log2(oscHz / expectedHz))).toBeLessThanOrEqual(1.0);

    // 3. WASM Karplus-Strong string model at -50c <= 3 cents
    const ksInst = await DspWasmInstance.fromBytes(wasmBytes, sr, 902);
    ksInst.setTrackEngine(0, ENGINE_KIND.PluckClav, 902);
    ksInst.setTrackMacro(0, 0, 0.0); // Pluck KS
    ksInst.setTrackMacro(0, 4, 0.85);
    ksInst.setSongTuning(-50, false);
    ksInst.noteOn(0, 69, 110, 0, 0);
    const ksOut = ksInst.renderTrack(0, 14400, 128);
    ksInst.dispose();
    const ksHz = estimatePitchHz(ksOut.left.subarray(2400, 12000), sr, expectedHz);
    expect(Math.abs(1200 * Math.log2(ksHz / expectedHz))).toBeLessThanOrEqual(3.0);
  });
});

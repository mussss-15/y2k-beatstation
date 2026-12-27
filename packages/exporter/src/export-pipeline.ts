import type { DspWasmInstance } from '@y2k/audio-engine';
import {
  DSP_DEFAULT_SAMPLE_RATE,
  DSP_MAX_BLOCK_FRAMES,
  type ProjectV1,
} from '@y2k/contracts';
import { measureBs1770Stereo } from '@y2k/analyzer';
import { TICKS_PER_BAR } from '@y2k/music-engine';
import { configureWasmForProject, projectNotesToPlanEvents } from '@y2k/presets';
import {
  generateProductionSheetHtml,
  type ProductionSheetFileEntry,
} from './production-sheet.js';
import {
  encodeWavHeader,
  isEffectivelyMono,
  quantizePcmChunk,
  resample48To441Stereo,
} from './resampler.js';
import { writeFullArrangementMidi, writeSingleTrackMidi } from './smf.js';
import { StreamingZip64Writer, type Zip64Sink } from './zip64.js';

export type ExportPackId =
  | 'bandlab_vocal_ready'
  | 'two_track'
  | 'pro_stems'
  | 'midi_only'
  | 'section_loops'
  | 'custom';

export interface ExportOptions {
  readonly pack: ExportPackId;
  readonly sampleRate?: 44100 | 48000;
  readonly bitDepth?: 16 | 24;
  readonly monoEligibleStems?: boolean; // EXP-08
  readonly forceZeroDetune?: boolean; // SHT-03 1-click 0c export
  readonly track16BandLabGroup?: number; // 0..7 group index for Track 16 in BandLab Vocal-Ready
  readonly maxBars?: number;
  readonly tailSeconds?: number;
  readonly hq?: boolean;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: { phase: string; percent: number }) => void;
}

export interface ExportResultSummary {
  readonly totalZipBytes: bigint;
  readonly fileCount: number;
  readonly files: readonly ProductionSheetFileEntry[];
  readonly integratedLufs: number;
  readonly truePeakDbtp: number;
  readonly uniformTrimDb: number;
  readonly nullTestRmsDbfs: number | null;
}

const TRACK_ASCII_NAMES: readonly string[] = [
  'Kick',
  'Snare',
  'Clap',
  'Rim',
  'ClosedHat',
  'OpenHat',
  'Shaker',
  'FX',
  'Bass',
  'Chords',
  'Pluck',
  'Lead',
  'Strings',
  'Arp',
  'Texture',
  'Extra',
];

// BandLab Vocal-Ready 8 grouped Wet stems (§10.5)
const BANDLAB_GROUPS: ReadonlyArray<{ readonly name: string; readonly tracks: readonly number[] }> = [
  { name: '01_Kick', tracks: [1] },
  { name: '02_Snare_Clap_Rim', tracks: [2, 3, 4] },
  { name: '03_Hats_Perc', tracks: [5, 6, 7] },
  { name: '04_Bass', tracks: [9] },
  { name: '05_Chords', tracks: [10] },
  { name: '06_Pluck_Arp', tracks: [11, 14] },
  { name: '07_Lead_Texture', tracks: [12, 15] },
  { name: '08_Strings_FX', tracks: [13, 8] },
];

/**
 * EXP-03: Strict ASCII-safe filename sanitizer (`F#` -> `Fs`, `Bb` -> `Bb`).
 */
export function sanitizeAsciiToken(input: string): string {
  return input
    .replace(/#/g, 's')
    .replace(/♭/g, 'b')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

export function formatKeyAscii(keyRoot: string, scale: ProjectV1['scale']): string {
  const root = sanitizeAsciiToken(keyRoot);
  const suffix = scale === 'minor' ? 'm' : scale === 'dorian' ? 'dor' : 'maj';
  return `${root}${suffix}`;
}

export function formatStemFilename(opts: {
  readonly prefix: string;
  readonly bpm: number;
  readonly keyRoot: string;
  readonly scale: ProjectV1['scale'];
  readonly detuneCents: number;
  readonly tag: string;
}): string {
  const det = opts.detuneCents === 0 ? '0c' : opts.detuneCents > 0 ? `p${opts.detuneCents}c` : `${opts.detuneCents}c`;
  return `${sanitizeAsciiToken(opts.prefix)}_${Math.round(opts.bpm)}bpm_${formatKeyAscii(opts.keyRoot, opts.scale)}_${det}_${sanitizeAsciiToken(opts.tag)}.wav`;
}

/**
 * EXP-01: Pre-export estimated byte size calculator so UI can display size & check free storage quota.
 */
export function estimateExportSizeBytes(project: ProjectV1, opts: ExportOptions): number {
  const totalBars = opts.maxBars
    ? Math.min(opts.maxBars, project.sections.reduce((m, s) => Math.max(m, s.startBar + s.lengthBars), 0))
    : project.sections.reduce((m, s) => Math.max(m, s.startBar + s.lengthBars), 0);
  const tailSec = opts.tailSeconds ?? 2.5;
  const durationSec = totalBars * ((60 / Math.max(40, project.bpm)) * 4) + tailSec;

  const sr = opts.sampleRate ?? (opts.pack === 'bandlab_vocal_ready' ? 44100 : 48000);
  const bits = opts.bitDepth ?? (opts.pack === 'bandlab_vocal_ready' ? 16 : 24);
  const wavBytesStereo = Math.ceil(durationSec * sr * 2 * (bits / 8)) + 44;

  switch (opts.pack) {
    case 'midi_only':
      return 120 * 1024;
    case 'two_track':
      return wavBytesStereo + 64 * 1024;
    case 'bandlab_vocal_ready':
      return wavBytesStereo * 9 + 200 * 1024; // 8 grouped Wet + Instrumental + MIDI + Sheet
    case 'pro_stems':
      return wavBytesStereo * 34 + 300 * 1024; // 16 Wet + 16 Dry + Master 24 + Master 16 + MIDI + Sheet
    case 'section_loops':
      return wavBytesStereo * 2 + 200 * 1024;
    default:
      return wavBytesStereo * 9 + 200 * 1024;
  }
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Export cancelled by user');
  }
}

/**
 * Streams one WAV file into StreamingZip64Writer in fixed 65,536-frame chunks so RAM never spikes.
 */
async function streamWavToZip(
  writer: StreamingZip64Writer,
  zipPath: string,
  left48: Float32Array,
  right48: Float32Array,
  opts: {
    readonly targetSr: 44100 | 48000;
    readonly bitDepth: 16 | 24;
    readonly allowMono: boolean;
    readonly gainLinear: number;
    readonly note?: string;
  },
): Promise<ProductionSheetFileEntry> {
  const audio =
    opts.targetSr === 44100
      ? resample48To441Stereo(left48, right48)
      : { left: left48, right: right48, sampleRate: 48000 as const };

  const channels: 1 | 2 = opts.allowMono && isEffectivelyMono(audio.left, audio.right) ? 1 : 2;
  const totalFrames = Math.min(audio.left.length, audio.right.length);
  const header = encodeWavHeader({
    sampleRate: audio.sampleRate,
    channels,
    bitDepth: opts.bitDepth,
    totalFrames,
  });

  await writer.beginFile(zipPath);
  await writer.writeChunk(header);

  const prng = { state: 0x9e3779b9 };
  const chunkFrames = 65_536;
  for (let off = 0; off < totalFrames; off += chunkFrames) {
    const end = Math.min(totalFrames, off + chunkFrames);
    const bytes = quantizePcmChunk(audio.left.subarray(off, end), audio.right.subarray(off, end), {
      bitDepth: opts.bitDepth,
      channels,
      gainLinear: opts.gainLinear,
      prng,
    });
    await writer.writeChunk(bytes);
  }
  const finished = await writer.endFile();

  return {
    path: zipPath,
    kind: 'wav',
    channels,
    sampleRate: audio.sampleRate,
    bitDepth: opts.bitDepth,
    bytes: Number(finished.size),
    ...(opts.note ? { note: opts.note } : {}),
  };
}

/**
 * EXP-01..08, MID-01..04, SHT-01..03:
 * Single-pass HQ WASM renderer -> uniform headroom trim -> streaming ZIP64 STORE archive.
 */
export async function buildExportZipStream(
  host: DspWasmInstance,
  rawProject: ProjectV1,
  sink: Zip64Sink,
  opts: ExportOptions,
): Promise<ExportResultSummary> {
  checkAborted(opts.signal);
  const project: ProjectV1 = opts.forceZeroDetune
    ? { ...rawProject, detuneCents: 0 }
    : rawProject;

  const pack = opts.pack;
  const targetSr: 44100 | 48000 = opts.sampleRate ?? (pack === 'bandlab_vocal_ready' ? 44100 : 48000);
  const bitDepth: 16 | 24 = opts.bitDepth ?? (pack === 'bandlab_vocal_ready' ? 16 : 24);
  const allowMono = opts.monoEligibleStems ?? false;

  const writer = new StreamingZip64Writer(sink);
  const files: ProductionSheetFileEntry[] = [];
  const enc = new TextEncoder();

  // Track which tracks are empty for MID-04 / Production Sheet
  const emptyTracks: Array<{ trackIndex: number; reason: string }> = [];
  for (let t = 1; t <= 16; t += 1) {
    const cnt = project.notes.filter((n) => n.trackIndex === t).length;
    if (cnt === 0) {
      emptyTracks.push({
        trackIndex: t,
        reason:
          t === 16
            ? 'แทร็ก 16 สำหรับ Resample / Custom เพิ่มเติม (ยังไม่มีโน้ต)'
            : 'โครงเพลงแนวนี้เว้นแทร็กนี้ว่างไว้เพื่อให้พื้นที่เสียงร้องโปร่ง',
      });
    }
  }

  let integratedLufs = -14.0;
  let truePeakDbtp = -1.0;
  let uniformTrimDb = 0;
  let nullTestRmsDbfs: number | null = null;

  opts.onProgress?.({ phase: 'กำลังเตรียม MIDI', percent: 5 });

  // Always include MIDI unless Two-Track only
  if (pack !== 'two_track') {
    const fullMid = writeFullArrangementMidi(project);
    await writer.beginFile('midi/00_Full_Arrangement.mid');
    await writer.writeChunk(fullMid);
    const fullRes = await writer.endFile();
    files.push({
      path: 'midi/00_Full_Arrangement.mid',
      kind: 'midi',
      bytes: Number(fullRes.size),
      note: 'SMF Type-1 PPQ 960 (Full Arrangement)',
    });

    for (let t = 1; t <= 16; t += 1) {
      checkAborted(opts.signal);
      const tName = TRACK_ASCII_NAMES[t - 1] ?? `Track${t}`;
      const midPath = `midi/tracks/${String(t).padStart(2, '0')}_${tName}.mid`;
      const singleMid = writeSingleTrackMidi(project, t);
      await writer.beginFile(midPath);
      await writer.writeChunk(singleMid);
      const res = await writer.endFile();
      const isEmpty = emptyTracks.some((e) => e.trackIndex === t);
      files.push({
        path: midPath,
        kind: 'midi',
        bytes: Number(res.size),
        note: isEmpty ? 'แทร็กว่าง (Valid SMF)' : `Track ${t}`,
      });
    }
  }

  if (pack !== 'midi_only') {
    const needStems = pack === 'bandlab_vocal_ready' || pack === 'pro_stems' || pack === 'custom';
    const needDry = pack === 'pro_stems';

    opts.onProgress?.({ phase: 'กำลังเรนเดอร์ WASM รอบเดียว (HQ)', percent: 15 });

    // Single-pass HQ WASM render (EXP-02, EXP-04, EXP-05)
    configureWasmForProject(host, project, {
      hq: opts.hq ?? true,
      enableStemTap: needStems,
    });
    const { events, songSamples } = projectNotesToPlanEvents(
      project,
      DSP_DEFAULT_SAMPLE_RATE,
      opts.maxBars,
    );
    const tailSamples = Math.round((opts.tailSeconds ?? 2.5) * DSP_DEFAULT_SAMPLE_RATE);
    const totalSamples = songSamples + tailSamples;

    host.loadPlan(events, 1);
    host.setTransport(true, 0, 0, totalSamples, false);

    const isBandLabGrouped = pack === 'bandlab_vocal_ready';
    const t16Grp = Math.max(0, Math.min(7, opts.track16BandLabGroup ?? 7));
    const trackToGroup = new Int8Array(16).fill(t16Grp);
    if (isBandLabGrouped) {
      for (let g = 0; g < BANDLAB_GROUPS.length; g += 1) {
        const grp = BANDLAB_GROUPS[g];
        if (!grp) continue;
        for (const t1 of grp.tracks) {
          if (t1 >= 1 && t1 <= 16) trackToGroup[t1 - 1] = g;
        }
      }
      trackToGroup[15] = t16Grp;
    }

    const EMPTY_F32 = new Float32Array(0);
    let masterL: Float32Array = new Float32Array(totalSamples);
    let masterR: Float32Array = new Float32Array(totalSamples);
    const groupL = isBandLabGrouped
      ? Array.from({ length: BANDLAB_GROUPS.length }, () => new Float32Array(totalSamples))
      : null;
    const groupR = isBandLabGrouped
      ? Array.from({ length: BANDLAB_GROUPS.length }, () => new Float32Array(totalSamples))
      : null;
    const wetL = needStems && !isBandLabGrouped
      ? Array.from({ length: 16 }, () => new Float32Array(totalSamples))
      : null;
    const wetR = needStems && !isBandLabGrouped
      ? Array.from({ length: 16 }, () => new Float32Array(totalSamples))
      : null;
    const dryL = needDry ? Array.from({ length: 16 }, () => new Float32Array(totalSamples)) : null;
    const dryR = needDry ? Array.from({ length: 16 }, () => new Float32Array(totalSamples)) : null;

    let nullErrSq = 0;
    let offset = 0;
    while (offset < totalSamples) {
      checkAborted(opts.signal);
      const frames = Math.min(DSP_MAX_BLOCK_FRAMES, totalSamples - offset);
      if (needStems) {
        const blk = host.processStemsChunk(frames);
        masterL.set(blk.masterL, offset);
        masterR.set(blk.masterR, offset);

        // EXP-05 Null Test computed on-the-fly (no full-song preL/preR buffers needed!)
        for (let i = 0; i < frames; i += 1) {
          let sumL = 0;
          let sumR = 0;
          for (let t = 0; t < 16; t += 1) {
            sumL += blk.wetL[t]?.[i] ?? 0;
            sumR += blk.wetR[t]?.[i] ?? 0;
          }
          const dL = sumL - (blk.preL[i] ?? 0);
          const dR = sumR - (blk.preR[i] ?? 0);
          nullErrSq += 0.5 * (dL * dL + dR * dR);
        }

        if (isBandLabGrouped && groupL && groupR) {
          for (let t = 0; t < 16; t += 1) {
            const g = trackToGroup[t] ?? 0;
            const gl = groupL[g];
            const gr = groupR[g];
            const bwl = blk.wetL[t];
            const bwr = blk.wetR[t];
            if (gl && gr && bwl && bwr) {
              for (let i = 0; i < frames; i += 1) {
                gl[offset + i] = (gl[offset + i] ?? 0) + (bwl[i] ?? 0);
                gr[offset + i] = (gr[offset + i] ?? 0) + (bwr[i] ?? 0);
              }
            }
          }
        } else if (wetL && wetR) {
          for (let t = 0; t < 16; t += 1) {
            const bwl = blk.wetL[t];
            const bwr = blk.wetR[t];
            if (bwl) wetL[t]?.set(bwl, offset);
            if (bwr) wetR[t]?.set(bwr, offset);
            if (needDry && dryL && dryR) {
              const bdl = blk.dryL[t];
              const bdr = blk.dryR[t];
              if (bdl) dryL[t]?.set(bdl, offset);
              if (bdr) dryR[t]?.set(bdr, offset);
            }
          }
        }
      } else {
        const blk = host.renderAll(frames, frames);
        masterL.set(blk.left, offset);
        masterR.set(blk.right, offset);
      }
      offset += frames;
      if (offset % (DSP_MAX_BLOCK_FRAMES * 32) === 0) {
        const pct = 15 + Math.round((offset / totalSamples) * 45);
        opts.onProgress?.({ phase: 'กำลังเรนเดอร์ WASM รอบเดียว (HQ)', percent: pct });
      }
    }

    // Measure master loudness & peak + EXP-05 null test when stems tapped
    const loud = measureBs1770Stereo(masterL, masterR, DSP_DEFAULT_SAMPLE_RATE);
    integratedLufs = loud.integratedLufs;
    truePeakDbtp = loud.truePeakDbtp;

    if (needStems) {
      const rms = Math.sqrt(nullErrSq / Math.max(1, totalSamples));
      nullTestRmsDbfs = rms > 1e-12 ? 20 * Math.log10(rms) : -140;
    }

    // EXP-06: Scan max peak across exported stems/master; if > -1.0 dBFS, compute ONE uniform trim
    let maxPeak = 0;
    const scanPeak = (a: Float32Array, b: Float32Array) => {
      for (let i = 0; i < a.length; i += 1) {
        const pa = Math.abs(a[i] ?? 0);
        const pb = Math.abs(b[i] ?? 0);
        if (pa > maxPeak) maxPeak = pa;
        if (pb > maxPeak) maxPeak = pb;
      }
    };
    scanPeak(masterL, masterR);
    if (groupL && groupR) {
      for (let g = 0; g < groupL.length; g += 1) {
        const gl = groupL[g];
        const gr = groupR[g];
        if (gl && gr) scanPeak(gl, gr);
      }
    }
    if (wetL && wetR) {
      for (let t = 0; t < 16; t += 1) {
        const wl = wetL[t];
        const wr = wetR[t];
        if (wl && wr) scanPeak(wl, wr);
      }
    }
    const ceilingLin = Math.pow(10, -1.0 / 20); // -1.0 dBFS
    let uniformGain = 1.0;
    if (maxPeak > ceilingLin) {
      uniformGain = ceilingLin / maxPeak;
      uniformTrimDb = 20 * Math.log10(uniformGain);
    }

    opts.onProgress?.({ phase: 'กำลังเขียน WAV และแพ็ก ZIP64', percent: 65 });

    // Write Instrumental / Master WAV(s)
    const masterName = formatStemFilename({
      prefix: '00_Instrumental_Master',
      bpm: project.bpm,
      keyRoot: project.keyRoot,
      scale: project.scale,
      detuneCents: project.detuneCents,
      tag: `${bitDepth}bit_${targetSr === 44100 ? '44k1' : '48k'}`,
    });
    files.push(
      await streamWavToZip(writer, masterName, masterL, masterR, {
        targetSr,
        bitDepth,
        allowMono: false,
        gainLinear: uniformGain,
        note: 'Master Instrumental',
      }),
    );

    // Pro Stems also includes a 16-bit/44.1 kHz distribution master
    if (pack === 'pro_stems') {
      const m16Name = formatStemFilename({
        prefix: '00_Instrumental_Master',
        bpm: project.bpm,
        keyRoot: project.keyRoot,
        scale: project.scale,
        detuneCents: project.detuneCents,
        tag: '16bit_44k1',
      });
      files.push(
        await streamWavToZip(writer, m16Name, masterL, masterR, {
          targetSr: 44100,
          bitDepth: 16,
          allowMono: false,
          gainLinear: uniformGain,
          note: 'Distribution Master (TPDF 16/44.1)',
        }),
      );
    }
    // Release master buffers before resampling stems
    masterL = EMPTY_F32;
    masterR = EMPTY_F32;

    // BandLab Vocal-Ready: 8 grouped Wet stems (leaving 8 vocal tracks on BandLab free 16-track cap)
    if (isBandLabGrouped && groupL && groupR) {
      for (let g = 0; g < BANDLAB_GROUPS.length; g += 1) {
        checkAborted(opts.signal);
        const grp = BANDLAB_GROUPS[g];
        const gl = groupL[g];
        const gr = groupR[g];
        if (!grp || !gl || !gr) continue;
        const memberTracks = g === t16Grp ? [...grp.tracks, 16] : [...grp.tracks];
        const fname = `stems_bandlab/${formatStemFilename({
          prefix: grp.name,
          bpm: project.bpm,
          keyRoot: project.keyRoot,
          scale: project.scale,
          detuneCents: project.detuneCents,
          tag: 'WET',
        })}`;
        files.push(
          await streamWavToZip(writer, fname, gl, gr, {
            targetSr,
            bitDepth,
            allowMono,
            gainLinear: uniformGain,
            note: `BandLab Group (${memberTracks.map((t) => `T${t}`).join('+')})`,
          }),
        );
        // Release group buffer immediately after streaming into ZIP64
        groupL[g] = EMPTY_F32;
        groupR[g] = EMPTY_F32;
      }
    }

    // Pro Stems / Custom: 16 Wet (+ 16 Dry for Pro Stems)
    if ((pack === 'pro_stems' || pack === 'custom') && wetL && wetR) {
      for (let t = 0; t < 16; t += 1) {
        checkAborted(opts.signal);
        const tNum = String(t + 1).padStart(2, '0');
        const tName = TRACK_ASCII_NAMES[t] ?? `Track${t + 1}`;
        const wl = wetL[t];
        const wr = wetR[t];
        if (wl && wr) {
          const wetPath = `stems_wet/${formatStemFilename({
            prefix: `${tNum}_${tName}`,
            bpm: project.bpm,
            keyRoot: project.keyRoot,
            scale: project.scale,
            detuneCents: project.detuneCents,
            tag: 'WET',
          })}`;
          files.push(
            await streamWavToZip(writer, wetPath, wl, wr, {
              targetSr,
              bitDepth,
              allowMono,
              gainLinear: uniformGain,
              note: `Wet Stem T${tNum}`,
            }),
          );
        }
        if (needDry && dryL && dryR) {
          const dl = dryL[t];
          const dr = dryR[t];
          if (dl && dr) {
            const dryPath = `stems_dry/${formatStemFilename({
              prefix: `${tNum}_${tName}`,
              bpm: project.bpm,
              keyRoot: project.keyRoot,
              scale: project.scale,
              detuneCents: project.detuneCents,
              tag: 'DRY',
            })}`;
            files.push(
              await streamWavToZip(writer, dryPath, dl, dr, {
                targetSr,
                bitDepth,
                allowMono,
                gainLinear: uniformGain,
                note: `Dry Stem T${tNum}`,
              }),
            );
          }
        }
      }
    }

    // Section Loops: exact bar-aligned loop cuts (4 or 8 bars per section)
    if (pack === 'section_loops') {
      const samplesPerBar = Math.round(((60 / Math.max(40, project.bpm)) * 4) * DSP_DEFAULT_SAMPLE_RATE);
      for (let idx = 0; idx < project.sections.length; idx += 1) {
        const sec = project.sections[idx];
        if (!sec) continue;
        const startSamp = sec.startBar * samplesPerBar;
        const endSamp = Math.min(totalSamples, (sec.startBar + sec.lengthBars) * samplesPerBar);
        if (endSamp <= startSamp) continue;
        const loopPath = `loops/${formatStemFilename({
          prefix: `${String(idx + 1).padStart(2, '0')}_${sec.name}`,
          bpm: project.bpm,
          keyRoot: project.keyRoot,
          scale: project.scale,
          detuneCents: project.detuneCents,
          tag: `${sec.lengthBars}bars`,
        })}`;
        files.push(
          await streamWavToZip(
            writer,
            loopPath,
            masterL.subarray(startSamp, endSamp),
            masterR.subarray(startSamp, endSamp),
            {
              targetSr,
              bitDepth,
              allowMono: false,
              gainLinear: uniformGain,
              note: `Loop ${sec.name} (${sec.lengthBars} bars)`,
            },
          ),
        );
      }
    }
  }

  // Generate and write single-file offline Production_Sheet.html (SHT-01..03)
  opts.onProgress?.({ phase: 'กำลังสร้าง Production_Sheet.html', percent: 95 });
  const sheetHtml = generateProductionSheetHtml({
    project,
    packName: pack,
    integratedLufs,
    truePeakDbtp,
    uniformTrimDb,
    files,
    emptyTracks,
  });
  const sheetBytes = enc.encode(sheetHtml);
  await writer.beginFile('Production_Sheet.html');
  await writer.writeChunk(sheetBytes);
  const sheetDone = await writer.endFile();
  files.push({
    path: 'Production_Sheet.html',
    kind: 'sheet',
    bytes: Number(sheetDone.size),
    note: 'Offline Production Sheet (Mobile + A4 Print)',
  });

  const totalZipBytes = await writer.finalize();
  opts.onProgress?.({ phase: 'เสร็จสิ้น', percent: 100 });

  return {
    totalZipBytes,
    fileCount: files.length,
    files,
    integratedLufs,
    truePeakDbtp,
    uniformTrimDb,
    nullTestRmsDbfs,
  };
}

export { TICKS_PER_BAR };

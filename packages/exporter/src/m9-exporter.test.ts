import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DspWasmInstance } from '@y2k/audio-engine';
import { generateVerifiedSong } from '@y2k/music-engine';
import {
  buildExportZipStream,
  encodeRpnFineTuningCents,
  estimateExportSizeBytes,
  formatStemFilename,
  isEffectivelyMono,
  parseSmfIndependent,
  resample48To441Stereo,
  writeFullArrangementMidi,
  writeSingleTrackMidi,
} from './index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const wasmBytes = fs.readFileSync(path.join(root, 'packages/audio-engine/wasm/dsp_core.wasm'));

function measureSineAmplitudeDbfs(samples: Float32Array, sr: number, targetHz: number): number {
  // Exact coherent Goertzel/DFT amplitude at targetHz on interior window (skip 1024-sample filter edge)
  const start = 1024;
  const end = samples.length - 1024;
  const n = Math.max(1, end - start);
  let re = 0;
  let im = 0;
  const w = (2 * Math.PI * targetHz) / sr;
  for (let i = start; i < end; i += 1) {
    // Hann window to avoid spectral leakage
    const hw = 0.5 * (1 - Math.cos((2 * Math.PI * (i - start)) / (n - 1)));
    const s = (samples[i] ?? 0) * hw;
    re += s * Math.cos(w * i);
    im -= s * Math.sin(w * i);
  }
  // Hann coherent gain = 0.5 -> amplitude = 4 * mag / n
  const amp = (4 * Math.hypot(re, im)) / n;
  return 20 * Math.log10(Math.max(1e-12, amp));
}

describe('M9 Export Suite: Resampler, SMF MIDI, Production Sheet, ZIP64 & External Tools (EXP-01..08, MID-01..04, SHT-01..03)', () => {
  it('EXP-07 & EXP-08: 147/160 polyphase resampler passband +-0.1 dB to 20 kHz, stopband >= 100 dB, mono detector works', () => {
    const srIn = 48_000;
    const nIn = 16_384;

    const testFreq = (hz: number) => {
      const l = new Float32Array(nIn);
      const r = new Float32Array(nIn);
      const w = (2 * Math.PI * hz) / srIn;
      for (let i = 0; i < nIn; i += 1) {
        const s = Math.sin(w * i);
        l[i] = s;
        r[i] = s;
      }
      const res = resample48To441Stereo(l, r);
      return res;
    };

    // Passband flatness: 1 kHz, 10 kHz, 20 kHz must all be within +-0.1 dB of 0 dBFS!
    for (const f of [1000, 10_000, 20_000]) {
      const out = testFreq(f);
      const db = measureSineAmplitudeDbfs(out.left, out.sampleRate, f);
      expect(Math.abs(db), `Passband at ${f} Hz = ${db.toFixed(3)} dB`).toBeLessThanOrEqual(0.1);
    }

    // Stopband rejection: 23.0 kHz input aliases to 44.1 - 23.0 = 21.1 kHz; must be attenuated >= 100 dB!
    const stopOut = testFreq(23_000);
    const aliasDb = measureSineAmplitudeDbfs(stopOut.left, stopOut.sampleRate, 21_100);
    expect(aliasDb, `Stopband alias at 23 kHz = ${aliasDb.toFixed(1)} dB`).toBeLessThanOrEqual(-100);

    // EXP-08 mono detector
    const monoSig = new Float32Array(4096).fill(0.25);
    const stereoR = new Float32Array(4096).fill(-0.25);
    expect(isEffectivelyMono(monoSig, monoSig)).toBe(true);
    expect(isEffectivelyMono(monoSig, stereoR)).toBe(false);
  });

  it('MID-01..04: SMF Type-1 PPQ 960, -50c RPN 0,1 = CC6 32 / CC38 0, GM Ch 10 drum map, 16 individual tracks + empty track', () => {
    const rpnNeg50 = encodeRpnFineTuningCents(-50);
    expect(rpnNeg50.value14).toBe(4096);
    expect(rpnNeg50.msb).toBe(32);
    expect(rpnNeg50.lsb).toBe(0);

    const { project } = generateVerifiedSong({
      seed: 1101,
      genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
      templateId: 'T01',
      detuneCentsOverride: -50,
    });

    const fullMid = writeFullArrangementMidi(project);
    const parsed = parseSmfIndependent(fullMid);
    expect(parsed.format).toBe(1);
    expect(parsed.ppq).toBe(960);
    expect(parsed.numTracks).toBe(17); // Track 0 conductor + 16 tracks
    expect(parsed.bpm).toBeCloseTo(project.bpm, 0);
    expect(parsed.markers.length).toBe(project.sections.length);
    expect(parsed.noteCount).toBeGreaterThan(200);

    // Verify RPN 0,1 CC6=32, CC38=0 embedded on melodic tracks
    expect(parsed.rpnFineTuning.length).toBeGreaterThanOrEqual(1);
    for (const rpn of parsed.rpnFineTuning) {
      expect(rpn.cc6).toBe(32);
      expect(rpn.cc38).toBe(0);
    }

    // Verify GM Ch 10 drum notes belong to spec set {36,37,38,39,42,46,49,70}
    const allowedDrums = new Set([36, 37, 38, 39, 42, 46, 49, 70]);
    expect(parsed.drumNotes.length).toBeGreaterThanOrEqual(3);
    for (const d of parsed.drumNotes) {
      expect(allowedDrums.has(d)).toBe(true);
    }

    // MID-04: Explicitly empty track 16 produces valid SMF Type-1 with explanatory meta event
    const withEmpty16 = { ...project, notes: project.notes.filter((n) => n.trackIndex !== 16) };
    const emptyMid = writeSingleTrackMidi(withEmpty16, 16);
    const parsedEmpty = parseSmfIndependent(emptyMid);
    expect(parsedEmpty.format).toBe(1);
    expect(parsedEmpty.numTracks).toBe(2);
    expect(parsedEmpty.noteCount).toBe(0);
  });

  it('EXP-01..08 & SHT-01..03: Streaming ZIP64 BandLab + Pro Stems verified by unzip -t, ffprobe, Python zipfile/wave & <= -80 dBFS null test', async () => {
    const { project } = generateVerifiedSong({
      seed: 1202,
      genreWeights: { rnb: 0, swag: 0, gfunk: 0, ballad: 1 },
      templateId: 'T02',
      keyRootOverride: 'F#',
      detuneCentsOverride: -38,
    });

    // EXP-03: ASCII-safe filename check (`F#` -> `Fs`)
    const safeName = formatStemFilename({
      prefix: '01_Kick',
      bpm: 100,
      keyRoot: 'F#',
      scale: 'minor',
      detuneCents: -50,
      tag: 'WET',
    });
    expect(safeName).toBe('01_Kick_100bpm_Fsm_-50c_WET.wav');

    // EXP-01: Size estimator returns positive realistic estimate
    const estBandlab = estimateExportSizeBytes(project, { pack: 'bandlab_vocal_ready', maxBars: 4 });
    expect(estBandlab).toBeGreaterThan(500_000);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'y2k-m9-export-'));
    try {
      // 1) Export BandLab Vocal-Ready pack (8 grouped Wet 16-bit/44.1 kHz + Master + MIDI + Production_Sheet.html)
      const bandlabZipPath = path.join(tmpDir, 'bandlab.zip');
      const bandlabFd = fs.openSync(bandlabZipPath, 'w');
      const host = await DspWasmInstance.fromBytes(wasmBytes, 48_000, project.seed);
      const blSummary = await buildExportZipStream(
        host,
        project,
        {
          write(chunk: Uint8Array) {
            fs.writeSync(bandlabFd, chunk);
          },
        },
        {
          pack: 'bandlab_vocal_ready',
          sampleRate: 44100,
          bitDepth: 16,
          monoEligibleStems: true,
          maxBars: 4,
          tailSeconds: 1.0,
          hq: true,
        },
      );
      fs.closeSync(bandlabFd);

      // EXP-05 Null Test must be <= -80 dBFS RMS!
      expect(blSummary.nullTestRmsDbfs).not.toBeNull();
      expect(blSummary.nullTestRmsDbfs ?? 0).toBeLessThanOrEqual(-80);
      expect(blSummary.fileCount).toBe(1 + 16 + 1 + 8 + 1); // full mid + 16 mids + master + 8 grouped stems + Production_Sheet.html

      // External verification #1: `unzip -t`
      const unzipOut = execFileSync('unzip', ['-t', bandlabZipPath], { encoding: 'utf8' });
      expect(unzipOut).toContain('No errors detected');

      // External verification #2: Python `zipfile` + `wave` verifies every WAV header, identical frame count, ASCII names & Production_Sheet.html
      const pyCheck = execFileSync(
        'python3',
        [
          '-c',
          `
import io, json, wave, zipfile
z = zipfile.ZipFile(${JSON.stringify(bandlabZipPath)}, 'r')
names = z.namelist()
wavs = [n for n in names if n.endswith('.wav')]
frame_counts = set()
sr_set = set()
widths = set()
for w in wavs:
    assert w.isascii(), f'Non-ASCII filename: {w}'
    with wave.open(io.BytesIO(z.read(w)), 'rb') as wf:
        frame_counts.add(wf.getnframes())
        sr_set.add(wf.getframerate())
        widths.add(wf.getsampwidth())
sheet = z.read('Production_Sheet.html').decode('utf-8')
assert 'BandLab' in sheet and 'A440' in sheet and '0 cents' in sheet and '@media print' in sheet
print(json.dumps({
    'total_files': len(names),
    'wav_count': len(wavs),
    'unique_frame_counts': list(frame_counts),
    'sample_rates': list(sr_set),
    'sample_widths': list(widths),
    'has_sheet': 'Production_Sheet.html' in names,
}))
`,
        ],
        { encoding: 'utf8' },
      );
      const parsedPy = JSON.parse(pyCheck.trim()) as {
        total_files: number;
        wav_count: number;
        unique_frame_counts: number[];
        sample_rates: number[];
        sample_widths: number[];
        has_sheet: boolean;
      };
      expect(parsedPy.wav_count).toBe(9); // 1 master + 8 grouped BandLab stems
      expect(parsedPy.unique_frame_counts.length).toBe(1); // EXP-03: ALL stems exact same sample length!
      expect(parsedPy.sample_rates).toEqual([44100]);
      expect(parsedPy.sample_widths).toEqual([2]); // 16-bit
      expect(parsedPy.has_sheet).toBe(true);

      // External verification #3: extract Master WAV and inspect with `ffprobe`
      execFileSync('unzip', ['-o', '-q', bandlabZipPath, '-d', path.join(tmpDir, 'out')]);
      const masterWav = blSummary.files.find((f) => f.path.startsWith('00_Instrumental_Master'));
      expect(masterWav).toBeDefined();
      const ffprobeOut = execFileSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-show_entries',
          'stream=codec_name,sample_rate,channels,bits_per_sample',
          '-of',
          'json',
          path.join(tmpDir, 'out', masterWav?.path ?? ''),
        ],
        { encoding: 'utf8' },
      );
      const probe = JSON.parse(ffprobeOut) as {
        streams: Array<{ codec_name: string; sample_rate: string; channels: number; bits_per_sample: number }>;
      };
      expect(probe.streams[0]?.codec_name).toBe('pcm_s16le');
      expect(probe.streams[0]?.sample_rate).toBe('44100');
      expect(probe.streams[0]?.channels).toBe(2);

      // 2) Export Pro Stems (24-bit/48 kHz: 16 Wet + 16 Dry + Master 24 + Master 16 + MIDI + Sheet)
      const proZipPath = path.join(tmpDir, 'pro_stems.zip');
      const proFd = fs.openSync(proZipPath, 'w');
      const proSummary = await buildExportZipStream(
        host,
        project,
        {
          write(chunk: Uint8Array) {
            fs.writeSync(proFd, chunk);
          },
        },
        {
          pack: 'pro_stems',
          sampleRate: 48000,
          bitDepth: 24,
          maxBars: 2,
          tailSeconds: 0.5,
          hq: false,
        },
      );
      fs.closeSync(proFd);
      host.dispose();

      expect(proSummary.nullTestRmsDbfs ?? 0).toBeLessThanOrEqual(-80);
      expect(proSummary.fileCount).toBe(1 + 16 + 2 + 16 + 16 + 1); // 52 files total
      const proUnzip = execFileSync('unzip', ['-t', proZipPath], { encoding: 'utf8' });
      expect(proUnzip).toContain('No errors detected');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 60_000);
});

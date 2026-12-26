import {
  DSP_DEFAULT_SAMPLE_RATE,
  DSP_MAX_BLOCK_FRAMES,
  type BinaryPlanEvent,
  type ProjectV1,
} from '@y2k/contracts';
import type { DspWasmInstance } from '@y2k/audio-engine';
import { dominantGenre, TICKS_PER_BAR } from '@y2k/music-engine';
import { applyDrumKitPresetToWasm, getDrumKitPreset } from './drum-kits.js';
import { getMasterPresetForGenre } from './fx-presets.js';
import { applyInstrumentPresetToWasm, getInstrumentPreset } from './instruments.js';

export interface RenderProjectOptions {
  readonly sampleRate?: number;
  readonly hq?: boolean;
  readonly maxBars?: number;
  readonly tailSeconds?: number;
  readonly masterMakeupOverrideDb?: number;
  readonly captureStems?: boolean;
}

export interface RenderedSongAudio {
  readonly sampleRate: number;
  readonly totalSamples: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly preLeft?: Float32Array;
  readonly preRight?: Float32Array;
  readonly wetLeft?: Float32Array[];
  readonly wetRight?: Float32Array[];
  readonly dryLeft?: Float32Array[];
  readonly dryRight?: Float32Array[];
}

/**
 * Configures all 16 WASM tracks, mixer strips, sends, sidechain, tuning, and master from a ProjectV1.
 */
export function configureWasmForProject(
  host: DspWasmInstance,
  project: ProjectV1,
  opts?: { hq?: boolean; masterMakeupOverrideDb?: number; enableStemTap?: boolean },
): void {
  const hq = opts?.hq ?? true;
  host.setQuality(hq);
  host.setSongTuning(project.detuneCents, false);
  host.enableStemTap(Boolean(opts?.enableStemTap));

  const genre = dominantGenre(project.genreWeights);
  const masterPreset = getMasterPresetForGenre(genre);
  host.setSends(
    masterPreset.reverbDecayS,
    masterPreset.reverbDamp,
    project.bpm,
    masterPreset.delayBeats,
    masterPreset.delayFeedback,
  );
  const loudDemo = project.masterMode === 'loud_demo' ? true : masterPreset.loudDemo;
  const makeup = opts?.masterMakeupOverrideDb ?? masterPreset.makeupDb;
  host.setMasterMode(loudDemo, false);
  host.setMasterMakeup(makeup, masterPreset.ceilingDbtp);

  for (const track of project.tracks) {
    const tIdx = track.trackIndex - 1;
    if (tIdx < 0 || tIdx > 15) continue;
    const isDrum = track.trackIndex <= 8;
    const seed = (project.seed + track.trackIndex * 131) >>> 0;

    if (isDrum) {
      const kit = getDrumKitPreset(track.presetId);
      const pieceGain =
        track.trackIndex === 1 ? -1.5 :
        track.trackIndex === 2 ? -2.0 :
        track.trackIndex === 3 ? -3.5 :
        track.trackIndex === 4 ? -4.5 :
        track.trackIndex === 5 ? -7.5 :
        track.trackIndex === 6 ? -7.5 :
        track.trackIndex === 7 ? -8.0 :
        -6.5;
      applyDrumKitPresetToWasm(host, tIdx, kit, seed, pieceGain + track.volumeDb, track.pan);
      host.setStripMix(
        tIdx,
        kit.outputTrimDb + pieceGain + track.volumeDb,
        track.pan,
        track.sendA,
        track.sendB,
        kit.width,
        track.mute,
        track.solo,
      );
    } else {
      const preset = getInstrumentPreset(track.presetId);
      const roleGain =
        track.trackIndex === 9 ? -2.2 :
        track.trackIndex === 10 ? -6.5 :
        track.trackIndex === 11 ? -7.8 :
        track.trackIndex === 12 ? -7.0 :
        track.trackIndex === 13 ? -9.0 :
        track.trackIndex === 14 ? -9.5 :
        track.trackIndex === 15 ? -10.5 :
        -9.5;
      applyInstrumentPresetToWasm(host, tIdx, preset, seed, roleGain + track.volumeDb, track.pan);
      host.setStripMix(
        tIdx,
        preset.outputTrimDb + roleGain + track.volumeDb,
        track.pan,
        track.sendA,
        track.sendB,
        preset.width,
        track.mute,
        track.solo,
      );

      // MIX-03: Real Kick (track 0) -> Bass (track 8) sidechain compression
      if (track.trackIndex === 9) {
        host.setStripComp(tIdx, true, -18.0, 3.8, 8.0, 115.0, 0);
      } else if (track.trackIndex === 10 || track.trackIndex === 13) {
        host.setStripComp(tIdx, true, -16.0, 2.2, 20.0, 140.0, -1);
      }
    }
  }
}

/**
 * Converts ProjectV1 NoteEvent[] into sample-accurate BinaryPlanEvent[] sorted by sampleOffset.
 */
export function projectNotesToPlanEvents(
  project: ProjectV1,
  sampleRate: number = DSP_DEFAULT_SAMPLE_RATE,
  maxBars?: number,
): { events: BinaryPlanEvent[]; songSamples: number } {
  const totalBars = maxBars
    ? Math.min(maxBars, project.sections.reduce((m, s) => Math.max(m, s.startBar + s.lengthBars), 0))
    : project.sections.reduce((m, s) => Math.max(m, s.startBar + s.lengthBars), 0);
  const maxTick = totalBars * TICKS_PER_BAR;
  const ticksPerSecond = (project.bpm / 60) * 960;
  const samplesPerTick = sampleRate / ticksPerSecond;
  const events: BinaryPlanEvent[] = [];

  for (const n of project.notes) {
    if (n.tick >= maxTick) continue;
    const tIdx = n.trackIndex - 1;
    if (tIdx < 0 || tIdx > 15) continue;
    const microSamples = Math.round((n.microTimingMs / 1000) * sampleRate);
    const startSample = Math.max(0, Math.round(n.tick * samplesPerTick) + microSamples);
    const durSamples = Math.max(64, Math.round(n.durationTicks * samplesPerTick));
    const endSample = Math.min(Math.round(maxTick * samplesPerTick) + sampleRate, startSample + durSamples);

    events.push({
      sampleOffset: startSample,
      trackIdx: tIdx,
      kind: 1,
      data1: n.pitch,
      data2: n.velocity,
      val1: n.fineTuneCents,
      val2: n.pan,
    });
    if (n.trackIndex >= 9) {
      events.push({
        sampleOffset: endSample,
        trackIdx: tIdx,
        kind: 0,
        data1: n.pitch,
        data2: 0,
        val1: 0,
        val2: 0,
      });
    }
  }

  events.sort((a, b) => a.sampleOffset - b.sampleOffset || a.kind - b.kind);
  const songSamples = Math.round(maxTick * samplesPerTick);
  return { events, songSamples };
}

/**
 * Renders a full ProjectV1 (or first N bars) through Rust WASM DSP in a single pass.
 */
export function renderProjectStereo(
  host: DspWasmInstance,
  project: ProjectV1,
  opts?: RenderProjectOptions,
): RenderedSongAudio {
  const sampleRate = opts?.sampleRate ?? DSP_DEFAULT_SAMPLE_RATE;
  const captureStems = Boolean(opts?.captureStems);
  const tailSeconds = opts?.tailSeconds ?? 2.0;

  configureWasmForProject(host, project, {
    hq: opts?.hq ?? true,
    ...(opts?.masterMakeupOverrideDb !== undefined
      ? { masterMakeupOverrideDb: opts.masterMakeupOverrideDb }
      : {}),
    enableStemTap: captureStems,
  });

  const { events, songSamples } = projectNotesToPlanEvents(project, sampleRate, opts?.maxBars);
  const totalSamples = songSamples + Math.round(tailSeconds * sampleRate);
  host.loadPlan(events, 1);
  host.setTransport(true, 0, 0, totalSamples, false);

  if (!captureStems) {
    const out = host.renderAll(totalSamples, DSP_MAX_BLOCK_FRAMES);
    return { sampleRate, totalSamples, left: out.left, right: out.right };
  }

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);
  const preLeft = new Float32Array(totalSamples);
  const preRight = new Float32Array(totalSamples);
  const wetLeft = Array.from({ length: 16 }, () => new Float32Array(totalSamples));
  const wetRight = Array.from({ length: 16 }, () => new Float32Array(totalSamples));
  const dryLeft = Array.from({ length: 16 }, () => new Float32Array(totalSamples));
  const dryRight = Array.from({ length: 16 }, () => new Float32Array(totalSamples));

  let offset = 0;
  while (offset < totalSamples) {
    const frames = Math.min(DSP_MAX_BLOCK_FRAMES, totalSamples - offset);
    const blk = host.processStemsChunk(frames);
    left.set(blk.masterL, offset);
    right.set(blk.masterR, offset);
    preLeft.set(blk.preL, offset);
    preRight.set(blk.preR, offset);
    for (let t = 0; t < 16; t += 1) {
      const wl = wetLeft[t];
      const wr = wetRight[t];
      const dl = dryLeft[t];
      const dr = dryRight[t];
      const bwl = blk.wetL[t];
      const bwr = blk.wetR[t];
      const bdl = blk.dryL[t];
      const bdr = blk.dryR[t];
      if (wl && bwl) wl.set(bwl, offset);
      if (wr && bwr) wr.set(bwr, offset);
      if (dl && bdl) dl.set(bdl, offset);
      if (dr && bdr) dr.set(bdr, offset);
    }
    offset += frames;
  }

  return {
    sampleRate,
    totalSamples,
    left,
    right,
    preLeft,
    preRight,
    wetLeft,
    wetRight,
    dryLeft,
    dryRight,
  };
}

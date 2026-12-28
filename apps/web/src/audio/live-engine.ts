import {
  DSP_DEFAULT_SAMPLE_RATE,
  packBinaryRenderPlan,
  type ProjectV1,
} from '@y2k/contracts';
import { dominantGenre } from '@y2k/music-engine';
import {
  getDrumKitPreset,
  getInstrumentPreset,
  getMasterPresetForGenre,
  projectNotesToPlanEvents,
} from '@y2k/presets';

export interface LiveMeterSnapshot {
  readonly peak: number;
  readonly rms: number;
  readonly playheadSample: number;
  readonly lufsIntegrated: number;
  readonly lufsShortTerm: number;
  readonly truePeakDbtp: number;
  readonly scope: readonly number[];
}

export interface LiveEngineState {
  readonly ready: boolean;
  readonly playing: boolean;
  readonly audioState: AudioContextState | 'uninitialized';
  readonly recoveredCount: number;
  readonly wakeLockActive: boolean;
  readonly liveQualityMode: 'standard' | 'eco';
  readonly suggestFreeze: boolean;
  readonly error: string | null;
}

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: { type: string };
  deviceMemory?: number;
}

interface WorkletTrackConfig {
  readonly trackIdx: number;
  readonly engineKind: number;
  readonly seed: number;
  readonly macros: readonly number[];
  readonly eq: ReadonlyArray<{ readonly freq: number; readonly gainDb: number; readonly q: number }>;
  readonly colorSlots: ReadonlyArray<{
    readonly slotIdx: number;
    readonly moduleId: number;
    readonly amount: number;
  }>;
  readonly comp?: {
    readonly enabled: boolean;
    readonly thresholdDb: number;
    readonly ratio: number;
    readonly attackMs: number;
    readonly releaseMs: number;
    readonly scSrc: number;
  };
  readonly faderDb: number;
  readonly pan: number;
  readonly sendA: number;
  readonly sendB: number;
  readonly width: number;
  readonly mute: boolean;
  readonly solo: boolean;
}

interface WorkletProjectConfig {
  readonly detuneCents: number;
  readonly tuneDrums: boolean;
  readonly sends: {
    readonly reverbDecayS: number;
    readonly reverbDamp: number;
    readonly delayBpm: number;
    readonly delayBeats: number;
    readonly delayFeedback: number;
  };
  readonly master: {
    readonly loudDemo: boolean;
    readonly bypassed: boolean;
    readonly makeupDb: number;
    readonly ceilingDbtp: number;
  };
  readonly tracks: readonly WorkletTrackConfig[];
}

export function buildWorkletConfig(project: ProjectV1): WorkletProjectConfig {
  const genre = dominantGenre(project.genreWeights);
  const masterPreset = getMasterPresetForGenre(genre);
  const loudDemo = project.masterMode === 'loud_demo' ? true : masterPreset.loudDemo;

  const tracks: WorkletTrackConfig[] = [];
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
      tracks.push({
        trackIdx: tIdx,
        engineKind: 5, // ProDrums
        seed,
        macros: kit.macros,
        eq: kit.eq,
        colorSlots: kit.colorSlots,
        faderDb: kit.outputTrimDb + pieceGain + track.volumeDb,
        pan: track.pan,
        sendA: track.sendA,
        sendB: track.sendB,
        width: kit.width,
        mute: track.mute,
        solo: track.solo,
      });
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
      const comp =
        track.trackIndex === 9
          ? { enabled: true, thresholdDb: -18, ratio: 3.8, attackMs: 8, releaseMs: 115, scSrc: 0 }
          : track.trackIndex === 10 || track.trackIndex === 13
            ? { enabled: true, thresholdDb: -16, ratio: 2.2, attackMs: 20, releaseMs: 140, scSrc: -1 }
            : undefined;
      tracks.push({
        trackIdx: tIdx,
        engineKind: preset.engineKind,
        seed,
        macros: preset.macros,
        eq: preset.eq,
        colorSlots: preset.colorSlots,
        ...(comp ? { comp } : {}),
        faderDb: preset.outputTrimDb + roleGain + track.volumeDb,
        pan: track.pan,
        sendA: track.sendA,
        sendB: track.sendB,
        width: preset.width,
        mute: track.mute,
        solo: track.solo,
      });
    }
  }

  return {
    detuneCents: project.detuneCents,
    tuneDrums: false,
    sends: {
      reverbDecayS: masterPreset.reverbDecayS,
      reverbDamp: masterPreset.reverbDamp,
      delayBpm: project.bpm,
      delayBeats: masterPreset.delayBeats,
      delayFeedback: masterPreset.delayFeedback,
    },
    master: {
      loudDemo,
      bypassed: false,
      makeupDb: masterPreset.makeupDb,
      ceilingDbtp: masterPreset.ceilingDbtp,
    },
    tracks,
  };
}

/**
 * Live Web Audio + AudioWorklet engine for Y2K BeatStation (ARC-01, MOB-07, MOB-08).
 * Handles iOS audioSession playback mode, interrupted/suspended recovery with full
 * AudioContext recreation + playhead restoration, and Wake Lock management.
 */
export class LiveAudioEngine {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private wasmBytes: ArrayBuffer | null = null;
  private currentProject: ProjectV1 | null = null;
  private songSamples = DSP_DEFAULT_SAMPLE_RATE * 16;
  private loopStart = 0;
  private loopEnd = DSP_DEFAULT_SAMPLE_RATE * 16;
  private looping = true;
  private lastPlayheadSample = 0;
  private lastAudioTime = 0;
  private isPlaying = false;
  private recoveredCount = 0;
  private wakeLockSentinel: { release: () => Promise<void> } | null = null;
  private meterListeners = new Set<(m: LiveMeterSnapshot) => void>();
  private stateListeners = new Set<(s: LiveEngineState) => void>();
  private lastError: string | null = null;
  private visibilityBound = false;
  private initPromise: Promise<void> | null = null;
  private liveQualityMode: 'standard' | 'eco' = 'standard';
  private suggestFreeze = false;
  private lastMeterWallMs = 0;
  private slowMeterStreak = 0;

  constructor() {
    if (typeof navigator !== 'undefined') {
      const nav = navigator as NavigatorWithAudioSession;
      const mem = nav.deviceMemory ?? 4;
      const cores = nav.hardwareConcurrency ?? 4;
      if (mem <= 2 || cores <= 2) {
        this.liveQualityMode = 'eco';
        this.suggestFreeze = true;
      }
    }
  }

  onMeter(fn: (m: LiveMeterSnapshot) => void): () => void {
    this.meterListeners.add(fn);
    return () => this.meterListeners.delete(fn);
  }

  onState(fn: (s: LiveEngineState) => void): () => void {
    this.stateListeners.add(fn);
    fn(this.getState());
    return () => this.stateListeners.delete(fn);
  }

  getState(): LiveEngineState {
    return {
      ready: this.node !== null,
      playing: this.isPlaying,
      audioState: this.ctx ? this.ctx.state : 'uninitialized',
      recoveredCount: this.recoveredCount,
      wakeLockActive: this.wakeLockSentinel !== null,
      liveQualityMode: this.liveQualityMode,
      suggestFreeze: this.suggestFreeze,
      error: this.lastError,
    };
  }

  private emitState(): void {
    const snap = this.getState();
    for (const fn of this.stateListeners) fn(snap);
  }

  async loadWasmBytes(): Promise<ArrayBuffer> {
    if (this.wasmBytes) return this.wasmBytes.slice(0);
    const resp = await fetch(`${import.meta.env.BASE_URL}wasm/dsp_core.wasm`);
    if (!resp.ok) {
      throw new Error(`Failed to fetch dsp_core.wasm: HTTP ${resp.status}`);
    }
    const buf = await resp.arrayBuffer();
    this.wasmBytes = buf;
    return buf.slice(0);
  }

  /**
   * Unlocks audio inside a user gesture and sets iOS audioSession to playback (MOB-08).
   */
  async ensureReady(): Promise<void> {
    const nav = navigator as NavigatorWithAudioSession;
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback';
      } catch {
        // Ignore on browsers that restrict setting audioSession
      }
    }

    if (!this.visibilityBound && typeof document !== 'undefined') {
      this.visibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.isPlaying) {
          void this.checkAndRecoverAfterForeground();
        }
      });
    }

    if (this.initPromise) {
      await this.initPromise;
    }

    if (this.ctx && this.node) {
      const stateStr = this.ctx.state as string;
      if (stateStr === 'suspended' || stateStr === 'interrupted') {
        try {
          await this.ctx.resume();
        } catch {
          await this.recreateContextAndRestore();
        }
      }
      this.emitState();
      return;
    }

    this.initPromise = this.createContextAndWorklet().finally(() => {
      this.initPromise = null;
    });
    await this.initPromise;
  }

  private async createContextAndWorklet(): Promise<void> {
    const ctx = new AudioContext({ sampleRate: DSP_DEFAULT_SAMPLE_RATE });
    await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}worklet/dsp-processor.js`);
    const node = new AudioWorkletNode(ctx, 'dsp-core-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    node.connect(ctx.destination);

    const wasmBytes = await this.loadWasmBytes();
    await new Promise<void>((resolve, reject) => {
      const onMsg = (ev: MessageEvent) => {
        const data = ev.data as { type?: string; message?: string };
        if (data.type === 'ready') {
          node.port.removeEventListener('message', onMsg);
          resolve();
        } else if (data.type === 'error') {
          node.port.removeEventListener('message', onMsg);
          reject(new Error(data.message ?? 'AudioWorklet init failed'));
        }
      };
      node.port.addEventListener('message', onMsg);
      node.port.start();
      node.port.postMessage(
        { type: 'init', wasmBytes, sampleRate: ctx.sampleRate, seed: 42 },
        [wasmBytes],
      );
    });

    node.port.addEventListener('message', (ev: MessageEvent) => {
      const data = ev.data as {
        type?: string;
        peak?: number;
        rms?: number;
        playheadSample?: number;
        lufsIntegrated?: number;
        lufsShortTerm?: number;
        truePeakDbtp?: number;
        scope?: number[];
      };
      if (data.type === 'meter') {
        if (this.isPlaying && typeof performance !== 'undefined') {
          const nowMs = performance.now();
          if (this.lastMeterWallMs > 0) {
            const dt = nowMs - this.lastMeterWallMs;
            if (dt > 140) {
              this.slowMeterStreak += 1;
              if (this.slowMeterStreak >= 6 && this.liveQualityMode !== 'eco') {
                this.liveQualityMode = 'eco';
                this.suggestFreeze = true;
                this.emitState();
              }
            } else {
              this.slowMeterStreak = 0;
            }
          }
          this.lastMeterWallMs = nowMs;
        }
        if (typeof data.playheadSample === 'number') {
          this.lastPlayheadSample = data.playheadSample;
        }
        const snap: LiveMeterSnapshot = {
          peak: data.peak ?? 0,
          rms: data.rms ?? 0,
          playheadSample: data.playheadSample ?? this.lastPlayheadSample,
          lufsIntegrated: data.lufsIntegrated ?? -70,
          lufsShortTerm: data.lufsShortTerm ?? -70,
          truePeakDbtp: data.truePeakDbtp ?? -70,
          scope: data.scope ?? [],
        };
        for (const fn of this.meterListeners) fn(snap);
      }
    });

    ctx.onstatechange = () => {
      const st = ctx.state as string;
      if ((st === 'interrupted' || st === 'suspended') && this.isPlaying) {
        void ctx.resume().catch(() => {
          void this.recreateContextAndRestore();
        });
      }
      this.emitState();
    };

    this.ctx = ctx;
    this.node = node;
    this.lastAudioTime = ctx.currentTime;
    this.lastError = null;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    this.emitState();
  }

  /**
   * MOB-08: Detects iOS silent-after-background AudioContext wedge and recreates it with saved playhead.
   */
  private async checkAndRecoverAfterForeground(): Promise<void> {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    await new Promise((r) => setTimeout(r, 120));
    const st = this.ctx.state as string;
    const stalled = Math.abs(this.ctx.currentTime - t0) < 0.005 || st === 'interrupted' || st === 'closed';
    if (stalled) {
      await this.recreateContextAndRestore();
    } else if (st === 'suspended') {
      await this.ctx.resume().catch(() => this.recreateContextAndRestore());
    }
  }

  async recreateContextAndRestore(): Promise<void> {
    const savedPlayhead = this.lastPlayheadSample;
    const wasPlaying = this.isPlaying;
    if (this.node) {
      try {
        this.node.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      try {
        await this.ctx.close();
      } catch {
        // ignore
      }
    }
    this.ctx = null;
    this.node = null;
    this.recoveredCount += 1;

    await this.createContextAndWorklet();
    if (this.currentProject) {
      await this.loadProject(this.currentProject);
    }
    if (wasPlaying) {
      await this.play(savedPlayhead);
    }
    this.emitState();
  }

  async loadProject(project: ProjectV1): Promise<void> {
    this.currentProject = project;
    const sr = this.ctx?.sampleRate ?? DSP_DEFAULT_SAMPLE_RATE;
    const { events, songSamples } = projectNotesToPlanEvents(project, sr);
    this.songSamples = Math.max(sr * 2, songSamples);
    this.loopStart = 0;
    this.loopEnd = this.songSamples;

    if (!this.node) return;
    const cfg = buildWorkletConfig(project);
    this.node.port.postMessage({ type: 'loadConfig', config: cfg });
    const packed = packBinaryRenderPlan(events);
    const copy = packed.slice().buffer;
    this.node.port.postMessage({ type: 'loadPlan', planBytes: copy }, [copy]);
  }

  async play(seekSample?: number): Promise<void> {
    try {
      await this.ensureReady();
      if (this.currentProject && this.node) {
        await this.loadProject(this.currentProject);
      }
      if (!this.node) return;
      const startSample = typeof seekSample === 'number' ? seekSample : this.lastPlayheadSample;
      this.isPlaying = true;
      this.node.port.postMessage({
        type: 'transport',
        playing: true,
        seekSample: startSample,
        loopStart: this.loopStart,
        loopEnd: this.loopEnd,
        looping: this.looping,
      });
      await this.acquireWakeLock();
      this.emitState();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.isPlaying = false;
      this.emitState();
    }
  }

  stop(): void {
    this.isPlaying = false;
    if (this.node) {
      this.node.port.postMessage({
        type: 'transport',
        playing: false,
        seekSample: this.lastPlayheadSample,
        loopStart: this.loopStart,
        loopEnd: this.loopEnd,
        looping: this.looping,
      });
    }
    void this.releaseWakeLock();
    this.emitState();
  }

  seek(sample: number): void {
    this.lastPlayheadSample = Math.max(0, Math.min(this.songSamples, Math.round(sample)));
    if (this.node) {
      this.node.port.postMessage({
        type: 'transport',
        playing: this.isPlaying,
        seekSample: this.lastPlayheadSample,
        loopStart: this.loopStart,
        loopEnd: this.loopEnd,
        looping: this.looping,
      });
    }
  }

  setLoopRange(startSample: number, endSample: number, looping: boolean): void {
    this.loopStart = Math.max(0, Math.round(startSample));
    this.loopEnd = Math.max(this.loopStart + 4096, Math.round(endSample));
    this.looping = looping;
    if (this.node) {
      this.node.port.postMessage({
        type: 'transport',
        playing: this.isPlaying,
        seekSample: -1,
        loopStart: this.loopStart,
        loopEnd: this.loopEnd,
        looping: this.looping,
      });
    }
  }

  setLooping(looping: boolean): void {
    this.looping = looping;
    if (this.node) {
      this.node.port.postMessage({
        type: 'transport',
        playing: this.isPlaying,
        seekSample: -1,
        loopStart: this.loopStart,
        loopEnd: this.loopEnd,
        looping: this.looping,
      });
    }
  }

  async noteOn(trackIndex1Based: number, midiNote: number, velocity: number, fineTuneCents = 0, pan = 0): Promise<void> {
    await this.ensureReady();
    if (!this.node) return;
    this.node.port.postMessage({
      type: 'noteOn',
      trackIdx: Math.max(0, Math.min(15, trackIndex1Based - 1)),
      midiNote,
      velocity,
      fineTuneCents,
      pan,
    });
  }

  noteOff(trackIndex1Based: number, midiNote: number): void {
    if (!this.node) return;
    this.node.port.postMessage({
      type: 'noteOff',
      trackIdx: Math.max(0, Math.min(15, trackIndex1Based - 1)),
      midiNote,
    });
  }

  updateStripMix(
    trackIndex1Based: number,
    faderDb: number,
    pan: number,
    sendA: number,
    sendB: number,
    width: number,
    mute: boolean,
    solo: boolean,
  ): void {
    if (!this.node) return;
    this.node.port.postMessage({
      type: 'setStripMix',
      trackIdx: trackIndex1Based - 1,
      faderDb,
      pan,
      sendA,
      sendB,
      width,
      mute,
      solo,
    });
  }

  updateTrackMacro(trackIndex1Based: number, macroIdx: number, value: number): void {
    if (!this.node) return;
    this.node.port.postMessage({
      type: 'setMacro',
      trackIdx: trackIndex1Based - 1,
      macroIdx,
      value,
    });
  }

  updateSongTuning(detuneCents: number, tuneDrums = false): void {
    if (!this.node) return;
    this.node.port.postMessage({ type: 'setSongTuning', detuneCents, tuneDrums });
  }

  updateMasterMode(loudDemo: boolean, bypassed = false, makeupDb?: number): void {
    if (!this.node) return;
    this.node.port.postMessage({ type: 'setMasterMode', loudDemo, bypassed, makeupDb });
  }

  async captureSpikeASine(frames: number): Promise<{ left: Float32Array; right: Float32Array }> {
    await this.ensureReady();
    if (!this.node) throw new Error('Worklet not ready');
    const node = this.node;
    return new Promise((resolve) => {
      const onMsg = (ev: MessageEvent) => {
        const data = ev.data as { type?: string; left?: ArrayBuffer; right?: ArrayBuffer };
        if (data.type === 'captured' && data.left && data.right) {
          node.port.removeEventListener('message', onMsg);
          resolve({
            left: new Float32Array(data.left),
            right: new Float32Array(data.right),
          });
        }
      };
      node.port.addEventListener('message', onMsg);
      node.port.postMessage({
        type: 'capture',
        frames,
        sampleRate: DSP_DEFAULT_SAMPLE_RATE,
        seed: 42,
        freqHz: 440,
        gain: 0.25,
      });
    });
  }

  private async acquireWakeLock(): Promise<void> {
    const nav = navigator as NavigatorWithAudioSession;
    if (!nav.wakeLock || this.wakeLockSentinel) return;
    try {
      this.wakeLockSentinel = await nav.wakeLock.request('screen');
    } catch {
      this.wakeLockSentinel = null;
    }
  }

  private async releaseWakeLock(): Promise<void> {
    if (!this.wakeLockSentinel) return;
    try {
      await this.wakeLockSentinel.release();
    } catch {
      // ignore
    }
    this.wakeLockSentinel = null;
  }

  getSampleRate(): number {
    return this.ctx?.sampleRate ?? DSP_DEFAULT_SAMPLE_RATE;
  }

  getSongSamples(): number {
    return this.songSamples;
  }

  async ensureWorkletHandle(): Promise<{ ctx: AudioContext; node: AudioWorkletNode }> {
    await this.ensureReady();
    if (!this.ctx || !this.node) {
      throw new Error('AudioWorklet not initialized');
    }
    return { ctx: this.ctx, node: this.node };
  }

  getLastAudioTime(): number {
    return this.lastAudioTime;
  }
}

export const liveAudioEngine = new LiveAudioEngine();

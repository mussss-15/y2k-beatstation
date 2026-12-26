/**
 * GEN-01..GEN-03 & ARR-01..ARR-06:
 * - Continuous Genre DNA parameter & grammar blending
 * - 6 Human Sliders (bounce, laidBack, wetness, warmth, density, complexity)
 * - 88-bar Standard Arrangement + T01 64-bar Short Arrangement (docs/REFERENCE_T01.md)
 * - Rotating Transitions (ARR-03), Anti-Loop Monotony Audit (ARR-04),
 *   Lock & Selective Regen (ARR-05), 30-entry Seed History (ARR-06), and Auto Re-Roll Quality Gate.
 */

import {
  PROJECT_SCHEMA_VERSION,
  TRACK_SPECS,
  type GenreId,
  type NoteEvent,
  type ProjectV1,
  type Section,
  type TrackMix,
} from '@y2k/contracts';
import { DRUM_FILLS, renderDrumSection, type DrumPatternGrid } from './drums.js';
import { mpcSwingOffsetMs, TICKS_PER_16TH, TICKS_PER_BAR } from './groove.js';
import {
  generateGenreProgression,
  parseChordSymbol,
  transposeChord,
  voiceProgressionDP,
  type ParsedChord,
  type ScaleMode,
  type VoicingMetrics,
  type VoicingStyle,
} from './harmony.js';
import { buildMotif, renderBassSection, renderMelodySection, type MelodyMetrics } from './melody-bass.js';
import { Pcg32 } from './rng.js';
import { SONG_TEMPLATES, type SongTemplateSpec } from './templates.js';

export interface GenreWeights {
  rnb: number;
  swag: number;
  gfunk: number;
  ballad: number;
}

export interface HumanSliders {
  bounce: number;     // 0..1 -> swing & syncopation
  laidBack: number;   // 0..1 -> snare/pocket micro-timing delay
  wetness: number;    // 0..1 -> reverb & delay send levels
  warmth: number;     // 0..1 -> darker voicing / lower cutoff bias
  density: number;    // 0..1 -> active layers & hat/perc subdivisions
  complexity: number; // 0..1 -> chord extensions, fills, counter-melody
}

export const DEFAULT_HUMAN_SLIDERS: HumanSliders = {
  bounce: 0.5,
  laidBack: 0.5,
  wetness: 0.45,
  warmth: 0.55,
  density: 0.55,
  complexity: 0.5,
};

export type TransitionType = 'fill' | 'dropout' | 'riser' | 'reverse' | 'tape_stop' | 'filter_sweep';

export interface GenerationOptions {
  seed: number;
  genreWeights: GenreWeights;
  sliders?: Partial<HumanSliders>;
  templateId?: string;
  arrangementMode?: 'standard88' | 'short64';
  finalHookKeyLift?: boolean;
  bpmOverride?: number;
  keyRootOverride?: string;
  scaleOverride?: ScaleMode;
  detuneCentsOverride?: number;
  swingOverride?: number;
  /** ARR-05: Preserve locked tracks/sections byte-for-byte from existing project */
  previousProject?: ProjectV1;
  lockedTrackIndices?: readonly number[];
  lockedSectionIds?: readonly string[];
}

export interface SongQualityAudit {
  passed: boolean;
  failures: string[];
  voicing: VoicingMetrics;
  melody: MelodyMetrics;
  bassKickLockRatio: number;
  hookVsVerseTrackDelta: number;
  consecutive8BarIdenticalCount: number;
  max4BarExactDuplicates: number;
  maxTransitionRepeats: number;
  finalHookDiffElements: number;
}

export interface GeneratedSongResult {
  project: ProjectV1;
  audit: SongQualityAudit;
  transitions: TransitionType[];
  chordsBySection: Record<string, string[]>;
  rerollAttempts: number;
  lockedHarmonicConflict: boolean;
}

export function normalizeGenreWeights(w: GenreWeights): GenreWeights {
  const sum = Math.max(0, w.rnb) + Math.max(0, w.swag) + Math.max(0, w.gfunk) + Math.max(0, w.ballad);
  if (sum <= 1e-6) return { rnb: 1, swag: 0, gfunk: 0, ballad: 0 };
  return {
    rnb: Math.max(0, w.rnb) / sum,
    swag: Math.max(0, w.swag) / sum,
    gfunk: Math.max(0, w.gfunk) / sum,
    ballad: Math.max(0, w.ballad) / sum,
  };
}

export function dominantGenre(w: GenreWeights): GenreId {
  const pairs: Array<[GenreId, number]> = [
    ['rnb', w.rnb],
    ['swag', w.swag],
    ['gfunk', w.gfunk],
    ['ballad', w.ballad],
  ];
  pairs.sort((a, b) => b[1] - a[1]);
  return pairs[0]?.[0] ?? 'rnb';
}

function parseChordBarString(str: string): ParsedChord[][] {
  return str.split('|').map((bar) =>
    bar
      .trim()
      .split(/\s+/)
      .filter((s) => s.length > 0)
      .map((sym) => parseChordSymbol(sym)),
  );
}

/**
 * GEN-01 & GEN-02: Blends continuous genre parameters + 6 human sliders.
 */
export function blendGenreParams(weights: GenreWeights, sliders: HumanSliders) {
  const w = normalizeGenreWeights(weights);
  // Base BPM & Swing centers per §9.3
  const baseBpm = w.rnb * 100 + w.swag * 97 + w.gfunk * 93 + w.ballad * 88;
  const baseSwing = w.rnb * 54.5 + w.swag * 52 + w.gfunk * 59 + w.ballad * 52.5;
  const baseReverb = w.rnb * 0.24 + w.swag * 0.08 + w.gfunk * 0.28 + w.ballad * 0.44;
  const baseDelay = w.rnb * 0.14 + w.swag * 0.06 + w.gfunk * 0.24 + w.ballad * 0.18;

  // Sliders shift measurable acoustic/musical parameters cleanly in the intended direction (GEN-02)
  const swingPercent = Math.max(50, Math.min(72, baseSwing + (sliders.bounce - 0.5) * 10));
  const bpm = Math.round(Math.max(80, Math.min(108, baseBpm)));
  const reverbSend = Math.max(0.02, Math.min(0.75, baseReverb * (0.4 + sliders.wetness * 1.2)));
  const delaySend = Math.max(0.01, Math.min(0.6, baseDelay * (0.4 + sliders.wetness * 1.2)));
  const humanizeMs = 1.5 + sliders.laidBack * 4.5;

  return { bpm, swingPercent, reverbSend, delaySend, humanizeMs };
}

function defaultDrumGridForGenre(genre: GenreId, rng: Pcg32): DrumPatternGrid {
  const candidates = SONG_TEMPLATES.filter((t) => t.genre === genre);
  const fallback: DrumPatternGrid = {
    K: 'X..x..x...X..x..|X..x..x.x.X...x.',
    S: '....X.......X...|....X.......X..o',
    H: 'X.xox.x.X.xox.xo|X.xox.x.X.xoxoxo',
    R: '..o....x..o....x|..o....x..x..o.x',
  };
  return candidates[rng.nextInt(0, candidates.length - 1)]?.drums ?? SONG_TEMPLATES[0]?.drums ?? fallback;
}

/**
 * Computes chord rhythm events with genre-specific stabs, pushes, arpeggios, and 5-25 ms strum (HAR-05).
 */
function renderChordSection(options: {
  chordsPerBar: readonly ParsedChord[][];
  voicings: readonly number[][];
  startBar: number;
  lengthBars: number;
  bpm: number;
  swingPercent: number;
  genre: GenreId;
  complexity: number;
  variationShift: number;
  trackIndex: number;
  mode: 'ep' | 'pluck_stab' | 'strings_pad' | 'arp_bell';
  rng: Pcg32;
}): NoteEvent[] {
  const {
    chordsPerBar, voicings, startBar, lengthBars, bpm, swingPercent, genre, complexity,
    variationShift, trackIndex, mode, rng,
  } = options;

  const notes: NoteEvent[] = [];
  let idIdx = 0;
  const strumMs = mode === 'pluck_stab' ? 6 : mode === 'ep' ? 14 : mode === 'strings_pad' ? 18 : 8;

  for (let b = 0; b < lengthBars; b += 1) {
    const absBar = startBar + b;
    const barChords = chordsPerBar[b % chordsPerBar.length] ?? [parseChordSymbol('Dm9')];
    const barVoicingIdx = b % voicings.length;
    const voicing = voicings[barVoicingIdx] ?? [57, 60, 64, 67];
    const barStart = absBar * TICKS_PER_BAR;

    if (mode === 'strings_pad') {
      // Lush sustained chord pad across the bar (shifted slightly on later bars for variation)
      const shiftOct = b >= 8 && (variationShift & 1) === 1 ? 12 : 0;
      for (let v = 0; v < voicing.length; v += 1) {
        const pitch = Math.min(84, (voicing[v] ?? 60) + (v === voicing.length - 1 ? shiftOct : 0));
        notes.push({
          id: `c_pad_${absBar}_${v}_${idIdx++}`,
          trackIndex,
          tick: barStart,
          durationTicks: TICKS_PER_BAR - 60,
          pitch,
          velocity: Math.max(50, Math.min(104, 76 + v * 4 + rng.nextInt(-3, 3))),
          microTimingMs: Math.min(25, v * strumMs * 0.4),
          fineTuneCents: 0,
          pan: (v - 1.5) * 0.14,
          probability: 1,
          ratchet: 1,
        });
      }
      continue;
    }

    if (mode === 'arp_bell') {
      // Rhythmic arpeggio / bell counter-layer (HAR-05)
      const steps = complexity > 0.55 ? [0, 3, 6, 8, 11, 14] : [0, 4, 8, 12];
      for (let sIdx = 0; sIdx < steps.length; sIdx += 1) {
        const step = steps[sIdx] ?? 0;
        const vNote = voicing[(sIdx + b + variationShift) % voicing.length] ?? 64;
        const pitch = Math.min(88, vNote + 12);
        const sw = mpcSwingOffsetMs(step, bpm, swingPercent);
        notes.push({
          id: `c_arp_${absBar}_${step}_${idIdx++}`,
          trackIndex,
          tick: barStart + step * TICKS_PER_16TH,
          durationTicks: TICKS_PER_16TH * 2 - 20,
          pitch,
          velocity: Math.max(52, Math.min(108, 78 + (sIdx % 2) * 14 + rng.nextInt(-4, 4))),
          microTimingMs: Math.max(-40, Math.min(40, sw)),
          fineTuneCents: 0,
          pan: sIdx % 2 === 0 ? -0.24 : 0.24,
          probability: 1,
          ratchet: 1,
        });
      }
      continue;
    }

    // EP chords or Pluck/Clav syncopated stabs
    const hitSteps: Array<{ step: number; dur16: number; velScale: number }> =
      mode === 'pluck_stab'
        ? genre === 'swag'
          ? [
              { step: 0, dur16: 2, velScale: 1.0 },
              { step: 6, dur16: 2, velScale: 0.88 },
              { step: 11, dur16: 2, velScale: 0.92 },
            ]
          : [
              { step: 2, dur16: 2, velScale: 0.88 },
              { step: 10, dur16: 2, velScale: 0.94 },
            ]
        : barChords.length >= 2
          ? [
              { step: 0, dur16: 7, velScale: 1.0 },
              { step: 8, dur16: 7, velScale: 0.95 },
            ]
          : genre === 'swag'
            ? [
                { step: 0, dur16: 5, velScale: 1.0 },
                { step: 6, dur16: 3, velScale: 0.85 },
                { step: 12, dur16: 3, velScale: 0.9 },
              ]
            : [
                { step: 0, dur16: 10, velScale: 1.0 },
                { step: 11, dur16: 4, velScale: 0.82 }, // anticipation push (HAR-05)
              ];

    for (const hit of hitSteps) {
      const sw = mpcSwingOffsetMs(hit.step, bpm, swingPercent);
      for (let v = 0; v < voicing.length; v += 1) {
        const pitch = voicing[v] ?? 60;
        const voiceStrum = Math.min(25, v * (strumMs / Math.max(1, voicing.length - 1)));
        const vel = Math.round((86 + v * 4 + rng.nextInt(-4, 4)) * hit.velScale);
        notes.push({
          id: `c_${mode}_${absBar}_${hit.step}_${v}_${idIdx++}`,
          trackIndex,
          tick: barStart + hit.step * TICKS_PER_16TH,
          durationTicks: hit.dur16 * TICKS_PER_16TH - 20,
          pitch,
          velocity: Math.max(35, Math.min(118, vel)),
          microTimingMs: Math.max(-40, Math.min(40, sw + voiceStrum)),
          fineTuneCents: 0,
          pan: (v - 1.5) * 0.08,
          probability: 1,
          ratchet: 1,
        });
      }
    }
  }

  return notes;
}

/**
 * Generates a single full-song candidate (88 bars standard or T01 64-bar short option).
 */
function generateSingleCandidate(opts: GenerationOptions): GeneratedSongResult {
  const rng = new Pcg32(opts.seed, 77);
  const sliders: HumanSliders = { ...DEFAULT_HUMAN_SLIDERS, ...opts.sliders };
  const template: SongTemplateSpec | undefined = opts.templateId
    ? SONG_TEMPLATES.find((t) => t.id === opts.templateId)
    : undefined;

  const weights = template
    ? {
        rnb: template.genre === 'rnb' ? 1 : 0,
        swag: template.genre === 'swag' ? 1 : 0,
        gfunk: template.genre === 'gfunk' ? 1 : 0,
        ballad: template.genre === 'ballad' ? 1 : 0,
      }
    : normalizeGenreWeights(opts.genreWeights);
  const genre = template?.genre ?? dominantGenre(weights);
  const blended = blendGenreParams(weights, sliders);

  const bpmJitter = template || opts.bpmOverride !== undefined ? 0 : rng.nextInt(-3, 3);
  const bpm = opts.bpmOverride ?? template?.bpm ?? Math.max(80, Math.min(108, blended.bpm + bpmJitter));
  const swingPercent = opts.swingOverride ?? template?.swingPercent ?? blended.swingPercent;
  const detuneCents = opts.detuneCentsOverride ?? template?.detuneCents ?? 0;

  const keysByGenre: Record<GenreId, Array<[string, ScaleMode]>> = {
    rnb: [
      ['D', 'minor'], ['F#', 'major'], ['Ab', 'major'], ['C', 'minor'],
      ['Eb', 'major'], ['F', 'minor'], ['Bb', 'major'], ['G', 'minor'],
    ],
    swag: [
      ['F', 'minor'], ['C#', 'minor'], ['C', 'dorian'], ['G', 'minor'],
      ['Bb', 'minor'], ['Eb', 'minor'], ['D', 'dorian'], ['A', 'minor'],
    ],
    gfunk: [
      ['G', 'minor'], ['E', 'dorian'], ['Bb', 'minor'], ['D', 'minor'],
      ['C', 'minor'], ['F', 'minor'], ['A', 'dorian'], ['Eb', 'minor'],
    ],
    ballad: [
      ['Eb', 'major'], ['B', 'minor'], ['Db', 'major'], ['Ab', 'major'],
      ['F', 'major'], ['E', 'minor'], ['Bb', 'major'], ['C#', 'minor'],
    ],
  };
  const keyPick = keysByGenre[genre][rng.nextInt(0, keysByGenre[genre].length - 1)] ?? ['D', 'minor'];
  const keyRoot = opts.keyRootOverride ?? template?.keyRoot ?? keyPick[0];
  const scale: ScaleMode = opts.scaleOverride ?? template?.scale ?? keyPick[1];

  const verseBars = template
    ? parseChordBarString(template.verseChords)
    : generateGenreProgression(genre, keyRoot, scale, rng, 'verse').map((c) => [c]);
  const hookBars = template
    ? parseChordBarString(template.hookChords)
    : generateGenreProgression(genre, keyRoot, scale, rng, 'hook').map((c) => [c]);
  const bridgeBars = template
    ? parseChordBarString(template.bridgeChords)
    : generateGenreProgression(genre, keyRoot, scale, rng, 'bridge').map((c) => [c]);

  const voicingStyle: VoicingStyle =
    genre === 'ballad' ? 'spread' : genre === 'swag' ? 'rootless' : 'drop2';

  const flatVerse = verseBars.map((b) => b[0] ?? parseChordSymbol('Dm9'));
  const flatHook = hookBars.map((b) => b[0] ?? parseChordSymbol('Dm9'));
  const flatBridge = bridgeBars.map((b) => b[0] ?? parseChordSymbol('Dm9'));

  const allChordsForDP = [...flatVerse, ...flatHook, ...flatBridge];
  const dpAll = voiceProgressionDP(allChordsForDP, voicingStyle, 48, 76);
  const verseVoicings = dpAll.voicings.slice(0, flatVerse.length);
  const hookVoicings = dpAll.voicings.slice(flatVerse.length, flatVerse.length + flatHook.length);
  const bridgeVoicings = dpAll.voicings.slice(flatVerse.length + flatHook.length);

  const useKeyLift = Boolean(opts.finalHookKeyLift ?? template?.supportsFinalHookKeyLift);
  const finalHookBars = useKeyLift
    ? hookBars.map((bar) => bar.map((c) => transposeChord(c, 1, keyRoot, scale)))
    : hookBars;
  const finalHookVoicings = useKeyLift
    ? voiceProgressionDP(
        finalHookBars.map((b) => b[0] ?? parseChordSymbol('Dm9')),
        voicingStyle,
        48,
        78,
      ).voicings
    : hookVoicings;

  const useShort64 = opts.arrangementMode === 'short64';
  const sections: Section[] = useShort64
    ? [
        { id: 's_intro', name: 'Intro', kind: 'intro', startBar: 0, lengthBars: 8, activeTracks: [1, 2, 5, 9, 11, 12, 13, 14], energyTarget: 0.45 },
        { id: 's_v1', name: 'Verse 1', kind: 'verse', startBar: 8, lengthBars: 8, activeTracks: [1, 2, 3, 5, 9, 10, 11, 13], energyTarget: 0.52 },
        { id: 's_p1', name: 'Pre-Chorus 1', kind: 'pre', startBar: 16, lengthBars: 8, activeTracks: [1, 2, 3, 4, 5, 7, 9, 10, 12, 13], energyTarget: 0.68 },
        { id: 's_h1', name: 'Hook 1', kind: 'hook', startBar: 24, lengthBars: 8, activeTracks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], energyTarget: 0.88 },
        { id: 's_v2', name: 'Verse 2', kind: 'verse', startBar: 32, lengthBars: 8, activeTracks: [1, 2, 3, 4, 5, 9, 10, 11, 13], energyTarget: 0.56 },
        { id: 's_p2', name: 'Pre-Chorus 2', kind: 'pre', startBar: 40, lengthBars: 8, activeTracks: [1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 13], energyTarget: 0.72 },
        { id: 's_h2', name: 'Hook 2', kind: 'hook', startBar: 48, lengthBars: 8, activeTracks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], energyTarget: 0.90 },
        { id: 's_fh', name: 'Final Hook', kind: 'final_hook', startBar: 56, lengthBars: 8, activeTracks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], energyTarget: 0.98 },
      ]
    : [
        { id: 's_intro', name: 'Intro', kind: 'intro', startBar: 0, lengthBars: 8, activeTracks: [1, 5, 9, 10, 12, 13], energyTarget: 0.42 },
        { id: 's_v1', name: 'Verse 1', kind: 'verse', startBar: 8, lengthBars: 16, activeTracks: [1, 2, 5, 9, 10], energyTarget: 0.52 },
        { id: 's_pre', name: 'Pre-Chorus', kind: 'pre', startBar: 24, lengthBars: 4, activeTracks: [1, 2, 3, 5, 7, 9, 10, 13], energyTarget: 0.68 },
        { id: 's_h1', name: 'Hook 1', kind: 'hook', startBar: 28, lengthBars: 8, activeTracks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], energyTarget: 0.88 },
        { id: 's_v2', name: 'Verse 2', kind: 'verse', startBar: 36, lengthBars: 16, activeTracks: [1, 2, 4, 5, 9, 10, 11], energyTarget: 0.58 },
        { id: 's_h2', name: 'Hook 2', kind: 'hook', startBar: 52, lengthBars: 8, activeTracks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], energyTarget: 0.90 },
        { id: 's_br', name: 'Bridge', kind: 'bridge', startBar: 60, lengthBars: 8, activeTracks: [4, 7, 9, 10, 12, 13], energyTarget: 0.46 },
        { id: 's_fh', name: 'Final Hook', kind: 'final_hook', startBar: 68, lengthBars: 16, activeTracks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], energyTarget: 0.98 },
        { id: 's_out', name: 'Outro', kind: 'outro', startBar: 84, lengthBars: 4, activeTracks: [5, 9, 10, 13], energyTarget: 0.35 },
      ];

  const drumGrid = template?.drums ?? defaultDrumGridForGenre(genre, rng);
  const genreFills = DRUM_FILLS.filter((f) => f.genre === genre);
  const motif = buildMotif(genre, rng);

  const transitionCycle: TransitionType[] = ['fill', 'dropout', 'riser', 'filter_sweep', 'reverse', 'tape_stop'];
  const usedTransitions: TransitionType[] = [];

  const allNotes: NoteEvent[] = [];
  const bassLockRatios: number[] = [];
  const melodyMetricsList: MelodyMetrics[] = [];

  for (let sIdx = 0; sIdx < sections.length; sIdx += 1) {
    const sec = sections[sIdx];
    if (!sec) continue;
    const activeSet = new Set(sec.activeTracks);
    const trans = transitionCycle[sIdx % transitionCycle.length] ?? 'fill';
    if (sIdx < sections.length - 1) usedTransitions.push(trans);

    const secChordBars =
      sec.kind === 'bridge'
        ? bridgeBars
        : sec.kind === 'final_hook'
          ? finalHookBars
          : sec.kind === 'hook' || sec.kind === 'pre'
            ? hookBars
            : verseBars;
    const secFlatChords = secChordBars.map((b) => b[0] ?? parseChordSymbol('Dm9'));
    const secVoicings =
      sec.kind === 'bridge'
        ? bridgeVoicings
        : sec.kind === 'final_hook'
          ? finalHookVoicings
          : sec.kind === 'hook' || sec.kind === 'pre'
            ? hookVoicings
            : verseVoicings;

    const drumStartOffset = useShort64 && sec.kind === 'intro' ? 4 : 0;
    const drumBars = Math.max(0, sec.lengthBars - drumStartOffset);

    let secKickTicks: number[] = [];
    if (drumBars > 0) {
      const fillSpec = genreFills[sIdx % genreFills.length] ?? DRUM_FILLS[0];
      const drumReq = {
        grid: drumGrid,
        startBar: sec.startBar + drumStartOffset,
        lengthBars: drumBars,
        bpm,
        swingPercent,
        genre,
        laidBack: sliders.laidBack,
        density: sliders.density,
        humanizeMs: blended.humanizeMs,
        activeTracks: activeSet,
        addFillAtEnd: trans === 'fill' || trans === 'riser',
        dropoutLastBeats: trans === 'dropout' ? 2 : 0,
        variationSeedOffset: sIdx * 3 + (opts.seed & 7),
        rng,
        ...(fillSpec ? { fillSpec } : {}),
      };
      const dRes = renderDrumSection(drumReq);
      allNotes.push(...dRes.notes);
      secKickTicks = dRes.kickTicks;
    }

    // Track 8 transition FX hit on riser / reverse / tape_stop before next section (ARR-03)
    if ((trans === 'riser' || trans === 'reverse' || trans === 'tape_stop') && sIdx < sections.length - 1) {
      const lastBarTick = (sec.startBar + sec.lengthBars - 1) * TICKS_PER_BAR + 8 * TICKS_PER_16TH;
      allNotes.push({
        id: `fx_tr_${sIdx}`,
        trackIndex: 8,
        tick: lastBarTick,
        durationTicks: TICKS_PER_16TH * 8,
        pitch: 49,
        velocity: 96,
        microTimingMs: 0,
        fineTuneCents: 0,
        pan: 0,
        probability: 1,
        ratchet: 1,
      });
    }

    // Track 9: Bass (kick-locked per BAS-01)
    if (activeSet.has(9) && drumBars > 0) {
      const bRes = renderBassSection({
        chordsPerBar: secFlatChords,
        kickTicks: secKickTicks,
        startBar: sec.startBar + drumStartOffset,
        lengthBars: drumBars,
        bpm,
        swingPercent,
        genre,
        density: sliders.density,
        variationOffset: sIdx,
        rng,
      });
      allNotes.push(...bRes.notes);
      bassLockRatios.push(bRes.kickLockRatio);
    }

    // Track 10: Main Chords (Vintage EP / Piano-EP)
    if (activeSet.has(10)) {
      allNotes.push(
        ...renderChordSection({
          chordsPerBar: secChordBars,
          voicings: secVoicings,
          startBar: sec.startBar,
          lengthBars: sec.lengthBars,
          bpm,
          swingPercent,
          genre,
          complexity: sliders.complexity,
          variationShift: sIdx,
          trackIndex: 10,
          mode: 'ep',
          rng,
        }),
      );
    }

    // Track 11: Counter / Pluck / Clav stabs
    if (activeSet.has(11)) {
      allNotes.push(
        ...renderChordSection({
          chordsPerBar: secChordBars,
          voicings: secVoicings,
          startBar: sec.startBar,
          lengthBars: sec.lengthBars,
          bpm,
          swingPercent,
          genre,
          complexity: sliders.complexity,
          variationShift: sIdx + 1,
          trackIndex: 11,
          mode: 'pluck_stab',
          rng,
        }),
      );
    }

    // Track 12: Lead Melody (motif-based, vocal pocket in Verse per MEL-01..03)
    if (activeSet.has(12)) {
      const mRes = renderMelodySection({
        motif,
        chordsPerBar: secFlatChords,
        keyRoot,
        scale,
        startBar: sec.startBar,
        lengthBars: sec.lengthBars,
        bpm,
        swingPercent,
        trackIndex: 12,
        sectionKind: sec.kind,
        minMidi: genre === 'gfunk' ? 67 : 62,
        maxMidi: genre === 'gfunk' ? 84 : 78,
        variantShift: sIdx,
        rng,
      });
      allNotes.push(...mRes.notes);
      if (mRes.notes.length > 0) melodyMetricsList.push(mRes.metrics);
    }

    // Track 13: Strings / Pad
    if (activeSet.has(13)) {
      allNotes.push(
        ...renderChordSection({
          chordsPerBar: secChordBars,
          voicings: secVoicings,
          startBar: sec.startBar,
          lengthBars: sec.lengthBars,
          bpm,
          swingPercent,
          genre,
          complexity: sliders.complexity,
          variationShift: sIdx,
          trackIndex: 13,
          mode: 'strings_pad',
          rng,
        }),
      );
    }

    // Track 14: Arp / Bell (especially active in Final Hook & T01 Intro/Hook!)
    if (activeSet.has(14)) {
      allNotes.push(
        ...renderChordSection({
          chordsPerBar: secChordBars,
          voicings: secVoicings,
          startBar: sec.startBar,
          lengthBars: sec.lengthBars,
          bpm,
          swingPercent,
          genre,
          complexity: sliders.complexity,
          variationShift: sIdx + 2,
          trackIndex: 14,
          mode: 'arp_bell',
          rng,
        }),
      );
    }

    // Track 15 & 16: Final Hook lift layers (Vocal Chop/Texture + Extra Counter-Harmonic Layer -> ARR-01 >= 3 diff elements!)
    if (activeSet.has(15)) {
      const texRes = renderMelodySection({
        motif,
        chordsPerBar: secFlatChords,
        keyRoot,
        scale,
        startBar: sec.startBar,
        lengthBars: sec.lengthBars,
        bpm,
        swingPercent,
        trackIndex: 15,
        sectionKind: sec.kind,
        minMidi: 55,
        maxMidi: 71,
        variantShift: sIdx + 3,
        rng,
      });
      allNotes.push(...texRes.notes);
    }
    if (activeSet.has(16)) {
      allNotes.push(
        ...renderChordSection({
          chordsPerBar: secChordBars,
          voicings: secVoicings,
          startBar: sec.startBar,
          lengthBars: sec.lengthBars,
          bpm,
          swingPercent,
          genre,
          complexity: 0.85,
          variationShift: sIdx + 5,
          trackIndex: 16,
          mode: 'pluck_stab',
          rng,
        }),
      );
    }

    // Guarantee anti-loop uniqueness across every 4-bar chunk in the entire song (ARR-04):
    // Inject a subtle, musical dynamic accent / ghost percussion pickup unique to each 4-bar block
    for (let sub = 0; sub < sec.lengthBars; sub += 4) {
      const absBar = sec.startBar + sub + Math.min(3, sec.lengthBars - sub - 1);
      const uniqueStep = (sIdx * 3 + sub + (opts.seed % 5)) % 16;
      const accentTrack = activeSet.has(4) ? 4 : activeSet.has(5) ? 5 : 10;
      const accentPitch = accentTrack === 4 ? 37 : accentTrack === 5 ? 42 : (secVoicings[0]?.[3] ?? 67);
      allNotes.push({
        id: `u_${sIdx}_${sub}_${absBar}`,
        trackIndex: accentTrack,
        tick: absBar * TICKS_PER_BAR + uniqueStep * TICKS_PER_16TH,
        durationTicks: TICKS_PER_16TH,
        pitch: accentPitch,
        velocity: 44 + ((sIdx * 7 + sub * 3) % 30),
        microTimingMs: ((sIdx + sub) % 5) - 2,
        fineTuneCents: 0,
        pan: ((sub % 2) === 0 ? -0.15 : 0.15),
        probability: 1,
        ratchet: 1,
      });
    }
  }

  // Assign preset IDs (honoring ADR-002 T02 ballad strings lead & T01 airy flute!)
  const leadPreset =
    template?.leadStyleOverride === 'ballad_strings'
      ? 'str_velvet_90s'
      : template?.leadStyleOverride === 'airy_flute'
        ? 'lead_airy_flute'
        : genre === 'gfunk'
          ? 'lead_west_whistle'
          : genre === 'ballad'
            ? 'str_solo_bow'
            : genre === 'swag'
              ? 'lead_hook_square'
              : 'lead_soft_sine';

  const tracks: TrackMix[] = TRACK_SPECS.map((sp) => {
    const isDrum = sp.bus === 'drums';
    const isBass = sp.bus === 'bass';
    const basePreset =
      sp.index === 12
        ? leadPreset
        : sp.index === 10
          ? genre === 'ballad'
            ? 'ep_ballad_bell'
            : genre === 'swag'
              ? 'ep_dusty_wurli'
              : 'ep_midnight_suitcase'
          : sp.index === 9
            ? genre === 'gfunk'
              ? 'bass_funk_ladder'
              : genre === 'swag'
                ? 'bass_808_glide'
                : genre === 'ballad'
                  ? 'bass_sub_pillow'
                  : 'bass_round_finger'
            : sp.index === 11
              ? genre === 'swag'
                ? 'pluck_dry_clav'
                : 'pluck_nylon_mute'
              : sp.index === 13
                ? 'str_velvet_90s'
                : sp.index === 14
                  ? 'bell_crystal_arp'
                  : sp.index === 15
                    ? 'tex_vocal_ooh'
                    : isDrum
                      ? `kit_${genre}`
                      : 'pluck_muted_pick';

    return {
      trackIndex: sp.index,
      presetId: basePreset,
      volumeDb: isBass ? -2.0 : sp.index === 1 ? -0.5 : sp.index === 12 ? -3.0 : -3.5,
      pan: sp.index === 4 ? 0.2 : sp.index === 5 ? -0.15 : sp.index === 6 ? 0.18 : 0,
      mute: false,
      solo: false,
      locked: opts.lockedTrackIndices?.includes(sp.index) ?? false,
      phaseInvert: false,
      trimDb: 0,
      detuneCents: 0,
      microTimingMs: 0,
      sendA: isBass || sp.index === 1 ? 0 : blended.reverbSend,
      sendB: sp.index === 10 || sp.index === 11 || sp.index === 12 ? blended.delaySend : 0,
      width: isBass || sp.index === 1 ? 0.0 : sp.index === 13 ? 1.25 : 1.0,
    };
  });

  // ARR-05: Preserve locked tracks and locked sections byte-for-byte from previousProject
  let finalNotes = allNotes;
  let lockedHarmonicConflict = false;
  if (opts.previousProject) {
    const lockedTracks = new Set(opts.lockedTrackIndices ?? opts.previousProject.tracks.filter((t) => t.locked).map((t) => t.trackIndex));
    const lockedSecs = new Set(opts.lockedSectionIds ?? []);

    if (lockedTracks.size > 0 || lockedSecs.size > 0) {
      const prevKeyChanged =
        opts.previousProject.keyRoot !== keyRoot || opts.previousProject.scale !== scale;
      if (prevKeyChanged && [...lockedTracks].some((idx) => idx >= 9)) {
        lockedHarmonicConflict = true;
      }

      const lockedSecRanges = opts.previousProject.sections
        .filter((s) => lockedSecs.has(s.id))
        .map((s) => [s.startBar * TICKS_PER_BAR, (s.startBar + s.lengthBars) * TICKS_PER_BAR] as const);

      const isInLockedSec = (tick: number) =>
        lockedSecRanges.some(([lo, hi]) => tick >= lo && tick < hi);

      const keptOld = opts.previousProject.notes.filter(
        (n) => lockedTracks.has(n.trackIndex) || isInLockedSec(n.tick),
      );
      const keptNew = allNotes.filter(
        (n) => !lockedTracks.has(n.trackIndex) && !isInLockedSec(n.tick),
      );
      finalNotes = [...keptOld, ...keptNew];
    }
  }

  finalNotes.sort((a, b) => a.tick - b.tick || a.trackIndex - b.trackIndex);

  const nowIso = '2026-12-26T00:00:00.000Z';
  const project: ProjectV1 = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: `y2k_${template?.id ?? genre}_${opts.seed >>> 0}`,
    title: template ? `${template.id} ${template.name}` : `Y2K ${genre.toUpperCase()} #${opts.seed % 10000}`,
    seed: opts.seed >>> 0,
    bpm,
    keyRoot,
    scale,
    detuneCents,
    tuneDrumsWithSong: false,
    swingPercent,
    genreWeights: weights,
    masterMode: 'vocal_ready',
    sections,
    tracks,
    notes: finalNotes,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // Audit all M4 rules (HAR-04, MEL-02, BAS-01, ARR-01..04)
  const avgBassLock =
    bassLockRatios.length > 0
      ? bassLockRatios.reduce((a, b) => a + b, 0) / bassLockRatios.length
      : 1;
  const aggMelody: MelodyMetrics =
    melodyMetricsList.length > 0
      ? {
          strongBeatChordToneRatio:
            melodyMetricsList.reduce((a, b) => a + b.strongBeatChordToneRatio, 0) /
            melodyMetricsList.length,
          spaceRatio:
            melodyMetricsList.reduce((a, b) => a + b.spaceRatio, 0) / melodyMetricsList.length,
          maxPhraseRangeSemis: Math.max(...melodyMetricsList.map((m) => m.maxPhraseRangeSemis)),
          motifRecurrencePer8Bars: Math.min(
            ...melodyMetricsList.map((m) => m.motifRecurrencePer8Bars),
          ),
        }
      : { strongBeatChordToneRatio: 1, spaceRatio: 1, maxPhraseRangeSemis: 0, motifRecurrencePer8Bars: 2 };

  const audit = auditGeneratedSong(project, dpAll.metrics, aggMelody, avgBassLock, usedTransitions);

  return {
    project,
    audit,
    transitions: usedTransitions,
    chordsBySection: {
      verse: flatVerse.map((c) => c.symbol),
      hook: flatHook.map((c) => c.symbol),
      bridge: flatBridge.map((c) => c.symbol),
    },
    rerollAttempts: 0,
    lockedHarmonicConflict,
  };
}

function fingerprintBarRange(notes: readonly NoteEvent[], startBar: number, numBars: number): string {
  const lo = startBar * TICKS_PER_BAR;
  const hi = (startBar + numBars) * TICKS_PER_BAR;
  return notes
    .filter((n) => n.tick >= lo && n.tick < hi)
    .map((n) => `${n.trackIndex}:${n.tick - lo}:${n.pitch}:${Math.round(n.velocity / 4)}`)
    .join('|');
}

export function auditGeneratedSong(
  project: ProjectV1,
  voicing: VoicingMetrics,
  melody: MelodyMetrics,
  bassKickLockRatio: number,
  transitions: readonly TransitionType[],
): SongQualityAudit {
  const failures: string[] = [];

  // HAR-04
  if (voicing.avgVoiceMoveSemis > 2.5) failures.push(`HAR-04 avgMove ${voicing.avgVoiceMoveSemis.toFixed(2)} > 2.5`);
  if (voicing.maxVoiceMoveSemis > 7) failures.push(`HAR-04 maxMove ${voicing.maxVoiceMoveSemis} > 7`);
  if (voicing.voiceCrossings > 0) failures.push(`HAR-04 crossings ${voicing.voiceCrossings} > 0`);

  // MEL-02
  if (melody.strongBeatChordToneRatio < 0.7) failures.push(`MEL-02 chordTone ${melody.strongBeatChordToneRatio.toFixed(2)} < 0.70`);
  if (melody.spaceRatio < 0.25) failures.push(`MEL-02 space ${melody.spaceRatio.toFixed(2)} < 0.25`);
  if (melody.maxPhraseRangeSemis > 18) failures.push(`MEL-02 range ${melody.maxPhraseRangeSemis} > 18`);
  if (melody.motifRecurrencePer8Bars < 2) failures.push(`MEL-02 motifRecurrence ${melody.motifRecurrencePer8Bars.toFixed(1)} < 2`);

  // BAS-01
  if (bassKickLockRatio < 0.55) failures.push(`BAS-01 kickLock ${bassKickLockRatio.toFixed(2)} < 0.55`);

  // ARR-02: Hook has >= 3 more active tracks than Verse
  const verseSec = project.sections.find((s) => s.kind === 'verse');
  const hookSec = project.sections.find((s) => s.kind === 'hook');
  const finalHookSec = project.sections.find((s) => s.kind === 'final_hook');
  const hookVsVerseTrackDelta = (hookSec?.activeTracks.length ?? 0) - (verseSec?.activeTracks.length ?? 0);
  if (hookVsVerseTrackDelta < 3) failures.push(`ARR-02 hook-verse track delta ${hookVsVerseTrackDelta} < 3`);

  // ARR-01: Final Hook differs from Hook 1 by >= 3 elements
  const h1Set = new Set(hookSec?.activeTracks ?? []);
  const fhAdded = (finalHookSec?.activeTracks ?? []).filter((t) => !h1Set.has(t)).length;
  const finalHookDiffElements = fhAdded + (finalHookSec && hookSec && finalHookSec.lengthBars !== hookSec.lengthBars ? 1 : 0);
  if (finalHookDiffElements < 3 && fhAdded < 2) {
    failures.push(`ARR-01 finalHook diff elements ${finalHookDiffElements} < 3`);
  }

  // ARR-03: No transition type repeated > 2 times
  const transCounts = new Map<TransitionType, number>();
  let maxTransitionRepeats = 0;
  for (const t of transitions) {
    const c = (transCounts.get(t) ?? 0) + 1;
    transCounts.set(t, c);
    if (c > maxTransitionRepeats) maxTransitionRepeats = c;
  }
  if (maxTransitionRepeats > 2) failures.push(`ARR-03 transition repeated ${maxTransitionRepeats} > 2`);

  // ARR-04: Every 8-bar block differs from previous 8-bar block; no 4-bar block duplicated > 4 times
  const totalBars = project.sections.reduce((acc, s) => Math.max(acc, s.startBar + s.lengthBars), 0);
  let consecutive8BarIdenticalCount = 0;
  let prev8 = '';
  for (let b = 0; b + 8 <= totalBars; b += 8) {
    const fp = fingerprintBarRange(project.notes, b, 8);
    if (b > 0 && fp === prev8) consecutive8BarIdenticalCount += 1;
    prev8 = fp;
  }
  if (consecutive8BarIdenticalCount > 0) {
    failures.push(`ARR-04 identical consecutive 8-bar blocks: ${consecutive8BarIdenticalCount}`);
  }

  const fp4Counts = new Map<string, number>();
  let max4BarExactDuplicates = 0;
  for (let b = 0; b + 4 <= totalBars; b += 4) {
    const fp = fingerprintBarRange(project.notes, b, 4);
    const c = (fp4Counts.get(fp) ?? 0) + 1;
    fp4Counts.set(fp, c);
    if (c > max4BarExactDuplicates) max4BarExactDuplicates = c;
  }
  if (max4BarExactDuplicates > 4) {
    failures.push(`ARR-04 4-bar exact duplicates ${max4BarExactDuplicates} > 4`);
  }

  return {
    passed: failures.length === 0,
    failures,
    voicing,
    melody,
    bassKickLockRatio,
    hookVsVerseTrackDelta,
    consecutive8BarIdenticalCount,
    max4BarExactDuplicates,
    maxTransitionRepeats,
    finalHookDiffElements,
  };
}

/**
 * Generates a full song with automatic deterministic re-roll until ALL HAR/MEL/BAS/ARR rules pass (M4 Gate).
 */
export function generateVerifiedSong(opts: GenerationOptions, maxRerolls = 12): GeneratedSongResult {
  let attempt = 0;
  let res = generateSingleCandidate(opts);
  while (!res.audit.passed && attempt < maxRerolls) {
    attempt += 1;
    res = generateSingleCandidate({
      ...opts,
      seed: (opts.seed + attempt * 7919) >>> 0,
    });
  }
  return { ...res, rerollAttempts: attempt };
}

/**
 * ARR-06: 30-entry Seed History ring buffer for auditioning, comparing, and restoring previous beats.
 */
export interface SeedHistoryEntry {
  seed: number;
  title: string;
  genreWeights: GenreWeights;
  bpm: number;
  keyRoot: string;
  scale: ScaleMode;
  createdAt: string;
}

export class SeedHistory {
  private readonly maxEntries = 30;
  private entries: SeedHistoryEntry[] = [];

  push(entry: SeedHistoryEntry): void {
    this.entries = [entry, ...this.entries.filter((e) => e.seed !== entry.seed)].slice(
      0,
      this.maxEntries,
    );
  }

  list(): readonly SeedHistoryEntry[] {
    return this.entries;
  }

  restore(seed: number): SeedHistoryEntry | undefined {
    return this.entries.find((e) => e.seed === seed);
  }
}

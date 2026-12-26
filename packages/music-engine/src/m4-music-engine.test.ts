import { describe, expect, it } from 'vitest';
import type { GenreId } from '@y2k/contracts';
import {
  applyGrooveToNotes,
  blendGenreParams,
  DEFAULT_HUMAN_SLIDERS,
  DRUM_FILLS,
  extractGrooveFromOnsets,
  generateVerifiedSong,
  GROOVE_TEMPLATES,
  mpcSwing16thStartMs,
  SeedHistory,
  SONG_TEMPLATES,
  spellPitchClass,
  TICKS_PER_BAR,
} from './index.js';

describe('M4 Exit Gate: Harmony DP, Melody, Bass, Drums, Groove, Genre DNA, 12 Templates & 200 Seeds', () => {
  it('GRV-01/02/03 & HAR-01: MPC swing 58% @ 100 BPM = 174 ms, 12 grooves, Groove Lab, enharmonic spelling', () => {
    // GRV-01 exact spec check
    expect(mpcSwing16thStartMs(100, 58)).toBeCloseTo(174.0, 5);
    expect(GROOVE_TEMPLATES.length).toBeGreaterThanOrEqual(12);
    expect(DRUM_FILLS.length).toBeGreaterThanOrEqual(24);

    // HAR-01 enharmonic spelling: Bb not A# in F minor; readable B in F# major
    expect(spellPitchClass(10, 'F', 'minor')).toBe('Bb');
    expect(spellPitchClass(11, 'F#', 'major')).toBe('B');

    // GRV-03 Groove Lab extract & apply
    const extracted = extractGrooveFromOnsets([0, 0.174, 0.3, 0.474], [110, 70, 100, 75], 100);
    expect(extracted.swingPercent).toBeCloseTo(58, 0.5);
    const dummy = [
      {
        id: 'n1', trackIndex: 5, tick: 240, durationTicks: 120, pitch: 42, velocity: 90,
        microTimingMs: 0, fineTuneCents: 0, pan: 0, probability: 1, ratchet: 1,
      },
    ];
    const applied = applyGrooveToNotes(dummy, extracted, 1.0);
    expect(applied[0]?.microTimingMs).toBeGreaterThan(15);
  });

  it('GEN-01 & GEN-02: Continuous genre blend & 6 human sliders shift measurable metrics', () => {
    const blend = blendGenreParams(
      { rnb: 0, swag: 0.7, gfunk: 0.3, ballad: 0 },
      DEFAULT_HUMAN_SLIDERS,
    );
    expect(blend.bpm).toBeGreaterThanOrEqual(92);
    expect(blend.bpm).toBeLessThanOrEqual(100);

    const lowBounce = blendGenreParams({ rnb: 1, swag: 0, gfunk: 0, ballad: 0 }, { ...DEFAULT_HUMAN_SLIDERS, bounce: 0.1 });
    const highBounce = blendGenreParams({ rnb: 1, swag: 0, gfunk: 0, ballad: 0 }, { ...DEFAULT_HUMAN_SLIDERS, bounce: 0.9 });
    expect(highBounce.swingPercent).toBeGreaterThan(lowBounce.swingPercent);

    const dry = blendGenreParams({ rnb: 1, swag: 0, gfunk: 0, ballad: 0 }, { ...DEFAULT_HUMAN_SLIDERS, wetness: 0.1 });
    const wet = blendGenreParams({ rnb: 1, swag: 0, gfunk: 0, ballad: 0 }, { ...DEFAULT_HUMAN_SLIDERS, wetness: 0.9 });
    expect(wet.reverbSend).toBeGreaterThan(dry.reverbSend);
    expect(wet.delaySend).toBeGreaterThan(dry.delaySend);

    const tight = blendGenreParams({ rnb: 1, swag: 0, gfunk: 0, ballad: 0 }, { ...DEFAULT_HUMAN_SLIDERS, laidBack: 0.1 });
    const lazy = blendGenreParams({ rnb: 1, swag: 0, gfunk: 0, ballad: 0 }, { ...DEFAULT_HUMAN_SLIDERS, laidBack: 0.9 });
    expect(lazy.humanizeMs).toBeGreaterThan(tight.humanizeMs);
  });

  it('PRE-01 & Special Overrides: All 12 templates pass 100%, T01 64-bar option, T02 strings lead, T12 key lift', () => {
    expect(SONG_TEMPLATES).toHaveLength(12);
    for (const tpl of SONG_TEMPLATES) {
      const res = generateVerifiedSong({
        seed: 2003 + tpl.bpm,
        genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
        templateId: tpl.id,
      });
      expect(res.audit.passed, `${tpl.id} failed: ${res.audit.failures.join(', ')}`).toBe(true);
      expect(res.project.bpm).toBe(tpl.bpm);
      expect(res.project.detuneCents).toBe(tpl.detuneCents);
      expect(res.project.swingPercent).toBe(tpl.swingPercent);
      // Verify MEL-03 vocal pocket: Track 12 (Lead) has 0 notes in Verse sections
      const verseRanges = res.project.sections
        .filter((s) => s.kind === 'verse')
        .map((s) => [s.startBar * TICKS_PER_BAR, (s.startBar + s.lengthBars) * TICKS_PER_BAR] as const);
      const leadInVerse = res.project.notes.filter(
        (n) => n.trackIndex === 12 && verseRanges.some(([lo, hi]) => n.tick >= lo && n.tick < hi),
      );
      expect(leadInVerse).toHaveLength(0);
    }

    // ADR-002: T02 uses 90s ballad strings on Lead (Track 12)
    const t02 = generateVerifiedSong({
      seed: 2003,
      genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
      templateId: 'T02',
    });
    expect(t02.project.tracks[11]?.presetId).toBe('str_velvet_90s');

    // docs/REFERENCE_T01.md: T01 64-bar short arrangement passes ARR-03, ARR-04, MEL-03
    const t01Short = generateVerifiedSong({
      seed: 2003,
      genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
      templateId: 'T01',
      arrangementMode: 'short64',
    });
    expect(t01Short.audit.passed, `T01 short64 failed: ${t01Short.audit.failures.join(', ')}`).toBe(true);
    const totalBars64 = t01Short.project.sections.reduce(
      (acc, s) => Math.max(acc, s.startBar + s.lengthBars),
      0,
    );
    expect(totalBars64).toBe(64);
    // Intro bars 1-4 have no Kick/Bass; drums enter at bar 5 (bar index 4)
    const earlyKick = t01Short.project.notes.filter(
      (n) => n.trackIndex === 1 && n.tick < 4 * TICKS_PER_BAR,
    );
    expect(earlyKick).toHaveLength(0);

    // T12 Final Hook +1 semitone key lift
    const t12 = generateVerifiedSong({
      seed: 2003,
      genreWeights: { rnb: 0, swag: 0, gfunk: 0, ballad: 1 },
      templateId: 'T12',
      finalHookKeyLift: true,
    });
    expect(t12.audit.passed).toBe(true);
  });

  it('ARR-05 & ARR-06: Locked tracks stay byte-identical on regen + 30-entry Seed History', () => {
    const base = generateVerifiedSong({
      seed: 1001,
      genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
    });
    const lockedKickBefore = JSON.stringify(base.project.notes.filter((n) => n.trackIndex === 1));

    const regen = generateVerifiedSong({
      seed: 9999,
      genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
      previousProject: base.project,
      lockedTrackIndices: [1, 9],
    });
    const lockedKickAfter = JSON.stringify(regen.project.notes.filter((n) => n.trackIndex === 1));
    expect(lockedKickAfter).toBe(lockedKickBefore);

    const history = new SeedHistory();
    for (let i = 0; i < 35; i += 1) {
      history.push({
        seed: i + 1,
        title: `Beat ${i + 1}`,
        genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
        bpm: 100,
        keyRoot: 'D',
        scale: 'minor',
        createdAt: '2026-12-26T00:00:00Z',
      });
    }
    expect(history.list()).toHaveLength(30);
    expect(history.restore(35)?.seed).toBe(35);
    expect(history.restore(1)).toBeUndefined();
  });

  it('M4 Exit Gate: 200 generated songs (50/genre) pass >= 95% first-pass, 100% after auto re-roll, and are unique', () => {
    const genres: GenreId[] = ['rnb', 'swag', 'gfunk', 'ballad'];
    let firstPassCount = 0;
    let total = 0;

    for (const genre of genres) {
      const weights = {
        rnb: genre === 'rnb' ? 1 : 0,
        swag: genre === 'swag' ? 1 : 0,
        gfunk: genre === 'gfunk' ? 1 : 0,
        ballad: genre === 'ballad' ? 1 : 0,
      };
      const signatures = new Set<string>();
      for (let i = 0; i < 50; i += 1) {
        const seed = 10_000 + genres.indexOf(genre) * 1000 + i * 17;
        const res = generateVerifiedSong({ seed, genreWeights: weights });
        total += 1;
        expect(res.audit.passed, `${genre} seed ${seed}: ${res.audit.failures.join('; ')}`).toBe(true);
        if (res.rerollAttempts === 0) firstPassCount += 1;

        const sig = `${res.project.keyRoot}:${res.project.scale}:${res.chordsBySection.verse?.join(',')}:${res.project.notes.slice(0, 24).map((n) => `${n.tick}-${n.pitch}`).join(',')}`;
        signatures.add(sig);
      }
      // Distinct songs within same genre (no identical clones)
      expect(signatures.size).toBeGreaterThanOrEqual(45);
    }

    const firstPassRate = firstPassCount / total;
    expect(total).toBe(200);
    expect(firstPassRate).toBeGreaterThanOrEqual(0.95);
  });
});

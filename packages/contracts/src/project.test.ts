import { describe, expect, it } from 'vitest';
import {
  parseAndMigrateProject,
  PROJECT_SCHEMA_VERSION,
  ProjectLoadError,
  TRACK_SPECS,
} from './index.js';

function makeValidProject() {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: 'proj-1',
    title: 'T01 Siam Velvet',
    seed: 12345,
    bpm: 100,
    keyRoot: 'D',
    scale: 'minor' as const,
    detuneCents: 0,
    tuneDrumsWithSong: false,
    swingPercent: 55,
    genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
    masterMode: 'vocal_ready' as const,
    sections: [
      {
        id: 'sec-1',
        name: 'Intro',
        kind: 'intro' as const,
        startBar: 0,
        lengthBars: 8,
        activeTracks: [1, 2, 5, 9, 10],
        energyTarget: 0.45,
      },
    ],
    tracks: TRACK_SPECS.map((t) => ({
      trackIndex: t.index,
      presetId: `default-${t.id}`,
      volumeDb: 0,
      pan: 0,
      mute: false,
      solo: false,
      locked: false,
      phaseInvert: false,
      trimDb: 0,
      detuneCents: 0,
      microTimingMs: 0,
      sendA: 0.15,
      sendB: 0.05,
      width: 1,
    })),
    notes: [],
    createdAt: '2026-12-26T00:00:00Z',
    updatedAt: '2026-12-26T00:00:00Z',
  };
}

describe('ProjectV1 schema & migrations (ARC-12)', () => {
  it('parses a valid v1 project', () => {
    const raw = JSON.stringify(makeValidProject());
    const parsed = parseAndMigrateProject(raw);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.tracks).toHaveLength(16);
  });

  it('migrates schemaVersion 0 to v1', () => {
    const legacy = { ...makeValidProject(), schemaVersion: 0 } as Record<string, unknown>;
    delete legacy['masterMode'];
    const parsed = parseAndMigrateProject(legacy);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.masterMode).toBe('vocal_ready');
  });

  it('rejects malformed JSON with a readable Thai message', () => {
    expect(() => parseAndMigrateProject('{broken')).toThrow(ProjectLoadError);
    try {
      parseAndMigrateProject('{broken');
    } catch (err) {
      expect(err).toBeInstanceOf(ProjectLoadError);
      expect((err as ProjectLoadError).code).toBe('INVALID_JSON');
      expect((err as ProjectLoadError).userMessageTh.length).toBeGreaterThan(10);
    }
  });

  it('rejects unsupported future schemaVersion', () => {
    const future = { ...makeValidProject(), schemaVersion: 99 };
    expect(() => parseAndMigrateProject(future)).toThrow(ProjectLoadError);
  });
});

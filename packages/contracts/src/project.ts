import { z } from 'zod';

export const PROJECT_SCHEMA_VERSION = 1 as const;

export const GenreWeightsSchema = z.object({
  rnb: z.number().min(0).max(1),
  swag: z.number().min(0).max(1),
  gfunk: z.number().min(0).max(1),
  ballad: z.number().min(0).max(1),
});

export const NoteEventSchema = z.object({
  id: z.string().min(1),
  trackIndex: z.number().int().min(1).max(16),
  tick: z.number().int().min(0),
  durationTicks: z.number().int().min(1),
  pitch: z.number().int().min(0).max(127),
  velocity: z.number().int().min(1).max(127),
  microTimingMs: z.number().min(-40).max(40).default(0),
  fineTuneCents: z.number().min(-100).max(100).default(0),
  pan: z.number().min(-1).max(1).default(0),
  probability: z.number().min(0).max(1).default(1),
  ratchet: z.number().int().min(1).max(4).default(1),
});

export const SectionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(48),
  kind: z.enum(['intro', 'verse', 'pre', 'hook', 'bridge', 'final_hook', 'outro']),
  startBar: z.number().int().min(0),
  lengthBars: z.number().int().min(1).max(32),
  activeTracks: z.array(z.number().int().min(1).max(16)),
  energyTarget: z.number().min(0).max(1),
});

export const TrackMixSchema = z.object({
  trackIndex: z.number().int().min(1).max(16),
  presetId: z.string().min(1),
  volumeDb: z.number().min(-60).max(12).default(0),
  pan: z.number().min(-1).max(1).default(0),
  mute: z.boolean().default(false),
  solo: z.boolean().default(false),
  locked: z.boolean().default(false),
  phaseInvert: z.boolean().default(false),
  trimDb: z.number().min(-24).max(24).default(0),
  detuneCents: z.number().min(-100).max(100).default(0),
  microTimingMs: z.number().min(-40).max(40).default(0),
  sendA: z.number().min(0).max(1).default(0.15),
  sendB: z.number().min(0).max(1).default(0.05),
  width: z.number().min(0).max(2).default(1),
});

export const ProjectV1Schema = z.object({
  schemaVersion: z.literal(PROJECT_SCHEMA_VERSION),
  id: z.string().min(1),
  title: z.string().min(1).max(120),
  seed: z.number().int().min(0).max(0xffffffff),
  bpm: z.number().min(60).max(180),
  keyRoot: z.string().min(1).max(4),
  scale: z.enum(['major', 'minor', 'dorian']),
  detuneCents: z.number().min(-100).max(100),
  tuneDrumsWithSong: z.boolean().default(false),
  swingPercent: z.number().min(50).max(75),
  genreWeights: GenreWeightsSchema,
  masterMode: z.enum(['vocal_ready', 'loud_demo']).default('vocal_ready'),
  sections: z.array(SectionSchema).min(1),
  tracks: z.array(TrackMixSchema).length(16),
  notes: z.array(NoteEventSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ProjectV1 = z.infer<typeof ProjectV1Schema>;
export type NoteEvent = z.infer<typeof NoteEventSchema>;
export type Section = z.infer<typeof SectionSchema>;
export type TrackMix = z.infer<typeof TrackMixSchema>;

export class ProjectLoadError extends Error {
  readonly code: 'INVALID_JSON' | 'UNSUPPORTED_VERSION' | 'VALIDATION_FAILED';
  readonly userMessageTh: string;

  constructor(
    code: 'INVALID_JSON' | 'UNSUPPORTED_VERSION' | 'VALIDATION_FAILED',
    message: string,
    userMessageTh: string,
  ) {
    super(message);
    this.name = 'ProjectLoadError';
    this.code = code;
    this.userMessageTh = userMessageTh;
  }
}

/**
 * Validates and migrates raw JSON/unknown input into a ProjectV1 (ARC-12).
 * Never crashes silently; returns human-readable errors for corrupt files.
 */
export function parseAndMigrateProject(input: unknown): ProjectV1 {
  let obj: unknown = input;
  if (typeof input === 'string') {
    try {
      obj = JSON.parse(input) as unknown;
    } catch (err) {
      throw new ProjectLoadError(
        'INVALID_JSON',
        `Malformed JSON: ${err instanceof Error ? err.message : String(err)}`,
        'ไฟล์โปรเจกต์เสียหายหรือไม่ใช่ไฟล์ JSON ที่ถูกต้อง กรุณาตรวจสอบไฟล์แล้วลองใหม่',
      );
    }
  }

  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    throw new ProjectLoadError(
      'VALIDATION_FAILED',
      'Project root must be an object',
      'โครงสร้างไฟล์โปรเจกต์ไม่ถูกต้อง ไม่พบข้อมูลโปรเจกต์',
    );
  }

  const record = obj as Record<string, unknown>;
  const ver = record['schemaVersion'];

  // Example forward-migration hook from schemaVersion 0 (legacy draft) to 1
  if (ver === 0) {
    record['schemaVersion'] = 1;
    if (record['masterMode'] === undefined) {
      record['masterMode'] = 'vocal_ready';
    }
    if (record['tuneDrumsWithSong'] === undefined) {
      record['tuneDrumsWithSong'] = false;
    }
  } else if (typeof ver !== 'number' || ver > PROJECT_SCHEMA_VERSION || ver < 0) {
    throw new ProjectLoadError(
      'UNSUPPORTED_VERSION',
      `Unsupported schemaVersion: ${String(ver)}`,
      `ไม่รองรับไฟล์โปรเจกต์เวอร์ชัน ${String(ver)} (แอปรองรับถึงเวอร์ชัน ${PROJECT_SCHEMA_VERSION})`,
    );
  }

  const parsed = ProjectV1Schema.safeParse(record);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const pathStr = firstIssue ? firstIssue.path.join('.') : 'root';
    throw new ProjectLoadError(
      'VALIDATION_FAILED',
      `Validation failed at ${pathStr}: ${firstIssue?.message ?? 'unknown'}`,
      `ข้อมูลในไฟล์โปรเจกต์ไม่ครบหรือผิดรูปแบบ (ตำแหน่ง: ${pathStr})`,
    );
  }

  return parsed.data;
}

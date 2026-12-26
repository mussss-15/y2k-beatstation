import type { GenreId } from '@y2k/contracts';
import { DRUM_FILLS, SONG_TEMPLATES } from '@y2k/music-engine';

export interface GenreMeta {
  readonly id: GenreId;
  readonly nameEn: string;
  readonly nameTh: string;
  readonly defaultBpm: number;
  readonly bpmRange: readonly [number, number];
  readonly swingRange: readonly [number, number];
}

export const GENRE_CATALOG: readonly GenreMeta[] = [
  { id: 'rnb', nameEn: '2000s Thai/Classic R&B', nameTh: 'อาร์แอนด์บียุค 2000', defaultBpm: 100, bpmRange: [95, 106], swingRange: [52, 57] },
  { id: 'swag', nameEn: '2000s Swag', nameTh: 'สแวกยุค 2000', defaultBpm: 98, bpmRange: [90, 104], swingRange: [50, 54] },
  { id: 'gfunk', nameEn: 'West Coast G-Funk', nameTh: 'จี-ฟังก์ เวสต์โคสต์', defaultBpm: 94, bpmRange: [88, 98], swingRange: [56, 62] },
  { id: 'ballad', nameEn: '90s R&B Ballad', nameTh: 'บัลลาดยุค 90', defaultBpm: 88, bpmRange: [82, 96], swingRange: [50, 55] },
] as const;

export { SONG_TEMPLATES, DRUM_FILLS };
export * from './instruments.js';
export * from './drum-kits.js';
export * from './fx-presets.js';
export * from './song-renderer.js';

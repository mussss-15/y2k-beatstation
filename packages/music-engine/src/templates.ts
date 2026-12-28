/**
 * §9.5: All 12 canonical song templates (T01..T12) with exact keys, BPM, detune, swing,
 * chord progressions (verse/hook/bridge), and 2-bar 16-step drum grids.
 * Includes ADR-002 (T02 strings-led 90s ballad lead), REFERENCE_T01.md (T01 64-bar option),
 * and T12 Final Hook +1 semitone key lift option.
 */

import type { GenreId } from '@y2k/contracts';
import type { DrumPatternGrid } from './drums.js';
import type { ScaleMode } from './harmony.js';

export interface SongTemplateSpec {
  readonly id: string;
  readonly name: string;
  readonly nameTh: string;
  readonly genre: GenreId;
  readonly keyRoot: string;
  readonly scale: ScaleMode;
  readonly bpm: number;
  readonly detuneCents: number;
  readonly swingPercent: number;
  readonly verseChords: string;
  readonly hookChords: string;
  readonly bridgeChords: string;
  readonly drums: DrumPatternGrid;
  readonly leadStyleOverride?: 'ballad_strings' | 'airy_flute';
  readonly supportsShort64?: boolean;
  readonly supportsFinalHookKeyLift?: boolean;
}

export const SONG_TEMPLATES: readonly SongTemplateSpec[] = [
  {
    id: 'T01',
    name: 'Siam Velvet',
    nameTh: 'สยามเวลเวต',
    genre: 'rnb',
    keyRoot: 'D',
    scale: 'minor',
    bpm: 100,
    detuneCents: 0,
    swingPercent: 55,
    verseChords: 'Dm9 | Gm9 | C13 | Fmaj9 | Bbmaj7 | Em7b5 | A7b9 | Dm9',
    hookChords: 'Bbmaj9 | C13 | Am7 | Dm9 | Gm9 | C13 | Fmaj9 | A7#5',
    bridgeChords: 'Ebmaj9 | Ebmaj9 | Dm9 | A7b9',
    drums: {
      K: 'X..x..x...X..x..|X..x..x.x.X...x.',
      S: '....X.......X...|....X.......X..o',
      H: 'X.xox.x.X.xox.xo|X.xox.x.X.xoxoxo',
      R: '..o....x..o....x|..o....x..x..o.x',
    },
    leadStyleOverride: 'airy_flute',
    supportsShort64: true,
  },
  {
    id: 'T02',
    name: 'Skytrain 2003',
    nameTh: 'รถไฟฟ้า 2003',
    genre: 'rnb',
    keyRoot: 'F#',
    scale: 'major',
    bpm: 95,
    detuneCents: 0,
    swingPercent: 54,
    verseChords: 'Bmaj9 | A#m7 | G#m9 | C#9sus4',
    hookChords: 'Bmaj9 | C#/B | A#m7 | D#7b9 | G#m9 | C#13sus4 | F#maj9 | F#9',
    bridgeChords: 'Bm6 | Bm6 | A#m7 | C#9sus4',
    drums: {
      K: 'X.....x..xX.....|X.....x..xX..x..',
      S: '....X.......X...|....X..o....X...',
      H: 'x.x.x.x.x.x.x.x.|x.x.x.xox.x.x.xx',
      R: '...x..x...x..x..|...x..x...x..x..',
    },
    // ADR-002: User explicitly requested strings-led 90s ballad lead on T02
    leadStyleOverride: 'ballad_strings',
  },
  {
    id: 'T03',
    name: 'Riverside Promise',
    nameTh: 'สัญญาริมน้ำ',
    genre: 'rnb',
    keyRoot: 'Ab',
    scale: 'major',
    bpm: 104,
    detuneCents: -20,
    swingPercent: 57,
    verseChords: 'Dbmaj9 | Cm7 | Fm9 | Ebm9 Ab13',
    hookChords: 'Dbmaj9 | Eb/Db | Cm7 | F7b9 | Bbm9 | Eb9sus4 | Abmaj9 | Ab13',
    bridgeChords: 'Gbmaj9 | Gbmaj9 | Dbmaj9 | Eb9sus4',
    drums: {
      K: 'X..x......X..x..|X..x...x..X.....',
      S: '....X.......X...|....X.......X.o.',
      H: 'xoxoxoxoxoxoxoxo|xoxoxoxoxoxoxxxx',
      R: '......x..x..x...|......x..x....x.',
    },
  },
  {
    id: 'T04',
    name: 'Virginia Dust',
    nameTh: 'ฝุ่นเวอร์จิเนีย',
    genre: 'swag',
    keyRoot: 'F',
    scale: 'minor',
    bpm: 98,
    detuneCents: -50,
    swingPercent: 51,
    verseChords: 'Fm9 | Fm9 | Dbmaj7 | C7#9',
    hookChords: 'Dbmaj9 | Eb13 | Cm7 | Fm9 | Dbmaj9 | Eb13 | C7#9 | C7#9',
    bridgeChords: 'Gbmaj7 | Gbmaj7 | Fm9 | C7#9',
    drums: {
      K: 'X.....X...X.....|X..X......X..X..',
      S: '....X.......X...|....X.......X...',
      H: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.xxx.',
      R: 'x..x..x...x.x...|x..x..x...x.x...',
    },
  },
  {
    id: 'T05',
    name: 'Neon Clav',
    nameTh: 'นีออนคลาฟ',
    genre: 'swag',
    keyRoot: 'C#',
    scale: 'minor',
    bpm: 102,
    detuneCents: 0,
    swingPercent: 50,
    verseChords: 'C#m11 | C#m11 | Amaj7 | Amaj7',
    hookChords: 'F#m9 | G#7#9 | C#m9 | Amaj9',
    bridgeChords: 'Dmaj7 | Dmaj7 | C#m9 | G#7#9',
    drums: {
      K: 'X..X..X.........|X..X..X...X.X...',
      S: '....X.......X..o|....X..o....X...',
      H: '..x...x...x...x.|..x...x...x.x.x.',
      R: 'x.xx.x.xx.xx.x.x|x.xx.x.xx.xx.xxx',
    },
  },
  {
    id: 'T06',
    name: 'Bounce Theory',
    nameTh: 'ทฤษฎีเด้ง',
    genre: 'swag',
    keyRoot: 'C',
    scale: 'dorian',
    bpm: 92,
    detuneCents: -30,
    swingPercent: 53,
    verseChords: 'Cm9 | F13 | Cm9 | F13',
    hookChords: 'Abmaj7 | Bb13 | Cm9 | G7#9',
    bridgeChords: 'Ebmaj9 | Dm7 | Cm9 | F13',
    drums: {
      K: 'X.........XX....|X......X..XX....',
      S: '....X.......X...|....X.......X.oo',
      H: 'xoXoxoXoxoXoxoXo|xoXoxoXoxoXoxxXo',
      R: '..x..x....x..x..|..x..x....x..xx.',
    },
  },
  {
    id: 'T07',
    name: 'Crenshaw Sunset',
    nameTh: 'อาทิตย์ตกเครนชอว์',
    genre: 'gfunk',
    keyRoot: 'G',
    scale: 'minor',
    bpm: 94,
    detuneCents: 0,
    swingPercent: 59,
    verseChords: 'Gm9 | Cm9 | Gm9 | D7#9',
    hookChords: 'Ebmaj7 | F13 | Gm9 | Gm7/F | Ebmaj7 | F13 | D7#9 | D7b9',
    bridgeChords: 'Abmaj7 | Abmaj7 | Gm9 | D7#9',
    drums: {
      K: 'X......x..X.....|X..x...x..X..x..',
      S: '....X.......X...|....X.......X...',
      H: 'xoxoxoxoxoxoxoxo|xoxoxoxoxoxoxoxx',
      R: '....x.......x...|....x.......x.x.',
    },
  },
  {
    id: 'T08',
    name: 'Lowrider Thonburi',
    nameTh: 'โลว์ไรเดอร์ธนบุรี',
    genre: 'gfunk',
    keyRoot: 'E',
    scale: 'dorian',
    bpm: 90,
    detuneCents: 0,
    swingPercent: 61,
    verseChords: 'Em9 | A13 | Em9 | A13',
    hookChords: 'Cmaj7 | D13 | Em9 | B7#9',
    bridgeChords: 'Am9 | Bm7 | Cmaj9 | B7#9',
    drums: {
      K: 'X..x...x..x.....|X..x...x..x..x..',
      S: '....X.......X...|....X.......X..o',
      H: 'X.x.X.x.X.x.X.x.|X.x.X.x.X.xxX.x.',
      R: 'x..x..x...x.....|x..x..x...x..x..',
    },
  },
  {
    id: 'T09',
    name: 'Palm Boulevard',
    nameTh: 'ปาล์มบูเลอวาร์ด',
    genre: 'gfunk',
    keyRoot: 'Bb',
    scale: 'minor',
    bpm: 96,
    detuneCents: 15,
    swingPercent: 58,
    verseChords: 'Bbm9 | Ebm9 | Ab13 | Dbmaj9 | Gbmaj7 | Cm7b5 | F7b9 | Bbm9',
    hookChords: 'Gbmaj9 | Ab13 | Fm7 | Bbm9',
    bridgeChords: 'Bmaj7 | Bmaj7 | Bbm9 | F7b9',
    drums: {
      K: 'X.x....x..X.....|X.x....x..X.x...',
      S: '....X.......X...|....X.......X.o.',
      H: 'xoxxxoxxxoxxxoxx|xoxxxoxxxoxxxxxx',
      R: '....x..x....x...|....x..x....x.x.',
    },
  },
  {
    id: 'T10',
    name: 'Velvet Rain',
    nameTh: 'ฝนกำมะหยี่',
    genre: 'ballad',
    keyRoot: 'Eb',
    scale: 'major',
    bpm: 84,
    detuneCents: 0,
    swingPercent: 52,
    verseChords: 'Ebmaj9 | Gm7 | Abmaj9 | Abm6',
    hookChords: 'Abmaj9 | Bb/Ab | Gm7 | C7b9 | Fm9 | Bb13sus4 | Ebmaj9 | Eb9',
    bridgeChords: 'Bmaj7 | Dbadd9 | Ebmaj9 | Ebmaj9',
    drums: {
      K: 'X.........x.....|X......x..x.....',
      S: '....X.......X...|....X.......X...',
      H: 'x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.oo',
      R: '......o.......o.|......o...o...o.',
    },
  },
  {
    id: 'T11',
    name: 'Last Slow Dance',
    nameTh: 'เพลงช้าสุดท้าย',
    genre: 'ballad',
    keyRoot: 'B',
    scale: 'minor',
    bpm: 88,
    detuneCents: 0,
    swingPercent: 53,
    verseChords: 'Bm9 | Gmaj9 | D/F# | Em9 F#7b9',
    hookChords: 'Gmaj9 | A13 | F#m7 | Bm9 | Em9 | A13 | Dmaj9 | F#7b9',
    bridgeChords: 'Cmaj7 | Cmaj7 | Bm9 | F#7b9',
    drums: {
      K: 'X.......x.x.....|X.......x.....x.',
      S: '....X.......X...|....X.......X..o',
      H: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.xo',
      R: '..o...o...o...o.|..o...o...o..oo.',
    },
  },
  {
    id: 'T12',
    name: 'Candle Letter',
    nameTh: 'จดหมายแสงเทียน',
    genre: 'ballad',
    keyRoot: 'Db',
    scale: 'major',
    bpm: 92,
    detuneCents: -10,
    swingPercent: 54,
    verseChords: 'Dbmaj9 | Ab/C | Bbm9 | Abm9 Db13 | Gbmaj9 | Fm7 Bb7b9 | Ebm9 | Ab13sus4',
    hookChords: 'Gbmaj9 | Ab/Gb | Fm7 | Bb7b9 | Ebm9 | Ab13sus4 | Dbmaj9 | Db13',
    bridgeChords: 'Amaj7 | Badd9 | Dbmaj9 | Ab13sus4',
    drums: {
      K: 'X.....x...x.....|X.....x...x..x..',
      S: '....X.......X...|....X.......X.o.',
      H: 'xoxoxoxoxoxoxoxo|xoxoxoxoxoxoxoxo',
      R: '...o..o....o..o.|...o..o....o.oo.',
    },
    supportsFinalHookKeyLift: true,
  },
] as const;

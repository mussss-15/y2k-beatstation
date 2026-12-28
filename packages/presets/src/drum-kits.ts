import { ENGINE_KIND } from '@y2k/contracts';
import type { DspWasmInstance } from '@y2k/audio-engine';
import type { ColorSlotPreset, EqBandPreset, MacroHighlight } from './instruments.js';

export interface DrumKitPreset {
  readonly id: string;
  readonly nameEn: string;
  readonly nameTh: string;
  readonly tags: readonly string[];
  readonly noteRange: readonly [number, number];
  readonly highlightMacros: readonly [MacroHighlight, MacroHighlight, MacroHighlight, MacroHighlight];
  readonly descriptionTh: string;
  readonly descriptionEn: string;
  /** Macros 0..7 for ProDrumSynthEngine: kitId/7, tune, decay, punch, tone, drive, room, snap */
  readonly macros: readonly [number, number, number, number, number, number, number, number];
  readonly eq: readonly [EqBandPreset, EqBandPreset, EqBandPreset, EqBandPreset];
  readonly colorSlots: readonly ColorSlotPreset[];
  readonly width: number;
  readonly sendA: number;
  readonly outputTrimDb: number;
}

/**
 * 8 Y2K Drum Kit Presets (PRE-03), calibrated via 2-pass Sound Design Loop (PRE-07)
 * for -18.0 +- 0.5 LUFS loudness parity (PRE-06) and >= 3x acoustic separation (PRE-05).
 */
export const DRUM_KIT_PRESETS: readonly DrumKitPreset[] = [
  {
    id: 'kit_dry_va',
    nameEn: 'Dry VA',
    nameTh: 'กลองแห้งเวอร์จิเนีย',
    tags: ['swag', 'dry', 'punchy', 'neptunes'],
    noteRange: [36, 70],
    highlightMacros: [
      { index: 3, labelEn: 'Punch', labelTh: 'แรงกระแทก' },
      { index: 7, labelEn: 'Snap', labelTh: 'ความคมสแนร์' },
      { index: 2, labelEn: 'Tightness', labelTh: 'ความกระชับ' },
      { index: 4, labelEn: 'Tone', labelTh: 'โทนเสียง' },
    ],
    descriptionTh: 'กลองแห้งคมกระชับไร้ห้องก้อง สไตล์ Neptunes/Timbaland ยุค 2000',
    descriptionEn: 'Bone-dry Virginia-style punchy kit with razor-tight snare and rim.',
    macros: [0 / 7, 0.58, 0.06, 0.95, 0.72, 0.32, 0.0, 0.98],
    eq: [
      { freq: 75, gainDb: 2.0, q: 0.9 },
      { freq: 380, gainDb: -5.0, q: 1.2 },
      { freq: 3200, gainDb: 5.5, q: 1.2 },
      { freq: 10000, gainDb: 2.5, q: 0.7 },
    ],
    colorSlots: [{ slotIdx: 0, moduleId: 7, amount: 0.95 }],
    width: 0.55,
    sendA: 0.0,
    outputTrimDb: 2.2,
  },
  {
    id: 'kit_thai_radio_2003',
    nameEn: 'Thai Radio 2003',
    nameTh: 'กลองวิทยุไทย 2003',
    tags: ['rnb', 'thai', 'round', 'warm'],
    noteRange: [36, 70],
    highlightMacros: [
      { index: 3, labelEn: 'Kick Round', labelTh: 'กระเดื่องกลม' },
      { index: 7, labelEn: 'Clap Snap', labelTh: 'ตบมือชัด' },
      { index: 6, labelEn: 'Room', labelTh: 'ห้องอุ่น' },
      { index: 4, labelEn: 'Tone', labelTh: 'โทนอุ่น' },
    ],
    descriptionTh: 'กระเดื่องกลมแน่นคู่สแนร์ตบมืออุ่นใส สไตล์อาร์แอนด์บีไทยปี 2003',
    descriptionEn: 'Round warm kick and crisp snare-clap blend from 2003 Thai R&B radio.',
    macros: [1 / 7, 0.56, 0.42, 0.72, 0.68, 0.16, 0.30, 0.76],
    eq: [
      { freq: 68, gainDb: 2.0, q: 0.8 },
      { freq: 450, gainDb: -2.5, q: 1.0 },
      { freq: 4200, gainDb: 4.0, q: 1.0 },
      { freq: 10000, gainDb: 3.5, q: 0.7 },
    ],
    colorSlots: [{ slotIdx: 0, moduleId: 1, amount: 0.25 }],
    width: 0.85,
    sendA: 0.12,
    outputTrimDb: 0.6,
  },
  {
    id: 'kit_west_coast_thick',
    nameEn: 'West Coast Thick',
    nameTh: 'กลองเวสต์โคสต์หนาหนัก',
    tags: ['gfunk', 'thick', 'boom', '90s'],
    noteRange: [36, 70],
    highlightMacros: [
      { index: 1, labelEn: 'Tune', labelTh: 'จูนต่ำ' },
      { index: 3, labelEn: 'Thump', labelTh: 'แรงทุ้ม' },
      { index: 5, labelEn: 'Drive', labelTh: 'ความอิ่ม' },
      { index: 2, labelEn: 'Weight', labelTh: 'น้ำหนักหาง' },
    ],
    descriptionTh: 'กลองทุ้มหนาอิ่มจูนต่ำ สแนร์ตบหนักแบบ G-Funk แคลิฟอร์เนีย',
    descriptionEn: 'Low-tuned heavyweight West Coast kit with thick chesty kick and crack.',
    macros: [2 / 7, 0.14, 0.88, 0.92, 0.18, 0.86, 0.12, 0.66],
    eq: [
      { freq: 52, gainDb: 7.5, q: 0.9 },
      { freq: 200, gainDb: 4.0, q: 1.0 },
      { freq: 1800, gainDb: -1.5, q: 1.1 },
      { freq: 6000, gainDb: -8.0, q: 0.7 },
    ],
    colorSlots: [{ slotIdx: 0, moduleId: 1, amount: 0.88 }],
    width: 0.45,
    sendA: 0.06,
    outputTrimDb: -2.3,
  },
  {
    id: 'kit_velvet_ballad',
    nameEn: 'Velvet Ballad',
    nameTh: 'กลองบัลลาดกำมะหยี่',
    tags: ['ballad', 'soft', 'lush', '90s'],
    noteRange: [36, 70],
    highlightMacros: [
      { index: 6, labelEn: 'Room Air', labelTh: 'ห้องกว้าง' },
      { index: 2, labelEn: 'Decay', labelTh: 'หางยาว' },
      { index: 4, labelEn: 'Soft Tone', labelTh: 'โทนละมุน' },
      { index: 7, labelEn: 'Rim Soft', labelTh: 'ริมนุ่ม' },
    ],
    descriptionTh: 'กลองนุ่มลึกหางห้องกังวานละมุน เว้นพื้นที่ให้เสียงร้องเพลงช้า',
    descriptionEn: 'Soft velvety 90s ballad drums with warm room bloom and silky rim.',
    macros: [3 / 7, 0.40, 0.94, 0.32, 0.06, 0.03, 0.94, 0.18],
    eq: [
      { freq: 65, gainDb: 3.0, q: 0.7 },
      { freq: 360, gainDb: 2.5, q: 0.9 },
      { freq: 2400, gainDb: -7.5, q: 1.0 },
      { freq: 4800, gainDb: -11.0, q: 0.7 },
    ],
    colorSlots: [{ slotIdx: 0, moduleId: 5, amount: 0.55 }],
    width: 1.50,
    sendA: 0.68,
    outputTrimDb: 4.9,
  },
  {
    id: 'kit_dusty_12bit',
    nameEn: 'Dusty 12-bit',
    nameTh: 'กลองแซมเพลอร์ 12 บิต',
    tags: ['gfunk', 'rnb', 'sp1200', 'crunch'],
    noteRange: [36, 70],
    highlightMacros: [
      { index: 5, labelEn: 'Crunch', labelTh: 'ความหยาบ' },
      { index: 1, labelEn: 'Pitch', labelTh: 'จูนแซมเปิล' },
      { index: 4, labelEn: 'Tone', labelTh: 'ฟิลเตอร์' },
      { index: 3, labelEn: 'Punch', labelTh: 'แรงตบ' },
    ],
    descriptionTh: 'กลองหยาบอุ่นสไตล์แซมเพลอร์ 12-bit/26kHz เกรนชัดมีคาแร็กเตอร์',
    descriptionEn: 'Gritty 12-bit hardware sampler crunch with crusty mid-range attitude.',
    macros: [4 / 7, 0.38, 0.42, 0.80, 0.26, 0.88, 0.10, 0.60],
    eq: [
      { freq: 85, gainDb: 2.0, q: 0.8 },
      { freq: 1100, gainDb: 5.5, q: 1.4 },
      { freq: 3400, gainDb: -3.5, q: 1.0 },
      { freq: 6000, gainDb: -10.5, q: 0.8 },
    ],
    colorSlots: [
      { slotIdx: 0, moduleId: 4, amount: 0.68 },
      { slotIdx: 1, moduleId: 2, amount: 0.25 },
    ],
    width: 0.42,
    sendA: 0.06,
    outputTrimDb: 2.8,
  },
  {
    id: 'kit_bedroom_tape',
    nameEn: 'Bedroom Tape',
    nameTh: 'กลองเทปห้องนอน',
    tags: ['rnb', 'lofi', 'tape', 'warm'],
    noteRange: [36, 70],
    highlightMacros: [
      { index: 4, labelEn: 'Warmth', labelTh: 'ความอุ่น' },
      { index: 5, labelEn: 'Tape Sat', labelTh: 'อิ่มเทป' },
      { index: 6, labelEn: 'Room', labelTh: 'ห้องเล็ก' },
      { index: 2, labelEn: 'Decay', labelTh: 'หางเสียง' },
    ],
    descriptionTh: 'กลองอุ่นทึบผ่านเทปคาสเซ็ตและฟลัตเตอร์เบาๆ ให้ความรู้สึกโฮมสตูดิโอ',
    descriptionEn: 'Cozy tape-saturated bedroom drums with mellow rolled-off highs.',
    macros: [5 / 7, 0.54, 0.48, 0.44, 0.18, 0.58, 0.62, 0.34],
    eq: [
      { freq: 70, gainDb: -5.5, q: 0.8 },
      { freq: 620, gainDb: 6.0, q: 1.1 },
      { freq: 2400, gainDb: -5.5, q: 1.0 },
      { freq: 4500, gainDb: -10.0, q: 0.7 },
    ],
    colorSlots: [
      { slotIdx: 0, moduleId: 1, amount: 0.82 },
      { slotIdx: 1, moduleId: 3, amount: 0.85 },
    ],
    width: 1.15,
    sendA: 0.38,
    outputTrimDb: -0.6,
  },
  {
    id: 'kit_club_clap',
    nameEn: 'Club Clap',
    nameTh: 'กลองคลับสแนร์-แคลป',
    tags: ['swag', 'rnb', 'club', 'bright'],
    noteRange: [36, 70],
    highlightMacros: [
      { index: 7, labelEn: 'Clap Layer', labelTh: 'ชั้นตบมือ' },
      { index: 4, labelEn: 'Air', labelTh: 'ความใสไฮแฮต' },
      { index: 3, labelEn: 'Sub Kick', labelTh: 'แรงกระเดื่อง' },
      { index: 1, labelEn: 'Tune', labelTh: 'จูนเสียง' },
    ],
    descriptionTh: 'กลองคลับยุค 2000 สแนร์-แคลปกว้างคมชัดและไฮแฮตสว่างลอย',
    descriptionEn: 'Bright club-ready 2000s kit with wide layered claps and airy hats.',
    macros: [6 / 7, 0.64, 0.52, 0.90, 0.96, 0.40, 0.34, 0.98],
    eq: [
      { freq: 65, gainDb: 3.0, q: 0.9 },
      { freq: 500, gainDb: -3.5, q: 1.1 },
      { freq: 4800, gainDb: 6.0, q: 1.1 },
      { freq: 11500, gainDb: 7.0, q: 0.7 },
    ],
    colorSlots: [
      { slotIdx: 0, moduleId: 7, amount: 0.65 },
      { slotIdx: 1, moduleId: 5, amount: 0.55 },
    ],
    width: 1.50,
    sendA: 0.22,
    outputTrimDb: -2.3,
  },
  {
    id: 'kit_rim_and_wood',
    nameEn: 'Rim & Wood',
    nameTh: 'ริมช็อตและเครื่องเคาะไม้',
    tags: ['rnb', 'ballad', 'perc', 'organic'],
    noteRange: [36, 70],
    highlightMacros: [
      { index: 1, labelEn: 'Wood Pitch', labelTh: 'เสียงไม้' },
      { index: 7, labelEn: 'Rim Click', labelTh: 'ความคมริม' },
      { index: 2, labelEn: 'Short Decay', labelTh: 'ความสั้น' },
      { index: 6, labelEn: 'Ambience', labelTh: 'ห้องไม้' },
    ],
    descriptionTh: 'ชุดกลองเน้นริมช็อตและเพอร์คัสชันไม้ใสก้อง เหมาะกับท่อนเวิร์สโปร่งๆ',
    descriptionEn: 'Organic wood-focused rimshot and shaker kit tuned high and crisp.',
    macros: [7 / 7, 0.84, 0.24, 0.56, 0.86, 0.08, 0.42, 0.88],
    eq: [
      { freq: 85, gainDb: -6.0, q: 0.8 },
      { freq: 1100, gainDb: 6.5, q: 1.6 },
      { freq: 3800, gainDb: 4.5, q: 1.2 },
      { freq: 10000, gainDb: 2.0, q: 0.7 },
    ],
    colorSlots: [{ slotIdx: 0, moduleId: 6, amount: 0.32 }],
    width: 1.18,
    sendA: 0.28,
    outputTrimDb: 4.9,
  },
] as const;

const KIT_MAP = new Map<string, DrumKitPreset>(DRUM_KIT_PRESETS.map((k) => [k.id, k]));

export function getDrumKitPreset(id: string): DrumKitPreset {
  const fallback = DRUM_KIT_PRESETS[0];
  if (!fallback) throw new Error('DRUM_KIT_PRESETS empty');
  if (id === 'kit_rnb') return KIT_MAP.get('kit_thai_radio_2003') ?? fallback;
  if (id === 'kit_swag') return KIT_MAP.get('kit_dry_va') ?? fallback;
  if (id === 'kit_gfunk') return KIT_MAP.get('kit_west_coast_thick') ?? fallback;
  if (id === 'kit_ballad') return KIT_MAP.get('kit_velvet_ballad') ?? fallback;
  return KIT_MAP.get(id) ?? fallback;
}

export function applyDrumKitPresetToWasm(
  host: DspWasmInstance,
  trackIdx: number,
  kit: DrumKitPreset,
  seed: number,
  extraGainDb = 0,
  pan = 0,
): void {
  host.setTrackEngine(trackIdx, ENGINE_KIND.ProDrums, seed);
  for (let m = 0; m < 8; m += 1) {
    host.setTrackMacro(trackIdx, m, kit.macros[m] ?? 0.5);
  }
  for (let b = 0; b < 4; b += 1) {
    const band = kit.eq[b];
    if (band) host.setStripEq(trackIdx, b, band.freq, band.gainDb, band.q);
  }
  for (let s = 0; s < 4; s += 1) {
    host.setStripColor(trackIdx, s, 0, 0);
  }
  for (const slot of kit.colorSlots) {
    host.setStripColor(trackIdx, slot.slotIdx, slot.moduleId, slot.amount);
  }
  host.setStripMix(trackIdx, kit.outputTrimDb + extraGainDb, pan, kit.sendA, 0.0, kit.width, false, false);
}

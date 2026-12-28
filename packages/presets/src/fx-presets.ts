import type { ColorSlotPreset, EqBandPreset, MacroHighlight } from './instruments.js';

export interface ChannelFxPreset {
  readonly id: string;
  readonly nameEn: string;
  readonly nameTh: string;
  readonly tags: readonly string[];
  readonly noteRange: readonly [number, number];
  readonly highlightMacros: readonly [MacroHighlight, MacroHighlight, MacroHighlight, MacroHighlight];
  readonly descriptionTh: string;
  readonly descriptionEn: string;
  readonly eq: readonly [EqBandPreset, EqBandPreset, EqBandPreset, EqBandPreset];
  readonly comp: {
    readonly enabled: boolean;
    readonly thresholdDb: number;
    readonly ratio: number;
    readonly attackMs: number;
    readonly releaseMs: number;
  };
  readonly colorSlots: readonly ColorSlotPreset[];
  readonly sendA: number;
  readonly sendB: number;
  readonly width: number;
}

export interface MasterFxPreset {
  readonly id: string;
  readonly nameEn: string;
  readonly nameTh: string;
  readonly tags: readonly string[];
  readonly noteRange: readonly [number, number];
  readonly highlightMacros: readonly [MacroHighlight, MacroHighlight, MacroHighlight, MacroHighlight];
  readonly descriptionTh: string;
  readonly descriptionEn: string;
  readonly loudDemo: boolean;
  readonly makeupDb: number;
  readonly ceilingDbtp: number;
  readonly targetLufs: number;
  readonly reverbDecayS: number;
  readonly reverbDamp: number;
  readonly delayBeats: number;
  readonly delayFeedback: number;
}

const FX_MACROS: readonly [MacroHighlight, MacroHighlight, MacroHighlight, MacroHighlight] = [
  { index: 0, labelEn: 'Color', labelTh: 'สีสัน' },
  { index: 1, labelEn: 'Tone', labelTh: 'โทนเสียง' },
  { index: 2, labelEn: 'Glue', labelTh: 'ความแน่น' },
  { index: 3, labelEn: 'Space', labelTh: 'มิติห้อง' },
];

export const CHANNEL_FX_PRESETS: readonly ChannelFxPreset[] = [
  {
    id: 'fx_2000s_tape_warmth',
    nameEn: '2000s Tape Warmth',
    nameTh: 'อุ่นเทปยุค 2000',
    tags: ['rnb', 'tape', 'warm'],
    noteRange: [24, 96],
    highlightMacros: FX_MACROS,
    descriptionTh: 'เพิ่มฮาร์มอนิกเทปอุ่นและลบความบาดหูย่าน 3 kHz แบบมิกซ์อาร์แอนด์บี',
    descriptionEn: 'Warm 2000s tape saturation with silky 3 kHz vocal pocket dip.',
    eq: [
      { freq: 100, gainDb: 1.5, q: 0.7 },
      { freq: 380, gainDb: 1.0, q: 1.0 },
      { freq: 3000, gainDb: -2.0, q: 1.2 },
      { freq: 9500, gainDb: -1.5, q: 0.7 },
    ],
    comp: { enabled: true, thresholdDb: -14, ratio: 3.0, attackMs: 18, releaseMs: 110 },
    colorSlots: [{ slotIdx: 0, moduleId: 1, amount: 0.45 }],
    sendA: 0.18,
    sendB: 0.08,
    width: 1.05,
  },
  {
    id: 'fx_dry_va_punch',
    nameEn: 'Dry VA Punch',
    nameTh: 'ตอกแห้งเวอร์จิเนีย',
    tags: ['swag', 'dry', 'punch'],
    noteRange: [24, 96],
    highlightMacros: FX_MACROS,
    descriptionTh: 'เน้นหัวทรานเซียนต์คมแห้ง ตัดหางห้องออกหมดให้กรูฟเด้งชัด',
    descriptionEn: 'Dry transient-forward punch for crisp Virginia-style stabs and drums.',
    eq: [
      { freq: 110, gainDb: -1.0, q: 0.8 },
      { freq: 420, gainDb: -2.5, q: 1.3 },
      { freq: 2800, gainDb: 3.0, q: 1.1 },
      { freq: 9000, gainDb: 2.0, q: 0.7 },
    ],
    comp: { enabled: true, thresholdDb: -12, ratio: 4.5, attackMs: 25, releaseMs: 65 },
    colorSlots: [{ slotIdx: 0, moduleId: 7, amount: 0.72 }],
    sendA: 0.02,
    sendB: 0.0,
    width: 0.85,
  },
  {
    id: 'fx_west_coast_shine',
    nameEn: 'West Coast Shine',
    nameTh: 'ประกายเวสต์โคสต์',
    tags: ['gfunk', 'bright', 'wide'],
    noteRange: [36, 96],
    highlightMacros: FX_MACROS,
    descriptionTh: 'เปิดย่านใสและดีเลย์จังหวะประดับให้ลีดและคอร์ด G-Funk กว้างฉ่ำ',
    descriptionEn: 'Crisp high shelf and rhythmic delay tailored for G-Funk leads and keys.',
    eq: [
      { freq: 140, gainDb: -2.0, q: 0.7 },
      { freq: 900, gainDb: 1.0, q: 1.0 },
      { freq: 4200, gainDb: 3.5, q: 1.0 },
      { freq: 11000, gainDb: 3.0, q: 0.7 },
    ],
    comp: { enabled: true, thresholdDb: -16, ratio: 2.5, attackMs: 12, releaseMs: 90 },
    colorSlots: [{ slotIdx: 0, moduleId: 5, amount: 0.42 }],
    sendA: 0.24,
    sendB: 0.28,
    width: 1.30,
  },
  {
    id: 'fx_90s_velvet_strings',
    nameEn: '90s Velvet Strings',
    nameTh: 'ห้องสายกำมะหยี่ยุค 90',
    tags: ['ballad', 'strings', 'lush'],
    noteRange: [40, 96],
    highlightMacros: FX_MACROS,
    descriptionTh: 'เชนคอรัสและรีเวิร์บฮอลล์นุ่มสำหรับเครื่องสายและแพดบัลลาด',
    descriptionEn: 'Silky chorus and hall send chain for lush 90s ballad string beds.',
    eq: [
      { freq: 160, gainDb: -2.5, q: 0.7 },
      { freq: 520, gainDb: 1.5, q: 0.9 },
      { freq: 3200, gainDb: -1.5, q: 1.0 },
      { freq: 10000, gainDb: 2.0, q: 0.7 },
    ],
    comp: { enabled: true, thresholdDb: -18, ratio: 2.0, attackMs: 30, releaseMs: 180 },
    colorSlots: [{ slotIdx: 0, moduleId: 5, amount: 0.55 }],
    sendA: 0.52,
    sendB: 0.14,
    width: 1.35,
  },
  {
    id: 'fx_dusty_sampler',
    nameEn: 'Dusty Sampler',
    nameTh: 'แซมเพลอร์ฝุ่นวินเทจ',
    tags: ['lofi', 'gfunk', '12bit'],
    noteRange: [24, 96],
    highlightMacros: FX_MACROS,
    descriptionTh: 'ลดบิตแบบ 12-bit คู่เสียงไวนิลและโวว์ฟลัตเตอร์เพิ่มเกรนเก่า',
    descriptionEn: 'Vintage 12-bit grit with vinyl dust and subtle tape pitch drift.',
    eq: [
      { freq: 120, gainDb: 1.5, q: 0.8 },
      { freq: 900, gainDb: 2.5, q: 1.2 },
      { freq: 3600, gainDb: -2.5, q: 1.0 },
      { freq: 7500, gainDb: -5.5, q: 0.7 },
    ],
    comp: { enabled: true, thresholdDb: -14, ratio: 4.0, attackMs: 10, releaseMs: 80 },
    colorSlots: [
      { slotIdx: 0, moduleId: 4, amount: 0.65 },
      { slotIdx: 1, moduleId: 2, amount: 0.45 },
    ],
    sendA: 0.12,
    sendB: 0.08,
    width: 0.85,
  },
  {
    id: 'fx_wide_ep_chorus',
    nameEn: 'Wide EP Chorus',
    nameTh: 'คอรัสอีพีกว้าง',
    tags: ['rnb', 'ballad', 'chorus', 'ep'],
    noteRange: [40, 96],
    highlightMacros: FX_MACROS,
    descriptionTh: 'ขยายคอร์ดเปียโนไฟฟ้าให้กว้างโอบข้าง เว้นตรงกลางโล่งให้เสียงร้อง',
    descriptionEn: 'Wide stereo chorus + gentle phaser opening the center for lead vocals.',
    eq: [
      { freq: 130, gainDb: -1.5, q: 0.7 },
      { freq: 480, gainDb: -1.0, q: 1.0 },
      { freq: 2400, gainDb: 1.5, q: 1.0 },
      { freq: 9000, gainDb: 2.5, q: 0.7 },
    ],
    comp: { enabled: true, thresholdDb: -16, ratio: 2.2, attackMs: 22, releaseMs: 130 },
    colorSlots: [
      { slotIdx: 0, moduleId: 5, amount: 0.68 },
      { slotIdx: 1, moduleId: 6, amount: 0.28 },
    ],
    sendA: 0.30,
    sendB: 0.16,
    width: 1.45,
  },
  {
    id: 'fx_snare_plate',
    nameEn: 'Snare Plate',
    nameTh: 'เพลตสแนร์คมฉ่ำ',
    tags: ['rnb', 'ballad', 'snare', 'plate'],
    noteRange: [36, 72],
    highlightMacros: FX_MACROS,
    descriptionTh: 'ตบหัวสแนร์ให้พุ่งพร้อมส่งหางรีเวิร์บเพลตสว่างกระชับ',
    descriptionEn: 'Snappy snare transient enhancement paired with bright plate send.',
    eq: [
      { freq: 180, gainDb: 2.5, q: 1.2 },
      { freq: 600, gainDb: -3.0, q: 1.4 },
      { freq: 3600, gainDb: 3.5, q: 1.1 },
      { freq: 10000, gainDb: 2.5, q: 0.7 },
    ],
    comp: { enabled: true, thresholdDb: -12, ratio: 4.0, attackMs: 18, releaseMs: 75 },
    colorSlots: [{ slotIdx: 0, moduleId: 7, amount: 0.55 }],
    sendA: 0.42,
    sendB: 0.04,
    width: 1.0,
  },
  {
    id: 'fx_bass_glue',
    nameEn: 'Bass Glue',
    nameTh: 'กลูเบสแน่นโมโน',
    tags: ['bass', 'glue', 'mono'],
    noteRange: [24, 60],
    highlightMacros: FX_MACROS,
    descriptionTh: 'อัดเบสให้นิ่งเสมอกันทุกโน้ต คุมซับเป็นโมโนพร้อมฮาร์มอนิกเทปบางๆ',
    descriptionEn: 'Tight mono-locked bass compression with subtle tape saturation.',
    eq: [
      { freq: 65, gainDb: 2.0, q: 0.9 },
      { freq: 220, gainDb: -1.5, q: 1.1 },
      { freq: 950, gainDb: 2.0, q: 1.2 },
      { freq: 4500, gainDb: -4.0, q: 0.7 },
    ],
    comp: { enabled: true, thresholdDb: -15, ratio: 4.5, attackMs: 12, releaseMs: 95 },
    colorSlots: [{ slotIdx: 0, moduleId: 1, amount: 0.35 }],
    sendA: 0.0,
    sendB: 0.0,
    width: 0.0,
  },
] as const;

export const MASTER_FX_PRESETS: readonly MasterFxPreset[] = [
  {
    id: 'mst_vocal_ready_clean',
    nameEn: 'Vocal-Ready Clean',
    nameTh: 'มาสเตอร์คลีนพร้อมอัดร้อง',
    tags: ['vocal', 'clean', 'bandlab', 'default'],
    noteRange: [20, 108],
    highlightMacros: FX_MACROS,
    descriptionTh: 'เหลือเฮดรูมสะอาดที่ -12 LUFS True Peak -1 dBTP พร้อมเอาไปร้องทับใน BandLab',
    descriptionEn: 'Clean -12 LUFS master with generous dynamic headroom for vocal tracking.',
    loudDemo: false,
    makeupDb: 2.0,
    ceilingDbtp: -1.0,
    targetLufs: -12.0,
    reverbDecayS: 1.35,
    reverbDamp: 0.42,
    delayBeats: 0.75,
    delayFeedback: 0.28,
  },
  {
    id: 'mst_thai_radio_rnb',
    nameEn: 'Thai Radio R&B',
    nameTh: 'มาสเตอร์อาร์แอนด์บีวิทยุไทย',
    tags: ['rnb', 'thai', 'radio', 'warm'],
    noteRange: [20, 108],
    highlightMacros: FX_MACROS,
    descriptionTh: 'อุ่นแน่นกำลังดีที่ -11 LUFS บาลานซ์กลางใสเหมาะกับอาร์แอนด์บียุค 2000',
    descriptionEn: 'Warm balanced -11 LUFS master tuned for 2000s Thai R&B playback.',
    loudDemo: true,
    makeupDb: 6.2,
    ceilingDbtp: -1.0,
    targetLufs: -11.0,
    reverbDecayS: 1.45,
    reverbDamp: 0.45,
    delayBeats: 0.75,
    delayFeedback: 0.30,
  },
  {
    id: 'mst_va_dry_loud',
    nameEn: 'VA Dry Loud',
    nameTh: 'มาสเตอร์แห้งพุ่งดัง',
    tags: ['swag', 'loud', 'dry', 'punch'],
    noteRange: [20, 108],
    highlightMacros: FX_MACROS,
    descriptionTh: 'มาสเตอร์พุ่งแน่นระดับ -9.5 LUFS หางห้องสั้นกระชับสำหรับแนว Swag',
    descriptionEn: 'Punchy -9.5 LUFS dry master with tight short room ambiance.',
    loudDemo: true,
    makeupDb: 11.5,
    ceilingDbtp: -1.0,
    targetLufs: -9.5,
    reverbDecayS: 0.75,
    reverbDamp: 0.55,
    delayBeats: 0.50,
    delayFeedback: 0.18,
  },
  {
    id: 'mst_west_coast_wide',
    nameEn: 'West Coast Wide',
    nameTh: 'มาสเตอร์เวสต์โคสต์กว้าง',
    tags: ['gfunk', 'wide', 'thick'],
    noteRange: [20, 108],
    highlightMacros: FX_MACROS,
    descriptionTh: 'ซับหนาด้านล่างและมิติกว้างด้านบนระดับ -10 LUFS สไตล์ G-Funk',
    descriptionEn: 'Heavy low-end and wide top-end -10 LUFS master for West Coast bounce.',
    loudDemo: true,
    makeupDb: 9.8,
    ceilingDbtp: -1.0,
    targetLufs: -10.0,
    reverbDecayS: 1.25,
    reverbDamp: 0.38,
    delayBeats: 0.75,
    delayFeedback: 0.34,
  },
  {
    id: 'mst_ballad_air',
    nameEn: 'Ballad Air',
    nameTh: 'มาสเตอร์บัลลาดโปร่งละมุน',
    tags: ['ballad', 'dynamic', 'air', 'lush'],
    noteRange: [20, 108],
    highlightMacros: FX_MACROS,
    descriptionTh: 'รักษาไดนามิกนุ่มลึกที่ -12.5 LUFS พร้อมรีเวิร์บฮอลล์ยาวละมุน',
    descriptionEn: 'Dynamic -12.5 LUFS ballad master with spacious velvet hall decay.',
    loudDemo: false,
    makeupDb: 3.4,
    ceilingDbtp: -1.0,
    targetLufs: -12.5,
    reverbDecayS: 2.40,
    reverbDamp: 0.32,
    delayBeats: 1.0,
    delayFeedback: 0.26,
  },
  {
    id: 'mst_tape_night',
    nameEn: 'Tape Night',
    nameTh: 'มาสเตอร์เทปกลางคืน',
    tags: ['rnb', 'tape', 'warm', 'night'],
    noteRange: [20, 108],
    highlightMacros: FX_MACROS,
    descriptionTh: 'โทนเทปอุ่นผ่อนคลายยามดึก ลดความจ้าของย่านแหลมลงเล็กน้อย',
    descriptionEn: 'Warm late-night tape master with mellow highs and rounded transients.',
    loudDemo: false,
    makeupDb: 2.5,
    ceilingDbtp: -1.0,
    targetLufs: -11.5,
    reverbDecayS: 1.75,
    reverbDamp: 0.58,
    delayBeats: 0.75,
    delayFeedback: 0.32,
  },
  {
    id: 'mst_mpc_crunch',
    nameEn: 'MPC Crunch',
    nameTh: 'มาสเตอร์เกรน MPC',
    tags: ['gfunk', 'swag', 'mpc', 'crunch'],
    noteRange: [20, 108],
    highlightMacros: FX_MACROS,
    descriptionTh: 'บีบอัดแน่นสไตล์ฮาร์ดแวร์ยุค 90 เด้งติดมือที่ -10 LUFS',
    descriptionEn: 'Gluey hardware-sampler master pumping around -10 LUFS.',
    loudDemo: true,
    makeupDb: 4.2,
    ceilingDbtp: -1.0,
    targetLufs: -10.0,
    reverbDecayS: 0.95,
    reverbDamp: 0.62,
    delayBeats: 0.50,
    delayFeedback: 0.22,
  },
  {
    id: 'mst_phone_speaker_check',
    nameEn: 'Phone Speaker Check',
    nameTh: 'เช็กลำโพงมือถือ',
    tags: ['utility', 'check', 'mono', 'phone'],
    noteRange: [45, 96],
    highlightMacros: FX_MACROS,
    descriptionTh: 'จำลองโทนฟังผ่านลำโพงมือถือเพื่อเช็กบาลานซ์เสียงกลางและเบส',
    descriptionEn: 'Reference translation check highlighting midrange balance for phone speakers.',
    loudDemo: false,
    makeupDb: 1.0,
    ceilingDbtp: -1.0,
    targetLufs: -13.0,
    reverbDecayS: 0.85,
    reverbDamp: 0.65,
    delayBeats: 0.50,
    delayFeedback: 0.15,
  },
] as const;

export function getMasterPresetForGenre(genre: 'rnb' | 'swag' | 'gfunk' | 'ballad'): MasterFxPreset {
  const idx = genre === 'swag' ? 2 : genre === 'gfunk' ? 3 : genre === 'ballad' ? 4 : 1;
  const preset = MASTER_FX_PRESETS[idx] ?? MASTER_FX_PRESETS[0];
  if (!preset) throw new Error('MASTER_FX_PRESETS empty');
  return preset;
}

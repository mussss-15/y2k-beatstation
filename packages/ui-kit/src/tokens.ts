/**
 * "Kati & Lukchup" Design System Tokens & WCAG Contrast Math (§10.2, UI-01, UI-02).
 * Zero hard-coded colors in components — everything resolves via CSS variables defined in theme.css.
 */

export const KATI_TOKENS = {
  kati0: '#FFFDF7',
  kati50: '#FFF8EA',
  kati100: '#FBF0DA',
  kati200: '#F3E3C3',
  ink900: '#2B1E3F',
  ink700: '#4A3B63',
  ink500: '#6B5C82',
} as const;

/** Optional Mangosteen Night theme (UI-02); default is always Kati cream. */
export const MANGOSTEEN_NIGHT_TOKENS = {
  kati0: '#2B1E3B',
  kati50: '#1D1428',
  kati100: '#261B35',
  kati200: '#3E2D55',
  ink900: '#FFF8EA',
  ink700: '#DFD2F0',
  ink500: '#BCA9D6',
} as const;

export type LukchupColorKey =
  | 'daeng'
  | 'som'
  | 'chayen'
  | 'fakthong'
  | 'baitoey'
  | 'mint'
  | 'talay'
  | 'fa'
  | 'anchan'
  | 'chomphu'
  | 'pueak'
  | 'bua';

export interface LukchupSwatch {
  readonly key: LukchupColorKey;
  readonly fill: string;
  readonly deep: string;
  readonly labelTh: string;
}

export const LUKCHUP_TOKENS: Record<LukchupColorKey, LukchupSwatch> = {
  daeng: { key: 'daeng', fill: '#FF6B5E', deep: '#C22F2A', labelTh: 'แดง' },
  som: { key: 'som', fill: '#FF9142', deep: '#B04A00', labelTh: 'ส้ม' },
  chayen: { key: 'chayen', fill: '#FFB02E', deep: '#8F5A00', labelTh: 'ชาเย็น' },
  fakthong: { key: 'fakthong', fill: '#FFD43B', deep: '#7A6000', labelTh: 'ฟักทอง' },
  baitoey: { key: 'baitoey', fill: '#8FD14F', deep: '#3F7A12', labelTh: 'ใบเตย' },
  mint: { key: 'mint', fill: '#3FCF9B', deep: '#0B7A56', labelTh: 'มิ้นต์' },
  talay: { key: 'talay', fill: '#2FC4C9', deep: '#0B7378', labelTh: 'ทะเล' },
  fa: { key: 'fa', fill: '#4DB4FF', deep: '#0B66AD', labelTh: 'ฟ้า' },
  anchan: { key: 'anchan', fill: '#7C8CFF', deep: '#3F4BC4', labelTh: 'อัญชัน' },
  chomphu: { key: 'chomphu', fill: '#FF8AC6', deep: '#B82E7E', labelTh: 'ชมพู' },
  pueak: { key: 'pueak', fill: '#B18CFF', deep: '#6E3FCB', labelTh: 'เผือก' },
  bua: { key: 'bua', fill: '#F56BA0', deep: '#B3265F', labelTh: 'บัว' },
} as const;

export interface TrackVisualMeta {
  readonly trackIndex: number; // 1..16
  readonly color: LukchupColorKey;
  readonly striped: boolean; // true for tracks 13..16 that share Lukchup hues (§10.2)
  readonly shortTh: string;
  readonly shortEn: string;
}

export const TRACK_VISUALS: readonly TrackVisualMeta[] = [
  { trackIndex: 1, color: 'daeng', striped: false, shortTh: 'กระเดื่อง', shortEn: 'Kick' },
  { trackIndex: 2, color: 'som', striped: false, shortTh: 'สแนร์', shortEn: 'Snare' },
  { trackIndex: 3, color: 'chayen', striped: false, shortTh: 'ตบมือ', shortEn: 'Clap' },
  { trackIndex: 4, color: 'fakthong', striped: false, shortTh: 'ริม', shortEn: 'Rim' },
  { trackIndex: 5, color: 'baitoey', striped: false, shortTh: 'แฮตปิด', shortEn: 'CH' },
  { trackIndex: 6, color: 'mint', striped: false, shortTh: 'แฮตเปิด', shortEn: 'OH' },
  { trackIndex: 7, color: 'talay', striped: false, shortTh: 'เชคเกอร์', shortEn: 'Shaker' },
  { trackIndex: 8, color: 'fa', striped: false, shortTh: 'เอฟเฟกต์', shortEn: 'FX' },
  { trackIndex: 9, color: 'anchan', striped: false, shortTh: 'เบส', shortEn: 'Bass' },
  { trackIndex: 10, color: 'chomphu', striped: false, shortTh: 'คอร์ด', shortEn: 'Chords' },
  { trackIndex: 11, color: 'pueak', striped: false, shortTh: 'ปลั๊ก', shortEn: 'Pluck' },
  { trackIndex: 12, color: 'bua', striped: false, shortTh: 'ลีด', shortEn: 'Lead' },
  { trackIndex: 13, color: 'mint', striped: true, shortTh: 'สาย/แพด', shortEn: 'Strings' },
  { trackIndex: 14, color: 'fa', striped: true, shortTh: 'อาร์ป', shortEn: 'Arp' },
  { trackIndex: 15, color: 'chayen', striped: true, shortTh: 'เทกซ์เจอร์', shortEn: 'Texture' },
  { trackIndex: 16, color: 'daeng', striped: true, shortTh: 'เสริม', shortEn: 'Extra' },
] as const;

export function getTrackVisual(trackIndex: number): TrackVisualMeta {
  const v = TRACK_VISUALS[Math.max(0, Math.min(15, trackIndex - 1))] ?? TRACK_VISUALS[0];
  if (!v) throw new Error('TRACK_VISUALS empty');
  return v;
}

/** Parses #RRGGBB hex into [r, g, b] in 0..255. */
export function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG 2.1 relative luminance (0..1). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.1 contrast ratio (1..21). */
export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

export type GenreId = 'rnb' | 'swag' | 'gfunk' | 'ballad';

export type TrackRole =
  | 'kick'
  | 'snare'
  | 'clap'
  | 'rim'
  | 'closed_hat'
  | 'open_hat'
  | 'shaker'
  | 'fx'
  | 'bass'
  | 'chords'
  | 'pluck'
  | 'lead'
  | 'strings'
  | 'arp'
  | 'texture'
  | 'sampler';

export type LukchupColorToken =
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

export interface TrackSpec {
  readonly index: number;
  readonly id: TrackRole;
  readonly nameEn: string;
  readonly nameTh: string;
  readonly bus: 'drums' | 'bass' | 'music';
  readonly color: LukchupColorToken;
  readonly striped: boolean;
  readonly icon: string;
}

export const TRACK_SPECS: readonly TrackSpec[] = [
  { index: 1, id: 'kick', nameEn: 'Kick', nameTh: 'คิก', bus: 'drums', color: 'daeng', striped: false, icon: 'kick' },
  { index: 2, id: 'snare', nameEn: 'Snare', nameTh: 'สแนร์', bus: 'drums', color: 'som', striped: false, icon: 'snare' },
  { index: 3, id: 'clap', nameEn: 'Clap', nameTh: 'แคลป', bus: 'drums', color: 'chayen', striped: false, icon: 'clap' },
  { index: 4, id: 'rim', nameEn: 'Rim/Clave', nameTh: 'ริม/คลาเว', bus: 'drums', color: 'fakthong', striped: false, icon: 'rim' },
  { index: 5, id: 'closed_hat', nameEn: 'Closed Hat', nameTh: 'ไฮแฮตปิด', bus: 'drums', color: 'baitoey', striped: false, icon: 'hat-c' },
  { index: 6, id: 'open_hat', nameEn: 'Open Hat', nameTh: 'ไฮแฮตเปิด', bus: 'drums', color: 'mint', striped: false, icon: 'hat-o' },
  { index: 7, id: 'shaker', nameEn: 'Shaker/Perc', nameTh: 'เชคเกอร์', bus: 'drums', color: 'talay', striped: false, icon: 'shaker' },
  { index: 8, id: 'fx', nameEn: 'FX/Riser', nameTh: 'เอฟเฟกต์', bus: 'drums', color: 'fa', striped: false, icon: 'fx' },
  { index: 9, id: 'bass', nameEn: 'Bass', nameTh: 'เบส', bus: 'bass', color: 'anchan', striped: false, icon: 'bass' },
  { index: 10, id: 'chords', nameEn: 'Main Chords', nameTh: 'คอร์ดหลัก', bus: 'music', color: 'chomphu', striped: false, icon: 'keys' },
  { index: 11, id: 'pluck', nameEn: 'Counter/Pluck', nameTh: 'พลัค/คลาฟ', bus: 'music', color: 'pueak', striped: false, icon: 'pluck' },
  { index: 12, id: 'lead', nameEn: 'Lead', nameTh: 'ลีด', bus: 'music', color: 'bua', striped: false, icon: 'lead' },
  { index: 13, id: 'strings', nameEn: 'Strings/Pad', nameTh: 'สตริง/แพด', bus: 'music', color: 'mint', striped: true, icon: 'strings' },
  { index: 14, id: 'arp', nameEn: 'Arp/Bell', nameTh: 'อาร์ป/เบลล์', bus: 'music', color: 'fa', striped: true, icon: 'bell' },
  { index: 15, id: 'texture', nameEn: 'Vocal Chop/Texture', nameTh: 'เทกซ์เจอร์', bus: 'music', color: 'chayen', striped: true, icon: 'vox' },
  { index: 16, id: 'sampler', nameEn: 'Extra Sampler', nameTh: 'แซมเพลอร์', bus: 'music', color: 'daeng', striped: true, icon: 'sampler' },
] as const;

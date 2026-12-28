import { useMemo, useState } from 'react';
import { Button, BottomSheet } from '@y2k/ui-kit';

export interface HelpSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

interface HelpTopic {
  readonly id: string;
  readonly category: 'เริ่มต้น' | 'ปุ่มหมุน' | 'ส่งออก' | 'มือถือ';
  readonly title: string;
  readonly body: string;
}

const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: 'start-5min',
    category: 'เริ่มต้น',
    title: 'ทำบีทแรกให้เสร็จใน 5 นาที',
    body: 'เลือกแนวเพลงที่หน้าแรก หรือจิ้มเทมเพลตที่ถูกใจ (T01–T12) พอกดปุ่มเล่น บีทจะดังทันที จากนั้นเลื่อนสไลเดอร์ความแน่น อารมณ์ สวิง หรือความอุ่นในหน้า บีท ถ้าอยากได้แบบใหม่แต่คุมคีย์เดิม ให้กดสุ่มใหม่ได้เลย',
  },
  {
    id: 'arr-64-88',
    category: 'เริ่มต้น',
    title: 'สลับโครง 88 ห้อง กับ 64 ห้อง (T01)',
    body: 'ในหน้า บีท หรือ ท่อนเพลง ของเทมเพลต T01 Siam Velvet กดสลับระหว่างโครงเต็ม 88 ห้อง (มี Bridge) กับโครงกระชับ 64 ห้อง (Intro → Verse → Pre → Hook → Verse → Pre → Hook → Final Hook จบ hard cut) ได้ทันทีโดยไม่หลุดจังหวะ',
  },
  {
    id: 'knob-feel',
    category: 'ปุ่มหมุน',
    title: 'สไลเดอร์หลัก: หมุนแล้วได้ยินอะไร',
    body: 'ความแน่น (Energy) เพิ่มเลเยอร์และแรงตีกลอง | อารมณ์ (Mood) พาคอร์ดไปทางหม่นหรือสว่างขึ้น | สวิง (Swing) ดึงจังหวะที่สองให้โยกช้าแบบยุค 2000 | ความอุ่น (Warmth) เติมเนื้อเทปกับความหนา | ความเก่า (Vintage) พาโทนไปฝั่งซาวด์ 12-bit/เทป | ช่องว่างเสียงร้อง (Vocal Space) เว้นย่านกลาง 1–3.5 kHz ให้ร้องทับง่าย',
  },
  {
    id: 'knob-mix',
    category: 'ปุ่มหมุน',
    title: 'หน้ามิกซ์: ฟาเดอร์ แพน Send A/B และ Mix Doctor',
    body: 'ฟาเดอร์ปรับความดังแทร็ก (-60 ถึง +12 dB) | แพนวางตำแหน่งซ้าย-ขวา (กิ๊กกับเบสควรอยู่กลาง) | Send A ส่งเข้า Reverb ให้เสียงมีห้องลึก | Send B ส่งเข้า Delay ซิงก์จังหวะ 1/8 dotted | กด Mix Doctor ให้ช่วยเช็กย่านเบสบวมหรือเฟสกวนกัน พร้อมปุ่มแก้ทีละข้อ',
  },
  {
    id: 'tuning-cents',
    category: 'ปุ่มหมุน',
    title: 'จูนเพลงเป็นเซนต์ (-50c, 432 Hz, 444 Hz)',
    body: 'หน้า บีท เลือกจูนทั้งเพลงได้ตั้งแต่ -50 ถึง +50 เซนต์ (ค่าตั้งต้นไม่จูนกลองเพื่อเก็บความแน่นไว้) เวลาส่งออก MIDI แอปจะเขียน RPN Fine Tuning ลงไฟล์ให้อัตโนมัติ',
  },
  {
    id: 'export-bandlab',
    category: 'ส่งออก',
    title: 'ส่งออกเข้า BandLab (iOS / Android / Web)',
    body: 'กดปุ่ม ส่งออก มุมบนขวา เลือกชุด BandLab Stems ZIP จะได้ไฟล์ WAV 48 kHz 24-bit ครบทั้ง Master, Stem 16 แทร็ก (พร้อมตัวเลือก Wet/Dry), MIDI และ Production_Sheet.html พอดาวน์โหลดเสร็จ แตก ZIP ในแอป Files แล้วลากไฟล์เข้า BandLab ได้เลย (เลือกโหมด Vocal-Ready -14 LUFS ถ้านำไปร้องทับ)',
  },
  {
    id: 'ref-analyzer',
    category: 'ส่งออก',
    title: 'วิเคราะห์เพลงอ้างอิงในเครื่อง 100%',
    body: 'ไปที่หน้า ฟัง แล้วเลือกไฟล์เสียงจากเครื่อง ตัววิเคราะห์ทำงานใน Web Worker ไม่ส่งไฟล์ออกเน็ต ค่าที่ได้ (BPM, คีย์ 3 อันดับ, จูน, สมดุล 5 ย่าน) เป็นค่าประมาณทั้งหมด พอกด ใช้ DNA กับบีทใหม่ ระบบจะแต่งทำนองใหม่ทั้งหมดโดยไม่ลอกเมโลดี้เดิม',
  },
  {
    id: 'ios-audio',
    category: 'มือถือ',
    title: 'ข้อจำกัดเสียงบน iPhone / Safari',
    body: 'ถ้าสวิตช์ข้างเครื่องปิดเสียงอยู่ Safari อาจเงียบ ให้เปิดสวิตช์เสียงและกดเล่นอีกครั้ง พอล็อกหน้าจอหรือสลับแอปไปนานๆ iOS จะพัก AudioContext เอง พอกลับมาที่หน้าจอ แอปจะกู้เสียงและคืนตำแหน่งห้องเพลงให้อัตโนมัติ',
  },
  {
    id: 'shortcuts',
    category: 'มือถือ',
    title: 'คีย์ลัดเดสก์ท็อปและโหมด Pro',
    body: 'Space เล่น/หยุด | Ctrl/Cmd+Z เลิกทำ | Ctrl/Cmd+K เปิด Command Palette | แถวปุ่ม A–K เล่นโน้ตเปียโนลองเสียงสด | กดสลับ โหมด Pro ด้านบนเพื่อเปิดฟีเจอร์แต่งละเอียดครบทุกแทร็ก',
  },
];

/**
 * DOC-03: Searchable In-App Thai Help & "หมุนแล้วได้ยินอะไร" Guide Sheet.
 */
export function HelpSheet({ open, onClose }: HelpSheetProps) {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<'ทั้งหมด' | HelpTopic['category']>('ทั้งหมด');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HELP_TOPICS.filter((item) => {
      if (cat !== 'ทั้งหมด' && item.category !== cat) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.body.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [query, cat]);

  return (
    <BottomSheet open={open} onClose={onClose} title="คู่มือในแอป — หมุนแล้วได้ยินอะไร">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <input
          type="search"
          data-testid="help-search-input"
          aria-label="ค้นหาคู่มือในแอป"
          placeholder="ค้นหา เช่น BandLab, สวิง, 64 ห้อง, iPhone, จูน..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{
            width: '100%',
            minHeight: 44,
            padding: '0 12px',
            borderRadius: 'var(--radius-sm)',
            border: '1.5px solid var(--kati-200)',
            backgroundColor: 'var(--kati-50)',
            color: 'var(--ink-900)',
            fontFamily: 'var(--font-sans)',
            fontSize: 14,
          }}
        />

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(['ทั้งหมด', 'เริ่มต้น', 'ปุ่มหมุน', 'ส่งออก', 'มือถือ'] as const).map((c) => (
            <Button
              key={c}
              pill
              color={cat === c ? 'anchan' : undefined}
              onClick={() => setCat(c)}
            >
              {c}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filtered.map((item) => (
            <article key={item.id} className="yk-band" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 14 }}>{item.title}</strong>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-pill)',
                    backgroundColor: 'var(--kati-50)',
                    border: '1px solid var(--kati-200)',
                  }}
                >
                  {item.category}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: 'var(--ink-700)' }}>
                {item.body}
              </p>
            </article>
          ))}
          {filtered.length === 0 && (
            <div className="yk-band" style={{ fontSize: 13, color: 'var(--ink-700)' }}>
              ไม่พบหัวข้อที่ตรงกับ "{query}" ลองค้นด้วยคำสั้นลง เช่น บีท มิกซ์ หรือ WAV
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}

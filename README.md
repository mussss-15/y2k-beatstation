# y2k-beatstation

สตูดิโอทำบีทสไตล์ปี 2000 บนเว็บที่ทำงานในเครื่องทั้งหมดโดยไม่ต้องต่อเซิร์ฟเวอร์ สร้างมาสำหรับเปิดทำบีทบนมือถือหรือคอม แล้วส่งออกไฟล์ WAV 48 kHz 24-bit แยกแทร็ก (Stems) พร้อม MIDI และชีทโน้ตไปร้องทับใน BandLab ได้ทันที

- ลิงก์ใช้งานจริง (GitHub Pages): https://mussss-15.github.io/y2k-beatstation/
- คู่มือภาษาไทยแบบละเอียด: [`docs/USER_GUIDE_TH.md`](docs/USER_GUIDE_TH.md)
- รายงานตรวจคุณภาพเสียงอัตโนมัติ: [`docs/AUDIO_QA_REPORT.md`](docs/AUDIO_QA_REPORT.md)
- รายงานความเร็วและขนาดบันเดิล: [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md)
- ตารางเช็กสิทธิ์สัญญาอนุญาต: [`docs/LICENSES.md`](docs/LICENSES.md)

## สิ่งที่ทำได้ในเวอร์ชันนี้

- **4 แนวเพลงยุค 2000 พร้อม 12 เทมเพลตตั้งต้น** — R&B 2000s (`T01` มีทั้งโครง 88 ห้องและโครงสั้น 64 ห้อง, `T02` ใช้สตริงส์นำแบบบัลลาดยุค 90s), Swag / Hip-Hop, West Coast G-Funk และ 90s Ballad
- **เอ็นจินเสียง Rust/WASM ทำงานในเครื่อง** — ซินธ์ 6 เครื่อง (Electric Piano, 808/Sub Bass, G-Funk Lead, Neptunes Pluck/Clav, Ballad Strings/Pad, Pro Drum Synth) พร้อมมิกเซอร์ 16 แทร็ก, มาสเตอร์บัส BS.1770 LUFS และตัวปรับจูนละเอียดแบบเซนต์ (`-50c` ถึง `+50c`)
- **แซมเพลอร์ในตัว** — โหลดไฟล์ `.sf2` (SoundFont 2.04) และ `.wav` ของคุณเองได้ ตัดสไลซ์เป็นช็อปเปอร์ ปรับสปีด/พิตช์ด้วย WSOLA หรือ Phase Vocoder และจำลองโทนเครื่องยุค 12-bit/SP-1200 ได้ด้วย
- **ตัววิเคราะห์เพลงอ้างอิงแบบออฟไลน์** — โยนไฟล์เสียงเข้าเว็บเวิร์กเกอร์ในเครื่องเพื่อประเมิน BPM, คีย์, ค่าจูน และเคิร์ฟพลังเพลง แล้วส่งเฉพาะโครง DNA ไปตั้งบีทใหม่โดยไม่คัดลอกโน้ตเพลงเดิม
- **ส่งออกครบชุดสำหรับ BandLab** — ไฟล์ ZIP64 แบบสตรีมมิง (WAV 48 kHz 24-bit หรือ 44.1 kHz 16-bit, Master + Stems 16 แทร็ก + MIDI + `Production_Sheet.html`) มีโหมด Vocal-Ready (`-14 LUFS`, หลุมย่านเสียงร้อง) ให้เลือกพร้อมใช้

## เริ่มต้นใช้งานสำหรับนักพัฒนา

```bash
pnpm install
pnpm build:wasm
pnpm --filter @y2k/web dev
```

คำสั่งตรวจสอบคุณภาพทั้งหมดในเครื่อง:

```bash
pnpm verify       # typecheck + lint + unit tests + no-stub + trace check + web build
pnpm qa:audio     # ตรวจเสียง QA-01..QA-13 ครบ 12 เทมเพลต + 20 เพลงสุ่ม + 11 negative controls
pnpm bench        # วัดความเร็ว DSP, หน่วยความจำ และลูป 10 นาที (PERF-01..04, 10, 11)
pnpm size-limit   # ตรวจขนาด JS gzip และ WASM brotli (PERF-05)
pnpm qa:e2e       # ทดสอบ Playwright ข้าม 5 โปรไฟล์รวม Axe-core และ Monkey Test 1,000 แตะ
```

## โครงสร้างโปรเจกต์

| โฟลเดอร์ | หน้าที่ |
|---|---|
| `crates/dsp-core` | เอ็นจินเสียง Rust คอมไพล์เป็น `dsp_core.wasm` ไร้ dependency ภายนอก |
| `packages/contracts` | สคีมาโปรเจกต์ `ProjectV1` ด้วย Zod และค่าคงที่กลาง |
| `packages/music-engine` | ตัวแต่งคอร์ด กริตกลอง เบส ทำนอง และโครงเพลง 64/88 ห้อง |
| `packages/audio-engine` | ตัวคุม WASM, ตัวอ่าน SF2/WAV, ตัวตัดสไลซ์, WSOLA/PV และ IR จำลองห้อง |
| `packages/analyzer` | ตัววัด BS.1770 LUFS, True Peak, Mix Doctor และวิเคราะห์เพลงอ้างอิง |
| `packages/presets` | เทมเพลต 12 เพลง, เครื่องดนตรี 36 เสียง, ชุดกลอง 8 ชุด, มิกซ์ 16 และมาสเตอร์ 24 |
| `packages/exporter` | ตัวเรนเดอร์ HQ, polyphase resampler, เขียน SMF MIDI, `Production_Sheet.html` และ ZIP64 |
| `packages/ui-kit` | ระบบหน้าตาโทนลูกชุบ/กะทิ พร้อมฟอนต์ไทยแบบ self-hosted |
| `apps/web` | เว็บแอป PWA 5 แท็บ (บีท, โครงเพลง, โน้ต, มิกซ์, ฟัง) และคู่มือในแอป |

## ขอบเขตการตรวจและสิ่งที่รอหูคนฟังจริง

ระบบอัตโนมัติในรีโปนี้ยืนยันเฉพาะเกณฑ์เชิงตัวเลขที่วัดซ้ำได้ (ความดัง LUFS, True Peak, เฟส, จังหวะ, ค่าจูน, Golden Hash, การเปิดไฟล์ด้วย `ffmpeg`/`ffprobe`/`unzip`, ความเร็ว และ E2E 5 โปรไฟล์) ส่วนการตัดสินว่าเสียงเพราะ เข้าหู และเปิดลื่นบนมือถือจริงยังคงสถานะ **`รอหูคน`** ไว้ตามความเป็นจริง:

- **`EAR-01`** หน้าให้คะแนน 12 เทมเพลตในแท็บ `ฟัง` พร้อมใช้งานแล้ว แต่ยังรอให้คุณเปิดฟังและให้คะแนนด้วยหูตัวเอง
- **`EAR-02`** รอการลองนำไฟล์ ZIP ที่ส่งออกไปโยนเข้าแอป BandLab บนเครื่องจริงเพื่อทดสอบอัดร้องทับ
- **`EAR-03`** รอการทดลองเปิดใช้งาน 5 นาทีบนมือถือ iOS และ Android จริง (มีเช็กลิสต์เตรียมไว้ใน [`docs/USER_GUIDE_TH.md`](docs/USER_GUIDE_TH.md))

## สัญญาอนุญาต

โค้ดของโปรเจกต์เผยแพร่ภายใต้สัญญาอนุญาต MIT ดูรายการไลบรารีและฟอนต์ทั้งหมดได้ที่ [`docs/LICENSES.md`](docs/LICENSES.md)

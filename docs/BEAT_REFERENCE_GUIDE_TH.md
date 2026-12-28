# คู่มืออ้างอิงซอร์สโค้ด y2k-beatstation (สำหรับแกะบีทต้นแบบและตั้งค่าซาวด์)

เอกสารนี้สรุปจากซอร์สโค้ดจริงของโปรเจกต์ `y2k-beatstation` ทุกแพ็กเกจ (`apps/web`, `packages/*`, `crates/dsp-core`) โดยไม่อ้างอิงสเปกที่ยังไม่ถูกเขียนลงโค้ด จุดไหนที่มีอยู่บนหน้าจอแต่ยังไม่ต่อเข้ากับ DSP หรือมีบั๊กช่วงค่า จะระบุไว้ตรง ๆ เพื่อไม่ให้คุณเสียเวลาตั้งค่าที่ไม่มีผลต่อเสียง

---

## 1. ภาพรวมโหมดและโครงสร้างหน้าจอ

### 1.1 โหมดการใช้งาน (`Simple` vs `Pro`)

ในโค้ด (`apps/web/src/App.tsx:172, 795-801`) มีแค่ **2 โหมด** คือ `Simple` (ค่าเริ่มต้น) กับ `Pro` ไม่มีโหมดอื่น กดสลับได้ที่ปุ่มบนแถบหัวด้านขวา หรือผ่าน `Ctrl+K` ความต่างจริงในซอร์สโค้ดมีทั้งหมด 5 จุดตามตารางนี้

| จุดที่ต่าง | โหมด `Simple` | โหมด `Pro` | ไฟล์อ้างอิง |
| :--- | :--- | :--- | :--- |
| ปุ่ม `ฮุคท้ายยกคีย์ +1` (หน้า `บีท`) | ซ่อน | แสดง | `BeatView.tsx:579-591` |
| แถบ `Quantize` และ `Count-in` ของ Pad 4×4 (หน้า `บีท`) | ซ่อน | แสดง | `BeatView.tsx:737-752` |
| ปุ่ม `+4` ขยายความยาวท่อน (หน้า `โครงเพลง`) | ซ่อน | แสดง | `ArrangeView.tsx:366-370` |
| สไลเดอร์ `Nudge` เลื่อนสเต็ปกลอง ±20 ms (หน้า `โน้ต`) | ซ่อน | แสดง | `NotesView.tsx:462-467` |
| จำนวนปุ่ม Master Preset (หน้า `มิกซ์`) | แสดง 4 ปุ่มแรก | แสดงครบ 8 ปุ่ม | `MixView.tsx:270` |

### 1.2 โครงสร้างหน้าจอ แท็บ ปุ่มลัด และหน้า/Modal ที่ซ่อนอยู่

- **หน้าแรก (Welcome Screen)** (`App.tsx:586-741`): แสดงเมื่อยังไม่ได้เปิดโปรเจกต์ มีการ์ดเลือกแนว 4 การ์ด, ปุ่ม `สร้างบีทและเล่นทันที` (สุ่ม seed จากเวลาปัจจุบันแล้วเล่นเลย), รายการงานล่าสุดในเครื่อง (ดึงจาก IndexedDB สูงสุด 6 งาน), ปุ่มเลือก 12 เทมเพลต `T01`–`T12`, ปุ่มสลับธีม (`kati` / `night`), ปุ่ม `คู่มือ` และปุ่ม `UI Kit`
- **แถบหัว (Header)** (`App.tsx:748-815`): ปุ่ม `<` กลับหน้าแรก, ชื่อโปรเจกต์, `Undo`, `Redo`, สลับ `Simple`/`Pro`, สลับธีม, ปุ่ม `ส่งออก` (เปิด `ExportSheet`)
- **แถบ Transport ด้านล่าง** (`App.tsx:921-945`): ปุ่ม `เล่น`/`หยุดเล่น`, ตำแหน่ง `Bar:Beat:16th`, ค่า `BPM • คีย์ สเกล • Detune`, และมิเตอร์ Peak/RMS
- **แท็บ 1 — `บีท` (`BeatView.tsx`)**: ผสมสัดส่วน 4 แนวเพลง, สุ่มบีทใหม่, Tap Tempo, ปุ่มหมุน `BPM`/`Detune`/`Swing`, เลือก `คีย์`/`สเกล`, สลับ `โครง 88 ห้อง`/`64 ห้อง`, ปุ่ม `ฮุคท้ายยกคีย์ +1` (Pro), 6 Human Sliders, สลับเทมเพลต `T01–T12`, ประวัติ Seed (เก็บ 30 รายการ แสดง 8 ปุ่มล่าสุด), `Variation A/B/C/D`, `Pad 4×4` (4 Bank + Note Repeat + อัดสด), `Chord Pad 8 ช่อง`, การ์ด 16 แทร็ก (ล็อก / สุ่มเฉพาะแทร็ก / Solo), เมโทรนอม และ `วัดเสียงฮัม / Tuner`
- **แท็บ 2 — `โครงเพลง` (`ArrangeView.tsx`)**: กราฟ Energy Curve (ดูอย่างเดียว) + ตั้ง `Loop Region` + `Marker`, ตาราง 16 แทร็ก × ท่อนเพลง (แตะเปิด-ปิด / ย้ายซ้าย-ขวา / ทำซ้ำ `+2x` / เพิ่ม 4 ห้อง `+4`), `Automation Lane & 8 Macro`, `Performance FX` (กดค้างเล่นสด / พิมพ์ลง Timeline), และ `Freeze / → T16`
- **แท็บ 3 — `โน้ต` (`NotesView.tsx`)**: ซีเควนเซอร์กลอง 64 สเต็ป (ห้อง 1–4 × 16 สเต็ป สำหรับแทร็ก 1–8 พร้อม Prob, Ratchet, เงื่อนไข, Nudge, Polymeter, Euclidean), Canvas `Piano Roll` (แทร็ก 9–16, โหมด เลื่อน/วาด/ลบ/เลือก, Ghost track, Velocity lane, Quantize/+8va/-8va/Legato/Strum), `Scale-Lock Keyboard` และ `G-Funk Glide Ribbon`
- **แท็บ 4 — `มิกซ์` (`MixView.tsx`)**: `Master Bus` (สลับ `Vocal-Ready`/`Loud Demo` + ปุ่ม Master Preset 4–8 ปุ่ม), มิกเซอร์ 16 แทร็ก (Fader, Pan, M, S, ปุ่ม `ปรับเสียง`), `Sample Chopper (.wav/.sf2)` & `Drum Designer`, `ไมค์ร้องไกด์`, และ `นำเข้าไฟล์ .mid` (+ ปุ่ม `Web MIDI` เฉพาะเบราว์เซอร์ที่รองรับ)
- **แท็บ 5 — `ฟัง` (`ListenView.tsx`)**: มิเตอร์ LUFS (Integrated / Short-Term) + True Peak dBTP + Oscilloscope + ปุ่มเทียบ `A: มิกซ์ปัจจุบัน` / `B: Bypass Master`, ตัววิเคราะห์เพลงอ้างอิงในเครื่อง `Reference Analyzer` (Web Worker), ตัววัดความเร็ว WASM (`/bench`), และตารางให้คะแนนหูคน 12 เทมเพลต (`EAR-01`)
- **ปุ่ม `คู่มือ` (`HelpSheet.tsx`)**: BottomSheet คู่มือภาษาไทยแบบค้นหาและกรองหมวดได้ (`ทั้งหมด`, `เริ่มต้น`, `ปุ่มหมุน`, `ส่งออก`, `มือถือ`) มี 9 บทความสั้น เปิดได้จากหน้าแรก แถบแบนเนอร์ในสตูดิโอ หรือ `Ctrl+K` (หมายเหตุ: ข้อความบางจุดในคู่มือเขียนตามสเปก เช่น อ้างปุ่ม Mix Doctor หรือช่วง fader -60..+12 dB ซึ่งต่างจาก UI จริง — ให้ยึดตารางในหัวข้อ 2 ด้านล่างเป็นหลัก)
- **Command Palette (`Ctrl+K` / `Cmd+K`, `CommandPalette.tsx` & `App.tsx:531-555`)**: ช่องค้นหาและรันคำสั่ง 13 คำสั่ง ได้แก่
  1. `เล่นบีท` / `หยุดเล่นบีท` (`Space`)
  2. `ย้อนกลับ (Undo)` (`Ctrl+Z`)
  3. `ทำซ้ำ (Redo)` (`Ctrl+Shift+Z`)
  4. `ไปหน้า บีท (Beat)` (`1`)
  5. `ไปหน้า โครงเพลง (Arrange)` (`2`)
  6. `ไปหน้า โน้ต (Notes)` (`3`)
  7. `ไปหน้า มิกซ์ (Mix)` (`4`)
  8. `ไปหน้า ฟัง / วิเคราะห์ (Listen)` (`5`)
  9. `สลับโหมดเป็น Pro` / `Simple`
  10. `สลับธีมกะทิ / กลางคืน`
  11. `เปิดหน้าส่งออกและสำรองโปรเจกต์`
  12. `เปิดคู่มือในแอป (หมุนแล้วได้ยินอะไร)` (แสดงป้าย `?` แต่ในโค้ด `onKeyDown` ไม่ได้ผูกปุ่ม `?` ไว้จริง)
  13. `เปิดหน้า UI Kit (/ui)`
- **Modal และเส้นทาง (Routes) ที่ซ่อนอยู่**:
  - `ExportSheet` (`ExportSheet.tsx`): BottomSheet เปิดจากปุ่ม `ส่งออก` มุมขวาบน ใช้ส่งออก ZIP64, สำรอง `.y2kproj.json`/`.y2kpack`, สร้างลิงก์ `#share`, นำเข้าโปรเจกต์ และจัดการ Snapshot
  - `ปรับเสียงแทร็ก N` (`MixView.tsx:488-577`): BottomSheet เปิดเมื่อกดปุ่ม `ปรับเสียง` บนแทร็กในหน้า `มิกซ์`
  - `#/ui` หรือ `/ui` (`UiShowcase.tsx`): หน้าแสดง Design System, สีลูกชุบ, ฟอนต์ไทย และสถานะปุ่ม 7 แบบ
  - `#/sound-lab` หรือ `/sound-lab` (`SoundLab.tsx`): **หน้าซ่อนที่ไม่มีปุ่มกดเข้าจากเมนู** ต้องพิมพ์ URL เอง ใช้ลองเล่นและปรับ 8 Macro ของ 6 Synth Engine โดยตรง พร้อมเซฟพรีเซ็ตลง `localStorage` (`y2k_sound_lab_presets_v1`)
  - `#/listen` และ `#/bench` (`App.tsx:324-332`): เปิดเข้าเทมเพลต `T01` (seed `1101`) แล้วสลับไปแท็บ `ฟัง` อัตโนมัติ
  - `#share=z1.<base64url>` หรือ `#share=u1.<base64url>` (`App.tsx:314-323`): โหลดโปรเจกต์จากลิงก์แชร์
  - `window.__Y2K_SPIKES__` (`App.tsx:434-496`): Hook ภายในสำหรับทดสอบ Worklet/Worker determinism และ streaming write

---

## 2. ตารางพารามิเตอร์และตัวควบคุมทั้งหมด (ทุกแท็บ ทุกโหมด)

### 2.1 ตารางควบคุมหลัก

> วิธีใช้งาน `Knob` (`packages/ui-kit/src/components.tsx:113-270`): ลากขึ้น-ลงเพื่อปรับ, ลากออกข้าง >40px เข้าโหมดละเอียด (Fine), แตะสองครั้งติดกัน (Double-tap) รีเซ็ตเป็นค่า Default, กดค้าง 500 ms เพื่อพิมพ์ตัวเลขตรง ๆ

| ชื่อบน UI (ข้อความจริง) | แท็บ / โหมด | ชนิด | Min–Max / Step / Default | หน่วย | ผลต่อเสียงจริงในโค้ด |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `R&B 2000s` | บีท / ทุกโหมด | Slider | 0–100 / 1 / ตามเทมเพลต | % | ปรับสัดส่วนแนวเพลง (normalize รวม 100%) ปล่อยเมาส์แล้ว regen เพลงใหม่ด้วย seed เดิม |
| `Swag / Hip-Hop` | บีท / ทุกโหมด | Slider | 0–100 / 1 / ตามเทมเพลต | % | เหมือนข้างบน (ดูสูตรในหัวข้อ 3) |
| `G-Funk` | บีท / ทุกโหมด | Slider | 0–100 / 1 / ตามเทมเพลต | % | เหมือนข้างบน |
| `90s Ballad` | บีท / ทุกโหมด | Slider | 0–100 / 1 / ตามเทมเพลต | % | เหมือนข้างบน |
| `สุ่มบีทใหม่` | บีท / ทุกโหมด | Button | — | — | เพิ่ม `seed + 7919` แล้วสร้างโน้ต/คอร์ดใหม่ (แทร็กที่ล็อกไว้คงเดิม, BPM/คีย์/สเกล/Detune/Swing คงเดิม) |
| `Tap Tempo` | บีท / ทุกโหมด | Button | 60–160 / 1 / — | BPM | เฉลี่ยช่วงห่างการแตะภายใน 2.5 วินาที แล้วตั้ง `project.bpm` ทันที |
| `BPM` | บีท / ทุกโหมด | Knob | 65–145 / 1 / 96 | BPM | เปลี่ยนความเร็วทั้งเพลงและ tempo delay ทันทีโดยไม่สุ่มโน้ตใหม่ |
| `Detune` | บีท / ทุกโหมด | Knob | -50–+50 / 1 / 0 | c (cents) | ขยับจูนทั้งเพลง (เฉพาะเครื่องดนตรีแทร็ก 9–16 ไม่จูนกลอง) อัปเดตสดทันที |
| `Swing` | บีท / ทุกโหมด | Knob | **0–35 / 1 / 12** *(บั๊ก UI)* | % | **คำเตือน:** โค้ด Groove ใช้สเกล `50–75%` พอหมุนปุ่มนี้ค่า `0–35` จะถูก clamp เป็น `50%` (ตรงเป๊ะ 0 ms) และทำให้ไฟล์ JSON ผิด schema (ดูหัวข้อ 3.5) |
| `คีย์` | บีท / ทุกโหมด | Dropdown | 12 คีย์ (`C`–`B`) / — / ตามเทมเพลต | — | regen โน้ต/คอร์ดทั้งเพลงใหม่ด้วย seed เดิมในคีย์ที่เลือก |
| `สเกล` | บีท / ทุกโหมด | Dropdown | `Minor`, `Major`, `Dorian` | — | regen โน้ต/คอร์ดทั้งเพลงใหม่ด้วย seed เดิมในสเกลที่เลือก |
| `โครง 88 ห้อง` / `โครง 64 ห้อง` | บีท / ทุกโหมด | Toggle Button | `standard88` / `short64` | ห้อง | สลับจำนวนท่อนและห้องเพลงแล้ว regen ใหม่ด้วย seed เดิม |
| `ฮุคท้ายยกคีย์ +1` | บีท / **Pro เท่านั้น** | Toggle Button | off / on / false | semitone | ยกคอร์ดท่อน `final_hook` ขึ้น +1 ครึ่งเสียงแล้ว regen ใหม่ |
| `ความอุ่น` (`warmth`) | บีท / ทุกโหมด | Knob | 0–1 / 0.05 / 0.55 *(รีเซ็ต 0.5)* | 0–1 | **ไม่พบผลต่อเสียงจริงในโค้ด** (`arrangement.ts` รับค่า `sliders.warmth` แต่ไม่ได้นำไปคำนวณในฟังก์ชันไหนเลย) |
| `ความเด้ง` (`bounce`) | บีท / ทุกโหมด | Knob | 0–1 / 0.05 / 0.50 | 0–1 | ขยับ `baseSwing` ±5% (`(bounce - 0.5) * 10`) แต่จะมีผลเฉพาะเมื่อไม่ได้ override `swingPercent` (บนหน้า `บีท` ส่ง `swingOverride: project.swingPercent` เสมอจึงทับค่านี้!) |
| `ความแน่น` (`density`) | บีท / ทุกโหมด | Knob | 0–1 / 0.05 / 0.55 *(รีเซ็ต 0.5)* | 0–1 | ถ้า `> 0.65` เชคเกอร์ตีถี่ทุกสเต็ป 1/16; ถ้า `< 0.5` ในแนว `swag` จะลดโน้ตเบสบางจังหวะลง |
| `ความหน่วง` (`laidBack`) | บีท / ทุกโหมด | Knob | 0–1 / 0.05 / 0.50 | 0–1 | ขยับ Snare/Clap micro-timing ตามแนวเพลง (เช่น G-Funk +6..+18 ms) และเพิ่ม `humanizeMs` (`1.5 + laidBack * 4.5` ms) |
| `บรรยากาศ` (`wetness`) | บีท / ทุกโหมด | Knob | 0–1 / 0.05 / 0.45 *(รีเซ็ต 0.5)* | 0–1 | คูณ Send A (Reverb) และ Send B (Delay) ของแทร็กตอน regen (`0.4 + wetness * 1.2`) |
| `ลูกเล่น` (`complexity`) | บีท / ทุกโหมด | Knob | 0–1 / 0.05 / 0.50 | 0–1 | ถ้า `> 0.55` แทร็ก 14 (`arp_bell`) เปลี่ยนจากตี 4 สเต็ป `[0,4,8,12]` เป็น 6 สเต็ป `[0,3,6,8,11,14]` |
| `Variation A / B / C / D` + สไลเดอร์ `%` | บีท / ทุกโหมด | Buttons + Slider | A–D, 0–100 / 1 / 35 | % | แก้ `project.notes` ตรง ๆ (ลบโน้ตที่ไม่ใช่จังหวะ 1 สูงสุด 22%, แกว่ง velocity ±13, ขยับ microTiming ±7 ms, เติม ghost บนแทร็ก 5/7) กดซ้ำจะทบของเดิม |
| `Pad 4×4` + ปุ่ม `A/B/C/D` | บีท / ทุกโหมด | Grid 4×4 | Velocity 40–127 ตามแกน Y | MIDI vel | กดเล่นสด 4 Bank; แตะด้านบนของปุ่มจะดังกว่าด้านล่าง |
| `Note Repeat` | บีท / ทุกโหมด | Dropdown | `ปิด`, `1/8`, `1/16`, `1/16T`, `1/32` | — | รัวโน้ตอัตโนมัติตาม BPM เมื่อกด Pad ค้าง |
| `อัดสด Overdub` | บีท / ทุกโหมด | Toggle Button | off / on | — | เพิ่มโน้ตจาก Pad ลง `project.notes` **(บั๊ก: `BeatView.tsx:292` คำนวณตำแหน่ง tick คงที่ที่ 0.5 วินาที ไม่ตาม playhead จริง)** |
| `Quantize` (Pad 4×4) | บีท / **Pro เท่านั้น** | Slider | 0–100 / 1 / 75 | % | ดึง tick ที่อัดจาก Pad เข้ากริด 1/16 (240 ticks) |
| `Count-in` | บีท / **Pro เท่านั้น** | Dropdown | `ไม่มี` (0), `1 ห้อง`, `2 ห้อง` / default 1 | ห้อง | **ไม่พบผลต่อเสียงจริง** (เป็น React state เฉย ๆ ไม่ได้นับถอยหลังตอนอัด) |
| `Chord Pad 8 ช่อง` (`Extension`, `Inversion`, `Strum`) | บีท / ทุกโหมด | Dropdowns + Slider + Grid | Triad/7th/9th/11th, Inv 0–2, Strum 0–45 ms (default 18) | ms | กดลองฟังคอร์ดไดอะโทนิกบนแทร็ก 10 หรือกด `ลงห้อง 1–4` เพื่อแปะคอร์ดลงห้อง 1–4 |
| การ์ด 16 แทร็ก (ล็อก / สุ่ม / `S`) | บีท / ทุกโหมด | Buttons | 16 แทร็ก | — | ล็อกแทร็กกันโดนทับตอน regen / สุ่มใหม่เฉพาะแทร็กเดียว / Solo สด |
| `เมโทรนอม: ปิด/เปิด` | บีท / ทุกโหมด | Toggle Button | off / on | — | ตี Rim (แทร็ก 4 MIDI 76/77) ทุกจังหวะตาม BPM (ใช้ `setInterval` อาจแกว่งเล็กน้อย) |
| `วัดเสียงฮัม / Tuner` | บีท / ทุกโหมด | Button | ฟังไมค์ 650 ms | Hz / Note | หาความถี่หลักช่วง 80–600 Hz ด้วย autocorrelation แล้วแนะนำชื่อคีย์ (ไม่เปลี่ยนคีย์เพลงให้อัตโนมัติ) |
| `เริ่มห้อง` / `ถึงห้อง` | โครงเพลง / ทุกโหมด | Number Input | 1–totalBars / 1 / 1–16 | ห้อง | ส่งคำสั่ง `setLoopRange` ให้ AudioWorklet วนลูปช่วงห้องที่กำหนดได้จริง |
| `+ Marker` | โครงเพลง / ทุกโหมด | Text + Button | — | — | เพิ่มปุ่มลัดตั้ง Loop 8 ห้อง (ไม่บันทึกใน JSON) |
| ตาราง 16 แทร็ก × ท่อน (`เปิด`/`—`, `<`, `>`, `+2x`, `+4`) | โครงเพลง / ทุกโหมด (`+4` เฉพาะ **Pro**) | Grid + Buttons | ความยาวท่อน clamp 4–16 ห้อง | ห้อง | `+2x` คัดลอกท่อนและโน้ตต่อท้ายได้จริง; **ส่วน `เปิด`/`—`, `<`, `>`, `+4` แก้เฉพาะ metadata ไม่กรองหรือย้ายโน้ตตอนเล่น/เรนเดอร์** |
| `8 Macro` (`Warmth`, `Air`, `Punch`, `Space`, `Swing`, `Glide`, `Lo-Fi`, `Width`) | โครงเพลง / ทุกโหมด | 8 Knobs | 0–1 / 0.01 / 0.5 | 0–1 | **ส่ง `updateTrackMacro(10, idx, val)` เข้าแทร็ก 10 (EP) แทร็กเดียวทั้ง 8 ปุ่ม** (ไม่บันทึกใน JSON) |
| `พารามิเตอร์ Automation` + `อัด Automation` + แถบ 8 สเต็ป | โครงเพลง / ทุกโหมด | Dropdown + Toggle + 8 Bars | 0–100% | % | **ไม่พบผลต่อเสียงจริง** (เก็บ state ในหน้าจออย่างเดียว ไม่ได้ส่งเข้า DSP และไม่เซฟลง JSON) |
| `Performance FX` (6 ปุ่มกดค้าง + `พิมพ์ลง Timeline`) | โครงเพลง / ทุกโหมด | Buttons | 6 FX | — | กดค้าง: `Tape-Stop`/`Vinyl Brake` ลดจูน -45c ชั่วคราว; `Filter Sweep` ลด macro แทร็ก 10/12; `Stutter` ตีสแนร์ 1 ที; `Half-Time`/`Reverse` ไม่ทำอะไรตอนกดค้าง. กด `พิมพ์ลง Timeline` จะแปะโน้ตลงแทร็ก 8 ท้ายห้อง `loopEndBar` |
| `Freeze` / `→ T16` (แทร็ก 9–13) | โครงเพลง / ทุกโหมด | Buttons | แทร็ก 9–13 | — | `Freeze` เปลี่ยนแค่ปุ่มบน UI (ไม่ freeze เสียงจริง); `→ T16` คัดลอก MIDI `NoteEvent` ของแทร็กนั้นไปทับแทร็ก 16 |
| ซีเควนเซอร์กลอง (`ห้อง 1–4`, แทร็ก `1–8`, กริด 16 สเต็ป) | โน้ต / ทุกโหมด | Grid 2×8 | 4 ห้อง (64 สเต็ป) | 1/16 | แตะเปิด-ปิดโน้ตกลองในห้อง 1–4 ลง `project.notes` จริง |
| `Prob` | โน้ต / ทุกโหมด | Slider | 10–100 / 1 / 100 | % | บันทึกค่า `probability` (0.1–1.0) ลงโน้ตใหม่ **แต่ตัวเล่น/Export ยังไม่อ่านค่านี้** |
| `Ratchet` | โน้ต / ทุกโหมด | Dropdown | `1x`, `2x`, `3x`, `4x` / default `1x` | — | บันทึกค่า `ratchet` (1–4) ลงโน้ตใหม่ **แต่ตัวเล่น/Export ยังไม่แตกรัวโน้ตให้** |
| `เงื่อนไข` | โน้ต / ทุกโหมด | Dropdown | `ตลอด`, `1:2`, `3:4`, `Fill` | — | แปลง `1:2` เป็น `probability: 0.5`, `3:4` เป็น `0.75`, `Fill` ใส่ใน id เฉย ๆ **ไม่มีผลตอนเล่นจริง** |
| `Nudge` | โน้ต / **Pro เท่านั้น** | Slider | -20–+20 / 1 / 0 | ms | บันทึก `microTimingMs` ลงโน้ตที่สร้างใหม่ มีผลเลื่อนจังหวะจริงตอนเล่นและ Export |
| `Polymeter` + `Euclidean hits` + `สร้าง Euclidean` | โน้ต / ทุกโหมด | Number + Button | Polymeter 4–32 (default 16), Hits 1–16 (default 5) | steps | สร้างแพทเทิร์น Bjorklund Euclidean ทับห้องที่เลือกยาว 4 ห้อง (64 สเต็ป) มีผลจริง |
| `Piano Roll` (เลือกแทร็ก 9–16, `Ghost`, `เลื่อน/วาด/ลบ/เลือก`, `X+/X-`, `Y+/Y-`) | โน้ต / ทุกโหมด | Canvas + Controls | Pitch MIDI 42–84, ZoomX 0.75–2.5, ZoomY 0.75–2.0 | 1/16 / MIDI | แก้โน้ตจริงในหน้าต่าง 2 ห้อง (เลื่อนได้ห้อง 0–60); แตะซ้ำในโหมด `วาด` ยืดโน้ตทีละ +240 tick |
| `แถบ Velocity` (ใต้ Piano Roll) | โน้ต / ทุกโหมด | Bar Buttons | 64–127 / +14 วนรอบ | MIDI vel | แตะแต่ละแท่งเพื่อเพิ่ม velocity ทีละ +14 (ถ้า ≥118 วนกลับ 64) แสดงสูงสุด 32 โน้ตแรกในหน้าต่าง |
| `Quantize`, `+8va`, `-8va`, `Legato`, `Strum` | โน้ต / ทุกโหมด | Slider + Buttons | Quantize 0–100% (default 80) | % / oct | ปรับโน้ตทั้งแทร็กที่เลือกจริง (`+8va`/`-8va` clamp MIDI 28–96, `Legato` ตั้งความยาว ≥480 ticks, `Strum` ตั้ง microTimingMs 0/7/14/21 ms) |
| `Scale-Lock Keyboard` | โน้ต / ทุกโหมด | 15 Buttons | MIDI 48–84 (15 ตัวโน้ตแรกในสเกล) | MIDI | กดเล่นสดแทร็กที่เลือกใน Piano Roll (Velocity 102) |
| `G-Funk Glide Ribbon` | โน้ต / ทุกโหมด | Slider Strip | MIDI 60–84 | MIDI | ลากซ้าย-ขวาเล่นโน้ตต่อเนื่องเข้า **แทร็ก 12** ตลอด |
| `Vocal-Ready` / `Loud Demo` | มิกซ์ / ทุกโหมด | Buttons | `vocal_ready` / `loud_demo` | — | สลับโหมด Master Limiter สด และบันทึก `project.masterMode` *(หมายเหตุ: ดูบั๊กตอน reload ในหัวข้อ 6)* |
| ปุ่ม `MASTER_FX_PRESETS` (4 ปุ่ม Simple / 8 ปุ่ม Pro) | มิกซ์ / ทุกโหมด | Buttons | 8 พรีเซ็ต | dB | ส่ง `updateMasterMode(loudDemo, false, makeupDb)` สด (ไม่บันทึก preset id ลง JSON) |
| `Fader` (`T1`–`T16`) | มิกซ์ / ทุกโหมด | Fader | -36–+6 / 0.1 / ตามแทร็ก | dB | ปรับความดังแทร็กสด **(หมายเหตุ: ส่ง `commit=false` จึงไม่กระตุ้น autosave จนกว่าจะแก้ปุ่มอื่น)** |
| `Pan` (ต่อแทร็ก) | มิกซ์ / ทุกโหมด | Knob | -1–+1 / 0.01 / 0 | L–R | ปรับซ้าย-ขวาสดและบันทึกลง `ProjectV1` |
| `M` / `S` (ต่อแทร็ก) | มิกซ์ / ทุกโหมด | Toggle Buttons | off / on | — | Mute / Solo สดและบันทึกลง `ProjectV1` |
| `เลือก Preset เครื่องดนตรี` (ใน `ปรับเสียง`) | มิกซ์ / ทุกโหมด | Dropdown | 8 Drum Kits (T1–8) / 36 Instruments (T9–16) | — | เปลี่ยน `track.presetId` โหลด engine/EQ/color/macro ของพรีเซ็ตนั้นเข้า WASM และบันทึกลง `ProjectV1` |
| `4-Band Parametric EQ` (ใน `ปรับเสียง`) | มิกซ์ / ทุกโหมด | Interactive SVG | -6–+6 dB / +2 วนรอบ | dB | **ไม่พบผลต่อเสียงจริง** (แก้เฉพาะ React state ไม่ได้ส่งเข้า `liveAudioEngine` และไม่เซฟลง JSON) |
| `Send Reverb` / `Send Delay` (ใน `ปรับเสียง`) | มิกซ์ / ทุกโหมด | Knobs | 0–1 / 0.01 / default 0.25 & 0.18 | 0–1 | ปรับระดับส่งเข้า Send A (Reverb) / Send B (Delay) สดและบันทึกลง `ProjectV1` |
| `Color Rack Slot 1` + `Color Amt` (ใน `ปรับเสียง`) | มิกซ์ / ทุกโหมด | Dropdown + Knob | 9 รายการ, Amt 0–1 (default 0.35) | 0–1 | **ไม่พบผลต่อเสียงจริง** (แก้เฉพาะ React state ไม่ส่งเข้า DSP และชื่อรายการไม่ตรงกับ Rust) |
| `Sidechain Kick: เปิด/ปิด` (ใน `ปรับเสียง`) | มิกซ์ / ทุกโหมด | Toggle Button | off / on / true | — | **ไม่พบผลต่อเสียงจริง** (แก้เฉพาะ React state; จริง ๆ Sidechain Kick→Bass เปิดตายตัวบนแทร็ก 9 ใน `song-renderer.ts:114`) |
| ปุ่ม `CHANNEL_FX_PRESETS` 8 ปุ่ม (ใน `ปรับเสียง`) | มิกซ์ / ทุกโหมด | Buttons | 8 พรีเซ็ต | — | **ไม่มี `onClick` handler** กดแล้วไม่เกิดอะไรขึ้น (`MixView.tsx:569-574`) |
| `โหลดไฟล์ .wav / .sf2` + `โหมดตัด Slice` + `จำนวน Slice` | มิกซ์ / ทุกโหมด | File + 2 Dropdowns | transient/equal, 4/8/16 slices | — | แนบไฟล์ไว้ในหน่วยความจำเพื่อรวมตอนส่งออก `.y2kpack` เท่านั้น **ยังไม่ต่อเสียงเข้า Pad/Worklet** |
| `Drum Tune` / `Drum Punch` | มิกซ์ / ทุกโหมด | 2 Knobs | 0–1 / 0.01 / 0.50 & 0.65 | 0–1 | ปรับ Macro 0 (Kit!) และ Macro 1 (Tune!) ของแทร็ก 1 สด **(หมายเหตุ: Macro 0 ของ `ProDrums` คือเลือก Kit ส่วน Macro 1 คือ Tune ไม่ใช่ Tune/Punch ตามชื่อปุ่ม!)** ไม่เซฟลง JSON |
| `อัดเสียงร้องไกด์` + `Latency (ms)` + `คาลิเบรต Latency` | มิกซ์ / ทุกโหมด | Button + Number | 0–250 / 1 / 42 (ปุ่มคาลิเบรตตั้ง 38) | ms | อัดไมค์ด้วย `MediaRecorder` ดาวน์โหลดเป็น `vocal_guide_local.webm` (ค่า Latency แสดงในข้อความอย่างเดียว ไม่ได้เลื่อนไฟล์เสียง) |
| `เชื่อม Web MIDI` / `MIDI Learn` / `นำเข้า .mid` | มิกซ์ / ทุกโหมด | Buttons + File | — | — | Web MIDI เล่นโน้ตสดเข้าแทร็ก 10 ได้; `MIDI Learn` เป็น state เฉย ๆ; `.mid` import อ่านเฉพาะ byte `0x90` สูงสุด 128 โน้ตวางเรียงทุก 480 tick ลงแทร็ก 10 |
| `A: มิกซ์ปัจจุบัน` / `B: Bypass Master` | ฟัง / ทุกโหมด | Toggle Buttons | A / B | — | เทียบเสียงผ่าน Master Bus กับ Bypass Master สดทันที |
| `เลือกไฟล์เสียงอ้างอิง` / `วิเคราะห์บีทปัจจุบัน` / `ใช้ DNA กับบีทใหม่` | ฟัง / ทุกโหมด | File + Buttons | `audio/*` | — | วิเคราะห์ BPM, คีย์ 3 อันดับ, Tuning, Swing, 5-Band, LUFS ใน Web Worker แล้วสุ่มบีทใหม่จาก DNA (ไม่ลอกเมโลดี้) |

### 2.2 รายการตัวเลือกทั้งหมดของ Dropdown และพรีเซ็ตสำคัญ

- **`คีย์` (12 ค่า ใน `BeatView.tsx:23`)**: `C`, `C#`, `D`, `Eb`, `E`, `F`, `F#`, `G`, `Ab`, `A`, `Bb`, `B` *(หมายเหตุ: `T12` ใช้ `Db` ซึ่งไม่อยู่ในรายการ dropdown นี้)*
- **`สเกล` (3 ค่า ใน `BeatView.tsx:24-28`)**: `minor` (`Minor`), `major` (`Major`), `dorian` (`Dorian`) — ไม่มี Harmonic Minor, Pentatonic หรือสเกลอื่น
- **โครงสร้างเพลงสำเร็จรูป (2 แบบ ใน `BeatView.tsx:568-578`)**: `standard88` (`โครง 88 ห้อง`) และ `short64` (`โครง 64 ห้อง`)
- **12 เทมเพลตต้นแบบ (`packages/music-engine/src/templates.ts`)**:

| ID | ชื่อ | แนว | คีย์ / สเกล | BPM | Detune | Swing | จุดพิเศษในโค้ด |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `T01` | Siam Velvet (สยามเวลเวต) | `rnb` | `D` minor | 100 | 0c | 55% | Lead เป็น `lead_airy_flute`, รองรับ `short64` |
| `T02` | Skytrain 2003 (รถไฟฟ้า 2003) | `rnb` | `F#` major | 95 | 0c | 54% | Lead เป็น `str_velvet_90s` (Strings นำแบบ 90s ballad) |
| `T03` | Riverside Promise (สัญญาริมน้ำ) | `rnb` | `Ab` major | 104 | -20c | 57% | จูนต่ำ -20c |
| `T04` | Virginia Dust (ฝุ่นเวอร์จิเนีย) | `swag` | `F` minor | 98 | -50c | 51% | จูนต่ำ -50c |
| `T05` | Neon Clav (นีออนคลาฟ) | `swag` | `C#` minor | 102 | 0c | 50% | สวิงตรงเป๊ะ 50% |
| `T06` | Bounce Theory (ทฤษฎีเด้ง) | `swag` | `C` dorian | 92 | -30c | 53% | จูนต่ำ -30c, สเกล Dorian |
| `T07` | Crenshaw Sunset (อาทิตย์ตกเครนชอว์) | `gfunk` | `G` minor | 94 | 0c | 59% | สวิงสูง 59% |
| `T08` | Lowrider Thonburi (โลว์ไรเดอร์ธนบุรี) | `gfunk` | `E` dorian | 90 | 0c | 61% | สวิง 61%, สเกล Dorian |
| `T09` | Palm Boulevard (ปาล์มบูเลอวาร์ด) | `gfunk` | `Bb` minor | 96 | +15c | 58% | จูนสูง +15c |
| `T10` | Velvet Rain (ฝนกำมะหยี่) | `ballad` | `Eb` major | 84 | 0c | 52% | ช้า 84 BPM |
| `T11` | Last Slow Dance (เพลงช้าสุดท้าย) | `ballad` | `B` minor | 88 | 0c | 53% | บัลลาดไมเนอร์ |
| `T12` | Candle Letter (จดหมายแสงเทียน) | `ballad` | `Db` major | 92 | -10c | 54% | เปิด `Final Hook +1 semitone` อัตโนมัติ |

- **ชุดกลองทั้งหมด 8 ชุด (`DRUM_KIT_PRESETS`, `packages/presets/src/drum-kits.ts`)** (สำหรับแทร็ก 1–8):
  1. `kit_dry_va` — กลองแห้งเวอร์จิเนีย (`Dry VA`) *(alias: `kit_swag`)*
  2. `kit_thai_radio_2003` — กลองวิทยุไทย 2003 (`Thai Radio 2003`) *(alias: `kit_rnb`)*
  3. `kit_west_coast_thick` — กลองเวสต์โคสต์หนาหนัก (`West Coast Thick`) *(alias: `kit_gfunk`)*
  4. `kit_velvet_ballad` — กลองบัลลาดกำมะหยี่ (`Velvet Ballad`) *(alias: `kit_ballad`)*
  5. `kit_dusty_12bit` — กลองแซมเพลอร์ 12 บิต (`Dusty 12-bit`)
  6. `kit_bedroom_tape` — กลองเทปห้องนอน (`Bedroom Tape`)
  7. `kit_club_clap` — กลองคลับสแนร์-แคลป (`Club Clap`)
  8. `kit_rim_and_wood` — ริมช็อตและเครื่องเคาะไม้ (`Rim & Wood`)

- **พรีเซ็ตเครื่องดนตรีทั้งหมด 36 ชุด (`INSTRUMENT_PRESETS`, `packages/presets/src/instruments.ts`)** (สำหรับแทร็ก 9–16) + 1 dynamic alias:
  - **VintageEp (7)**: `ep_midnight_suitcase` (เปียโนไฟฟ้ามิดไนท์), `ep_glass_tine` (ไทน์แก้วใส), `ep_dusty_wurli` (เวิร์ลลีมีเขี้ยว), `ep_ballad_bell` (อีพีระฆังบัลลาด), `ep_soft_piano` (เปียโนนุ่มผสานอีพี), `ep_phased_seventies` (อีพีเฟเซอร์ยุค 70), `bell_night` (ระฆังยามค่ำ)
  - **GFunkLead (7 + 1 alias)**: `lead_west_whistle` (ลีดผิวปากเวสต์โคสต์), `lead_long_glide_saw` (ลีดซอว์สไลด์ยาว), `lead_talky` (ลีดเสียงพูดทอล์กบ็อกซ์), `lead_soft_sine` (ลีดไซน์นุ่มลมฟลูต), `lead_hook_square` (ลีดสแควร์ท่อนฮุก), `lead_dirty_mono` (ลีดโมโนแตกดิบ), `tex_vocal_ooh` (เสียงร้องอูว์ช็อป) + alias `lead_airy_flute` (ขลุ่ยลมสยาม — ใช้ใน T01 และใส่ใน JSON ได้ แต่ไม่โผล่ใน dropdown หน้ามิกซ์)
  - **PluckClav (8)**: `pluck_dry_clav` (คลาวิเนตแห้งคม), `pluck_nylon_mute` (กีตาร์ไนลอนมิวต์), `pluck_muted_pick` (กีตาร์ปิ๊กกระชับ), `pluck_fm_clav` (เอฟเอ็มคลาฟแก้ว), `pluck_brass_blip` (แตรสั้นสแวก), `pluck_kalimba` (คาลิมบาไม้กังวาน), `bell_music_box` (กล่องดนตรีใส), `bell_crystal_arp` (อาร์เปจจิโอคริสตัล)
  - **BalladStrings (8)**: `str_velvet_90s` (เครื่องสายกำมะหยี่ยุค 90), `str_solo_bow` (ไวโอลินสีเดี่ยว), `str_string_machine` (สตริงแมชชีนคอรัส), `str_silk_pad` (แพดผ้าไหม่นุ่ม), `str_choir_glass` (ประสานเสียงแก้วใส), `str_reverse_swell` (สเวลล์ค่อยๆ พุ่งเข้า), `tex_vinyl_air` (บรรยากาศแผ่นเสียง), `tex_tape_choir` (ประสานเสียงเทปเก่า)
  - **AnalogBass (6)**: `bass_round_finger` (เบสนิ้วกลมแน่น), `bass_funk_ladder` (ซินธ์เบสฟังก์แลดเดอร์), `bass_sub_pillow` (ซับเบสนุ่มลึก), `bass_808_glide` (808 สไลด์หนัก), `bass_picked_growl` (เบสปิ๊กคำราม), `bass_talkbox` (เบสทอล์กบ็อกซ์ฟังก์)

- **Master FX Presets 8 ชุด (`MASTER_FX_PRESETS`, `packages/presets/src/fx-presets.ts`)**: `มาสเตอร์คลีนพร้อมอัดร้อง` (`mst_vocal_ready_clean`, +2.0 dB), `มาสเตอร์อาร์แอนด์บีวิทยุไทย` (`mst_thai_radio_rnb`, +6.2 dB), `มาสเตอร์แห้งพุ่งดัง` (`mst_va_dry_loud`, +11.5 dB), `มาสเตอร์เวสต์โคสต์กว้าง` (`mst_west_coast_wide`, +9.8 dB), `มาสเตอร์บัลลาดโปร่งละมุน` (`mst_ballad_air`, +3.4 dB), `มาสเตอร์เทปกลางคืน` (`mst_tape_night`, +2.5 dB), `มาสเตอร์เกรน MPC` (`mst_mpc_crunch`, +4.2 dB), `เช็กลำโพงมือถือ` (`mst_phone_speaker_check`, +1.0 dB)
- **Channel FX Presets 8 ชุด (`CHANNEL_FX_PRESETS`)**: `อุ่นเทปยุค 2000`, `ตอกแห้งเวอร์จิเนีย`, `ประกายเวสต์โคสต์`, `ห้องสายกำมะหยี่ยุค 90`, `แซมเพลอร์ฝุ่นวินเทจ`, `คอรัสอีพีกว้าง`, `เพลตสแนร์คมฉ่ำ`, `กลูเบสแน่นโมโน` *(ปุ่มบน UI ยังไม่มี `onClick`)*

---

## 3. กลไก "ผสมแนวและจังหวะหลัก" และระบบสุ่ม (Engine Logic)

### 3.1 รายชื่อแนวเพลงทั้งหมด

มีทั้งหมด **4 แนวเท่านั้น** (`packages/contracts/src/tracks.ts:1`): `rnb` (`R&B 2000s`), `swag` (`Swag / Hip-Hop`), `gfunk` (`G-Funk`), `ballad` (`90s Ballad`) ไม่มีแนวอื่น

### 3.2 สูตรการผสมเปอร์เซ็นต์

- **คิดรวมกันเป็น 100% (normalize เป็นผลรวม 1.0)** (`BeatView.tsx:474-487`, `arrangement.ts:102-111`) พอคุณลากสไลเดอร์แนวใดแนวหนึ่ง ค่าใหม่จะถูกหารด้วยผลรวมทั้ง 4 แนวทันที
- **กรณีตั้ง 0% หมด**: บนหน้าจอมีเงื่อนไข `if (sum > 0)` จึงลากแนวสุดท้ายที่เหลือลง 0% ไม่ได้ แต่ถ้าส่ง `{ rnb: 0, swag: 0, gfunk: 0, ballad: 0 }` ผ่าน JSON ฟังก์ชัน `normalizeGenreWeights` จะคืนค่าเป็น `rnb: 1` (100% R&B)
- **กรณีตั้ง 100% หลายอัน**: ถ้าส่ง `{ rnb: 1, swag: 1, gfunk: 0, ballad: 0 }` ผ่าน JSON ระบบจะหารด้วยผลรวม 2 กลายเป็น 50% / 50%
- **จุดสำคัญมากเวลาแกะบีท**: น้ำหนักผสมแบบต่อเนื่อง (weighted average) ใช้คำนวณแค่ **4 ตัวเลข** ใน `blendGenreParams` (`arrangement.ts:137-153`) คือ `baseBpm`, `baseSwing`, `baseReverb`, `baseDelay` เท่านั้น ส่วน **แพทเทิร์นกลอง คอร์ด เบส เมโลดี้ วอยซิง และพรีเซ็ตเครื่องดนตรีทั้งหมด** ตัดสินใจจาก **`dominantGenre(weights)`** (แนวที่เปอร์เซ็นต์สูงที่สุดเพียงแนวเดียว หากคะแนนเท่ากันจะเรียงลำดับ `rnb > swag > gfunk > ballad`)

### 3.3 สิ่งที่แต่ละแนวเพลงเปลี่ยนจริงในโค้ด

| องค์ประกอบ | `rnb` (R&B 2000s) | `swag` (Swag / Hip-Hop) | `gfunk` (G-Funk) | `ballad` (90s Ballad) |
| :--- | :--- | :--- | :--- | :--- |
| BPM กลาง (`blendGenreParams`) | 100 (สุ่ม ±3 ตอนไม่ override) | 97 | 93 | 88 |
| Swing กลาง | 54.5% | 52.0% | 59.0% | 52.5% |
| Reverb / Delay Send กลาง | 0.24 / 0.14 | 0.08 / 0.06 | 0.28 / 0.24 | 0.44 / 0.18 |
| Snare Delay (`laidBack` 0→1) | `0` ถึง `+6` ms | `-3` ถึง `+3` ms | `+6` ถึง `+18` ms | `+2` ถึง `+10` ms |
| แพทเทิร์นกลอง & 6 Fills | สุ่มจากกริด T01–T03 + 6 fills R&B | สุ่มจากกริด T04–T06 + 6 fills Swag | สุ่มจากกริด T07–T09 + 6 fills G-Funk | สุ่มจากกริด T10–T12 + 6 fills Ballad |
| รูปแบบเบส (Track 9) | `bass_round_finger`, ยาว 4 step, ล็อก kick, สลับ 5th/octave ท้ายห้อง | `bass_808_glide`, ยาว 3 step, ถ้า density<0.5 เว้นจังหวะคี่ | `bass_funk_ladder`, ยาว 4 step, เติม chromatic approach step 14 ทุกห้อง | `bass_sub_pillow`, ยาว 8 step, เอาแค่ 2 คิกแรกของห้อง ไม่กระโดด octave |
| คอร์ด & Voicing | `drop2`, 2-5-1 / backdoor bVII13 / secondary dom; EP ตี step 0 & 11 (anticipation) | `rootless`, i–bVI–V7#9 / Neptunes bII vamp; EP ตี step 0,6,12; Pluck ตี 0,6,11 | `drop2`, i–iv–bVII13 / Dorian vamp | `spread` (ช่วงกว้าง), slash bass & sus4, เล่นยาวนุ่ม |
| เมโลดี้ (Track 12) | ช่วง MIDI 62–78, `lead_soft_sine` (T01=`lead_airy_flute`, T02=`str_velvet_90s`) | ช่วง MIDI 62–78, `lead_hook_square`, โน้ตสั้น 2–3 step | ช่วง MIDI **67–84** (สูงกว่าแนวอื่น), `lead_west_whistle` | ช่วง MIDI 62–78, `str_solo_bow`, โน้ตลากยาว 4–6 step |
| Preset EP / Pluck / Kit / Master | `ep_midnight_suitcase` / `pluck_nylon_mute` / `kit_thai_radio_2003` / `mst_thai_radio_rnb` | `ep_dusty_wurli` / `pluck_dry_clav` / `kit_dry_va` / `mst_va_dry_loud` | `ep_midnight_suitcase` / `pluck_nylon_mute` / `kit_west_coast_thick` / `mst_west_coast_wide` | `ep_ballad_bell` / `pluck_nylon_mute` / `kit_velvet_ballad` / `mst_ballad_air` |

### 3.4 ค่า `Seed` ล็อกอะไร และอะไรเปลี่ยนเมื่อกด `สุ่มบีทใหม่` vs หมุนปุ่มเอง

- **`Seed` (PRNG `Pcg32`, `packages/music-engine/src/rng.ts`)**: คุมความสุ่มทั้งหมดแบบ deterministic 100% ตั้งแต่การเลือกคีย์ (ถ้าไม่ override), คอร์ด, กริดกลอง, ลำดับฟิลล์, แรงตี (velocity), humanize timing, เมโลดี้ motif, โน้ตเบส, ลำดับ auto re-roll (ระบบสุ่มซ้ำอัตโนมัติสูงสุด 12 ครั้งจนผ่านกฎคุณภาพ M4 เช่น voice-leading, bass-kick lock ≥55%, anti-loop) และ seed ของซินธ์แต่ละแทร็ก (`seed + trackIndex * 131`)
- **กด `สุ่มบีทใหม่` (`BeatView.tsx:229-267, 444`)**: ขยับ `seed = (project.seed + 7919) >>> 0` แล้ว regen เพลงใหม่ แต่โค้ดส่ง `bpmOverride`, `keyRootOverride`, `scaleOverride`, `detuneCentsOverride`, `swingOverride` จากโปรเจกต์ปัจจุบันเข้าไปด้วย ดังนั้น **BPM, คีย์, สเกล, Detune และ Swing จะไม่เปลี่ยน** เปลี่ยนเฉพาะคอร์ด แพทเทิร์นกลอง เบส เมโลดี้ และโน้ตในแทร็กที่ไม่ได้กดล็อกไว้ (แทร็กที่ล็อกไว้จะถูกคัดลอกโน้ตเดิมกลับมาเหมือนเดิมเป๊ะ)
- **หมุน `BPM` หรือ `Detune` เอง**: แก้ค่าบน `project` ทันที **ไม่ regen โน้ตใหม่**
- **หมุน `Swing`, เปลี่ยน `คีย์`/`สเกล`, กด `โครง 64/88 ห้อง`, กด `ฮุคท้ายยกคีย์ +1`, หมุน 6 Human Sliders, หรือปล่อยเมาส์หลังปรับสัดส่วนแนว**: เรียก `regenerateWith({ seed: project.seed, ... })` คือใช้ seed เดิมสร้างโน้ตใหม่ทั้งหมด (แทร็กที่ล็อกไว้ยังคงเดิม)

### 3.5 สูตรการทำงานของ `Swing %` (และบั๊กช่วงค่าบน UI)

ใน `packages/music-engine/src/groove.ts:19-29` ใช้สูตร **MPC Swing** ช่วง **`50%–75%`**:
- `50%` = ตรงเป๊ะ (offset = 0 ms), `66.67%` ≈ triplet shuffle, `75%` = สวิงสูงสุด
- มีผลเฉพาะสเต็ปเขบ็ตสองชั้นลำดับคี่ (`stepInBar16 = 1, 3, 5, 7, 9, 11, 13, 15`) โดยคำนวณ:
  $$\text{eighthMs} = \frac{60000}{\text{BPM}} \times 0.5, \quad \text{offsetMs} = \left(\frac{\text{clamp}(\text{swingPercent}, 50, 75)}{100} - 0.5\right) \times \text{eighthMs}$$
  ตัวอย่างที่ 100 BPM (`eighthMs = 300 ms`) และ `swingPercent = 58%`: สเต็ปคี่จะเริ่มที่ `0.58 × 300 = 174 ms` (ช้ากว่าตรง 150 ms อยู่ `+24 ms`)
- **บั๊กสำคัญในโค้ดจริง**: ปุ่ม `Swing` ใน `BeatView.tsx:531-534` ตั้ง `min={0} max={35} defaultValue={12}` (และ `reference-analyzer.ts:262` ก็ส่งสเกล `0–35`) พอคุณหมุนปุ่ม `Swing` บนหน้าจอ ค่า `0–35` จะถูก `mpcSwing16thStartMs` clamp เป็น `50%` (ตรงเป๊ะ 0 ms) และไฟล์ JSON ที่มี `swingPercent < 50` จะไม่ผ่าน schema ตอนนำเข้ากลับ หากต้องการคุมสวิงจริง ๆ ให้ตั้งค่า `swingPercent` ระหว่าง `50–75` ในไฟล์ `.y2kproj.json` หรือใช้ค่าตั้งต้นจากเทมเพลต `T01–T12` โดยไม่ไปแตะปุ่ม `Swing`

---

## 4. โครงเพลง (`โครงเพลง` & `โครง 88 ห้อง`)

### 4.1 ชนิดท่อนและโครงสร้างสำเร็จรูปที่มี

Schema รองรับชื่อชนิดท่อน (`SectionSchema.kind`) 7 แบบ คือ `intro`, `verse`, `pre`, `hook`, `bridge`, `final_hook`, `outro` และตัวสร้างเพลงมีโครงสร้างสำเร็จรูป **2 แบบ** (`packages/music-engine/src/arrangement.ts:386-407`):

1. **`standard88` (โครง 88 ห้อง — 9 ท่อน)**: `Intro` (8) → `Verse 1` (16) → `Pre-Chorus` (4) → `Hook 1` (8) → `Verse 2` (16) → `Hook 2` (8) → `Bridge` (8) → `Final Hook` (16, เปิดครบ 16 แทร็ก) → `Outro` (4)
2. **`short64` (โครง 64 ห้อง — 8 ท่อน)**: `Intro` (8, โดยห้อง 1–4 ไม่มีกลองและเบส ห้อง 5–8 กลองกับเบสเข้า) → `Verse 1` (8) → `Pre-Chorus 1` (8) → `Hook 1` (8) → `Verse 2` (8) → `Pre-Chorus 2` (8) → `Hook 2` (8) → `Final Hook` (8, จบแบบ hard cut ไม่มี Outro)

ระหว่างท่อน ระบบจะหมุนเวียน transition 6 แบบ (`fill`, `dropout`, `riser`, `filter_sweep`, `reverse`, `tape_stop`) โดย `dropout` จะตัดกลอง 2 จังหวะสุดท้ายของท่อน และ `riser`/`reverse`/`tape_stop` จะวางโน้ต Crash/FX ลงแทร็ก 8 ที่สเต็ป 8 ของห้องสุดท้าย

### 4.2 สิ่งที่แก้ได้และแก้ไม่ได้จริงในหน้า `โครงเพลง`

- **เพิ่มความยาวรวมเกิน 88 ห้อง**: ทำได้จริงผ่านปุ่ม `+2x` (ทำซ้ำท่อน) ซึ่งคัดลอกทั้งท่อนและ `project.notes` ในท่อนนั้นไปต่อท้ายเพลง
- **แก้จำนวนห้องของแต่ละท่อน**: ในโหมด `Pro` มีเฉพาะปุ่ม `+4` (เพิ่มทีละ 4 ห้อง ตันที่ 16 ห้อง ไม่มีปุ่มลดห้อง `-4`) และ **แก้เฉพาะ `sections[].lengthBars`/`startBar` ไม่ได้ยืดหรือเลื่อนโน้ตตาม**
- **สลับท่อน (`<` / `>`)**: สลับเฉพาะลำดับใน array `sections` **ไม่ได้ย้ายโน้ตใน `project.notes` ตาม**
- **เปิด/ปิดแทร็กรายท่อน (`เปิด` / `—`)**: อัปเดตเฉพาะ `sections[].activeTracks` **แต่ `projectNotesToPlanEvents` ไม่ได้เช็ก `activeTracks`** จึงไม่ปิดเสียงโน้ตที่มีอยู่แล้วตอนเล่นหรือส่งออก (หากต้องการปิดจริงต้องลบโน้ตช่วงนั้นในหน้า `โน้ต` หรือแก้ใน JSON)
- **ตั้งค่า Energy / Density รายท่อน**: **ทำไม่ได้บน UI** กราฟ Energy Curve วาดจาก `section.energyTarget` เพื่อดูอย่างเดียว และ `ความแน่น` (`density`) ในหน้า `บีท` ปรับรวมทั้งเพลง

---

## 5. โน้ต แพทเทิร์น และเครื่องดนตรี (`โน้ต`)

### 5.1 แทร็กทั้ง 16 แทร็กในแอป

| แทร็ก | ID / ชื่อบน UI | Bus | MIDI Pitch กลอง (GM) | หน้าที่และ Preset เริ่มต้น (R&B) |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `Kick` (คิก) | drums | 36 | กระเดื่อง (`kit_thai_radio_2003`) |
| 2 | `Snare` (สแนร์) | drums | 38 | สแนร์ (`kit_thai_radio_2003`) |
| 3 | `Clap` (แคลป) | drums | 39 | ตบมือซ้อนจังหวะ 2 และ 4 |
| 4 | `Rim/Clave` (ริม/คลาเว) | drums | 37 | ริมช็อต / คลาเว (แพนขวา +0.2) |
| 5 | `Closed Hat` (ไฮแฮตปิด) | drums | 42 | ไฮแฮตปิด (แพนซ้าย -0.15) |
| 6 | `Open Hat` (ไฮแฮตเปิด) | drums | 46 | ไฮแฮตเปิด (แพนขวา +0.18) |
| 7 | `Shaker/Perc` (เชคเกอร์) | drums | 70 (คองกา 62–64 ในฟิลล์ G-Funk) | เชคเกอร์ / เพอร์คัสชัน |
| 8 | `FX/Riser` (เอฟเฟกต์) | drums | 49 / 55 | แครช / Transition FX |
| 9 | `Bass` (เบส) | bass | โน้ตเบส (MIDI ~28–50) | เบสโมโน (width 0, Sidechain จาก Kick อัตโนมัติ), `bass_round_finger` |
| 10 | `Main Chords` (คอร์ดหลัก) | music | คอร์ด 4 โน้ต (MIDI 48–76) | เปียโนไฟฟ้า (`ep_midnight_suitcase`) |
| 11 | `Counter/Pluck` (พลัค/คลาฟ) | music | คอร์ดสับจังหวะ | กีตาร์มิวต์ / คลาวิเนต (`pluck_nylon_mute`) |
| 12 | `Lead` (ลีด) | music | เมโลดี้ (MIDI 62–84) | ทำนองหลัก (เว้นว่างใน Verse เพื่อพื้นที่เสียงร้อง), `lead_soft_sine` |
| 13 | `Strings/Pad` (สตริง/แพด) | music | แพดยาวทั้งห้อง | สตริงส์/แพดกว้าง (`str_velvet_90s`, width 1.25) |
| 14 | `Arp/Bell` (อาร์ป/เบลล์) | music | อาร์เปจจิโอ +1 octave | เบลล์/อาร์ป (`bell_crystal_arp`) |
| 15 | `Vocal Chop/Texture` (เทกซ์เจอร์) | music | ทำนองเสริมช่วง MIDI 55–71 | เลเยอร์เสริม Final Hook (`tex_vocal_ooh`) |
| 16 | `Extra Sampler` (แซมเพลอร์) | music | คอร์ดสับเสริม | เลเยอร์เสริม Final Hook / ปลายทาง `→ T16` (`pluck_muted_pick`) |

### 5.2 วิธีแก้ไขโน้ตและจังหวะ

- **Drum Step Sequencer (`NotesView.tsx:378-480`)**: แก้ได้เฉพาะแทร็ก 1–8 และเฉพาะ **ห้อง 1–4** (64 สเต็ป, แสดงห้องละ 16 สเต็ปแบบ 2×8) มีตัวช่วยสร้างแพทเทิร์น `Euclidean` (กำหนดความยาววงรอบ `Polymeter` 4–32 สเต็ป และจำนวนครั้งตี `1–16` แล้วปูทับ 4 ห้อง) และตั้ง `Nudge` (-20..+20 ms ในโหมด Pro) — ตัวเลือก `Prob`, `Ratchet`, `เงื่อนไข` บันทึกลง JSON เฉย ๆ ยังไม่มีผลต่อการเล่นเสียงจริง
- **Piano Roll (`NotesView.tsx:483-652`)**: แก้ได้เฉพาะแทร็ก 9–16 แสดงครั้งละ 2 ห้อง (เลื่อนหน้าต่างในโหมด `เลื่อน` ได้ห้อง 0–60) ช่วงโน้ตที่วาดและมองเห็นคือ **MIDI 42–84 (F#2–C6)** แถวที่เป็นโน้ตในสเกลจะไฮไลต์สีอ่อน มี Ghost notes จากแทร็ก 9–13, โหมด `วาด` (แตะซ้ำเพื่อยืดโน้ตทีละ 1/16), `ลบ`, `เลือก`, แถบ Velocity (แตะปรับทีละ +14), และปุ่มแก้ทั้งแทร็ก (`Quantize 0–100%`, `+8va`, `-8va`, `Legato`, `Strum`)
- **การเล่นสด**:
  - คีย์บอร์ดคอมพิวเตอร์ **`A–K`** (`App.tsx:129-143`): แมปโครมาติก 1 อ็อกเทฟ C4–C5 (`A=C4, W=C#4, S=D4, E=Eb4, D=E4, F=F4, T=F#4, G=G4, Y=Ab4, H=A4, U=Bb4, J=B4, K=C5`) เล่นสดเข้า **แทร็ก 10 เท่านั้น** (อัดไม่ได้)
  - **`Scale-Lock Keyboard`** (หน้า `โน้ต`): 15 ปุ่มในสเกล เล่นแทร็กที่เลือกบน Piano Roll
  - **`G-Funk Glide Ribbon`** (หน้า `โน้ต`): ลากนิ้วซ้าย-ขวาช่วง MIDI 60–84 เล่นเข้าแทร็ก 12 ตลอด
  - **`Pad 4×4`** และ **`Chord Pad 8 ช่อง`** (หน้า `บีท`) และ **Web MIDI** (หน้า `มิกซ์`, ส่งเข้าแทร็ก 10)

### 5.3 ชนิดซาวด์และการสังเคราะห์เสียง

ตัวกำเนิดเสียงทั้งหมด **ไม่ใช่ Web Audio API oscillator nodes และไม่ใช่ sample-based** แต่เป็น **Rust DSP คอมไพล์เป็น WebAssembly (`dsp_core.wasm`)** รันใน `AudioWorklet` (`apps/web/public/worklet/dsp-processor.js`) มี 6 Engine หลักคือ `VintageEp`, `GFunkLead`, `PluckClav`, `BalladStrings`, `AnalogBass` (4 โหมดย่อย: `Sub`, `FunkAnalog`, `FingeredElectric`, `Glide808`), และ `ProDrums` (สังเคราะห์ครบ 8 ชิ้นกลอง) เลือกใช้ผ่าน 36 Instrument Presets (+ `lead_airy_flute`) และ 8 Drum Kit Presets ตามรายการในหัวข้อ 2.2

---

## 6. การมิกซ์และเอฟเฟกต์ (`มิกซ์` & `ฟัง`)

เพื่อให้ตั้งค่าแล้วได้ยินผลจริง แยกตัวควบคุมในระบบออกเป็น 3 กลุ่มดังนี้

### 6.1 ปรับได้จากหน้าจอและมีผลต่อเสียงจริง

- **ต่อแทร็ก (16 แทร็ก)**: `Fader` (`-36` ถึง `+6 dB`, step `0.1`, บวกรวมกับ `outputTrimDb` ของพรีเซ็ตและ `pieceGain`/`roleGain` ใน `live-engine.ts:101-135`), `Pan` (`-1` ซ้ายสุด ถึง `+1` ขวาสุด), `M` (Mute), `S` (Solo), `Preset`, `Send Reverb` (`sendA` `0–1`), `Send Delay` (`sendB` `0–1`)
- **Drum Designer (หน้า `มิกซ์`)**: `Drum Tune` และ `Drum Punch` ส่งเข้า `updateTrackMacro(1, 0, v)` และ `(1, 1, v)` สด แต่ใน `ProDrums` macro 0 คือเปลี่ยน Kit และ macro 1 คือ Tune และค่านี้ไม่บันทึกลง JSON
- **Master Bus (หน้า `มิกซ์` & `ฟัง`)**:
  - `Vocal-Ready` / `Loud Demo` และปุ่ม `MASTER_FX_PRESETS`: สลับโหมด Limiter + `makeupDb` สด
  - **ข้อควรระวังเรื่อง `masterMode`**: ใน `live-engine.ts:90` และ `song-renderer.ts:57` เขียนว่า `const loudDemo = project.masterMode === 'loud_demo' ? true : masterPreset.loudDemo;` ซึ่งพรีเซ็ตของ `rnb`, `swag`, `gfunk` มี `masterPreset.loudDemo = true` อยู่แล้ว ทำให้ตอนโหลดโปรเจกต์ใหม่หรือตอน Export แนวทั้งสามนี้จะทำงานในโหมด `loudDemo = true` แม้ `project.masterMode` จะเป็น `'vocal_ready'` ก็ตาม (มีแค่ `ballad` ที่ `masterPreset.loudDemo = false`)
  - ปุ่ม `A: มิกซ์ปัจจุบัน` / `B: Bypass Master` (หน้า `ฟัง`): ปิด-เปิด Master Limiter/Glue เพื่อเทียบความดัง

### 6.2 มีบนหน้าจอแต่ยังไม่ต่อเข้า DSP (ปรับแล้วเสียงไม่เปลี่ยน)

- `4-Band Parametric EQ` (`EqCurve`), `Color Rack Slot 1`, `Color Amt`, `Sidechain Kick: เปิด/ปิด` และปุ่ม `CHANNEL_FX_PRESETS` 8 ปุ่มในหน้าต่าง `ปรับเสียง` ของ `MixView.tsx`
- หัวข้อ `Mix Doctor` บนหน้า `มิกซ์`: ฟังก์ชัน `runMixDoctor` มีอยู่ใน `packages/analyzer/src/mix-doctor.ts` แต่ยังไม่มีปุ่มเรียกใช้งานบน UI

### 6.3 เอฟเฟกต์ที่ทำงานจริงใน Rust DSP (คุมได้ผ่านการเลือก Preset / แนวเพลง)

- **Channel Strip (`crates/dsp-core/src/mixer.rs`)**: 4-Band Parametric EQ (Peak/LowShelf/HighShelf) + Color Rack สูงสุด 4 สล็อตจาก 8 โมดูล (`Tape`, `Vinyl`, `WowFlutter`, `Bitcrush`, `Chorus`, `Phaser`, `TransientShaper`, `AutoWah`) + Stereo Width (M/S) — ค่าทั้งหมดดึงจากพรีเซ็ตที่เลือกบนแทร็กนั้น
- **Compressor & Sidechain (`song-renderer.ts:113-118`, `live-engine.ts:136-141`)**: แทร็ก 9 (Bass) เปิด Sidechain จากแทร็ก 1 (Kick) อัตโนมัติ (Threshold `-18 dB`, Ratio `3.8:1`, Attack `8 ms`, Release `115 ms`); แทร็ก 10 (Chords) และ 13 (Strings) เปิด Compressor (`-16 dB`, `2.2:1`, `20 ms`, `140 ms`)
- **Send A (FDN Reverb) & Send B (Tempo-Synced Delay)**: ค่า `reverbDecayS`, `reverbDamp`, `delayBeats`, `delayFeedback` ถูกกำหนดตาม `getMasterPresetForGenre(dominantGenre)` (เช่น `swag` รีเวิร์บสั้น 0.75s, `ballad` ยาว 2.40s) คุณปรับได้เฉพาะปริมาณที่ส่งจากแต่ละแทร็กผ่าน `Send Reverb`/`Send Delay`
- **Master Chain (`crates/dsp-core/src/master.rs`)**: Bus Glue Compressor (`-16 dB`, `2:1`, `25 ms`/`120 ms`) → Lookahead True-Peak Limiter (lookahead `3.0 ms` ช่วง `1.5–5.0 ms`, ceiling `-1.0 dBTP`) → BS.1770 LUFS & True Peak Meter แสดงผลในหน้า `ฟัง`

---

## 7. การบันทึก / Export / Import และโครงสร้างข้อมูล

### 7.1 ฟอร์แมตที่ Export และ Import ได้จริง

| ประเภท | Export | Import | รายละเอียดจากโค้ดจริง |
| :--- | :--- | :--- | :--- |
| **WAV** | ได้ (แพ็กใน `.zip` ZIP64) | ไม่ได้สำหรับเล่นเป็นเพลง *(โหลดวิเคราะห์ในหน้า `ฟัง` ได้)* | 44.1 kHz (Polyphase Sinc) หรือ 48 kHz (Native), 16-bit (TPDF Dither) หรือ 24-bit PCM, ตัวเลือกบันทึกแทร็กโมโนเป็น Mono, ปุ่ม `ส่งออกเวอร์ชัน 0c (A440)` เมื่อเพลงถูก detune |
| **MP3** | **ไม่พบในโค้ด** | วิเคราะห์ในหน้า `ฟัง` ได้ (ผ่าน `decodeAudioData`) | ส่งออกเสียงเป็น WAV เท่านั้น (ส่วนไมค์ร้องไกด์ในหน้า `มิกซ์` ดาวน์โหลดเป็น `.webm`) |
| **MIDI (`.mid`)** | ได้ (SMF Type-1, PPQ 960) | ได้ (แบบจำกัด) | Export: `00_Full_Arrangement.mid` + แยก 16 แทร็ก, กลองอยู่ Ch 10 (GM map), ฝัง RPN 0,1 Fine Tuning และ Section Markers. Import (หน้า `มิกซ์`): สแกน byte `0x90` สูงสุด 128 โน้ตวางเรียงทุก 480 tick ลงแทร็ก 10 (ไม่รักษาจังหวะเดิม) |
| **Production Sheet** | ได้ (`Production_Sheet.html`) | — | ไฟล์ HTML ออฟไลน์สรุปรายชื่อไฟล์, LUFS, True Peak, คีย์, BPM แนบในทุกแพ็ก ZIP |
| **โปรเจกต์ JSON** | ได้ (`.y2kproj.json`) | ได้ (จำกัด 16 MB) | เก็บโครงสร้าง `ProjectV1` เต็มชุด นำเข้าผ่าน `ExportSheet` |
| **โปรเจกต์ Pack** | ได้ (`.y2kpack`) | ได้ (จำกัด 128 MB, 512 ไฟล์) | ZIP64 STORE เก็บ `project.y2kproj.json` + `samples/*` |
| **ลิงก์แชร์** | ได้ (`#share=z1.<b64url>`) | ได้ (เปิด URL ทันที) | บีบอัด JSON ด้วย `deflate-raw` (สร้างไม่ได้ถ้าแนบ user sample) |

**แพ็กส่งออก ZIP64 ทั้ง 6 แพ็ก (`ExportSheet.tsx:35-70`, `export-pipeline.ts:23-85`)**:
1. `bandlab_vocal_ready` (ค่าเริ่มต้นมือถือ, 44.1k/16-bit): 8 Wet grouped stems (`01_Kick`, `02_Snare_Clap_Rim`, `03_Hats_Perc`, `04_Bass`, `05_Chords`, `06_Pluck_Arp`, `07_Lead_Texture`, `08_Strings_FX` เลือกย้าย T16 ลงกลุ่มไหนก็ได้) + Master + MIDI + Production Sheet
2. `two_track`: Instrumental Master เดี่ยว + Production Sheet
3. `pro_stems` (ค่าเริ่มต้นเดสก์ท็อป, 48k/24-bit): 16 Wet + 16 Dry + Master 24-bit + Master 16/44.1 + MIDI + Production Sheet
4. `midi_only`: `00_Full_Arrangement.mid` + MIDI แยก 16 แทร็ก + Production Sheet
5. `section_loops`: ตัดลูปตามท่อน + MIDI + Production Sheet *(**บั๊กในโค้ดจริง `export-pipeline.ts:488-489, 597-598`**: `masterL`/`masterR` ถูกเคลียร์เป็นอาเรย์ว่างก่อนถึงบล็อกตัดลูป ทำให้ไฟล์ WAV ลูปในแพ็กนี้ได้ความยาว 0 sample)*
6. `custom`: 16 Wet + Master + MIDI + Production Sheet ตาม Sample Rate / Bit Depth ที่เลือก

### 7.2 การจัดเก็บในเบราว์เซอร์ (`localStorage` vs `IndexedDB`)

- **`localStorage`**: ไม่ได้เก็บโปรเจกต์เพลง เก็บแค่ 2 key คือ `y2k-theme` (`"kati"` หรือ `"night"`) และ `y2k_sound_lab_presets_v1` (พรีเซ็ตของหน้าซ่อน `#/sound-lab`)
- **`IndexedDB`** (`apps/web/src/state/project-store.ts:443-587`): ชื่อฐานข้อมูล `y2k-beatstation-db` (version 1) มี 3 object stores:
  - `projects` (`keyPath: 'id'`): เก็บอ็อบเจกต์ `ProjectV1` ของทุกโปรเจกต์
  - `snapshots` (`keyPath: 'id'`): เก็บ `{ id, projectId, name, createdAt, project }`
  - `meta` (`keyPath: 'key'`): เก็บ `autosave_latest` (บันทึกอัตโนมัติหลังหยุดแก้ 750 ms)
- **Undo/Redo**: เก็บใน RAM (`HistoryStore` สูงสุด 600 ขั้น) ไม่บันทึกลงดิสก์

### 7.3 โครงสร้าง Schema `ProjectV1` สำหรับสร้างไฟล์นำเข้าโดยตรง

อ้างอิงจาก `packages/contracts/src/project.ts` (validate ด้วย Zod):
- **จังหวะและหน่วยเวลา**: `PPQ = 960` ticks/beat → **1 ห้อง (4/4) = `3840` ticks**, **1 สเต็ป (1/16) = `240` ticks**
- **ฟิลด์ที่ต้องระวัง**:
  - `schemaVersion`: ต้องเป็น `1`
  - `bpm`: `60`–`180` (บน UI หมุนได้ 65–145 แต่ JSON รับถึง 180)
  - `scale`: `'major' | 'minor' | 'dorian'`
  - `detuneCents`: `-100` ถึง `+100`
  - `swingPercent`: **ต้องอยู่ระหว่าง `50`–`75` เท่านั้น** (ถ้าใส่น้อยกว่า 50 import จะ error)
  - `genreWeights`: `{ rnb, swag, gfunk, ballad }` แต่ละตัว `0`–`1`
  - `tracks`: **ต้องมีครบ 16 รายการพอดี** (`trackIndex` `1`–`16`) และใส่ `presetId` ตามรายการในหัวข้อ 2.2
  - ฟิลด์ที่ schema บังคับหรือรับค่าได้แต่ตัวเล่น/Export **ไม่ได้อ่านจริง**: `tuneDrumsWithSong`, `sections[].activeTracks`, `sections[].energyTarget`, `tracks[].trimDb`, `tracks[].phaseInvert`, `tracks[].detuneCents`, `tracks[].microTimingMs`, `tracks[].width`, `notes[].probability`, `notes[].ratchet`

### 7.4 ตัวอย่าง `.y2kproj.json` (ผ่านการตรวจสอบ `parseAndMigrateProject` จริงแล้ว)

คุณสามารถให้ AI แก้ `bpm`, `keyRoot`, `scale`, `tracks[].presetId`, `tracks[].volumeDb`, `sections` และสร้าง `notes` ลงในโครงนี้แล้วบันทึกเป็นไฟล์ `.y2kproj.json` เพื่อนำเข้าผ่านปุ่ม `ส่งออก` → `นำเข้าไฟล์ .y2kproj.json หรือ .y2kpack` ได้ทันที:

```json
{
  "schemaVersion": 1,
  "id": "custom_rnb_demo_01",
  "title": "Reference Beat Demo",
  "seed": 1101,
  "bpm": 100,
  "keyRoot": "D",
  "scale": "minor",
  "detuneCents": 0,
  "tuneDrumsWithSong": false,
  "swingPercent": 55,
  "genreWeights": { "rnb": 1, "swag": 0, "gfunk": 0, "ballad": 0 },
  "masterMode": "vocal_ready",
  "sections": [
    { "id": "s_intro", "name": "Intro", "kind": "intro", "startBar": 0, "lengthBars": 4, "activeTracks": [1, 2, 5, 9, 10, 12], "energyTarget": 0.5 },
    { "id": "s_hook", "name": "Hook 1", "kind": "hook", "startBar": 4, "lengthBars": 4, "activeTracks": [1, 2, 3, 5, 9, 10, 11, 12, 13], "energyTarget": 0.9 }
  ],
  "tracks": [
    { "trackIndex": 1, "presetId": "kit_thai_radio_2003", "volumeDb": -0.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0, "sendB": 0, "width": 0 },
    { "trackIndex": 2, "presetId": "kit_thai_radio_2003", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 },
    { "trackIndex": 3, "presetId": "kit_thai_radio_2003", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 },
    { "trackIndex": 4, "presetId": "kit_thai_radio_2003", "volumeDb": -3.5, "pan": 0.2, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 },
    { "trackIndex": 5, "presetId": "kit_thai_radio_2003", "volumeDb": -3.5, "pan": -0.15, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 },
    { "trackIndex": 6, "presetId": "kit_thai_radio_2003", "volumeDb": -3.5, "pan": 0.18, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 },
    { "trackIndex": 7, "presetId": "kit_thai_radio_2003", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 },
    { "trackIndex": 8, "presetId": "kit_thai_radio_2003", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 },
    { "trackIndex": 9, "presetId": "bass_round_finger", "volumeDb": -2.0, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0, "sendB": 0, "width": 0 },
    { "trackIndex": 10, "presetId": "ep_midnight_suitcase", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0.14, "width": 1 },
    { "trackIndex": 11, "presetId": "pluck_nylon_mute", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0.14, "width": 1 },
    { "trackIndex": 12, "presetId": "lead_airy_flute", "volumeDb": -3.0, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0.14, "width": 1 },
    { "trackIndex": 13, "presetId": "str_velvet_90s", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1.25 },
    { "trackIndex": 14, "presetId": "bell_crystal_arp", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 },
    { "trackIndex": 15, "presetId": "tex_vocal_ooh", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 },
    { "trackIndex": 16, "presetId": "pluck_muted_pick", "volumeDb": -3.5, "pan": 0, "mute": false, "solo": false, "locked": false, "phaseInvert": false, "trimDb": 0, "detuneCents": 0, "microTimingMs": 0, "sendA": 0.24, "sendB": 0, "width": 1 }
  ],
  "notes": [
    { "id": "k_0", "trackIndex": 1, "tick": 0, "durationTicks": 240, "pitch": 36, "velocity": 118, "microTimingMs": 0, "fineTuneCents": 0, "pan": 0, "probability": 1, "ratchet": 1 },
    { "id": "s_4", "trackIndex": 2, "tick": 960, "durationTicks": 240, "pitch": 38, "velocity": 112, "microTimingMs": 3, "fineTuneCents": 0, "pan": 0, "probability": 1, "ratchet": 1 },
    { "id": "h_2", "trackIndex": 5, "tick": 480, "durationTicks": 240, "pitch": 42, "velocity": 90, "microTimingMs": 0, "fineTuneCents": 0, "pan": -0.12, "probability": 1, "ratchet": 1 },
    { "id": "b_0", "trackIndex": 9, "tick": 0, "durationTicks": 945, "pitch": 38, "velocity": 114, "microTimingMs": 0, "fineTuneCents": 0, "pan": 0, "probability": 1, "ratchet": 1 },
    { "id": "ep_0_0", "trackIndex": 10, "tick": 0, "durationTicks": 2380, "pitch": 50, "velocity": 88, "microTimingMs": 0, "fineTuneCents": 0, "pan": -0.1, "probability": 1, "ratchet": 1 },
    { "id": "ep_0_1", "trackIndex": 10, "tick": 0, "durationTicks": 2380, "pitch": 53, "velocity": 92, "microTimingMs": 5, "fineTuneCents": 0, "pan": 0, "probability": 1, "ratchet": 1 },
    { "id": "ep_0_2", "trackIndex": 10, "tick": 0, "durationTicks": 2380, "pitch": 57, "velocity": 94, "microTimingMs": 10, "fineTuneCents": 0, "pan": 0.1, "probability": 1, "ratchet": 1 },
    { "id": "ep_0_3", "trackIndex": 10, "tick": 0, "durationTicks": 2380, "pitch": 60, "velocity": 96, "microTimingMs": 14, "fineTuneCents": 0, "pan": 0.12, "probability": 1, "ratchet": 1 }
  ],
  "createdAt": "2026-12-27T00:00:00.000Z",
  "updatedAt": "2026-12-27T00:00:00.000Z"
}
```

---

## 8. ข้อจำกัดของแอป (สิ่งที่ปรับเองไม่ได้ / ทำไม่ได้จริงในโค้ด)

- **808 Glide / Portamento**: *ความจริงในโค้ดคือทำได้ใน DSP* (`AnalogBass` โหมด `Glide808` ผ่านพรีเซ็ต `bass_808_glide` และ `GFunkLead` มี glide `0–220 ms`) แต่จะทำงานเฉพาะตอนโน้ต 2 ตัวซ้อนทับกัน (legato) ซึ่งตัวสุ่มเบสวางโน้ตไม่ซ้อน (`-15 ticks`) และไม่มีปุ่มปรับเวลา glide บนหน้าหลัก ถ้าอยากได้เสียง 808 slide ต้องเลือกพรีเซ็ต `bass_808_glide` แล้วขยายความยาวโน้ตให้ซ้อนกันใน Piano Roll หรือเขียนลง JSON
- **ใส่ Sample เอง (`.wav` / `.sf2`)**: แม้หน้า `มิกซ์` จะมีปุ่มโหลดไฟล์และ `packages/audio-engine` มีโค้ด SF2/Chopper อยู่จริง แต่ **ยังไม่ได้ต่อเข้า `LiveAudioEngine` หรือ AudioWorklet** จึงยังเล่นหรือเรนเดอร์ sample ที่คุณอัปโหลดออกมาเป็นเสียงไม่ได้
- **Time Signature**: ล็อกตายที่ **4/4** ทั้งระบบ (`TICKS_PER_BAR = 3840`, MIDI meta `4/4`) เปลี่ยนเป็น 3/4 หรือ 6/8 ไม่ได้
- **ปิด Humanize ตอนสุ่ม**: ปิดให้เหลือ 0 ms ไม่ได้ (`humanizeMs = 1.5 + laidBack * 4.5`) แต่ถ้าเขียนโน้ตเองผ่าน Piano Roll หรือ JSON (`microTimingMs: 0`) จะตรงกริด 0 ms เป๊ะ
- **EQ / Color Rack / Sidechain / Reverb-Delay Parameters**: ปรับแต่งเองบน UI ไม่ได้จริง (ตัวปรับใน `ปรับเสียง` หน้า `มิกซ์` ยังเป็น state เฉย ๆ ยกเว้น `Preset` กับระดับ `Send Reverb`/`Send Delay`) ต้องคุมโทนผ่านการเลือก Preset และแนวเพลงหลักแทน
- **การแก้ไขโครงสร้างเพลงและโน้ตที่ยังจำกัด**:
  - เปลี่ยนสเกลนอกเหนือจาก `Major`, `Minor`, `Dorian` ไม่ได้
  - ปุ่ม `Swing` บนหน้า `บีท` (และ Analyzer) ใช้สเกล `0–35%` ผิดจาก Engine (`50–75%`) ทำให้หมุนแล้วกลายเป็นตรงเป๊ะ 50%
  - ตารางเปิด-ปิดแทร็กในหน้า `โครงเพลง` ไม่กรองโน้ตตอนเล่น/ส่งออก และการย้าย/ยืดท่อนไม่ย้ายโน้ตตาม
  - Drum Step Sequencer แก้ได้แค่ห้อง 1–4 และ `Probability`/`Ratchet`/`เงื่อนไข` ยังไม่ถูกอ่านตอนเล่นหรือ Export
  - Piano Roll แสดงเฉพาะแทร็ก 9–16 และช่วงโน้ต **MIDI 42–84 (F#2–C6)** จึงมองไม่เห็นและวาดโน้ตเบสที่ต่ำกว่า F#2 บนหน้าจอไม่ได้ (ต้องแก้ผ่าน JSON)
  - คีย์ `A–K` เล่นได้เฉพาะแทร็ก 10 และอัดไม่ได้; Pad `อัดสด Overdub` มีบั๊กวางโน้ตลงตำแหน่งเวลา 0.5 วินาทีคงที่
  - `Automation Lane`, `Freeze`, `MIDI Learn`, `Count-in`, ปุ่ม `CHANNEL_FX_PRESETS` และ `Mix Doctor` ยังไม่มีผลต่อเสียงจริง
  - Export เป็น **MP3** ไม่ได้, แพ็ก `section_loops` มีบั๊กไฟล์ WAV ลูปว่าง 0 sample, และ `tuneDrumsWithSong` ถูก hardcode เป็น `false` ในตัวเล่น/เรนเดอร์ (จูนกลองตามเพลงไม่ได้)

---

## 9. ประเมินความเป็นไปได้ของฟีเจอร์แกะเสียงเบื้องต้น (ไม่ต้องแก้โค้ด)

### 9.1 สิ่งที่มีอยู่ในโค้ดแล้วตอนนี้

ระบบอัปโหลดไฟล์เสียงฝั่ง Client-side 100% **มีอยู่แล้วในหน้า `ฟัง`** (`apps/web/src/views/ListenView.tsx:108-180, 324-433`, `apps/web/src/workers/analyzer-worker.ts`, `packages/analyzer/src/reference-analyzer.ts`) โดยไม่พึ่งไลบรารี DSP ภายนอกเลย (เขียน Radix-2 FFT เองใน TypeScript ล้วน) และรองรับไฟล์เสียงทุกชนิดที่เบราว์เซอร์ถอดรหัสได้ผ่าน `AudioContext.decodeAudioData` (รวมทั้ง **MP3, WAV, M4A/AAC, OGG**)

สิ่งที่วิเคราะห์ได้อยู่แล้วตอนนี้:
- **BPM** (64–152 BPM ละเอียด 0.1 BPM + Half/Double + ความมั่นใจ): ใช้ Spectral Flux + Comb-reinforced Autocorrelation บนช่วง 60 วินาที (decimate เหลือ ~12 kHz)
- **คีย์คร่าว ๆ (Top 3, Major/Minor)** + **Tuning Offset (-50..+50c)** + **5-Band Balance**: ใช้ FFT 4096 สุ่ม 64 เฟรม + Parabolic peak + Chroma แก้จูนแล้วเทียบ Krumhansl-Kessler + Diatonic purity + น้ำหนักย่านเบส
- **กราฟ Energy และแบ่งท่อน**: คำนวณ `energyMap` (0..1 สูงสุด 128 บล็อก) และ `sections[]` (checkerboard novelty) **ส่งกลับมาครบแล้ว** แต่หน้า `ListenView.tsx` ยังไม่ได้วาด `energyMap` เป็นกราฟ SVG แสดงให้เห็น (แสดงแค่จำนวนท่อน)
- **Loudness / True Peak / Stereo Width / Swing**: มีครบ (แต่ค่า Swing ที่คำนวณยังเป็นสเกล 0–35% ไม่ตรงกับ 50–75% ของตัวสร้างเพลง)

สิ่งที่ **ยังไม่มี** ในโค้ดปัจจุบัน:
- **แกะแพทเทิร์นจังหวะกลองเบื้องต้น** (Kick / Snare / Hi-Hat 16 สเต็ป): ยังไม่มี มีแค่ onset flux รวมทุกย่านสำหรับหา BPM
- **ผลวัดความแม่นบนเพลงจริง**: เกณฑ์ทดสอบใน repo (`m8-analyzer.test.ts`: BPM ≥95%, Key ≥85%, ไฟล์ 10 นาทีเสร็จ <2.5 วินาที) ทดสอบบนเพลงสังเคราะห์เท่านั้น บนเพลงจริงที่มีเสียงร้องและเครื่องดนตรีซับซ้อนความแม่นคีย์จะลดลงและยังไม่ได้เก็บตัวเลขวัดจริง

### 9.2 ผลกระทบต่อประสิทธิภาพบนมือถือ

- **CPU ใน Web Worker**: อัลกอริทึมปัจจุบันเบาอยู่แล้วเพราะตัดช่วงวิเคราะห์ BPM เหลือ 60 วินาทีที่ 12 kHz, สุ่มแค่ 64 เฟรม FFT สำหรับคีย์ และใช้ stride sampling สำหรับ Energy map จึงไม่ทำให้หน้าจอกระตุก (แม้ยังไม่มีผล benchmark จริงบนมือถือ)
- **จุดคอขวดจริงบนมือถือคือ RAM ตอน `decodeAudioData`**: `ListenView.tsx:150-157` เรียก `ctx.decodeAudioData(ab)` ถอดรหัสทั้งเพลงเป็น `Float32Array` สเตอริโอเต็มความยาวแล้ว `.slice()` ซ้ำอีกรอบก่อนโอนเข้า Worker ถ้าคุณอัปโหลด MP3 ความยาว 5–10 นาที (48 kHz stereo) จะกิน RAM ชั่วคราวราว 250–450 MB ซึ่งบน iOS Safari ที่มีเพดานหน่วยความจำต่ำอาจทำให้แท็บรีโหลดหรือเด้งหลุดได้

### 9.3 แนวทางที่เบาที่สุดที่แนะนำ (ต่อยอดจากโค้ดเดิม ไม่ต้องลงไลบรารีเพิ่ม)

1. **วาดกราฟ Energy ทันทีจากข้อมูลเดิม**: นำ `refAnalysis.energyMap` ที่มีอยู่แล้วมาวาด `<svg><polyline>` + ขอบเขต `refAnalysis.sections` แบบเดียวกับกราฟใน `ArrangeView` (เพิ่มโค้ด ~20 บรรทัด, 0 KB dependency, ไม่เพิ่มภาระ CPU)
2. **ลด Peak RAM บนมือถือตอน Decode**: ลบการ `.slice()` ซ้ำซ้อนใน `ListenView.tsx:153-154` และ `runLocalReferenceAnalyzer:132-133` แล้ว transfer `ArrayBuffer` ตรงเข้า Worker หรือ downsample เป็น mono 16–22 kHz ทันทีสำหรับเพลงที่ยาวเกิน 3 นาที (ลด RAM ได้ 4–6 เท่า)
3. **เพิ่มแกะแพทเทิร์นจังหวะเบื้องต้นด้วย 3-Band Onset Folding**: ต่อยอดจากลูป FFT 512 ใน `estimateBpmAndSwing` (`reference-analyzer.ts:158-177`) โดยแยกสะสม Spectral Flux เป็น 3 ย่านความถี่ไปพร้อมกันในรอบเดียว:
   - **Low (40–150 Hz)** ≈ แนวโน้ม Kick
   - **Mid (180–2500 Hz)** ≈ แนวโน้ม Snare / Clap
   - **High (5000–12000 Hz)** ≈ แนวโน้ม Hi-Hat / Shaker
   จากนั้นพับ (fold) ค่า flux ทั้ง 3 ย่านลงกริด 16 สเต็ปตาม `bpm` ที่หาได้ หาเฟสเริ่มต้นที่ย่าน Low แรงสุดเป็นจังหวะ 1 แล้ว threshold ออกมาเป็นแพทเทิร์น 16 สเต็ปคร่าว ๆ วิธีนี้ไม่ต้องเพิ่มไลบรารีหรือโมเดล ML เลย ใช้โค้ดเพิ่มราว 80–120 บรรทัด และใช้เวลาเพิ่มบนมือถือแค่หลักสิบมิลลิวินาที (พอให้เห็นโครงจังหวะคร่าว ๆ เพื่อแกะต่อได้ แต่ควรติดป้าย `ค่าประมาณ` เหมือนเดิมเพราะแยกเสียงร้องหรือเบสที่ซ้อนย่านออกไม่ได้ 100%)
4. **ปรับแก้จุดที่ติดอยู่ให้สอดคล้องกัน**: แปลง `swingPercent` จาก Analyzer (และปุ่ม `Swing`) เป็นสเกล MPC `50–75%` ให้ตรงกับ schema และเพิ่มโปรไฟล์ `Dorian` ใน `estimateTuningAndKey` หากต้องการตรวจจับสเกล Dorian ด้วย

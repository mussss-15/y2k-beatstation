# Reference Notes: T01 Siam Velvet (64-Bar Short Arrangement Option)

> **หมายเหตุ:** ข้อมูลนี้เป็นค่าประมาณจาก AI ใช้เป็นแนวทางเท่านั้น คอร์ดและกลองยึด `docs/SPEC.md` §9.5 ทำนองต้องแต่งใหม่ ห้ามลอกเพลงต้นฉบับ และต้องผ่าน `ARR-03` กับ `ARR-04` (สลับแบบ transition, ครึ่งหลังห้ามซ้ำครึ่งแรก, Final Hook ต้องมีเลเยอร์เพิ่มอย่างน้อย 3 องค์ประกอบ)

## โครงสั้น 64 ห้อง (คู่กับโครงมาตรฐาน 88 ห้อง)
- **คีย์ / ความเร็ว:** D minor, 100 BPM (Detune 0c, Swing 55% ตาม §9.5)
- **ลำดับท่อน (รวม 64 ห้อง):**
  1. **Intro (8 ห้อง)**
     - ห้อง 1–4: muted nylon pluck arp + airy flute + pad
     - ห้อง 5–8: กลองกับเบสเข้า
  2. **Verse 1 (8 ห้อง)**
     - pad/EP, chord stab, กลอง, เบส
     - ตัด arp และ flute ออกเพื่อเว้น vocal pocket ให้เสียงร้อง (`MEL-03`)
  3. **Pre-Chorus 1 (8 ห้อง)**
     - flute กลับมา ยังไม่มี arp
  4. **Hook 1 (8 ห้อง)**
     - ครบทุกเลเยอร์
  5. **Verse 2 (8 ห้อง)**
     - พัฒนาจาก Verse 1 ห้ามซ้ำเป๊ะ (`ARR-04`), ยังคง vocal pocket
  6. **Pre-Chorus 2 (8 ห้อง)**
     - พัฒนาจาก Pre 1 ห้ามซ้ำเป๊ะ (`ARR-04`)
  7. **Hook 2 (8 ห้อง)**
     - พัฒนาจาก Hook 1 ห้ามซ้ำเป๊ะ (`ARR-04`)
  8. **Final Hook (8 ห้อง)**
     - เพิ่มอย่างน้อย 3 องค์ประกอบจาก Hook 1 (`ARR-01`) และจบแบบ **hard cut**

## คาแร็กเตอร์เสียง
- **Kick:** กลมแน่น
- **Snare + Clap:** จังหวะ 2 และ 4
- **Shaker / Rim:** เบาๆ แพนซ้ายขวา
- **Bass:** sine/triangle กลมๆ ล็อกตาม kick (`BAS-01`)
- **Pluck:** muted nylon pluck (`NeptunesPluckClavEngine` / Nylon Mute)
- **Flute Lead:** airy flute มีลม + glide เล็กน้อย + reverb

## Transitions (`ARR-03`)
- Stutter 2 จังหวะท้ายท่อน
- Low tom / kick 4 ครั้งก่อนเข้า Pre
- สลับแบบ transition หลายรูปแบบ ไม่ซ้ำแบบเดิมเกิน 2 ครั้งทั้งเพลง

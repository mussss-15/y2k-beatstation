# รายการสัญญาอนุญาตไลบรารีและฟอนต์ (`SEC-02`)

โปรเจกต์ `y2k-beatstation` เผยแพร่ภายใต้สัญญาอนุญาต **MIT** และใช้เฉพาะไลบรารีกับฟอนต์แบบ permissive ที่ไม่มีข้อผูกมัด copyleft (ไม่มี GPL / AGPL / LGPL ปนในบันเดิลโปรดักชัน)

## 1. Runtime Dependencies (ติดไปในแอปที่ผู้ใช้เปิด)

| แพ็กเกจ | เวอร์ชันช่วง | สัญญาอนุญาต | หน้าที่ |
|---|---|---|---|
| `react` | `^19.1.0` | MIT | ไลบรารีเรนเดอร์ UI |
| `react-dom` | `^19.1.0` | MIT | ตัวเชื่อม React กับ DOM |
| `zod` | `^3.24.2` | MIT | ตรวจสคีมาไฟล์โปรเจกต์ `ProjectV1` (`SEC-01`) |
| `@fontsource/anuphan` | `^6.0.0` | SIL OFL-1.1 | ฟอนต์พาดหัวภาษาไทย (self-hosted subset) |
| `@fontsource/ibm-plex-sans-thai` | `^6.0.0` | SIL OFL-1.1 | ฟอนต์เนื้อหาภาษาไทย (self-hosted subset) |
| `@fontsource/ibm-plex-mono` | `^6.0.0` | SIL OFL-1.1 | ฟอนต์ตัวเลขและค่ามิเตอร์แบบ tabular (self-hosted) |

## 2. Rust DSP Core (`crates/dsp-core`)

- `crates/dsp-core/Cargo.toml` มี **`[dependencies]` ว่างเปล่า (0 external crates)** — โค้ดซินธ์ มิกเซอร์ มาสเตอร์บัส และฟิลเตอร์ทั้งหมดเขียนเองใน `crates/dsp-core` ภายใต้สัญญาอนุญาต MIT

## 3. Dev & QA Dependencies (ใช้เฉพาะตอนพัฒนาและทดสอบ ไม่รวมในบันเดิลโปรดักชัน)

| แพ็กเกจ | สัญญาอนุญาต | หน้าที่ |
|---|---|---|
| `typescript` | Apache-2.0 | ตรวจชนิดข้อมูล strict mode |
| `vite`, `@vitejs/plugin-react` | MIT | บิลด์และพรีวิวเว็บแอป |
| `vitest`, `jsdom` | MIT | รันยูนิตเทสต์และ DSP gate |
| `@playwright/test` | Apache-2.0 | ทดสอบ E2E 5 โปรไฟล์ |
| `@axe-core/playwright` | MPL-2.0 | ตรวจ WCAG Accessibility ในขั้นตอนทดสอบเท่านั้น |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `globals` | MIT / ISC | ตรวจมาตรฐานโค้ด |
| `prettier` | MIT | จัดรูปแบบโค้ด |
| `size-limit`, `@size-limit/file` | MIT | ตรวจงบขนาดบันเดิล (`PERF-05`) |
| `tsx` | MIT | รันสคริปต์ QA และ benchmark ภาษา TypeScript |

## 4. ความปลอดภัยของไฟล์นำเข้าและซอร์สเสียง (`SEC-01`, `SEC-02`)
- ไม่มีเสียงหรือแซมเปิลที่มีลิขสิทธิ์จากภายนอกฝังอยู่ในรีโป เสียงทุกชิ้นเกิดจากการสังเคราะห์ใน `crates/dsp-core` หรือจากไฟล์ที่ผู้ใช้เลือกนำเข้าในเครื่องเอง
- นโยบายความปลอดภัยของแอปกำหนด CSP (`default-src 'self'`, ไม่อนุญาต `eval` หรือโหลดทรัพยากรจากภายนอก) และจำกัดขนาด/จำนวนรายการไฟล์นำเข้า JSON/ZIP พร้อมกัน path traversal ใน `apps/web/src/state/project-store.ts`

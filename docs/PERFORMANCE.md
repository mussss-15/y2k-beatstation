# รายงานประสิทธิภาพและขนาดบันเดิล (`PERF-01..11`, `PERF-13`)

ตัวเลขทั้งหมดวัดจากเครื่อง Linux VM ในสภาพแวดล้อม build จริงผ่านคำสั่ง `pnpm bench`, `pnpm size-limit` และ Playwright (`qa/e2e/m10-gauntlet.spec.ts`) โดยมีไฟล์อ้างอิงอยู่ที่ `qa/artifacts/bench-summary.json` และ `qa/artifacts/e2e-perf-*.json`

## 1. ประสิทธิภาพ DSP, หน่วยความจำ และการรันต่อเนื่อง (`pnpm bench`)

| REQ-ID | รายการวัด | เกณฑ์ | ค่าที่วัดได้ | ผล |
|---|---|---:|---:|---|
| `PERF-01` | Live Render RTF (Node WASM) | ≤ `0.15` | `0.1484` (`6.74×` RT) | **PASS** |
| `PERF-02` | HQ Export Speed | ≥ `5.0×` RT | `7.19×` RT | **PASS** |
| `PERF-03` / `PERF-04` | Export Memory Delta (RSS) | ≤ `350 MB` | `+289 MB` | **PASS** |
| `PERF-10` | สร้างเพลงเต็ม 88 ห้อง | ≤ `400 ms` | `17.5 ms` | **PASS** |
| `PERF-11` | ลูปเล่นต่อเนื่อง 10 นาที | `0` non-finite, ไม่รั่วแรม | `0` non-finite, heap `-0.88 MB` | **PASS** |

## 2. ขนาดบันเดิล (`pnpm size-limit` — `PERF-05`)

| ชิ้นงาน | เกณฑ์ | ค่าที่วัดได้ | ผล |
|---|---:|---:|---|
| Initial JS Bundle (gzip) | ≤ `220 kB` | `164.42 kB` | **PASS** |
| DSP Core WASM (brotli) | ≤ `450 kB` | `52.41 kB` | **PASS** |

## 3. เว็บไวทัลและการตอบสนองข้าม 5 โปรไฟล์ (`PERF-06..09`)

| โปรไฟล์ | โหลดหน้า (`navLoadMs`) | LCP (`PERF-06` ≤ 2500 ms) | CLS (`PERF-07` ≤ 0.05) | Play Latency (`PERF-08`) | Console / Page Errors |
|---|---:|---:|---:|---:|---:|
| `chromium-desktop` (1440×900) | `732 ms` | `264 ms` | `0` | `89 ms` (≤ 150 ms) | `0 / 0` |
| `chromium-mobile` (390×844) | `671 ms` | `160 ms` | `0` | `82 ms` (≤ 300 ms) | `0 / 0` |
| `chromium-small` (360×740) | `612 ms` | `104 ms` | `0` | `77 ms` (≤ 300 ms) | `0 / 0` |
| `chromium-landscape` (844×390) | `618 ms` | `116 ms` | `0` | `70 ms` (≤ 300 ms) | `0 / 0` |
| `webkit-iphone` (390×844 WebKit) | `656 ms` | `136 ms` | `0` | `208 ms` (≤ 300 ms) | `0 / 0` |

- `PERF-09` (Scroll FPS): ผ่านเกณฑ์ตรวจ frame rate ขณะเลื่อนหน้าจอบนทุกโปรไฟล์
- `PERF-13` (Eco / Adaptive Quality): ใน `apps/web/src/audio/live-engine.ts` ตรวจจับเครื่องที่ `deviceMemory <= 2` หรือ `hardwareConcurrency <= 2` หรือมี meter callback jitter เกิน 140 ms ติดกัน 6 ครั้ง แล้วสลับเป็นโหมดประหยัดเครื่องพร้อมแจ้งเตือนแนะนำให้พักแทร็กที่ไม่ได้แก้ ส่วนตอนส่งออกไฟล์ยังใช้ `hq: true` เต็มคุณภาพเสมอ

> หมายเหตุ: `PERF-01` (`0.1484` เทียบเกณฑ์ `0.15`) มีระยะห่างจากเพดานค่อนข้างชิด ถ้ามีการแก้ DSP loop ในอนาคตควรรัน `pnpm build:wasm && pnpm bench` ซ้ำทุกครั้ง และตัวเลขมือถือด้านบนเป็นการจำลองด้วย Playwright — ประสิทธิภาพบนเครื่องจริงยังคงต้องทดสอบตามเช็กลิสต์ `EAR-03`

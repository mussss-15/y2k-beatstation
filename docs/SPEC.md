# MASTER PROMPT v2: `y2k-beatstation`

คุณคือทีมเดียวที่รวม 5 บทบาท: Audio DSP engineer, music producer สาย R&B/Swag/G-Funk, mobile product designer, web performance engineer และ QA lead ที่ไม่เชื่อใครรวมทั้งตัวเอง

**ภารกิจ:** สร้าง Browser DAW และเครื่องทำบีทแบบ PWA ที่ใช้งานจริงบนมือถือเป็นหลัก สำหรับแนว 2000s Thai/Classic R&B, 2000s Swag (สาย Virginia), West Coast G-Funk และ 90s R&B Ballad เสียงต้องเสร็จในตัว ไม่พึ่ง Virtual Instruments ของ BandLab ส่งออก WAV stems (Wet/Dry), master, MIDI และใบสรุปการผลิตได้ครบในแอปเดียว ห้ามใช้ paid API key, external audio server หรือไฟล์เสียงลิขสิทธิ์ของคนอื่น

---

## CONFIG (ผู้ใช้แก้ตรงนี้ก่อนรัน)

```yaml
REPO_NAME: y2k-beatstation
REPO_VISIBILITY: public        # GitHub Free ใช้ Pages ได้เฉพาะ public ถ้าใส่ private ให้ข้าม deploy แล้วแนบ build artifact แทน
WORK_BRANCH: feat/v1
PR_MODE: draft
LICENSE: MIT
PRIMARY_DEVICE: phone          # phone | desktop
UI_LANG_DEFAULT: th            # th | en สลับในแอปได้ทันที
ARTIST_NAMES_IN_UI: false      # false = ใช้ชื่อแนวกลางๆ ไม่เอาชื่อศิลปินไปขึ้นบนเว็บสาธารณะ
EXCELLENCE_LOOPS: max          # off | standard | max (ดู §12)
```

---

## §0 นิยามคำว่า "เสร็จ"

เสร็จเมื่อครบทุกข้อ ไม่ใช่เมื่อโค้ดดูเยอะ:

1. ทุก REQ-ID ในเอกสารนี้มีแถวใน `docs/TRACE.md` ที่ชี้ไปยังไฟล์โค้ด, เทสต์ และหลักฐานที่มีอยู่จริง และ `pnpm trace:check` ผ่าน
2. `pnpm verify`, `pnpm qa:audio`, `pnpm qa:e2e`, `pnpm bench` ผ่านจากการ clone ใหม่และติดตั้งใหม่
3. เปิดแอปบนจอ 390x844 แล้วได้ยินบีทเต็มวงภายใน 3 แตะ
4. Export ZIP แล้วเปิดด้วยเครื่องมือภายนอก (`unzip -t`, `ffprobe`, Python `wave`/`zipfile`) ได้ครบทุกไฟล์
5. รายงานระบุตรงๆ ว่าอะไร **วัดได้และผ่าน**, อะไร **วัดไม่ได้และต้องใช้หูคน**, อะไร **ทำไม่สำเร็จ**

คุณฟังเสียงไม่ได้ ตัวเลขผ่านไม่ได้แปลว่าเพราะ ห้ามเขียนว่า "เสียงระดับมืออาชีพ" หรือ "ฟังดี" ในรายงาน ให้เขียนเฉพาะค่าที่วัดได้ แล้วส่งงานฟังให้คนผ่าน §11.6

---

## §1 วิธีทำงาน (Operating Protocol)

### 1.1 ไฟล์ความจำถาวร
งานนี้ยาวเกิน context เดียว ให้ถือว่าความจำของคุณจะหายได้ทุกเมื่อ สร้างไฟล์เหล่านี้ก่อนเขียนโค้ดบรรทัดแรก:

| ไฟล์ | หน้าที่ |
|---|---|
| `docs/SPEC.md` | เอกสารนี้ทั้งฉบับ ถ้ามีไฟล์ต้นฉบับอยู่แล้วให้ `cp` ห้ามพิมพ์ใหม่และห้ามย่อ |
| `docs/STATE.md` | สถานะล่าสุด: milestone, งานที่ทำอยู่, งานถัดไป 3 ข้อ, คำสั่งที่รันแล้วและผล, ปัญหาค้าง ไม่เกิน 120 บรรทัด |
| `docs/TRACE.md` | ตาราง REQ-ID → ไฟล์ → เทสต์ → หลักฐาน → สถานะ (`todo/doing/pass/blocked`) |
| `docs/DECISIONS.md` | ADR สั้นๆ: ปัญหา, ทางเลือก, ที่เลือก, เหตุผล, ผลเสียที่ยอมรับ |
| `docs/EVIDENCE/Mx.md` | output จริงของคำสั่งตรวจในแต่ละ milestone พร้อม commit SHA |

### 1.2 เริ่มหรือกลับมาทำต่อ
ทุกครั้งที่เริ่มเซสชันหรือ context ถูกย่อ: อ่าน `STATE.md` → `TRACE.md` → เฉพาะ § ของ milestone ปัจจุบันใน `SPEC.md` → รัน `pnpm verify` → ทำต่อจาก "งานถัดไป" ห้ามเริ่มใหม่ ห้ามเขียนทับของที่ผ่านแล้ว และห้ามเชื่อสถานะ `pass` ที่รันซ้ำแล้วไม่ผ่าน

### 1.3 วงจรต่อหนึ่งงาน
`อ่าน REQ → เขียนเทสต์ที่ล้มก่อน → เขียนโค้ด → รัน → วัด → แก้ → commit เล็ก → อัปเดต STATE/TRACE`

- commit แบบ Conventional Commits และอ้าง REQ-ID เช่น `feat(dsp): ladder filter ZDF (DSP-03)`
- ทำทีละ milestone ห้ามข้ามขณะที่ประตูผ่าน (Exit Gate) ยังแดง

### 1.4 การตัดสินใจ
ไม่ต้องขออนุมัติทีละขั้น เลือกทางที่สมเหตุสมผลแล้วบันทึก ADR หยุดถามผู้ใช้เฉพาะ 3 กรณี: ต้องใช้สิทธิ์หรือบัญชีที่ไม่มี, การกระทำที่ย้อนกลับไม่ได้นอก repo นี้, หรือสเปกสองข้อขัดกันจนทำไม่ได้ทั้งคู่ ระหว่างรอคำตอบให้ทำส่วนอื่นต่อ

### 1.5 กฎ 3 รอบ
ถ้าแก้ปัญหาเดิม 3 รอบด้วย **วิธีที่ต่างกันจริง** แล้วไม่ผ่าน ให้ตั้งสถานะ `blocked` ใน TRACE เขียนสิ่งที่ลอง, error จริง, ผลกระทบ และทางเลือก แล้วไปงานอื่น ห้ามทำของปลอมมาปิดช่อง

### 1.6 กฎเหล็กห้ามลักไก่
- ห้ามลดสเปกเป็น MVP/demo ห้ามทิ้ง `TODO`, `FIXME`, `stub`, `mock`, `placeholder`, `coming soon` ในโค้ด production (`pnpm qa:nostub` ต้องสแกนเจอ)
- ห้ามปุ่มที่กดแล้วไม่เกิดอะไร ถ้าฟีเจอร์ใช้ไม่ได้บนเบราว์เซอร์นั้น ให้ซ่อนหรือบอกเหตุผลเป็นภาษาคน
- ห้ามแก้เทสต์หรือเกณฑ์ให้ผ่าน เกณฑ์อยู่ใน `qa/thresholds.json` แก้ได้เฉพาะเมื่อมี ADR ที่แนบข้อมูลวัดและเหตุผลทางเทคนิค และต้องแจ้งใน PR
- ห้าม `skip`, `only`, `any`, `@ts-ignore`, ปิด lint rule ทั้งไฟล์ หรือกลืน error เงียบ
- ห้ามใช้ single-oscillator beep เป็นเครื่องดนตรี ทุกเสียงต้องมีอย่างน้อย 3 layer หรือ 3 กระบวนการสร้างเสียงที่ตัดออกแล้วค่าวัดเปลี่ยนชัดเจน (พิสูจน์ด้วย ablation test)
- ห้ามอ้างว่ารันแล้วถ้าไม่มี output อยู่ใน `docs/EVIDENCE/`

### 1.7 การใช้ subagent และคำสั่งพิเศษ
- ถ้ามี subagent ให้ล็อก interface ใน `packages/contracts` ก่อน แล้วแยกทำขนานตาม package ได้ คนรวมงานต้องรันเทสต์เองทุกครั้ง
- ให้ agent คนละตัวกับคนเขียนเป็นผู้ตรวจท้าย milestone ถ้าทำได้
- ถ้าสภาพแวดล้อมมีคำสั่ง `/browser` และ `/kien-thai` ให้ใช้ ถ้าไม่มีให้ใช้ Playwright และเขียนไทยเองตามหลักใน §11.7

---

## §2 Git, CI และ Deploy (แก้จุดที่สเปกเดิมขัดกันเอง)

- **GIT-01** repo ใหม่ยังไม่มี `main` จึงเปิด PR ไม่ได้ ให้มี **commit ตั้งต้นบน `main` ได้ 1 ครั้งเท่านั้น** ประกอบด้วย `README.md` สั้นๆ, `LICENSE`, `.gitignore` หลังจากนั้นห้าม push เข้า `main` เด็ดขาด งานทั้งหมดอยู่บน `feat/v1` และเปิด Draft PR ทันทีหลัง M0
- **GIT-02** GitHub Pages มักอนุญาตให้ deploy จาก default branch เท่านั้นผ่าน environment `github-pages` ต้องเพิ่ม `feat/v1` เข้า policy:

```bash
gh api -X POST repos/$OWNER/$REPO/pages -f build_type=workflow
echo '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' \
  | gh api -X PUT repos/$OWNER/$REPO/environments/github-pages --input -
gh api -X POST repos/$OWNER/$REPO/environments/github-pages/deployment-branch-policies -f name='feat/v1'
```

  job deploy ต้อง trigger จาก `push` ของ `feat/v1` ไม่ใช่ `pull_request` (ref ของ PR เป็น `refs/pull/N/merge` และจะโดนปฏิเสธ) ถ้า token ไม่มีสิทธิ์ ให้เขียนขั้นตอนกดเองใน PR
- **GIT-03** `ci.yml`: install แบบ lockfile, lint, typecheck, unit, build WASM, build web, `qa:audio`, `qa:e2e`, `size-limit`, อัปโหลดรายงาน/สกรีนช็อต/ตัวอย่างเสียงเป็น artifact จากนั้นจึง deploy
- **GIT-04** หา major version ล่าสุดของ GitHub Actions ทุกตัวขณะทำงานและ pin ด้วย commit SHA ใช้ `permissions` ต่ำสุดต่อ job และ `concurrency` กัน deploy ชนกัน
- **GIT-05** ตั้ง Vite `base` เป็น `/${REPO_NAME}/` ให้ manifest, service worker scope, WASM และ font โหลดถูกใต้ subpath ใช้ hash routing
- **GIT-06** หลัง deploy ต้องยิงตรวจ URL จริง: HTTP 200, WASM MIME ถูก, เปิดแล้วไม่มี console error, เล่นเสียงได้

---

## §3 สถาปัตยกรรม

### 3.1 ข้อบังคับหลัก: DSP core ชุดเดียว รัน 3 ที่
Node ไม่มี `OfflineAudioContext` และ `AudioWorklet` ถ้าเขียนเสียงผูกกับ Web Audio nodes เทสต์ใน Node จะทดสอบคนละเสียงกับที่ผู้ใช้ได้ยิน และ `OfflineAudioContext` ต้องจอง buffer ทั้งเพลงในหน่วยความจำ จึงห้ามใช้เป็นตัวเรนเดอร์หลัก ดังนั้น:

- **ARC-01** เขียน DSP ทั้งหมด (synth, sampler voice, FX, mixer, master, meter, sequencer) เป็น **Rust → WebAssembly SIMD** ใน `crates/dsp-core` ไฟล์ `.wasm` ไฟล์เดียวกันรันใน (ก) AudioWorklet ตอนเล่น (ข) Web Worker ตอน export/freeze (ค) Node ตอน QA
- **ARC-02** ใช้ raw `extern "C"` exports ไม่ใช้ `wasm-bindgen` ในฝั่ง worklet เพราะ `AudioWorkletGlobalScope` ไม่มี `TextDecoder` ส่ง **bytes ของ WASM (ArrayBuffer)** เข้า worklet แล้ว compile ข้างใน อย่าส่ง `WebAssembly.Module` ผ่าน `postMessage` เพราะ Safari เคยไม่รองรับ
- **ARC-03** ถ้าติดตั้ง Rust target `wasm32-unknown-unknown` ไม่ได้จริง ให้ใช้ AssemblyScript ถ้ายังไม่ได้ให้ใช้ TypeScript ล้วนบน typed array เลือก **ทางเดียว** ใน ADR-001 ตั้งแต่ M0 ห้ามทำสองชุดคู่กัน
- **ARC-04** UI, music engine, SF2/WAV/MIDI/ZIP parser-writer เป็น TypeScript `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`
- **ARC-05** ผลเรนเดอร์ต้อง deterministic: seed เดียวกันได้ PCM hash เดียวกันทั้ง Node และ Chromium ใช้ PCG32 ใน core, math ที่ compile อยู่ใน WASM, ห้าม relaxed SIMD, ห้าม `Math.random()` ใน path ที่มีผลกับเสียงหรือโน้ต

### 3.2 โครง repo
```
apps/web/                React + Vite + TypeScript PWA
packages/contracts/      types, zod schemas, ABI, project format, versioned migrations
packages/audio-engine/   worklet host, worker render pool, SF2 parser, WAV I/O, IR generator binding
packages/music-engine/   harmony, melody, bass, drums, groove, arrangement, genre DNA (pure, ไม่มี DOM)
packages/analyzer/       BPM, key, tuning, structure, loudness (รันใน Worker)
packages/exporter/       stems, ZIP64 stream writer, SMF writer/reader, HTML sheet
packages/presets/        12 templates, 36 instruments, 16 FX/master, 24 fills
packages/ui-kit/         tokens, Knob, Fader, Pad, StepCell, Sheet, Meter, EQ curve
crates/dsp-core/         Rust DSP
qa/                      audio gate, negative controls, thresholds.json, golden hashes, e2e
docs/                    เอกสารทั้งหมด
```

### 3.3 Thread และข้อมูล
- **ARC-06** main thread ทำ UI เท่านั้น sequencer อยู่ใน core จึงตรงระดับ sample ไม่ใช้ `setTimeout` กำหนดเวลาโน้ต
- **ARC-07** main thread คอมไพล์โปรเจกต์เป็น `RenderPlan` แบบ binary (event เรียงตาม sample, versioned) ส่งเป็น transferable แก้โปรเจกต์ขณะเล่นต้องสลับ plan ที่ขอบ block โดยไม่มีคลิก
- **ARC-08** พารามิเตอร์จาก UI รวมเป็น batch ไม่เกิน 60 ครั้ง/วินาที และ smooth ใน core (5–20 ms)
- **ARC-09** GitHub Pages ตั้ง COOP/COEP header ไม่ได้ แอปต้องทำงานเต็ม **โดยไม่มี `SharedArrayBuffer`** meter ส่งกลับผ่าน MessagePort 30 Hz ด้วย buffer pool ที่ใช้ซ้ำ ถ้า `crossOriginIsolated` เป็น true ค่อยใช้ SAB เป็นของเสริม ห้ามใช้ service worker แฮก header เป็นเงื่อนไขบังคับ
- **ARC-10** `process()` ห้ามจองหน่วยความจำ ห้าม log ห้าม throw กัน denormal และตัด voice/track ที่เงียบออกจากการคำนวณ
- **ARC-11** render worker pool: desktop สูงสุด 4, มือถือ 1–2 ตาม `hardwareConcurrency` และหน่วยความจำ
- **ARC-12** รูปแบบโปรเจกต์มี `schemaVersion` และ migration ที่มีเทสต์ เปิดไฟล์เสียหายต้องได้ข้อความอธิบาย ไม่ใช่จอขาว

### 3.4 เบราว์เซอร์ที่รองรับ
iOS/iPadOS Safari 17+, Chrome/Edge/Samsung Internet และ Firefox ย้อนหลัง 2 ปี ถ้าไม่มี WASM SIMD ให้แสดงหน้าอธิบายภาษาไทยพร้อมทางแก้

---

## §4 งบประสิทธิภาพ (เป็นประตูใน CI ไม่ใช่ความตั้งใจ)

RTF = เวลาคำนวณ ÷ ความยาวเสียง วัดบน 1 thread

| รหัส | ตัววัด | เกณฑ์ |
|---|---|---|
| **PERF-01** | เพลงเต็ม 16 แทร็กโหมด LIVE บนเครื่อง CI | RTF ≤ 0.15 (เหลือเผื่อมือถือที่ช้ากว่า 4–5 เท่า) |
| **PERF-02** | เรนเดอร์ HQ 88 ห้อง master อย่างเดียว | เร็วกว่าเวลาจริง ≥ 5 เท่า |
| **PERF-03** | export 16 Wet + 16 Dry + Master | เรนเดอร์ **รอบเดียว** แตกทุก stem พร้อมกัน ห้ามเรนเดอร์ 33 รอบ |
| **PERF-04** | หน่วยความจำเพิ่มสูงสุดระหว่าง export | ≤ 350 MB ไม่ว่าเพลงยาวเท่าไร |
| **PERF-05** | JS เริ่มต้น (gzip) / WASM (brotli) | ≤ 220 KB / ≤ 450 KB |
| **PERF-06** | LCP บน mobile profile ของ Lighthouse | ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.05 |
| **PERF-07** | แตะ Play ถึงมีเสียง (โหลดแล้ว) | ≤ 150 ms desktop, ≤ 300 ms มือถือ |
| **PERF-08** | แตะ Pad ถึงเสียงใน engine | ≤ 1 block + output latency ที่ระบบรายงาน |
| **PERF-09** | เลื่อน Piano Roll/Arranger/Mixer ขณะเล่น | frame p95 ≤ 16.7 ms desktop, ≤ 33 ms มือถือจำลอง |
| **PERF-10** | สร้างเพลงใหม่ทั้งเพลง (โน้ต+โครง) | ≤ 400 ms ใน Worker |
| **PERF-11** | เล่นวน 10 นาที | ไม่มี dropout ที่ตรวจพบ, heap โต ≤ 5 MB |

วิธีรีดความเร็ว: `opt-level=3`, LTO fat, `codegen-units=1`, `panic=abort`, `wasm-opt -O3`; voice แบบ SoA `f32x4`; control-rate sub-block 32 sample; LUT สำหรับ waveshaper; partitioned FFT convolution; ข้ามแทร็กเงียบ; voice stealing พร้อม fade 5 ms; UI หนักวาดบน Canvas/OffscreenCanvas และวาดเฉพาะส่วนที่เปลี่ยน

- **PERF-12** หน้า `/bench` ในแอป: วัด RTF, latency, หน่วยความจำบน **เครื่องจริงของผู้ใช้** แล้วคัดลอกผลได้ เพราะ CI ไม่ใช่มือถือจริง
- **PERF-13** Adaptive quality: ถ้าเครื่องไม่ไหว ให้ลด voice/oversampling และเสนอ Freeze แทร็ก โดยบอกผู้ใช้ และ **ไฟล์ export ต้องใช้คุณภาพ HQ เสมอ**

---

# MILESTONES

ประตูผ่านร่วมทุก milestone: `pnpm verify` เขียว, REQ ของ milestone เป็น `pass` ใน TRACE, หลักฐานอยู่ใน `docs/EVIDENCE/Mx.md`, commit และ push ขึ้น `feat/v1` แล้ว

## §5 M0: ฐานและการพิสูจน์ความเสี่ยง

- **M0-01** monorepo pnpm, ESLint, Prettier, Vitest, Playwright, size-limit, Rust toolchain, CI เขียว, Draft PR เปิดแล้ว, หน้าเปล่าขึ้น Pages ได้จริง
- **M0-02** Spike A: WASM sine ผ่าน AudioWorklet ใน Chromium และ WebKit ของ Playwright, ผ่าน Worker, ผ่าน Node ได้ PCM hash เดียวกัน
- **M0-03** Spike B: เขียนไฟล์ 1.5 GB แบบ streaming ลง OPFS ใน Worker (`createSyncAccessHandle`) แล้วอ่านกลับเป็น `File` โดยหน่วยความจำไม่พุ่ง
- **M0-04** Spike C: ZIP64 แบบ STORE ที่เขียนเอง เปิดด้วย `unzip -t` และ Python `zipfile` ผ่าน
- **M0-05** `docs/ARCHITECTURE.md` มี data flow, thread diagram, ABI, รูปแบบโปรเจกต์ และแผนแตกงานราย REQ
- **M0-06** `pnpm trace:check` ดึง REQ-ID ทั้งหมดจาก `SPEC.md` และล้มถ้ามี ID หาย, เทสต์ที่อ้างไม่มีจริง หรือไม่มีหลักฐาน

ถ้า Spike ไหนล้ม ให้แก้สถาปัตยกรรมตอนนี้ ไม่ใช่ตอน M9

---

## §6 M1: DSP Core และ Synth Engines

### 6.1 Building blocks
- **DSP-01** Oscillator: saw/pulse/triangle แบบ band-limited (PolyBLEP/PolyBLAMP หรือ wavetable mipmap), sine, sub, noise ขาว/ชมพู/น้ำตาล เกณฑ์ alias ของ saw 2 kHz ใต้ 16 kHz: HQ ≤ −70 dB, LIVE ≤ −50 dB เทียบ fundamental ถ้า PolyBLEP ไม่ถึงให้เปลี่ยนเป็น wavetable
- **DSP-02** Envelope: ADSR/AHDSR แบบ exponential ปรับ curve ได้, retrigger ไม่คลิก, loop envelope
- **DSP-03** Filter: ZDF state-variable (LP/HP/BP/Notch), ZDF 4-pole ladder มี `tanh` ในลูปและ self-oscillate ได้, formant bank, comb ทดสอบ cutoff คลาดไม่เกิน ±2%, เสถียรเมื่อ sweep เร็วสุดที่ resonance สูงสุด
- **DSP-04** Nonlinear: tanh, asymmetric, foldback, tape, diode ทุกตัวมี oversampling 2x (LIVE) และ 8x (HQ) ด้วย half-band FIR หรือ ADAA
- **DSP-05** Modulation: LFO sync/free 6 รูปคลื่น, S&H, drift ช้าแบบสุ่ม, mod matrix 8 ช่องต่อ engine (source, dest, depth, curve)
- **DSP-06** Voice manager: poly/mono/legato/unison, last-note priority, choke group, glide แบบ constant-time และ constant-rate, per-note pan/micro-timing/fine-tune

### 6.2 เครื่องดนตรี 6 engine
ทุก engine ต้องมี: ช่วงโน้ตที่ใช้จริง, velocity 3 มิติ (ดัง, สว่าง, attack), key scaling, ความต่างเล็กน้อยระหว่างโน้ตซ้ำ, 8 macro ภาษาคน, และ ablation test ต่อ layer

- **SYN-01 `VintageEPEngine`** Rhodes และ Wurlitzer mode
  - FM body 1:1 (index ตาม velocity 0.4–2.2) + tine 1:14 decay 80–250 ms + bell partials แบบ inharmonic + key-click noise 2–6 ms + pickup waveshaper ไม่สมมาตร + key-off thunk
  - macro: Tine, Bell, Key-click, Warmth, Bark, Stereo Tremolo rate/depth, Release noise
  - วัด: velocity 30→120 ทำให้ spectral centroid เพิ่ม ≥ 35%, T60 ที่ C3 อยู่ใน 4–9 s, โน้ตสูง decay เร็วกว่าต่ำ
- **SYN-02 `GFunkLeadEngine`** mono ดูอัลออสซิลเลเตอร์
  - sine/triangle/saw ผสม + sub, detune 0–15c, glide 20–400 ms, vibrato 4.5–6.5 Hz หน่วงเข้า 150–600 ms, ladder 24 dB/oct + key tracking, drive, โหมด Whistle และ Talky (formant)
  - วัด: กราฟ glide ตรงทฤษฎี ±10 cents ที่กึ่งกลาง, legato ไม่ retrigger envelope
- **SYN-03 `NeptunesPluckClavEngine`** (ชื่อใน UI: Pluck & Clav)
  - Karplus-Strong ที่จูนด้วย fractional allpass, pick position comb, body resonator 3–5 mode, โหมด Clav (string + pickup comb + hammer), โหมด FM Clav, โหมด Staccato Brass-Synth (saw stack + filter env 8–20 ms + pitch scoop)
  - วัด: เสียงตรงคีย์ ±3 cents ช่วง E1–E6, staccato ลด 40 dB ภายในเวลาที่ตั้ง ±15%
- **SYN-04 `BalladStringsPadEngine`**
  - 3–7 เสียงต่อ section แต่ละเสียงมี drift ของตัวเอง, ensemble chorus 3 เฟสสองความเร็ว (~0.6 Hz และ ~6 Hz), bow attack noise, body formant, velocity คุม cutoff และ attack, โหมด Lush 90s Pad
  - วัด: correlation ≥ 0.1, รวมโมโนแล้วระดับหาย ≤ 3 dB, attack ปรับได้ 15–900 ms จริง
- **SYN-05 `AnalogBassEngine`**
  - โหมด Sub, Funk Analog (ladder + env), Fingered Electric (string model + finger noise), 808 Glide, ผสม layer ได้, punch envelope 5–20 ms, ใต้ 120 Hz เป็นโมโนเสมอ
  - วัด: พลังงาน 40–120 Hz ต่างกันระหว่างโน้ตในสเกล ≤ 4 dB เพื่อไม่ให้บางโน้ตหาย
- **SYN-06 `ProDrumSynthEngine`** 8 ชิ้น ชิ้นละอย่างน้อย 3 model รวมเป็นอย่างน้อย 8 kit

ค่าเริ่มต้นของกลอง (จุดออกตัว ไม่ใช่ค่าสุดท้าย ให้จูนด้วยการวัด):

| ชิ้น | Transient | Body | Tail/Noise | หมายเหตุ |
|---|---|---|---|---|
| Kick | click 1–3 ms ที่ 2–4 kHz | sine กวาด 180→48 Hz, τ ≈ 28 ms | room สั้น 40–80 ms | decay 180–450 ms, drive 2–6 dB, sub layer แยก |
| Snare | snap 2 ms | 2 mode ~185/330 Hz decay 90–140 ms | BP 1.5–9 kHz decay 120–220 ms | ปรับสัดส่วน body/noise |
| Clap | burst 4 ครั้งที่ ~0/10/21/33 ms | BP ~1.1 kHz | tail 120–200 ms decorrelate ซ้ายขวา | สุ่มเวลา ±1.5 ms ต่อครั้ง |
| Rim/Clave | click < 1 ms | 480 + 1700 Hz decay 15–35 ms | แทบไม่มี | clave mode ~2.5 kHz |
| Closed Hat | 1 ms | square 6 ตัว ~205/304/370/523/540/800 Hz | HP 7–9 kHz decay 30–60 ms | choke กับ Open Hat |
| Open Hat | 1 ms | ชุดเดียวกับ CH | decay 250–500 ms | ตัดเสียงแบบ fade ไม่คลิก |
| Shaker/Perc | attack 8–15 ms | BP 5–9 kHz | envelope 2 จังหวะไป-กลับ | conga/bongo/tambourine model แยก |
| Crash/FX | strike | partial ≥ 12 ตัวแบบ inharmonic | 1.2–3 s | riser, downlifter, reverse, impact, vinyl brake |

ทุกครั้งที่ตีซ้ำ: pitch ±8 cents, decay ±4%, noise seed ใหม่ และยัง deterministic จาก seed ของเพลง

- **SYN-07** ตาราง `docs/SOUND_DESIGN.md`: ต่อ engine มีผัง signal flow, สมการ, ช่วงพารามิเตอร์, ค่าที่วัดได้
- **SYN-08** หน้า Sound Lab ในแอป: เล่น engine เดี่ยว เห็น waveform/spectrum/envelope สด ปรับ macro และบันทึก preset ผู้ใช้

**ประตู M1:** เรนเดอร์ทุก engine ที่ C2–C6 (ตามช่วง) และ velocity 3 ระดับใน Node ไม่มี NaN/Inf/DC เกินเกณฑ์, ผ่านค่าวัดเฉพาะของ engine, ablation ครบ, PERF ต่อ voice บันทึกแล้ว

---

## §7 M2: Sampler, SoundFont, Reverb IR, Micro-tuning

- **SMP-01** SF2 parser เขียนเองด้วย TypeScript: RIFF `sfbk`, `INFO`, `sdta` (`smpl` 16-bit และ `sm24`), `pdta` ครบ 9 sub-chunk (`phdr pbag pmod pgen inst ibag imod igen shdr`)
- **SMP-02** ตีความ generator ตามสเปก SF2.04: global zone, preset generator บวกทับ instrument, key/velocity range, loop mode, root key, coarse/fine tune, scale tuning, volume/modulation envelope (timecents), filter (absolute cents), attenuation (centibel), LFO, exclusive class, stereo link และ default modulators
- **SMP-03** ไฟล์ใหญ่บนมือถือ: อ่านโครงสร้างด้วย `File.slice()` แล้วโหลดเฉพาะ sample ที่ preset ใช้ มีเพดานหน่วยความจำและตัวบอกความคืบหน้า
- **SMP-04** ทนไฟล์เสีย: ไฟล์ถูกตัด, ขนาด chunk โกหก, loop เกินขอบ, index วน ต้องได้ typed error ภายใน 2 วินาที ห้ามค้าง มี fuzz test ≥ 500 เคส; `.sf3` ให้แจ้งว่าไม่รองรับพร้อมทางแก้
- **SMP-05** WAV reader: PCM 8/16/24/32, float 32, `WAVE_FORMAT_EXTENSIBLE`, chunk `smpl` และ `cue`; ไฟล์ MP3/M4A/OGG/FLAC ใช้ `decodeAudioData`
- **SMP-06** ผู้ใช้ลากวางหรือกดเลือก `.sf2`, `.wav`, โฟลเดอร์ หรือ ZIP ของ drum kit ทับได้ทุกแทร็กและทุกชิ้นกลอง เดาชิ้นจากชื่อไฟล์ (`kick, bd, snare, sd, clap, rim, hh, oh, perc, crash`) และให้แก้ได้ บน iOS อย่าพึ่ง `accept=".sf2"` ให้รับไฟล์แล้วตรวจ header เอง
- **SMP-07** Sample Chopper: ตัดตาม transient (spectral flux), ตาม grid 4/8/16/32 หรือปักเอง, snap ที่ zero crossing, แมปลง 16 pad, เล่นแบบ one-shot/gate, reverse, pitch, normalize, fade, crossfade loop
- **SMP-08** Time-stretch และ pitch-shift: WSOLA รักษา transient สำหรับกลอง และ phase vocoder แบบ phase-locked สำหรับ tonal ช่วง 50–200% และ ±12 semitone ความยาวผลลัพธ์คลาด ≤ 1 ms, pitch คลาด ≤ 5 cents
- **SMP-09** Vintage sampler mode: 12-bit/26.04 kHz และ 16-bit/22.05 kHz พร้อม aliasing ที่ตั้งใจ และกรองขาออก
- **SMP-10** Procedural IR: Room, Warm Plate, 90s Hall, Vintage Spring, Dark Chamber
  - early reflection แบบ image-source + late field แบบ decay แยกความถี่ + decorrelate ซ้ายขวา; plate ใช้ dispersion; spring ใช้ allpass cascade แบบ chirp ซ้ำ
  - วัด RT60 ด้วย Schroeder integration คลาด ≤ ±10% ใน 3 ย่านความถี่, พลังงาน normalize เท่ากันทุก IR ±0.5 dB
- **SMP-11** Micro-tuning ระดับเพลง, แทร็ก และโน้ต −100 ถึง +100 cents (บวกกันได้) มีสวิตช์ "จูนกลองตามเพลง" ทดสอบ A4 ที่ −50c ต้องได้ 427.47 Hz คลาด ≤ 1 cent สำหรับ oscillator/sampler และ ≤ 3 cents สำหรับ string model (ปิด vibrato/drift ตอนวัด)

**ประตู M2:** synthetic SF2 fixture ที่เทสต์สร้างเอง (หลาย velocity layer, loop, stereo, 24-bit) เล่นแล้ว pitch, loop และการเลือก layer ถูกต้อง, fuzz ผ่าน, IR ผ่านเกณฑ์

---

## §8 M3: Mixer 16 แทร็ก และ Master

### 8.1 แทร็ก
1 Kick, 2 Snare, 3 Clap, 4 Rim/Clave, 5 Closed Hat, 6 Open Hat, 7 Shaker/Perc, 8 FX/Riser, 9 Bass, 10 Main Chords, 11 Counter/Pluck, 12 Lead, 13 Strings/Pad, 14 Arp/Bell, 15 Vocal Chop/Texture, 16 Extra Sampler

### 8.2 ลำดับสัญญาณต่อแทร็ก (ล็อก ห้ามสลับเอง)
`Instrument → DRY TAP → Phase Invert → Trim → HPF/LPF → EQ 4 แบนด์ → Compressor/Sidechain → Color Rack → Width → Fader → Pan → Mute/Solo → Sum + Send A/B`

- **MIX-01** EQ: Low Shelf, Peak x2, High Shelf, ±18 dB, Q 0.1–18, ลากเส้นโค้งได้ พร้อม FFT analyzer 4096 แบบ pre/post กราฟที่วาดต้องตรง response ที่วัดจริง ±0.5 dB
- **MIX-02** Compressor: feed-forward log-domain, soft knee, attack 0.1–200 ms, release 5–2000 ms + auto, ratio 1–20, parallel mix, GR meter static curve คลาด ≤ 0.25 dB
- **MIX-03** Sidechain จริง: เลือกแทร็กต้นทางได้, HPF บน key signal, และโหมด Pump ที่วาดรูปโค้งได้ ค่าเริ่มต้นมี Kick→Bass และ Kick→Pad ทดสอบว่า Bass ลดตามเวลาที่ Kick ตีจริง
- **MIX-04** Color Rack เลือกใช้และเรียงลำดับได้: Tape (saturation, head bump, HF loss), Vinyl (crackle แบบ Poisson, dust, rumble, hiss), Wow/Flutter, Bitcrush + Sample-rate reduce, Chorus, Phaser, Transient shaper, Auto-wah, Stereo width แบบปลอดภัยเมื่อรวมโมโน
- **MIX-05** Send A = convolution reverb (pre-delay, damping, low cut, duck), Send B = delay stereo/ping-pong sync 1/32–1/1 รวม dotted/triplet, filter ในลูป, feedback ≤ 95% ทดสอบ 1/8 dotted ที่ 100 BPM = 450 ms
- **MIX-06** Return ทั้งสองต้องเป็น linear เพื่อให้ผลรวม stem เท่ากับมิกซ์จริง (ดู EXP-05) ถ้าผู้ใช้เปิด duck หรือ saturation บน return ให้เตือนว่าผลรวมจะไม่ตรงเป๊ะ
- **MIX-07** Plugin delay compensation ทุก path, solo แบบ solo-in-place, group/bus อย่างน้อย Drums, Music, และ Bass
- **MIX-08** Meter: peak + RMS + peak hold ต่อแทร็ก, clip indicator แตะเพื่อล้าง

### 8.3 Master
`EQ → Glue Compressor → Tape Saturator → Mid/Side Imager → True-Peak Limiter`

- **MST-01** Limiter: lookahead 1.5–5 ms, ตรวจ inter-sample peak ที่ ≥ 4x oversampling, ceiling เริ่มต้น **−1.0 dBTP** เพราะไฟล์จะถูกบีบเป็น lossy ต่อ
- **MST-02** Loudness ตาม ITU-R BS.1770: K-weighting, block 400 ms overlap 75%, absolute gate −70 LUFS, relative gate −10 LU แสดง Momentary, Short-term, Integrated, LRA, True Peak ทดสอบด้วย sine 1 kHz stereo −23 dBFS ต้องอ่าน −23.0 ±0.1 LUFS และเทียบกับ `ffmpeg ebur128` คลาด ≤ 0.2 LU
- **MST-03** Stereo correlation, vectorscope, spectrum เทียบ target curve ของแนว
- **MST-04** ปุ่มโหมด master 2 แบบ เพราะบีทที่อัดจนแน่นไม่เหลือที่ให้เสียงร้อง:
  - **Vocal-Ready** ประมาณ −14 LUFS, peak ≤ −3 dBTP, limiter แทบไม่ทำงาน
  - **Loud Demo** ตามเป้าของแนวใน §11.2
- **MST-05** A/B เทียบก่อน-หลังและเทียบไฟล์อ้างอิงแบบปรับความดังให้เท่ากันอัตโนมัติ (loudness-matched)
- **MST-06** Mix Doctor: ตัวตรวจแบบกฎ อธิบายเป็นภาษาไทย เช่น "Kick กับ Bass ชนกันที่ ~60 Hz" พร้อมปุ่มแก้และ Undo ได้ ต้องอ้างค่าที่วัด ห้ามเดา

**ประตู M3:** เล่นสดใน Chromium และ WebKit ได้, เทสต์ compressor/EQ/delay/limiter/LUFS ผ่าน, LIVE กับ HQ ต่างกัน ≤ 1 dB ต่อ 1/3 octave (100 Hz–10 kHz) และ ≤ 0.3 LU

---

## §9 M4: Music Brain

### 9.1 Harmony
- **HAR-01** คอร์ด: maj7/9/13, min7/9/11, dom7/9/13, sus2/sus4, 7b9, 7#9, 7#5, m7b5, dim7, 6, m6, add9, slash, upper-structure triad สะกดชื่อถูกตามคีย์ (Bb ไม่ใช่ A# ใน F minor) ยกเว้นคอร์ดยืมที่จะกลายเป็น Cb/Bbb ให้ใช้ชื่ออ่านง่ายอย่าง Bmaj7, Amaj7
- **HAR-02** เครื่องมือเดินคอร์ด: secondary dominant, tritone sub, backdoor, modal interchange, iv minor ในเมเจอร์, chromatic passing, planing, Neapolitan ใช้ตามน้ำหนักของแนว ไม่ใช่สุ่มมั่ว
- **HAR-03** Voicing: rootless, drop-2, drop-3, spread, cluster แบบ R&B เลือกด้วย dynamic programming: ลดระยะเคลื่อนรวม, รักษา common tone, ให้โน้ตบนเป็นทำนอง, ลงโทษ parallel fifth/octave, voice crossing และช่วงแคบในย่านต่ำ
- **HAR-04** วัด: ระยะเคลื่อนเฉลี่ยต่อเสียง ≤ 2.5 semitone, สูงสุด ≤ 7, ไม่มี voice crossing, ช่วงโน้ตอยู่ในย่านของเครื่องดนตรี
- **HAR-05** Rhythm ของคอร์ดแยกตามแนว: ค้างยาว, stab, push ก่อนจังหวะ, arpeggio มี velocity ต่อเสียงและ strum 5–25 ms

### 9.2 Melody, Bass, Drums, Groove
- **MEL-01** ทำนองสร้างจาก motif 2 ห้อง แล้วพัฒนา: sequence, เลื่อนจังหวะ, ตัดท่อน, call-response ห้ามเดินโน้ตสุ่มในสเกล
- **MEL-02** วัด: chord tone บนจังหวะหนัก ≥ 70%, ที่ว่าง ≥ 25%, ช่วงเสียง ≤ 1.5 octave ต่อวลี, motif กลับมาให้จำได้ ≥ 2 ครั้งต่อ 8 ห้อง
- **MEL-03** Vocal pocket: ใน Verse ให้ lead เว้นหรือเบาในย่าน 300 Hz–3 kHz เพื่อเหลือที่ให้เสียงร้อง ใส่ lead เต็มใน Intro, Hook และ Bridge
- **BAS-01** เบสล็อกกับ kick: สัดส่วนโน้ตเบสที่เริ่มใกล้ kick (±25 ms) ≥ 55% ใน Swag/R&B, มี approach note, octave jump, ghost note และ slide ตามแนว
- **DRM-01** pattern มี ghost note, accent curve และความต่างอย่างน้อย 1 จุดทุก 4 ห้อง คลัง fill ≥ 24 แบบ (แนวละ 6)
- **GRV-01** Swing แบบ MPC 50–75%: 16th ตัวที่สองเริ่มที่ `swing × ความยาว 8th` ทดสอบ 58% ที่ 100 BPM = 174 ms
- **GRV-02** micro-timing ต่อแทร็ก −40 ถึง +40 ms และต่อโน้ต, humanize velocity/timing แบบ truncated Gaussian, groove template ≥ 12 แบบ
- **GRV-03** Groove Lab: ดึง groove จาก MIDI หรือไฟล์เสียงของผู้ใช้ แล้วใช้กับแทร็กอื่นด้วยความเข้ม 0–100%

### 9.3 Genre DNA
| | 2000s Thai/Classic R&B | 2000s Swag | West Coast G-Funk | 90s R&B Ballad |
|---|---|---|---|---|
| BPM | 95–106 | 90–104 | 88–98 | 82–96 |
| Swing | 52–57% | 50–54% | 56–62% | 50–55% |
| กลอง | rim/clap เด้ง, hat ghost | แห้ง, หนัก, ช่องว่างเยอะ | หนาแต่ลากหลัง | นุ่ม, snare มี tail |
| Snare timing | 0 ถึง +6 ms | −3 ถึง +3 ms | +6 ถึง +18 ms | +2 ถึง +10 ms |
| คอร์ด | EP อุ่น min9/maj7 | stab/clav ขัดจังหวะ | vamp 2–4 คอร์ด + dom13 | EP/piano arp + strings |
| เบส | กลม ตาม kick | น้อยโน้ต ช่องว่างคือ groove | synth bass เดินทำนอง | ยาว นุ่ม |
| เอกลักษณ์ | counter-melody ระฆัง | intro 4-count stutter | whistle lead glide ยาว | strings ไต่เข้า hook |
| Reverb | plate สั้น | แทบไม่มี | plate กลาง + delay | hall 2.2–3.2 s |

- **GEN-01** ผสมแนวได้แบบต่อเนื่อง (เช่น 70% Swag + 30% G-Funk) โดยผสมที่ระดับพารามิเตอร์และ pattern grammar ไม่ใช่เล่นสองเพลงซ้อน
- **GEN-02** slider ภาษาคน: เด้ง, ลากหลัง, แห้ง↔ฉ่ำ, สว่าง↔อุ่น, โล่ง↔แน่น, เรียบ↔หวือหวา แต่ละตัวต้องเปลี่ยนค่าที่วัดได้จริงในทิศที่ถูก
- **GEN-03** ห้ามทำซ้ำทำนอง, riff, เนื้อ หรือ sample จากเพลงจริง ดึงมาได้เฉพาะลักษณะทั่วไปของแนว

### 9.4 Arrangement
- **ARR-01** เพลงเต็ม 64–96 ห้อง โครงตั้งต้น 88 ห้อง: Intro 8, Verse 16, Pre 4, Hook 8, Verse 16, Hook 8, Bridge 8, Final Hook 16, Outro 4 (ท่อน Hook สุดท้ายต่างจากครั้งแรกอย่างน้อย 3 องค์ประกอบ)
- **ARR-02** energy curve มีเป้า: Hook ดังกว่า Verse 1.5–4 LU และแทร็กที่เล่นมากกว่า ≥ 3 แทร็ก, Bridge ต้องลดลงจริง
- **ARR-03** transition: fill, drop-out 1–2 จังหวะ, riser, reverse, tape-stop, filter sweep วางก่อนเปลี่ยนท่อนสำคัญทุกครั้งแต่ไม่ซ้ำแบบเดิมเกิน 2 ครั้ง
- **ARR-04** กันเพลงลูปน่าเบื่อ: ทุก 8 ห้องต้องต่างจาก 8 ห้องก่อนหน้าอย่างน้อย 1 องค์ประกอบ วัดด้วย event diff และไม่มี 4 ห้องใดถูกคัดลอกเหมือนกันเป๊ะเกิน 4 ครั้งทั้งเพลง
- **ARR-05** ล็อกแทร็ก/ท่อนแล้ว regenerate เฉพาะที่เหลือ หรือเปลี่ยนเฉพาะคอร์ด, เมโลดี้, เบส, กลอง ของที่ล็อกต้องเหมือนเดิมทุก byte เมื่อคอร์ดเปลี่ยน ให้ถามว่าจะปรับแทร็กที่ล็อกตามคอร์ดหรือไม่
- **ARR-06** ประวัติ seed: ย้อนดูบีทที่สุ่ม 30 ครั้งล่าสุด ฟังเทียบ และกู้กลับ

### 9.5 เพลงต้นแบบ 12 เพลง (ต้องใช้คอร์ดและกลองชุดนี้เป็นฐาน แล้วพัฒนาให้เต็มเพลง)

คอร์ดคั่นด้วย `|` ต่อห้อง สองคอร์ดในห้องเดียวคือครึ่งห้อง

```chords
T01 Siam Velvet       | R&B    | D minor  | 100 | 0c   | swing 55
  verse:  Dm9 | Gm9 | C13 | Fmaj9 | Bbmaj7 | Em7b5 | A7b9 | Dm9
  hook:   Bbmaj9 | C13 | Am7 | Dm9 | Gm9 | C13 | Fmaj9 | A7#5
  bridge: Ebmaj9 | Ebmaj9 | Dm9 | A7b9
T02 Skytrain 2003     | R&B    | F# major | 95  | 0c   | swing 54
  verse:  Bmaj9 | A#m7 | G#m9 | C#9sus4
  hook:   Bmaj9 | C#/B | A#m7 | D#7b9 | G#m9 | C#13sus4 | F#maj9 | F#9
  bridge: Bm6 | Bm6 | A#m7 | C#9sus4
T03 Riverside Promise | R&B    | Ab major | 104 | -20c | swing 57
  verse:  Dbmaj9 | Cm7 | Fm9 | Ebm9 Ab13
  hook:   Dbmaj9 | Eb/Db | Cm7 | F7b9 | Bbm9 | Eb9sus4 | Abmaj9 | Ab13
  bridge: Gbmaj9 | Gbmaj9 | Dbmaj9 | Eb9sus4
T04 Virginia Dust     | Swag   | F minor  | 98  | -50c | swing 51
  verse:  Fm9 | Fm9 | Dbmaj7 | C7#9
  hook:   Dbmaj9 | Eb13 | Cm7 | Fm9 | Dbmaj9 | Eb13 | C7#9 | C7#9
  bridge: Gbmaj7 | Gbmaj7 | Fm9 | C7#9
T05 Neon Clav         | Swag   | C# minor | 102 | 0c   | swing 50
  verse:  C#m11 | C#m11 | Amaj7 | Amaj7
  hook:   F#m9 | G#7#9 | C#m9 | Amaj9
  bridge: Dmaj7 | Dmaj7 | C#m9 | G#7#9
T06 Bounce Theory     | Swag   | C dorian | 92  | -30c | swing 53
  verse:  Cm9 | F13 | Cm9 | F13
  hook:   Abmaj7 | Bb13 | Cm9 | G7#9
  bridge: Ebmaj9 | Dm7 | Cm9 | F13
T07 Crenshaw Sunset   | G-Funk | G minor  | 94  | 0c   | swing 59
  verse:  Gm9 | Cm9 | Gm9 | D7#9
  hook:   Ebmaj7 | F13 | Gm9 | Gm7/F | Ebmaj7 | F13 | D7#9 | D7b9
  bridge: Abmaj7 | Abmaj7 | Gm9 | D7#9
T08 Lowrider Thonburi | G-Funk | E dorian | 90  | 0c   | swing 61
  verse:  Em9 | A13 | Em9 | A13
  hook:   Cmaj7 | D13 | Em9 | B7#9
  bridge: Am9 | Bm7 | Cmaj9 | B7#9
T09 Palm Boulevard    | G-Funk | Bb minor | 96  | +15c | swing 58
  verse:  Bbm9 | Ebm9 | Ab13 | Dbmaj9 | Gbmaj7 | Cm7b5 | F7b9 | Bbm9
  hook:   Gbmaj9 | Ab13 | Fm7 | Bbm9
  bridge: Bmaj7 | Bmaj7 | Bbm9 | F7b9
T10 Velvet Rain       | Ballad | Eb major | 84  | 0c   | swing 52
  verse:  Ebmaj9 | Gm7 | Abmaj9 | Abm6
  hook:   Abmaj9 | Bb/Ab | Gm7 | C7b9 | Fm9 | Bb13sus4 | Ebmaj9 | Eb9
  bridge: Bmaj7 | Dbadd9 | Ebmaj9 | Ebmaj9
T11 Last Slow Dance   | Ballad | B minor  | 88  | 0c   | swing 53
  verse:  Bm9 | Gmaj9 | D/F# | Em9 F#7b9
  hook:   Gmaj9 | A13 | F#m7 | Bm9 | Em9 | A13 | Dmaj9 | F#7b9
  bridge: Cmaj7 | Cmaj7 | Bm9 | F#7b9
T12 Candle Letter     | Ballad | Db major | 92  | -10c | swing 54
  verse:  Dbmaj9 | Ab/C | Bbm9 | Abm9 Db13 | Gbmaj9 | Fm7 Bb7b9 | Ebm9 | Ab13sus4
  hook:   Gbmaj9 | Ab/Gb | Fm7 | Bb7b9 | Ebm9 | Ab13sus4 | Dbmaj9 | Db13
  bridge: Amaj7 | Badd9 | Dbmaj9 | Ab13sus4
```

T12 ให้มีตัวเลือกยกคีย์ขึ้นครึ่งเสียงใน Final Hook

กลอง 2 ห้อง 16 ช่องต่อห้อง: `X` เน้น 110–127, `x` ปกติ 85–109, `o` ghost 30–60, `.` เงียบ

```drums
T01 K X..x..x...X..x..|X..x..x.x.X...x.
T01 S ....X.......X...|....X.......X..o
T01 H X.xox.x.X.xox.xo|X.xox.x.X.xoxoxo
T01 R ..o....x..o....x|..o....x..x..o.x
T02 K X.....x..xX.....|X.....x..xX..x..
T02 S ....X.......X...|....X..o....X...
T02 H x.x.x.x.x.x.x.x.|x.x.x.xox.x.x.xx
T02 R ...x..x...x..x..|...x..x...x..x..
T03 K X..x......X..x..|X..x...x..X.....
T03 S ....X.......X...|....X.......X.o.
T03 H xoxoxoxoxoxoxoxo|xoxoxoxoxoxoxxxx
T03 R ......x..x..x...|......x..x....x.
T04 K X.....X...X.....|X..X......X..X..
T04 S ....X.......X...|....X.......X...
T04 H x.x.x.x.x.x.x.x.|x.x.x.x.x.x.xxx.
T04 R x..x..x...x.x...|x..x..x...x.x...
T05 K X..X..X.........|X..X..X...X.X...
T05 S ....X.......X..o|....X..o....X...
T05 H ..x...x...x...x.|..x...x...x.x.x.
T05 R x.xx.x.xx.xx.x.x|x.xx.x.xx.xx.xxx
T06 K X.........XX....|X......X..XX....
T06 S ....X.......X...|....X.......X.oo
T06 H xoXoxoXoxoXoxoXo|xoXoxoXoxoXoxxXo
T06 R ..x..x....x..x..|..x..x....x..xx.
T07 K X......x..X.....|X..x...x..X..x..
T07 S ....X.......X...|....X.......X...
T07 H xoxoxoxoxoxoxoxo|xoxoxoxoxoxoxoxx
T07 R ....x.......x...|....x.......x.x.
T08 K X..x...x..x.....|X..x...x..x..x..
T08 S ....X.......X...|....X.......X..o
T08 H X.x.X.x.X.x.X.x.|X.x.X.x.X.xxX.x.
T08 R x..x..x...x.....|x..x..x...x..x..
T09 K X.x....x..X.....|X.x....x..X.x...
T09 S ....X.......X...|....X.......X.o.
T09 H xoxxxoxxxoxxxoxx|xoxxxoxxxoxxxxxx
T09 R ....x..x....x...|....x..x....x.x.
T10 K X.........x.....|X......x..x.....
T10 S ....X.......X...|....X.......X...
T10 H x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.oo
T10 R ......o.......o.|......o...o...o.
T11 K X.......x.x.....|X.......x.....x.
T11 S ....X.......X...|....X.......X..o
T11 H x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.xo
T11 R ..o...o...o...o.|..o...o...o..oo.
T12 K X.....x...x.....|X.....x...x..x..
T12 S ....X.......X...|....X.......X.o.
T12 H xoxoxoxoxoxoxoxo|xoxoxoxoxoxoxoxo
T12 R ...o..o....o..o.|...o..o....o.oo.
```

**ประตู M4:** สร้าง 200 เพลงจาก 200 seed (แนวละ 50) ผ่านกฎ HAR/MEL/BAS/ARR ทั้งหมด ≥ 95% ที่เหลือต้อง re-roll อัตโนมัติจนผ่านก่อนถึงผู้ใช้, 12 ต้นแบบผ่าน 100%, สองเพลงในแนวเดียวกันต้องไม่เหมือนกัน

---

## §10 M5–M9: Presets, UI, Analyzer, Export

### 10.1 M5: คลังเสียง

- **PRE-01** 12 เพลงต้นแบบเต็มเพลงตาม §9.5
- **PRE-02** 36 เครื่องดนตรี ชุดละ 6:
  - EP/Keys: Midnight Suitcase, Glass Tine, Dusty Wurli, Ballad Bell EP, Soft Piano-EP, Phased Seventies
  - Lead: West Whistle, Long Glide Saw, Talky Lead, Soft Sine Lead, Hook Square, Dirty Mono
  - Pluck/Clav/Brass: Dry Clav Stab, Nylon Mute, Muted Pick, FM Clav, Brass Blip, Kalimba Pluck
  - Strings/Pad: 90s Velvet Strings, Solo Bow, String Machine, Silk Pad, Choir Glass, Reverse Swell
  - Bass: Round Finger, Funk Ladder, Sub Pillow, 808 Glide, Picked Growl, Talkbox Bass
  - Bell/Arp/Texture: Music Box, Crystal Arp, Night Bell, Vocal Ooh Chop, Vinyl Air, Tape Choir
- **PRE-03** drum kit ≥ 8: Dry VA, Thai Radio 2003, West Coast Thick, Velvet Ballad, Dusty 12-bit, Bedroom Tape, Club Clap, Rim & Wood
- **PRE-04** 16 FX/Master:
  - Channel (8): 2000s Tape Warmth, Dry VA Punch, West Coast Shine, 90s Velvet Strings, Dusty Sampler, Wide EP Chorus, Snare Plate, Bass Glue
  - Master (8): Vocal-Ready Clean, Thai Radio R&B, VA Dry Loud, West Coast Wide, Ballad Air, Tape Night, MPC Crunch, Phone Speaker Check
- **PRE-05** พิสูจน์ว่าเสียงต่างกันจริง: ทำ feature vector (MFCC mean/std, centroid, rolloff, attack time, T60, harmonic-to-noise, width) แบบ z-score ระยะของทุกคู่ใน category เดียวกันต้อง ≥ 3 เท่าของระยะ preset เดิมที่ต่าง seed
- **PRE-06** ทุก preset มีชื่อไทย/อังกฤษ, tag, ช่วงโน้ตแนะนำ, 4 macro เด่น, คำอธิบาย 1 บรรทัด และความดังเท่ากัน ±1 LU
- **PRE-07** Sound design loop: ต่อ preset ทำอย่างน้อย 2 รอบ เรนเดอร์ → วัด → เขียนว่าอะไรผิดคาแร็กเตอร์ → ปรับ → วัดซ้ำ บันทึกก่อน/หลังใน `docs/SOUND_DESIGN.md`

**ประตู M5:** จำนวนครบ 12/36/8/16/24, PRE-05 และ PRE-06 ผ่านทุกคู่, 12 เพลงเรนเดอร์ออกมาเป็น WAV จริงและแนบเป็น CI artifact, เกณฑ์ใน `qa/thresholds.json` ถูกล็อก

### 10.2 M6: Design System "กะทิ & ลูกชุบ"

ยกเลิก dark studio เปลี่ยนเป็น **พื้นครีมกะทิ สะอาด สว่าง ปุ่มสีลูกชุบ** ให้ความรู้สึกเหมือนเครื่องดนตรีพลาสติกยุค Y2K ที่ผลิตดี ไม่ใช่เว็บขายคอร์ส

**หลักการ**
- พื้นครีมกินพื้นที่ ≥ 70% ของจอ สีสดใช้กับของที่ **แตะได้หรือกำลังมีเสียง** เท่านั้น
- ห้าม gradient ม่วง-ฟ้า, glassmorphism, เงาฟุ้งหนา, emoji เป็นไอคอน, การ์ดซ้อนการ์ด, ตัวหนังสือสีเทาจางบนครีม
- เงาเป็นแบบแข็งบางใต้ปุ่ม (2 px สี `kati-200` หรือสีเข้มของปุ่ม) กดแล้วปุ่มยุบ 2 px
- มุมโค้ง 3 ระดับเท่านั้น: 8 / 14 / 999

**สี** (คำนวณ contrast แล้ว: ตัวอักษร `ink-900` บนทุก fill ≥ 5.1:1, สี `deep` บน `kati-50` ≥ 4.9:1)

| Token | ค่า | ใช้กับ |
|---|---|---|
| `kati-0` | `#FFFDF7` | แผ่นที่ลอยเหนือพื้น |
| `kati-50` | `#FFF8EA` | พื้นหลังหลัก |
| `kati-100` | `#FBF0DA` | แถบ, ช่องว่างของ grid |
| `kati-200` | `#F3E3C3` | เส้นแบ่ง, ร่อง fader |
| `ink-900` | `#2B1E3F` | ตัวอักษรหลัก, ตัวอักษรบนปุ่มสี |
| `ink-700` | `#4A3B63` | ตัวอักษรรอง |
| `ink-500` | `#6B5C82` | ป้ายเล็ก (จางสุดที่ใช้กับข้อความได้) |

| ลูกชุบ | fill | deep | แทร็ก |
|---|---|---|---|
| `daeng` | `#FF6B5E` | `#C22F2A` | 1 Kick, 16 Extra* |
| `som` | `#FF9142` | `#B04A00` | 2 Snare |
| `chayen` | `#FFB02E` | `#8F5A00` | 3 Clap, 15 Texture* |
| `fakthong` | `#FFD43B` | `#7A6000` | 4 Rim |
| `baitoey` | `#8FD14F` | `#3F7A12` | 5 Closed Hat |
| `mint` | `#3FCF9B` | `#0B7A56` | 6 Open Hat, 13 Strings* |
| `talay` | `#2FC4C9` | `#0B7378` | 7 Shaker |
| `fa` | `#4DB4FF` | `#0B66AD` | 8 FX, 14 Arp* |
| `anchan` | `#7C8CFF` | `#3F4BC4` | 9 Bass |
| `chomphu` | `#FF8AC6` | `#B82E7E` | 10 Main Chords |
| `pueak` | `#B18CFF` | `#6E3FCB` | 11 Pluck |
| `bua` | `#F56BA0` | `#B3265F` | 12 Lead |

`*` ใช้สีซ้ำจึงต้องมีลายเส้นทแยงบน block ทุกแทร็กต้องมีเลข + ไอคอน + ชื่อเสมอ ห้ามให้สีเป็นข้อมูลเดียว fill บนครีมมี contrast ต่ำกว่า 3:1 จึงต้องมีขอบ 1.5 px สี `deep` กับทุก control

- **UI-01** ใช้ token ทั้งหมดผ่าน CSS variables ห้าม hard-code สี มีเทสต์คำนวณ contrast ของทุกคู่ที่ใช้จริง
- **UI-02** มีธีมกลางคืนโทนม่วงเปลือกมังคุดเป็นตัวเลือก ค่าเริ่มต้นคือครีม
- **UI-03** ฟอนต์ self-host แบบ subset: หัวข้อ/ปุ่ม Anuphan, เนื้อความ IBM Plex Sans Thai, ตัวเลข IBM Plex Mono (tabular) line-height ข้อความไทย ≥ 1.5 สระและวรรณยุกต์ห้ามโดนตัด ตรวจด้วยคำว่า "ปู่ย่ำค่ำที่น้ำตื้น"
- **UI-04** motion 120–180 ms เฉพาะที่บอกสถานะ เคารพ `prefers-reduced-motion`
- **UI-05** component ใน `ui-kit` ครบสถานะ: default, focus, pressed, disabled, loading, error, playing และมีหน้า `/ui` แสดงทั้งหมด

**โครงจอมือถือ 390x844**

```
+--------------------------------------+
| <  T01 Siam Velvet    undo redo  [^] |  48
+--------------------------------------+
|                                      |
|        CONTENT (scroll แนวเดียว)      |
|                                      |
+--------------------------------------+
| [> PLAY]  100 BPM  Dm  -50c   12:3:1 |  60  transport ค้างทุกหน้า
+--------------------------------------+
| Beat | Arrange | Notes | Mix | Listen|  60 + safe area
+--------------------------------------+
```

- **MOB-01** ออกแบบจาก 390x844 ก่อน แล้วขยายไป desktop ต้องไม่พังที่ 360x640, 844x390 (แนวนอน) และ 1440x900
- **MOB-02** target แตะ ≥ 44x44 px สำหรับปุ่ม และ ≥ 40x44 px สำหรับช่อง step
- **MOB-03** step sequencer บนมือถือแสดง **2 แถว x 8 ช่อง ต่อห้อง** (ช่องละ ~42 px) เพราะ 16 ช่องแถวเดียวจะเหลือ 21 px แตะพลาดแน่นอน เลือกชิ้นกลองด้วยแถบด้านบน มี mini-map 64 step ปัดเปลี่ยนห้อง
- **MOB-04** Piano roll: โหมดชัดเจน `เลื่อน / วาด / ลบ / เลือก`, pinch zoom แยกแกน, แว่นขยายเหนือปลายนิ้วตอนลาก, แถบ velocity ด้านล่าง
- **MOB-05** Knob ลากแนวตั้ง, แตะสองครั้งคืนค่าเริ่มต้น, กดค้างเพื่อพิมพ์ตัวเลข, โหมดละเอียดเมื่อนิ้วเลื่อนออกด้านข้าง, ป้ายค่าลอยเหนือนิ้ว
- **MOB-06** รายละเอียดเครื่องมืออยู่ใน bottom sheet 3 ระดับ ห้าม modal ซ้อน modal, การเลื่อนหน้าต้องไม่ไปขยับ fader
- **MOB-07** `env(safe-area-inset-*)`, `100dvh`, input ≥ 16 px กัน iOS ซูม, `touch-action` ถูกจุด, Wake Lock ระหว่างเล่น/export, ปุ่มย้อนกลับ Android ปิด sheet ก่อนออก
- **MOB-08** เสียงบน iOS: ปลดล็อกใน user gesture, ตั้ง `navigator.audioSession.type = "playback"` ถ้ามีเพื่อให้ดังแม้เปิดโหมดเงียบ, จัดการ `interrupted`/`suspended` และ **สร้าง AudioContext ใหม่พร้อมกู้ตำแหน่งเล่น** ถ้ากลับจากพื้นหลังแล้วเงียบ เขียนข้อจำกัดเรื่องเล่นขณะล็อกจอในคู่มือตามจริง
- **MOB-09** PWA: ติดตั้งได้, เปิด offline ได้ครบหลังโหลดครั้งแรก, อัปเดตเวอร์ชันแบบถามก่อน ไม่รีโหลดทับงาน, ขอ `navigator.storage.persist()`, เตือนให้ export โปรเจกต์สำรอง
- **MOB-10** โหมด Simple (ค่าเริ่มต้น) กับ Pro: Simple โชว์เฉพาะ macro และปุ่มหลัก Pro เปิดพารามิเตอร์ทั้งหมด ข้อมูลโปรเจกต์ชุดเดียวกัน
- **MOB-11** เปิดครั้งแรก: จอเดียว 4 การ์ดแนวเพลง + ปุ่ม "สร้างบีท" แตะแล้วเล่นทันที ไม่มี tutorial บังคับ คำอธิบายโผล่ตอนใช้ครั้งแรกและปิดได้

**ประตู M6:** หน้า `/ui` ครบทุกสถานะ, เทสต์ contrast และขนาด target ผ่าน, shell + transport + bottom nav ใช้งานได้ทุกขนาดจอ, ติดตั้งเป็น PWA และเปิด offline ได้

### 10.3 M7: หน้าจอหลักและเครื่องมือทำบีท

**5 หน้าหลัก**
- **VIEW-01 Beat (สร้างบีท)** แนว/ผสมแนว, slider ภาษาคน, BPM + tap tempo, Key/Scale, Detune, Swing, Humanize, การ์ด 16 แทร็กพร้อมล็อก/สุ่มใหม่/ฟังเดี่ยว, ประวัติ seed
- **VIEW-02 Arrange (เรียงเพลง)** ตาราง 16 แทร็ก x ท่อน แตะเปิด-ปิด, ลากย้าย/ทำซ้ำ/ยืดท่อน, loop region, marker, automation lane, แสดง energy curve
- **VIEW-03 Notes (โน้ต)** Piano roll + drum sequencer 64 step: วาด, ลบ, ยืด, velocity, micro-timing, scale highlight, chord stamp, ghost note จากแทร็กอื่น, quantize ตามความเข้ม, transpose, legato, strum
- **VIEW-04 Mix (มิกซ์)** fader/pan/mute/solo/meter, EQ ลากได้, compressor + sidechain, color rack, send, ตัวโหลด `.wav/.sf2`, master
- **VIEW-05 Listen (วิเคราะห์)** Reference Analyzer + LUFS/spectrum + A/B

**เครื่องมือทำบีท**
- **TOOL-01** Pad 4x4 แบบ multi-touch, 4 bank, velocity จากตำแหน่งแตะ, note repeat 1/8–1/32 รวม triplet, อัดสด + quantize ปรับความเข้ม, overdub, count-in
- **TOOL-02** Chord Pad 8 ช่องตามคีย์ ปรับ extension, inversion, strum และลากลง timeline
- **TOOL-03** Scale-lock keyboard และ Glide ribbon สำหรับเล่น lead แบบ G-Funk
- **TOOL-04** Sequencer ขั้นสูง: probability, ratchet, เงื่อนไข 1:2/3:4/fill, nudge ต่อ step, ความยาวต่อแทร็กต่างกัน (polymeter), Euclidean
- **TOOL-05** Sample Chopper และ Drum Designer (UI ของ SMP-07 และ SYN-06)
- **TOOL-06** Automation 1 เลนต่อพารามิเตอร์ใดก็ได้, 8 macro ต่อโปรเจกต์, อัดการหมุน knob สด
- **TOOL-07** Performance FX แบบกดค้าง: stutter, tape-stop, filter sweep, half-time, reverse, vinyl brake และพิมพ์ลง timeline ได้
- **TOOL-08** Freeze/Unfreeze, Bounce in place และ Resample แทร็กใดก็ได้ลง Track 16
- **TOOL-09** Variation: สร้าง A/B/C/D จาก pattern เดิมโดยคุมว่าต่างแค่ไหน (0–100%)
- **TOOL-10** ไมค์ร้องไกด์: อัดทับบีทเพื่อลองเมโลดี้, แนะนำหูฟัง, ชดเชย latency ด้วยขั้นตอนคาลิเบรต, เก็บในเครื่องเท่านั้น, export เป็นไฟล์แยก
- **TOOL-11** Web MIDI ในเบราว์เซอร์ที่มี (ซ่อนถ้าไม่มี), MIDI learn, นำเข้า `.mid`
- **TOOL-12** Command palette, คีย์ลัดครบบน desktop, แป้นพิมพ์คอมเป็นคีย์บอร์ดดนตรี
- **TOOL-13** Metronome, tuner, tap tempo, ตัวช่วยหาคีย์จากเสียงฮัม

**Project**
- **PRJ-01** Undo/Redo ≥ 200 ขั้น ครอบคลุมทุกการแก้ไข รวมการลาก knob เป็นขั้นเดียว property test: สุ่ม 500 action แล้ว undo ทั้งหมดต้องได้ state เดิมเป๊ะ
- **PRJ-02** Auto-save ลง IndexedDB (sample ลง OPFS) ภายใน 1 วินาทีหลังหยุดแก้, กู้งานหลัง crash, หลายโปรเจกต์, snapshot มีชื่อ
- **PRJ-03** Export/Import `.y2kproj.json` และ `.y2kpack` (ZIP รวม sample ของผู้ใช้) round-trip ต้องได้ PCM hash เดิม
- **PRJ-04** ลิงก์แชร์แบบบีบโปรเจกต์ไว้ใน URL fragment เมื่อไม่มี sample ผู้ใช้

**ประตู M7:** ทุก control ในทุกหน้าเปลี่ยนเสียงหรือข้อมูลจริง (มีเทสต์ไล่กดทุกปุ่ม), ทำบีทใหม่จนจบเพลงบนจอ 390x844 ได้โดยไม่แตะ desktop, PERF-07 ถึง PERF-10 ผ่าน

### 10.4 M8: Reference Analyzer
- **ANA-01** ทำงานใน Worker บนเครื่อง ไฟล์ไม่ออกจากอุปกรณ์ ตรวจด้วย e2e ว่าไม่มี network request
- **ANA-02** BPM: onset spectral flux + autocorrelation/tempogram แสดงค่าหลัก, half/double-time และความมั่นใจ
- **ANA-03** Key: chroma ที่แก้ tuning แล้ว + key profile แสดง 3 อันดับพร้อมคะแนน
- **ANA-04** Tuning offset เป็น cents จาก histogram ของ spectral peak
- **ANA-05** โครงเพลงจาก self-similarity + novelty, energy map, swing/groove โดยประมาณ, band balance, LUFS, width
- **ANA-06** ความแม่นวัดกับเพลงที่แอปเรนเดอร์เองอย่างน้อย 60 เพลง: BPM ±0.5 ถูก ≥ 95%, tuning ±5 cents ≥ 95%, คีย์ตรงหรือ relative ≥ 85% และเขียนชัดว่าตัวเลขนี้มาจากเพลงสังเคราะห์ เพลงจริงจะแม่นน้อยกว่า
- **ANA-07** ปุ่ม "ใช้ DNA กับบีทใหม่": นำเฉพาะ BPM, key, tuning, swing, energy curve, band balance ห้ามลอกทำนองหรือลำดับโน้ต ป้าย "ค่าประมาณ" แสดงตลอด

**ประตู M8:** ผล ANA-06 อยู่ใน `docs/EVIDENCE/M8.md` เป็นตาราง, ไฟล์ยาว 10 นาทีวิเคราะห์ได้โดย UI ไม่ค้าง

### 10.5 M9: Export Suite

**ข้อจำกัดที่สเปกเดิมไม่ได้คิด** (ตรวจจาก help.bandlab.com เมื่อ ธ.ค. 2026 ให้ตรวจซ้ำก่อนเขียนคู่มือ)
- BandLab ฟรีมี **16 แทร็ก/โปรเจกต์ และยาวไม่เกิน 15 นาที** (สมาชิก 32 แทร็ก) ถ้าโยน stem ครบ 16 จะ **ไม่เหลือแทร็กให้อัดร้อง**
- BandLab บน Android นำเข้า MIDI Type-1 หลายแทร็กแล้วรวมเป็นแทร็กเดียว จึงต้องใช้ `.mid` แยกแทร็ก
- ไฟล์ที่นำเข้าอาจมีช่วงเงียบด้านหน้า BandLab ให้ลากต้น region ให้ตรงเส้นประ
- หน้าช่วยเหลือไม่ได้ระบุ bit depth ที่รับทุกแพลตฟอร์ม และเอกสารเวอร์ชันอื่นเคยระบุ Android เป็น 16-bit WAV จึงใช้ **16-bit/44.1 kHz เป็นค่าปลอดภัย** สำหรับแพ็ก BandLab
- 96 ห้องที่ 88 BPM แบบ stereo 24-bit/48 kHz คือ ~77 MB ต่อ stem ครบ 33 ไฟล์ ~2.5 GB ห้ามสร้างในหน่วยความจำ

**แพ็ก**

| แพ็ก | เนื้อหา | ค่าเริ่มต้น |
|---|---|---|
| **BandLab Vocal-Ready** | 8 stem รวมกลุ่ม: Kick, Snare+Clap+Rim, Hats+Perc, Bass, Chords, Pluck+Arp, Lead+Texture, Strings+FX (แทร็ก 16 รวมกับกลุ่มที่ผู้ใช้เลือก) แบบ Wet 16-bit/44.1 kHz + Instrumental + MIDI + ใบสรุป เหลือ 8 แทร็กไว้ร้อง | มือถือ |
| **Two-Track** | Instrumental ไฟล์เดียว + ใบสรุป | |
| **Pro Stems** | 16 Wet + 16 Dry 24-bit/48 kHz + Master 24-bit + 16-bit + MIDI + ใบสรุป | desktop |
| **MIDI Only** | Type-1 รวม + แยก 16 แทร็ก | |
| **Section Loops** | stem ตัดเป็นท่อน 4/8 ห้อง ลงจังหวะพอดี | |
| **Custom** | เลือกทุกอย่างเอง | |

- **EXP-01** บอกขนาดไฟล์โดยประมาณและพื้นที่ว่างก่อนเริ่ม แถบความคืบหน้าจริง ยกเลิกได้ กลับมาทำต่อได้ถ้าหน้าไม่ถูกปิด
- **EXP-02** เรนเดอร์รอบเดียว HQ ทีละ chunk → quantize → เขียน OPFS → CRC32 สะสม → ZIP64 STORE แบบ streaming ปลายทางใช้ `showSaveFilePicker` ถ้ามี, Web Share ถ้ารองรับไฟล์ขนาดนั้น, หรือดาวน์โหลดจาก `File` ใน OPFS ลบไฟล์ชั่วคราวเมื่อเสร็จ ถ้า OPFS ไม่มีให้แบ่งดาวน์โหลดทีละ stem
- **EXP-03** ทุก stem เริ่มที่ 0:00 ยาวเท่ากันทุก sample รวมหาง reverb ใส่ชื่อ เช่น `01_Kick_100bpm_Dm_-50c_WET.wav` ชื่อไฟล์เป็น ASCII ปลอดภัย (`F#` เขียน `Fs`)
- **EXP-04** นิยาม: **Dry** = เสียงจากเครื่องดนตรีก่อน channel strip; **Wet** = หลัง fader/pan รวม reverb/delay return ของแทร็กนั้น โดย sidechain key ต้องทำงานเสมอแม้เรนเดอร์แทร็กเดียว
- **EXP-05** Null test: ผลรวม 16 Wet ลบด้วยมิกซ์ก่อนเข้า master ต้องเหลือ ≤ −80 dBFS RMS
- **EXP-06** ห้าม normalize ทีละ stem ถ้า peak เกิน −1 dBFS ให้ลด **เท่ากันทุกไฟล์** และเขียนค่าที่ลดในใบสรุป
- **EXP-07** 48→44.1 kHz ด้วย polyphase sinc 147/160 passband ±0.1 dB ถึง 20 kHz, stopband ≥ 100 dB; ลงเป็น 16-bit ด้วย TPDF dither
- **EXP-08** stem ที่เป็นโมโนจริงเลือกบันทึกเป็นไฟล์โมโนได้เพื่อลดขนาดครึ่งหนึ่ง
- **MID-01** SMF Type-1, PPQ 960: แทร็ก 0 มี tempo, time signature, key signature, marker ชื่อท่อน; ทุกแทร็กมีชื่อ UTF-8; มี velocity และ micro-timing จริง
- **MID-02** Detune ฝังด้วย RPN 0,1 (fine tuning): `14-bit = 8192 + cents × 81.92` clamp ที่ 16383 ทดสอบ −50c = CC6 32, CC38 0 และใส่ text meta event บอกค่า พร้อมหมายเหตุในใบสรุปว่า DAW จำนวนมากไม่อ่าน RPN นี้
- **MID-03** กลองลง channel 10: Kick 36, Rim 37, Snare 38, Clap 39, Closed Hat 42, Open Hat 46, Crash 49, Shaker 70
- **MID-04** `00_Full_Arrangement.mid` + แยก 16 แทร็ก แทร็กที่ว่างต้องมีไฟล์ที่ถูกต้องและบอกในใบสรุปว่าว่างเพราะอะไร
- **SHT-01** `Production_Sheet.html` ไฟล์เดียว เปิด offline ได้ ธีมครีม อ่านบนมือถือและพิมพ์ A4 ได้: คีย์, BPM, detune, คอร์ดต่อท่อนพร้อมแผนผังคีย์บอร์ด, แผนเพลงแบบ timeline, รายการไฟล์, ค่า LUFS/peak
- **SHT-02** ขั้นตอนใช้กับ BandLab แยก iOS / Android / Web จากข้อมูลที่ตรวจแล้วเท่านั้น ห้ามแต่งชื่อปุ่มหรือชื่อ preset ของ BandLab ให้เขียนเป็นลักษณะเสียงและค่าพารามิเตอร์
- **SHT-03** บอกวิธีร้องทับบีทที่จูนเพี้ยน: ถ้าเพลง −50c ตัว pitch correction ที่อิง A440 จะดึงเสียงร้องผิดคีย์กับบีท ให้ export เวอร์ชัน 0c เพิ่มด้วยปุ่มเดียว หรือปรับ reference pitch ถ้าเครื่องมือทำได้

**ประตู M9:** export ทุกแพ็กจากเพลง 96 ห้องใน Chromium และ WebKit จริง, เปิดตรวจด้วย `unzip -t`, `ffprobe`, Python `wave`, null test และ PERF-03/PERF-04 ผ่าน

---

## §11 M10: QA Gauntlet และส่งมอบ

### 11.1 Audio QA Gate (`pnpm qa:audio`, Node + WASM ตัวเดียวกับแอป)
เรนเดอร์ 12 เพลงต้นแบบ **เต็มเพลง** และเพลงสุ่ม 20 เพลง (32 ห้อง แนวละ 5) เป็น WAV จริง แล้วตรวจ:

- **QA-01** ไม่มี NaN/Inf, |DC| ≤ 0.001, ไม่มี sample ชนเพดานติดกันเกิน 2 ตัว
- **QA-02** ไม่มีแทร็กตาย: ทุกแทร็กที่มีโน้ตต้องดัง ≥ −50 dBFS RMS ในช่วงที่เล่น และเมื่อเรนเดอร์แทร็กเดี่ยว โน้ตกลองกับ pluck ที่ velocity ≥ 30 ต้องตรวจพบ onset ≥ 99%
- **QA-03** Loudness และ True Peak ตาม §11.2, True Peak ทุกไฟล์ ≤ −0.3 dBTP วัดด้วยตัววัดที่เขียนแยกจาก limiter
- **QA-04** Spectral balance ต่อแนวอยู่ในกรอบ, ไม่มี 1/3 octave ใดโด่งเกินเพื่อนบ้าน > 9 dB
- **QA-05** Correlation เฉลี่ย ≥ 0.2 และช่วงต่ำสุด ≥ −0.3, รวมโมโนแล้วความดังหาย ≤ 3 LU, ใต้ 120 Hz correlation ≥ 0.9
- **QA-06** คลิก/ป๊อป: ไม่มี discontinuity นอกตำแหน่ง onset ที่เกินเกณฑ์
- **QA-07** จังหวะ: onset ของ Kick/Snare/Rim/Hat ที่เรนเดอร์เดี่ยวคลาดจาก plan ≤ 1 ms, pitch ของแทร็กดนตรีคลาด ≤ 5 cents หลังคิด detune (วัดช่วง sustain และตัด glide/vibrato ออก)
- **QA-08** Verse/Hook ต่างกันตาม ARR-02 เมื่อวัดจากเสียงจริง
- **QA-09** ตรวจไขว้ด้วยเครื่องมือภายนอก: `ffmpeg ebur128`, `ffprobe`, Python `wave`, MIDI parser คนละตัว
- **QA-10** Golden hash ของ 12 เพลง เปลี่ยนเมื่อไรต้องมีเหตุผลใน commit
- **QA-11** ZIP ครบทุกไฟล์, CRC ถูก, ยาวเท่ากัน, null test ผ่าน, MIDI round-trip ได้ header/track/tempo/note เท่าเดิม, SF2 fixture ผ่าน
- **QA-13** เสียงไม่แบน: ทุกเครื่องดนตรีที่มี pitch ต้องมี partial ที่มีนัยสำคัญ ≥ 4 ตัว (ยกเว้น Sub และ Soft Sine ที่ต้องมี ≥ 2) และสเปกตรัมต้องเปลี่ยนตามเวลาในหนึ่งโน้ต ใช้ข้อนี้จับกรณีแอบใช้ beep

### 11.2 เป้าตามแนว (โหมด Loud Demo)

| แนว | LUFS-I | Sub 20–60 | Low 60–250 | Mid 250–2k | HiMid 2–6k | Air 6–16k |
|---|---|---|---|---|---|---|
| Thai/Classic R&B | −11 ±1.5 | −12…−4 | −7…−2 | −10…−4 | −19…−9 | −24…−12 |
| Swag | −9.5 ±1.5 | −11…−3 | −7…−2 | −10…−4 | −18…−8 | −23…−11 |
| G-Funk | −10 ±1.5 | −10…−2.5 | −7…−2 | −11…−4 | −19…−9 | −24…−12 |
| Ballad | −12.5 ±1.5 | −15…−5 | −7…−2 | −8…−3 | −18…−8 | −23…−11 |

ค่าแบนด์คือ dB ของพลังงานเทียบทั้งเพลง เป็นสมมติฐานเริ่มต้น ปรับได้ **ครั้งเดียวก่อนจบ M5** ด้วย ADR ที่แนบการกระจายของข้อมูล หลังจากนั้นล็อก

### 11.3 ตรวจตัวตรวจ (Negative controls)
- **QA-12** gate ต้อง **ล้ม** เมื่อป้อนของเสีย และต้องล้มด้วยเหตุผลที่ถูก: เสียงเงียบ, NaN 1 ตัว, DC 0.05, คลิป, ช่องขวากลับเฟส, แทร็ก Snare หาย, sine beep แทนทุกเครื่อง, ช้าลง 20 ms, เพี้ยน 30 cents, ZIP ขาด 1 ไฟล์, MIDI tempo ผิด ถ้า gate ไม่จับข้อใด แปลว่า gate ใช้ไม่ได้ ให้แก้ gate ก่อน

### 11.4 Browser E2E (`pnpm qa:e2e` บน build จริง)
- **E2E-01** โปรเจกต์: Chromium 1440x900, Chromium 390x844 touch, WebKit iPhone 390x844, 360x640, 844x390
- **E2E-02** เส้นทางเต็ม: เปิดครั้งแรก → เลือกครบ 4 แนว → Play/Stop → ล็อกแทร็กแล้วสุ่มใหม่ → วาด/ลบ/ยืดโน้ต → แก้ drum step → ลาก EQ/fader → เปิด sidechain → undo/redo → โหลด `.wav` และ `.sf2` → วิเคราะห์ไฟล์อ้างอิง → export ทุกแพ็ก → แตก ZIP ตรวจ → เปิด Production Sheet → รีโหลดแล้วงานยังอยู่ → offline
- **E2E-03** ยืนยันว่ามีเสียงจริงจาก meter ของ engine ไม่ใช่แค่ปุ่มเปลี่ยนสถานะ
- **E2E-04** console error/warning = 0, unhandled rejection = 0, ไม่มี horizontal overflow, ไม่มีข้อความถูกตัด, target ไม่ต่ำกว่าเกณฑ์ (วัดจาก bounding box ทุกหน้า)
- **E2E-05** axe ไม่มี serious/critical, ใช้คีย์บอร์ดอย่างเดียวจบเส้นทางหลักบน desktop, knob/fader มี `role="slider"` พร้อมค่าอ่านได้
- **E2E-06** สกรีนช็อตทุกหน้า x ทุกขนาด **เปิดดูด้วยตาทีละภาพ** จดสิ่งที่ผิด แก้ แล้วถ่ายใหม่ อย่างน้อย 3 รอบ แนบก่อน/หลังใน `docs/UI_REVIEW.md`
- **E2E-07** Monkey test: สุ่มแตะ 1,000 ครั้งขณะเล่น ต้องไม่ crash ไม่เงียบค้าง ไม่เสียงระเบิด

### 11.5 ความปลอดภัยและความเป็นส่วนตัว
- **SEC-01** CSP ผ่าน meta, ไม่มี CDN/tracker/font ภายนอก, ชื่อไฟล์และข้อมูลจากโปรเจกต์ที่ import ต้อง escape ก่อนแสดงและก่อนใส่ใน HTML sheet, ตรวจ schema ทุกไฟล์นำเข้า, จำกัดขนาด ZIP กัน zip bomb
- **SEC-02** `docs/LICENSES.md` สรุป license ของ dependency และฟอนต์ทั้งหมด

### 11.6 ด่านหูคน (คุณผ่านแทนไม่ได้)
- **EAR-01** หน้า `/listen` ในแอป: 12 เพลง x ตัวอย่าง Verse+Hook 30 วินาที ปรับความดังเท่ากัน ให้คะแนน 1–5 ใน 6 หัวข้อ (กลอง, เบส, คอร์ด, lead, มิกซ์, ตรงแนว) + ช่องคอมเมนต์ + ปุ่มคัดลอกผลเป็นข้อความ
- **EAR-02** สถานะใน PR ต้องเขียนว่า `รอหูคน` จนกว่าผู้ใช้ส่งผลกลับ เมื่อได้ผล ให้แปลงคอมเมนต์เป็นพารามิเตอร์ที่แก้ แล้ววนใหม่
- **EAR-03** รายการตรวจบนมือถือจริงที่ผู้ใช้ทำเองได้ใน 5 นาที: ลำโพงมือถือ, หูฟัง, สวิตช์เงียบ, สายเข้า, ล็อกจอแล้วกลับมา, export แล้วเปิดใน BandLab, `/bench`

### 11.7 เอกสาร (ภาษาไทย)
- **DOC-01** `README.md`, `docs/USER_GUIDE_TH.md` (มือถือ + BandLab, โหลด `.sf2/.wav`, ทำบีทแรกใน 5 นาที, อธิบายปุ่ม, แก้ปัญหา), `docs/AUDIO_QA_REPORT.md`, `docs/PERFORMANCE.md`
- **DOC-02** ภาษาไทยแบบคนพูดจริง ประโยคสั้น คำเทคนิคที่วงการใช้ทับศัพท์ให้คงไว้ ใส่ภาพหน้าจอจริงจากแอป ห้ามคำโฆษณา ห้ามแปลตรงตัวจากอังกฤษ
- **DOC-03** คู่มือในแอปค้นหาได้ และทุก knob มีคำอธิบาย 1 บรรทัดว่า "หมุนแล้วได้ยินอะไร"

---

## §12 Excellence Loops (ใช้งบที่เหลือให้ได้ของ)

เริ่มได้หลัง M10 เขียวทั้งหมดเท่านั้น งบโทเคนที่เหลือต้องแลกเป็นค่าที่ดีขึ้นและวัดได้ ห้ามเผาด้วยการเขียนรายงานยาว, refactor ที่ไม่มีเหตุผล หรือเพิ่มไฟล์ให้ดูเยอะ

ทำวนตามลำดับ แต่ละรอบ: เลือกจุดอ่อนที่สุดจากตัวเลข → ตั้งเป้าเป็นตัวเลข → แก้ → วัด → เก็บถ้าดีขึ้น ถอยถ้าไม่ดีขึ้น → บันทึกใน `docs/LOOPS.md`

1. **L1 เสียง:** เลือก preset ที่ค่าวัดห่างคาแร็กเตอร์ที่สุด 6 ตัว ปรับ layer, envelope, modulation แล้วเทียบใหม่
2. **L2 มิกซ์:** ไล่ 12 เพลง แก้ masking kick/bass, ความต่าง Verse/Hook, transient กลอง
3. **L3 ดนตรี:** สร้าง 200 seed ใหม่ หาเพลงที่คะแนนต่ำสุด 10 เพลง วิเคราะห์ว่า grammar พลาดตรงไหน แก้ที่กฎ ไม่ใช่ที่เพลง
4. **L4 มือถือ:** ถ่ายสกรีนช็อตใหม่ทุกหน้า หาหน้าที่รกที่สุด ตัดของออกหรือจัดใหม่ แล้วเดินเส้นทางหลักโดยนับจำนวนแตะให้ลดลง
5. **L5 ความเร็ว:** profile หา 3 จุดที่ใช้ CPU สูงสุดใน core และ 3 จุดใน UI ลดให้ได้ ≥ 10% ต่อรอบ
6. **L6 ความทน:** fuzz ไฟล์นำเข้า, monkey test 10,000 ครั้ง, เล่นวน 60 นาที, โปรเจกต์ใหญ่สุดที่ทำได้
7. **L7 เนื้อหา:** เพิ่ม preset, fill, groove, เพลงต้นแบบ โดยต้องผ่าน PRE-05 เหมือนเดิม

- **LOOP-01** หยุด loop ใดเมื่อ 2 รอบติดกันไม่มีค่าใดดีขึ้นเกิน 5% แล้วไป loop ถัดไป จบเมื่อครบทุก loop หรือหมดงบ
- **LOOP-02** ก่อนงบหมดทุกครั้งต้องอยู่ในสภาพที่ CI เขียว push แล้ว และ `STATE.md` บอกงานถัดไป ห้ามทิ้งงานค้างกลางคัน

---

## §13 รายงานปิดงาน (ใน PR และในแชต)

1. ลิงก์ Draft PR และ URL ที่ deploy แล้ว
2. ตาราง milestone: ผ่าน/ไม่ผ่าน + จำนวน REQ `pass / blocked`
3. ผล Audio QA ของ 12 เพลง: LUFS, dBTP, band balance, correlation, RTF
4. ผล E2E ต่อเบราว์เซอร์/ขนาดจอ + ภาพหน้าจอมือถือ 5 หน้า
5. ผล negative controls: จับได้กี่ข้อจากกี่ข้อ
6. สิ่งที่ **ไม่ผ่านหรือทำไม่ได้** พร้อม error จริงและผลกระทบ
7. สิ่งที่ **ต้องให้คนตรวจ**: ผลฟัง, มือถือจริง, BandLab จริง
8. เกณฑ์ใดถูกแก้ระหว่างทาง และเพราะอะไร

ห้ามสรุปว่า "ผ่าน 100%" ถ้ามีข้อ 6 หรือข้อ 7 ค้างอยู่

---

## เริ่มงาน

ลงมือ M0 ทันที: ตรวจสภาพแวดล้อม → สร้างไฟล์ความจำใน §1.1 → เปิด repo ตาม §2 → เขียน `ARCHITECTURE.md` → ทำ Spike A/B/C → เดินหน้าต่อทีละ milestone โดยไม่ต้องรออนุมัติ

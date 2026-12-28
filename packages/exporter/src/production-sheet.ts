import type { ProjectV1 } from '@y2k/contracts';

export interface ProductionSheetFileEntry {
  readonly path: string;
  readonly kind: 'wav' | 'midi' | 'sheet' | 'json';
  readonly channels?: 1 | 2;
  readonly sampleRate?: number;
  readonly bitDepth?: 16 | 24;
  readonly bytes: number;
  readonly note?: string;
}

export interface ProductionSheetInput {
  readonly project: ProjectV1;
  readonly packName: string;
  readonly integratedLufs: number;
  readonly truePeakDbtp: number;
  readonly uniformTrimDb: number; // EXP-06: 0 if no trim needed, negative dB if trimmed uniformly
  readonly files: readonly ProductionSheetFileEntry[];
  readonly emptyTracks: ReadonlyArray<{ readonly trackIndex: number; readonly reason: string }>;
}

const PITCH_CLASS_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Draws a crisp inline 1-octave SVG piano keyboard highlighting active pitch classes (SHT-01). */
function renderChordKeyboardSvg(activePitchClasses: readonly number[]): string {
  const active = new Set(activePitchClasses.map((p) => ((p % 12) + 12) % 12));
  const whites = [0, 2, 4, 5, 7, 9, 11];
  const blacks: Array<{ pc: number; x: number }> = [
    { pc: 1, x: 14 },
    { pc: 3, x: 34 },
    { pc: 6, x: 74 },
    { pc: 8, x: 94 },
    { pc: 10, x: 114 },
  ];
  const rects: string[] = [];
  whites.forEach((pc, idx) => {
    const fill = active.has(pc) ? '#FF8AC6' : '#FFFDF7';
    rects.push(
      `<rect x="${idx * 20}" y="0" width="20" height="54" fill="${fill}" stroke="#2B1E3F" stroke-width="1.2"/>`,
    );
  });
  blacks.forEach(({ pc, x }) => {
    const fill = active.has(pc) ? '#7C8CFF' : '#2B1E3F';
    rects.push(
      `<rect x="${x}" y="0" width="12" height="33" rx="2" fill="${fill}" stroke="#2B1E3F" stroke-width="1"/>`,
    );
  });
  return `<svg width="140" height="54" viewBox="0 0 140 54" role="img" aria-label="Chord keyboard diagram">${rects.join('')}</svg>`;
}

/** Extracts dominant pitch-class sets from Track 10 (Chords) per section for keyboard diagrams. */
function summarizeSectionChords(project: ProjectV1): Array<{
  sectionName: string;
  barsLabel: string;
  pitchClasses: number[];
  noteLabels: string;
}> {
  const ticksPerBar = 3840;
  return project.sections.map((sec) => {
    const startTick = sec.startBar * ticksPerBar;
    const endTick = (sec.startBar + sec.lengthBars) * ticksPerBar;
    const pcSet = new Set<number>();
    for (const n of project.notes) {
      if ((n.trackIndex === 10 || n.trackIndex === 13) && n.tick >= startTick && n.tick < endTick) {
        pcSet.add(((n.pitch % 12) + 12) % 12);
      }
    }
    const pcs = Array.from(pcSet).sort((a, b) => a - b);
    const noteLabels =
      pcs.length > 0 ? pcs.map((pc) => PITCH_CLASS_NAMES[pc] ?? 'C').join(' – ') : 'เฉพาะกลอง / เอฟเฟกต์';
    return {
      sectionName: sec.name,
      barsLabel: `ห้อง ${sec.startBar + 1}–${sec.startBar + sec.lengthBars} (${sec.lengthBars} ห้อง)`,
      pitchClasses: pcs,
      noteLabels,
    };
  });
}

/**
 * SHT-01, SHT-02, SHT-03: Generates a single-file offline `Production_Sheet.html`
 * styled in Kati cream theme, responsive on mobile and A4 print-ready.
 */
export function generateProductionSheetHtml(input: ProductionSheetInput): string {
  const { project, packName, integratedLufs, truePeakDbtp, uniformTrimDb, files, emptyTracks } = input;
  const totalBars = project.sections.reduce((m, s) => Math.max(m, s.startBar + s.lengthBars), 0);
  const chordRows = summarizeSectionChords(project);
  const detuneStr = project.detuneCents >= 0 ? `+${project.detuneCents} cents` : `${project.detuneCents} cents`;
  const refHz = (440 * Math.pow(2, project.detuneCents / 1200)).toFixed(2);

  const timelineHtml = project.sections
    .map((sec) => {
      const pct = totalBars > 0 ? Math.max(6, Math.round((sec.lengthBars / totalBars) * 100)) : 12;
      const bg =
        sec.kind === 'hook' || sec.kind === 'final_hook'
          ? '#F56BA0'
          : sec.kind === 'pre'
            ? '#FFB02E'
            : sec.kind === 'bridge'
              ? '#7C8CFF'
              : '#FBF0DA';
      return `<div class="tl-seg" style="flex:${pct};background:${bg}"><strong>${escapeHtml(sec.name)}</strong><span>${sec.lengthBars}b</span></div>`;
    })
    .join('');

  const chordCardsHtml = chordRows
    .map(
      (r) => `<div class="chord-card">
        <div class="chord-meta"><strong>${escapeHtml(r.sectionName)}</strong><span>${escapeHtml(r.barsLabel)}</span><div class="mono">${escapeHtml(r.noteLabels)}</div></div>
        ${renderChordKeyboardSvg(r.pitchClasses)}
      </div>`,
    )
    .join('');

  const fileRowsHtml = files
    .map((f) => {
      const spec =
        f.kind === 'wav'
          ? `${f.bitDepth ?? 16}-bit / ${((f.sampleRate ?? 44100) / 1000).toFixed(1)} kHz • ${f.channels === 1 ? 'Mono' : 'Stereo'}`
          : f.kind.toUpperCase();
      const kb = (f.bytes / 1024).toFixed(1);
      return `<tr><td class="mono">${escapeHtml(f.path)}</td><td>${escapeHtml(spec)}</td><td class="mono">${kb} KB</td><td>${escapeHtml(f.note ?? '')}</td></tr>`;
    })
    .join('');

  const emptyTracksHtml =
    emptyTracks.length > 0
      ? `<ul>${emptyTracks
          .map(
            (et) =>
              `<li>แทร็ก ${String(et.trackIndex).padStart(2, '0')}: ${escapeHtml(et.reason)}</li>`,
          )
          .join('')}</ul>`
      : '<p>ทุกแทร็กมีข้อมูลโน้ตครบในโครงเพลงนี้</p>';

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Production Sheet — ${escapeHtml(project.title)}</title>
<style>
  :root {
    --kati-0: #FFFDF7;
    --kati-50: #FFF8EA;
    --kati-100: #FBF0DA;
    --kati-200: #F3E3C3;
    --ink-900: #2B1E3F;
    --ink-700: #4A3B63;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 16px;
    background: var(--kati-50);
    color: var(--ink-900);
    font-family: 'IBM Plex Sans Thai', system-ui, -apple-system, sans-serif;
    line-height: 1.6;
  }
  .wrap { max-width: 900px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
  .panel {
    background: var(--kati-0);
    border: 1.5px solid var(--kati-200);
    border-radius: 14px;
    padding: 14px 16px;
  }
  h1, h2, h3 { margin: 0 0 8px; line-height: 1.45; }
  .mono { font-family: 'IBM Plex Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
  .stat { background: var(--kati-100); border: 1.5px solid var(--kati-200); border-radius: 8px; padding: 8px 10px; }
  .stat small { display: block; color: var(--ink-700); font-size: 12px; }
  .stat strong { font-size: 16px; }
  .tl { display: flex; gap: 4px; flex-wrap: nowrap; overflow-x: auto; }
  .tl-seg {
    min-width: 62px;
    padding: 6px;
    border-radius: 8px;
    border: 1.5px solid #2B1E3F;
    color: #2B1E3F;
    font-size: 11px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .chord-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; }
  .chord-card {
    background: var(--kati-100);
    border: 1.5px solid var(--kati-200);
    border-radius: 8px;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .chord-meta { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--kati-200); }
  .alert {
    background: #FFD43B;
    border: 1.5px solid #7A6000;
    color: #2B1E3F;
    border-radius: 8px;
    padding: 10px 12px;
    font-size: 14px;
  }
  @media print {
    @page { size: A4; margin: 12mm; }
    body { background: #FFFFFF; padding: 0; }
    .panel { break-inside: avoid; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header class="panel">
    <h1>Production Sheet — ${escapeHtml(project.title)}</h1>
    <p style="margin:0;color:var(--ink-700)">แพ็กส่งออก: <strong>${escapeHtml(packName)}</strong> • สร้างจาก y2k-beatstation (เปิดอ่านออฟไลน์และพิมพ์ A4 ได้)</p>
  </header>

  <section class="panel">
    <h2>ข้อมูลหลักของเพลงและค่าความดัง</h2>
    <div class="grid">
      <div class="stat"><small>ความเร็ว (BPM)</small><strong class="mono">${project.bpm} BPM</strong></div>
      <div class="stat"><small>คีย์ / สเกล</small><strong class="mono">${escapeHtml(project.keyRoot)} ${escapeHtml(project.scale)}</strong></div>
      <div class="stat"><small>การจูน (Detune)</small><strong class="mono">${escapeHtml(detuneStr)} (A4 = ${refHz} Hz)</strong></div>
      <div class="stat"><small>ความยาวรวม</small><strong class="mono">${totalBars} ห้อง</strong></div>
      <div class="stat"><small>Integrated Loudness</small><strong class="mono">${integratedLufs.toFixed(2)} LUFS</strong></div>
      <div class="stat"><small>True Peak</small><strong class="mono">${truePeakDbtp.toFixed(2)} dBTP</strong></div>
      <div class="stat"><small>Uniform Headroom Trim (EXP-06)</small><strong class="mono">${uniformTrimDb === 0 ? '0.00 dB (ไม่ต้องลด)' : `${uniformTrimDb.toFixed(2)} dB (ลดเท่ากันทุกไฟล์)`}</strong></div>
    </div>
  </section>

  <section class="panel">
    <h2>แผนผังโครงสร้างเพลง (Timeline)</h2>
    <div class="tl">${timelineHtml}</div>
  </section>

  <section class="panel">
    <h2>โน้ตคอร์ดต่อท่อนและแผนผังคีย์บอร์ด</h2>
    <div class="chord-grid">${chordCardsHtml}</div>
  </section>

  <section class="panel">
    <h2>วิธีร้องทับบีทที่จูนเพี้ยน (SHT-03)</h2>
    <div class="alert">
      <strong>สำคัญเรื่องการตั้งจูน:</strong> เพลงนี้มีค่า Detune <strong>${escapeHtml(detuneStr)}</strong> (A4 ≈ ${refHz} Hz)
      หากเปิดระบบแก้เพี้ยนเสียงร้อง (pitch correction) ที่อ้างอิงมาตรฐาน A440 Hz ตัวแก้เพี้ยนจะดึงเสียงร้องให้ผิดคีย์กับบีททันที
      <br />ทางเลือกที่แนะนำ:
      <ol style="margin:6px 0 0;padding-left:20px">
        <li>กดปุ่ม <strong>ส่งออกเวอร์ชัน 0 cents (A440)</strong> ในหน้า Export ของ y2k-beatstation เพื่อใช้เป็นบีทมาตรฐานตอนอัดร้องร่วมกับ pitch correction ทั่วไป</li>
        <li>หรือหากเครื่องมือแก้เพี้ยนที่ใช้ปรับค่า Reference Pitch ได้ ให้ตั้งค่าอ้างอิงเป็น <strong>${refHz} Hz</strong> (หรือปิด pitch correction แล้วร้องตามหูกับบีทโดยตรง)</li>
      </ol>
    </div>
    <p style="font-size:13px;color:var(--ink-700);margin-bottom:0">
      หมายเหตุ MIDI (MID-02): ไฟล์ <code>.mid</code> ฝังค่า RPN 0,1 (Fine Tuning) และ text meta event ไว้แล้ว แต่ DAW จำนวนมากไม่อ่าน RPN Fine Tuning โดยอัตโนมัติ ให้ตั้งจูนเครื่องดนตรีใน DAW เป็น ${escapeHtml(detuneStr)} ตามค่าในตารางด้านบน
    </p>
  </section>

  <section class="panel">
    <h2>ขั้นตอนนำเข้าใช้งานบน BandLab (SHT-02 — แยกตามแพลตฟอร์ม)</h2>
    <p style="font-size:13px;color:var(--ink-700);margin-top:0">
      ข้อจำกัดที่ตรวจแล้ว: BandLab แผนฟรีรองรับสูงสุด <strong>16 แทร็กต่อโปรเจกต์</strong> และความยาวไม่เกิน <strong>15 นาที</strong> — แพ็ก <em>BandLab Vocal-Ready</em> จึงรวมเสียงเป็น <strong>8 แทร็กกลุ่มแบบ 16-bit/44.1 kHz</strong> เพื่อให้เหลืออีก 8 แทร็กสำหรับอัดร้องหลักและเสียงประสาน
    </p>
    <h3>1) iOS (iPhone / iPad)</h3>
    <ul>
      <li>แตกไฟล์ <code>.zip</code> ในแอป Files บนเครื่อง แล้วเปิดโปรเจกต์ใหม่ใน BandLab ตั้งความเร็วโปรเจกต์เป็น <strong>${project.bpm} BPM</strong> และคีย์ <strong>${escapeHtml(project.keyRoot)} ${escapeHtml(project.scale)}</strong></li>
      <li>นำเข้าไฟล์ WAV ทั้ง 8 แทร็ก (หรือไฟล์ Instrumental เดี่ยวหากต้องการอัดร้องเร็ว) วางให้หัวคลิปชิดจุดเริ่มต้นห้อง 1:00 หากพบช่วงเงียบด้านหน้าให้ลากขอบต้นคลิปให้ตรงเส้นจังหวะห้อง 1</li>
    </ul>
    <h3>2) Android</h3>
    <ul>
      <li>แตกไฟล์ <code>.zip</code> ในตัวจัดการไฟล์ แล้วนำเข้าไฟล์ WAV 16-bit/44.1 kHz ทีละแทร็กเข้าโปรเจกต์ที่ตั้ง <strong>${project.bpm} BPM</strong> ไว้ก่อน</li>
      <li>หากต้องการนำเข้า MIDI บน Android ให้ใช้ไฟล์ <code>.mid</code> แยกทีละแทร็กในโฟลเดอร์ <code>midi/tracks/</code> (ไม่ใช้ไฟล์รวม Type-1 เนื่องจากแอป Android รวมหลายแทร็กเป็นแทร็กเดียวเมื่อนำเข้า)</li>
    </ul>
    <h3>3) Web (เบราว์เซอร์บนคอมพิวเตอร์)</h3>
    <ul>
      <li>แตกไฟล์ <code>.zip</code> แล้วลากไฟล์ WAV ทั้งหมดวางลงในหน้าต่างโปรเจกต์ที่ตั้ง <strong>${project.bpm} BPM</strong> ทุกไฟล์เริ่มที่ 0:00 และยาวเท่ากันทุก sample จึงซิงก์กันพอดี</li>
      <li>แนวทางปรับเสียงร้องเริ่มต้น (ตั้งตามลักษณะเสียงและพารามิเตอร์): กรองย่านต่ำด้วย High-Pass 80–100 Hz, คอมเพรสเซอร์อัตราส่วนประมาณ 3:1 กด Gain Reduction 3–5 dB (Attack 10–15 ms, Release 60–90 ms), ลดเสียงซิบช่วง 6–8 kHz เบาๆ, เติมรีเวิร์บหางสั้น–กลางประมาณ 1.2–1.6 วินาทีแบบ Wet 12–18% และดีเลย์ซิงก์จังหวะ 1/4 เบาๆ ช่วงท่อนฮุค</li>
    </ul>
  </section>

  <section class="panel">
    <h2>รายการไฟล์ในแพ็กนี้ (${files.length} ไฟล์)</h2>
    <div style="overflow-x:auto">
      <table>
        <thead><tr><th>ชื่อไฟล์</th><th>รูปแบบ</th><th>ขนาด</th><th>หมายเหตุ</th></tr></thead>
        <tbody>${fileRowsHtml}</tbody>
      </table>
    </div>
    <h3 style="margin-top:12px">สถานะแทร็กว่าง (MID-04)</h3>
    ${emptyTracksHtml}
  </section>
</div>
</body>
</html>`;
}

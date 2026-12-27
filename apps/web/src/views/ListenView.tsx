import { useCallback, useEffect, useRef, useState } from 'react';
import { DspWasmInstance } from '@y2k/audio-engine';
import type { ProjectV1 } from '@y2k/contracts';
import { generateVerifiedSong, SONG_TEMPLATES } from '@y2k/music-engine';
import { renderProjectStereo } from '@y2k/presets';
import { Button, IconPlay, Meter } from '@y2k/ui-kit';
import { liveAudioEngine, type LiveMeterSnapshot } from '../audio/live-engine.js';

export interface ListenViewProps {
  readonly project: ProjectV1;
  readonly meter: LiveMeterSnapshot;
  readonly onCommitProject: (next: ProjectV1, label: string) => void;
  readonly onLoadTemplateAndPlay: (templateId: string) => void;
}

interface EarRating {
  readonly score: number;
  readonly note: string;
}

/**
 * VIEW-05 Listen View + `/listen` 12-Template Ear-Test Rating Sheet (EAR-01)
 * + `/bench` In-Browser WASM RTF Benchmark (PERF-12) + A/B Loudness Compare.
 */
export function ListenView({
  project,
  meter,
  onLoadTemplateAndPlay,
}: ListenViewProps) {
  const [abCompare, setAbCompare] = useState<'A' | 'B'>('A');
  const [refFileName, setRefFileName] = useState<string | null>(null);
  const [refAnalysisNote, setRefAnalysisNote] = useState<string>(
    'เลือกไฟล์เพลงอ้างอิง (.wav / .mp3 / .m4a) เพื่อวิเคราะห์ในเครื่อง 100% — ไม่มีการส่งออกเครือข่าย',
  );
  const [earRatings, setEarRatings] = useState<Record<string, EarRating>>({});
  const [benchResult, setBenchResult] = useState<{
    rtf: number;
    elapsedMs: number;
    renderedSec: number;
    pass: boolean;
  } | null>(null);
  const [benchRunning, setBenchRunning] = useState(false);

  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Draw live waveform/spectrum scope on Canvas (VIEW-05)
  useEffect(() => {
    const canvas = scopeCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--kati-100').trim() || '#FBF0DA';
    const grid = cs.getPropertyValue('--kati-200').trim() || '#F3E3C3';
    const stroke = cs.getPropertyValue('--lc-anchan-deep').trim() || '#3F4BC4';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = grid;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const samples = meter.scope;
    if (samples.length > 1) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < samples.length; i += 1) {
        const x = (i / (samples.length - 1)) * w;
        const y = h / 2 - (samples[i] ?? 0) * (h * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }, [meter.scope]);

  const runDeviceBenchmark = useCallback(async () => {
    setBenchRunning(true);
    try {
      const wasmBytes = await liveAudioEngine.loadWasmBytes();
      const tpl = generateVerifiedSong({
        seed: 1101,
        genreWeights: { rnb: 1, swag: 0, gfunk: 0, ballad: 0 },
        templateId: 'T01',
      }).project;
      const host = await DspWasmInstance.fromBytes(wasmBytes, 48_000, tpl.seed);
      const t0 = performance.now();
      const out = renderProjectStereo(host, tpl, { maxBars: 8, tailSeconds: 0.5, hq: true });
      const elapsedMs = performance.now() - t0;
      host.dispose();
      const renderedSec = out.totalSamples / out.sampleRate;
      const rtf = renderedSec / Math.max(0.001, elapsedMs / 1000);
      setBenchResult({
        rtf,
        elapsedMs,
        renderedSec,
        pass: rtf >= 5.0,
      });
    } finally {
      setBenchRunning(false);
    }
  }, []);

  const exportEarRatings = useCallback(() => {
    const payload = {
      generatedAt: new Date().toISOString(),
      note: 'Human-ear evaluation sheet (EAR-01)',
      ratings: earRatings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'y2k-ear-test-ratings.json';
    a.click();
    URL.revokeObjectURL(url);
  }, [earRatings]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* VIEW-05: Live LUFS, True Peak, Oscilloscope & A/B Loudness Compare */}
      <section className="yk-surface" aria-label="มิเตอร์ LUFS และ A/B Compare">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <strong style={{ fontSize: 15 }}>มิเตอร์เสียง &amp; A/B เทียบความดัง</strong>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              pill
              color={abCompare === 'A' ? 'mint' : undefined}
              onClick={() => {
                setAbCompare('A');
                liveAudioEngine.updateMasterMode(project.masterMode === 'loud_demo', false);
              }}
            >
              A: มิกซ์ปัจจุบัน
            </Button>
            <Button
              pill
              color={abCompare === 'B' ? 'chayen' : undefined}
              onClick={() => {
                setAbCompare('B');
                liveAudioEngine.updateMasterMode(false, true);
              }}
            >
              B: Bypass Master
            </Button>
          </div>
        </div>

        <Meter peak={meter.peak} rms={meter.rms} label="Listen LUFS meter" />
        <div className="mono" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, margin: '8px 0', fontSize: 13 }}>
          <span>Integrated: {meter.lufsIntegrated.toFixed(1)} LUFS</span>
          <span>Short-Term: {meter.lufsShortTerm.toFixed(1)} LUFS</span>
          <span>True Peak: {meter.truePeakDbtp.toFixed(2)} dBTP</span>
        </div>

        <canvas
          ref={scopeCanvasRef}
          width={560}
          height={96}
          aria-label="Waveform monitor"
          style={{
            width: '100%',
            height: 96,
            borderRadius: 'var(--radius-sm)',
            border: '1.5px solid var(--kati-200)',
            display: 'block',
          }}
        />
      </section>

      {/* Reference Analyzer Local Dropzone (VIEW-05; M8 full DSP analyzer hooks here) */}
      <section className="yk-surface" aria-label="วิเคราะห์เพลงอ้างอิงในเครื่อง">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
          <strong style={{ fontSize: 15 }}>Reference Analyzer (ประมวลผลในเครื่อง 100%)</strong>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 'var(--radius-pill)',
              backgroundColor: 'var(--lc-chayen-fill)',
              border: '1.5px solid var(--lc-chayen-deep)',
              color: 'var(--ink-on-fill)',
            }}
          >
            ค่าประมาณ
          </span>
        </div>
        <p style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--ink-700)' }}>{refAnalysisNote}</p>
        <input
          type="file"
          accept="audio/*"
          aria-label="เลือกไฟล์เสียงอ้างอิง"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setRefFileName(f.name);
            setRefAnalysisNote(`โหลดไฟล์ในเครื่องแล้ว: ${f.name} (${Math.round(f.size / 1024)} KB) — พร้อมวิเคราะห์ใน M8`);
          }}
        />
        {refFileName && (
          <div className="mono" style={{ marginTop: 6, fontSize: 12 }}>
            ไฟล์ที่เลือก: {refFileName}
          </div>
        )}
      </section>

      {/* PERF-12: Device Benchmark (/bench) */}
      <section className="yk-surface" aria-label="ทดสอบความเร็วเครื่อง (/bench)">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <strong style={{ fontSize: 15 }}>ทดสอบความเร็ว WASM บนเครื่องนี้ (/bench)</strong>
            <div style={{ fontSize: 12, color: 'var(--ink-700)' }}>
              เกณฑ์ PERF-02: เรนเดอร์ HQ 16 แทร็ก ≥ 5.0× realtime
            </div>
          </div>
          <Button
            data-testid="run-bench-btn"
            color="anchan"
            state={benchRunning ? 'loading' : 'default'}
            onClick={() => void runDeviceBenchmark()}
          >
            {benchRunning ? 'กำลังวัด...' : 'เริ่มวัดความเร็ว'}
          </Button>
        </div>
        {benchResult && (
          <div className="yk-band mono" data-testid="bench-result" style={{ marginTop: 8, fontSize: 13 }}>
            ความเร็ว: <strong>{benchResult.rtf.toFixed(2)}× realtime</strong> (เรนเดอร์ {benchResult.renderedSec.toFixed(1)}s ใช้เวลา{' '}
            {Math.round(benchResult.elapsedMs)} ms) — {benchResult.pass ? 'ผ่านเกณฑ์ ≥ 5× RT' : 'ต่ำกว่า 5× RT'}
          </div>
        )}
      </section>

      {/* EAR-01: 12-Template Human-Ear Listening Sheet (/listen) */}
      <section className="yk-surface" aria-label="หน้าฟังให้คะแนน 12 เทมเพลต (/listen)">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <div>
            <strong style={{ fontSize: 15 }}>ฟังตรวจ 12 เทมเพลต (EAR-01 • รอหูคน)</strong>
            <div style={{ fontSize: 12, color: 'var(--ink-700)' }}>
              กดเล่นแต่ละเทมเพลตแล้วให้คะแนน 1–5 เพื่อบันทึกผลรีวิวด้วยหูคนจริง
            </div>
          </div>
          <Button color="mint" onClick={exportEarRatings}>
            ส่งออกคะแนน JSON
          </Button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {SONG_TEMPLATES.map((tpl) => {
            const cur = earRatings[tpl.id] ?? { score: 0, note: '' };
            return (
              <div
                key={tpl.id}
                className="yk-band"
                style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Button color="bua" onClick={() => onLoadTemplateAndPlay(tpl.id)} style={{ padding: '0 10px' }}>
                    <IconPlay size={14} />
                    <span className="mono">{tpl.id}</span>
                  </Button>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{tpl.name} ({tpl.nameTh})</div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ink-700)' }}>
                      {tpl.bpm} BPM • {tpl.keyRoot} {tpl.scale} • {tpl.detuneCents}c
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {[1, 2, 3, 4, 5].map((sc) => (
                    <Button
                      key={sc}
                      pill
                      color={cur.score === sc ? 'chayen' : undefined}
                      onClick={() =>
                        setEarRatings((prev) => ({ ...prev, [tpl.id]: { ...cur, score: sc } }))
                      }
                      style={{ minWidth: 44, padding: 0, fontSize: 12 }}
                    >
                      {sc}
                    </Button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildDnaTransferFromAnalysis,
  type ReferenceAnalysis,
} from '@y2k/analyzer';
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

const EAR_CATEGORIES = [
  { key: 'drums', label: 'กลอง' },
  { key: 'bass', label: 'เบส' },
  { key: 'chords', label: 'คอร์ด' },
  { key: 'lead', label: 'ลีด' },
  { key: 'mix', label: 'มิกซ์' },
  { key: 'genreFit', label: 'ตรงแนว' },
] as const;

type EarCategoryKey = (typeof EAR_CATEGORIES)[number]['key'];

interface EarRating {
  readonly scores: Record<EarCategoryKey, number>;
  readonly comment: string;
}

function emptyEarRating(): EarRating {
  return {
    scores: { drums: 0, bass: 0, chords: 0, lead: 0, mix: 0, genreFit: 0 },
    comment: '',
  };
}

/**
 * VIEW-05 Listen View + ANA-01..07 Local Reference Analyzer (Worker, zero network, "ค่าประมาณ" badge,
 * "ใช้ DNA กับบีทใหม่" without copying melody) + EAR-01 (/listen 12-template 6-category rating) + PERF-12 (/bench).
 */
export function ListenView({
  project,
  meter,
  onCommitProject,
  onLoadTemplateAndPlay,
}: ListenViewProps) {
  const [abCompare, setAbCompare] = useState<'A' | 'B'>('A');
  const [refFileName, setRefFileName] = useState<string | null>(null);
  const [refAnalyzing, setRefAnalyzing] = useState(false);
  const [refError, setRefError] = useState<string | null>(null);
  const [refAnalysis, setRefAnalysis] = useState<ReferenceAnalysis | null>(null);
  const [dnaAppliedMsg, setDnaAppliedMsg] = useState<string | null>(null);
  const [earRatings, setEarRatings] = useState<Record<string, EarRating>>({});
  const [earCopyStatus, setEarCopyStatus] = useState<string | null>(null);
  const [expandedEarTpl, setExpandedEarTpl] = useState<string | null>('T01');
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

  // ANA-01: Decode locally and offload analysis to dedicated Web Worker (zero network requests)
  const runLocalReferenceAnalyzer = useCallback(async (left: Float32Array, right: Float32Array, sr: number) => {
    setRefAnalyzing(true);
    setRefError(null);
    setDnaAppliedMsg(null);
    try {
      const analysis = await new Promise<ReferenceAnalysis>((resolve, reject) => {
        const worker = new Worker(new URL('../workers/analyzer-worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (ev: MessageEvent) => {
          const data = ev.data as { type?: string; analysis?: ReferenceAnalysis; message?: string };
          if (data.type === 'analyze:ok' && data.analysis) {
            worker.terminate();
            resolve(data.analysis);
          } else if (data.type === 'error') {
            worker.terminate();
            reject(new Error(data.message ?? 'Analyzer worker error'));
          }
        };
        worker.onerror = (err) => {
          worker.terminate();
          reject(new Error(err.message));
        };
        const lBuf = left.slice().buffer;
        const rBuf = right.slice().buffer;
        worker.postMessage({ type: 'analyze', left: lBuf, right: rBuf, sampleRate: sr }, [lBuf, rBuf]);
      });
      setRefAnalysis(analysis);
    } catch (err) {
      setRefError(err instanceof Error ? err.message : 'วิเคราะห์ไฟล์ไม่สำเร็จ');
    } finally {
      setRefAnalyzing(false);
    }
  }, []);

  const handleReferenceFileSelect = useCallback(
    async (file: File) => {
      setRefFileName(file.name);
      setRefError(null);
      setRefAnalyzing(true);
      try {
        const ab = await file.arrayBuffer();
        const ctx = new AudioContext();
        const decoded = await ctx.decodeAudioData(ab);
        const left = decoded.getChannelData(0).slice();
        const right = (decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : left).slice();
        const sr = decoded.sampleRate;
        await ctx.close();
        await runLocalReferenceAnalyzer(left, right, sr);
      } catch (err) {
        setRefAnalyzing(false);
        setRefError(err instanceof Error ? err.message : 'ไม่สามารถถอดรหัสไฟล์เสียงนี้ได้');
      }
    },
    [runLocalReferenceAnalyzer],
  );

  // Also allow analyzing the current synthesized beat directly (handy for quick demo & E2E verification!)
  const handleAnalyzeCurrentBeat = useCallback(async () => {
    setRefFileName(`${project.title} (เรนเดอร์ในเครื่อง 8 ห้อง)`);
    setRefAnalyzing(true);
    try {
      const wasmBytes = await liveAudioEngine.loadWasmBytes();
      const host = await DspWasmInstance.fromBytes(wasmBytes, 48_000, project.seed);
      const rendered = renderProjectStereo(host, project, { maxBars: 8, tailSeconds: 0.2, hq: false });
      host.dispose();
      await runLocalReferenceAnalyzer(rendered.left, rendered.right, rendered.sampleRate);
    } catch (err) {
      setRefAnalyzing(false);
      setRefError(err instanceof Error ? err.message : 'วิเคราะห์บีทปัจจุบันไม่สำเร็จ');
    }
  }, [project, runLocalReferenceAnalyzer]);

  // ANA-07: Apply only BPM, Key, Tuning, Swing, Energy & Band DNA to a brand-new original beat
  const handleApplyDnaToNewBeat = useCallback(() => {
    if (!refAnalysis) return;
    const dna = buildDnaTransferFromAnalysis(refAnalysis);
    const nextSeed = ((Date.now() ^ 0x4a2f1) & 0xfffffff) >>> 0;
    const generated = generateVerifiedSong({
      seed: nextSeed,
      genreWeights: dna.genreWeights,
      sliders: dna.sliders,
      bpmOverride: dna.bpmOverride,
      keyRootOverride: dna.keyRootOverride,
      scaleOverride: dna.scaleOverride,
      detuneCentsOverride: dna.detuneCentsOverride,
      swingOverride: dna.swingOverride,
    }).project;
    onCommitProject(generated, 'apply_reference_dna');
    setDnaAppliedMsg(
      `สร้างบีทใหม่จาก DNA ค่าประมาณ (${dna.bpmOverride} BPM • ${dna.keyRootOverride} ${dna.scaleOverride} • ${dna.detuneCentsOverride}c) โดยแต่งทำนองใหม่ทั้งหมด`,
    );
  }, [refAnalysis, onCommitProject]);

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

  const formatEarRatingsText = useCallback(() => {
    const lines = [
      `Y2K BeatStation — แบบประเมินหูคน 12 เทมเพลต (EAR-01)`,
      `วันที่: ${new Date().toISOString()}`,
      '',
    ];
    for (const tpl of SONG_TEMPLATES) {
      const r = earRatings[tpl.id] ?? emptyEarRating();
      const scoreSummary = EAR_CATEGORIES.map((c) => `${c.label}:${r.scores[c.key] || '-'}`).join(' | ');
      lines.push(`${tpl.id} ${tpl.name} (${tpl.bpm} BPM, ${tpl.keyRoot} ${tpl.scale}): ${scoreSummary}`);
      if (r.comment.trim()) {
        lines.push(`   คอมเมนต์: ${r.comment.trim()}`);
      }
    }
    return lines.join('\n');
  }, [earRatings]);

  const copyEarRatingsText = useCallback(async () => {
    const text = formatEarRatingsText();
    try {
      await navigator.clipboard.writeText(text);
      setEarCopyStatus('คัดลอกผลประเมินเป็นข้อความแล้ว');
    } catch {
      setEarCopyStatus('คัดลอกไม่สำเร็จ (ใช้ปุ่มส่งออก JSON ได้เลย)');
    }
  }, [formatEarRatingsText]);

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

      {/* ANA-01..07: Local Reference Analyzer (Web Worker, zero network, always labeled "ค่าประมาณ") */}
      <section className="yk-surface" aria-label="วิเคราะห์เพลงอ้างอิงในเครื่อง">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <strong style={{ fontSize: 15 }}>Reference Analyzer (Worker ในเครื่อง 100%)</strong>
          <span
            data-testid="analyzer-estimate-badge"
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

        <p style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--ink-700)' }}>
          ไฟล์เสียงถูกวิเคราะห์ใน Web Worker บนอุปกรณ์นี้เท่านั้น ไม่มีการอัปโหลดออกเครือข่าย — ใช้เพื่อดูแนวทาง BPM, คีย์, จูน และสมดุลย่านความถี่ (ไม่คัดลอกทำนอง)
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 8 }}>
          <input
            type="file"
            accept="audio/*"
            aria-label="เลือกไฟล์เสียงอ้างอิง"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleReferenceFileSelect(f);
            }}
          />
          <Button
            data-testid="analyze-current-btn"
            color="pueak"
            state={refAnalyzing ? 'loading' : 'default'}
            onClick={() => void handleAnalyzeCurrentBeat()}
          >
            {refAnalyzing ? 'กำลังวิเคราะห์ใน Worker...' : 'วิเคราะห์บีทปัจจุบัน'}
          </Button>
        </div>

        {refFileName && (
          <div className="mono" style={{ fontSize: 12, marginBottom: 6, color: 'var(--ink-700)' }}>
            แหล่งวิเคราะห์: {refFileName}
          </div>
        )}
        {refError && (
          <div className="yk-band" role="alert" style={{ borderColor: 'var(--lc-daeng-deep)', fontSize: 13 }}>
            {refError}
          </div>
        )}

        {refAnalysis && (
          <div data-testid="analyzer-results" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
            <div className="yk-band" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
              <div>
                <div style={{ fontSize: 11, color: 'var(--ink-700)' }}>BPM (ค่าประมาณ)</div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>{refAnalysis.bpm} BPM</div>
                <div className="mono" style={{ fontSize: 11 }}>
                  Half {refAnalysis.halfTimeBpm} • Double {refAnalysis.doubleTimeBpm} • ความมั่นใจ {Math.round(refAnalysis.bpmConfidence * 100)}%
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--ink-700)' }}>Tuning Offset</div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
                  {refAnalysis.tuningCents >= 0 ? `+${refAnalysis.tuningCents}c` : `${refAnalysis.tuningCents}c`}
                </div>
                <div className="mono" style={{ fontSize: 11 }}>
                  Swing ~{refAnalysis.swingPercent}% • Width {Math.round(refAnalysis.stereoWidth * 100)}%
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--ink-700)' }}>คีย์ 3 อันดับแรก</div>
                {refAnalysis.keyCandidates.map((kc, i) => (
                  <div key={`${kc.root}_${kc.scale}_${i}`} className="mono" style={{ fontSize: 12 }}>
                    {i + 1}. {kc.root} {kc.scale} ({kc.score.toFixed(2)})
                  </div>
                ))}
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--ink-700)' }}>Loudness &amp; 5-Band</div>
                <div className="mono" style={{ fontSize: 12 }}>
                  {refAnalysis.lufsIntegrated} LUFS • {refAnalysis.truePeakDbtp} dBTP
                </div>
                <div className="mono" style={{ fontSize: 11 }}>
                  Sub {refAnalysis.bandBalance.sub} | Low {refAnalysis.bandBalance.low} | Mid {refAnalysis.bandBalance.mid} | Hi {refAnalysis.bandBalance.highMid} | Air {refAnalysis.bandBalance.air} dB
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <Button data-testid="apply-dna-btn" color="bua" onClick={handleApplyDnaToNewBeat}>
                ใช้ DNA กับบีทใหม่ (แต่งทำนองใหม่ทั้งหมด)
              </Button>
              <span className="mono" style={{ fontSize: 11, color: 'var(--ink-700)' }}>
                วิเคราะห์เสร็จใน {refAnalysis.elapsedMs} ms • {refAnalysis.sections.length} ท่อน
              </span>
            </div>

            {dnaAppliedMsg && (
              <div className="yk-band" role="status" style={{ fontSize: 12 }}>
                {dnaAppliedMsg}
              </div>
            )}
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
              ให้คะแนน 1–5 ครบ 6 หมวด (กลอง, เบส, คอร์ด, ลีด, มิกซ์, ตรงแนว) พร้อมคอมเมนต์และคัดลอกผลได้ทันที
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <Button data-testid="ear-copy-text-btn" color="chayen" onClick={() => void copyEarRatingsText()}>
              คัดลอกผลเป็นข้อความ
            </Button>
            <Button color="mint" onClick={exportEarRatings}>
              ส่งออก JSON
            </Button>
          </div>
        </div>
        {earCopyStatus && (
          <div className="yk-band" role="status" style={{ marginBottom: 8, fontSize: 12 }}>
            {earCopyStatus}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {SONG_TEMPLATES.map((tpl) => {
            const cur = earRatings[tpl.id] ?? emptyEarRating();
            const isOpen = expandedEarTpl === tpl.id;
            const ratedCount = EAR_CATEGORIES.filter((c) => cur.scores[c.key] > 0).length;
            const avg =
              ratedCount > 0
                ? (
                    EAR_CATEGORIES.reduce((acc, c) => acc + cur.scores[c.key], 0) / ratedCount
                  ).toFixed(1)
                : '–';
            return (
              <div
                key={tpl.id}
                className="yk-band"
                style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Button color="bua" onClick={() => onLoadTemplateAndPlay(tpl.id)} style={{ padding: '0 10px' }}>
                      <IconPlay size={14} />
                      <span className="mono">{tpl.id}</span>
                    </Button>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{tpl.name} ({tpl.nameTh})</div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--ink-700)' }}>
                        {tpl.bpm} BPM • {tpl.keyRoot} {tpl.scale} • {tpl.detuneCents}c • เฉลี่ย {avg}/5
                      </div>
                    </div>
                  </div>
                  <Button
                    pill
                    color={isOpen ? 'anchan' : undefined}
                    onClick={() => setExpandedEarTpl(isOpen ? null : tpl.id)}
                  >
                    {isOpen ? 'ซ่อนคะแนน' : `ให้คะแนน (${ratedCount}/6)`}
                  </Button>
                </div>

                {isOpen && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 4 }}>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))',
                        gap: 6,
                      }}
                    >
                      {EAR_CATEGORIES.map((cat) => (
                        <div
                          key={cat.key}
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 4,
                            padding: '4px 6px',
                            borderRadius: 'var(--radius-sm)',
                            backgroundColor: 'var(--kati-50)',
                            border: '1px solid var(--kati-200)',
                          }}
                        >
                          <span style={{ fontSize: 12, fontWeight: 700, minWidth: 44 }}>{cat.label}</span>
                          <div style={{ display: 'flex', gap: 2 }}>
                            {[1, 2, 3, 4, 5].map((sc) => (
                              <Button
                                key={sc}
                                pill
                                aria-label={`${tpl.id} ${cat.label} ${sc} คะแนน`}
                                color={cur.scores[cat.key] === sc ? 'chayen' : undefined}
                                onClick={() =>
                                  setEarRatings((prev) => ({
                                    ...prev,
                                    [tpl.id]: {
                                      ...cur,
                                      scores: { ...cur.scores, [cat.key]: sc },
                                    },
                                  }))
                                }
                                style={{ minWidth: 44, minHeight: 44, padding: 0, fontSize: 12 }}
                              >
                                {sc}
                              </Button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    <input
                      type="text"
                      aria-label={`คอมเมนต์สำหรับ ${tpl.id}`}
                      placeholder="จดจุดที่อยากปรับ เช่น กิ๊กเบาไป สตริงส์ชัดดี ฮุคเปิดสวย..."
                      value={cur.comment}
                      onChange={(e) =>
                        setEarRatings((prev) => ({
                          ...prev,
                          [tpl.id]: { ...cur, comment: e.target.value },
                        }))
                      }
                      style={{
                        width: '100%',
                        minHeight: 44,
                        padding: '0 10px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1.5px solid var(--kati-200)',
                        backgroundColor: 'var(--kati-50)',
                        color: 'var(--ink-900)',
                        fontFamily: 'var(--font-sans)',
                        fontSize: 13,
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

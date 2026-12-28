import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectV1 } from '@y2k/contracts';
import {
  estimateExportSizeBytes,
  formatKeyAscii,
  sanitizeAsciiToken,
  type ExportPackId,
} from '@y2k/exporter';
import { BottomSheet, Button } from '@y2k/ui-kit';
import { liveAudioEngine } from '../audio/live-engine.js';
import {
  encodeProjectShareFragment,
  exportProjectJson,
  exportProjectPack,
  importProjectJson,
  importProjectPack,
  projectDb,
  type StoredSnapshot,
  type UserSampleAsset,
} from '../state/project-store.js';

export interface ExportSheetProps {
  readonly open: boolean;
  readonly project: ProjectV1;
  readonly userSamples: readonly UserSampleAsset[];
  readonly snapshots: readonly StoredSnapshot[];
  readonly autosaveStatus: string;
  readonly onClose: () => void;
  readonly onImportProject: (project: ProjectV1, samples?: UserSampleAsset[]) => void;
  readonly onRestoreSnapshot: (project: ProjectV1, name: string) => void;
  readonly onSnapshotsUpdated: (snaps: StoredSnapshot[]) => void;
  readonly onStatusMessage: (msg: string) => void;
}

const PACK_OPTIONS: ReadonlyArray<{
  readonly id: ExportPackId;
  readonly labelTh: string;
  readonly descTh: string;
}> = [
  {
    id: 'bandlab_vocal_ready',
    labelTh: 'BandLab Vocal-Ready (ค่าเริ่มต้นมือถือ)',
    descTh: '8 stem รวมกลุ่ม Wet 16/44.1 + Instrumental + MIDI + ใบสรุป (เหลือ 8 แทร็กอัดร้อง)',
  },
  {
    id: 'two_track',
    labelTh: 'Two-Track Instrumental',
    descTh: 'ไฟล์ Instrumental เดี่ยว + Production_Sheet.html',
  },
  {
    id: 'pro_stems',
    labelTh: 'Pro Stems (ค่าเริ่มต้นเดสก์ท็อป)',
    descTh: '16 Wet + 16 Dry 24/48 + Master 24/16 + MIDI + ใบสรุป',
  },
  {
    id: 'midi_only',
    labelTh: 'MIDI Only',
    descTh: '00_Full_Arrangement.mid + แยก 16 แทร็ก (พร้อม RPN 0,1) + ใบสรุป',
  },
  {
    id: 'section_loops',
    labelTh: 'Section Loops',
    descTh: 'ตัดลูปตามท่อน 4/8 ห้องลงจังหวะพอดี + MIDI + ใบสรุป',
  },
  {
    id: 'custom',
    labelTh: 'Custom (เลือกเอง)',
    descTh: '16 Wet + MIDI + ใบสรุป ตามค่า Sample Rate / Bit Depth ที่เลือก',
  },
];

function formatBytesMb(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * EXP-01..08, MID-01..04, SHT-01..03, PRJ-02..04:
 * Streaming Export Suite & Project Backup Sheet.
 */
export function ExportSheet({
  open,
  project,
  userSamples,
  snapshots,
  autosaveStatus,
  onClose,
  onImportProject,
  onRestoreSnapshot,
  onSnapshotsUpdated,
  onStatusMessage,
}: ExportSheetProps) {
  const isMobileDefault = typeof window !== 'undefined' && window.innerWidth < 900;
  const [pack, setPack] = useState<ExportPackId>(isMobileDefault ? 'bandlab_vocal_ready' : 'pro_stems');
  const [sampleRate, setSampleRate] = useState<44100 | 48000>(isMobileDefault ? 44100 : 48000);
  const [bitDepth, setBitDepth] = useState<16 | 24>(isMobileDefault ? 16 : 24);
  const [monoEligible, setMonoEligible] = useState(true);
  const [forceZeroDetune, setForceZeroDetune] = useState(false);
  const [track16Group, setTrack16Group] = useState(7);
  const [freeQuotaBytes, setFreeQuotaBytes] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<{ phase: string; percent: number } | null>(null);
  const [exportReport, setExportReport] = useState<string | null>(null);
  const [snapshotName, setSnapshotName] = useState('');

  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    if (!open) return;
    if (navigator.storage?.estimate) {
      void navigator.storage
        .estimate()
        .then((est) => {
          if (typeof est.quota === 'number' && typeof est.usage === 'number') {
            setFreeQuotaBytes(Math.max(0, est.quota - est.usage));
          }
        })
        .catch(() => undefined);
    }
  }, [open]);

  const estimatedBytes = useMemo(
    () =>
      estimateExportSizeBytes(project, {
        pack,
        sampleRate,
        bitDepth,
        monoEligibleStems: monoEligible,
      }),
    [project, pack, sampleRate, bitDepth, monoEligible],
  );

  const handlePackChange = (nextPack: ExportPackId) => {
    setPack(nextPack);
    if (nextPack === 'bandlab_vocal_ready') {
      setSampleRate(44100);
      setBitDepth(16);
    } else if (nextPack === 'pro_stems') {
      setSampleRate(48000);
      setBitDepth(24);
    }
  };

  const handleStartExport = useCallback(
    async (zeroDetuneOverride?: boolean) => {
      setExporting(true);
      setExportReport(null);
      setProgress({ phase: 'กำลังโหลด WASM', percent: 2 });
      const useZero = zeroDetuneOverride ?? forceZeroDetune;
      const detTag = useZero ? '0c' : project.detuneCents >= 0 ? `p${project.detuneCents}c` : `${project.detuneCents}c`;
      const zipFilename = `${sanitizeAsciiToken(project.title)}_${pack}_${project.bpm}bpm_${formatKeyAscii(project.keyRoot, project.scale)}_${detTag}.zip`;

      try {
        const wasmBytes = await liveAudioEngine.loadWasmBytes();
        const worker = new Worker(new URL('../workers/export-worker.ts', import.meta.url), {
          type: 'module',
        });
        workerRef.current = worker;

        await new Promise<void>((resolve, reject) => {
          worker.onmessage = async (ev: MessageEvent) => {
            const data = ev.data as {
              type?: string;
              phase?: string;
              percent?: number;
              file?: Blob;
              opfsFileName?: string | null;
              filename?: string;
              summary?: {
                totalZipBytes: number;
                fileCount: number;
                integratedLufs: number;
                truePeakDbtp: number;
                uniformTrimDb: number;
                nullTestRmsDbfs: number | null;
              };
              message?: string;
            };
            if (data.type === 'progress') {
              setProgress({ phase: data.phase ?? '', percent: data.percent ?? 0 });
            } else if (data.type === 'done' && data.file) {
              worker.terminate();
              workerRef.current = null;
              const dlName = data.filename ?? zipFilename;

              // EXP-02: Prefer showSaveFilePicker if supported, else standard Blob/OPFS File download
              const win = window as Window & {
                showSaveFilePicker?: (opts: {
                  suggestedName: string;
                  types: Array<{ description: string; accept: Record<string, string[]> }>;
                }) => Promise<{
                  createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }>;
                }>;
              };
              let savedViaPicker = false;
              if (win.showSaveFilePicker) {
                try {
                  const fh = await win.showSaveFilePicker({
                    suggestedName: dlName,
                    types: [{ description: 'ZIP64 Archive', accept: { 'application/zip': ['.zip'] } }],
                  });
                  const writable = await fh.createWritable();
                  await writable.write(data.file);
                  await writable.close();
                  savedViaPicker = true;
                } catch {
                  savedViaPicker = false;
                }
              }
              if (!savedViaPicker) {
                const url = URL.createObjectURL(data.file);
                const a = document.createElement('a');
                a.href = url;
                a.download = dlName;
                a.click();
                window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
              }

              // Clean up temporary OPFS file after triggering download (EXP-02)
              if (data.opfsFileName && navigator.storage?.getDirectory) {
                const root = await navigator.storage.getDirectory().catch(() => null);
                if (root) {
                  await root.removeEntry(data.opfsFileName).catch(() => undefined);
                }
              }

              const s = data.summary;
              setExportReport(
                s
                  ? `ส่งออกสำเร็จ: ${dlName} (${s.fileCount} ไฟล์, ${formatBytesMb(s.totalZipBytes)}) • ${s.integratedLufs.toFixed(1)} LUFS / ${s.truePeakDbtp.toFixed(2)} dBTP${s.uniformTrimDb !== 0 ? ` • Trim ${s.uniformTrimDb.toFixed(2)} dB` : ''}${s.nullTestRmsDbfs !== null ? ` • Null ${s.nullTestRmsDbfs.toFixed(1)} dBFS` : ''}`
                  : `ส่งออกสำเร็จ: ${dlName}`,
              );
              resolve();
            } else if (data.type === 'error') {
              worker.terminate();
              workerRef.current = null;
              reject(new Error(data.message ?? 'Export worker failed'));
            }
          };

          worker.postMessage(
            {
              type: 'start',
              wasmBytes,
              project,
              pack,
              sampleRate,
              bitDepth,
              monoEligibleStems: monoEligible,
              forceZeroDetune: useZero,
              track16BandLabGroup: track16Group,
              filename: zipFilename,
            },
            [wasmBytes],
          );
        });
      } catch (err) {
        setExportReport(err instanceof Error ? err.message : 'ส่งออกไม่สำเร็จ');
      } finally {
        setExporting(false);
      }
    },
    [bitDepth, forceZeroDetune, monoEligible, pack, project, sampleRate, track16Group],
  );

  const handleCancelExport = useCallback(() => {
    workerRef.current?.postMessage({ type: 'cancel' });
  }, []);

  return (
    <BottomSheet open={open} title="ส่งออกเสียง (ZIP64) และสำรองโปรเจกต์" initialDetent="full" onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* 6 Export Packs (§10.5, EXP-01..08) */}
        <section className="yk-band" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 15 }}>เลือกแพ็กส่งออก (Export Pack)</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 6 }}>
            {PACK_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`export-pack-${opt.id}`}
                onClick={() => handlePackChange(opt.id)}
                style={{
                  textAlign: 'left',
                  padding: 10,
                  borderRadius: 'var(--radius-sm)',
                  border: `1.5px solid ${pack === opt.id ? 'var(--lc-mint-deep)' : 'var(--kati-200)'}`,
                  backgroundColor: pack === opt.id ? 'var(--lc-mint-fill)' : 'var(--kati-0)',
                  color: pack === opt.id ? 'var(--ink-on-fill)' : 'var(--ink-900)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13 }}>{opt.labelTh}</div>
                <div style={{ fontSize: 11, opacity: 0.85, marginTop: 2 }}>{opt.descTh}</div>
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12 }}>
            <label>
              Sample Rate{' '}
              <select value={sampleRate} onChange={(e) => setSampleRate(Number(e.target.value) as 44100 | 48000)}>
                <option value={44100}>44.1 kHz (Polyphase Sinc)</option>
                <option value={48000}>48.0 kHz (Native)</option>
              </select>
            </label>
            <label>
              Bit Depth{' '}
              <select value={bitDepth} onChange={(e) => setBitDepth(Number(e.target.value) as 16 | 24)}>
                <option value={16}>16-bit (TPDF Dither)</option>
                <option value={24}>24-bit PCM</option>
              </select>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input type="checkbox" checked={monoEligible} onChange={(e) => setMonoEligible(e.target.checked)} />
              <span>บันทึก stem โมโนเป็น Mono (ลดขนาดครึ่งหนึ่ง)</span>
            </label>
            {pack === 'bandlab_vocal_ready' && (
              <label>
                รวม Track 16 ลงกลุ่ม{' '}
                <select value={track16Group} onChange={(e) => setTrack16Group(Number(e.target.value))}>
                  <option value={0}>01 Kick</option>
                  <option value={1}>02 Snare+Clap+Rim</option>
                  <option value={2}>03 Hats+Perc</option>
                  <option value={3}>04 Bass</option>
                  <option value={4}>05 Chords</option>
                  <option value={5}>06 Pluck+Arp</option>
                  <option value={6}>07 Lead+Texture</option>
                  <option value={7}>08 Strings+FX</option>
                </select>
              </label>
            )}
          </div>

          {/* EXP-01: Pre-export size & free space */}
          <div className="mono" style={{ fontSize: 12, color: 'var(--ink-700)' }}>
            ขนาดไฟล์โดยประมาณ: <strong>{formatBytesMb(estimatedBytes)}</strong>
            {freeQuotaBytes !== null && <> • พื้นที่ว่างเบราว์เซอร์ ~{formatBytesMb(freeQuotaBytes)}</>}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Button
              data-testid="start-export-btn"
              color="bua"
              state={exporting ? 'loading' : 'default'}
              onClick={() => void handleStartExport(false)}
            >
              {exporting ? 'กำลังเรนเดอร์และแพ็ก ZIP64...' : 'ส่งออกแพ็กนี้ (.zip)'}
            </Button>
            {/* SHT-03: 1-click 0 cents (A440) export when beat is detuned */}
            {project.detuneCents !== 0 && (
              <Button
                color="chayen"
                disabled={exporting}
                onClick={() => {
                  setForceZeroDetune(true);
                  void handleStartExport(true);
                }}
              >
                ส่งออกเวอร์ชัน 0c (A440 สำหรับอัดร้อง)
              </Button>
            )}
            {exporting && (
              <Button color="daeng" onClick={handleCancelExport}>
                ยกเลิก
              </Button>
            )}
          </div>

          {progress && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span>{progress.phase}</span>
                <span className="mono">{progress.percent}%</span>
              </div>
              <div style={{ height: 10, borderRadius: 999, backgroundColor: 'var(--kati-200)', overflow: 'hidden' }}>
                <div style={{ width: `${progress.percent}%`, height: '100%', backgroundColor: 'var(--lc-mint-fill)' }} />
              </div>
            </div>
          )}

          {exportReport && (
            <div data-testid="export-report" className="yk-surface mono" style={{ fontSize: 12 }}>
              {exportReport}
            </div>
          )}
        </section>

        {/* PRJ-02..04: Project Backup, Import & Named Snapshots */}
        <section className="yk-band" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 14 }}>สำรองโปรเจกต์ แชร์ลิงก์ และ Snapshot ({autosaveStatus})</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Button
              color="chayen"
              onClick={() => {
                const blob = new Blob([exportProjectJson(project)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${sanitizeAsciiToken(project.title)}.y2kproj.json`;
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              ส่งออก .y2kproj.json
            </Button>
            <Button
              color="mint"
              onClick={() => {
                void exportProjectPack(project, userSamples).then((zipBytes) => {
                  const blob = new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${sanitizeAsciiToken(project.title)}.y2kpack`;
                  a.click();
                  URL.revokeObjectURL(url);
                });
              }}
            >
              ส่งออก .y2kpack (ZIP รวม sample)
            </Button>
            <Button
              color="anchan"
              onClick={() => {
                void encodeProjectShareFragment(project, userSamples.length > 0)
                  .then((frag) => {
                    const shareUrl = `${window.location.origin}${window.location.pathname}${frag}`;
                    if (navigator.clipboard) void navigator.clipboard.writeText(shareUrl);
                    onStatusMessage(`สร้างลิงก์แชร์แล้ว (${frag.length} ตัวอักษร)`);
                    onClose();
                  })
                  .catch((err: unknown) => {
                    onStatusMessage(err instanceof Error ? err.message : 'ไม่สามารถสร้างลิงก์แชร์ได้');
                  });
              }}
            >
              คัดลอกลิงก์แชร์ (#share)
            </Button>
          </div>

          <label style={{ fontSize: 13 }}>
            นำเข้าไฟล์ .y2kproj.json หรือ .y2kpack{' '}
            <input
              type="file"
              accept=".json,.y2kpack,.zip"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.name.endsWith('.y2kpack') || f.name.endsWith('.zip')) {
                  void f.arrayBuffer().then((ab) => {
                    const unpacked = importProjectPack(new Uint8Array(ab));
                    onImportProject(unpacked.project, unpacked.samples);
                    onClose();
                  });
                } else {
                  void f.text().then((txt) => {
                    onImportProject(importProjectJson(txt));
                    onClose();
                  });
                }
              }}
            />
          </label>

          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              placeholder="เช่น เวอร์ชันก่อนเปลี่ยนฮุค"
              value={snapshotName}
              onChange={(e) => setSnapshotName(e.target.value)}
              style={{ flex: 1 }}
            />
            <Button
              color="bua"
              onClick={() => {
                void projectDb.saveSnapshot(project, snapshotName).then(async () => {
                  setSnapshotName('');
                  onSnapshotsUpdated(await projectDb.listSnapshots(project.id));
                });
              }}
            >
              บันทึก Snapshot
            </Button>
          </div>
          {snapshots.map((sn) => (
            <div key={sn.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span style={{ fontSize: 12 }}>{sn.name}</span>
              <Button onClick={() => onRestoreSnapshot(sn.project, sn.name)} style={{ fontSize: 12 }}>
                กู้คืน
              </Button>
            </div>
          ))}
        </section>
      </div>
    </BottomSheet>
  );
}

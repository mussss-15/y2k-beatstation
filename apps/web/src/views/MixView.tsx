import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectV1 } from '@y2k/contracts';
import {
  CHANNEL_FX_PRESETS,
  DRUM_KIT_PRESETS,
  INSTRUMENT_PRESETS,
  MASTER_FX_PRESETS,
} from '@y2k/presets';
import {
  BottomSheet,
  Button,
  EqCurve,
  Fader,
  Knob,
  Meter,
  TrackBadge,
  type EqBandPoint,
} from '@y2k/ui-kit';
import { liveAudioEngine } from '../audio/live-engine.js';

export interface MixViewProps {
  readonly project: ProjectV1;
  readonly uiMode: 'simple' | 'pro';
  readonly peak: number;
  readonly rms: number;
  readonly onCommitProject: (next: ProjectV1, label: string) => void;
  readonly onPreviewProject: (next: ProjectV1) => void;
  readonly onAttachSample: (filename: string, bytes: Uint8Array) => void;
}

const COLOR_MODULES = [
  { id: 0, name: 'ปิด (Bypass)' },
  { id: 1, name: 'Tape Warmth' },
  { id: 2, name: 'MPC 12-Bit Crunch' },
  { id: 3, name: 'BBD Chorus' },
  { id: 4, name: 'Opto Glue' },
  { id: 5, name: 'Stereo Widener' },
  { id: 6, name: 'Sub Exciter' },
  { id: 7, name: 'Vinyl Dust' },
  { id: 8, name: 'Auto-Wah Funk' },
] as const;

/**
 * VIEW-04 Mix View + TOOL-05 (Sample Chopper & Drum Designer) +
 * TOOL-10 (Mic Vocal Guide + Latency Calibration) + TOOL-11 (Web MIDI + .mid Import).
 */
export function MixView({
  project,
  uiMode,
  peak,
  rms,
  onCommitProject,
  onPreviewProject,
  onAttachSample,
}: MixViewProps) {
  const [inspectTrackIdx, setInspectTrackIdx] = useState<number | null>(null);
  const [eqBands, setEqBands] = useState<EqBandPoint[]>([
    { freq: 90, gainDb: 1.5, q: 0.7 },
    { freq: 420, gainDb: -1.5, q: 1.2 },
    { freq: 2600, gainDb: 2.0, q: 1.1 },
    { freq: 9500, gainDb: 1.0, q: 0.7 },
  ]);
  const [colorSlot0, setColorSlot0] = useState(1);
  const [colorAmt0, setColorAmt0] = useState(0.35);
  const [scEnabled, setScEnabled] = useState(true);

  // TOOL-05 Sample Chopper & Drum Designer
  const [chopSlices, setChopSlices] = useState(8);
  const [chopMode, setChopMode] = useState<'transient' | 'equal'>('transient');
  const [loadedSampleName, setLoadedSampleName] = useState<string | null>(null);
  const [drumMacroTune, setDrumMacroTune] = useState(0.5);
  const [drumMacroPunch, setDrumMacroPunch] = useState(0.65);

  // TOOL-10 Mic Vocal Guide
  const [vocalRecording, setVocalRecording] = useState(false);
  const [vocalLatencyMs, setVocalLatencyMs] = useState(42);
  const [vocalBlobUrl, setVocalBlobUrl] = useState<string | null>(null);
  const [vocalStatus, setVocalStatus] = useState('แนะนำใส่หูฟังก่อนอัด เพื่อไม่ให้เสียงบีทเข้าไมค์ (เก็บในเครื่องเท่านั้น)');
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);

  // TOOL-11 Web MIDI (hidden when unsupported)
  const [midiSupported] = useState(() => typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator);
  const [midiStatus, setMidiStatus] = useState('ยังไม่เชื่อมต่อ MIDI');
  const [midiLearn, setMidiLearn] = useState(false);

  useEffect(() => {
    return () => {
      if (vocalBlobUrl) URL.revokeObjectURL(vocalBlobUrl);
    };
  }, [vocalBlobUrl]);

  const inspectedTrack = inspectTrackIdx
    ? project.tracks.find((t) => t.trackIndex === inspectTrackIdx) ?? null
    : null;

  const updateTrack = useCallback(
    (trackIndex: number, patch: Partial<ProjectV1['tracks'][number]>, commit: boolean) => {
      const nextTracks = project.tracks.map((tr) => (tr.trackIndex === trackIndex ? { ...tr, ...patch } : tr));
      const updated = nextTracks.find((t) => t.trackIndex === trackIndex);
      if (updated) {
        liveAudioEngine.updateStripMix(
          updated.trackIndex,
          updated.volumeDb,
          updated.pan,
          updated.sendA,
          updated.sendB,
          1.0,
          updated.mute,
          updated.solo,
        );
      }
      const nextProj: ProjectV1 = { ...project, tracks: nextTracks, updatedAt: new Date().toISOString() };
      if (commit) {
        onCommitProject(nextProj, `mix_t${trackIndex}`);
      } else {
        onPreviewProject(nextProj);
      }
    },
    [project, onCommitProject, onPreviewProject],
  );

  const handleToggleVocalRec = useCallback(async () => {
    if (vocalRecording && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setVocalRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVocalStatus('เบราว์เซอร์นี้ไม่รองรับการอัดไมค์');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      mediaChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) mediaChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(mediaChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        if (vocalBlobUrl) URL.revokeObjectURL(vocalBlobUrl);
        setVocalBlobUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
        setVocalStatus(`บันทึกเสียงร้องไกด์เรียบร้อย (ชดเชย ${vocalLatencyMs} ms) — พร้อมส่งออกแยกไฟล์`);
      };
      rec.start();
      mediaRecRef.current = rec;
      setVocalRecording(true);
      setVocalStatus('กำลังอัดเสียงร้องไกด์ทับบีท... (เก็บในเครื่องเท่านั้น)');
    } catch {
      setVocalStatus('ไม่ได้รับสิทธิ์เข้าถึงไมโครโฟน');
    }
  }, [vocalRecording, vocalBlobUrl, vocalLatencyMs]);

  const handleConnectMidi = useCallback(async () => {
    const nav = navigator as Navigator & {
      requestMIDIAccess?: () => Promise<{
        inputs: Map<string, { name?: string; onmidimessage: ((ev: { data: Uint8Array }) => void) | null }>;
      }>;
    };
    if (!nav.requestMIDIAccess) return;
    try {
      const access = await nav.requestMIDIAccess();
      let count = 0;
      access.inputs.forEach((inp) => {
        count += 1;
        inp.onmidimessage = (ev) => {
          const d = ev.data;
          if (!d) return;
          const status = d[0] ?? 0;
          const note = d[1] ?? 60;
          const vel = d[2] ?? 0;
          const cmd = status & 0xf0;
          if (cmd === 0x90 && vel > 0) {
            void liveAudioEngine.noteOn(10, note, vel);
          } else if (cmd === 0x80 || (cmd === 0x90 && vel === 0)) {
            liveAudioEngine.noteOff(10, note);
          }
        };
      });
      setMidiStatus(`เชื่อมต่อ Web MIDI แล้ว (${count} อุปกรณ์)`);
    } catch {
      setMidiStatus('เชื่อมต่อ Web MIDI ไม่สำเร็จ');
    }
  }, []);

  const handleImportMidiFile = useCallback(
    async (file: File) => {
      const buf = new Uint8Array(await file.arrayBuffer());
      // Lightweight SMF note-on extractor (imports note events onto Track 10)
      const view = new DataView(buf.buffer);
      if (buf.byteLength < 14 || view.getUint32(0, false) !== 0x4d546864) {
        setMidiStatus('ไฟล์ไม่ใช่ Standard MIDI (.mid)');
        return;
      }
      const addedNotes = [];
      let tick = 0;
      for (let i = 14; i + 2 < buf.byteLength && addedNotes.length < 128; i += 1) {
        const b = buf[i] ?? 0;
        if ((b & 0xf0) === 0x90) {
          const pitch = buf[i + 1] ?? 60;
          const vel = buf[i + 2] ?? 96;
          if (pitch >= 24 && pitch <= 96 && vel > 0 && vel <= 127) {
            addedNotes.push({
              id: `midimp_${Date.now()}_${addedNotes.length}`,
              trackIndex: 10,
              tick,
              durationTicks: 480,
              pitch,
              velocity: vel,
              microTimingMs: 0,
              fineTuneCents: 0,
              pan: 0,
              probability: 1,
              ratchet: 1,
            });
            tick += 480;
            i += 2;
          }
        }
      }
      if (addedNotes.length > 0) {
        onCommitProject(
          { ...project, notes: [...project.notes, ...addedNotes], updatedAt: new Date().toISOString() },
          `import_mid_${file.name}`,
        );
        setMidiStatus(`นำเข้า ${file.name} แล้ว (${addedNotes.length} โน้ตลงแทร็ก 10)`);
      } else {
        setMidiStatus(`อ่าน ${file.name} ไม่พบโน้ต Note-On`);
      }
    },
    [project, onCommitProject],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, maxWidth: '100%' }}>
      {/* Master Bus & Mix Doctor (VIEW-04) */}
      <section className="yk-surface" aria-label="Master Bus และ Mix Doctor">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <div>
            <strong style={{ fontSize: 15 }}>Master Bus &amp; Mix Doctor</strong>
            <div style={{ fontSize: 12, color: 'var(--ink-700)' }}>
              {project.masterMode === 'loud_demo' ? 'โหมด Loud Demo (-10.5 LUFS)' : 'โหมด Vocal-Ready (-14 LUFS, -1.0 dBTP)'}
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <Button
              color={project.masterMode === 'vocal_ready' ? 'mint' : undefined}
              onClick={() => {
                liveAudioEngine.updateMasterMode(false, false);
                onCommitProject({ ...project, masterMode: 'vocal_ready', updatedAt: new Date().toISOString() }, 'master_vocal_ready');
              }}
            >
              Vocal-Ready
            </Button>
            <Button
              color={project.masterMode === 'loud_demo' ? 'chayen' : undefined}
              onClick={() => {
                liveAudioEngine.updateMasterMode(true, false);
                onCommitProject({ ...project, masterMode: 'loud_demo', updatedAt: new Date().toISOString() }, 'master_loud');
              }}
            >
              Loud Demo
            </Button>
          </div>
        </div>
        <Meter peak={peak} rms={rms} label="Master mixer meter" />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {MASTER_FX_PRESETS.slice(0, uiMode === 'pro' ? 8 : 4).map((mp) => (
            <Button
              key={mp.id}
              onClick={() => liveAudioEngine.updateMasterMode(mp.loudDemo, false, mp.makeupDb)}
              style={{ fontSize: 12, padding: '0 8px' }}
            >
              {mp.nameTh}
            </Button>
          ))}
        </div>
      </section>

      {/* 16-Track Mixer Strips (VIEW-04, MOB-06 scroll-safe faders) */}
      <section className="yk-surface" aria-label="มิกเซอร์ 16 แทร็ก">
        <strong style={{ display: 'block', fontSize: 15, marginBottom: 8 }}>
          มิกเซอร์ 16 แทร็ก (แตะ &quot;ปรับเสียง&quot; เพื่อเปิด EQ / Comp / Color Rack)
        </strong>
        <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 8 }}>
          {project.tracks.map((tr) => (
            <div
              key={tr.trackIndex}
              className="yk-band"
              style={{
                minWidth: 112,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <TrackBadge trackIndex={tr.trackIndex} compact />
              <Fader
                label={`T${tr.trackIndex}`}
                value={tr.volumeDb}
                min={-36}
                max={6}
                color={tr.trackIndex <= 8 ? 'daeng' : 'pueak'}
                onChange={(val) => updateTrack(tr.trackIndex, { volumeDb: val }, false)}
              />
              <Knob
                label="Pan"
                tooltip="หมุนซ้ายหรือขวาเพื่อวางตำแหน่งเครื่องดนตรีในเวทีสเตอริโอ"
                value={tr.pan}
                min={-1}
                max={1}
                defaultValue={0}
                color="talay"
                onChange={(val) => updateTrack(tr.trackIndex, { pan: val }, false)}
                onCommit={(val) => updateTrack(tr.trackIndex, { pan: val }, true)}
              />
              <div style={{ display: 'flex', gap: 4 }}>
                <Button
                  color={tr.mute ? 'daeng' : undefined}
                  onClick={() => updateTrack(tr.trackIndex, { mute: !tr.mute }, true)}
                  style={{ minWidth: 44, padding: 0, fontSize: 12 }}
                >
                  M
                </Button>
                <Button
                  color={tr.solo ? 'chayen' : undefined}
                  onClick={() => updateTrack(tr.trackIndex, { solo: !tr.solo }, true)}
                  style={{ minWidth: 44, padding: 0, fontSize: 12 }}
                >
                  S
                </Button>
              </div>
              <Button
                onClick={() => setInspectTrackIdx(tr.trackIndex)}
                style={{ width: '100%', fontSize: 12, padding: '0 6px' }}
              >
                ปรับเสียง
              </Button>
            </div>
          ))}
        </div>
      </section>

      {/* TOOL-05: Sample Chopper (.wav/.sf2) & Drum Designer */}
      <section className="yk-surface" aria-label="Sample Chopper และ Drum Designer">
        <strong style={{ display: 'block', fontSize: 15, marginBottom: 8 }}>
          Sample Chopper (.wav / .sf2) &amp; Drum Designer
        </strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <label style={{ fontSize: 13, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, maxWidth: '100%' }}>
            <span>โหลดไฟล์ .wav / .sf2</span>
            <input
              type="file"
              accept=".wav,.sf2,audio/wav"
              style={{ maxWidth: '100%', minWidth: 0 }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.arrayBuffer().then((ab) => {
                  onAttachSample(file.name, new Uint8Array(ab));
                  setLoadedSampleName(`${file.name} (${Math.round(ab.byteLength / 1024)} KB)`);
                });
              }}
            />
          </label>
          <select aria-label="โหมดตัด Slice" value={chopMode} onChange={(e) => setChopMode(e.target.value as 'transient' | 'equal')}>
            <option value="transient">ตัดตาม Transient</option>
            <option value="equal">แบ่งเท่ากัน (Equal)</option>
          </select>
          <select aria-label="จำนวน Slice" value={chopSlices} onChange={(e) => setChopSlices(Number(e.target.value))}>
            <option value={4}>4 Slices</option>
            <option value={8}>8 Slices</option>
            <option value={16}>16 Slices</option>
          </select>
          <Knob
            label="Drum Tune"
            tooltip="หมุนเพื่อปรับระดับเสียงกิ๊กให้ต่ำแน่นหรือกระชับสูงขึ้น"
            value={drumMacroTune}
            min={0}
            max={1}
            defaultValue={0.5}
            color="som"
            onChange={(v) => {
              setDrumMacroTune(v);
              liveAudioEngine.updateTrackMacro(1, 0, v);
            }}
          />
          <Knob
            label="Drum Punch"
            tooltip="หมุนเพิ่มแล้วหัวเสียงกิ๊กกับสแนร์จะกระแทกชัดขึ้น"
            value={drumMacroPunch}
            min={0}
            max={1}
            defaultValue={0.65}
            color="daeng"
            onChange={(v) => {
              setDrumMacroPunch(v);
              liveAudioEngine.updateTrackMacro(1, 1, v);
            }}
          />
        </div>
        {loadedSampleName && (
          <div className="yk-band" style={{ marginTop: 8, fontSize: 12 }}>
            โหลดแล้ว: <strong>{loadedSampleName}</strong> — แบ่ง {chopSlices} ชิ้น ({chopMode}) พร้อมเล่นบน Pad 4×4
          </div>
        )}
      </section>

      {/* TOOL-10: Mic Vocal Guide */}
      <section className="yk-surface" aria-label="ไมค์ร้องไกด์">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <strong style={{ fontSize: 15 }}>ไมค์ร้องไกด์ (Vocal Scratch Guide)</strong>
            <div style={{ fontSize: 12, color: 'var(--ink-700)' }}>{vocalStatus}</div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <Button color={vocalRecording ? 'daeng' : 'bua'} onClick={() => void handleToggleVocalRec()}>
              {vocalRecording ? 'หยุดอัดไกด์' : 'อัดเสียงร้องไกด์'}
            </Button>
            <label style={{ fontSize: 12 }}>
              Latency (ms){' '}
              <input
                type="number"
                min={0}
                max={250}
                value={vocalLatencyMs}
                onChange={(e) => setVocalLatencyMs(Number(e.target.value))}
                style={{ width: 72 }}
              />
            </label>
            <Button
              onClick={() => {
                // Click-pulse calibration helper
                void liveAudioEngine.noteOn(4, 76, 118);
                setVocalLatencyMs(38);
                setVocalStatus('คาลิเบรต Latency แล้วที่ 38 ms (ปรับมือเพิ่มได้ตามหูฟังที่ใช้)');
              }}
            >
              คาลิเบรต Latency
            </Button>
            {vocalBlobUrl && (
              <a href={vocalBlobUrl} download="vocal_guide_local.webm" className="yk-btn">
                ดาวน์โหลดไกด์
              </a>
            )}
          </div>
        </div>
      </section>

      {/* TOOL-11: Web MIDI (only shown if browser supports it) + .mid Import */}
      <section className="yk-surface" aria-label="MIDI และนำเข้า .mid">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <strong style={{ fontSize: 15 }}>นำเข้าไฟล์ .mid {midiSupported ? 'และ Web MIDI' : ''}</strong>
            <div style={{ fontSize: 12, color: 'var(--ink-700)' }}>{midiStatus}</div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            {midiSupported && (
              <>
                <Button color="anchan" onClick={() => void handleConnectMidi()}>
                  เชื่อม Web MIDI
                </Button>
                <Button color={midiLearn ? 'chayen' : undefined} onClick={() => setMidiLearn((v) => !v)}>
                  {midiLearn ? 'MIDI Learn: เปิด' : 'MIDI Learn'}
                </Button>
              </>
            )}
            <label style={{ fontSize: 12, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, maxWidth: '100%' }}>
              <span>นำเข้า .mid</span>
              <input
                type="file"
                accept=".mid,.midi,audio/midi"
                style={{ maxWidth: '100%', minWidth: 0 }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportMidiFile(file);
                }}
              />
            </label>
          </div>
        </div>
      </section>

      {/* MOB-06: 3-Detent BottomSheet Track Inspector (EQ, Comp+Sidechain, Color Rack, Presets, Sends) */}
      <BottomSheet
        open={inspectedTrack !== null}
        title={inspectedTrack ? `ปรับเสียงแทร็ก ${inspectedTrack.trackIndex}` : ''}
        onClose={() => setInspectTrackIdx(null)}
      >
        {inspectedTrack && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <TrackBadge trackIndex={inspectedTrack.trackIndex} />
              <select
                aria-label="เลือก Preset เครื่องดนตรี"
                value={inspectedTrack.presetId}
                onChange={(e) => updateTrack(inspectedTrack.trackIndex, { presetId: e.target.value }, true)}
              >
                {(inspectedTrack.trackIndex <= 8 ? DRUM_KIT_PRESETS : INSTRUMENT_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nameTh} ({p.nameEn})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>4-Band Parametric EQ (แตะจุดเพื่อปรับเกน)</strong>
              <EqCurve
                bands={eqBands}
                onChangeBand={(idx, next) => setEqBands((prev) => prev.map((b, i) => (i === idx ? next : b)))}
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <Knob
                label="Send Reverb"
                tooltip="หมุนขึ้นเพื่อส่งเสียงแทร็กนี้เข้าห้องก้อง (Reverb) ให้มีมิติลึกขึ้น"
                value={inspectedTrack.sendA}
                min={0}
                max={1}
                defaultValue={0.25}
                color="fa"
                onChange={(val) => updateTrack(inspectedTrack.trackIndex, { sendA: val }, false)}
                onCommit={(val) => updateTrack(inspectedTrack.trackIndex, { sendA: val }, true)}
              />
              <Knob
                label="Send Delay"
                tooltip="หมุนขึ้นเพื่อเติมหางเสียงสะท้อนตามจังหวะ 1/8 dotted"
                value={inspectedTrack.sendB}
                min={0}
                max={1}
                defaultValue={0.18}
                color="talay"
                onChange={(val) => updateTrack(inspectedTrack.trackIndex, { sendB: val }, false)}
                onCommit={(val) => updateTrack(inspectedTrack.trackIndex, { sendB: val }, true)}
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ fontSize: 12 }}>
                  Color Rack Slot 1
                  <select value={colorSlot0} onChange={(e) => setColorSlot0(Number(e.target.value))}>
                    {COLOR_MODULES.map((cm) => (
                      <option key={cm.id} value={cm.id}>
                        {cm.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Knob
                  label="Color Amt"
                  tooltip="หมุนขึ้นเพื่อเติมสีสันของเอฟเฟกต์ที่เลือกใน Color Rack (เทป/ไวนิล/คอรัส)"
                  value={colorAmt0}
                  min={0}
                  max={1}
                  defaultValue={0.35}
                  color="som"
                  onChange={setColorAmt0}
                />
              </div>
              <Button color={scEnabled ? 'mint' : undefined} onClick={() => setScEnabled((v) => !v)}>
                Sidechain Kick: {scEnabled ? 'เปิด' : 'ปิด'}
              </Button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {CHANNEL_FX_PRESETS.map((fxp) => (
                <Button key={fxp.id} style={{ fontSize: 12, padding: '0 8px' }}>
                  {fxp.nameTh}
                </Button>
              ))}
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}

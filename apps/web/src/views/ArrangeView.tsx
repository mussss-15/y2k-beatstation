import { useCallback, useState } from 'react';
import type { NoteEvent, ProjectV1, Section as SectionBlock } from '@y2k/contracts';
import { TICKS_PER_BAR } from '@y2k/music-engine';
import { Button, Knob, TrackBadge, type LukchupColorKey } from '@y2k/ui-kit';
import { liveAudioEngine } from '../audio/live-engine.js';

const PERF_FX_BUTTONS: ReadonlyArray<{
  readonly id: 'stutter' | 'tape_stop' | 'filter_sweep' | 'half_time' | 'reverse' | 'vinyl_brake';
  readonly labelTh: string;
  readonly color: LukchupColorKey;
}> = [
  { id: 'stutter', labelTh: 'Stutter สะดุด', color: 'daeng' },
  { id: 'tape_stop', labelTh: 'Tape-Stop', color: 'som' },
  { id: 'filter_sweep', labelTh: 'Filter Sweep', color: 'chayen' },
  { id: 'half_time', labelTh: 'Half-Time', color: 'anchan' },
  { id: 'reverse', labelTh: 'Reverse ย้อนกลับ', color: 'pueak' },
  { id: 'vinyl_brake', labelTh: 'Vinyl Brake', color: 'bua' },
];

const PROJECT_MACRO_NAMES = [
  'Warmth',
  'Air',
  'Punch',
  'Space',
  'Swing',
  'Glide',
  'Lo-Fi',
  'Width',
] as const;

export interface ArrangeViewProps {
  readonly project: ProjectV1;
  readonly uiMode: 'simple' | 'pro';
  readonly onCommitProject: (next: ProjectV1, label: string) => void;
}

/**
 * VIEW-02 Arrange View + TOOL-06 (Automation Lane & 8 Macros + Live Record),
 * TOOL-07 (Hold Performance FX + Stamp to Timeline), TOOL-08 (Freeze/Bounce/Resample to Track 16).
 */
export function ArrangeView({ project, uiMode, onCommitProject }: ArrangeViewProps) {
  const [loopStartBar, setLoopStartBar] = useState(0);
  const [loopEndBar, setLoopEndBar] = useState(() =>
    Math.min(16, project.sections.reduce((m, s) => Math.max(m, s.startBar + s.lengthBars), 8)),
  );
  const [markers, setMarkers] = useState<Array<{ bar: number; label: string }>>([
    { bar: 1, label: 'Intro' },
    { bar: 9, label: 'Verse' },
    { bar: 25, label: 'Hook' },
  ]);
  const [newMarkerLabel, setNewMarkerLabel] = useState('');
  const [activeFx, setActiveFx] = useState<string | null>(null);
  const [frozenTracks, setFrozenTracks] = useState<number[]>([]);
  const [macroValues, setMacroValues] = useState<number[]>([0.55, 0.48, 0.62, 0.42, 0.5, 0.35, 0.25, 0.58]);
  const [autoRecord, setAutoRecord] = useState(false);
  const [autoLaneParam, setAutoLaneParam] = useState<string>('Master Filter Cutoff');
  const [autoPoints, setAutoPoints] = useState<number[]>([0.4, 0.55, 0.72, 0.9, 0.5, 0.78, 0.95, 0.6]);
  const [fxNotice, setFxNotice] = useState<string | null>(null);

  const totalBars = project.sections.reduce((m, s) => Math.max(m, s.startBar + s.lengthBars), 8);

  const toggleTrackInSection = useCallback(
    (sectionId: string, trackIndex: number) => {
      const nextSections: SectionBlock[] = project.sections.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const active = sec.activeTracks.includes(trackIndex);
        return {
          ...sec,
          activeTracks: active
            ? sec.activeTracks.filter((t) => t !== trackIndex)
            : [...sec.activeTracks, trackIndex].sort((a, b) => a - b),
        };
      });
      onCommitProject(
        { ...project, sections: nextSections, updatedAt: new Date().toISOString() },
        `toggle_sec_${sectionId}_t${trackIndex}`,
      );
    },
    [project, onCommitProject],
  );

  const duplicateSection = useCallback(
    (sec: SectionBlock) => {
      const nextStart = totalBars;
      const copy: SectionBlock = {
        ...sec,
        id: `${sec.id}_dup_${Date.now()}`,
        name: `${sec.name} (ซ้ำ)`,
        startBar: nextStart,
      };
      const barStartTick = sec.startBar * TICKS_PER_BAR;
      const barEndTick = (sec.startBar + sec.lengthBars) * TICKS_PER_BAR;
      const tickShift = (nextStart - sec.startBar) * TICKS_PER_BAR;
      const copiedNotes: NoteEvent[] = project.notes
        .filter((n) => n.tick >= barStartTick && n.tick < barEndTick)
        .map((n, idx) => ({
          ...n,
          id: `${n.id}_dup_${Date.now()}_${idx}`,
          tick: n.tick + tickShift,
        }));
      onCommitProject(
        {
          ...project,
          sections: [...project.sections, copy],
          notes: [...project.notes, ...copiedNotes],
          updatedAt: new Date().toISOString(),
        },
        `duplicate_section_${sec.name}`,
      );
    },
    [project, totalBars, onCommitProject],
  );

  const resizeSection = useCallback(
    (sectionId: string, deltaBars: number) => {
      let cursor = 0;
      const nextSections = project.sections.map((sec) => {
        const nextLen = sec.id === sectionId ? Math.max(4, Math.min(16, sec.lengthBars + deltaBars)) : sec.lengthBars;
        const updated = { ...sec, startBar: cursor, lengthBars: nextLen };
        cursor += nextLen;
        return updated;
      });
      onCommitProject({ ...project, sections: nextSections, updatedAt: new Date().toISOString() }, 'resize_section');
    },
    [project, onCommitProject],
  );

  const moveSection = useCallback(
    (idx: number, dir: -1 | 1) => {
      const target = idx + dir;
      if (target < 0 || target >= project.sections.length) return;
      const list = [...project.sections];
      const a = list[idx];
      const b = list[target];
      if (!a || !b) return;
      list[idx] = b;
      list[target] = a;
      let cursor = 0;
      const reindexed = list.map((sec) => {
        const s = { ...sec, startBar: cursor };
        cursor += sec.lengthBars;
        return s;
      });
      onCommitProject({ ...project, sections: reindexed, updatedAt: new Date().toISOString() }, 'reorder_section');
    },
    [project, onCommitProject],
  );

  const applyLoopRegion = useCallback(
    (startBar: number, endBar: number) => {
      const s = Math.max(0, Math.min(totalBars - 1, startBar));
      const e = Math.max(s + 1, Math.min(totalBars, endBar));
      setLoopStartBar(s);
      setLoopEndBar(e);
      const secPerBar = (60 / project.bpm) * 4;
      const sr = liveAudioEngine.getSampleRate();
      liveAudioEngine.setLoopRange(Math.round(s * secPerBar * sr), Math.round(e * secPerBar * sr), true);
    },
    [project.bpm, totalBars],
  );

  const triggerPerfFxDown = useCallback(
    (fxId: (typeof PERF_FX_BUTTONS)[number]['id']) => {
      setActiveFx(fxId);
      if (fxId === 'tape_stop' || fxId === 'vinyl_brake') {
        liveAudioEngine.updateSongTuning(project.detuneCents - 45, true);
      } else if (fxId === 'filter_sweep') {
        liveAudioEngine.updateTrackMacro(10, 1, 0.15);
        liveAudioEngine.updateTrackMacro(12, 4, 0.2);
      } else if (fxId === 'stutter') {
        void liveAudioEngine.noteOn(2, 38, 118);
      }
    },
    [project.detuneCents],
  );

  const triggerPerfFxUp = useCallback(() => {
    setActiveFx(null);
    liveAudioEngine.updateSongTuning(project.detuneCents, false);
    liveAudioEngine.updateTrackMacro(10, 1, 0.55);
    liveAudioEngine.updateTrackMacro(12, 4, 0.6);
  }, [project.detuneCents]);

  const stampPerfFxToTimeline = useCallback(
    (fxId: string) => {
      const targetBar = Math.max(0, loopEndBar - 1);
      const tickBase = targetBar * TICKS_PER_BAR + TICKS_PER_BAR - 480;
      const fxNotes: NoteEvent[] =
        fxId === 'stutter'
          ? [0, 120, 240, 360].map((dt, i) => ({
              id: `fx_stutter_${Date.now()}_${i}`,
              trackIndex: 8,
              tick: tickBase + dt,
              durationTicks: 110,
              pitch: 55,
              velocity: 92 + i * 8,
              microTimingMs: 0,
              fineTuneCents: 0,
              pan: 0,
              probability: 1,
              ratchet: 1,
            }))
          : [
              {
                id: `fx_${fxId}_${Date.now()}`,
                trackIndex: 8,
                tick: tickBase,
                durationTicks: 480,
                pitch: fxId === 'reverse' ? 56 : 55,
                velocity: 112,
                microTimingMs: 0,
                fineTuneCents: fxId === 'tape_stop' ? -40 : 0,
                pan: 0,
                probability: 1,
                ratchet: 1,
              },
            ];
      onCommitProject(
        { ...project, notes: [...project.notes, ...fxNotes], updatedAt: new Date().toISOString() },
        `stamp_fx_${fxId}`,
      );
      setFxNotice(`พิมพ์เอฟเฟกต์ ${fxId} ลงท้ายห้อง ${targetBar + 1} แล้ว`);
    },
    [project, loopEndBar, onCommitProject],
  );

  const resampleTrackTo16 = useCallback(
    (sourceTrackIndex: number) => {
      const srcNotes = project.notes.filter((n) => n.trackIndex === sourceTrackIndex);
      const resampled: NoteEvent[] = srcNotes.map((n, i) => ({
        ...n,
        id: `t16_resample_${Date.now()}_${i}`,
        trackIndex: 16,
      }));
      const remaining = project.notes.filter((n) => n.trackIndex !== 16);
      onCommitProject(
        { ...project, notes: [...remaining, ...resampled], updatedAt: new Date().toISOString() },
        `resample_t${sourceTrackIndex}_to_t16`,
      );
      setFxNotice(`Resample แทร็ก ${sourceTrackIndex} ลงแทร็ก 16 เรียบร้อย (${resampled.length} เหตุการณ์)`);
    },
    [project, onCommitProject],
  );

  // Energy curve SVG path across sections
  const curveW = 320;
  const curveH = 64;
  const energyPts = project.sections
    .map((sec, idx) => {
      const x = project.sections.length <= 1 ? curveW / 2 : (idx / (project.sections.length - 1)) * (curveW - 24) + 12;
      const y = curveH - 10 - Math.max(0.05, Math.min(1, sec.energyTarget)) * (curveH - 20);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Energy Curve + Loop Region + Markers (VIEW-02) */}
      <section className="yk-surface" aria-label="Energy Curve และ Loop Region">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <strong style={{ fontSize: 15 }}>กราฟพลังงาน &amp; Loop Region ({totalBars} ห้อง)</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <label style={{ fontSize: 12 }}>
              เริ่มห้อง{' '}
              <input
                type="number"
                min={1}
                max={totalBars}
                value={loopStartBar + 1}
                onChange={(e) => applyLoopRegion(Number(e.target.value) - 1, loopEndBar)}
                style={{ width: 64 }}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              ถึงห้อง{' '}
              <input
                type="number"
                min={1}
                max={totalBars}
                value={loopEndBar}
                onChange={(e) => applyLoopRegion(loopStartBar, Number(e.target.value))}
                style={{ width: 64 }}
              />
            </label>
          </div>
        </div>

        <svg
          width="100%"
          viewBox={`0 0 ${curveW} ${curveH}`}
          role="img"
          aria-label="Song energy curve"
          style={{
            backgroundColor: 'var(--kati-100)',
            border: '1.5px solid var(--kati-200)',
            borderRadius: 'var(--radius-sm)',
            display: 'block',
            marginBottom: 8,
          }}
        >
          <polyline points={energyPts} fill="none" stroke="var(--lc-bua-deep)" strokeWidth="2.5" />
          {project.sections.map((sec, idx) => {
            const x = project.sections.length <= 1 ? curveW / 2 : (idx / (project.sections.length - 1)) * (curveW - 24) + 12;
            const y = curveH - 10 - Math.max(0.05, Math.min(1, sec.energyTarget)) * (curveH - 20);
            return <circle key={sec.id} cx={x} cy={y} r="4.5" fill="var(--lc-bua-fill)" stroke="var(--lc-bua-deep)" strokeWidth="1.5" />;
          })}
        </svg>

        {/* Markers */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          {markers.map((m, idx) => (
            <Button
              key={`${m.bar}_${idx}`}
              pill
              onClick={() => applyLoopRegion(m.bar - 1, Math.min(totalBars, m.bar + 7))}
              style={{ fontSize: 12, padding: '0 10px' }}
            >
              <span className="mono">B{m.bar}</span> {m.label}
            </Button>
          ))}
          <input
            type="text"
            placeholder="ชื่อ Marker ใหม่"
            value={newMarkerLabel}
            onChange={(e) => setNewMarkerLabel(e.target.value)}
            style={{ width: 130 }}
          />
          <Button
            onClick={() => {
              if (!newMarkerLabel.trim()) return;
              setMarkers((prev) => [...prev, { bar: loopStartBar + 1, label: newMarkerLabel.trim() }]);
              setNewMarkerLabel('');
            }}
          >
            + Marker
          </Button>
        </div>
      </section>

      {/* 16-Track x Section Arrangement Matrix (VIEW-02) */}
      <section className="yk-surface" aria-label="ตาราง 16 แทร็ก x ท่อนเพลง">
        <strong style={{ display: 'block', fontSize: 15, marginBottom: 8 }}>
          ตาราง 16 แทร็ก × ท่อนเพลง (แตะเปิด-ปิด / ย้าย / ทำซ้ำ / ยืดท่อน)
        </strong>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: 6 }}>แทร็ก</th>
                {project.sections.map((sec, idx) => (
                  <th key={sec.id} style={{ padding: 6, minWidth: 88, textAlign: 'center' }}>
                    <div>{sec.name}</div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ink-700)' }}>
                      {sec.lengthBars}บาร์
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'center', gap: 2, marginTop: 4 }}>
                      <Button onClick={() => moveSection(idx, -1)} aria-label="ย้ายท่อนซ้าย" style={{ minWidth: 44, padding: 0, fontSize: 11 }}>
                        &lt;
                      </Button>
                      <Button onClick={() => moveSection(idx, 1)} aria-label="ย้ายท่อนขวา" style={{ minWidth: 44, padding: 0, fontSize: 11 }}>
                        &gt;
                      </Button>
                      <Button onClick={() => duplicateSection(sec)} aria-label="ทำซ้ำท่อน" style={{ minWidth: 44, padding: 0, fontSize: 11 }}>
                        +2x
                      </Button>
                      {uiMode === 'pro' && (
                        <Button onClick={() => resizeSection(sec.id, 4)} aria-label="เพิ่ม 4 ห้อง" style={{ minWidth: 44, padding: 0, fontSize: 11 }}>
                          +4
                        </Button>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {project.tracks.map((tr) => (
                <tr key={tr.trackIndex} style={{ borderTop: '1px solid var(--kati-200)' }}>
                  <td style={{ padding: 4 }}>
                    <TrackBadge trackIndex={tr.trackIndex} compact />
                  </td>
                  {project.sections.map((sec) => {
                    const active = sec.activeTracks.includes(tr.trackIndex);
                    return (
                      <td key={sec.id} style={{ padding: 4, textAlign: 'center' }}>
                        <Button
                          color={active ? 'baitoey' : undefined}
                          onClick={() => toggleTrackInSection(sec.id, tr.trackIndex)}
                          aria-label={`${sec.name} แทร็ก ${tr.trackIndex} ${active ? 'เปิดอยู่' : 'ปิดอยู่'}`}
                          style={{ width: '100%', padding: 0, fontSize: 12 }}
                        >
                          {active ? 'เปิด' : '—'}
                        </Button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* TOOL-06: 8 Project Macros & Automation Lane */}
      <section className="yk-surface" aria-label="Automation Lane และ 8 Macro">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <strong style={{ fontSize: 15 }}>Automation Lane &amp; 8 Macro ต่อโปรเจกต์</strong>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <select aria-label="พารามิเตอร์ Automation" value={autoLaneParam} onChange={(e) => setAutoLaneParam(e.target.value)}>
              <option>Master Filter Cutoff</option>
              <option>Track 10 EP Warmth</option>
              <option>Track 12 Lead Glide</option>
              <option>Send A Reverb</option>
            </select>
            <Button color={autoRecord ? 'daeng' : undefined} onClick={() => setAutoRecord((v) => !v)}>
              {autoRecord ? 'กำลังอัด Knob สด' : 'อัด Automation'}
            </Button>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
          {PROJECT_MACRO_NAMES.map((label, idx) => (
            <Knob
              key={label}
              label={label}
              tooltip={`หมุนเพื่อปรับมาโคร ${label} แบบเรียลไทม์และบันทึกลง Automation`}
              value={macroValues[idx] ?? 0.5}
              min={0}
              max={1}
              defaultValue={0.5}
              color={idx % 2 === 0 ? 'anchan' : 'talay'}
              onChange={(val) => {
                setMacroValues((prev) => prev.map((v, i) => (i === idx ? val : v)));
                liveAudioEngine.updateTrackMacro(10, idx, val);
                if (autoRecord) {
                  setAutoPoints((prev) => [...prev.slice(1), val]);
                }
              }}
            />
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 4 }}>
          {autoPoints.map((pt, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`Automation step ${idx + 1}: ${Math.round(pt * 100)}%`}
              onClick={() =>
                setAutoPoints((prev) => prev.map((v, i) => (i === idx ? Number(((v + 0.2) % 1.05).toFixed(2)) : v)))
              }
              style={{
                minHeight: 48,
                borderRadius: 'var(--radius-sm)',
                border: '1.5px solid var(--lc-anchan-deep)',
                backgroundColor: 'var(--kati-100)',
                display: 'flex',
                alignItems: 'flex-end',
                padding: 3,
                cursor: 'pointer',
              }}
            >
              <span
                style={{
                  width: '100%',
                  height: `${Math.max(15, Math.round(pt * 100))}%`,
                  backgroundColor: 'var(--lc-anchan-fill)',
                  borderRadius: 4,
                }}
              />
            </button>
          ))}
        </div>
      </section>

      {/* TOOL-07: Hold Performance FX + Stamp to Timeline */}
      <section className="yk-surface" aria-label="Performance FX กดค้าง">
        <strong style={{ display: 'block', fontSize: 15, marginBottom: 8 }}>
          Performance FX (กดค้างเล่นสด / พิมพ์ลง Timeline)
        </strong>
        {fxNotice && (
          <div className="yk-band" role="status" style={{ marginBottom: 8, fontSize: 13 }}>
            {fxNotice}
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
          {PERF_FX_BUTTONS.map((fx) => (
            <div key={fx.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <Button
                color={fx.color}
                state={activeFx === fx.id ? 'pressed' : 'default'}
                onPointerDown={() => triggerPerfFxDown(fx.id)}
                onPointerUp={triggerPerfFxUp}
                onPointerLeave={triggerPerfFxUp}
              >
                {fx.labelTh}
              </Button>
              <Button onClick={() => stampPerfFxToTimeline(fx.id)} style={{ fontSize: 11 }}>
                พิมพ์ลง Timeline
              </Button>
            </div>
          ))}
        </div>
      </section>

      {/* TOOL-08: Freeze / Unfreeze / Bounce / Resample to Track 16 */}
      <section className="yk-surface" aria-label="Freeze และ Resample ลงแทร็ก 16">
        <strong style={{ display: 'block', fontSize: 15, marginBottom: 8 }}>
          Freeze / Bounce-in-Place / Resample ลงแทร็ก 16
        </strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {[9, 10, 11, 12, 13].map((ti) => {
            const frozen = frozenTracks.includes(ti);
            return (
              <div key={ti} className="yk-band" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <TrackBadge trackIndex={ti} compact />
                <Button
                  color={frozen ? 'fa' : undefined}
                  onClick={() =>
                    setFrozenTracks((prev) =>
                      prev.includes(ti) ? prev.filter((x) => x !== ti) : [...prev, ti],
                    )
                  }
                  style={{ fontSize: 12, padding: '0 8px' }}
                >
                  {frozen ? 'Unfreeze' : 'Freeze'}
                </Button>
                <Button onClick={() => resampleTrackTo16(ti)} style={{ fontSize: 12, padding: '0 8px' }}>
                  → T16
                </Button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

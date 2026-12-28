import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NoteEvent, ProjectV1 } from '@y2k/contracts';
import { TICKS_PER_BAR } from '@y2k/music-engine';
import { Button, StepCell, TrackBadge } from '@y2k/ui-kit';
import { liveAudioEngine } from '../audio/live-engine.js';

type PianoToolMode = 'pan' | 'draw' | 'erase' | 'select';

const KEY_ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const SCALE_INTERVALS: Record<ProjectV1['scale'], readonly number[]> = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
};

function rootSemi(root: string): number {
  const i = KEY_ROOTS.indexOf(root as (typeof KEY_ROOTS)[number]);
  return i >= 0 ? i : 2;
}

/** Bjorklund Euclidean rhythm distribution (k pulses across n steps, TOOL-04). */
function euclideanPattern(pulses: number, steps: number): boolean[] {
  const n = Math.max(1, Math.min(32, Math.round(steps)));
  const k = Math.max(0, Math.min(n, Math.round(pulses)));
  const out: boolean[] = [];
  for (let i = 0; i < n; i += 1) {
    out.push(Math.floor((i * k) / n) !== Math.floor(((i - 1) * k) / n));
  }
  return out;
}

export interface NotesViewProps {
  readonly project: ProjectV1;
  readonly uiMode: 'simple' | 'pro';
  readonly onCommitProject: (next: ProjectV1, label: string) => void;
}

/**
 * VIEW-03 Notes View + MOB-03/TOOL-04 (Advanced 64-Step Sequencer with Probability, Ratchet,
 * Conditional 1:2/3:4/Fill, Nudge, Polymeter, Euclidean) + MOB-04 (Interactive Canvas Piano Roll
 * with Pan/Draw/Erase/Select, X/Y zoom, touch magnifier, ghost notes, velocity lane, quantize,
 * transpose, legato, strum) + TOOL-03 (Scale-Lock Keyboard + G-Funk Glide Ribbon).
 */
export function NotesView({ project, uiMode, onCommitProject }: NotesViewProps) {
  // Drum sequencer state (MOB-03, TOOL-04)
  const [selectedDrumTrack, setSelectedDrumTrack] = useState(1);
  const [seqBar, setSeqBar] = useState(0);
  const [stepProb, setStepProb] = useState(1.0);
  const [stepRatchet, setStepRatchet] = useState(1);
  const [stepCond, setStepCond] = useState<'always' | '1:2' | '3:4' | 'fill'>('always');
  const [stepNudgeMs, setStepNudgeMs] = useState(0);
  const [polymeterSteps, setPolymeterSteps] = useState(16);
  const [eucHits, setEucHits] = useState(5);

  // Piano roll state (MOB-04, VIEW-03)
  const [melodicTrack, setMelodicTrack] = useState(10);
  const [ghostTrack, setGhostTrack] = useState(9);
  const [pianoMode, setPianoMode] = useState<PianoToolMode>('draw');
  const [zoomX, setZoomX] = useState(1.0);
  const [zoomY, setZoomY] = useState(1.0);
  const [rollBarOffset, setRollBarOffset] = useState(0);
  const [quantizePct, setQuantizePct] = useState(80);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [magnifier, setMagnifier] = useState<{ x: number; y: number; label: string } | null>(null);

  // TOOL-03 Glide Ribbon state
  const [ribbonPitch, setRibbonPitch] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pinchRef = useRef<{ distX: number; distY: number; zoomX: number; zoomY: number } | null>(null);

  const scaleSet = useMemo(() => {
    const r = rootSemi(project.keyRoot);
    return new Set(SCALE_INTERVALS[project.scale].map((iv) => (r + iv) % 12));
  }, [project.keyRoot, project.scale]);

  const scaleMidiKeys = useMemo(() => {
    const keys: number[] = [];
    for (let m = 48; m <= 84; m += 1) {
      if (scaleSet.has(m % 12)) keys.push(m);
    }
    return keys.slice(0, 15);
  }, [scaleSet]);

  // Step sequencer active map for current drum track & bar
  const barStepMap = useMemo(() => {
    const map = new Map<number, NoteEvent>();
    const startTick = seqBar * TICKS_PER_BAR;
    const endTick = startTick + TICKS_PER_BAR;
    for (const n of project.notes) {
      if (n.trackIndex === selectedDrumTrack && n.tick >= startTick && n.tick < endTick) {
        const idx = Math.floor((n.tick - startTick) / 240);
        if (idx >= 0 && idx < 16) map.set(idx, n);
      }
    }
    return map;
  }, [project.notes, selectedDrumTrack, seqBar]);

  const toggleDrumStep = useCallback(
    (stepIdx: number) => {
      const tick = seqBar * TICKS_PER_BAR + stepIdx * 240;
      const existing = barStepMap.get(stepIdx);
      const nextNotes = existing
        ? project.notes.filter((n) => n.id !== existing.id)
        : [
            ...project.notes,
            {
              id: `seq_${selectedDrumTrack}_${tick}_${stepCond}`,
              trackIndex: selectedDrumTrack,
              tick,
              durationTicks: 180,
              pitch:
                selectedDrumTrack === 1 ? 36 :
                selectedDrumTrack === 2 ? 38 :
                selectedDrumTrack === 3 ? 39 :
                selectedDrumTrack === 4 ? 37 :
                selectedDrumTrack === 5 ? 42 :
                selectedDrumTrack === 6 ? 46 :
                selectedDrumTrack === 7 ? 70 : 55,
              velocity: stepIdx % 4 === 0 ? 114 : 92,
              microTimingMs: stepNudgeMs,
              fineTuneCents: 0,
              pan: 0,
              probability: stepCond === '1:2' ? 0.5 : stepCond === '3:4' ? 0.75 : stepProb,
              ratchet: stepRatchet,
            },
          ];
      onCommitProject(
        { ...project, notes: nextNotes, updatedAt: new Date().toISOString() },
        `seq_step_${selectedDrumTrack}_${stepIdx}`,
      );
    },
    [barStepMap, project, selectedDrumTrack, seqBar, stepCond, stepNudgeMs, stepProb, stepRatchet, onCommitProject],
  );

  const applyEuclidean = useCallback(() => {
    const pattern = euclideanPattern(eucHits, polymeterSteps);
    const barStart = seqBar * TICKS_PER_BAR;
    const barEnd = barStart + 4 * TICKS_PER_BAR;
    const kept = project.notes.filter(
      (n) => !(n.trackIndex === selectedDrumTrack && n.tick >= barStart && n.tick < barEnd),
    );
    const added: NoteEvent[] = [];
    for (let step = 0; step < 64; step += 1) {
      if (pattern[step % polymeterSteps]) {
        added.push({
          id: `euc_${selectedDrumTrack}_${barStart + step * 240}`,
          trackIndex: selectedDrumTrack,
          tick: barStart + step * 240,
          durationTicks: 160,
          pitch: selectedDrumTrack === 1 ? 36 : selectedDrumTrack === 2 ? 38 : selectedDrumTrack === 5 ? 42 : 70,
          velocity: step % 4 === 0 ? 112 : 84,
          microTimingMs: stepNudgeMs,
          fineTuneCents: 0,
          pan: 0,
          probability: stepProb,
          ratchet: stepRatchet,
        });
      }
    }
    onCommitProject(
      { ...project, notes: [...kept, ...added], updatedAt: new Date().toISOString() },
      `euclidean_${eucHits}_${polymeterSteps}`,
    );
  }, [eucHits, polymeterSteps, project, selectedDrumTrack, seqBar, stepNudgeMs, stepProb, stepRatchet, onCommitProject]);

  // Piano Roll Canvas geometry
  const minPitch = 42;
  const maxPitch = 84;
  const pitchRows = maxPitch - minPitch + 1;
  const visibleBars = 2;
  const startTickWindow = rollBarOffset * TICKS_PER_BAR;
  const endTickWindow = startTickWindow + visibleBars * TICKS_PER_BAR;

  const trackNotesInWindow = useMemo(
    () =>
      project.notes.filter(
        (n) => n.trackIndex === melodicTrack && n.tick >= startTickWindow && n.tick < endTickWindow,
      ),
    [project.notes, melodicTrack, startTickWindow, endTickWindow],
  );

  const ghostNotesInWindow = useMemo(
    () =>
      project.notes.filter(
        (n) => n.trackIndex === ghostTrack && n.tick >= startTickWindow && n.tick < endTickWindow,
      ),
    [project.notes, ghostTrack, startTickWindow, endTickWindow],
  );

  // Draw Canvas Piano Roll (MOB-04, VIEW-03)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--kati-0').trim() || '#FFFDF7';
    const band = cs.getPropertyValue('--kati-100').trim() || '#FBF0DA';
    const grid = cs.getPropertyValue('--kati-200').trim() || '#F3E3C3';
    const ink = cs.getPropertyValue('--ink-900').trim() || '#2B1E3F';
    const noteFill = cs.getPropertyValue('--lc-pueak-fill').trim() || '#B18CFF';
    const noteDeep = cs.getPropertyValue('--lc-pueak-deep').trim() || '#6E3FCB';
    const selFill = cs.getPropertyValue('--lc-bua-fill').trim() || '#F56BA0';
    const ghostFill = cs.getPropertyValue('--lc-anchan-fill').trim() || '#7C8CFF';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const rowH = (h / pitchRows) * zoomY;
    const stepsTotal = visibleBars * 16;
    const colW = (w / stepsTotal) * zoomX;

    // Scale-highlighted pitch rows
    for (let p = minPitch; p <= maxPitch; p += 1) {
      const y = h - (p - minPitch + 1) * rowH;
      if (scaleSet.has(p % 12)) {
        ctx.fillStyle = band;
        ctx.fillRect(0, y, w, rowH);
      }
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 16th vertical grid lines
    for (let s = 0; s <= stepsTotal; s += 1) {
      const x = s * colW;
      ctx.strokeStyle = s % 4 === 0 ? ink : grid;
      ctx.globalAlpha = s % 4 === 0 ? 0.35 : 0.9;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Ghost notes from secondary track
    ctx.fillStyle = ghostFill;
    ctx.globalAlpha = 0.25;
    for (const n of ghostNotesInWindow) {
      const x = ((n.tick - startTickWindow) / 240) * colW;
      const nw = Math.max(colW * 0.7, (n.durationTicks / 240) * colW);
      const y = h - (n.pitch - minPitch + 1) * rowH;
      ctx.fillRect(x, y + 1, nw, Math.max(3, rowH - 2));
    }
    ctx.globalAlpha = 1;

    // Active track notes
    for (const n of trackNotesInWindow) {
      const x = ((n.tick - startTickWindow) / 240) * colW;
      const nw = Math.max(colW * 0.75, (n.durationTicks / 240) * colW);
      const y = h - (n.pitch - minPitch + 1) * rowH;
      const isSelected = selectedNoteIds.includes(n.id);
      ctx.fillStyle = isSelected ? selFill : noteFill;
      ctx.fillRect(x + 1, y + 1, Math.max(4, nw - 2), Math.max(4, rowH - 2));
      ctx.strokeStyle = isSelected ? ink : noteDeep;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 1, y + 1, Math.max(4, nw - 2), Math.max(4, rowH - 2));
    }
  }, [
    ghostNotesInWindow,
    pitchRows,
    scaleSet,
    selectedNoteIds,
    startTickWindow,
    trackNotesInWindow,
    zoomX,
    zoomY,
  ]);

  const handleCanvasPointer = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / Math.max(1, rect.width);
      const scaleY = canvas.height / Math.max(1, rect.height);
      const cx = (e.clientX - rect.left) * scaleX;
      const cy = (e.clientY - rect.top) * scaleY;

      const rowH = (canvas.height / pitchRows) * zoomY;
      const colW = (canvas.width / (visibleBars * 16)) * zoomX;
      const step = Math.max(0, Math.min(visibleBars * 16 - 1, Math.floor(cx / colW)));
      const pitch = Math.max(minPitch, Math.min(maxPitch, minPitch + Math.floor((canvas.height - cy) / rowH)));
      const tick = startTickWindow + step * 240;
      const pitchLabel = `${NOTE_NAMES[pitch % 12] ?? 'C'}${Math.floor(pitch / 12) - 1}`;

      setMagnifier({ x: e.clientX - rect.left, y: Math.max(0, e.clientY - rect.top - 48), label: `${pitchLabel} • S${step + 1}` });
      window.setTimeout(() => setMagnifier(null), 900);

      if (pianoMode === 'pan') {
        setRollBarOffset((prev) => (cx > canvas.width / 2 ? Math.min(60, prev + 1) : Math.max(0, prev - 1)));
        return;
      }

      const hit = trackNotesInWindow.find(
        (n) => Math.abs(n.pitch - pitch) <= 0 && tick >= n.tick && tick < n.tick + Math.max(240, n.durationTicks),
      );

      if (pianoMode === 'erase') {
        if (!hit) return;
        onCommitProject(
          { ...project, notes: project.notes.filter((n) => n.id !== hit.id), updatedAt: new Date().toISOString() },
          'piano_erase_note',
        );
      } else if (pianoMode === 'select') {
        if (!hit) {
          setSelectedNoteIds([]);
        } else {
          setSelectedNoteIds((prev) => (prev.includes(hit.id) ? prev.filter((x) => x !== hit.id) : [...prev, hit.id]));
        }
      } else {
        // draw
        void liveAudioEngine.noteOn(melodicTrack, pitch, 98);
        window.setTimeout(() => liveAudioEngine.noteOff(melodicTrack, pitch), 280);
        if (hit) {
          // Extend note by +1 step if tapped again in draw mode
          const nextNotes = project.notes.map((n) =>
            n.id === hit.id ? { ...n, durationTicks: Math.min(TICKS_PER_BAR, n.durationTicks + 240) } : n,
          );
          onCommitProject({ ...project, notes: nextNotes, updatedAt: new Date().toISOString() }, 'piano_extend_note');
        } else {
          const added: NoteEvent = {
            id: `pr_${melodicTrack}_${tick}_${pitch}_${Date.now()}`,
            trackIndex: melodicTrack,
            tick,
            durationTicks: 480,
            pitch,
            velocity: 98,
            microTimingMs: 0,
            fineTuneCents: 0,
            pan: 0,
            probability: 1,
            ratchet: 1,
          };
          onCommitProject(
            { ...project, notes: [...project.notes, added], updatedAt: new Date().toISOString() },
            'piano_draw_note',
          );
        }
      }
    },
    [melodicTrack, pianoMode, pitchRows, project, startTickWindow, trackNotesInWindow, zoomX, zoomY, onCommitProject],
  );

  // Piano Roll batch transforms: Quantize, Transpose, Legato, Strum, Chord Stamp (VIEW-03)
  const applyTrackTransform = useCallback(
    (kind: 'quantize' | 'up' | 'down' | 'legato' | 'strum') => {
      const nextNotes = project.notes.map((n, idx) => {
        if (n.trackIndex !== melodicTrack) return n;
        if (kind === 'up') return { ...n, pitch: Math.min(96, n.pitch + 12) };
        if (kind === 'down') return { ...n, pitch: Math.max(28, n.pitch - 12) };
        if (kind === 'quantize') {
          const snapped = Math.round(n.tick / 240) * 240;
          const qTick = Math.round(n.tick + (snapped - n.tick) * (quantizePct / 100));
          return { ...n, tick: qTick };
        }
        if (kind === 'legato') {
          return { ...n, durationTicks: Math.max(n.durationTicks, 480) };
        }
        return { ...n, microTimingMs: Math.min(25, (idx % 4) * 7) };
      });
      onCommitProject({ ...project, notes: nextNotes, updatedAt: new Date().toISOString() }, `notes_${kind}`);
    },
    [melodicTrack, project, quantizePct, onCommitProject],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* MOB-03 & TOOL-04: Advanced 64-Step Drum Sequencer (2x8 Mobile Grid + Mini-map) */}
      <section className="yk-surface" aria-label="ซีเควนเซอร์กลอง 64 สเต็ป">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 8 }}>
          <strong style={{ fontSize: 15 }}>ซีเควนเซอร์กลอง 64 สเต็ป (2×8 ต่อห้อง)</strong>
          <div style={{ display: 'flex', gap: 4 }}>
            {[0, 1, 2, 3].map((b) => (
              <Button
                key={b}
                pill
                color={seqBar === b ? 'anchan' : undefined}
                onClick={() => setSeqBar(b)}
                style={{ padding: '0 10px', fontSize: 12 }}
              >
                ห้อง {b + 1}
              </Button>
            ))}
          </div>
        </div>

        {/* Drum Piece Strip */}
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 6, marginBottom: 8 }}>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((ti) => (
            <button
              key={ti}
              type="button"
              onClick={() => {
                setSelectedDrumTrack(ti);
                void liveAudioEngine.noteOn(ti, ti === 1 ? 36 : ti === 2 ? 38 : ti === 3 ? 39 : 42, 110);
              }}
              style={{
                border: 'none',
                background: 'transparent',
                padding: 0,
                cursor: 'pointer',
                opacity: selectedDrumTrack === ti ? 1 : 0.65,
              }}
            >
              <TrackBadge trackIndex={ti} compact />
            </button>
          ))}
        </div>

        {/* 2x8 Mobile Step Cells */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(40px, 1fr))', gap: 4, marginBottom: 10, overflowX: 'auto', paddingBottom: 2 }}>
          {Array.from({ length: 16 }, (_, stepIdx) => {
            const ev = barStepMap.get(stepIdx);
            return (
              <StepCell
                key={stepIdx}
                stepIndex={stepIdx}
                active={Boolean(ev)}
                velocity={ev?.velocity ?? 100}
                probability={ev?.probability ?? 1}
                ratchet={ev?.ratchet ?? 1}
                color="daeng"
                onToggle={() => toggleDrumStep(stepIdx)}
              />
            );
          })}
        </div>

        {/* TOOL-04 Advanced Step Controls: Probability, Ratchet, Conditional, Nudge, Polymeter, Euclidean */}
        <div className="yk-band" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Prob {Math.round(stepProb * 100)}%
            <input type="range" min={10} max={100} value={Math.round(stepProb * 100)} onChange={(e) => setStepProb(Number(e.target.value) / 100)} />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Ratchet
            <select value={stepRatchet} onChange={(e) => setStepRatchet(Number(e.target.value))}>
              <option value={1}>1x</option>
              <option value={2}>2x</option>
              <option value={3}>3x</option>
              <option value={4}>4x</option>
            </select>
          </label>
          <label>
            เงื่อนไข
            <select value={stepCond} onChange={(e) => setStepCond(e.target.value as typeof stepCond)}>
              <option value="always">ตลอด</option>
              <option value="1:2">1:2</option>
              <option value="3:4">3:4</option>
              <option value="fill">Fill</option>
            </select>
          </label>
          {uiMode === 'pro' && (
            <label>
              Nudge {stepNudgeMs}ms
              <input type="range" min={-20} max={20} value={stepNudgeMs} onChange={(e) => setStepNudgeMs(Number(e.target.value))} />
            </label>
          )}
          <label>
            Polymeter
            <input type="number" min={4} max={32} value={polymeterSteps} onChange={(e) => setPolymeterSteps(Number(e.target.value))} style={{ width: 64 }} />
          </label>
          <label>
            Euclidean hits
            <input type="number" min={1} max={16} value={eucHits} onChange={(e) => setEucHits(Number(e.target.value))} style={{ width: 64 }} />
          </label>
          <Button color="chayen" onClick={applyEuclidean}>
            สร้าง Euclidean
          </Button>
        </div>
      </section>

      {/* MOB-04 & VIEW-03: Interactive Canvas Piano Roll */}
      <section className="yk-surface" aria-label="Piano Roll">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 8 }}>
          <strong style={{ fontSize: 15 }}>Piano Roll ({project.keyRoot} {project.scale})</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <select aria-label="เลือกแทร็ก Piano Roll" value={melodicTrack} onChange={(e) => setMelodicTrack(Number(e.target.value))}>
              {[9, 10, 11, 12, 13, 14, 15, 16].map((t) => (
                <option key={t} value={t}>
                  แทร็ก {t}
                </option>
              ))}
            </select>
            <select aria-label="Ghost track" value={ghostTrack} onChange={(e) => setGhostTrack(Number(e.target.value))}>
              {[9, 10, 11, 12, 13].map((t) => (
                <option key={t} value={t}>
                  Ghost T{t}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Explicit Mode Selector: เลื่อน / วาด / ลบ / เลือก (MOB-04) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {(
            [
              { id: 'pan', label: 'เลื่อน' },
              { id: 'draw', label: 'วาด' },
              { id: 'erase', label: 'ลบ' },
              { id: 'select', label: 'เลือก' },
            ] as const
          ).map((m) => (
            <Button
              key={m.id}
              data-testid={`piano-mode-${m.id}`}
              pill
              color={pianoMode === m.id ? 'pueak' : undefined}
              onClick={() => setPianoMode(m.id)}
            >
              {m.label}
            </Button>
          ))}
          <Button onClick={() => setZoomX((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}>X+</Button>
          <Button onClick={() => setZoomX((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}>X-</Button>
          <Button onClick={() => setZoomY((z) => Math.min(2.0, Number((z + 0.25).toFixed(2))))}>Y+</Button>
          <Button onClick={() => setZoomY((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}>Y-</Button>
        </div>

        <div style={{ position: 'relative' }}>
          {magnifier && (
            <div
              className="mono"
              style={{
                position: 'absolute',
                left: Math.max(8, magnifier.x - 36),
                top: Math.max(4, magnifier.y),
                backgroundColor: 'var(--ink-900)',
                color: 'var(--kati-0)',
                padding: '3px 8px',
                borderRadius: 'var(--radius-pill)',
                fontSize: 12,
                pointerEvents: 'none',
                zIndex: 20,
              }}
            >
              {magnifier.label}
            </div>
          )}
          <canvas
            ref={canvasRef}
            width={640}
            height={220}
            data-testid="piano-roll-canvas"
            onPointerDown={handleCanvasPointer}
            onTouchStart={(e) => {
              if (e.touches.length === 2) {
                const t0 = e.touches[0];
                const t1 = e.touches[1];
                if (t0 && t1) {
                  pinchRef.current = {
                    distX: Math.abs(t0.clientX - t1.clientX) + 1,
                    distY: Math.abs(t0.clientY - t1.clientY) + 1,
                    zoomX,
                    zoomY,
                  };
                }
              }
            }}
            onTouchMove={(e) => {
              if (e.touches.length === 2 && pinchRef.current) {
                const t0 = e.touches[0];
                const t1 = e.touches[1];
                if (t0 && t1) {
                  const dx = Math.abs(t0.clientX - t1.clientX) + 1;
                  const dy = Math.abs(t0.clientY - t1.clientY) + 1;
                  setZoomX(Math.max(0.75, Math.min(2.5, pinchRef.current.zoomX * (dx / pinchRef.current.distX))));
                  setZoomY(Math.max(0.75, Math.min(2.0, pinchRef.current.zoomY * (dy / pinchRef.current.distY))));
                }
              }
            }}
            onTouchEnd={() => {
              pinchRef.current = null;
            }}
            style={{
              width: '100%',
              height: 210,
              borderRadius: 'var(--radius-sm)',
              border: '1.5px solid var(--kati-200)',
              display: 'block',
              touchAction: 'none',
              cursor: pianoMode === 'draw' ? 'crosshair' : pianoMode === 'erase' ? 'not-allowed' : 'pointer',
            }}
          />
        </div>

        {/* Velocity Lane (MOB-04) */}
        <div
          aria-label="แถบ Velocity"
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: 2,
            height: 44,
            marginTop: 6,
            padding: 4,
            backgroundColor: 'var(--kati-100)',
            border: '1.5px solid var(--kati-200)',
            borderRadius: 'var(--radius-sm)',
            overflowX: 'auto',
          }}
        >
          {trackNotesInWindow.slice(0, 32).map((n) => (
            <button
              key={n.id}
              type="button"
              title={`Vel ${n.velocity}`}
              onClick={() => {
                const nextVel = n.velocity >= 118 ? 64 : Math.min(127, n.velocity + 14);
                onCommitProject(
                  {
                    ...project,
                    notes: project.notes.map((x) => (x.id === n.id ? { ...x, velocity: nextVel } : x)),
                    updatedAt: new Date().toISOString(),
                  },
                  'velocity_edit',
                );
              }}
              style={{
                width: 14,
                minWidth: 14,
                height: `${Math.max(20, Math.round((n.velocity / 127) * 100))}%`,
                backgroundColor: 'var(--lc-pueak-fill)',
                border: '1px solid var(--lc-pueak-deep)',
                borderRadius: 3,
                padding: 0,
                cursor: 'pointer',
              }}
            />
          ))}
        </div>

        {/* Batch Note Tools: Quantize, Transpose, Legato, Strum */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8, alignItems: 'center' }}>
          <Button onClick={() => applyTrackTransform('quantize')}>Quantize {quantizePct}%</Button>
          <input type="range" aria-label="Quantize strength" min={0} max={100} value={quantizePct} onChange={(e) => setQuantizePct(Number(e.target.value))} style={{ width: 90 }} />
          <Button onClick={() => applyTrackTransform('up')}>+8va</Button>
          <Button onClick={() => applyTrackTransform('down')}>-8va</Button>
          <Button onClick={() => applyTrackTransform('legato')}>Legato</Button>
          <Button onClick={() => applyTrackTransform('strum')}>Strum</Button>
        </div>
      </section>

      {/* TOOL-03: Scale-Lock Keyboard & G-Funk Glide Ribbon */}
      <section className="yk-surface" aria-label="คีย์บอร์ดล็อกสเกลและ Glide Ribbon">
        <strong style={{ display: 'block', fontSize: 15, marginBottom: 8 }}>
          Scale-Lock Keyboard &amp; G-Funk Glide Ribbon (แทร็ก {melodicTrack})
        </strong>
        <div style={{ display: 'flex', gap: 4, overflowX: 'auto', paddingBottom: 6, marginBottom: 10 }}>
          {scaleMidiKeys.map((midi) => {
            const label = `${NOTE_NAMES[midi % 12] ?? 'C'}${Math.floor(midi / 12) - 1}`;
            return (
              <Button
                key={midi}
                color="fa"
                onPointerDown={() => void liveAudioEngine.noteOn(melodicTrack, midi, 102)}
                onPointerUp={() => liveAudioEngine.noteOff(melodicTrack, midi)}
                onPointerLeave={() => liveAudioEngine.noteOff(melodicTrack, midi)}
                style={{ minWidth: 46, minHeight: 56, padding: '0 6px', fontSize: 12 }}
              >
                {label}
              </Button>
            );
          })}
        </div>

        {/* Continuous G-Funk Pitch Glide Ribbon */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="G-Funk Glide Ribbon"
          aria-valuemin={60}
          aria-valuemax={84}
          aria-valuenow={ribbonPitch ?? 72}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const rect = e.currentTarget.getBoundingClientRect();
            const norm = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            const midi = Math.round(60 + norm * 24);
            setRibbonPitch(midi);
            void liveAudioEngine.noteOn(12, midi, 108);
          }}
          onPointerMove={(e) => {
            if (ribbonPitch === null) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const norm = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            const midi = Math.round(60 + norm * 24);
            if (midi !== ribbonPitch) {
              setRibbonPitch(midi);
              void liveAudioEngine.noteOn(12, midi, 102);
            }
          }}
          onPointerUp={() => {
            if (ribbonPitch !== null) {
              liveAudioEngine.noteOff(12, ribbonPitch);
              setRibbonPitch(null);
            }
          }}
          style={{
            minHeight: 48,
            borderRadius: 'var(--radius-pill)',
            border: '1.5px solid var(--lc-mint-deep)',
            backgroundColor: 'var(--lc-mint-fill)',
            color: 'var(--ink-on-fill)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            fontSize: 13,
            touchAction: 'none',
            cursor: 'ew-resize',
            boxShadow: '0 2px 0 var(--lc-mint-deep)',
          }}
        >
          {ribbonPitch !== null
            ? `Glide Lead: ${NOTE_NAMES[ribbonPitch % 12] ?? 'C'}${Math.floor(ribbonPitch / 12) - 1}`
            : 'ลากนิ้วซ้าย-ขวาเล่น G-Funk Glide Ribbon'}
        </div>
      </section>
    </div>
  );
}

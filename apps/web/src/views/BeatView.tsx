import { useCallback, useEffect, useRef, useState } from 'react';
import type { GenreId, NoteEvent, ProjectV1 } from '@y2k/contracts';
import {
  DEFAULT_HUMAN_SLIDERS,
  generateVerifiedSong,
  SONG_TEMPLATES,
  TICKS_PER_BAR,
  type HumanSliders,
  type SeedHistoryEntry,
} from '@y2k/music-engine';
import {
  Button,
  IconDice,
  IconLock,
  IconUnlock,
  Knob,
  Pad,
  TrackBadge,
  type LukchupColorKey,
} from '@y2k/ui-kit';
import { liveAudioEngine } from '../audio/live-engine.js';

const KEY_ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const SCALES: ReadonlyArray<{ id: ProjectV1['scale']; label: string }> = [
  { id: 'minor', label: 'Minor' },
  { id: 'major', label: 'Major' },
  { id: 'dorian', label: 'Dorian' },
];

const SCALE_INTERVALS: Record<ProjectV1['scale'], readonly number[]> = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
};

const PAD_BANKS: ReadonlyArray<{
  readonly name: string;
  readonly pads: ReadonlyArray<{ label: string; trackIndex: number; midi: number; color: LukchupColorKey }>;
}> = [
  {
    name: 'Bank A • Drums 1',
    pads: [
      { label: 'Kick', trackIndex: 1, midi: 36, color: 'daeng' },
      { label: 'Snare', trackIndex: 2, midi: 38, color: 'som' },
      { label: 'Clap', trackIndex: 3, midi: 39, color: 'chayen' },
      { label: 'Rim', trackIndex: 4, midi: 37, color: 'fakthong' },
      { label: 'CHat', trackIndex: 5, midi: 42, color: 'baitoey' },
      { label: 'OHat', trackIndex: 6, midi: 46, color: 'mint' },
      { label: 'Shaker', trackIndex: 7, midi: 70, color: 'talay' },
      { label: 'FX Hit', trackIndex: 8, midi: 55, color: 'fa' },
      { label: 'Bass C2', trackIndex: 9, midi: 36, color: 'anchan' },
      { label: 'Bass D2', trackIndex: 9, midi: 38, color: 'anchan' },
      { label: 'Bass F2', trackIndex: 9, midi: 41, color: 'anchan' },
      { label: 'Bass G2', trackIndex: 9, midi: 43, color: 'anchan' },
      { label: 'EP C4', trackIndex: 10, midi: 60, color: 'chomphu' },
      { label: 'EP Eb4', trackIndex: 10, midi: 63, color: 'chomphu' },
      { label: 'Pluck G4', trackIndex: 11, midi: 67, color: 'pueak' },
      { label: 'Lead C5', trackIndex: 12, midi: 72, color: 'bua' },
    ],
  },
  {
    name: 'Bank B • Chords & Pluck',
    pads: Array.from({ length: 16 }, (_, i) => ({
      label: i < 8 ? `EP ${i + 1}` : `Pluck ${i - 7}`,
      trackIndex: i < 8 ? 10 : 11,
      midi: 53 + i * 2,
      color: (i < 8 ? 'chomphu' : 'pueak') as LukchupColorKey,
    })),
  },
  {
    name: 'Bank C • Lead & Strings',
    pads: Array.from({ length: 16 }, (_, i) => ({
      label: i < 8 ? `Lead ${i + 1}` : `Str ${i - 7}`,
      trackIndex: i < 8 ? 12 : 13,
      midi: 60 + i,
      color: (i < 8 ? 'bua' : 'fa') as LukchupColorKey,
    })),
  },
  {
    name: 'Bank D • Arp & Texture',
    pads: Array.from({ length: 16 }, (_, i) => ({
      label: i < 8 ? `Arp ${i + 1}` : `Tex ${i - 7}`,
      trackIndex: i < 8 ? 14 : 15,
      midi: 57 + i * 2,
      color: (i < 8 ? 'talay' : 'mint') as LukchupColorKey,
    })),
  },
];

function keyRootToSemitone(root: string): number {
  const idx = KEY_ROOTS.indexOf(root as (typeof KEY_ROOTS)[number]);
  return idx >= 0 ? idx : 2; // default D
}

function buildDiatonicChord(
  rootName: string,
  scale: ProjectV1['scale'],
  degree: number,
  extension: 'triad' | '7th' | '9th' | '11th',
  inversion: number,
): { label: string; notes: number[] } {
  const intervals = SCALE_INTERVALS[scale];
  const baseSemi = keyRootToSemitone(rootName);
  const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][degree % 8] ?? 'I';
  const degIndices =
    extension === 'triad'
      ? [0, 2, 4]
      : extension === '7th'
        ? [0, 2, 4, 6]
        : extension === '9th'
          ? [0, 2, 4, 6, 8]
          : [0, 2, 4, 6, 8, 10];
  const raw = degIndices.map((offset) => {
    const idx = degree + offset;
    const oct = Math.floor(idx / 7);
    const semi = intervals[idx % 7] ?? 0;
    return 48 + baseSemi + oct * 12 + semi;
  });
  for (let inv = 0; inv < inversion && raw.length > 1; inv += 1) {
    const first = raw.shift();
    if (first !== undefined) raw.push(first + 12);
  }
  return { label: `${roman}${extension === 'triad' ? '' : extension}`, notes: raw };
}

/** Deterministic pattern variation generator (TOOL-09: A/B/C/D with 0..100% difference). */
function applyVariationToNotes(
  notes: readonly NoteEvent[],
  slot: 'A' | 'B' | 'C' | 'D',
  amountPct: number,
): NoteEvent[] {
  const factor = Math.max(0, Math.min(1, amountPct / 100));
  if (factor <= 0.01) return [...notes];
  const slotSeed = slot === 'A' ? 11 : slot === 'B' ? 29 : slot === 'C' ? 53 : 97;
  const out: NoteEvent[] = [];
  for (let i = 0; i < notes.length; i += 1) {
    const n = notes[i];
    if (!n) continue;
    const h = (((i + 1) * 2654435761) ^ (slotSeed * 1597334677)) >>> 0;
    const u = (h % 1000) / 1000;
    // Skip a small fraction of non-downbeat notes when variation increases
    if (n.tick % TICKS_PER_BAR !== 0 && u < factor * 0.22 && n.trackIndex !== 1) {
      continue;
    }
    const velJitter = Math.round((u - 0.5) * 26 * factor);
    const microShift = Math.round((u - 0.5) * 14 * factor);
    out.push({
      ...n,
      id: `${n.id}_var${slot}`,
      velocity: Math.max(36, Math.min(127, n.velocity + velJitter)),
      microTimingMs: Math.max(-25, Math.min(25, n.microTimingMs + microShift)),
    });
    // Add occasional ghost/syncopated fill hits on hi-hat or percussion
    if ((n.trackIndex === 5 || n.trackIndex === 7) && u > 1 - factor * 0.25) {
      out.push({
        ...n,
        id: `${n.id}_ghost_${slot}`,
        tick: n.tick + 120,
        velocity: Math.max(32, Math.round(n.velocity * 0.62)),
        ratchet: factor > 0.65 ? 2 : 1,
      });
    }
  }
  return out;
}

export interface BeatViewProps {
  readonly project: ProjectV1;
  readonly uiMode: 'simple' | 'pro';
  readonly seedHistory: readonly SeedHistoryEntry[];
  readonly onCommitProject: (next: ProjectV1, label: string) => void;
  readonly onPreviewProject: (next: ProjectV1) => void;
  readonly onRecordSeed: (project: ProjectV1) => void;
}

/**
 * VIEW-01 Beat View + TOOL-01 (4x4 Multi-Touch Pad), TOOL-02 (8-Slot Chord Pad),
 * TOOL-09 (A/B/C/D Variation 0-100%), TOOL-13 (Tap Tempo / Metronome / Tuner / Hum-Key).
 */
export function BeatView({
  project,
  uiMode,
  seedHistory,
  onCommitProject,
  onPreviewProject,
  onRecordSeed,
}: BeatViewProps) {
  const [sliders, setSliders] = useState<HumanSliders>(DEFAULT_HUMAN_SLIDERS);
  const [lockedTracks, setLockedTracks] = useState<number[]>([]);
  const [arrangementMode, setArrangementMode] = useState<'standard88' | 'short64'>(
    project.sections.reduce((s, x) => s + x.lengthBars, 0) <= 64 ? 'short64' : 'standard88',
  );
  const [finalHookKeyLift, setFinalHookKeyLift] = useState(false);

  // TOOL-01: 4x4 Pad state
  const [padBankIdx, setPadBankIdx] = useState(0);
  const [noteRepeatDiv, setNoteRepeatDiv] = useState<'off' | '1/8' | '1/16' | '1/16T' | '1/32'>('off');
  const [liveRecording, setLiveRecording] = useState(false);
  const [quantizePct, setQuantizePct] = useState(75);
  const [countInBars, setCountInBars] = useState(1);
  const repeatTimerRef = useRef<number | null>(null);

  // TOOL-02: 8-Slot Chord Pad state
  const [chordExt, setChordExt] = useState<'triad' | '7th' | '9th' | '11th'>('9th');
  const [chordInv, setChordInv] = useState(0);
  const [chordStrumMs, setChordStrumMs] = useState(18);

  // TOOL-09: Variation A/B/C/D state
  const [variationSlot, setVariationSlot] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [variationAmount, setVariationAmount] = useState(35);

  // TOOL-13: Tap Tempo, Metronome, Tuner/Hum-Key
  const tapTimesRef = useRef<number[]>([]);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [tunerNote, setTunerNote] = useState<string>('ยังไม่วัด');
  const [tunerActive, setTunerActive] = useState(false);

  useEffect(() => {
    if (!metronomeOn) return;
    const msPerBeat = Math.max(250, Math.round((60 / project.bpm) * 1000));
    let beat = 0;
    const id = window.setInterval(() => {
      void liveAudioEngine.noteOn(4, beat % 4 === 0 ? 76 : 77, beat % 4 === 0 ? 110 : 75);
      beat += 1;
    }, msPerBeat);
    return () => window.clearInterval(id);
  }, [metronomeOn, project.bpm]);

  const regenerateWith = useCallback(
    (overrides?: {
      seed?: number;
      genreWeights?: ProjectV1['genreWeights'];
      bpm?: number;
      keyRoot?: string;
      scale?: ProjectV1['scale'];
      detuneCents?: number;
      swingPercent?: number;
      templateId?: string;
      arrMode?: 'standard88' | 'short64';
      keyLift?: boolean;
      lockOverride?: readonly number[];
    }) => {
      const nextSeed = overrides?.seed ?? ((project.seed + 7919) >>> 0);
      const res = generateVerifiedSong({
        seed: nextSeed,
        genreWeights: overrides?.genreWeights ?? project.genreWeights,
        sliders,
        arrangementMode: overrides?.arrMode ?? arrangementMode,
        finalHookKeyLift: overrides?.keyLift ?? finalHookKeyLift,
        ...(overrides?.templateId ? { templateId: overrides.templateId } : {}),
        ...(overrides?.bpm !== undefined ? { bpmOverride: overrides.bpm } : { bpmOverride: project.bpm }),
        ...(overrides?.keyRoot ? { keyRootOverride: overrides.keyRoot } : { keyRootOverride: project.keyRoot }),
        ...(overrides?.scale ? { scaleOverride: overrides.scale } : { scaleOverride: project.scale }),
        ...(overrides?.detuneCents !== undefined
          ? { detuneCentsOverride: overrides.detuneCents }
          : { detuneCentsOverride: project.detuneCents }),
        ...(overrides?.swingPercent !== undefined
          ? { swingOverride: overrides.swingPercent }
          : { swingOverride: project.swingPercent }),
        previousProject: project,
        lockedTrackIndices: overrides?.lockOverride ?? lockedTracks,
      });
      onRecordSeed(res.project);
      onCommitProject(res.project, `generate_seed_${nextSeed}`);
    },
    [project, sliders, arrangementMode, finalHookKeyLift, lockedTracks, onCommitProject, onRecordSeed],
  );

  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent;
    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i += 1) {
        sum += (recent[i] ?? now) - (recent[i - 1] ?? now);
      }
      const avgMs = sum / (recent.length - 1);
      const bpm = Math.max(60, Math.min(160, Math.round(60000 / avgMs)));
      onCommitProject({ ...project, bpm, updatedAt: new Date().toISOString() }, `tap_tempo_${bpm}`);
    }
  }, [project, onCommitProject]);

  const handlePadDown = useCallback(
    (trackIndex: number, midi: number, velocity: number) => {
      const fire = () => {
        void liveAudioEngine.noteOn(trackIndex, midi, velocity);
        if (liveRecording) {
          const sr = liveAudioEngine.getSampleRate();
          const ticksPerSec = (project.bpm / 60) * 960;
          const rawTick = Math.max(0, Math.round((0.5 * sr / sr) * ticksPerSec)) % (4 * TICKS_PER_BAR);
          const qGrid = 240; // 16th
          const snapped = Math.round(rawTick / qGrid) * qGrid;
          const tick = Math.round(rawTick + (snapped - rawTick) * (quantizePct / 100));
          const ev: NoteEvent = {
            id: `padrec_${Date.now()}_${midi}`,
            trackIndex,
            tick,
            durationTicks: 240,
            pitch: midi,
            velocity,
            microTimingMs: 0,
            fineTuneCents: 0,
            pan: 0,
            probability: 1,
            ratchet: 1,
          };
          onCommitProject(
            { ...project, notes: [...project.notes, ev], updatedAt: new Date().toISOString() },
            'pad_record_note',
          );
        }
      };

      fire();
      if (noteRepeatDiv !== 'off') {
        const beatMs = 60000 / project.bpm;
        const divMs =
          noteRepeatDiv === '1/8'
            ? beatMs / 2
            : noteRepeatDiv === '1/16'
              ? beatMs / 4
              : noteRepeatDiv === '1/16T'
                ? beatMs / 6
                : beatMs / 8;
        if (repeatTimerRef.current !== null) window.clearInterval(repeatTimerRef.current);
        repeatTimerRef.current = window.setInterval(fire, Math.max(45, Math.round(divMs)));
      }
    },
    [liveRecording, noteRepeatDiv, project, quantizePct, onCommitProject],
  );

  const handlePadUp = useCallback((trackIndex: number, midi: number) => {
    if (repeatTimerRef.current !== null) {
      window.clearInterval(repeatTimerRef.current);
      repeatTimerRef.current = null;
    }
    liveAudioEngine.noteOff(trackIndex, midi);
  }, []);

  const handleChordPadTrigger = useCallback(
    (degree: number, stampToBar: boolean) => {
      const chord = buildDiatonicChord(project.keyRoot, project.scale, degree, chordExt, chordInv);
      chord.notes.forEach((midi, idx) => {
        window.setTimeout(() => {
          void liveAudioEngine.noteOn(10, midi, 96);
          window.setTimeout(() => liveAudioEngine.noteOff(10, midi), 680);
        }, idx * chordStrumMs);
      });

      if (stampToBar) {
        const stampTick = (degree % 4) * TICKS_PER_BAR;
        const added: NoteEvent[] = chord.notes.map((midi, idx) => ({
          id: `chordstamp_${Date.now()}_${idx}`,
          trackIndex: 10,
          tick: stampTick,
          durationTicks: TICKS_PER_BAR - 120,
          pitch: midi,
          velocity: 92,
          microTimingMs: idx * chordStrumMs,
          fineTuneCents: 0,
          pan: 0,
          probability: 1,
          ratchet: 1,
        }));
        onCommitProject(
          { ...project, notes: [...project.notes, ...added], updatedAt: new Date().toISOString() },
          `stamp_chord_${chord.label}`,
        );
      }
    },
    [project, chordExt, chordInv, chordStrumMs, onCommitProject],
  );

  const handleMicTuner = useCallback(async () => {
    if (tunerActive) {
      setTunerActive(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setTunerNote('เบราว์เซอร์ไม่รองรับไมค์');
      return;
    }
    try {
      setTunerActive(true);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      window.setTimeout(() => {
        analyser.getFloatTimeDomainData(buf);
        // Simple autocorrelation pitch estimate for hum-to-key / tuner
        let bestLag = -1;
        let bestCorr = 0;
        const minLag = Math.floor(ctx.sampleRate / 600);
        const maxLag = Math.floor(ctx.sampleRate / 80);
        for (let lag = minLag; lag <= maxLag; lag += 1) {
          let sum = 0;
          for (let i = 0; i < buf.length - lag; i += 2) {
            sum += (buf[i] ?? 0) * (buf[i + lag] ?? 0);
          }
          if (sum > bestCorr) {
            bestCorr = sum;
            bestLag = lag;
          }
        }
        if (bestLag > 0 && bestCorr > 0.01) {
          const hz = ctx.sampleRate / bestLag;
          const midi = Math.round(69 + 12 * Math.log2(hz / 440));
          const noteName = KEY_ROOTS[((midi % 12) + 12) % 12] ?? 'A';
          const oct = Math.floor(midi / 12) - 1;
          setTunerNote(`${noteName}${oct} (${hz.toFixed(1)} Hz) — แนะนำคีย์ ${noteName} minor`);
        } else {
          setTunerNote('สัญญาณเบาเกินไป ลองฮัมใกล้ไมค์');
        }
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        setTunerActive(false);
      }, 650);
    } catch {
      setTunerNote('ไม่ได้รับสิทธิ์ใช้งานไมโครโฟน');
      setTunerActive(false);
    }
  }, [tunerActive]);

  const currentBank = PAD_BANKS[padBankIdx] ?? PAD_BANKS[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Genre Blend & Main Generator Controls (VIEW-01) */}
      <section className="yk-surface" aria-label="ผสมแนวและควบคุมหลัก">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>ผสมแนวและจังหวะหลัก</h2>
            <span className="mono" style={{ fontSize: 12, color: 'var(--ink-700)' }}>
              Seed #{project.seed} • {project.sections.reduce((s, x) => s + x.lengthBars, 0)} ห้อง
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <Button data-testid="beat-reroll-btn" color="chayen" onClick={() => regenerateWith()}>
              <IconDice />
              <span>สุ่มบีทใหม่</span>
            </Button>
            <Button color="mint" onClick={handleTapTempo}>
              Tap Tempo
            </Button>
          </div>
        </div>

        {/* 4-Way Genre Weight Mix */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, marginBottom: 10 }}>
          {(
            [
              { id: 'rnb', label: 'R&B 2000s', color: 'pueak' },
              { id: 'swag', label: 'Swag / Hip-Hop', color: 'daeng' },
              { id: 'gfunk', label: 'G-Funk', color: 'mint' },
              { id: 'ballad', label: '90s Ballad', color: 'fa' },
            ] as const
          ).map((g) => (
            <label key={g.id} className="yk-band" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <strong>{g.label}</strong>
                <span className="mono">{Math.round((project.genreWeights[g.id] ?? 0) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round((project.genreWeights[g.id] ?? 0) * 100)}
                onChange={(e) => {
                  const v = Number(e.target.value) / 100;
                  const nextW = { ...project.genreWeights, [g.id]: v };
                  const sum = nextW.rnb + nextW.swag + nextW.gfunk + nextW.ballad;
                  if (sum > 0) {
                    const norm = {
                      rnb: nextW.rnb / sum,
                      swag: nextW.swag / sum,
                      gfunk: nextW.gfunk / sum,
                      ballad: nextW.ballad / sum,
                    };
                    onPreviewProject({ ...project, genreWeights: norm });
                  }
                }}
                onPointerUp={() => regenerateWith({ seed: project.seed })}
              />
            </label>
          ))}
        </div>

        {/* BPM, Key, Scale, Detune, Swing, T01 64-bar option */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <Knob
            label="BPM"
            tooltip="หมุนแล้วจังหวะทั้งเพลงช้าลงหรือเร็วขึ้นทันที"
            value={project.bpm}
            min={65}
            max={145}
            step={1}
            defaultValue={96}
            color="daeng"
            onChange={(bpm) => onPreviewProject({ ...project, bpm: Math.round(bpm) })}
            onCommit={(bpm) => onCommitProject({ ...project, bpm: Math.round(bpm), updatedAt: new Date().toISOString() }, 'set_bpm')}
          />
          <Knob
            label="Detune"
            tooltip="หมุนแล้วขยับจูนทั้งเพลงทีละเซนต์ (-50c ถึง +50c) ให้ได้ฟีลเทปหรือ 432 Hz"
            value={project.detuneCents}
            min={-50}
            max={50}
            step={1}
            defaultValue={0}
            unit="c"
            color="pueak"
            onChange={(c) => {
              const val = Math.round(c);
              liveAudioEngine.updateSongTuning(val, false);
              onPreviewProject({ ...project, detuneCents: val });
            }}
            onCommit={(c) =>
              onCommitProject({ ...project, detuneCents: Math.round(c), updatedAt: new Date().toISOString() }, 'set_detune')
            }
          />
          <Knob
            label="Swing"
            tooltip="หมุนเพิ่มแล้วจังหวะรองจะโยกหน่วงขึ้นแบบกรูฟ R&B / Hip-Hop ยุค 2000"
            value={project.swingPercent}
            min={0}
            max={35}
            step={1}
            defaultValue={12}
            unit="%"
            color="chayen"
            onChange={(sw) => onPreviewProject({ ...project, swingPercent: Math.round(sw) })}
            onCommit={(sw) => regenerateWith({ seed: project.seed, swingPercent: Math.round(sw) })}
          />
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>คีย์</span>
            <select
              aria-label="คีย์เพลง"
              value={project.keyRoot}
              onChange={(e) => regenerateWith({ seed: project.seed, keyRoot: e.target.value })}
            >
              {KEY_ROOTS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>สเกล</span>
            <select
              aria-label="สเกล"
              value={project.scale}
              onChange={(e) => regenerateWith({ seed: project.seed, scale: e.target.value as ProjectV1['scale'] })}
            >
              {SCALES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.label}
                </option>
              ))}
            </select>
          </label>
          <Button
            pill
            color={arrangementMode === 'short64' ? 'anchan' : undefined}
            onClick={() => {
              const nextMode = arrangementMode === 'short64' ? 'standard88' : 'short64';
              setArrangementMode(nextMode);
              regenerateWith({ seed: project.seed, arrMode: nextMode });
            }}
          >
            โครง {arrangementMode === 'short64' ? '64 ห้อง' : '88 ห้อง'}
          </Button>
          {uiMode === 'pro' && (
            <Button
              pill
              color={finalHookKeyLift ? 'bua' : undefined}
              onClick={() => {
                const nextLift = !finalHookKeyLift;
                setFinalHookKeyLift(nextLift);
                regenerateWith({ seed: project.seed, keyLift: nextLift });
              }}
            >
              ฮุคท้ายยกคีย์ +1
            </Button>
          )}
        </div>

        {/* Human Sliders (GEN-02) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 12, paddingTop: 10, borderTop: '1.5px solid var(--kati-200)' }}>
          {(
            [
              { key: 'warmth', label: 'ความอุ่น', color: 'som', tip: 'หมุนขึ้นแล้วเนื้อเสียงอุ่นหนา ลดแหลมคมแบบเทปอนาล็อก' },
              { key: 'bounce', label: 'ความเด้ง', color: 'chayen', tip: 'หมุนขึ้นแล้วกรูฟกลองกับเบสเด้งกระชับขึ้น' },
              { key: 'density', label: 'ความแน่น', color: 'daeng', tip: 'หมุนขึ้นแล้วเติมเลเยอร์เครื่องดนตรีและแรงตีกลองให้เต็มขึ้น' },
              { key: 'laidBack', label: 'ความหน่วง', color: 'bua', tip: 'หมุนขึ้นแล้วสแนร์กับคอร์ดดึงหลังจังหวะแบบสบายๆ' },
              { key: 'wetness', label: 'บรรยากาศ', color: 'fa', tip: 'หมุนขึ้นแล้วเพิ่มเสียงก้องห้อง (Reverb) กับดีเลย์ให้กว้างขึ้น' },
              { key: 'complexity', label: 'ลูกเล่น', color: 'pueak', tip: 'หมุนขึ้นแล้วเพิ่มโน้ตส่ง ทรานซิชัน และคอร์ดสีสันมากขึ้น' },
            ] as const
          ).map((sl) => (
            <Knob
              key={sl.key}
              label={sl.label}
              tooltip={sl.tip}
              value={sliders[sl.key]}
              min={0}
              max={1}
              step={0.05}
              defaultValue={0.5}
              color={sl.color}
              onChange={(val) => setSliders((prev) => ({ ...prev, [sl.key]: val }))}
              onCommit={() => regenerateWith({ seed: project.seed })}
            />
          ))}
        </div>
      </section>

      {/* Quick Template Switcher & Seed History (GEN-03) */}
      <section className="yk-surface" aria-label="เทมเพลตและประวัติ Seed">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {SONG_TEMPLATES.map((tpl) => (
            <Button
              key={tpl.id}
              onClick={() => {
                const n = Number.parseInt(tpl.id.slice(1), 10) || 1;
                const gw: Record<GenreId, number> = { rnb: 0, swag: 0, gfunk: 0, ballad: 0 };
                gw[tpl.genre] = 1;
                regenerateWith({
                  seed: 1000 + n * 101,
                  genreWeights: gw,
                  templateId: tpl.id,
                  bpm: tpl.bpm,
                  keyRoot: tpl.keyRoot,
                  scale: tpl.scale,
                  detuneCents: tpl.detuneCents,
                  swingPercent: tpl.swingPercent,
                });
              }}
              style={{ fontSize: 12, padding: '0 8px' }}
            >
              <span className="mono">{tpl.id}</span> {tpl.name}
            </Button>
          ))}
        </div>
        {seedHistory.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--ink-700)' }}>ประวัติ Seed ({seedHistory.length}/30):</span>
            {seedHistory.slice(0, 8).map((entry) => (
              <Button
                key={`${entry.seed}_${entry.createdAt}`}
                pill
                onClick={() => regenerateWith({ seed: entry.seed, genreWeights: entry.genreWeights })}
                style={{ fontSize: 11, padding: '0 8px' }}
              >
                #{entry.seed}
              </Button>
            ))}
          </div>
        )}
      </section>

      {/* TOOL-09: Variation A/B/C/D (0..100%) */}
      <section className="yk-surface" aria-label="Variation A/B/C/D">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <strong style={{ fontSize: 14 }}>Variation A / B / C / D (คุมความต่าง 0–100%)</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            {(['A', 'B', 'C', 'D'] as const).map((slot) => (
              <Button
                key={slot}
                pill
                color={variationSlot === slot ? 'bua' : undefined}
                onClick={() => {
                  setVariationSlot(slot);
                  const varied = applyVariationToNotes(project.notes, slot, variationAmount);
                  onCommitProject({ ...project, notes: varied, updatedAt: new Date().toISOString() }, `variation_${slot}`);
                }}
              >
                {slot}
              </Button>
            ))}
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span className="mono">{variationAmount}%</span>
              <input
                type="range"
                aria-label="ความต่าง Variation"
                min={0}
                max={100}
                value={variationAmount}
                onChange={(e) => setVariationAmount(Number(e.target.value))}
              />
            </label>
          </div>
        </div>
      </section>

      {/* TOOL-01: 4x4 Multi-Touch Pad + 4 Banks + Note Repeat + Live Record */}
      <section className="yk-surface" aria-label="Pad 4x4">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <strong style={{ fontSize: 15 }}>Pad 4×4 ({currentBank?.name})</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {PAD_BANKS.map((b, idx) => (
              <Button
                key={b.name}
                pill
                color={padBankIdx === idx ? 'anchan' : undefined}
                onClick={() => setPadBankIdx(idx)}
                style={{ padding: '0 10px', fontSize: 12 }}
              >
                {String.fromCharCode(65 + idx)}
              </Button>
            ))}
            <select
              aria-label="Note Repeat"
              value={noteRepeatDiv}
              onChange={(e) => setNoteRepeatDiv(e.target.value as typeof noteRepeatDiv)}
            >
              <option value="off">Repeat: ปิด</option>
              <option value="1/8">Repeat 1/8</option>
              <option value="1/16">Repeat 1/16</option>
              <option value="1/16T">Repeat 1/16T</option>
              <option value="1/32">Repeat 1/32</option>
            </select>
            <Button
              color={liveRecording ? 'daeng' : undefined}
              onClick={() => setLiveRecording((r) => !r)}
            >
              {liveRecording ? 'กำลังอัดสด' : 'อัดสด Overdub'}
            </Button>
          </div>
        </div>

        {uiMode === 'pro' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 8, fontSize: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>Quantize {quantizePct}%</span>
              <input type="range" min={0} max={100} value={quantizePct} onChange={(e) => setQuantizePct(Number(e.target.value))} />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>Count-in</span>
              <select value={countInBars} onChange={(e) => setCountInBars(Number(e.target.value))}>
                <option value={0}>ไม่มี</option>
                <option value={1}>1 ห้อง</option>
                <option value={2}>2 ห้อง</option>
              </select>
            </label>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
          {currentBank?.pads.map((p, idx) => (
            <Pad
              key={`${padBankIdx}_${idx}`}
              label={p.label}
              subLabel={`T${String(p.trackIndex).padStart(2, '0')}`}
              color={p.color}
              striped={p.trackIndex >= 13}
              onTrigger={(vel) => handlePadDown(p.trackIndex, p.midi, vel)}
              onRelease={() => handlePadUp(p.trackIndex, p.midi)}
            />
          ))}
        </div>
      </section>

      {/* TOOL-02: 8-Slot Diatonic Chord Pad */}
      <section className="yk-surface" aria-label="Chord Pad 8 ช่อง">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 8 }}>
          <strong style={{ fontSize: 15 }}>Chord Pad 8 ช่อง ({project.keyRoot} {project.scale})</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <select aria-label="Chord Extension" value={chordExt} onChange={(e) => setChordExt(e.target.value as typeof chordExt)}>
              <option value="triad">Triad</option>
              <option value="7th">7th</option>
              <option value="9th">9th (Y2K)</option>
              <option value="11th">11th</option>
            </select>
            <select aria-label="Inversion" value={chordInv} onChange={(e) => setChordInv(Number(e.target.value))}>
              <option value={0}>Root Pos</option>
              <option value={1}>1st Inv</option>
              <option value={2}>2nd Inv</option>
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
              <span>Strum {chordStrumMs}ms</span>
              <input type="range" min={0} max={45} value={chordStrumMs} onChange={(e) => setChordStrumMs(Number(e.target.value))} />
            </label>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
          {Array.from({ length: 8 }, (_, deg) => {
            const c = buildDiatonicChord(project.keyRoot, project.scale, deg, chordExt, chordInv);
            return (
              <div key={deg} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <Button color="chomphu" onClick={() => handleChordPadTrigger(deg, false)} style={{ width: '100%' }}>
                  {c.label}
                </Button>
                <Button onClick={() => handleChordPadTrigger(deg, true)} style={{ fontSize: 11, padding: '0 6px' }}>
                  ลงห้อง {(deg % 4) + 1}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 16-Track Cards with Lock / Re-roll Single Track / Solo (VIEW-01, ARR-05) */}
      <section className="yk-surface" aria-label="การ์ด 16 แทร็ก">
        <strong style={{ display: 'block', fontSize: 15, marginBottom: 8 }}>การ์ด 16 แทร็ก (ล็อก / สุ่มเฉพาะแทร็ก / ฟังเดี่ยว)</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: 8 }}>
          {project.tracks.map((tr) => {
            const isLocked = lockedTracks.includes(tr.trackIndex);
            return (
              <div key={tr.trackIndex} className="yk-band" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                  <TrackBadge trackIndex={tr.trackIndex} compact />
                  <span className="mono" style={{ fontSize: 11 }}>{tr.volumeDb.toFixed(1)}dB</span>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Button
                    aria-label={isLocked ? `ปลดล็อกแทร็ก ${tr.trackIndex}` : `ล็อกแทร็ก ${tr.trackIndex}`}
                    color={isLocked ? 'chayen' : undefined}
                    onClick={() =>
                      setLockedTracks((prev) =>
                        prev.includes(tr.trackIndex)
                          ? prev.filter((x) => x !== tr.trackIndex)
                          : [...prev, tr.trackIndex],
                      )
                    }
                    style={{ padding: '0 8px' }}
                  >
                    {isLocked ? <IconLock /> : <IconUnlock />}
                  </Button>
                  <Button
                    aria-label={`สุ่มแทร็ก ${tr.trackIndex} ใหม่`}
                    onClick={() => {
                      const lockAllExceptThis = project.tracks
                        .map((t) => t.trackIndex)
                        .filter((idx) => idx !== tr.trackIndex);
                      regenerateWith({ lockOverride: lockAllExceptThis });
                    }}
                    style={{ padding: '0 8px' }}
                  >
                    <IconDice size={15} />
                  </Button>
                  <Button
                    aria-label={`Solo แทร็ก ${tr.trackIndex}`}
                    color={tr.solo ? 'mint' : undefined}
                    onClick={() => {
                      const nextTracks = project.tracks.map((t) =>
                        t.trackIndex === tr.trackIndex ? { ...t, solo: !t.solo } : t,
                      );
                      liveAudioEngine.updateStripMix(
                        tr.trackIndex,
                        tr.volumeDb,
                        tr.pan,
                        tr.sendA,
                        tr.sendB,
                        1,
                        tr.mute,
                        !tr.solo,
                      );
                      onCommitProject({ ...project, tracks: nextTracks, updatedAt: new Date().toISOString() }, `solo_t${tr.trackIndex}`);
                    }}
                    style={{ padding: '0 8px', fontSize: 12 }}
                  >
                    S
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* TOOL-13: Metronome, Tuner & Hum-to-Key Helper */}
      <section className="yk-surface" aria-label="เครื่องมือเสริม Metronome & Tuner">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <strong style={{ fontSize: 14 }}>Metronome • Tuner • หาคีย์จากเสียงฮัม</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <Button color={metronomeOn ? 'mint' : undefined} onClick={() => setMetronomeOn((m) => !m)}>
              {metronomeOn ? 'เมโทรนอม: เปิด' : 'เมโทรนอม: ปิด'}
            </Button>
            <Button color={tunerActive ? 'daeng' : 'anchan'} onClick={() => void handleMicTuner()}>
              {tunerActive ? 'กำลังฟังเสียงฮัม...' : 'วัดเสียงฮัม / Tuner'}
            </Button>
            <span className="mono" style={{ fontSize: 12, color: 'var(--ink-700)' }}>
              {tunerNote}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

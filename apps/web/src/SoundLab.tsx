import { useEffect, useRef, useState } from 'react';
import { ENGINE_KIND, type EngineKindId } from '@y2k/contracts';
import { KATI_TOKENS, LUKCHUP_TOKENS } from '@y2k/ui-kit';

interface EngineMeta {
  kind: EngineKindId;
  name: string;
  macros: readonly string[];
  notes: readonly { label: string; midi: number }[];
}

const ENGINES: readonly EngineMeta[] = [
  {
    kind: ENGINE_KIND.VintageEp,
    name: 'Vintage EP (Rhodes/Wurli)',
    macros: ['Tine', 'Bell', 'Key-Click', 'Warmth', 'Bark', 'Trem Rate', 'Trem Depth', 'Rel Noise'],
    notes: [
      { label: 'D3', midi: 50 },
      { label: 'F3', midi: 53 },
      { label: 'A3', midi: 57 },
      { label: 'C4', midi: 60 },
      { label: 'E4', midi: 64 },
      { label: 'G4', midi: 67 },
    ],
  },
  {
    kind: ENGINE_KIND.GFunkLead,
    name: 'G-Funk Lead',
    macros: ['Glide', 'Vib Rate', 'Vib Delay', 'Detune', 'Cutoff', 'Resonance', 'Drive', 'Formant'],
    notes: [
      { label: 'G4', midi: 67 },
      { label: 'Bb4', midi: 70 },
      { label: 'C5', midi: 72 },
      { label: 'D5', midi: 74 },
      { label: 'F5', midi: 77 },
      { label: 'G5', midi: 79 },
    ],
  },
  {
    kind: ENGINE_KIND.PluckClav,
    name: 'Pluck & Clav',
    macros: ['Mode', 'Bright', 'Pick Pos', 'Body', 'Staccato', 'Hammer', 'Drive', 'Width'],
    notes: [
      { label: 'F3', midi: 53 },
      { label: 'Ab3', midi: 56 },
      { label: 'C4', midi: 60 },
      { label: 'Eb4', midi: 63 },
      { label: 'G4', midi: 67 },
      { label: 'Bb4', midi: 70 },
    ],
  },
  {
    kind: ENGINE_KIND.BalladStrings,
    name: '90s Ballad Strings & Pad',
    macros: ['Attack', 'Ensemble', 'Warmth', 'Bow Noise', 'Chorus Spd', 'Formant', 'Release', 'Lush Pad'],
    notes: [
      { label: 'B3', midi: 59 },
      { label: 'D#4', midi: 63 },
      { label: 'F#4', midi: 66 },
      { label: 'A#4', midi: 70 },
      { label: 'C#5', midi: 73 },
      { label: 'F#5', midi: 78 },
    ],
  },
  {
    kind: ENGINE_KIND.AnalogBass,
    name: 'Analog Bass',
    macros: ['Mode', 'Sub', 'Cutoff', 'Env Depth', 'Punch', 'Drive', 'Glide', 'Harmonics'],
    notes: [
      { label: 'E1', midi: 28 },
      { label: 'G1', midi: 31 },
      { label: 'A1', midi: 33 },
      { label: 'C2', midi: 36 },
      { label: 'D2', midi: 38 },
      { label: 'F2', midi: 41 },
    ],
  },
  {
    kind: ENGINE_KIND.ProDrums,
    name: 'Pro Drum Synth (8 Kits)',
    macros: ['Kit', 'Tune', 'Decay', 'Punch', 'Tone', 'Drive', 'Room', 'Snap'],
    notes: [
      { label: 'Kick', midi: 36 },
      { label: 'Snare', midi: 38 },
      { label: 'Clap', midi: 39 },
      { label: 'Rim', midi: 37 },
      { label: 'CH', midi: 42 },
      { label: 'OH', midi: 46 },
      { label: 'Shaker', midi: 70 },
      { label: 'Crash', midi: 49 },
    ],
  },
];

interface SavedLabPreset {
  name: string;
  engineKind: EngineKindId;
  macros: number[];
}

const STORAGE_KEY = 'y2k_sound_lab_presets_v1';

interface SoundLabProps {
  ensureWorklet: () => Promise<{ ctx: AudioContext; node: AudioWorkletNode }>;
  scopeSamples: number[];
  peak: number;
}

export function SoundLab({ ensureWorklet, scopeSamples, peak }: SoundLabProps) {
  const [engineIdx, setEngineIdx] = useState(0);
  const [macros, setMacros] = useState<number[]>([0.5, 0.5, 0.4, 0.5, 0.45, 0.4, 0.3, 0.35]);
  const [presetName, setPresetName] = useState('');
  const [saved, setSaved] = useState<SavedLabPreset[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as SavedLabPreset[]) : [];
    } catch {
      return [];
    }
  });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const currentEngine = ENGINES[engineIdx] ?? ENGINES[0];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = KATI_TOKENS.kati100;
    ctx.fillRect(0, 0, w, h);

    // Center baseline
    ctx.strokeStyle = KATI_TOKENS.kati200;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Waveform
    if (scopeSamples.length > 1) {
      ctx.strokeStyle = LUKCHUP_TOKENS.anchan.deep;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < scopeSamples.length; i += 1) {
        const x = (i / (scopeSamples.length - 1)) * w;
        const y = h / 2 - (scopeSamples[i] ?? 0) * (h * 0.42);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }, [scopeSamples]);

  const selectEngine = async (idx: number) => {
    setEngineIdx(idx);
    const meta = ENGINES[idx];
    if (!meta) return;
    const { node } = await ensureWorklet();
    node.port.postMessage({ type: 'setEngine', trackIdx: 0, engineKind: meta.kind, seed: 42 });
    macros.forEach((v, mIdx) => {
      node.port.postMessage({ type: 'setMacro', trackIdx: 0, macroIdx: mIdx, value: v });
    });
  };

  const updateMacro = async (macroIdx: number, val: number) => {
    const next = [...macros];
    next[macroIdx] = val;
    setMacros(next);
    const { node } = await ensureWorklet();
    node.port.postMessage({ type: 'setMacro', trackIdx: 0, macroIdx, value: val });
  };

  const triggerNote = async (midi: number) => {
    const { node } = await ensureWorklet();
    if (!currentEngine) return;
    node.port.postMessage({ type: 'setEngine', trackIdx: 0, engineKind: currentEngine.kind, seed: 42 });
    macros.forEach((v, mIdx) => {
      node.port.postMessage({ type: 'setMacro', trackIdx: 0, macroIdx: mIdx, value: v });
    });
    node.port.postMessage({ type: 'noteOn', trackIdx: 0, midiNote: midi, velocity: 112 });
  };

  const releaseNote = async (midi: number) => {
    const { node } = await ensureWorklet();
    node.port.postMessage({ type: 'noteOff', trackIdx: 0, midiNote: midi });
  };

  const savePreset = () => {
    if (!currentEngine) return;
    const clean = presetName.trim() || `${currentEngine.name} Custom`;
    const entry: SavedLabPreset = { name: clean, engineKind: currentEngine.kind, macros: [...macros] };
    const next = [entry, ...saved.filter((p) => p.name !== clean)].slice(0, 24);
    setSaved(next);
    setPresetName('');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage quota unavailable in restricted mode
    }
  };

  const loadPreset = async (p: SavedLabPreset) => {
    const idx = ENGINES.findIndex((e) => e.kind === p.engineKind);
    if (idx < 0) return;
    setEngineIdx(idx);
    setMacros([...p.macros]);
    const { node } = await ensureWorklet();
    node.port.postMessage({ type: 'setEngine', trackIdx: 0, engineKind: p.engineKind, seed: 42 });
    p.macros.forEach((v, mIdx) => {
      node.port.postMessage({ type: 'setMacro', trackIdx: 0, macroIdx: mIdx, value: v });
    });
  };

  if (!currentEngine) return null;

  return (
    <section
      aria-label="Sound Lab"
      style={{
        backgroundColor: KATI_TOKENS.kati0,
        border: `1.5px solid ${KATI_TOKENS.kati200}`,
        borderRadius: '14px',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: '18px' }}>Sound Lab (6 Engines)</h2>
        <span style={{ fontSize: '12px', color: KATI_TOKENS.ink700 }}>
          Peak {peak.toFixed(2)}
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {ENGINES.map((eng, idx) => (
          <button
            key={eng.name}
            type="button"
            onClick={() => void selectEngine(idx)}
            style={{
              minHeight: '44px',
              padding: '8px 12px',
              borderRadius: '999px',
              border: `1.5px solid ${LUKCHUP_TOKENS.anchan.deep}`,
              backgroundColor: idx === engineIdx ? LUKCHUP_TOKENS.anchan.fill : KATI_TOKENS.kati100,
              color: KATI_TOKENS.ink900,
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            {eng.name}
          </button>
        ))}
      </div>

      <canvas
        ref={canvasRef}
        width={340}
        height={80}
        style={{
          width: '100%',
          height: '80px',
          borderRadius: '8px',
          border: `1.5px solid ${KATI_TOKENS.kati200}`,
        }}
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
        {currentEngine.notes.map((n) => (
          <button
            key={n.label}
            type="button"
            onPointerDown={() => void triggerNote(n.midi)}
            onPointerUp={() => void releaseNote(n.midi)}
            style={{
              minHeight: '48px',
              borderRadius: '14px',
              border: `1.5px solid ${LUKCHUP_TOKENS.chomphu.deep}`,
              backgroundColor: LUKCHUP_TOKENS.chomphu.fill,
              color: KATI_TOKENS.ink900,
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: `0 2px 0 ${LUKCHUP_TOKENS.chomphu.deep}`,
            }}
          >
            {n.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
        {currentEngine.macros.map((label, mIdx) => (
          <label key={label} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px' }}>
            <span>
              {label}: {Math.round((macros[mIdx] ?? 0.5) * 100)}%
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={macros[mIdx] ?? 0.5}
              onChange={(e) => void updateMacro(mIdx, Number(e.target.value))}
            />
          </label>
        ))}
      </div>

      <div style={{ display: 'flex', gap: '8px' }}>
        <input
          type="text"
          value={presetName}
          onChange={(e) => setPresetName(e.target.value)}
          aria-label="Preset name"
          style={{
            flex: 1,
            minHeight: '44px',
            fontSize: '16px',
            padding: '0 10px',
            borderRadius: '8px',
            border: `1.5px solid ${KATI_TOKENS.kati200}`,
            backgroundColor: KATI_TOKENS.kati0,
            color: KATI_TOKENS.ink900,
          }}
        />
        <button
          type="button"
          onClick={savePreset}
          style={{
            minHeight: '44px',
            padding: '0 16px',
            borderRadius: '8px',
            border: `1.5px solid ${LUKCHUP_TOKENS.mint.deep}`,
            backgroundColor: LUKCHUP_TOKENS.mint.fill,
            color: KATI_TOKENS.ink900,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          บันทึก Preset
        </button>
      </div>

      {saved.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {saved.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => void loadPreset(p)}
              style={{
                minHeight: '36px',
                padding: '4px 10px',
                borderRadius: '8px',
                border: `1px solid ${KATI_TOKENS.ink500}`,
                backgroundColor: KATI_TOKENS.kati100,
                color: KATI_TOKENS.ink900,
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

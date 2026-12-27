import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hashStereoPcmF32 } from '@y2k/audio-engine';
import type { GenreId, ProjectV1 } from '@y2k/contracts';
import {
  generateVerifiedSong,
  SONG_TEMPLATES,
  TICKS_PER_BAR,
  type SongTemplateSpec,
} from '@y2k/music-engine';
import {
  BottomSheet,
  Button,
  IconArrange,
  IconBeat,
  IconDice,
  IconExport,
  IconListen,
  IconMix,
  IconMoon,
  IconNotes,
  IconPlay,
  IconRedo,
  IconStop,
  IconSun,
  IconUndo,
  Meter,
  StepCell,
  TrackBadge,
  type LukchupColorKey,
} from '@y2k/ui-kit';
import { liveAudioEngine, type LiveMeterSnapshot } from './audio/live-engine.js';
import { SoundLab } from './SoundLab.js';
import { UiShowcase } from './UiShowcase.js';

type MainTab = 'beat' | 'arrange' | 'notes' | 'mix' | 'listen';
type RouteView = 'app' | 'ui' | 'sound-lab';

interface SpikeAResult {
  workletHash: string;
  workerHash: string;
  match: boolean;
  frames: number;
}

interface SpikeBResult {
  written: number;
  fileSize: number;
  headValid: boolean;
  tailValid: boolean;
  elapsedMs: number;
}

declare global {
  interface Window {
    __Y2K_SPIKES__?: {
      runSpikeA: (frames?: number) => Promise<SpikeAResult>;
      runSpikeB: (targetBytes?: number) => Promise<SpikeBResult>;
    };
  }
}

interface GenreCardMeta {
  readonly id: GenreId;
  readonly titleTh: string;
  readonly titleEn: string;
  readonly descTh: string;
  readonly bpmRange: string;
  readonly color: LukchupColorKey;
  readonly defaultTemplate: string;
}

function genreWeightsFor(genre: GenreId) {
  return {
    rnb: genre === 'rnb' ? 1 : 0,
    swag: genre === 'swag' ? 1 : 0,
    gfunk: genre === 'gfunk' ? 1 : 0,
    ballad: genre === 'ballad' ? 1 : 0,
  };
}

const GENRE_CARDS: readonly GenreCardMeta[] = [
  {
    id: 'rnb',
    titleTh: 'อาร์แอนด์บี 2000s',
    titleEn: 'Y2K R&B',
    descTh: 'EP อุ่น เนื้อเสียงเนียน กรูฟสวิงแบบสยามสแควร์ยุค 2000',
    bpmRange: '86–104 BPM',
    color: 'pueak',
    defaultTemplate: 'T01',
  },
  {
    id: 'swag',
    titleTh: 'สแวก / ฮิปฮอป',
    titleEn: 'Swag / Hip-Hop',
    descTh: '808 หนัก แคลปคม คลาฟดีดสับจังหวะสไตล์เนปจูนส์',
    bpmRange: '94–112 BPM',
    color: 'daeng',
    defaultTemplate: 'T04',
  },
  {
    id: 'gfunk',
    titleTh: 'จี-ฟังก์ เวสต์โคสต์',
    titleEn: 'G-Funk',
    descTh: 'ลีดซินธ์ลากพอร์ตาเมนโต เบสหมูกึ๋น กรูฟโยกช้าๆ',
    bpmRange: '88–98 BPM',
    color: 'mint',
    defaultTemplate: 'T07',
  },
  {
    id: 'ballad',
    titleTh: 'บัลลาด 90s สตริงส์',
    titleEn: '90s Ballad',
    descTh: 'วงสตริงส์นำหวานละมุน เปียโนไฟฟ้า ช่วงฮุคกว้างเต็ม',
    bpmRange: '72–88 BPM',
    color: 'fa',
    defaultTemplate: 'T02',
  },
];

function detectRoute(): RouteView {
  if (typeof window === 'undefined') return 'app';
  const hash = window.location.hash.toLowerCase();
  const path = window.location.pathname.toLowerCase();
  if (hash === '#/ui' || path.endsWith('/ui')) return 'ui';
  if (hash === '#/sound-lab' || path.endsWith('/sound-lab')) return 'sound-lab';
  return 'app';
}

function formatBarBeat16th(sample: number, sampleRate: number, bpm: number): string {
  const sec = Math.max(0, sample / Math.max(1, sampleRate));
  const beatsTotal = sec * (bpm / 60);
  const bar = Math.floor(beatsTotal / 4) + 1;
  const beat = Math.floor(beatsTotal % 4) + 1;
  const sixteenth = Math.floor((beatsTotal * 4) % 4) + 1;
  return `${String(bar).padStart(2, '0')}:${beat}:${sixteenth}`;
}

export function App() {
  const [route, setRoute] = useState<RouteView>(() => detectRoute());
  const [theme, setTheme] = useState<'kati' | 'night'>(() => {
    try {
      return localStorage.getItem('y2k-theme') === 'night' ? 'night' : 'kati';
    } catch {
      return 'kati';
    }
  });
  const [uiMode, setUiMode] = useState<'simple' | 'pro'>('simple');
  const [activeTab, setActiveTab] = useState<MainTab>('beat');
  const [selectedGenre, setSelectedGenre] = useState<GenreId>('rnb');
  const [project, setProject] = useState<ProjectV1 | null>(null);
  const [playing, setPlaying] = useState(false);
  const [meter, setMeter] = useState<LiveMeterSnapshot>({
    peak: 0,
    rms: 0,
    playheadSample: 0,
    lufsIntegrated: -70,
    lufsShortTerm: -70,
    truePeakDbtp: -70,
    scope: [],
  });
  const [tipDismissed, setTipDismissed] = useState(false);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [waitingSw, setWaitingSw] = useState<ServiceWorker | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [selectedDrumTrack, setSelectedDrumTrack] = useState<number>(1);
  const [editBar, setEditBar] = useState<number>(0);

  const projectRef = useRef<ProjectV1 | null>(null);
  projectRef.current = project;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('y2k-theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  useEffect(() => {
    const onHash = () => setRoute(detectRoute());
    const onSwUpdate = (ev: Event) => {
      const custom = ev as CustomEvent<{ worker?: ServiceWorker }>;
      if (custom.detail?.worker) setWaitingSw(custom.detail.worker);
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    window.addEventListener('y2k-sw-update', onSwUpdate);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
      window.removeEventListener('y2k-sw-update', onSwUpdate);
    };
  }, []);

  useEffect(() => {
    const unsubMeter = liveAudioEngine.onMeter(setMeter);
    const unsubState = liveAudioEngine.onState((s) => {
      setPlaying(s.playing);
      if (s.error) setStatusNote(s.error);
    });
    return () => {
      unsubMeter();
      unsubState();
    };
  }, []);

  // Preserve M0 Spike A & Spike B test hooks for Playwright verification
  useEffect(() => {
    const runSpikeA = async (frames = 4096): Promise<SpikeAResult> => {
      const wasmForWorker = await liveAudioEngine.loadWasmBytes();
      const workerHash = await new Promise<string>((resolve, reject) => {
        const worker = new Worker(new URL('./workers/spike-worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (ev: MessageEvent) => {
          const data = ev.data as { type?: string; hash?: string; message?: string };
          if (data.type === 'spikeA:ok' && data.hash) {
            worker.terminate();
            resolve(data.hash);
          } else if (data.type === 'error') {
            worker.terminate();
            reject(new Error(data.message ?? 'Worker error'));
          }
        };
        worker.postMessage(
          { type: 'spikeA', wasmBytes: wasmForWorker, sampleRate: 48_000, seed: 42, freqHz: 440, gain: 0.25, frames },
          [wasmForWorker],
        );
      });

      const captured = await liveAudioEngine.captureSpikeASine(frames);
      const workletHash = hashStereoPcmF32(captured.left, captured.right);
      return { workletHash, workerHash, match: workletHash === workerHash, frames };
    };

    const runSpikeB = async (targetBytes = 50 * 1024 * 1024): Promise<SpikeBResult> => {
      const t0 = performance.now();
      return new Promise<SpikeBResult>((resolve, reject) => {
        const worker = new Worker(new URL('./workers/spike-worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (ev: MessageEvent) => {
          const data = ev.data as {
            type?: string;
            written?: number;
            fileSize?: number;
            headValid?: boolean;
            tailValid?: boolean;
            message?: string;
          };
          if (data.type === 'spikeB:ok') {
            worker.terminate();
            resolve({
              written: data.written ?? 0,
              fileSize: data.fileSize ?? 0,
              headValid: Boolean(data.headValid),
              tailValid: Boolean(data.tailValid),
              elapsedMs: Math.round(performance.now() - t0),
            });
          } else if (data.type === 'error') {
            worker.terminate();
            reject(new Error(data.message ?? 'Spike B error'));
          }
        };
        worker.postMessage({ type: 'spikeB', targetBytes, chunkBytes: 4 * 1024 * 1024 });
      });
    };

    window.__Y2K_SPIKES__ = { runSpikeA, runSpikeB };
  }, []);

  const loadAndPlayProject = useCallback(async (nextProject: ProjectV1, autoPlay: boolean) => {
    setProject(nextProject);
    setStatusNote(null);
    await liveAudioEngine.loadProject(nextProject);
    if (autoPlay) {
      await liveAudioEngine.play(0);
    }
  }, []);

  const handleFirstLaunchCreate = useCallback(
    async (genre: GenreId, template?: SongTemplateSpec) => {
      const tplNum = Number.parseInt(template?.id.slice(1) ?? '1', 10) || 1;
      const next = template
        ? generateVerifiedSong({
            seed: 1000 + tplNum * 101,
            genreWeights: genreWeightsFor(template.genre),
            templateId: template.id,
          }).project
        : generateVerifiedSong({
            seed: (Date.now() & 0xfffffff) >>> 0,
            genreWeights: genreWeightsFor(genre),
          }).project;
      setSelectedGenre(template ? template.genre : genre);
      await loadAndPlayProject(next, true);
    },
    [loadAndPlayProject],
  );

  const handleReroll = useCallback(async () => {
    const next = generateVerifiedSong({
      genreWeights: genreWeightsFor(selectedGenre),
      seed: ((project?.seed ?? 1000) + 7919) >>> 0,
    }).project;
    await loadAndPlayProject(next, playing);
  }, [selectedGenre, project?.seed, playing, loadAndPlayProject]);

  const handleTogglePlay = useCallback(async () => {
    if (!project) return;
    if (playing) {
      liveAudioEngine.stop();
    } else {
      await liveAudioEngine.play();
    }
  }, [project, playing]);

  const handleToggleStep = useCallback(
    (stepIdx: number) => {
      if (!project) return;
      const tick = editBar * TICKS_PER_BAR + stepIdx * 240;
      const existingIdx = project.notes.findIndex(
        (n) => n.trackIndex === selectedDrumTrack && Math.abs(n.tick - tick) < 60,
      );
      const nextNotes =
        existingIdx >= 0
          ? project.notes.filter((_, idx) => idx !== existingIdx)
          : [
              ...project.notes,
              {
                id: `step_${selectedDrumTrack}_${tick}`,
                trackIndex: selectedDrumTrack,
                tick,
                durationTicks: 200,
                pitch: selectedDrumTrack === 1 ? 36 : selectedDrumTrack === 2 ? 38 : selectedDrumTrack === 3 ? 39 : selectedDrumTrack === 5 ? 42 : 46,
                velocity: stepIdx % 4 === 0 ? 112 : 88,
                microTimingMs: 0,
                fineTuneCents: 0,
                pan: 0,
                probability: 1,
                ratchet: 1,
              },
            ];
      const updated: ProjectV1 = { ...project, notes: nextNotes, updatedAt: new Date().toISOString() };
      setProject(updated);
      void liveAudioEngine.loadProject(updated);
    },
    [project, editBar, selectedDrumTrack],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'kati' ? 'night' : 'kati'));
  }, []);

  const currentBarStepSet = useMemo(() => {
    const activeSteps = new Set<number>();
    if (!project) return activeSteps;
    const barStart = editBar * TICKS_PER_BAR;
    const barEnd = barStart + TICKS_PER_BAR;
    for (const n of project.notes) {
      if (n.trackIndex === selectedDrumTrack && n.tick >= barStart && n.tick < barEnd) {
        const step = Math.floor((n.tick - barStart) / 240);
        if (step >= 0 && step < 16) activeSteps.add(step);
      }
    }
    return activeSteps;
  }, [project, editBar, selectedDrumTrack]);

  const playheadText = useMemo(() => {
    if (!project) return '01:1:1';
    return formatBarBeat16th(meter.playheadSample, liveAudioEngine.getSampleRate(), project.bpm);
  }, [project, meter.playheadSample]);

  if (route === 'ui') {
    return (
      <UiShowcase
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => {
          window.location.hash = '#/';
          setRoute('app');
        }}
      />
    );
  }

  if (route === 'sound-lab') {
    return (
      <SoundLab
        ensureWorklet={() => liveAudioEngine.ensureWorkletHandle()}
        scopeSamples={[...meter.scope]}
        peak={meter.peak}
      />
    );
  }

  // MOB-11: First-launch single screen — 4 Genre Cards + 1-tap "สร้างบีท" -> generates & plays immediately!
  if (!project) {
    return (
      <div style={{ height: '100dvh', overflowY: 'auto', overflowX: 'hidden', backgroundColor: 'var(--kati-50)' }}>
        <div className="yk-content-inner" style={{ padding: '14px 12px 28px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 22, letterSpacing: '-0.02em' }}>y2k-beatstation</h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--ink-700)' }}>
                สตูดิโอทำบีทยุค 2000 ออฟไลน์ — เลือกแนวแล้วกดสร้างบีทได้ทันที
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button
                aria-label="สลับธีม"
                onClick={toggleTheme}
                style={{ padding: '0 10px' }}
              >
                {theme === 'kati' ? <IconMoon /> : <IconSun />}
              </Button>
              <Button
                onClick={() => {
                  window.location.hash = '#/ui';
                  setRoute('ui');
                }}
                style={{ padding: '0 10px', fontSize: 13 }}
              >
                UI Kit
              </Button>
            </div>
          </header>

          {waitingSw && (
            <div className="yk-band" role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 13 }}>มีเวอร์ชันใหม่พร้อมใช้งาน — งานปัจจุบันยังปลอดภัย</span>
              <Button
                color="mint"
                onClick={() => {
                  waitingSw.postMessage({ type: 'SKIP_WAITING' });
                  window.location.reload();
                }}
              >
                อัปเดตเลย
              </Button>
            </div>
          )}

          <section
            aria-label="เลือกแนวเพลง"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: 10,
            }}
          >
            {GENRE_CARDS.map((card) => {
              const isSelected = selectedGenre === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  data-testid={`genre-card-${card.id}`}
                  onClick={() => setSelectedGenre(card.id)}
                  style={{
                    textAlign: 'left',
                    padding: 12,
                    minHeight: 112,
                    borderRadius: 'var(--radius-md)',
                    border: `1.5px solid ${isSelected ? `var(--lc-${card.color}-deep)` : 'var(--kati-200)'}`,
                    backgroundColor: isSelected ? `var(--lc-${card.color}-fill)` : 'var(--kati-0)',
                    color: isSelected ? 'var(--ink-on-fill)' : 'var(--ink-900)',
                    boxShadow: `0 2px 0 ${isSelected ? `var(--lc-${card.color}-deep)` : 'var(--kati-200)'}`,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 6,
                    touchAction: 'manipulation',
                  }}
                >
                  <div>
                    <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 16 }}>
                      {card.titleTh}
                    </div>
                    <div style={{ fontSize: 12, opacity: 0.85, marginTop: 2 }}>{card.descTh}</div>
                  </div>
                  <div className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                    {card.titleEn} • {card.bpmRange}
                  </div>
                </button>
              );
            })}
          </section>

          <Button
            data-testid="create-beat-cta"
            color="bua"
            pill
            onClick={() => void handleFirstLaunchCreate(selectedGenre)}
            style={{ width: '100%', minHeight: 54, fontSize: 17 }}
          >
            <IconPlay />
            <span>สร้างบีทและเล่นทันที</span>
          </Button>

          <section className="yk-surface" aria-label="12 เทมเพลตมาตรฐาน Y2K">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <strong style={{ fontSize: 14 }}>หรือเลือกจาก 12 เทมเพลตต้นแบบ</strong>
              <span className="mono" style={{ fontSize: 12, color: 'var(--ink-500)' }}>T01–T12</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {SONG_TEMPLATES.map((tpl) => (
                <Button
                  key={tpl.id}
                  data-testid={`template-btn-${tpl.id}`}
                  onClick={() => void handleFirstLaunchCreate(tpl.genre, tpl)}
                  style={{ fontSize: 12, padding: '0 10px' }}
                >
                  <span className="mono">{tpl.id}</span>
                  <span>{tpl.name}</span>
                </Button>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // Main 4-row Mobile-First Studio Shell (MOB-01..MOB-10)
  return (
    <div className="yk-shell" data-testid="studio-shell">
      {/* Row 1: 48px Header */}
      <header className="yk-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <Button
            aria-label="กลับหน้าเลือกแนว"
            onClick={() => {
              liveAudioEngine.stop();
              setProject(null);
            }}
            style={{ minWidth: 44, padding: '0 8px' }}
          >
            &lt;
          </Button>
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 700,
              fontSize: 15,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {project.title}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <Button
            aria-label="Undo"
            state="disabled"
            style={{ minWidth: 44, padding: '0 8px' }}
          >
            <IconUndo size={16} />
          </Button>
          <Button
            aria-label="Redo"
            state="disabled"
            style={{ minWidth: 44, padding: '0 8px' }}
          >
            <IconRedo size={16} />
          </Button>
          <Button
            data-testid="mode-toggle"
            color={uiMode === 'pro' ? 'anchan' : undefined}
            onClick={() => setUiMode((m) => (m === 'simple' ? 'pro' : 'simple'))}
            style={{ padding: '0 10px', fontSize: 12 }}
          >
            {uiMode === 'simple' ? 'Simple' : 'Pro'}
          </Button>
          <Button
            aria-label="สลับธีม"
            onClick={toggleTheme}
            style={{ minWidth: 44, padding: '0 8px' }}
          >
            {theme === 'kati' ? <IconMoon size={16} /> : <IconSun size={16} />}
          </Button>
          <Button
            aria-label="ส่งออก"
            color="mint"
            onClick={() => setExportSheetOpen(true)}
            style={{ minWidth: 44, padding: '0 10px' }}
          >
            <IconExport size={16} />
          </Button>
        </div>
      </header>

      {/* Row 2: Single-Axis Scrollable Workspace */}
      <main className="yk-content">
        <div className="yk-content-inner" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {waitingSw && (
            <div className="yk-band" role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 13 }}>มีเวอร์ชันใหม่พร้อมอัปเดต — กดเมื่อพร้อม</span>
              <Button
                color="mint"
                onClick={() => {
                  waitingSw.postMessage({ type: 'SKIP_WAITING' });
                  window.location.reload();
                }}
              >
                อัปเดต
              </Button>
            </div>
          )}

          {!tipDismissed && (
            <div className="yk-band" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 13, color: 'var(--ink-700)' }}>
                แตะปุ่มสุ่มใหม่เพื่อสร้างกรูฟอีกแบบ หรือสลับ Pro เพื่อเปิดพารามิเตอร์ทั้งหมด
              </span>
              <Button onClick={() => setTipDismissed(true)} style={{ padding: '0 10px', fontSize: 12 }}>
                ปิด
              </Button>
            </div>
          )}

          {statusNote && (
            <div className="yk-band" role="alert" style={{ borderColor: 'var(--lc-daeng-deep)' }}>
              {statusNote}
            </div>
          )}

          {activeTab === 'beat' && (
            <>
              <section className="yk-surface" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <strong style={{ fontSize: 15 }}>สุ่มและปรับแต่งบีท</strong>
                  <div className="mono" style={{ fontSize: 12, color: 'var(--ink-700)' }}>
                    Seed #{project.seed} • {project.keyRoot} {project.scale} • {project.bpm} BPM
                  </div>
                </div>
                <Button color="chayen" onClick={() => void handleReroll()}>
                  <IconDice />
                  <span>สุ่มบีทใหม่</span>
                </Button>
              </section>

              {/* MOB-03: 2x8 Mobile Step Sequencer Preview */}
              <section className="yk-surface" aria-label="กลอง 2x8 สเต็ป">
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 8 }}>
                  <strong style={{ fontSize: 14 }}>ซีเควนเซอร์กลอง (2 แถว × 8 ช่อง)</strong>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {[0, 1, 2, 3].map((b) => (
                      <Button
                        key={b}
                        pill
                        color={editBar === b ? 'anchan' : undefined}
                        onClick={() => setEditBar(b)}
                        style={{ padding: '0 10px', fontSize: 12 }}
                      >
                        ห้อง {b + 1}
                      </Button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 8, marginBottom: 8 }}>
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
                        transform: selectedDrumTrack === ti ? 'translateY(-1px)' : 'none',
                      }}
                    >
                      <TrackBadge trackIndex={ti} compact />
                    </button>
                  ))}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(40px, 1fr))', gap: 4 }}>
                  {Array.from({ length: 16 }, (_, stepIdx) => (
                    <StepCell
                      key={stepIdx}
                      stepIndex={stepIdx}
                      active={currentBarStepSet.has(stepIdx)}
                      color="daeng"
                      onToggle={() => handleToggleStep(stepIdx)}
                    />
                  ))}
                </div>
              </section>
            </>
          )}

          {activeTab === 'arrange' && (
            <section className="yk-surface">
              <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>โครงสร้างเพลง ({project.sections.length} ท่อน)</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {project.sections.map((sec) => (
                  <div
                    key={sec.id}
                    className="yk-band"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                  >
                    <strong>{sec.name}</strong>
                    <span className="mono" style={{ fontSize: 12 }}>
                      ห้อง {sec.startBar + 1}–{sec.startBar + sec.lengthBars} ({sec.lengthBars} ห้อง) • พลังงาน {Math.round(sec.energyTarget * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeTab === 'notes' && (
            <section className="yk-surface">
              <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>โน้ตและสเกล ({project.notes.length} โน้ต)</h2>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-700)' }}>
                คีย์ {project.keyRoot} {project.scale} • ชดเชยจูน {project.detuneCents} cents • โหมด {uiMode === 'pro' ? 'Pro (แก้ไขละเอียด)' : 'Simple'}
              </p>
            </section>
          )}

          {activeTab === 'mix' && (
            <section className="yk-surface">
              <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>มิกเซอร์ 16 แทร็ก</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                {project.tracks.map((tr) => (
                  <div key={tr.trackIndex} className="yk-band" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <TrackBadge trackIndex={tr.trackIndex} compact />
                    <div className="mono" style={{ fontSize: 12 }}>
                      {tr.volumeDb.toFixed(1)} dB • Pan {tr.pan.toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeTab === 'listen' && (
            <section className="yk-surface">
              <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>ฟังเทียบและวัดระดับเสียง</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <Meter peak={meter.peak} rms={meter.rms} label="Master output" />
                <div className="mono" style={{ fontSize: 13 }}>
                  Integrated: {meter.lufsIntegrated.toFixed(1)} LUFS • Short-Term: {meter.lufsShortTerm.toFixed(1)} LUFS • Peak: {meter.truePeakDbtp.toFixed(2)} dBTP
                </div>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Row 3: Persistent 60px Transport Bar */}
      <section className="yk-transport" aria-label="Transport">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Button
            data-testid="transport-play"
            color={playing ? 'mint' : 'bua'}
            state={playing ? 'playing' : 'default'}
            onClick={() => void handleTogglePlay()}
            aria-label={playing ? 'หยุดเล่น' : 'เล่น'}
          >
            {playing ? <IconStop /> : <IconPlay />}
            <span>{playing ? 'หยุด' : 'เล่น'}</span>
          </Button>
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25 }}>
            <span className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
              {playheadText}
            </span>
            <span className="mono" style={{ fontSize: 11, color: 'var(--ink-700)' }}>
              {project.bpm} BPM • {project.keyRoot} {project.scale} • {project.detuneCents >= 0 ? `+${project.detuneCents}c` : `${project.detuneCents}c`}
            </span>
          </div>
        </div>
        <div style={{ width: 76 }}>
          <Meter peak={meter.peak} rms={meter.rms} label="Transport meter" />
        </div>
      </section>

      {/* Row 4: 60px + Safe-Area 5-Tab Bottom Navigation */}
      <nav className="yk-nav" aria-label="เมนูหลัก">
        {(
          [
            { id: 'beat', label: 'บีท', icon: <IconBeat /> },
            { id: 'arrange', label: 'โครงเพลง', icon: <IconArrange /> },
            { id: 'notes', label: 'โน้ต', icon: <IconNotes /> },
            { id: 'mix', label: 'มิกซ์', icon: <IconMix /> },
            { id: 'listen', label: 'ฟัง', icon: <IconListen /> },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            className="yk-nav-tab"
            aria-current={activeTab === tab.id ? 'page' : undefined}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      {/* MOB-06 / MOB-09: Backup & Export Sheet */}
      <BottomSheet open={exportSheetOpen} title="ส่งออกและสำรองโปรเจกต์" onClose={() => setExportSheetOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-700)' }}>
            แนะนำให้ส่งออกไฟล์สำรองโปรเจกต์ (.y2kproj.json) เก็บไว้เป็นระยะ เผื่อเบราว์เซอร์ล้างข้อมูลเครื่อง
          </p>
          <Button
            color="chayen"
            onClick={() => {
              const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `${project.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.y2kproj.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            ดาวน์โหลดสำรอง .y2kproj.json
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}

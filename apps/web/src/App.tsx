import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hashStereoPcmF32 } from '@y2k/audio-engine';
import type { GenreId, ProjectV1 } from '@y2k/contracts';
import {
  generateVerifiedSong,
  SeedHistory,
  SONG_TEMPLATES,
  type SeedHistoryEntry,
  type SongTemplateSpec,
} from '@y2k/music-engine';
import {
  BottomSheet,
  Button,
  IconArrange,
  IconBeat,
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
  type LukchupColorKey,
} from '@y2k/ui-kit';
import { liveAudioEngine, type LiveMeterSnapshot } from './audio/live-engine.js';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette.js';
import { SoundLab } from './SoundLab.js';
import {
  decodeProjectShareFragment,
  encodeProjectShareFragment,
  exportProjectJson,
  exportProjectPack,
  HistoryStore,
  importProjectJson,
  importProjectPack,
  projectDb,
  type ProjectSummary,
  type StoredSnapshot,
  type UserSampleAsset,
} from './state/project-store.js';
import { UiShowcase } from './UiShowcase.js';
import { ArrangeView } from './views/ArrangeView.js';
import { BeatView } from './views/BeatView.js';
import { ListenView } from './views/ListenView.js';
import { MixView } from './views/MixView.js';
import { NotesView } from './views/NotesView.js';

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
}

function genreWeightsFor(genre: GenreId): ProjectV1['genreWeights'] {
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
  },
  {
    id: 'swag',
    titleTh: 'สแวก / ฮิปฮอป',
    titleEn: 'Swag / Hip-Hop',
    descTh: '808 หนัก แคลปคม คลาฟดีดสับจังหวะสไตล์เนปจูนส์',
    bpmRange: '94–112 BPM',
    color: 'daeng',
  },
  {
    id: 'gfunk',
    titleTh: 'จี-ฟังก์ เวสต์โคสต์',
    titleEn: 'G-Funk',
    descTh: 'ลีดซินธ์ลากพอร์ตาเมนโต เบสหมูกึ๋น กรูฟโยกช้าๆ',
    bpmRange: '88–98 BPM',
    color: 'mint',
  },
  {
    id: 'ballad',
    titleTh: 'บัลลาด 90s สตริงส์',
    titleEn: '90s Ballad',
    descTh: 'วงสตริงส์นำหวานละมุน เปียโนไฟฟ้า ช่วงฮุคกว้างเต็ม',
    bpmRange: '72–88 BPM',
    color: 'fa',
  },
];

// TOOL-12: Computer typing keyboard -> chromatic piano notes (C4..C5)
const TYPING_KEY_MAP: Record<string, number> = {
  a: 60,
  w: 61,
  s: 62,
  e: 63,
  d: 64,
  f: 65,
  t: 66,
  g: 67,
  y: 68,
  h: 69,
  u: 70,
  j: 71,
  k: 72,
};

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
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [waitingSw, setWaitingSw] = useState<ServiceWorker | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [userSamples, setUserSamples] = useState<UserSampleAsset[]>([]);
  const [savedProjects, setSavedProjects] = useState<ProjectSummary[]>([]);
  const [snapshots, setSnapshots] = useState<StoredSnapshot[]>([]);
  const [snapshotName, setSnapshotName] = useState('');
  const [autosaveStatus, setAutosaveStatus] = useState<string>('บันทึกอัตโนมัติพร้อม');
  const [seedEntries, setSeedEntries] = useState<readonly SeedHistoryEntry[]>([]);

  const historyRef = useRef<HistoryStore | null>(null);
  const seedHistoryRef = useRef(new SeedHistory());
  const autosaveTimerRef = useRef<number | null>(null);
  const pressedTypingKeysRef = useRef(new Set<string>());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('y2k-theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(historyRef.current?.canUndo ?? false);
    setCanRedo(historyRef.current?.canRedo ?? false);
  }, []);

  const recordSeed = useCallback((p: ProjectV1) => {
    seedHistoryRef.current.push({
      seed: p.seed,
      title: p.title,
      genreWeights: p.genreWeights,
      bpm: p.bpm,
      keyRoot: p.keyRoot,
      scale: p.scale,
      createdAt: new Date().toISOString(),
    });
    setSeedEntries(seedHistoryRef.current.list());
  }, []);

  const openProjectFresh = useCallback(
    async (nextProject: ProjectV1, autoPlay: boolean) => {
      if (!historyRef.current) {
        historyRef.current = new HistoryStore(nextProject, 600);
      } else {
        historyRef.current.reset(nextProject, 'load');
      }
      setProject(nextProject);
      syncHistoryFlags();
      recordSeed(nextProject);
      setStatusNote(null);
      await liveAudioEngine.loadProject(nextProject);
      if (autoPlay) {
        await liveAudioEngine.play(0);
      }
      const snaps = await projectDb.listSnapshots(nextProject.id);
      setSnapshots(snaps);
    },
    [recordSeed, syncHistoryFlags],
  );

  // Commit discrete edit into HistoryStore + AudioWorklet + <1s debounced IndexedDB autosave (PRJ-01, PRJ-02)
  const commitProjectEdit = useCallback(
    (nextProject: ProjectV1, label: string) => {
      if (!historyRef.current) {
        historyRef.current = new HistoryStore(nextProject, 600);
      } else {
        historyRef.current.apply(nextProject, label);
      }
      setProject(nextProject);
      syncHistoryFlags();
      void liveAudioEngine.loadProject(nextProject);

      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
      setAutosaveStatus('กำลังบันทึก...');
      autosaveTimerRef.current = window.setTimeout(() => {
        void projectDb
          .saveProject(nextProject)
          .then(async () => {
            setAutosaveStatus('บันทึกในเครื่องแล้ว');
            setSavedProjects(await projectDb.listProjects());
          })
          .catch(() => setAutosaveStatus('ไม่สามารถบันทึก IndexedDB'));
      }, 750);
    },
    [syncHistoryFlags],
  );

  const previewProjectEdit = useCallback((nextProject: ProjectV1) => {
    if (historyRef.current) {
      historyRef.current.beginGesture('drag');
      historyRef.current.updateGesture(nextProject);
    }
    setProject(nextProject);
  }, []);

  const handleUndo = useCallback(() => {
    const prev = historyRef.current?.undo();
    if (!prev) return;
    setProject(prev);
    syncHistoryFlags();
    void liveAudioEngine.loadProject(prev);
  }, [syncHistoryFlags]);

  const handleRedo = useCallback(() => {
    const next = historyRef.current?.redo();
    if (!next) return;
    setProject(next);
    syncHistoryFlags();
    void liveAudioEngine.loadProject(next);
  }, [syncHistoryFlags]);

  // Initial URL fragment (#share=, #/listen, #/bench) & saved project list hydration (PRJ-02, PRJ-04)
  useEffect(() => {
    void (async () => {
      const list = await projectDb.listProjects();
      setSavedProjects(list);

      const hash = window.location.hash;
      if (hash.startsWith('#share=')) {
        try {
          const shared = await decodeProjectShareFragment(hash);
          if (shared) {
            await openProjectFresh(shared, false);
            setStatusNote('เปิดโปรเจกต์จากลิงก์แชร์เรียบร้อย');
          }
        } catch {
          setStatusNote('ลิงก์แชร์ไม่สมบูรณ์');
        }
      } else if (hash.toLowerCase() === '#/listen' || hash.toLowerCase() === '#/bench') {
        const tpl = generateVerifiedSong({
          seed: 1101,
          genreWeights: genreWeightsFor('rnb'),
          templateId: 'T01',
        }).project;
        await openProjectFresh(tpl, false);
        setActiveTab('listen');
      }
    })();
  }, [openProjectFresh]);

  useEffect(() => {
    const onHash = () => {
      setRoute(detectRoute());
      const h = window.location.hash.toLowerCase();
      if (h === '#/listen' || h === '#/bench') setActiveTab('listen');
    };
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

  const handleTogglePlay = useCallback(async () => {
    if (!project) return;
    if (playing) {
      liveAudioEngine.stop();
    } else {
      await liveAudioEngine.play();
    }
  }, [project, playing]);

  // TOOL-12: Desktop Keyboard Shortcuts & Computer Typing Keyboard
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (inField) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (e.code === 'Space' && project) {
        e.preventDefault();
        void handleTogglePlay();
        return;
      }
      if (project && ['1', '2', '3', '4', '5'].includes(e.key)) {
        const tabs: MainTab[] = ['beat', 'arrange', 'notes', 'mix', 'listen'];
        const t = tabs[Number(e.key) - 1];
        if (t) setActiveTab(t);
        return;
      }
      const lower = e.key.toLowerCase();
      const midi = TYPING_KEY_MAP[lower];
      if (project && midi !== undefined && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (!pressedTypingKeysRef.current.has(lower)) {
          pressedTypingKeysRef.current.add(lower);
          void liveAudioEngine.noteOn(10, midi, 96);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase();
      const midi = TYPING_KEY_MAP[lower];
      if (midi !== undefined && pressedTypingKeysRef.current.has(lower)) {
        pressedTypingKeysRef.current.delete(lower);
        liveAudioEngine.noteOff(10, midi);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [project, handleRedo, handleTogglePlay, handleUndo]);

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
      await openProjectFresh(next, true);
    },
    [openProjectFresh],
  );

  const handleLoadTemplateById = useCallback(
    (templateId: string) => {
      const tpl = SONG_TEMPLATES.find((t) => t.id === templateId);
      if (tpl) {
        void handleFirstLaunchCreate(tpl.genre, tpl);
      }
    },
    [handleFirstLaunchCreate],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'kati' ? 'night' : 'kati'));
  }, []);

  const paletteCommands = useMemo<PaletteCommand[]>(
    () => [
      { id: 'play', titleTh: playing ? 'หยุดเล่นบีท' : 'เล่นบีท', shortcut: 'Space', run: () => void handleTogglePlay() },
      { id: 'undo', titleTh: 'ย้อนกลับ (Undo)', shortcut: 'Ctrl+Z', run: handleUndo },
      { id: 'redo', titleTh: 'ทำซ้ำ (Redo)', shortcut: 'Ctrl+Shift+Z', run: handleRedo },
      { id: 'tab_beat', titleTh: 'ไปหน้า บีท (Beat)', shortcut: '1', run: () => setActiveTab('beat') },
      { id: 'tab_arrange', titleTh: 'ไปหน้า โครงเพลง (Arrange)', shortcut: '2', run: () => setActiveTab('arrange') },
      { id: 'tab_notes', titleTh: 'ไปหน้า โน้ต (Notes)', shortcut: '3', run: () => setActiveTab('notes') },
      { id: 'tab_mix', titleTh: 'ไปหน้า มิกซ์ (Mix)', shortcut: '4', run: () => setActiveTab('mix') },
      { id: 'tab_listen', titleTh: 'ไปหน้า ฟัง / วิเคราะห์ (Listen)', shortcut: '5', run: () => setActiveTab('listen') },
      { id: 'mode', titleTh: `สลับโหมดเป็น ${uiMode === 'simple' ? 'Pro' : 'Simple'}`, run: () => setUiMode((m) => (m === 'simple' ? 'pro' : 'simple')) },
      { id: 'theme', titleTh: 'สลับธีมกะทิ / กลางคืน', run: toggleTheme },
      { id: 'export', titleTh: 'เปิดหน้าส่งออกและสำรองโปรเจกต์', run: () => setExportSheetOpen(true) },
      {
        id: 'ui_kit',
        titleTh: 'เปิดหน้า UI Kit (/ui)',
        run: () => {
          window.location.hash = '#/ui';
          setRoute('ui');
        },
      },
    ],
    [handleRedo, handleTogglePlay, handleUndo, playing, toggleTheme, uiMode],
  );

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
              <Button aria-label="สลับธีม" onClick={toggleTheme} style={{ padding: '0 10px' }}>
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

          {/* PRJ-02: Recover / Open recent locally saved projects */}
          {savedProjects.length > 0 && (
            <section className="yk-surface" aria-label="โปรเจกต์ที่บันทึกในเครื่อง">
              <strong style={{ display: 'block', fontSize: 14, marginBottom: 8 }}>
                เปิดงานล่าสุดในเครื่อง ({savedProjects.length})
              </strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {savedProjects.slice(0, 6).map((sp) => (
                  <Button
                    key={sp.id}
                    color="mint"
                    onClick={() => {
                      void projectDb.loadProjectById(sp.id).then((loaded) => {
                        if (loaded) void openProjectFresh(loaded, false);
                      });
                    }}
                    style={{ fontSize: 12 }}
                  >
                    {sp.title} ({sp.bpm} BPM)
                  </Button>
                ))}
              </div>
            </section>
          )}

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

  // Main 4-row Mobile-First Studio Shell (MOB-01..MOB-10, VIEW-01..05)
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
              fontSize: 14,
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
            data-testid="undo-btn"
            aria-label="Undo"
            state={canUndo ? 'default' : 'disabled'}
            onClick={handleUndo}
            style={{ minWidth: 44, padding: '0 8px' }}
          >
            <IconUndo size={16} />
          </Button>
          <Button
            data-testid="redo-btn"
            aria-label="Redo"
            state={canRedo ? 'default' : 'disabled'}
            onClick={handleRedo}
            style={{ minWidth: 44, padding: '0 8px' }}
          >
            <IconRedo size={16} />
          </Button>
          <Button
            data-testid="mode-toggle"
            color={uiMode === 'pro' ? 'anchan' : undefined}
            onClick={() => setUiMode((m) => (m === 'simple' ? 'pro' : 'simple'))}
            style={{ padding: '0 8px', fontSize: 12 }}
          >
            {uiMode === 'simple' ? 'Simple' : 'Pro'}
          </Button>
          <Button aria-label="สลับธีม" onClick={toggleTheme} style={{ minWidth: 44, padding: '0 8px' }}>
            {theme === 'kati' ? <IconMoon size={16} /> : <IconSun size={16} />}
          </Button>
          <Button
            data-testid="export-open-btn"
            aria-label="ส่งออก"
            color="mint"
            onClick={() => setExportSheetOpen(true)}
            style={{ minWidth: 44, padding: '0 8px' }}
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
              <span style={{ fontSize: 12, color: 'var(--ink-700)' }}>
                {autosaveStatus} • กด Ctrl+K เปิด Command Palette หรือพิมพ์ A–K เล่นโน้ตสด
              </span>
              <Button onClick={() => setTipDismissed(true)} style={{ padding: '0 10px', fontSize: 12 }}>
                ปิด
              </Button>
            </div>
          )}

          {statusNote && (
            <div className="yk-band" role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 13 }}>{statusNote}</span>
              <Button onClick={() => setStatusNote(null)} style={{ padding: '0 10px', fontSize: 12 }}>
                ปิด
              </Button>
            </div>
          )}

          {activeTab === 'beat' && (
            <BeatView
              project={project}
              uiMode={uiMode}
              seedHistory={seedEntries}
              onCommitProject={commitProjectEdit}
              onPreviewProject={previewProjectEdit}
              onRecordSeed={recordSeed}
            />
          )}

          {activeTab === 'arrange' && (
            <ArrangeView project={project} uiMode={uiMode} onCommitProject={commitProjectEdit} />
          )}

          {activeTab === 'notes' && (
            <NotesView project={project} uiMode={uiMode} onCommitProject={commitProjectEdit} />
          )}

          {activeTab === 'mix' && (
            <MixView
              project={project}
              uiMode={uiMode}
              peak={meter.peak}
              rms={meter.rms}
              onCommitProject={commitProjectEdit}
              onPreviewProject={previewProjectEdit}
              onAttachSample={(filename, bytes) =>
                setUserSamples((prev) => [...prev, { id: `${Date.now()}_${filename}`, filename, bytes }])
              }
            />
          )}

          {activeTab === 'listen' && (
            <ListenView
              project={project}
              meter={meter}
              onCommitProject={commitProjectEdit}
              onLoadTemplateAndPlay={handleLoadTemplateById}
            />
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

      {/* PRJ-02 / PRJ-03 / PRJ-04: Project Backup, Snapshots, Import/Export & Share Link Sheet */}
      <BottomSheet open={exportSheetOpen} title="ส่งออก สำรอง และ Snapshot โปรเจกต์" onClose={() => setExportSheetOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-700)' }}>
            แนะนำให้ส่งออกไฟล์สำรองโปรเจกต์เก็บไว้เป็นระยะ เผื่อเบราว์เซอร์ล้างข้อมูลเครื่อง ({autosaveStatus})
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Button
              color="chayen"
              onClick={() => {
                const blob = new Blob([exportProjectJson(project)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${project.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.y2kproj.json`;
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
                  a.download = `${project.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.y2kpack`;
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
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(shareUrl);
                    }
                    setStatusNote(`สร้างลิงก์แชร์แล้ว (${frag.length} ตัวอักษร)`);
                    setExportSheetOpen(false);
                  })
                  .catch((err: unknown) => {
                    setStatusNote(err instanceof Error ? err.message : 'ไม่สามารถสร้างลิงก์แชร์ได้');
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
                    setUserSamples(unpacked.samples);
                    void openProjectFresh(unpacked.project, false);
                    setExportSheetOpen(false);
                  });
                } else {
                  void f.text().then((txt) => {
                    const loaded = importProjectJson(txt);
                    void openProjectFresh(loaded, false);
                    setExportSheetOpen(false);
                  });
                }
              }}
            />
          </label>

          {/* Named Snapshots (PRJ-02) */}
          <div className="yk-band" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>Snapshot มีชื่อ ({snapshots.length})</strong>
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
                    setSnapshots(await projectDb.listSnapshots(project.id));
                  });
                }}
              >
                บันทึก Snapshot
              </Button>
            </div>
            {snapshots.map((sn) => (
              <div key={sn.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 12 }}>{sn.name}</span>
                <Button onClick={() => commitProjectEdit(sn.project, `restore_${sn.name}`)} style={{ fontSize: 12 }}>
                  กู้คืน
                </Button>
              </div>
            ))}
          </div>
        </div>
      </BottomSheet>

      <CommandPalette open={paletteOpen} commands={paletteCommands} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}

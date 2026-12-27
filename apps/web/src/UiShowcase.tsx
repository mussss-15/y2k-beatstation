import { useState } from 'react';
import {
  BottomSheet,
  Button,
  EqCurve,
  Fader,
  Knob,
  LUKCHUP_TOKENS,
  Meter,
  Pad,
  StepCell,
  TRACK_VISUALS,
  TrackBadge,
  type ControlState,
  type EqBandPoint,
  type LukchupColorKey,
} from '@y2k/ui-kit';

const ALL_STATES: readonly ControlState[] = [
  'default',
  'focus',
  'pressed',
  'disabled',
  'loading',
  'error',
  'playing',
];

const STATE_LABELS_TH: Record<ControlState, string> = {
  default: 'ปกติ',
  focus: 'โฟกัส',
  pressed: 'กำลังกด',
  disabled: 'ปิดใช้งาน',
  loading: 'กำลังโหลด',
  error: 'ผิดพลาด',
  playing: 'กำลังเล่น',
};

export interface UiShowcaseProps {
  readonly theme: 'kati' | 'night';
  readonly onToggleTheme: () => void;
  readonly onBack: () => void;
}

/**
 * `/ui` Design System Showcase (UI-01..UI-05, MOB-02..MOB-06).
 * Displays all ui-kit components in all 7 states, Kati & Mangosteen Night themes,
 * all 12 Lukchup colors, all 16 TrackBadges (stripes on 13..16), and Thai vowel/tone test.
 */
export function UiShowcase({ theme, onToggleTheme, onBack }: UiShowcaseProps) {
  const [knobVal, setKnobVal] = useState(0.62);
  const [faderDb, setFaderDb] = useState(-3.5);
  const [steps, setSteps] = useState<boolean[]>(() =>
    Array.from({ length: 16 }, (_, i) => i % 4 === 0 || i === 10 || i === 14),
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [lastPadVel, setLastPadVel] = useState<number | null>(null);
  const [eqBands, setEqBands] = useState<EqBandPoint[]>([
    { freq: 90, gainDb: 2.5, q: 0.7 },
    { freq: 420, gainDb: -2.0, q: 1.2 },
    { freq: 2800, gainDb: 3.0, q: 1.1 },
    { freq: 10000, gainDb: 1.5, q: 0.7 },
  ]);

  const colorKeys = Object.keys(LUKCHUP_TOKENS) as LukchupColorKey[];

  return (
    <div style={{ height: '100dvh', overflowY: 'auto', overflowX: 'hidden', padding: 12 }}>
      <div className="yk-content-inner" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 32 }}>
        <header className="yk-surface" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 20 }}>Kati &amp; Lukchup UI Kit (/ui)</h1>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--ink-700)' }}>
              UI-01..UI-05 • 3 รัศมี (8/14/999) • เงาแข็ง 2px • ฟอนต์ Self-Host
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button color="anchan" onClick={onToggleTheme}>
              {theme === 'kati' ? 'สลับธีมกลางคืน' : 'สลับธีมกะทิ'}
            </Button>
            <Button onClick={onBack}>กลับสตูดิโอ</Button>
          </div>
        </header>

        {/* UI-03: Thai Typography & Vowel/Tone Clipping Verification */}
        <section className="yk-surface" aria-label="Thai Typography Check">
          <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>UI-03 ตัวอักษรไทย สระ และวรรณยุกต์</h2>
          <p data-testid="thai-tone-display" style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700, lineHeight: 1.55, margin: '4px 0' }}>
            ปู่ย่ำค่ำที่น้ำตื้น — Anuphan Display
          </p>
          <p data-testid="thai-tone-body" style={{ fontFamily: 'var(--font-body)', fontSize: 16, lineHeight: 1.6, margin: '4px 0' }}>
            ปู่ย่ำค่ำที่น้ำตื้น — IBM Plex Sans Thai (line-height ≥ 1.55 ห้ามตัดสระบน/ล่าง)
          </p>
          <p className="mono" style={{ fontSize: 15, margin: '4px 0', color: 'var(--ink-700)' }}>
            100.0 BPM • D Minor • -38c • 01:02:04 • -14.2 LUFS • -1.04 dBTP
          </p>
        </section>

        {/* UI-05: All 7 Button States */}
        <section className="yk-surface" aria-label="All 7 Control States">
          <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>UI-05 ปุ่มครบ 7 สถานะ</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {ALL_STATES.map((st) => (
              <Button
                key={st}
                data-testid={`ui-state-${st}`}
                color={st === 'default' || st === 'pressed' || st === 'focus' ? 'chayen' : undefined}
                state={st}
                style={st === 'focus' ? { outline: '2.5px solid var(--lc-anchan-deep)', outlineOffset: 2 } : undefined}
              >
                {STATE_LABELS_TH[st]} ({st})
              </Button>
            ))}
          </div>
        </section>

        {/* 12 Lukchup Swatches & 16 Track Badges (Tracks 13..16 striped) */}
        <section className="yk-surface" aria-label="16 Track Visual Mapping">
          <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>สีลูกชุบ 12 สี และแถบ 16 แทร็ก (แทร็ก 13–16 มีลายทแยง)</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {TRACK_VISUALS.map((tr) => (
              <TrackBadge key={tr.trackIndex} trackIndex={tr.trackIndex} />
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 8 }}>
            {colorKeys.map((ck) => (
              <div
                key={ck}
                style={{
                  backgroundColor: `var(--lc-${ck}-fill)`,
                  border: `1.5px solid var(--lc-${ck}-deep)`,
                  color: 'var(--ink-on-fill)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '6px 8px',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                <div>{LUKCHUP_TOKENS[ck].labelTh}</div>
                <div className="mono" style={{ fontSize: 11 }}>{ck}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Interactive Hardware Controls: Knob, Fader, Pad, Meter, EQ Curve, BottomSheet */}
        <section className="yk-surface" aria-label="Interactive Controls">
          <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>คอนโทรลฮาร์ดแวร์ (Knob, Fader, Pad, Meter, EQ, Sheet)</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16, marginBottom: 14 }}>
            <Knob
              label="Warmth"
              value={knobVal}
              min={0}
              max={1}
              defaultValue={0.5}
              color="som"
              onChange={setKnobVal}
            />
            <Fader
              label="Lead dB"
              value={faderDb}
              min={-36}
              max={6}
              color="bua"
              onChange={setFaderDb}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 160, flex: 1 }}>
              <Meter peak={0.78} rms={0.52} label="Master peak" />
              <Meter peak={0.98} rms={0.85} clipped label="Clip test" />
              <Pad
                label="กดตี Snare"
                subLabel={lastPadVel !== null ? `Vel ${lastPadVel}` : 'แตะบน/ล่างปรับแรง'}
                color="daeng"
                onTrigger={setLastPadVel}
              />
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <EqCurve
              bands={eqBands}
              onChangeBand={(idx, next) =>
                setEqBands((prev) => prev.map((b, i) => (i === idx ? next : b)))
              }
            />
          </div>

          <Button color="mint" onClick={() => setSheetOpen(true)}>
            เปิด Bottom Sheet 3 ระดับ (MOB-06)
          </Button>
        </section>

        {/* MOB-03: 2x8 Step Sequencer Grid */}
        <section className="yk-surface" aria-label="Mobile 2x8 Step Grid">
          <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>MOB-03 Step Grid 2 แถว x 8 ช่อง (≥ 40x44 px)</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(40px, 1fr))', gap: 4 }}>
            {steps.map((active, idx) => (
              <StepCell
                key={idx}
                stepIndex={idx}
                active={active}
                velocity={idx % 4 === 0 ? 115 : 88}
                playing={idx === 0}
                color="daeng"
                ratchet={idx === 14 ? 2 : 1}
                onToggle={() => setSteps((prev) => prev.map((v, i) => (i === idx ? !v : v)))}
              />
            ))}
          </div>
        </section>
      </div>

      <BottomSheet open={sheetOpen} title="รายละเอียดเครื่องมือ (3 ระดับ)" onClose={() => setSheetOpen(false)}>
        <p style={{ marginTop: 0 }}>
          Bottom Sheet นี้รองรับ 3 ระดับ (เล็ก / กลาง / เต็ม) ปิดได้ด้วยปุ่ม Esc, แตะพื้นหลัง หรือปุ่มย้อนกลับบน Android โดยไม่มี modal ซ้อน modal
        </p>
      </BottomSheet>
    </div>
  );
}

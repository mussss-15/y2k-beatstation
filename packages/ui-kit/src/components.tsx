import React, { useEffect, useRef, useState } from 'react';
import { TrackIcon } from './icons.js';
import { getTrackVisual, type LukchupColorKey } from './tokens.js';

export type ControlState = 'default' | 'focus' | 'pressed' | 'disabled' | 'loading' | 'error' | 'playing';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  readonly color?: LukchupColorKey | undefined;
  readonly pill?: boolean;
  readonly striped?: boolean;
  readonly state?: ControlState;
  readonly children: React.ReactNode;
}

/**
 * Tactile Y2K Button with 1.5px `deep` border on Lukchup fills, hard 2px shadow,
 * >= 44x44px hit target (MOB-02), and all 7 UI-05 states.
 */
export function Button({
  color,
  pill = false,
  striped = false,
  state = 'default',
  disabled,
  className = '',
  style,
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || state === 'disabled' || state === 'loading';
  const colorStyle: React.CSSProperties = color
    ? ({
        '--btn-bg': `var(--lc-${color}-fill)`,
        '--btn-border': `var(--lc-${color}-deep)`,
        '--btn-shadow': `var(--lc-${color}-deep)`,
        '--btn-fg': 'var(--ink-on-fill)',
        ...style,
      } as React.CSSProperties)
    : style ?? {};

  return (
    <button
      type="button"
      disabled={isDisabled}
      data-state={state}
      className={`yk-btn ${pill ? 'yk-pill' : ''} ${striped ? 'yk-striped' : ''} ${className}`.trim()}
      style={colorStyle}
      {...rest}
    >
      {state === 'loading' && <span className="yk-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

export interface TrackBadgeProps {
  readonly trackIndex: number;
  readonly compact?: boolean;
}

/**
 * Always displays track number + custom SVG icon + name + diagonal stripe on tracks 13..16 (§10.2).
 */
export function TrackBadge({ trackIndex, compact = false }: TrackBadgeProps) {
  const v = getTrackVisual(trackIndex);
  return (
    <span
      className={v.striped ? 'yk-striped' : ''}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: compact ? '2px 7px' : '4px 10px',
        borderRadius: 'var(--radius-pill)',
        border: `1.5px solid var(--lc-${v.color}-deep)`,
        backgroundColor: `var(--lc-${v.color}-fill)`,
        color: 'var(--ink-on-fill)',
        fontSize: compact ? 12 : 13,
        fontWeight: 700,
        lineHeight: 1.4,
        whiteSpace: 'nowrap',
      }}
    >
      <span className="mono">{String(v.trackIndex).padStart(2, '0')}</span>
      <TrackIcon trackIndex={v.trackIndex} size={14} />
      <span>{v.shortTh}</span>
    </span>
  );
}

export interface KnobProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  readonly unit?: string;
  readonly step?: number;
  readonly color?: LukchupColorKey;
  readonly disabled?: boolean;
  readonly tooltip?: string;
  readonly onChange: (val: number) => void;
  readonly onCommit?: (val: number) => void;
}

/**
 * MOB-05 Rotary Knob:
 * - Vertical drag to adjust; move finger sideways (>40px) for 4x fine precision
 * - Double-tap resets to defaultValue
 * - Long-press (500ms) opens inline numeric entry
 * - Floating value pill above finger while dragging
 */
export function Knob({
  label,
  value,
  min,
  max,
  defaultValue,
  unit = '',
  step = 0.01,
  color = 'anchan',
  disabled = false,
  tooltip,
  onChange,
  onCommit,
}: KnobProps) {
  const [dragging, setDragging] = useState(false);
  const [fineMode, setFineMode] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const dragStartRef = useRef<{ x: number; y: number; val: number; moved: boolean } | null>(null);
  const lastTapRef = useRef<number>(0);
  const longPressTimerRef = useRef<number | null>(null);

  const norm = Math.max(0, Math.min(1, (value - min) / Math.max(1e-6, max - min)));
  const angleDeg = -135 + norm * 270;

  const clampVal = (raw: number) => {
    const snapped = Math.round(raw / step) * step;
    return Number(Math.max(min, Math.min(max, snapped)).toFixed(4));
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      clearLongPress();
      onChange(defaultValue);
      onCommit?.(defaultValue);
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, y: e.clientY, val: value, moved: false };
    setDragging(true);
    setFineMode(false);

    longPressTimerRef.current = window.setTimeout(() => {
      if (dragStartRef.current && !dragStartRef.current.moved) {
        setDragging(false);
        setDraft(String(Number(value.toFixed(2))));
        setEditing(true);
      }
    }, 500);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStartRef.current;
    if (!st || !dragging) return;
    const dx = Math.abs(e.clientX - st.x);
    const dy = st.y - e.clientY;
    if (dx > 5 || Math.abs(dy) > 5) {
      st.moved = true;
      clearLongPress();
    }
    const isFine = dx > 40;
    setFineMode(isFine);
    const sensitivity = isFine ? 520 : 140;
    const next = clampVal(st.val + (dy / sensitivity) * (max - min));
    onChange(next);
  };

  const handlePointerUp = () => {
    clearLongPress();
    if (dragging) {
      setDragging(false);
      setFineMode(false);
      onCommit?.(value);
    }
    dragStartRef.current = null;
  };

  const formatted = `${step >= 1 ? Math.round(value) : value.toFixed(step >= 0.1 ? 1 : 2)}${unit}`;

  return (
    <div className="yk-knob-wrap" title={tooltip}>
      {dragging && (
        <div className="yk-knob-pill mono">
          {formatted}
          {fineMode ? ' (ละเอียด)' : ''}
        </div>
      )}
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-disabled={disabled}
        className="yk-knob-dial"
        style={
          {
            '--knob-deep': `var(--lc-${color}-deep)`,
            opacity: disabled ? 0.48 : 1,
          } as React.CSSProperties
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={(e) => {
          if (disabled) return;
          const delta = (max - min) * (e.shiftKey ? 0.01 : 0.05);
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            const n = clampVal(value + delta);
            onChange(n);
            onCommit?.(n);
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            const n = clampVal(value - delta);
            onChange(n);
            onCommit?.(n);
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange(defaultValue);
            onCommit?.(defaultValue);
          }
        }}
      >
        <svg width="42" height="42" viewBox="0 0 42 42" aria-hidden="true">
          <circle cx="21" cy="21" r="16" fill={`var(--lc-${color}-fill)`} stroke={`var(--lc-${color}-deep)`} strokeWidth="1.5" />
          <g transform={`rotate(${angleDeg} 21 21)`}>
            <line x1="21" y1="21" x2="21" y2="8" stroke="var(--ink-on-fill)" strokeWidth="2.6" strokeLinecap="round" />
          </g>
        </svg>
      </div>
      {editing ? (
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            const parsed = Number.parseFloat(draft);
            if (Number.isFinite(parsed)) {
              const clamped = clampVal(parsed);
              onChange(clamped);
              onCommit?.(clamped);
            }
            setEditing(false);
          }}
        >
          <input
            aria-label={`พิมพ์ค่า ${label}`}
            value={draft}
            onChange={(ev) => setDraft(ev.target.value)}
            onBlur={() => setEditing(false)}
            autoFocus
            style={{ width: 68, textAlign: 'center', padding: '2px 4px' }}
          />
        </form>
      ) : (
        <span className="mono" style={{ fontSize: 11, color: 'var(--ink-700)' }}>
          {formatted}
        </span>
      )}
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-900)', textAlign: 'center' }}>{label}</span>
    </div>
  );
}

export interface FaderProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly color?: LukchupColorKey;
  readonly unit?: string;
  readonly onChange: (val: number) => void;
  readonly onCommit?: (val: number) => void;
}

export function Fader({ label, value, min, max, color = 'mint', unit = ' dB', onChange, onCommit }: FaderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(false);
  const norm = Math.max(0, Math.min(1, (value - min) / Math.max(1e-6, max - min)));

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top - 12) / Math.max(1, rect.height - 24)));
    const next = Number((min + ratio * (max - min)).toFixed(1));
    onChange(next);
  };

  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <span className="mono" style={{ fontSize: 11, color: 'var(--ink-700)' }}>
        {value.toFixed(1)}
        {unit}
      </span>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        className="yk-fader-track"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setActive(true);
          updateFromClientY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (!active) return;
          updateFromClientY(e.clientY);
        }}
        onPointerUp={() => {
          if (active) {
            setActive(false);
            onCommit?.(value);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(Math.min(max, Number((value + 1).toFixed(1))));
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(Math.max(min, Number((value - 1).toFixed(1))));
          }
        }}
      >
        <div className="yk-fader-slot" />
        <div
          className="yk-fader-thumb"
          style={
            {
              bottom: `${Math.round(norm * 88 + 4)}px`,
              '--fader-fill': `var(--lc-${color}-fill)`,
              '--fader-deep': `var(--lc-${color}-deep)`,
            } as React.CSSProperties
          }
        />
      </div>
      <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
    </div>
  );
}

export interface StepCellProps {
  readonly stepIndex: number;
  readonly active: boolean;
  readonly velocity?: number;
  readonly playing?: boolean;
  readonly color?: LukchupColorKey;
  readonly probability?: number;
  readonly ratchet?: number;
  readonly onToggle: () => void;
}

export function StepCell({
  stepIndex,
  active,
  velocity = 100,
  playing = false,
  color = 'daeng',
  probability = 1,
  ratchet = 1,
  onToggle,
}: StepCellProps) {
  return (
    <button
      type="button"
      className="yk-step-cell"
      data-active={active}
      data-playing={playing}
      aria-pressed={active}
      aria-label={`Step ${stepIndex + 1}${active ? ` velocity ${velocity}` : ''}`}
      onClick={onToggle}
      style={
        {
          '--step-fill': `var(--lc-${color}-fill)`,
          '--step-deep': `var(--lc-${color}-deep)`,
        } as React.CSSProperties
      }
    >
      {active && (probability < 0.99 || ratchet > 1) && (
        <span className="mono" style={{ position: 'absolute', top: 2, right: 3, fontSize: 9, fontWeight: 700 }}>
          {ratchet > 1 ? `x${ratchet}` : `${Math.round(probability * 100)}%`}
        </span>
      )}
      <span
        style={{
          width: '100%',
          height: active ? `${Math.max(20, Math.round((velocity / 127) * 100))}%` : '4px',
          maxHeight: 24,
          borderRadius: 4,
          backgroundColor: active ? 'var(--ink-on-fill)' : 'var(--kati-200)',
          opacity: active ? 0.22 : 0.7,
        }}
      />
      <span className="mono" style={{ fontSize: 10, marginTop: 2 }}>
        {stepIndex + 1}
      </span>
    </button>
  );
}

export interface PadProps {
  readonly label: string;
  readonly subLabel?: string;
  readonly color: LukchupColorKey;
  readonly striped?: boolean;
  readonly onTrigger: (velocity: number) => void;
  readonly onRelease?: () => void;
}

export function Pad({ label, subLabel, color, striped = false, onTrigger, onRelease }: PadProps) {
  const [pressed, setPressed] = useState(false);

  return (
    <button
      type="button"
      className={`yk-pad ${striped ? 'yk-striped' : ''}`.trim()}
      data-pressed={pressed}
      style={
        {
          '--pad-fill': `var(--lc-${color}-fill)`,
          '--pad-deep': `var(--lc-${color}-deep)`,
        } as React.CSSProperties
      }
      onPointerDown={(e) => {
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const yNorm = 1 - Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
        const vel = Math.max(40, Math.min(127, Math.round(48 + yNorm * 79)));
        setPressed(true);
        onTrigger(vel);
      }}
      onPointerUp={() => {
        setPressed(false);
        onRelease?.();
      }}
      onPointerLeave={() => {
        if (pressed) {
          setPressed(false);
          onRelease?.();
        }
      }}
    >
      <span style={{ fontSize: 13 }}>{label}</span>
      {subLabel && (
        <span className="mono" style={{ fontSize: 11, opacity: 0.85 }}>
          {subLabel}
        </span>
      )}
    </button>
  );
}

export interface MeterProps {
  readonly peak: number; // 0..1.2
  readonly rms: number;
  readonly clipped?: boolean;
  readonly vertical?: boolean;
  readonly label?: string;
}

export function Meter({ peak, rms, clipped = false, vertical = false, label }: MeterProps) {
  const peakPct = Math.max(0, Math.min(100, peak * 100));
  const rmsPct = Math.max(0, Math.min(100, rms * 100));
  const barColor = clipped || peak > 0.95 ? 'var(--lc-daeng-fill)' : peak > 0.72 ? 'var(--lc-chayen-fill)' : 'var(--lc-baitoey-fill)';

  return (
    <div
      role="meter"
      aria-label={label ?? 'Level meter'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(peakPct)}
      style={{
        position: 'relative',
        width: vertical ? 14 : '100%',
        height: vertical ? 96 : 12,
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--kati-100)',
        border: '1.5px solid var(--kati-200)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          bottom: 0,
          width: vertical ? '100%' : `${peakPct}%`,
          height: vertical ? `${peakPct}%` : '100%',
          backgroundColor: barColor,
          opacity: 0.45,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          bottom: 0,
          width: vertical ? '100%' : `${rmsPct}%`,
          height: vertical ? `${rmsPct}%` : '100%',
          backgroundColor: barColor,
        }}
      />
    </div>
  );
}

export interface EqBandPoint {
  readonly freq: number;
  readonly gainDb: number;
  readonly q: number;
}

export interface EqCurveProps {
  readonly bands: readonly EqBandPoint[];
  readonly onChangeBand?: (index: number, next: EqBandPoint) => void;
}

export function EqCurve({ bands, onChangeBand }: EqCurveProps) {
  const w = 280;
  const h = 110;
  const minLog = Math.log10(30);
  const maxLog = Math.log10(18000);
  const freqToX = (f: number) => ((Math.log10(Math.max(30, Math.min(18000, f))) - minLog) / (maxLog - minLog)) * (w - 20) + 10;
  const gainToY = (g: number) => h / 2 - (Math.max(-12, Math.min(12, g)) / 12) * (h / 2 - 12);

  // Build smooth SVG frequency response approximation across 48 log-spaced points
  const pts: string[] = [];
  for (let i = 0; i <= 48; i += 1) {
    const f = Math.pow(10, minLog + (i / 48) * (maxLog - minLog));
    let totalDb = 0;
    for (let b = 0; b < bands.length; b += 1) {
      const band = bands[b];
      if (!band) continue;
      const oct = Math.log2(f / Math.max(20, band.freq));
      if (b === 0) {
        totalDb += band.gainDb / (1 + Math.exp(oct * 2.2));
      } else if (b === bands.length - 1) {
        totalDb += band.gainDb / (1 + Math.exp(-oct * 2.2));
      } else {
        totalDb += band.gainDb * Math.exp(-(oct * oct) * (band.q * 1.4));
      }
    }
    pts.push(`${freqToX(f).toFixed(1)},${gainToY(totalDb).toFixed(1)}`);
  }

  return (
    <svg
      width="100%"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="4-band EQ curve"
      style={{
        backgroundColor: 'var(--kati-100)',
        border: '1.5px solid var(--kati-200)',
        borderRadius: 'var(--radius-sm)',
        display: 'block',
        touchAction: 'none',
      }}
    >
      <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="var(--kati-200)" strokeWidth="1.5" />
      <polyline points={pts.join(' ')} fill="none" stroke="var(--lc-anchan-deep)" strokeWidth="2.4" />
      {bands.map((b, idx) => {
        const cx = freqToX(b.freq);
        const cy = gainToY(b.gainDb);
        return (
          <circle
            key={idx}
            cx={cx}
            cy={cy}
            r="8"
            fill="var(--lc-anchan-fill)"
            stroke="var(--lc-anchan-deep)"
            strokeWidth="1.5"
            style={{ cursor: onChangeBand ? 'grab' : 'default' }}
            onClick={() => {
              if (!onChangeBand) return;
              const nextGain = b.gainDb >= 6 ? -6 : Number((b.gainDb + 2).toFixed(1));
              onChangeBand(idx, { ...b, gainDb: nextGain });
            }}
          />
        );
      })}
    </svg>
  );
}

export type SheetDetent = 'peek' | 'half' | 'full';

export interface BottomSheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly initialDetent?: SheetDetent;
  readonly onClose: () => void;
  readonly children: React.ReactNode;
}

/**
 * MOB-06 & MOB-07: 3-detent Bottom Sheet (peek / half / full), closes on Escape or Android Back.
 */
export function BottomSheet({ open, title, initialDetent = 'half', onClose, children }: BottomSheetProps) {
  const [detent, setDetent] = useState<SheetDetent>(initialDetent);

  useEffect(() => {
    if (!open) return;
    setDetent(initialDetent);
    const pushedState = { y2kSheet: title };
    try {
      window.history.pushState(pushedState, '');
    } catch {
      // Ignore in restricted contexts
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onPop = () => onClose();
    window.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPop);
    };
  }, [open, initialDetent, title, onClose]);

  if (!open) return null;

  return (
    <>
      <div className="yk-sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <section role="dialog" aria-modal="true" aria-label={title} className="yk-sheet" data-detent={detent}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px',
            borderBottom: '1.5px solid var(--kati-200)',
            gap: 8,
          }}
        >
          <strong style={{ fontSize: 15 }}>{title}</strong>
          <div style={{ display: 'flex', gap: 6 }}>
            {(['peek', 'half', 'full'] as const).map((d) => (
              <Button
                key={d}
                pill
                color={detent === d ? 'anchan' : undefined}
                onClick={() => setDetent(d)}
                style={{ minHeight: 44, padding: '0 10px', fontSize: 12 }}
              >
                {d === 'peek' ? 'เล็ก' : d === 'half' ? 'กลาง' : 'เต็ม'}
              </Button>
            ))}
            <Button onClick={onClose} aria-label="ปิดหน้าต่าง" style={{ minHeight: 44 }}>
              ปิด
            </Button>
          </div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>{children}</div>
      </section>
    </>
  );
}

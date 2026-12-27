import React from 'react';

export interface IconProps {
  readonly size?: number;
  readonly className?: string;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  className,
});

export function IconPlay({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <polygon points="5,3 16,10 5,17" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconStop({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconUndo({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 8h7a4 4 0 1 1 0 8H9" />
      <polyline points="8,5 5,8 8,11" />
    </svg>
  );
}

export function IconRedo({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M15 8H8a4 4 0 1 0 0 8h3" />
      <polyline points="12,5 15,8 12,11" />
    </svg>
  );
}

export function IconExport({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M10 3v10" />
      <polyline points="6,7 10,3 14,7" />
      <path d="M4 13v3h12v-3" />
    </svg>
  );
}

export function IconLock({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="4" y="9" width="12" height="8" rx="2" />
      <path d="M7 9V6a3 3 0 0 1 6 0v3" />
    </svg>
  );
}

export function IconUnlock({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="4" y="9" width="12" height="8" rx="2" />
      <path d="M7 9V6a3 3 0 0 1 5.6-1.5" />
    </svg>
  );
}

export function IconDice({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="3" width="14" height="14" rx="3" />
      <circle cx="7" cy="7" r="1" fill="currentColor" stroke="none" />
      <circle cx="13" cy="13" r="1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconBeat({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="3" width="6" height="6" rx="1.5" />
      <rect x="11" y="3" width="6" height="6" rx="1.5" />
      <rect x="3" y="11" width="6" height="6" rx="1.5" />
      <rect x="11" y="11" width="6" height="6" rx="1.5" />
    </svg>
  );
}

export function IconArrange({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="2" y="4" width="7" height="3" rx="1" />
      <rect x="11" y="4" width="7" height="3" rx="1" />
      <rect x="5" y="9" width="9" height="3" rx="1" />
      <rect x="2" y="14" width="16" height="3" rx="1" />
    </svg>
  );
}

export function IconNotes({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M8 15V5l9-2v10" />
      <circle cx="6" cy="15" r="2" />
      <circle cx="15" cy="13" r="2" />
    </svg>
  );
}

export function IconMix({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <line x1="5" y1="3" x2="5" y2="17" />
      <line x1="10" y1="3" x2="10" y2="17" />
      <line x1="15" y1="3" x2="15" y2="17" />
      <circle cx="5" cy="12" r="2" fill="var(--kati-0)" />
      <circle cx="10" cy="7" r="2" fill="var(--kati-0)" />
      <circle cx="15" cy="13" r="2" fill="var(--kati-0)" />
    </svg>
  );
}

export function IconListen({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M2 10h2l2-5 3 10 3-8 2 3h4" />
    </svg>
  );
}

export function IconMoon({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M15.5 12.5A6.5 6.5 0 0 1 7.5 4.5a6.5 6.5 0 1 0 8 8Z" />
    </svg>
  );
}

export function IconSun({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="10" cy="10" r="3.5" />
      <path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M15.7 4.3l-1.4 1.4M5.7 14.3l-1.4 1.4" />
    </svg>
  );
}

/** Distinct crisp geometric SVG glyph for each of the 16 tracks (zero emojis, §10.2). */
export function TrackIcon({ trackIndex, size = 16 }: { readonly trackIndex: number; readonly size?: number }) {
  const p = baseProps(size);
  switch (trackIndex) {
    case 1: // Kick
      return <svg {...p}><circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="2.5" /></svg>;
    case 2: // Snare
      return <svg {...p}><rect x="3" y="6" width="14" height="8" rx="2" /><line x1="3" y1="10" x2="17" y2="10" /></svg>;
    case 3: // Clap
      return <svg {...p}><path d="M4 13l6-9 6 9" /><line x1="6" y1="16" x2="14" y2="16" /></svg>;
    case 4: // Rim
      return <svg {...p}><line x1="4" y1="15" x2="16" y2="5" /><circle cx="14" cy="6.5" r="2" /></svg>;
    case 5: // Closed Hat
      return <svg {...p}><line x1="3" y1="10" x2="17" y2="10" /><line x1="10" y1="5" x2="10" y2="16" /></svg>;
    case 6: // Open Hat
      return <svg {...p}><line x1="3" y1="8" x2="17" y2="8" /><line x1="4" y1="12" x2="16" y2="12" /><line x1="10" y1="4" x2="10" y2="16" /></svg>;
    case 7: // Shaker
      return <svg {...p}><rect x="6" y="4" width="8" height="12" rx="4" /><line x1="7" y1="10" x2="13" y2="10" /></svg>;
    case 8: // FX
      return <svg {...p}><path d="M3 14c4 0 5-8 14-8" /><circle cx="15" cy="6" r="1.5" /></svg>;
    case 9: // Bass
      return <svg {...p}><path d="M3 10c2-5 5-5 7 0s5 5 7 0" /></svg>;
    case 10: // Chords (Keys)
      return <svg {...p}><rect x="3" y="4" width="14" height="12" rx="1.5" /><line x1="7.5" y1="4" x2="7.5" y2="11" /><line x1="12.5" y1="4" x2="12.5" y2="11" /></svg>;
    case 11: // Pluck
      return <svg {...p}><polygon points="10,3 17,10 10,17 3,10" /></svg>;
    case 12: // Lead
      return <svg {...p}><polyline points="3,14 8,6 12,11 17,4" /></svg>;
    case 13: // Strings
      return <svg {...p}><line x1="5" y1="3" x2="5" y2="17" /><line x1="10" y1="3" x2="10" y2="17" /><line x1="15" y1="3" x2="15" y2="17" /><line x1="2" y1="12" x2="18" y2="7" /></svg>;
    case 14: // Arp
      return <svg {...p}><circle cx="5" cy="14" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="15" cy="6" r="1.6" /></svg>;
    case 15: // Texture
      return <svg {...p}><path d="M3 8c3-2 4 2 7 0s4 2 7 0" /><path d="M3 13c3-2 4 2 7 0s4 2 7 0" /></svg>;
    default: // Track 16 Extra
      return <svg {...p}><line x1="10" y1="4" x2="10" y2="16" /><line x1="4" y1="10" x2="16" y2="10" /></svg>;
  }
}

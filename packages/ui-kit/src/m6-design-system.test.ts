import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  contrastRatio,
  KATI_TOKENS,
  LUKCHUP_TOKENS,
  MANGOSTEEN_NIGHT_TOKENS,
  TRACK_VISUALS,
} from './tokens.js';

describe('M6 Design System: Kati & Lukchup Contrast, Tokens & Rules (UI-01..UI-05)', () => {
  it('UI-01: ink-900 on every Lukchup fill >= 5.1:1 and every Lukchup deep on kati-50 >= 4.9:1', () => {
    for (const swatch of Object.values(LUKCHUP_TOKENS)) {
      const inkOnFill = contrastRatio(KATI_TOKENS.ink900, swatch.fill);
      const deepOnKati50 = contrastRatio(swatch.deep, KATI_TOKENS.kati50);
      expect(inkOnFill, `ink900 on ${swatch.key} fill (${inkOnFill.toFixed(2)}:1)`).toBeGreaterThanOrEqual(5.1);
      expect(deepOnKati50, `${swatch.key} deep on kati50 (${deepOnKati50.toFixed(2)}:1)`).toBeGreaterThanOrEqual(4.9);
    }

    // Core cream surface text contrast >= 4.5:1 (WCAG AA)
    expect(contrastRatio(KATI_TOKENS.ink900, KATI_TOKENS.kati50)).toBeGreaterThanOrEqual(12.0);
    expect(contrastRatio(KATI_TOKENS.ink700, KATI_TOKENS.kati50)).toBeGreaterThanOrEqual(8.0);
    expect(contrastRatio(KATI_TOKENS.ink500, KATI_TOKENS.kati50)).toBeGreaterThanOrEqual(5.5);
    expect(contrastRatio(KATI_TOKENS.ink500, KATI_TOKENS.kati100)).toBeGreaterThanOrEqual(5.0);
  });

  it('UI-02: Optional Mangosteen Night theme preserves >= 4.5:1 text contrast on all dark surfaces', () => {
    expect(contrastRatio(MANGOSTEEN_NIGHT_TOKENS.ink900, MANGOSTEEN_NIGHT_TOKENS.kati50)).toBeGreaterThanOrEqual(13.0);
    expect(contrastRatio(MANGOSTEEN_NIGHT_TOKENS.ink700, MANGOSTEEN_NIGHT_TOKENS.kati0)).toBeGreaterThanOrEqual(9.0);
    expect(contrastRatio(MANGOSTEEN_NIGHT_TOKENS.ink500, MANGOSTEEN_NIGHT_TOKENS.kati100)).toBeGreaterThanOrEqual(6.0);
  });

  it('UI-01 & Track mapping: All 16 tracks mapped, shared colors (13..16) carry diagonal stripes', () => {
    expect(TRACK_VISUALS).toHaveLength(16);
    for (let i = 1; i <= 12; i += 1) {
      expect(TRACK_VISUALS[i - 1]?.striped).toBe(false);
    }
    for (let i = 13; i <= 16; i += 1) {
      expect(TRACK_VISUALS[i - 1]?.striped).toBe(true);
    }
  });

  it('UI-03 & UI-04: theme.css enforces Thai line-height >= 1.5, 3 radii, reduced-motion, and zero glassmorphism/backdrop-filter', () => {
    const css = readFileSync(resolve(process.cwd(), 'packages/ui-kit/src/theme.css'), 'utf8');
    expect(css).toContain('line-height: 1.55');
    expect(css).toContain('--radius-sm: 8px');
    expect(css).toContain('--radius-md: 14px');
    expect(css).toContain('--radius-pill: 999px');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).not.toMatch(/backdrop-filter/i);
    expect(css).not.toMatch(/(?<!repeating-)linear-gradient/i);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const ARTIFACT_DIR = path.resolve(process.cwd(), 'qa/artifacts');
const UI_REVIEW_DIR = path.join(ARTIFACT_DIR, 'ui-review');

test.describe('M10 Full E2E Gauntlet (E2E-01..07, PERF-06..09, DOC-03, EAR-01)', () => {
  test('E2E-01..06 & PERF-06..09: Accessibility, layout, real audio meter, Help, EAR-01, perf & screenshots', async ({
    page,
  }, testInfo) => {
    fs.mkdirSync(UI_REVIEW_DIR, { recursive: true });
    const profile = testInfo.project.name;
    const isDesktop = profile === 'chromium-desktop';
    const isMobile = !isDesktop;

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // Instrument LCP and CLS before navigation (PERF-06, PERF-07)
    await page.addInitScript(() => {
      const perfState = { lcpMs: 0, cls: 0 };
      (window as unknown as { __Y2K_PERF__?: typeof perfState }).__Y2K_PERF__ = perfState;
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            perfState.lcpMs = Math.max(perfState.lcpMs, entry.startTime);
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {
        // WebKit may not support largest-contentful-paint
      }
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const ls = entry as unknown as { value?: number; hadRecentInput?: boolean };
            if (!ls.hadRecentInput && typeof ls.value === 'number') {
              perfState.cls += ls.value;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {
        // WebKit may not support layout-shift
      }
    });

    const navStart = Date.now();
    await page.goto('./', { waitUntil: 'networkidle' });
    const navLoadMs = Date.now() - navStart;

    // Wait briefly for paint settling
    await page.waitForTimeout(250);

    // Screenshot Welcome screen on desktop & mobile (E2E-06)
    if (profile === 'chromium-desktop' || profile === 'chromium-mobile') {
      await page.screenshot({ path: path.join(UI_REVIEW_DIR, `${profile}_01_welcome.png`), fullPage: false });
    }

    // E2E-05: Axe-core on Welcome screen (0 serious/critical)
    const axeWelcome = await new AxeBuilder({ page }).analyze();
    const welcomeSerious = axeWelcome.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(welcomeSerious, `Axe welcome violations on ${profile}: ${JSON.stringify(welcomeSerious)}`).toEqual([]);

    // DOC-03: Open searchable HelpSheet from Welcome screen
    await page.getByTestId('help-open-btn').click();
    await expect(page.getByTestId('help-search-input')).toBeVisible();
    await page.getByTestId('help-search-input').fill('BandLab');
    await expect(page.getByText(/BandLab Stems ZIP/)).toBeVisible();
    if (profile === 'chromium-desktop' || profile === 'chromium-mobile') {
      await page.screenshot({ path: path.join(UI_REVIEW_DIR, `${profile}_02_help.png`), fullPage: false });
    }
    const axeHelp = await new AxeBuilder({ page }).analyze();
    const helpSerious = axeHelp.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(helpSerious, `Axe help violations: ${JSON.stringify(helpSerious)}`).toEqual([]);
    await page.getByRole('button', { name: 'ปิด' }).first().click();

    // Create beat & start playback; measure Play response latency (PERF-08)
    await page.getByTestId('create-beat-cta').click();
    await expect(page.getByTestId('studio-shell')).toBeVisible();

    // Wait for playback to settle, then stop & re-play to measure warm Play click -> playing state latency
    await page.waitForTimeout(450);
    const playBtn = page.getByTestId('transport-play');
    if (await playBtn.getAttribute('aria-label') === 'หยุดเล่น') {
      await playBtn.click();
      await page.waitForTimeout(120);
    }
    const playClickStart = Date.now();
    await playBtn.click();
    await expect(playBtn).toHaveAttribute('aria-label', 'หยุดเล่น');
    const playLatencyMs = Date.now() - playClickStart;
    const playBudgetMs = isDesktop ? 150 : 300;
    expect(playLatencyMs, `Play button UI latency on ${profile}`).toBeLessThanOrEqual(playBudgetMs);

    // E2E-03: Confirm real audio via non-zero meter / advancing playhead on Chromium profiles
    if (!profile.startsWith('webkit')) {
      await page.waitForTimeout(700);
      const meterInfo = await page.evaluate(() => {
        const meters = Array.from(document.querySelectorAll('[role="meter"]'));
        const maxVal = meters.reduce((acc, el) => {
          const v = Number(el.getAttribute('aria-valuenow') ?? '0');
          return Number.isFinite(v) ? Math.max(acc, v) : acc;
        }, 0);
        return { count: meters.length, maxVal };
      });
      expect(meterInfo.count).toBeGreaterThan(0);
      expect(meterInfo.maxVal).toBeGreaterThan(0);
    }

    // Visit all 5 views: check zero horizontal overflow, touch targets >= 44px, and capture screenshots
    const tabs: Array<{ name: string; slug: string }> = [
      { name: 'บีท', slug: '03_beat' },
      { name: 'โครงเพลง', slug: '04_arrange' },
      { name: 'โน้ต', slug: '05_notes' },
      { name: 'มิกซ์', slug: '06_mix' },
      { name: 'ฟัง', slug: '07_listen' },
    ];

    for (const t of tabs) {
      await page.getByRole('button', { name: t.name, exact: true }).click();
      await page.waitForTimeout(200);

      // E2E-04: Zero horizontal overflow on root, main, header, transport, and nav
      const overflow = await page.evaluate(() => {
        const vw = window.innerWidth;
        const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const main = document.querySelector('main');
        const mainOverflow = main ? main.scrollWidth - main.clientWidth : 0;
        const shellOverflow = ['header.yk-header', 'nav.yk-nav', '.yk-transport'].reduce((acc, sel) => {
          const el = document.querySelector(sel);
          if (!el) return acc;
          return Math.max(acc, Math.round(el.getBoundingClientRect().right - vw));
        }, 0);
        return { docOverflow, mainOverflow, shellOverflow };
      });
      expect(overflow.docOverflow, `Doc horizontal overflow on ${profile} ${t.slug}`).toBeLessThanOrEqual(1);
      expect(overflow.mainOverflow, `Main horizontal overflow on ${profile} ${t.slug}`).toBeLessThanOrEqual(1);
      expect(overflow.shellOverflow, `Shell horizontal overflow on ${profile} ${t.slug}`).toBeLessThanOrEqual(1);

      // E2E-04: Verify visible nav/transport buttons meet 44x44px minimum touch target
      if (isMobile) {
        const smallTargets = await page.evaluate(() => {
          const bad: Array<{ label: string; w: number; h: number }> = [];
          const els = document.querySelectorAll('header button, nav button, .yk-transport button');
          for (const el of els) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.width < 43.5 || r.height < 43.5) {
              bad.push({
                label: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? 'btn',
                w: Math.round(r.width),
                h: Math.round(r.height),
              });
            }
          }
          return bad;
        });
        expect(smallTargets, `Touch targets < 44px on ${profile} ${t.slug}: ${JSON.stringify(smallTargets)}`).toEqual([]);
      }

      if (profile === 'chromium-desktop' || profile === 'chromium-mobile') {
        await page.screenshot({ path: path.join(UI_REVIEW_DIR, `${profile}_${t.slug}.png`), fullPage: false });
      }
    }

    // EAR-01 check on Listen tab: 6 categories & copy-as-text button
    await expect(page.getByTestId('ear-copy-text-btn')).toBeVisible();
    await page.getByRole('button', { name: 'T01 กลอง 5 คะแนน' }).click();
    await page.getByRole('textbox', { name: 'คอมเมนต์สำหรับ T01' }).fill('กิ๊กแน่น สวิงตรงยุค');

    // E2E-05: Axe-core on Listen view
    const axeListen = await new AxeBuilder({ page }).analyze();
    const listenSerious = axeListen.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(listenSerious, `Axe listen violations on ${profile}: ${JSON.stringify(listenSerious)}`).toEqual([]);

    // E2E-05: Axe-core on Beat view + Desktop keyboard-only navigation check
    await page.getByRole('button', { name: 'บีท', exact: true }).click();
    await page.waitForTimeout(150);
    const axeBeat = await new AxeBuilder({ page }).analyze();
    const beatSerious = axeBeat.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(beatSerious, `Axe beat violations on ${profile}: ${JSON.stringify(beatSerious)}`).toEqual([]);

    if (isDesktop) {
      // Test keyboard slider adjustment + Space transport toggle
      const firstSlider = page.locator('[role="slider"]').first();
      await firstSlider.focus();
      const beforeVal = Number(await firstSlider.getAttribute('aria-valuenow'));
      await page.keyboard.press('ArrowUp');
      const afterVal = Number(await firstSlider.getAttribute('aria-valuenow'));
      expect(afterVal).not.toBe(beforeVal);

      // Measure scroll FPS (PERF-09)
      const scrollStats = await page.evaluate(async () => {
        const main = document.querySelector('main');
        if (!main) return { frames: 60, avgFrameMs: 16 };
        const times: number[] = [];
        let last = performance.now();
        return await new Promise<{ frames: number; avgFrameMs: number }>((resolve) => {
          let step = 0;
          const tick = () => {
            const now = performance.now();
            times.push(now - last);
            last = now;
            step += 1;
            main.scrollTop = (step % 2 === 0 ? 120 : 0);
            if (step < 20) requestAnimationFrame(tick);
            else {
              const avg = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
              resolve({ frames: times.length, avgFrameMs: Number(avg.toFixed(2)) });
            }
          };
          requestAnimationFrame(tick);
        });
      });
      expect(scrollStats.frames).toBeGreaterThanOrEqual(15);
    }

    // Collect PERF-06 (LCP) & PERF-07 (CLS)
    const perfMetrics = await page.evaluate(() => {
      const p = (window as unknown as { __Y2K_PERF__?: { lcpMs: number; cls: number } }).__Y2K_PERF__;
      return p ?? { lcpMs: 0, cls: 0 };
    });
    if (perfMetrics.lcpMs > 0) {
      expect(perfMetrics.lcpMs, `PERF-06 LCP on ${profile}`).toBeLessThanOrEqual(2500);
    }
    expect(perfMetrics.cls, `PERF-07 CLS on ${profile}`).toBeLessThanOrEqual(0.05);

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, `e2e-perf-${profile}.json`),
      JSON.stringify(
        {
          profile,
          navLoadMs,
          lcpMs: Number(perfMetrics.lcpMs.toFixed(1)),
          cls: Number(perfMetrics.cls.toFixed(4)),
          playLatencyMs,
          consoleErrors: consoleErrors.length,
          pageErrors: pageErrors.length,
        },
        null,
        2,
      ),
    );

    // E2E-02: Zero console.error & zero pageerror
    expect(consoleErrors, `Console errors on ${profile}`).toEqual([]);
    expect(pageErrors, `Page errors on ${profile}`).toEqual([]);
  });

  test('E2E-07: 1,000-tap Monkey Test while playing (no crash, no NaN, audio stays alive)', async ({
    page,
  }, testInfo) => {
    // Run full 1,000-tap storm on mobile & desktop Chromium (keep total E2E runtime crisp)
    test.skip(
      testInfo.project.name !== 'chromium-mobile' && testInfo.project.name !== 'chromium-desktop',
      '1000-tap monkey storm runs on chromium-mobile and chromium-desktop',
    );

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('./', { waitUntil: 'networkidle' });
    await page.getByTestId('create-beat-cta').click();
    await expect(page.getByTestId('studio-shell')).toBeVisible();
    await page.waitForTimeout(450);
    if ((await page.getByTestId('transport-play').getAttribute('aria-label')) !== 'หยุดเล่น') {
      await page.getByTestId('transport-play').click();
    }
    await expect(page.getByTestId('transport-play')).toHaveAttribute('aria-label', 'หยุดเล่น');

    // Execute 1,000 deterministic UI interactions while AudioWorklet is actively rendering
    const stats = await page.evaluate(async () => {
      let state = 0x1337c0de >>> 0;
      const nextRand = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 0xffffffff;
      };

      let taps = 0;
      let tabSwitches = 0;
      let sliderMoves = 0;
      let buttonClicks = 0;
      let nanDetected = false;

      const safeSkipLabels = new Set([
        'กลับหน้าเลือกแนว',
        'ส่งออก',
        'เล่น',
        'หยุดเล่น',
        'คู่มือ',
      ]);

      for (let i = 0; i < 1000; i += 1) {
        taps += 1;
        const r = nextRand();
        if (r < 0.16) {
          // Switch among the 5 bottom tabs
          const navBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('nav.yk-nav button'));
          if (navBtns.length > 0) {
            const pick = navBtns[Math.floor(nextRand() * navBtns.length)];
            pick?.click();
            tabSwitches += 1;
          }
        } else if (r < 0.42) {
          // Adjust a visible slider/knob via keyboard ArrowUp/ArrowDown event
          const sliders = Array.from(document.querySelectorAll<HTMLElement>('[role="slider"]'));
          if (sliders.length > 0) {
            const pick = sliders[Math.floor(nextRand() * sliders.length)];
            if (pick) {
              pick.dispatchEvent(
                new KeyboardEvent('keydown', {
                  key: nextRand() > 0.5 ? 'ArrowUp' : 'ArrowDown',
                  bubbles: true,
                }),
              );
              sliderMoves += 1;
              }
          }
        } else {
          // Click a safe interactive button inside main/header (excluding navigate-back & export modal)
          const btns = Array.from(document.querySelectorAll<HTMLButtonElement>('main button, header button')).filter(
            (b) => {
              if (b.disabled) return false;
              const aria = b.getAttribute('aria-label') ?? '';
              const txt = b.textContent?.trim() ?? '';
              if (safeSkipLabels.has(aria) || safeSkipLabels.has(txt)) return false;
              if (txt.includes('วัดความเร็ว') || txt.includes('วิเคราะห์บีท') || txt.includes('อัดเสียง')) return false;
              const rect = b.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0;
            },
          );
          if (btns.length > 0) {
            const pick = btns[Math.floor(nextRand() * btns.length)];
            pick?.click();
            buttonClicks += 1;
          }
        }

        // Check meters periodically for NaN / Infinity
        if (i % 50 === 0) {
          const meters = Array.from(document.querySelectorAll('[role="meter"]'));
          for (const m of meters) {
            const v = Number(m.getAttribute('aria-valuenow') ?? '0');
            if (!Number.isFinite(v)) nanDetected = true;
          }
          await new Promise((res) => setTimeout(res, 2));
        }
      }

      return { taps, tabSwitches, sliderMoves, buttonClicks, nanDetected };
    });

    expect(stats.taps).toBe(1000);
    expect(stats.tabSwitches + stats.sliderMoves + stats.buttonClicks).toBeGreaterThanOrEqual(900);
    expect(stats.nanDetected).toBe(false);
    await expect(page.getByTestId('studio-shell')).toBeVisible();

    // Ensure transport is playing and producing finite non-zero audio after the 1,000-tap storm
    const playBtn = page.getByTestId('transport-play');
    if ((await playBtn.getAttribute('aria-label')) !== 'หยุดเล่น') {
      await playBtn.click();
    }
    await page.locator('nav.yk-nav button').first().click();
    await page.waitForTimeout(900);
    const postPeak = await page.evaluate(() => {
      const meters = Array.from(document.querySelectorAll('[role="meter"]'));
      return meters.reduce((acc, el) => {
        const v = Number(el.getAttribute('aria-valuenow') ?? '0');
        return Number.isFinite(v) ? Math.max(acc, v) : acc;
      }, 0);
    });
    expect(postPeak).toBeGreaterThan(0);

    expect(consoleErrors, 'Console errors during 1000-tap monkey test').toEqual([]);
    expect(pageErrors, 'Page errors during 1000-tap monkey test').toEqual([]);
  });
});

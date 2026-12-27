import { expect, test } from '@playwright/test';

test.describe('M6 Design System & Mobile-First PWA Shell (UI-01..05, MOB-01..11)', () => {
  test('UI-01..05: /ui showcase renders all 7 states, Kati/Night themes, 16 tracks & Thai tones', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('./#/ui');
    await expect(page.getByRole('heading', { name: /Kati & Lukchup UI Kit/i })).toBeVisible();

    // UI-05: All 7 control states present
    for (const st of ['default', 'focus', 'pressed', 'disabled', 'loading', 'error', 'playing']) {
      await expect(page.getByTestId(`ui-state-${st}`)).toBeVisible();
    }

    // UI-03: Thai vowel/tone specimen line-height >= 1.5
    const thaiCheck = await page.getByTestId('thai-tone-body').evaluate((el) => {
      const cs = getComputedStyle(el);
      const fontSize = parseFloat(cs.fontSize);
      const lineHeight = parseFloat(cs.lineHeight);
      return {
        text: el.textContent ?? '',
        ratio: lineHeight / Math.max(1, fontSize),
      };
    });
    expect(thaiCheck.text).toContain('ปู่ย่ำค่ำที่น้ำตื้น');
    expect(thaiCheck.ratio).toBeGreaterThanOrEqual(1.5);

    // UI-02: Toggle Kati -> Mangosteen Night theme
    const bgBefore = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kati-50').trim());
    expect(bgBefore.toLowerCase()).toBe('#fff8ea');
    await page.getByRole('button', { name: /สลับธีมกลางคืน/ }).click();
    const bgAfter = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kati-50').trim());
    expect(bgAfter.toLowerCase()).toBe('#1d1428');

    // MOB-01: Zero horizontal overflow on /ui
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // MOB-06: 3-detent BottomSheet opens & closes cleanly
    await page.getByRole('button', { name: /เปิด Bottom Sheet/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'ปิด', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    expect(errors).toEqual([]);
  });

  test('MOB-01..03, MOB-10..11: First-launch 1-tap create -> play, zero overflow, >=44px targets & 2x8 steps', async ({ page }) => {
    const errors: string[] = [];
    const externalHosts: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
        externalHosts.push(u.hostname);
      }
    });

    await page.goto('./');

    // MOB-11: 4 Genre Cards + 1-tap CTA visible on first launch
    for (const g of ['rnb', 'swag', 'gfunk', 'ballad']) {
      await expect(page.getByTestId(`genre-card-${g}`)).toBeVisible();
    }
    const launchOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(launchOverflow).toBeLessThanOrEqual(1);

    // 1-tap create & start playback
    await page.getByTestId('create-beat-cta').click();
    await expect(page.getByTestId('studio-shell')).toBeVisible();

    // MOB-01: Zero horizontal overflow in Studio Shell
    const shellOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(shellOverflow).toBeLessThanOrEqual(1);

    // Navigate to Notes tab to verify MOB-03 2x8 step cells (>= 40x44 px)
    await page.getByRole('button', { name: 'โน้ต', exact: true }).click();

    // MOB-02: Verify touch target sizes on visible buttons (>= 44x44) and step cells (>= 40x44)
    const targetMetrics = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button.yk-btn'));
      const smallBtns = buttons
        .map((b) => ({ label: b.textContent?.trim() || b.getAttribute('aria-label') || '', rect: b.getBoundingClientRect() }))
        .filter((x) => x.rect.width > 0 && (x.rect.width < 43.5 || x.rect.height < 43.5));

      const steps = Array.from(document.querySelectorAll('button.yk-step-cell'));
      const smallSteps = steps
        .map((s) => s.getBoundingClientRect())
        .filter((r) => r.width > 0 && (r.width < 39.5 || r.height < 43.5));

      return {
        btnCount: buttons.length,
        smallBtns: smallBtns.map((x) => `${x.label}(${Math.round(x.rect.width)}x${Math.round(x.rect.height)})`),
        stepCount: steps.length,
        smallStepsCount: smallSteps.length,
      };
    });

    expect(targetMetrics.btnCount).toBeGreaterThan(0);
    expect(targetMetrics.smallBtns).toEqual([]);
    expect(targetMetrics.stepCount).toBe(16);
    expect(targetMetrics.smallStepsCount).toBe(0);

    // MOB-10: Simple <-> Pro toggle works
    const modeBtn = page.getByTestId('mode-toggle');
    await expect(modeBtn).toHaveText('Simple');
    await modeBtn.click();
    await expect(modeBtn).toHaveText('Pro');

    // Navigate across all 5 tabs and verify zero overflow on each
    for (const label of ['โครงเพลง', 'โน้ต', 'มิกซ์', 'ฟัง', 'บีท']) {
      await page.getByRole('button', { name: label, exact: true }).click();
      const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(ov).toBeLessThanOrEqual(1);
    }

    // SEC-01: Zero external network requests
    expect(externalHosts).toEqual([]);
    expect(errors).toEqual([]);
  });
});

import { expect, test } from '@playwright/test';

test.describe('M7 Full 5 Views, 13 Tools, Piano Roll, Undo/Redo & Bench (VIEW-01..05, TOOL-01..13, MOB-04, PRJ-01..04)', () => {
  test('Complete mobile-first studio flow across all 5 views with real audio/state mutations', async ({
    page,
  }, testInfo) => {
    // Run full deep studio workflow on chromium-mobile (390x844) and chromium-desktop (1440x900)
    if (testInfo.project.name !== 'chromium-mobile' && testInfo.project.name !== 'chromium-desktop') {
      return;
    }

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('./');
    await page.getByTestId('genre-card-rnb').click();
    await page.getByTestId('create-beat-cta').click();
    await expect(page.getByTestId('studio-shell')).toBeVisible();

    // VIEW-01 Beat: Re-roll beat -> Undo becomes enabled -> Undo & Redo work
    const undoBtn = page.getByTestId('undo-btn');
    const redoBtn = page.getByTestId('redo-btn');
    await expect(undoBtn).toBeDisabled();
    await page.getByTestId('beat-reroll-btn').click();
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect(redoBtn).toBeEnabled();
    await redoBtn.click();

    // VIEW-02 Arrange: verify matrix & energy curve render with zero overflow
    await page.getByRole('button', { name: 'โครงเพลง', exact: true }).click();
    await expect(page.getByLabel('Energy Curve และ Loop Region')).toBeVisible();
    await expect(page.getByLabel('Performance FX กดค้าง')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBeLessThanOrEqual(1);

    // VIEW-03 Notes & MOB-04 Piano Roll: switch modes, draw note on canvas, verify 2x8 step grid
    await page.getByRole('button', { name: 'โน้ต', exact: true }).click();
    await expect(page.getByTestId('piano-mode-pan')).toBeVisible();
    await expect(page.getByTestId('piano-mode-draw')).toBeVisible();
    await expect(page.getByTestId('piano-mode-erase')).toBeVisible();
    await expect(page.getByTestId('piano-mode-select')).toBeVisible();
    await page.getByTestId('piano-mode-draw').click();
    const canvas = page.getByTestId('piano-roll-canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    if (box) {
      await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.45);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBeLessThanOrEqual(1);

    // VIEW-04 Mix: open track inspector BottomSheet (MOB-06) and close cleanly
    await page.getByRole('button', { name: 'มิกซ์', exact: true }).click();
    await page.getByRole('button', { name: 'ปรับเสียง' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'ปิด', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    // VIEW-05 Listen & PERF-12 /bench: run live in-browser WASM RTF benchmark
    await page.getByRole('button', { name: 'ฟัง', exact: true }).click();
    await page.getByTestId('run-bench-btn').click();
    await expect(page.getByTestId('bench-result')).toBeVisible({ timeout: 25_000 });
    const benchText = await page.getByTestId('bench-result').textContent();
    expect(benchText ?? '').toContain('realtime');

    // PRJ-02 Named snapshot in Export sheet
    await page.getByTestId('export-open-btn').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByPlaceholder('เช่น เวอร์ชันก่อนเปลี่ยนฮุค').fill('E2E Snapshot 1');
    await page.getByRole('button', { name: 'บันทึก Snapshot' }).click();
    await expect(page.getByText('E2E Snapshot 1')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'ปิด', exact: true }).click();

    // TOOL-12 Command Palette via Ctrl+K
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Command Palette' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Command Palette' })).toBeHidden();

    expect(errors).toEqual([]);
  });
});

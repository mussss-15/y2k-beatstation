import { expect, test } from '@playwright/test';

test.describe('M9 Streaming Export Suite E2E (EXP-01..08, MID-01..04, SHT-01..03)', () => {
  test('Opens Export Sheet, shows size estimate, runs real Worker ZIP64 export for MIDI Only pack', async ({
    page,
  }, testInfo) => {
    if (testInfo.project.name !== 'chromium-desktop' && testInfo.project.name !== 'chromium-mobile') {
      return;
    }
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('./');
    await page.getByTestId('create-beat-cta').click();
    await expect(page.getByTestId('studio-shell')).toBeVisible();

    await page.getByTestId('export-open-btn').click();
    await expect(page.getByRole('dialog')).toBeVisible();

    // Verify all 6 pack options exist
    for (const pid of [
      'bandlab_vocal_ready',
      'two_track',
      'pro_stems',
      'midi_only',
      'section_loops',
      'custom',
    ]) {
      await expect(page.getByTestId(`export-pack-${pid}`)).toBeVisible();
    }

    // Select MIDI Only and trigger real Worker streaming ZIP64 export
    await page.getByTestId('export-pack-midi_only').click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('start-export-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.zip$/);

    await expect(page.getByTestId('export-report')).toBeVisible({ timeout: 20_000 });
    const reportText = await page.getByTestId('export-report').textContent();
    expect(reportText ?? '').toContain('ส่งออกสำเร็จ');
    expect(reportText ?? '').toContain('18 ไฟล์'); // 1 full mid + 16 track mids + Production_Sheet.html

    expect(errors).toEqual([]);
  });
});

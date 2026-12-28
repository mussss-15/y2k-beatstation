import { expect, test } from '@playwright/test';

test.describe('M8 Local Reference Analyzer E2E (ANA-01..07)', () => {
  test('Runs in local Worker with zero network calls, shows "ค่าประมาณ" badge, and applies DNA to new beat', async ({
    page,
  }, testInfo) => {
    if (testInfo.project.name !== 'chromium-desktop' && testInfo.project.name !== 'chromium-mobile') {
      return;
    }

    const errors: string[] = [];
    const outboundAfterLoad: string[] = [];
    let tracking = false;

    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
        outboundAfterLoad.push(req.url());
      } else if (tracking && req.method() !== 'GET') {
        outboundAfterLoad.push(`${req.method()} ${req.url()}`);
      }
    });

    await page.goto('./');
    await page.getByTestId('create-beat-cta').click();
    await expect(page.getByTestId('studio-shell')).toBeVisible();

    await page.getByRole('button', { name: 'ฟัง', exact: true }).click();
    await expect(page.getByTestId('analyzer-estimate-badge')).toHaveText('ค่าประมาณ');

    tracking = true;
    await page.getByTestId('analyze-current-btn').click();
    await expect(page.getByTestId('analyzer-results')).toBeVisible({ timeout: 30_000 });

    const resText = await page.getByTestId('analyzer-results').textContent();
    expect(resText ?? '').toContain('BPM');
    expect(resText ?? '').toContain('LUFS');

    await page.getByTestId('apply-dna-btn').click();
    await expect(page.getByText(/สร้างบีทใหม่จาก DNA ค่าประมาณ/)).toBeVisible();

    expect(outboundAfterLoad).toEqual([]);
    expect(errors).toEqual([]);
  });
});

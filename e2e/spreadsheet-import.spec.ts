import { test, expect } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createActorContext, MATRIX, PHONE_VI, saveShot, setupNhanBook, signIn } from './group-shares-helpers';

// The owner's Gemini sheet (anonymised) and a messy bank export, imported on a 375px phone (#119).
const fixtures = path.join(process.cwd(), 'libs/shared/capture/src/import/__fixtures__');
const gemini = fs.readFileSync(path.join(fixtures, 'gemini-sheet.csv'), 'utf8');
const messy = fs.readFileSync(path.join(fixtures, 'messy.csv'), 'utf8');

for (const variant of MATRIX) {
  test(`Gmail prompt copies selected dates on ${variant.size}`, async ({ browser }) => {
    const context = await createActorContext(browser, variant);
    try {
      const page = await context.newPage();
      await signIn(page, { sub: `e2e-prompt-${variant.size}`, name: 'Nhan' });
      await setupNhanBook(page, { tcbStart: 0 });
      // Capture writes without replacing the developer's system clipboard.
      const writes: string[] = [];
      await page.exposeFunction('captureCopy', (text: string) => { writes.push(text); });
      await page.addInitScript(() => {
        navigator.clipboard.writeText = (window as unknown as { captureCopy: typeof navigator.clipboard.writeText }).captureCopy;
      });
      await page.goto('/inbox/import');
      const vi = variant.lang === 'vi';
      const start = page.getByLabel(vi ? 'Ngày bắt đầu' : 'Start date');
      const end = page.getByLabel(vi ? 'Ngày kết thúc' : 'End date');
      const copy = page.getByTestId('import-copy-instruction');
      const preview = page.getByTestId('import-gemini-instruction');
      await start.fill('2024-02-29');
      await end.fill('2024-03-10');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(variant.width);
      await expect(preview).toContainText('CoinCrew import 2024-02-29 to 2024-03-10');
      await copy.click();
      await expect.poll(() => writes[0]).toBe(await preview.textContent());
      await end.clear();
      await expect(copy).toBeDisabled();
      await end.fill('2024-02-28');
      await expect(copy).toBeDisabled();
      await end.fill('2024-02-29');
      await expect(preview).toContainText('between 2024-02-29 and 2024-02-29 (inclusive)');
      await copy.click();
      await expect.poll(() => writes[1]).toBe(await preview.textContent());
    } finally {
      await context.close();
    }
  });
}

test('spreadsheet import: check, inbox group, confirm and undo', async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const context = await createActorContext(browser, PHONE_VI);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  try {
    await signIn(page, { sub: 'e2e-import-nhan', name: 'Nhan' });
    await setupNhanBook(page, { tcbStart: 50_000_000 });

    // A non-template sheet opens the column mapping screen.
    await page.goto('/inbox/import');
    await expect(page.getByTestId('import-pick-file')).toBeVisible();
    await saveShot(page, testInfo, 'import-1-entry', PHONE_VI);
    await page.getByTestId('import-paste').fill(messy);
    await page.getByTestId('import-read-paste').click();
    await expect(page.getByTestId('import-map-continue')).toBeVisible();
    await saveShot(page, testInfo, 'import-2-mapping', PHONE_VI);
    // One reference in the file was turned into 1.70762E+10 by Excel: the check page says so.
    await page.getByTestId('import-map-continue').click();
    await expect(page.getByTestId('import-reference-changed')).toContainText('· 1');

    // The Gemini template skips mapping and goes straight to the check page.
    await page.goto('/inbox/import');
    await page.getByTestId('import-paste').fill(gemini);
    await page.getByTestId('import-read-paste').click();
    // 65 new + 3 likely duplicates inside the file (two 500.000 gifts a minute apart, and two more pairs).
    await expect(page.getByTestId('import-count-new')).toContainText('65');
    await expect(page.getByTestId('import-count-duplicate')).toContainText('3');
    await saveShot(page, testInfo, 'import-3-check', PHONE_VI);

    // Tapping a preview row opens a read-only transaction view.
    await page.getByTestId('import-check-preview-row').first().click();
    await expect(page.getByTestId('import-preview-sheet')).toBeVisible();
    await saveShot(page, testInfo, 'import-3b-preview', PHONE_VI);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('import-preview-sheet')).toBeHidden();

    await page.getByTestId('import-send').click();
    // Phones open the import's rows in card review first.
    await expect(page.getByRole('heading', { name: /1\/68/ })).toBeVisible({ timeout: 60_000 });
    await saveShot(page, testInfo, 'import-4-cards', PHONE_VI);

    await page.getByRole('button', { name: 'Xem danh sách' }).first().click();
    await expect(page.getByTestId('inbox-import-header').first()).toBeVisible();
    await saveShot(page, testInfo, 'import-5-list', PHONE_VI);

    await page.getByTestId('inbox-import-undo').first().click();
    await expect(page.getByTestId('undo-import-sheet')).toBeVisible();
    await saveShot(page, testInfo, 'import-6-undo', PHONE_VI);
    await page.getByTestId('undo-import-confirm').click();
    await expect(page.getByTestId('inbox-import-header')).toHaveCount(0, { timeout: 60_000 });

    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

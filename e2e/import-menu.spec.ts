import { expect, test } from '@playwright/test';
import { createActorContext, PHONE_VI, setupNhanBook, signIn } from './group-shares-helpers';

test('spending book settings open the import menu and spreadsheet, with a back path to the book', async ({ browser }) => {
  const context = await createActorContext(browser, PHONE_VI);
  try {
    const page = await context.newPage();
    await signIn(page, { sub: 'e2e-import-menu', name: 'Import tester' });
    await setupNhanBook(page, { tcbStart: 0 });
    await page.goto('/trips');
    await page.getByTestId('personal-settings-btn').click();
    await page.getByTestId('personal-settings-import').click();
    await expect(page).toHaveURL(/\/import$/);
    await expect(page.getByRole('heading', { name: 'Nhập giao dịch' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

    await page.getByTestId('import-hub-sheet').click();
    await expect(page).toHaveURL(/\/inbox\/import$/);
    await expect(page.getByTestId('import-pick-file')).toBeVisible();
    const back = page.getByRole('link', { name: 'Quay lại' });
    await back.click();
    await expect(page).toHaveURL(/\/import$/);
    await back.click();
    await expect(page).toHaveURL(/\/trips$/);
  } finally {
    await context.close();
  }
});

import { test, expect, type Page } from '@playwright/test';
import {
  createActorContext,
  createPersonalEntry,
  getCategories,
  PHONE_VI,
  setupNhanBook,
  signIn,
  todayIso,
  type Variant,
} from './group-shares-helpers';

const DESKTOP_EN: Variant = { lang: 'en', size: 'desktop', width: 1280, height: 800 };

async function runCustomRangeDismissCheck(page: Page, variant: Variant) {
  const isVi = variant.lang === 'vi';
  const monthLabel = isVi ? 'Tháng' : 'Month';
  const weekLabel = isVi ? 'Tuần' : 'Week';
  const customLabel = isVi ? 'Tùy chọn' : 'Custom';
  const closeLabel = isVi ? 'Đóng' : 'Close';
  const applyLabel = isVi ? 'Áp dụng' : 'Apply';
  const today = todayIso();
  const ym = today.slice(0, 7);
  const firstOfMonth = `${ym}-01`;

  await page.goto('/reports');
  const monthTab = page.getByRole('tab', { name: monthLabel });
  const weekTab = page.getByRole('tab', { name: weekLabel });
  const customTab = page.getByRole('tab', { name: customLabel });

  await expect(monthTab).toHaveAttribute('aria-selected', 'true');
  const initialUrl = new URL(page.url()).search;

  // 1. Escape closes without reopening and keeps Month preset, URL, and data
  await customTab.click();
  const dialog = page.getByRole('dialog', { name: customLabel });
  await expect(dialog).toBeVisible();
  if (variant.size === 'phone') {
    await expect(dialog).toHaveAttribute('data-slot', 'drawer-content');
  } else {
    await expect(dialog).toHaveAttribute('data-slot', 'dialog-content');
  }

  await page.locator('#report-custom-from').fill('2026-10-01');
  await page.locator('#report-custom-to').fill('2026-10-10');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(customTab).toBeFocused();
  await expect(monthTab).toHaveAttribute('aria-selected', 'true');
  expect(new URL(page.url()).search).toBe(initialUrl);

  // Stay closed briefly (guards against delayed focus reopen loop)
  await page.waitForTimeout(300);
  await expect(dialog).toBeHidden();

  // 2. Close button (X) closes without reopening and discards unsaved dates
  await customTab.click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#report-custom-from')).toHaveValue(firstOfMonth);
  await expect(page.locator('#report-custom-to')).toHaveValue(today);

  await dialog.getByRole('button', { name: closeLabel }).click();
  await expect(dialog).toBeHidden();
  await expect(customTab).toBeFocused();
  await expect(monthTab).toHaveAttribute('aria-selected', 'true');
  await page.waitForTimeout(300);
  await expect(dialog).toBeHidden();

  // 3. Clicking outside the popup (overlay) closes without reopening and keeps Week preset
  await weekTab.click();
  await expect(weekTab).toHaveAttribute('aria-selected', 'true');
  const weekSearch = new URL(page.url()).search;

  await customTab.click();
  await expect(dialog).toBeVisible();
  // Click near the top-left corner of the viewport (outside both centered dialog and bottom drawer)
  await page.mouse.click(12, 12);
  await expect(dialog).toBeHidden();
  await expect(weekTab).toHaveAttribute('aria-selected', 'true');
  expect(new URL(page.url()).search).toBe(weekSearch);
  await page.waitForTimeout(300);
  await expect(dialog).toBeHidden();

  // 4. Apply sets a custom range; reopening and dismissing restores the earlier custom range
  await customTab.click();
  await expect(dialog).toBeVisible();
  await page.locator('#report-custom-from').fill(firstOfMonth);
  await page.locator('#report-custom-to').fill(today);
  await dialog.getByRole('button', { name: applyLabel }).click();
  await expect(dialog).toBeHidden();
  await expect(customTab).toHaveAttribute('aria-selected', 'true');
  const customSearch = new URL(page.url()).search;
  expect(customSearch).toContain('mode=custom');
  expect(customSearch).toContain(`from=${firstOfMonth}`);
  expect(customSearch).toContain(`to=${today}`);

  await customTab.click();
  await expect(dialog).toBeVisible();
  await page.locator('#report-custom-from').fill('2026-09-01');
  await dialog.getByRole('button', { name: closeLabel }).click();
  await expect(dialog).toBeHidden();
  await expect(customTab).toHaveAttribute('aria-selected', 'true');
  expect(new URL(page.url()).search).toBe(customSearch);

  // Reopen and verify discarded draft was reset
  await customTab.click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#report-custom-from')).toHaveValue(firstOfMonth);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // 5. Direct navigation with invalid custom URL falls back to Month default
  await page.goto('/reports?mode=custom');
  await expect(monthTab).toHaveAttribute('aria-selected', 'true');
  await expect(dialog).toBeHidden();
}

test('reports custom range popup dismisses cleanly on phone and desktop', async ({ browser }) => {
  for (const variant of [PHONE_VI, DESKTOP_EN]) {
    const context = await createActorContext(browser, variant);
    const page = await context.newPage();
    try {
      await signIn(page, {
        sub: `e2e-reports-custom-dismiss-${variant.size}`,
        name: 'Nhan',
      });
      const wallets = await setupNhanBook(page, { tcbStart: 5_000_000, cashStart: 1_000_000 });
      const cats = await getCategories(page);
      const food = cats.find((c) => c.type === 'expense');
      expect(food).toBeDefined();
      await createPersonalEntry(page, {
        type: 'expense',
        walletId: wallets.tcb.id,
        categoryId: food!.id,
        amount: 250_000,
        date: todayIso(),
        note: 'Lunch',
      });

      await runCustomRangeDismissCheck(page, variant);
    } finally {
      await context.close();
    }
  }
});

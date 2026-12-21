import { test, expect } from '@playwright/test';
import {
  PHONE_VI,
  createActorContext,
  createPersonalEntry,
  getCategories,
  getPersonalList,
  pickCategory,
  setupNhanBook,
  signIn,
  todayIso,
  typeAmount,
} from './group-shares-helpers';

/** A day a few days back, still inside the wallet's start month window. */
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test.describe('Transactions: add from the list', () => {
  test('+ on a one-day list opens the form on that day and saving returns to the list', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-tx-add-1', name: 'Nhan' });
      const { tcb } = await setupNhanBook(page, { tcbStart: 5_000_000 });
      const categories = await getCategories(page);
      const expenseCat = categories.find(
        (c) => c.type === 'expense' && !c.hidden && !c.parentId && !c.id.endsWith(':lend'),
      );
      expect(expenseCat).toBeDefined();

      const day = daysAgo(3);
      // Enough rows on that day for the list to scroll past the back-to-top threshold.
      for (let i = 0; i < 40; i++) {
        await createPersonalEntry(page, {
          type: 'expense',
          walletId: tcb.id,
          categoryId: expenseCat!.id,
          amount: 10_000 + i * 1_000,
          date: day,
          note: `Món ${i + 1}`,
        });
      }

      await page.goto(`/transactions?from=${day}&to=${day}`);
      const bar = page.getByTestId('app-nav-bar');
      await expect(bar).toBeVisible();
      const add = bar.getByTestId('nav-add');
      await expect(add).toHaveAttribute('href', `/entries/new?type=expense&date=${day}`);

      // Scrolled down: back-to-top sits above "+", centred on it, and never overlaps it.
      await expect(page.getByText('Món 40')).toBeVisible();
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(height, 'list long enough to scroll').toBeGreaterThan(2400);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const top = page.getByTestId('tx-back-to-top');
      await expect(top).toHaveAttribute('aria-hidden', 'false');
      // Let its 200ms fade-and-slide-up finish before measuring.
      await expect(top).toHaveCSS('opacity', '1');
      await expect(top).toHaveCSS('translate', /^(none|0px)$/);
      const [addBox, topBox] = [await add.boundingBox(), await top.boundingBox()];
      expect(addBox && topBox).toBeTruthy();
      expect(topBox!.y + topBox!.height).toBeLessThanOrEqual(addBox!.y - 4);
      expect(Math.abs(topBox!.x + topBox!.width / 2 - (addBox!.x + addBox!.width / 2))).toBeLessThanOrEqual(2);
      await page.screenshot({ path: 'test-results/transactions-add-scrolled.png' });

      // "+" opens the form on that day.
      await add.click();
      await expect(page).toHaveURL(new RegExp(`/entries/new\\?type=expense&date=${day}$`));
      const ddMM = `${day.slice(8, 10)}/${day.slice(5, 7)}`;
      await expect(page.getByRole('button', { name: new RegExp(`${ddMM}`) }).first()).toBeVisible();

      await typeAmount(page, PHONE_VI, '77000');
      await page.screenshot({ path: 'test-results/transactions-add-form.png' });
      await pickCategory(page, expenseCat!.id);
      await page.getByTestId('entry-note-input').fill('Thêm từ danh sách');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);

      // Back on the same one-day list, with the new row in it.
      await expect(page).toHaveURL(new RegExp(`/transactions\\?from=${day}&to=${day}$`));
      await expect(page.getByText('Thêm từ danh sách')).toBeVisible();

      // Saved on that day, not today.
      expect(day).not.toBe(todayIso());
      const onDay = await getPersonalList(page, { from: day, to: day });
      expect(onDay.rows.some((r) => r.entry?.note === 'Thêm từ danh sách')).toBe(true);
    } finally {
      await context.close();
    }
  });
});

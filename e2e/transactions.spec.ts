import { test, expect } from '@playwright/test';
import {
  PHONE_VI,
  createActorContext,
  createPersonalEntry,
  getCategories,
  getPersonalList,
  setupNhanBook,
  signIn,
  todayIso,
} from './group-shares-helpers';

test.describe('Transactions screen (PM-15)', () => {
  test('search, open & edit entry, and delete with Undo', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-pm-tx-1', name: 'Nhan' });
      const { tcb } = await setupNhanBook(page, { tcbStart: 2_000_000 });
      const categories = await getCategories(page);
      const expenseCat = categories.find((c) => c.type === 'expense' && !c.hidden);
      expect(expenseCat).toBeDefined();

      const today = todayIso();
      const bunBo = await createPersonalEntry(page, {
        type: 'expense',
        walletId: tcb.id,
        categoryId: expenseCat!.id,
        amount: 65_000,
        date: today,
        note: 'Bún bò Huế',
      });
      const dien = await createPersonalEntry(page, {
        type: 'expense',
        walletId: tcb.id,
        categoryId: expenseCat!.id,
        amount: 320_000,
        date: today,
        note: 'Tiền điện tháng này',
      });

      await page.goto('/transactions');
      await expect(page.getByTestId(`tx-row-${bunBo.id}`)).toBeVisible();
      await expect(page.getByTestId(`tx-row-${dien.id}`)).toBeVisible();

      // 1. Search in TransactionsScreen
      const searchInput = page.getByTestId('tx-filter-search');
      await searchInput.fill('Bún bò');
      await page.getByTestId('tx-search-submit').click();

      await expect(page.getByTestId('tx-search-results')).toBeVisible();
      await expect(page.getByTestId(`tx-row-${bunBo.id}`)).toBeVisible();
      await expect(page.getByTestId(`tx-row-${dien.id}`)).toHaveCount(0);

      // Clear search
      await page.getByTestId('tx-search-clear').click();
      await expect(page.getByTestId(`tx-row-${dien.id}`)).toBeVisible();

      // 2. Open an entry, edit, and save
      await page.getByTestId(`tx-row-${bunBo.id}`).click();
      await expect(page.getByTestId('tx-detail-edit')).toBeVisible();
      await page.getByTestId('tx-detail-edit').click();

      await expect(page).toHaveURL(new RegExp(`/entries/${bunBo.id}/edit$`));
      await expect(page.getByTestId('entry-note-input')).toBeVisible();
      await page.getByTestId('entry-note-input').fill('Bún bò Huế đặc biệt');

      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes(`/api/me/personal/transactions/${bunBo.id}`) && r.request().method() === 'PATCH',
        ),
        page.getByTestId('entry-save-btn').click(),
      ]);

      await page.goto('/transactions');
      await expect(page.getByTestId(`tx-row-${bunBo.id}`)).toContainText('Bún bò Huế đặc biệt');

      // 3. Delete an entry then Undo
      await page.getByTestId(`tx-row-${dien.id}`).click();
      await expect(page.getByTestId('tx-detail-delete')).toBeVisible();
      await page.getByTestId('tx-detail-delete').click();
      await expect(page.getByTestId('tx-delete-confirm')).toBeVisible();

      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes(`/api/me/personal/transactions/${dien.id}`) && r.request().method() === 'DELETE',
        ),
        page.getByTestId('tx-delete-confirm').click(),
      ]);

      await expect(page.getByTestId(`tx-row-${dien.id}`)).toHaveCount(0);
      const undoBtn = page.getByRole('button', { name: /^(Hoàn tác|Undo)$/ });
      await expect(undoBtn).toBeVisible();

      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/me/personal/transactions/restore') && r.request().method() === 'POST',
        ),
        undoBtn.click(),
      ]);

      await expect(page.getByTestId(`tx-row-${dien.id}`)).toBeVisible();
      const list = await getPersonalList(page, { month: today.slice(0, 7) });
      expect(list.rows.some((r) => r.entry?.id === dien.id)).toBe(true);
    } finally {
      await context.close();
    }
  });
});

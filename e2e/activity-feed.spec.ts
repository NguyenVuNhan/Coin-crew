import { test, expect } from '@playwright/test';
import {
  PHONE_VI,
  createActorContext,
  firstOfLastMonth,
  getCategories,
  openEntry,
  pickCategory,
  setBookEnabled,
  signIn,
  typeAmount,
  type WalletRecord,
} from './group-shares-helpers';

test.describe('Activity feed (B4)', () => {
  test('logs add, edit and delete of a Book entry and filters by Book', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-activity-feed-1', name: 'Nhan' });
      await setBookEnabled(page, true);

      const startDate = firstOfLastMonth();
      const cashRes = await page.request.post('/api/me/personal/wallets', {
        data: {
          name: 'Tiền mặt',
          currency: 'VND',
          kind: 'everyday',
          startAmount: 500_000,
          startDate,
        },
      });
      expect(cashRes.ok(), `create Tiền mặt failed: ${cashRes.status()}`).toBe(true);

      const tcbRes = await page.request.post('/api/me/personal/wallets/add', {
        data: {
          name: 'Techcombank',
          currency: 'VND',
          kind: 'everyday',
          startAmount: 1_000_000,
          startDate,
        },
      });
      expect(tcbRes.ok(), `create Techcombank failed: ${tcbRes.status()}`).toBe(true);
      const { wallet: tcb } = (await tcbRes.json()) as { wallet: WalletRecord };

      const categories = await getCategories(page);
      const expenseCat = categories.find(
        (c) => c.type === 'expense' && !c.hidden && !c.parentId && !c.id.endsWith(':lend'),
      );
      expect(expenseCat).toBeDefined();

      // 1. Add expense "Cà phê" 55.000₫ in Tiền mặt (default wallet)
      await openEntry(page, 'expense');
      await typeAmount(page, PHONE_VI, '55000');
      await pickCategory(page, expenseCat!.id);
      await page.getByTestId('entry-note-input').fill('Cà phê');
      const [createRes] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().includes('/api/me/personal/transactions') &&
            r.request().method() === 'POST' &&
            r.ok(),
        ),
        page.getByTestId('entry-save-btn').click(),
      ]);
      const createdJson = (await createRes.json()) as { entries: Array<{ id: string }> };
      const entryId = createdJson.entries[0]!.id;

      // 2. Edit it to 50.000₫ and Techcombank
      await page.goto(`/entries/${encodeURIComponent(entryId)}/edit`);
      await expect(page.getByTestId('amount-input').or(page.getByTestId('amount-keypad'))).toBeVisible();
      await typeAmount(page, PHONE_VI, '50000');
      await page.getByTestId('entry-wallet-row').click();
      await expect(page.getByTestId('wallet-picker-list')).toBeVisible();
      await page.getByTestId(`wallet-option-${tcb.id}`).click();
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().includes(`/api/me/personal/transactions/${entryId}`) &&
            r.request().method() === 'PATCH' &&
            r.ok(),
        ),
        page.getByTestId('entry-save-btn').click(),
      ]);

      // 3. Delete it
      await page.goto(`/entries/${encodeURIComponent(entryId)}`);
      await expect(page.getByTestId('tx-detail-delete')).toBeVisible();
      await page.getByTestId('tx-detail-delete').click();
      await expect(page.getByTestId('tx-delete-confirm')).toBeVisible();
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().includes(`/api/me/personal/transactions/${entryId}`) &&
            r.request().method() === 'DELETE' &&
            r.ok(),
        ),
        page.getByTestId('tx-delete-confirm').click(),
      ]);

      // 4. Open /activity and verify the three Book rows newest first
      await page.goto('/activity');
      const rows = page.locator('.fsl-activity__row');
      const bookRows = rows.filter({ hasText: 'Sổ chi tiêu' });
      await expect(bookRows).toHaveCount(3);

      // Delete row: contains "Đã xóa", is not a link
      const deleteRow = bookRows.nth(0);
      await expect(deleteRow).toContainText('Đã xóa');
      await expect(deleteRow.locator('a')).toHaveCount(0);

      // Edit row: change line with 55.000 struck inside <s> and 50.000 shown
      const editRow = bookRows.nth(1);
      const amountChange = editRow.locator('.fsl-activity__change').filter({ hasText: '50.000' });
      await expect(amountChange).toHaveCount(1);
      await expect(amountChange.locator('s')).toContainText('55.000');

      // Add row
      const addRow = bookRows.nth(2);
      await expect(addRow).toContainText('Cà phê');
      await expect(addRow.locator('a')).toHaveCount(0);

      // 5. Filter by Book: URL contains filter=book and only the three Book rows remain
      await page.getByTestId('activity-filter-book').click();
      await expect(page).toHaveURL(/filter=book/);
      await expect(rows).toHaveCount(3);
    } finally {
      await context.close();
    }
  });
});

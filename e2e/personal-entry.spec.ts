import { test, expect } from '@playwright/test';
import {
  PHONE_VI,
  createActorContext,
  getCategories,
  getPersonalList,
  getWallets,
  openEntry,
  setupNhanBook,
  signIn,
  todayIso,
  typeAmount,
} from './group-shares-helpers';

test.describe('Personal entry flows (PM-15)', () => {
  test('plain personal expense, income, and transfer update balances and appear in list', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-pm-entry-1', name: 'Nhan' });
      const { tcb, cash } = await setupNhanBook(page, { tcbStart: 1_000_000, cashStart: 500_000 });
      const categories = await getCategories(page);
      const expenseCat = categories.find(
        (c) => c.type === 'expense' && !c.hidden && !c.parentId && !c.id.endsWith(':lend'),
      );
      const incomeCat = categories.find(
        (c) => c.type === 'income' && !c.hidden && !c.parentId && !c.id.endsWith(':borrow'),
      );
      expect(expenseCat).toBeDefined();
      expect(incomeCat).toBeDefined();

      // 1. Plain personal expense: 55.000₫ from default wallet (Techcombank)
      await openEntry(page, 'expense');
      await typeAmount(page, PHONE_VI, '55000');
      await page.getByTestId(`category-tile-${expenseCat!.id}`).click();
      await page.getByTestId('entry-note-input').fill('Cà phê sáng');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);

      // 2. Plain personal income: 200.000₫ into default wallet (Techcombank)
      await openEntry(page, 'income');
      await typeAmount(page, PHONE_VI, '200000');
      await page.getByTestId(`category-tile-${incomeCat!.id}`).click();
      await page.getByTestId('entry-note-input').fill('Thưởng dự án');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);

      // 3. Transfer: 150.000₫ from Techcombank to Tiền mặt
      await openEntry(page, 'expense');
      await page.getByTestId('entry-tab-transfer').click();
      await typeAmount(page, PHONE_VI, '150000');
      await page.getByTestId('entry-to-wallet-row').click();
      await expect(page.getByTestId('wallet-picker-list')).toBeVisible();
      await page.getByTestId(`wallet-option-${cash.id}`).click();
      await page.getByTestId('entry-note-input').fill('Rút tiền mặt');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);

      // Verify balances:
      // Techcombank: 1.000.000 - 55.000 + 200.000 - 150.000 = 995.000
      // Tiền mặt: 500.000 + 150.000 = 650.000
      const wallets = await getWallets(page);
      expect(wallets.find((w) => w.id === tcb.id)?.balance).toBe(995_000);
      expect(wallets.find((w) => w.id === cash.id)?.balance).toBe(650_000);

      const list = await getPersonalList(page, { month: todayIso().slice(0, 7) });
      const notes = list.rows.map((r) => r.entry?.note).filter(Boolean);
      expect(notes).toContain('Cà phê sáng');
      expect(notes).toContain('Thưởng dự án');
      expect(notes).toContain('Rút tiền mặt');
    } finally {
      await context.close();
    }
  });

  test('foreign-currency expense with manual rate converts and saves', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-pm-fx-1', name: 'Nhan' });
      const { tcb } = await setupNhanBook(page, { tcbStart: 1_000_000 });
      const categories = await getCategories(page);
      const expenseCat = categories.find((c) => c.type === 'expense' && !c.hidden);
      expect(expenseCat).toBeDefined();

      await openEntry(page, 'expense');

      // Pick foreign currency USD and set rate 1 USD = 25.000₫ before entering amount
      await page.getByTestId('amount-currency-trigger').click();
      await page.getByTestId('currency-option-USD').click();
      await expect(page.getByTestId('fx-rate-step')).toBeVisible();
      await expect(page.getByTestId('fx-rate-skeleton')).toHaveCount(0);
      await page.getByTestId('fx-unit-rate-input').fill('25000');
      await page.getByRole('button', { name: /^(Use this rate|Dùng tỷ giá này)$/ }).click();
      await expect(page.getByTestId('fx-rate-step')).toHaveCount(0);

      // Enter 10 USD -> 250.000₫
      await typeAmount(page, PHONE_VI, '10');
      await expect(page.getByTestId('fx-rate-strip')).toBeVisible();

      await page.getByTestId(`category-tile-${expenseCat!.id}`).click();
      await page.getByTestId('entry-note-input').fill('Mua app USD');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);

      // Techcombank: 1.000.000 - 250.000 = 750.000
      const wallets = await getWallets(page);
      expect(wallets.find((w) => w.id === tcb.id)?.balance).toBe(750_000);
    } finally {
      await context.close();
    }
  });

  test('entry draft is saved in localStorage and restored on reload', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-pm-draft-1', name: 'Nhan' });
      await setupNhanBook(page);

      await openEntry(page, 'expense');
      await typeAmount(page, PHONE_VI, '123000');
      await page.getByTestId('entry-note-input').fill('Bản nháp cà phê');

      // Wait for debounced draft persistence (500ms)
      await page.waitForFunction(() => Boolean(window.localStorage.getItem('entry-draft:expense')));

      await page.reload();
      await expect(page.getByTestId('entry-draft-banner')).toBeVisible();
      await expect(page.getByTestId('entry-draft-preview')).toContainText('123.000₫');

      await page.getByTestId('entry-draft-continue').click();
      await expect(page.getByTestId('entry-draft-banner')).toHaveCount(0);
      await expect(page.getByTestId('entry-note-input')).toHaveValue('Bản nháp cà phê');
    } finally {
      await context.close();
    }
  });
});

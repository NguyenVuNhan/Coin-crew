import { test, expect, type Page } from '@playwright/test';
import {
  PHONE_VI,
  closeKeypad,
  createActorContext,
  currentMonth,
  firstOfLastMonth,
  getPersonalList,
  getWallets,
  monthBounds,
  setupNhanBook,
  signIn,
  typeAmount,
  type WalletRecord,
} from './group-shares-helpers';

async function createWallet(
  page: Page,
  data: { name: string; kind: 'everyday' | 'saving' | 'investment'; startAmount: number },
): Promise<WalletRecord> {
  const res = await page.request.post('/api/me/personal/wallets/add', {
    data: {
      name: data.name,
      currency: 'VND',
      kind: data.kind,
      startAmount: data.startAmount,
      startDate: firstOfLastMonth(),
    },
  });
  expect(res.ok(), `create wallet ${data.name} failed: ${res.status()}`).toBe(true);
  const { wallet } = (await res.json()) as { wallet: WalletRecord };
  return wallet;
}

async function createAsset(
  page: Page,
  data: { name: string; unit: string; groupName: string; decimals: number },
): Promise<{ id: string; name: string }> {
  const res = await page.request.post('/api/me/personal/assets', { data });
  expect(res.ok(), `create asset ${data.name} failed: ${res.status()}`).toBe(true);
  const { asset } = (await res.json()) as { asset: { id: string; name: string } };
  return asset;
}

async function getHoldings(
  page: Page,
  walletId: string,
): Promise<Array<{ walletId: string; assetId: string; quantity: number; cost: number }>> {
  const res = await page.request.get(`/api/me/personal/holdings?walletId=${encodeURIComponent(walletId)}`);
  expect(res.ok(), `getHoldings(${walletId}) failed: ${res.status()}`).toBe(true);
  const json = (await res.json()) as {
    holdings: Array<{ walletId: string; assetId: string; quantity: number; cost: number }>;
  };
  return json.holdings;
}

test.describe('Wallet decides the add form', () => {
  test('direct gold buy from Home + is one entry, updates balances and holdings, and survives delete + undo', async ({
    browser,
  }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-wd-direct-gold', name: 'Nhan' });
      const { tcb } = await setupNhanBook(page, { tcbStart: 42_500_000, cashStart: 500_000 });
      const goldWallet = await createWallet(page, { name: 'Vàng', kind: 'investment', startAmount: 0 });
      const goldAsset = await createAsset(page, { name: 'Vàng SJC', unit: 'chỉ', groupName: 'Vàng', decimals: 1 });

      // Home → + → pick the gold wallet
      await page.goto('/');
      await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
      await expect(page.getByTestId('amount-input').or(page.getByTestId('amount-keypad'))).toBeVisible();

      await page.getByTestId('entry-wallet-row').click();
      await page.getByTestId(`wallet-option-${goldWallet.id}`).click();
      await expect(page.getByTestId('entry-tab-expense')).toHaveText('Mua');
      await expect(page.getByTestId('entry-tab-income')).toHaveText('Bán');

      // Enter 15,000,000, pick the asset, quantity 1
      await typeAmount(page, PHONE_VI, '15000000');
      await closeKeypad(page);
      await expect(page.getByTestId('entry-asset-row')).toBeVisible();

      await page.getByTestId('entry-asset-row').click();
      await expect(page.getByTestId('asset-picker-list')).toBeVisible();
      await page.getByTestId(`asset-option-${goldAsset.id}`).click();
      await page.getByTestId('entry-quantity').fill('1');

      // Payer row automatically moved to the everyday wallet
      await expect(page.getByTestId('entry-cash-wallet-row')).toBeVisible();
      await expect(page.getByTestId('entry-cash-wallet-row')).toContainText(tcb.name);

      const [saveRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);
      expect(saveRes.ok()).toBe(true);
      const saved = (await saveRes.json()) as { entries: Array<{ id: string; type: string }> };
      const buyId = saved.entries[0]!.id;
      expect(saved.entries[0]!.type).toBe('buy');

      // One row in the Book, Techcombank down 15,000,000, gold cash unchanged, holding up by 1 chỉ (10 raw units)
      const bounds = monthBounds(currentMonth());
      const bookAfterSave = await getPersonalList(page, bounds);
      const bookEntriesAfterSave = bookAfterSave.rows.filter((r) => r.kind === 'entry');
      expect(bookEntriesAfterSave).toHaveLength(1);
      expect(bookEntriesAfterSave[0]!.entry?.id).toBe(buyId);

      const walletsAfterSave = await getWallets(page);
      expect(walletsAfterSave.find((w) => w.id === tcb.id)?.balance).toBe(27_500_000);
      expect(walletsAfterSave.find((w) => w.id === goldWallet.id)?.balance).toBe(0);

      const holdingsAfterSave = await getHoldings(page, goldWallet.id);
      expect(holdingsAfterSave.find((h) => h.assetId === goldAsset.id)?.quantity).toBe(10);

      // Delete the direct buy from its detail sheet, then undo from the snackbar
      await page.goto('/transactions');
      await page.getByTestId(`tx-row-${buyId}`).click();
      await expect(page.getByTestId('tx-detail-delete')).toBeVisible();
      await page.getByTestId('tx-detail-delete').click();
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes(`/api/me/personal/transactions/${buyId}`) && r.request().method() === 'DELETE',
        ),
        page.getByTestId('tx-delete-confirm').click(),
      ]);

      const snackbar = page.locator('.fsl-snackbar');
      await expect(snackbar).toBeVisible();
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/me/personal/transactions/restore') && r.request().method() === 'POST',
        ),
        snackbar.getByRole('button', { name: 'Hoàn tác' }).click(),
      ]);

      // Same numbers after undo
      const bookAfterUndo = await getPersonalList(page, bounds);
      const bookEntriesAfterUndo = bookAfterUndo.rows.filter((r) => r.kind === 'entry');
      expect(bookEntriesAfterUndo).toHaveLength(1);
      expect(bookEntriesAfterUndo[0]!.entry?.id).toBe(buyId);

      const walletsAfterUndo = await getWallets(page);
      expect(walletsAfterUndo.find((w) => w.id === tcb.id)?.balance).toBe(27_500_000);
      expect(walletsAfterUndo.find((w) => w.id === goldWallet.id)?.balance).toBe(0);

      const holdingsAfterUndo = await getHoldings(page, goldWallet.id);
      expect(holdingsAfterUndo.find((h) => h.assetId === goldAsset.id)?.quantity).toBe(10);
    } finally {
      await context.close();
    }
  });

  test('transfer to an investment wallet stays plain, then a buy uses its own cash', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-wd-topup-then-buy', name: 'Nhan' });
      const { tcb } = await setupNhanBook(page, { tcbStart: 20_000_000, cashStart: 500_000 });
      const fmarket = await createWallet(page, { name: 'Fmarket', kind: 'investment', startAmount: 0 });
      const fundAsset = await createAsset(page, { name: 'CCQ', unit: 'ccq', groupName: 'Quỹ', decimals: 0 });

      // Plain transfer from Techcombank to Fmarket with no asset/deposit fields
      await page.goto('/entries/new?type=transfer');
      await expect(page.getByTestId('amount-input').or(page.getByTestId('amount-keypad'))).toBeVisible();
      await typeAmount(page, PHONE_VI, '5000000');
      await closeKeypad(page);

      await page.getByTestId('entry-to-wallet-row').click();
      await page.getByTestId(`wallet-option-${fmarket.id}`).click();

      await expect(page.getByTestId('entry-asset-row')).toHaveCount(0);
      await expect(page.getByTestId('entry-cash-wallet-row')).toHaveCount(0);
      await expect(page.getByTestId('deposit-rate')).toHaveCount(0);

      const [transferRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);
      expect(transferRes.ok()).toBe(true);

      // Buy inside Fmarket for 2,000,000: Trả từ stays on Fmarket's own cash
      await page.goto(`/wallets/${fmarket.id}`);
      await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
      await expect(page).toHaveURL(new RegExp(`/entries/new\\?type=expense&wallet=${fmarket.id}`));
      await typeAmount(page, PHONE_VI, '2000000');
      await closeKeypad(page);

      await expect(page.getByTestId('entry-cash-wallet-row')).toContainText(`Tiền trong ví ${fmarket.name}`);
      await expect(page.getByTestId('entry-cash-wallet-reason')).toHaveCount(0);

      await page.getByTestId('entry-asset-row').click();
      await expect(page.getByTestId('asset-picker-list')).toBeVisible();
      await page.getByTestId(`asset-option-${fundAsset.id}`).click();
      await page.getByTestId('entry-quantity').fill('100');

      const [buyRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);
      expect(buyRes.ok()).toBe(true);

      const wallets = await getWallets(page);
      expect(wallets.find((w) => w.id === tcb.id)?.balance).toBe(15_000_000);
      expect(wallets.find((w) => w.id === fmarket.id)?.balance).toBe(3_000_000);

      const holdings = await getHoldings(page, fmarket.id);
      expect(holdings.find((h) => h.assetId === fundAsset.id)?.quantity).toBe(100);
    } finally {
      await context.close();
    }
  });

  test('sell sends proceeds to the everyday wallet', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-wd-sell-to-bank', name: 'Nhan' });
      const { tcb } = await setupNhanBook(page, { tcbStart: 10_000_000, cashStart: 500_000 });
      const goldWallet = await createWallet(page, { name: 'Vàng', kind: 'investment', startAmount: 0 });
      const goldAsset = await createAsset(page, { name: 'Vàng SJC', unit: 'chỉ', groupName: 'Vàng', decimals: 1 });

      // Seed an initial holding of 2 chỉ via API (direct buy paid from Techcombank)
      const seedBuy = await page.request.post('/api/me/personal/transactions', {
        data: {
          type: 'buy',
          walletId: goldWallet.id,
          cashWalletId: tcb.id,
          assetId: goldAsset.id,
          quantity: 20,
          amount: 16_000_000,
          date: firstOfLastMonth(),
        },
      });
      expect(seedBuy.ok(), `seed buy failed: ${seedBuy.status()}`).toBe(true);

      const beforeSell = await getWallets(page);
      const tcbBefore = beforeSell.find((w) => w.id === tcb.id)!.balance;

      // Open the gold wallet, tap +, switch to Bán, pick Techcombank as "Tiền về"
      await page.goto(`/wallets/${goldWallet.id}`);
      await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
      await expect(page.getByTestId('entry-tab-income')).toHaveText('Bán');
      await page.getByTestId('entry-tab-income').click();

      await typeAmount(page, PHONE_VI, '9000000');
      await closeKeypad(page);

      await page.getByTestId('entry-asset-row').click();
      await expect(page.getByTestId('asset-picker-list')).toBeVisible();
      await page.getByTestId(`asset-option-${goldAsset.id}`).click();
      await page.getByTestId('entry-quantity').fill('1');

      await page.getByTestId('entry-cash-wallet-row').click();
      await expect(page.getByTestId('cash-wallet-picker-list')).toBeVisible();
      await page.getByTestId(`cash-wallet-option-${tcb.id}`).click();
      await expect(page.getByTestId('entry-cash-wallet-row')).toContainText(tcb.name);

      const [sellRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);
      expect(sellRes.ok()).toBe(true);

      const walletsAfter = await getWallets(page);
      expect(walletsAfter.find((w) => w.id === tcb.id)?.balance).toBe(tcbBefore + 9_000_000);
      expect(walletsAfter.find((w) => w.id === goldWallet.id)?.balance).toBe(0);

      const holdings = await getHoldings(page, goldWallet.id);
      expect(holdings.find((h) => h.assetId === goldAsset.id)?.quantity).toBe(10);
    } finally {
      await context.close();
    }
  });

  test('deposit paid from the everyday wallet shows the payer row and reduces the everyday wallet', async ({
    browser,
  }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-wd-direct-deposit', name: 'Nhan' });
      const { tcb } = await setupNhanBook(page, { tcbStart: 30_000_000, cashStart: 500_000 });
      const saving = await createWallet(page, { name: 'Tiết kiệm', kind: 'saving', startAmount: 0 });

      await page.goto(`/wallets/${saving.id}`);
      await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
      await expect(page).toHaveURL(new RegExp(`/entries/new\\?type=expense&wallet=${saving.id}`));
      await expect(page.getByTestId('amount-input').or(page.getByTestId('amount-keypad'))).toBeVisible();

      await typeAmount(page, PHONE_VI, '20000000');
      await closeKeypad(page);
      await page.getByTestId('deposit-rate').fill('5,5');
      await page.getByTestId('deposit-term-6').click();

      await expect(page.getByTestId('entry-cash-wallet-row')).toBeVisible();
      await expect(page.getByTestId('entry-cash-wallet-row')).toContainText(tcb.name);
      await expect(page.getByTestId('entry-save-btn')).toContainText('Gửi tiết kiệm ·');

      const [depositRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/deposits') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);
      expect(depositRes.ok()).toBe(true);

      const wallets = await getWallets(page);
      expect(wallets.find((w) => w.id === tcb.id)?.balance).toBe(10_000_000);
      expect(wallets.find((w) => w.id === saving.id)?.balance).toBe(0);
    } finally {
      await context.close();
    }
  });

  test('a savings wallet pays a loan from Chuyển with the money set aside for it', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-wd-saving-loan', name: 'Nhan' });
      const { tcb } = await setupNhanBook(page, { tcbStart: 10_000_000, cashStart: 500_000 });
      const houseFund = await createWallet(page, { name: 'Quỹ nhà', kind: 'saving', startAmount: 50_000_000 });
      // The browser's day, as the form uses: Vietnam's is already tomorrow for a browser on UTC in the evening.
      const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
      const loanRes = await page.request.post('/api/me/personal/loans/manual', {
        data: {
          requestId: 'e2e-wd-loan', name: 'Techcombank – HĐ ưu đãi', openingDate: firstOfLastMonth(),
          openingPrincipal: 100_000_000, monthlyTarget: 0,
          rows: [{ type: 'annual', date: today, principal: 20_000_000, interest: 5_000_000 }],
        },
      });
      expect(loanRes.ok(), `create loan failed: ${loanRes.status()} ${await loanRes.text()}`).toBe(true);
      const { loan } = (await loanRes.json()) as { loan: { id: string } };
      const readiness = (await (
        await page.request.get(`/api/me/personal/loans/${loan.id}/readiness`)
      ).json()) as { reservationId: string };
      const reserveRes = await page.request.post(
        `/api/me/personal/reservations/${readiness.reservationId}/movements`,
        { data: { kind: 'reserve', requestId: 'e2e-wd-reserve', walletId: houseFund.id, amount: 40_000_000, date: today } },
      );
      expect(reserveRes.ok(), `reserve failed: ${reserveRes.status()}`).toBe(true);

      await page.goto(`/wallets/${houseFund.id}`);
      await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
      await expect(page.getByTestId('entry-tab-expense')).toHaveText('Gửi tiết kiệm');
      await page.getByTestId('entry-tab-transfer').click();
      await typeAmount(page, PHONE_VI, '25000000');
      await closeKeypad(page);
      await page.getByTestId('entry-to-wallet-row').click();
      await page.getByTestId(`loan-option-${loan.id}`).click();

      await expect(page.getByTestId('entry-loan-row')).toContainText('Techcombank – HĐ ưu đãi');
      await expect(page.getByTestId('entry-wallet-row')).toContainText('Quỹ nhà');
      await page.getByTestId('entry-loan-purpose-row').click();
      await page.locator('[data-testid^="entry-loan-purpose-option-"]').first().click();
      await page.getByTestId('entry-category-row').click();
      await page.locator('[data-testid^="category-tile-"]').first().click();

      const [saved] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);
      expect(saved.status(), await saved.text()).toBe(201);

      const wallets = (await getWallets(page)) as Array<WalletRecord & { reservedMinor?: number }>;
      expect(wallets.find((w) => w.id === houseFund.id)).toMatchObject({ balance: 25_000_000, reservedMinor: 15_000_000 });
      expect(wallets.find((w) => w.id === tcb.id)?.balance).toBe(10_000_000);
    } finally {
      await context.close();
    }
  });
});

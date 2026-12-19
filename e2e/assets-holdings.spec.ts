import { test, expect } from '@playwright/test';
import {
  PHONE_VI,
  createActorContext,
  firstOfLastMonth,
  setupNhanBook,
  signIn,
  typeAmount,
  type WalletRecord,
  closeKeypad,
} from './group-shares-helpers';

test.describe('Assets & Holdings (PM-15)', () => {
  test('investment wallet buy and sell trades update holdings', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-pm-assets-1', name: 'Nhan' });
      await setupNhanBook(page, { tcbStart: 1_000_000, cashStart: 500_000 });

      // Create an investment wallet and an asset
      const invRes = await page.request.post('/api/me/personal/wallets/add', {
        data: {
          name: 'Đầu tư',
          currency: 'VND',
          kind: 'investment',
          startAmount: 10_000_000,
          startDate: firstOfLastMonth(),
        },
      });
      expect(invRes.ok(), `create investment wallet failed: ${invRes.status()}`).toBe(true);
      const { wallet: invWallet } = (await invRes.json()) as { wallet: WalletRecord };

      const assetRes = await page.request.post('/api/me/personal/assets', {
        data: {
          name: 'Vàng SJC E2E',
          unit: 'chỉ',
          groupName: 'Vàng',
          decimals: 2,
        },
      });
      expect(assetRes.ok(), `create asset failed: ${assetRes.status()}`).toBe(true);
      const { asset } = (await assetRes.json()) as { asset: { id: string; name: string } };

      // 1. Open investment wallet and record a BUY trade (2 chỉ for 4.000.000₫)
      await page.goto(`/wallets/${invWallet.id}`);
      await page.getByTestId('wallet-add-expense').click();
      await expect(page).toHaveURL(new RegExp(`/entries/new\\?type=expense&wallet=${invWallet.id}`));
      await expect(page.getByTestId('amount-input').or(page.getByTestId('amount-keypad'))).toBeVisible();

      await typeAmount(page, PHONE_VI, '4000000');
      // B9: the buy/sell tiles live in the category sheet behind the "Danh mục" row.
      await closeKeypad(page);
      await page.getByTestId('entry-category-row').click();
      await page.getByTestId('category-tile-buy').click();
      await expect(page.getByTestId('entry-asset-row')).toBeVisible();

      await page.getByTestId('entry-asset-row').click();
      await expect(page.getByTestId('asset-picker-list')).toBeVisible();
      await page.getByTestId(`asset-option-${asset.id}`).click();

      await page.getByTestId('entry-quantity').fill('2');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);

      // Verify holdings shown on WalletScreen
      await page.goto(`/wallets/${invWallet.id}`);
      await expect(page.getByTestId('wallet-holdings')).toBeVisible();
      await expect(page.getByTestId('wallet-holdings-card')).toBeVisible();
      const holdingRow = page.getByTestId(`wallet-holding-${asset.id}`);
      await expect(holdingRow).toBeVisible();
      await expect(holdingRow).toContainText('Vàng SJC E2E');
      await expect(holdingRow).toContainText('2');
      await expect(page.getByTestId('wallet-holding-cash')).toContainText('6.000.000₫');

      // 2. Record a SELL trade (1 chỉ for 2.200.000₫)
      await page.getByTestId('wallet-add-income').click();
      await expect(page).toHaveURL(new RegExp(`/entries/new\\?type=income&wallet=${invWallet.id}`));
      await expect(page.getByTestId('amount-input').or(page.getByTestId('amount-keypad'))).toBeVisible();

      await typeAmount(page, PHONE_VI, '2200000');
      // B9: the buy/sell tiles live in the category sheet behind the "Danh mục" row.
      await closeKeypad(page);
      await page.getByTestId('entry-category-row').click();
      await page.getByTestId('category-tile-sell').click();
      await expect(page.getByTestId('entry-asset-row')).toBeVisible();

      await page.getByTestId('entry-asset-row').click();
      await expect(page.getByTestId('asset-picker-list')).toBeVisible();
      await page.getByTestId(`asset-option-${asset.id}`).click();

      await expect(page.getByTestId('entry-held')).toBeVisible();
      await page.getByTestId('entry-quantity').fill('1');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);

      // Verify updated holdings (1 chỉ left, cash 8.200.000₫)
      await page.goto(`/wallets/${invWallet.id}`);
      await expect(page.getByTestId(`wallet-holding-${asset.id}`)).toContainText('1');
      await expect(page.getByTestId('wallet-holding-cash')).toContainText('8.200.000₫');

      // Verify asset appears on AssetsScreen
      await page.goto('/personal/assets');
      await expect(page.getByTestId(`asset-row-${asset.id}`)).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

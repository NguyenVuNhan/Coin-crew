import { test, expect } from '@playwright/test';
import {
  PHONE_VI,
  createActorContext,
  getCategories,
  getWallets,
  setupNhanBook,
  signIn,
  typeAmount,
} from './group-shares-helpers';

test.describe('Wallets & Term Deposits (PM-15)', () => {
  test('multi-currency wallet list, wallet visibility & exclude from overview', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-pm-wallets-1', name: 'Nhan' });
      const { tcb, cash, usd } = await setupNhanBook(page, { tcbStart: 1_000_000, cashStart: 500_000 });
      const categories = await getCategories(page);
      const expenseCat = categories.find((c) => c.type === 'expense' && !c.hidden);
      expect(expenseCat).toBeDefined();

      // Multi-currency wallet list
      await page.goto('/wallets');
      await expect(page.getByTestId('wallets-total')).toBeVisible();
      await expect(page.getByTestId('wallets-per-currency')).toBeVisible();
      await expect(page.getByTestId('wallets-group-everyday')).toBeVisible();
      await expect(page.getByTestId(`wallet-row-${tcb.id}`)).toBeVisible();
      await expect(page.getByTestId(`wallet-row-${cash.id}`)).toBeVisible();
      await expect(page.getByTestId(`wallet-row-${usd.id}`)).toBeVisible();

      // Open Cash wallet and configure WalletVisibilitySheet
      await page.getByTestId(`wallet-row-${cash.id}`).click();
      await expect(page).toHaveURL(new RegExp(`/wallets/${cash.id}$`));

      await page.getByTestId('wallet-menu-btn').click();
      await page.getByTestId('wallet-menu-visibility').click();
      await expect(page.getByTestId('wallet-visibility-sheet')).toBeVisible();

      const catSwitch = page.getByTestId(`vis-cat-${expenseCat!.id}`);
      const beforeChecked = await catSwitch.getAttribute('aria-checked');
      await catSwitch.click();
      await expect(catSwitch).toHaveAttribute('aria-checked', beforeChecked === 'true' ? 'false' : 'true');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('wallet-visibility-sheet')).toHaveCount(0);

      // Hide Cash wallet from overview total via WalletForm ("Include in total/reports")
      await page.getByTestId('wallet-menu-btn').click();
      await page.getByRole('button', { name: /^(Edit wallet|Sửa ví)$/ }).click();
      await expect(page.getByTestId('wallet-form')).toBeVisible();
      await page.getByTestId('wallet-form-exclude-reports').click();
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/me/personal/wallets/${cash.id}`) && r.request().method() === 'PATCH'),
        page.getByTestId('wallet-form-submit').click(),
      ]);
      await expect(page.getByTestId('wallet-form')).toHaveCount(0);

      // Return to /wallets and verify Cash wallet is still listed
      await page.goto('/wallets');
      await expect(page.getByTestId(`wallet-row-${cash.id}`)).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('edit the starting balance of an existing wallet', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-pm-start-balance', name: 'Nhan' });
      const { cash } = await setupNhanBook(page, { tcbStart: 1_000_000, cashStart: 0 });

      const openEditForm = async () => {
        await page.getByTestId('wallet-menu-btn').click();
        await page.getByRole('button', { name: /^(Edit wallet|Sửa ví)$/ }).click();
        await expect(page.getByTestId('wallet-form')).toBeVisible();
      };

      await page.goto(`/wallets/${cash.id}`);
      // The second edit covers an account that already has a saved change.
      for (const [typed, shown] of [['750000', '750.000₫'], ['1200000', '1.200.000₫']] as const) {
        await openEditForm();
        await page.getByTestId('wallet-form-amount').fill(typed);
        const [response] = await Promise.all([
          page.waitForResponse((r) => r.url().includes(`/api/me/personal/wallets/${cash.id}`) && r.request().method() === 'PATCH'),
          page.getByTestId('wallet-form-submit').click(),
        ]);
        expect(response.status()).toBe(200);
        await expect(page.getByTestId('wallet-form')).toHaveCount(0);
        await expect(page.getByTestId('wallet-summary')).toContainText(shown);
      }

      await page.reload();
      await expect(page.getByTestId('wallet-summary')).toContainText('1.200.000₫');
      const saved = (await getWallets(page)).find((w) => w.id === cash.id);
      expect(saved).toMatchObject({ startAmount: 1_200_000, balance: 1_200_000 });
    } finally {
      await context.close();
    }
  });

  test('open a saving wallet and create a term deposit', async ({ browser }) => {
    const context = await createActorContext(browser, PHONE_VI);
    const page = await context.newPage();

    try {
      await signIn(page, { sub: 'e2e-pm-saving-1', name: 'Nhan' });
      await setupNhanBook(page, { tcbStart: 1_000_000, cashStart: 500_000 });

      await page.goto('/wallets');
      await page.getByTestId('wallets-add').first().click();
      await expect(page.getByTestId('wallet-form')).toBeVisible();

      await page.getByTestId('wallet-form-name').fill('Tiết kiệm ACB');
      await page.getByTestId('wallet-form-kind-saving').click();
      await page.getByTestId('wallet-form-goal-target').click();
      await page.getByTestId('wallet-form-goal-amount-input').fill('20000000');
      await page.getByTestId('wallet-form-goal-date').fill('2027-12-31');
      await page.getByTestId('wallet-form-amount').fill('10000000');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/wallets/add') && r.request().method() === 'POST'),
        page.getByTestId('wallet-form-submit').click(),
      ]);
      await expect(page.getByTestId('wallet-form')).toHaveCount(0);

      await expect(page.getByTestId('wallets-group-saving')).toBeVisible();
      const wallets = await getWallets(page);
      const saving = wallets.find((w) => w.kind === 'saving' && w.name === 'Tiết kiệm ACB');
      expect(saving).toBeDefined();

      // Open the saving wallet and start a term deposit
      await page.getByTestId(`wallet-row-${saving!.id}`).click();
      await expect(page).toHaveURL(new RegExp(`/wallets/${saving!.id}$`));

      await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
      await expect(page).toHaveURL(new RegExp(`/entries/new\\?type=expense&wallet=${saving!.id}`));
      await expect(page.getByTestId('amount-input').or(page.getByTestId('amount-keypad'))).toBeVisible();

      await typeAmount(page, PHONE_VI, '5000000');
      await page.getByTestId('deposit-rate').fill('5,5');
      await page.getByTestId('deposit-term-select').click();
      await page.getByRole('option', { name: '6 tháng', exact: true }).click();
      await expect(page.getByTestId('deposit-summary')).toBeVisible();

      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/me/personal/deposits') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);

      // Verify deposit and locked term-deposit amount on the saving wallet screen
      await page.goto(`/wallets/${saving!.id}`);
      await expect(page.getByTestId('wallet-deposits')).toBeVisible();
      await expect(page.getByTestId('wallet-locked-line')).toHaveText(
        '5.000.000₫ đang gửi có kỳ hạn, chưa tính vào số dư',
      );
    } finally {
      await context.close();
    }
  });
});

import { test, expect } from '@playwright/test';
import {
  createActorContext,
  createCategory,
  createPersonalEntry,
  firstOfLastMonth,
  PHONE_VI,
  setBookEnabled,
  signIn,
  todayIso,
  type WalletRecord,
} from './group-shares-helpers';

test('allocation: switch on, 50/30/20 plan, Báo cáo → Phân bổ, Chia 1.000.000, Chờ xác nhận → đang chờ mua', async ({
  browser,
}) => {
  const context = await createActorContext(browser, PHONE_VI);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-allocation-flow', name: 'Nhan' });
    await setBookEnabled(page, true);

    const startDate = firstOfLastMonth();
    const today = todayIso();

    // Wallets: VND salary, savings, and investment "SSI".
    const salaryRes = await page.request.post('/api/me/personal/wallets', {
      data: {
        name: 'Lương',
        currency: 'VND',
        kind: 'everyday',
        startAmount: 10_000_000,
        startDate,
      },
    });
    expect(salaryRes.ok(), `create Lương failed: ${salaryRes.status()}`).toBe(true);

    const savingsRes = await page.request.post('/api/me/personal/wallets/add', {
      data: {
        name: 'Tiết kiệm',
        currency: 'VND',
        kind: 'everyday',
        startAmount: 2_000_000,
        startDate,
      },
    });
    expect(savingsRes.ok(), `create Tiết kiệm failed: ${savingsRes.status()}`).toBe(true);
    const { wallet: savings } = (await savingsRes.json()) as { wallet: WalletRecord };

    const ssiRes = await page.request.post('/api/me/personal/wallets/add', {
      data: {
        name: 'SSI',
        currency: 'VND',
        kind: 'investment',
        startAmount: 3_000_000,
        startDate,
      },
    });
    expect(ssiRes.ok(), `create SSI failed: ${ssiRes.status()}`).toBe(true);
    const { wallet: ssi } = (await ssiRes.json()) as { wallet: WalletRecord };

    // ETF asset + buy on SSI.
    const assetRes = await page.request.post('/api/me/personal/assets', {
      data: {
        name: 'E1VFVN30',
        unit: 'ccq',
        groupName: 'ETF',
        decimals: 0,
      },
    });
    expect(assetRes.ok(), `create ETF asset failed: ${assetRes.status()}`).toBe(true);
    const { asset: etfAsset } = (await assetRes.json()) as { asset: { id: string } };

    const buyRes = await page.request.post('/api/me/personal/transactions', {
      data: {
        type: 'buy',
        walletId: ssi.id,
        assetId: etfAsset.id,
        quantity: 100,
        amount: 2_000_000,
        date: today,
      },
    });
    expect(buyRes.ok(), `buy ETF failed: ${buyRes.status()}`).toBe(true);

    // Plan lines are a category, an asset or a wallet (spec §11c, B1).
    // Cổ phiếu: an expense category turned on in SSI, with one recorded expense.
    const stocksCategory = await createCategory(page, { name: 'Cổ phiếu', type: 'expense' });
    const visRes = await page.request.put(
      `/api/me/personal/categories/${stocksCategory.id}/wallets`,
      { data: { walletIds: [ssi.id] } },
    );
    expect(visRes.ok(), `turn on Cổ phiếu failed: ${visRes.status()}`).toBe(true);
    await createPersonalEntry(page, {
      type: 'expense',
      walletId: ssi.id,
      categoryId: stocksCategory.id,
      amount: 500_000,
      date: today,
    });

    const savingsKey = `wallet:${savings.id}`;
    const etfKey = `asset:${etfAsset.id}`;
    const stocksKey = `category:${stocksCategory.id}`;

    // Plan 50/30/20.
    const planRes = await page.request.post('/api/me/personal/allocation/plans', {
      data: {
        name: 'Kế hoạch 50/30/20',
        leanPreset: 'normal',
        roundStep: 10000,
        kinds: [
          {
            targetType: 'wallet',
            targetId: savings.id,
            targetBps: 5000,
            services: [{ walletId: savings.id, bps: 10000 }],
          },
          {
            targetType: 'asset',
            targetId: etfAsset.id,
            targetBps: 3000,
            services: [{ walletId: ssi.id, bps: 10000 }],
          },
          {
            targetType: 'category',
            targetId: stocksCategory.id,
            targetBps: 2000,
            services: [{ walletId: ssi.id, bps: 10000 }],
          },
        ],
      },
    });
    expect(
      planRes.ok(),
      `create plan failed: ${planRes.status()} ${planRes.ok() ? '' : await planRes.text()}`,
    ).toBe(true);

    // Báo cáo → Phân bổ shows bars.
    await page.goto('/reports');
    const incomeTab = page.getByRole('tab', { name: 'Thu chi', exact: true });
    await expect(incomeTab).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('alloc-tab').click();
    await expect(page).toHaveURL(/\/reports\?view=alloc$/);

    await expect(page.getByTestId(`alloc-bar-${savingsKey}`)).toBeVisible();
    await expect(page.getByTestId(`alloc-bar-${etfKey}`)).toBeVisible();
    await expect(page.getByTestId(`alloc-bar-${stocksKey}`)).toBeVisible();

    await incomeTab.click();
    await expect(page).toHaveURL(/\/reports$/);
    await expect(page.getByTestId('alloc-free-amount')).toBeHidden();
    await page.getByTestId('alloc-tab').click();
    await expect(page.getByTestId(`alloc-bar-${savingsKey}`)).toBeVisible();

    // "Chia" 1.000.000 → suggestion lines sum 1.000.000.
    await page.getByTestId('alloc-free-amount').fill('1000000');
    await page.getByRole('button', { name: 'Chia', exact: true }).click();
    await expect(page).toHaveURL(/\/allocation\/suggest/);

    await expect(page.getByTestId('alloc-suggest-amount')).toContainText('1.000.000₫');
    const splitInputs = page.locator(
      '[data-testid="alloc-section-split"] input[data-testid^="alloc-input-"]',
    );
    const lineCount = await splitInputs.count();
    expect(lineCount).toBe(3);

    let lineSum = 0;
    for (let i = 0; i < lineCount; i++) {
      const raw = await splitInputs.nth(i).inputValue();
      lineSum += Number(raw.replace(/[^\d]/g, ''));
    }
    expect(lineSum).toBe(1_000_000);

    // Accept → grouped confirm page with Tiết kiệm and SSI transfers.
    await page.getByTestId('alloc-accept-btn').click();
    await expect(page).toHaveURL(/\/allocation\/confirm\//);

    const savingsRow = page.locator('[data-testid^="alloc-confirm-row-"]', {
      hasText: 'Tiết kiệm',
    });
    const ssiRow = page.locator('[data-testid^="alloc-confirm-row-"]', {
      hasText: 'SSI',
    });
    await expect(savingsRow).toBeVisible();
    await expect(ssiRow).toBeVisible();

    // Confirm transfers → back to /recurring, then SSI bar shows "đang chờ mua".
    await page.getByTestId('alloc-confirm-submit').click();
    await expect(page).toHaveURL(/\/recurring/);
    await expect(page.getByTestId('alloc-confirm-group')).toHaveCount(0);

    await page.goto('/reports?view=alloc');
    await expect(page.getByTestId(`alloc-bar-${stocksKey}`)).toContainText('đang chờ mua');
  } finally {
    await context.close();
  }
});

test('allocation: personal switch off hides Phân bổ tab and blocks /allocation/plans', async ({
  browser,
}) => {
  const context = await createActorContext(browser, PHONE_VI);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-allocation-off', name: 'Nhan' });
    await setBookEnabled(page, false);

    await page.goto('/reports');
    await expect(page).toHaveURL(/\/trips$/);
    await expect(page.getByTestId('alloc-tab')).toHaveCount(0);

    await page.goto('/allocation/plans');
    await expect(page).toHaveURL(/\/trips$/);
    await expect(page.getByTestId('alloc-plan-save')).toHaveCount(0);

    expect((await page.request.get('/api/me/personal/allocation/plans')).status()).toBe(403);
  } finally {
    await context.close();
  }
});

test('Reports tabs switch with the keyboard and keep the pill aligned across viewport sizes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'));
  await signIn(page, { sub: 'e2e-reports-tabs', name: 'Reports tester' });
  await setBookEnabled(page, true);
  await page.goto('/reports');

  const income = page.getByRole('tab', { name: 'Income & spending' });
  const allocation = page.getByRole('tab', { name: 'Allocation', exact: true });
  const pill = page.locator('[data-slot="tab-indicator"]');
  const checkPill = async () => {
    await expect.poll(() => pill.evaluate((indicator) => {
      const selected = indicator.parentElement!.querySelector('[aria-selected="true"]')!;
      const tab = selected.getBoundingClientRect();
      const highlight = indicator.getBoundingClientRect();
      return Math.max(
        Math.abs(tab.left - highlight.left),
        Math.abs(tab.top - highlight.top),
        Math.abs(tab.width - highlight.width),
        Math.abs(tab.height - highlight.height),
      );
    })).toBeLessThanOrEqual(1);
  };

  await expect(page.getByRole('tabpanel', { name: 'Income & spending' })).toContainText('No transactions in this period');
  await checkPill();
  await expect(pill).toHaveCSS('transition-duration', '0.2s');
  await income.focus();
  await income.press('ArrowRight');
  await expect(page).toHaveURL(/\/reports\?view=alloc$/);
  await expect(allocation).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Allocation' })).toContainText('No allocation plan yet');
  await checkPill();

  await page.setViewportSize({ width: 1280, height: 812 });
  await checkPill();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(pill).toHaveCSS('transition-duration', '0s');
  await allocation.press('ArrowLeft');
  await expect(page).toHaveURL(/\/reports$/);
  await expect(income).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Income & spending' })).toContainText('No transactions in this period');
  await checkPill();
});

import { test, expect } from '@playwright/test';
import {
  createActorContext,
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

    // Kinds are Đầu tư sub-categories (spec §11b): the first allocation read seeds Đầu tư.
    const plansReadRes = await page.request.get('/api/me/personal/allocation/plans');
    expect(plansReadRes.ok(), `get plans failed: ${plansReadRes.status()}`).toBe(true);

    const catsRes = await page.request.get('/api/me/personal/categories');
    expect(catsRes.ok(), `get categories failed: ${catsRes.status()}`).toBe(true);
    const { categories } = (await catsRes.json()) as {
      categories: { id: string; name: string; parentId: string | null }[];
    };
    const investRoot = categories.find((c) => c.parentId === null && c.name === 'Đầu tư');
    expect(investRoot, 'Đầu tư should be seeded by the allocation read').toBeDefined();
    const investChild = (name: string) => {
      const found = categories.find((c) => c.parentId === investRoot!.id && c.name === name);
      expect(found, `Đầu tư child ${name} should exist`).toBeDefined();
      return found!;
    };
    const savingsKind = investChild('Tiết kiệm');
    const etfKind = investChild('ETF');
    const stocksKind = investChild('Cổ phiếu');

    // Turn each kind on for the wallets that hold it (per-wallet category visibility).
    const visibility: [{ id: string }, string[]][] = [
      [savingsKind, [savings.id]],
      [etfKind, [ssi.id]],
      [stocksKind, [ssi.id]],
    ];
    for (const [kind, walletIds] of visibility) {
      const visRes = await page.request.put(`/api/me/personal/categories/${kind.id}/wallets`, {
        data: { walletIds },
      });
      expect(visRes.ok(), `turn on ${kind.id} failed: ${visRes.status()}`).toBe(true);
    }

    // Plan 50/30/20.
    const planRes = await page.request.post('/api/me/personal/allocation/plans', {
      data: {
        name: 'Kế hoạch 50/30/20',
        leanPreset: 'normal',
        roundStep: 10000,
        kinds: [
          { kindId: savingsKind.id, targetBps: 5000, services: [{ walletId: savings.id, bps: 10000 }] },
          { kindId: etfKind.id, targetBps: 3000, services: [{ walletId: ssi.id, bps: 10000 }] },
          { kindId: stocksKind.id, targetBps: 2000, services: [{ walletId: ssi.id, bps: 10000 }] },
        ],
      },
    });
    expect(planRes.ok(), `create plan failed: ${planRes.status()}`).toBe(true);

    // Báo cáo → Phân bổ shows bars.
    await page.goto('/reports');
    await page.getByTestId('alloc-tab').click();

    await expect(page.getByTestId(`alloc-bar-${savingsKind.id}`)).toBeVisible();
    await expect(page.getByTestId(`alloc-bar-${etfKind.id}`)).toBeVisible();
    await expect(page.getByTestId(`alloc-bar-${stocksKind.id}`)).toBeVisible();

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

    // Accept → items in Chờ xác nhận.
    await page.getByTestId('alloc-accept-btn').click();
    await expect(page).toHaveURL(/\/recurring/);

    const waitingSection = page.getByTestId('recurring-waiting');
    await expect(waitingSection).toBeVisible();

    const savingsItem = waitingSection.locator('[data-testid^="planned-item-"]', {
      hasText: 'Tiết kiệm',
    });
    const ssiItem = waitingSection.locator('[data-testid^="planned-item-"]', {
      hasText: 'SSI',
    });
    await expect(savingsItem).toBeVisible();
    await expect(ssiItem).toBeVisible();

    // Confirm SSI transfer → its bar shows "đang chờ mua".
    await ssiItem.getByTestId('planned-confirm').click();
    await expect(ssiItem).toHaveCount(0);

    await page.goto('/reports?view=alloc');
    await expect(page.getByTestId(`alloc-bar-${stocksKind.id}`)).toContainText('đang chờ mua');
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

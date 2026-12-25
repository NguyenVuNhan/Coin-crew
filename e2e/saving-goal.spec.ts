import { test, expect, type Page } from '@playwright/test';
import {
  PHONE_VI,
  createActorContext,
  firstOfLastMonth,
  setBookEnabled,
  signIn,
  todayIso,
  typeAmount,
  type WalletRecord,
} from './group-shares-helpers';

async function addWallet(page: Page, path: string, data: Record<string, unknown>): Promise<WalletRecord> {
  const res = await page.request.post(path, { data: { currency: 'VND', startDate: firstOfLastMonth(), ...data } });
  expect(res.ok(), `create wallet failed: ${res.status()} ${await res.text()}`).toBe(true);
  return ((await res.json()) as { wallet: WalletRecord }).wallet;
}

function yearsFromNow(years: number): string {
  const [y, m] = todayIso().split('-');
  return `${Number(y) + years}-${m}-28`;
}

test('saving goal: payday fills it, it stays finished after spending, and a new goal starts it again', async ({ browser }) => {
  const context = await createActorContext(browser, PHONE_VI);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-saving-goal', name: 'Nhan' });
    await setBookEnabled(page, true);
    const salary = await addWallet(page, '/api/me/personal/wallets', { name: 'Lương', startAmount: 50_000_000 });
    const other = await addWallet(page, '/api/me/personal/wallets/add', { name: 'Chi tiêu', startAmount: 0 });
    const planRes = await page.request.post('/api/me/personal/allocation/plans', {
      data: {
        name: 'Kế hoạch',
        leanPreset: 'none',
        roundStep: 10_000,
        trigger: { walletId: salary.id, dayOfMonth: 5 },
        kinds: [{ targetType: 'wallet', targetId: other.id, targetBps: 10_000, services: [{ walletId: other.id, bps: 10_000 }] }],
      },
    });
    expect(planRes.status()).toBe(201);

    // Create the saving wallet with a goal. The date is optional, and the tips explain it.
    await page.goto('/wallets');
    await page.getByTestId('wallets-add').click();
    await page.getByTestId('wallet-form-name').fill('Điện thoại');
    await page.getByTestId('wallet-form-kind-saving').click();
    await expect(page.getByTestId('wallet-alloc-section')).toHaveCount(0);
    await page.getByTestId('wallet-form-goal-target').click();
    await page.getByTestId('wallet-form-goal-tips').click();
    await expect(page.getByText('Quỹ khẩn cấp?')).toBeVisible();
    await page.keyboard.press('Escape');
    await typeAmount(page, page.getByTestId('wallet-form-goal-amount-input'), '12000000');
    await expect(page.getByTestId('wallet-form-goal-payday')).toBeVisible();
    await page.getByTestId('wallet-form-goal-date').fill(yearsFromNow(1));
    await page.getByTestId('wallet-form-amount').fill('0');
    const [created] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/me/personal/wallets/add') && r.request().method() === 'POST'),
      page.getByTestId('wallet-form-submit').click(),
    ]);
    expect(created.status()).toBe(201);
    const phone = ((await created.json()) as { wallet: WalletRecord }).wallet;

    // Payday sets money aside for it, outside the plan's percentages.
    await page.goto('/allocation/suggest?amount=20000000');
    const goalLine = page.getByTestId(`alloc-line-goal:${phone.id}`);
    await expect(goalLine).toContainText('Điện thoại');
    await expect(goalLine).toContainText('Mục tiêu tiết kiệm');
    await page.getByTestId('alloc-accept-btn').click();
    await page.getByTestId('alloc-confirm-submit').click();
    await expect(page).toHaveURL(/\/recurring/);

    // Fill it, then spend everything.
    const move = (fromWalletId: string, toWalletId: string, amountSent: number) =>
      page.request.post('/api/me/personal/transactions', {
        data: { type: 'transfer', fromWalletId, toWalletId, amountSent, date: todayIso() },
      });
    expect((await move(salary.id, phone.id, 12_000_000)).status()).toBe(201);
    const { wallets } = (await (await page.request.get('/api/me/personal/wallets')).json()) as {
      wallets: { id: string; balance: number }[];
    };
    expect((await move(phone.id, salary.id, wallets.find((w) => w.id === phone.id)!.balance)).status()).toBe(201);

    await page.goto(`/wallets/${phone.id}`);
    await expect(page.getByTestId('wallet-goal-reached')).toBeVisible();
    await expect(page.getByTestId('wallet-goal-card').getByRole('progressbar')).toHaveCount(0);

    await page.goto('/allocation/suggest?amount=20000000');
    await expect(page.getByTestId(`alloc-line-split:wallet:${other.id}:${other.id}`)).toBeVisible();
    await expect(goalLine).toHaveCount(0);

    // Start a new goal: the same fields as when creating a wallet, empty.
    await page.goto(`/wallets/${phone.id}`);
    await page.getByTestId('wallet-goal-start-new').click();
    await expect(page.getByTestId('new-goal-sheet')).toBeVisible();
    await expect(page.getByTestId('wallet-form-goal-date')).toHaveValue('');
    await typeAmount(page, page.getByTestId('wallet-form-goal-amount-input'), '12000000');
    await page.getByTestId('wallet-form-goal-date').fill(yearsFromNow(1));
    const [saved] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/api/me/personal/wallets/${phone.id}`) && r.request().method() === 'PATCH'),
      page.getByTestId('new-goal-save').click(),
    ]);
    expect(saved.status()).toBe(200);
    await expect(page.getByTestId('new-goal-sheet')).toHaveCount(0);
    await expect(page.getByTestId('wallet-goal-start-new')).toHaveCount(0);

    await page.goto('/allocation/suggest?amount=20000000');
    await expect(goalLine).toBeVisible();
  } finally {
    await context.close();
  }
});

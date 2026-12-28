import { expect, test } from '@playwright/test';
import { createActorContext, setBookEnabled, signIn, todayIso, typeAmount } from './group-shares-helpers';

const phone = { lang: 'en', size: 'phone', width: 375, height: 812 } as const;

test('save for a loan, get the warning, close early, save again', async ({ browser }) => {
  const context = await createActorContext(browser, phone);
  const page = await context.newPage();
  try {
    await signIn(page, { sub: 'e2e-loan-savings', name: 'Saver', email: 'saver@example.com' });
    await setBookEnabled(page, true);
    const today = todayIso();
    const bill = new Date(today);
    bill.setUTCDate(bill.getUTCDate() + 30);
    const walletResponse = await page.request.post('/api/me/personal/wallets', {
      data: { name: 'Savings', currency: 'VND', kind: 'saving', startAmount: 50_000_000, startDate: today },
    });
    expect(walletResponse.ok()).toBe(true);
    const { wallet } = await walletResponse.json();
    const loanResponse = await page.request.post('/api/me/personal/loans/manual', {
      data: {
        requestId: 'e2e-loan-savings', name: 'House loan', openingDate: today,
        openingPrincipal: 500_000_000, monthlyTarget: 30_000_000,
        scheduledEndDate: `${bill.getUTCFullYear() + 5}-01-01`,
        rows: [{ type: 'annual', date: bill.toISOString().slice(0, 10), principal: 110_000_000, interest: 0 }],
      },
    });
    expect(loanResponse.ok()).toBe(true);
    const { loan } = await loanResponse.json();

    await page.goto(`/entries/new?type=expense&wallet=${wallet.id}`);
    await typeAmount(page, phone, '10000000');
    const row = page.getByTestId('deposit-loan-row');
    await row.click();
    await expect(row).toContainText(loan.name);
    await page.getByTestId('deposit-rate').fill('5');
    const previousSize = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: previousSize.height });
    await page.getByTestId('deposit-term-select').click();
    await page.getByRole('option', { name: 'Other number of months…' }).click();
    const months = page.getByTestId('deposit-term-months');
    await expect(months).toBeFocused();
    await months.fill('120');
    expect(await months.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.setViewportSize(previousSize);
    await page.getByTestId('deposit-term-select').click();
    await page.getByRole('option', { name: '3 months', exact: true }).click();
    await expect(page.getByTestId('deposit-loan-warning')).toBeVisible();
    const saved = page.waitForResponse(r => r.url().endsWith('/personal/deposits') && r.request().method() === 'POST');
    await page.getByTestId('entry-save-btn').click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    const { deposit } = await response.json();
    expect(deposit.loanId).toBe(loan.id);

    const checkLoan = async (amount: string) => {
      await page.goto(`/loans/${loan.id}`);
      await expect(page.locator('dt').filter({ hasText: 'Saved so far' }).locator('..').locator('dd')).toHaveText(amount);
      await expect(page.getByText('500.000.000₫', { exact: true }).first()).toBeVisible();
    };
    await checkLoan('10.000.000₫');
    await page.goto(`/wallets/${wallet.id}`);
    await page.getByTestId(`deposit-row-${deposit.id}`).click();
    await page.getByTestId('deposit-close-early').click();
    await page.getByTestId('deposit-close-confirm').click();
    await expect(page.getByTestId('deposit-sheet')).toBeHidden();

    await checkLoan('0₫');
    await expect(page.getByTestId(`loan-returned-${deposit.id}`)).toContainText('10.000.000₫ came back to Savings');
    await page.getByTestId(`loan-save-again-${deposit.id}`).click();
    await expect(row).toContainText(loan.name);
  } finally {
    await context.close();
  }
});

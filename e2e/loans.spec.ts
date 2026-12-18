import { test, expect } from '@playwright/test';
import { signIn, setBookEnabled, todayIso } from './group-shares-helpers';

test('loans: create a loan, configure fund cover, and open planner', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  const page = await context.newPage();

  await signIn(page, { sub: 'e2e-loans', name: 'Nhan', email: 'loans@example.com' });
  await setBookEnabled(page, true);

  const day = todayIso();
  const cashRes = await page.request.post('/api/me/personal/wallets', {
    data: {
      name: 'Cash',
      currency: 'VND',
      kind: 'everyday',
      startAmount: 5_000_000,
      startDate: day,
    },
  });
  expect(cashRes.ok()).toBe(true);

  const fundRes = await page.request.post('/api/me/personal/wallets/add', {
    data: {
      name: 'House Fund',
      currency: 'VND',
      kind: 'saving',
      startAmount: 100_000_000,
      startDate: day,
    },
  });
  expect(fundRes.ok()).toBe(true);
  const { wallet: fundWallet } = (await fundRes.json()) as { wallet: { id: string } };

  // 1. Create a loan on /loans/new.
  await page.goto('/loans/new');
  await expect(page.getByTestId('loan-form')).toBeVisible();

  await page.getByTestId('loan-form-name').fill('Home Loan');
  await page.getByTestId('loan-form-lender').fill('Vietcombank');
  await page.getByTestId('loan-form-principal').locator('input').fill('1000000000');
  await page.getByTestId('loan-form-start-date').fill('2026-01-01');
  await page.getByTestId('loan-form-end-date').fill('2028-01-01');
  await page.getByLabel('Interest day').fill('15');
  await page.getByTestId('loan-form-rate-a').fill('7.0');
  await page.getByTestId('loan-form-rate-b').fill('2.5');

  await page.getByTestId('loan-form-fund-wallet').click();
  await page.getByTestId(`wallet-option-${fundWallet.id}`).click();

  await expect(page.getByTestId('loan-form-save')).toBeEnabled();
  await page.getByTestId('loan-form-save').click();

  await expect(page).toHaveURL(/\/loans\/(?!new$|plans$)[^/]+$/);
  const loanId = page.url().split('/loans/')[1]!;

  // 2. Loan detail screen -> open fund cover screen.
  await expect(page.getByTestId('loan-principal-left')).toBeVisible();
  await expect(page.getByTestId('loan-fund-row')).toBeVisible();
  await expect(page.getByTestId('loan-rate-row')).toBeVisible();
  await expect(page.getByTestId('loan-plan-row')).toBeVisible();

  await page.getByTestId('loan-fund-row').click();
  await expect(page).toHaveURL(new RegExp(`/loans/funds/${fundWallet.id}$`));
  await expect(page.getByTestId('loan-fund-verdict')).toBeVisible();
  await expect(page.getByTestId('loan-fund-have')).toBeVisible();
  await expect(page.getByTestId('loan-fund-cover')).toBeVisible();

  // Edit cover months and stress rate.
  await page.getByTestId('loan-fund-months').click();
  await expect(page.getByTestId('loan-fund-sheet')).toBeVisible();
  await page.getByTestId('loan-fund-months-input').fill('6');
  await page.getByTestId('loan-fund-stress-input').fill('2.0');
  await page.getByTestId('loan-fund-save').click();
  await expect(page.getByTestId('loan-fund-sheet')).toHaveCount(0);
  await expect(page.getByTestId('loan-fund-months')).toContainText('6');

  // 3. Open the loan planner (/loans/plans).
  await page.goto(`/loans/${encodeURIComponent(loanId)}`);
  await page.getByTestId('loan-plan-row').click();
  await expect(page).toHaveURL(/\/loans\/plans$/);
  await expect(page.getByTestId(`planner-loan-card-${loanId}`)).toBeVisible();
  await expect(page.getByTestId(`planner-loan-card-${loanId}`)).toContainText('Home Loan');

  await context.close();
});

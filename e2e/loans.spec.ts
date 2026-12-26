import { test, expect } from '@playwright/test';
import {
  signIn,
  setBookEnabled,
  todayIso,
  getCategories,
  typeAmount,
  PHONE_VI,
  createActorContext,
} from './group-shares-helpers';

const PHONE_EN = { lang: 'en' as const, size: 'phone' as const, width: 375, height: 812 };

test('loans: create a manual loan, verify readiness, redirects, and secondary actions', async ({ browser }) => {
  const context = await createActorContext(browser, PHONE_EN);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-loans-manual', name: 'Nhan', email: 'loans-manual@example.com' });
    await setBookEnabled(page, true);

    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    const cashRes = await page.request.post('/api/me/personal/wallets', {
      data: { name: 'Everyday Cash', currency: 'VND', kind: 'everyday', startAmount: 50_000_000, startDate: '2026-01-01' },
    });
    expect(cashRes.ok()).toBe(true);

    const savingRes = await page.request.post('/api/me/personal/wallets/add', {
      data: { name: 'House Reserve Savings', currency: 'VND', kind: 'saving', startAmount: 100_000_000, startDate: '2026-01-01' },
    });
    expect(savingRes.ok()).toBe(true);
    const { wallet: savingWallet } = (await savingRes.json()) as { wallet: { id: string } };

    // 1. Create a manual loan on /loans/new from its terms, and estimate when the savings target clears it.
    await page.goto('/loans/new');
    await expect(page.getByRole('heading', { name: 'Create loan' })).toBeVisible();

    await page.getByLabel('Loan name').fill('Home Loan');
    await page.getByLabel('Start date').fill('2026-01-01');
    await page.getByLabel('Opening principal').fill('580000000');
    await page.getByLabel('Monthly savings target').fill('40000000');

    const endYear = new Date().getUTCFullYear() + 10;
    await page.getByLabel('Bank scheduled end date').fill(`${endYear}-01-01`);
    await page.getByLabel('Rate (%/year)').fill('6.5');
    await page.getByLabel('Interest due day').fill('20');
    await page.getByLabel('Minimum principal / year').fill('50000000');
    await expect(page.getByTestId('loan-suggested-target')).toContainText('₫');
    await page.getByRole('button', { name: 'Estimate completion date' }).click();
    await expect(page.getByTestId('loan-estimate')).toContainText('Paid off around');

    const saveBtn = page.getByRole('button', { name: 'Create loan' });
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();

    await expect(page).toHaveURL(/\/loans\/(?!new$|plans$)[^/]+$/);
    const loanId = page.url().split('/loans/')[1]!;
    await expect(page.getByRole('heading', { name: 'Home Loan' })).toBeVisible();
    await expect(page.getByText('580.000.000₫').first()).toBeVisible();

    const schedule = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Bank schedule' }) });
    const nextDue = schedule.locator('time');
    await expect(schedule).toBeVisible();
    await expect(nextDue).toHaveCount(1);
    expect(Date.parse((await nextDue.getAttribute('datetime'))!)).toBeGreaterThanOrEqual(Date.parse(day));
    await expect(schedule.getByRole('link', { name: 'Record interest' })).toBeVisible();
    await expect(schedule.getByRole('button', { name: /View full schedule/ })).toHaveCount(0);

    // The interest interval supports keyboard selection and survives a fresh edit.
    await page.goto(`/loans/${loanId}/edit`);
    const interval = page.getByRole('combobox', { name: 'Interest paid' });
    await expect(interval).toHaveText('Every month');
    await interval.press('Enter');
    await expect(page.getByRole('option')).toHaveCount(12);
    await page.keyboard.press('End');
    await expect(page.getByRole('option', { name: 'Every 12 months' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(interval).toHaveText('Every 12 months');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(`/loans/${loanId}`);
    await page.goto(`/loans/${loanId}/edit`);
    await expect(interval).toHaveText('Every 12 months');
    await interval.click();
    await page.getByRole('option', { name: 'Every month', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(`/loans/${loanId}`);

    // 2. Retired routes redirect cleanly to /recurring (loan list).
    await page.goto('/loans/plans');
    await expect(page).toHaveURL(/\/recurring$/);

    await page.goto(`/loans/funds/${savingWallet.id}`);
    await expect(page).toHaveURL(/\/recurring$/);

    // 3. Exercise secondary actions: additional disbursement + reversal, balance correction, third-party payment.
    await page.goto(`/loans/${loanId}`);
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Additional disbursement' }).click();
    const drawDialog = page.getByRole('dialog', { name: 'Additional disbursement' });
    await expect(drawDialog).toBeVisible();
    await drawDialog.getByLabel('Draw amount').fill('20tr');
    await drawDialog.getByLabel('Receiving wallet').click();
    await page.getByRole('option', { name: 'Everyday Cash' }).click();
    await drawDialog.getByRole('button', { name: 'Record disbursement' }).click();
    await expect(drawDialog).toHaveCount(0);
    await expect(page.getByText('600.000.000₫').first()).toBeVisible();

    // Reverse the disbursement from loan history.
    const reverseDrawBtn = page.getByRole('button', { name: /Reverse Additional disbursement 20\.000\.000₫/ });
    await expect(reverseDrawBtn).toBeVisible();
    await reverseDrawBtn.click();
    const reverseDialog = page.getByRole('dialog', { name: 'Confirm reversal' });
    await reverseDialog.getByRole('button', { name: 'Reverse', exact: true }).click();
    await expect(reverseDialog).toHaveCount(0);
    await expect(page.getByText('580.000.000₫').first()).toBeVisible();

    // Balance correction on an earlier date, then a third-party payment today.
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Balance correction' }).click();
    const corrDialog = page.getByRole('dialog', { name: 'Balance correction' });
    await corrDialog.getByLabel('Date', { exact: true }).fill('2026-06-01');
    await corrDialog.getByLabel('Bank principal outstanding').fill('575000000');
    await corrDialog.getByLabel('Confirm the bank balance for this date').click();
    await corrDialog.getByRole('button', { name: 'Save correction' }).click();
    await expect(corrDialog).toHaveCount(0);
    await expect(page.getByText('575.000.000₫').first()).toBeVisible();

    // Paid by someone else.
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Paid by someone else' }).click();
    const otherDialog = page.getByRole('dialog', { name: 'Paid by someone else' });
    await otherDialog.getByLabel('Extra principal').fill('5000000');
    await otherDialog.getByRole('button', { name: 'Record payment' }).click();
    await expect(otherDialog).toHaveCount(0);
    await expect(page.getByText('570.000.000₫').first()).toBeVisible();
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  } finally {
    await context.close();
  }
});

test('reserve from Book plus and pay once', async ({ browser }) => {
  const enContext = await createActorContext(browser, PHONE_EN);
  const page = await enContext.newPage();

  try {
    await signIn(page, { sub: 'e2e-book-plus-reserve', name: 'Nhan', email: 'book-plus@example.com' });
    await setBookEnabled(page, true);

    const day = todayIso();
    const everydayRes = await page.request.post('/api/me/personal/wallets', {
      data: { name: 'Techcombank Everyday', currency: 'VND', kind: 'everyday', startAmount: 200_000_000, startDate: '2026-01-01' },
    });
    expect(everydayRes.ok()).toBe(true);
    const { wallet: everyday } = (await everydayRes.json()) as { wallet: { id: string; name: string } };

    const savingsRes = await page.request.post('/api/me/personal/wallets/add', {
      data: { name: 'Vietcombank Savings Reserve Long Name', currency: 'VND', kind: 'saving', startAmount: 100_000_000, startDate: '2026-01-01' },
    });
    expect(savingsRes.ok()).toBe(true);
    const { wallet: savings } = (await savingsRes.json()) as { wallet: { id: string; name: string } };

    // Create a manual loan with an upcoming annual due.
    const loanRes = await page.request.post('/api/me/personal/loans/manual', {
      data: {
        requestId: 'e2e-loan-create-1',
        name: 'House Loan',
        openingDate: '2026-01-01',
        openingPrincipal: 500_000_000,
        monthlyTarget: 30_000_000,
        scheduledEndDate: '2035-06-20',
        rows: [
          { type: 'annual', date: '2027-06-20', principal: 110_000_000, interest: 10_000_000 },
        ],
      },
    });
    expect(loanRes.ok(), `create manual loan failed: ${loanRes.status()} ${await loanRes.text()}`).toBe(true);
    const createdLoan = (await loanRes.json()) as { loan: { id: string; reservationId?: string }; reservationId?: string };
    const loan = createdLoan.loan;
    const reservationId = createdLoan.reservationId ?? createdLoan.loan.reservationId!;
    expect(reservationId).toBeTruthy();

    // Reserve 30M cash in the savings wallet for the loan, and seed two existing deposits (one matured for renewal).
    const reserveCashRes = await page.request.post(`/api/me/personal/reservations/${reservationId}/movements`, {
      data: { kind: 'reserve', requestId: 'e2e-res-1', walletId: savings.id, amount: 30_000_000, date: '2026-01-10' },
    });
    expect(reserveCashRes.ok(), `reserve cash failed: ${reserveCashRes.status()} ${await reserveCashRes.text()}`).toBe(true);

    const dep1Res = await page.request.post('/api/me/personal/deposits', {
      data: {
        requestId: 'e2e-dep-1',
        walletId: savings.id,
        amount: 20_000_000,
        rateBps: 550,
        startDate: '2026-01-15',
        endDate: '2027-01-15',
        reservationId,
      },
    });
    expect(dep1Res.ok(), `create dep1 failed: ${dep1Res.status()} ${await dep1Res.text()}`).toBe(true);
    const { deposit: dep1 } = (await dep1Res.json()) as { deposit: { id: string } };

    const dep2Res = await page.request.post('/api/me/personal/deposits', {
      data: {
        requestId: 'e2e-dep-2',
        walletId: savings.id,
        amount: 15_000_000,
        rateBps: 520,
        startDate: '2026-01-20',
        endDate: '2027-01-20',
        reservationId,
      },
    });
    expect(dep2Res.ok(), `create dep2 failed: ${dep2Res.status()} ${await dep2Res.text()}`).toBe(true);

    // 1. Open Book plus in English, switch wallet to savings -> tab reads "Deposit", record a 10M deposit reserved for the loan.
    await page.goto(`/entries/new?type=expense&reservation=${reservationId}`);
    await expect(page.getByTestId('entry-tab-expense')).toHaveText('Expense');

    await typeAmount(page, PHONE_EN, '10000000');
    await page.getByTestId('entry-wallet-row').click();
    await page.getByRole('button', { name: new RegExp(savings.name) }).click();
    await expect(page.getByTestId('entry-tab-expense')).toHaveText('Deposit');

    await page.getByTestId('deposit-rate').fill('5.5');
    await page.getByTestId('deposit-term-3').click();
    await page.getByTestId('reservation-picker').click();
    await page.getByRole('button', { name: 'House Loan', exact: true }).click();

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/me/personal/deposits') && r.request().method() === 'POST'),
      page.getByTestId('entry-save-btn').click(),
    ]);

    // 2. Verify Vietnamese label ("Gửi tiết kiệm") at 375x812 on the same signed-in account.
    const viContext = await createActorContext(browser, PHONE_VI);
    const viPage = await viContext.newPage();
    try {
      await signIn(viPage, { sub: 'e2e-book-plus-reserve', name: 'Nhan', email: 'book-plus@example.com' });
      await viPage.goto(`/entries/new?type=expense&wallet=${savings.id}`);
      await expect(viPage.getByTestId('entry-tab-expense')).toHaveText('Gửi tiết kiệm');
    } finally {
      await viContext.close();
    }

    // 3. Mature dep1 (20M + 90k interest) and renew it into a new term deposit while preserving reservation.
    const closeRes = await page.request.post(`/api/me/personal/deposits/${dep1.id}/close`, {
      data: { requestId: 'e2e-close-1', interest: 90_000, date: day },
    });
    expect(closeRes.ok(), `close deposit failed: ${closeRes.status()} ${await closeRes.text()}`).toBe(true);

    const renewRes = await page.request.post('/api/me/personal/deposits', {
      data: {
        requestId: 'e2e-renew-1',
        walletId: savings.id,
        amount: 20_090_000,
        rateBps: 580,
        startDate: day,
        endDate: '2027-06-15',
        reservationId,
      },
    });
    expect(renewRes.ok(), `renew deposit failed: ${renewRes.status()} ${await renewRes.text()}`).toBe(true);

    // 4. Record an ordinary expense in everyday wallet (unlinked).
    const categories = await getCategories(page);
    const expenseCat = categories.find((c) => c.type === 'expense' && !c.hidden);
    expect(expenseCat).toBeDefined();

    await page.goto('/entries/new?type=expense');
    await typeAmount(page, PHONE_EN, '250000');
    await page.getByTestId('entry-category-row').click();
    await page.getByTestId(`category-tile-${expenseCat!.id}`).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
      page.getByTestId('entry-save-btn').click(),
    ]);

    // 5. Partial transfer from savings -> everyday carrying reservation.
    await page.goto('/entries/new?type=transfer');
    await typeAmount(page, PHONE_EN, '15000000');
    await page.getByTestId('entry-wallet-row').click();
    await page.getByRole('button', { name: new RegExp(savings.name) }).click();
    await page.getByTestId('entry-to-wallet-row').click();
    await page.getByRole('button', { name: new RegExp(everyday.name) }).click();
    await page.getByLabel('Transfer funding').click();
    await page.getByTestId('entry-save-btn').click();
    const transferDialog = page.getByRole('dialog', { name: 'Transfer funding' });
    await expect(transferDialog).toBeVisible();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
      transferDialog.getByRole('button', { name: 'Confirm transfer' }).click(),
    ]);

    // 6. Pay the annual loan due once (mixed principal + interest) from the loan screen's prefilled link.
    await page.goto(`/loans/${loan.id}`);
    await expect(page.getByRole('heading', { name: 'House Loan' })).toBeVisible();
    await page.getByRole('link', { name: 'Record principal' }).first().click();
    await expect(page).toHaveURL(new RegExp(`/entries/new\\?loanId=${loan.id}`));

    await expect(page.getByTestId('entry-loan-row')).toContainText('House Loan');
    await page.getByLabel('Interest', { exact: true }).fill('10000000');
    await expect(page.getByText('Split total 120.000.000₫')).toBeVisible();
    await page.getByTestId('entry-category-row').click();
    await page.getByTestId(`category-tile-${expenseCat!.id}`).click();

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
      page.getByTestId('entry-save-btn').click(),
    ]);

    // Verify loan principal dropped from 500M to 390M (110M principal paid).
    await page.goto(`/loans/${loan.id}`);
    await expect(page.getByText('390.000.000₫').first()).toBeVisible();
    const schedule = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Bank schedule' }) });
    await expect(schedule).toBeVisible();
    await expect(schedule.getByRole('button', { name: /View full schedule/ })).toHaveCount(0);
    await expect(schedule.locator('time')).toHaveCount(0);
    await expect(schedule.getByRole('link')).toHaveCount(0);
  } finally {
    await enContext.close();
  }
});

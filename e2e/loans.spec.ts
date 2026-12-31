import { test, expect } from '@playwright/test';
import {
  signIn,
  setBookEnabled,
  todayIso,
  firstOfLastMonth,
  getCategories,
  getWallets,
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
    // A recent start keeps the yearly principal months away, so the next due is only interest.
    await page.getByLabel('Start date').fill(firstOfLastMonth());
    await page.getByLabel('Opening principal').fill('580000000');
    await page.getByLabel('Monthly savings target').fill('40000000');

    const endYear = new Date().getUTCFullYear() + 10;
    const nextInterestDate = (() => {
      const [y, m, d] = day.split('-').map(Number);
      return new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
    })();
    await page.getByLabel('Bank scheduled end date').fill(`${endYear}-01-01`);
    await page.getByLabel('Rate (%/year)').fill('6.5');
    await page.getByLabel('Next interest due date').fill(nextInterestDate);
    await page.getByLabel('Minimum principal / year').fill('40000000');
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
    await expect(interval).toHaveText('Monthly');
    await interval.press('Enter');
    await expect(page.getByRole('option')).toHaveCount(13);
    await page.keyboard.press('End');
    await expect(page.getByRole('option', { name: 'At maturity' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('option', { name: 'Yearly' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(interval).toHaveText('Yearly');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(`/loans/${loanId}`);
    await page.goto(`/loans/${loanId}/edit`);
    await expect(interval).toHaveText('Yearly');
    await interval.click();
    await page.getByRole('option', { name: 'Monthly', exact: true }).click();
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
    await corrDialog.getByLabel('Date', { exact: true }).fill(firstOfLastMonth().replace(/01$/, '15'));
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

// The server's day, and `n` days before the browser's day (what the forms send).
const vietnamDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString('en-CA');
}

test('save for a loan and pay a yearly bill', async ({ browser }) => {
  const enContext = await createActorContext(browser, PHONE_EN);
  const page = await enContext.newPage();

  try {
    await signIn(page, { sub: 'e2e-book-plus-savings', name: 'Nhan', email: 'book-plus@example.com' });
    await setBookEnabled(page, true);

    const day = todayIso();
    const everydayRes = await page.request.post('/api/me/personal/wallets', {
      data: { name: 'Techcombank Everyday', currency: 'VND', kind: 'everyday', startAmount: 200_000_000, startDate: '2026-01-01' },
    });
    expect(everydayRes.ok()).toBe(true);
    const { wallet: everyday } = (await everydayRes.json()) as { wallet: { id: string; name: string } };

    const savingsRes = await page.request.post('/api/me/personal/wallets/add', {
      data: { name: 'Vietcombank Savings Long Name', currency: 'VND', kind: 'saving', startAmount: 200_000_000, startDate: '2026-01-01' },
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
    const { loan } = (await loanRes.json()) as { loan: { id: string } };

    const savedThisMonth = async (amount: string) => {
      await page.goto(`/loans/${loan.id}`);
      await expect(page.locator('dt').filter({ hasText: 'Saved this month' }).locator('..').locator('dd')).toHaveText(amount);
    };

    // 1. An earlier saving for the loan, started last month, that has now ended.
    const firstRes = await page.request.post('/api/me/personal/deposits', {
      data: {
        requestId: 'e2e-dep-1',
        walletId: savings.id,
        amount: 10_000_000,
        rateBps: 550,
        startDate: firstOfLastMonth(),
        endDate: '2027-06-15',
        loanId: loan.id,
      },
    });
    expect(firstRes.ok(), `create saving failed: ${firstRes.status()} ${await firstRes.text()}`).toBe(true);
    const { deposit: first } = (await firstRes.json()) as { deposit: { id: string } };
    const closeFirst = await page.request.post(`/api/me/personal/deposits/${first.id}/close`, {
      data: { requestId: 'e2e-close-1', interest: 90_000, date: daysAgo(2) },
    });
    expect(closeFirst.ok(), `end saving failed: ${closeFirst.status()} ${await closeFirst.text()}`).toBe(true);
    await savedThisMonth('0₫');
    await expect(page.getByTestId(`loan-returned-${first.id}`)).toContainText('10.090.000₫');

    // 2. Open Book plus in English, switch wallet to savings -> tab reads "Deposit", save the money again with a 5M top-up.
    await page.goto('/entries/new?type=expense');
    await expect(page.getByTestId('entry-tab-expense')).toHaveText('Expense');

    await typeAmount(page, PHONE_EN, '15090000');
    await page.getByTestId('entry-wallet-row').click();
    await page.getByRole('button', { name: new RegExp(savings.name) }).click();
    await expect(page.getByTestId('entry-tab-expense')).toHaveText('Deposit');

    await page.getByTestId('deposit-start-date').locator('..').locator('input[type="date"]').fill(daysAgo(1));
    await page.getByTestId('deposit-rate').fill('5.5');
    await page.getByTestId('deposit-term-select').click();
    await page.getByRole('option', { name: '3 months', exact: true }).click();
    await page.getByTestId('deposit-loan-row').click();
    await expect(page.getByTestId('deposit-loan-row')).toContainText('House Loan');

    const [againRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/me/personal/deposits') && r.request().method() === 'POST'),
      page.getByTestId('entry-save-btn').click(),
    ]);
    expect(againRes.ok()).toBe(true);
    const { deposit: again } = (await againRes.json()) as {
      deposit: { id: string; loanId: string; startDate: string; cashWalletId: string | null };
    };
    expect(again).toMatchObject({ loanId: loan.id, startDate: daysAgo(1), cashWalletId: null });
    // Only the top-up is new (nothing, if the saving started yesterday and yesterday was last month).
    const topUp = again.startDate.slice(0, 7) === vietnamDay().slice(0, 7) ? '5.000.000₫' : '0₫';
    await savedThisMonth(topUp);

    // 3. Verify Vietnamese label ("Gửi tiết kiệm") at 375x812 on the same signed-in account.
    const viContext = await createActorContext(browser, PHONE_VI);
    const viPage = await viContext.newPage();
    try {
      await signIn(viPage, { sub: 'e2e-book-plus-savings', name: 'Nhan', email: 'book-plus@example.com' });
      await viPage.goto(`/entries/new?type=expense&wallet=${savings.id}`);
      await expect(viPage.getByTestId('entry-tab-expense')).toHaveText('Gửi tiết kiệm');
    } finally {
      await viContext.close();
    }

    // 4. Close the saving early.
    const closeRes = await page.request.post(`/api/me/personal/deposits/${again.id}/close`, {
      data: { requestId: 'e2e-close-2', date: day },
    });
    expect(closeRes.ok(), `close deposit failed: ${closeRes.status()} ${await closeRes.text()}`).toBe(true);

    // 5. Record an ordinary expense in everyday wallet (unlinked).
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

    // 6. Partial transfer from savings -> everyday.
    await page.goto('/entries/new?type=transfer');
    await typeAmount(page, PHONE_EN, '15000000');
    await page.getByTestId('entry-wallet-row').click();
    await page.getByRole('button', { name: new RegExp(savings.name) }).click();
    await page.getByTestId('entry-to-wallet-row').click();
    await page.getByRole('button', { name: new RegExp(everyday.name) }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
      page.getByTestId('entry-save-btn').click(),
    ]);

    // 7. Pay the annual loan due once (mixed principal + interest) from the loan screen's prefilled link.
    await page.goto(`/loans/${loan.id}`);
    await expect(page.getByRole('heading', { name: 'House Loan' })).toBeVisible();
    await page.getByRole('link', { name: 'Record principal' }).first().click();
    await expect(page).toHaveURL(new RegExp(`/entries/new\\?loanId=${loan.id}`));

    await expect(page.getByTestId('entry-loan-row')).toContainText('House Loan');
    await page.getByTestId('entry-wallet-row').click();
    await page.getByRole('button', { name: new RegExp(savings.name) }).click();
    await page.getByLabel('Interest', { exact: true }).fill('10000000');
    await expect(page.getByText('Split total 120.000.000₫')).toBeVisible();
    await page.getByTestId('entry-category-row').click();
    await page.getByTestId(`category-tile-${expenseCat!.id}`).click();

    const [paidRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST'),
      page.getByTestId('entry-save-btn').click(),
    ]);
    expect(paidRes.ok()).toBe(true);
    expect((await getWallets(page)).find((w) => w.id === savings.id)?.balance).toBe(65_090_000);

    // The paid money was saved, so this month still counts the top-up.
    await savedThisMonth(topUp);
    // Verify loan principal dropped from 500M to 390M (110M principal paid).
    await expect(page.getByText('390.000.000₫').first()).toBeVisible();
    const schedule = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Bank schedule' }) });
    await expect(schedule).toBeVisible();
    await expect(schedule.getByRole('button', { name: /View full schedule/ })).toHaveCount(0);
    await expect(schedule.locator('time')).toHaveCount(0);
    await expect(schedule.getByRole('link')).toHaveCount(0);

    // 8. Clear the rest, then settle while a saving is still running: it is unlinked and keeps running.
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Paid by someone else' }).click();
    const otherDialog = page.getByRole('dialog', { name: 'Paid by someone else' });
    await otherDialog.getByLabel('Extra principal').fill('390000000');
    await otherDialog.getByRole('button', { name: 'Record payment' }).click();
    await expect(otherDialog).toHaveCount(0);

    const runningRes = await page.request.post('/api/me/personal/deposits', {
      data: {
        requestId: 'e2e-dep-running',
        walletId: savings.id,
        amount: 1_000_000,
        rateBps: 520,
        startDate: day,
        endDate: '2027-06-15',
        loanId: loan.id,
      },
    });
    expect(runningRes.ok(), `create saving failed: ${runningRes.status()} ${await runningRes.text()}`).toBe(true);
    const { deposit: running } = (await runningRes.json()) as { deposit: { id: string } };

    await page.goto(`/loans/${loan.id}`);
    await page.getByRole('button', { name: 'Settle loan' }).click();
    const settleDialog = page.getByRole('dialog', { name: 'Settle loan' });
    await expect(settleDialog).toContainText('Savings still running will be unlinked from this loan.');
    await settleDialog.getByLabel('I confirm this loan is settled').click();
    await settleDialog.getByRole('button', { name: 'Confirm settlement' }).click();
    await expect(settleDialog).toHaveCount(0);

    const depositsRes = await page.request.get(`/api/me/personal/deposits?walletId=${savings.id}`);
    expect(depositsRes.ok()).toBe(true);
    const { deposits } = (await depositsRes.json()) as { deposits: Array<{ id: string; status: string; loanId: string | null }> };
    expect(deposits.find((d) => d.id === running.id)).toMatchObject({ status: 'active', loanId: null });
  } finally {
    await enContext.close();
  }
});

test('an old app can still pay with reservation fields and settle with a surplus choice', async ({ browser }) => {
  const context = await createActorContext(browser, PHONE_EN);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-loans-old-app', name: 'Nhan', email: 'loans-old-app@example.com' });
    await setBookEnabled(page, true);
    const day = vietnamDay();

    const walletRes = await page.request.post('/api/me/personal/wallets', {
      data: { name: 'Old App Cash', currency: 'VND', kind: 'everyday', startAmount: 20_000_000, startDate: '2026-01-01' },
    });
    expect(walletRes.ok()).toBe(true);
    const { wallet } = (await walletRes.json()) as { wallet: { id: string } };
    const loanRes = await page.request.post('/api/me/personal/loans/manual', {
      data: {
        requestId: 'e2e-old-loan', name: 'Old Loan', openingDate: '2026-01-01',
        openingPrincipal: 10_000_000, monthlyTarget: 0,
        rows: [{ type: 'annual', date: day, principal: 10_000_000, interest: 0 }],
      },
    });
    expect(loanRes.ok(), `create loan failed: ${loanRes.status()} ${await loanRes.text()}`).toBe(true);
    const { loan, schedule } = (await loanRes.json()) as { loan: { id: string }; schedule: { rows: Array<{ id: string }> } };
    const categories = await getCategories(page);
    const category = categories.find((c) => c.type === 'expense' && !c.hidden)!;

    const expenseRes = await page.request.post('/api/me/personal/transactions', {
      data: {
        requestId: 'e2e-old-pay', type: 'expense', walletId: wallet.id, amount: 10_000_000,
        categoryId: category.id, date: day,
        reservationReleases: [{ reservationId: 'gone', amount: 10_000_000 }],
        loanAllocation: {
          loanId: loan.id, dueId: schedule.rows[0]!.id, principal: 10_000_000, interest: 0, fee: 0,
          reservedAmount: 10_000_000, revision: 0,
        },
      },
    });
    expect(expenseRes.status(), await expenseRes.text()).toBe(201);

    const historyRes = await page.request.get(`/api/me/personal/loans/${loan.id}/history`);
    expect(historyRes.ok()).toBe(true);
    const { revision } = (await historyRes.json()) as { revision: number };
    const settleRes = await page.request.post(`/api/me/personal/loans/${loan.id}/settle`, {
      data: {
        requestId: 'e2e-old-settle', revision, confirmSettlement: true, cancelFutureDues: false,
        surplus: 'keep', expectedSurplus: 0, surplusSnapshotVersion: 0,
      },
    });
    expect(settleRes.status(), await settleRes.text()).toBe(200);
  } finally {
    await context.close();
  }
});

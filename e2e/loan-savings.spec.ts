import { expect, test, type Locator, type Page } from '@playwright/test';
import { createActorContext, getCategories, setBookEnabled, signIn, todayIso, typeAmount } from './group-shares-helpers';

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

/** Tab until the control has the focus, so the test only moves the way a keyboard user can. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 30; i++) {
    if (await target.evaluate(el => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

test('one saving for two loans: divide, close early, pay one, save again', async ({ browser }) => {
  const context = await createActorContext(browser, phone);
  const page = await context.newPage();
  try {
    await signIn(page, { sub: 'e2e-shared-saving', name: 'Sharer', email: 'sharer@example.com' });
    await setBookEnabled(page, true);
    const today = todayIso();
    const inMonths = (months: number) => {
      const date = new Date(today);
      date.setUTCMonth(date.getUTCMonth() + months, 15);
      return date.toISOString().slice(0, 10);
    };
    const walletResponse = await page.request.post('/api/me/personal/wallets', {
      data: { name: 'Savings', currency: 'VND', kind: 'saving', startAmount: 100_000_000, startDate: today },
    });
    expect(walletResponse.ok()).toBe(true);
    const { wallet } = await walletResponse.json();
    // The worked example D1: a six-month saving ends before both bills, and the house bill comes first.
    const addLoan = async (name: string, principal: number, billMonths: number, bill: number) => {
      const response = await page.request.post('/api/me/personal/loans/manual', {
        data: {
          requestId: `e2e-shared-${name}`, name, openingDate: today, openingPrincipal: principal,
          monthlyTarget: 10_000_000, scheduledEndDate: inMonths(60),
          rows: [{ type: 'annual', date: inMonths(billMonths), principal: bill, interest: 0 }],
        },
      });
      expect(response.ok()).toBe(true);
      return (await response.json()).loan as { id: string; name: string };
    };
    const house = await addLoan('House loan', 500_000_000, 8, 60_000_000);
    const car = await addLoan('Car loan', 300_000_000, 10, 85_000_000);

    await page.setViewportSize({ width: 320, height: phone.height });
    const noSidewaysScroll = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.goto(`/entries/new?type=expense&wallet=${wallet.id}`);
    await typeAmount(page, phone, '100000000');
    await page.getByTestId('deposit-rate').fill('5');
    await page.getByTestId('deposit-term-select').click();
    await page.getByRole('option', { name: '6 months', exact: true }).click();

    const row = page.getByTestId('deposit-loan-row');
    const houseBox = page.getByRole('checkbox', { name: /^House loan/ });
    const carBox = page.getByRole('checkbox', { name: /^Car loan/ });
    const done = page.getByTestId('deposit-loans-done');
    await row.focus();
    await page.keyboard.press('Enter');
    await tabTo(page, houseBox);
    await page.keyboard.press('Space');
    await tabTo(page, carBox);
    await page.keyboard.press('Space');
    await expect(page.getByTestId('deposit-loans-mode-auto')).toBeVisible();
    await noSidewaysScroll();
    await tabTo(page, done);
    await page.keyboard.press('Enter');

    const card = page.getByTestId('deposit-loans-card');
    const share = (id: string) => page.getByTestId(`deposit-loans-share-${id}`);
    await expect(card).toContainText('Saving for 2 loans');
    await expect(share(house.id)).toHaveText('60.000.000₫');
    await expect(share(car.id)).toHaveText('40.000.000₫');
    await expect(page.getByTestId('deposit-loan-warning')).toHaveCount(0);
    await noSidewaysScroll();

    // Escape closes without a change and gives the focus back to the card.
    await row.focus();
    await page.keyboard.press('Enter');
    await tabTo(page, houseBox);
    await page.keyboard.press('Space');
    await page.keyboard.press('Escape');
    await expect(done).toBeHidden();
    await expect(row).toBeFocused();
    await expect(share(house.id)).toHaveText('60.000.000₫');
    await page.setViewportSize({ width: phone.width, height: phone.height });

    const saveDeposit = async () => {
      const saved = page.waitForResponse(r => r.url().endsWith('/personal/deposits') && r.request().method() === 'POST');
      await page.getByTestId('entry-save-btn').click();
      const response = await saved;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON().loans).toEqual([{ loanId: house.id }, { loanId: car.id }]);
      return (await response.json()).deposit as { id: string };
    };
    const deposit = await saveDeposit();

    const checkLoan = async (loan: { id: string }, saved: string) => {
      await page.goto(`/loans/${loan.id}`);
      await expect(page.locator('dt').filter({ hasText: 'Saved so far' }).locator('..').locator('dd')).toHaveText(saved);
    };
    for (const [loan, saved, other] of [[house, '60.000.000₫', car], [car, '40.000.000₫', house]] as const) {
      await checkLoan(loan, saved);
      await expect(page.getByText('Saving of 100.000.000₫')).toBeVisible();
      await expect(page.getByText(`shared with ${other.name}`)).toBeVisible();
    }

    await page.goto(`/wallets/${wallet.id}`);
    await expect(page.getByTestId(`deposit-row-${deposit.id}`).getByTestId('deposit-loan-pill')).toHaveText('2 loans');
    await page.getByTestId(`deposit-row-${deposit.id}`).click();
    await page.getByTestId('deposit-close-early').click();
    await page.getByTestId('deposit-close-confirm').click();
    await expect(page.getByTestId('deposit-sheet')).toBeHidden();

    const returned = page.getByTestId(`loan-returned-${deposit.id}`);
    await checkLoan(house, '0₫');
    await expect(returned).toContainText('60.000.000₫ of 100.000.000₫ came back to Savings');
    await checkLoan(car, '0₫');
    await expect(returned).toContainText('40.000.000₫ of 100.000.000₫ came back to Savings');

    // Pay the first loan's bill from the wallet the money came back to.
    await page.goto(`/loans/${house.id}`);
    await page.getByRole('link', { name: 'Record principal' }).first().click();
    await expect(page.getByTestId('entry-loan-row')).toContainText(house.name);
    await page.getByTestId('entry-wallet-row').click();
    await page.getByRole('button', { name: /Savings/ }).click();
    const expenseCategory = (await getCategories(page)).find(c => c.type === 'expense' && !c.hidden)!;
    await page.getByTestId('entry-category-row').click();
    await page.getByTestId(`category-tile-${expenseCategory.id}`).click();
    const paid = page.waitForResponse(r => r.url().includes('/personal/transactions') && r.request().method() === 'POST');
    await page.getByTestId('entry-save-btn').click();
    expect((await paid).ok()).toBe(true);

    await page.goto(`/loans/${house.id}`);
    await expect(page.getByText('440.000.000₫').first()).toBeVisible();
    await expect(returned).toHaveCount(0);
    await page.goto(`/loans/${car.id}`);
    await expect(returned).toContainText('40.000.000₫ of 100.000.000₫ came back to Savings');

    const again = page.getByTestId(`loan-save-again-${deposit.id}`);
    await expect(again).toHaveText('Save again for 2 loans');
    await again.click();
    await expect(card).toContainText('Saving for 2 loans');
    await expect(card).toContainText(house.name);
    await expect(card).toContainText(car.name);
    // Only the 40M left in the wallet is filled in, and the car's bill takes all of it.
    await expect(share(car.id)).toHaveText('40.000.000₫');
    await expect(share(house.id)).toHaveText('0₫');
    await saveDeposit();
  } finally {
    await context.close();
  }
});

import { test, expect, type Browser } from '@playwright/test';

/** B9: with the Book off, "+" opens /add; with nothing remembered yet it asks where, so pick the quick-expense ledger (listed last). */
async function openQuickAdd(page: import('@playwright/test').Page) {
  await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
  const heading = page.getByRole('heading', { name: 'New expense' });
  const ledgerOption = page.getByTestId(/^choai-group-/).last();
  await expect(heading.or(ledgerOption)).toBeVisible();
  if (await ledgerOption.isVisible()) await ledgerOption.click();
  await expect(heading).toBeVisible();
}


// Quick expense at 375px: Nhan adds a taxi without a group, split with a new name "Minh", sends Minh the request
// link; Minh opens it without an account, sees 120.000₫ and taps "I've paid"; Nhan confirms from the People tab.

/** The app starts in Vietnamese; these people picked English, so the steps read the English copy. */
async function englishContext(browser: Browser) {
  const context = await browser.newContext();
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  return context;
}

test('a quick expense, a request link and a confirmed "I\'ve paid"', async ({ browser }) => {
  const nhanContext = await englishContext(browser);
  // The share sheet can't be driven from a test: keep what the page shares instead.
  await nhanContext.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        (window as unknown as { __shared?: string }).__shared = data.url;
      },
    });
  });
  const nhan = await nhanContext.newPage();
  const minhContext = await englishContext(browser);
  const minh = await minhContext.newPage();

  const login = await nhan.request.post('/api/test/login', { data: { sub: 'e2e-nhan', name: 'Nhan', email: 'nhan@example.com' } });
  expect(login.ok()).toBe(true);
  await nhan.goto('/trips');
  await nhan.getByRole('checkbox', { name: 'I agree to the privacy notice' }).check();
  await nhan.getByRole('button', { name: 'Continue' }).click();
  // Consent is saved once the sheet goes; leaving the page earlier cancels it and the sheet comes back.
  await expect(nhan.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);

  // New expense, no group: only Nhan to start with; "Minh" is typed once and added as someone new.
  await openQuickAdd(nhan);
  await nhan.getByLabel('What for').fill('Taxi');
  await nhan.getByLabel('Amount', { exact: true }).fill('240.000');
  await nhan.getByRole('button', { name: /^Split between/ }).click();
  await nhan.getByLabel('Add people').fill('Minh');
  await nhan.getByTestId('split-add-name').click();
  await expect(nhan.getByRole('button', { name: 'Remove Minh' })).toBeVisible();
  await nhan.getByRole('button', { name: 'Done' }).click();
  await nhan.getByRole('button', { name: 'Add expense' }).click();

  // Back on Home: Minh owes 120.000₫.
  await expect(nhan).toHaveURL(/\/trips$/);
  const minhRow = nhan.getByRole('link', { name: /Minh/ });
  await expect(minhRow).toContainText('120.000');
  await minhRow.click();
  await nhan.getByTestId('person-request').click();
  await expect.poll(() => nhan.evaluate(() => (window as unknown as { __shared?: string }).__shared)).toMatch(/\/r\/[^/]+$/);
  const link = (await nhan.evaluate(() => (window as unknown as { __shared?: string }).__shared))!;

  // Minh opens the link with no account: one request, a QR-less "pay directly" line (Nhan has no bank), I've paid.
  await minh.goto(new URL(link).pathname);
  await expect(minh.getByTestId('request-single')).toContainText('Nhan asked you for');
  await expect(minh.getByTestId('request-single')).toContainText('120.000');
  await expect(minh.getByText(/sign in/i)).toHaveCount(0);
  expect(await minh.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await minh.getByTestId('request-paid').click();
  await expect(minh.getByTestId('request-waiting')).toContainText('Waiting for Nhan to confirm');

  // Nhan confirms; Minh drops off the People tab.
  await nhan.goto('/trips');
  // Settled but with a payment to confirm: Minh sits under the "Waiting for you to confirm" heading.
  const waitingSection = nhan.getByTestId('people-group-waiting');
  await expect(waitingSection).toContainText('Waiting for you to confirm');
  const waitingRow = waitingSection.getByRole('link', { name: /Minh/ });
  await waitingRow.click();
  await nhan.getByRole('button', { name: 'Confirm' }).click();
  await nhan.goto('/trips');
  await expect(nhan.getByText('No open debts')).toBeVisible();

  await nhanContext.close();
  await minhContext.close();
});

/** New quick expense from the footer "+", split equally between me and one new name. */
async function addQuickExpense(page: import('@playwright/test').Page, what: string, amount: string, name: string) {
  // B9: "+" remembers the last person and presets them; each expense here starts fresh with a new name.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith('cc.add.lastDest.')) localStorage.removeItem(key);
  });
  await openQuickAdd(page);
  await page.getByLabel('What for').fill(what);
  await page.getByLabel('Amount', { exact: true }).fill(amount);
  await page.getByRole('button', { name: /^Split between/ }).click();
  await page.getByLabel('Add people').fill(name);
  await page.getByTestId('split-add-name').click();
  await expect(page.getByRole('button', { name: `Remove ${name}` })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page).toHaveURL(/\/trips$/);
}

test('two names for one friend merge into one total, and split apart again', async ({ browser }) => {
  const context = await englishContext(browser);
  const page = await context.newPage();
  const login = await page.request.post('/api/test/login', { data: { sub: 'e2e-hoa', name: 'Hoa', email: 'hoa@example.com' } });
  expect(login.ok()).toBe(true);
  await page.goto('/trips');
  await page.getByRole('checkbox', { name: 'I agree to the privacy notice' }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Consent is saved once the sheet goes; leaving the page earlier cancels it and the sheet comes back.
  await expect(page.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);

  await addQuickExpense(page, 'Bún', '100.000', 'Lan');
  await addQuickExpense(page, 'Phở', '60.000', 'Lan B');
  const rows = page.locator('[data-testid^="person-row-"]');
  await expect(rows).toHaveCount(2);

  // Merge "Lan B" into "Lan": one row, 50.000 + 30.000.
  await rows.filter({ hasText: 'Lan B' }).click();
  await page.getByTestId('person-merge').click();
  await page.locator('[data-testid^="merge-pick-"]').filter({ hasNotText: 'Lan B' }).filter({ hasText: 'Lan' }).first().click();
  await page.getByTestId('merge-confirm').click();
  await expect(page.getByTestId('merge-confirm')).not.toBeVisible();
  await page.goto('/trips');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('80.000');

  // Split "Lan B" off again: two rows.
  await rows.first().click();
  await page.locator('[data-testid^="unmerge-"]').first().click();
  await expect(page.locator('[data-testid^="unmerge-"]')).toHaveCount(0);
  await page.goto('/trips');
  await expect(rows).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await context.close();
});

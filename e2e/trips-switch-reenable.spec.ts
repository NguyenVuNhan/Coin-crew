import { test, expect, type Page } from '@playwright/test';

// Regression test: disabling Spending book or Count loans in spending must never leave either
// switch stuck disabled when another tab holds IndexedDB open, and both must toggle off -> on
// without reloading the page.

async function seedSpendingBookUser(page: Page, sub: string) {
  const login = await page.request.post('/api/test/login', {
    data: { sub, name: 'Nhan', email: `${sub}@example.com` },
  });
  expect(login.ok()).toBe(true);

  await page.goto('/trips');
  const consentBox = page.getByRole('checkbox', { name: 'I agree to the privacy notice' });
  const hasConsent = await consentBox
    .waitFor({ state: 'visible', timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  if (hasConsent) {
    await consentBox.check();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);
  }

  expect((await page.request.patch('/api/me/personal', { data: { enabled: true } })).ok()).toBe(true);
  const walletsRes = await page.request.get('/api/me/personal/wallets');
  const walletsData = (await walletsRes.json()) as { wallets?: Array<{ id: string }> };
  if (!walletsData.wallets?.length) {
    const created = await page.request.post('/api/me/personal/wallets', {
      data: { name: 'Cash', startAmount: 2_000_000 },
    });
    expect(created.ok()).toBe(true);
  }
  expect(
    (await page.request.put('/api/me/personal/group-settings', { data: { countLoans: true } })).ok(),
  ).toBe(true);

  await page.evaluate(() => localStorage.setItem('personalArea', '1'));
  await page.reload();
  await expect(page.getByTestId('book-total')).toBeVisible();
}

test('both Spending book and Count loans switches re-enable without reload when another tab is open', async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  try {
    const tab1 = await context.newPage();
    await seedSpendingBookUser(tab1, 'e2e-switch-reenable-desktop');

    // Second tab on /trips holds open IndexedDB connections to cc-tx-copy and cc-group-copy.
    const tab2 = await context.newPage();
    await tab2.goto('/trips');
    await expect(tab2.getByTestId('book-total')).toBeVisible();

    await tab1.bringToFront();

    // 1. Spending book: turn OFF, verify personal data hides and switch re-enables, then turn ON without reload.
    await tab1.getByTestId('app-nav-side').getByRole('button', { name: 'Account' }).click();
    const bookSwitch = tab1.getByTestId('account-book');
    await expect(bookSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(bookSwitch).toHaveAttribute('data-state', 'checked');
    await expect(bookSwitch).toBeEnabled();

    await bookSwitch.click();
    await expect(bookSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(bookSwitch).toHaveAttribute('data-state', 'unchecked');
    await expect(bookSwitch).toBeEnabled();
    await expect(tab1.getByTestId('book-total')).toHaveCount(0);
    await expect(tab1.getByTestId('home-total')).toHaveCount(1);

    // Turn back ON without reloading the page.
    await bookSwitch.click();
    await expect(tab1.getByTestId('book-total')).toBeVisible();

    // 2. Count loans in spending: turn OFF, then turn back ON without reloading the page.
    await tab1.getByTestId('personal-settings-btn').click();
    const loansSwitch = tab1.getByTestId('personal-settings-count-loans');
    await expect(loansSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(loansSwitch).toHaveAttribute('data-state', 'checked');
    await expect(loansSwitch).toBeEnabled();

    await loansSwitch.click();
    await expect(loansSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(loansSwitch).toHaveAttribute('data-state', 'unchecked');
    await expect(loansSwitch).toBeEnabled();

    await loansSwitch.click();
    await expect(loansSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(loansSwitch).toHaveAttribute('data-state', 'checked');
    await expect(loansSwitch).toBeEnabled();
  } finally {
    await context.close();
  }
});

test('phone touch: both switches toggle off then on without reload when another tab is open', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
  });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  try {
    const tab1 = await context.newPage();
    await seedSpendingBookUser(tab1, 'e2e-switch-reenable-phone');

    const tab2 = await context.newPage();
    await tab2.goto('/trips');
    await expect(tab2.getByTestId('book-total')).toBeVisible();

    await tab1.bringToFront();

    // 1. Spending book off -> on via touch tap without reload.
    await tab1.getByRole('button', { name: 'Account' }).first().tap();
    const bookSwitch = tab1.getByTestId('account-book');
    await bookSwitch.scrollIntoViewIfNeeded();
    await expect(bookSwitch).toHaveAttribute('aria-checked', 'true');

    await bookSwitch.tap();
    await expect(bookSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(bookSwitch).toBeEnabled();
    await expect(tab1.getByTestId('book-total')).toHaveCount(0);

    await bookSwitch.scrollIntoViewIfNeeded();
    await bookSwitch.tap();
    await expect(tab1.getByTestId('book-total')).toBeVisible();

    // 2. Count loans off -> on via touch tap without reload.
    await tab1.getByTestId('personal-settings-btn').tap();
    const loansSwitch = tab1.getByTestId('personal-settings-count-loans');
    await expect(loansSwitch).toHaveAttribute('aria-checked', 'true');

    await loansSwitch.tap();
    await expect(loansSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(loansSwitch).toBeEnabled();

    await loansSwitch.tap();
    await expect(loansSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(loansSwitch).toBeEnabled();
  } finally {
    await context.close();
  }
});

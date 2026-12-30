import { test, expect } from '@playwright/test';
import {
  PHONE_VI,
  createActorContext,
  getCategories,
  pickCategory,
  setupNhanBook,
  signIn,
  typeAmount,
} from './group-shares-helpers';

test('plain personal expense closes and shows updated overview before delayed refresh completes, then matches after refresh and reload', async ({
  browser,
}) => {
  const context = await createActorContext(browser, PHONE_VI);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-fast-save-1', name: 'Nhan' });
    await setupNhanBook(page, { tcbStart: 1_000_000, cashStart: 500_000 });
    const categories = await getCategories(page);
    const expenseCat = categories.find(
      (c) => c.type === 'expense' && !c.hidden && !c.parentId && !c.id.endsWith(':lend'),
    );
    expect(expenseCat).toBeDefined();

    // Visit overview so wallets, summary, recent list, and local txCopy are warm.
    // setupNhanBook creates Techcombank (1.000.000₫) + Cash (500.000₫) + USD ($100 ≈ 2.500.000₫) = 4.000.000₫.
    await page.goto('/trips');
    await expect(page.getByTestId('book-total')).toContainText('4.000.000₫');
    await expect(page.getByTestId('book-month-totals')).toContainText('0₫');

    // Open new expense form via the overview UI so router history returns to /trips.
    await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
    await expect(page.getByTestId('entry-tab-expense')).toBeVisible();

    await typeAmount(page, PHONE_VI, '55000');
    await pickCategory(page, expenseCat!.id);
    await page.getByTestId('entry-note-input').fill('Cà phê tức thì');

    // Delay all post-save refresh GETs until we explicitly release them.
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    let delayedCount = 0;

    await page.route(
      (url) =>
        url.pathname === '/api/me/personal/wallets' ||
        url.pathname === '/api/me/personal/summary' ||
        url.pathname === '/api/me/personal/transactions' ||
        url.pathname === '/api/me/personal/sync',
      async (route) => {
        if (route.request().method() !== 'GET') {
          await route.continue();
          return;
        }
        delayedCount += 1;
        await refreshGate;
        await route.continue();
      },
    );

    const postPromise = page.waitForResponse(
      (r) => r.url().includes('/api/me/personal/transactions') && r.request().method() === 'POST',
    );
    await page.getByTestId('entry-save-btn').click();
    const postRes = await postPromise;
    expect(postRes.status()).toBe(201);

    // Overview MUST appear with the updated total, updated month spent, and new recent row BEFORE refresh responses arrive!
    await expect(page).toHaveURL(/\/trips$/);
    await expect(page.getByTestId('book-total')).toContainText('3.945.000₫');
    await expect(page.getByTestId('book-month-totals')).toContainText('55.000₫');
    await expect(page.getByTestId('book-recent')).toContainText('Cà phê tức thì');
    expect(delayedCount).toBeGreaterThan(0);

    // Now release the delayed refresh responses and wait for network to settle.
    releaseRefresh();
    await page.unrouteAll({ behavior: 'wait' });

    // Same values remain after refresh completes.
    await expect(page.getByTestId('book-total')).toContainText('3.945.000₫');
    await expect(page.getByTestId('book-month-totals')).toContainText('55.000₫');
    await expect(page.getByTestId('book-recent')).toContainText('Cà phê tức thì');
    await expect(page.getByTestId('book-recent').getByText(/Cà phê tức thì/)).toHaveCount(1);

    // Same values remain after a full page reload.
    await page.reload();
    await expect(page.getByTestId('book-total')).toContainText('3.945.000₫');
    await expect(page.getByTestId('book-month-totals')).toContainText('55.000₫');
    await expect(page.getByTestId('book-recent')).toContainText('Cà phê tức thì');
    await expect(page.getByTestId('book-recent').getByText(/Cà phê tức thì/)).toHaveCount(1);
  } finally {
    await context.close();
  }
});

import { expect, test } from '@playwright/test';
import { createTrip, setupNhanBook, signIn } from './group-shares-helpers';

// Workbox also downloads the form chunks on installation. Only count page requests.
test.use({ serviceWorkers: 'block' });

test('the book and trip warm their own form before Add', async ({ page }) => {
  await signIn(page, { sub: 'e2e-form-preload', name: 'Test' });
  await setupNhanBook(page);
  const trip = await createTrip(page, { name: 'Trip', people: ['Guest'] });

  for (const [path, chunk] of [
    ['/trips', 'EntryPage'],
    [`/t/${trip.tripId}`, 'ExpenseForm'],
  ] as const) {
    const ready = page.waitForResponse((response) =>
      response.url().includes(`/assets/${chunk}-`) && response.ok(),
    );
    await page.goto(path);
    await ready;
    await page.getByTestId('nav-add').filter({ visible: true }).click();
    await expect(page.getByTestId('amount-display')).toBeVisible();
  }
});

import { test, expect } from '@playwright/test';
import { createActorContext, PHONE_VI, signIn } from './group-shares-helpers';

test('travel group foreign-currency expense: rate, bank-total lock, and lock release', async ({ browser }) => {
  const variant = { ...PHONE_VI, lang: 'en' as const };
  const context = await createActorContext(browser, variant);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-fx-minh', name: 'Minh' });

    // Create a travel group with Multiple currencies enabled.
    await page.goto('/groups');
    await page.getByRole('link', { name: 'New group' }).click();
    await page.getByLabel('Group name').fill('Tokyo');
    const nameToAdd = page.getByLabel('Name to add');
    await nameToAdd.fill('An');
    await nameToAdd.press('Enter');
    await page.getByRole('switch', { name: 'Multiple currencies' }).click();
    await page.getByRole('button', { name: 'Create group' }).click();
    await expect(page).toHaveURL(/\/t\/[^/]+$/);
    const tripUrl = page.url();

    // Add a foreign-currency expense in USD with an explicit unit rate.
    await page.getByRole('link', { name: '+ Add expense' }).click();
    await page.getByLabel('What for').fill('Ramen');
    const amountInput = page.getByTestId('amount-input');
    await amountInput.fill('100');

    await page.getByTestId('amount-currency-trigger').click();
    await page.getByTestId('currency-picker-search').fill('USD');
    await page.getByTestId('currency-option-USD').click();

    await expect(page.getByTestId('fx-rate-step')).toBeVisible();
    const rateInput = page.getByTestId('fx-unit-rate-input');
    await expect(rateInput).toBeEditable();
    await rateInput.fill('25000');
    await page.getByRole('button', { name: 'Use this rate' }).click();

    const strip = page.getByTestId('fx-rate-strip');
    await expect(strip).toBeVisible();
    await expect(strip).toContainText('2.500.000₫');
    await expect(strip).toContainText('1 USD = 25.000₫');

    // Enter a bank total to lock it.
    await strip.click();
    await expect(page.getByTestId('fx-rate-step')).toBeVisible();
    await page.getByTestId('fx-vnd-total-input').fill('2550000');
    await page.getByRole('button', { name: 'Use this rate' }).click();

    await expect(strip).toContainText('Card total 2.550.000₫');

    // Changing the foreign amount releases the bank-total lock and falls back to the derived rate.
    await amountInput.fill('120');
    const lockReleased = page.getByTestId('fx-lock-released');
    await expect(lockReleased).toBeVisible();
    await expect(lockReleased).toHaveText('The bank total no longer applies, so the rate is used now.');
    await expect(strip).not.toContainText('Card total');
    await expect(strip).toContainText('3.060.000₫');

    // Save the expense and verify it appears on the group page.
    await page.getByRole('button', { name: 'Add expense' }).click();
    await expect(page).toHaveURL(tripUrl);
    await expect(page.getByText('Trip total 3.060.000₫')).toBeVisible();
    await expect(page.getByRole('button', { name: /Ramen/ })).toContainText('120,00 USD');
  } finally {
    await context.close();
  }
});

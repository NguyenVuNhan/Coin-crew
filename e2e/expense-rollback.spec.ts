import { test, expect } from '@playwright/test';
import { addTripExpense, createActorContext, createTrip, PHONE_VI, signIn, todayIso } from './group-shares-helpers';

test('edit an expense then roll back to the earlier version', async ({ browser }) => {
  const variant = { ...PHONE_VI, lang: 'en' as const };
  const context = await createActorContext(browser, variant);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-rb-minh', name: 'Minh' });
    const trip = await createTrip(page, {
      name: 'Nha Trang',
      preset: 'trip',
      defaultLang: 'en',
      people: ['An'],
    });
    const anPid = trip.pidByName('An');

    const { expenseId } = await addTripExpense(page, trip.tripId, {
      description: 'Bún chả',
      amount: 120_000,
      spentOn: todayIso(),
      payerId: trip.myPid,
      mode: 'equal',
      entries: [
        { participantId: trip.myPid, value: 1 },
        { participantId: anPid, value: 1 },
      ],
    });

    // Open expense details and edit it.
    await page.goto(`/t/${trip.tripId}/expenses/${expenseId}`);
    await expect(page.getByRole('heading', { name: 'Bún chả' })).toBeVisible();
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page).toHaveURL(new RegExp(`/t/${trip.tripId}/expenses/${expenseId}/edit$`));

    await page.getByLabel('What for').fill('Bún chả Hà Nội');
    await page.getByTestId('amount-input').fill('150.000');
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(page).toHaveURL(new RegExp(`/t/${trip.tripId}/expenses/${expenseId}$`));
    await expect(page.getByRole('heading', { name: 'Bún chả Hà Nội' })).toBeVisible();

    // Edit history shows the earlier version with a rollback button.
    await expect(page.getByRole('heading', { name: 'Edit history' })).toBeVisible();
    const rollbackBtn = page.getByRole('button', { name: 'Roll back to this update' }).first();
    await expect(rollbackBtn).toBeVisible();
    await rollbackBtn.click();

    // Rolled back to the original description and amount.
    await expect(page.getByRole('heading', { name: 'Bún chả', exact: true })).toBeVisible();
    await expect(page.getByText('120.000₫').first()).toBeVisible();
  } finally {
    await context.close();
  }
});

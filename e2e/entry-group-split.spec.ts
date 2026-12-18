import { test, expect } from '@playwright/test';
import {
  createActorContext,
  createTrip,
  openEntry,
  PHONE_VI,
  setupNhanBook,
  signIn,
  typeAmount,
} from './group-shares-helpers';

test('from personal EntryPage, Split -> pick a multi-person group -> save -> expense appears in that group', async ({
  browser,
}) => {
  const variant = { ...PHONE_VI, lang: 'en' as const };
  const context = await createActorContext(browser, variant);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-egs-nhan', name: 'Nhan' });
    await setupNhanBook(page);
    const trip = await createTrip(page, {
      name: 'Đà Lạt',
      preset: 'trip',
      defaultLang: 'en',
      people: ['An', 'Bình'],
    });

    await openEntry(page, 'expense');
    await typeAmount(page, variant, '300000');
    await page.getByRole('group', { name: 'Category' }).getByRole('button').first().click();

    // Open Split sheet and pick the multi-person group.
    await page.getByTestId('entry-people').getByRole('button').first().click();
    const groupPill = page.getByTestId('split-group-pill').filter({ hasText: 'Đà Lạt' });
    await expect(groupPill).toBeVisible();
    await groupPill.click();
    await expect(page.getByTestId('split-group-members')).toBeVisible();
    await page.getByRole('button', { name: /^(Xong|Done)$/ }).click();

    await page.getByTestId('entry-note-input').fill('Cà phê nhóm');
    await page.getByTestId('entry-save-btn').click();
    await expect(page).not.toHaveURL(/\/entries\/new/);

    // Verify the expense appears in the picked group.
    await page.goto(`/t/${trip.tripId}`);
    await expect(page.getByText('Cà phê nhóm')).toBeVisible();
    await expect(page.getByText('300.000₫').first()).toBeVisible();
  } finally {
    await context.close();
  }
});

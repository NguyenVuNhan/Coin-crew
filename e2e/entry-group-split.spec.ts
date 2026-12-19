import { test, expect } from '@playwright/test';
import {
  createActorContext,
  createTrip,
  closeKeypad,
  openChoAi,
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
    // B9: the first recent-category chip over the keypad picks a category and closes the keypad.
    const firstChip = page.getByTestId('entry-recent-categories').getByRole('button').first();
    if (await firstChip.isVisible()) {
      await firstChip.click();
    } else {
      await closeKeypad(page);
      await page.getByTestId('entry-category-row').click();
      await page.getByRole('group', { name: 'Category' }).getByRole('button').first().click();
    }

    // Open "Cho ai" and pick the multi-person group.
    await openChoAi(page);
    const groupRow = page.getByTestId(`choai-group-${trip.tripId}`);
    await expect(groupRow).toBeVisible();
    await groupRow.click();
    // The whole group is in by default; the split row says so.
    await expect(page.getByTestId('entry-people')).toContainText('Đà Lạt · everyone (3)');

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

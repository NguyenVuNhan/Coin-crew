import { test, expect, type Locator, type Page } from '@playwright/test';
import { createActorContext, createTrip, PHONE_VI, signIn } from './group-shares-helpers';

async function holdButton(page: Page, locator: Locator) {
  await expect(locator).toBeVisible();
  await locator.scrollIntoViewIfNeeded();
  await locator.evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        let prev = el.getBoundingClientRect();
        let stableFrames = 0;
        const check = () => {
          const next = el.getBoundingClientRect();
          const same =
            next.x === prev.x &&
            next.y === prev.y &&
            next.width === prev.width &&
            next.height === prev.height;
          stableFrames = same ? stableFrames + 1 : 0;
          prev = next;
          if (stableFrames >= 2) resolve();
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
  );
  const box = await locator.boundingBox();
  if (!box) throw new Error('Hold button not visible');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(2150);
  await page.mouse.up();
}

test('organiser archives group, shows hidden groups, schedules delete, and cancels delete', async ({ browser }) => {
  const variant = { ...PHONE_VI, lang: 'en' as const };
  const context = await createActorContext(browser, variant);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-ad-minh', name: 'Minh' });
    const trip = await createTrip(page, {
      name: 'Phú Quốc',
      preset: 'trip',
      defaultLang: 'en',
      people: ['An'],
    });

    // Archive from Settings using the in-app confirmation dialog.
    await page.goto(`/t/${trip.tripId}/settings`);
    await holdButton(page, page.getByRole('button', { name: 'Archive group' }));
    const archiveDialog = page.getByRole('dialog');
    await expect(archiveDialog).toBeVisible();
    await expect(archiveDialog).toContainText('Nobody will be able to change this trip until you unarchive it. Archive it?');
    await archiveDialog.getByRole('button', { name: 'Archive group' }).click();
    await expect(archiveDialog).toHaveCount(0);
    await expect(page.getByText('This trip is archived. You can still look at it.')).toBeVisible();

    // Hidden on /groups until "Show hidden groups" is clicked.
    await page.goto('/groups');
    await expect(page.getByText('Phú Quốc')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show hidden groups' }).click();
    const archivedLink = page.getByRole('link', { name: /Phú Quốc/ });
    await expect(archivedLink).toBeVisible();

    // Open the archived group, go to Settings, and schedule deletion via DeleteGroupSheet.
    await archivedLink.click();
    await expect(page).toHaveURL(new RegExp(`/t/${trip.tripId}$`));
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(new RegExp(`/t/${trip.tripId}/settings$`));

    await holdButton(page, page.getByRole('button', { name: 'Delete group' }));
    const deleteDialog = page.getByRole('dialog', { name: 'Delete "Phú Quốc"?' });
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByRole('button', { name: 'Delete in 30 days' }).click();
    await expect(deleteDialog).toHaveCount(0);

    // On the group page, DeletePendingBanner is visible and allows cancelling deletion.
    await page.goto(`/t/${trip.tripId}`);
    const cancelBtn = page.getByRole('button', { name: 'Cancel deletion' });
    await expect(cancelBtn).toBeVisible();
    await cancelBtn.click();

    await expect(cancelBtn).toHaveCount(0);
    await expect(page.getByText('Deletion cancelled. Group is back to archived.')).toBeVisible();
    await expect(page.getByText('This trip is archived. You can still look at it.')).toBeVisible();
  } finally {
    await context.close();
  }
});

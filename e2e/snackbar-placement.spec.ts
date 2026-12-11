import { test, expect, type Locator, type Page } from '@playwright/test';
import {
  createActorContext,
  createTrip,
  getCategories,
  openEntry,
  PHONE_VI,
  saveShot,
  setupNhanBook,
  signIn,
  typeAmount,
} from './group-shares-helpers';

/** The snackbar's card must end above `obstacle`'s top edge: it may never sit on what the person is using. */
async function expectAbove(page: Page, obstacle: Locator): Promise<void> {
  const card = page.locator('.fsl-snackbar__inner');
  await expect(card).toBeVisible();
  // Placement settles on the next frame after it appears.
  await expect
    .poll(async () => {
      const [c, o] = await Promise.all([card.boundingBox(), obstacle.boundingBox()]);
      return c && o ? Math.round(o.y - (c.y + c.height)) : -1;
    })
    .toBeGreaterThanOrEqual(0);
}

test('snackbar stays clear of the number pad after "Lưu & thêm"', async ({ browser }, testInfo) => {
  // A touch phone: the entry form uses its own number pad there instead of the text field.
  const context = await browser.newContext({
    viewport: { width: PHONE_VI.width, height: PHONE_VI.height },
    isMobile: true,
    hasTouch: true,
    locale: 'en-US',
  });
  await context.addInitScript(() => localStorage.setItem('lang', 'vi'));
  const page = await context.newPage();
  try {
    await signIn(page, { sub: 'e2e-snackbar-keypad-nhan', name: 'Nhan' });
    await setupNhanBook(page);
    const food = (await getCategories(page)).find((c) => c.type === 'expense' && c.name === 'Ăn uống');
    expect(food).toBeDefined();

    await openEntry(page, 'expense');
    await typeAmount(page, PHONE_VI, '45000');
    await page.getByTestId(`category-tile-${food!.id}`).click();
    await page.getByTestId('entry-save-add-btn').click();

    // A fresh form opens with its number pad docked at the bottom, while the confirmation is still up:
    // the confirmation must sit above the keys, never on them.
    await expect(page.locator('.fsl-snackbar__message')).toContainText('45.000₫');
    const keypad = page.locator('[data-snackbar-avoid]');
    await expect(keypad).toBeVisible();
    await expectAbove(page, keypad);
    await saveShot(page, testInfo, 'snackbar-over-keypad', PHONE_VI);
  } finally {
    await context.close();
  }
});

test('snackbar stays clear of the add bar while adding names in a row', async ({ browser }, testInfo) => {
  const context = await createActorContext(browser, PHONE_VI);
  const page = await context.newPage();
  try {
    await signIn(page, { sub: 'e2e-snackbar-people-nhan', name: 'Nhan' });
    const { tripId } = await createTrip(page, { name: 'Cầu lông thứ 5', people: ['Lan'] });
    await page.goto(`/t/${tripId}/people`);

    const field = page.locator('.fsl-add-bar__field');
    const bar = page.locator('.fsl-bottom-bar');
    for (const name of ['Minh', 'Hoa', 'Tuấn']) {
      await field.fill(name);
      await field.press('Enter');
      await expect(page.locator('.fsl-snackbar__message')).toContainText(name);
      await expectAbove(page, bar);
      // Focus stays in the field, so the next name can be typed straight away.
      await expect(field).toBeFocused();
    }
    await saveShot(page, testInfo, 'snackbar-people-run', PHONE_VI);

    // Undo keeps focus in the field (the phone keyboard stays up) and removes the last name only.
    await page.locator('.fsl-snackbar').getByRole('button', { name: 'Hoàn tác' }).click();
    await expect(field).toBeFocused();
    await expect(page.locator('.fsl-people__name', { hasText: /^Tuấn$/ })).toHaveCount(0);
    await expect(page.locator('.fsl-people__name', { hasText: /^Hoa$/ })).toHaveCount(1);
  } finally {
    await context.close();
  }
});

import { test, expect, type Locator, type Page } from '@playwright/test';
import { createActorContext, PHONE_VI, setupNhanBook, signIn } from './group-shares-helpers';

/**
 * Phone sheets with the on-screen keyboard. Both shells set `interactive-widget=resizes-content`, so on Android the
 * keyboard shrinks the layout viewport; shrinking the page's viewport while a field has focus is that keyboard.
 */
const KEYBOARD_PX = 336;
const FULL = { width: PHONE_VI.width, height: PHONE_VI.height };
const WITH_KEYBOARD = { width: PHONE_VI.width, height: PHONE_VI.height - KEYBOARD_PX };

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  expect(b, 'element should be rendered').not.toBeNull();
  return b!;
}

async function expectExpandedAboveKeyboard(page: Page, sheet: Locator, field: Locator) {
  await expect(sheet).toHaveAttribute('data-expanded', '');
  // The sheet may still be sliding up from its open animation: wait until it has settled at the top.
  await expect.poll(async () => (await box(sheet)).y, { message: 'only an 8px strip of page above the sheet' }).toBeLessThanOrEqual(12);
  const s = await box(sheet);
  expect(s.y + s.height, 'sheet sits on the keyboard').toBeGreaterThanOrEqual(WITH_KEYBOARD.height - 1);
  expect(s.y + s.height).toBeLessThanOrEqual(WITH_KEYBOARD.height + 1);
  const title = await box(sheet.getByRole('heading').first());
  expect(title.y).toBeGreaterThanOrEqual(0);
  const f = await box(field);
  expect(f.y + f.height, 'focused field is above the keyboard').toBeLessThanOrEqual(WITH_KEYBOARD.height);
}

test('phone sheets expand above the keyboard and settle back when it closes', async ({ browser }, testInfo) => {
  const context = await createActorContext(browser, PHONE_VI);
  const page = await context.newPage();
  try {
    await signIn(page, { sub: 'e2e-sheet-keyboard', name: 'Nhan' });
    await setupNhanBook(page);

    // A new event: typing is the job, so the name field takes focus on open.
    await page.goto('/events');
    await page.getByTestId('events-new-button').or(page.getByTestId('events-empty-add')).first().click();
    const eventSheet = page.getByRole('dialog');
    const name = page.getByTestId('event-form-name');
    await expect(name).toBeFocused();
    await expect(eventSheet).not.toHaveAttribute('data-expanded', '');
    await page.screenshot({ path: testInfo.outputPath('event-keyboard-down.png') });

    await page.setViewportSize(WITH_KEYBOARD);
    await expectExpandedAboveKeyboard(page, eventSheet, name);
    const submit = await box(page.getByTestId('event-form-submit'));
    expect(submit.y + submit.height, 'save button sits above the keyboard').toBeLessThanOrEqual(WITH_KEYBOARD.height);
    await page.screenshot({ path: testInfo.outputPath('event-keyboard-up.png') });

    await page.setViewportSize(FULL);
    await expect(eventSheet).not.toHaveAttribute('data-expanded', '');
    await expect(eventSheet).not.toHaveAttribute('style', /top:/);
    // The save button sits in the sheet footer, outside the form; Enter in a field still submits through it.
    await name.fill('Đà Lạt');
    await name.press('Enter');
    await expect(eventSheet).toBeHidden();

    // The bank chooser is a sheet on phones, with its search focused.
    await page.goto('/me/bank');
    await page.locator('#fsl-bank-select').click();
    const bankSheet = page.getByRole('dialog');
    const search = bankSheet.getByRole('combobox').last();
    await expect(search).toBeFocused();
    await page.setViewportSize(WITH_KEYBOARD);
    await expectExpandedAboveKeyboard(page, bankSheet, search);
    await search.fill('techcom');
    await expect(bankSheet.getByRole('option', { name: /Techcombank/ }).first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('bank-keyboard-up.png') });
    await bankSheet.getByRole('option', { name: /Techcombank/ }).first().click();
    await expect(bankSheet).toBeHidden();
    await expect(page.locator('#fsl-bank-select')).toContainText('Techcombank');
  } finally {
    await context.close();
  }
});

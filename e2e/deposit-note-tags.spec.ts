import { test, expect } from '@playwright/test';
import { PHONE_VI, createActorContext, signIn, setupNhanBook, typeAmount } from './group-shares-helpers';

test('a deposit takes a note and a tag above the Save bar', async ({ browser }) => {
  const context = await createActorContext(browser, PHONE_VI);
  const page = await context.newPage();

  try {
    await signIn(page, { sub: 'e2e-deposit-note-tags', name: 'Nhan' });
    const { tcb } = await setupNhanBook(page);
    const res = await page.request.post('/api/me/personal/wallets/add', {
      data: { name: 'Tiết kiệm ACB', currency: 'VND', kind: 'saving', startAmount: 10_000_000, startDate: tcb.startDate },
    });
    const { wallet } = (await res.json()) as { wallet: { id: string } };

    await page.goto(`/entries/new?type=expense&wallet=${wallet.id}`);
    await typeAmount(page, PHONE_VI, '5000000');
    await page.getByTestId('deposit-rate').fill('5,5');
    const previousSize = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: previousSize.height });
    await page.getByTestId('deposit-term-select').click();
    await page.getByRole('option', { name: 'Số tháng khác…' }).click();
    const months = page.getByTestId('deposit-term-months');
    await expect(months).toBeFocused();
    await months.fill('120');
    expect(await months.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.setViewportSize(previousSize);
    await page.getByTestId('deposit-term-select').click();
    await page.getByRole('option', { name: '6 tháng', exact: true }).click();

    // The bar's two summary lines make it taller than a plain Save bar: the note must still scroll clear of it.
    const note = page.locator('#entry-note-input');
    const clearOfBar = async () => {
      const [field, bar] = await Promise.all([note.boundingBox(), page.locator('.fsl-bottom-bar').boundingBox()]);
      return field!.y + field!.height <= bar!.y;
    };
    await note.focus();
    await expect.poll(clearOfBar).toBe(true);
    await note.fill('Sổ ACB');
    await page.keyboard.press('Escape');

    await page.getByTestId('entry-row-field-tags').click();
    await page.getByTestId('tag-input-field').fill('Mua xe');
    await page.getByTestId('tag-input-field').press('Enter');
    await expect(page.getByTestId('tag-chip-Mua xe')).toBeVisible();

    const [created] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/me/personal/deposits') && r.request().method() === 'POST'),
      page.getByTestId('entry-save-btn').click(),
    ]);
    expect(created.status()).toBe(201);
    const { deposit } = (await created.json()) as { deposit: { note: string; tags: string[] } };
    expect(deposit).toMatchObject({ note: 'Sổ ACB', tags: ['Mua xe'] });
  } finally {
    await context.close();
  }
});

import { test, expect } from '@playwright/test';
import {
  MATRIX, createActorContext, getCategories, pickCategory, setupNhanBook, signIn, typeAmount,
} from './group-shares-helpers';

for (const variant of MATRIX) {
  test(`record yesterday at noon at ${variant.width}px`, async ({ browser }) => {
    const context = await createActorContext(browser, variant);
    const page = await context.newPage();
    try {
      await signIn(page, { sub: `e2e-entry-noon-${variant.width}`, name: 'Nhan' });
      const { tcb } = await setupNhanBook(page);
      const category = (await getCategories(page)).find(c => c.type === 'expense' && !c.hidden && !c.parentId)!;
      await page.goto(`/entries/new?type=expense&wallet=${tcb.id}`);
      await typeAmount(page, variant, '50000');
      await pickCategory(page, category.id);
      const yesterday = await page.evaluate(() => {
        const day = new Date();
        day.setDate(day.getDate() - 1);
        return day.toLocaleDateString('sv-SE');
      });
      await page.getByTestId('entry-date-value').click();
      const picker = page.getByRole('dialog');
      await picker.getByText(variant.lang === 'vi' ? 'Hôm qua' : 'Yesterday', { exact: true }).click();
      await picker.getByText(/^(Trưa|Noon) 12:00$/).click();
      await picker.getByRole('button', { name: /^(Xong|Done).*12:00/ }).click();

      const [created] = await Promise.all([
        page.waitForResponse(r => r.url().endsWith('/api/me/personal/transactions') && r.request().method() === 'POST'),
        page.getByTestId('entry-save-btn').click(),
      ]);
      expect(created.status()).toBe(201);
      const { entries } = await created.json();
      expect(entries[0]).toMatchObject({ date: yesterday, time: '12:00' });
    } finally {
      await context.close();
    }
  });
}

import { test, expect } from '@playwright/test';
import { signIn, setBookEnabled, todayIso } from './group-shares-helpers';

test('recurring: /recurring list, create a rule, open /recurring/:id, confirm occurrence', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  const page = await context.newPage();

  await signIn(page, { sub: 'e2e-recurring', name: 'Nhan', email: 'recurring@example.com' });
  await setBookEnabled(page, true);

  const walletRes = await page.request.post('/api/me/personal/wallets', {
    data: {
      name: 'Cash',
      currency: 'VND',
      kind: 'everyday',
      startAmount: 1_000_000,
      startDate: todayIso(),
    },
  });
  expect(walletRes.ok()).toBe(true);

  // 1. Open /recurring empty state and start creating a rule.
  await page.goto('/recurring');
  await expect(page.getByTestId('recurring-empty-add')).toBeVisible();
  await page.getByTestId('recurring-empty-add').click();
  await expect(page).toHaveURL(/\/entries\/new\?repeat=1$/);

  // 2. Fill amount, category, note, and enable "Ask me" so today's occurrence waits for confirmation.
  await page.getByTestId('amount-input').fill('150000');
  // B9: categories live in a sheet behind the "Danh mục" row.
  await page.getByTestId('entry-category-row').click();
  await page.locator('[data-testid^="category-tile-"]').first().click();
  await page.getByTestId('entry-note-input').fill('Gym Membership');

  await page.getByTestId('entry-repeat').click();
  await page.getByTestId('repeat-option-custom').click();
  await page.getByTestId('repeat-askme').click();
  await page.getByTestId('repeat-done').click();

  await expect(page.getByTestId('entry-save-btn')).toBeEnabled();
  await page.getByTestId('entry-save-btn').click();

  // 3. Lands on /recurring/:id.
  await expect(page).toHaveURL(/\/recurring\/[^/]+$/);
  const ruleId = page.url().split('/recurring/')[1]!;
  await expect(page.getByTestId('rule-summary-card')).toBeVisible();
  await expect(page.getByTestId('rule-summary-amount')).toContainText('150.000₫');
  await expect(page.getByTestId('rule-recorded-empty')).toBeVisible();

  // 4. /recurring lists the rule; the waiting occurrence is confirmed in the inbox (#194 moved it there).
  await page.goto('/recurring');
  await expect(page.getByTestId('recurring-rules')).toBeVisible();
  await expect(page.getByTestId(`rule-row-${ruleId}`)).toBeVisible();

  await page.goto('/inbox');
  await expect(page.getByText('Gym Membership').first()).toBeVisible();
  const confirmBtn = page.getByTestId('inbox-panel-confirm');
  await expect(confirmBtn).toBeEnabled();
  await confirmBtn.click();
  await expect(page.getByTestId('inbox-card-done')).toBeVisible();
  await page.goto('/recurring');

  // 5. Re-open /recurring/:id and verify the confirmed occurrence is recorded.
  await page.getByTestId(`rule-row-${ruleId}`).getByRole('link').first().click();
  await expect(page).toHaveURL(new RegExp(`/recurring/${ruleId}$`));
  await expect(page.getByTestId('rule-recorded-empty')).toHaveCount(0);
  await expect(page.getByTestId('rule-recorded')).toContainText('Gym Membership');

  await context.close();
});

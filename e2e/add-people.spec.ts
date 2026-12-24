import { test, expect, type Browser } from '@playwright/test';
import { addLedgerPerson, directView } from './group-shares-helpers';

// B9 follow-up: with the Book off, "+" opens /add, whose Cho ai sheet lists ledger people as well as groups.
// Picking Minh opens the quick-expense form with Minh in the split; the next "+" goes straight back there.

async function englishContext(browser: Browser) {
  const context = await browser.newContext();
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  return context;
}

test('Book off: "+" offers people, a picked person is preset and remembered', async ({ browser }) => {
  const context = await englishContext(browser);
  const page = await context.newPage();
  const sub = `e2e-add-people-${Date.now()}`;
  const login = await page.request.post('/api/test/login', { data: { sub, name: 'Nhan', email: `${sub}@example.com` } });
  expect(login.ok()).toBe(true);
  await page.goto('/trips');
  await page.getByRole('checkbox', { name: 'I agree to the privacy notice' }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Consent is saved once the sheet goes; leaving the page earlier cancels it and the sheet comes back.
  await expect(page.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);

  const minhId = await addLedgerPerson(page, 'Minh');
  await page.goto('/trips');

  // No groups, but a ledger person: the sheet shows people, not the direct jump.
  await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
  const minhOption = page.getByTestId(`choai-person-${minhId}`);
  await expect(minhOption).toBeVisible();
  await minhOption.click();

  await expect(page.getByRole('heading', { name: 'New expense' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Split between/ })).toContainText('Minh');

  await page.getByLabel('What for').fill('Taxi');
  await page.getByLabel('Amount', { exact: true }).fill('240.000');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page).toHaveURL(/\/trips$/);

  const view = await directView(page);
  expect(view.expenses).toHaveLength(1);
  expect(view.expenses[0]!.shares.map((s) => s.participantId)).toContain(minhId);

  // The next "+" remembers Minh: straight to the form with Minh in the split.
  await page.getByTestId('app-nav-bar').getByTestId('nav-add').click();
  await expect(page.getByRole('heading', { name: 'New expense' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Split between/ })).toContainText('Minh');

  await context.close();
});

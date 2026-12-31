import { test, expect, type Page } from '@playwright/test';

// Data sharing: one page in the account menu with three switches, all off until the person says otherwise.

async function openSharing(page: Page) {
  await page.goto('/groups');
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByTestId('account-data-sharing').click();
  await expect(page.getByTestId('data-sharing-sheet')).toBeVisible();
}

async function setSamples(page: Page, on: boolean) {
  const saved = page.waitForResponse(
    (r) => r.url().includes('/api/me/sharing') && r.request().method() === 'PATCH' && r.ok(),
  );
  await page.getByTestId('sharing-samples').click();
  await saved;
  await expect(page.getByTestId('sharing-samples')).toHaveAttribute('aria-checked', String(on));
}

test('data sharing: all off at first, a switch stays on after a reload and can be switched off', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  const page = await context.newPage();
  const login = await page.request.post('/api/test/login', {
    data: { sub: 'e2e-data-sharing', name: 'Lan', email: 'data-sharing@example.com' },
  });
  expect(login.ok()).toBe(true);
  const { userId } = (await login.json()) as { userId: string };
  expect((await page.request.post('/api/me/consent')).ok()).toBe(true);
  await context.addInitScript((uid: string) => localStorage.setItem(`cc.consent.${uid}`, '1'), userId);

  await openSharing(page);
  for (const id of ['sharing-messages', 'sharing-booking-pictures', 'sharing-samples']) {
    await expect(page.getByTestId(id)).toBeEnabled();
    await expect(page.getByTestId(id)).toHaveAttribute('aria-checked', 'false');
  }
  await setSamples(page, true);

  await page.reload();
  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByTestId('account-data-sharing')).toContainText('1 on');
  await page.getByTestId('account-data-sharing').click();
  await expect(page.getByTestId('sharing-samples')).toHaveAttribute('aria-checked', 'true');
  await setSamples(page, false);

  await page.reload();
  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByTestId('account-data-sharing')).toContainText('Off');
});

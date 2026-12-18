import { test, expect } from '@playwright/test';
import { signIn, setBookEnabled, todayIso } from './group-shares-helpers';

test('inbox: card mode, list mode, confirm item, and resolve likely duplicate', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  const page = await context.newPage();

  await signIn(page, { sub: 'e2e-inbox', name: 'Nhan', email: 'inbox@example.com' });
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
  const { wallet } = (await walletRes.json()) as { wallet: { id: string } };

  const keyRes = await page.request.post('/api/me/personal/capture/keys', {
    data: { name: 'E2E Inbox' },
  });
  expect(keyRes.ok()).toBe(true);
  const { secret } = (await keyRes.json()) as { secret: string };

  const day = todayIso();
  const postItem = async (source: string, amount: number, merchant: string, time: string) => {
    const res = await page.request.post('/api/capture/items', {
      headers: { Authorization: `Bearer ${secret}` },
      data: {
        source,
        amount,
        currency: 'VND',
        merchant,
        direction: 'out',
        occurredAt: `${day}T${time}+07:00`,
      },
    });
    expect(res.ok()).toBe(true);
    const body = (await res.json()) as { id: string };
    return body.id;
  };

  const id1 = await postItem('e2e-inbox-1', 45_000, 'Highlands Coffee', '09:00:00');
  const id2 = await postItem('e2e-inbox-2', 90_000, 'GrabBike', '09:05:00');
  const id3 = await postItem('e2e-inbox-3', 45_000, 'Highlands Coffee', '10:00:00');

  await page.goto('/inbox');
  await expect(page.getByTestId('inbox-screen')).toBeVisible();

  // Phone opens in card mode (oldest waiting item first).
  await expect(page.getByTestId('inbox-card-review')).toBeVisible();
  await expect(page.getByTestId(`inbox-card-${id1}`)).toBeVisible();

  // Pick wallet and category if not already guessed, then confirm item 1.
  const walletChip = page.getByTestId('inbox-panel-wallet-chip');
  if ((await walletChip.textContent())?.includes('Pick wallet')) {
    await walletChip.click();
    await page.getByTestId(`wallet-option-${wallet.id}`).click();
  }
  const confirmBtn = page.getByTestId('inbox-panel-confirm');
  if (await confirmBtn.isDisabled()) {
    await page.getByTestId('inbox-panel-category-chip').click();
    await page.locator('[data-testid^="category-tile-"]').first().click();
  }
  await expect(confirmBtn).toBeEnabled();
  await confirmBtn.click();

  // Card queue advances to item 2.
  await expect(page.getByTestId(`inbox-card-${id2}`)).toBeVisible();

  // Switch to list mode.
  await page.getByTestId('inbox-view-toggle').click();
  await expect(page.getByTestId('inbox-card-review')).toHaveCount(0);
  await expect(page.getByTestId(`inbox-row-${id2}`)).toBeVisible();
  await expect(page.getByTestId(`inbox-row-${id3}`)).toBeVisible();
  await expect(page.getByTestId(`inbox-flag-${id3}`)).toBeVisible();

  // Open the likely-duplicate item and resolve it as the same expense.
  await page.getByTestId(`inbox-row-${id3}`).click();
  await expect(page.getByTestId('inbox-panel-duplicate-cards')).toBeVisible();
  await page.getByTestId('inbox-panel-dup-same').click();
  await expect(page.getByTestId(`inbox-row-${id3}`)).toHaveCount(0);

  // Close the item sheet if it stayed open on the remaining item, then switch back to card mode.
  const dialog = page.getByRole('dialog');
  if ((await dialog.count()) > 0) {
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  await page.getByTestId('inbox-view-toggle').click();
  await expect(page.getByTestId('inbox-card-review')).toBeVisible();
  await expect(page.getByTestId(`inbox-card-${id2}`)).toBeVisible();

  await context.close();
});

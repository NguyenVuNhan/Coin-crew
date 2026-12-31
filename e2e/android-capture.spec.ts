import { test, expect } from '@playwright/test';

// Android notification capture (#121): pick apps, consent, download the MacroDroid macro, send a test line with the
// macro's own key, see it arrive as a dismiss-only test item in the inbox. Checked on a phone.

test('android capture: apps, consent, macro download, test arrival, inbox test item', async ({ browser }, testInfo) => {
  const context = await browser.newContext({ acceptDownloads: true });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  const page = await context.newPage();

  // Setup through the API.
  const login = await page.request.post('/api/test/login', {
    data: { sub: 'e2e-android-capture', name: 'Nhan', email: 'android-capture@example.com' },
  });
  expect(login.ok()).toBe(true);
  await page.goto('/trips');
  await page.getByRole('checkbox', { name: 'I agree to the privacy notice' }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Consent is saved once the sheet goes; leaving the page earlier cancels it and the sheet comes back.
  await expect(page.getByRole('dialog', { name: 'Before you start' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Quick expenses' })).toBeVisible();
  const on = await page.request.patch('/api/me/personal', { data: { enabled: true } });
  expect(on.ok()).toBe(true);
  const wallet = await page.request.post('/api/me/personal/wallets', { data: { name: 'Cash', startAmount: 1000000 } });
  expect(wallet.ok() || wallet.status() === 409).toBe(true);

  // Settings → Android row.
  await page.goto('/settings/capture');
  await page.getByTestId('capture-android-row').click();
  await expect(page).toHaveURL(/\/settings\/capture\/android$/);
  await expect(page.getByTestId('android-setup-screen')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('android-setup-start.png'), fullPage: true });

  // Step 1: two apps.
  const saved = page.waitForResponse(
    (r) => r.url().includes('/api/me/personal/capture/apps') && r.request().method() === 'PUT' && r.ok(),
  );
  await page.getByTestId('android-app-vcb-digibank').click();
  await page.getByTestId('android-app-momo').click();
  await saved;
  await expect(page.getByTestId('android-step-apps-done')).toBeVisible();

  // Step 2: consent.
  await page.getByTestId('android-consent-open').click();
  await expect(page.getByTestId('data-sharing-sheet')).toBeVisible();
  for (const id of ['sharing-messages', 'sharing-samples']) {
    const stored = page.waitForResponse(
      (r) => r.url().includes('/api/me/sharing') && r.request().method() === 'PATCH' && r.ok(),
    );
    await page.getByTestId(id).click();
    await stored;
  }
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('data-sharing-sheet')).toHaveCount(0);
  await expect(page.getByTestId('android-step-consent-done')).toBeVisible();

  // Step 3: download the macro.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('android-download').click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('utf8');
  const mdr = JSON.parse(text) as { macroList: Array<{ m_triggerList: any[]; m_actionList: any[] }> };
  const macro = mdr.macroList[0]!;
  const trigger = macro.m_triggerList.find((x) => JSON.stringify(x).includes('NotificationTrigger'));
  const packages: string[] = trigger?.m_packageNameList ?? [];
  expect(packages).toContain('com.VCB');
  expect(packages).toContain('com.mservice.momotransfer');
  const http = macro.m_actionList.find((x) => JSON.stringify(x).includes('HttpRequestAction'));
  const config = http.requestConfig;
  const header = config.headerParams[0].paramValue as string;
  expect(header.startsWith('Bearer cck_')).toBe(true);
  const secret = header.slice('Bearer '.length);
  expect(config.urlToOpen.endsWith('/api/capture/items')).toBe(true);
  await expect(page.getByTestId('android-step-download-done')).toBeVisible();

  // Step 6: test arrival with the macro's key.
  await page.getByTestId('android-test-start').click();
  const body = `cc-md1\ncc.test\n${Date.now()}\nThử CoinCrew\nGửi thử từ MacroDroid`;
  const post = await page.request.post('/api/capture/items', {
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
    data: body,
  });
  expect(post.ok()).toBe(true);
  await expect(page.getByTestId('android-test-ok')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('android-step-import-done')).toBeVisible();
  await expect(page.getByTestId('android-step-permissions-done')).toBeVisible();
  await expect(page.getByTestId('android-step-test-done')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('android-setup-done.png'), fullPage: true });

  // A line with a bad package is refused.
  const bad = await page.request.post('/api/capture/items', {
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
    data: `cc-md1\n{not_app_package}\n${Date.now()}\nTitle\nText`,
  });
  expect(bad.status()).toBe(400);

  // Nothing is wider than the phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // Inbox: the test item is dismiss-only.
  await page.goto('/inbox');
  // A single waiting item opens straight in the one-at-a-time review panel; a longer list shows rows first.
  const pill = page.getByTestId('inbox-test-pill');
  const panelPill = page.getByTestId('inbox-panel-test-pill');
  await expect(pill.or(panelPill).first()).toBeVisible();
  if ((await pill.count()) > 0) await page.locator('[data-testid^="inbox-row-open-"]').first().click();
  await expect(panelPill).toBeVisible();
  await expect(page.getByTestId('inbox-panel-test-note')).toBeVisible();
  await expect(page.getByTestId('inbox-panel-confirm')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('inbox-test-panel.png') });
  await expect(page.getByTestId('inbox-panel-amount')).toHaveCount(0);
  // Dismissing a test item needs no reason: it goes straight away.
  await page.getByTestId('inbox-panel-dismiss').first().click();
  await expect(page.getByRole('dialog', { name: 'Dismiss this item' })).toHaveCount(0);
  await expect(page.getByTestId('inbox-panel-test-note')).toHaveCount(0);
  await expect(pill).toHaveCount(0);
  await expect(panelPill).toHaveCount(0);
});

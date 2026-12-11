import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

// Set SHOT_DIR to keep screenshots of the row and the sheet (design review); unset, none are taken.
const SHOT_DIR = process.env.SHOT_DIR;

async function shot(page: Page, name: string) {
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/${name}.png` });
}

async function englishContext(browser: Browser, width = 375): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { width, height: 812 } });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  return context;
}

async function loginAndConsent(page: Page, sub: string, name: string) {
  const loginRes = await page.request.post('/api/test/login', {
    data: { sub, name, email: `${sub}@example.com` },
  });
  expect(loginRes.ok()).toBe(true);
  const { userId } = (await loginRes.json()) as { userId: string };
  const consentRes = await page.request.post('/api/me/consent');
  expect(consentRes.ok()).toBe(true);
  await page.context().addInitScript((uid: string) => localStorage.setItem(`cc.consent.${uid}`, '1'), userId);
}

for (const width of [375, 1024]) {
  test(`an organiser renames the group from Settings (${width}px)`, async ({ browser }) => {
    const context = await englishContext(browser, width);
    const page = await context.newPage();
    await loginAndConsent(page, `gr-${width}-minh`, 'Minh');

    await page.goto('/groups');
    await page.getByRole('link', { name: 'New group' }).click();
    await page.getByLabel('Group name').fill('Đà Lạt');
    await page.getByLabel('Name to add').fill('An');
    await page.getByLabel('Name to add').press('Enter');
    await page.getByRole('button', { name: 'Create group' }).click();
    await expect(page).toHaveURL(/\/t\/[^/]+$/);
    const groupUrl = page.url();

    await page.goto(`${groupUrl}/settings`);
    const row = page.getByRole('button', { name: /Group name/ });
    await expect(row).toContainText('Đà Lạt');
    await shot(page, `settings-${width}`);

    await row.click();
    const input = page.getByTestId('group-name-input');
    await expect(input).toBeFocused();
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
    await shot(page, `sheet-${width}`);

    await input.fill('Đà Lạt 2026 – cả nhóm đi chơi cuối năm, nhớ mang áo ấm nha');
    await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
    await expect(page.getByText('58/60')).toBeVisible();
    await shot(page, `sheet-long-${width}`);
    await input.fill('Đà Lạt 2026');
    await input.press('Enter');
    await expect(input).toBeHidden();
    await expect(row).toContainText('Đà Lạt 2026');
    await shot(page, `settings-after-${width}`);

    await page.goto(`${groupUrl}/activity`);
    await expect(page.getByText('Minh renamed the group: Đà Lạt → Đà Lạt 2026')).toBeVisible();

    await page.goto(groupUrl);
    await expect(page.getByRole('heading', { name: 'Đà Lạt 2026' })).toBeVisible();
    await context.close();
  });
}

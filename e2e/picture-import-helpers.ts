import { expect, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createTrip, addTripExpense, getCategories, getWallets, joinTrip, setBookEnabled, signIn } from './group-shares-helpers';

// The whole picture-import story on made-up pictures, with the real reader: read two overlapping
// pictures, deal with three missing lines, leave, finish one more on a second device, undo, delete.
// `picture-import.spec.ts` checks what the person sees; `picture-import-privacy.spec.ts` what leaves.

export const FIXTURES = path.join(process.cwd(), 'e2e/fixtures/pictures');

export interface FixtureLine { date: string; time: string; amount: number; who: string; balance?: number; limit?: number; account?: string }
export const fixture = (name: string) => ({
  png: fs.readFileSync(path.join(FIXTURES, `${name}.png`)),
  lines: (JSON.parse(fs.readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8')) as { lines: FixtureLine[] }).lines,
});

/** The names the chosen files have on the device. None may ever be sent. */
export const fileName = (name: string) => `canaryfile-zq81-${name}.png`;

/** Positions in the two overlapping pictures that the person's book lacks: 5 of 12. */
const MISSING = ['CUA HANG MOT', 'CUA HANG HAI', 'TRAN THI MINH', 'CUA HANG BA', 'CUA HANG BON'];

export interface Size { name: 'phone' | 'desktop'; width: number; height: number }
export const PHONE: Size = { name: 'phone', width: 375, height: 812 };
export const DESKTOP: Size = { name: 'desktop', width: 1280, height: 800 };

export type Watch = (context: BrowserContext, device: 'first' | 'second') => void;

export interface Device { context: BrowserContext; page: Page; errors: string[] }

async function device(browser: Browser, size: Size, options: BrowserContextOptions, watch: () => void, context?: BrowserContext): Promise<Device> {
  const own = context ?? (await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'en-US', ...options }));
  if (!context) await own.addInitScript(() => localStorage.setItem('lang', 'en'));
  watch();
  own.setDefaultTimeout(30_000);
  const page = await own.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context: own, page, errors };
}

export async function openDevice(
  browser: Browser, size: Size, sub: string, options: BrowserContextOptions = {}, watch: (c: BrowserContext) => void = () => {},
): Promise<Device> {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'en-US', ...options });
  await context.addInitScript(() => localStorage.setItem('lang', 'en'));
  const opened = await device(browser, size, options, () => watch(context), context);
  await signIn(opened.page, { sub, name: 'Nhan' });
  return opened;
}

export async function chooseFiles(page: Page, names: string[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('pictures-choose').click();
  await (await chooser).setFiles(names.map((name) => ({ name: fileName(name), mimeType: 'image/png', buffer: fixture(name).png })));
}

const iso = (date: string) => date.split('-').reverse().join('-');

export interface Book {
  sub: string;
  walletId: string;
  tripId: string;
}

/** A wallet, the seven payments the book already has, and a friend who owes exactly what one line brought in. */
export async function setupBook(browser: Browser, page: Page, sub: string): Promise<Book> {
  await setBookEnabled(page, true);
  const made = await page.request.post('/api/me/personal/wallets', {
    data: { name: 'Vietcombank', currency: 'VND', kind: 'everyday', startAmount: 60_000_000, startDate: '2026-08-01' },
  });
  expect(made.ok(), await made.text()).toBe(true);
  const walletId = ((await made.json()) as { wallet: { id: string } }).wallet.id;

  const categories = await getCategories(page);
  const pick = (type: 'expense' | 'income') => categories.find((c) => c.type === type && !c.hidden)!.id;
  const lines = [...fixture('list-1').lines, ...fixture('list-2').lines.slice(2)];
  for (const line of lines.filter((l) => !MISSING.includes(l.who))) {
    const type = line.amount < 0 ? 'expense' : 'income';
    const res = await page.request.post('/api/me/personal/transactions', {
      data: { type, walletId, categoryId: pick(type), amount: Math.abs(line.amount), date: iso(line.date), time: line.time.slice(0, 5) },
    });
    expect(res.ok(), await res.text()).toBe(true);
  }

  const trip = await createTrip(page, { name: 'Badminton', people: [] });
  const friend = await browser.newContext();
  try {
    const other = await friend.newPage();
    await signIn(other, { sub: `${sub}-minh`, name: 'Minh' });
    const minh = await joinTrip(other, trip.tripId, trip.groupToken, { name: 'Minh' });
    await addTripExpense(page, trip.tripId, {
      description: 'Court', amount: 480_000, spentOn: '2026-08-10', payerId: trip.myPid, mode: 'equal',
      entries: [{ participantId: trip.myPid, value: 1 }, { participantId: minh, value: 1 }],
    });
  } finally {
    await friend.close();
  }
  return { sub, walletId, tripId: trip.tripId };
}

const money = async (page: Page) => {
  const people = await page.request.get('/api/me/people/summary');
  expect(people.ok()).toBe(true);
  const summary = (await people.json()) as { people: { name: string; net?: unknown; totals?: unknown }[] };
  return {
    balances: (await getWallets(page)).map((w) => [w.name, w.balance]),
    debts: JSON.stringify(summary.people),
  };
};

const row = (page: Page, who: string) => page.locator('[data-testid^="bank-line-"]').filter({ hasText: who });

/** Opens a missing line and, the first time, says which wallet the account is. */
async function openLine(page: Page, who: string): Promise<void> {
  await row(page, who).click();
  const sheet = page.getByTestId('line-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText(who);
}

async function closeSheet(page: Page): Promise<void> {
  // After a save the next missing line opens by itself.
  await page.waitForTimeout(500);
  if (await page.getByTestId('line-sheet').isVisible()) await page.keyboard.press('Escape');
  await expect(page.getByTestId('line-sheet')).toBeHidden();
}

export interface FlowOptions {
  /** The pictures read for the first check. */
  pictures: string[];
  /** How many lines the book lacks among them. */
  missing: number;
  read: number;
  shot?(page: Page, name: string): Promise<void>;
  watch?: Watch;
  contextOptions?: BrowserContextOptions;
  /** Runs on the first device, on the result page and before it is left. */
  onResult?(first: Device): Promise<void>;
}

export async function runFlow(browser: Browser, size: Size, sub: string, options: FlowOptions): Promise<void> {
  const shot = options.shot ?? (async () => {});
  const watch = options.watch ?? (() => {});
  const first = await openDevice(browser, size, sub, options.contextOptions, (c) => watch(c, 'first'));
  let second: Device | null = null;
  try {
    const page = first.page;
    await setupBook(browser, page, sub);
    const before = await money(page);

    // Read two overlapping pictures.
    await page.goto('/import');
    await page.getByTestId('import-hub-pictures').click();
    await chooseFiles(page, options.pictures);
    const heading = page.getByTestId('pictures-heading');
    await expect(heading).toHaveText(`${options.missing} missing`, { timeout: 120_000 });
    await expect(page.getByTestId('pictures-result')).toContainText(`${options.read} items read`);
    await expect(page.getByTestId('pictures-result')).toContainText('Choose a wallet to compare with CoinCrew.');
    await expect(page.getByTestId('pictures-result')).not.toContainText('already in CoinCrew');
    await expect(page.getByTestId('pictures-result')).not.toContainText('look different');
    await shot(page, '1-result');
    const checkId = new URL(page.url()).pathname.split('/').pop()!;

    // Save one. Its wallet is asked once for the account.
    await openLine(page, 'CUA HANG MOT');
    await page.getByTestId('line-wallet').click();
    await page.getByTestId('wallet-picker-list').getByText('Vietcombank').click();
    await expect(page.getByTestId('line-wallet')).toBeHidden();
    // With the wallet known the book's own payments count as there. The reader may still doubt a digit or two
    // (then the line "looks different" until confirmed), so this allows for two of them.
    const there = options.read - options.missing;
    await expect(page.getByTestId('pictures-result')).toContainText(new RegExp(`${options.read} items read, [${there - 2}-${there}] already in CoinCrew`));
    await page.getByTestId('line-sheet').getByRole('button', { name: 'Choose a category' }).click();
    await page.getByRole('dialog').last().getByText('Food & drink', { exact: true }).click();
    await shot(page, '2-line');
    await page.getByTestId('line-confirm').click();
    await expect(row(page, 'CUA HANG MOT')).toHaveCount(0);
    await closeSheet(page);

    // One as Other.
    await openLine(page, 'CUA HANG HAI');
    await page.getByTestId('line-other').click();
    await expect(row(page, 'CUA HANG HAI')).toHaveCount(0);
    await closeSheet(page);

    // One paid back.
    await openLine(page, 'TRAN THI MINH');
    await expect(page.getByTestId('line-debts')).toContainText('Minh');
    await page.locator('[data-testid^="line-paid-"]').click();
    await expect(row(page, 'TRAN THI MINH')).toHaveCount(0);
    await closeSheet(page);
    await expect(heading).toHaveText(`${options.missing - 3} missing`);

    // The audit (including the wrapped-date notification TRAN VAN HAI from 30-08- / 2026).
    await page.getByTestId('pictures-check-all').click();
    await expect(page.getByTestId('pictures-audit')).toBeVisible();
    await expect(page.locator('[data-testid^="audit-line-"]')).toHaveCount(options.read);
    await expect(page.getByTestId('pictures-audit')).toContainText('TRAN VAN HAI');
    await expect(page.locator('[data-testid^="audit-balance-"]').first()).toBeVisible();
    await shot(page, '3-audit');
    await page.goBack();
    await expect(heading).toBeVisible();
    await options.onResult?.(first);

    // Leaving moves what is left to the inbox.
    const left = page.waitForResponse((r) => r.url().endsWith(`/imports/bank/${checkId}/leave`));
    await page.goBack();
    expect((await left).ok()).toBe(true);

    // The same person on a second device: no reader is needed to pick the check up.
    const readerRequests: string[] = [];
    second = await openDevice(browser, size, sub, options.contextOptions, (c) => {
      watch(c, 'second');
      c.on('request', (r) => { if (r.url().includes('/reader/')) readerRequests.push(r.url()); });
    });
    const other = second.page;
    await other.goto('/import');
    await other.getByText(/previous imports/i).click();
    await other.getByTestId(`import-history-${checkId}`).click();
    const waiting = options.missing - 3;
    await expect(other.getByTestId('pictures-heading')).toHaveText(new RegExp(`^${waiting} `));
    await expect(row(other, 'CUA HANG BA')).toBeVisible();
    await shot(other, '4-second-device');
    expect(readerRequests).toEqual([]);

    // Finish all waiting items in the inbox so nothing is waiting any more.
    await other.goto('/inbox');
    const inbox = await other.request.get(`/api/me/personal/inbox?import=${checkId}`);
    const items = ((await inbox.json()) as { days: { items: { id: string; dueOn: string }[] }[] }).days.flatMap((d) => d.items);
    expect(items).toHaveLength(waiting);
    const finish = items.find((i) => i.dueOn === '2026-08-23')!;
    await other.goto(`/inbox?import=${checkId}`);
    const listView = other.getByTestId('inbox-card-view-list');
    await other.getByTestId('inbox-import-header').or(listView).first().waitFor();
    if (await listView.isVisible()) await listView.click();
    await expect(other.getByTestId('inbox-import-header')).toContainText('Screenshots · Vietcombank');
    await expect(other.getByTestId('inbox-import-header')).not.toContainText('Sheet');
    await expect(other.getByTestId(`inbox-row-${finish.id}`)).toContainText('CUA HANG BA');
    await expect(other.getByTestId(`inbox-row-${finish.id}`)).toContainText('Screenshots · Vietcombank');
    await expect(other.getByTestId(`inbox-row-${finish.id}`)).not.toContainText('picture:VCB');
    // Undo in the inbox header opens the undo sheet while items are still waiting (closed here; the real undo runs on /import).
    await other.getByTestId('inbox-import-undo').click();
    await expect(other.getByTestId('undo-import-sheet')).toBeVisible();
    await expect(other.getByTestId('undo-import-sheet')).toContainText('Minh');
    await other.getByTestId('undo-import-cancel').click();
    await expect(other.getByTestId('undo-import-sheet')).toBeHidden();
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      // On phones the sheet stays open and advances to the next waiting item after each confirm.
      if (size.name === 'desktop' || i === 0) {
        await other.getByTestId(`inbox-row-${item.id}`).click();
      }
      if (item.id === finish.id) {
        const panel = size.name === 'phone' ? other.getByRole('dialog').last() : other.getByTestId('inbox-panel-confirm').locator('..').locator('..');
        await expect(panel).not.toContainText('Unnamed transaction');
        if (size.name === 'phone') await expect(panel).toContainText('CUA HANG BA');
      }
      await other.getByTestId('inbox-panel-category-chip').click();
      await other.getByRole('dialog').last().getByText('Food & drink', { exact: true }).click();
      const confirmed = other.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('confirm'));
      await other.getByTestId('inbox-panel-confirm').click();
      expect((await confirmed).ok()).toBe(true);
      await expect(other.getByTestId(`inbox-row-${item.id}`)).toHaveCount(0);
    }

    // Undo from /import once nothing is waiting any more: the entries go, and the friend owes again.
    await other.goto('/import');
    await other.getByText(/previous imports/i).click();
    await other.getByTestId(`import-check-menu-${checkId}`).click();
    await other.getByTestId(`import-undo-${checkId}`).click();
    await expect(other.getByTestId('undo-import-sheet')).toContainText('Minh');
    await shot(other, '5-undo');
    await other.getByTestId('undo-import-confirm').click();
    await expect(other.getByTestId('undo-import-sheet')).toBeHidden({ timeout: 60_000 });
    await expect(other.getByTestId(`import-history-${checkId}`)).toContainText('Undone');
    await expect.poll(() => money(other)).toEqual(before);

    // A second check, deleted: gone on both devices.
    await page.goto('/import/pictures');
    await chooseFiles(page, ['other']);
    await expect(heading).toHaveText('2 missing', { timeout: 120_000 });
    const otherId = new URL(page.url()).pathname.split('/').pop()!;
    await other.goto('/import');
    await other.getByText(/previous imports/i).click();
    await expect(other.getByTestId(`import-history-${otherId}`)).toBeVisible();
    await page.getByRole('button', { name: 'Delete this check' }).click();
    const deleted = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().endsWith(`/imports/bank/${otherId}/check`));
    await page.getByTestId('delete-check-confirm').click();
    expect((await deleted).ok()).toBe(true);
    for (const d of [page, other]) {
      await d.goto('/import');
      await d.getByText(/previous imports/i).click();
      // Lines it had moved to the inbox keep the import listed, without anything of the bank's.
      await expect(d.getByTestId(`import-history-${otherId}`).filter({ hasText: /\d missing/ })).toHaveCount(0);
      await d.goto(`/import/pictures/${otherId}`);
      await expect(d.getByText('The bank lines were removed.').first()).toBeVisible();
      await expect(d.getByText('TIEM MAU')).toHaveCount(0);
    }
    await shot(other, '6-deleted');

    expect([...first.errors, ...second.errors]).toEqual([]);
  } finally {
    await first.context.close();
    await second?.context.close();
  }
}

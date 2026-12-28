import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  CategoriesResponse,
  PersonalSummary,
  WalletDetailResponse,
  WalletDetailsResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

const getWallets = (sid: string) => call('/api/me/personal/wallets', as(sid));
const patchWallet = (id: string, sid: string, body: unknown) =>
  postJson(`/api/me/personal/wallets/${id}`, sid, body, 'PATCH');
const getCategories = (sid: string) => call('/api/me/personal/categories', as(sid));
const createEntry = (sid: string, body: unknown) =>
  postJson('/api/me/personal/transactions', sid, body);
const getSummary = (sid: string, query = '') =>
  call(`/api/me/personal/summary${query}`, as(sid));

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_transactions').run();
});

describe('GET /api/me/personal/summary — excluded wallets left out of totals', () => {
  it('excludes an excluded wallet from totalVnd and perCurrency while keeping it in /wallets, and includes it when switched off again', async () => {
    const sid = await memberSid('u-excl-total-vnd', 'ExclTotalVnd');
    await switchOn('u-excl-total-vnd');

    const normal = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Ví chính',
          startAmount: 5_000_000,
          startDate: '2026-11-01',
        }),
      )
    ).wallet;
    const excluded = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Ví riêng',
          startAmount: 2_000_000,
          startDate: '2026-11-01',
          excludeFromReports: true,
        }),
      )
    ).wallet;

    const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
    const food = cats.find((c) => c.type === 'expense')!;
    const salary = cats.find((c) => c.type === 'income')!;

    await createEntry(sid, {
      type: 'expense',
      walletId: normal.id,
      amount: 100_000,
      categoryId: food.id,
      date: '2026-11-10',
      note: 'Normal expense',
    });
    await createEntry(sid, {
      type: 'income',
      walletId: excluded.id,
      amount: 500_000,
      categoryId: salary.id,
      date: '2026-11-11',
      note: 'Excluded income',
    });

    // Wallet list still returns both wallets with their own balances.
    const listBefore = await json<WalletDetailsResponse>(await getWallets(sid));
    expect(listBefore.wallets.find((w) => w.id === normal.id)?.balance).toBe(4_900_000);
    expect(listBefore.wallets.find((w) => w.id === excluded.id)).toMatchObject({
      balance: 2_500_000,
      excludeFromReports: true,
    });

    // Summary leaves the excluded wallet out of totalVnd, perCurrency, and monthly spent/income.
    const summaryExcluded = await json<PersonalSummary>(await getSummary(sid, '?month=2026-11'));
    expect(summaryExcluded.totalVnd).toBe(4_900_000);
    expect(summaryExcluded.perCurrency).toEqual([{ currency: 'VND', balance: 4_900_000 }]);
    expect(summaryExcluded.spent).toEqual([{ currency: 'VND', amount: 100_000 }]);
    expect(summaryExcluded.income).toEqual([]);

    // Switch excludeFromReports back off -> wallet returns to totalVnd, perCurrency, and income.
    const patchRes = await patchWallet(excluded.id, sid, { excludeFromReports: false });
    expect(patchRes.status).toBe(200);

    const summaryIncluded = await json<PersonalSummary>(await getSummary(sid, '?month=2026-11'));
    expect(summaryIncluded.totalVnd).toBe(7_400_000);
    expect(summaryIncluded.perCurrency).toEqual([{ currency: 'VND', balance: 7_400_000 }]);
    expect(summaryIncluded.spent).toEqual([{ currency: 'VND', amount: 100_000 }]);
    expect(summaryIncluded.income).toEqual([{ currency: 'VND', amount: 500_000 }]);
  });

  it('leaves an excluded foreign wallet out of totalVnd, perCurrency, approximate, and unratedWalletIds, and restores it when switched off', async () => {
    const sid = await memberSid('u-excl-total-fx', 'ExclTotalFx');
    await switchOn('u-excl-total-fx');

    await addWallet(sid, {
      name: 'Ví chính',
      currency: 'VND',
      startAmount: 1_000_000,
      startDate: '2026-11-01',
    });
    const excludedUsd = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'USD ẩn',
          currency: 'USD',
          startAmount: 10_000,
          startCostVnd: 2_500_000,
          startDate: '2026-11-01',
          excludeFromReports: true,
        }),
      )
    ).wallet;

    const summaryExcluded = await json<PersonalSummary>(await getSummary(sid, '?month=2026-11'));
    expect(summaryExcluded.totalVnd).toBe(1_000_000);
    expect(summaryExcluded.approximate).toBe(false);
    expect(summaryExcluded.perCurrency).toEqual([{ currency: 'VND', balance: 1_000_000 }]);
    expect(summaryExcluded.unratedWalletIds).toEqual([]);

    const patchRes = await patchWallet(excludedUsd.id, sid, { excludeFromReports: false });
    expect(patchRes.status).toBe(200);

    const summaryIncluded = await json<PersonalSummary>(await getSummary(sid, '?month=2026-11'));
    expect(summaryIncluded.totalVnd).toBe(3_500_000);
    expect(summaryIncluded.approximate).toBe(true);
    expect(summaryIncluded.perCurrency).toEqual([
      { currency: 'VND', balance: 1_000_000 },
      { currency: 'USD', balance: 10_000 },
    ]);
  });
});

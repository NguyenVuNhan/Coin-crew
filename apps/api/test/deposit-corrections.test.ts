import { it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { addDaysUtc, vnDate, type ReportData, type TermDepositView, type WalletDetailResponse, type WalletDetailsResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';
import { runTermDeposits } from '../src/personal/termDepositJob';

const base = '/api/me/personal';
const today = vnDate(new Date());
const startDate = addDaysUtc(today, -10);
const future = addDaysUtc(today, 90);
const historical = { startDate, endDate: today, amount: 3_650_000, rateBps: 1000 };
async function setup() {
  const sid = await memberSid('edit-owner');
  await switchOn('edit-owner');
  const headers = { Cookie: 'sid=' + sid };
  const wallet = async (name: string, kind = 'saving') => {
    const res = await addWallet(sid, { name, kind, startAmount: 5_000_000, startDate: '2026-01-01' });
    expect(res.status).toBe(201);
    return (await json<WalletDetailResponse>(res)).wallet.id;
  };
  const walletId = await wallet('Reserve');
  const balance = async (id = walletId) =>
    (await json<WalletDetailsResponse>(await call(base + '/wallets', { headers }))).wallets.find(w => w.id === id)!.balance;
  const result = async (res: Response, status: number) => {
    const body = await json<{ deposit: TermDepositView }>(res);
    expect(res.status, JSON.stringify(body)).toBe(status);
    return body.deposit;
  };
  const create = async (extra = {}) =>
    result(await postJson(base + '/deposits', sid, { walletId, ...historical, ...extra }), 201);
  const patch = (id: string, extra: object) => postJson(base + '/deposits/' + id, sid, extra, 'PATCH');
  const edit = async (id: string, extra: object) => result(await patch(id, extra), 200);
  const remove = (path: string) => call(base + path, { headers, method: 'DELETE' });
  /** Deletes the interest alone, as the app allowed before a saving's parts were kept together. */
  const removeInterest = async (d: TermDepositView) => {
    const link = (id: string | null) => env.DB.prepare('UPDATE personal_term_deposits SET interest_tx_id = ? WHERE id = ?')
      .bind(id, d.id).run();
    await link(null);
    const res = await remove('/transactions/' + d.interestTxId);
    await link(d.interestTxId);
    return res;
  };
  return { sid, create, wallet, walletId, balance, patch, edit, remove, removeInterest };
}

const returns = async (id: string) => (await env.DB.prepare(
  'SELECT id, external_ref, wallet_id, amount, date, exclude_from_reports FROM personal_transactions WHERE external_ref LIKE ? ORDER BY amount DESC',
).bind('deposit:' + id + ':%').all()).results;

it('corrects one return in place including wallet, date and report flags, handles zero and deletes cleanly', async () => {
  const { wallet, edit, balance, create, remove } = await setup();
  const to = await wallet('Reserve B');
  const d = await create();
  expect(await balance()).toBe(5_010_000);
  const endDate = addDaysUtc(today, -1);
  const changed = await edit(d.id, {
    walletId: to, amount: 7_300_000, rateBps: 500, startDate: addDaysUtc(today, -6), endDate,
    note: 'Corrected', tags: ['bank'],
  });
  expect(changed).toMatchObject({ status: 'matured', interest: 5000, note: 'Corrected', tags: ['bank'] });
  expect(await returns(d.id)).toEqual([
    { id: d.principalTxId, wallet_id: to, external_ref: 'deposit:' + d.id + ':principal',
      amount: 7_300_000, date: endDate, exclude_from_reports: 1 },
    { id: d.interestTxId, wallet_id: to, external_ref: 'deposit:' + d.id + ':interest',
      amount: 5000, date: endDate, exclude_from_reports: 0 },
  ]);
  expect(await balance()).toBe(5_000_000);
  expect(await balance(to)).toBe(5_005_000);
  expect((await edit(d.id, { rateBps: 0 })).interestTxId).toBeNull();
  expect(await balance(to)).toBe(5_000_000);
  expect(await returns(d.id)).toHaveLength(1);
  await edit(d.id, { rateBps: 1000 });
  expect(await returns(d.id)).toHaveLength(2);
  expect(await balance(to)).toBe(5_010_000);
  expect((await remove('/deposits/' + d.id)).status).toBe(204);
  expect(await returns(d.id)).toEqual([]);
  expect(await balance(to)).toBe(5_000_000);
});

it('takes back a spent return, records sync deletions, leaves the renewal alone and matures only once', async () => {
  const { create, edit, balance, patch } = await setup();
  const d = await create();
  await create({ amount: 5_010_000, endDate: addDaysUtc(future, 10) });
  expect(await balance()).toBe(0);
  const input = { requestId: 'reopen', endDate: future };
  const active = await edit(d.id, input);
  expect(active).toMatchObject({ status: 'active', principalTxId: null, interestTxId: null });
  expect(await edit(d.id, input)).toEqual(active);
  expect(await returns(d.id)).toEqual([]);
  expect(await balance()).toBe(-3_660_000);
  expect((await env.DB.prepare('SELECT count(*) AS n FROM personal_sync_deletions WHERE transaction_id IN (?, ?)')
    .bind(d.principalTxId, d.interestTxId).first('n'))).toBe(2);
  const due = { requestId: 'pay', endDate: today };
  await Promise.all([edit(d.id, due), edit(d.id, due)]);
  await runTermDeposits(env, new Date());
  expect(await balance()).toBe(0);
  expect(await returns(d.id)).toHaveLength(2);
  expect((await patch(d.id, { ...due, rateBps: 0 })).status).toBe(409);
});

it('updates both transfer legs and checks new funding without blocking reversal of an old return', async () => {
  const { create, edit, wallet, balance, patch } = await setup();
  const bank = await wallet('Bank', 'everyday');
  const other = await wallet('Other');
  const d = await create({ cashWalletId: bank });
  expect(await balance(bank)).toBe(1_350_000);
  expect(await balance()).toBe(8_660_000);
  expect((await patch(d.id, { amount: 6_000_000 })).status).toBe(422);
  expect((await patch(d.id, { walletId: bank })).status).toBe(422);
  await edit(d.id, { walletId: other, amount: 3_285_000 });
  expect(await balance()).toBe(5_000_000);
  expect(await balance(bank)).toBe(1_715_000);
  expect(await balance(other)).toBe(8_294_000);
  await edit(d.id, { cashWalletId: null, endDate: future });
  expect(await balance(bank)).toBe(5_000_000);
  expect(await balance(other)).toBe(1_715_000);
});

it.each(['moved', 'deleted'])('preserves %s interest while allowing note edits', async (action) => {
  const { create, edit, patch, balance, removeInterest } = await setup();
  const d = await create();
  expect(await balance()).toBe(5_010_000);
  if (action === 'deleted') expect((await removeInterest(d)).status).toBe(200);
  else await env.DB.prepare('UPDATE personal_transactions SET date = ? WHERE id = ?')
    .bind(addDaysUtc(today, -2), d.interestTxId).run();
  expect((await patch(d.id, { endDate: future })).status).toBe(409);
  expect((await edit(d.id, { note: 'Kept' })).interest).toBe(action === 'deleted' ? 0 : 10_000);
  expect(await balance()).toBe(action === 'deleted' ? 5_000_000 : 5_010_000);
});

it('retains an early close and its actual interest, and guards the actual date', async () => {
  const { create, edit, patch, balance, sid } = await setup();
  const d = await create({ endDate: future });
  const date = addDaysUtc(today, -3);
  expect((await postJson(base + '/deposits/' + d.id + '/close', sid, { date, interest: 11 })).status).toBe(200);
  expect(await balance()).toBe(5_000_011);
  expect((await patch(d.id, { endDate: date })).status).toBe(422);
  expect(await edit(d.id, { rateBps: 100, amount: 4_000_000 })).toMatchObject({ status: 'closed_early', interest: 11 });
  expect(await returns(d.id)).toMatchObject([{ amount: 4_000_000, date }, { amount: 11, date }]);
  expect(await balance()).toBe(5_000_011);
});

it('refuses stale edits after the hourly job and keeps one payout', async () => {
  const { create, balance, patch } = await setup();
  const d = await create({ endDate: addDaysUtc(today, 1) });
  expect(await balance()).toBe(1_350_000);
  await runTermDeposits(env, new Date(addDaysUtc(today, 1) + 'T01:00:00Z'));
  expect((await patch(d.id, { expectedUpdatedAt: d.updatedAt, endDate: future })).status).toBe(409);
  expect(await returns(d.id)).toHaveLength(2);
  expect(await balance()).toBe(5_011_000);
});

it('keeps an archived wallet but will not move another deposit into it', async () => {
  const { create, wallet, balance, patch, edit, sid } = await setup();
  const old = await wallet('Retired');
  const d = await create({ walletId: old });
  expect(await balance(old)).toBe(5_010_000);
  expect((await postJson(base + '/wallets/' + old, sid, { archived: true }, 'PATCH')).status).toBe(200);
  expect((await edit(d.id, { note: 'Kept' })).note).toBe('Kept');
  const other = await create();
  expect((await patch(other.id, { walletId: old })).status).toBe(422);
  expect(await balance(old)).toBe(5_010_000);
  expect(await balance()).toBe(5_010_000);
});

it('keeps only one correction from two devices using the same original version', async () => {
  const { create, balance, patch } = await setup();
  const d = await create();
  expect(await balance()).toBe(5_010_000);
  const results = await Promise.all([500, 600].map(rateBps => patch(d.id, { rateBps, expectedUpdatedAt: d.updatedAt })));
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect(await returns(d.id)).toHaveLength(2);
  expect(await balance()).toBe(results[0]!.ok ? 5_005_000 : 5_006_000);
});

it('cannot double a payout when a correction races hourly maturity', async () => {
  const { create, balance, patch } = await setup();
  const d = await create({ endDate: addDaysUtc(today, 1) });
  expect(await balance()).toBe(1_350_000);
  const [res] = await Promise.all([
    patch(d.id, { expectedUpdatedAt: d.updatedAt, endDate: today }),
    runTermDeposits(env, new Date(addDaysUtc(today, 1) + 'T01:00:00Z')),
  ]);
  expect([200, 409]).toContain(res.status);
  expect(await returns(d.id)).toHaveLength(2);
  expect(await balance()).toBe(res.ok ? 5_010_000 : 5_011_000);
});

it('reports only corrected interest in the right month and none after reopening', async () => {
  const { create, edit, balance, sid } = await setup();
  const income = async (month: string) => {
    const report = await json<ReportData>(await call(base + '/report?mode=month&month=' + month + '&today=' + today,
      { headers: { Cookie: 'sid=' + sid } }));
    expect(report.spendingByCategory).toEqual([]);
    return report.incomeByCategory.map(row => row.amount);
  };
  const d = await create({ startDate: '2026-06-01', endDate: '2026-06-11' });
  expect(await balance()).toBe(5_010_000);
  expect(await income('2026-06')).toEqual([10_000]);
  await edit(d.id, { endDate: '2026-07-01' });
  expect(await income('2026-06')).toEqual([]);
  expect(await income('2026-07')).toEqual([30_000]);
  expect(await balance()).toBe(5_030_000);
  await edit(d.id, { endDate: future });
  expect(await income('2026-07')).toEqual([]);
  expect(await balance()).toBe(1_350_000);
});

it('restoring manually deleted interest restores its reference so the deposit can be corrected', async () => {
  const { create, edit, balance, sid, removeInterest } = await setup();
  const d = await create();
  const deleted = await json<{ entries: unknown[] }>(await removeInterest(d));
  expect(await balance()).toBe(5_000_000);
  expect((await postJson(base + '/transactions/restore', sid, deleted)).status).toBe(200);
  expect(await returns(d.id)).toHaveLength(2);
  expect(await balance()).toBe(5_010_000);
  await edit(d.id, { endDate: future });
  expect(await balance()).toBe(1_350_000);
});

it('keeps hand-written interest details on corrections and guards against removing them', async () => {
  const { create, balance, sid, walletId, edit, patch } = await setup();
  const d = await create();
  expect(await balance()).toBe(5_010_000);
  expect((await postJson(base + '/transactions/' + d.interestTxId, sid, {
    walletId, type: 'income', date: today, categoryId: 'edit-owner:interest', amount: 10_000,
    note: 'Reviewed', tags: ['bank'],
  }, 'PATCH')).status).toBe(200);
  await edit(d.id, { rateBps: 500 });
  expect(await balance()).toBe(5_005_000);
  expect((await patch(d.id, { rateBps: 0 })).status).toBe(409);
  expect((await patch(d.id, { endDate: future })).status).toBe(409);
  expect(await env.DB.prepare('SELECT note FROM personal_transactions WHERE id = ?')
    .bind(d.interestTxId).first('note')).toBe('Reviewed');
  expect(await balance()).toBe(5_005_000);
});

it('does not fund a larger reopened deposit with the return it takes back', async () => {
  const { create, balance, patch, edit } = await setup();
  const d = await create();
  expect(await balance()).toBe(5_010_000);
  // Without the 3,660,000 return there is 1,350,000 left to add.
  expect((await patch(d.id, { endDate: future, amount: 3_650_000 + 1_350_001 })).status).toBe(422);
  expect(await balance()).toBe(5_010_000);
  await edit(d.id, { endDate: future, amount: 3_650_000 + 1_350_000 });
  expect(await balance()).toBe(0);
});

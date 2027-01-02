import { it, expect, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { addDaysUtc, vnDate, type EntryView, type ListResponse, type ReportData, type SyncResponse, type TermDepositView, type WalletDetailResponse, type WalletDetailsResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const today = vnDate(new Date());
const startDate = addDaysUtc(today, -10);
const USER = 'row-owner';
const interestCategory = USER + ':interest';

async function setup() {
  const sid = await memberSid(USER);
  await switchOn(USER);
  const headers = { Cookie: 'sid=' + sid };
  const wallet = async (name: string, kind = 'saving') => {
    const res = await addWallet(sid, { name, kind, startAmount: 5_000_000, startDate: '2026-01-01' });
    return (await json<WalletDetailResponse>(res)).wallet.id;
  };
  const walletId = await wallet('Reserve');
  const balance = async (id = walletId) =>
    (await json<WalletDetailsResponse>(await call(base + '/wallets', { headers }))).wallets.find(w => w.id === id)!.balance;
  // 3,650,000 at 10% for 10 days: 10,000 interest.
  const create = async (extra = {}) => (await json<{ deposit: TermDepositView }>(
    await postJson(base + '/deposits', sid, { walletId, startDate, endDate: today, amount: 3_650_000, rateBps: 1000, ...extra }))).deposit;
  const edit = async (id: string, extra: object) => {
    const res = await postJson(base + '/deposits/' + id, sid, extra, 'PATCH');
    const body = await json<{ deposit: TermDepositView }>(res);
    expect(res.status, JSON.stringify(body)).toBe(200);
    return body.deposit;
  };
  const view = async (id: string) => (await json<{ deposits: TermDepositView[] }>(
    await call(base + '/deposits?status=all', { headers }))).deposits.find(d => d.id === id)!;
  const list = async (query = '') => (await json<ListResponse>(
    await call(base + '/transactions?from=' + startDate + '&to=' + today + query, { headers }))).rows
    .flatMap(r => (r.kind === 'entry' ? [r.entry] : []));
  const entry = async (id: string) => (await json<{ entry: EntryView }>(await call(base + '/transactions/' + id, { headers }))).entry;
  const editEntry = (id: string, extra: object) => postJson(base + '/transactions/' + id, sid,
    { walletId, type: 'income', date: today, categoryId: interestCategory, amount: 10_000, ...extra }, 'PATCH');
  const remove = (id: string) => call(base + '/transactions/' + id, { headers, method: 'DELETE' });
  return { sid, headers, wallet, walletId, balance, create, edit, view, list, entry, editEntry, remove };
}

const parts = (rows: EntryView[]) => rows.map(e => e.deposit?.part ?? e.type).sort();

it('marks a saving’s three rows in the list, the entry and the sync copy', async () => {
  const { create, list, entry, headers } = await setup();
  const d = await create();
  const rows = await list();
  const marks = Object.fromEntries(rows.map(e => [e.id, e.deposit]));
  expect(marks[d.depositTxId]).toEqual({ part: 'opening' });
  expect(marks[d.principalTxId!]).toEqual({ part: 'principal', id: d.id });
  expect(marks[d.interestTxId!]).toEqual({ part: 'interest', id: d.id });
  expect((await entry(d.interestTxId!)).deposit).toEqual({ part: 'interest', id: d.id });
  const sync = await json<SyncResponse>(await call(base + '/sync', { headers }));
  expect(sync.depositMarks).toBe(true);
  expect(Object.fromEntries(sync.entries.map(e => [e.id, e.deposit]))).toEqual(marks);
});

it('recovers an unmarked interest in all reads', async () => {
  const { create, list, entry, headers } = await setup();
  const d = await create();
  await env.DB.prepare('UPDATE personal_transactions SET external_ref = NULL WHERE id = ?').bind(d.interestTxId).run();
  const sync = await json<SyncResponse>(await call(base + '/sync', { headers }));
  for (const rows of [await list(), [await entry(d.interestTxId!)], sync.entries]) {
    expect(rows.find(e => e.id === d.interestTxId)?.deposit).toEqual({ id: d.id, part: 'interest' });
  }
});

it('describes the actual return locations and missing parts', async () => {
  const { create, view, wallet } = await setup();
  const d = await create();
  const other = await wallet('Other');
  await env.DB.prepare('UPDATE personal_transactions SET wallet_id = ?, date = ? WHERE id = ?').bind(other, startDate, d.interestTxId).run();
  expect((await view(d.id)).returnParts).toMatchObject({
    principal: { walletId: d.walletId, date: today, currency: 'VND' },
    interest: { walletId: other, date: startDate, currency: 'VND' },
  });
  await env.DB.prepare("UPDATE personal_wallets SET currency = 'USD' WHERE id = ?").bind(other).run();
  expect(await view(d.id)).toMatchObject({
    returnParts: { interest: { currency: 'USD', amount: 10_000 } }, returnAmount: d.amount,
  });
  await env.DB.prepare('DELETE FROM personal_transactions WHERE id = ?').bind(d.interestTxId).run();
  expect((await view(d.id)).returnParts?.interest).toBeNull();
});

it('completes a recent pair across the SQL cutoff', async () => {
  const { create, headers } = await setup();
  const d = await create();
  await create();
  await env.DB.prepare("UPDATE personal_transactions SET created_at = CASE WHEN id = ? THEN '9999' ELSE '0000' END WHERE id IN (?, ?)").bind(d.interestTxId, d.interestTxId, d.principalTxId).run();
  const recent = await json<ListResponse>(await call(base + '/transactions?recent=1', { headers }));
  expect(recent.rows.flatMap(r => r.kind === 'entry' ? [r.entry.id] : [])).toEqual([d.principalTxId, d.interestTxId]);
});

it('leaves own money out of income and spending, and shows it under transfers', async () => {
  const { create, list } = await setup();
  await create();
  expect(parts(await list('&type=expense'))).toEqual([]);
  expect(parts(await list('&type=income'))).toEqual(['interest']);
  expect(parts(await list('&type=transfer'))).toEqual(['opening', 'principal']);
});

it('counts the two returned parts as one of the newest rows', async () => {
  const { create, headers } = await setup();
  const d = await create();
  // Rows written together are tied; make the first payment the older one.
  await env.DB.prepare("UPDATE personal_transactions SET created_at = '2000-01-01T00:00:00Z' WHERE id = ?")
    .bind(d.depositTxId).run();
  const recent = await json<ListResponse>(await call(base + '/transactions?recent=1', { headers }));
  expect(parts(recent.rows.flatMap(r => (r.kind === 'entry' ? [r.entry] : [])))).toEqual(['interest', 'principal']);
});

it('keeps an interest corrected on its entry through edits that do not change amount, rate or dates', async () => {
  const { create, edit, view, editEntry, balance, wallet, headers } = await setup();
  const d = await create();
  expect(await balance()).toBe(5_010_000);
  expect((await editEntry(d.interestTxId!, { amount: 12_345 })).status).toBe(200);
  expect(await view(d.id)).toMatchObject({ interest: 12_345, returnAmount: 3_662_345, returnChanged: false });
  expect(await balance()).toBe(5_012_345);
  const report = await json<ReportData>(await call(base + '/report?mode=month&month=' + today.slice(0, 7) + '&today=' + today, { headers }));
  expect(report.incomeByCategory.map(r => r.amount)).toEqual([12_345]);

  const bank = await wallet('Bank', 'everyday');
  expect(await edit(d.id, { note: 'Kept', tags: ['bank'], cashWalletId: bank })).toMatchObject({ interest: 12_345 });
  // Moving the saving to another wallet takes the corrected interest along.
  const other = await wallet('Other');
  expect(await edit(d.id, { walletId: other })).toMatchObject({ interest: 12_345 });
  expect(await view(d.id)).toMatchObject({ interest: 12_345, returnChanged: false });
  expect(await balance(other)).toBe(5_000_000 + 3_650_000 + 12_345);

  expect(await edit(d.id, { expectedInterest: 12_345, rateBps: 2000 })).toMatchObject({ interest: 20_000 });
  expect(await view(d.id)).toMatchObject({ interest: 20_000, returnChanged: false });
});

it('rejects a stale terms edit after a separate interest correction', async () => {
  const { create, editEntry, view, sid, balance } = await setup();
  const d = await create();
  expect((await editEntry(d.interestTxId!, { amount: 777 })).status).toBe(200);
  const stale = await postJson(base + '/deposits/' + d.id, sid,
    { expectedUpdatedAt: d.updatedAt, rateBps: 500 }, 'PATCH');
  expect(stale.status).toBe(409);
  const fresh = await view(d.id);
  expect(fresh.interest).toBe(777);
  expect(await balance()).toBe(5_000_777);
  for (const expectedInterest of [undefined, 778]) {
    expect((await postJson(base + '/deposits/' + d.id, sid,
      { expectedUpdatedAt: fresh.updatedAt, expectedInterest, rateBps: 500 }, 'PATCH')).status).toBe(409);
    expect(await view(d.id)).toEqual(fresh);
  }
  expect((await postJson(base + '/deposits/' + d.id, sid,
    { expectedUpdatedAt: fresh.updatedAt, expectedInterest: 777, rateBps: 500 }, 'PATCH')).status).toBe(200);
  expect(await balance()).toBe(5_005_000);
});

it('cannot turn interest into spending by moving it to an everyday wallet', async () => {
  const { create, editEntry, wallet, balance, view } = await setup();
  const d = await create();
  const other = await wallet('Cash', 'everyday');
  expect((await editEntry(d.interestTxId!, {
    type: 'expense', walletId: other, categoryId: USER + ':food',
  })).status).toBe(409);
  expect(await view(d.id)).toMatchObject({ interest: 10_000, returnChanged: false });
  expect(await balance()).toBe(5_010_000);
  expect(await balance(other)).toBe(5_000_000);
});

it('cannot schedule a saving’s postings as standalone recurring entries', async () => {
  const { create, sid } = await setup();
  const d = await create();
  for (const id of [d.interestTxId, d.principalTxId, d.depositTxId]) {
    expect((await postJson(base + '/recurring/rules/from/' + id, sid, {})).status).toBe(409);
  }
});

it('does not delete one part on its own', async () => {
  const { create, editEntry, remove, view } = await setup();
  const d = await create();
  expect((await remove(d.interestTxId!)).status).toBe(409);
  expect((await remove(d.principalTxId!)).status).toBe(409);
  expect((await editEntry(d.interestTxId!, { note: 'Bank paid this', tags: ['bank'] })).status).toBe(200);
  expect((await view(d.id)).returnChanged).toBe(false);
});

it('shows both parts on their own once the interest is moved by hand', async () => {
  const { create, editEntry, view, list } = await setup();
  const d = await create();
  expect((await editEntry(d.interestTxId!, { date: addDaysUtc(today, -2) })).status).toBe(200);
  expect((await view(d.id)).returnChanged).toBe(true);
  expect(parts(await list())).toEqual(['interest', 'opening', 'principal']);
});

const activity = async () => (await env.DB.prepare(
  "SELECT details_json FROM personal_activity WHERE user_id = ? AND action = 'entry_deleted' AND origin = 'deposit'",
).bind(USER).all<{ details_json: string }>()).results;

it('records the return it takes back when a saving is reopened', async () => {
  const { create, edit } = await setup();
  const d = await create();
  await edit(d.id, { endDate: addDaysUtc(today, 90) });
  const rows = await activity();
  expect(rows).toHaveLength(1);
  expect(rows[0]!.details_json).toContain(d.principalTxId!);
  expect(rows[0]!.details_json).toContain(d.interestTxId!);
});

it('is not locked by an interest restored without its reference, and gives it back', async () => {
  const { create, edit, view } = await setup();
  const d = await create();
  await env.DB.prepare('UPDATE personal_transactions SET external_ref = NULL WHERE id = ?').bind(d.interestTxId).run();
  expect((await view(d.id)).returnChanged).toBe(false);
  await edit(d.id, { rateBps: 2000 });
  expect(await env.DB.prepare('SELECT external_ref FROM personal_transactions WHERE id = ?')
    .bind(d.interestTxId).first('external_ref')).toBe('deposit:' + d.id + ':interest');
});

it('links a new saving’s tags in one statement', async () => {
  const { create } = await setup();
  const spy = vi.spyOn(env.DB, 'prepare');
  const d = await create({ tags: ['a', 'b', 'c'] });
  expect(spy.mock.calls.filter(([query]) => /insert into "?personal_transaction_tags/i.test(query))).toHaveLength(1);
  expect(d.tags).toEqual(['a', 'b', 'c']);
  spy.mockRestore();
});

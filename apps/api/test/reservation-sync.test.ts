import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { getDb } from '@cc/api-db/client';
import { accountMergeRequests } from '@cc/api-db/schema';
import type { EntriesResponse, ListResponse, ManualLoanResponse, PersonalSummary, SyncResponse } from '@cc/core';
import { mergeUsers } from '../src/auth/mergeUsers';
import { purgeDeletedUsers } from '../src/auth/purgeUsers';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const date = '2026-12-20';
const M = 1_000_000;

async function book(owner: string, interest = 5 * M) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  await seedLegacyStarters(owner);
  const walletResponse = await addWallet(sid, { name: 'Cash', startAmount: 60 * M, startDate: date });
  expect(walletResponse.status).toBe(201);
  const { wallet } = await json<{ wallet: { id: string } }>(walletResponse);
  const read = async <T>(path: string) => {
    const response = await call(`${base}/${path}`, { headers: { Cookie: `sid=${sid}` } });
    expect(response.status).toBe(200);
    return json<T>(response);
  };
  const write = (path: string, body: unknown, method?: Parameters<typeof postJson>[3]) =>
    postJson(`${base}/${path}`, sid, body, method);
  const loanResponse = await write('loans/manual', {
    name: 'Home', requestId: 'loan', openingDate: '2026-12-01', openingPrincipal: 100 * M, monthlyTarget: 0,
    rows: [{ type: 'annual', date, principal: 20 * M, interest }],
  });
  expect(loanResponse.status).toBe(201);
  const { loan, schedule } = await json<ManualLoanResponse>(loanResponse);
  expect((await write(`reservations/${loan.reservationId}/movements`, {
    kind: 'reserve', requestId: 'reserve', amount: 40 * M, walletId: wallet.id, date,
  })).status).toBe(200);
  const expense = {
    type: 'expense', walletId: wallet.id, categoryId: `${owner}:food`,
    amount: 20 * M + interest, date, excludeFromReports: interest > 0,
  };
  const create = await write('transactions', {
    ...expense, requestId: 'payment', loanAllocation: {
      loanId: loan.id, dueId: schedule.rows[0]!.id, principal: 20 * M, interest, fee: 0,
      reservedAmount: expense.amount, revision: 0,
    },
  });
  expect(create.status, await create.clone().text()).toBe(201);
  const { entries: [entry] } = await json<EntriesResponse>(create);
  return { read, write, entry: entry! };
}

const ledgerTables = [
  'personal_reservations', 'personal_reservation_holdings', 'personal_reservation_movements',
  'personal_loan_settings', 'personal_loan_obligations', 'personal_loan_payment_allocations',
  'personal_loan_principal_anchors', 'personal_write_receipts', 'personal_transactions',
];

async function ledgerCounts(owner: string) {
  const counts = await Promise.all(ledgerTables.map((table) =>
    env.DB.prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE user_id = ?`)
      .bind(owner).first<number>('total')));
  return Object.fromEntries(ledgerTables.map((table, index) => [table, counts[index]]));
}

it('syncs only the current owner’s payment components and preserves the wallet debit', async () => {
  const owner = await book('sync-payment');
  const other = await book('sync-other', 0);
  const reset = await owner.read<SyncResponse>('sync?groups=show');
  expect(reset.entries).toEqual([expect.objectContaining({ id: owner.entry.id, amount: 25 * M, reportAmount: 5 * M })]);
  expect((await other.read<SyncResponse>('sync?groups=show')).entries).toEqual([
    expect.objectContaining({ id: other.entry.id, amount: 20 * M, reportAmount: 0, excludeFromReports: false }),
  ]);
  expect((await other.read<ListResponse>('transactions?month=2026-12')).totals).toEqual([]);

  for (const groups of ['hide', 'show']) {
    const list = await owner.read<ListResponse>(`transactions?month=2026-12&groups=${groups}`);
    expect(list.rows).toEqual([{ kind: 'entry', entry: expect.objectContaining({
      id: owner.entry.id, amount: 25 * M, reportAmount: 5 * M,
    }) }]);
    expect(list.totals).toEqual([{ currency: 'VND', spent: 5 * M, income: 0 }]);
  }
  expect(await owner.read<PersonalSummary>('summary?month=2026-12')).toMatchObject({
    totalVnd: 35 * M, spent: [{ currency: 'VND', amount: 5 * M }],
  });

  const remove = await owner.write(`transactions/${owner.entry.id}`, { requestId: 'remove' }, 'DELETE');
  expect(remove.status).toBe(200);
  const deltaQuery = `sync?groups=show&epoch=${reset.epoch}&since=${reset.version}`;
  expect(await owner.read<SyncResponse>(deltaQuery)).toMatchObject({ entries: [], removedIds: [owner.entry.id] });
  expect(await other.read<SyncResponse>(deltaQuery)).toMatchObject({ removedIds: [] });
});

it('purges the due owner’s restricted ledger dependencies and preserves the other owner', async () => {
  await book('purge-ledger');
  await book('keep-ledger');
  const keep = await ledgerCounts('keep-ledger');
  expect(Object.values(keep).every((count) => typeof count === 'number' && count > 0)).toBe(true);
  await env.DB.prepare('UPDATE users SET delete_after = ? WHERE id = ?').bind(date, 'purge-ledger').run();

  await purgeDeletedUsers(env as unknown as Parameters<typeof purgeDeletedUsers>[0], new Date(date));

  expect(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind('purge-ledger').first()).toBeNull();
  expect(Object.values(await ledgerCounts('purge-ledger'))).toEqual(ledgerTables.map(() => 0));
  expect(await ledgerCounts('keep-ledger')).toEqual(keep);
});

it('cleans up the absorbed Book on merge and resets only the surviving Book', async () => {
  const survivor = await book('merge-survivor');
  await book('merge-absorbed');
  const keep = await ledgerCounts('merge-survivor');
  const prior = await survivor.read<SyncResponse>('sync?groups=show');
  await env.DB.prepare(
    'INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(
    'loan-merge', 'merge-survivor', 'merge-absorbed', 'google', 'g-merge-absorbed', 'pending', date, '2099-01-01',
  ).run();
  const db = getDb(env);
  const request = await db.select().from(accountMergeRequests).where(eq(accountMergeRequests.id, 'loan-merge')).get();

  await mergeUsers(db, request!, 'dev');

  expect(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind('merge-absorbed').first()).toBeNull();
  expect(Object.values(await ledgerCounts('merge-absorbed'))).toEqual(ledgerTables.map(() => 0));
  expect(await ledgerCounts('merge-survivor')).toEqual(keep);
  const sync = await survivor.read<SyncResponse>(`sync?groups=show&epoch=${prior.epoch}&since=${prior.version}`);
  expect(sync.epoch).not.toBe(prior.epoch);
  expect(sync).toMatchObject({ status: 'reset', entries: [{ id: survivor.entry.id, reportAmount: 5 * M }], removedIds: [] });
});

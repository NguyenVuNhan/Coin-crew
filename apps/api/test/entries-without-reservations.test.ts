import { env } from 'cloudflare:test';
import { sha256Hex } from '@cc/api-util/ids';
import { parseEntryInput } from '../src/personal/entryInput';
import { applyRule } from '../src/personal/recurringApply';
import { eq } from 'drizzle-orm';
import * as guards from '../src/personal/writeGuards';
import { expect, it, vi } from 'vitest';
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

async function seedCash(owner: string, walletId: string) {
  const purpose = crypto.randomUUID();
  const holding = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO personal_reservations (id, user_id, name, created_at, updated_at)
      VALUES (?, ?, 'Legacy', ?, ?)`).bind(purpose, owner, date, date),
    env.DB.prepare(`INSERT INTO personal_reservation_holdings (id, user_id, reservation_id, wallet_id, kind, created_at)
      VALUES (?, ?, ?, ?, 'cash', ?)`).bind(holding, owner, purpose, walletId, date),
    env.DB.prepare(`INSERT INTO personal_reservation_movements
      (id, user_id, reservation_id, to_holding_id, kind, amount, date, created_at)
      VALUES (?, ?, ?, ?, 'contribution', ?, ?, ?)`).bind(crypto.randomUUID(), owner, purpose, holding, 40 * M, date, date),
  ]);
  return purpose;
}

async function setup(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  await seedLegacyStarters(owner);
  const wallet = async (name: string, startAmount = 0, kind = 'everyday') => {
    const response = await addWallet(sid, { name, startAmount, startDate: date, kind });
    expect(response.status).toBe(201);
    return (await json<{ wallet: { id: string } }>(response)).wallet.id;
  };
  const walletId = await wallet('Cash', 50 * M);
  const purpose = await seedCash(owner, walletId);
  const expense = { type: 'expense', walletId, categoryId: `${owner}:food`, amount: 45 * M, date };
  const create = (input: unknown) => postJson(`${base}/transactions`, sid, input);
  return { wallet, walletId, purpose, expense, create, sid };
}

it.each(['expense', 'transfer', 'buy'])('spending past the old reserved amount works for %s', async (type) => {
  const { wallet, walletId, expense, create, sid } = await setup(`spend-${type}`);
  if (type === 'buy') {
    const { asset } = await json<{ asset: { id: string } }>(await postJson(`${base}/assets`, sid, {
      name: 'Gold', unit: 'g', groupName: 'Gold', decimals: 2,
    }));
    expect((await create({
      type, walletId: await wallet('Investments', 0, 'investment'), cashWalletId: walletId,
      assetId: asset.id, quantity: 100, amount: expense.amount, date,
    })).status).toBe(201);
  } else {
    expect((await create(type === 'expense' ? expense : {
      type, fromWalletId: walletId, toWalletId: await wallet('Destination'), amountSent: expense.amount, date,
    })).status).toBe(201);
  }
});

it.each(['expense', 'transfer', 'payment'])('old reservation fields are ignored for %s', async (type) => {
  const owner = `old-${type}`;
  const { wallet, walletId, purpose, expense, create, sid } = await setup(owner);
  const lots = [{ reservationId: purpose, amount: 40 * M }];
  if (type === 'payment') {
    const { loan, schedule } = await json<ManualLoanResponse>(await postJson(`${base}/loans/manual`, sid, {
      name: 'Home', requestId: 'loan', openingDate: '2026-12-01', openingPrincipal: 100 * M, monthlyTarget: 0,
      rows: [{ type: 'annual', date, principal: expense.amount, interest: 0 }],
    }));
    expect((await create({ ...expense, requestId: 'pay', loanAllocation: {
      loanId: loan.id, dueId: schedule.rows[0]!.id, principal: expense.amount, interest: 0, fee: 0,
      reservedAmount: 40 * M, revision: 0,
    } })).status).toBe(201);
  } else {
    expect((await create(type === 'expense' ? { ...expense, reservationReleases: lots } : {
      type, fromWalletId: walletId, toWalletId: await wallet('Destination'), amountSent: expense.amount,
      date, reservationTransfers: lots,
    })).status).toBe(201);
  }
  expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM personal_reservation_movements WHERE user_id = ?')
    .bind(owner).first('n')).toBe(1);
});

it('a retry sent before the update still matches', async () => {
  const owner = 'old-retry';
  const { expense, create } = await setup(owner);
  const body = { ...expense, requestId: 'retry' };
  const input = parseEntryInput(body, true);
  const fingerprint = await sha256Hex(JSON.stringify(['entry', 'create', input, {}]));
  const stored = [{ ...expense, id: crypto.randomUUID() }];
  await env.DB.prepare(`INSERT INTO personal_write_receipts (user_id, request_id, fingerprint, result_json, created_at)
    VALUES (?, ?, ?, ?, ?)`).bind(owner, body.requestId, fingerprint, JSON.stringify(stored), date).run();
  const response = await create(body);
  expect(response.status).toBe(201);
  expect(await json(response)).toEqual({ entries: stored });
});

it('two edits from the same version refuse the second and keep the first balance', async () => {
  const owner = 'stale-edit';
  const { expense, create, sid } = await setup(owner);
  const { entries: [entry] } = await json<EntriesResponse>(await create({ ...expense, amount: M }));
  const version = await guards.personalWriteVersion(getDb(env), owner);
  const edit = (amount: number) => postJson(`${base}/transactions/${entry!.id}`, sid, { ...expense, amount }, 'PATCH');
  expect((await edit(2 * M)).status).toBe(200);
  const stale = vi.spyOn(guards, 'personalWriteVersion').mockResolvedValueOnce(version);
  try {
    expect((await edit(3 * M)).status).toBe(409);
  } finally {
    stale.mockRestore();
  }
  expect(await json(await call(`${base}/wallets`, { headers: { Cookie: `sid=${sid}` } })))
    .toMatchObject({ wallets: [{ balance: 48 * M }] });
});

async function seedRule(owner: string, walletId: string, categoryId: string, amount: number) {
  const id = `${owner}:rule`;
  const draft = { type: 'expense', walletId, categoryId, amount };
  const schedule = { unit: 'month', every: 1, monthDay: 20, startDate: date, end: { kind: 'never' } };
  await env.DB.prepare(`
    INSERT INTO personal_recurring_rules
      (id, user_id, type, draft, schedule, next_due_on, last_confirmed_on, created_at, updated_at)
    VALUES (?, ?, 'expense', ?, ?, ?, ?, ?, ?)
  `).bind(id, owner, JSON.stringify(draft), JSON.stringify(schedule), date, date, date, date).run();
  return id;
}


it('advances an affordable recurring catch-up within the 44-statement limit', async () => {
  const owner = 'reserved-recurring-budget';
  const { walletId, expense: { categoryId } } = await setup(owner);
  const rule = await seedRule(owner, walletId, categoryId, M);
  await env.DB.prepare('UPDATE personal_recurring_rules SET schedule = ? WHERE id = ?')
    .bind(JSON.stringify({ unit: 'day', every: 1, startDate: date, end: { kind: 'never' } }), rule).run();
  const first = await applyRule(getDb(env), owner, rule, '2026-12-27', 44);
  expect(first).toEqual({ used: expect.any(Number) });
  if (first !== 'over_budget') expect(first.used).toBeLessThanOrEqual(44);
  expect(await env.DB.prepare('SELECT count(*) AS count FROM personal_transactions WHERE user_id = ?')
    .bind(owner).first('count')).toBeGreaterThan(0);
  await applyRule(getDb(env), owner, rule, '2026-12-27', 44);
  expect(await env.DB.prepare('SELECT count(*) AS count FROM personal_transactions WHERE user_id = ?')
    .bind(owner).first('count')).toBe(8);
});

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
  await seedCash(owner, wallet.id);
  const expense = {
    type: 'expense', walletId: wallet.id, categoryId: `${owner}:food`,
    amount: 20 * M + interest, date, excludeFromReports: interest > 0,
  };
  const create = await write('transactions', {
    ...expense, requestId: 'payment', loanAllocation: {
      loanId: loan.id, dueId: schedule.rows[0]!.id, principal: 20 * M, interest, fee: 0,
      revision: 0,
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

it('syncs only the current ownerâ€™s payment components and preserves the wallet debit', async () => {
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

it('purges the due ownerâ€™s restricted ledger dependencies and preserves the other owner', async () => {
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

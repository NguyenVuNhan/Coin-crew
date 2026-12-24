import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntriesResponse, ManualLoanInput, ManualLoanResponse, TermDepositView } from '@cc/core';
import type { ReservationsResponse } from '@cc/core-loans';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const today = '2026-12-20';
const openingDate = '2026-12-01';
const due = { type: 'monthly', date: today, principal: 0, interest: 20 } as const;
const future = { type: 'monthly', date: '2027-01-20', principal: 0, interest: 30 } as const;
const metadata = { requestId: 'edit', revision: 0, name: ' New name ', monthlyTarget: 80, scheduledEndDate: '2028-12-01' };
const settlement = { requestId: 'settle', revision: 0, confirmSettlement: true, cancelFutureDues: false, surplus: 'keep' };

async function session(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  return sid;
}

async function success<T>(response: Response, status = 200): Promise<T> {
  const body = await json<T>(response);
  expect(response.status, JSON.stringify(body)).toBe(status);
  return body;
}

async function setup(owner: string, input: Partial<ManualLoanInput> = {}) {
  const sid = await session(owner);
  const { loan, schedule } = await success<ManualLoanResponse>(await postJson(`${base}/loans/manual`, sid, {
    requestId: 'open', name: 'House', openingDate, openingPrincipal: 0, monthlyTarget: 10, ...input,
  }), 201);
  const path = `${base}/loans/${loan.id}`;
  const headers = { Cookie: `sid=${sid}` };
  const get = (suffix = '') => call(`${path}${suffix}`, { headers });
  return {
    sid, loan, schedule, path,
    edit: (body: unknown) => postJson(`${path}/manual`, sid, body, 'PATCH'),
    settle: (body: unknown) => postJson(`${path}/settle`, sid, body),
    post: (suffix: string, body: unknown) => postJson(`${path}/${suffix}`, sid, body),
    get,
    snapshot: async () => {
      const overview = await success<{ totalReserved: number; surplusSnapshotVersion: number }>(await get('/readiness'));
      expect(overview.surplusSnapshotVersion).toEqual(expect.any(Number));
      return { expectedSurplus: overview.totalReserved, surplusSnapshotVersion: overview.surplusSnapshotVersion };
    },
    read: (suffix: string) => call(`${base}${suffix}`, { headers }),
  };
}

async function savings(sid: string) {
  const { wallet } = await success<{ wallet: { id: string } }>(await addWallet(sid, {
    name: 'Savings', kind: 'saving', startAmount: 1000, startDate: openingDate,
  }), 201);
  return wallet.id;
}

async function principalExpense(owner: string, sid: string, loanId: string) {
  await seedLegacyStarters(owner);
  const { wallet: { id: walletId } } = await success<{ wallet: { id: string } }>(await addWallet(sid, {
    name: 'Cash', kind: 'everyday', startAmount: 1000, startDate: openingDate,
  }), 201);
  const expense = { type: 'expense', walletId, categoryId: `${owner}:food`, amount: 100, date: today };
  const { entries: [entry] } = await success<EntriesResponse>(await postJson(`${base}/transactions`, sid, {
    ...expense, requestId: 'pay', loanAllocation: { loanId, revision: 0, principal: 100, interest: 0, fee: 0 },
  }), 201);
  return { expense, entryId: entry!.id, entryPath: `${base}/transactions/${entry!.id}` };
}

async function reserve(sid: string, purpose: string, walletId: string, amount: number, date = today) {
  await success(await postJson(`${base}/reservations/${purpose}/movements`, sid, {
    walletId, kind: 'reserve', amount, date, requestId: purpose,
  }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${today}T08:00:00.000Z`));
});

afterEach(() => vi.useRealTimers());

describe('manual loan settings', () => {
  it('updates metadata with a revision and clears review only on confirmation', async () => {
    const { loan, edit, get, read, schedule } = await setup('settings-edit', { openingPrincipal: 100, rows: [future] });
    await env.DB.prepare('UPDATE personal_loan_settings SET needs_review = 1 WHERE loan_id = ?').bind(loan.id).run();
    const [one, two] = await Promise.all([edit(metadata), edit(metadata)]);
    expect(await success(one)).toEqual({ loanId: loan.id, revision: 1 });
    expect(await success(two)).toEqual({ loanId: loan.id, revision: 1 });
    expect(await success(await get())).toMatchObject({ loan: { name: 'New name' } });
    expect(await success(await get('/readiness'))).toMatchObject({
      monthlyTarget: 80, scheduledEndDate: metadata.scheduledEndDate, needsReview: true, outstandingPrincipal: 100,
    });
    expect(await success(await read('/reservations'))).toMatchObject({
      reservations: [{ id: loan.reservationId, name: 'New name' }],
    });
    expect(await success(await get('/obligations'))).toMatchObject({ rows: schedule.rows });
    expect((await edit({ ...metadata, monthlyTarget: 90 })).status).toBe(409);
    expect((await edit({ ...metadata, requestId: 'stale' })).status).toBe(409);
    expect(await success(await edit({
      ...metadata, requestId: 'confirm', revision: 1, scheduledEndDate: null, confirmReview: true,
    }))).toEqual({ loanId: loan.id, revision: 2 });
    expect(await success(await get('/readiness'))).toMatchObject({ needsReview: false, scheduledEndDate: null });
  });

  it('rejects cross-owner writes, invalid commands, and writes to archived loans', async () => {
    const { loan, path, edit, settle, snapshot } = await setup('settings-owner');
    const stranger = await session('settings-stranger');
    const command = { ...settlement, ...await snapshot() };
    expect((await postJson(`${path}/manual`, stranger, metadata, 'PATCH')).status).toBe(404);
    expect((await postJson(`${path}/settle`, stranger, command)).status).toBe(404);
    expect((await edit({ ...metadata, scheduledEndDate: '2026-11-30' })).status).toBe(422);
    expect((await settle(settlement)).status).toBe(422);
    expect((await settle({ ...command, confirmSettlement: false })).status).toBe(422);
    await env.DB.prepare('UPDATE personal_contract_loans SET archived_at = ? WHERE id = ?').bind(today, loan.id).run();
    expect((await edit(metadata)).status).toBe(422);
    expect((await settle(command)).status).toBe(422);
  });

  it('blocks settlement while principal or interest due through today remains unpaid', async () => {
    const { loan, schedule, post, settle, get, snapshot } = await setup('settings-unpaid', { openingPrincipal: 100, rows: [due] });
    expect((await settle({ ...settlement, ...await snapshot() })).status).toBe(422);
    await success(await post('payments', {
      requestId: 'principal', revision: 0, source: 'other', date: today, extraPrincipal: 100,
    }), 201);
    expect((await settle({ ...settlement, revision: 1, ...await snapshot() })).status).toBe(422);
    await success(await post('payments', {
      requestId: 'interest', revision: 1, source: 'other', date: today, obligationId: schedule.rows[0]!.id, interest: 20,
    }), 201);
    expect(await success(await settle({ ...settlement, revision: 2, ...await snapshot() }))).toEqual({ loanId: loan.id, revision: 3 });
    expect(await success(await get('/history'))).toMatchObject({
      principal: 0, revision: 3, payments: expect.arrayContaining([
        expect.objectContaining({ extraPrincipal: 100 }), expect.objectContaining({ interest: 20 }),
      ]),
    });
    expect(await success(await get('/obligations'))).toMatchObject({
      rows: [{ id: schedule.rows[0]!.id, date: today, paidInterest: 20 }],
    });
  });

  it('requires cancellation of remaining future dues and keeps the funded purpose active on its own', async () => {
    const { sid, loan, schedule, settle, post, get, read, snapshot } = await setup('settings-keep', {
      rows: [future, { ...future, date: '2027-02-20' }],
    });
    const walletId = await savings(sid);
    await reserve(sid, loan.reservationId, walletId, 300);
    await success(await post('payments', {
      requestId: 'early-interest', revision: 0, source: 'other', date: today, obligationId: schedule.rows[0]!.id, interest: 10,
    }), 201);
    const command = { ...settlement, revision: 1, cancelFutureDues: true, ...await snapshot() };
    expect((await settle({ ...command, cancelFutureDues: false })).status).toBe(422);
    const [one, two] = await Promise.all([settle(command), settle(command)]);
    expect(await success(one)).toEqual({ loanId: loan.id, revision: 2 });
    expect(await success(two)).toEqual({ loanId: loan.id, revision: 2 });
    expect(await success(await get())).toMatchObject({ loan: { archivedAt: expect.any(String), reservationId: null } });
    expect(await success(await get('/obligations'))).toMatchObject({
      rows: [{ id: schedule.rows[0]!.id, date: future.date, interest: 10, paidInterest: 10 }],
    });
    expect(await success(await read('/reservations'))).toMatchObject({
      reservations: [{ id: loan.reservationId, name: 'House', archivedAt: null }],
      lots: [{ amount: 300, location: { purposeId: loan.reservationId } }],
    });
  });

  it('allows only one different write against the same loan revision', async () => {
    const { loan, edit, settle, get, snapshot } = await setup('settings-race');
    const command = { ...settlement, ...await snapshot() };
    const [edited, settled] = await Promise.all([edit(metadata), settle(command)]);
    expect([edited.status, settled.status].sort()).toEqual([200, 409]);
    const saved = edited.ok ? edited : settled;
    expect(await success(saved)).toEqual({ loanId: loan.id, revision: 1 });
    expect(await success(await get('/history'))).toMatchObject({ revision: 1 });
    expect(await success(await get())).toMatchObject({
      loan: edited.ok ? { name: 'New name', archivedAt: null } : { name: 'House', archivedAt: expect.any(String) },
    });
  });

  it('rolls back the receipt, schedule cancellation and release if archiving fails', async () => {
    const { sid, loan, schedule, settle, get, read, snapshot } = await setup('settings-rollback', { rows: [future] });
    const walletId = await savings(sid);
    await reserve(sid, loan.reservationId, walletId, 200);
    const command = { ...settlement, cancelFutureDues: true, surplus: 'release', ...await snapshot() };
    await env.DB.prepare(`
      CREATE TRIGGER fail_loan_settlement BEFORE UPDATE OF archived_at ON personal_contract_loans
      BEGIN SELECT RAISE(ABORT, 'test settlement rollback'); END
    `).run();
    try {
      expect((await settle(command)).status).toBe(500);
      expect(await success(await get('/obligations'))).toMatchObject({ rows: schedule.rows, revision: 0 });
      expect(await success(await read('/reservations'))).toMatchObject({
        lots: [{ amount: 200, location: { purposeId: loan.reservationId } }],
      });
    } finally {
      await env.DB.prepare('DROP TRIGGER fail_loan_settlement').run();
    }
    expect(await success(await settle(command))).toEqual({ loanId: loan.id, revision: 1 });
  });

  it('releases cash and locked deposits with their origins and leaves other savings alone', async () => {
    const { sid, loan, settle, read, snapshot } = await setup('settings-release');
    const walletId = await savings(sid);
    const { reservation: unrelated } = await success<{ reservation: { id: string } }>(await postJson(`${base}/reservations`, sid, {
      name: 'Other', requestId: 'other',
    }), 201);
    await reserve(sid, unrelated.id, walletId, 100);
    await reserve(sid, loan.reservationId, walletId, 200);
    const { deposit } = await success<{ deposit: TermDepositView }>(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 500, startDate: today, endDate: '2027-12-20', rateBps: 600,
      reservationId: loan.reservationId, requestId: 'deposit',
    }), 201);
    const before = await success<ReservationsResponse>(await read('/reservations'));
    const command = { ...settlement, surplus: 'release', ...await snapshot() };
    expect(await success(await settle(command))).toEqual({ loanId: loan.id, revision: 1 });
    expect(await success(await settle(command))).toEqual({ loanId: loan.id, revision: 1 });
    expect((await settle({ ...command, surplus: 'keep' })).status).toBe(409);
    const after = await success<ReservationsResponse>(await read('/reservations'));
    expect(after.lots).toEqual(before.lots.map((lot) => lot.location.purposeId === loan.reservationId
      ? { ...lot, location: { ...lot.location, purposeId: null } }
      : lot));
    expect(after.wallets).toEqual(expect.arrayContaining([
      expect.objectContaining({ walletId, liquidMinor: 500, reservedMinor: 100, availableMinor: 400, lockedMinor: 500 }),
    ]));
    const priorPurpose = before.reservations.find(({ id }) => id === loan.reservationId)!;
    expect(after.reservations.find(({ id }) => id === loan.reservationId)).toMatchObject({
      archivedAt: expect.any(String), revision: priorPurpose.revision + 1,
    });
    expect(after.reservations.find(({ id }) => id === unrelated.id))
      .toEqual(before.reservations.find(({ id }) => id === unrelated.id));
    expect(await success(await read('/deposits'))).toMatchObject({
      deposits: [expect.objectContaining({ id: deposit.id, status: 'active', amount: 500, reservationId: null })],
    });
  });

  it('rejects a changed amount or changed holdings with the same amount', async () => {
    const { sid, loan, settle, snapshot } = await setup('settings-stale-surplus');
    const walletId = await savings(sid);
    await reserve(sid, loan.reservationId, walletId, 200);
    const initial = await snapshot();
    expect((await settle({ ...settlement, ...initial, expectedSurplus: 199 })).status).toBe(409);
    await success(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 200, startDate: today, endDate: '2027-12-20', rateBps: 600,
      reservationId: loan.reservationId, requestId: 'deposit',
      fundingLots: (await env.DB.prepare('SELECT id AS lotId, amount FROM personal_reservation_movements WHERE reservation_id = ?')
        .bind(loan.reservationId).all()).results,
    }), 201);
    expect((await snapshot()).expectedSurplus).toBe(initial.expectedSurplus);
    expect((await settle({ ...settlement, ...initial })).status).toBe(409);
    expect((await settle({ ...settlement, ...await snapshot() })).status).toBe(200);
  });

  it('serializes settlement with reservation writes even when the original balance is empty', async () => {
    const { sid, loan, settle, snapshot, read } = await setup('settings-first-reserve-race');
    const walletId = await savings(sid);
    const command = { ...settlement, surplus: 'release', ...await snapshot() };
    const [closed, reserved] = await Promise.all([
      settle(command),
      postJson(`${base}/reservations/${loan.reservationId}/movements`, sid, {
        walletId, kind: 'reserve', amount: 200, date: today, requestId: 'reserve-race',
      }),
    ]);
    expect([closed.status, reserved.status].sort()).toEqual([200, 409]);
    expect(await success(await read('/reservations'))).toMatchObject({
      lots: closed.ok ? [] : [{ amount: 200, location: { purposeId: loan.reservationId } }],
    });
  });

  it('prevents linked expense removal and schedule replacement after settlement while retaining historical reads', async () => {
    const owner = 'settings-immutable';
    const { sid, loan, path, settle, get, read, snapshot } = await setup(owner, { openingPrincipal: 100 });
    const { expense, entryId, entryPath } = await principalExpense(owner, sid, loan.id);
    const command = { ...settlement, revision: 1, ...await snapshot() };
    const [closed, replaced] = await Promise.all([
      settle(command),
      postJson(`${path}/obligations`, sid, { requestId: 'race-schedule', revision: 1, rows: [] }, 'PUT'),
    ]);
    expect([closed.status, replaced.status].sort()).toEqual([200, 409]);
    if (!closed.ok) expect((await settle({ ...command, revision: 2, ...await snapshot() })).status).toBe(200);
    const history = await success<{ revision: number; principal: number; payments: { id: string }[] }>(await get('/history'));
    expect(history).toMatchObject({ principal: 0, payments: [{ extraPrincipal: 100 }] });
    const { revision } = history;
    expect((await postJson(entryPath, sid, { requestId: 'delete', previousLoanRevision: revision }, 'DELETE')).status).toBe(422);
    expect((await postJson(entryPath, sid, { ...expense, requestId: 'unlink', loanAllocation: null, previousLoanRevision: revision }, 'PATCH')).status).toBe(422);
    expect((await postJson(`${path}/payments/${history.payments[0]!.id}`, sid, { requestId: 'reverse', revision }, 'DELETE')).status).toBe(422);
    expect((await postJson(`${path}/obligations`, sid, { requestId: 'schedule', revision, rows: [future] }, 'PUT')).status).toBe(422);
    expect(await success(await get('/history'))).toEqual(history);
    expect(await success(await get('/obligations'))).toEqual({ revision, rows: [], futurePrincipalExceedsOutstanding: false });
    expect(await success(await read(`/transactions/${entryId}`))).toMatchObject({
      entry: { loanAllocation: { loanId: loan.id, extraPrincipal: 100 } },
    });
  });

  it('preserves a settled loan when an expense undo predates settlement', async () => {
    const owner = 'settings-expense-undo';
    const { sid, loan, post, settle, get, read, snapshot } = await setup(owner, { openingPrincipal: 100 });
    const { entryId, entryPath } = await principalExpense(owner, sid, loan.id);
    const undo = await success<EntriesResponse>(await postJson(entryPath, sid, {
      requestId: 'delete', previousLoanRevision: 1,
    }, 'DELETE'));
    expect(undo.restoreToken).toEqual(expect.any(String));
    await success(await post('figures', { requestId: 'correction', revision: 2, date: today, principalLeft: 0 }), 201);
    await success(await settle({ ...settlement, revision: 3, ...await snapshot() }));
    const history = await success(await get('/history'));
    expect((await postJson(`${base}/transactions/restore`, sid, { ...undo, requestId: 'restore' })).status).toBe(409);
    expect((await read(`/transactions/${entryId}`)).status).toBe(404);
    expect(await success(await get('/history'))).toEqual(history);
  });
});

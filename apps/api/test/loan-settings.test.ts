import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManualLoanInput, ManualLoanResponse, ReservationsResponse, TermDepositView } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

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
  return {
    sid, loan, schedule, path,
    edit: (body: unknown) => postJson(`${path}/manual`, sid, body, 'PATCH'),
    settle: (body: unknown) => postJson(`${path}/settle`, sid, body),
    post: (suffix: string, body: unknown) => postJson(`${path}/${suffix}`, sid, body),
    get: (suffix = '') => call(`${path}${suffix}`, { headers }),
    read: (suffix: string) => call(`${base}${suffix}`, { headers }),
  };
}

async function savings(sid: string) {
  const { wallet } = await success<{ wallet: { id: string } }>(await addWallet(sid, {
    name: 'Savings', kind: 'saving', startAmount: 1000, startDate: openingDate,
  }), 201);
  return wallet.id;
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
    const { loan, path, edit, settle } = await setup('settings-owner');
    const stranger = await session('settings-stranger');
    expect((await postJson(`${path}/manual`, stranger, metadata, 'PATCH')).status).toBe(404);
    expect((await postJson(`${path}/settle`, stranger, settlement)).status).toBe(404);
    expect((await edit({ ...metadata, scheduledEndDate: '2026-11-30' })).status).toBe(422);
    expect((await settle({ ...settlement, confirmSettlement: false })).status).toBe(422);
    await env.DB.prepare('UPDATE personal_contract_loans SET archived_at = ? WHERE id = ?').bind(today, loan.id).run();
    expect((await edit(metadata)).status).toBe(422);
    expect((await settle(settlement)).status).toBe(422);
  });

  it('blocks settlement while principal or interest due through today remains unpaid', async () => {
    const { loan, schedule, post, settle, get } = await setup('settings-unpaid', { openingPrincipal: 100, rows: [due] });
    expect((await settle(settlement)).status).toBe(422);
    await success(await post('payments', {
      requestId: 'principal', revision: 0, source: 'other', date: today, extraPrincipal: 100,
    }), 201);
    expect((await settle({ ...settlement, revision: 1 })).status).toBe(422);
    await success(await post('payments', {
      requestId: 'interest', revision: 1, source: 'other', date: today, obligationId: schedule.rows[0]!.id, interest: 20,
    }), 201);
    expect(await success(await settle({ ...settlement, revision: 2 }))).toEqual({ loanId: loan.id, revision: 3 });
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
    const { sid, loan, schedule, settle, post, get, read } = await setup('settings-keep', {
      rows: [future, { ...future, date: '2027-02-20' }],
    });
    const walletId = await savings(sid);
    await reserve(sid, loan.reservationId, walletId, 300);
    await success(await post('payments', {
      requestId: 'early-interest', revision: 0, source: 'other', date: today, obligationId: schedule.rows[0]!.id, interest: 10,
    }), 201);
    expect((await settle({ ...settlement, revision: 1 })).status).toBe(422);
    const command = { ...settlement, revision: 1, cancelFutureDues: true };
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
    const { loan, edit, settle, get } = await setup('settings-race');
    const [edited, settled] = await Promise.all([edit(metadata), settle(settlement)]);
    expect([edited.status, settled.status].sort()).toEqual([200, 409]);
    const saved = edited.ok ? edited : settled;
    expect(await success(saved)).toEqual({ loanId: loan.id, revision: 1 });
    expect(await success(await get('/history'))).toMatchObject({ revision: 1 });
    expect(await success(await get())).toMatchObject({
      loan: edited.ok ? { name: 'New name', archivedAt: null } : { name: 'House', archivedAt: expect.any(String) },
    });
  });

  it('rolls back the receipt, schedule cancellation and release if archiving fails', async () => {
    const { sid, loan, schedule, settle, get, read } = await setup('settings-rollback', { rows: [future] });
    const walletId = await savings(sid);
    await reserve(sid, loan.reservationId, walletId, 200);
    const command = { ...settlement, cancelFutureDues: true, surplus: 'release' };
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
    const { sid, loan, settle, read } = await setup('settings-release');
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
    const command = { ...settlement, surplus: 'release' };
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
});

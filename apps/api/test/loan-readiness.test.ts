import { env } from 'cloudflare:test';
import { getDb } from '@cc/api-db/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManualLoanInput, ManualLoanResponse, TermDepositView } from '@cc/core';
import { migrateLoan } from '../src/personal/loanMigration';
import { AS_OF, seedLegacyLoans } from './fixtures/loanMigration';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const M = 1_000_000;
const june = '2027-06-20';
const nextJune = '2028-06-20';

async function session(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  return sid;
}

async function openLoan(sid: string, rows: ManualLoanInput['rows']) {
  const input: ManualLoanInput = {
    requestId: 'open', name: 'House', openingDate: '2026-01-01',
    openingPrincipal: 580 * M, monthlyTarget: 40 * M, scheduledEndDate: nextJune, rows,
  };
  const response = await postJson(`${base}/loans/manual`, sid, input);
  expect(response.status).toBe(201);
  return json<ManualLoanResponse>(response);
}

async function wallet(sid: string, name: string) {
  const response = await addWallet(sid, { name, kind: 'saving', startAmount: 300 * M, startDate: '2026-01-01' });
  expect(response.status).toBe(201);
  return (await json<{ wallet: { id: string } }>(response)).wallet.id;
}

async function deposit(sid: string, walletId: string, reservationId: string, amount: number, startDate: string, endDate: string) {
  const response = await postJson(`${base}/deposits`, sid, {
    walletId, amount, rateBps: 600, startDate, endDate, reservationId, requestId: `deposit-${endDate}`,
  });
  expect(response.status).toBe(201);
  return (await json<{ deposit: TermDepositView }>(response)).deposit.id;
}

async function reserve(sid: string, walletId: string, reservationId: string, amount: number, date: string) {
  const response = await postJson(`${base}/reservations/${reservationId}/movements`, sid, {
    kind: 'reserve', walletId, date, amount, requestId: `reserve-${date}`,
  });
  expect(response.ok).toBe(true);
}

function readiness(sid: string, loanId: string, query = '') {
  return call(`${base}/loans/${loanId}/readiness${query}`, { headers: { Cookie: `sid=${sid}` } });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T08:00:00Z'));
});

afterEach(() => vi.useRealTimers());

describe('loan readiness', () => {
  it('uses actual reserves once, excludes salary interest and caps the selected deposit term', async () => {
    const sid = await session('readiness-owner');
    const foreign = await session('readiness-foreign');
    const { loan } = await openLoan(sid, [
      { type: 'annual', date: june, principal: 110 * M, interest: 10 * M },
      { type: 'monthly', date: june, principal: 0, interest: 30 * M },
      { type: 'annual', date: nextJune, principal: 120 * M, interest: 0 },
    ]);
    const savings = await wallet(sid, 'Savings');
    const secondBank = await wallet(sid, 'Second bank');
    await reserve(sid, savings, loan.reservationId, 20 * M, '2026-12-02');
    const otherPurpose = await postJson(`${base}/reservations`, sid, { name: 'Car', requestId: 'car' });
    expect(otherPurpose.status).toBe(201);
    const { reservation: car } = await json<{ reservation: { id: string } }>(otherPurpose);
    await reserve(sid, savings, car.id, 50 * M, '2026-12-03');
    const onTime = await deposit(sid, savings, loan.reservationId, 80 * M, '2026-11-01', june);
    const late = await deposit(sid, secondBank, loan.reservationId, 10 * M, '2026-12-20', '2027-12-20');
    const result = await readiness(sid, loan.id);
    expect(result.status).toBe(200);
    expect(await json(result)).toMatchObject({
      outstandingPrincipal: 580 * M, annualGaps: [
        { date: june, outstanding: 120 * M, covered: 100 * M, shortfall: 20 * M },
        { date: nextJune, outstanding: 120 * M, covered: 0, shortfall: 120 * M },
      ],
      obligations: expect.arrayContaining([{ id: expect.any(String), type: 'monthly', date: june,
        principal: 0, interest: 30 * M, paidPrincipal: 0, paidInterest: 0 }]),
      monthlyTarget: 40 * M, monthlyRemaining: 10 * M, freshContributions: 30 * M,
      totalReserved: 110 * M, earnedInterest: 0, reservationId: loan.reservationId,
      latestMaturity: june, maxMonths: 6, maxDays: null, scheduledEndDate: nextJune,
      needsReview: false, futurePrincipalExceedsOutstanding: false,
      holdingsByWallet: expect.arrayContaining([
        expect.objectContaining({ walletId: savings, walletName: 'Savings', holdings: expect.arrayContaining([
          expect.objectContaining({ kind: 'cash', amount: 20 * M, maturityDate: null, availableNow: true }),
          expect.objectContaining({ kind: 'deposit', depositId: onTime, amount: 80 * M,
            maturityDate: june, availableOn: june, availableNow: false }),
        ]) }),
        expect.objectContaining({ walletId: secondBank, holdings: [
          expect.objectContaining({ kind: 'deposit', depositId: late, amount: 10 * M, availableNow: false }),
        ] }),
      ]),
    });
    expect(await json(await readiness(sid, loan.id, '?startDate=2027-06-01'))).toMatchObject({ maxMonths: 0, maxDays: 19 });
    expect((await readiness(sid, loan.id, '?startDate=2027-02-29')).status).toBe(422);
    expect((await readiness(foreign, loan.id)).status).toBe(404);
  });

  it('keeps late actual returns out of a past deadline and uses only actual payment components', async () => {
    const owner = 'readiness-overdue';
    const sid = await session(owner);
    const { loan, schedule } = await openLoan(sid, [
      { type: 'annual', date: '2026-12-10', principal: 15 * M, interest: 3 * M },
      { type: 'annual', date: '2026-12-11', principal: 0, interest: M },
    ]);
    const savings = await wallet(sid, 'Savings');
    await reserve(sid, savings, loan.reservationId, 4 * M, '2026-12-08');
    const locked = await deposit(sid, savings, loan.reservationId, 10 * M, '2026-12-01', '2027-06-20');
    const close = await postJson(`${base}/deposits/${locked}/close`, sid, {
      date: '2026-12-12', interest: M, requestId: 'close',
    });
    expect(close.status).toBe(200);
    const dueId = schedule.rows[0]!.id;
    for (const [id, date, principal, interest] of [
      ['paid-part', '2026-12-11', 2 * M, M],
      ['future-part', '2026-12-21', M, 0],
    ]) {
      await env.DB.prepare(`
        INSERT INTO personal_loan_payment_allocations
          (id, user_id, loan_id, obligation_id, date, principal, interest, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'other', ?, ?)
      `).bind(id, owner, loan.id, dueId, date, principal, interest, date, date).run();
    }

    const result = await readiness(sid, loan.id);
    expect(result.status).toBe(200);
    expect(await json(result)).toMatchObject({
      outstandingPrincipal: 578 * M,
      annualGaps: [
        { outstanding: 15 * M, covered: 4 * M, shortfall: 11 * M, cashNeededNow: 0 },
        { outstanding: M, covered: 0, shortfall: M, cashNeededNow: M },
      ],
      obligations: [
        { id: dueId, paidPrincipal: 2 * M, paidInterest: M },
        { date: '2026-12-11', paidPrincipal: 0, paidInterest: 0 },
      ],
      totalReserved: 15 * M, freshContributions: 14 * M, earnedInterest: M,
      holdingsByWallet: [{ walletId: savings, holdings: [
        expect.objectContaining({ kind: 'cash', amount: 15 * M, availableNow: true }),
      ] }],
    });
  });

  it('lists an unposted past maturity as locked without projecting its principal as available', async () => {
    const sid = await session('readiness-unposted-maturity');
    const maturityDate = '2026-12-21';
    const { loan } = await openLoan(sid, [
      { type: 'annual', date: maturityDate, principal: 10 * M, interest: 0 },
    ]);
    const savings = await wallet(sid, 'Savings');
    const depositId = await deposit(sid, savings, loan.reservationId, 10 * M, '2026-12-01', maturityDate);
    vi.setSystemTime(new Date('2026-12-22T08:00:00Z'));
    const result = await readiness(sid, loan.id);
    expect(result.status).toBe(200);
    expect(await json(result)).toMatchObject({
      annualGaps: [{ covered: 0, shortfall: 10 * M, cashNeededNow: 10 * M }],
      totalReserved: 10 * M, earnedInterest: 0,
      holdingsByWallet: [{ holdings: [
        { kind: 'deposit', depositId, amount: 10 * M, maturityDate, availableOn: null, availableNow: false },
      ] }],
    });
  });

  it('surfaces migrated principal and missing inputs without inventing obligations or reserving cash', async () => {
    await seedLegacyLoans(env.DB);
    const sid = await session('owner');
    await migrateLoan(getDb(env), 'house', AS_OF, false);
    vi.setSystemTime(new Date(`${AS_OF}T08:00:00Z`));
    const response = await readiness(sid, 'house');
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({
      outstandingPrincipal: 588 * M, needsReview: true, scheduleIncomplete: true,
      reason: 'missing-schedule', monthlyTarget: null, reservationId: null, obligations: [],
      annualGaps: [], totalReserved: 0, holdingsByWallet: [],
    });
  });
});

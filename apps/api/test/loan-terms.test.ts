import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ContractLoanResponse, ContractLoansResponse, LoanObligationsResponse, ManualLoanInput, ManualLoanResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { postJson, switchOn } from './personal-helpers';

const base = '/api/me/personal/loans';
const today = '2026-12-20';
const terms = { rateMicro: 73_000, dueDay: 25, minPrincipalPerYear: 100_000_000 };

async function success<T>(response: Response, status = 200): Promise<T> {
  const body = await json<T>(response);
  expect(response.status, JSON.stringify(body)).toBe(status);
  return body;
}

async function setup(owner: string, input: Partial<ManualLoanInput> = {}) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  const { loan, schedule } = await success<ManualLoanResponse>(await postJson(`${base}/manual`, sid, {
    requestId: 'open', name: 'House', openingDate: '2026-12-01', openingPrincipal: 1_000_000_000, monthlyTarget: 10,
    scheduledEndDate: '2028-12-01', ...input,
  }), 201);
  const path = `${base}/${loan.id}`;
  const get = async <T>(suffix = '') => success<T>(await call(`${path}${suffix}`, { headers: { Cookie: `sid=${sid}` } }));
  return {
    sid, loan, schedule, path, get,
    dues: () => get<LoanObligationsResponse>('/obligations'),
    edit: (body: Record<string, unknown>) => postJson(`${path}/manual`, sid, {
      requestId: 'edit', revision: 0, name: 'House', monthlyTarget: 10, scheduledEndDate: '2028-12-01', ...body,
    }, 'PATCH'),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${today}T08:00:00.000Z`));
});
afterEach(() => vi.useRealTimers());

describe('loan terms', () => {
  it('builds the schedule when creating a loan and returns the terms with it', async () => {
    const { sid, schedule, get } = await setup('terms-create', { terms });
    expect(schedule.rows[0]).toMatchObject({ type: 'monthly', date: '2026-12-25', principal: 0, interest: 24 * 200_000 });
    expect(schedule.rows.filter((row) => row.type === 'annual').map(({ date, principal }) => [date, principal])).toEqual([
      ['2027-11-25', 100_000_000], ['2028-11-25', 100_000_000], ['2028-12-01', 800_000_000],
    ]);
    const { loan } = await get<ContractLoanResponse>();
    expect(loan).toMatchObject({
      interest: { kind: 'monthly', day: 25 }, minPrincipalPerYear: 100_000_000, upcoming: [], schedule: [],
      rates: [{ fromDate: '2026-12-01', partAMicro: 73_000, partBMicro: 0 }],
    });
    const list = await success<ContractLoansResponse>(await call(base, { headers: { Cookie: `sid=${sid}` } }));
    expect(list.loans[0]?.state.nextInterestDate).toBeNull();
  });

  it('saves edited terms with the schedule in one revision, keeping past and paid dues', async () => {
    const past = { type: 'monthly', date: '2026-12-10', principal: 0, interest: 7 } as const;
    const paid = { type: 'monthly', date: '2027-01-25', principal: 0, interest: 9 } as const;
    const typed = { type: 'monthly', date: '2027-02-03', principal: 0, interest: 11 } as const;
    const { sid, path, schedule, edit, dues } = await setup('terms-edit', { rows: [past, paid, typed] });
    const paidId = schedule.rows.find((row) => row.date === paid.date)!.id;
    await success(await postJson(`${path}/payments`, sid, {
      requestId: 'pay', revision: 0, source: 'other', date: today, obligationId: paidId, interest: 4,
    }), 201);

    const body = { revision: 1, terms };
    expect(await success(await edit(body))).toMatchObject({ revision: 2 });
    expect(await success(await edit(body))).toMatchObject({ revision: 2 });
    const { revision, rows } = await dues();
    expect(revision).toBe(2);
    expect(rows.slice(0, 4)).toMatchObject([
      // December and January already have an interest due, so neither gets a second one.
      past, { id: paidId, ...paid, paidInterest: 4 }, { type: 'monthly', date: '2027-02-25' }, { type: 'monthly', date: '2027-03-25' },
    ]);
    expect(rows.some((row) => row.date === typed.date)).toBe(false);
  });

  it('starts a changed rate today and leaves the earlier rate on record', async () => {
    const { edit, get } = await setup('terms-rate', { terms });
    await success(await edit({ terms }));
    expect((await get<ContractLoanResponse>()).loan.rates).toHaveLength(1);
    await success(await edit({ requestId: 'rate', revision: 1, terms: { ...terms, rateMicro: 80_000 } }));
    expect((await get<ContractLoanResponse>()).loan.rates).toMatchObject([
      { fromDate: '2026-12-01', partAMicro: 73_000 }, { fromDate: today, partAMicro: 80_000, partBMicro: 0 },
    ]);
  });

  it('saves how often interest is paid', async () => {
    const { edit, get, dues } = await setup('terms-every', { terms });
    await success(await edit({ terms: { ...terms, interestEveryMonths: 3 } }));
    expect((await get<ContractLoanResponse>()).loan.interest).toEqual({ kind: 'monthly', day: 25, every: 3 });
    expect((await dues()).rows.slice(0, 2).map((row) => row.date)).toEqual(['2027-03-25', '2027-06-25']);
    expect((await edit({ requestId: 'bad', revision: 1, terms: { ...terms, interestEveryMonths: 0 } })).status).toBe(422);
  });

  it('leaves the schedule alone when no terms are sent', async () => {
    const { edit, dues, schedule } = await setup('terms-untouched', { terms });
    await success(await edit({ name: 'New name', monthlyTarget: 20 }));
    expect((await dues()).rows).toEqual(schedule.rows);
  });

  it('rejects invalid terms without changing the loan', async () => {
    const { edit, dues, schedule } = await setup('terms-invalid');
    for (const body of [
      { terms: { ...terms, dueDay: 0 } }, { terms: { ...terms, rateMicro: 1_000_001 } },
      { terms: { ...terms, minPrincipalPerYear: -1 } }, { terms, scheduledEndDate: null },
      { terms, scheduledEndDate: today }, { terms: 'x' },
    ]) expect((await edit(body)).status, JSON.stringify(body)).toBe(422);
    expect(await dues()).toMatchObject({ revision: 0, rows: schedule.rows });
  });

  describe('anchored and end-only interest terms', () => {
    it('creates and round-trips an anchored yearly schedule with zero minimum principal', async () => {
      vi.setSystemTime(new Date('2027-02-20T08:00:00.000Z'));
      const { schedule, get, dues } = await setup('terms-anchored-yearly', {
        openingDate: '2026-07-15',
        openingPrincipal: 1_000_000_000,
        scheduledEndDate: '2031-07-15',
        terms: {
          rateMicro: 73_000,
          minPrincipalPerYear: 0,
          interest: { kind: 'monthly', every: 12, anchorDate: '2027-03-05' },
        },
      });
      expect(schedule.rows.filter((row) => row.type === 'annual')).toMatchObject([
        { date: '2031-07-15', principal: 1_000_000_000, interest: 0 },
      ]);
      const interestRows = schedule.rows.filter((row) => row.type === 'monthly');
      expect(interestRows.slice(0, 3).map((row) => row.date)).toEqual(['2027-03-05', '2028-03-05', '2029-03-05']);
      expect(interestRows[0]?.interest).toBe(233 * 200_000);
      expect(interestRows.at(-1)?.date).toBe('2031-07-15');

      const { loan } = await get<ContractLoanResponse>();
      expect(loan.interest).toEqual({ kind: 'monthly', day: 5, every: 12, anchorDate: '2027-03-05' });
      expect((await dues()).rows).toEqual(schedule.rows);
    });

    it('creates and round-trips end-only interest saved as dates with atEnd', async () => {
      const { schedule, get } = await setup('terms-at-end', {
        openingDate: '2026-12-01',
        openingPrincipal: 1_000_000_000,
        scheduledEndDate: '2027-12-01',
        terms: {
          rateMicro: 73_000,
          minPrincipalPerYear: 0,
          interest: { kind: 'atEnd' },
        },
      });
      expect(schedule.rows).toMatchObject([
        { type: 'annual', date: '2027-12-01', principal: 1_000_000_000, interest: 0 },
        { type: 'monthly', date: '2027-12-01', principal: 0, interest: 365 * 200_000 },
      ]);
      expect((await get<ContractLoanResponse>()).loan.interest).toEqual({
        kind: 'dates', dates: ['2027-12-01'], atEnd: true,
      });
    });

    it('keeps every bill, id, amount, date, and rule exact when saving only the loan name', async () => {
      const { edit, dues, get, schedule } = await setup('terms-rename-only', {
        terms: {
          rateMicro: 73_000,
          minPrincipalPerYear: 100_000_000,
          interest: { kind: 'monthly', every: 3, anchorDate: '2027-03-05' },
        },
      });
      const beforeLoan = (await get<ContractLoanResponse>()).loan;
      const beforeRows = (await dues()).rows;
      expect(beforeRows).toEqual(schedule.rows);

      expect(await success(await edit({
        requestId: 'rename-only', revision: 0, name: 'Renamed loan',
      }))).toMatchObject({ revision: 1 });

      const afterLoan = (await get<ContractLoanResponse>()).loan;
      expect(afterLoan.name).toBe('Renamed loan');
      expect(afterLoan.interest).toEqual(beforeLoan.interest);
      expect(afterLoan.rates).toEqual(beforeLoan.rates);
      expect((await dues()).rows).toEqual(beforeRows);
    });

    it('keeps existing annual dates and ids when changing the interest schedule, and supports idempotent retries', async () => {
      const { edit, dues, get } = await setup('terms-edit-anchored', { terms });
      const beforeAnnual = (await dues()).rows.filter((row) => row.type === 'annual');

      const body = {
        requestId: 'to-yearly',
        revision: 0,
        terms: {
          rateMicro: 73_000,
          minPrincipalPerYear: 100_000_000,
          interest: { kind: 'monthly', every: 12, anchorDate: '2027-03-05' },
        },
      };
      expect(await success(await edit(body))).toMatchObject({ revision: 1 });
      // Same requestId + same payload replays cleanly.
      expect(await success(await edit(body))).toMatchObject({ revision: 1 });
      // Same requestId + changed payload conflicts.
      expect((await edit({ ...body, name: 'Other' })).status).toBe(409);
      // Stale revision conflicts.
      expect((await edit({ ...body, requestId: 'stale-rev', revision: 0 })).status).toBe(409);

      const afterRows = (await dues()).rows;
      expect(afterRows.filter((row) => row.type === 'annual')).toEqual(beforeAnnual);
      expect(afterRows.filter((row) => row.type === 'monthly').map((row) => row.date)).toEqual([
        '2027-03-05', '2028-03-05', '2028-12-01',
      ]);
      expect((await get<ContractLoanResponse>()).loan.interest).toEqual({
        kind: 'monthly', day: 5, every: 12, anchorDate: '2027-03-05',
      });
    });

    it('keeps legacy dueDay edits working on old loans and returns 409 for incompatible edits on upgraded loans', async () => {
      const { edit, get } = await setup('terms-legacy-compat', { terms });
      // Old open page still works on an untouched legacy loan.
      expect(await success(await edit({
        requestId: 'legacy-edit', revision: 0, terms: { ...terms, dueDay: 20 },
      }))).toMatchObject({ revision: 1 });
      expect((await get<ContractLoanResponse>()).loan.interest).toEqual({ kind: 'monthly', day: 20 });

      // Upgrade the loan to an anchored schedule.
      expect(await success(await edit({
        requestId: 'upgrade', revision: 1,
        terms: { rateMicro: 73_000, minPrincipalPerYear: 100_000_000, interest: { kind: 'monthly', every: 12, anchorDate: '2027-03-05' } },
      }))).toMatchObject({ revision: 2 });

      // A legacy dueDay request against the upgraded loan is rejected with 409.
      expect((await edit({
        requestId: 'legacy-after-upgrade', revision: 2, terms: { ...terms, dueDay: 15 },
      })).status).toBe(409);
      expect((await get<ContractLoanResponse>()).loan.interest).toEqual({
        kind: 'monthly', day: 5, every: 12, anchorDate: '2027-03-05',
      });
    });

    it('protects future-dated paid interest bills and intervening bills, and flags unlinked interest for review', async () => {
      const m1 = { type: 'monthly', date: '2027-01-25', principal: 0, interest: 5_000_000 } as const;
      const m2 = { type: 'monthly', date: '2027-02-25', principal: 0, interest: 6_000_000 } as const;
      const m3 = { type: 'monthly', date: '2027-03-25', principal: 0, interest: 6_000_000 } as const;
      const { sid, path, schedule, edit, dues, get } = await setup('terms-future-paid', { rows: [m1, m2, m3] });
      const m2Id = schedule.rows.find((row) => row.date === m2.date)!.id;

      // Future-dated partial payment on m2.
      await success(await postJson(`${path}/payments`, sid, {
        requestId: 'pay-future', revision: 0, source: 'other', date: '2027-02-20', obligationId: m2Id, interest: 1_000_000,
      }), 201);
      // Unlinked interest payment after the protected cutoff.
      await success(await postJson(`${path}/payments`, sid, {
        requestId: 'pay-unlinked', revision: 1, source: 'other', date: '2027-03-10', interest: 500_000,
      }), 201);

      // Anchor on or before protected m2 is rejected.
      expect((await edit({
        requestId: 'bad-anchor', revision: 2,
        terms: { rateMicro: 73_000, minPrincipalPerYear: 0, interest: { kind: 'monthly', every: 1, anchorDate: '2027-02-25' } },
      })).status).toBe(422);

      // Anchor after m2 succeeds, preserves m1 (intervening) and m2 (paid), and flags needsReview for unlinked interest.
      expect(await success(await edit({
        requestId: 'good-anchor', revision: 2,
        terms: { rateMicro: 73_000, minPrincipalPerYear: 0, interest: { kind: 'monthly', every: 1, anchorDate: '2027-04-05' } },
      }))).toMatchObject({ revision: 3 });

      const rows = (await dues()).rows.filter((row) => row.type === 'monthly');
      expect(rows.slice(0, 3)).toMatchObject([
        { date: '2027-01-25', interest: 5_000_000 },
        { id: m2Id, date: '2027-02-25', interest: 6_000_000, paidInterest: 1_000_000 },
        { date: '2027-04-05', interest: 39 * 200_000 },
      ]);
      expect(rows.some((row) => row.date === '2027-03-25')).toBe(false);
      expect(await get<{ needsReview: boolean }>('/readiness')).toMatchObject({ needsReview: true });
      // Unlinked payment stays unlinked (not assigned to any obligation).
      const history = await get<{ payments: { obligationId: string | null; interest: number }[] }>('/history');
      expect(history.payments).toEqual(expect.arrayContaining([
        expect.objectContaining({ obligationId: null, interest: 500_000 }),
      ]));
    });

    it('validates anchored interest inputs strictly', async () => {
      const { edit } = await setup('terms-anchored-invalid');
      for (const bad of [
        { rateMicro: 73_000, minPrincipalPerYear: 0, interest: { kind: 'monthly', every: 1, anchorDate: '2027-02-29' } },
        { rateMicro: 73_000, minPrincipalPerYear: 0, interest: { kind: 'monthly', every: 1, anchorDate: today } },
        { rateMicro: 73_000, minPrincipalPerYear: 0, interest: { kind: 'monthly', every: 1, anchorDate: '2028-12-02' } },
        { rateMicro: 73_000, minPrincipalPerYear: 0, interest: { kind: 'monthly', every: 13, anchorDate: '2027-03-05' } },
        { rateMicro: 73_000, minPrincipalPerYear: 0, interest: { kind: 'monthly', day: 31, every: 1, anchorDate: '2027-02-15' } },
        { rateMicro: 73_000, minPrincipalPerYear: 0, dueDay: 5, interest: { kind: 'monthly', every: 1, anchorDate: '2027-03-05' } },
        { rateMicro: 73_000, minPrincipalPerYear: 0, interest: { kind: 'weekly' } },
      ]) {
        expect((await edit({ requestId: crypto.randomUUID(), terms: bad })).status, JSON.stringify(bad)).toBe(422);
      }
    });
  });
});

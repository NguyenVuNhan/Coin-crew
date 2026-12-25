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
});

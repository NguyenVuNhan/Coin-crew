import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  ContractLoanFigureResponse,
  ContractLoanPartDefaultsResponse,
  ContractLoanRateResponse,
  ContractLoanResponse,
  ContractLoansResponse,
  WalletDetailResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function setVnDate(ymd: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${ymd}T08:00:00.000Z`));
}

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  return { sid };
}

function sampleLoanInput(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Techcombank – HĐ chính',
    lender: 'Techcombank',
    principal: 2_000_000_000,
    startDate: '2026-01-01',
    endDate: '2036-01-01',
    interest: { kind: 'monthly', day: 15 },
    principalMode: 'free',
    graceEnd: null,
    shortenOnPrepay: false,
    dayCount: 'skip_first',
    feeFreePerYear: 0,
    minPrepay: 0,
    paidBy: 'owner',
    fundWalletId: null,
    rates: [{ fromDate: '2026-01-01', partAMicro: 70_000, partBMicro: 25_000 }], // 9.5%
    fees: [],
    ...overrides,
  };
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_day_triggers').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_lines').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plans').run();
  await env.DB.prepare('DELETE FROM personal_loan_fund_settings').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_part_defaults').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_figures').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_payments').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_fees').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_rates').run();
  await env.DB.prepare('DELETE FROM personal_contract_loans').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('personal contract loan routes', () => {
  it('creates and reads a loan with state', async () => {
    setVnDate('2026-01-10');
    const { sid } = await setupUser('u-loan-crud', 'LoanCrud');

    const createRes = await postJson('/api/me/personal/loans', sid, sampleLoanInput());
    expect(createRes.status).toBe(201);
    const created = (await json<ContractLoanResponse>(createRes)).loan;

    expect(created.name).toBe('Techcombank – HĐ chính');
    expect(created.lender).toBe('Techcombank');
    expect(created.principal).toBe(2_000_000_000);
    expect(created.state.principalLeft).toBe(2_000_000_000);
    expect(created.state.nextInterestDate).toBe('2026-01-15');
    expect(created.state.nextInterestEstimate).toBeGreaterThan(0);
    expect(created.state.paidOff).toBe(false);
    expect(created.rates).toHaveLength(1);
    expect(created.schedule.length).toBeGreaterThan(0);
    expect(created.payments).toEqual([]);
    expect(created.upcoming).toEqual([
      {
        kind: 'interest',
        date: '2026-01-15',
        amount: created.state.nextInterestEstimate,
      },
    ]);

    // GET list returns the loan with state
    const listRes = await call('/api/me/personal/loans', as(sid));
    expect(listRes.status).toBe(200);
    const listBody = await json<ContractLoansResponse>(listRes);
    expect(listBody.loans).toHaveLength(1);
    expect(listBody.loans[0]!.id).toBe(created.id);
    expect(listBody.loans[0]!.state.principalLeft).toBe(2_000_000_000);

    // GET single returns ContractLoanView
    const getRes = await call(`/api/me/personal/loans/${created.id}`, as(sid));
    expect(getRes.status).toBe(200);
    const detail = (await json<ContractLoanResponse>(getRes)).loan;
    expect(detail.id).toBe(created.id);
    expect(detail.state.principalLeft).toBe(2_000_000_000);
    expect(detail.schedule).toEqual(created.schedule);

    // PUT updates loan fields
    const putRes = await postJson(
      `/api/me/personal/loans/${created.id}`,
      sid,
      sampleLoanInput({ name: 'Techcombank – HĐ đã sửa', lender: 'TCB' }),
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const updated = (await json<ContractLoanResponse>(putRes)).loan;
    expect(updated.name).toBe('Techcombank – HĐ đã sửa');
    expect(updated.lender).toBe('TCB');
  });

  it('rejects a loan without a first rate on the start date', async () => {
    setVnDate('2026-01-10');
    const { sid } = await setupUser('u-loan-norate', 'NoRate');

    // Empty rates -> 422
    const emptyRes = await postJson(
      '/api/me/personal/loans',
      sid,
      sampleLoanInput({ rates: [] }),
    );
    expect(emptyRes.status).toBe(422);

    // First rate strictly after startDate -> 422
    const lateRes = await postJson(
      '/api/me/personal/loans',
      sid,
      sampleLoanInput({
        startDate: '2026-01-01',
        rates: [{ fromDate: '2026-02-01', partAMicro: 70_000, partBMicro: 25_000 }],
      }),
    );
    expect(lateRes.status).toBe(422);
  });

  it('validates and echoes interest schedule every interval', async () => {
    setVnDate('2026-01-10');
    const { sid } = await setupUser('u-loan-every', 'LoanEvery');

    const yearlyRes = await postJson(
      '/api/me/personal/loans',
      sid,
      sampleLoanInput({ interest: { kind: 'yearly', mmdd: '12-25', every: 2 } }),
    );
    expect(yearlyRes.status).toBe(201);
    const created = (await json<ContractLoanResponse>(yearlyRes)).loan;
    expect(created.interest).toEqual({ kind: 'yearly', mmdd: '12-25', every: 2 });

    const getRes = await call(`/api/me/personal/loans/${created.id}`, as(sid));
    expect(getRes.status).toBe(200);
    const fetched = (await json<ContractLoanResponse>(getRes)).loan;
    expect(fetched.interest).toEqual({ kind: 'yearly', mmdd: '12-25', every: 2 });

    const monthlyRes = await postJson(
      '/api/me/personal/loans',
      sid,
      sampleLoanInput({ interest: { kind: 'monthly', day: 15, every: 3 } }),
    );
    expect(monthlyRes.status).toBe(201);
    expect((await json<ContractLoanResponse>(monthlyRes)).loan.interest).toEqual({
      kind: 'monthly',
      day: 15,
      every: 3,
    });

    for (const bad of [
      { kind: 'yearly', mmdd: '12-25', every: 0 },
      { kind: 'yearly', mmdd: '12-25', every: 6 },
      { kind: 'yearly', mmdd: '12-25', every: 1.5 },
      { kind: 'monthly', day: 15, every: 0 },
      { kind: 'monthly', day: 15, every: 13 },
    ]) {
      const res = await postJson(
        '/api/me/personal/loans',
        sid,
        sampleLoanInput({ interest: bad }),
      );
      expect(res.status).toBe(422);
    }
  });

  it('adding a rate entry changes nextInterestEstimate', async () => {
    setVnDate('2026-02-01');
    const { sid } = await setupUser('u-loan-rate', 'LoanRate');

    const created = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput()),
      )
    ).loan;
    const beforeEstimate = created.state.nextInterestEstimate;

    // Raise rate from 9.5% to 12.0% starting 2026-02-01
    const rateRes = await postJson(`/api/me/personal/loans/${created.id}/rates`, sid, {
      fromDate: '2026-02-01',
      partAMicro: 80_000,
      partBMicro: 40_000,
    });
    expect(rateRes.status).toBe(201);
    const rateBody = await json<ContractLoanRateResponse>(rateRes);

    expect(rateBody.loan.state.nextInterestEstimate).toBeGreaterThan(beforeEstimate);
    expect(rateBody.loan.rates).toHaveLength(2);
  });

  it('bank figure sets principalLeft and figureDiff', async () => {
    setVnDate('2026-02-10');
    const { sid } = await setupUser('u-loan-fig', 'LoanFig');

    const created = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput()),
      )
    ).loan;
    expect(created.state.principalLeft).toBe(2_000_000_000);
    expect(created.state.figureDiff).toBeNull();

    // Bank says principal left is 1_950_000_000 on 2026-02-05
    const figRes = await postJson(`/api/me/personal/loans/${created.id}/figures`, sid, {
      date: '2026-02-05',
      principalLeft: 1_950_000_000,
      interestDue: null,
    });
    expect(figRes.status).toBe(201);
    const figBody = await json<ContractLoanFigureResponse>(figRes);

    expect(figBody.loan.state.principalLeft).toBe(1_950_000_000);
    expect(figBody.loan.state.figureDiff).toEqual({
      date: '2026-02-05',
      app: 2_000_000_000,
      bank: 1_950_000_000,
    });
    expect(figBody.change.nextInterest[1]).toBeLessThan(figBody.change.nextInterest[0]);
  });

  it('rate change returns change.nextInterest and change.endDate before/after', async () => {
    setVnDate('2026-02-01');
    const { sid } = await setupUser('u-loan-change', 'LoanChange');

    const fundWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Quỹ nhà',
          currency: 'VND',
          kind: 'saving',
          startAmount: 100_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const created = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ fundWalletId: fundWallet.id }),
        ),
      )
    ).loan;

    const rateRes = await postJson(`/api/me/personal/loans/${created.id}/rates`, sid, {
      fromDate: '2026-02-01',
      partAMicro: 90_000,
      partBMicro: 30_000, // 12%
    });
    expect(rateRes.status).toBe(201);
    const rateBody = await json<ContractLoanRateResponse>(rateRes);

    const { change } = rateBody;
    expect(change.nextInterest[0]).toBe(created.state.nextInterestEstimate);
    expect(change.nextInterest[1]).toBe(rateBody.loan.state.nextInterestEstimate);
    expect(change.nextInterest[1]).toBeGreaterThan(change.nextInterest[0]);
    expect(change.endDate).toEqual(['2036-01-01', '2036-01-01']);
    expect(change.coverShort[1]).toBeGreaterThan(change.coverShort[0]);
  });

  it('switch off -> 403 on every loan route', async () => {
    const sid = await memberSid('u-loan-off', 'LoanOff');
    await switchOn('u-loan-off', 0);

    const responses = await Promise.all([
      call('/api/me/personal/loans', as(sid)),
      postJson('/api/me/personal/loans', sid, sampleLoanInput()),
      call('/api/me/personal/loans/any-id', as(sid)),
      postJson('/api/me/personal/loans/any-id', sid, sampleLoanInput(), 'PUT'),
      call('/api/me/personal/loans/any-id', { method: 'DELETE', ...as(sid) }),
      postJson('/api/me/personal/loans/any-id/rates', sid, {
        fromDate: '2026-02-01',
        partAMicro: 70_000,
        partBMicro: 25_000,
      }),
      postJson('/api/me/personal/loans/any-id/figures', sid, {
        date: '2026-02-01',
        principalLeft: 1_000_000_000,
      }),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(403);
    }
  });

  it('second account -> 404 on GET/PUT/DELETE/rates/figures', async () => {
    setVnDate('2026-02-01');
    const { sid: sidA } = await setupUser('u-loan-owner-a', 'OwnerA');
    const { sid: sidB } = await setupUser('u-loan-other-b', 'OtherB');

    const loanA = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sidA, sampleLoanInput()),
      )
    ).loan;

    const responses = await Promise.all([
      call(`/api/me/personal/loans/${loanA.id}`, as(sidB)),
      postJson(`/api/me/personal/loans/${loanA.id}`, sidB, sampleLoanInput(), 'PUT'),
      call(`/api/me/personal/loans/${loanA.id}`, { method: 'DELETE', ...as(sidB) }),
      postJson(`/api/me/personal/loans/${loanA.id}/rates`, sidB, {
        fromDate: '2026-02-01',
        partAMicro: 80_000,
        partBMicro: 20_000,
      }),
      postJson(`/api/me/personal/loans/${loanA.id}/figures`, sidB, {
        date: '2026-02-01',
        principalLeft: 1_900_000_000,
      }),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(404);
    }

    // B's list does not include A's loan
    const listB = await json<ContractLoansResponse>(
      await call('/api/me/personal/loans', as(sidB)),
    );
    expect(listB.loans).toEqual([]);
  });

  it('delete removes rates, figures, payments', async () => {
    setVnDate('2026-02-10');
    const { sid } = await setupUser('u-loan-del', 'LoanDel');

    const created = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({
            fees: [{ fromMonth: 1, feeBps: 100 }],
          }),
        ),
      )
    ).loan;

    // Add a rate and a figure
    expect(
      (
        await postJson(`/api/me/personal/loans/${created.id}/rates`, sid, {
          fromDate: '2026-02-01',
          partAMicro: 80_000,
          partBMicro: 20_000,
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await postJson(`/api/me/personal/loans/${created.id}/figures`, sid, {
          date: '2026-02-05',
          principalLeft: 1_900_000_000,
        })
      ).status,
    ).toBe(201);

    // Seed a payment row directly (payment routes are added in Task 5)
    await env.DB.prepare(
      "INSERT INTO personal_contract_loan_payments (id, loan_id, user_id, date, part, amount, transaction_id, source, created_at) VALUES ('pay-1', ?, 'u-loan-del', '2026-02-01', 'principal', 50000000, NULL, 'other', '2026-02-01T00:00:00.000Z')",
    )
      .bind(created.id)
      .run();

    const delRes = await call(`/api/me/personal/loans/${created.id}`, {
      method: 'DELETE',
      ...as(sid),
    });
    expect(delRes.status).toBe(200);

    // Loan is gone
    expect((await call(`/api/me/personal/loans/${created.id}`, as(sid))).status).toBe(404);

    // Cascaded child rows are gone
    const [ratesCount, feesCount, figsCount, paysCount] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS n FROM personal_contract_loan_rates WHERE loan_id = ?')
        .bind(created.id)
        .first<{ n: number }>(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM personal_contract_loan_fees WHERE loan_id = ?')
        .bind(created.id)
        .first<{ n: number }>(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM personal_contract_loan_figures WHERE loan_id = ?')
        .bind(created.id)
        .first<{ n: number }>(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM personal_contract_loan_payments WHERE loan_id = ?')
        .bind(created.id)
        .first<{ n: number }>(),
    ]);

    expect(ratesCount?.n).toBe(0);
    expect(feesCount?.n).toBe(0);
    expect(figsCount?.n).toBe(0);
    expect(paysCount?.n).toBe(0);
  });

  it('upcoming returns only the next interest item (no extra_principal)', async () => {
    setVnDate('2026-02-01');
    const userId = 'u-loan-upcoming';
    const { sid } = await setupUser(userId, 'Upcoming');

    const mainLoan = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({
            name: 'Techcombank – HĐ chính',
            principal: 2_000_000_000,
            rates: [{ fromDate: '2026-01-01', partAMicro: 85_000, partBMicro: 25_000 }],
          }),
        ),
      )
    ).loan;

    const mainDetail = (
      await json<ContractLoanResponse>(await call(`/api/me/personal/loans/${mainLoan.id}`, as(sid)))
    ).loan;

    expect(mainDetail.upcoming).toEqual([
      {
        kind: 'interest',
        date: mainDetail.state.nextInterestDate,
        amount: mainDetail.state.nextInterestEstimate,
      },
    ]);
  });

  it('rejects rate fromDate before startDate and graceEnd outside [startDate, endDate]', async () => {
    setVnDate('2026-01-10');
    const { sid } = await setupUser('u-loan-bounds', 'LoanBounds');

    // Rate before startDate on POST /loans -> 422
    expect(
      (
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({
            startDate: '2026-01-01',
            rates: [{ fromDate: '2025-12-15', partAMicro: 70_000, partBMicro: 25_000 }],
          }),
        )
      ).status,
    ).toBe(422);

    // graceEnd before startDate -> 422
    expect(
      (
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({
            startDate: '2026-01-01',
            endDate: '2036-01-01',
            graceEnd: '2025-12-31',
          }),
        )
      ).status,
    ).toBe(422);

    // graceEnd after endDate -> 422
    expect(
      (
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({
            startDate: '2026-01-01',
            endDate: '2036-01-01',
            graceEnd: '2036-01-02',
          }),
        )
      ).status,
    ).toBe(422);

    // Valid loan, then POST /rates with fromDate before startDate -> 422
    const created = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput()),
      )
    ).loan;
    expect(
      (
        await postJson(`/api/me/personal/loans/${created.id}/rates`, sid, {
          fromDate: '2025-12-31',
          partAMicro: 80_000,
          partBMicro: 20_000,
        })
      ).status,
    ).toBe(422);
  });

  it('exposes endLump for free-principal loans, null for equal-principal, and matches upcoming interest with schedule[0]', async () => {
    setVnDate('2026-12-02');
    const userId = 'u-loan-lump-consistency';
    const { sid } = await setupUser(userId, 'LumpConsistency');

    const freeLoan = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({
            principal: 2_650_000_000,
            startDate: '2024-12-25',
            endDate: '2044-12-25',
            interest: { kind: 'yearly', mmdd: '12-25' },
            principalMode: 'free',
            rates: [{ fromDate: '2024-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
          }),
        ),
      )
    ).loan;
    expect(freeLoan.endLump).toEqual({ date: '2044-12-25', amount: 2_650_000_000 });

    // Record a mid-period 50M principal payment on 2026-11-10 -> principal drops to 2.6B
    const payRes = await postJson(`/api/me/personal/loans/${freeLoan.id}/payments`, sid, {
      part: 'principal',
      amount: 50_000_000,
      date: '2026-11-10',
      source: 'other',
    });
    expect(payRes.status).toBe(201);

    const detail = (
      await json<ContractLoanResponse>(await call(`/api/me/personal/loans/${freeLoan.id}`, as(sid)))
    ).loan;
    expect(detail.endLump).toEqual({ date: '2044-12-25', amount: 2_600_000_000 });
    const upcomingInterest = detail.upcoming.find((u) => u.kind === 'interest')!;
    expect(upcomingInterest.date).toBe('2026-12-25');
    expect(detail.schedule[0]!.date).toBe('2026-12-25');
    expect(upcomingInterest.amount).toBe(251_151_370);
    expect(detail.schedule[0]!.interest).toBe(upcomingInterest.amount);

    // Equal-principal loan has no end-date balloon
    const eqLoan = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({
            name: 'Equal loan',
            principal: 240_000_000,
            startDate: '2026-01-15',
            endDate: '2028-01-15',
            interest: { kind: 'monthly', day: 15 },
            principalMode: 'equal',
            rates: [{ fromDate: '2026-01-15', partAMicro: 70_000, partBMicro: 25_000 }],
          }),
        ),
      )
    ).loan;
    expect(eqLoan.endLump).toBeNull();
  });

  it('DELETE /me/personal/loans/:id/figures/:figureId deletes figure, returns loan + change, and 404s for other users', async () => {
    setVnDate('2026-02-10');
    const { sid: sidA } = await setupUser('u-loan-fig-del-a', 'FigDelA');
    const { sid: sidB } = await setupUser('u-loan-fig-del-b', 'FigDelB');

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sidA, sampleLoanInput()),
      )
    ).loan;

    const addFig = await json<{ figure: { id: string }; loan: ContractLoanResponse['loan'] }>(
      await postJson(`/api/me/personal/loans/${loan.id}/figures`, sidA, {
        date: '2026-02-05',
        principalLeft: 1_800_000_000,
      }),
    );
    expect(addFig.loan.state.principalLeft).toBe(1_800_000_000);

    // Other user gets 404
    const otherDel = await call(
      `/api/me/personal/loans/${loan.id}/figures/${addFig.figure.id}`,
      { method: 'DELETE', ...as(sidB) },
    );
    expect(otherDel.status).toBe(404);

    // Owner deletes figure -> principalLeft reverts to 2B and change is returned
    const delRes = await call(
      `/api/me/personal/loans/${loan.id}/figures/${addFig.figure.id}`,
      { method: 'DELETE', ...as(sidA) },
    );
    expect(delRes.status).toBe(200);
    const delBody = await json<{
      ok: true;
      loan: ContractLoanResponse['loan'];
      change: { nextInterest: [number, number] };
    }>(delRes);
    expect(delBody.ok).toBe(true);
    expect(delBody.loan.figures).toHaveLength(0);
    expect(delBody.loan.state.principalLeft).toBe(2_000_000_000);
    expect(delBody.change.nextInterest[1]).toBeGreaterThan(delBody.change.nextInterest[0]);

    // Deleting again -> 404
    const delAgain = await call(
      `/api/me/personal/loans/${loan.id}/figures/${addFig.figure.id}`,
      { method: 'DELETE', ...as(sidA) },
    );
    expect(delAgain.status).toBe(404);
  });

  it('PUT /me/personal/loans/:id moves first rate when startDate changes and first rate sat on old startDate', async () => {
    setVnDate('2026-02-10');
    const { sid } = await setupUser('u-loan-move-start', 'MoveStart');

    const created = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({
            startDate: '2026-01-10',
            rates: [{ fromDate: '2026-01-10', partAMicro: 70_000, partBMicro: 25_000 }],
          }),
        ),
      )
    ).loan;
    expect(created.rates[0]!.fromDate).toBe('2026-01-10');

    // Edit startDate without passing rates -> first rate moves to new startDate
    const { rates: _omit, ...withoutRates } = sampleLoanInput({ startDate: '2026-01-20' });
    const putRes = await postJson(`/api/me/personal/loans/${created.id}`, sid, withoutRates, 'PUT');
    expect(putRes.status).toBe(200);
    const updated = (await json<ContractLoanResponse>(putRes)).loan;
    expect(updated.startDate).toBe('2026-01-20');
    expect(updated.rates).toHaveLength(1);
    expect(updated.rates[0]!.fromDate).toBe('2026-01-20');
  });

  it('rejects foreign fundWalletId on loan create with 404', async () => {
    setVnDate('2026-02-10');
    const { sid: sidA } = await setupUser('u-loan-fw-a', 'FwA');
    const { sid: sidB } = await setupUser('u-loan-fw-b', 'FwB');

    const walletB = (
      await json<WalletDetailResponse>(
        await addWallet(sidB, { name: 'B Wallet', currency: 'VND', startAmount: 0, startDate: '2026-01-01' }),
      )
    ).wallet;

    const res = await postJson(
      '/api/me/personal/loans',
      sidA,
      sampleLoanInput({ fundWalletId: walletB.id }),
    );
    expect(res.status).toBe(404);
  });

  it('rejects non-saving fundWalletId with 422 on POST and PUT, accepts saving wallet', async () => {
    setVnDate('2026-02-10');
    const { sid } = await setupUser('u-loan-saving-fw', 'SavingFw');

    const everydayWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Ví thường',
          currency: 'VND',
          kind: 'everyday',
          startAmount: 0,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;
    const investWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Ví đầu tư',
          currency: 'VND',
          kind: 'investment',
          startAmount: 0,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;
    const savingWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Quỹ nhà',
          currency: 'VND',
          kind: 'saving',
          startAmount: 0,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    expect(
      (
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ fundWalletId: everydayWallet.id }),
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ fundWalletId: investWallet.id }),
        )
      ).status,
    ).toBe(422);

    const createRes = await postJson(
      '/api/me/personal/loans',
      sid,
      sampleLoanInput({ fundWalletId: savingWallet.id }),
    );
    expect(createRes.status).toBe(201);
    const created = (await json<ContractLoanResponse>(createRes)).loan;
    expect(created.fundWalletId).toBe(savingWallet.id);

    // PUT changing fundWalletId to non-saving -> 422
    expect(
      (
        await postJson(
          `/api/me/personal/loans/${created.id}`,
          sid,
          sampleLoanInput({ fundWalletId: everydayWallet.id }),
          'PUT',
        )
      ).status,
    ).toBe(422);
  });

  it('reads/writes minPrincipalPerYear and defaults shortenOnPrepay to true', async () => {
    setVnDate('2026-02-10');
    const { sid } = await setupUser('u-loan-min-yr', 'MinYr');

    const { shortenOnPrepay: _omit, ...inputWithoutShorten } = sampleLoanInput({
      minPrincipalPerYear: 120_000_000,
    });
    const createRes = await postJson('/api/me/personal/loans', sid, inputWithoutShorten);
    expect(createRes.status).toBe(201);
    const created = (await json<ContractLoanResponse>(createRes)).loan;
    expect(created.minPrincipalPerYear).toBe(120_000_000);
    expect(created.shortenOnPrepay).toBe(true);

    // Update minPrincipalPerYear via PUT
    const putRes = await postJson(
      `/api/me/personal/loans/${created.id}`,
      sid,
      sampleLoanInput({ minPrincipalPerYear: 100_000_000 }),
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const updated = (await json<ContractLoanResponse>(putRes)).loan;
    expect(updated.minPrincipalPerYear).toBe(100_000_000);

    // Negative minPrincipalPerYear -> 422
    const badRes = await postJson(
      '/api/me/personal/loans',
      sid,
      sampleLoanInput({ minPrincipalPerYear: -1 }),
    );
    expect(badRes.status).toBe(422);
  });

  it('archiving, kind-changing, or deleting a fund wallet clears loan fundWalletId, and archived/goal saving wallets are rejected (I2, I3)', async () => {
    setVnDate('2026-02-10');
    const { sid } = await setupUser('u-loan-fund-lifecycle', 'FundLifecycle');

    // Need a default everyday wallet so saving wallets can be archived/deleted
    await addWallet(sid, { name: 'Ví chính', kind: 'everyday', startAmount: 0 });

    const savingForArchive = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Quỹ archive', kind: 'saving', startAmount: 50_000_000 }),
      )
    ).wallet;
    const savingForKind = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Quỹ đổi loại', kind: 'saving', startAmount: 10_000_000 }),
      )
    ).wallet;
    const savingForDelete = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Quỹ xoá', kind: 'saving', startAmount: 0 }),
      )
    ).wallet;
    const savingWithGoal = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Quỹ du lịch',
          kind: 'saving',
          startAmount: 5_000_000,
          savingGoal: { targetAmount: 20_000_000, targetDate: '2027-06-30' },
        }),
      )
    ).wallet;

    // A saving wallet with its own goal can also be a loan's fund wallet
    const goalPostRes = await postJson(
      '/api/me/personal/loans',
      sid,
      sampleLoanInput({ fundWalletId: savingWithGoal.id }),
    );
    expect(goalPostRes.status).toBe(201);

    // Create three loans pointing at the three non-goal saving wallets
    const loanArchive = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ name: 'HĐ archive', fundWalletId: savingForArchive.id }),
        ),
      )
    ).loan;
    const loanKind = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ name: 'HĐ kind', fundWalletId: savingForKind.id }),
        ),
      )
    ).loan;
    const loanDelete = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ name: 'HĐ delete', fundWalletId: savingForDelete.id }),
        ),
      )
    ).loan;

    // PUT with a saving wallet that has its own goal works too; then point the loan back
    const goalPutRes = await postJson(
      `/api/me/personal/loans/${loanArchive.id}`,
      sid,
      sampleLoanInput({ name: 'HĐ archive', fundWalletId: savingWithGoal.id }),
      'PUT',
    );
    expect(goalPutRes.status).toBe(200);
    const putBackRes = await postJson(
      `/api/me/personal/loans/${loanArchive.id}`,
      sid,
      sampleLoanInput({ name: 'HĐ archive', fundWalletId: savingForArchive.id }),
      'PUT',
    );
    expect(putBackRes.status).toBe(200);

    // 1. Archive -> loan.fundWalletId becomes null
    const archiveRes = await postJson(
      `/api/me/personal/wallets/${savingForArchive.id}`,
      sid,
      { archived: true },
      'PATCH',
    );
    expect(archiveRes.status).toBe(200);
    const afterArchive = (
      await json<ContractLoanResponse>(
        await call(`/api/me/personal/loans/${loanArchive.id}`, as(sid)),
      )
    ).loan;
    expect(afterArchive.fundWalletId).toBeNull();

    // Archived saving wallet is rejected as fundWalletId (422)
    expect(
      (
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ fundWalletId: savingForArchive.id }),
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await postJson(
          `/api/me/personal/loans/${loanArchive.id}`,
          sid,
          sampleLoanInput({ name: 'HĐ archive', fundWalletId: savingForArchive.id }),
          'PUT',
        )
      ).status,
    ).toBe(422);

    // 2. Kind change away from saving -> loan.fundWalletId becomes null
    const kindRes = await postJson(
      `/api/me/personal/wallets/${savingForKind.id}`,
      sid,
      { kind: 'everyday' },
      'PATCH',
    );
    expect(kindRes.status).toBe(200);
    const afterKind = (
      await json<ContractLoanResponse>(
        await call(`/api/me/personal/loans/${loanKind.id}`, as(sid)),
      )
    ).loan;
    expect(afterKind.fundWalletId).toBeNull();

    // 3. Delete saving wallet -> loan.fundWalletId becomes null
    const delRes = await call(`/api/me/personal/wallets/${savingForDelete.id}`, {
      method: 'DELETE',
      ...as(sid),
    });
    expect(delRes.status).toBe(200);
    const afterDelete = (
      await json<ContractLoanResponse>(
        await call(`/api/me/personal/loans/${loanDelete.id}`, as(sid)),
      )
    ).loan;
    expect(afterDelete.fundWalletId).toBeNull();
  });

  it('GET part-defaults returns contractTagId from payments (surviving loan rename), falls back by name when no payments, and 404s for another user (I7)', async () => {
    setVnDate('2026-02-10');
    const { sid } = await setupUser('u-loan-tag-id', 'TagIdOwner');
    const { sid: sidOther } = await setupUser('u-loan-tag-id-other', 'TagIdOther');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví chính', kind: 'everyday', startAmount: 500_000_000 }),
      )
    ).wallet;

    const created = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ name: 'Vay nhà A' }),
        ),
      )
    ).loan;

    // Another user -> 404
    const otherRes = await call(`/api/me/personal/loans/${created.id}/part-defaults`, as(sidOther));
    expect(otherRes.status).toBe(404);

    // No payments and no matching tag yet -> contractTagId is null
    const initialDefaults = await json<ContractLoanPartDefaultsResponse>(
      await call(`/api/me/personal/loans/${created.id}/part-defaults`, as(sid)),
    );
    expect(initialDefaults.contractTagId).toBeNull();

    // Create a tag matching contractTagName('Vay nhà A') = 'HĐ-vay-nhà-a' via an unrelated entry
    const seedTagEntry = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      categoryId: 'u-loan-tag-id:food',
      amount: 100_000,
      date: '2026-02-01',
      tags: ['HĐ-vay-nhà-a'],
    });
    expect(seedTagEntry.status).toBe(201);

    const fallbackDefaults = await json<ContractLoanPartDefaultsResponse>(
      await call(`/api/me/personal/loans/${created.id}/part-defaults`, as(sid)),
    );
    expect(fallbackDefaults.contractTagId).toBeTypeOf('string');
    const expectedTagId = fallbackDefaults.contractTagId!;

    // Record two payments with the contract tag (and an extra tag on only one)
    const pay1 = await postJson(`/api/me/personal/loans/${created.id}/payments`, sid, {
      part: 'interest',
      amount: 10_000_000,
      date: '2026-02-10',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: 'u-loan-tag-id:food',
      tags: ['HĐ-vay-nhà-a', 'Lãi', 'ExtraTag'],
    });
    expect(pay1.status).toBe(201);
    const pay2 = await postJson(`/api/me/personal/loans/${created.id}/payments`, sid, {
      part: 'principal',
      amount: 20_000_000,
      date: '2026-02-10',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: 'u-loan-tag-id:food',
      tags: ['HĐ-vay-nhà-a', 'Gốc'],
    });
    expect(pay2.status).toBe(201);

    // Rename the loan so contractTagName(loan.name) no longer matches 'HĐ-vay-nhà-a'
    const renameRes = await postJson(
      `/api/me/personal/loans/${created.id}`,
      sid,
      sampleLoanInput({ name: 'Khoản vay mới đổi tên' }),
      'PUT',
    );
    expect(renameRes.status).toBe(200);

    // contractTagId still resolves to the most-used non-part payment tag id
    const afterRenameDefaults = await json<ContractLoanPartDefaultsResponse>(
      await call(`/api/me/personal/loans/${created.id}/part-defaults`, as(sid)),
    );
    expect(afterRenameDefaults.contractTagId).toBe(expectedTagId);
  });
});

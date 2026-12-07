import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AllocPlanInput,
  AllocPlanResponse,
  AllocPlansResponse,
  ContractLoanResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function putJson(path: string, sid: string, body: unknown) {
  return call(path, {
    method: 'PUT',
    headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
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
    rates: [{ fromDate: '2026-01-01', partAMicro: 70_000, partBMicro: 25_000 }],
    fees: [],
    ...overrides,
  };
}

async function createLoan(sid: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const res = await postJson('/api/me/personal/loans', sid, sampleLoanInput(overrides));
  expect(res.status).toBe(201);
  return (await json<ContractLoanResponse>(res)).loan.id;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_loans').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_day_triggers').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_services').run();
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

describe('personal allocation plan loan lines', () => {
  it('create plan with a fixed loan line returns loans [{loanId, mode: fixed, amount: 35000000, bps: null}]', async () => {
    const { sid } = await setupUser('u-plan-loan-fixed', 'Owner');
    const loanId = await createLoan(sid);

    const input: AllocPlanInput = {
      name: 'Hàng tháng',
      loans: [{ loanId, mode: 'fixed', amount: 35_000_000 }],
    };
    const res = await postJson('/api/me/personal/allocation/plans', sid, input);
    expect(res.status).toBe(201);
    const created = (await json<AllocPlanResponse>(res)).plan;
    expect(created.loans).toEqual([
      { loanId, mode: 'fixed', amount: 35_000_000, bps: null },
    ]);

    const listRes = await call('/api/me/personal/allocation/plans', as(sid));
    expect(listRes.status).toBe(200);
    const list = await json<AllocPlansResponse>(listRes);
    expect(list.plans).toHaveLength(1);
    expect(list.plans[0]!.loans).toEqual([
      { loanId, mode: 'fixed', amount: 35_000_000, bps: null },
    ]);
  });

  it('percent line stores bps 3000 and amount null', async () => {
    const { sid } = await setupUser('u-plan-loan-pct', 'Owner');
    const loanId = await createLoan(sid);

    const res = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Theo tỷ lệ',
      loans: [{ loanId, mode: 'percent', bps: 3000 }],
    });
    expect(res.status).toBe(201);
    const created = (await json<AllocPlanResponse>(res)).plan;
    expect(created.loans).toEqual([
      { loanId, mode: 'percent', amount: null, bps: 3000 },
    ]);

    const list = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(list.plans[0]!.loans).toEqual([
      { loanId, mode: 'percent', amount: null, bps: 3000 },
    ]);
  });

  it('PUT replaces loan lines, preserves order, keeps lines when omitted, and clears on []', async () => {
    const { sid } = await setupUser('u-plan-loan-put', 'Owner');
    const loanA = await createLoan(sid, { name: 'Khoản A' });
    const loanB = await createLoan(sid, { name: 'Khoản B' });
    const loanC = await createLoan(sid, { name: 'Khoản C' });

    const createRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Kế hoạch',
      loans: [
        { loanId: loanA, mode: 'fixed', amount: 20_000_000 },
        { loanId: loanB, mode: 'percent', bps: 1500 },
      ],
    });
    expect(createRes.status).toBe(201);
    const planId = (await json<AllocPlanResponse>(createRes)).plan.id;

    // PUT replaces with a new order: C then A
    const put1 = await putJson(`/api/me/personal/allocation/plans/${planId}`, sid, {
      name: 'Kế hoạch',
      loans: [
        { loanId: loanC, mode: 'percent', bps: 2500 },
        { loanId: loanA, mode: 'fixed', amount: 10_000_000 },
      ],
    });
    expect(put1.status).toBe(200);
    expect((await json<AllocPlanResponse>(put1)).plan.loans).toEqual([
      { loanId: loanC, mode: 'percent', amount: null, bps: 2500 },
      { loanId: loanA, mode: 'fixed', amount: 10_000_000, bps: null },
    ]);

    const list1 = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(list1.plans[0]!.loans).toEqual([
      { loanId: loanC, mode: 'percent', amount: null, bps: 2500 },
      { loanId: loanA, mode: 'fixed', amount: 10_000_000, bps: null },
    ]);

    // PUT without `loans` key keeps existing loan lines
    const putKeep = await putJson(`/api/me/personal/allocation/plans/${planId}`, sid, {
      name: 'Kế hoạch đổi tên',
    });
    expect(putKeep.status).toBe(200);
    expect((await json<AllocPlanResponse>(putKeep)).plan.loans).toEqual([
      { loanId: loanC, mode: 'percent', amount: null, bps: 2500 },
      { loanId: loanA, mode: 'fixed', amount: 10_000_000, bps: null },
    ]);

    const listKeep = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(listKeep.plans[0]!.loans).toEqual([
      { loanId: loanC, mode: 'percent', amount: null, bps: 2500 },
      { loanId: loanA, mode: 'fixed', amount: 10_000_000, bps: null },
    ]);

    // PUT with `loans: []` clears loan lines
    const putClear = await putJson(`/api/me/personal/allocation/plans/${planId}`, sid, {
      name: 'Kế hoạch trống',
      loans: [],
    });
    expect(putClear.status).toBe(200);
    expect((await json<AllocPlanResponse>(putClear)).plan.loans).toEqual([]);

    const listClear = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(listClear.plans[0]!.loans).toEqual([]);
  });

  it('rejects 422: duplicate loanId, fixed without amount, percent bps 0 or 10001, both amount and bps', async () => {
    const { sid } = await setupUser('u-plan-loan-422', 'Owner');
    const loanId = await createLoan(sid);

    const cases: unknown[] = [
      // duplicate loanId
      {
        name: 'Dup',
        loans: [
          { loanId, mode: 'fixed', amount: 1_000_000 },
          { loanId, mode: 'percent', bps: 1000 },
        ],
      },
      // fixed without amount
      {
        name: 'NoAmt',
        loans: [{ loanId, mode: 'fixed' }],
      },
      {
        name: 'NullAmt',
        loans: [{ loanId, mode: 'fixed', amount: null }],
      },
      // percent bps 0
      {
        name: 'Bps0',
        loans: [{ loanId, mode: 'percent', bps: 0 }],
      },
      // percent bps 10001
      {
        name: 'Bps10001',
        loans: [{ loanId, mode: 'percent', bps: 10001 }],
      },
      // both amount and bps (fixed)
      {
        name: 'BothFixed',
        loans: [{ loanId, mode: 'fixed', amount: 1_000_000, bps: 1000 }],
      },
      // both amount and bps (percent)
      {
        name: 'BothPercent',
        loans: [{ loanId, mode: 'percent', amount: 1_000_000, bps: 1000 }],
      },
    ];

    for (const body of cases) {
      const res = await postJson('/api/me/personal/allocation/plans', sid, body);
      expect(res.status).toBe(422);
    }
  });

  it("rejects 404 for another user's loan, and rejects 422 for paid_by 'other' and archived loans", async () => {
    const { sid: sidA } = await setupUser('u-plan-loan-a', 'OwnerA');
    const { sid: sidB } = await setupUser('u-plan-loan-b', 'OwnerB');

    const otherUserLoanId = await createLoan(sidB, { name: 'Khoản của B' });
    const wifeLoanId = await createLoan(sidA, { name: 'HĐ vợ trả', paidBy: 'other' });
    const archivedLoanId = await createLoan(sidA, { name: 'HĐ cũ' });
    await env.DB.prepare('UPDATE personal_contract_loans SET archived_at = ? WHERE id = ?')
      .bind('2026-02-01T00:00:00.000Z', archivedLoanId)
      .run();

    // Another user's loan -> 404
    const resOtherUser = await postJson('/api/me/personal/allocation/plans', sidA, {
      name: 'Other user',
      loans: [{ loanId: otherUserLoanId, mode: 'fixed', amount: 5_000_000 }],
    });
    expect(resOtherUser.status).toBe(404);

    // paid_by = 'other' -> 422
    const resWife = await postJson('/api/me/personal/allocation/plans', sidA, {
      name: 'Wife loan',
      loans: [{ loanId: wifeLoanId, mode: 'fixed', amount: 5_000_000 }],
    });
    expect(resWife.status).toBe(422);

    // archived loan -> 422
    const resArchived = await postJson('/api/me/personal/allocation/plans', sidA, {
      name: 'Archived loan',
      loans: [{ loanId: archivedLoanId, mode: 'fixed', amount: 5_000_000 }],
    });
    expect(resArchived.status).toBe(422);
  });

  it('deleting the loan removes the line', async () => {
    const { sid } = await setupUser('u-plan-loan-del', 'Owner');
    const loanId = await createLoan(sid);

    const createRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Kế hoạch',
      loans: [{ loanId, mode: 'fixed', amount: 15_000_000 }],
    });
    expect(createRes.status).toBe(201);

    const delRes = await call(`/api/me/personal/loans/${loanId}`, {
      method: 'DELETE',
      headers: { Cookie: `sid=${sid}` },
    });
    expect(delRes.status).toBe(200);

    const list = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(list.plans).toHaveLength(1);
    expect(list.plans[0]!.loans).toEqual([]);
  });

  it('editing a loan to paidBy other removes its plan lines and subsequent plan PUT with remaining lines succeeds', async () => {
    const { sid } = await setupUser('u-plan-loan-paidby-other', 'Owner');
    const loanA = await createLoan(sid, { name: 'Khoản A' });
    const loanB = await createLoan(sid, { name: 'Khoản B' });

    const createRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Kế hoạch chính',
      loans: [
        { loanId: loanA, mode: 'fixed', amount: 25_000_000 },
        { loanId: loanB, mode: 'percent', bps: 1500 },
      ],
    });
    expect(createRes.status).toBe(201);
    const planId = (await json<AllocPlanResponse>(createRes)).plan.id;

    // Edit loanA to paidBy: 'other'
    const editRes = await putJson(
      `/api/me/personal/loans/${loanA}`,
      sid,
      sampleLoanInput({ name: 'Khoản A', paidBy: 'other' }),
    );
    expect(editRes.status).toBe(200);

    // GET plans shows no line for loanA, only loanB remains
    const listAfterEdit = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(listAfterEdit.plans).toHaveLength(1);
    expect(listAfterEdit.plans[0]!.loans).toEqual([
      { loanId: loanB, mode: 'percent', amount: null, bps: 1500 },
    ]);

    // PUT plan with remaining lines succeeds
    const putPlanRes = await putJson(`/api/me/personal/allocation/plans/${planId}`, sid, {
      name: 'Kế hoạch đã cập nhật',
      loans: [{ loanId: loanB, mode: 'percent', bps: 2000 }],
    });
    expect(putPlanRes.status).toBe(200);
    expect((await json<AllocPlanResponse>(putPlanRes)).plan.loans).toEqual([
      { loanId: loanB, mode: 'percent', amount: null, bps: 2000 },
    ]);
  });

  it('PUT omitting a now-archived loan succeeds, and paid-off loans are accepted', async () => {
    const { sid } = await setupUser('u-plan-loan-m9', 'Owner');
    const loanArchivedLater = await createLoan(sid, { name: 'Khoản lưu trữ sau' });
    const loanPaidOff = await createLoan(sid, { name: 'Khoản đã trả xong' });

    const createRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Kế hoạch',
      loans: [
        { loanId: loanArchivedLater, mode: 'fixed', amount: 10_000_000 },
        { loanId: loanPaidOff, mode: 'fixed', amount: 5_000_000 },
      ],
    });
    expect(createRes.status).toBe(201);
    const planId = (await json<AllocPlanResponse>(createRes)).plan.id;

    // Pay off loanPaidOff and archive loanArchivedLater directly in DB
    const payRes = await postJson(`/api/me/personal/loans/${loanPaidOff}/payments`, sid, {
      part: 'principal',
      amount: 2_000_000_000,
      date: '2026-06-01',
      source: 'other',
    });
    expect(payRes.status).toBe(201);
    await env.DB.prepare('UPDATE personal_contract_loans SET archived_at = ? WHERE id = ?')
      .bind('2026-06-02T00:00:00.000Z', loanArchivedLater)
      .run();

    // PUT omitting the archived loan and keeping the paid-off loan succeeds
    const putRes = await putJson(`/api/me/personal/allocation/plans/${planId}`, sid, {
      name: 'Kế hoạch sau khi lưu trữ',
      loans: [{ loanId: loanPaidOff, mode: 'fixed', amount: 5_000_000 }],
    });
    expect(putRes.status).toBe(200);
    expect((await json<AllocPlanResponse>(putRes)).plan.loans).toEqual([
      { loanId: loanPaidOff, mode: 'fixed', amount: 5_000_000, bps: null },
    ]);
  });

  it('plans without loan lines return loans: []', async () => {
    const { sid } = await setupUser('u-plan-loan-empty', 'Owner');

    const createRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Không có khoản vay',
    });
    expect(createRes.status).toBe(201);
    const created = (await json<AllocPlanResponse>(createRes)).plan;
    expect(created.loans).toEqual([]);

    const list = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(list.plans).toHaveLength(1);
    expect(list.plans[0]!.loans).toEqual([]);
  });

  it('percent loans count toward the 10000 bps total with kinds while fixed loans do not', async () => {
    const { sid } = await setupUser('u-plan-loan-pct-sum', 'Owner');
    const walletRes = await addWallet(sid, {
      name: 'Ví chính',
      currency: 'VND',
      startAmount: 0,
      startDate: '2026-01-01',
    });
    expect(walletRes.status).toBe(201);
    const loanPct = await createLoan(sid, { name: 'Vay %' });
    const loanFixed = await createLoan(sid, { name: 'Vay cố định' });

    const createKind = async (name: string) => {
      const res = await postJson('/api/me/personal/categories', sid, {
        type: 'expense',
        name,
        icon: 'tag',
        parentId: null,
      });
      expect(res.status).toBe(201);
      return (await json<{ category: { id: string } }>(res)).category.id;
    };
    const k1 = await createKind('Tiết kiệm');
    const k2 = await createKind('ETF');
    const k3 = await createKind('Crypto');

    // 40 + 35 + 5 + 20% loan (+ fixed loan) = 10000 bps -> 201
    const okRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: '40/35/5 + 20% loan',
      kinds: [
        { targetType: 'category', targetId: k1, targetBps: 4000 },
        { targetType: 'category', targetId: k2, targetBps: 3500 },
        { targetType: 'category', targetId: k3, targetBps: 500 },
      ],
      loans: [
        { loanId: loanPct, mode: 'percent', bps: 2000 },
        { loanId: loanFixed, mode: 'fixed', amount: 10_000_000 },
      ],
    });
    expect(okRes.status).toBe(201);
    const plan = (await json<AllocPlanResponse>(okRes)).plan;

    // Under 10000 (40 + 35 + 5 + 10 = 90%) -> 422
    const underRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Under',
      kinds: [
        { targetType: 'category', targetId: k1, targetBps: 4000 },
        { targetType: 'category', targetId: k2, targetBps: 3500 },
        { targetType: 'category', targetId: k3, targetBps: 500 },
      ],
      loans: [{ loanId: loanPct, mode: 'percent', bps: 1000 }],
    });
    expect(underRes.status).toBe(422);

    // Over 10000 (100% kinds + 20% loan = 120%) -> 422
    const overRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Over',
      kinds: [{ targetType: 'category', targetId: k1, targetBps: 10000 }],
      loans: [{ loanId: loanPct, mode: 'percent', bps: 2000 }],
    });
    expect(overRes.status).toBe(422);

    // Empty kinds with percent loans > 10000 (60% + 50% = 110%) -> 422
    const loansOverRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Loans Over',
      kinds: [],
      loans: [
        { loanId: loanPct, mode: 'percent', bps: 6000 },
        { loanId: loanFixed, mode: 'percent', bps: 5000 },
      ],
    });
    expect(loansOverRes.status).toBe(422);

    // PUT omitting `loans` validates `kinds` against stored percent loan (2000 bps)
    const putBadRes = await putJson(`/api/me/personal/allocation/plans/${plan.id}`, sid, {
      name: '40/35/5 + 20% loan',
      kinds: [{ targetType: 'category', targetId: k1, targetBps: 10000 }],
    });
    expect(putBadRes.status).toBe(422);

    const putOkRes = await putJson(`/api/me/personal/allocation/plans/${plan.id}`, sid, {
      name: '80% + 20% loan',
      kinds: [{ targetType: 'category', targetId: k1, targetBps: 8000 }],
    });
    expect(putOkRes.status).toBe(200);
    expect((await json<AllocPlanResponse>(putOkRes)).plan.loans).toEqual([
      { loanId: loanPct, mode: 'percent', amount: null, bps: 2000 },
      { loanId: loanFixed, mode: 'fixed', amount: 10_000_000, bps: null },
    ]);
  });
});

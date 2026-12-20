import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  ContractLoanDisbursementDeleteResponse,
  ContractLoanDisbursementResponse,
  ContractLoanResponse,
  WalletDetailResponse,
  WalletDetailsResponse,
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
    name: 'HĐ nhà Q7',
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

async function getWalletBalance(sid: string, walletId: string): Promise<number> {
  const res = await call('/api/me/personal/wallets', as(sid));
  const body = await json<WalletDetailsResponse>(res);
  return body.wallets.find((w) => w.id === walletId)!.balance;
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_day_triggers').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_lines').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plans').run();
  await env.DB.prepare('DELETE FROM personal_loan_fund_settings').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_part_defaults').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_disbursements').run();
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

describe('personal contract loan disbursements', () => {
  it('POST creates an income entry in Đi vay and disbursement, raising principalLeft, totalDisbursed, and wallet balance', async () => {
    setVnDate('2026-02-20');
    const { sid } = await setupUser('u-ld-1', 'LD1');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'everyday', name: 'VCB', startAmount: 100_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput()),
      )
    ).loan;
    expect(loan.disbursements).toEqual([]);
    expect(loan.totalDisbursed).toBe(2_000_000_000);

    const res = await postJson(`/api/me/personal/loans/${loan.id}/disbursements`, sid, {
      date: '2026-02-10',
      amount: 500_000_000,
      walletId: wallet.id,
      note: 'Giải ngân đợt 2',
    });
    expect(res.status).toBe(201);
    const body = await json<ContractLoanDisbursementResponse>(res);

    expect(body.disbursement).toMatchObject({
      date: '2026-02-10',
      amount: 500_000_000,
    });
    expect(body.disbursement.transactionId).toBeTruthy();

    expect(body.entry).toMatchObject({
      id: body.disbursement.transactionId,
      type: 'income',
      walletId: wallet.id,
      categoryId: 'u-ld-1:borrow',
      amount: 500_000_000,
      date: '2026-02-10',
      time: null,
      note: 'Giải ngân đợt 2',
      excludeFromReports: false,
    });
    expect(body.entry.tags).toEqual(['HĐ-hđ-nhà-q7']);

    expect(body.loan.state.principalLeft).toBe(2_500_000_000);
    expect(body.loan.totalDisbursed).toBe(2_500_000_000);
    expect(body.loan.disbursements).toHaveLength(1);
    expect(body.loan.disbursements[0]!.id).toBe(body.disbursement.id);

    expect(await getWalletBalance(sid, wallet.id)).toBe(600_000_000);
  });

  it('DELETE removes both the disbursement and its linked transaction and restores balances', async () => {
    setVnDate('2026-02-20');
    const { sid } = await setupUser('u-ld-2', 'LD2');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'everyday', name: 'VCB', startAmount: 100_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput()),
      )
    ).loan;

    const created = await json<ContractLoanDisbursementResponse>(
      await postJson(`/api/me/personal/loans/${loan.id}/disbursements`, sid, {
        date: '2026-02-10',
        amount: 300_000_000,
        walletId: wallet.id,
      }),
    );
    expect(created.entry.note).toBe('HĐ nhà Q7');
    expect(await getWalletBalance(sid, wallet.id)).toBe(400_000_000);

    const delRes = await call(
      `/api/me/personal/loans/${loan.id}/disbursements/${created.disbursement.id}`,
      { method: 'DELETE', headers: { Cookie: `sid=${sid}` } },
    );
    expect(delRes.status).toBe(200);
    const delBody = await json<ContractLoanDisbursementDeleteResponse>(delRes);

    expect(delBody.loan.disbursements).toEqual([]);
    expect(delBody.loan.state.principalLeft).toBe(2_000_000_000);
    expect(delBody.loan.totalDisbursed).toBe(2_000_000_000);
    expect(await getWalletBalance(sid, wallet.id)).toBe(100_000_000);

    const txRow = await env.DB.prepare('SELECT id FROM personal_transactions WHERE id = ?')
      .bind(created.entry.id)
      .first();
    expect(txRow).toBeNull();

    const disbRow = await env.DB.prepare(
      'SELECT id FROM personal_contract_loan_disbursements WHERE id = ?',
    )
      .bind(created.disbursement.id)
      .first();
    expect(disbRow).toBeNull();
  });

  it('returns 404 when accessing another user loan', async () => {
    setVnDate('2026-02-20');
    const owner = await setupUser('u-ld-owner', 'Owner');
    const other = await setupUser('u-ld-other', 'Other');

    const ownerWallet = (
      await json<WalletDetailResponse>(
        await addWallet(owner.sid, { kind: 'everyday', name: 'Owner VCB', startAmount: 0, startDate: '2026-01-01' }),
      )
    ).wallet;
    const otherWallet = (
      await json<WalletDetailResponse>(
        await addWallet(other.sid, { kind: 'everyday', name: 'Other VCB', startAmount: 0, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', owner.sid, sampleLoanInput()),
      )
    ).loan;

    const created = await json<ContractLoanDisbursementResponse>(
      await postJson(`/api/me/personal/loans/${loan.id}/disbursements`, owner.sid, {
        date: '2026-02-10',
        amount: 100_000_000,
        walletId: ownerWallet.id,
      }),
    );

    const postOther = await postJson(`/api/me/personal/loans/${loan.id}/disbursements`, other.sid, {
      date: '2026-02-12',
      amount: 50_000_000,
      walletId: otherWallet.id,
    });
    expect(postOther.status).toBe(404);

    const delOther = await call(
      `/api/me/personal/loans/${loan.id}/disbursements/${created.disbursement.id}`,
      { method: 'DELETE', headers: { Cookie: `sid=${other.sid}` } },
    );
    expect(delOther.status).toBe(404);
  });
});

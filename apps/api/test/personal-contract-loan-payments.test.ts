import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  CategoriesResponse,
  ContractLoanPartDefaultsResponse,
  ContractLoanPaymentDeleteResponse,
  ContractLoanPaymentResponse,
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
  const catsRes = await call('/api/me/personal/categories', as(sid));
  const categories = (await json<CategoriesResponse>(catsRes)).categories;
  const expenseCategories = categories.filter((c) => c.type === 'expense');
  return { sid, expenseCategories };
}

function sampleLoanInput(overrides: Record<string, unknown> = {}) {
  return {
    name: 'HĐ chính',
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

describe('personal contract loan payments & part defaults', () => {
  it('wallet principal payment creates one expense with chosen category, contract and Gốc tags, excludeFromReports true by default, and lowers principalLeft', async () => {
    setVnDate('2026-02-15');
    const { sid, expenseCategories } = await setupUser('u-lp-1', 'LP1');
    const cat = expenseCategories[0]!;

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'saving', name: 'Quỹ nhà', startAmount: 500_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput({ fundWalletId: wallet.id })),
      )
    ).loan;

    const payRes = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'principal',
      amount: 100_000_000,
      date: '2026-02-15',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: cat.id,
      note: 'Trả gốc đợt 1',
    });
    expect(payRes.status).toBe(201);
    const body = await json<ContractLoanPaymentResponse>(payRes);

    expect(body.payment).toMatchObject({
      part: 'principal',
      amount: 100_000_000,
      date: '2026-02-15',
      source: 'wallet',
    });
    expect(body.payment.transactionId).toBeTruthy();

    expect(body.entry).not.toBeNull();
    expect(body.entry).toMatchObject({
      id: body.payment.transactionId,
      type: 'expense',
      walletId: wallet.id,
      categoryId: cat.id,
      amount: 100_000_000,
      date: '2026-02-15',
      excludeFromReports: true,
      note: 'Trả gốc đợt 1',
    });
    expect(body.entry!.tags).toEqual(['HĐ-hđ-chính', 'Gốc']);

    // Loan principalLeft dropped by 100M
    expect(body.loan.state.principalLeft).toBe(1_900_000_000);
    expect(body.loan.payments).toHaveLength(1);
    expect(body.loan.payments[0]!.id).toBe(body.payment.id);

    // Wallet balance dropped by 100M
    expect(await getWalletBalance(sid, wallet.id)).toBe(400_000_000);
  });

  it('interest payment defaults to counted in reports and tag Lãi', async () => {
    setVnDate('2026-02-15');
    const { sid, expenseCategories } = await setupUser('u-lp-2', 'LP2');
    const cat = expenseCategories[0]!;

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'saving', name: 'Quỹ nhà', startAmount: 100_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput({ name: 'Nhà Q7', fundWalletId: wallet.id })),
      )
    ).loan;

    const payRes = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'interest',
      amount: 15_000_000,
      date: '2026-02-15',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: cat.id,
    });
    expect(payRes.status).toBe(201);
    const body = await json<ContractLoanPaymentResponse>(payRes);

    expect(body.entry).not.toBeNull();
    expect(body.entry!.excludeFromReports).toBe(false);
    expect(body.entry!.tags).toEqual(['HĐ-nhà-q7', 'Lãi']);
    // Interest payment does not reduce principal
    expect(body.loan.state.principalLeft).toBe(2_000_000_000);
  });

  it('source other creates no transaction and no wallet change', async () => {
    setVnDate('2026-02-15');
    const { sid } = await setupUser('u-lp-3', 'LP3');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'saving', name: 'Quỹ nhà', startAmount: 200_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ paidBy: 'other', fundWalletId: wallet.id }),
        ),
      )
    ).loan;

    const syncBefore = await env.DB.prepare(
      'SELECT version FROM personal_sync_state WHERE user_id = ?',
    )
      .bind('u-lp-3')
      .first<{ version: number }>();

    const payRes = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'principal',
      amount: 50_000_000,
      date: '2026-02-15',
      source: 'other',
    });
    expect(payRes.status).toBe(201);
    const body = await json<ContractLoanPaymentResponse>(payRes);

    expect(body.entry).toBeNull();
    expect(body.payment.transactionId).toBeNull();
    expect(body.payment.source).toBe('other');
    expect(body.loan.state.principalLeft).toBe(1_950_000_000);

    // Personal sync version bumped so other devices see the outside payment
    const syncAfter = await env.DB.prepare(
      'SELECT version FROM personal_sync_state WHERE user_id = ?',
    )
      .bind('u-lp-3')
      .first<{ version: number }>();
    expect(syncAfter?.version).toBe((syncBefore?.version ?? 0) + 1);

    // Wallet untouched and no personal_transactions created
    expect(await getWalletBalance(sid, wallet.id)).toBe(200_000_000);
    const txCount = await env.DB.prepare(
      'SELECT COUNT(*) as c FROM personal_transactions WHERE user_id = ?',
    )
      .bind('u-lp-3')
      .first<{ c: number }>();
    expect(txCount?.c).toBe(0);
  });

  it('part defaults remember the last category and report choice per loan+part', async () => {
    setVnDate('2026-02-15');
    const { sid, expenseCategories } = await setupUser('u-lp-4', 'LP4');
    const catA = expenseCategories[0]!;
    const catB = expenseCategories[1]!;

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'saving', name: 'Quỹ nhà', startAmount: 500_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ name: 'Nhà chính', fundWalletId: wallet.id }),
        ),
      )
    ).loan;

    // Initial defaults before any payment
    const initRes = await call(`/api/me/personal/loans/${loan.id}/part-defaults`, as(sid));
    expect(initRes.status).toBe(200);
    const initDefaults = await json<ContractLoanPartDefaultsResponse>(initRes);
    expect(initDefaults).toEqual({
      principal: { categoryId: null, excludeFromReports: true, tags: ['HĐ-nhà-chính', 'Gốc'] },
      interest: { categoryId: null, excludeFromReports: false, tags: ['HĐ-nhà-chính', 'Lãi'] },
      fee: { categoryId: null, excludeFromReports: false, tags: ['HĐ-nhà-chính', 'Phí'] },
      contractTagId: null,
    });

    // Record principal payment with catA and excludeFromReports: false (overriding default)
    const p1 = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'principal',
      amount: 10_000_000,
      date: '2026-02-15',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: catA.id,
      excludeFromReports: false,
    });
    expect(p1.status).toBe(201);

    // Record interest payment with catB and excludeFromReports: true
    const p2 = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'interest',
      amount: 5_000_000,
      date: '2026-02-15',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: catB.id,
      excludeFromReports: true,
    });
    expect(p2.status).toBe(201);

    // Defaults now reflect the saved choices per part
    const afterRes = await call(`/api/me/personal/loans/${loan.id}/part-defaults`, as(sid));
    expect(afterRes.status).toBe(200);
    const afterDefaults = await json<ContractLoanPartDefaultsResponse>(afterRes);
    expect(afterDefaults.principal).toEqual({
      categoryId: catA.id,
      excludeFromReports: false,
      tags: ['HĐ-nhà-chính', 'Gốc'],
    });
    expect(afterDefaults.interest).toEqual({
      categoryId: catB.id,
      excludeFromReports: true,
      tags: ['HĐ-nhà-chính', 'Lãi'],
    });
    expect(afterDefaults.fee).toEqual({
      categoryId: null,
      excludeFromReports: false,
      tags: ['HĐ-nhà-chính', 'Phí'],
    });
  });

  it('deleting the wallet transaction removes the loan payment and restores principalLeft', async () => {
    setVnDate('2026-02-15');
    const { sid, expenseCategories } = await setupUser('u-lp-5', 'LP5');
    const cat = expenseCategories[0]!;

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'saving', name: 'Quỹ nhà', startAmount: 500_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput({ fundWalletId: wallet.id })),
      )
    ).loan;

    const payBody = await json<ContractLoanPaymentResponse>(
      await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
        part: 'principal',
        amount: 200_000_000,
        date: '2026-02-15',
        source: 'wallet',
        walletId: wallet.id,
        categoryId: cat.id,
      }),
    );
    expect(payBody.loan.state.principalLeft).toBe(1_800_000_000);
    const txId = payBody.payment.transactionId!;

    // Delete the wallet transaction directly
    const delTxRes = await call(`/api/me/personal/transactions/${encodeURIComponent(txId)}`, {
      method: 'DELETE',
      headers: { Cookie: `sid=${sid}` },
    });
    expect(delTxRes.status).toBe(200);

    // Loan payment is gone and principalLeft is back to 2,000,000,000
    const loanAfter = (
      await json<ContractLoanResponse>(await call(`/api/me/personal/loans/${loan.id}`, as(sid)))
    ).loan;
    expect(loanAfter.payments).toHaveLength(0);
    expect(loanAfter.state.principalLeft).toBe(2_000_000_000);
  });

  it('DELETE /me/personal/loans/:id/payments/:paymentId removes the payment and its transaction', async () => {
    setVnDate('2026-02-15');
    const { sid, expenseCategories } = await setupUser('u-lp-6', 'LP6');
    const cat = expenseCategories[0]!;

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'saving', name: 'Quỹ nhà', startAmount: 500_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput({ fundWalletId: wallet.id })),
      )
    ).loan;

    const payBody = await json<ContractLoanPaymentResponse>(
      await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
        part: 'principal',
        amount: 150_000_000,
        date: '2026-02-15',
        source: 'wallet',
        walletId: wallet.id,
        categoryId: cat.id,
      }),
    );
    expect(await getWalletBalance(sid, wallet.id)).toBe(350_000_000);

    const delRes = await call(
      `/api/me/personal/loans/${loan.id}/payments/${payBody.payment.id}`,
      { method: 'DELETE', headers: { Cookie: `sid=${sid}` } },
    );
    expect(delRes.status).toBe(200);
    const delBody = await json<ContractLoanPaymentDeleteResponse>(delRes);
    expect(delBody.ok).toBe(true);
    expect(delBody.loan.payments).toHaveLength(0);
    expect(delBody.loan.state.principalLeft).toBe(2_000_000_000);

    // Linked wallet transaction is deleted and wallet balance restored
    expect(await getWalletBalance(sid, wallet.id)).toBe(500_000_000);
    const txRow = await env.DB.prepare('SELECT id FROM personal_transactions WHERE id = ?')
      .bind(payBody.payment.transactionId!)
      .first();
    expect(txRow).toBeNull();
  });

  it('second account cannot post, delete, or read part-defaults for my loan (404)', async () => {
    setVnDate('2026-02-15');
    const owner = await setupUser('u-lp-owner', 'Owner');
    const other = await setupUser('u-lp-other', 'Other');

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', owner.sid, sampleLoanInput()),
      )
    ).loan;

    const otherPay = await postJson(`/api/me/personal/loans/${loan.id}/payments`, other.sid, {
      part: 'principal',
      amount: 10_000_000,
      date: '2026-02-15',
      source: 'other',
    });
    expect(otherPay.status).toBe(404);

    const otherDefaults = await call(
      `/api/me/personal/loans/${loan.id}/part-defaults`,
      as(other.sid),
    );
    expect(otherDefaults.status).toBe(404);

    // Owner records a payment; other account cannot delete it
    const ownerPay = await json<ContractLoanPaymentResponse>(
      await postJson(`/api/me/personal/loans/${loan.id}/payments`, owner.sid, {
        part: 'principal',
        amount: 10_000_000,
        date: '2026-02-15',
        source: 'other',
      }),
    );

    const otherDel = await call(
      `/api/me/personal/loans/${loan.id}/payments/${ownerPay.payment.id}`,
      { method: 'DELETE', headers: { Cookie: `sid=${other.sid}` } },
    );
    expect(otherDel.status).toBe(404);
  });

  it('fee part rejected when the loan has no fee tiers (422) and accepted when fee tiers exist', async () => {
    setVnDate('2026-02-15');
    const { sid, expenseCategories } = await setupUser('u-lp-fee', 'LPFee');
    const cat = expenseCategories[0]!;

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'saving', name: 'Quỹ nhà', startAmount: 500_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const noFeeLoan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput({ fees: [] })),
      )
    ).loan;

    const rejectRes = await postJson(`/api/me/personal/loans/${noFeeLoan.id}/payments`, sid, {
      part: 'fee',
      amount: 2_000_000,
      date: '2026-02-15',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: cat.id,
    });
    expect(rejectRes.status).toBe(422);

    const withFeeLoan = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({
            name: 'Vay có phí',
            fees: [{ fromMonth: 1, feeBps: 200 }],
          }),
        ),
      )
    ).loan;

    const acceptRes = await postJson(`/api/me/personal/loans/${withFeeLoan.id}/payments`, sid, {
      part: 'fee',
      amount: 2_000_000,
      date: '2026-02-15',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: cat.id,
    });
    expect(acceptRes.status).toBe(201);
    const feeBody = await json<ContractLoanPaymentResponse>(acceptRes);
    expect(feeBody.entry).not.toBeNull();
    expect(feeBody.entry!.excludeFromReports).toBe(false);
    expect(feeBody.entry!.tags).toEqual(['HĐ-vay-có-phí', 'Phí']);
  });

  it('custom tags on one payment are returned by part-defaults afterwards and still include the part tag', async () => {
    setVnDate('2026-02-15');
    const { sid, expenseCategories } = await setupUser('u-lp-tags', 'LPTags');
    const cat = expenseCategories[0]!;

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'saving', name: 'Quỹ nhà', startAmount: 500_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson(
          '/api/me/personal/loans',
          sid,
          sampleLoanInput({ name: 'Nhà Q2', fundWalletId: wallet.id }),
        ),
      )
    ).loan;

    // Owner passes custom tags without the part tag ('Gốc') — part tag must still be kept
    const pay1Res = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'principal',
      amount: 20_000_000,
      date: '2026-02-15',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: cat.id,
      tags: ['HĐ-riêng', 'Đợt-1'],
    });
    expect(pay1Res.status).toBe(201);
    const pay1 = await json<ContractLoanPaymentResponse>(pay1Res);
    expect(pay1.entry!.tags).toEqual(['HĐ-riêng', 'Đợt-1', 'Gốc']);

    // part-defaults returns the remembered custom tags (including 'Gốc'), while other parts fall back
    const defaultsRes = await call(`/api/me/personal/loans/${loan.id}/part-defaults`, as(sid));
    expect(defaultsRes.status).toBe(200);
    const defaults = await json<ContractLoanPartDefaultsResponse>(defaultsRes);
    expect(defaults.principal.tags).toEqual(['HĐ-riêng', 'Đợt-1', 'Gốc']);
    expect(defaults.interest.tags).toEqual(['HĐ-nhà-q2', 'Lãi']);
    expect(defaults.fee.tags).toEqual(['HĐ-nhà-q2', 'Phí']);

    // Next payment omitting tags reuses the remembered custom tags
    const pay2Res = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'principal',
      amount: 10_000_000,
      date: '2026-02-16',
      source: 'wallet',
      walletId: wallet.id,
    });
    expect(pay2Res.status).toBe(201);
    const pay2 = await json<ContractLoanPaymentResponse>(pay2Res);
    expect(pay2.entry!.tags).toEqual(['HĐ-riêng', 'Đợt-1', 'Gốc']);
  });

  it('PATCHing the linked wallet transaction amount updates loan principalLeft and payment view', async () => {
    setVnDate('2026-02-15');
    const { sid, expenseCategories } = await setupUser('u-lp-patch-tx', 'LPPatchTx');
    const cat = expenseCategories[0]!;

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { kind: 'saving', name: 'Quỹ nhà', startAmount: 500_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput({ fundWalletId: wallet.id })),
      )
    ).loan;

    const payBody = await json<ContractLoanPaymentResponse>(
      await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
        part: 'principal',
        amount: 100_000_000,
        date: '2026-02-15',
        source: 'wallet',
        walletId: wallet.id,
        categoryId: cat.id,
      }),
    );
    expect(payBody.loan.state.principalLeft).toBe(1_900_000_000);
    const txId = payBody.payment.transactionId!;

    // PATCH the linked transaction amount from 100M to 250M
    const patchRes = await call(`/api/me/personal/transactions/${encodeURIComponent(txId)}`, {
      method: 'PATCH',
      headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'expense',
        walletId: wallet.id,
        categoryId: cat.id,
        amount: 250_000_000,
        date: '2026-02-14',
      }),
    });
    expect(patchRes.status).toBe(200);

    // Loan detail and list both reflect the updated 250M principal payment -> 1.75B left
    const detail = (
      await json<ContractLoanResponse>(await call(`/api/me/personal/loans/${loan.id}`, as(sid)))
    ).loan;
    expect(detail.state.principalLeft).toBe(1_750_000_000);
    expect(detail.payments[0]!.amount).toBe(250_000_000);
    expect(detail.payments[0]!.date).toBe('2026-02-14');
  });
});

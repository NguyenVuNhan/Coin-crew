import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import {
  addMonthsClamped,
  vnDate,
  type CategoriesResponse,
  type ContractLoanPaymentResponse,
  type ContractLoanResponse,
  type EntriesResponse,
  type EventSavedResponse,
  type PersonalActivityDetails,
  type RecurringRuleResponse,
  type SyncResponse,
  type TermDepositView,
  type WalletDetailResponse,
} from '@cc/core';
import { runRecurring } from '../src/personal/recurringJob';
import { runTermDeposits } from '../src/personal/termDepositJob';
import { call, json, memberSid, PID, seedTrip, T, U } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function setVnDate(ymd: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${ymd}T08:00:00.000Z`));
}

interface PersonalActivityRow {
  id: string;
  user_id: string;
  action: string;
  origin: string;
  transaction_id: string | null;
  batch_ref: string | null;
  details_json: string;
  actor_device: string | null;
  created_at: string;
}

async function listActivity(userId: string): Promise<PersonalActivityRow[]> {
  const res = await env.DB.prepare(
    'SELECT * FROM personal_activity WHERE user_id = ? ORDER BY created_at ASC, rowid ASC',
  )
    .bind(userId)
    .all<PersonalActivityRow>();
  return res.results;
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

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_activity').run();
  await env.DB.prepare('DELETE FROM personal_balance_checks').run();
  await env.DB.prepare('DELETE FROM personal_event_share_marks').run();
  await env.DB.prepare('DELETE FROM personal_event_groups').run();
  await env.DB.prepare('DELETE FROM personal_events').run();
  await env.DB.prepare('DELETE FROM personal_group_link_tags').run();
  await env.DB.prepare('DELETE FROM personal_group_links').run();
  await env.DB.prepare('DELETE FROM personal_term_deposits').run();
  await env.DB.prepare('DELETE FROM personal_wallet_credit').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rule_tags').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rules').run();
  await env.DB.prepare('DELETE FROM personal_loan_fund_settings').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_part_defaults').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_figures').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_payments').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_disbursements').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_fees').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_rates').run();
  await env.DB.prepare('DELETE FROM personal_contract_loans').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_asset_counts').run();
  await env.DB.prepare('DELETE FROM personal_assets').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
  await env.DB.prepare('DELETE FROM transaction_shares').run();
  await env.DB.prepare('DELETE FROM transactions').run();
  await env.DB.prepare('DELETE FROM participants').run();
  await env.DB.prepare('DELETE FROM trips').run();
});

describe('personal activity logging for automatic posts, loans, deposits, credit fix and silent paths', () => {
  it('the recurring job logs entry_auto_added without a device', async () => {
    setVnDate('2026-11-27');
    const userId = 'u-paa-recurring';
    const sid = await memberSid(userId, 'RecUser');
    await switchOn(userId, 1);
    await seedLegacyStarters(userId);

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Ví chính',
          currency: 'VND',
          startAmount: 10_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;
    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    const ruleRes = await postJson('/api/me/personal/recurring/rules', sid, {
      draft: {
        type: 'expense',
        walletId: wallet.id,
        categoryId: food.id,
        amount: 250_000,
        tags: [],
        note: 'Tiền mạng',
      },
      schedule: {
        unit: 'month',
        every: 1,
        monthDay: 5,
        startDate: '2026-12-05',
        end: { kind: 'never' },
      },
    });
    expect(ruleRes.status).toBe(201);
    const rule = (await json<RecurringRuleResponse>(ruleRes)).rule;
    vi.useRealTimers();

    await runRecurring(env, new Date('2026-12-04T17:15:00.000Z'));

    const rows = await listActivity(userId);
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.action).toBe('entry_auto_added');
    expect(row.origin).toBe('recurring');
    expect(row.actor_device).toBeNull();
    expect(row.transaction_id).toBeTruthy();

    const tx = await env.DB.prepare(
      'SELECT id FROM personal_transactions WHERE user_id = ? AND external_ref = ?',
    )
      .bind(userId, `${rule.id}:2026-12-05`)
      .first<{ id: string }>();
    expect(row.transaction_id).toBe(tx?.id);

    const details = JSON.parse(row.details_json) as PersonalActivityDetails;
    expect(details.entry).toMatchObject({
      type: 'expense',
      amount: 250_000,
      currency: 'VND',
      note: 'Tiền mạng',
      walletName: 'Ví chính',
      categoryName: 'Ăn uống',
      date: '2026-12-05',
    });
  });

  it('a loan payment logs origin loan', async () => {
    setVnDate('2026-02-15');
    const userId = 'u-paa-loan';
    const sid = await memberSid(userId, 'LoanUser');
    await switchOn(userId, 1);
    await seedLegacyStarters(userId);

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const cat = cats.find((c) => c.type === 'expense')!;
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          kind: 'saving',
          name: 'Quỹ nhà',
          startAmount: 500_000_000,
          startDate: '2026-01-01',
        }),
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

    const rows = await listActivity(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'entry_added',
      origin: 'loan',
      transaction_id: body.entry!.id,
    });
    const details = JSON.parse(rows[0]!.details_json) as PersonalActivityDetails;
    expect(details.entry).toMatchObject({
      type: 'expense',
      amount: 100_000_000,
      currency: 'VND',
      walletName: 'Quỹ nhà',
      note: 'Trả gốc đợt 1',
    });
  });

  it('a loan payment logs exactly one row', async () => {
    setVnDate('2026-02-15');
    const userId = 'u-paa-loan-one';
    const sid = await memberSid(userId, 'LoanOneUser');
    await switchOn(userId, 1);
    await seedLegacyStarters(userId);

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const cat = cats.find((c) => c.type === 'expense')!;
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          kind: 'saving',
          name: 'Quỹ vay',
          startAmount: 200_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const loan = (
      await json<ContractLoanResponse>(
        await postJson('/api/me/personal/loans', sid, sampleLoanInput({ fundWalletId: wallet.id })),
      )
    ).loan;

    const payRes = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'interest',
      amount: 5_000_000,
      date: '2026-02-15',
      source: 'wallet',
      walletId: wallet.id,
      categoryId: cat.id,
    });
    expect(payRes.status).toBe(201);

    const countRow = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM personal_activity WHERE user_id = ?',
    )
      .bind(userId)
      .first<{ cnt: number }>();
    expect(countRow?.cnt).toBe(1);
  });

  it('opening a term deposit logs origin deposit', async () => {
    const userId = 'u-paa-deposit';
    const sid = await memberSid(userId, 'DepositUser');
    await switchOn(userId, 1);

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Tiết kiệm',
          kind: 'saving',
          currency: 'VND',
          startAmount: 100_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 6);

    const res = await postJson('/api/me/personal/deposits', sid, {
      walletId: wallet.id,
      amount: 50_000_000,
      rateBps: 520,
      startDate: today,
      endDate,
    });
    expect(res.status).toBe(201);
    const { deposit } = await json<{ deposit: TermDepositView }>(res);

    const rows = await listActivity(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'entry_added',
      origin: 'deposit',
      transaction_id: deposit.depositTxId,
    });
    const details = JSON.parse(rows[0]!.details_json) as PersonalActivityDetails;
    expect(details.entry).toMatchObject({
      type: 'expense',
      amount: 50_000_000,
      currency: 'VND',
      walletName: 'Tiết kiệm',
      note: 'Gửi tiết kiệm',
    });
  });

  it('the wallet credit fix logs origin other', async () => {
    const userId = 'u-paa-credit';
    const sid = await memberSid(userId, 'CreditUser');
    await switchOn(userId, 1);
    await seedLegacyStarters(userId);

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'VCB Credit',
          currency: 'VND',
          startAmount: 0,
          startDate: '2026-01-01',
          linkedBankCode: 'VCB',
        }),
      )
    ).wallet;

    const putRes = await call(`/api/me/personal/wallets/${wallet.id}/credit`, {
      method: 'PUT',
      headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ creditLimit: 10_000_000 }),
    });
    expect(putRes.status).toBe(200);

    await env.DB.prepare(
      'UPDATE personal_wallet_credit SET reported_value = ?, reported_at = ? WHERE wallet_id = ?',
    )
      .bind(9_750_000, '2026-11-29T12:00:00.000Z', wallet.id)
      .run();

    const fixRes = await postJson(`/api/me/personal/wallets/${wallet.id}/credit-check/fix`, sid, {});
    expect(fixRes.status).toBe(200);
    const { entryId } = await json<{ entryId: string }>(fixRes);
    expect(entryId).toBeTruthy();

    const rows = await listActivity(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'entry_added',
      origin: 'other',
      transaction_id: entryId,
    });
    const details = JSON.parse(rows[0]!.details_json) as PersonalActivityDetails;
    expect(details.entry).toMatchObject({
      type: 'expense',
      amount: 250_000,
      currency: 'VND',
      walletName: 'VCB Credit',
      note: 'Điều chỉnh số dư',
    });
  });

  it('group share sync logs nothing', async () => {
    await seedTrip();
    const sid = await memberSid(U.minh, 'Minh');
    await switchOn(U.minh, 1);

    const expRes = await postJson(`/api/trips/${T.tripId}/expenses`, sid, {
      description: 'Lẩu gà lá é',
      amount: 300_000,
      spentOn: '2026-11-10',
      payerId: PID.A,
      mode: 'equal',
      entries: [
        { participantId: PID.M, value: 1 },
        { participantId: PID.A, value: 1 },
        { participantId: PID.B, value: 1 },
      ],
    });
    expect(expRes.status).toBe(201);

    const syncRes = await call('/api/me/personal/sync?groups=show', as(sid));
    expect(syncRes.status).toBe(200);
    const syncBody = await json<SyncResponse>(syncRes);
    expect(syncBody.groups?.rows).toHaveLength(1);

    const rows = await listActivity(U.minh);
    expect(rows).toHaveLength(0);
  });

  it('deleting a category that moves entries logs nothing', async () => {
    const userId = 'u-paa-cat-del';
    const sid = await memberSid(userId, 'CatDelUser');
    await switchOn(userId, 1);
    await seedLegacyStarters(userId);

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Tiền mặt',
          currency: 'VND',
          startAmount: 1_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const catARes = await postJson('/api/me/personal/categories', sid, {
      type: 'expense',
      name: 'Danh mục cũ',
      icon: 'tag',
    });
    expect(catARes.status).toBe(201);
    const catA = (await json<{ category: { id: string } }>(catARes)).category;

    const catBRes = await postJson('/api/me/personal/categories', sid, {
      type: 'expense',
      name: 'Danh mục mới',
      icon: 'tag',
    });
    expect(catBRes.status).toBe(201);
    const catB = (await json<{ category: { id: string } }>(catBRes)).category;

    const entryRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 100_000,
      categoryId: catA.id,
      date: '2026-12-20',
      note: 'Mua đồ',
    });
    expect(entryRes.status).toBe(201);

    // Clear the activity row from creating the entry so we isolate the category delete
    await env.DB.prepare('DELETE FROM personal_activity WHERE user_id = ?').bind(userId).run();

    const delRes = await call(
      `/api/me/personal/categories/${encodeURIComponent(catA.id)}?moveTo=${encodeURIComponent(catB.id)}`,
      { method: 'DELETE', headers: { Cookie: `sid=${sid}` } },
    );
    expect(delRes.status).toBe(200);

    const rows = await listActivity(userId);
    expect(rows).toHaveLength(0);
  });

  it('tagging entries into an event logs nothing', async () => {
    const userId = 'u-paa-event-tag';
    const sid = await memberSid(userId, 'EventTagUser');
    await switchOn(userId, 1);
    await seedLegacyStarters(userId);

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Tiền mặt',
          currency: 'VND',
          startAmount: 1_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;
    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const food = cats.find((c) => c.type === 'expense')!;

    const entryRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 150_000,
      categoryId: food.id,
      date: '2026-12-10',
      note: 'Bún bò',
    });
    expect(entryRes.status).toBe(201);
    const entry = (await json<EntriesResponse>(entryRes)).entries[0]!;

    const eventRes = await postJson('/api/me/personal/events', sid, {
      name: 'Đà Lạt',
      start: '2026-12-01',
      end: '2026-12-31',
      countsFrom: '2026-12-01',
      groupIds: [],
      today: '2026-12-15',
    });
    expect(eventRes.status).toBe(201);
    const { event } = await json<EventSavedResponse>(eventRes);

    // Clear the activity row from creating the entry so we isolate event tagging
    await env.DB.prepare('DELETE FROM personal_activity WHERE user_id = ?').bind(userId).run();

    const tagRes = await postJson(`/api/me/personal/events/${encodeURIComponent(event.id)}/existing`, sid, {
      tag: true,
      ownIds: [entry.id],
    });
    expect(tagRes.status).toBe(200);
    expect(await json<{ tagged: number }>(tagRes)).toEqual({ tagged: 1 });

    const rows = await listActivity(userId);
    expect(rows).toHaveLength(0);
  });

  it('a balance-check adjustment logs origin other', async () => {
    const userId = 'u-paa-balance-check';
    const sid = await memberSid(userId, 'BalCheckUser');
    await switchOn(userId, 1);

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Ví kiểm tra',
          currency: 'VND',
          startAmount: 1_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const res = await postJson(`/api/me/personal/wallets/${wallet.id}/balance-check`, sid, {
      actual: 1_250_000,
    });
    expect(res.status).toBe(200);
    const { entryId } = await json<{ entryId: string | null }>(res);
    expect(entryId).toBeTruthy();

    const rows = await listActivity(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'entry_added',
      origin: 'other',
      transaction_id: entryId,
    });
    const details = JSON.parse(rows[0]!.details_json) as PersonalActivityDetails;
    expect(details.entry).toMatchObject({
      type: 'income',
      amount: 250_000,
      currency: 'VND',
      walletName: 'Ví kiểm tra',
      note: 'Điều chỉnh số dư',
    });
  });

  it('a scheduled deposit maturity logs an automatic row', async () => {
    // 1) Zero-interest deposit maturity -> 1 entry -> entry_auto_added, origin deposit, device null
    const uidSingle = 'u-paa-td-single';
    const sidSingle = await memberSid(uidSingle, 'TdSingle');
    await switchOn(uidSingle, 1);
    const wSingle = (
      await json<WalletDetailResponse>(
        await addWallet(sidSingle, {
          name: 'Tiết kiệm không lãi',
          kind: 'saving',
          currency: 'VND',
          startAmount: 50_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    setVnDate('2026-12-10');
    const openSingle = await postJson('/api/me/personal/deposits', sidSingle, {
      walletId: wSingle.id,
      amount: 20_000_000,
      rateBps: 0,
      startDate: '2026-06-20',
      endDate: '2026-12-20',
    });
    expect(openSingle.status).toBe(201);
    vi.useRealTimers();

    await env.DB.prepare('DELETE FROM personal_activity WHERE user_id = ?').bind(uidSingle).run();

    const resSingle = await runTermDeposits(env, new Date('2026-12-22T01:00:00.000Z'));
    expect(resSingle.matured).toBe(1);

    const rowsSingle = await listActivity(uidSingle);
    expect(rowsSingle).toHaveLength(1);
    expect(rowsSingle[0]).toMatchObject({
      action: 'entry_auto_added',
      origin: 'deposit',
      actor_device: null,
    });
    expect(rowsSingle[0]!.transaction_id).toBeTruthy();
    const detailsSingle = JSON.parse(rowsSingle[0]!.details_json) as PersonalActivityDetails;
    expect(detailsSingle.entry).toMatchObject({
      type: 'income',
      amount: 20_000_000,
      currency: 'VND',
      walletName: 'Tiết kiệm không lãi',
      date: '2026-12-20',
    });

    // 2) Interest-bearing deposit maturity -> 2 entries -> batch_added, origin deposit, device null
    const uidBatch = 'u-paa-td-batch';
    const sidBatch = await memberSid(uidBatch, 'TdBatch');
    await switchOn(uidBatch, 1);
    const wBatch = (
      await json<WalletDetailResponse>(
        await addWallet(sidBatch, {
          name: 'Tiết kiệm có lãi',
          kind: 'saving',
          currency: 'VND',
          startAmount: 60_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    setVnDate('2026-12-10');
    const openBatch = await postJson('/api/me/personal/deposits', sidBatch, {
      walletId: wBatch.id,
      amount: 50_000_000,
      rateBps: 500,
      startDate: '2026-06-20',
      endDate: '2026-12-20',
    });
    expect(openBatch.status).toBe(201);
    vi.useRealTimers();

    await env.DB.prepare('DELETE FROM personal_activity WHERE user_id = ?').bind(uidBatch).run();

    const resBatch = await runTermDeposits(env, new Date('2026-12-22T01:00:00.000Z'));
    expect(resBatch.matured).toBe(1);

    const rowsBatch = await listActivity(uidBatch);
    expect(rowsBatch).toHaveLength(1);
    expect(rowsBatch[0]).toMatchObject({
      action: 'batch_added',
      origin: 'deposit',
      transaction_id: null,
      actor_device: null,
    });
    expect(rowsBatch[0]!.batch_ref).toBeTruthy();
    const detailsBatch = JSON.parse(rowsBatch[0]!.details_json) as PersonalActivityDetails;
    expect(detailsBatch.batch?.count).toBe(2);
    expect(detailsBatch.batch?.preview).toHaveLength(2);
  });
});

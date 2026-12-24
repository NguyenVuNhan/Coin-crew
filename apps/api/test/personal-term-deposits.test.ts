import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { addDays } from '@cc/api-domain';
import {
  addMonthsClamped,
  depositInterest,
  vnDate,
  type TermDepositView,
  type TermDepositsResponse,
  type WalletDetailResponse,
  type WalletDetailsResponse,
} from '@cc/core';
import type { ReportData } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_term_deposits').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
});

async function setup(
  userId: string,
  opts: { kind?: 'saving' | 'everyday'; currency?: 'VND' | 'USD'; startAmount?: number } = {},
): Promise<{ sid: string; walletId: string }> {
  const sid = await memberSid(userId, userId);
  await switchOn(userId);
  const res = await addWallet(sid, {
    name: 'Tiết kiệm',
    kind: opts.kind ?? 'saving',
    currency: opts.currency ?? 'VND',
    startAmount: opts.startAmount ?? 62_400_000,
    startDate: '2026-01-01',
    ...(opts.currency === 'USD' ? { startCostVnd: 1_000_000 } : {}),
  });
  expect(res.status).toBe(201);
  const { wallet } = await json<WalletDetailResponse>(res);
  return { sid, walletId: wallet.id };
}

async function balanceOf(sid: string, walletId: string): Promise<number> {
  const res = await call('/api/me/personal/wallets', as(sid));
  expect(res.status).toBe(200);
  const { wallets } = await json<WalletDetailsResponse>(res);
  return wallets.find((w) => w.id === walletId)!.balance;
}

const createDeposit = (sid: string, body: unknown) => postJson('/api/me/personal/deposits', sid, body);

async function createOk(sid: string, body: unknown): Promise<TermDepositView> {
  const res = await createDeposit(sid, body);
  expect(res.status).toBe(201);
  return (await json<{ deposit: TermDepositView }>(res)).deposit;
}

async function txRow(id: string) {
  return env.DB.prepare(
    'SELECT id, type, amount, date, exclude_from_reports, category_id, external_ref, source FROM personal_transactions WHERE id = ?',
  )
    .bind(id)
    .first<{
      id: string;
      type: string;
      amount: number;
      date: string;
      exclude_from_reports: number;
      category_id: string;
      external_ref: string | null;
      source: string;
    }>();
}

const del = (sid: string, path: string) =>
  call(`/api${path}`, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } });

describe('term deposits API', () => {
  it('creates a deposit: interest, return amount, balance drops, row stays out of spending reports', async () => {
    const uid = 'u-dep-create';
    const { sid, walletId } = await setup(uid);
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 6);

    const deposit = await createOk(sid, {
      walletId,
      amount: 50_000_000,
      rateBps: 520,
      startDate: today,
      endDate,
    });
    const interest = depositInterest(50_000_000, 520, today, endDate);
    expect(deposit.status).toBe('active');
    expect(deposit.interest).toBe(interest);
    expect(deposit.returnAmount).toBe(50_000_000 + interest);
    expect(deposit.principalTxId).toBeNull();
    expect(deposit.interestTxId).toBeNull();

    expect(await balanceOf(sid, walletId)).toBe(12_400_000);

    const row = await txRow(deposit.depositTxId);
    expect(row).toMatchObject({
      type: 'expense',
      amount: 50_000_000,
      date: today,
      exclude_from_reports: 1,
      category_id: `${uid}:term-deposit`,
      source: 'manual',
    });

    const repRes = await call(
      `/api/me/personal/report?mode=month&month=${today.slice(0, 7)}&today=${today}`,
      as(sid),
    );
    expect(repRes.status).toBe(200);
    const report = await json<ReportData>(repRes);
    expect(report.spendingByCategory.some((c) => c.categoryId === `${uid}:term-deposit`)).toBe(false);

    const listRes = await call('/api/me/personal/deposits', as(sid));
    expect(listRes.status).toBe(200);
    const { deposits } = await json<TermDepositsResponse>(listRes);
    expect(deposits.map((d) => d.id)).toEqual([deposit.id]);
  });

  it('a back-dated deposit that already ended returns at once (Review Focus 1)', async () => {
    const uid = 'u-dep-past';
    const { sid, walletId } = await setup(uid);

    const deposit = await createOk(sid, {
      walletId,
      amount: 50_000_000,
      rateBps: 520,
      startDate: '2026-03-01',
      endDate: '2026-09-01',
    });
    const interest = depositInterest(50_000_000, 520, '2026-03-01', '2026-09-01');
    expect(interest).toBeGreaterThan(0);
    expect(deposit.status).toBe('matured');
    expect(deposit.principalTxId).not.toBeNull();
    expect(deposit.interestTxId).not.toBeNull();

    const dep = await txRow(deposit.depositTxId);
    const principal = await txRow(deposit.principalTxId!);
    const interestRow = await txRow(deposit.interestTxId!);
    expect(dep).toMatchObject({ type: 'expense', date: '2026-03-01', amount: 50_000_000 });
    expect(principal).toMatchObject({
      type: 'income',
      date: '2026-09-01',
      amount: 50_000_000,
      exclude_from_reports: 1,
      category_id: `${uid}:term-deposit-return`,
      external_ref: `deposit:${deposit.id}:principal`,
    });
    expect(interestRow).toMatchObject({
      type: 'income',
      date: '2026-09-01',
      amount: interest,
      exclude_from_reports: 0,
      category_id: `${uid}:interest`,
      external_ref: `deposit:${deposit.id}:interest`,
    });

    expect(await balanceOf(sid, walletId)).toBe(62_400_000 + interest);

    const stored = await env.DB.prepare(
      'SELECT status, reminded_before_for, reminded_day_for FROM personal_term_deposits WHERE id = ?',
    )
      .bind(deposit.id)
      .first<{ status: string; reminded_before_for: string; reminded_day_for: string }>();
    expect(stored).toEqual({
      status: 'matured',
      reminded_before_for: '2026-09-01',
      reminded_day_for: '2026-09-01',
    });

    const activeRes = await call('/api/me/personal/deposits', as(sid));
    expect((await json<TermDepositsResponse>(activeRes)).deposits).toEqual([]);
    const allRes = await call('/api/me/personal/deposits?status=all', as(sid));
    expect((await json<TermDepositsResponse>(allRes)).deposits.map((d) => d.id)).toEqual([deposit.id]);
  });

  it('rejects a deposit bigger than the balance today; equal is allowed (Review Focus 3)', async () => {
    const { sid, walletId } = await setup('u-dep-balance', { startAmount: 10_000_000 });
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 3);

    const tooBig = await createDeposit(sid, {
      walletId,
      amount: 10_000_001,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    expect(tooBig.status).toBe(422);
    expect((await json<{ error: { message: string } }>(tooBig)).error.message).toBe(
      'Deposit exceeds wallet balance',
    );

    const equal = await createDeposit(sid, {
      walletId,
      amount: 10_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    expect(equal.status).toBe(201);
    expect(await balanceOf(sid, walletId)).toBe(0);
  });

  it('needs a VND saving wallet', async () => {
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 1);

    const everyday = await setup('u-dep-everyday', { kind: 'everyday' });
    const r1 = await createDeposit(everyday.sid, {
      walletId: everyday.walletId,
      amount: 1_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    expect(r1.status).toBe(422);
    expect((await json<{ error: { message: string } }>(r1)).error.message).toBe(
      'Deposits need a VND saving wallet',
    );

    const usd = await setup('u-dep-usd', { currency: 'USD', startAmount: 100_000 });
    const r2 = await createDeposit(usd.sid, {
      walletId: usd.walletId,
      amount: 1_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    expect(r2.status).toBe(422);
    expect((await json<{ error: { message: string } }>(r2)).error.message).toBe(
      'Deposits need a VND saving wallet',
    );
  });

  it('a manual expense into a saving wallet is refused; income and transfers still work', async () => {
    const uid = 'u-dep-guard';
    const { sid, walletId } = await setup(uid);
    await seedLegacyStarters(uid);
    const other = await addWallet(sid, { name: 'Ví chính', kind: 'everyday', startAmount: 0, startDate: '2026-01-01' });
    expect(other.status).toBe(201);
    const otherId = (await json<WalletDetailResponse>(other)).wallet.id;
    const today = vnDate(new Date());

    const expense = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId,
      categoryId: `${uid}:food`,
      amount: 100_000,
      date: today,
    });
    expect(expense.status).toBe(422);
    expect((await json<{ error: { message: string } }>(expense)).error.message).toBe(
      'Saving wallets only take deposits',
    );

    const income = await postJson('/api/me/personal/transactions', sid, {
      type: 'income',
      walletId,
      categoryId: `${uid}:salary`,
      amount: 100_000,
      date: today,
    });
    expect(income.status).toBe(201);

    const transfer = await postJson('/api/me/personal/transactions', sid, {
      type: 'transfer',
      fromWalletId: walletId,
      toWalletId: otherId,
      amountSent: 100_000,
      date: today,
    });
    expect(transfer.status).toBe(201);

    // Moving an ordinary expense into the saving wallet via PATCH is refused too.
    const elsewhere = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: otherId,
      categoryId: `${uid}:food`,
      amount: 50_000,
      date: today,
    });
    expect(elsewhere.status).toBe(201);
    const elsewhereId = (await json<{ entries: { id: string }[] }>(elsewhere)).entries[0]!.id;
    const moved = await postJson(
      `/api/me/personal/transactions/${elsewhereId}`,
      sid,
      { type: 'expense', walletId, categoryId: `${uid}:food`, amount: 50_000, date: today },
      'PATCH',
    );
    expect(moved.status).toBe(422);
    expect((await json<{ error: { message: string } }>(moved)).error.message).toBe(
      'Saving wallets only take deposits',
    );
  });

  it('linked rows are edited through the deposit; the interest row stays editable (Review Focus 4)', async () => {
    const uid = 'u-dep-linked';
    const { sid, walletId } = await setup(uid);
    const deposit = await createOk(sid, {
      walletId,
      amount: 50_000_000,
      rateBps: 520,
      startDate: '2026-03-01',
      endDate: '2026-09-01',
    });

    for (const txId of [deposit.depositTxId, deposit.principalTxId!]) {
      const patch = await postJson(
        `/api/me/personal/transactions/${txId}`,
        sid,
        { type: 'income', walletId, categoryId: `${uid}:interest`, amount: 1, date: '2026-09-01' },
        'PATCH',
      );
      expect(patch.status).toBe(409);
      expect((await json<{ error: { message: string } }>(patch)).error.message).toBe(
        'Edit this through the deposit',
      );
      const remove = await del(sid, `/me/personal/transactions/${txId}`);
      expect(remove.status).toBe(409);
    }

    const patchInterest = await postJson(
      `/api/me/personal/transactions/${deposit.interestTxId!}`,
      sid,
      { type: 'income', walletId, categoryId: `${uid}:interest`, amount: 1_000_000, date: '2026-09-01' },
      'PATCH',
    );
    expect(patchInterest.status).toBe(200);
  });

  it('closes early: principal back today, no interest, balance restored', async () => {
    const uid = 'u-dep-close';
    const { sid, walletId } = await setup(uid);
    const today = vnDate(new Date());
    const deposit = await createOk(sid, {
      walletId,
      amount: 50_000_000,
      rateBps: 520,
      startDate: today,
      endDate: addMonthsClamped(today, 6),
    });
    expect(await balanceOf(sid, walletId)).toBe(12_400_000);

    const res = await postJson(`/api/me/personal/deposits/${deposit.id}/close`, sid, {});
    expect(res.status).toBe(200);
    const closed = (await json<{ deposit: TermDepositView }>(res)).deposit;
    expect(closed.status).toBe('closed_early');
    expect(closed.interestTxId).toBeNull();
    expect(closed.principalTxId).not.toBeNull();
    expect(closed.closedAt).not.toBeNull();

    const principal = await txRow(closed.principalTxId!);
    expect(principal).toMatchObject({ type: 'income', date: today, amount: 50_000_000, exclude_from_reports: 1 });
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM personal_transactions WHERE external_ref = ?",
    )
      .bind(`deposit:${deposit.id}:interest`)
      .first<{ n: number }>();
    expect(count!.n).toBe(0);
    expect(await balanceOf(sid, walletId)).toBe(62_400_000);

    const again = await postJson(`/api/me/personal/deposits/${deposit.id}/close`, sid, {});
    expect(again.status).toBe(409);
  });

  it('closes early on a chosen past date; the date must be on or after the start, before the end, not in the future', async () => {
    const uid = 'u-dep-close-date';
    const { sid, walletId } = await setup(uid);
    const today = vnDate(new Date());
    const start = addDays(today, -40);
    const deposit = await createOk(sid, {
      walletId,
      amount: 10_000_000,
      rateBps: 500,
      startDate: start,
      endDate: addMonthsClamped(start, 6),
    });
    const closeAt = (date: string) => postJson(`/api/me/personal/deposits/${deposit.id}/close`, sid, { date });

    expect((await closeAt(addDays(start, -1))).status).toBe(422);
    expect((await closeAt(addDays(today, 1))).status).toBe(422);
    expect((await closeAt(addMonthsClamped(start, 6))).status).toBe(422);

    const lastWeek = addDays(today, -7);
    const res = await closeAt(lastWeek);
    expect(res.status).toBe(200);
    const closed = (await json<{ deposit: TermDepositView }>(res)).deposit;
    expect((await txRow(closed.principalTxId!))!.date).toBe(lastWeek);
  });

  it('an already-ended deposit is not limited by today’s balance; an active one still is', async () => {
    const uid = 'u-dep-ended-balance';
    const { sid, walletId } = await setup(uid, { startAmount: 20_000_000 });
    // 50.000.000₫ that left and came back months ago: allowed though the wallet holds 20.000.000₫ today.
    const ended = await createOk(sid, {
      walletId,
      amount: 50_000_000,
      rateBps: 500,
      startDate: '2026-03-01',
      endDate: '2026-09-01',
    });
    expect(ended.status).toBe('matured');
    expect(await balanceOf(sid, walletId)).toBe(20_000_000 + ended.interest);

    const today = vnDate(new Date());
    const tooBig = await createDeposit(sid, {
      walletId,
      amount: 50_000_000,
      rateBps: 500,
      startDate: today,
      endDate: addMonthsClamped(today, 3),
    });
    expect(tooBig.status).toBe(422);
  });

  it('deletes an active deposit and its row; a matured one is deleted with all its rows', async () => {
    const uid = 'u-dep-delete';
    const { sid, walletId } = await setup(uid);
    const today = vnDate(new Date());
    const deposit = await createOk(sid, {
      walletId,
      amount: 20_000_000,
      rateBps: 450,
      startDate: today,
      endDate: addMonthsClamped(today, 3),
    });
    expect(await balanceOf(sid, walletId)).toBe(42_400_000);

    const res = await del(sid, `/me/personal/deposits/${deposit.id}`);
    expect(res.status).toBe(204);
    expect(await txRow(deposit.depositTxId)).toBeNull();
    const gone = await env.DB.prepare('SELECT id FROM personal_term_deposits WHERE id = ?')
      .bind(deposit.id)
      .first();
    expect(gone).toBeNull();
    expect(await balanceOf(sid, walletId)).toBe(62_400_000);

    const matured = await createOk(sid, {
      walletId,
      amount: 1_000_000,
      rateBps: 450,
      startDate: '2026-03-01',
      endDate: '2026-09-01',
    });
    expect(matured.status).toBe('matured');
    const before = await balanceOf(sid, walletId);
    const res2 = await del(sid, `/me/personal/deposits/${matured.id}`);
    expect(res2.status).toBe(204);
    expect(await txRow(matured.depositTxId)).toBeNull();
    expect(await txRow(matured.principalTxId!)).toBeNull();
    expect(await txRow(matured.interestTxId!)).toBeNull();
    // Deposit out, principal back and interest all go: the balance loses only the interest.
    expect(await balanceOf(sid, walletId)).toBe(before - matured.interest);
  });

  it('PATCH changes the end date and the interest follows; amount re-checks the balance', async () => {
    const uid = 'u-dep-patch';
    const { sid, walletId } = await setup(uid);
    const today = vnDate(new Date());
    const deposit = await createOk(sid, {
      walletId,
      amount: 50_000_000,
      rateBps: 520,
      startDate: today,
      endDate: addMonthsClamped(today, 6),
    });

    const newEnd = addMonthsClamped(today, 12);
    const res = await postJson(`/api/me/personal/deposits/${deposit.id}`, sid, { endDate: newEnd }, 'PATCH');
    expect(res.status).toBe(200);
    const updated = (await json<{ deposit: TermDepositView }>(res)).deposit;
    expect(updated.endDate).toBe(newEnd);
    expect(updated.interest).toBe(depositInterest(50_000_000, 520, today, newEnd));
    expect(updated.returnAmount).toBe(50_000_000 + updated.interest);

    // balance + current amount = 62_400_000: equal passes, one more fails
    const tooBig = await postJson(
      `/api/me/personal/deposits/${deposit.id}`,
      sid,
      { amount: 62_400_001 },
      'PATCH',
    );
    expect(tooBig.status).toBe(422);
    const ok = await postJson(`/api/me/personal/deposits/${deposit.id}`, sid, { amount: 62_400_000 }, 'PATCH');
    expect(ok.status).toBe(200);
    expect(await balanceOf(sid, walletId)).toBe(0);
    expect((await txRow(deposit.depositTxId))!.amount).toBe(62_400_000);
  });
});

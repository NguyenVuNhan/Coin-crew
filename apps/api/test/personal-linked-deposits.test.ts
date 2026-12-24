import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { addDays, type CaptureItemResult } from '@cc/api-domain';
import {
  addMonthsClamped,
  depositInterest,
  vnDate,
  type InboxResponse,
  type ReportData,
  type TermDepositView,
  type TermDepositsResponse,
  type WalletDetailResponse,
  type WalletDetailsResponse,
} from '@cc/core';
import { type CaptureKeyCreated } from '@cc/core-capture';
import { type ReservationsResponse } from '@cc/core-loans';
import { runTermDeposits } from '../src/personal/termDepositJob';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function postCapture(secret: string, body: unknown): Promise<Response> {
  return call('/api/capture/items', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function setup(userId: string, opts: { bankStart?: number; tkStart?: number } = {}) {
  const sid = await memberSid(userId, userId);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

  const bank = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Techcombank',
        kind: 'everyday',
        currency: 'VND',
        startAmount: opts.bankStart ?? 42_500_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet.id;

  const tk = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Tiết kiệm',
        kind: 'saving',
        currency: 'VND',
        startAmount: opts.tkStart ?? 0,
        startDate: '2026-01-01',
      }),
    )
  ).wallet.id;

  return { sid, bank, tk };
}

async function balanceOf(sid: string, walletId: string): Promise<number> {
  const res = await call(`${base}/wallets`, as(sid));
  expect(res.status).toBe(200);
  const { wallets } = await json<WalletDetailsResponse>(res);
  return wallets.find((w) => w.id === walletId)!.balance;
}

async function reservationsOf(sid: string): Promise<ReservationsResponse> {
  const res = await call(`${base}/reservations`, as(sid));
  expect(res.status).toBe(200);
  return json<ReservationsResponse>(res);
}

async function createDeposit(sid: string, body: unknown): Promise<Response> {
  return postJson(`${base}/deposits`, sid, body);
}

async function createOk(sid: string, body: unknown): Promise<TermDepositView> {
  const res = await createDeposit(sid, body);
  expect(res.status).toBe(201);
  return (await json<{ deposit: TermDepositView }>(res)).deposit;
}

async function patchDeposit(sid: string, id: string, body: unknown): Promise<Response> {
  return postJson(`${base}/deposits/${id}`, sid, body, 'PATCH');
}

async function deleteDeposit(sid: string, id: string): Promise<Response> {
  return call(`${base}/deposits/${id}`, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } });
}

async function legsOf(parentTxId: string) {
  const res = await env.DB.prepare(
    'SELECT id, wallet_id, type, amount, date, transfer_id, parent_tx_id, exclude_from_reports FROM personal_transactions WHERE parent_tx_id = ? ORDER BY type DESC',
  )
    .bind(parentTxId)
    .all<{
      id: string;
      wallet_id: string;
      type: string;
      amount: number;
      date: string;
      transfer_id: string;
      parent_tx_id: string;
      exclude_from_reports: number;
    }>();
  return res.results;
}

async function monthReport(sid: string, today: string): Promise<ReportData> {
  const res = await call(
    `${base}/report?mode=month&month=${today.slice(0, 7)}&today=${today}`,
    as(sid),
  );
  expect(res.status).toBe(200);
  return json<ReportData>(res);
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_reservation_movements').run();
  await env.DB.prepare('DELETE FROM personal_reservation_holdings').run();
  await env.DB.prepare('DELETE FROM personal_reservations').run();
  await env.DB.prepare('DELETE FROM personal_write_receipts').run();
  await env.DB.prepare('DELETE FROM personal_capture_flags').run();
  await env.DB.prepare('DELETE FROM personal_capture_raw').run();
  await env.DB.prepare('DELETE FROM personal_capture_seen').run();
  await env.DB.prepare('DELETE FROM personal_capture_counters').run();
  await env.DB.prepare('DELETE FROM personal_capture_templates').run();
  await env.DB.prepare('DELETE FROM personal_capture_accounts').run();
  await env.DB.prepare('DELETE FROM personal_merchant_memory').run();
  await env.DB.prepare('DELETE FROM personal_capture_keys').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_term_deposits').run();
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

describe('linked deposits API (paid from an everyday wallet)', () => {
  it('creates a deposit paid from bank: balances move, view carries cashWalletId, report unchanged', async () => {
    const { sid, bank, tk } = await setup('u-ldep-create');
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 6);

    const reportBefore = await monthReport(sid, today);

    const deposit = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 520,
      startDate: today,
      endDate,
    });

    expect(deposit.cashWalletId).toBe(bank);
    expect(deposit.status).toBe('active');
    expect(await balanceOf(sid, bank)).toBe(22_500_000);
    expect(await balanceOf(sid, tk)).toBe(0);

    const legs = await legsOf(deposit.depositTxId);
    expect(legs).toHaveLength(2);
    const outLeg = legs.find((l) => l.type === 'transfer_out')!;
    const inLeg = legs.find((l) => l.type === 'transfer_in')!;
    expect(outLeg).toMatchObject({
      wallet_id: bank,
      amount: 20_000_000,
      date: today,
      parent_tx_id: deposit.depositTxId,
      exclude_from_reports: 1,
    });
    expect(inLeg).toMatchObject({
      wallet_id: tk,
      amount: 20_000_000,
      date: today,
      transfer_id: outLeg.transfer_id,
      parent_tx_id: deposit.depositTxId,
      exclude_from_reports: 1,
    });

    const listRes = await call(`${base}/deposits`, as(sid));
    expect(listRes.status).toBe(200);
    const { deposits } = await json<TermDepositsResponse>(listRes);
    expect(deposits).toHaveLength(1);
    expect(deposits[0]!.cashWalletId).toBe(bank);

    const reportAfter = await monthReport(sid, today);
    expect(reportAfter).toEqual(reportBefore);
  });

  it('at maturity, principal and interest land in tk and bank stays unchanged', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = new Date('2026-06-01T03:00:00.000Z');
    vi.setSystemTime(start);
    const today = vnDate(start);
    const endDate = addMonthsClamped(today, 6);

    const { sid, bank, tk } = await setup('u-ldep-mature');
    const deposit = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 600,
      startDate: today,
      endDate,
    });
    const expectedInterest = depositInterest(20_000_000, 600, today, endDate);

    const runAt = new Date(`${endDate}T03:00:00.000Z`);
    vi.setSystemTime(runAt);
    const res = await runTermDeposits(env, runAt);
    expect(res.matured).toBe(1);

    expect(await balanceOf(sid, bank)).toBe(22_500_000);
    expect(await balanceOf(sid, tk)).toBe(20_000_000 + expectedInterest);

    const allRes = await call(`${base}/deposits?status=all`, as(sid));
    const { deposits } = await json<TermDepositsResponse>(allRes);
    expect(deposits[0]).toMatchObject({
      id: deposit.id,
      status: 'matured',
      cashWalletId: bank,
    });
  });

  it('already-ended deposit with an outside payer writes legs, deposit, and maturity rows in one batch', async () => {
    const { sid, bank, tk } = await setup('u-ldep-past');
    const startDate = '2026-03-01';
    const endDate = '2026-09-01';
    const expectedInterest = depositInterest(20_000_000, 520, startDate, endDate);

    const deposit = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 520,
      startDate,
      endDate,
    });

    expect(deposit.status).toBe('matured');
    expect(deposit.cashWalletId).toBe(bank);
    expect(deposit.principalTxId).not.toBeNull();
    expect(deposit.interestTxId).not.toBeNull();
    expect(await legsOf(deposit.depositTxId)).toHaveLength(2);
    expect(await balanceOf(sid, bank)).toBe(22_500_000);
    expect(await balanceOf(sid, tk)).toBe(20_000_000 + expectedInterest);
  });

  it('rejects more than bank unreserved cash with 422 depositExceedsBalance, including when already ended', async () => {
    const { sid, bank, tk } = await setup('u-ldep-over', { bankStart: 42_500_000 });
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 3);

    // Reserve 30,000,000 in bank -> unreserved = 12,500,000
    const purpose = (
      await json<{ reservation: { id: string } }>(
        await postJson(`${base}/reservations`, sid, { name: 'Emergency', requestId: 'p-1' }),
      )
    ).reservation.id;
    expect(
      (
        await postJson(`${base}/reservations/${purpose}/movements`, sid, {
          kind: 'reserve',
          requestId: 'r-1',
          date: today,
          walletId: bank,
          amount: 30_000_000,
        })
      ).status,
    ).toBe(200);

    // Active deposit exceeding unreserved cash -> 422 depositExceedsBalance
    const r1 = await createDeposit(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 15_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    expect(r1.status).toBe(422);
    expect(await json(r1)).toMatchObject({
      error: { code: 'VALIDATION', reason: 'depositExceedsBalance' },
    });

    // Already-ended deposit exceeding unreserved cash -> also 422 depositExceedsBalance
    const r2 = await createDeposit(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 15_000_000,
      rateBps: 500,
      startDate: '2026-03-01',
      endDate: '2026-09-01',
    });
    expect(r2.status).toBe(422);
    expect(await json(r2)).toMatchObject({
      error: { code: 'VALIDATION', reason: 'depositExceedsBalance' },
    });

    // Within unreserved cash (12,500,000) succeeds
    const ok = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 12_500_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    expect(ok.cashWalletId).toBe(bank);
    expect(await balanceOf(sid, bank)).toBe(30_000_000);
  });

  it('validates cashWalletId: same as walletId means null; rejects USD, archived, and other user wallets', async () => {
    const { sid, tk } = await setup('u-ldep-val', { tkStart: 10_000_000 });
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 3);

    const usdWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'USD',
          kind: 'everyday',
          currency: 'USD',
          startAmount: 100_000,
          startDate: '2026-01-01',
          startCostVnd: 2_500_000_000,
        }),
      )
    ).wallet.id;

    const archivedWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Old bank',
          kind: 'everyday',
          currency: 'VND',
          startAmount: 50_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet.id;
    expect(
      (await postJson(`${base}/wallets/${archivedWallet}`, sid, { archived: true }, 'PATCH')).status,
    ).toBe(200);

    const other = await setup('u-ldep-val-other');

    expect(
      (
        await createDeposit(sid, {
          walletId: tk,
          cashWalletId: usdWallet,
          amount: 5_000_000,
          rateBps: 500,
          startDate: today,
          endDate,
        })
      ).status,
    ).toBe(422);

    expect(
      (
        await createDeposit(sid, {
          walletId: tk,
          cashWalletId: archivedWallet,
          amount: 5_000_000,
          rateBps: 500,
          startDate: today,
          endDate,
        })
      ).status,
    ).toBe(422);

    expect(
      (
        await createDeposit(sid, {
          walletId: tk,
          cashWalletId: other.bank,
          amount: 5_000_000,
          rateBps: 500,
          startDate: today,
          endDate,
        })
      ).status,
    ).toBe(404);

    // No rows written from rejected attempts
    const count = await env.DB.prepare('SELECT COUNT(*) as c FROM personal_term_deposits').first<{
      c: number;
    }>();
    expect(count?.c).toBe(0);

    // cashWalletId equal to walletId is treated as null (own cash)
    const own = await createOk(sid, {
      walletId: tk,
      cashWalletId: tk,
      amount: 5_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    expect(own.cashWalletId).toBeNull();
    expect(await legsOf(own.depositTxId)).toHaveLength(0);
    expect(await balanceOf(sid, tk)).toBe(5_000_000);
  });

  it('supports reservationId with everyday payer, rejects fundingLots, and leaves tk reserved cash untouched', async () => {
    const { sid, bank, tk } = await setup('u-ldep-res', { bankStart: 42_500_000, tkStart: 15_000_000 });
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 6);

    const house = (
      await json<{ reservation: { id: string } }>(
        await postJson(`${base}/reservations`, sid, { name: 'House', requestId: 'p-house' }),
      )
    ).reservation.id;

    // Reserve 10,000,000 inside tk
    expect(
      (
        await postJson(`${base}/reservations/${house}/movements`, sid, {
          kind: 'reserve',
          requestId: 'r-tk',
          date: today,
          walletId: tk,
          amount: 10_000_000,
        })
      ).status,
    ).toBe(200);
    const tkLotId = (await reservationsOf(sid)).lots[0]!.id;

    // fundingLots with an everyday payer gives 422
    const bad = await createDeposit(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 520,
      startDate: today,
      endDate,
      reservationId: house,
      fundingLots: [{ lotId: tkLotId, amount: 10_000_000 }],
    });
    expect(bad.status).toBe(422);

    // reservationId without fundingLots assigns the whole deposit to house and leaves tk reserved cash untouched
    const dep = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 520,
      startDate: today,
      endDate,
      reservationId: house,
    });
    expect(dep.reservationId).toBe(house);
    expect(dep.cashWalletId).toBe(bank);

    const resState = await reservationsOf(sid);
    expect(resState.wallets.find((w) => w.walletId === tk)).toMatchObject({
      liquidMinor: 15_000_000,
      reservedMinor: 10_000_000,
      availableMinor: 5_000_000,
      lockedMinor: 20_000_000,
    });
    expect(resState.wallets.find((w) => w.walletId === bank)).toMatchObject({
      liquidMinor: 22_500_000,
      reservedMinor: 0,
      availableMinor: 22_500_000,
    });
    const depositLots = resState.lots.filter((l) => l.location.depositId === dep.id);
    expect(depositLots.reduce((s, l) => s + l.amount, 0)).toBe(20_000_000);
    expect(resState.lots.find((l) => l.id === tkLotId)?.location.depositId).toBeUndefined();
  });

  it('PATCH edits amount, startDate, payer, and purpose while keeping leg ids where legs exist', async () => {
    const { sid, bank, tk } = await setup('u-ldep-patch', { bankStart: 42_500_000, tkStart: 10_000_000 });
    const momo = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'MoMo',
          kind: 'everyday',
          currency: 'VND',
          startAmount: 30_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet.id;

    const today = vnDate(new Date());
    const startDate = addDays(today, -5);
    const endDate = addMonthsClamped(today, 6);

    const dep = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 500,
      startDate,
      endDate,
    });
    const initialLegs = await legsOf(dep.depositTxId);
    const initialOutId = initialLegs.find((l) => l.type === 'transfer_out')!.id;
    const initialInId = initialLegs.find((l) => l.type === 'transfer_in')!.id;

    // Amount & startDate edit without cashWalletId keeps payer and leg ids
    const newStart = addDays(today, -3);
    const r1 = await patchDeposit(sid, dep.id, { amount: 15_000_000, startDate: newStart });
    expect(r1.status).toBe(200);
    expect((await json<{ deposit: TermDepositView }>(r1)).deposit.cashWalletId).toBe(bank);
    expect(await balanceOf(sid, bank)).toBe(27_500_000);
    expect(await balanceOf(sid, tk)).toBe(10_000_000);

    const legsAfterAmt = await legsOf(dep.depositTxId);
    expect(legsAfterAmt.find((l) => l.type === 'transfer_out')).toMatchObject({
      id: initialOutId,
      wallet_id: bank,
      amount: 15_000_000,
      date: newStart,
    });
    expect(legsAfterAmt.find((l) => l.type === 'transfer_in')).toMatchObject({
      id: initialInId,
      wallet_id: tk,
      amount: 15_000_000,
      date: newStart,
    });

    // Change payer to momo -> moves money and keeps leg ids
    const r2 = await patchDeposit(sid, dep.id, { cashWalletId: momo });
    expect(r2.status).toBe(200);
    expect((await json<{ deposit: TermDepositView }>(r2)).deposit.cashWalletId).toBe(momo);
    expect(await balanceOf(sid, bank)).toBe(42_500_000);
    expect(await balanceOf(sid, momo)).toBe(15_000_000);
    expect(await balanceOf(sid, tk)).toBe(10_000_000);
    const legsAfterPayer = await legsOf(dep.depositTxId);
    expect(legsAfterPayer.find((l) => l.type === 'transfer_out')?.id).toBe(initialOutId);
    expect(legsAfterPayer.find((l) => l.type === 'transfer_in')?.id).toBe(initialInId);

    // Assign purpose later still works
    const house = (
      await json<{ reservation: { id: string } }>(
        await postJson(`${base}/reservations`, sid, { name: 'House', requestId: 'p-patch' }),
      )
    ).reservation.id;
    const rPurpose = await patchDeposit(sid, dep.id, { reservationId: house });
    expect(rPurpose.status).toBe(200);
    expect((await json<{ deposit: TermDepositView }>(rPurpose)).deposit).toMatchObject({
      reservationId: house,
      cashWalletId: momo,
    });

    // Switch to own cash (null): refused when tk (10M) can't cover 15M
    const r3 = await patchDeposit(sid, dep.id, { cashWalletId: null });
    expect(r3.status).toBe(422);
    expect(await json(r3)).toMatchObject({
      error: { code: 'VALIDATION', reason: 'depositExceedsBalance' },
    });

    // Lower to 8M and switch to own cash (null): succeeds, removes legs, records sync deletions
    const r4 = await patchDeposit(sid, dep.id, { amount: 8_000_000, cashWalletId: null });
    expect(r4.status).toBe(200);
    expect((await json<{ deposit: TermDepositView }>(r4)).deposit.cashWalletId).toBeNull();
    expect(await legsOf(dep.depositTxId)).toHaveLength(0);
    expect(await balanceOf(sid, momo)).toBe(30_000_000);
    expect(await balanceOf(sid, tk)).toBe(2_000_000);

    const dels = await env.DB.prepare(
      'SELECT transaction_id FROM personal_sync_deletions WHERE transaction_id IN (?, ?)',
    )
      .bind(initialOutId, initialInId)
      .all<{ transaction_id: string }>();
    expect(dels.results.map((r) => r.transaction_id).sort()).toEqual(
      [initialOutId, initialInId].sort(),
    );
  });

  it('allows edit, early close, and delete when an unchanged payer was archived later', async () => {
    const { sid, tk } = await setup('u-ldep-arch');
    // Use a non-default everyday wallet so it can be archived
    const payer = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Old Bank',
          kind: 'everyday',
          currency: 'VND',
          startAmount: 42_500_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet.id;
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 6);

    const dep1 = await createOk(sid, {
      walletId: tk,
      cashWalletId: payer,
      amount: 10_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    const dep2 = await createOk(sid, {
      walletId: tk,
      cashWalletId: payer,
      amount: 10_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });

    // Archive payer
    expect((await postJson(`${base}/wallets/${payer}`, sid, { archived: true }, 'PATCH')).status).toBe(200);

    // Edit dep1 note & amount without changing payer -> succeeds
    const editRes = await patchDeposit(sid, dep1.id, { note: 'Updated', amount: 12_000_000 });
    expect(editRes.status).toBe(200);
    expect((await json<{ deposit: TermDepositView }>(editRes)).deposit.cashWalletId).toBe(payer);

    // Early close dep1 -> returns to tk, leaves payer unchanged
    const closeRes = await postJson(`${base}/deposits/${dep1.id}/close`, sid, { interest: 50_000 });
    expect(closeRes.status).toBe(200);
    expect((await json<{ deposit: TermDepositView }>(closeRes)).deposit).toMatchObject({
      status: 'closed_early',
      cashWalletId: payer,
    });
    expect(await balanceOf(sid, tk)).toBe(12_050_000);
    expect(await balanceOf(sid, payer)).toBe(20_500_000);

    // Delete dep2 -> returns 10M to archived payer
    expect((await deleteDeposit(sid, dep2.id)).status).toBe(204);
    expect(await balanceOf(sid, payer)).toBe(30_500_000);
  });

  it('DELETE returns money to bank and records leg deletions for both active and matured deposits', async () => {
    const { sid, bank, tk } = await setup('u-ldep-del');
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 6);

    // 1. Active deposit
    const active = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    const activeLegs = await legsOf(active.depositTxId);
    expect(await balanceOf(sid, bank)).toBe(22_500_000);

    expect((await deleteDeposit(sid, active.id)).status).toBe(204);
    expect(await balanceOf(sid, bank)).toBe(42_500_000);
    expect(await balanceOf(sid, tk)).toBe(0);
    expect(await legsOf(active.depositTxId)).toHaveLength(0);

    const activeDels = await env.DB.prepare(
      'SELECT transaction_id FROM personal_sync_deletions WHERE transaction_id IN (?, ?, ?)',
    )
      .bind(active.depositTxId, activeLegs[0]!.id, activeLegs[1]!.id)
      .all<{ transaction_id: string }>();
    expect(activeDels.results).toHaveLength(3);

    // 2. Matured deposit
    const matured = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 500,
      startDate: '2026-03-01',
      endDate: '2026-09-01',
    });
    expect(matured.status).toBe('matured');
    const maturedLegs = await legsOf(matured.depositTxId);
    expect(await balanceOf(sid, bank)).toBe(22_500_000);

    // Reserve some of the matured return in tk -> deleting must be blocked with 409
    const purpose = (
      await json<{ reservation: { id: string } }>(
        await postJson(`${base}/reservations`, sid, { name: 'Goal', requestId: 'p-del' }),
      )
    ).reservation.id;
    expect(
      (
        await postJson(`${base}/reservations/${purpose}/movements`, sid, {
          kind: 'reserve',
          requestId: 'r-del',
          date: today,
          walletId: tk,
          amount: 10_000_000,
        })
      ).status,
    ).toBe(200);

    const blocked = await deleteDeposit(sid, matured.id);
    expect(blocked.status).toBe(409);

    // Release the reservation in tk, then delete succeeds and returns 20M to bank
    expect(
      (
        await postJson(`${base}/reservations/${purpose}/movements`, sid, {
          kind: 'release',
          requestId: 'rel-del',
          date: today,
          walletId: tk,
          amount: 10_000_000,
        })
      ).status,
    ).toBe(200);

    expect((await deleteDeposit(sid, matured.id)).status).toBe(204);
    expect(await balanceOf(sid, bank)).toBe(42_500_000);
    expect(await balanceOf(sid, tk)).toBe(0);
    expect(await legsOf(matured.depositTxId)).toHaveLength(0);
    const maturedDels = await env.DB.prepare(
      'SELECT transaction_id FROM personal_sync_deletions WHERE transaction_id IN (?, ?)',
    )
      .bind(maturedLegs[0]!.id, maturedLegs[1]!.id)
      .all<{ transaction_id: string }>();
    expect(maturedDels.results).toHaveLength(2);
  });

  it('same requestId twice creates one deposit and one set of legs', async () => {
    const { sid, bank, tk } = await setup('u-ldep-idem');
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 6);
    const body = {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
      requestId: 'dep-idem-1',
    };

    const first = await createOk(sid, body);
    const second = await createOk(sid, body);
    expect(second).toEqual(first);
    expect(await balanceOf(sid, bank)).toBe(22_500_000);
    expect(await legsOf(first.depositTxId)).toHaveLength(2);
  });

  it('inbox flags a captured expense for bank with depositTxId and refuses replace with nothing changed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T03:30:00.000Z'));

    const { sid, bank, tk } = await setup('u-ldep-inbox');
    const keyCreated = await json<CaptureKeyCreated>(
      await postJson(`${base}/capture/keys`, sid, { name: 'Bank Notif' }),
    );

    const dep = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 520,
      startDate: '2026-11-29',
      endDate: '2027-05-29',
    });

    vi.setSystemTime(new Date('2026-11-29T03:35:00.000Z'));
    const cap = await json<CaptureItemResult>(
      await postCapture(keyCreated.secret, {
        source: 'shortcut',
        externalRef: 'dep-notif-1',
        amount: 20_000_000,
        currency: 'VND',
        direction: 'out',
        merchant: 'GUI TIET KIEM',
        walletHint: 'Techcombank',
        occurredAt: '2026-11-29T10:35:00+07:00',
      }),
    );

    const inbox = await json<InboxResponse>(await call(`${base}/inbox`, as(sid)));
    const item = inbox.days.flatMap((d) => d.items).find((i) => i.id === cap.id);
    expect(item).toBeDefined();
    expect(item!.capture!.flags).toHaveLength(1);
    expect(item!.capture!.flags[0]).toMatchObject({
      kind: 'transaction',
      id: dep.depositTxId,
    });

    // Replace is refused with 422 and changes nothing
    const repRes = await postJson(`${base}/inbox/${cap.id}/resolve`, sid, {
      matchKind: 'transaction',
      matchId: dep.depositTxId,
      same: true,
      replace: true,
    });
    expect(repRes.status).toBe(422);
    expect(await balanceOf(sid, bank)).toBe(22_500_000);
    expect(await legsOf(dep.depositTxId)).toHaveLength(2);
  });

  it('detaches reservation movements on transfer_out leg when removing legs via PATCH', async () => {
    const { sid, bank, tk } = await setup('u-ldep-detach', { bankStart: 42_500_000, tkStart: 25_000_000 });
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 6);

    const purpose = (
      await json<{ reservation: { id: string } }>(
        await postJson(`${base}/reservations`, sid, { name: 'Buffer', requestId: 'p-det' }),
      )
    ).reservation.id;

    // Reserve then release 20M in bank so bank has a released-cash lot
    expect(
      (
        await postJson(`${base}/reservations/${purpose}/movements`, sid, {
          kind: 'reserve',
          requestId: 'r-det-1',
          date: today,
          walletId: bank,
          amount: 20_000_000,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await postJson(`${base}/reservations/${purpose}/movements`, sid, {
          kind: 'release',
          requestId: 'r-det-2',
          date: today,
          walletId: bank,
          amount: 20_000_000,
        })
      ).status,
    ).toBe(200);

    const dep = await createOk(sid, {
      walletId: tk,
      cashWalletId: bank,
      amount: 20_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    const outLegId = (await legsOf(dep.depositTxId)).find((l) => l.type === 'transfer_out')!.id;

    // Spend movement should be recorded against outLegId, not depositTxId
    const spendRows = await env.DB.prepare(
      "SELECT transaction_id FROM personal_reservation_movements WHERE kind = 'spend'",
    ).all<{ transaction_id: string | null }>();
    expect(spendRows.results.map((r) => r.transaction_id)).toEqual([outLegId]);

    // Switching to own cash removes the legs and detaches the movement cleanly
    const switched = await patchDeposit(sid, dep.id, { cashWalletId: null });
    expect(switched.status).toBe(200);
    expect(await legsOf(dep.depositTxId)).toHaveLength(0);
    expect(await balanceOf(sid, bank)).toBe(42_500_000);
    expect(await balanceOf(sid, tk)).toBe(5_000_000);
  });

  it('a deposit without cashWalletId behaves as before and returns cashWalletId: null', async () => {
    const { sid, tk } = await setup('u-ldep-own', { tkStart: 30_000_000 });
    const today = vnDate(new Date());
    const endDate = addMonthsClamped(today, 3);

    const dep = await createOk(sid, {
      walletId: tk,
      amount: 10_000_000,
      rateBps: 500,
      startDate: today,
      endDate,
    });
    expect(dep.cashWalletId).toBeNull();
    expect(await legsOf(dep.depositTxId)).toHaveLength(0);
    expect(await balanceOf(sid, tk)).toBe(20_000_000);
  });
});

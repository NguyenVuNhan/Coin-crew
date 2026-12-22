import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManualLoanResponse, WalletDetailResponse, WalletDetailsResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const loans = '/api/me/personal/loans';
const due = { type: 'annual', date: '2027-01-20', principal: 100_000_000, interest: 10_000_000 };
const baseline = '2026-12-01';
const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

async function setup(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  await seedLegacyStarters(owner);
  const wallet = await json<WalletDetailResponse>(await addWallet(sid, {
    name: 'Wallet', kind: 'everyday', startAmount: 50_000_000, startDate: baseline,
  }));
  const response = await postJson(`${loans}/manual`, sid, {
    requestId: 'open', name: 'House', openingDate: baseline, openingPrincipal: 580_000_000,
    monthlyTarget: 40_000_000, rows: [due],
  });
  expect(response.status).toBe(201);
  const { loan, schedule } = await json<ManualLoanResponse>(response);
  const path = `${loans}/${loan.id}`;
  return {
    sid, loan, path, schedule, walletId: wallet.wallet.id,
    get: (suffix: string) => call(`${path}/${suffix}`, as(sid)),
    post: (suffix: string, body: unknown) => postJson(`${path}/${suffix}`, sid, body),
    undo: (suffix: string, body: unknown) => postJson(`${path}/${suffix}`, sid, body, 'DELETE'),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T08:00:00.000Z'));
});

afterEach(() => vi.useRealTimers());

describe('manual loan history', () => {
  it('reverses draw, correction, fee and third-party payment', async () => {
    const { sid, post, get, undo, walletId, schedule } = await setup('history-actions');
    const drawCommand = { requestId: 'draw', revision: 0, date: '2026-12-03', amount: 20_000_000, walletId };
    const drawResponse = await post('disbursements', drawCommand);
    expect(drawResponse.status).toBe(201);
    const draw = await json<{ disbursement: { id: string }; entry: { excludeFromReports: boolean } }>(drawResponse);
    expect(draw.entry.excludeFromReports).toBe(true);
    expect(await json(await post('disbursements', drawCommand))).toEqual(draw);

    const correctionResponse = await post('figures', {
      requestId: 'correction', revision: 1, date: '2026-12-04', principalLeft: 598_000_000,
    });
    expect(correctionResponse.status).toBe(201);
    const { figure } = await json<{ figure: { id: string } }>(correctionResponse);
    const feeResponse = await post('payments', {
      requestId: 'fee', revision: 2, date: '2026-12-05', source: 'wallet', part: 'fee',
      amount: 1_000_000, walletId, categoryId: 'history-actions:fee',
    });
    expect(feeResponse.status).toBe(201);
    const fee = await json<{ payment: { id: string }; entry: { excludeFromReports: boolean } }>(feeResponse);
    expect(fee.entry.excludeFromReports).toBe(false);
    const thirdPartyResponse = await post('payments', {
      requestId: 'other', revision: 3, date: '2026-12-06', source: 'other', part: 'principal', amount: 8_000_000,
    });
    expect(thirdPartyResponse.status).toBe(201);
    const other = await json<{ payment: { id: string }; entry: null }>(thirdPartyResponse);
    expect(other.entry).toBeNull();

    const { principal } = await json<{ principal: number }>(await get('history'));
    const walletBalance = async () => (await json<WalletDetailsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    )).wallets.find((wallet) => wallet.id === walletId)!.balance;
    const credit = await env.DB.prepare(
      "SELECT coalesce(sum(amount), 0) AS total FROM personal_reservation_movements WHERE user_id = ? AND kind = 'contribution'",
    ).bind('history-actions').first<number>('total');
    expect([principal, (await walletBalance()) - 50_000_000, credit]).toEqual([590_000_000, 19_000_000, 0]);

    for (const [index, operation] of [
      `payments/${other.payment.id}`, `payments/${fee.payment.id}`,
      `figures/${figure.id}`, `disbursements/${draw.disbursement.id}`,
    ].entries()) {
      expect((await undo(operation, { requestId: `undo-${index}`, revision: 4 + index })).status).toBe(200);
    }
    expect(await json(await get('history'))).toMatchObject({
      principal: 580_000_000, revision: 8, anchors: expect.arrayContaining([
        expect.objectContaining({ id: figure.id, reversedAt: expect.any(String) }),
      ]),
    });
    expect(await walletBalance()).toBe(50_000_000);
    expect(await json(await get('obligations'))).toMatchObject({ revision: 8, rows: schedule.rows });
  });

  it('uses the end-of-day correction before replaying later draws and retains replaced figures', async () => {
    const { post, get, undo, walletId } = await setup('history-correction');
    const payment = await post('payments', {
      requestId: 'principal', revision: 0, date: '2026-12-04', source: 'other', part: 'principal', amount: 8_000_000,
    });
    expect(payment.status).toBe(201);
    const first = await post('figures', { requestId: 'first', revision: 1, date: '2026-12-04', principalLeft: 575_000_000 });
    const second = await post('figures', { requestId: 'second', revision: 2, date: '2026-12-04', principalLeft: 578_000_000 });
    expect([first.status, second.status]).toEqual([201, 201]);
    const { figure } = await json<{ figure: { id: string } }>(second);
    expect((await post('disbursements', {
      requestId: 'later-draw', revision: 3, date: '2026-12-05', amount: 20_000_000, walletId,
    })).status).toBe(201);
    expect(await json(await get('history?asOf=2026-12-04'))).toMatchObject({ principal: 578_000_000 });
    expect(await json(await get('history'))).toMatchObject({ principal: 598_000_000 });
    expect((await undo(`figures/${figure.id}`, { requestId: 'undo-second', revision: 4 })).status).toBe(200);
    expect(await json(await get('history'))).toMatchObject({ principal: 595_000_000 });
  });

  it('serializes a payment and a concurrent schedule edit against the same loan revision', async () => {
    const { post, get, sid, path, schedule } = await setup('history-race');
    const payment = {
      requestId: 'pay', revision: 0, date: '2026-12-04', source: 'other',
      obligationId: schedule.rows[0]!.id, principal: 100_000_000, interest: 0,
    };
    const [paid, edited] = await Promise.all([
      post('payments', payment),
      postJson(`${path}/obligations`, sid, {
        requestId: 'edit', revision: 0, rows: [{ ...due, principal: 90_000_000 }],
      }, 'PUT'),
    ]);
    expect([paid.status, edited.status]).toEqual(paid.status === 201 ? [201, 409] : [409, 200]);
    const after = await json<ManualLoanResponse['schedule']>(await get('obligations'));
    expect(after.revision).toBe(1);
    expect(after.rows[0]).toMatchObject(paid.status === 201
      ? { principal: 100_000_000, paidPrincipal: 100_000_000 }
      : { principal: 90_000_000, paidPrincipal: 0 });
    if (edited.status === 200) expect((await post('payments', { ...payment, revision: 1 })).status).toBe(422);
  });

  it('requires baseline reconfirmation for migrated history changes and isolates foreign owners and wallets', async () => {
    const { post, path, loan, get, undo } = await setup('history-migrated');
    const foreign = await setup('history-foreign');
    await env.DB.batch([
      env.DB.prepare("UPDATE personal_loan_settings SET cutover_date = ?, cutover_version = 1 WHERE loan_id = ?").bind(baseline, loan.id),
      env.DB.prepare("UPDATE personal_loan_principal_anchors SET kind = 'cutover' WHERE loan_id = ?").bind(loan.id),
      env.DB.prepare(`INSERT INTO personal_contract_loan_payments
        (id, loan_id, user_id, date, part, amount, source, created_at)
        VALUES ('old-principal', ?, 'history-migrated', '2026-11-20', 'principal', 10000000, 'other', '2026-11-20')`).bind(loan.id),
    ]);
    expect((await call(`${path}/history`, as(foreign.sid))).status).toBe(404);
    expect((await postJson(`${path}/payments`, foreign.sid, {
      requestId: 'foreign', revision: 0, date: '2026-12-07', source: 'other', part: 'principal', amount: 1,
    })).status).toBe(404);
    expect((await post('disbursements', {
      requestId: 'foreign-wallet', revision: 0, date: '2026-12-07', walletId: foreign.walletId, amount: 10,
    })).status).toBe(404);
    expect((await undo('payments/old-principal', { requestId: 'old', revision: 0 })).status).toBe(422);
    expect((await undo('payments/old-principal', {
      requestId: 'old', revision: 0, baselinePrincipal: 590_000_000,
    })).status).toBe(200);
    expect(await json(await get('history'))).toMatchObject({
      principal: 590_000_000, revision: 1,
      anchors: expect.arrayContaining([expect.objectContaining({ kind: 'cutover', principal: 580_000_000 })]),
    });
  });
});

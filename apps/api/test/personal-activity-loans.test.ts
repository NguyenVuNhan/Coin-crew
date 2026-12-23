import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManualLoanResponse, WalletDetailResponse } from '@cc/core';
import { json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const loans = '/api/me/personal/loans';

async function activityRows(userId: string) {
  const { results } = await env.DB.prepare(
    'SELECT action, origin, transaction_id, details_json FROM personal_activity WHERE user_id = ? ORDER BY created_at, id',
  ).bind(userId).all<{ action: string; origin: string; transaction_id: string | null; details_json: string }>();
  return results;
}

async function setup(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  await seedLegacyStarters(owner);
  const { wallet } = await json<WalletDetailResponse>(await addWallet(sid, {
    name: 'Bank', kind: 'everyday', startAmount: 10_000_000, startDate: '2026-12-01',
  }));
  return { sid, walletId: wallet.id };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T08:00:00.000Z'));
});

afterEach(() => vi.useRealTimers());

describe('Book activity for loans (after #201/#204)', () => {
  it('a new loan with opening money logs exactly one entry_added with origin loan', async () => {
    const owner = 'act-loan-opening';
    const { sid, walletId } = await setup(owner);
    const response = await postJson(`${loans}/manual`, sid, {
      requestId: 'open', name: 'House', openingDate: '2026-12-02', openingPrincipal: 5_000_000,
      monthlyTarget: 0, openingWalletId: walletId,
    });
    expect(response.status).toBe(201);

    const rows = await activityRows(owner);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'entry_added', origin: 'loan' });
    expect(JSON.parse(rows[0]!.details_json).entry).toMatchObject({ type: 'income', amount: 5_000_000, walletName: 'Bank' });
  });

  it('a new loan without opening money logs nothing', async () => {
    const owner = 'act-loan-no-opening';
    const { sid } = await setup(owner);
    const response = await postJson(`${loans}/manual`, sid, {
      requestId: 'open', name: 'House', openingDate: '2026-12-02', openingPrincipal: 5_000_000, monthlyTarget: 0,
    });
    expect(response.status).toBe(201);
    expect(await activityRows(owner)).toHaveLength(0);
  });

  it('a loan draw logs exactly one entry_added with origin loan', async () => {
    const owner = 'act-loan-draw';
    const { sid, walletId } = await setup(owner);
    const created = await postJson(`${loans}/manual`, sid, {
      requestId: 'open', name: 'House', openingDate: '2026-12-01', openingPrincipal: 580_000_000, monthlyTarget: 0,
    });
    const { loan } = await json<ManualLoanResponse>(created);

    const draw = await postJson(`${loans}/${loan.id}/disbursements`, sid, {
      requestId: 'draw', revision: 0, date: '2026-12-03', amount: 20_000_000, walletId,
    });
    expect(draw.status).toBe(201);
    const { entry } = await json<{ entry: { id: string } }>(draw);

    const rows = await activityRows(owner);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'entry_added', origin: 'loan', transaction_id: entry.id });
  });
});

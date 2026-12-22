import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import type { LoanHistoryView, ManualLoanResponse, WalletDetailResponse, WalletDetailsResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const createPath = `${base}/loans/manual`;
const openingDate = '2026-01-02';
const input = {
  requestId: 'opening-money', name: 'House', openingDate, openingPrincipal: 5_000_000, monthlyTarget: 0,
};

async function session(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  return sid;
}

async function wallet(sid: string, currency = 'VND') {
  const response = await addWallet(sid, {
    name: 'Bank', kind: 'everyday', currency, startAmount: currency === 'VND' ? 100_000 : 0, startDate: '2026-01-01',
  });
  expect(response.status).toBe(201);
  return (await json<WalletDetailResponse>(response)).wallet;
}

it('posts one opening borrow income and keeps principal at the baseline on concurrent and sequential retries', async () => {
  const owner = 'opening-money-owner';
  const sid = await session(owner);
  const { id: openingWalletId } = await wallet(sid);
  const command = { ...input, openingWalletId };
  const post = () => postJson(createPath, sid, command);
  const [first, concurrent] = await Promise.all([post(), post()]);
  const replay = await post();
  expect([first.status, concurrent.status, replay.status]).toEqual([201, 201, 201]);
  const result = await json<ManualLoanResponse>(first);
  expect(await json<ManualLoanResponse>(concurrent)).toEqual(result);
  expect(await json<ManualLoanResponse>(replay)).toEqual(result);

  const headers = { Cookie: `sid=${sid}` };
  const history = await json<LoanHistoryView>(await call(`${base}/loans/${result.loan.id}/history`, { headers }));
  expect(history).toMatchObject({
    principal: input.openingPrincipal, revision: 0, draws: [],
    anchors: [{ date: openingDate, principal: input.openingPrincipal, kind: 'opening' }],
  });
  const entries = await env.DB.prepare(`
    SELECT wallet_id, type, amount, category_id, date, exclude_from_reports, external_ref
    FROM personal_transactions WHERE user_id = ?
  `).bind(owner).all();
  expect(entries.results).toEqual([{
    wallet_id: openingWalletId, type: 'income', amount: input.openingPrincipal, date: openingDate,
    category_id: `${owner}:borrow`, exclude_from_reports: 1, external_ref: `loan-opening:${history.anchors[0]!.id}`,
  }]);
  expect((await json<WalletDetailsResponse>(await call(`${base}/wallets`, { headers }))).wallets)
    .toEqual([expect.objectContaining({ id: openingWalletId, balance: 5_100_000 })]);
  expect((await postJson(createPath, sid, input)).status).toBe(409);
});

it('rejects ineligible wallets without consuming the creation receipt', async () => {
  const sid = await session('opening-money-validation');
  const stranger = await session('opening-money-stranger');
  const usd = await wallet(sid, 'USD');
  const foreign = await wallet(stranger);
  const vnd = await wallet(sid);
  expect((await postJson(createPath, sid, { ...input, openingWalletId: usd.id })).status).toBe(422);
  expect((await postJson(createPath, sid, { ...input, openingWalletId: foreign.id })).status).toBe(404);
  expect((await postJson(createPath, sid, { ...input, openingWalletId: vnd.id, openingPrincipal: 0 })).status).toBe(422);
  expect((await postJson(createPath, sid, { ...input, openingWalletId: vnd.id })).status).toBe(201);
});

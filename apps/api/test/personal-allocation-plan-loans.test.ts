import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { AllocPlanResponse, AllocPlansResponse } from '@cc/core-allocation';
import { call, json, memberSid } from './helpers';
import { postJson, seedLegacyStarters, switchOn } from './personal-helpers';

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

describe('retired allocation plan loan lines', () => {
  it('rejects legacy loan payloads on create and update', async () => {
    const { sid } = await setupUser('u-retired-plan', 'Owner');
    const path = '/api/me/personal/allocation/plans';
    const created = await postJson(path, sid, { name: 'Ordinary plan', loans: [] });
    expect(created.status).toBe(201);
    const { plan } = await json<AllocPlanResponse>(created);
    const staleBody = {
      name: 'Stale rename',
      loans: [{ loanId: 'legacy-loan', mode: 'fixed', amount: 100_000 }],
    };
    expect((await postJson(path, sid, staleBody)).status).toBe(422);
    expect((await putJson(`${path}/${plan.id}`, sid, staleBody)).status).toBe(422);
    expect((await json<AllocPlansResponse>(await call(path, as(sid)))).plans).toEqual([{ ...plan, walletIds: expect.any(Array) }]);
  });
});

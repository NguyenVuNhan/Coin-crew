import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { TermDepositView, TermDepositsResponse, WalletDetailResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });
const TODAY = '2026-11-15';

async function setup(userId: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T05:00:00.000Z`));
  const sid = await memberSid(userId, userId);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  const wallet = async (name: string, kind: 'everyday' | 'saving', startAmount: number) =>
    (await json<WalletDetailResponse>(
      await addWallet(sid, { name, kind, currency: 'VND', startAmount, startDate: '2026-01-01' }),
    )).wallet.id;
  const bank = await wallet('Bank', 'everyday', 10_000_000);
  const tk = await wallet('Saving', 'saving', 10_000_000);
  return { sid, bank, tk };
}

const depositBody = (walletId: string, extra: Record<string, unknown> = {}) => ({
  walletId, amount: 1_000_000, rateBps: 500, startDate: TODAY, endDate: '2027-05-15', ...extra,
});

async function createOk(sid: string, body: unknown): Promise<TermDepositView> {
  const res = await postJson(`${base}/deposits`, sid, body);
  expect(res.status).toBe(201);
  return (await json<{ deposit: TermDepositView }>(res)).deposit;
}

async function patchOk(sid: string, id: string, body: unknown): Promise<TermDepositView> {
  const res = await postJson(`${base}/deposits/${id}`, sid, body, 'PATCH');
  expect(res.status).toBe(200);
  return (await json<{ deposit: TermDepositView }>(res)).deposit;
}

async function listed(sid: string, id: string): Promise<TermDepositView> {
  const res = await call(`${base}/deposits?status=all`, as(sid));
  const { deposits } = await json<TermDepositsResponse>(res);
  return deposits.find((d) => d.id === id)!;
}

async function tagsOf(txId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT t.name FROM personal_transaction_tags x JOIN personal_tags t ON t.id = x.tag_id WHERE x.transaction_id = ? ORDER BY x.rowid',
  ).bind(txId).all<{ name: string }>();
  return results.map((r) => r.name);
}

async function activity(userId: string) {
  const { results } = await env.DB.prepare(
    'SELECT action, details_json AS details FROM personal_activity WHERE user_id = ? ORDER BY rowid',
  ).bind(userId).all<{ action: string; details: string }>();
  return results.map((r) => ({ action: r.action, details: JSON.parse(r.details) as {
    entry?: { tags: string[] }; changes?: { field: string }[];
  } }));
}

afterEach(() => vi.useRealTimers());

describe('tags on a term deposit', () => {
  it('saves tags on the opening transaction only, and returns and logs them', async () => {
    const { sid, tk } = await setup('dt-create');
    const deposit = await createOk(sid, depositBody(tk, { tags: [' Car ', 'car', 'Goal'] }));
    expect(deposit.tags).toEqual(['Car', 'Goal']);
    expect(await tagsOf(deposit.depositTxId)).toEqual(['Car', 'Goal']);
    expect((await listed(sid, deposit.id)).tags).toEqual(['Car', 'Goal']);
    expect((await activity('dt-create')).at(-1)!.details.entry!.tags).toEqual(['Car', 'Goal']);
  });

  it('accepts a request without tags', async () => {
    const { sid, tk } = await setup('dt-none');
    const deposit = await createOk(sid, depositBody(tk));
    expect(deposit.tags).toEqual([]);
    expect(await tagsOf(deposit.depositTxId)).toEqual([]);
  });

  it('uses the same limits as entries and writes nothing when they fail', async () => {
    const { sid, tk } = await setup('dt-limits');
    for (const tags of [Array.from({ length: 11 }, (_, i) => `t${i}`), ['x'.repeat(31)], ['  '], 'Car', [1]]) {
      const res = await postJson(`${base}/deposits`, sid, depositBody(tk, { tags }));
      expect(res.status).toBe(422);
    }
    const res = await call(`${base}/deposits?status=all`, as(sid));
    expect((await json<TermDepositsResponse>(res)).deposits).toEqual([]);
  });

  it('keeps one set of tags when the same request is repeated, and rejects changed tags under its id', async () => {
    const { sid, tk } = await setup('dt-repeat');
    const body = depositBody(tk, { tags: ['Car'], requestId: 'dt-repeat-1' });
    const first = await createOk(sid, body);
    const second = await createOk(sid, body);
    expect(second.id).toBe(first.id);
    expect(second.tags).toEqual(['Car']);
    expect(await tagsOf(first.depositTxId)).toEqual(['Car']);
    const changed = await postJson(`${base}/deposits`, sid, { ...body, tags: ['Other'] });
    expect(changed.status).toBe(409);
  });

  it("never links another person's tag, even with the same name", async () => {
    const other = await setup('dt-other');
    await createOk(other.sid, depositBody(other.tk, { tags: ['Secret'] }));
    const mine = await setup('dt-mine');
    const deposit = await createOk(mine.sid, depositBody(mine.tk, { tags: ['secret'] }));
    const row = await env.DB.prepare(
      'SELECT t.user_id AS owner FROM personal_transaction_tags x JOIN personal_tags t ON t.id = x.tag_id WHERE x.transaction_id = ?',
    ).bind(deposit.depositTxId).first<{ owner: string }>();
    expect(row!.owner).toBe('dt-mine');
    expect(deposit.tags).toEqual(['secret']);
  });

  it('keeps tags on other edits, replaces and removes them, and logs the change', async () => {
    const { sid, tk } = await setup('dt-edit');
    const deposit = await createOk(sid, depositBody(tk, { tags: ['Car'] }));

    const kept = await patchOk(sid, deposit.id, { amount: 2_000_000, note: 'Bank' });
    expect(kept.tags).toEqual(['Car']);
    expect(await tagsOf(deposit.depositTxId)).toEqual(['Car']);
    expect((await activity('dt-edit')).at(-1)!.details.entry!.tags).toEqual(['Car']);

    const replaced = await patchOk(sid, deposit.id, { tags: ['House', 'Car'] });
    expect(replaced.tags).toEqual(['House', 'Car']);
    expect(await tagsOf(deposit.depositTxId)).toEqual(['House', 'Car']);
    const last = (await activity('dt-edit')).at(-1)!;
    expect(last.action).toBe('entry_edited');
    expect(last.details.changes!.map((c) => c.field)).toEqual(['tags']);

    const removed = await patchOk(sid, deposit.id, { tags: [] });
    expect(removed.tags).toEqual([]);
    expect(await tagsOf(deposit.depositTxId)).toEqual([]);
  });

  it('removes the tag links when the deposit is deleted and logs the tags', async () => {
    const { sid, tk } = await setup('dt-delete');
    const deposit = await createOk(sid, depositBody(tk, { tags: ['Car'] }));
    const res = await call(`${base}/deposits/${deposit.id}`, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } });
    expect(res.status).toBe(204);
    expect(await tagsOf(deposit.depositTxId)).toEqual([]);
    const last = (await activity('dt-delete')).at(-1)!;
    expect(last.action).toBe('entry_deleted');
    expect(last.details.entry!.tags).toEqual(['Car']);
  });

  it('puts no tags on principal or interest rows', async () => {
    const { sid, tk } = await setup('dt-close');
    const opened = await createOk(sid, depositBody(tk, { startDate: '2026-11-01', tags: ['Car'] }));
    const res = await postJson(`${base}/deposits/${opened.id}/close`, sid, { interest: 5_000 });
    const { deposit } = await json<{ deposit: TermDepositView }>(res);
    expect(deposit.tags).toEqual(['Car']);
    expect(await tagsOf(deposit.principalTxId!)).toEqual([]);
    expect(await tagsOf(deposit.interestTxId!)).toEqual([]);

    const ended = await createOk(sid, depositBody(tk, { startDate: '2026-05-01', endDate: '2026-11-01', tags: ['Car'] }));
    expect(await tagsOf(ended.depositTxId)).toEqual(['Car']);
    expect(await tagsOf(ended.principalTxId!)).toEqual([]);
    expect(await tagsOf(ended.interestTxId!)).toEqual([]);
  });

  it('leaves reports, the tag report and tag budgets unchanged', async () => {
    const { sid, bank, tk } = await setup('dt-reports');
    const spend = await postJson(`${base}/transactions`, sid, {
      walletId: bank, type: 'expense', amount: 100_000, categoryId: 'dt-reports:food', date: TODAY, tags: ['Trip'],
    });
    expect(spend.status).toBe(201);
    const tags = await json<{ tags: { id: string; name: string }[] }>(await call(`${base}/tags`, as(sid)));
    const tagId = tags.tags.find((t) => t.name === 'Trip')!.id;
    const budget = await postJson(`${base}/budgets`, sid, {
      name: 'Trip', target: { kind: 'tag', tagId }, currency: 'VND', amount: 500_000,
      periodKind: 'month', monthStartDay: 1, excludedWalletIds: [], today: TODAY,
    });
    expect(budget.status).toBe(201);

    const read = async (path: string) => {
      const res = await call(`${base}${path}`, as(sid));
      expect(res.status).toBe(200);
      return res.json();
    };
    const paths = [
      `/report?mode=month&month=2026-11&today=${TODAY}`,
      `/report?mode=month&month=2026-11&today=${TODAY}&tagId=${tagId}`,
      `/budgets/progress?today=${TODAY}`,
    ];
    const before = await Promise.all(paths.map(read));
    const deposit = await createOk(sid, depositBody(tk, { tags: ['Trip'] }));
    expect(await tagsOf(deposit.depositTxId)).toEqual(['Trip']);
    expect(await Promise.all(paths.map(read))).toEqual(before);
    expect(JSON.stringify(before[2])).toContain('100000');
  });
});

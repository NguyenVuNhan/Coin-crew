import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  CategoriesResponse,
  EntriesResponse,
  EntryView,
  ListResponse,
  WalletDetailResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn, seedLegacyStarters } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

const getEntry = (id: string, sid: string | null) =>
  call(`/api/me/personal/transactions/${encodeURIComponent(id)}`, sid ? as(sid) : {});

const getList = (qs: string, sid: string) =>
  call(`/api/me/personal/transactions?${qs}`, as(sid));

const getCategories = (sid: string) =>
  call('/api/me/personal/categories', as(sid));

const createEntry = (sid: string, body: unknown) =>
  postJson('/api/me/personal/transactions', sid, body);

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
});

describe('GET /api/me/personal/transactions/:id', () => {
  it('returns 200 with the same EntryView shape as the list for the owner, and 404 for another user', async () => {
    const ownerSid = await memberSid('u-get-owner', 'Owner');
    await switchOn('u-get-owner');
    await seedLegacyStarters('u-get-owner');

    const otherSid = await memberSid('u-get-other', 'Other');
    await switchOn('u-get-other');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(ownerSid, { name: 'Ví chính', startAmount: 1_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;
    const cats = (await json<CategoriesResponse>(await getCategories(ownerSid))).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    const createRes = await createEntry(ownerSid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 85_000,
      categoryId: food.id,
      date: '2026-03-14',
      time: '19:15',
      note: 'Bún chả',
      tags: ['dinner', 'hanoi'],
    });
    expect(createRes.status).toBe(201);
    const created = (await json<EntriesResponse>(createRes)).entries[0]!;

    // Compare single-entry GET against the list response for that month
    const listRes = await getList('month=2026-03', ownerSid);
    expect(listRes.status).toBe(200);
    const listBody = await json<ListResponse>(listRes);
    const listRow = listBody.rows.find((r) => r.kind === 'entry' && r.entry.id === created.id);
    expect(listRow).toBeDefined();

    const getRes = await getEntry(created.id, ownerSid);
    expect(getRes.status).toBe(200);
    const { entry } = await json<{ entry: EntryView }>(getRes);
    expect(entry).toEqual(listRow!.kind === 'entry' ? listRow!.entry : null);

    // Another user gets 404
    const otherRes = await getEntry(created.id, otherSid);
    expect(otherRes.status).toBe(404);

    // Unknown id gets 404
    const missingRes = await getEntry('tx-does-not-exist', ownerSid);
    expect(missingRes.status).toBe(404);

    // Unauthenticated gets 401
    const unauthRes = await getEntry(created.id, null);
    expect(unauthRes.status).toBe(401);
  });

  it('preserves recurring source and ruleId on single-entry GET', async () => {
    const sid = await memberSid('u-get-rec', 'RecOwner');
    await switchOn('u-get-rec');
    await seedLegacyStarters('u-get-rec');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Bank', startAmount: 5_000_000, startDate: '2026-01-01' }),
      )
    ).wallet;
    const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
    const rent = cats.find((c) => c.type === 'expense')!;

    await env.DB.prepare(
      `INSERT INTO personal_transactions
        (id, user_id, wallet_id, type, amount, category_id, date, time, note, exclude_from_reports, source, external_ref, created_at, updated_at, sync_version)
       VALUES (?, ?, ?, 'expense', 6000000, ?, '2026-02-05', NULL, 'Rent', 0, 'recurring', 'rule-rent-1:2026-02-05', '2026-02-05T00:00:00.000Z', '2026-02-05T00:00:00.000Z', 1)`,
    )
      .bind('tx-rec-direct', 'u-get-rec', wallet.id, rent.id)
      .run();

    const res = await getEntry('tx-rec-direct', sid);
    expect(res.status).toBe(200);
    const { entry } = await json<{ entry: EntryView }>(res);
    expect(entry.source).toBe('recurring');
    expect(entry.ruleId).toBe('rule-rent-1');
  });
});

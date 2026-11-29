import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  CategoriesResponse,
  EventRowsBatchResponse,
  EventRowsResponse,
  EventSavedResponse,
  WalletDetailResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

const createEvent = (sid: string | null, body: unknown) =>
  postJson('/api/me/personal/events', sid, body);

const getEventRows = (sid: string | null, id: string) =>
  call(`/api/me/personal/events/${encodeURIComponent(id)}/rows`, sid ? as(sid) : {});

const getBatchEventRows = (sid: string | null, ids: string[]) =>
  call(
    `/api/me/personal/events/rows?ids=${ids.map((id) => encodeURIComponent(id)).join(',')}`,
    sid ? as(sid) : {},
  );

const getCategories = (sid: string) => call('/api/me/personal/categories', as(sid));

const createEntry = (sid: string, body: unknown) =>
  postJson('/api/me/personal/transactions', sid, body);

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_event_share_marks').run();
  await env.DB.prepare('DELETE FROM personal_event_groups').run();
  await env.DB.prepare('DELETE FROM personal_events').run();
  await env.DB.prepare('DELETE FROM personal_budget_excluded_wallets').run();
  await env.DB.prepare('DELETE FROM personal_budget_limits').run();
  await env.DB.prepare('DELETE FROM personal_budgets').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_group_link_tags').run();
  await env.DB.prepare('DELETE FROM personal_group_links').run();
  await env.DB.prepare('DELETE FROM personal_group_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_trip_cache').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
});

describe('GET /me/personal/events/rows', () => {
  it('guards the route: 401 signed out, 403 personal off, empty ids returns {}', async () => {
    expect((await getBatchEventRows(null, ['ev-1'])).status).toBe(401);

    const userId = 'u-batch-guard';
    const sid = await memberSid(userId, 'GuardUser');
    expect((await getBatchEventRows(sid, ['ev-1'])).status).toBe(403);

    await switchOn(userId);
    const emptyRes = await call('/api/me/personal/events/rows', as(sid));
    expect(emptyRes.status).toBe(200);
    expect(await json<EventRowsBatchResponse>(emptyRes)).toEqual({ rows: {} });
  });

  it('returns { rows: { [eventId]: CountedSpendRow[] } } matching /:id/rows and ignores foreign/invalid ids', async () => {
    const ownerId = 'u-batch-owner';
    const ownerSid = await memberSid(ownerId, 'Owner');
    await switchOn(ownerId);

    const otherId = 'u-batch-other';
    const otherSid = await memberSid(otherId, 'Other');
    await switchOn(otherId);

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(ownerSid, { name: 'Cash', currency: 'VND', startAmount: 10_000_000 }),
      )
    ).wallet;
    const { categories } = await json<CategoriesResponse>(await getCategories(ownerSid));
    const foodCat = categories.find((c) => c.type === 'expense')!;

    const ev1 = (
      await json<EventSavedResponse>(
        await createEvent(ownerSid, {
          name: 'Đà Lạt',
          start: '2026-12-10',
          end: '2026-12-12',
          groupIds: [],
          today: '2026-12-01',
        }),
      )
    ).event;
    const ev2 = (
      await json<EventSavedResponse>(
        await createEvent(ownerSid, {
          name: 'Huế',
          start: '2026-12-15',
          end: '2026-12-18',
          groupIds: [],
          today: '2026-12-01',
        }),
      )
    ).event;
    const evNullTag = (
      await json<EventSavedResponse>(
        await createEvent(ownerSid, {
          name: 'No Tag',
          start: '2026-12-20',
          end: '2026-12-22',
          groupIds: [],
          today: '2026-12-01',
        }),
      )
    ).event;
    await env.DB.prepare('DELETE FROM personal_tags WHERE id = ?').bind(evNullTag.tagId).run();

    const foreignEv = (
      await json<EventSavedResponse>(
        await createEvent(otherSid, {
          name: 'Foreign',
          start: '2026-12-10',
          end: '2026-12-12',
          groupIds: [],
          today: '2026-12-01',
        }),
      )
    ).event;

    await createEntry(ownerSid, {
      walletId: wallet.id,
      type: 'expense',
      amount: 450_000,
      categoryId: foodCat.id,
      date: '2026-12-10',
      time: '10:00',
      note: 'Coffee',
      tags: [ev1.tagName!],
    });
    await createEntry(ownerSid, {
      walletId: wallet.id,
      type: 'expense',
      amount: 720_000,
      categoryId: foodCat.id,
      date: '2026-12-16',
      time: '18:00',
      note: 'Dinner',
      tags: [ev2.tagName!],
    });

    const batchRes = await getBatchEventRows(ownerSid, [
      ev1.id,
      ev2.id,
      evNullTag.id,
      foreignEv.id,
      'non-existent-id',
    ]);
    expect(batchRes.status).toBe(200);
    const batchBody = await json<EventRowsBatchResponse>(batchRes);

    // Foreign and invalid ids are ignored
    expect(Object.keys(batchBody.rows).sort()).toEqual([ev1.id, ev2.id, evNullTag.id].sort());
    expect(batchBody.rows[foreignEv.id]).toBeUndefined();
    expect(batchBody.rows['non-existent-id']).toBeUndefined();

    // Matches /:id/rows shape and content
    const single1 = await json<EventRowsResponse>(await getEventRows(ownerSid, ev1.id));
    const single2 = await json<EventRowsResponse>(await getEventRows(ownerSid, ev2.id));
    expect(batchBody.rows[ev1.id]).toEqual(single1.rows);
    expect(batchBody.rows[ev2.id]).toEqual(single2.rows);
    expect(batchBody.rows[evNullTag.id]).toEqual([]);
  });

  it('returns 400 when more than 50 ids are requested and 200 for exactly 50', async () => {
    const userId = 'u-batch-cap';
    const sid = await memberSid(userId, 'CapUser');
    await switchOn(userId);

    const fiftyIds = Array.from({ length: 50 }, (_, i) => `ev-${i + 1}`);
    const okRes = await getBatchEventRows(sid, fiftyIds);
    expect(okRes.status).toBe(200);
    expect(await json<EventRowsBatchResponse>(okRes)).toEqual({ rows: {} });

    const fiftyOneIds = Array.from({ length: 51 }, (_, i) => `ev-${i + 1}`);
    const errRes = await getBatchEventRows(sid, fiftyOneIds);
    expect(errRes.status).toBe(400);
  });
});

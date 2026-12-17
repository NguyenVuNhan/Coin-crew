import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { getDb } from '@cc/api-db/client';
import type { GroupLinkView, TagView } from '@cc/core';
import { loadGroupRows } from '../src/personal/groupShares';
import { call, json, memberSid, PID, seedTrip, T, U } from './helpers';
import { postJson, switchOn } from './personal-helpers';

async function runSql(query: string, ...binds: unknown[]) {
  await env.DB.prepare(query).bind(...binds).run();
}

async function seedExpense(id: string) {
  await runSql(
    `INSERT INTO transactions (
      id, root_id, parent_id, is_latest, trip_id, type, description, amount, amount_confirmed,
      currency, spent_on, payer_id, to_id, split_mode, status, created_by_participant_id,
      meta_json, created_at, updated_at
    ) VALUES (?, ?, NULL, 1, ?, 'expense', 'Bữa tối', 200000, NULL, 'VND', '2026-10-10', ?, NULL, 'equal', 'approved', ?, NULL, '2026-10-10T10:00:00.000Z', '2026-10-10T10:00:00.000Z')`,
    id,
    id,
    T.tripId,
    PID.M,
    PID.M,
  );
  await runSql(
    'INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES (?, ?, 1, 100000)',
    id,
    PID.M,
  );
  await runSql(
    'INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES (?, ?, 1, 100000)',
    id,
    PID.A,
  );
}

async function seedTag(id: string, userId: string, name: string) {
  await runSql(
    `INSERT INTO personal_tags (id, user_id, name, created_at) VALUES (?, ?, ?, '2026-10-01T00:00:00.000Z')`,
    id,
    userId,
    name,
  );
}

describe('PUT /api/me/personal/group-links/:rootId tagNames', () => {
  it('creates new tags and reuses existing tags case-insensitively', async () => {
    await seedTrip();
    const sid = await memberSid(U.minh, 'Minh');
    await switchOn(U.minh, 1);
    await seedTag('tag-dalat', U.minh, 'Đà Lạt');
    await seedExpense('e-tag-1');

    const res = await postJson(
      '/api/me/personal/group-links/e-tag-1',
      sid,
      { tagNames: ['đà lạt', 'Phú Quốc'] },
      'PUT',
    );
    expect(res.status).toBe(200);
    const { link } = await json<{ link: GroupLinkView }>(res);
    expect(link.tagIds).toHaveLength(2);
    expect(link.tagIds).toContain('tag-dalat');

    const newTagId = link.tagIds.find((id) => id !== 'tag-dalat');
    expect(newTagId).toBeTruthy();

    const tagsRes = await call('/api/me/personal/tags', { headers: { Cookie: `sid=${sid}` } });
    expect(tagsRes.status).toBe(200);
    const { tags } = await json<{ tags: TagView[] }>(tagsRes);
    const created = tags.find((t) => t.id === newTagId);
    expect(created?.name).toBe('Phú Quốc');
    // Existing tag reused without duplicating Đà Lạt
    expect(tags.filter((t) => t.name.toLowerCase() === 'đà lạt')).toHaveLength(1);

    const rows = await loadGroupRows(getDb(env), U.minh);
    const row = rows.find((r) => r.rootId === 'e-tag-1');
    expect(row?.link?.tagIds).toEqual(link.tagIds);
  });

  it('keeps tagIds working for existing callers and rejects unknown tagIds with 404', async () => {
    await seedTrip();
    const sid = await memberSid(U.minh, 'Minh');
    await switchOn(U.minh, 1);
    await seedTag('tag-a', U.minh, 'Cuối tuần');
    await seedExpense('e-tag-2');

    const okRes = await postJson(
      '/api/me/personal/group-links/e-tag-2',
      sid,
      { tagIds: ['tag-a'] },
      'PUT',
    );
    expect(okRes.status).toBe(200);
    const { link } = await json<{ link: GroupLinkView }>(okRes);
    expect(link.tagIds).toEqual(['tag-a']);

    const missingRes = await postJson(
      '/api/me/personal/group-links/e-tag-2',
      sid,
      { tagIds: ['does-not-exist'] },
      'PUT',
    );
    expect(missingRes.status).toBe(404);
  });

  it('validates tagNames and returns 422 on invalid input', async () => {
    await seedTrip();
    const sid = await memberSid(U.minh, 'Minh');
    await switchOn(U.minh, 1);
    await seedExpense('e-tag-3');

    const nullRes = await postJson(
      '/api/me/personal/group-links/e-tag-3',
      sid,
      { tagNames: null },
      'PUT',
    );
    expect(nullRes.status).toBe(422);

    const blankRes = await postJson(
      '/api/me/personal/group-links/e-tag-3',
      sid,
      { tagNames: ['   '] },
      'PUT',
    );
    expect(blankRes.status).toBe(422);

    const tooManyRes = await postJson(
      '/api/me/personal/group-links/e-tag-3',
      sid,
      { tagNames: Array.from({ length: 11 }, (_, i) => `t${i}`) },
      'PUT',
    );
    expect(tooManyRes.status).toBe(422);
  });
});

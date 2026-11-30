import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { getDb } from '@cc/api-db/client';
import { FIXED_CATEGORIES, INVEST_CATEGORIES } from '@cc/core';
import {
  ensureFixedCategories,
  ensureInvestCategories,
  fixedCategoryId,
} from '../src/personal/fixedCategories';
import { seedUser } from './helpers';

const OLD_TS = '2026-01-01T00:00:00.000Z';

interface Row {
  id: string;
  parent_id: string | null;
  name: string;
  hidden: number;
  sort_order: number;
  system_key: string | null;
  updated_at: string;
}

async function rows(uid: string): Promise<Row[]> {
  const res = await env.DB.prepare(
    'SELECT id, parent_id, name, hidden, sort_order, system_key, updated_at FROM personal_categories WHERE user_id = ?',
  )
    .bind(uid)
    .all<Row>();
  return res.results;
}

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_categories').run();
});

describe('ensureInvestCategories', () => {
  it('adds Đầu tư and its five children once for an existing user, leaving the fixed list alone', async () => {
    const uid = 'u-inv-add';
    await seedUser(uid, 'InvAdd');
    const db = getDb(env);
    await ensureFixedCategories(db, uid);
    expect(await rows(uid)).toHaveLength(FIXED_CATEGORIES.length);

    await ensureInvestCategories(db, uid);
    const all = await rows(uid);
    expect(all).toHaveLength(FIXED_CATEGORIES.length + INVEST_CATEGORIES.length);

    const parentId = fixedCategoryId(uid, 'invest');
    const parent = all.find((r) => r.id === parentId);
    expect(parent).toMatchObject({ name: 'Đầu tư', parent_id: null, system_key: 'invest' });
    const children = all.filter((r) => r.parent_id === parentId).map((r) => r.name);
    expect(children.sort()).toEqual(['Crypto', 'Cổ phiếu', 'ETF', 'Tiết kiệm', 'Vàng'].sort());

    // Fixed seeding never adds them, and does nothing more on the next call.
    await ensureFixedCategories(db, uid);
    expect(await rows(uid)).toHaveLength(FIXED_CATEGORIES.length + INVEST_CATEGORIES.length);
  });

  it('is idempotent: second call writes nothing, concurrent calls make no duplicates', async () => {
    const uid = 'u-inv-idem';
    await seedUser(uid, 'InvIdem');
    const db = getDb(env);

    await Promise.all([ensureInvestCategories(db, uid), ensureInvestCategories(db, uid)]);
    expect(await rows(uid)).toHaveLength(INVEST_CATEGORIES.length);

    const sentinel = '2020-01-01T00:00:00.000Z';
    await env.DB.prepare('UPDATE personal_categories SET updated_at = ? WHERE user_id = ?')
      .bind(sentinel, uid)
      .run();
    await ensureInvestCategories(db, uid);
    const after = await rows(uid);
    expect(after).toHaveLength(INVEST_CATEGORIES.length);
    for (const r of after) expect(r.updated_at).toBe(sentinel);
  });

  it('adopts old starter rows by id, keeping hidden and sort order', async () => {
    const uid = 'u-inv-adopt';
    await seedUser(uid, 'InvAdopt');
    await env.DB.prepare(
      `INSERT INTO personal_categories (id, user_id, parent_id, type, name, icon, hidden, sort_order, system_key, created_at, updated_at)
       VALUES (?, ?, NULL, 'expense', 'Đầu tư cũ', 'trending-up', 0, 5, NULL, ?, ?),
              (?, ?, ?, 'expense', 'Cổ phiếu', 'candlestick-chart', 1, 0, NULL, ?, ?)`,
    )
      .bind(
        `${uid}:invest`,
        uid,
        OLD_TS,
        OLD_TS,
        `${uid}:invest-stock`,
        uid,
        `${uid}:invest`,
        OLD_TS,
        OLD_TS,
      )
      .run();

    const db = getDb(env);
    await ensureInvestCategories(db, uid);
    const all = await rows(uid);
    expect(all).toHaveLength(INVEST_CATEGORIES.length);

    expect(all.find((r) => r.id === `${uid}:invest`)).toMatchObject({
      name: 'Đầu tư',
      system_key: 'invest',
      sort_order: 5,
    });
    expect(all.find((r) => r.id === `${uid}:invest-stock`)).toMatchObject({
      system_key: 'invest-stock',
      parent_id: `${uid}:invest`,
      hidden: 1,
    });
    expect(all.find((r) => r.id === `${uid}:invest-saving`)).toMatchObject({
      system_key: 'invest-saving',
      parent_id: `${uid}:invest`,
    });
  });
});

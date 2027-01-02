import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Env } from '@cc/api-db/env';
import { purgeBankChecks } from '../src/personal/bankChecks';
import { postJson } from './personal-helpers';
import { after, all, check, count, line, metaOf, person, run } from './bank-check-helpers';

const purge = (days: number) => purgeBankChecks(env as unknown as Env, after(days));
const lineIds = async () => (await all<{ id: string }>('SELECT id FROM personal_bank_lines ORDER BY id')).map((r) => r.id);
const removedAt = async () => (await all<{ lines_removed_at: string | null }>('SELECT lines_removed_at FROM personal_import_details'))[0]!.lines_removed_at;

describe('hourly removal of old bank lines', () => {
  it('keeps a check on day 88 and removes its lines, code and words on day 89', async () => {
    await person('u-p');
    await check('u-p', 'imp-1');
    await line('u-p', 'imp-1', 'a');
    await line('u-p', 'imp-1', 'b', { item: 'waiting' });

    await purge(88);
    expect(await lineIds()).toEqual(['a', 'b']);
    expect(await metaOf('item-b')).toHaveProperty('bankWords');
    expect(await removedAt()).toBeNull();

    await purge(89);
    expect(await lineIds()).toEqual([]);
    expect(await removedAt()).toBe(after(89).toISOString());
  });

  it.each(['general', 'other-income'] as const)('keeps an open %s link without the line or words', async (category) => {
    await person('u-p');
    await check('u-p', 'imp-1');
    await line('u-p', 'imp-1', 'open', { item: category, toUpdate: true });
    await line('u-p', 'imp-1', 'other');

    await purge(89);
    expect(await lineIds()).toEqual([]);
    expect(await metaOf('item-open')).not.toHaveProperty('bankWords');
    expect(await count('personal_entries_to_update')).toBe(1);

    await run("UPDATE personal_transactions SET category_id = 'u-p:cat-food' WHERE id = 'tx-open'");
    await purge(92);
    expect(await lineIds()).toEqual([]);
    expect(await count('personal_entries_to_update')).toBe(0);
    expect(await metaOf('item-open')).not.toHaveProperty('bankWords');
  });

  it('allows "Leave it as Other"', async () => {
    const sid = await person('u-p');
    await check('u-p', 'imp-1');
    await line('u-p', 'imp-1', 'open', { item: 'general', toUpdate: true });
    await purge(89);
    expect(await lineIds()).toEqual([]);

    expect((await postJson('/me/personal/to-update/tx-open', sid, {}, 'DELETE')).status).toBe(204);
    await purge(92);
    expect(await lineIds()).toEqual([]);
  });

  it('cannot clear another owner’s words through a mismatched item link', async () => {
    await person('u-p');
    await person('u-other');
    await check('u-p', 'imp-1');
    await check('u-other', 'imp-2');
    await line('u-p', 'imp-1', 'due');
    await line('u-other', 'imp-2', 'fresh', { item: 'waiting' });
    await run("UPDATE personal_bank_lines SET delete_after = ? WHERE id = 'fresh'", after(120).toISOString());
    await run("UPDATE personal_bank_lines SET item_id = 'item-fresh' WHERE id = 'due'");
    await run("INSERT INTO personal_import_items VALUES ('imp-1', 'item-fresh', 'wrong', 'u-p')");
    await purge(90);
    expect(await lineIds()).toEqual(['fresh']);
    expect(await metaOf('item-fresh')).toHaveProperty('bankWords');
  });

  it('clears the words in inbox items, and changes nothing else in them', async () => {
    await person('u-p');
    await check('u-p', 'imp-1');
    await line('u-p', 'imp-1', 'a', { item: 'waiting' });
    await line('u-p', 'imp-1', 'b', { item: 'food' });
    const before = await all('SELECT * FROM personal_planned_items ORDER BY id');

    await purge(89);
    const now = await all('SELECT * FROM personal_planned_items ORDER BY id');
    expect(now.map(({ meta: _meta, ...rest }) => rest)).toEqual(before.map(({ meta: _meta, ...rest }) => rest));
    for (const id of ['item-a', 'item-b']) {
      expect(await metaOf(id)).toEqual({ source: 'picture:VCB', importId: 'imp-1' });
    }
  });

  it('keeps counts, gaps, difference, checked up to and the transactions', async () => {
    await person('u-p');
    await check('u-p', 'imp-1');
    await line('u-p', 'imp-1', 'a', { item: 'food' });
    const kept = () => Promise.all([
      all('SELECT counts, gaps, differences FROM personal_import_details'),
      all('SELECT * FROM personal_bank_checked'),
      all('SELECT * FROM personal_transactions'),
    ]);
    const before = await kept();
    await purge(89);
    expect(await count('personal_bank_lines')).toBe(0);
    expect(await kept()).toEqual(before);
  });

  it('works through 6000 lines after a missed run, within the statement budget', async () => {
    await person('u-p');
    await check('u-p', 'imp-1');
    await run(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 6000)
       INSERT INTO personal_bank_lines (id, user_id, import_id, ref_key, kind, date, time, amount, currency, words, state, created_at, delete_after)
       SELECT 'l' || i, 'u-p', 'imp-1', 'ref-' || i, 'account', '2026-08-30', '12:00:00', 1000, 'VND', 'CT', 'missing', ?, ? FROM n`,
      after(0).toISOString(), after(90).toISOString(),
    );
    let statements = 0;
    const counting = {
      ...env,
      DB: {
        prepare: (query: string) => {
          statements += 1;
          return env.DB.prepare(query);
        },
        batch: env.DB.batch.bind(env.DB),
      } as unknown as D1Database,
    } as unknown as Env;

    for (let hour = 1; hour < 24; hour++) {
      statements = 0;
      const now = new Date(after(89).getTime() + hour * 3600000);
      await purgeBankChecks(counting, now);
      const left = Math.max(0, 6000 - 500 * hour);
      expect(await count('personal_bank_lines')).toBe(left);
      expect(statements).toBeLessThanOrEqual(45);
      expect(await removedAt()).toBe(left ? null : now.toISOString());
      if (!left) break;
    }
  });
});

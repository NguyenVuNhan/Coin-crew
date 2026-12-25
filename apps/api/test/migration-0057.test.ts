import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { memberSid } from './helpers';

const NOW = '2026-12-01T00:00:00.000Z';

/** Setup already applied every migration, so put the table back as 0046 made it, then run 0057 over old rows. */
beforeEach(async () => {
  await memberSid('u-mig57', 'Mig57');
  await env.DB.batch([
    env.DB.prepare('DROP TABLE personal_saving_goals'),
    env.DB.prepare(
      'CREATE TABLE personal_saving_goals (wallet_id text PRIMARY KEY NOT NULL, user_id text NOT NULL, target_amount integer NOT NULL, target_date text NOT NULL, updated_at text NOT NULL)',
    ),
    ...['w57-a', 'w57-b'].map((id) =>
      env.DB.prepare(
        "INSERT OR IGNORE INTO personal_wallets (id, user_id, name, currency, start_amount, start_date, is_default, created_at, updated_at) VALUES (?, 'u-mig57', ?, 'VND', 0, '2026-12-01', 0, ?, ?)",
      ).bind(id, id, NOW, NOW),
    ),
    env.DB.prepare("INSERT INTO personal_saving_goals VALUES ('w57-a', 'u-mig57', 50000000, '2027-12-31', ?)").bind(NOW),
  ]);
  const migration = env.TEST_MIGRATIONS!.find(({ name }) => name.startsWith('0057'))!;
  await env.DB.batch(migration.queries.map((query) => env.DB.prepare(query)));
});

describe('migration 0057', () => {
  it('keeps existing goals and leaves them unfinished', async () => {
    expect(await env.DB.prepare('SELECT * FROM personal_saving_goals').all().then((r) => r.results)).toEqual([
      { wallet_id: 'w57-a', user_id: 'u-mig57', target_amount: 50_000_000, target_date: '2027-12-31', reached_at: null, updated_at: NOW },
    ]);
  });

  it('accepts a goal without a date, keeps the index and still deletes with the wallet', async () => {
    await env.DB.prepare(
      "INSERT INTO personal_saving_goals (wallet_id, user_id, target_amount, updated_at) VALUES ('w57-b', 'u-mig57', 1000, ?)",
    ).bind(NOW).run();
    const index = await env.DB.prepare(
      "SELECT tbl_name FROM sqlite_master WHERE type = 'index' AND name = 'personal_saving_goals_user_idx'",
    ).first();
    expect(index).toEqual({ tbl_name: 'personal_saving_goals' });
    await env.DB.prepare("DELETE FROM personal_wallets WHERE id = 'w57-b'").run();
    const left = await env.DB.prepare('SELECT wallet_id FROM personal_saving_goals').all();
    expect(left.results).toEqual([{ wallet_id: 'w57-a' }]);
  });
});

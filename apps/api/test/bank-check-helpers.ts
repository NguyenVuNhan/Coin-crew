import { env } from 'cloudflare:test';
import { memberSid } from './helpers';
import { switchOn } from './personal-helpers';

export const CHECK_TABLES = [
  'personal_import_details',
  'personal_bank_lines',
  'personal_bank_checked',
  'personal_import_group_payments',
  'personal_entries_to_update',
] as const;

export const DAY_MS = 86_400_000;
export const CREATED = '2026-09-01T00:00:00.000Z';
/** `days` after the checks were made. */
export const after = (days: number) => new Date(Date.parse(CREATED) + days * DAY_MS);

export async function run(query: string, ...binds: unknown[]): Promise<void> {
  await env.DB.prepare(query).bind(...binds).run();
}

export async function all<T = Record<string, unknown>>(query: string, ...binds: unknown[]): Promise<T[]> {
  return (await env.DB.prepare(query).bind(...binds).all<T>()).results;
}

export const count = async (table: string, where = '1 = 1'): Promise<number> =>
  (await all<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE ${where}`))[0]!.n;

/** A person with a wallet and the fixed categories the to-update list looks at. */
export async function person(userId: string): Promise<string> {
  const sid = await memberSid(userId);
  await switchOn(userId);
  await run(
    `INSERT INTO personal_wallets (id, user_id, name, currency, start_amount, start_date, created_at, updated_at)
     VALUES (?, ?, 'Bank', 'VND', 1000000, '2026-01-01', ?, ?)`,
    `${userId}:w`, userId, CREATED, CREATED,
  );
  for (const [key, type] of [['general', 'expense'], ['other-income', 'income'], ['food', 'expense']]) {
    await run(
      `INSERT INTO personal_categories (id, user_id, type, name, icon, system_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'tag', ?, ?, ?)`,
      // Not `<user>:<key>`: the id isn't always the same, so it is looked up by system_key.
      `${userId}:cat-${key}`, userId, type, key, key, CREATED, CREATED,
    );
  }
  return sid;
}

export async function check(userId: string, importId: string): Promise<void> {
  await run(
    `INSERT INTO personal_imports (id, user_id, provider, header_fingerprint, rows_hash, row_count, status, created_at, updated_at)
     VALUES (?, ?, 'sheet', 'bank:VCB', ?, 0, 'done', ?, ?)`,
    importId, userId, `bank:${importId}`, CREATED, CREATED,
  );
  await run(
    `INSERT INTO personal_import_details (import_id, user_id, kind, bank, period_from, period_to, counts, gaps, differences, created_at, updated_at, keep_until)
     VALUES (?, ?, 'pictures', 'VCB', '2026-08-01', '2026-08-31', '{"read":1}', '[{"amount":120777}]', '[{"amount":55333}]', ?, ?, ?)`,
    importId, userId, CREATED, CREATED, after(90).toISOString(),
  );
  await run(
    `INSERT INTO personal_bank_checked (user_id, wallet_id, import_id, checked_up_to) VALUES (?, ?, ?, '2026-08-31T19:40:00')`,
    userId, `${userId}:w`, importId,
  );
}

export interface LineSeed {
  words?: string;
  code?: string;
  amount?: number;
  /** Makes the line's inbox item: waiting, or confirmed with a transaction in this category. */
  item?: 'waiting' | 'general' | 'other-income' | 'food';
  toUpdate?: boolean;
}

export async function line(userId: string, importId: string, id: string, seed: LineSeed = {}): Promise<void> {
  const { words = 'CANARYWORDS', code = 'CANARYCODE', amount = 98765, item, toUpdate = false } = seed;
  const itemId = item ? `item-${id}` : null;
  const txId = item && item !== 'waiting' ? `tx-${id}` : null;
  if (txId) {
    await run(
      `INSERT INTO personal_transactions (id, user_id, wallet_id, type, amount, category_id, date, time, created_at, updated_at)
       VALUES (?, ?, ?, ?, 45000, ?, '2026-08-30', '12:00', ?, ?)`,
      txId, userId, `${userId}:w`, item === 'other-income' ? 'income' : 'expense', `${userId}:cat-${item}`, CREATED, CREATED,
    );
  }
  if (itemId) {
    await run(
      `INSERT INTO personal_planned_items (id, user_id, kind, ref_key, due_on, draft, meta, status, transaction_id, created_on)
       VALUES (?, ?, 'capture', ?, '2026-08-30', '{"amount":45000}', ?, ?, ?, '2026-09-01')`,
      itemId, userId, `bank:VCB:7890:${id}`, JSON.stringify({ source: 'picture:VCB', importId, bankWords: words }),
      txId ? 'confirmed' : 'waiting', txId,
    );
    await run(
      `INSERT INTO personal_import_items (import_id, item_id, ref_key, user_id) VALUES (?, ?, ?, ?)`,
      importId, itemId, `bank:VCB:7890:${id}`, userId,
    );
  }
  if (toUpdate && txId) {
    await run('INSERT INTO personal_entries_to_update (user_id, transaction_id, created_at) VALUES (?, ?, ?)', userId, txId, CREATED);
  }
  await run(
    `INSERT INTO personal_bank_lines (id, user_id, import_id, ref_key, wallet_id, last4, kind, date, time, direction, amount, currency, code, words, state, item_id, created_at, delete_after)
     VALUES (?, ?, ?, ?, ?, '7890', 'account', '2026-08-30', '12:00:00', 'out', ?, 'VND', ?, ?, 'missing', ?, ?, ?)`,
    id, userId, importId, `bank:VCB:7890:${id}`, `${userId}:w`, amount, code, words, itemId, CREATED, after(90).toISOString(),
  );
}

export const metaOf = async (itemId: string): Promise<unknown> => {
  const [row] = await all<{ meta: string }>('SELECT meta FROM personal_planned_items WHERE id = ?', itemId);
  return JSON.parse(row!.meta);
};

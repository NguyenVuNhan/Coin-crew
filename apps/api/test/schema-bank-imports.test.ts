import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import {
  personalBankChecked,
  personalBankLines,
  personalEntriesToUpdate,
  personalImportDetails,
  personalImportGroupPayments,
} from '@cc/api-db/schema';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { all, check, count, line, person, run } from './bank-check-helpers';

const COLUMNS = {
  personal_import_details: [
    'import_id', 'user_id', 'kind', 'bank', 'period_from', 'period_to', 'counts', 'gaps', 'differences',
    'created_at', 'updated_at', 'left_at', 'keep_until', 'lines_removed_at',
  ],
  personal_bank_lines: [
    'id', 'user_id', 'import_id', 'ref_key', 'wallet_id', 'last4', 'kind', 'date', 'time', 'direction', 'amount',
    'currency', 'code', 'words', 'doubts', 'confirmed', 'overlap_keep', 'state', 'match_kind', 'match_id',
    'chosen', 'not_same', 'keep_mine', 'item_id', 'created_at', 'delete_after',
  ],
  personal_bank_checked: ['user_id', 'wallet_id', 'import_id', 'checked_up_to'],
  personal_import_group_payments: ['import_id', 'user_id', 'payment_id', 'trip_id', 'person_name', 'amount', 'created_at', 'ref_key', 'generation'],
  personal_entries_to_update: ['user_id', 'transaction_id', 'created_at'],
};

const TABLES = [personalImportDetails, personalBankLines, personalBankChecked, personalImportGroupPayments, personalEntriesToUpdate];

describe('bank check tables (0063)', () => {
  it.each(Object.entries(COLUMNS))('%s keeps exactly the agreed columns', async (table, columns) => {
    const real = await all<{ name: string }>('SELECT name FROM pragma_table_info(?)', table);
    expect(real.map((c) => c.name).sort()).toEqual([...columns].sort());
    const declared = TABLES.map((t) => getTableConfig(t)).find((t) => t.name === table)!;
    expect(declared.columns.map((c) => c.name).sort()).toEqual([...columns].sort());
  });

  it('has the unique key and the two indexes on lines', async () => {
    const indexes = await all<{ name: string; unique: number }>("SELECT name, \"unique\" FROM pragma_index_list('personal_bank_lines')");
    const described = await Promise.all(
      indexes.map(async (i) => `${i.unique}:${(await all<{ name: string }>('SELECT name FROM pragma_index_info(?)', i.name)).map((c) => c.name)}`),
    );
    expect(described).toEqual(expect.arrayContaining(['1:import_id,ref_key', '0:user_id,ref_key', '0:delete_after']));
  });

  it('indexes checks by owner', async () => {
    expect(await all("SELECT name FROM pragma_index_info('personal_import_details_user_idx')")).toEqual([{ name: 'user_id' }]);
  });

  it('rejects fractional money, a full account number, invalid kind and invalid flags', async () => {
    await person('u-schema');
    await check('u-schema', 'imp-s');
    await line('u-schema', 'imp-s', 'l1');
    for (const query of [
      "UPDATE personal_import_details SET kind = 'photo'",
      'UPDATE personal_bank_lines SET amount = 1.5',
      "UPDATE personal_bank_lines SET last4 = '0000123456'",
      "INSERT INTO personal_import_group_payments VALUES ('imp-s', 'u-schema', 'pay', 'trip', 'An', 2.5, '2026-09-01', 'ref', NULL)",
      'UPDATE personal_bank_lines SET confirmed = 2',
      'UPDATE personal_bank_lines SET overlap_keep = 2',
    ]) {
      await expect(run(query)).rejects.toThrow(/CHECK constraint failed/);
    }
  });

  it('keeps the line and drops the mark when its wallet goes', async () => {
    await person('u-wallet');
    await check('u-wallet', 'imp-w');
    await line('u-wallet', 'imp-w', 'l1');
    await env.DB.prepare('DELETE FROM personal_wallets').run();
    expect(await all('SELECT wallet_id FROM personal_bank_lines')).toEqual([{ wallet_id: null }]);
    expect(await count('personal_bank_checked')).toBe(0);
  });
});

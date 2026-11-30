import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import {
  personalImports,
  personalImportItems,
  personalImportReplaced,
  personalImportMappings,
  personalImportNames,
} from '@cc/api-db/schema';
import { seedUser } from './helpers';

const NOW = '2026-11-30T00:00:00.000Z';

const IMPORT_TABLES = [
  'personal_imports',
  'personal_import_items',
  'personal_import_replaced',
  'personal_import_mappings',
  'personal_import_names',
] as const;

describe('personal import tables (0045)', () => {
  it('creates the import tables', async () => {
    expect(personalImports.id).toBeDefined();
    expect(personalImportItems.importId).toBeDefined();
    expect(personalImportReplaced.snapshot).toBeDefined();
    expect(personalImportMappings.headerFingerprint).toBeDefined();
    expect(personalImportNames.nameKey).toBeDefined();

    for (const table of IMPORT_TABLES) {
      const row = await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
      )
        .bind(table)
        .first<{ name: string }>();
      expect(row?.name).toBe(table);
    }
  });

  it('rejects invalid provider via CHECK constraint', async () => {
    await seedUser('u-imp-prov', 'Import Provider User');

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_imports
         (id, user_id, provider, header_fingerprint, rows_hash, row_count, created_at, updated_at)
         VALUES ('imp-bad-prov', 'u-imp-prov', 'other', 'fp-1', 'hash-1', 10, ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);
  });

  it('enforces unique active (user_id, rows_hash) for sending/done and allows re-import after undone', async () => {
    await seedUser('u-imp-hash', 'Import Hash User');

    await env.DB.prepare(
      `INSERT INTO personal_imports
       (id, user_id, provider, header_fingerprint, rows_hash, row_count, status, created_at, updated_at)
       VALUES ('imp-1', 'u-imp-hash', 'gemini', 'fp-1', 'hash-same', 10, 'sending', ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_imports
         (id, user_id, provider, header_fingerprint, rows_hash, row_count, status, created_at, updated_at)
         VALUES ('imp-2', 'u-imp-hash', 'gemini', 'fp-1', 'hash-same', 10, 'sending', ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow();

    await env.DB.prepare(
      `UPDATE personal_imports SET status = 'undone', undone_at = ?, updated_at = ? WHERE id = 'imp-1'`,
    )
      .bind(NOW, NOW)
      .run();

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_imports
         (id, user_id, provider, header_fingerprint, rows_hash, row_count, status, created_at, updated_at)
         VALUES ('imp-3', 'u-imp-hash', 'gemini', 'fp-1', 'hash-same', 10, 'sending', ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).resolves.toBeDefined();
  });

  it('cascades deletes when the user is deleted', async () => {
    await seedUser('u-imp-del', 'Import Delete User');

    await env.DB.prepare(
      `INSERT INTO personal_imports
       (id, user_id, provider, header_fingerprint, rows_hash, row_count, created_at, updated_at)
       VALUES ('imp-del-1', 'u-imp-del', 'sheet', 'fp-del', 'hash-del', 5, ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();

    await env.DB.prepare(
      `INSERT INTO personal_import_items (import_id, item_id, ref_key, user_id)
       VALUES ('imp-del-1', 'item-1', 'sheet:VCB:ref1', 'u-imp-del')`,
    ).run();

    await env.DB.prepare(
      `INSERT INTO personal_import_replaced (import_id, item_id, user_id, snapshot, created_at)
       VALUES ('imp-del-1', 'item-1', 'u-imp-del', '{}', ?)`,
    )
      .bind(NOW)
      .run();

    await env.DB.prepare(
      `INSERT INTO personal_import_mappings (user_id, header_fingerprint, mapping, updated_at)
       VALUES ('u-imp-del', 'fp-del', '{}', ?)`,
    )
      .bind(NOW)
      .run();

    await env.DB.prepare(
      `INSERT INTO personal_import_names (user_id, kind, name_key, target_id, updated_at)
       VALUES ('u-imp-del', 'wallet', 'VCB 1111', 'w-1', ?)`,
    )
      .bind(NOW)
      .run();

    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind('u-imp-del').run();

    for (const table of IMPORT_TABLES) {
      const row = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE user_id = ?`)
        .bind('u-imp-del')
        .first<{ cnt: number }>();
      expect(row?.cnt).toBe(0);
    }
  });
});

import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import {
  personalCaptureKeys,
  personalCaptureRaw,
  personalCaptureTemplates,
  personalCaptureAccounts,
  personalMerchantMemory,
  personalCaptureFlags,
  personalCaptureSeen,
  personalCaptureCounters,
  personalWalletCredit,
} from '@cc/api-db/schema';
import { seedUser } from './helpers';

const NOW = '2026-11-29T00:00:00.000Z';

const CAPTURE_TABLES = [
  'personal_capture_keys',
  'personal_capture_raw',
  'personal_capture_templates',
  'personal_capture_accounts',
  'personal_merchant_memory',
  'personal_capture_flags',
  'personal_capture_seen',
  'personal_capture_counters',
  'personal_wallet_credit',
] as const;

describe('personal capture tables (0041)', () => {
  it('creates the capture tables', async () => {
    expect(personalCaptureKeys.id).toBeDefined();
    expect(personalCaptureRaw.itemId).toBeDefined();
    expect(personalCaptureTemplates.id).toBeDefined();
    expect(personalCaptureAccounts.walletId).toBeDefined();
    expect(personalMerchantMemory.merchantKey).toBeDefined();
    expect(personalCaptureFlags.itemId).toBeDefined();
    expect(personalCaptureSeen.refKey).toBeDefined();
    expect(personalCaptureCounters.scope).toBeDefined();
    expect(personalWalletCredit.walletId).toBeDefined();

    for (const table of CAPTURE_TABLES) {
      const row = await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
      )
        .bind(table)
        .first<{ name: string }>();
      expect(row?.name).toBe(table);
    }
  });

  it('key_hash is unique', async () => {
    await seedUser('u-cap-key', 'Capture Key User');

    await env.DB.prepare(
      `INSERT INTO personal_capture_keys
       (id, user_id, name, key_hash, last4, created_at)
       VALUES ('ck-1', 'u-cap-key', 'iPhone', 'hash-same', '1234', ?)`,
    )
      .bind(NOW)
      .run();

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_capture_keys
         (id, user_id, name, key_hash, last4, created_at)
         VALUES ('ck-2', 'u-cap-key', 'iPad', 'hash-same', '5678', ?)`,
      )
        .bind(NOW)
        .run(),
    ).rejects.toThrow();
  });

  it('template kind is checked', async () => {
    await seedUser('u-cap-tpl', 'Capture Template User');

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_capture_templates
         (id, user_id, source, fingerprint, slots, kind, last_used_at)
         VALUES ('tpl-1', 'u-cap-tpl', 'VCB', 'fp-1', '[]', 'x', ?)`,
      )
        .bind(NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);
  });
});

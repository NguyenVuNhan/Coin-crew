import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { getDb } from '@cc/api-db/client';
import { deviceConsents } from '@cc/api-db/schema';
import { eq } from 'drizzle-orm';

describe('0047_device_consents migration', () => {
  it('stores per-(device_hash, user_id) consent rows and enforces composite primary key', async () => {
    await env.DB.prepare(
      "INSERT INTO users (id, google_sub, name, created_at) VALUES ('u-1', 'g-1', 'Minh', '2026-12-07T00:00:00.000Z')",
    ).run();
    const db = getDb(env);
    await db.insert(deviceConsents).values({
      deviceHash: 'dev-a',
      userId: 'u-1',
      consentedAt: '2026-12-07T00:00:00.000Z',
    });
    await db
      .insert(deviceConsents)
      .values({ deviceHash: 'dev-a', userId: 'u-1', consentedAt: '2026-12-07T01:00:00.000Z' })
      .onConflictDoUpdate({
        target: [deviceConsents.deviceHash, deviceConsents.userId],
        set: { consentedAt: '2026-12-07T01:00:00.000Z' },
      });
    const rows = await db.select().from(deviceConsents).where(eq(deviceConsents.userId, 'u-1'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.consentedAt).toBe('2026-12-07T01:00:00.000Z');
  });
});

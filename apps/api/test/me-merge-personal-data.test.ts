import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { getDb } from '@cc/api-db/client';
import { users } from '@cc/api-db/schema';
import { buildMeResponse } from '@cc/api-auth/me';

const CREATED = '2026-10-12T00:00:00.000Z';

async function run(query: string, ...binds: unknown[]): Promise<void> {
  await env.DB.prepare(query).bind(...binds).run();
}

async function seedUsersAndIncomingMerge(): Promise<void> {
  await run(
    'INSERT INTO users (id, google_sub, zalo_sub, email, name, gender, avatar_url, custom_profile, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    'u-surv',
    'g-surv',
    null,
    'surv@x.com',
    'Noah',
    'M',
    null,
    0,
    CREATED,
    CREATED,
  );
  await run(
    'INSERT INTO users (id, google_sub, zalo_sub, email, name, gender, avatar_url, custom_profile, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    'u-merged',
    null,
    'z-merged',
    null,
    'Chi',
    'F',
    null,
    0,
    CREATED,
    CREATED,
  );
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
  await run(
    'INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, initiated_by, created_at, expires_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    'mr-pd-1',
    'u-surv',
    'u-merged',
    'zalo',
    'z-merged',
    'pending',
    'survivor',
    now,
    expiresAt,
    null,
  );
}

describe('buildMeResponse incoming merge hasPersonalData (ON-1)', () => {
  it('returns hasPersonalData: false when the merged user has no wallets or transactions', async () => {
    await seedUsersAndIncomingMerge();
    const db = getDb(env);
    const [mergedUser] = await db.select().from(users).where(eq(users.id, 'u-merged'));

    const me = await buildMeResponse(db, env, mergedUser!);
    expect(me.mergeRequests.incoming).toHaveLength(1);
    expect(me.mergeRequests.incoming[0]!.hasPersonalData).toBe(false);
  });

  it('returns hasPersonalData: true when the merged user has a personal wallet even with personalArea off', async () => {
    await seedUsersAndIncomingMerge();
    await run(
      'INSERT INTO personal_wallets (id, user_id, name, currency, start_amount, start_date, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      'pw-1',
      'u-merged',
      'Cash',
      'VND',
      100_000,
      '2026-10-12',
      1,
      CREATED,
      CREATED,
    );

    const db = getDb(env);
    const [mergedUser] = await db.select().from(users).where(eq(users.id, 'u-merged'));

    const me = await buildMeResponse(db, env, mergedUser!);
    expect(me.personalArea).toBeUndefined();
    expect(me.mergeRequests.incoming).toHaveLength(1);
    expect(me.mergeRequests.incoming[0]!.hasPersonalData).toBe(true);
  });
});

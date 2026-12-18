import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { getDb } from '@cc/api-db/client';
import {
  accountMergeRequests,
  notificationLogs,
  userNotificationSettings,
  users,
} from '@cc/api-db/schema';
import { mergeUsers } from '../src/auth/mergeUsers';

const CREATED = '2026-10-12T00:00:00.000Z';

async function run(query: string, ...binds: unknown[]): Promise<void> {
  await env.DB.prepare(query).bind(...binds).run();
}

async function seedUsersAndRequest(): Promise<void> {
  await run(
    'INSERT INTO users (id, google_sub, zalo_sub, email, name, gender, avatar_url, custom_profile, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    'u-a',
    'g-a',
    null,
    'a@x.com',
    'Anh A',
    'M',
    null,
    0,
    CREATED,
    CREATED,
  );
  await run(
    'INSERT INTO users (id, google_sub, zalo_sub, email, name, gender, avatar_url, custom_profile, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    'u-b',
    null,
    'z-b',
    null,
    'Bé Chi',
    'F',
    null,
    1,
    CREATED,
    CREATED,
  );
  await run(
    'INSERT INTO trips (id, name, organiser_user_id, group_token, view_token, version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    't-1',
    'Trip 1',
    'u-a',
    'gt-1',
    'vt-1',
    0,
    CREATED,
  );

  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
  await run(
    'INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, created_at, expires_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    'mr-1',
    'u-a',
    'u-b',
    'zalo',
    'z-b',
    'pending',
    now,
    expiresAt,
    null,
  );
}

describe('mergeUsers notification tables', () => {
  it('moves B notification settings and logs to A when A has no settings row', async () => {
    await seedUsersAndRequest();

    await run(
      'INSERT INTO user_notification_settings (user_id, transaction_crud, loan_reminders, monthly_notice, updated_at, deposit_reminders, deposit_reminder_days) VALUES (?, ?, ?, ?, ?, ?, ?)',
      'u-b',
      0,
      1,
      0,
      '2026-10-15T00:00:00.000Z',
      0,
      3,
    );
    await run(
      'INSERT INTO notification_logs (id, user_id, trip_id, type, reference_id, sent_at) VALUES (?, ?, ?, ?, ?, ?)',
      'nl-a1',
      'u-a',
      't-1',
      'transaction_crud',
      'ref-a1',
      '2026-10-13T00:00:00.000Z',
    );
    await run(
      'INSERT INTO notification_logs (id, user_id, trip_id, type, reference_id, sent_at) VALUES (?, ?, ?, ?, ?, ?)',
      'nl-b1',
      'u-b',
      't-1',
      'loan_reminder',
      'ref-b1',
      '2026-10-14T00:00:00.000Z',
    );
    await run(
      'INSERT INTO notification_logs (id, user_id, trip_id, type, reference_id, sent_at) VALUES (?, ?, ?, ?, ?, ?)',
      'nl-b2',
      'u-b',
      null,
      'monthly_notice',
      'ref-b2',
      '2026-10-15T00:00:00.000Z',
    );

    const db = getDb(env);
    const request = (await db
      .select()
      .from(accountMergeRequests)
      .where(eq(accountMergeRequests.id, 'mr-1'))
      .get())!;

    await mergeUsers(db, request, 'dev');

    const bUser = await db.select().from(users).where(eq(users.id, 'u-b')).get();
    expect(bUser).toBeUndefined();

    const aSettings = await db
      .select()
      .from(userNotificationSettings)
      .where(eq(userNotificationSettings.userId, 'u-a'))
      .get();
    expect(aSettings).toEqual({
      userId: 'u-a',
      transactionCrud: 0,
      loanReminders: 1,
      monthlyNotice: 0,
      updatedAt: '2026-10-15T00:00:00.000Z',
      depositReminders: 0,
      depositReminderDays: 3,
    });

    const bSettings = await db
      .select()
      .from(userNotificationSettings)
      .where(eq(userNotificationSettings.userId, 'u-b'))
      .get();
    expect(bSettings).toBeUndefined();

    const aLogs = await db
      .select()
      .from(notificationLogs)
      .where(eq(notificationLogs.userId, 'u-a'));
    expect(aLogs.map((l) => l.id).sort()).toEqual(['nl-a1', 'nl-b1', 'nl-b2']);

    const bLogs = await db
      .select()
      .from(notificationLogs)
      .where(eq(notificationLogs.userId, 'u-b'));
    expect(bLogs).toEqual([]);
  });

  it('keeps A notification settings when both A and B have settings, deletes B settings, and re-points B logs', async () => {
    await seedUsersAndRequest();

    await run(
      'INSERT INTO user_notification_settings (user_id, transaction_crud, loan_reminders, monthly_notice, updated_at, deposit_reminders, deposit_reminder_days) VALUES (?, ?, ?, ?, ?, ?, ?)',
      'u-a',
      1,
      0,
      1,
      '2026-10-14T00:00:00.000Z',
      1,
      7,
    );
    await run(
      'INSERT INTO user_notification_settings (user_id, transaction_crud, loan_reminders, monthly_notice, updated_at, deposit_reminders, deposit_reminder_days) VALUES (?, ?, ?, ?, ?, ?, ?)',
      'u-b',
      0,
      1,
      0,
      '2026-10-15T00:00:00.000Z',
      0,
      2,
    );
    await run(
      'INSERT INTO notification_logs (id, user_id, trip_id, type, reference_id, sent_at) VALUES (?, ?, ?, ?, ?, ?)',
      'nl-b1',
      'u-b',
      't-1',
      'transaction_crud',
      'ref-b1',
      '2026-10-14T00:00:00.000Z',
    );

    const db = getDb(env);
    const request = (await db
      .select()
      .from(accountMergeRequests)
      .where(eq(accountMergeRequests.id, 'mr-1'))
      .get())!;

    await mergeUsers(db, request, 'dev');

    const bUser = await db.select().from(users).where(eq(users.id, 'u-b')).get();
    expect(bUser).toBeUndefined();

    const aSettings = await db
      .select()
      .from(userNotificationSettings)
      .where(eq(userNotificationSettings.userId, 'u-a'))
      .get();
    expect(aSettings).toEqual({
      userId: 'u-a',
      transactionCrud: 1,
      loanReminders: 0,
      monthlyNotice: 1,
      updatedAt: '2026-10-14T00:00:00.000Z',
      depositReminders: 1,
      depositReminderDays: 7,
    });

    const bSettings = await db
      .select()
      .from(userNotificationSettings)
      .where(eq(userNotificationSettings.userId, 'u-b'))
      .get();
    expect(bSettings).toBeUndefined();

    const aLogs = await db
      .select()
      .from(notificationLogs)
      .where(eq(notificationLogs.userId, 'u-a'));
    expect(aLogs.map((l) => l.id)).toEqual(['nl-b1']);

    const bLogs = await db
      .select()
      .from(notificationLogs)
      .where(eq(notificationLogs.userId, 'u-b'));
    expect(bLogs).toEqual([]);
  });
});

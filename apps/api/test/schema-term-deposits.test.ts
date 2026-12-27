import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { personalTermDeposits, userNotificationSettings } from '@cc/api-db/schema';
import { seedUser } from './helpers';

const NOW = '2026-12-11T00:00:00.000Z';

async function colsOf(table: string): Promise<string[]> {
  const res = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  return res.results.map((r) => r.name);
}

async function seedWallet(id: string, userId: string, name: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO personal_wallets
     (id, user_id, name, currency, start_amount, start_date, is_default, created_at, updated_at)
     VALUES (?, ?, ?, 'VND', 0, '2026-12-01', 0, ?, ?)`,
  )
    .bind(id, userId, name, NOW, NOW)
    .run();
}

describe('personal term deposits schema (0049)', () => {
  it('defines personal_term_deposits columns, indexes, and notification settings columns', async () => {
    expect(personalTermDeposits.id).toBeDefined();
    expect(personalTermDeposits.walletId).toBeDefined();
    expect(personalTermDeposits.rateBps).toBeDefined();
    expect(personalTermDeposits.remindedBeforeFor).toBeDefined();
    expect(personalTermDeposits.remindedDayFor).toBeDefined();
    expect(userNotificationSettings.depositReminders).toBeDefined();
    expect(userNotificationSettings.depositReminderDays).toBeDefined();

    expect(await colsOf('personal_term_deposits')).toEqual([
      'id',
      'user_id',
      'wallet_id',
      'amount',
      'rate_bps',
      'start_date',
      'end_date',
      'status',
      'deposit_tx_id',
      'principal_tx_id',
      'interest_tx_id',
      'reminded_before_for',
      'reminded_day_for',
      'note',
      'closed_at',
      'created_at',
      'updated_at',
      'loan_id',
    ]);

    const idxRes = await env.DB.prepare(`PRAGMA index_list(personal_term_deposits)`).all<{
      name: string;
    }>();
    const idxNames = idxRes.results.map((r) => r.name);
    expect(idxNames).toContain('personal_term_deposits_user_status_end_idx');
    expect(idxNames).toContain('personal_term_deposits_status_end_idx');
  });

  it('rejects end_date <= start_date, invalid status, non-positive amount, and out-of-range rate_bps', async () => {
    await seedUser('u-td-chk', 'TD Check User');
    await seedWallet('w-td-chk', 'u-td-chk', 'Saving');

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_term_deposits
         (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, status, deposit_tx_id, created_at, updated_at)
         VALUES ('td-eq', 'u-td-chk', 'w-td-chk', 50000000, 520, '2026-12-11', '2026-12-11', 'active', 'tx-1', ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_term_deposits
         (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, status, deposit_tx_id, created_at, updated_at)
         VALUES ('td-lt', 'u-td-chk', 'w-td-chk', 50000000, 520, '2026-12-11', '2026-12-10', 'active', 'tx-2', ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_term_deposits
         (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, status, deposit_tx_id, created_at, updated_at)
         VALUES ('td-status', 'u-td-chk', 'w-td-chk', 50000000, 520, '2026-12-11', '2027-06-11', 'x', 'tx-3', ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_term_deposits
         (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, status, deposit_tx_id, created_at, updated_at)
         VALUES ('td-amt0', 'u-td-chk', 'w-td-chk', 0, 520, '2026-12-11', '2027-06-11', 'active', 'tx-4', ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_term_deposits
         (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, status, deposit_tx_id, created_at, updated_at)
         VALUES ('td-rate-neg', 'u-td-chk', 'w-td-chk', 50000000, -1, '2026-12-11', '2027-06-11', 'active', 'tx-5', ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_term_deposits
         (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, status, deposit_tx_id, created_at, updated_at)
         VALUES ('td-rate-hi', 'u-td-chk', 'w-td-chk', 50000000, 10001, '2026-12-11', '2027-06-11', 'active', 'tx-6', ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);
  });

  it('inserts and reads back a valid row, defaults status to active, and cascades on wallet delete', async () => {
    await seedUser('u-td-ok', 'TD Valid User');
    await seedWallet('w-td-ok', 'u-td-ok', 'Saving');

    await env.DB.prepare(
      `INSERT INTO personal_term_deposits
       (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, deposit_tx_id, note, created_at, updated_at)
       VALUES ('td-ok-1', 'u-td-ok', 'w-td-ok', 50000000, 520, '2026-12-11', '2027-06-11', 'tx-ok-1', '6m VCB', ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();

    const row = await env.DB.prepare(
      `SELECT id, user_id, wallet_id, amount, rate_bps, start_date, end_date, status,
              deposit_tx_id, principal_tx_id, interest_tx_id, reminded_before_for, reminded_day_for,
              note, closed_at, created_at, updated_at
       FROM personal_term_deposits WHERE id = 'td-ok-1'`,
    ).first();

    expect(row).toEqual({
      id: 'td-ok-1',
      user_id: 'u-td-ok',
      wallet_id: 'w-td-ok',
      amount: 50000000,
      rate_bps: 520,
      start_date: '2026-12-11',
      end_date: '2027-06-11',
      status: 'active',
      deposit_tx_id: 'tx-ok-1',
      principal_tx_id: null,
      interest_tx_id: null,
      reminded_before_for: null,
      reminded_day_for: null,
      note: '6m VCB',
      closed_at: null,
      created_at: NOW,
      updated_at: NOW,
    });

    await env.DB.prepare("DELETE FROM personal_wallets WHERE id = 'w-td-ok'").run();
    const after = await env.DB.prepare(
      "SELECT count(*) AS n FROM personal_term_deposits WHERE wallet_id = 'w-td-ok'",
    ).first<{ n: number }>();
    expect(after?.n).toBe(0);
  });

  it('sets deposit_reminders = 1 and deposit_reminder_days = 5 by default on user_notification_settings', async () => {
    await seedUser('u-td-notif', 'TD Notif User');

    await env.DB.prepare(
      `INSERT INTO user_notification_settings (user_id, updated_at) VALUES ('u-td-notif', ?)`,
    )
      .bind(NOW)
      .run();

    const row = await env.DB.prepare(
      `SELECT deposit_reminders, deposit_reminder_days
       FROM user_notification_settings WHERE user_id = 'u-td-notif'`,
    ).first<{ deposit_reminders: number; deposit_reminder_days: number }>();

    expect(row).toEqual({
      deposit_reminders: 1,
      deposit_reminder_days: 5,
    });
  });
});

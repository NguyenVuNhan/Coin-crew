import { describe, it, expect, beforeEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { call, seedTrip, seedUser, memberSid, linkMember, T, U, PID } from './helpers';
import { ConsoleEmailService } from '../src/notifications/emailService';
import { sendWeeklyLoanReminders } from '../src/notifications/cron/loanReminders';
import { sendMonthlyNotices } from '../src/notifications/cron/monthlyNotice';
import { dispatchExpenseNotification } from '../src/notifications/transactionDispatcher';

async function seedExtraMembers(tripId: string, count: number, prefix: string): Promise<{ userIds: string[]; pids: string[] }> {
  const userIds: string[] = [];
  const pids: string[] = [];
  for (let i = 0; i < count; i++) {
    const uid = `u-${prefix}-${i}`;
    const pid = `p-${prefix}-${i}`;
    await seedUser(uid, `Member ${prefix} ${i}`);
    await env.DB.prepare(
      "INSERT OR IGNORE INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?, '2026-10-12T00:00:00.000Z')",
    )
      .bind(pid, tripId, `Member ${prefix} ${i}`, `member ${prefix} ${i}`, uid, 10 + i)
      .run();
    userIds.push(uid);
    pids.push(pid);
  }
  return { userIds, pids };
}

async function addExpense(
  tripId: string,
  id: string,
  payerId: string,
  amount: number,
  participantIds: string[],
  opts: { spentOn?: string; currency?: string } = {},
) {
  const spentOn = opts.spentOn ?? '2026-10-15';
  const currency = opts.currency ?? 'VND';
  await env.DB.prepare(
    "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, created_at, updated_at) VALUES (?, ?, NULL, 1, ?, 'expense', 'Chi phí', ?, ?, ?, ?, 'equal', 'approved', ?, '2026-10-15T00:00:00.000Z', '2026-10-15T00:00:00.000Z')",
  )
    .bind(id, id, tripId, amount, currency, spentOn, payerId, payerId)
    .run();

  const shareAmt = Math.floor(amount / participantIds.length);
  for (const pid of participantIds) {
    await env.DB.prepare(
      'INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES (?, ?, 1, ?)',
    )
      .bind(id, pid, shareAmt)
      .run();
  }
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await seedTrip();
});

describe('Notification batching, budgets, error isolation & bug fixes', () => {
  describe('Statement count does not grow per recipient (1 vs 20 recipients)', () => {
    it('sendWeeklyLoanReminders keeps DB prepare count O(1) across 1 vs 20 debtors', async () => {
      // Run 1: 1 debtor (An)
      await linkMember(PID.A, U.an, 'An');
      await addExpense(T.tripId, 'e-loan-1', PID.M, 200000, [PID.M, PID.A]);

      const now = new Date('2026-11-09T02:00:00.000Z'); // Monday 02:00 UTC
      const prepareSpy1 = vi.spyOn(env.DB, 'prepare');
      await sendWeeklyLoanReminders(env, now, { force: true });
      const callsFor1 = prepareSpy1.mock.calls.length;
      prepareSpy1.mockRestore();

      // Clear logs and add 19 more debtors (total 20 debtors)
      await env.DB.prepare('DELETE FROM notification_logs').run();
      await env.DB.prepare('DELETE FROM transaction_shares').run();
      await env.DB.prepare('DELETE FROM transactions').run();
      await env.DB.prepare('DELETE FROM trip_views').run();

      const { pids } = await seedExtraMembers(T.tripId, 19, 'loan20');
      await addExpense(T.tripId, 'e-loan-20', PID.M, 2100000, [PID.M, PID.A, ...pids]);

      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');
      const prepareSpy20 = vi.spyOn(env.DB, 'prepare');
      await sendWeeklyLoanReminders(env, now, { force: true });
      const callsFor20 = prepareSpy20.mock.calls.length;

      expect(sendSpy).toHaveBeenCalledTimes(20);
      // 20 recipients only needs +1 extra log insert chunk (15 + 5), never +20 or +60 statements
      expect(callsFor20 - callsFor1).toBeLessThanOrEqual(2);
    });

    it('sendMonthlyNotices keeps DB prepare count O(1) across 1 vs 20 recipients', async () => {
      // 1 recipient (Minh is already linked; An/Binh/Chi are guests)
      await addExpense(T.tripId, 'e-mon-1', PID.M, 200000, [PID.M, PID.A]);

      const now = new Date('2026-11-01T01:00:00.000Z');
      const prepareSpy1 = vi.spyOn(env.DB, 'prepare');
      await sendMonthlyNotices(env, now, { force: true });
      const callsFor1 = prepareSpy1.mock.calls.length;
      prepareSpy1.mockRestore();

      // Clear logs and add 19 more linked users (total 20 recipients)
      await env.DB.prepare('DELETE FROM notification_logs').run();
      await env.DB.prepare('DELETE FROM trip_views').run();
      await seedExtraMembers(T.tripId, 19, 'mon20');

      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');
      const prepareSpy20 = vi.spyOn(env.DB, 'prepare');
      await sendMonthlyNotices(env, now, { force: true });
      const callsFor20 = prepareSpy20.mock.calls.length;

      expect(sendSpy).toHaveBeenCalledTimes(20);
      // 20 recipients only needs +1 extra log insert chunk (15 + 5), never +20 or +60 statements
      expect(callsFor20 - callsFor1).toBeLessThanOrEqual(2);
    });

    it('transactionDispatcher keeps DB prepare count O(1) across 1 vs 20 recipients', async () => {
      await linkMember(PID.A, U.an, 'An');
      await addExpense(T.tripId, 'e-disp-1', PID.M, 200000, [PID.M, PID.A]);

      const fakeCtx = { env } as Parameters<typeof dispatchExpenseNotification>[0];
      const actor = { actorUserId: U.minh, actorParticipantId: PID.M };

      const prepareSpy1 = vi.spyOn(env.DB, 'prepare');
      await dispatchExpenseNotification(fakeCtx, 'approved', 'e-disp-1', actor);
      const callsFor1 = prepareSpy1.mock.calls.length;
      prepareSpy1.mockRestore();

      const { pids } = await seedExtraMembers(T.tripId, 19, 'disp20');
      const allPids = [PID.M, PID.A, ...pids]; // 20 recipients excluding actor Minh
      await addExpense(T.tripId, 'e-disp-20', PID.M, 2100000, allPids);

      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');
      const prepareSpy20 = vi.spyOn(env.DB, 'prepare');

      await dispatchExpenseNotification(fakeCtx, 'approved', 'e-disp-20', actor);
      const callsFor20 = prepareSpy20.mock.calls.length;

      expect(sendSpy).toHaveBeenCalledTimes(20);
      // Only +1 extra log batch chunk (15 + 5) for 20 recipients vs 1 recipient (not +40..60 N+1 queries)
      expect(callsFor20 - callsFor1).toBeLessThanOrEqual(2);
    });
  });

  describe('Per-recipient error isolation', () => {
    it('transactionDispatcher continues sending to other recipients when one email throws', async () => {
      const sid = await memberSid(U.minh, 'Minh');
      const headers = { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' };
      await linkMember(PID.A, U.an, 'An');
      await linkMember(PID.B, 'u-binh', 'Bình');
      await linkMember(PID.C, 'u-chi', 'Chi');

      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send').mockImplementation(async (payload) => {
        if (payload.to === `${U.an}@example.com`) {
          throw new Error('SMTP boom');
        }
        return { success: true };
      });

      const res = await call(`/api/trips/${T.tripId}/expenses`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          description: 'Bữa tối',
          amount: 400000,
          spentOn: '2026-10-20',
          payerId: PID.M,
          mode: 'equal',
          entries: [
            { participantId: PID.M, value: 100000 },
            { participantId: PID.A, value: 100000 },
            { participantId: PID.B, value: 100000 },
            { participantId: PID.C, value: 100000 },
          ],
        }),
      });
      expect(res.status).toBe(201);

      expect(sendSpy).toHaveBeenCalledTimes(3);
      expect(errSpy).toHaveBeenCalled();

      const logs = await env.DB.prepare('SELECT user_id FROM notification_logs WHERE type = ?')
        .bind('transaction_crud')
        .all<{ user_id: string }>();
      expect(logs.results.map((r) => r.user_id).sort()).toEqual(['u-binh', 'u-chi']);
    });

    it('sendWeeklyLoanReminders continues sending when one recipient throws', async () => {
      await linkMember(PID.A, U.an, 'An');
      await linkMember(PID.B, 'u-binh', 'Bình');
      await addExpense(T.tripId, 'e-err-loan', PID.M, 300000, [PID.M, PID.A, PID.B]);

      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send').mockImplementation(async (payload) => {
        if (payload.to === `${U.an}@example.com`) {
          throw new Error('Resend timeout');
        }
        return { success: true };
      });

      await sendWeeklyLoanReminders(env, new Date('2026-11-09T02:00:00.000Z'), { force: true });

      expect(sendSpy).toHaveBeenCalledTimes(2);
      expect(errSpy).toHaveBeenCalled();

      const logs = await env.DB.prepare('SELECT user_id FROM notification_logs WHERE type = ?')
        .bind('loan_reminder')
        .all<{ user_id: string }>();
      expect(logs.results.map((r) => r.user_id)).toEqual(['u-binh']);
    });

    it('sendMonthlyNotices continues sending when one recipient throws', async () => {
      await linkMember(PID.A, U.an, 'An');
      await linkMember(PID.B, 'u-binh', 'Bình');
      await addExpense(T.tripId, 'e-err-mon', PID.M, 300000, [PID.M, PID.A, PID.B]);

      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send').mockImplementation(async (payload) => {
        if (payload.to === `${U.an}@example.com`) {
          throw new Error('Resend 502');
        }
        return { success: true };
      });

      await sendMonthlyNotices(env, new Date('2026-11-01T01:00:00.000Z'), { force: true });

      expect(sendSpy).toHaveBeenCalledTimes(3); // Minh, An, Binh
      expect(errSpy).toHaveBeenCalled();

      const logs = await env.DB.prepare('SELECT user_id FROM notification_logs WHERE type = ?')
        .bind('monthly_notice')
        .all<{ user_id: string }>();
      expect(logs.results.map((r) => r.user_id).sort()).toEqual(['u-binh', U.minh].sort());
    });
  });

  describe('Subrequest budgets & no duplicate sends across runs', () => {
    it('sendWeeklyLoanReminders stops at budget, logs warning, and continues on next hourly tick without duplicates', async () => {
      const { pids } = await seedExtraMembers(T.tripId, 5, 'budloan');
      await addExpense(T.tripId, 'e-bud-loan', PID.M, 600000, [PID.M, ...pids]);

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');

      // Run 1: Monday 02:00 UTC (without force!) -> sends 2, defers 3
      await sendWeeklyLoanReminders(env, new Date('2026-11-09T02:00:00.000Z'), { maxEmails: 2 });
      expect(sendSpy).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      // Run 2: Monday 03:00 UTC -> sends next 2, defers 1
      await sendWeeklyLoanReminders(env, new Date('2026-11-09T03:00:00.000Z'), { maxEmails: 2 });
      expect(sendSpy).toHaveBeenCalledTimes(4);
      expect(warnSpy).toHaveBeenCalledTimes(2);

      // Run 3: Monday 04:00 UTC -> sends final 1
      await sendWeeklyLoanReminders(env, new Date('2026-11-09T04:00:00.000Z'), { maxEmails: 2 });
      expect(sendSpy).toHaveBeenCalledTimes(5);

      // Run 4: Monday 05:00 UTC -> everyone already logged, sends 0
      await sendWeeklyLoanReminders(env, new Date('2026-11-09T05:00:00.000Z'), { maxEmails: 2 });
      expect(sendSpy).toHaveBeenCalledTimes(5);

      const sentRecipients = sendSpy.mock.calls.map(([p]) => p.to);
      expect(new Set(sentRecipients).size).toBe(5);
    });

    it('sendMonthlyNotices stops at budget, logs warning, and continues on next hourly tick without duplicates', async () => {
      const { pids } = await seedExtraMembers(T.tripId, 4, 'budmon'); // + Minh = 5 linked users
      await addExpense(T.tripId, 'e-bud-mon', PID.M, 500000, [PID.M, ...pids]);

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');

      // Run 1: 1st of month 01:00 UTC (without force!) -> sends 2, defers 3
      await sendMonthlyNotices(env, new Date('2026-11-01T01:00:00.000Z'), { maxEmails: 2 });
      expect(sendSpy).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      // Run 2: 1st of month 02:00 UTC -> sends next 2, defers 1
      await sendMonthlyNotices(env, new Date('2026-11-01T02:00:00.000Z'), { maxEmails: 2 });
      expect(sendSpy).toHaveBeenCalledTimes(4);

      // Run 3: 1st of month 03:00 UTC -> sends final 1
      await sendMonthlyNotices(env, new Date('2026-11-01T03:00:00.000Z'), { maxEmails: 2 });
      expect(sendSpy).toHaveBeenCalledTimes(5);

      // Run 4: 1st of month 04:00 UTC -> sends 0
      await sendMonthlyNotices(env, new Date('2026-11-01T04:00:00.000Z'), { maxEmails: 2 });
      expect(sendSpy).toHaveBeenCalledTimes(5);

      const sentRecipients = sendSpy.mock.calls.map(([p]) => p.to);
      expect(new Set(sentRecipients).size).toBe(5);
    });
  });

  describe('Correctness fixes (6d 23h window, multi-currency, lang)', () => {
    it('loanReminders uses 6d 23h window so weekly cron jitter does not skip reminders', async () => {
      await linkMember(PID.A, U.an, 'An');
      await addExpense(T.tripId, 'e-win-1', PID.M, 200000, [PID.M, PID.A]);

      const now = new Date('2026-11-16T02:00:00.000Z'); // Monday
      // Last week's cron fired 10 seconds later than this week's cron (6d 23h 59m 50s ago)
      const lastWeekSlightlyLate = new Date(now.getTime() - (7 * 24 * 60 * 60 * 1000 - 10_000)).toISOString();
      await env.DB.prepare(
        'INSERT INTO notification_logs (id, user_id, trip_id, type, reference_id, sent_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
        .bind('log-jitter', U.an, T.tripId, 'loan_reminder', T.tripId, lastWeekSlightlyLate)
        .run();

      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');
      await sendWeeklyLoanReminders(env, now);

      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy.mock.calls[0]![0].to).toBe(`${U.an}@example.com`);

      // Now verify a log from 6d 22h ago IS still within the cooldown and skipped
      sendSpy.mockClear();
      await env.DB.prepare('DELETE FROM notification_logs').run();
      const withinCooldown = new Date(now.getTime() - (6 * 24 + 22) * 60 * 60 * 1000).toISOString();
      await env.DB.prepare(
        'INSERT INTO notification_logs (id, user_id, trip_id, type, reference_id, sent_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
        .bind('log-cooldown', U.an, T.tripId, 'loan_reminder', T.tripId, withinCooldown)
        .run();

      await sendWeeklyLoanReminders(env, now);
      expect(sendSpy).toHaveBeenCalledTimes(0);
    });

    it('monthlyNotice groups expenses per currency instead of summing across currencies', async () => {
      await linkMember(PID.A, U.an, 'An');
      // 300,000 VND + 50.00 USD (5000 minor units) in the same trip
      await addExpense(T.tripId, 'e-cur-vnd', PID.M, 300000, [PID.M, PID.A], { currency: 'VND' });
      await addExpense(T.tripId, 'e-cur-usd', PID.A, 5000, [PID.M, PID.A], { currency: 'USD' });

      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');
      await sendMonthlyNotices(env, new Date('2026-11-01T01:00:00.000Z'), { force: true });

      const anEmail = sendSpy.mock.calls.find(([c]) => c.to === `${U.an}@example.com`)?.[0];
      expect(anEmail).toBeDefined();
      // Must show VND and USD separately, never 305.000₫
      expect(anEmail!.text).toContain('300.000₫');
      expect(anEmail!.text).toContain('50,00 USD');
      expect(anEmail!.text).not.toContain('305.000');
      expect(anEmail!.html).toContain('300.000₫');
      expect(anEmail!.html).toContain('50,00 USD');
      expect(anEmail!.html).not.toContain('305.000');
    });

    it('monthlyNotice uses group defaultLang (en when all recipient groups are en, vi otherwise)', async () => {
      await env.DB.prepare("UPDATE trips SET default_lang = 'en' WHERE id = ?").bind(T.tripId).run();
      await linkMember(PID.A, U.an, 'An');
      await addExpense(T.tripId, 'e-lang-en', PID.M, 200000, [PID.M, PID.A]);

      const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');
      await sendMonthlyNotices(env, new Date('2026-11-01T01:00:00.000Z'), { force: true });

      const anEmail = sendSpy.mock.calls.find(([c]) => c.to === `${U.an}@example.com`)?.[0];
      expect(anEmail).toBeDefined();
      expect(anEmail!.subject).toContain('Monthly financial summary');
      expect(anEmail!.html).toContain('Hi An,');
      expect(anEmail!.subject).not.toContain('Báo cáo thu chi tháng');
    });
  });
});

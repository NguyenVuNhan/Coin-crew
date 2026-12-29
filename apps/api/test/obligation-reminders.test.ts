import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import { getDb } from '@cc/api-db/client';
import {
  personalContractLoans,
  personalLoanObligations,
  personalLoanPaymentAllocations,
  pushSubscriptions,
  userNotificationSettings,
  userPersonalSettings,
  users,
} from '@cc/api-db/schema';
import { eq } from 'drizzle-orm';
import { dueRemindersFor, runObligationReminders } from '../src/personal/obligationReminders';

const today = '2026-12-21';
const now = new Date(`${today}T02:15:00Z`);
const timestamp = now.toISOString();
const db = getDb(env);

async function owner(userId: string, enabled = true) {
  await db.insert(users).values({
    id: userId, name: userId, googleSub: `g-${userId}`, email: `${userId}@example.test`,
    consentAt: timestamp, createdAt: timestamp,
  });
  await db.insert(userPersonalSettings).values({ userId, enabled: 1, updatedAt: timestamp });
  await db.insert(userNotificationSettings).values({ userId, loanReminders: Number(enabled), updatedAt: timestamp });
  await db.insert(pushSubscriptions).values({
    id: userId, userId, endpoint: `https://example.test/${userId}`, p256dh: 'mock', auth: 'mock',
    createdAt: timestamp, updatedAt: timestamp,
  });
  // The legacy loan has rate data, but it can only enter the reminder job via a confirmed row.
  await db.insert(personalContractLoans).values({
    id: userId, userId, name: 'Home & loan', principal: 1_000_000, startDate: '2026-01-01', endDate: today,
    interestJson: '{"kind":"flat","rate":5}', createdAt: timestamp, updatedAt: timestamp,
  });
}

async function due(userId: string, id: string, patch: Partial<typeof personalLoanObligations.$inferInsert> = {}) {
  await db.insert(personalLoanObligations).values({
    id, userId, loanId: userId, type: 'annual', date: today, principal: 100_000, interest: 20_000,
    createdAt: timestamp, updatedAt: timestamp, ...patch,
  });
}

async function payment(userId: string, obligationId: string, principal: number, interest: number) {
  await db.insert(personalLoanPaymentAllocations).values({
    id: `pay-${obligationId}`, userId, loanId: userId, obligationId, date: today, principal, interest,
    source: 'other', createdAt: timestamp, updatedAt: timestamp,
  });
}

describe('personal loan obligation reminders', () => {
  it('selects the owner’s unpaid confirmed rows due today and honors the reminder preference', async () => {
    await owner('remind-owner');
    await due('remind-owner', 'monthly', { type: 'monthly', principal: 0 });
    await due('remind-owner', 'paid');
    await payment('remind-owner', 'paid', 100_000, 20_000);
    await due('remind-owner', 'future', { date: '2026-12-22' });
    await owner('remind-disabled', false);
    await due('remind-disabled', 'disabled');
    await owner('remind-legacy');

    const email = { send: vi.fn(async () => ({ success: true })) };
    const push = vi.fn(async () => {});
    expect(await dueRemindersFor('remind-owner', today, db)).toMatchObject([{ id: 'monthly', unpaidInterest: 20_000 }]);
    expect(await dueRemindersFor('remind-disabled', today, db)).toEqual([]);
    expect(await runObligationReminders(env, now, { email, push })).toEqual({ email: 1, push: 1 });
    expect(email.send).toHaveBeenCalledTimes(1);
    expect(push.mock.calls).toHaveLength(1);
  });

  it('rechecks payment, archive and reschedule state and uses the refreshed split on a partial annual due', async () => {
    for (const id of ['a-first', 'b-paid', 'c-archived', 'd-rescheduled', 'e-partial']) {
      await owner(id);
      await due(id, id);
    }
    const emails: string[] = [];
    const email = {
      send: vi.fn(async (payload: { to: string; text: string }) => {
        if (payload.to === 'a-first@example.test') {
          await payment('b-paid', 'b-paid', 100_000, 20_000);
          await db.update(personalContractLoans).set({ archivedAt: timestamp }).where(eq(personalContractLoans.id, 'c-archived'));
          await db.update(personalLoanObligations).set({ date: '2026-12-22' }).where(eq(personalLoanObligations.id, 'd-rescheduled'));
          await payment('e-partial', 'e-partial', 75_000, 12_000);
        }
        emails.push(payload.text);
        return { success: true };
      }),
    };
    const pushes: string[] = [];
    const push = vi.fn(async (_env: unknown, _db: unknown, _subs: unknown, payload: { tag?: string; body: string }) => {
      pushes.push(payload.body);
    });

    expect(await runObligationReminders(env, now, { email, push })).toEqual({ email: 2, push: 2 });
    expect(email.send.mock.calls.map(([payload]) => payload.to)).toEqual(['a-first@example.test', 'e-partial@example.test']);
    for (const message of [emails[1], pushes[1]]) {
      expect(message).toMatch(/25[.,]000/);
      expect(message).toMatch(/8[.,]000/);
    }
  });

  it('claims each due date and channel once across concurrent invocations and later cron retries', async () => {
    await owner('remind-retry');
    await due('remind-retry', 'retry');
    const email = { send: vi.fn(async () => ({ success: true })) };
    const push = vi.fn(async () => { throw new Error('Transport outcome unknown'); });
    const deps = { email, push };

    expect(await runObligationReminders(env, new Date(`${today}T01:15:00Z`), deps)).toEqual({ email: 0, push: 0 });
    await Promise.all([runObligationReminders(env, now, deps), runObligationReminders(env, now, deps)]);
    expect(await runObligationReminders(env, new Date(`${today}T03:15:00Z`), deps)).toEqual({ email: 0, push: 0 });
    expect(email.send).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);

    await db.update(personalLoanObligations).set({ date: '2026-12-22' }).where(eq(personalLoanObligations.id, 'retry'));
    await runObligationReminders(env, new Date('2026-12-22T02:15:00Z'), deps);
    expect(email.send).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledTimes(2);
  });

  it('uses generic interest title and sends one reminder per unpaid bill per channel on anchored and maturity dates', async () => {
    const anchorDate = '2027-03-05';
    const maturityDate = '2031-07-15';
    await owner('remind-yearly');
    await due('remind-yearly', 'yearly-interest', { type: 'monthly', date: anchorDate, principal: 0, interest: 46_600_000 });
    await due('remind-yearly', 'maturity-principal', { type: 'annual', date: maturityDate, principal: 1_000_000, interest: 0 });
    await due('remind-yearly', 'maturity-interest', { type: 'monthly', date: maturityDate, principal: 0, interest: 26_400_000 });

    const emailSubjects: string[] = [];
    const pushTitles: string[] = [];
    const email = {
      send: vi.fn(async (payload: { subject: string }) => {
        emailSubjects.push(payload.subject);
        return { success: true };
      }),
    };
    const push = vi.fn(async (_env: unknown, _db: unknown, _subs: unknown, payload: { title: string }) => {
      pushTitles.push(payload.title);
    });

    expect(await runObligationReminders(env, new Date(`${anchorDate}T02:15:00Z`), { email, push })).toEqual({ email: 1, push: 1 });
    expect(await runObligationReminders(env, new Date(`${anchorDate}T03:15:00Z`), { email, push })).toEqual({ email: 0, push: 0 });
    expect(emailSubjects).toEqual(['Khoản vay đến hạn trả lãi']);
    expect(pushTitles).toEqual(['Khoản vay đến hạn trả lãi']);

    // On maturity date, both the annual principal bill and the separate monthly interest bill get one reminder per channel.
    expect(await runObligationReminders(env, new Date(`${maturityDate}T02:15:00Z`), { email, push })).toEqual({ email: 2, push: 2 });
    expect(emailSubjects.slice(1).sort()).toEqual(['Khoản vay đến hạn trả lãi', 'Khoản vay đến hạn trả năm']);
    expect(pushTitles.slice(1).sort()).toEqual(['Khoản vay đến hạn trả lãi', 'Khoản vay đến hạn trả năm']);
  });
});

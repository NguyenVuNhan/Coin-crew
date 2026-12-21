import { and, asc, eq, exists, getTableColumns, isNull, notExists, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { getDb, type Db } from '@cc/api-db/client';
import type { Env } from '@cc/api-db/env';
import {
  notificationLogs,
  personalContractLoans,
  personalLoanObligations,
  personalLoanPaymentAllocations,
  pushSubscriptions,
  userNotificationSettings,
  userPersonalSettings,
  users,
} from '@cc/api-db/schema';
import { safeError } from '@cc/api-util/logSafe';
import { vnDate, type Obligation } from '@cc/core';
import { createEmailService, type EmailService } from '../notifications/emailService';
import { obligationEmail, obligationPush } from '../notifications/obligationMessages';
import { sendToSubscriptions } from '../notifications/push/dispatch';
import { allSubscriptionsForUser } from '../notifications/push/store';
import { vapidFromEnv } from '../notifications/push/webPush';

const dues = personalLoanObligations;
const allocations = personalLoanPaymentAllocations;
// Reserve room for D1 statements and push requests within the Workers subrequest budget.
const JOBS_PER_CHANNEL = 5;
const PUSH_DEVICES_PER_RUN = 20;

type Channel = 'email' | 'push';

interface ObligationReminder extends Obligation {
  unpaidPrincipal: number;
  unpaidInterest: number;
}

interface ReminderDelivery {
  email?: EmailService;
  push?: typeof sendToSubscriptions;
}

function unpaid(column: typeof dues.principal | typeof dues.interest, paid: typeof allocations.principal | typeof allocations.interest) {
  return sql<number>`max(0, ${column} - coalesce((
    select sum(${paid}) from ${allocations}
    where ${allocations.userId} = ${dues.userId}
      and ${allocations.loanId} = ${dues.loanId}
      and ${allocations.obligationId} = ${dues.id}
  ), 0))`;
}

const unpaidPrincipal = unpaid(dues.principal, allocations.principal);
const unpaidInterest = unpaid(dues.interest, allocations.interest);

function eligibleDues(db: Db, date: string, ...filters: SQL[]) {
  return db.select({
    ...getTableColumns(dues),
    unpaidPrincipal,
    unpaidInterest,
    loanName: personalContractLoans.name,
    email: users.email,
  }).from(dues)
    .innerJoin(personalContractLoans, and(
      eq(personalContractLoans.userId, dues.userId),
      eq(personalContractLoans.id, dues.loanId),
    ))
    .innerJoin(users, eq(users.id, dues.userId))
    .innerJoin(userPersonalSettings, eq(userPersonalSettings.userId, dues.userId))
    .leftJoin(userNotificationSettings, eq(userNotificationSettings.userId, dues.userId))
    .where(and(
      eq(dues.date, date),
      isNull(personalContractLoans.archivedAt),
      isNull(users.deleteAfter),
      eq(userPersonalSettings.enabled, 1),
      sql`coalesce(${userNotificationSettings.loanReminders}, 1) = 1`,
      sql`(${unpaidPrincipal} > 0 or ${unpaidInterest} > 0)`,
      ...filters,
    ))
    .orderBy(asc(dues.id));
}

/** Confirmed obligations scheduled for today's VN calendar date with an unpaid component. */
export async function dueRemindersFor(userId: string, today: string, db: Db): Promise<ObligationReminder[]> {
  const rows = await eligibleDues(db, today, eq(dues.userId, userId)).all();
  return rows.map(({ email: _email, loanName: _name, ...due }) => due);
}

const claimId = (dueId: string | SQLWrapper, date: string | SQLWrapper, channel: Channel) =>
  sql<string>`'loan-obligation:' || ${dueId} || ':' || ${date} || ':' || ${channel}`;

function candidates(db: Db, today: string, channel: Channel) {
  const available = channel === 'email'
    ? sql`trim(${users.email}) <> ''`
    : exists(db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, dues.userId)));
  return eligibleDues(db, today, available, notExists(
    db.select({ id: notificationLogs.id }).from(notificationLogs)
      .where(eq(notificationLogs.id, claimId(dues.id, dues.date, channel))),
  )).limit(JOBS_PER_CHANNEL).all();
}

type DueCandidate = Awaited<ReturnType<typeof candidates>>[number];

async function dispatchDue(
  db: Db,
  candidate: DueCandidate,
  channel: Channel,
  now: Date,
  send: (due: DueCandidate) => Promise<void>,
): Promise<boolean> {
  const { id, userId, date } = candidate;
  // The log's primary key arbitrates overlapping cron runs before either can send.
  const [claim] = await db.insert(notificationLogs).values({
    id: claimId(id, date, channel), userId, tripId: null, type: 'loan_reminder', referenceId: id, sentAt: now.toISOString(),
  }).onConflictDoNothing({ target: notificationLogs.id }).returning({ id: notificationLogs.id });
  if (!claim) return false;

  let current: DueCandidate | undefined;
  try {
    const due = await eligibleDues(db, date, eq(dues.id, id), eq(dues.userId, userId)).get();
    if (due && (channel === 'push' || due.email?.trim())) {
      current = due;
    }
  } finally {
    if (!current) await db.delete(notificationLogs).where(eq(notificationLogs.id, claim.id));
  }
  if (!current) return false;

  // Keep the claim once the transport is called. A timeout can follow successful delivery.
  try {
    await send(current);
  } catch (error) {
    console.error(`[runObligationReminders] ${channel} attempt failed`, safeError(error));
  }
  return true;
}

/** Hourly at :15, from 09:15 to 23:15 in Vietnam, with one attempt per due date and channel. */
export async function runObligationReminders(env: Env, now: Date, delivery: ReminderDelivery = {}) {
  const counts = { email: 0, push: 0 };
  const hour = now.getUTCHours();
  if (hour < 2 || hour >= 17) return counts;

  const db = getDb(env);
  const today = vnDate(now);
  const email = delivery.email ?? (env.RESEND_API_KEY ? createEmailService(env) : undefined);
  const push = delivery.push ?? (vapidFromEnv(env) ? sendToSubscriptions : undefined);
  const [emails, pushes] = await Promise.all([
    email ? candidates(db, today, 'email') : [],
    push ? candidates(db, today, 'push') : [],
  ]);

  if (email) {
    for (const candidate of emails) {
      const attempted = await dispatchDue(db, candidate, 'email', now, async (due) => {
        const result = await email.send({ to: due.email!.trim(), ...obligationEmail(due, env.APP_ORIGIN) });
        if (!result.success) console.error('[runObligationReminders] email attempt failed');
      });
      counts.email += Number(attempted);
    }
  }
  if (push) {
    let remainingDevices = PUSH_DEVICES_PER_RUN;
    for (const candidate of pushes) {
      const subs = await allSubscriptionsForUser(db, candidate.userId);
      const devices = subs.slice(0, PUSH_DEVICES_PER_RUN);
      if (!devices.length) continue;
      if (devices.length > remainingDevices) break;
      const attempted = await dispatchDue(db, candidate, 'push', now, (due) =>
        push(env, db, devices, obligationPush(due), { ttlSeconds: 86400, urgency: 'normal' }));
      counts.push += Number(attempted);
      if (attempted) remainingDevices -= devices.length;
    }
  }
  return counts;
}

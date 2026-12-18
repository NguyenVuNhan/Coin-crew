import { and, asc, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Env } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalTermDeposits,
  personalWallets,
  userNotificationSettings,
  userPersonalSettings,
} from '@cc/api-db/schema';
import { personalBumpStatement } from '@cc/api-db/personalSync';
import { addDays, depositDays, depositInterest, vnDate } from '@cc/core';
import { sendToSubscriptions } from '../notifications/push/dispatch';
import { allSubscriptionsForUser } from '../notifications/push/store';
import { depositBeforeMessage, depositDayMessage } from '../notifications/push/depositMessages';
import { ensureFixedCategories } from './fixedCategories';
import { maturityStmts } from './termDeposits';

export const TERM_DEPOSIT_STATEMENT_BUDGET = 45;

const PICK_LIMIT = 50;
const REMINDER_START_UTC_HOUR = 2; // 09:00 VN
const REMINDER_END_UTC_HOUR = 17; // 00:00 VN next day (end of VN day is 16:xx UTC)
const MAX_LEAD_DAYS = 30;
const DEFAULT_LEAD_DAYS = 5;
const REMINDER_TTL_SECONDS = 86400;
/** ensureFixedCategories: one read, and at most one write batch. */
const ENSURE_COST = 2;
/** Devices read + `reminded_*_for` update. */
const REMINDER_COST = 2;

export interface TermDepositJobDeps {
  send?: typeof sendToSubscriptions;
}

function clampLead(days: number | null): number {
  if (days === null || !Number.isInteger(days)) return DEFAULT_LEAD_DAYS;
  return Math.min(MAX_LEAD_DAYS, Math.max(1, days));
}

/**
 * Hourly (`15 * * * *`): returns active deposits whose end date (VN local) has come, oldest first, each in one
 * personal write; from 02:00 UTC (09:00 VN) through the end of the VN day (16:xx UTC) also sends the
 * "N days before" and "on the day" reminders, each once per deposit and end date. Everything stays within
 * TERM_DEPOSIT_STATEMENT_BUDGET.
 */
export async function runTermDeposits(
  env: Env,
  now: Date,
  deps: TermDepositJobDeps = {},
): Promise<{ matured: number; reminded: number }> {
  const db = getDb(env);
  const today = vnDate(now);
  const nowStr = now.toISOString();
  let statements = 0;

  // Maturity (1 statement for the pick).
  const due = await db
    .select({ deposit: personalTermDeposits })
    .from(personalTermDeposits)
    .innerJoin(userPersonalSettings, eq(userPersonalSettings.userId, personalTermDeposits.userId))
    .where(
      and(
        eq(personalTermDeposits.status, 'active'),
        lte(personalTermDeposits.endDate, today),
        eq(userPersonalSettings.enabled, 1),
      ),
    )
    .orderBy(asc(personalTermDeposits.endDate), asc(personalTermDeposits.createdAt))
    .limit(PICK_LIMIT)
    .all();
  statements += 1;

  let matured = 0;
  for (let i = 0; i < due.length; i++) {
    const d = due[i]!.deposit;
    const { stmts } = maturityStmts(db, d.userId, d, nowStr);
    const cost = ENSURE_COST + 1 + stmts.length;
    if (statements + cost > TERM_DEPOSIT_STATEMENT_BUDGET) {
      console.log(`term deposits: budget hit, ${due.length - i} deposits left`);
      break;
    }
    statements += cost;
    try {
      await ensureFixedCategories(db, d.userId);
      await db.batch([personalBumpStatement(db, d.userId), ...stmts] as unknown as [
        BatchItem<'sqlite'>,
        ...BatchItem<'sqlite'>[],
      ]);
      matured += 1;
    } catch (err) {
      console.error(`term deposits: deposit ${d.id} failed to mature:`, err);
    }
  }

  const utcHour = now.getUTCHours();
  if (utcHour < REMINDER_START_UTC_HOUR || utcHour >= REMINDER_END_UTC_HOUR) {
    return { matured, reminded: 0 };
  }

  const reminded = await sendReminders(env, db, today, deps.send ?? sendToSubscriptions, statements);
  return { matured, reminded };
}

async function sendReminders(
  env: Env,
  db: Db,
  today: string,
  send: typeof sendToSubscriptions,
  used: number,
): Promise<number> {
  let statements = used;
  const remindersOn = sql`coalesce(${userNotificationSettings.depositReminders}, 1) = 1`;
  const select = {
    deposit: personalTermDeposits,
    walletName: personalWallets.name,
    leadDays: userNotificationSettings.depositReminderDays,
  };

  const before = await db
    .select(select)
    .from(personalTermDeposits)
    .innerJoin(personalWallets, eq(personalWallets.id, personalTermDeposits.walletId))
    .innerJoin(userPersonalSettings, eq(userPersonalSettings.userId, personalTermDeposits.userId))
    .leftJoin(userNotificationSettings, eq(userNotificationSettings.userId, personalTermDeposits.userId))
    .where(
      and(
        eq(personalTermDeposits.status, 'active'),
        gt(personalTermDeposits.endDate, today),
        lte(personalTermDeposits.endDate, addDays(today, MAX_LEAD_DAYS)),
        eq(userPersonalSettings.enabled, 1),
        remindersOn,
        or(
          isNull(personalTermDeposits.remindedBeforeFor),
          ne(personalTermDeposits.remindedBeforeFor, personalTermDeposits.endDate),
        ),
      ),
    )
    .orderBy(asc(personalTermDeposits.endDate))
    .limit(PICK_LIMIT)
    .all();

  const day = await db
    .select(select)
    .from(personalTermDeposits)
    .innerJoin(personalWallets, eq(personalWallets.id, personalTermDeposits.walletId))
    .innerJoin(userPersonalSettings, eq(userPersonalSettings.userId, personalTermDeposits.userId))
    .leftJoin(userNotificationSettings, eq(userNotificationSettings.userId, personalTermDeposits.userId))
    .where(
      and(
        eq(personalTermDeposits.status, 'matured'),
        eq(personalTermDeposits.endDate, today),
        eq(userPersonalSettings.enabled, 1),
        remindersOn,
        or(
          isNull(personalTermDeposits.remindedDayFor),
          ne(personalTermDeposits.remindedDayFor, personalTermDeposits.endDate),
        ),
      ),
    )
    .limit(PICK_LIMIT)
    .all();
  statements += 2;

  type Job = { kind: 'before' | 'day'; row: (typeof before)[number] };
  const jobs: Job[] = [];
  for (const row of before) {
    const d = row.deposit;
    const lead = clampLead(row.leadDays);
    const left = depositDays(today, d.endDate);
    const createdDay = vnDate(new Date(d.createdAt));
    // A deposit created inside the window gets only the on-the-day reminder.
    if (left <= lead && depositDays(createdDay, d.endDate) >= lead) {
      jobs.push({ kind: 'before', row });
    }
  }
  for (const row of day) jobs.push({ kind: 'day', row });

  let reminded = 0;
  for (const { kind, row } of jobs) {
    if (statements + REMINDER_COST > TERM_DEPOSIT_STATEMENT_BUDGET) {
      console.log(`term deposits: budget hit, ${jobs.length - reminded} reminders left`);
      break;
    }
    statements += REMINDER_COST;
    const d = row.deposit;
    const interest = depositInterest(d.amount, d.rateBps, d.startDate, d.endDate);
    const payload =
      kind === 'before'
        ? depositBeforeMessage({
            depositId: d.id,
            walletId: d.walletId,
            walletName: row.walletName,
            endDate: d.endDate,
            daysLeft: depositDays(today, d.endDate),
            returnAmount: d.amount + interest,
          })
        : depositDayMessage({
            depositId: d.id,
            walletId: d.walletId,
            walletName: row.walletName,
            amount: d.amount,
            interest,
          });
    try {
      const subs = await allSubscriptionsForUser(db, d.userId);
      await send(env, db, subs, payload, { ttlSeconds: REMINDER_TTL_SECONDS, urgency: 'normal' });
    } catch (err) {
      console.error(`term deposits: ${kind} reminder for ${d.id} failed:`, err);
    }
    // Marked even with no devices (or a failed send), so it isn't retried every hour.
    await db
      .update(personalTermDeposits)
      .set(kind === 'before' ? { remindedBeforeFor: d.endDate } : { remindedDayFor: d.endDate })
      .where(eq(personalTermDeposits.id, d.id));
    reminded += 1;
  }
  return reminded;
}

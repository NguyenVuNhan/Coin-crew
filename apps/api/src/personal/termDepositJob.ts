import { and, asc, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { Env } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalTermDeposits,
  personalWallets,
  userNotificationSettings,
  userPersonalSettings,
} from '@cc/api-db/schema';
import { personalActivityStmt } from '@cc/api-db/personalActivity';
import { ApiError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import { FIXED_CATEGORIES, TERM_DEPOSIT_RETURN_CATEGORY_KEY, depositDays, depositInterest, vnDate } from '@cc/core';
import { addDays } from '@cc/api-domain';
import { sendToSubscriptions } from '../notifications/push/dispatch';
import { allSubscriptionsForUser } from '../notifications/push/store';
import { depositBeforeMessage, depositDayMessage } from '../notifications/push/depositMessages';
import { buildBatchSnapshot, type BatchPreviewItem } from './activityLog';
import { ensureFixedCategories } from './fixedCategories';
import { findDeposit, maturityStmts } from './termDeposits';
import { loadDepositReservations } from './depositReservations';
import { commitReservationAwareWrite } from './reservations';

export const TERM_DEPOSIT_STATEMENT_BUDGET = 45;

const PICK_LIMIT = 50;
const REMINDER_START_UTC_HOUR = 2; // 09:00 VN
const REMINDER_END_UTC_HOUR = 17; // 00:00 VN next day (end of VN day is 16:xx UTC)
const MAX_LEAD_DAYS = 30;
const DEFAULT_LEAD_DAYS = 5;
const REMINDER_TTL_SECONDS = 86400;
/** ensureFixedCategories: one read, and at most one write batch. */
const ENSURE_COST = 2;
/** Snapshot reads (version, holdings, movements, wallet) plus deposit reload. */
const MATURITY_READ_COST = 5;
/** Devices read + `reminded_*_for` update. */
const REMINDER_COST = 2;

const PRINCIPAL_NOTE = 'Tiết kiệm đáo hạn · tiền gốc';
const INTEREST_NOTE = 'Lãi tiết kiệm';
const RETURN_CATEGORY_NAME =
  FIXED_CATEGORIES.find((c) => c.key === TERM_DEPOSIT_RETURN_CATEGORY_KEY)?.name ?? null;

export interface TermDepositJobDeps {
  send?: typeof sendToSubscriptions;
}

function clampLead(days: number | null): number {
  if (days === null || !Number.isInteger(days)) return DEFAULT_LEAD_DAYS;
  return Math.min(MAX_LEAD_DAYS, Math.max(1, days));
}

/**
 * Hourly (see ../schedule.ts): returns active deposits whose end date (VN local) has come, oldest first, each in one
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
    .select({ deposit: personalTermDeposits, walletName: personalWallets.name })
    .from(personalTermDeposits)
    .innerJoin(userPersonalSettings, eq(userPersonalSettings.userId, personalTermDeposits.userId))
    .innerJoin(personalWallets, eq(personalWallets.id, personalTermDeposits.walletId))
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
    const { deposit: dueDeposit, walletName } = due[i]!;
    const { id, userId, walletId } = dueDeposit;
    if (statements + MATURITY_READ_COST + ENSURE_COST + 6 > TERM_DEPOSIT_STATEMENT_BUDGET) {
      console.log(`term deposits: budget hit, ${due.length - i} deposits left`);
      break;
    }
    statements += MATURITY_READ_COST;
    try {
      const reservations = await loadDepositReservations(db, userId, walletId, nowStr);
      const d = await findDeposit(db, userId, id);
      if (!d || d.status !== 'active' || d.endDate > today) continue;
      const { stmts, row, interest } = maturityStmts(db, userId, d, nowStr, reservations);
      const activityStmt = row.interestTxId
        ? personalActivityStmt(db, {
            userId,
            action: 'batch_added',
            origin: 'deposit',
            batchRef: `deposit:${newId()}`,
            details: {
              batch: buildBatchSnapshot(
                [
                  { transactionId: row.principalTxId!, note: PRINCIPAL_NOTE, amount: d.amount, currency: 'VND' },
                  { transactionId: row.interestTxId, note: INTEREST_NOTE, amount: interest, currency: 'VND' },
                ] satisfies BatchPreviewItem[],
                d.note ?? PRINCIPAL_NOTE,
              ),
            },
            device: null,
            now: nowStr,
          })
        : personalActivityStmt(db, {
            userId,
            action: 'entry_auto_added',
            origin: 'deposit',
            transactionId: row.principalTxId!,
            details: {
              entry: {
                type: 'income',
                amount: d.amount,
                currency: 'VND',
                note: PRINCIPAL_NOTE,
                date: d.endDate,
                time: null,
                walletName,
                counterpartWalletName: null,
                categoryName: RETURN_CATEGORY_NAME,
                tags: [],
                assetName: null,
                quantity: null,
              },
            },
            device: null,
            now: nowStr,
          });
      const items = [reservations.guard(db), ...stmts, ...reservations.statements(db), activityStmt];
      // +2: the sync bump and the saving goal check that commitPersonalWrite adds.
      const cost = ENSURE_COST + 2 + items.length;
      if (statements + cost > TERM_DEPOSIT_STATEMENT_BUDGET) {
        console.log(`term deposits: budget hit, ${due.length - i} deposits left`);
        break;
      }
      statements += cost;
      await ensureFixedCategories(db, userId);
      await commitReservationAwareWrite(db, userId, () => items);
      matured += 1;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) continue;
      console.error(`term deposits: deposit ${id} failed to mature:`, err);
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

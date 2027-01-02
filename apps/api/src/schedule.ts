import type { Env } from '@cc/api-db/env';
import { purgeDeletedUsers } from './auth/purgeUsers';
import { runCaptureAi } from './capture/ai/runner';
import { purgeCapture } from './capture/purge';
import { retryUndeliveredSamples } from './capture/samples';
import { retryUndeliveredFeedback } from './feedback/deliver';
import { sendWeeklyLoanReminders } from './notifications/cron/loanReminders';
import { sendMonthlyNotices } from './notifications/cron/monthlyNotice';
import { sendDueReminders } from './notifications/push/cron';
import { checkUsage } from './ops/usage';
import { runAllocDayTriggers } from './personal/allocationDayTrigger';
import { finishLeftChecks } from './personal/bankImports';
import { purgeBankChecks } from './personal/bankChecks';
import { runObligationReminders } from './personal/obligationReminders';
import { runRecurring } from './personal/recurringJob';
import { purgeSyncDeletions } from './personal/syncPurge';
import { runTermDeposits } from './personal/termDepositJob';
import { purgeDeletedGroups } from './trips/purge';

type Job = (env: Env, now: Date) => Promise<unknown>;

/** The only cron trigger (wrangler.jsonc): the free plan allows 5 across every Worker in the account. */
const CRON = '*/5 * * * *';
const SLOT_MINUTES = 5;

/**
 * Hourly jobs by the minute of the run that does them. A run may make about 50 database calls and
 * requests, and most of these jobs budget up to 45, so each heavy job has a run to itself. Only the
 * light ones at :00 and the two bank jobs at :55 share. All slots are now occupied.
 */
const HOURLY: Record<number, Job[]> = {
  0: [
    (env, now) => checkUsage(env, now),
    (env, now) => retryUndeliveredFeedback(env, now),
    (env, now) => retryUndeliveredSamples(env, now),
    (env, now) => purgeSyncDeletions(env, now),
  ],
  5: [(env, now) => sendMonthlyNotices(env, now)],
  10: [(env, now) => runRecurring(env, now)],
  15: [(env, now) => runObligationReminders(env, now)],
  20: [(env, now) => runTermDeposits(env, now)],
  25: [(env, now) => runAllocDayTriggers(env, now)],
  30: [(env, now) => purgeDeletedGroups(env, now)],
  35: [(env, now) => purgeDeletedUsers(env, now)],
  40: [(env, now) => purgeCapture(env, now)],
  45: [(env, now) => runCaptureAi(env, now)],
  50: [(env, now) => sendWeeklyLoanReminders(env, now)],
  55: [async (env, now) => {
    // Finish removal first. Report either failure without skipping the other job.
    const errors: unknown[] = [];
    for (const job of [purgeBankChecks, finishLeftChecks]) {
      try {
        await job(env, now);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, 'Hourly bank checks failed');
  }],
};

export async function runScheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
  // A trigger left over from an older deploy must not run a job a second time.
  if (controller.cron !== CRON) return;

  const now = new Date();
  // The planned time, not the clock: a run that starts late still does its own jobs.
  const minute = new Date(controller.scheduledTime).getUTCMinutes();
  const jobs = HOURLY[minute - (minute % SLOT_MINUTES)] ?? [];

  // Session reminders can't wait, so they go first and get the run's budget before the hourly work.
  const reminders = sendDueReminders(env, now);
  ctx.waitUntil(reminders);
  await reminders.catch(() => undefined);

  for (const job of jobs) ctx.waitUntil(job(env, now));
}

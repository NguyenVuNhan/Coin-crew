import { createApp } from './app';
import type { Env } from '@cc/api-db/env';
import { checkUsage } from './ops/usage';
import { retryUndeliveredFeedback } from './feedback/deliver';
import { sendWeeklyLoanReminders } from './notifications/cron/loanReminders';
import { sendMonthlyNotices } from './notifications/cron/monthlyNotice';
import { sendDueReminders } from './notifications/push/cron';
import { runRecurring } from './personal/recurringJob';
import { runTermDeposits } from './personal/termDepositJob';
import { runObligationReminders } from './personal/obligationReminders';
import { runAllocDayTriggers } from './personal/allocationDayTrigger';
import { purgeSyncDeletions } from './personal/syncPurge';
import { purgeDeletedGroups } from './trips/purge';
import { purgeDeletedUsers } from './auth/purgeUsers';
import { purgeCapture } from './capture/purge';
import { runCaptureAi } from './capture/ai/runner';
import { retryUndeliveredSamples } from './capture/samples';

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const now = new Date();
    if (controller.cron === '15 * * * *') {
      ctx.waitUntil(runRecurring(env, now));
      ctx.waitUntil(runAllocDayTriggers(env, now));
      ctx.waitUntil(runTermDeposits(env, now));
      ctx.waitUntil(runObligationReminders(env, now));
      return;
    }
    if (controller.cron === '30 * * * *') {
      ctx.waitUntil(purgeDeletedGroups(env, now));
      ctx.waitUntil(purgeDeletedUsers(env, now));
      return;
    }
    if (controller.cron === '45 * * * *') {
      ctx.waitUntil(runCaptureAi(env, now));
      ctx.waitUntil(retryUndeliveredSamples(env, now));
      return;
    }
    if (controller.cron === '*/5 * * * *') {
      ctx.waitUntil(sendDueReminders(env, now));
      return;
    }
    ctx.waitUntil(checkUsage(env, now));
    ctx.waitUntil(retryUndeliveredFeedback(env, now));
    ctx.waitUntil(sendWeeklyLoanReminders(env, now));
    ctx.waitUntil(sendMonthlyNotices(env, now));
    ctx.waitUntil(purgeSyncDeletions(env, now));
    ctx.waitUntil(purgeCapture(env, now));
  },
} satisfies ExportedHandler<Env>;

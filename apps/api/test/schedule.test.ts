import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import wranglerConfig from '../wrangler.jsonc?raw';
import worker from '../src/index';
import * as users from '../src/auth/purgeUsers';
import * as captureAi from '../src/capture/ai/runner';
import * as capturePurge from '../src/capture/purge';
import * as samples from '../src/capture/samples';
import * as feedback from '../src/feedback/deliver';
import * as loanReminders from '../src/notifications/cron/loanReminders';
import * as monthlyNotice from '../src/notifications/cron/monthlyNotice';
import * as pushCron from '../src/notifications/push/cron';
import * as usage from '../src/ops/usage';
import * as allocDay from '../src/personal/allocationDayTrigger';
import * as bank from '../src/personal/bankChecks';
import * as obligations from '../src/personal/obligationReminders';
import * as recurring from '../src/personal/recurringJob';
import * as syncPurge from '../src/personal/syncPurge';
import * as termDeposits from '../src/personal/termDepositJob';
import * as groups from '../src/trips/purge';

/** Which jobs each five-minute run of the hour does, besides session reminders. */
const EXPECTED: Record<number, string[]> = {
  0: ['checkUsage', 'purgeSyncDeletions', 'retryUndeliveredFeedback', 'retryUndeliveredSamples'],
  5: ['sendMonthlyNotices'],
  10: ['runRecurring'],
  15: ['runObligationReminders'],
  20: ['runTermDeposits'],
  25: ['runAllocDayTriggers'],
  30: ['purgeDeletedGroups'],
  35: ['purgeDeletedUsers'],
  40: ['purgeCapture'],
  45: ['runCaptureAi'],
  50: ['sendWeeklyLoanReminders'],
  55: ['purgeBankChecks'],
};

let calls: string[];

function track(module: object, name: string, impl?: () => Promise<unknown>) {
  return vi.spyOn(module as Record<string, () => Promise<unknown>>, name).mockImplementation(async () => {
    calls.push(name);
    return impl?.();
  });
}

async function run(time: string, cron = '*/5 * * * *') {
  calls = [];
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) } as unknown as ExecutionContext;
  await worker.scheduled({ cron, scheduledTime: Date.parse(time) } as ScheduledController, env, ctx);
  return Promise.allSettled(pending);
}

const at = (minute: number, seconds = '00') => `2026-12-24T03:${String(minute).padStart(2, '0')}:${seconds}.000Z`;

beforeEach(() => {
  calls = [];
  track(pushCron, 'sendDueReminders');
  track(usage, 'checkUsage');
  track(syncPurge, 'purgeSyncDeletions');
  track(feedback, 'retryUndeliveredFeedback');
  track(samples, 'retryUndeliveredSamples');
  track(monthlyNotice, 'sendMonthlyNotices');
  track(loanReminders, 'sendWeeklyLoanReminders');
  track(recurring, 'runRecurring');
  track(obligations, 'runObligationReminders');
  track(termDeposits, 'runTermDeposits');
  track(allocDay, 'runAllocDayTriggers');
  track(groups, 'purgeDeletedGroups');
  track(users, 'purgeDeletedUsers');
  track(bank, 'purgeBankChecks');
  track(capturePurge, 'purgeCapture');
  track(captureAi, 'runCaptureAi');
});

afterEach(() => vi.restoreAllMocks());

describe('scheduled jobs on the single five-minute cron', () => {
  it('the Worker asks Cloudflare for one cron trigger only', () => {
    expect(wranglerConfig).toMatch(/"triggers": \{ "crons": \["\*\/5 \* \* \* \*"\] \}/);
  });

  it.each(Object.entries(EXPECTED))('at :%s sends session reminders first, then its own jobs', async (minute, jobs) => {
    await run(at(Number(minute)));
    expect(calls[0]).toBe('sendDueReminders');
    expect(calls.slice(1).sort()).toEqual(jobs);
  });

  it('every hourly job runs exactly once an hour', async () => {
    const seen: string[] = [];
    for (let minute = 0; minute < 60; minute += 5) {
      await run(at(minute));
      seen.push(...calls.filter((name) => name !== 'sendDueReminders'));
    }
    expect(seen.sort()).toEqual(Object.values(EXPECTED).flat().sort());
  });

  it('goes by the planned time, even off the exact minute', async () => {
    await run(at(12, '41'));
    expect(calls).toEqual(['sendDueReminders', 'runRecurring']);
  });

  it('still runs the hourly job when session reminders fail, and reports the failure', async () => {
    track(pushCron, 'sendDueReminders', async () => {
      throw new Error('push down');
    });
    const results = await run(at(10));
    expect(calls).toEqual(['sendDueReminders', 'runRecurring']);
    expect(results.some((r) => r.status === 'rejected')).toBe(true);
  });

  it('one failing job does not stop the others in its run', async () => {
    track(usage, 'checkUsage', async () => {
      throw new Error('usage down');
    });
    const results = await run(at(0));
    expect(calls.slice(1).sort()).toEqual(EXPECTED[0]);
    expect(results.some((r) => r.status === 'rejected')).toBe(true);
  });

  it('ignores a leftover old trigger, so no job runs twice', async () => {
    await run(at(30), '30 * * * *');
    expect(calls).toEqual([]);
  });
});

import type { Env } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  trips,
  participants,
  users,
  userNotificationSettings,
  notificationLogs,
} from '@cc/api-db/schema';
import { and, eq, gte, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { getSnapshot } from '../../trips/snapshot';
import { createEmailService, emailFailureForLog } from '../emailService';
import {
  renderLoanReminderEmail,
  type LoanReminderGroup,
  type CreditorDebt,
} from '../templates/loanReminderEmail';
import { newId } from '@cc/api-util/ids';
import { safeError } from '@cc/api-util/logSafe';

/** Max outbound emails per scheduled run so total subrequests stay safely under Cloudflare's 50-subrequest limit. */
export const LOAN_REMINDER_EMAIL_BUDGET = 20;

/** 6 days 23 hours: absorbs weekly cron jitter without double-sending on the same day. */
export const LOAN_REMINDER_COOLDOWN_MS = (7 * 24 - 1) * 60 * 60 * 1000;

/** Stay below D1's 100 bound-parameter limit per statement. */
const IN_CHUNK_SIZE = 90;
/** notification_logs has 6 columns: 15 rows * 6 = 90 params (< 100 D1 limit). */
const LOG_INSERT_CHUNK_SIZE = 15;

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

type UserWithEmail = typeof users.$inferSelect & { email: string };

interface CandidateTripGroup {
  tripId: string;
  tripName: string;
  groupToken: string;
  totalDebt: number;
  debts: CreditorDebt[];
  defaultLang: string;
}

export async function sendWeeklyLoanReminders(
  env: Env,
  now: Date = new Date(),
  options?: { force?: boolean; maxEmails?: number },
): Promise<void> {
  // Runs on Mondays at 02:00 UTC (09:00 AM ICT) unless force is specified. The next few hourly ticks (until 05:00)
  // finish recipients deferred by the email budget; each run rebuilds every snapshot, so the window stays short.
  if (!options?.force && (now.getUTCDay() !== 1 || now.getUTCHours() < 2 || now.getUTCHours() > 5)) {
    return;
  }
  const db = getDb(env);

  // Active trips: not archived and not preset = 'direct'
  const activeTrips = await db
    .select()
    .from(trips)
    .where(
      and(
        isNull(trips.archivedAt),
        or(isNull(trips.preset), ne(trips.preset, 'direct')),
      ),
    );

  if (activeTrips.length === 0) return;

  // Batch-load linked participants for all active trips
  const participantsByTrip = new Map<string, (typeof participants.$inferSelect)[]>();
  for (const tripIdChunk of chunkArray(activeTrips.map((t) => t.id), IN_CHUNK_SIZE)) {
    const rows = await db
      .select()
      .from(participants)
      .where(and(inArray(participants.tripId, tripIdChunk), isNotNull(participants.userId)));
    for (const p of rows) {
      if (!p.userId) continue;
      let list = participantsByTrip.get(p.tripId);
      if (!list) {
        list = [];
        participantsByTrip.set(p.tripId, list);
      }
      list.push(p);
    }
  }

  const rawDebtsByUserId = new Map<string, CandidateTripGroup[]>();

  for (const trip of activeTrips) {
    const tripParticipants = participantsByTrip.get(trip.id);
    if (!tripParticipants || tripParticipants.length === 0) continue;

    const snapshot = await getSnapshot(db, trip);

    for (const p of tripParticipants) {
      if (!p.userId) continue;

      const balance = snapshot.balances[p.id] ?? 0;
      if (balance >= 0) continue; // Debtor eligibility: net balance < 0

      const debts: CreditorDebt[] = snapshot.suggestions
        .filter((s) => s.fromId === p.id)
        .map((s) => ({
          creditorName: snapshot.people.find((person) => person.id === s.toId)?.name ?? 'Unknown',
          amount: s.amount,
        }));

      let candidateGroups = rawDebtsByUserId.get(p.userId);
      if (!candidateGroups) {
        candidateGroups = [];
        rawDebtsByUserId.set(p.userId, candidateGroups);
      }

      const existingGroup = candidateGroups.find((g) => g.tripId === trip.id);
      if (existingGroup) {
        existingGroup.totalDebt += Math.abs(balance);
        existingGroup.debts.push(...debts);
      } else {
        candidateGroups.push({
          tripId: trip.id,
          tripName: trip.name,
          groupToken: trip.groupToken,
          totalDebt: Math.abs(balance),
          debts,
          defaultLang: trip.defaultLang,
        });
      }
    }
  }

  const candidateUserIds = Array.from(rawDebtsByUserId.keys());
  if (candidateUserIds.length === 0) return;

  // Batch-load users and notification settings
  const usersById = new Map<string, UserWithEmail>();
  for (const idChunk of chunkArray(candidateUserIds, IN_CHUNK_SIZE)) {
    const rows = await db.select().from(users).where(inArray(users.id, idChunk));
    for (const u of rows) {
      if (u.email && u.email.trim() !== '') {
        usersById.set(u.id, { ...u, email: u.email });
      }
    }
  }

  const settingsByUserId = new Map<string, typeof userNotificationSettings.$inferSelect>();
  for (const idChunk of chunkArray(candidateUserIds, IN_CHUNK_SIZE)) {
    const rows = await db
      .select()
      .from(userNotificationSettings)
      .where(inArray(userNotificationSettings.userId, idChunk));
    for (const s of rows) {
      settingsByUserId.set(s.userId, s);
    }
  }

  const eligibleUserIds = candidateUserIds.filter((uid) => {
    if (!usersById.has(uid)) return false;
    const settings = settingsByUserId.get(uid);
    if (settings && settings.loanReminders === 0) return false;
    return true;
  });
  if (eligibleUserIds.length === 0) return;

  // Batch-load recent loan_reminder logs within the 6d 23h cooldown window
  const cooldownCutoff = new Date(now.getTime() - LOAN_REMINDER_COOLDOWN_MS).toISOString();
  const recentSentKeys = new Set<string>();
  for (const idChunk of chunkArray(eligibleUserIds, IN_CHUNK_SIZE)) {
    const rows = await db
      .select({ userId: notificationLogs.userId, tripId: notificationLogs.tripId })
      .from(notificationLogs)
      .where(
        and(
          inArray(notificationLogs.userId, idChunk),
          eq(notificationLogs.type, 'loan_reminder'),
          gte(notificationLogs.sentAt, cooldownCutoff),
        ),
      );
    for (const row of rows) {
      if (row.tripId) {
        recentSentKeys.add(`${row.userId}:${row.tripId}`);
      }
    }
  }

  // Filter to users who still have at least one qualifying group after cooldown filtering
  const recipients: { userId: string; user: UserWithEmail; qualifyingGroups: CandidateTripGroup[] }[] = [];
  for (const userId of eligibleUserIds) {
    const user = usersById.get(userId)!;
    const candidateGroups = rawDebtsByUserId.get(userId) ?? [];
    const qualifyingGroups = candidateGroups.filter(
      (group) => !recentSentKeys.has(`${userId}:${group.tripId}`),
    );
    // If user has no qualifying debt in ANY group after filtering, send no email (Review Focus #5)
    if (qualifyingGroups.length > 0) {
      recipients.push({ userId, user, qualifyingGroups });
    }
  }

  if (recipients.length === 0) return;

  const emailService = createEmailService(env);
  const nowIsoString = now.toISOString();
  const emailBudget = options?.maxEmails ?? LOAN_REMINDER_EMAIL_BUDGET;
  const logsToInsert: (typeof notificationLogs.$inferInsert)[] = [];

  const flushLogs = async () => {
    while (logsToInsert.length > 0) {
      const batch = logsToInsert.splice(0, LOG_INSERT_CHUNK_SIZE);
      await db.insert(notificationLogs).values(batch);
    }
  };

  let emailsAttempted = 0;
  for (let i = 0; i < recipients.length; i++) {
    if (emailsAttempted >= emailBudget) {
      console.warn(
        `[sendWeeklyLoanReminders] Reached email budget (${emailBudget}); deferring ${recipients.length - i} remaining recipients to next run`,
      );
      break;
    }

    const { userId, user, qualifyingGroups } = recipients[i]!;
    const emailGroups: LoanReminderGroup[] = qualifyingGroups.map((g) => ({
      tripName: g.tripName,
      groupToken: g.groupToken,
      totalDebt: g.totalDebt,
      debts: g.debts,
    }));

    const allEn = qualifyingGroups.every((g) => g.defaultLang === 'en');
    const emailContent = renderLoanReminderEmail({
      recipientName: user.name,
      groups: emailGroups,
      appOrigin: env.APP_ORIGIN || 'https://app.coincrew.io',
      lang: allEn ? 'en' : 'vi',
    });

    emailsAttempted++;
    let sendRes: { success: boolean; error?: string };
    try {
      sendRes = await emailService.send({
        to: user.email,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });
    } catch (err) {
      console.error('[sendWeeklyLoanReminders] Failed to send email:', safeError(err));
      continue;
    }

    if (!sendRes.success) {
      console.error('[sendWeeklyLoanReminders] Email send unsuccessful:', emailFailureForLog(sendRes.error));
      continue;
    }

    for (const g of qualifyingGroups) {
      logsToInsert.push({
        id: newId(),
        userId,
        tripId: g.tripId,
        type: 'loan_reminder',
        referenceId: g.tripId,
        sentAt: nowIsoString,
      });
    }

    if (logsToInsert.length >= LOG_INSERT_CHUNK_SIZE) {
      await flushLogs();
    }
  }

  await flushLogs();
}

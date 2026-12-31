import type { Env } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  trips,
  participants,
  transactions,
  transactionShares,
  users,
  userNotificationSettings,
  notificationLogs,
} from '@cc/api-db/schema';
import { and, eq, inArray, isNotNull, isNull, like, ne, or } from 'drizzle-orm';
import { getSnapshot } from '../../trips/snapshot';
import { createEmailService, emailFailureForLog } from '../emailService';
import {
  renderMonthlyNoticeEmail,
  type MonthlyNoticeCurrencySpend,
  type MonthlyNoticeGroup,
} from '../templates/monthlyNoticeEmail';
import { newId } from '@cc/api-util/ids';
import { safeError } from '@cc/api-util/logSafe';

/** Max outbound emails per scheduled run so total subrequests stay safely under Cloudflare's 50-subrequest limit. */
export const MONTHLY_NOTICE_EMAIL_BUDGET = 20;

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

export function getPrecedingMonth(date: Date): { year: number; month: number; ymString: string } {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  d.setUTCMonth(d.getUTCMonth() - 1);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const ymString = `${year}-${String(month).padStart(2, '0')}`;
  return { year, month, ymString };
}

interface CandidateMonthlyGroup extends MonthlyNoticeGroup {
  defaultLang: string;
}

function mergeCurrencySpend(
  existing: MonthlyNoticeCurrencySpend[],
  incoming: MonthlyNoticeCurrencySpend[],
  primaryCurrency: string,
): MonthlyNoticeCurrencySpend[] {
  const byCurrency = new Map<string, MonthlyNoticeCurrencySpend>();
  for (const item of existing) {
    byCurrency.set(item.currency, { ...item });
  }
  for (const item of incoming) {
    const cur = byCurrency.get(item.currency);
    if (cur) {
      cur.userSpend += item.userSpend;
      cur.userShare = (cur.userShare ?? 0) + (item.userShare ?? 0);
    } else {
      byCurrency.set(item.currency, { ...item });
    }
  }
  return Array.from(byCurrency.values()).sort((a, b) => {
    if (a.currency === primaryCurrency) return -1;
    if (b.currency === primaryCurrency) return 1;
    return a.currency.localeCompare(b.currency);
  });
}

export async function sendMonthlyNotices(
  env: Env,
  now: Date = new Date(),
  options?: { force?: boolean; maxEmails?: number },
): Promise<void> {
  // Runs on the 1st of the month at 01:00 UTC (08:00 AM ICT) unless force is specified. The next few hourly ticks
  // (until 04:00) finish recipients deferred by the email budget; the window stays short since each run recomputes.
  if (!options?.force && (now.getUTCDate() !== 1 || now.getUTCHours() < 1 || now.getUTCHours() > 4)) {
    return;
  }

  const db = getDb(env);
  const { ymString } = getPrecedingMonth(now);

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

  // Batch-load all preceding-month transactions across active trips
  const activeTripIds = activeTrips.map((t) => t.id);
  const monthTxsByTrip = new Map<string, (typeof transactions.$inferSelect)[]>();
  for (const tripIdChunk of chunkArray(activeTripIds, IN_CHUNK_SIZE)) {
    const rows = await db
      .select()
      .from(transactions)
      .where(
        and(
          inArray(transactions.tripId, tripIdChunk),
          like(transactions.spentOn, `${ymString}%`),
        ),
      );
    for (const tx of rows) {
      let list = monthTxsByTrip.get(tx.tripId);
      if (!list) {
        list = [];
        monthTxsByTrip.set(tx.tripId, list);
      }
      list.push(tx);
    }
  }

  // Inactive groups with 0 transactions in that month are excluded
  const activeMonthTrips = activeTrips.filter((t) => (monthTxsByTrip.get(t.id)?.length ?? 0) > 0);
  if (activeMonthTrips.length === 0) return;

  // Batch-load linked participants across all active-in-month trips
  const participantsByTrip = new Map<string, (typeof participants.$inferSelect)[]>();
  const candidateUserIdSet = new Set<string>();
  for (const tripIdChunk of chunkArray(activeMonthTrips.map((t) => t.id), IN_CHUNK_SIZE)) {
    const rows = await db
      .select()
      .from(participants)
      .where(and(inArray(participants.tripId, tripIdChunk), isNotNull(participants.userId)));
    for (const p of rows) {
      if (!p.userId) continue;
      candidateUserIdSet.add(p.userId);
      let list = participantsByTrip.get(p.tripId);
      if (!list) {
        list = [];
        participantsByTrip.set(p.tripId, list);
      }
      list.push(p);
    }
  }

  const candidateUserIds = Array.from(candidateUserIdSet);
  if (candidateUserIds.length === 0) return;

  type UserWithEmail = typeof users.$inferSelect & { email: string };

  // Batch-load users, notification settings, and already-sent logs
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
    if (settings && settings.monthlyNotice === 0) return false;
    return true;
  });
  if (eligibleUserIds.length === 0) return;

  const alreadySentUserIds = new Set<string>();
  for (const idChunk of chunkArray(eligibleUserIds, IN_CHUNK_SIZE)) {
    const rows = await db
      .select({ userId: notificationLogs.userId })
      .from(notificationLogs)
      .where(
        and(
          inArray(notificationLogs.userId, idChunk),
          eq(notificationLogs.type, 'monthly_notice'),
          eq(notificationLogs.referenceId, ymString),
        ),
      );
    for (const r of rows) {
      alreadySentUserIds.add(r.userId);
    }
  }

  const unsentUserIdSet = new Set(eligibleUserIds.filter((uid) => !alreadySentUserIds.has(uid)));
  if (unsentUserIdSet.size === 0) return;

  // Only process trips that have at least one eligible unsent user
  const tripsToProcess = activeMonthTrips.filter((t) =>
    (participantsByTrip.get(t.id) ?? []).some((p) => p.userId !== null && unsentUserIdSet.has(p.userId)),
  );
  if (tripsToProcess.length === 0) return;

  // Batch-load transaction_shares for all approved expenses in tripsToProcess
  const approvedExpensesByTrip = new Map<string, (typeof transactions.$inferSelect)[]>();
  const allApprovedExpenseIds: string[] = [];
  for (const trip of tripsToProcess) {
    const monthTxs = monthTxsByTrip.get(trip.id) ?? [];
    const approved = monthTxs.filter(
      (tx) => tx.type === 'expense' && tx.isLatest === 1 && tx.status === 'approved',
    );
    approvedExpensesByTrip.set(trip.id, approved);
    for (const tx of approved) {
      allApprovedExpenseIds.push(tx.id);
    }
  }

  const sharesByTxId = new Map<string, (typeof transactionShares.$inferSelect)[]>();
  for (const txIdChunk of chunkArray(allApprovedExpenseIds, IN_CHUNK_SIZE)) {
    const rows = await db
      .select()
      .from(transactionShares)
      .where(inArray(transactionShares.transactionId, txIdChunk));
    for (const s of rows) {
      let list = sharesByTxId.get(s.transactionId);
      if (!list) {
        list = [];
        sharesByTxId.set(s.transactionId, list);
      }
      list.push(s);
    }
  }

  const userGroupsMap = new Map<
    string,
    { user: UserWithEmail; groups: CandidateMonthlyGroup[] }
  >();

  for (const trip of tripsToProcess) {
    const approvedExpenses = approvedExpensesByTrip.get(trip.id) ?? [];
    const primaryCurrency = trip.currency || 'VND';

    // Group approved expenses by currency so different currencies are never summed together
    const groupSpendByCurrency = new Map<string, number>();
    const txCurrencyById = new Map<string, string>();
    for (const tx of approvedExpenses) {
      const cur = tx.currency || primaryCurrency;
      txCurrencyById.set(tx.id, cur);
      groupSpendByCurrency.set(cur, (groupSpendByCurrency.get(cur) ?? 0) + tx.amount);
    }

    const currencies = Array.from(groupSpendByCurrency.keys()).sort((a, b) => {
      if (a === primaryCurrency) return -1;
      if (b === primaryCurrency) return 1;
      return a.localeCompare(b);
    });

    const snapshot = await getSnapshot(db, trip);
    const tripParticipants = participantsByTrip.get(trip.id) ?? [];

    // Pre-index shares by participantId and currency for this trip
    const sharesByParticipantCurrency = new Map<string, Map<string, number>>();
    for (const tx of approvedExpenses) {
      const cur = txCurrencyById.get(tx.id) ?? primaryCurrency;
      const txShares = sharesByTxId.get(tx.id) ?? [];
      for (const s of txShares) {
        let curMap = sharesByParticipantCurrency.get(s.participantId);
        if (!curMap) {
          curMap = new Map<string, number>();
          sharesByParticipantCurrency.set(s.participantId, curMap);
        }
        curMap.set(cur, (curMap.get(cur) ?? 0) + s.amount);
      }
    }

    for (const p of tripParticipants) {
      if (!p.userId || !unsentUserIdSet.has(p.userId)) continue;
      const user = usersById.get(p.userId);
      if (!user) continue;

      const userSpendByCurrency = new Map<string, number>();
      for (const tx of approvedExpenses) {
        if (tx.payerId === p.id) {
          const cur = txCurrencyById.get(tx.id) ?? primaryCurrency;
          userSpendByCurrency.set(cur, (userSpendByCurrency.get(cur) ?? 0) + tx.amount);
        }
      }

      const userShareByCurrency = sharesByParticipantCurrency.get(p.id) ?? new Map<string, number>();

      const spendByCurrency: MonthlyNoticeCurrencySpend[] = currencies.map((cur) => ({
        currency: cur,
        totalGroupSpend: groupSpendByCurrency.get(cur) ?? 0,
        userSpend: userSpendByCurrency.get(cur) ?? 0,
        userShare: userShareByCurrency.get(cur) ?? 0,
      }));

      const totalGroupSpend = groupSpendByCurrency.get(primaryCurrency) ?? 0;
      const userSpend = userSpendByCurrency.get(primaryCurrency) ?? 0;
      const userShare = userShareByCurrency.get(primaryCurrency) ?? 0;
      const closingBalance = snapshot.balances[p.id] ?? 0;

      let userEntry = userGroupsMap.get(user.id);
      if (!userEntry) {
        userEntry = { user, groups: [] };
        userGroupsMap.set(user.id, userEntry);
      }

      const existingGroup = userEntry.groups.find((g) => g.groupToken === trip.groupToken);
      if (existingGroup) {
        existingGroup.userSpend += userSpend;
        existingGroup.userShare = (existingGroup.userShare ?? 0) + userShare;
        existingGroup.closingBalance += closingBalance;
        existingGroup.spendByCurrency = mergeCurrencySpend(
          existingGroup.spendByCurrency ?? [],
          spendByCurrency,
          primaryCurrency,
        );
      } else {
        userEntry.groups.push({
          tripName: trip.name,
          groupToken: trip.groupToken,
          totalGroupSpend,
          userSpend,
          userShare,
          closingBalance,
          currency: primaryCurrency,
          spendByCurrency,
          defaultLang: trip.defaultLang,
        });
      }
    }
  }

  const emailService = createEmailService(env);
  const nowIsoString = now.toISOString();
  const emailBudget = options?.maxEmails ?? MONTHLY_NOTICE_EMAIL_BUDGET;
  const entries = Array.from(userGroupsMap.entries()).filter(([, entry]) => entry.groups.length > 0);
  const logsToInsert: (typeof notificationLogs.$inferInsert)[] = [];

  const flushLogs = async () => {
    while (logsToInsert.length > 0) {
      const batch = logsToInsert.splice(0, LOG_INSERT_CHUNK_SIZE);
      await db.insert(notificationLogs).values(batch);
    }
  };

  let emailsAttempted = 0;
  for (let i = 0; i < entries.length; i++) {
    if (emailsAttempted >= emailBudget) {
      console.warn(
        `[sendMonthlyNotices] Reached email budget (${emailBudget}); deferring ${entries.length - i} remaining recipients to next run`,
      );
      break;
    }

    const [userId, { user, groups }] = entries[i]!;
    const allEn = groups.every((g) => g.defaultLang === 'en');
    const emailGroups: MonthlyNoticeGroup[] = groups.map(
      ({ defaultLang: _lang, ...group }) => group,
    );

    const emailContent = renderMonthlyNoticeEmail({
      month: ymString,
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
      console.error('[sendMonthlyNotices] Failed to send email:', safeError(err));
      continue;
    }

    if (!sendRes.success) {
      console.error('[sendMonthlyNotices] Email send unsuccessful:', emailFailureForLog(sendRes.error));
      continue;
    }

    logsToInsert.push({
      id: newId(),
      userId,
      tripId: null,
      type: 'monthly_notice',
      referenceId: ymString,
      sentAt: nowIsoString,
    });

    if (logsToInsert.length >= LOG_INSERT_CHUNK_SIZE) {
      await flushLogs();
    }
  }

  await flushLogs();
}

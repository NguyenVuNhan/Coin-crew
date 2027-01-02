import { and, asc, eq, inArray, isNotNull, lte, ne, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Env } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import { safeError } from '@cc/api-util/logSafe';
import {
  accountMergeRequests,
  bankDetails,
  deviceExpenseGrants,
  deviceParticipants,
  devices,
  membershipRequests,
  mergeProposals,
  nicknames,
  notificationLogs,
  participants,
  personLinks,
  personalActivity,
  personalAllocPlanDayTriggers,
  personalAllocPlanLines,
  personalAllocPlanLoans,
  personalAllocPlanServices,
  personalAllocPlans,
  personalAssetCounts,
  personalAssetVisibility,
  personalAssets,
  personalBalanceChecks,
  personalBankChecked,
  personalBankLines,
  personalBudgetExcludedWallets,
  personalBudgetLimits,
  personalBudgets,
  personalCaptureAccounts,
  personalCaptureAiQueue,
  personalCaptureConsent,
  personalCaptureCounters,
  personalCaptureFlags,
  personalCaptureKeys,
  personalCaptureRaw,
  personalCaptureSeen,
  personalCaptureTemplates,
  personalCategories,
  personalCategoryVisibility,
  personalContractLoanFees,
  personalContractLoanFigures,
  personalContractLoanPartDefaults,
  personalContractLoanPayments,
  personalContractLoanRates,
  personalDepositLoans,
  personalContractLoans,
  personalEventGroups,
  personalEntriesToUpdate,
  personalEventShareMarks,
  personalEvents,
  personalGroupLinkTags,
  personalGroupLinks,
  personalGroupSettings,
  personalImportDetails,
  personalImportGroupPayments,
  personalImportItems,
  personalImportMappings,
  personalImportNames,
  personalImportReplaced,
  personalImports,
  personalLoanFundSettings,
  personalMerchantMemory,
  personalPlannedItems,
  personalRecurringRuleTags,
  personalRecurringRules,
  personalSavingGoals,
  personalSyncDeletions,
  personalSyncState,
  personalTags,
  personalTermDeposits,
  personalTransactionFx,
  personalTransactionTags,
  personalTransactions,
  personalTripCache,
  personalWalletBalances,
  personalWalletCredit,
  personalWalletOptions,
  personalWalletRates,
  personalWalletSettings,
  personalWallets,
  pushReminders,
  pushSubscriptions,
  sessions,
  trips,
  userNotificationSettings,
  userPersonalSettings,
  users,
  zaloChatLinks,
} from '@cc/api-db/schema';
import { isDbError } from '@cc/api-util/errors';
import { tripPurgeStatements } from '../trips/purge';
import { purgeLoanLedgerStatements } from './purgeLoanLedger';

/** Accounts removed per run; every statement covers the whole set, so the batch size stays fixed. */
export const USER_PURGE_BATCH_LIMIT = 10;
const GROUP_DELETE_GRACE_DAYS = 30;
const MS_PER_DAY = 86_400_000;

/**
 * Every personal table keyed by `user_id`, children before the rows they point at without a cascade
 * (transactions and group links before wallets and categories; tags, categories and wallets last).
 */
const PERSONAL_TABLES = [
  personalActivity,
  personalGroupLinkTags,
  personalGroupLinks,
  personalEventShareMarks,
  personalTransactionFx,
  personalContractLoanPayments,
  personalEntriesToUpdate,
  personalTransactions,
  personalBankChecked,
  personalBankLines,
  personalImportDetails,
  personalImportGroupPayments,
  personalImportItems,
  personalImportReplaced,
  personalImportMappings,
  personalImportNames,
  personalImports,
  personalCaptureRaw,
  personalCaptureSeen,
  personalCaptureAiQueue,
  personalCaptureTemplates,
  personalCaptureAccounts,
  personalCaptureConsent,
  personalMerchantMemory,
  personalPlannedItems,
  personalCaptureKeys,
  personalAllocPlanDayTriggers,
  personalAllocPlanLoans,
  personalAllocPlanServices,
  personalAllocPlanLines,
  personalAllocPlans,
  personalContractLoanFees,
  personalContractLoanRates,
  personalContractLoanFigures,
  personalContractLoanPartDefaults,
  personalLoanFundSettings,
  personalDepositLoans,
  personalContractLoans,
  personalSavingGoals,
  personalTermDeposits,
  personalRecurringRules,
  personalBudgets,
  personalEvents,
  personalBalanceChecks,
  personalAssetVisibility,
  personalAssetCounts,
  personalAssets,
  personalCategoryVisibility,
  personalGroupSettings,
  personalTripCache,
  personalWalletBalances,
  personalWalletCredit,
  personalWalletOptions,
  personalWalletRates,
  personalWalletSettings,
  personalSyncDeletions,
  personalSyncState,
  userPersonalSettings,
  personalTags,
  personalCategories,
  personalWallets,
] as const;

/**
 * Permanently removes accounts whose 30-day grace period (`users.delete_after <= now`) has elapsed.
 *
 * Up to `USER_PURGE_BATCH_LIMIT` accounts go in one atomic D1 batch, so a crash leaves either all of
 * them or none of them touched, and the next hourly run simply picks the same accounts again.
 * The first statement rolls the batch back (CHECK users_identity_check) if any of them cancelled meanwhile.
 *
 * Per account: their direct ledger and everything in it, all personal data, sessions, devices,
 * notification and push rows, owned bank details and merge requests are deleted. In other people's
 * groups their participant rows stay (name and money history intact) but lose the link to the account.
 * Groups they organise go to the earliest-joined active signed-in member; groups where nobody else is
 * active are scheduled for deletion with the usual 30-day grace. Finally the `users` row is removed.
 */
export async function purgeDeletedUsers(env: Env, now: Date): Promise<void> {
  const db = getDb(env);
  const nowStr = now.toISOString();

  try {
    const due = await db
      .select({ id: users.id })
      .from(users)
      .where(and(isNotNull(users.deleteAfter), lte(users.deleteAfter, nowStr)))
      .orderBy(asc(users.deleteAfter))
      .limit(USER_PURGE_BATCH_LIMIT)
      .all();
    if (due.length === 0) return;
    const ids = due.map((row) => row.id);

    const directTripIds = (
      await db
        .select({ id: trips.id })
        .from(trips)
        .where(and(inArray(trips.organiserUserId, ids), eq(trips.preset, 'direct')))
        .all()
    ).map((row) => row.id);

    // Fails the CHECK (both identities NULL) when any selected account is no longer due.
    const stillDue = sql`${users.deleteAfter} IS NOT NULL AND ${users.deleteAfter} <= ${nowStr}`;
    const guard = db
      .update(users)
      .set({
        googleSub: sql`CASE WHEN ${stillDue} THEN ${users.googleSub} ELSE NULL END`,
        zaloSub: sql`CASE WHEN ${stillDue} THEN ${users.zaloSub} ELSE NULL END`,
      })
      .where(inArray(users.id, ids));

    // The earliest-joined active participant of the group who is signed in and not being removed.
    const heir = sql`(SELECT p.user_id FROM participants p WHERE p.trip_id = ${trips.id} AND p.status = 'active' AND p.user_id IS NOT NULL AND p.user_id NOT IN ${ids} ORDER BY p.created_at, p.sort_order LIMIT 1)`;
    const organisedGroups = and(inArray(trips.organiserUserId, ids), ne(trips.preset, 'direct'));
    const groupDeleteAfter = new Date(now.getTime() + GROUP_DELETE_GRACE_DAYS * MS_PER_DAY).toISOString();

    const ownDevices = db
      .select({ idHash: devices.idHash })
      .from(devices)
      .where(
        inArray(
          devices.zaloSub,
          db.select({ zaloSub: users.zaloSub }).from(users).where(and(inArray(users.id, ids), isNotNull(users.zaloSub))),
        ),
      );
    const userTransactionIds = db
      .select({ id: personalTransactions.id })
      .from(personalTransactions)
      .where(inArray(personalTransactions.userId, ids));
    const userBudgetIds = db.select({ id: personalBudgets.id }).from(personalBudgets).where(inArray(personalBudgets.userId, ids));

    const batch: BatchItem<'sqlite'>[] = [
      guard,

      // Groups they organise: hand over first (the heir's participant becomes an admin), then
      // schedule the ones where nobody else is active at all.
      db
        .update(participants)
        .set({ isAdmin: 1 })
        .where(
          and(
            eq(participants.status, 'active'),
            sql`(${participants.tripId}, ${participants.userId}) IN (SELECT ${trips.id}, ${heir} FROM ${trips} WHERE ${organisedGroups})`,
          ),
        ),
      db
        .update(trips)
        .set({ organiserUserId: heir })
        .where(and(organisedGroups, sql`${heir} IS NOT NULL`)),
      db
        .update(trips)
        .set({ deleteAfter: sql`COALESCE(${trips.deleteAfter}, ${groupDeleteAfter})` })
        .where(
          and(
            organisedGroups,
            sql`NOT EXISTS (SELECT 1 FROM participants p WHERE p.trip_id = ${trips.id} AND p.status = 'active' AND (p.user_id IS NULL OR p.user_id NOT IN ${ids}))`,
          ),
        ),

      // Their direct ledger and everything scoped to it.
      ...(directTripIds.length > 0 ? tripPurgeStatements(db, directTripIds, nowStr) : []),

      // Shared groups: keep the participant (name, money history) but drop the link to the account.
      db.update(participants).set({ userId: null, zaloSub: null }).where(inArray(participants.userId, ids)),
      db.delete(membershipRequests).where(inArray(membershipRequests.userId, ids)),
      db
        .delete(mergeProposals)
        .where(or(inArray(mergeProposals.requestedByUserId, ids), inArray(mergeProposals.targetUserId, ids))),
      db.update(zaloChatLinks).set({ linkedByUserId: null }).where(inArray(zaloChatLinks.linkedByUserId, ids)),

      // Their Zalo devices: the device's picked person in each group, its expense grants, the device.
      db.delete(deviceParticipants).where(inArray(deviceParticipants.deviceHash, ownDevices)),
      db.delete(deviceExpenseGrants).where(inArray(deviceExpenseGrants.deviceHash, ownDevices)),
      db.delete(devices).where(inArray(devices.idHash, ownDevices)),

      // Owned bank details, account merge requests on either side, people links and nicknames.
      db.delete(bankDetails).where(inArray(bankDetails.userId, ids)),
      db
        .delete(accountMergeRequests)
        .where(or(inArray(accountMergeRequests.survivorUserId, ids), inArray(accountMergeRequests.mergedUserId, ids))),
      db.delete(personLinks).where(inArray(personLinks.ownerUserId, ids)),
      db.delete(nicknames).where(inArray(nicknames.ownerUserId, ids)),
      db.delete(nicknames).where(
        inArray(
          nicknames.personKey,
          ids.map((id) => `u:${id}`),
        ),
      ),

      // Notifications and push.
      db
        .delete(pushReminders)
        .where(
          inArray(
            pushReminders.subscriptionId,
            db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(inArray(pushSubscriptions.userId, ids)),
          ),
        ),
      db.delete(pushSubscriptions).where(inArray(pushSubscriptions.userId, ids)),
      db.delete(notificationLogs).where(inArray(notificationLogs.userId, ids)),
      db.delete(userNotificationSettings).where(inArray(userNotificationSettings.userId, ids)),

      // Capture rate counters (per user and per capture key) before the keys go.
      db.delete(personalCaptureCounters).where(
        or(
          inArray(
            personalCaptureCounters.scope,
            ids.map((id) => `user:${id}`),
          ),
          inArray(
            personalCaptureCounters.scope,
            db
              .select({ scope: sql<string>`'key:' || ${personalCaptureKeys.id}` })
              .from(personalCaptureKeys)
              .where(inArray(personalCaptureKeys.userId, ids)),
          ),
        ),
      ),

      // Personal rows without a user_id of their own (their parents cascade too; explicit is clearer).
      db.delete(personalTransactionTags).where(inArray(personalTransactionTags.transactionId, userTransactionIds)),
      db.delete(personalBudgetLimits).where(inArray(personalBudgetLimits.budgetId, userBudgetIds)),
      db.delete(personalBudgetExcludedWallets).where(inArray(personalBudgetExcludedWallets.budgetId, userBudgetIds)),
      db
        .delete(personalRecurringRuleTags)
        .where(
          inArray(
            personalRecurringRuleTags.ruleId,
            db
              .select({ id: personalRecurringRules.id })
              .from(personalRecurringRules)
              .where(inArray(personalRecurringRules.userId, ids)),
          ),
        ),
      db
        .delete(personalEventGroups)
        .where(
          inArray(
            personalEventGroups.eventId,
            db.select({ id: personalEvents.id }).from(personalEvents).where(inArray(personalEvents.userId, ids)),
          ),
        ),
      db
        .delete(personalCaptureFlags)
        .where(
          inArray(
            personalCaptureFlags.itemId,
            db
              .select({ id: personalPlannedItems.id })
              .from(personalPlannedItems)
              .where(inArray(personalPlannedItems.userId, ids)),
          ),
        ),

      ...purgeLoanLedgerStatements(db, ids),
      ...PERSONAL_TABLES.map((table) => db.delete(table).where(inArray(table.userId, ids))),

      db.delete(sessions).where(inArray(sessions.userId, ids)),
      db.delete(users).where(inArray(users.id, ids)),
    ];

    await db.batch(batch as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  } catch (err) {
    if (isDbError(err, 'CHECK constraint failed')) return;
    console.error('Failed to purge deleted accounts:', safeError(err));
  }
}

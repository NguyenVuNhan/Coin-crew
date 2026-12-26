import { and, eq, gte, inArray, like, ne, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalAssets,
  personalCategories,
  personalPlannedItems,
  personalRecurringRules,
  personalRecurringRuleTags,
  personalTags,
  personalTransactions,
  personalWallets,
  personalWalletSettings,
} from '@cc/api-db/schema';
import { commitPersonalWrite, personalVersionExpr } from '@cc/api-db/personalSync';
import { ApiError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import { checkInPolicy, planRuleRun, type RunPlan } from '@cc/api-domain';
import {
  type EntryInput,
  type EntryView,
  type RecurringDraft,
  type RecurringRuleView,
  type RecurringSchedule,
} from '@cc/core';
import { prepareEntryWrite } from './entryWrite';
import { maybeQueueAllocSuggestion } from './allocationRun';
import { EntryReservationBatch } from './reservations';
import { commitGuardedWrite } from './writeGuards';

const MAX_OCCURRENCES_PER_RUN = 31;

type MissingRefReason = 'missing_wallet' | 'missing_category' | 'missing_asset';

/**
 * Estimates the number of D1 batch statements required to apply `plan` for a rule:
 * 1 (sync bump)
 * + per recorded entry (1 insert, +1 for transfers, +tags per row, +balance delta statements: 1 per wallet touched, +1 if a non-VND transfer, +1 activity log)
 * + 1 per waiting/check-in/paused item
 * + 1 rule update
 * + 1 check for saving goals the entries filled.
 */
export function estimateStatements(plan: RunPlan, draft: RecurringDraft): number {
  const tagCount = draft.tags.length;
  const perRecord =
    draft.type === 'transfer'
      ? 2 + tagCount * 2 + 2 + 1 + 1
      : 1 + tagCount + 1 + 1;

  return (
    1 +
    plan.record.length * perRecord +
    plan.wait.length +
    (plan.openCheckIn ? 1 : 0) +
    (plan.pause !== null ? 1 : 0) +
    2
  );
}

/** Reads one prepareEntryWrite makes for this draft: wallets, category (expense/income), tag lookup. */
export function readsPerRecord(draft: RecurringDraft): number {
  return 1 + (draft.type === 'expense' || draft.type === 'income' ? 1 : 0) + (draft.tags.length > 0 ? 1 : 0);
}

export function draftToEntryInput(draft: RecurringDraft, date: string): EntryInput {
  if (draft.type === 'expense' || draft.type === 'income') {
    return {
      type: draft.type,
      walletId: draft.walletId,
      categoryId: draft.categoryId!,
      amount: draft.amount,
      date,
      note: draft.note,
      tags: draft.tags,
      excludeFromReports: draft.excludeFromReports ?? false,
    };
  }
  if (draft.type === 'transfer') {
    return {
      type: 'transfer',
      fromWalletId: draft.walletId,
      toWalletId: draft.toWalletId!,
      amountSent: draft.amount,
      ...(draft.amountReceived !== undefined ? { amountReceived: draft.amountReceived } : {}),
      date,
      note: draft.note,
      tags: draft.tags,
      excludeFromReports: draft.excludeFromReports ?? true,
    };
  }
  throw new ApiError('VALIDATION', 422, 'Buy rules cannot record automatically');
}

/**
 * Loads refs, plans with planRuleRun, writes everything for this rule in ONE commitPersonalWrite batch.
 * Returns statements used. Missing refs (archived/missing wallet, deleted category, deleted asset)
 * pause the rule with that reason; a plan with pause 'checkin' or 'waiting' pauses it too.
 * Every self-pause adds one recurring_paused item (meta.reason) and resolves an open check-in.
 */
export async function applyRule(
  db: Db,
  userId: string,
  ruleId: string,
  today: string,
  statementBudget: number,
): Promise<{ used: number } | 'over_budget'> {
  const [ruleRow, tagRows] = await Promise.all([
    db
      .select()
      .from(personalRecurringRules)
      .where(and(eq(personalRecurringRules.id, ruleId), eq(personalRecurringRules.userId, userId)))
      .get(),
    db
      .select({ name: personalTags.name })
      .from(personalRecurringRuleTags)
      .innerJoin(personalTags, eq(personalTags.id, personalRecurringRuleTags.tagId))
      .where(eq(personalRecurringRuleTags.ruleId, ruleId))
      .all(),
  ]);

  if (!ruleRow || ruleRow.status !== 'active') {
    return { used: 0 };
  }

  const rawDraft = JSON.parse(ruleRow.draft) as Omit<RecurringDraft, 'tags'>;
  const draft: RecurringDraft = {
    ...rawDraft,
    tags: tagRows.map((t) => t.name),
  };
  const schedule = JSON.parse(ruleRow.schedule) as RecurringSchedule;
  const askMe = Boolean(ruleRow.askMe) || draft.type === 'buy';
  const now = nowIso();

  const walletIds =
    draft.type === 'transfer' && draft.toWalletId
      ? [...new Set([draft.walletId, draft.toWalletId])]
      : [draft.walletId];

  const [walletRows, catRow, assetRow, waitingItems] = await Promise.all([
    db
      .select({
        id: personalWallets.id,
        archivedAt: personalWalletSettings.archivedAt,
      })
      .from(personalWallets)
      .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
      .where(and(eq(personalWallets.userId, userId), inArray(personalWallets.id, walletIds)))
      .all(),
    (draft.type === 'expense' || draft.type === 'income') && draft.categoryId
      ? db
          .select({
            id: personalCategories.id,
            type: personalCategories.type,
            hidden: personalCategories.hidden,
          })
          .from(personalCategories)
          .where(
            and(
              eq(personalCategories.id, draft.categoryId),
              eq(personalCategories.userId, userId),
            ),
          )
          .get()
      : Promise.resolve(undefined),
    draft.type === 'buy' && draft.assetId
      ? db
          .select({
            id: personalAssets.id,
            hidden: personalAssets.hidden,
          })
          .from(personalAssets)
          .where(and(eq(personalAssets.id, draft.assetId), eq(personalAssets.userId, userId)))
          .get()
      : Promise.resolve(undefined),
    db
      .select({
        id: personalPlannedItems.id,
        kind: personalPlannedItems.kind,
        createdOn: personalPlannedItems.createdOn,
      })
      .from(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.userId, userId),
          eq(personalPlannedItems.ruleId, ruleId),
          eq(personalPlannedItems.status, 'waiting'),
        ),
      )
      .all(),
  ]);

  const openCheckInRow = waitingItems.find((i) => i.kind === 'recurring_checkin') ?? null;

  // Check missing refs before planning
  let missingReason: MissingRefReason | null = null;
  const walletMap = new Map(walletRows.map((w) => [w.id, w]));
  for (const wid of walletIds) {
    const w = walletMap.get(wid);
    if (!w || (w.archivedAt !== null && w.archivedAt !== undefined)) {
      missingReason = 'missing_wallet';
      break;
    }
  }
  if (
    missingReason === null &&
    (draft.type === 'expense' || draft.type === 'income') &&
    (!catRow || catRow.type !== draft.type || Boolean(catRow.hidden))
  ) {
    missingReason = 'missing_category';
  }
  if (missingReason === null && draft.type === 'buy' && (!assetRow || Boolean(assetRow.hidden))) {
    missingReason = 'missing_asset';
  }

  if (missingReason !== null) {
    const pauseStmts: BatchItem<'sqlite'>[] = [
      db
        .update(personalRecurringRules)
        .set({
          status: 'paused',
          pausedReason: missingReason,
          updatedAt: now,
        })
        .where(
          and(eq(personalRecurringRules.id, ruleId), eq(personalRecurringRules.userId, userId)),
        ) as unknown as BatchItem<'sqlite'>,
      db
        .insert(personalPlannedItems)
        .values({
          id: newId(),
          userId,
          kind: 'recurring_paused',
          refKey: `${ruleId}:paused:${today}`,
          ruleId,
          dueOn: today,
          draft: null,
          meta: JSON.stringify({ reason: missingReason }),
          status: 'waiting',
          transactionId: null,
          createdOn: today,
          resolvedAt: null,
        })
        .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
    ];
    if (openCheckInRow) {
      pauseStmts.push(
        db
          .update(personalPlannedItems)
          .set({ status: 'dismissed', resolvedAt: now })
          .where(
            and(
              eq(personalPlannedItems.id, openCheckInRow.id),
              eq(personalPlannedItems.userId, userId),
            ),
          ) as unknown as BatchItem<'sqlite'>,
      );
    }

    const used = 6 + 2 + pauseStmts.length;
    if (used > statementBudget) {
      return 'over_budget';
    }
    await commitPersonalWrite(db, userId, () => pauseStmts);
    return { used };
  }

  const waitingOccurrences = waitingItems.filter((i) => i.kind === 'recurring_occurrence').length;

  let openCheckIn: { createdOn: string; occurrencesSince: number } | null = null;
  if (openCheckInRow) {
    const countRow = await db
      .select({ cnt: sql<number>`COUNT(*)` })
      .from(personalTransactions)
      .where(
        and(
          eq(personalTransactions.userId, userId),
          eq(personalTransactions.source, 'recurring'),
          like(personalTransactions.externalRef, `${ruleId}:%`),
          ne(personalTransactions.type, 'transfer_in'),
          gte(personalTransactions.date, openCheckInRow.createdOn),
        ),
      )
      .get();
    openCheckIn = {
      createdOn: openCheckInRow.createdOn,
      occurrencesSince: Number(countRow?.cnt ?? 0),
    };
  }

  // The statement budget counts reads too: rule + tags, the four ref lookups, the check-in count.
  const readsSoFar = 6 + (openCheckInRow ? 1 : 0);
  const fixedWrites = 5; // sync bump, saving goal check, rule update, a check-in or paused item, a check-in dismissal
  const room = statementBudget - readsSoFar - fixedWrites;
  const emptyPlan: RunPlan = { record: [], wait: [], nextDueOn: null, openCheckIn: false, pause: null };
  const perOccurrence = askMe
    ? 1
    : estimateStatements({ ...emptyPlan, record: ['x'] }, draft) -
      estimateStatements(emptyPlan, draft) +
      readsPerRecord(draft);
  const maxOccurrences = Math.max(0, Math.min(MAX_OCCURRENCES_PER_RUN, Math.floor(room / perOccurrence)));
  if (maxOccurrences === 0 && ruleRow.nextDueOn !== null && ruleRow.nextDueOn <= today) {
    return 'over_budget';
  }

  const planInput = {
    rule: {
      schedule,
      askMe,
      status: ruleRow.status as RecurringRuleView['status'],
      nextDueOn: ruleRow.nextDueOn,
      lastConfirmedOn: ruleRow.lastConfirmedOn,
    },
    today,
    waitingOccurrences,
    openCheckIn,
    maxOccurrences,
  };
  let plan = planRuleRun(planInput);

  if (
    plan.record.length === 0 &&
    plan.wait.length === 0 &&
    !plan.openCheckIn &&
    plan.pause === null &&
    plan.nextDueOn === ruleRow.nextDueOn
  ) {
    return { used: readsSoFar };
  }

  const estimated = readsSoFar + estimateStatements(plan, draft) + plan.record.length * readsPerRecord(draft);
  if (estimated > statementBudget) {
    return 'over_budget';
  }

  // Prepare occurrence writes (read-only; no writes until commitPersonalWrite)
  const reservations = new EntryReservationBatch(db, userId, now, walletIds);
  const version = personalVersionExpr(userId);
  const entryStmts: BatchItem<'sqlite'>[] = [];
  const recordedIncomeEntries: EntryView[] = [];
  const readsForEntry = readsPerRecord(draft);
  let entryReads = 0;
  let recorded = 0;
  let cash = reservations.statements();
  for (const date of plan.record) {
    const acceptedCost = readsSoFar + entryReads + cash.reads + cash.before.length +
      cash.after.length + entryStmts.length + fixedWrites;
    if (cash.reads && acceptedCost + readsForEntry > statementBudget) break;

    const prepared = await prepareEntryWrite(reservations.entriesDb, userId, draftToEntryInput(draft, date), {
      source: 'recurring',
      externalRef: `${ruleId}:${date}`,
      now,
      activity: { origin: 'recurring', device: null, action: 'entry_auto_added' },
    });
    entryReads += readsForEntry;
    const items = prepared.items(version);
    const candidateCash = reservations.statements();
    const candidateCost = readsSoFar + entryReads + candidateCash.reads + candidateCash.before.length +
      candidateCash.after.length + entryStmts.length + items.length + fixedWrites;
    if (candidateCash.reads && candidateCost > statementBudget) break;

    // Save the accepted prefix's SQL before planning the next occurrence.
    cash = candidateCash;
    entryStmts.push(...items);
    recorded += 1;
    if (draft.type === 'income') {
      recordedIncomeEntries.push(...prepared.entries);
    }
  }
  if (recorded < plan.record.length) {
    if (recorded === 0) return 'over_budget';
    plan = { ...planRuleRun({ ...planInput, maxOccurrences: recorded }), pause: null };
  }

  const extraStmts: BatchItem<'sqlite'>[] = [];
  const draftJson = JSON.stringify(draft);

  for (const date of plan.wait) {
    extraStmts.push(
      db.insert(personalPlannedItems).values({
        id: newId(),
        userId,
        kind: 'recurring_occurrence',
        refKey: `${ruleId}:${date}`,
        ruleId,
        dueOn: date,
        draft: draftJson,
        meta: null,
        status: 'waiting',
        transactionId: null,
        createdOn: today,
        resolvedAt: null,
      }) as unknown as BatchItem<'sqlite'>,
    );
  }

  if (plan.openCheckIn) {
    const policy = checkInPolicy(schedule);
    const pausesAfter =
      policy.kind === 'after'
        ? policy.graceDays !== null
          ? { days: policy.graceDays }
          : { occurrences: policy.graceOccurrences }
        : null;
    extraStmts.push(
      db
        .insert(personalPlannedItems)
        .values({
          id: newId(),
          userId,
          kind: 'recurring_checkin',
          refKey: `${ruleId}:checkin:${today}`,
          ruleId,
          dueOn: today,
          draft: null,
          meta: JSON.stringify({ pausesAfter }),
          status: 'waiting',
          transactionId: null,
          createdOn: today,
          resolvedAt: null,
        })
        .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
    );
  }

  if (plan.pause !== null) {
    extraStmts.push(
      db
        .insert(personalPlannedItems)
        .values({
          id: newId(),
          userId,
          kind: 'recurring_paused',
          refKey: `${ruleId}:paused:${today}`,
          ruleId,
          dueOn: today,
          draft: null,
          meta: JSON.stringify({ reason: plan.pause }),
          status: 'waiting',
          transactionId: null,
          createdOn: today,
          resolvedAt: null,
        })
        .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
    );
    if (openCheckInRow) {
      extraStmts.push(
        db
          .update(personalPlannedItems)
          .set({ status: 'dismissed', resolvedAt: now })
          .where(
            and(
              eq(personalPlannedItems.id, openCheckInRow.id),
              eq(personalPlannedItems.userId, userId),
            ),
          ) as unknown as BatchItem<'sqlite'>,
      );
    }
  }

  const nextStatus: RecurringRuleView['status'] =
    plan.pause !== null ? 'paused' : plan.nextDueOn === null ? 'ended' : 'active';
  const nextPausedReason = plan.pause !== null ? plan.pause : null;

  extraStmts.push(
    db
      .update(personalRecurringRules)
      .set({
        status: nextStatus,
        pausedReason: nextPausedReason,
        nextDueOn: plan.nextDueOn,
        updatedAt: now,
      })
      .where(
        and(eq(personalRecurringRules.id, ruleId), eq(personalRecurringRules.userId, userId)),
      ) as unknown as BatchItem<'sqlite'>,
  );

  const stmts = [...cash.before, ...entryStmts, ...cash.after, ...extraStmts];
  const used = readsSoFar + cash.reads + entryReads + 1 + stmts.length;
  if (used > statementBudget) return 'over_budget';
  await commitGuardedWrite(db, userId, () => stmts);

  if (recordedIncomeEntries.length > 0) {
    for (const entry of recordedIncomeEntries) {
      try {
        await maybeQueueAllocSuggestion(db, userId, entry, today);
      } catch (err) {
        console.error('maybeQueueAllocSuggestion failed', err);
      }
    }
  }

  return { used };
}

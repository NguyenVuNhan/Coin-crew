import type { Db } from '@cc/api-db/client';
import {
  personalAllocPlanLoans, personalContractLoans, personalLoanPrincipalAnchors, personalLoanSettings,
} from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { latestPrincipalAnchor, type LoanMigrationReviewReason, type LoanState } from '@cc/core';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { loadLoanBundle, toLoanBase, type LoadedLoanBundle } from './contractLoans';
import { requireDate } from './validate';

const CUTOVER_VERSION = 1;
type AnchorRow = typeof personalLoanPrincipalAnchors.$inferSelect;

export interface Reconciliation {
  loanId: string;
  userId: string;
  cutoverDate: string;
  principal: number;
  linkedPaymentCount: number;
  figureConflict: LoanState['figureDiff'];
  affectedPlanIds: string[];
  reviewReasons: LoanMigrationReviewReason[];
}

function legacyState(bundle: LoadedLoanBundle, date: string) {
  const { loan, rates, fees, payments, figures, disbursements } = bundle;
  let missingEstimate = false;
  try {
    const schedule = JSON.parse(loan.interestJson);
    if (schedule?.kind === 'monthly' && Number.isInteger(schedule.day) && schedule.day >= 1 && schedule.day <= 31 ||
      schedule?.kind === 'weekly' && Number.isInteger(schedule.weekday) && schedule.weekday >= 0 && schedule.weekday <= 6 ||
      schedule?.kind === 'yearly' && typeof schedule.mmdd === 'string' && /^\d\d-\d\d$/.test(schedule.mmdd) ||
      schedule?.kind === 'dates' && Array.isArray(schedule.dates)) {
      if (schedule.every === undefined || Number.isSafeInteger(schedule.every) && schedule.every > 0) {
        return { state: toLoanBase(loan, rates, fees, payments, figures, date, disbursements).state, missingEstimate };
      }
    }
    missingEstimate = true;
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof Error && error.message.startsWith('No loan rate on '))) {
      throw error;
    }
    missingEstimate = true;
  }
  // Rate and interest schedule inputs do not participate in the legacy principal timeline.
  const principalOnly = { ...loan, endDate: loan.startDate, interestJson: '{"kind":"dates","dates":[]}' };
  return { state: toLoanBase(principalOnly, [], fees, payments, figures, date, disbursements).state, missingEstimate };
}

export function legacyLoanPrincipal(bundle: LoadedLoanBundle, date: string) {
  return legacyState(bundle, date).state.principalLeft;
}

async function affectedPlans(db: Db, userId: string, loanId: string) {
  const links = await db.select({ planId: personalAllocPlanLoans.planId }).from(personalAllocPlanLoans).where(and(
    eq(personalAllocPlanLoans.userId, userId), eq(personalAllocPlanLoans.loanId, loanId),
  )).orderBy(asc(personalAllocPlanLoans.planId));
  return links.map(({ planId }) => planId);
}

function migrationReview({ state, missingEstimate }: ReturnType<typeof legacyState>, affectedPlanIds: string[]) {
  const reviewReasons: LoanMigrationReviewReason[] = ['confirm-schedule', 'confirm-monthly-target', 'confirm-reservations'];
  if (state.figureDiff) reviewReasons.push('bank-figure-conflict');
  if (missingEstimate) reviewReasons.push('missing-legacy-estimate');
  if (affectedPlanIds.length) reviewReasons.push('allocation-plan-links');
  return { affectedPlanIds, reviewReasons };
}

export async function loadLoanMigrationReview(db: Db, userId: string, loanId: string, cutoverDate: string) {
  const [bundle, planIds] = await Promise.all([
    loadLoanBundle(db, userId, loanId),
    affectedPlans(db, userId, loanId),
  ]);
  if (!bundle) throw new ApiError('NOT_FOUND', 404, 'Loan not found');
  return migrationReview(legacyState(bundle, cutoverDate), planIds);
}

async function readCutover(db: Db, userId: string, loanId: string) {
  const [anchors, [settings]] = await db.batch([
    db.select().from(personalLoanPrincipalAnchors).where(and(
      eq(personalLoanPrincipalAnchors.userId, userId), eq(personalLoanPrincipalAnchors.loanId, loanId),
    )),
    db.select().from(personalLoanSettings).where(and(
      eq(personalLoanSettings.userId, userId), eq(personalLoanSettings.loanId, loanId),
    )),
  ]);
  return { anchors, settings, baseline: anchors.find((anchor) => anchor.kind !== 'correction' && !anchor.reversedAt) };
}

function confirmedPrincipal(baseline: AnchorRow, anchors: AnchorRow[]): number | undefined {
  const active = latestPrincipalAnchor({ anchors, draws: [], payments: [] }, baseline.date);
  if (active?.kind !== 'correction' || active.date !== baseline.date) return undefined;

  const byId = new Map(anchors.map((anchor) => [anchor.id, anchor]));
  let previous = active.supersedesAnchorId;
  while (previous) {
    if (previous === baseline.id) return active.principal;
    const anchor = byId.get(previous);
    byId.delete(previous);
    previous = anchor?.supersedesAnchorId;
  }
}

function reconcileCompleted(result: Reconciliation, baseline: AnchorRow, anchors: AnchorRow[]): Reconciliation {
  const confirmed = confirmedPrincipal(baseline, anchors);
  if (confirmed !== undefined) return { ...result, principal: confirmed };
  if (baseline.principal !== result.principal) {
    throw new ApiError('CONFLICT', 409, 'Completed cutover baseline differs from legacy principal');
  }
  return result;
}

/** Internal cutover for an isolated database with legacy writers paused. */
export async function migrateLoan(db: Db, loanId: string, asOf: string, dryRun: boolean): Promise<Reconciliation> {
  requireDate(asOf);
  const owner = await db.select({ userId: personalContractLoans.userId })
    .from(personalContractLoans).where(eq(personalContractLoans.id, loanId)).get();
  if (!owner) throw new ApiError('NOT_FOUND', 404, 'Loan not found');
  const { userId } = owner;
  const [{ anchors, baseline: anchor, settings }, bundle, planIds] = await Promise.all([
    readCutover(db, userId, loanId),
    loadLoanBundle(db, userId, loanId),
    affectedPlans(db, userId, loanId),
  ]);
  if (!bundle) throw new ApiError('NOT_FOUND', 404, 'Loan not found');
  if (anchor?.kind === 'opening' ||
    (settings?.cutoverVersion != null && settings.cutoverVersion !== CUTOVER_VERSION) ||
    (settings?.cutoverDate && anchor && settings.cutoverDate !== anchor.date)) {
    throw new ApiError('CONFLICT', 409, 'Loan cutover conflicts with the recorded baseline');
  }

  const cutoverDate = anchor?.date ?? settings?.cutoverDate ?? asOf;
  const reconcile = (date: string): Reconciliation => {
    const legacy = legacyState(bundle, date);
    const { state } = legacy;
    const principal = state.principalLeft;
    if (!Number.isSafeInteger(principal) || principal < 0) {
      throw new ApiError('CONFLICT', 409, 'Legacy outstanding principal needs review');
    }
    return {
      loanId, userId, cutoverDate: date, principal,
      linkedPaymentCount: new Set(bundle.payments.flatMap((payment) => payment.transactionId ? [payment.transactionId] : [])).size,
      figureConflict: state.figureDiff,
      ...migrationReview(legacy, planIds),
    };
  };

  const result = reconcile(cutoverDate);
  if (anchor && settings?.cutoverDate) return reconcileCompleted(result, anchor, anchors);
  if (anchor && anchor.principal !== result.principal) {
    throw new ApiError('CONFLICT', 409, 'Partial cutover baseline differs from legacy principal');
  }
  if (dryRun) return result;
  const createdAt = anchor?.createdAt ?? settings?.createdAt ?? new Date().toISOString();
  const { loan } = bundle;
  const scheduledEndDate = loan.endDate > loan.startDate ? requireDate(loan.endDate) : null;
  await db.batch([
    db.insert(personalLoanPrincipalAnchors).values({
      id: `loan-cutover:${CUTOVER_VERSION}:${JSON.stringify([userId, loanId])}`,
      kind: 'cutover', userId, loanId, date: cutoverDate,
      principal: result.principal, createdAt,
    }).onConflictDoNothing(),
    // Derive metadata from the winning anchor if another invocation inserted it first.
    db.insert(personalLoanSettings).select(db.select({
      loanId: personalLoanPrincipalAnchors.loanId,
      userId: personalLoanPrincipalAnchors.userId,
      reservationId: sql<null>`null`.as('reservation_id'),
      monthlyTarget: sql<null>`null`.as('monthly_target'),
      scheduledEndDate: sql<string | null>`${scheduledEndDate}`.as('scheduled_end_date'),
      cutoverDate: personalLoanPrincipalAnchors.date,
      cutoverVersion: sql<number>`${CUTOVER_VERSION}`.as('cutover_version'),
      needsReview: sql<boolean>`1`.as('needs_review'),
      revision: sql<number>`0`.as('revision'),
      createdAt: personalLoanPrincipalAnchors.createdAt,
      updatedAt: personalLoanPrincipalAnchors.createdAt,
    }).from(personalLoanPrincipalAnchors).where(and(
      eq(personalLoanPrincipalAnchors.userId, userId), eq(personalLoanPrincipalAnchors.loanId, loanId),
      eq(personalLoanPrincipalAnchors.kind, 'cutover'), isNull(personalLoanPrincipalAnchors.reversedAt),
    ))).onConflictDoUpdate({
      target: personalLoanSettings.loanId,
      set: { cutoverDate: sql`excluded.cutover_date`, cutoverVersion: CUTOVER_VERSION, needsReview: true },
      setWhere: and(eq(personalLoanSettings.userId, userId), isNull(personalLoanSettings.cutoverDate)),
    }),
  ]);
  const { anchors: savedAnchors, baseline: saved, settings: savedSettings } = await readCutover(db, userId, loanId);
  if (saved?.kind !== 'cutover' || savedSettings?.cutoverDate !== saved.date ||
    savedSettings.cutoverVersion !== CUTOVER_VERSION) {
    throw new ApiError('CONFLICT', 409, 'Loan cutover baseline could not be reconciled');
  }
  return reconcileCompleted(saved.date === cutoverDate ? result : reconcile(saved.date), saved, savedAnchors);
}

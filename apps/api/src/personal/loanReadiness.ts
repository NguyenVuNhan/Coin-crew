import { Hono } from 'hono';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { getDb, type Db } from '@cc/api-db/client';
import type { AppBindings } from '@cc/api-db/env';
import { ApiError } from '@cc/api-util/errors';
import { planReadiness, type LoanSavingsPlan, type ReadinessHolding } from '@cc/core-loans';
import {
  vnDate,
  type LoanOverview,
  type LoanOverviewHolding,
  type LoanOverviewWallet,
  type LoanReturnedSaving,
} from '@cc/core';
import { loanPrincipalAt, obligationsAt, requireLoanHistory } from './loanHistory';
import { personalWriteVersion } from './writeGuards';
import { loadLoanOverviewGroup, loadSavingsGroup, type LoadedOverviewGroup } from './loanSavings';
import { requireDate } from './validate';

function safeVnd(amount: bigint): number {
  const value = Number(amount);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ApiError('VALIDATION', 422, 'Savings balance exceeds the safe whole VND range');
  }
  return value;
}

function buildOverviewSavings(group: LoadedOverviewGroup, loanId: string, today: string) {
  const { savings, result, walletNames, loanNames } = group;
  const holdings: ReadinessHolding[] = [];
  const byWallet = new Map<string, LoanOverviewWallet>();
  const savingById = new Map(savings.map((saving) => [saving.id, saving]));
  let totalReservedBig = 0n;

  for (const saving of savings) {
    if (saving.returned !== null) continue;
    const divided = result.divided.get(saving.id);
    const share = divided?.shares.find((s) => s.loanId === loanId);
    if (!divided || !share) continue;

    totalReservedBig += BigInt(share.amount);
    if (share.amount > 0) {
      holdings.push({ amount: share.amount, availableOn: saving.endDate });
    }

    const isShared = divided.shares.length >= 2;
    const sharedWith = isShared
      ? divided.shares
          .filter((s) => s.loanId !== loanId)
          .map((s) => ({ id: s.loanId, name: loanNames.get(s.loanId) ?? '' }))
      : undefined;

    const wallet: LoanOverviewWallet = byWallet.get(saving.walletId) ?? {
      walletId: saving.walletId,
      walletName: walletNames.get(saving.walletId)!,
      holdings: [],
    };
    const holding: LoanOverviewHolding = {
      kind: 'deposit',
      depositId: saving.id,
      amount: share.amount,
      maturityDate: saving.endDate,
      availableOn: saving.endDate >= today ? saving.endDate : null,
      availableNow: false,
      ...(isShared
        ? {
            savingAmount: saving.amount,
            sharedWith,
            needsDivision: divided.incomplete,
          }
        : {}),
    };
    wallet.holdings.push(holding);
    byWallet.set(saving.walletId, wallet);
  }

  const totalReserved = safeVnd(totalReservedBig);

  const returnedSavings: LoanReturnedSaving[] = [];
  for (const ret of result.plan.returned) {
    if (ret.loanId !== loanId) continue;
    holdings.push({ amount: ret.amount, availableOn: ret.returnedOn });
    const saving = savingById.get(ret.depositId)!;
    const isShared = saving.links.length >= 2;
    const returnedItem: LoanReturnedSaving = {
      depositId: ret.depositId,
      walletId: ret.walletId,
      walletName: walletNames.get(ret.walletId)!,
      amount: ret.amount,
      returnedOn: ret.returnedOn,
      ...(isShared
        ? {
            savingAmount: safeVnd(BigInt(saving.amount) + BigInt(saving.returned!.interest)),
            sharedWith: saving.links
              .filter((link) => link.loanId !== loanId)
              .map((link) => ({ id: link.loanId, name: loanNames.get(link.loanId) ?? '' })),
          }
        : {}),
    };
    returnedSavings.push(returnedItem);
  }

  return {
    holdings,
    holdingsByWallet: [...byWallet.values()],
    totalReserved,
    earnedInterest: 0,
    freshContributions: result.newThisMonth.get(loanId) ?? 0,
    returnedSavings,
  };
}

async function loadOverview(
  db: Db, userId: string, loanId: string, today: string, startDate?: string,
): Promise<LoanOverview & { surplusSnapshotVersion: number }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    // Payments can change principal, obligations and holdings in the same write.
    const initialVersion = await personalWriteVersion(db, userId);
    const group = await loadLoanOverviewGroup(db, userId, today, loanId);
    if (group.version !== initialVersion) continue;
    const history = requireLoanHistory(group.histories.get(loanId) ?? null);
    const { monthlyTarget, scheduledEndDate, needsReview } = history.settings;
    const outstandingPrincipal = loanPrincipalAt(history, today);
    const obligations = obligationsAt(history, today);
    const remaining = obligations.map((obligation) => ({
      id: obligation.id, date: obligation.date, kind: obligation.type,
      principalRemaining: Math.max(0, obligation.principal - obligation.paidPrincipal),
      interestRemaining: Math.max(0, obligation.interest - obligation.paidInterest),
    }));
    const { holdings, ...savings } = buildOverviewSavings(group, loanId, today);
    const futurePrincipal = remaining.reduce((sum, due) =>
      due.date >= today ? sum + BigInt(due.principalRemaining) : sum, 0n);
    return {
      ...planReadiness({
        today, startDate, outstandingPrincipal, monthlyTarget: monthlyTarget ?? 0,
        freshContributions: savings.freshContributions, holdings, obligations: remaining,
      }),
      ...savings,
      surplusSnapshotVersion: initialVersion,
      outstandingPrincipal, scheduledEndDate, monthlyTarget, reservationId: null, obligations, needsReview,
      futurePrincipalExceedsOutstanding: futurePrincipal > outstandingPrincipal,
    };
  }
  throw new ApiError('CONFLICT', 409, 'Loan readiness changed while loading');
}

async function loadSavingsPlan(db: Db, userId: string, today: string): Promise<LoanSavingsPlan> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const initialVersion = await personalWriteVersion(db, userId);
    const group = await loadSavingsGroup(db, userId, today, null);
    if (group.version !== initialVersion) continue;
    return group.result.plan;
  }
  throw new ApiError('CONFLICT', 409, 'Loan savings changed while loading');
}

export function loanReadinessRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  app.get('/me/personal/loans/:id/readiness', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const selectedStart = c.req.query('startDate');
    const startDate = selectedStart === undefined ? undefined : requireDate(selectedStart);
    const today = vnDate(new Date());
    return c.json(await loadOverview(getDb(c.env), user.id, c.req.param('id'), today, startDate));
  });
  app.get('/me/personal/loan-savings', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const today = vnDate(new Date());
    return c.json(await loadSavingsPlan(getDb(c.env), user.id, today));
  });
  return app;
}

import { Hono } from 'hono';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { getDb, type Db } from '@cc/api-db/client';
import type { AppBindings } from '@cc/api-db/env';
import { ApiError } from '@cc/api-util/errors';
import { planReadiness } from '@cc/core-loans';
import { vnDate, type LoanObligationView, type LoanOverview } from '@cc/core';
import { loadLoanHistory, loanPrincipalAt, requireLoanHistory, type LoadedLoanHistory } from './loanHistory';
import { personalWriteVersion } from './writeGuards';
import { loadLinkedSavings } from './loanSavings';
import { requireDate } from './validate';

function obligationsAt({ dues, payments }: LoadedLoanHistory, today: string): LoanObligationView[] {
  const paidByDue = new Map<string, { paidPrincipal: number; paidInterest: number }>();
  for (const payment of payments) {
    if (!payment.obligationId || payment.date > today) continue;
    const paid = paidByDue.get(payment.obligationId) ?? { paidPrincipal: 0, paidInterest: 0 };
    paid.paidPrincipal += payment.principal;
    paid.paidInterest += payment.interest;
    paidByDue.set(payment.obligationId, paid);
  }
  return dues.map(({ id, date, type, principal, interest }) => ({
    id, date, type, principal, interest, ...(paidByDue.get(id) ?? { paidPrincipal: 0, paidInterest: 0 }),
  })).sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));
}

async function loadOverview(
  db: Db, userId: string, loanId: string, today: string, startDate?: string,
): Promise<LoanOverview & { surplusSnapshotVersion: number }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    // Payments can change principal, obligations and holdings in the same write.
    const initialVersion = await personalWriteVersion(db, userId);
    const history = requireLoanHistory(await loadLoanHistory(db, userId, loanId));
    const { monthlyTarget, scheduledEndDate, needsReview } = history.settings;
    const outstandingPrincipal = loanPrincipalAt(history, today);
    const obligations = obligationsAt(history, today);
    const remaining = obligations.map((obligation) => ({
      id: obligation.id, date: obligation.date, kind: obligation.type,
      principalRemaining: Math.max(0, obligation.principal - obligation.paidPrincipal),
      interestRemaining: Math.max(0, obligation.interest - obligation.paidInterest),
    }));
    const { holdings, version, ...savings } = await loadLinkedSavings(db, userId, loanId, today);
    if (version !== initialVersion) continue;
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

export function loanReadinessRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  app.get('/me/personal/loans/:id/readiness', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const selectedStart = c.req.query('startDate');
    const startDate = selectedStart === undefined ? undefined : requireDate(selectedStart);
    const today = vnDate(new Date());
    return c.json(await loadOverview(getDb(c.env), user.id, c.req.param('id'), today, startDate));
  });
  return app;
}

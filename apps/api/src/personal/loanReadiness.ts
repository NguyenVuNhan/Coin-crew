import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { getDb, type Db } from '@cc/api-db/client';
import type { AppBindings } from '@cc/api-db/env';
import { ApiError } from '@cc/api-util/errors';
import {
  personalReservationHoldings,
  personalReservationMovements,
  personalSyncState,
  personalTermDeposits,
  personalWallets,
} from '@cc/api-db/schema';
import {
  adaptReservationMovement,
  contributionForMonth,
  replayReservations,
  type ReservationMovement,
} from '@cc/api-domain';
import { planReadiness, type ReadinessHolding } from '@cc/core-loans';
import {
  vnDate,
  type LoanObligationView,
  type LoanOverview,
  type LoanOverviewWallet,
  type LoanReturnedSaving,
  type ReservationLot,
} from '@cc/core';
import { loadLoanHistory, loanPrincipalAt, requireLoanHistory, type LoadedLoanHistory } from './loanHistory';
import { reservationWriteVersion } from './reservations';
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

function cashByOrigin(lots: readonly ReservationLot[], reservationId: string): Map<string, number> {
  const cash = new Map<string, number>();
  for (const { id, location, amount } of lots) {
    if (location.purposeId !== reservationId || location.depositId || location.detachedDepositHoldingId) continue;
    cash.set(id, (cash.get(id) ?? 0) + amount);
  }
  return cash;
}

function cashAvailability(
  movements: readonly ReservationMovement[], dates: readonly string[], reservationId: string,
  cash: ReadonlyMap<string, number>,
): ReadinessHolding[] {
  const holdings: ReadinessHolding[] = [];
  const countedByOrigin = new Map<string, number>();
  // Match historical liquid balances to today's lots. A late return or new reservation
  // can cover arrears today without showing up as cash on the original deadline.
  for (const date of dates) {
    if (cash.size === 0) break;
    const historicalCash = cashByOrigin(replayReservations(movements, date).lots, reservationId);
    for (const [origin, available] of historicalCash) {
      const total = Math.min(available, cash.get(origin) ?? 0);
      const counted = countedByOrigin.get(origin) ?? 0;
      if (total > counted) {
        holdings.push({ amount: total - counted, availableOn: date });
        countedByOrigin.set(origin, total);
      }
    }
  }
  for (const [origin, amount] of cash) {
    const remaining = amount - (countedByOrigin.get(origin) ?? 0);
    if (remaining > 0) holdings.push({ amount: remaining, availableOn: null });
  }
  return holdings;
}

export async function loadReservationOverview(
  db: Db, userId: string, reservationId: string | null, today: string, pastDeadlines: readonly string[],
) {
  const holdings: ReadinessHolding[] = [];
  const holdingsByWallet: LoanOverviewWallet[] = [];
  let totalReserved = 0;
  let earnedInterest = 0;
  let freshContributions = 0;
  let version: number | null = null;
  if (reservationId !== null) {
    const [rows, movements, depositRows, walletRows, versions] = await db.batch([
      db.select().from(personalReservationHoldings).where(eq(personalReservationHoldings.userId, userId)),
      db.select().from(personalReservationMovements).where(eq(personalReservationMovements.userId, userId)),
      db.select({ id: personalTermDeposits.id, endDate: personalTermDeposits.endDate })
        .from(personalTermDeposits).where(and(
          eq(personalTermDeposits.userId, userId), eq(personalTermDeposits.status, 'active'),
        )),
      db.select({ id: personalWallets.id, name: personalWallets.name })
        .from(personalWallets).where(eq(personalWallets.userId, userId)),
      db.select({ version: personalSyncState.version })
        .from(personalSyncState).where(eq(personalSyncState.userId, userId)),
    ]);
    version = versions[0]?.version ?? 0;
    const holdingRows = new Map(rows.map((row) => [row.id, row]));
    const ledger = movements.map((movement) => adaptReservationMovement(movement, holdingRows));
    const state = replayReservations(ledger, today);
    freshContributions = contributionForMonth(state, reservationId, today.slice(0, 7));
    holdings.push(...cashAvailability(ledger, pastDeadlines, reservationId, cashByOrigin(state.lots, reservationId)));

    const deposits = new Map(depositRows.map((row) => [row.id, row]));
    const names = new Map(walletRows.map((row) => [row.id, row.name]));
    const byWallet = new Map<string, Map<string | null, number>>();
    for (const { location, kind, amount } of state.lots) {
      if (location.purposeId !== reservationId) continue;
      const depositId = location.depositId ?? null;
      // A detached deposit holding has no live asset. Its movements remain for audit.
      if (location.detachedDepositHoldingId || (depositId !== null && !deposits.has(depositId))) continue;
      const balances = byWallet.get(location.walletId) ?? new Map<string | null, number>();
      balances.set(depositId, (balances.get(depositId) ?? 0) + amount);
      byWallet.set(location.walletId, balances);
      totalReserved += amount;
      if (kind === 'earnings') earnedInterest += amount;
    }
    if (!Number.isSafeInteger(totalReserved)) {
      throw new ApiError('VALIDATION', 422, 'Reserved balance exceeds the safe whole VND range');
    }

    for (const [walletId, balances] of byWallet) {
      const wallet: LoanOverviewWallet = { walletId, walletName: names.get(walletId)!, holdings: [] };
      for (const [depositId, amount] of balances) {
        const maturityDate = depositId === null ? null : deposits.get(depositId)!.endDate;
        const availableOn = maturityDate !== null && maturityDate >= today ? maturityDate : null;
        if (availableOn !== null) holdings.push({ amount, availableOn });
        wallet.holdings.push({
          kind: depositId === null ? 'cash' : 'deposit',
          depositId, amount, maturityDate, availableOn, availableNow: depositId === null,
        });
      }
      holdingsByWallet.push(wallet);
    }
  }
  return { version, holdings, holdingsByWallet, totalReserved, earnedInterest, freshContributions };
}

export async function loadLoanSavings(
  db: Db, userId: string, loan: { loanId: string; reservationId: string | null },
  today: string, pastDeadlines: readonly string[],
): Promise<Awaited<ReturnType<typeof loadReservationOverview>> & { returnedSavings: LoanReturnedSaving[] }> {
  const linked = await loadLinkedSavings(db, userId, loan.loanId, today);
  if (linked) return linked;
  const reservation = await loadReservationOverview(db, userId, loan.reservationId, today, pastDeadlines);
  return { ...reservation, returnedSavings: [] };
}

async function loadOverview(
  db: Db, userId: string, loanId: string, today: string, startDate?: string,
): Promise<LoanOverview & { surplusSnapshotVersion: number }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    // Payments can change principal, obligations and holdings in the same write.
    const initialVersion = await reservationWriteVersion(db, userId);
    const history = requireLoanHistory(await loadLoanHistory(db, userId, loanId));
    const { reservationId, monthlyTarget, scheduledEndDate, needsReview } = history.settings;
    const outstandingPrincipal = loanPrincipalAt(history, today);
    const obligations = obligationsAt(history, today);
    const remaining = obligations.map((obligation) => ({
      id: obligation.id, date: obligation.date, kind: obligation.type,
      principalRemaining: Math.max(0, obligation.principal - obligation.paidPrincipal),
      interestRemaining: Math.max(0, obligation.interest - obligation.paidInterest),
    }));
    const pastDeadlines = remaining.filter((due) => due.kind === 'annual' && due.date < today
      && (due.principalRemaining > 0 || due.interestRemaining > 0)).map((due) => due.date);
    const { holdings, version, ...reserves } = await loadLoanSavings(db, userId, { loanId, reservationId }, today, pastDeadlines);
    if (version !== null && version !== initialVersion) continue;
    const futurePrincipal = remaining.reduce((sum, due) =>
      due.date >= today ? sum + BigInt(due.principalRemaining) : sum, 0n);
    return {
      ...planReadiness({
        today, startDate, outstandingPrincipal, monthlyTarget: monthlyTarget ?? 0,
        freshContributions: reserves.freshContributions, holdings, obligations: remaining,
      }),
      ...reserves,
      surplusSnapshotVersion: initialVersion,
      outstandingPrincipal, scheduledEndDate, monthlyTarget, reservationId, obligations, needsReview,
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

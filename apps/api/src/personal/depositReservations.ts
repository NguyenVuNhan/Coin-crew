import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '@cc/api-db/client';
import { personalReservationHoldings, personalReservationMovements } from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import type { Movement } from '@cc/core-loans';
import type { ReservationHolding, ReservationLotSelection, TermDepositInput } from '@cc/core';
import { loadReservationLedger, ReservationWritePlan, reservationTotalsForWallet } from './reservations';
import type { DepositRow } from './termDeposits';

export async function loadDepositReservations(
  db: Db,
  userId: string,
  walletId: string,
  now: string,
  extraWalletIds: readonly string[] = [],
) {
  const walletIds = [...new Set([walletId, ...extraWalletIds])];
  const ledger = await loadReservationLedger(db, userId, walletIds);
  return new DepositReservations(ledger, userId, walletId, now);
}

function conflict(message: string): never {
  throw new ApiError('CONFLICT', 409, message);
}

export class DepositReservations extends ReservationWritePlan {
  private readonly retireIds = new Set<string>();
  private readonly cashRebindings = new Map<string, Pick<Movement, 'fromHoldingId' | 'toHoldingId'>>();
  private readonly wallets;

  constructor(
    ledger: Awaited<ReturnType<typeof loadReservationLedger>>,
    private readonly ownerId: string,
    private readonly walletId: string,
    private readonly writtenAt: string,
  ) {
    super(ledger, ownerId, writtenAt);
    this.wallets = ledger.wallets;
  }

  activeHolding(id: string) {
    return this.holdings.find((row) => row.depositId === id && row.releasedAt === null && !this.retireIds.has(row.id));
  }

  private addOrigin(
    holding: ReservationHolding, kind: 'contribution' | 'earnings',
    amount: number, date: string, transactionId: string,
  ) {
    if (amount === 0 || holding.reservationId === null) return;
    this.append({
      kind, amount, date, transactionId, reservationId: holding.reservationId,
      fromHoldingId: null, toHoldingId: holding.id, originMovementId: null, reversesMovementId: null,
    });
  }

  open(
    d: DepositRow,
    reservationId: string | null,
    fundingLots: readonly ReservationLotSelection[] = [],
    date = d.startDate,
    outsidePayer = false,
  ) {
    if (outsidePayer) {
      if (fundingLots.length > 0) {
        throw new ApiError('VALIDATION', 422, 'Funding lots cannot be used with a cash wallet.');
      }
      if (reservationId === null) return;
      const holding = this.holding(d.walletId, reservationId, d.id);
      this.addOrigin(holding, 'contribution', d.amount, date, d.depositTxId);
      return;
    }
    const byPurpose = new Map<string | null, ReservationLotSelection[]>();
    const state = this.state(date);
    let explicitAmount = 0;
    for (const part of fundingLots) {
      const lot = state.lots.find(({ id, location }) => id === part.lotId &&
        location.walletId === d.walletId && !location.depositId && !location.detachedDepositHoldingId);
      if (!lot) conflict('Selected deposit funding is no longer available in this wallet.');
      const group = byPurpose.get(lot.location.purposeId) ?? [];
      group.push(part);
      byPurpose.set(lot.location.purposeId, group);
      explicitAmount += part.amount;
      if (explicitAmount > d.amount) throw new ApiError('VALIDATION', 422, 'Funding lots exceed deposit principal.');
    }
    if (reservationId === null && [...byPurpose.keys()].some((purpose) => purpose !== null)) {
      throw new ApiError('VALIDATION', 422, 'Choose a reservation to carry reserved cash into a deposit.');
    }
    const released = this.holdings.find((row) => row.kind === 'cash' && row.walletId === d.walletId &&
      row.reservationId === null && row.releasedAt === null);
    const free = released ? this.select(released, date,
      d.amount - explicitAmount + (byPurpose.get(null)?.reduce((sum, part) => sum + part.amount, 0) ?? 0),
      byPurpose.get(null), true) : { selected: [], remaining: d.amount - explicitAmount };
    byPurpose.delete(null);
    if (reservationId === null && free.selected.length === 0) return;
    const holding = this.holding(d.walletId, reservationId, d.id);
    if (released) this.move('move', released, holding, date, free.selected, d.depositTxId);
    for (const [purpose, parts] of byPurpose) {
      const amount = parts.reduce((sum, part) => sum + part.amount, 0);
      const source = this.cash(d.walletId, purpose);
      const { selected } = this.select(source, date, amount, parts);
      this.move('move', source, holding, date, selected, d.depositTxId);
    }
    this.addOrigin(holding, 'contribution', free.remaining, date, d.depositTxId);
  }

  assign(d: DepositRow, reservationId: string | null, date: string) {
    const previous = this.activeHolding(d.id);
    if ((previous?.reservationId ?? null) === reservationId) return;
    const next = this.holding(d.walletId, reservationId, d.id);
    let untracked = d.amount;
    if (previous) {
      const picked = this.select(previous, date, d.amount);
      this.move(reservationId === null ? 'release' : 'move', previous, next, date, picked.selected, d.depositTxId);
      this.retireIds.add(previous.id);
      untracked = picked.remaining;
    }
    this.addOrigin(next, 'contribution', untracked, date, d.depositTxId);
  }

  correct(
    current: DepositRow,
    updated: DepositRow,
    input: TermDepositInput,
    assignmentDate: string,
    outsidePayer = false,
  ) {
    const holding = this.activeHolding(current.id);
    const purpose = holding?.reservationId ?? null;
    if (!holding) {
      if (input.fundingLots?.length) this.open(updated, input.reservationId ?? null, input.fundingLots, assignmentDate, outsidePayer);
      return;
    }
    const rows = this.unreversedMovements(new Set([current.depositTxId]));
    const opening = rows.every((row) => row.date === current.startDate && row.toHoldingId === holding.id);
    if (!opening && (input.fundingLots !== undefined || updated.startDate !== current.startDate)) {
      // A legacy deposit was untracked until assignment. Its start can still move up to that day.
      if (input.fundingLots !== undefined || rows.some((row) => row.date < updated.startDate ||
        row.date === current.startDate)) {
        conflict('The new opening would change existing reservation movements.');
      }
    }
    if (!opening && updated.amount === current.amount) return;
    if (!opening) {
      // After a later assignment, correct the current assignment without undoing a prior purpose change.
      const assignment = rows.filter((row) => row.toHoldingId === holding.id);
      const fresh = assignment.filter((row) => row.kind === 'contribution');
      const delta = updated.amount - current.amount;
      const amount = fresh.reduce((total, row) => total + row.amount, delta);
      if (amount < 0) {
        conflict('The corrected principal is smaller than the lots carried into this reservation.');
      }
      const date = (fresh[0] ?? assignment[0])?.date ?? assignmentDate;
      this.reverseRows(fresh, date);
      this.addOrigin(holding, 'contribution', amount, date, current.depositTxId);
      return;
    }

    const recorded = rows.filter((row) => row.originMovementId !== null);
    if (
      input.fundingLots === undefined &&
      updated.startDate === current.startDate &&
      (!outsidePayer || recorded.length === 0)
    ) {
      const moves = recorded.reduce((sum, row) => sum + row.amount, 0);
      if (updated.amount >= moves) {
        this.reverseRows(rows.filter((row) => row.kind === 'contribution'), current.startDate);
        this.addOrigin(holding, 'contribution', updated.amount - moves, updated.startDate, current.depositTxId);
        return;
      }
    }
    this.reverseRows(rows, current.startDate);
    if (outsidePayer) {
      this.open(updated, purpose, input.fundingLots ?? [], updated.startDate, true);
      return;
    }
    let remaining = updated.amount;
    const funding = input.fundingLots ?? recorded.flatMap((row) => {
      const amount = Math.min(row.amount, remaining);
      remaining -= amount;
      return amount > 0 ? [{ lotId: row.originMovementId!, amount }] : [];
    });
    this.open(updated, purpose, funding);
  }

  close(d: DepositRow, date: string, principalTxId: string, interestTxId: string | null, interest: number) {
    const depositHoldings = this.holdings.filter((row) => row.depositId === d.id);
    if (depositHoldings.length === 0) return;
    const principalByPurpose = new Map<string | null, number>();
    for (const lot of this.state(date).lots) {
      if (lot.location.depositId !== d.id) continue;
      const purpose = lot.location.purposeId;
      principalByPurpose.set(purpose, (principalByPurpose.get(purpose) ?? 0) + lot.amount);
    }
    const principal = [...principalByPurpose.values()].reduce((total, amount) => total + amount, 0);
    if (principal > d.amount || principalByPurpose.size > 1) {
      conflict('The return would conflict with the deposit’s reservation history.');
    }
    const currentPurpose = principalByPurpose.keys().next().value;
    const historicalHolding = depositHoldings.find((row) => row.reservationId === currentPurpose);
    if (historicalHolding) {
      // The whole locked holding returns. Replay carries its individual origins in a single move.
      this.append({
        kind: 'move', amount: principal, date, transactionId: principalTxId,
        fromHoldingId: historicalHolding.id, toHoldingId: this.cash(d.walletId, historicalHolding.reservationId).id,
        reservationId: historicalHolding.reservationId,
        originMovementId: null, reversesMovementId: null,
      });
    }

    const later = this.unreversedMovements(new Set([d.depositTxId])).filter((row) => row.date > date);
    const assignments = this.rebindLaterAssignments(d, date, depositHoldings, later);
    if (interestTxId) {
      if (currentPurpose) assignments.unshift({ cash: this.cash(d.walletId, currentPurpose), date });
      const first = assignments.findIndex(({ cash }) => cash.reservationId !== null);
      if (first !== -1) {
        const initial = assignments[first]!;
        this.addOrigin(initial.cash, 'earnings', interest, initial.date, interestTxId);
        const lotId = this.nextMovements.at(-1)!.id;
        let holding = initial.cash;
        for (const next of assignments.slice(first + 1)) {
          if (next.cash.id === holding.id) continue;
          this.move('move', holding, next.cash, next.date, [{ lotId, amount: interest }], interestTxId);
          holding = next.cash;
        }
      }
    }
    let state;
    try {
      state = this.state();
    } catch (err) {
      if (assignments.length === 0) throw err;
      conflict('The return date would change reservation funds that were already used.');
    }
    if (state.lots.some((lot) => lot.location.depositId === d.id)) {
      conflict('The return date would leave later reservation movements locked.');
    }
  }

  private rebindLaterAssignments(d: DepositRow, date: string, holdings: ReservationHolding[], active: Movement[]) {
    const byId = new Map(holdings.map((holding) => [holding.id, holding]));
    const activeIds = new Set(active.map((row) => row.id));
    const assignments: { cash: ReservationHolding; date: string }[] = [];
    // Preserve movement IDs, dates and selected lots. The later assignments now apply to cash
    // because the bank had already returned the principal on their effective dates.
    this.movements.forEach((row, index) => {
      if (row.date <= date) return;
      const from = row.fromHoldingId ? byId.get(row.fromHoldingId) : undefined;
      const to = row.toHoldingId ? byId.get(row.toHoldingId) : undefined;
      if (!from && !to) return;
      if (row.transactionId !== d.depositTxId || !to || (!from && row.kind !== 'contribution')) {
        conflict('The return date would change cash funding or spending that depends on the deposit.');
      }
      const cash = this.cash(d.walletId, to.reservationId);
      const binding = {
        fromHoldingId: from ? this.cash(d.walletId, from.reservationId).id : null,
        toHoldingId: cash.id,
      };
      const rebound = { ...row, ...binding };
      this.movements[index] = rebound;
      const pending = this.nextMovements.findIndex((next) => next.id === row.id);
      if (pending < 0) this.cashRebindings.set(row.id, binding);
      else this.nextMovements[pending] = rebound;
      if (activeIds.has(row.id)) assignments.push({ cash, date: row.date });
    });
    return assignments.sort((a, b) => a.date.localeCompare(b.date));
  }

  remove(d: DepositRow, txIds: string[]) {
    const rows = this.unreversedMovements(new Set(txIds));
    if (rows.length === 0) return;
    const lastDate = rows.reduce((latest, row) => row.date > latest ? row.date : latest, d.startDate);
    this.reverseRows(rows, lastDate, true);
    try {
      this.state();
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 409) throw err;
      conflict('The deposit cannot be deleted because its reservation funds were already used.');
    }
  }

  private unreversedMovements(txIds: ReadonlySet<string>) {
    const reversed = new Set(this.movements.map((row) => row.reversesMovementId));
    return this.movements.filter((row) => row.transactionId && txIds.has(row.transactionId) &&
      row.kind !== 'reversal' && !reversed.has(row.id));
  }

  private reverseRows(rows: typeof this.movements, date: string, detach = false) {
    for (const row of [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.sequence - a.sequence)) {
      this.append({
        kind: 'reversal', amount: row.amount, reservationId: row.reservationId, date,
        fromHoldingId: null, toHoldingId: null, originMovementId: null, reversesMovementId: row.id,
        transactionId: detach ? null : row.transactionId,
      });
    }
  }

  spendFromCashWallet(cashWalletId: string, amount: number, date: string, outLegId: string) {
    const released = this.holdings.find(
      (row) => row.kind === 'cash' && row.walletId === cashWalletId && row.reservationId === null && row.releasedAt === null,
    );
    if (!released) return;
    const free = this.select(released, date, amount);
    if (free.selected.length > 0) {
      this.move('spend', released, null, date, free.selected, outLegId);
    }
  }

  reverseCashWalletSpend(outLegId: string, detach = false) {
    this.reverse(new Set([outLegId]), detach);
  }

  availableCash(walletId: string): number {
    const wallet = this.wallets.get(walletId);
    if (!wallet) return 0;
    return reservationTotalsForWallet(wallet, this.state()).availableMinor;
  }

  checkCash(delta: number, walletId = this.walletId) {
    const wallet = this.wallets.get(walletId);
    if (!wallet) return;
    const totals = reservationTotalsForWallet(wallet, this.state());
    if (totals.reservedMinor > 0 && totals.availableMinor + delta < 0) {
      conflict('Insufficient freely spendable cash for this deposit.');
    }
  }

  statements(db: Db, deleted?: { id: string; txIds: string[] }, extraDetachTxIds: string[] = []) {
    const detachTxIds = [...(deleted?.txIds ?? []), ...extraDetachTxIds];
    const items = this.items(db, detachTxIds);
    for (const [id, binding] of this.cashRebindings) {
      items.push(db.update(personalReservationMovements).set(binding)
        .where(and(eq(personalReservationMovements.userId, this.ownerId), eq(personalReservationMovements.id, id))));
    }
    if (deleted) {
      if (this.holdings.some((holding) => holding.depositId === deleted.id)) {
        items.push(db.update(personalReservationHoldings).set({ depositId: null, releasedAt: this.writtenAt })
          .where(and(eq(personalReservationHoldings.userId, this.ownerId),
            eq(personalReservationHoldings.depositId, deleted.id))));
      }
    } else if (this.retireIds.size) {
      items.unshift(db.update(personalReservationHoldings).set({ releasedAt: this.writtenAt })
        .where(and(eq(personalReservationHoldings.userId, this.ownerId),
          inArray(personalReservationHoldings.id, [...this.retireIds]))));
    }
    return items;
  }
}

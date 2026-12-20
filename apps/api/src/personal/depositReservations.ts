import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '@cc/api-db/client';
import { personalReservationHoldings } from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import type { ReservationHolding, ReservationLotSelection, TermDepositInput } from '@cc/core';
import { loadReservationLedger, ReservationWritePlan, reservationTotalsForWallet } from './reservations';
import type { DepositRow } from './termDeposits';

export async function loadDepositReservations(db: Db, userId: string, walletId: string, now: string) {
  const ledger = await loadReservationLedger(db, userId, [walletId]);
  return new DepositReservations(ledger, userId, walletId, now);
}

function conflict(message: string): never {
  throw new ApiError('CONFLICT', 409, message);
}

export class DepositReservations extends ReservationWritePlan {
  private readonly retireIds = new Set<string>();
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

  open(d: DepositRow, reservationId: string | null, fundingLots: readonly ReservationLotSelection[] = [], date = d.startDate) {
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

  correct(current: DepositRow, updated: DepositRow, input: TermDepositInput, assignmentDate: string) {
    const holding = this.activeHolding(current.id);
    const purpose = holding?.reservationId ?? null;
    if (!holding) {
      if (input.fundingLots?.length) this.open(updated, input.reservationId ?? null, input.fundingLots, assignmentDate);
      return;
    }
    const reversed = new Set(this.movements.map((row) => row.reversesMovementId));
    const rows = this.movements.filter((row) => row.transactionId === current.depositTxId &&
      row.kind !== 'reversal' && !reversed.has(row.id));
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
      const fresh = assignment.find((row) => row.kind === 'contribution');
      const delta = updated.amount - current.amount;
      if (!fresh || fresh.amount + delta < 0) conflict('The new principal would change cash already carried between purposes.');
      this.reverseRows([fresh], fresh.date);
      this.addOrigin(holding, 'contribution', fresh.amount + delta, fresh.date, current.depositTxId);
      return;
    }

    const recorded = rows.filter((row) => row.originMovementId !== null);
    if (input.fundingLots === undefined && updated.startDate === current.startDate) {
      const moves = recorded.reduce((sum, row) => sum + row.amount, 0);
      if (updated.amount >= moves) {
        this.reverseRows(rows.filter((row) => row.kind === 'contribution'), current.startDate);
        this.addOrigin(holding, 'contribution', updated.amount - moves, updated.startDate, current.depositTxId);
        return;
      }
    }
    this.reverseRows(rows, current.startDate);
    let remaining = updated.amount;
    const funding = input.fundingLots ?? recorded.flatMap((row) => {
      const amount = Math.min(row.amount, remaining);
      remaining -= amount;
      return amount > 0 ? [{ lotId: row.originMovementId!, amount }] : [];
    });
    this.open(updated, purpose, funding);
  }

  close(d: DepositRow, date: string, principalTxId: string, interestTxId: string | null, interest: number) {
    const holding = this.activeHolding(d.id);
    if (!holding) return;
    const locked = this.select(holding, date, d.amount);
    if (holding.reservationId !== null && locked.remaining) {
      conflict('The return date is before the deposit was assigned to its current reservation.');
    }
    const cash = this.cash(d.walletId, holding.reservationId);
    const trackedPrincipal = d.amount - locked.remaining;
    if (trackedPrincipal > 0) {
      // The whole locked holding returns. Replay carries its individual origins in a single move.
      this.append({
        kind: 'move', amount: trackedPrincipal, date, transactionId: principalTxId,
        fromHoldingId: holding.id, toHoldingId: cash.id, reservationId: holding.reservationId,
        originMovementId: null, reversesMovementId: null,
      });
    }
    if (interestTxId) this.addOrigin(cash, 'earnings', interest, date, interestTxId);
    if (this.state().lots.some((lot) => lot.location.depositId === d.id)) {
      conflict('The return date would leave later reservation movements locked.');
    }
  }

  remove(d: DepositRow, txIds: string[]) {
    const reversed = new Set(this.movements.map((row) => row.reversesMovementId));
    const rows = this.movements.filter((row) => row.transactionId && txIds.includes(row.transactionId) &&
      row.kind !== 'reversal' && !reversed.has(row.id));
    const lastDate = rows.reduce((latest, row) => row.date > latest ? row.date : latest, d.startDate);
    this.reverseRows(rows, lastDate, true);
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

  checkCash(delta: number, walletId = this.walletId) {
    const wallet = this.wallets.get(walletId);
    if (!wallet) return;
    const totals = reservationTotalsForWallet(wallet, this.state());
    if (totals.reservedMinor > 0 && totals.availableMinor + delta < 0) {
      conflict('Insufficient freely spendable cash for this deposit.');
    }
  }

  statements(db: Db, deleted?: { id: string; txIds: string[] }) {
    const items = this.items(db, deleted?.txIds);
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

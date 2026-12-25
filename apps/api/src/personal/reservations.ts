import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { Hono } from 'hono';
import { requirePersonal } from '@cc/api-auth/personal';
import { getSessionUser } from '@cc/api-auth/session';
import { getDb, type Db } from '@cc/api-db/client';
import type { AppBindings } from '@cc/api-db/env';
import { commitPersonalWrite } from '@cc/api-db/personalSync';
import {
  personalReservationHoldings,
  personalReservationMovements,
  personalReservations,
  personalSyncState,
  personalTermDeposits,
  personalWallets,
  personalWriteReceipts,
} from '@cc/api-db/schema';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId, nowIso, sha256Hex } from '@cc/api-util/ids';
import { adaptReservationMovement, replayReservations } from '@cc/api-domain';
import {
  type EntryReservationInput,
  type EntryView,
  type ReservationFunding,
  type ReservationHolding,
  type ReservationLotSelection,
  type WalletReservationTotals,
} from '@cc/core';
import {
  type Movement,
  type Reservation,
  type ReservationCommand,
  type ReservationMovementResponse,
  type ReservationResponse,
  type ReservationsResponse,
} from '@cc/core-loans';
import { name1to40, parseJson, requireDate } from './validate';

type WriteItem = BatchItem<'sqlite'>;
const endOfLedger = '9999-12-31';
const versionGuardError = 'NOT NULL constraint failed: personal_sync_state.version';

function conflict(message = 'Cash or reservations changed. Refresh and try again.'): ApiError {
  return new ApiError('CONFLICT', 409, message);
}

export async function commitReservationAwareWrite(
  db: Db, userId: string, build: (v: SQL) => WriteItem[],
): Promise<void> {
  try {
    await commitPersonalWrite(db, userId, build);
  } catch (err) {
    if (
      isDbError(err, versionGuardError) ||
      isDbError(err, 'NOT NULL constraint failed: personal_sync_deletions.version') ||
      isDbError(err, 'NOT NULL constraint failed: personal_transactions.sync_version')
    ) {
      throw conflict();
    }
    throw err;
  }
}

export function hasReservationMovements(userId: string): SQL<number> {
  return sql<number>`EXISTS (SELECT 1 FROM personal_reservation_movements WHERE user_id = ${userId})`;
}

export function walletReservedCash(walletId: SQL, userId: string): SQL<number> {
  return sql<number>`coalesce((
    SELECT sum(
      CASE WHEN m.to_holding_id = h.id THEN m.amount ELSE 0 END -
      CASE WHEN m.from_holding_id = h.id THEN m.amount ELSE 0 END
    )
    FROM personal_reservation_holdings h
    JOIN personal_reservation_movements m ON m.user_id = h.user_id AND (m.from_holding_id = h.id OR m.to_holding_id = h.id)
    WHERE h.user_id = ${userId} AND h.wallet_id = ${walletId} AND h.kind = 'cash' AND h.reservation_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM personal_reservation_movements reversal
        WHERE reversal.user_id = h.user_id AND reversal.reverses_movement_id = m.id
      )
  ), 0)`;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
  return value as Record<string, unknown>;
}

function id(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 128) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return value;
}

function integer(value: unknown, field: string, min = 1): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return value;
}

function list<T>(value: unknown, parse: (item: unknown) => T): T[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 50) {
    throw new ApiError('VALIDATION', 422, 'Invalid reservation selections');
  }
  return value.map(parse);
}

function lotsFrom(value: unknown): ReservationLotSelection[] | undefined {
  return list(value, (item) => {
    const { lotId, amount } = object(item);
    return { lotId: id(lotId, 'lotId'), amount: integer(amount, 'lot amount') };
  });
}

export function parseEntryReservations(value: unknown, type: string): EntryReservationInput {
  const raw = object(value);
  const parse = (item: unknown): ReservationFunding => {
    const { reservationId, amount, lots } = object(item);
    return { reservationId: id(reservationId, 'reservationId'), amount: integer(amount, 'amount'), lots: lotsFrom(lots) };
  };
  const reservationReleases = list(raw.reservationReleases, parse);
  const reservationTransfers = list(raw.reservationTransfers, parse);
  if (
    (reservationReleases?.length && type !== 'expense') ||
    (reservationTransfers?.length && type !== 'transfer')
  ) throw new ApiError('VALIDATION', 422, 'Invalid reservation funding for this entry type');
  return { reservationReleases, reservationTransfers };
}

export async function loadEntryReservationFunding(
  db: Db, userId: string, transactionId: string,
): Promise<EntryReservationInput & Pick<EntryView, 'reservationPayments'>> {
  const rows = await db.select({
    kind: personalReservationMovements.kind,
    amount: personalReservationMovements.amount,
    reservationId: personalReservationMovements.reservationId,
    origin: personalReservationMovements.originMovementId,
  }).from(personalReservationMovements).where(and(
    eq(personalReservationMovements.userId, userId),
    eq(personalReservationMovements.transactionId, transactionId),
    sql`NOT EXISTS (
      SELECT 1 FROM personal_reservation_movements reverse
      WHERE reverse.user_id = ${userId} AND reverse.reverses_movement_id = personal_reservation_movements.id
    )`,
  )).orderBy(asc(personalReservationMovements.sequence));
  const releases = new Map<string, ReservationFunding & { lots: ReservationLotSelection[] }>();
  const transfers = new Map<string, ReservationFunding & { lots: ReservationLotSelection[] }>();
  const payments = new Map<string, ReservationFunding & { lots: ReservationLotSelection[] }>();
  for (const row of rows) {
    if (!row.reservationId || !row.origin) continue;
    const target = row.kind === 'release' ? releases : row.kind === 'move' ? transfers : row.kind === 'payment' ? payments : null;
    if (!target) continue;
    const funding = target.get(row.reservationId) ?? { reservationId: row.reservationId, amount: 0, lots: [] };
    funding.amount += row.amount;
    funding.lots.push({ lotId: row.origin, amount: row.amount });
    target.set(row.reservationId, funding);
  }
  return {
    ...(releases.size && { reservationReleases: [...releases.values()] }),
    ...(transfers.size && { reservationTransfers: [...transfers.values()] }),
    ...(payments.size && { reservationPayments: [...payments.values()] }),
  };
}

function parseMovement(value: unknown): ReservationCommand {
  const body = object(value);
  if (body.kind !== 'reserve' && body.kind !== 'release' && body.kind !== 'move') {
    throw new ApiError('VALIDATION', 422, 'Invalid cash movement kind');
  }
  const input = {
    requestId: id(body.requestId, 'requestId'),
    revision: body.revision === undefined ? undefined : integer(body.revision, 'revision', 0),
    walletId: id(body.walletId, 'walletId'),
    date: requireDate(body.date),
    amount: integer(body.amount, 'amount'),
    lots: lotsFrom(body.lots),
  };
  return body.kind === 'move'
    ? { ...input, kind: 'move', toReservationId: id(body.toReservationId, 'toReservationId') }
    : { ...input, kind: body.kind };
}

function walletCashExpression(): SQL<number> {
  return sql<number>`personal_wallets.start_amount + coalesce((
    SELECT sum(CASE WHEN t.type IN ('income', 'transfer_in', 'sell') THEN t.amount ELSE -t.amount END)
    FROM personal_transactions t
    WHERE t.user_id = personal_wallets.user_id AND t.wallet_id = personal_wallets.id
  ), 0)`;
}

function walletRows(db: Db, userId: string, walletIds?: string[]) {
  return db.select({
    id: personalWallets.id,
    currency: personalWallets.currency,
    startAmount: personalWallets.startAmount,
    liquid: walletCashExpression(),
  }).from(personalWallets).where(and(
    eq(personalWallets.userId, userId),
    walletIds ? inArray(personalWallets.id, walletIds) : undefined,
  ));
}

type WalletCash = Awaited<ReturnType<typeof walletRows>>[number];

export async function loadReservationLedger(db: Db, userId: string, walletIds?: string[]) {
  const [versions, holdings, movements, wallets] = await db.batch([
    db.select({ version: personalSyncState.version }).from(personalSyncState).where(eq(personalSyncState.userId, userId)),
    db.select().from(personalReservationHoldings).where(eq(personalReservationHoldings.userId, userId)),
    db.select().from(personalReservationMovements).where(eq(personalReservationMovements.userId, userId))
      .orderBy(asc(personalReservationMovements.sequence)),
    walletRows(db, userId, walletIds),
  ]);
  return {
    version: versions[0]?.version ?? 0,
    holdings,
    movements,
    wallets: new Map(wallets.map((wallet) => [wallet.id, wallet])),
  };
}

type Ledger = Awaited<ReturnType<typeof loadReservationLedger>>;

export async function reservationWriteVersion(db: Db, userId: string): Promise<number> {
  const row = await db.select({ version: personalSyncState.version }).from(personalSyncState)
    .where(eq(personalSyncState.userId, userId)).get();
  return row?.version ?? 0;
}

/** commitPersonalWrite has already incremented the version when this guard runs. */
function requireSnapshot(db: Db, userId: string, ledger: Ledger, checkWallets: boolean): WriteItem {
  const walletChanged = (checkWallets ? [...ledger.wallets.values()] : []).map((wallet) => sql`NOT EXISTS (
    SELECT 1 FROM personal_wallets WHERE user_id = ${userId} AND id = ${wallet.id}
      AND currency = ${wallet.currency} AND ${walletCashExpression()} = ${wallet.liquid}
  )`);
  return db.update(personalSyncState).set({ version: sql`NULL` }).where(and(
    eq(personalSyncState.userId, userId),
    sql`(${sql.join([sql`version <> ${ledger.version + 1}`, ...walletChanged], sql` OR `)})`,
  ));
}

function replay(ledger: Pick<Ledger, 'holdings' | 'movements'>, date = endOfLedger) {
  const holdings = new Map(ledger.holdings.map((holding) => [holding.id, holding]));
  return replayReservations(ledger.movements.map((movement) => adaptReservationMovement(movement, holdings)), date);
}

export class ReservationWritePlan {
  readonly holdings: ReservationHolding[];
  readonly movements: Movement[];
  private readonly nextHoldings: ReservationHolding[] = [];
  readonly nextMovements: Movement[] = [];
  private sequence: number;

  constructor(private readonly ledger: Ledger, private readonly userId: string, private readonly now: string) {
    this.holdings = [...ledger.holdings];
    this.movements = [...ledger.movements];
    this.sequence = this.movements.at(-1)?.sequence ?? 0;
  }

  cash(walletId: string, reservationId: string | null): ReservationHolding {
    return this.holding(walletId, reservationId, null);
  }

  holding(walletId: string, reservationId: string | null, depositId: string | null): ReservationHolding {
    const kind = depositId === null ? 'cash' : 'deposit';
    const existing = this.holdings.find((h) =>
      h.kind === kind && h.walletId === walletId && h.reservationId === reservationId &&
      h.depositId === depositId && h.releasedAt === null
    );
    if (existing) return existing;
    const holding: ReservationHolding = {
      id: newId(), userId: this.userId, walletId, reservationId, kind, depositId,
      releasedAt: null, createdAt: this.now,
    };
    this.holdings.push(holding);
    this.nextHoldings.push(holding);
    return holding;
  }

  append(row: Omit<Movement, 'id' | 'sequence' | 'userId' | 'createdAt'>): void {
    const movement = { ...row, id: newId(), userId: this.userId, sequence: ++this.sequence, createdAt: this.now };
    this.movements.push(movement);
    this.nextMovements.push(movement);
  }

  select(
    from: ReservationHolding, date: string, amount: number,
    explicit?: readonly ReservationLotSelection[], fill = explicit === undefined,
  ) {
    const { lots } = this.state(date);
    const available = lots.filter((lot) =>
      !lot.location.detachedDepositHoldingId && (lot.location.depositId ?? null) === from.depositId &&
      lot.location.walletId === from.walletId && lot.location.purposeId === from.reservationId
    );
    const order = new Map(this.movements.map((row) => [row.id, row.sequence]));
    available.sort((a, b) => a.originDate.localeCompare(b.originDate) || order.get(a.id)! - order.get(b.id)!);
    const selected = new Map<string, number>();
    let remaining = amount;
    for (const { lotId, amount: picked } of explicit ?? []) {
      if (picked > remaining || picked + (selected.get(lotId) ?? 0) > (available.find((lot) => lot.id === lotId)?.amount ?? 0)) {
        throw conflict('Selected reservation lots are no longer available.');
      }
      selected.set(lotId, picked + (selected.get(lotId) ?? 0));
      remaining -= picked;
    }
    if (fill) {
      for (const lot of available) {
        if (remaining === 0) break;
        const previous = selected.get(lot.id) ?? 0;
        const picked = Math.min(lot.amount - previous, remaining);
        if (picked === 0) continue;
        selected.set(lot.id, previous + picked);
        remaining -= picked;
      }
    }
    return { selected: Array.from(selected, ([lotId, amount]) => ({ lotId, amount })), remaining };
  }

  move(
    kind: 'move' | 'release' | 'spend' | 'payment', from: ReservationHolding, to: ReservationHolding | null,
    date: string, lots: readonly ReservationLotSelection[], transactionId: string | null,
  ): void {
    for (const { lotId, amount } of lots) {
      this.append({
        kind, date, amount, fromHoldingId: from.id, toHoldingId: to?.id ?? null,
        reservationId: to?.reservationId ?? from.reservationId, originMovementId: lotId,
        reversesMovementId: null, transactionId,
      });
    }
  }

  reverse(transactionIds: ReadonlySet<string>, detach: boolean): void {
    const reversed = new Set(this.movements.map((row) => row.reversesMovementId));
    const affected = this.movements.filter((row) =>
      row.transactionId && transactionIds.has(row.transactionId) && row.kind !== 'reversal' && !reversed.has(row.id)
    );
    for (const row of affected.reverse()) {
      this.append({
        kind: 'reversal', date: row.date, amount: row.amount, reservationId: row.reservationId,
        fromHoldingId: null, toHoldingId: null, originMovementId: null, reversesMovementId: row.id,
        transactionId: detach ? null : row.transactionId,
      });
    }
  }

  state(date?: string) {
    try {
      return replay(this, date);
    } catch (err) {
      if (this.nextMovements.length === 0) throw err;
      throw conflict('Reservation history would no longer balance.');
    }
  }

  items(db: Db, detachTransactionIds: string[] = []): WriteItem[] {
    this.state();
    const holdingPurposes = new Map(this.holdings.map((row) => [row.id, row.reservationId]));
    const byId = new Map(this.movements.map((row) => [row.id, row]));
    const changed = new Set<string>();
    for (const next of this.nextMovements) {
      const row = byId.get(next.reversesMovementId ?? next.id)!;
      for (const purpose of [
        row.reservationId, holdingPurposes.get(row.fromHoldingId ?? ''), holdingPurposes.get(row.toHoldingId ?? ''),
      ]) if (purpose) changed.add(purpose);
    }
    const statements: WriteItem[] = this.nextHoldings.map((row) => db.insert(personalReservationHoldings).values(row));
    for (const { sequence: _sequence, ...row } of this.nextMovements) {
      statements.push(db.insert(personalReservationMovements).values(row));
    }
    if (changed.size) {
      statements.push(db.update(personalReservations)
        .set({ revision: sql`${personalReservations.revision} + 1`, updatedAt: this.now })
        .where(and(eq(personalReservations.userId, this.userId), inArray(personalReservations.id, [...changed]))));
    }
    if (detachTransactionIds.length) {
      // The reversal retains the audit link to the original movement when its transaction is deleted.
      statements.push(db.update(personalReservationMovements).set({ transactionId: null })
        .where(and(eq(personalReservationMovements.userId, this.userId),
          inArray(personalReservationMovements.transactionId, detachTransactionIds))));
    }
    return statements;
  }

  guard(db: Db, checkWallets = false): WriteItem {
    return requireSnapshot(db, this.userId, this.ledger, checkWallets);
  }
}

export async function requireReservationPurpose(db: Db, userId: string, reservationId: string): Promise<Reservation> {
  const row = await db.select().from(personalReservations).where(and(
    eq(personalReservations.userId, userId), eq(personalReservations.id, reservationId),
  )).get();
  if (!row) throw new ApiError('NOT_FOUND', 404, 'Reservation not found');
  if (row.archivedAt !== null) throw conflict('Reservation is archived.');
  return row;
}

export function reservationTotalsForWallet(wallet: WalletCash, state: ReturnType<typeof replay>, lockedMinor = 0): WalletReservationTotals {
  const reservedMinor = state.lots.filter((lot) =>
    lot.location.walletId === wallet.id && lot.location.purposeId !== null &&
    !lot.location.depositId && !lot.location.detachedDepositHoldingId
  ).reduce((sum, lot) => sum + lot.amount, 0);
  return { walletId: wallet.id, liquidMinor: wallet.liquid, availableMinor: wallet.liquid - reservedMinor, reservedMinor, lockedMinor };
}

export async function loadWalletReservationTotals(db: Db, userId: string) {
  const [ledger, locked] = await Promise.all([
    loadReservationLedger(db, userId),
    db.select({
      walletId: personalTermDeposits.walletId,
      amount: sql<number>`sum(${personalTermDeposits.amount})`,
    }).from(personalTermDeposits).where(and(
      eq(personalTermDeposits.userId, userId), eq(personalTermDeposits.status, 'active'),
    )).groupBy(personalTermDeposits.walletId),
  ]);
  const byWallet = new Map(locked.map((row) => [row.walletId, row.amount]));
  const state = replay(ledger);
  return {
    lots: state.lots,
    wallets: [...ledger.wallets.values()].map((wallet) => reservationTotalsForWallet(wallet, state, byWallet.get(wallet.id))),
  };
}

/** Returns the guard in an array: a bare Drizzle statement is thenable, so awaiting this would run it outside the batch. */
export async function prepareWalletReservationUpdate(
  db: Db, userId: string, walletId: string,
  prior: { startAmount: number; currency: string },
  next: { startAmount: number; currency: string },
): Promise<WriteItem[]> {
  const ledger = await loadReservationLedger(db, userId, [walletId]);
  const wallet = ledger.wallets.get(walletId);
  if (!wallet || wallet.startAmount !== prior.startAmount || wallet.currency !== prior.currency) throw conflict();
  if (next.currency !== 'VND' && ledger.holdings.some((holding) => holding.walletId === walletId)) {
    throw conflict('A wallet with reservation history must stay in VND.');
  }
  const totals = reservationTotalsForWallet(wallet, replay(ledger));
  if (totals.reservedMinor > 0 && totals.availableMinor + next.startAmount - prior.startAmount < 0) {
    throw conflict('The new wallet balance would use reserved cash.');
  }
  return [requireSnapshot(db, userId, ledger, true)];
}

interface CashDelta {
  walletId: string;
  netDelta: number;
}

interface EntryCashDebit {
  walletId: string;
  toWalletId?: string;
  amount: number;
  transactionId: string;
  date: string;
  funding?: ReservationFunding[];
  loanPayment?: ReservationFunding;
}

interface EntryReservationWrite {
  deltas: CashDelta[];
  debit?: EntryCashDebit;
  reverseTransactionIds?: string[];
  deleteTransactions?: boolean;
  expectedVersion?: number;
}

const entryReservationBatch = Symbol('entryReservationBatch');
type BatchDb = Db & { [entryReservationBatch]?: EntryReservationBatch };

/**
 * Gives ordinary entry preparation a shared cash projection for one D1 batch.
 * The scoped DB inherits the same connection and keeps the plan local to this caller.
 */
export class EntryReservationBatch {
  readonly entriesDb: Db;
  private snapshot?: Ledger;
  private projected?: Ledger;
  private plan?: ReservationWritePlan;
  private readonly changedWalletIds = new Set<string>();
  private readonly detachTransactionIds = new Set<string>();

  constructor(
    private readonly db: Db, private readonly userId: string, private readonly now: string,
    private readonly walletIds?: string[],
  ) {
    this.entriesDb = Object.create(db, { [entryReservationBatch]: { value: this } }) as Db;
  }

  async prepare(input: EntryReservationWrite, deltas: ReadonlyMap<string, number>): Promise<void> {
    if (!this.projected || !this.plan) {
      const snapshot = await loadReservationLedger(this.db, this.userId, this.walletIds);
      this.snapshot = snapshot;
      this.projected = {
        ...snapshot,
        wallets: new Map([...snapshot.wallets].map(([id, wallet]) => [id, { ...wallet }])),
      };
      this.plan = new ReservationWritePlan(snapshot, this.userId, this.now);
    }
    await planEntryReservations(this.db, this.userId, this.projected, this.plan, input, deltas);
    if (input.deleteTransactions) {
      for (const id of input.reverseTransactionIds ?? []) {
        if (this.projected.movements.some((row) => row.transactionId === id)) this.detachTransactionIds.add(id);
      }
    }
    for (const [id, delta] of deltas) {
      const wallet = this.projected.wallets.get(id);
      if (!wallet) throw conflict();
      this.changedWalletIds.add(id);
      wallet.liquid += delta;
    }
  }

  statements() {
    if (!this.plan || !this.snapshot) return { before: [], after: [], reads: 0 };
    const detach = [...this.detachTransactionIds];
    const wallets = new Map([...this.snapshot.wallets].filter(([id]) => this.changedWalletIds.has(id)));
    return {
      before: [requireSnapshot(this.db, this.userId, { ...this.snapshot, wallets }, true)],
      after: this.plan.nextMovements.length || detach.length ? this.plan.items(this.db, detach) : [],
      reads: 4, // loadReservationLedger reads the version, holdings, movements and wallets.
    };
  }
}

export async function prepareEntryReservationWrite(
  db: Db, userId: string, now: string, input: EntryReservationWrite,
): Promise<{ before: WriteItem[]; after: WriteItem[] }> {
  const deltas = new Map<string, number>();
  for (const { walletId, netDelta } of input.deltas) {
    deltas.set(walletId, (deltas.get(walletId) ?? 0) + netDelta);
  }
  if (!deltas.size) return { before: [], after: [] };
  const batch = (db as BatchDb)[entryReservationBatch];
  if (batch) {
    await batch.prepare(input, deltas);
    return { before: [], after: [] };
  }
  const ledger = await loadReservationLedger(db, userId, [...deltas.keys()]);
  const plan = new ReservationWritePlan(ledger, userId, now);
  await planEntryReservations(db, userId, ledger, plan, input, deltas);
  const { reverseTransactionIds = [], deleteTransactions = false } = input;
  // Avoid creating empty tracking holdings for ordinary entries.
  if (plan.nextMovements.length === 0 && !deleteTransactions) {
    return { before: [...ledger.wallets.values()].some((wallet) => wallet.currency === 'VND') ? [plan.guard(db)] : [], after: [] };
  }
  const detach = deleteTransactions && ledger.movements.some((row) =>
    row.transactionId && reverseTransactionIds.includes(row.transactionId)
  ) ? reverseTransactionIds : [];
  return {
    before: [plan.guard(db)],
    after: plan.items(db, detach),
  };
}

async function planEntryReservations(
  db: Db, userId: string, ledger: Ledger, plan: ReservationWritePlan,
  input: EntryReservationWrite, deltas: ReadonlyMap<string, number>,
): Promise<void> {
  if (input.expectedVersion !== undefined && ledger.version !== input.expectedVersion) throw conflict();
  const { debit, reverseTransactionIds = [], deleteTransactions = false } = input;
  const funding = debit?.funding ?? [];
  const loanPayment = debit?.loanPayment;
  const confirmedFunding = funding.length > 0 || loanPayment !== undefined;
  const fromWallet = debit ? ledger.wallets.get(debit.walletId) : undefined;
  const toWallet = debit?.toWalletId ? ledger.wallets.get(debit.toWalletId) : undefined;
  if ((funding.length || loanPayment) && (fromWallet?.currency !== 'VND' || (toWallet && toWallet.currency !== 'VND'))) {
    throw new ApiError('VALIDATION', 422, 'Reservation funding requires VND wallets');
  }
  plan.reverse(new Set(reverseTransactionIds), deleteTransactions);

  if (debit && fromWallet?.currency === 'VND') {
    const { date, transactionId } = debit;
    const confirmed = funding.reduce((sum, part) => sum + part.amount, loanPayment?.amount ?? 0);
    if (confirmed > debit.amount) throw new ApiError('VALIDATION', 422, 'Reservation funding exceeds entry amount');
    const released = plan.cash(fromWallet.id, null);
    const free = plan.select(released, date, debit.amount - confirmed);
    if (free.selected.length) {
      if (toWallet?.currency === 'VND') {
        plan.move('move', released, plan.cash(toWallet.id, null), date, free.selected, transactionId);
      } else {
        plan.move('spend', released, null, date, free.selected, transactionId);
      }
    }
    for (const part of funding) {
      await requireReservationPurpose(db, userId, part.reservationId);
      const source = plan.cash(fromWallet.id, part.reservationId);
      const { selected, remaining } = plan.select(source, date, part.amount, part.lots);
      if (remaining) throw conflict('Insufficient selected reservation funds.');
      if (toWallet) {
        plan.move('move', source, plan.cash(toWallet.id, part.reservationId), date, selected, transactionId);
      } else {
        plan.move('release', source, released, date, selected, transactionId);
        plan.move('spend', released, null, date, selected, transactionId);
      }
    }
    if (loanPayment) {
      await requireReservationPurpose(db, userId, loanPayment.reservationId);
      const source = plan.cash(fromWallet.id, loanPayment.reservationId);
      const { selected, remaining } = plan.select(source, date, loanPayment.amount, loanPayment.lots);
      if (remaining) throw conflict('Insufficient selected reservation funds.');
      plan.move('payment', source, null, date, selected, transactionId);
    }
  }

  const state = plan.state();
  for (const [walletId, delta] of deltas) {
    const wallet = ledger.wallets.get(walletId);
    if (wallet?.currency !== 'VND') continue;
    const totals = reservationTotalsForWallet(wallet, state);
    const shortfall = -(totals.availableMinor + delta);
    if (shortfall > 0 && (totals.reservedMinor > 0 || (walletId === debit?.walletId && confirmedFunding))) {
      const byPurpose = new Map<string, number>();
      for (const { location, amount } of state.lots) {
        if (location.walletId !== walletId || location.depositId || location.detachedDepositHoldingId || location.purposeId === null) continue;
        byPurpose.set(location.purposeId, (byPurpose.get(location.purposeId) ?? 0) + amount);
      }
      throw new ApiError('CONFLICT', 409, 'Confirm how much cash to release or carry for each reservation.', {
        walletId, shortfall, reservations: [...byPurpose].map(([reservationId, amount]) => ({ reservationId, amount })),
      });
    }
  }
}

export interface ReservationWriteContext {
  db: Db;
  userId: string;
  reservationId: string;
  now: string;
}

export async function prepareReservationWrite(
  context: ReservationWriteContext, command: ReservationCommand,
): Promise<{ items: WriteItem[]; result: ReservationMovementResponse }> {
  const { db, userId, reservationId, now } = context;
  // Read the version before the purpose to keep the receipt's revision aligned with the write.
  const ledger = await loadReservationLedger(db, userId, [command.walletId]);
  const reservation = await requireReservationPurpose(db, userId, reservationId);
  if (command.revision !== undefined && reservation.revision !== command.revision) throw conflict();
  const wallet = ledger.wallets.get(command.walletId);
  if (!wallet) throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
  if (wallet.currency !== 'VND') throw new ApiError('VALIDATION', 422, 'Reservations require a VND wallet');
  const plan = new ReservationWritePlan(ledger, userId, now);
  const purpose = plan.cash(wallet.id, reservationId);
  if (command.kind === 'reserve') {
    const released = plan.cash(wallet.id, null);
    const { selected, remaining } = plan.select(released, command.date, command.amount, command.lots, true);
    plan.move('move', released, purpose, command.date, selected, null);
    if (remaining) {
      plan.append({
        kind: 'contribution', date: command.date, amount: remaining, reservationId,
        fromHoldingId: null, toHoldingId: purpose.id, originMovementId: null, reversesMovementId: null, transactionId: null,
      });
    }
    if (reservationTotalsForWallet(wallet, plan.state()).availableMinor < 0) throw conflict('Insufficient available cash.');
  } else {
    const destinationId = command.kind === 'move' ? command.toReservationId : null;
    if (destinationId === reservationId) throw new ApiError('VALIDATION', 422, 'Choose a different destination purpose');
    if (destinationId) await requireReservationPurpose(db, userId, destinationId);
    const destination = plan.cash(wallet.id, destinationId);
    const { selected, remaining } = plan.select(purpose, command.date, command.amount, command.lots);
    if (remaining) throw conflict('Insufficient selected reservation funds.');
    plan.move(command.kind, purpose, destination, command.date, selected, null);
  }
  return {
    items: [plan.guard(db, true), ...plan.items(db)],
    result: {
      reservation: { ...reservation, revision: reservation.revision + 1, updatedAt: now },
      movements: plan.nextMovements.map(({ sequence: _sequence, ...row }) => row),
    },
  };
}

export async function commitWithReservationReceipt<T>(
  db: Db, userId: string, requestId: string, fingerprint: string, now: string,
  prepare: () => Promise<{ items: WriteItem[]; result: T }>,
): Promise<T> {
  const receipt = async (): Promise<T | undefined> => {
    const row = await db.select().from(personalWriteReceipts).where(and(
      eq(personalWriteReceipts.userId, userId), eq(personalWriteReceipts.requestId, requestId),
    )).get();
    if (!row) return undefined;
    if (row.fingerprint !== fingerprint) throw conflict('Request ID was already used for a different write.');
    return JSON.parse(row.resultJson) as T;
  };
  const prior = await receipt();
  if (prior !== undefined) return prior;
  try {
    const { items, result } = await prepare();
    await commitReservationAwareWrite(db, userId, () => [
      db.insert(personalWriteReceipts).values({ userId, requestId, fingerprint, resultJson: JSON.stringify(result), createdAt: now }),
      ...items,
    ]);
    return result;
  } catch (err) {
    const replayed = await receipt();
    if (replayed !== undefined) return replayed;
    throw err;
  }
}

export function reservationRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/personal/reservations', requirePersonal, async (c) => {
    const { id: userId } = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const [reservations, totals] = await Promise.all([
      db.select().from(personalReservations).where(eq(personalReservations.userId, userId))
        .orderBy(asc(personalReservations.createdAt), asc(personalReservations.id)),
      loadWalletReservationTotals(db, userId),
    ]);
    return c.json<ReservationsResponse>({ reservations, ...totals }, 200);
  });

  app.post('/me/personal/reservations', requirePersonal, async (c) => {
    const { id: userId } = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const body = object(await parseJson(c));
    const name = name1to40(body.name);
    const requestId = id(body.requestId, 'requestId');
    const fingerprint = await sha256Hex(JSON.stringify(['create-reservation', name]));
    const now = nowIso();
    const result = await commitWithReservationReceipt<ReservationResponse>(db, userId, requestId, fingerprint, now, async () => {
      const reservation: Reservation = { id: newId(), userId, name, revision: 0, archivedAt: null, createdAt: now, updatedAt: now };
      return { items: [db.insert(personalReservations).values(reservation)], result: { reservation } };
    });
    return c.json(result, 201);
  });

  app.post('/me/personal/reservations/:id/movements', requirePersonal, async (c) => {
    const { id: userId } = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const reservationId = c.req.param('id');
    const command = parseMovement(await parseJson(c));
    const { requestId, ...payload } = command;
    const fingerprint = await sha256Hex(JSON.stringify(['cash-movement', reservationId, payload]));
    const now = nowIso();
    const result = await commitWithReservationReceipt(db, userId, requestId, fingerprint, now, () =>
      prepareReservationWrite({ db, userId, reservationId, now }, command)
    );
    return c.json(result, 200);
  });

  return app;
}

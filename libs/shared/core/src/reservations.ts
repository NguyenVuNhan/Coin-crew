import type { Movement, ReservationHolding } from './reservationTypes';

export interface ReservationLocation {
  readonly walletId: string;
  /** Liquid cash has neither deposit identifier. */
  readonly depositId?: string | null;
  /** Keeps the history of a closed deposit distinct after its deposit row is removed. */
  readonly detachedDepositHoldingId?: string;
  /** A null purpose identifies previously released funds. */
  readonly purposeId: string | null;
}

export interface ReservationLotSelection {
  readonly lotId: string;
  readonly amount: number;
}

export interface ReservationLot {
  readonly id: string;
  readonly originDate: string;
  readonly kind: 'principal' | 'earnings';
  readonly location: ReservationLocation;
  readonly amount: number;
}

interface MovementOrder {
  readonly id: string;
  readonly date: string;
  readonly sequence: number;
}

type ReservedLocation = ReservationLocation & { readonly purposeId: string };
type ReleasedLocation = ReservationLocation & { readonly purposeId: null };

interface SelectedAmount {
  readonly amount: number;
  readonly lots?: readonly ReservationLotSelection[];
}

export type ReservationMovement = MovementOrder & (
  // Reserve released funds before crediting the fresh remainder. The default
  // source is liquid cash. Provide a deposit source when assigning it again.
  | (SelectedAmount & {
      readonly kind: 'reserve';
      readonly to: ReservedLocation;
      readonly from?: ReleasedLocation;
    })
  // A stored contribution already has its fresh amount resolved at write time.
  | { readonly kind: 'contribute'; readonly to: ReservedLocation; readonly amount: number }
  | { readonly kind: 'earn'; readonly to: ReservedLocation; readonly amount: number }
  | (SelectedAmount & {
      readonly kind: 'move';
      readonly from: ReservationLocation;
      readonly to: ReservationLocation;
    })
  // For unrelated spending, release the confirmed funding first, then spend
  // the released lots. Spending directly from a purpose preserves its credit.
  | (SelectedAmount & { readonly kind: 'spend'; readonly from: ReservationLocation })
  | { readonly kind: 'reverse'; readonly reversesId: string }
);

export interface ReservationState {
  /** Includes released lots so that their origin survives until they are spent. */
  readonly lots: readonly ReservationLot[];
  readonly contributionsByMonth: ReadonlyMap<string, ReadonlyMap<string, number>>;
}

interface Holding {
  amount: number;
  lots: Map<string, ReservationLot>;
}

type Inventory = Map<string, Holding>;

interface CreditChange {
  month: string;
  purposeId: string;
  amount: number;
}

interface MovementEffect {
  lots: ReservationLot[];
  credits: CreditChange[];
}

function locationKey(location: ReservationLocation): string {
  return JSON.stringify([
    location.walletId,
    location.depositId ?? null,
    location.detachedDepositHoldingId ?? null,
    location.purposeId,
  ]);
}

/** Resolve a stored movement against its historical holdings, including closed holdings. */
export function adaptReservationMovement(
  row: Movement,
  holdings: ReadonlyMap<string, ReservationHolding>,
): ReservationMovement {
  const resolve = (id: string | null): ReservationLocation | null => {
    if (id === null) return null;
    const holding = holdings.get(id);
    if (!holding || holding.id !== id || holding.userId !== row.userId) {
      throw new Error(`Unknown reservation holding: ${id}`);
    }
    const location = { walletId: holding.walletId, purposeId: holding.reservationId };
    if (holding.kind === 'cash') return location;
    return holding.depositId === null
      ? { ...location, detachedDepositHoldingId: holding.id }
      : { ...location, depositId: holding.depositId };
  };

  const from = resolve(row.fromHoldingId);
  const to = resolve(row.toHoldingId);
  const order = { id: row.id, date: row.date, sequence: row.sequence };
  const amount = row.amount;
  const lots = row.originMovementId === null ? undefined : [{ lotId: row.originMovementId, amount }];

  switch (row.kind) {
    case 'contribution':
    case 'earnings':
      if (!from && to && to.purposeId !== null && !lots) {
        return {
          ...order,
          amount,
          kind: row.kind === 'contribution' ? 'contribute' : 'earn',
          to: { ...to, purposeId: to.purposeId },
        };
      }
      break;
    case 'release':
      if (from && from.purposeId !== null && to && to.purposeId === null) {
        return { ...order, amount, lots, kind: 'move', from, to };
      }
      break;
    case 'move':
      if (from && to) return { ...order, amount, lots, kind: 'move', from, to };
      break;
    case 'payment':
    case 'spend':
      // A payment uses its purpose directly. An unrelated spend follows a release.
      if (from && !to && (from.purposeId !== null) === (row.kind === 'payment')) {
        return { ...order, amount, lots, kind: 'spend', from };
      }
      break;
    case 'reversal':
      if (row.reversesMovementId !== null) return { ...order, kind: 'reverse', reversesId: row.reversesMovementId };
      break;
  }
  throw new Error(`Invalid ${row.kind} reservation movement: ${row.id}`);
}

function validateDate(date: string): void {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || Number.isNaN(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new Error(`Invalid reservation date: ${date}`);
  }
}

function validateAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('Reservation amount must be a positive safe integer');
  }
}

function checkedBalance(amount: number): number {
  if (!Number.isSafeInteger(amount)) throw new Error('Reservation balance exceeds the safe integer range');
  if (amount < 0) throw new Error('Insufficient reservation balance');
  return amount;
}

function applyEffect(
  inventory: Inventory,
  contributions: Map<string, Map<string, number>>,
  effect: MovementEffect,
): void {
  for (const lot of effect.lots) {
    const key = locationKey(lot.location);
    let holding = inventory.get(key);
    if (!holding) {
      holding = { amount: 0, lots: new Map() };
      inventory.set(key, holding);
    }
    const amount = checkedBalance((holding.lots.get(lot.id)?.amount ?? 0) + lot.amount);
    holding.amount = checkedBalance(holding.amount + lot.amount);
    if (amount === 0) holding.lots.delete(lot.id);
    else holding.lots.set(lot.id, { ...lot, amount });
    if (holding.amount === 0) inventory.delete(key);
  }

  for (const credit of effect.credits) {
    let month = contributions.get(credit.month);
    if (!month) {
      month = new Map();
      contributions.set(credit.month, month);
    }
    const amount = checkedBalance((month.get(credit.purposeId) ?? 0) + credit.amount);
    if (amount === 0) month.delete(credit.purposeId);
    else month.set(credit.purposeId, amount);
    if (month.size === 0) contributions.delete(credit.month);
  }
}

function fundingLots(
  inventory: Inventory,
  from: ReservationLocation,
  movement: Extract<ReservationMovement, { kind: 'reserve' | 'move' | 'spend' }>,
  compareOrigins: (a: ReservationLot, b: ReservationLot) => number,
): { lots: ReservationLot[]; remainder: number } {
  const available = inventory.get(locationKey(from))?.lots;
  const selected = new Map<string, ReservationLot>();
  let remainder = movement.amount;

  for (const choice of movement.lots ?? []) {
    validateAmount(choice.amount);
    if (choice.amount > remainder) throw new Error('Selected lots exceed reservation amount');
    const lot = available?.get(choice.lotId);
    const amount = (selected.get(choice.lotId)?.amount ?? 0) + choice.amount;
    if (!lot || lot.amount < amount) throw new Error(`Insufficient funds in reservation lot: ${choice.lotId}`);
    selected.set(choice.lotId, { ...lot, amount });
    remainder -= choice.amount;
  }

  if (remainder > 0 && (movement.kind === 'reserve' || !movement.lots)) {
    for (const lot of [...(available?.values() ?? [])].sort(compareOrigins)) {
      const taken = selected.get(lot.id)?.amount ?? 0;
      const amount = Math.min(lot.amount - taken, remainder);
      if (amount === 0) continue;
      selected.set(lot.id, { ...lot, amount: taken + amount });
      remainder -= amount;
      if (remainder === 0) break;
    }
  }
  return { lots: [...selected.values()], remainder };
}

function effectForMovement(
  inventory: Inventory,
  movement: Exclude<ReservationMovement, { kind: 'reverse' }>,
  compareOrigins: (a: ReservationLot, b: ReservationLot) => number,
): MovementEffect {
  validateAmount(movement.amount);
  const month = movement.date.slice(0, 7);
  const effect: MovementEffect = { lots: [], credits: [] };

  if (movement.kind === 'earn' || movement.kind === 'contribute') {
    const kind = movement.kind === 'earn' ? 'earnings' : 'principal';
    effect.lots.push({
      id: movement.id,
      originDate: movement.date,
      kind,
      location: { ...movement.to },
      amount: movement.amount,
    });
    if (kind === 'principal') {
      effect.credits.push({ month, purposeId: movement.to.purposeId, amount: movement.amount });
    }
    return effect;
  }

  const from = movement.kind === 'reserve'
    ? movement.from ?? { walletId: movement.to.walletId, purposeId: null }
    : movement.from;
  const { lots, remainder } = fundingLots(inventory, from, movement, compareOrigins);
  if (remainder > 0 && movement.kind !== 'reserve') throw new Error('Insufficient reservation funds');

  for (const lot of lots) {
    effect.lots.push({ ...lot, amount: -lot.amount });
    if (movement.kind === 'spend') continue;
    effect.lots.push({ ...lot, location: { ...movement.to } });

    const source = from.purposeId;
    const destination = movement.to.purposeId;
    if (source === destination || lot.kind !== 'principal' || lot.originDate.slice(0, 7) !== month) continue;
    if (source !== null) effect.credits.push({ month, purposeId: source, amount: -lot.amount });
    if (destination !== null) effect.credits.push({ month, purposeId: destination, amount: lot.amount });
  }

  if (movement.kind === 'reserve' && remainder > 0) {
    effect.lots.push({
      id: movement.id,
      originDate: movement.date,
      kind: 'principal',
      location: { ...movement.to },
      amount: remainder,
    });
    effect.credits.push({ month, purposeId: movement.to.purposeId, amount: remainder });
  }
  return effect;
}

/** Replays an owner-scoped ledger through the end of the given local date. */
export function replayReservations(rows: readonly ReservationMovement[], asOf: string): ReservationState {
  validateDate(asOf);
  const ordered = rows.filter(row => {
    validateDate(row.date);
    if (!Number.isSafeInteger(row.sequence) || row.sequence < 0) {
      throw new Error('Invalid reservation movement sequence');
    }
    return row.date <= asOf;
  }).sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.sequence !== b.sequence) return a.sequence - b.sequence;
    return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
  });
  const order = new Map(ordered.map((row, index) => [row.id, index]));
  const compareOrigins = (a: ReservationLot, b: ReservationLot) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
  const inventory: Inventory = new Map();
  const contributions = new Map<string, Map<string, number>>();
  const effects = new Map<string, MovementEffect>();
  const reversed = new Set<string>();
  const seen = new Set<string>();

  for (const movement of ordered) {
    if (seen.has(movement.id)) throw new Error(`Duplicate reservation movement: ${movement.id}`);
    seen.add(movement.id);
    if (movement.kind === 'reverse') {
      if (reversed.has(movement.reversesId)) {
        throw new Error(`Reservation movement already reversed: ${movement.reversesId}`);
      }
      const original = effects.get(movement.reversesId);
      if (!original) throw new Error(`Unknown reversible reservation movement: ${movement.reversesId}`);
      // Restore the exact lots and the credit entries belonging to the original
      // movement, even if the reversal is recorded in a later month.
      applyEffect(inventory, contributions, {
        lots: original.lots.slice().reverse().map(lot => ({ ...lot, amount: -lot.amount })),
        credits: original.credits.slice().reverse().map(credit => ({ ...credit, amount: -credit.amount })),
      });
      reversed.add(movement.reversesId);
    } else {
      const effect = effectForMovement(inventory, movement, compareOrigins);
      applyEffect(inventory, contributions, effect);
      effects.set(movement.id, effect);
    }
  }

  const lots = [...inventory.values()].flatMap(holding => [...holding.lots.values()]).sort(compareOrigins);
  return { lots, contributionsByMonth: contributions };
}

export function contributionForMonth(state: ReservationState, purposeId: string, month: string): number {
  return state.contributionsByMonth.get(month)?.get(purposeId) ?? 0;
}

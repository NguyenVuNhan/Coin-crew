import { describe, expect, it } from 'vitest';
import { adaptReservationMovement, contributionForMonth, replayReservations } from '../src/reservations';
import type { ReservationMovement } from '../src/reservations';
import type { Movement, ReservationHolding } from '../src/reservationTypes';

const house = { walletId: 'one', purposeId: 'house' };
const other = { walletId: 'one', purposeId: 'other' };
const free = { walletId: 'one', purposeId: null };
const secondWallet = { walletId: 'two', purposeId: 'other' };
const deposit = { ...secondWallet, depositId: 'deposit' };
const day = '2026-12-20';
const month = '2026-12';
const fresh = {
  id: 'fresh', date: day, sequence: 1, kind: 'reserve', to: house, amount: 10_000_000,
} satisfies ReservationMovement;
const interest = {
  id: 'interest', date: day, sequence: 2, kind: 'earn', to: house, amount: 600_000,
} satisfies ReservationMovement;

describe('reservation ledger', () => {
  it('moves December credit once and preserves earnings', () => {
    const rows: ReservationMovement[] = [
      { ...fresh, to: { ...house, depositId: 'first-deposit' } },
      { id: 'close', date: day, sequence: 2, kind: 'move', from: { ...house, depositId: 'first-deposit' }, to: house, amount: 10_000_000 },
      { ...interest, sequence: 3 },
      { id: 'partial', date: day, sequence: 4, kind: 'move', from: house, to: other, amount: 4_000_000 },
      { id: 'release', date: day, sequence: 5, kind: 'move', from: house, to: free, amount: 6_600_000 },
      { id: 'reassign', date: day, sequence: 6, kind: 'reserve', to: other, amount: 6_600_000 },
      { id: 'transfer', date: '2026-12-21', sequence: 7, kind: 'move', from: other, to: secondWallet, amount: 10_600_000 },
      { id: 'renew', date: '2026-12-22', sequence: 8, kind: 'move', from: secondWallet, to: deposit, amount: 10_600_000 },
      { id: 'top-up', date: '2026-12-22', sequence: 9, kind: 'reserve', to: deposit, amount: 2_000_000 },
    ];

    const released = replayReservations(rows.slice(0, 5), day);
    expect(contributionForMonth(released, 'house', month)).toBe(0);
    expect(contributionForMonth(released, 'other', month)).toBe(4_000_000);

    const reallocated = replayReservations(rows.slice().reverse(), day);
    const renewed = replayReservations(rows.slice(0, 8), '2026-12-22');
    const toppedUp = replayReservations(rows, '2026-12-22');
    const originalCredit = contributionForMonth(reallocated, 'house', month);
    const destinationCredit = contributionForMonth(reallocated, 'other', month);
    const renewalCredit = contributionForMonth(renewed, 'other', month) - destinationCredit;
    const topUpCredit = contributionForMonth(toppedUp, 'other', month) - destinationCredit;
    expect([originalCredit, destinationCredit, renewalCredit, topUpCredit]).toEqual([0, 10_000_000, 0, 2_000_000]);
    expect(toppedUp.lots).toEqual([
      { id: 'fresh', originDate: day, kind: 'principal', location: deposit, amount: 10_000_000 },
      { id: 'interest', originDate: day, kind: 'earnings', location: deposit, amount: 600_000 },
      { id: 'top-up', originDate: '2026-12-22', kind: 'principal', location: deposit, amount: 2_000_000 },
    ]);
  });

  it('uses released funds first and allows selecting a different origin explicitly', () => {
    const rows: ReservationMovement[] = [
      fresh,
      interest,
      { id: 'release', date: day, sequence: 3, kind: 'move', from: house, to: free, amount: 10_600_000 },
      { id: 'reserve', date: day, sequence: 4, kind: 'reserve', to: other, amount: 5_000_000 },
      { id: 'choose', date: day, sequence: 5, kind: 'move', from: free, to: other, amount: 600_000, lots: [{ lotId: 'interest', amount: 600_000 }] },
    ];

    const state = replayReservations(rows, day);
    expect(contributionForMonth(state, 'other', month)).toBe(5_000_000);
    expect(state.lots).toContainEqual({ id: 'fresh', originDate: day, kind: 'principal', location: free, amount: 5_000_000 });
    expect(state.lots).toContainEqual({ id: 'interest', originDate: day, kind: 'earnings', location: other, amount: 600_000 });
  });

  it.each([
    { label: 'empty', lots: [] },
    { label: 'partial', lots: [{ lotId: 'fresh', amount: 3_000_000 }] },
  ])('uses all available released cash after a $label selection', ({ lots }) => {
    const november = '2026-11-20';
    const state = replayReservations([
      { ...fresh, date: november },
      { id: 'release', date: november, sequence: 2, kind: 'move', from: house, to: free, amount: 10_000_000 },
      { id: 'reserve', date: day, sequence: 1, kind: 'reserve', to: other, amount: 10_000_000, lots },
    ], day);

    expect(contributionForMonth(state, 'other', month)).toBe(0);
    expect(state.lots).toEqual([{ id: 'fresh', originDate: november, kind: 'principal', location: other, amount: 10_000_000 }]);
  });

  it('keeps prior-month credit in place through released-cash transfers and payments', () => {
    const freeAtSecondWallet = { ...free, walletId: 'two' };
    const january = '2027-01-01';
    const rows: ReservationMovement[] = [
      fresh,
      { id: 'release', date: january, sequence: 1, kind: 'move', from: house, to: free, amount: 4_000_000 },
      { id: 'transfer', date: january, sequence: 2, kind: 'move', from: free, to: freeAtSecondWallet, amount: 4_000_000 },
      { id: 'reserve', date: january, sequence: 3, kind: 'reserve', to: secondWallet, amount: 4_000_000 },
      { id: 'pay', date: january, sequence: 4, kind: 'spend', from: secondWallet, amount: 4_000_000 },
    ];

    const state = replayReservations(rows, january);
    expect(contributionForMonth(state, 'house', month)).toBe(10_000_000);
    expect(contributionForMonth(state, 'other', '2027-01')).toBe(0);
    expect(state.lots).toEqual([{ id: 'fresh', originDate: day, kind: 'principal', location: house, amount: 6_000_000 }]);
  });

  it('preserves contribution credit on a same-month intended payment', () => {
    const state = replayReservations([
      fresh,
      { id: 'pay', date: day, sequence: 2, kind: 'spend', from: house, amount: 10_000_000 },
    ], day);

    expect(state.lots).toEqual([]);
    expect(contributionForMonth(state, 'house', month)).toBe(10_000_000);
  });

  it('counts only the new amount when opening a deposit from released cash and fresh funds', () => {
    const january = '2027-01-01';
    const opened = { ...other, depositId: 'opened' };
    const state = replayReservations([
      fresh,
      { id: 'release', date: january, sequence: 1, kind: 'move', from: house, to: free, amount: 10_000_000 },
      { id: 'open', date: january, sequence: 2, kind: 'reserve', to: opened, amount: 12_000_000 },
    ], january);

    expect(contributionForMonth(state, 'other', '2027-01')).toBe(2_000_000);
    expect(state.lots).toEqual([
      { id: 'fresh', originDate: day, kind: 'principal', location: opened, amount: 10_000_000 },
      { id: 'open', originDate: january, kind: 'principal', location: opened, amount: 2_000_000 },
    ]);
  });

  it('reverses movements against the original month without consuming another origin', () => {
    const undoMove = { id: 'undo-move', date: '2027-01-01', sequence: 1, kind: 'reverse', reversesId: 'move' } satisfies ReservationMovement;
    const undoFresh = { id: 'undo-fresh', date: '2027-01-01', sequence: 2, kind: 'reverse', reversesId: 'fresh' } satisfies ReservationMovement;
    const rows: ReservationMovement[] = [
      fresh,
      { id: 'move', date: day, sequence: 2, kind: 'move', from: house, to: other, amount: 7_000_000 },
      undoMove,
    ];

    const restored = replayReservations(rows, '2027-01-01');
    expect(contributionForMonth(restored, 'house', month)).toBe(10_000_000);
    expect(contributionForMonth(restored, 'other', month)).toBe(0);
    const removed = replayReservations([...rows, undoFresh], '2027-01-01');
    expect(removed.lots).toEqual([]);
    expect(contributionForMonth(removed, 'house', month)).toBe(0);
    expect(() => replayReservations([...rows, { ...undoMove, id: 'repeat', sequence: 3 }], '2027-01-01')).toThrow(/already reversed/i);
    expect(() => replayReservations([...rows.slice(0, 2), undoFresh], '2027-01-01')).toThrow(/insufficient/i);
  });

  it('does not restore a released lot that was already spent', () => {
    const state = replayReservations([
      fresh,
      { id: 'release', date: day, sequence: 2, kind: 'move', from: house, to: free, amount: 10_000_000 },
      { id: 'spend', date: day, sequence: 3, kind: 'spend', from: free, amount: 10_000_000 },
      { id: 'reserve', date: day, sequence: 4, kind: 'reserve', to: other, amount: 2_000_000 },
    ], day);

    expect(contributionForMonth(state, 'house', month)).toBe(0);
    expect(contributionForMonth(state, 'other', month)).toBe(2_000_000);
    expect(state.lots).toEqual([{ id: 'reserve', originDate: day, kind: 'principal', location: other, amount: 2_000_000 }]);
  });

  it('rejects overdrawing a holding or a selected lot', () => {
    expect(() => replayReservations([
      fresh,
      { id: 'spend', date: day, sequence: 2, kind: 'spend', from: house, amount: 10_000_001 },
    ], day)).toThrow(/insufficient/i);
    expect(() => replayReservations([
      fresh,
      interest,
      { id: 'spend', date: day, sequence: 3, kind: 'spend', from: house, amount: 600_001, lots: [{ lotId: 'interest', amount: 600_001 }] },
    ], day)).toThrow(/insufficient/i);
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects an invalid VND amount of %s', (amount) => {
    expect(() => replayReservations([{ ...fresh, amount }], day)).toThrow(/amount/i);
  });

  it('rejects overflowing a monthly contribution total', () => {
    expect(() => replayReservations([
      { ...fresh, amount: Number.MAX_SAFE_INTEGER },
      { ...fresh, id: 'one-more', sequence: 2, amount: 1, to: { ...house, walletId: 'two' } },
    ], day)).toThrow(/safe integer/i);
  });

  it('rejects invalid calendar dates', () => {
    expect(() => replayReservations([{ ...fresh, date: '2026-02-30' }], day)).toThrow(/date/i);
    expect(() => replayReservations([], '2026-2-01')).toThrow(/date/i);
  });
});

describe('persisted reservation movements', () => {
  const holding = (id: string, reservationId: string | null): ReservationHolding => ({
    id, reservationId, userId: 'owner', walletId: 'one', kind: 'cash',
    depositId: null, releasedAt: null, createdAt: day,
  });
  const holdings = new Map<string, ReservationHolding>([
    ['house', holding('house', 'house')],
    ['other', holding('other', 'other')],
    ['free', holding('free', null)],
    ['foreign', { ...holding('foreign', 'foreign'), userId: 'another-owner' }],
    ['old-deposit', { ...holding('old-deposit', 'house'), kind: 'deposit', releasedAt: day }],
  ]);
  const movement = (
    id: string,
    sequence: number,
    kind: Movement['kind'],
    amount: number,
    fields: Partial<Movement>,
  ): Movement => ({
    id, sequence, kind, amount, date: day, createdAt: day, userId: 'owner',
    reservationId: null, fromHoldingId: null, toHoldingId: null,
    originMovementId: null, reversesMovementId: null, transactionId: null, ...fields,
  });

  it('replays persisted fresh amounts, earnings, exact origin movements, spending and reversals', () => {
    const rows = [
      movement('fresh', 1, 'contribution', 10_000_000, { toHoldingId: 'house' }),
      movement('earn', 2, 'earnings', 600_000, { toHoldingId: 'house' }),
      movement('release', 3, 'release', 10_600_000, { fromHoldingId: 'house', toHoldingId: 'free' }),
      movement('spend', 4, 'spend', 600_000, { fromHoldingId: 'free', originMovementId: 'earn' }),
      movement('contribute', 5, 'contribution', 2_000_000, { toHoldingId: 'other' }),
      movement('move', 6, 'move', 10_000_000, { fromHoldingId: 'free', toHoldingId: 'other', originMovementId: 'fresh' }),
      movement('payment', 7, 'payment', 5_000_000, { fromHoldingId: 'other', originMovementId: 'fresh' }),
      movement('undo', 8, 'reversal', 600_000, { reversesMovementId: 'spend' }),
    ];

    const state = replayReservations(rows.map(row => adaptReservationMovement(row, holdings)), day);
    expect(contributionForMonth(state, 'other', month)).toBe(12_000_000);
    expect(contributionForMonth(state, 'house', month)).toBe(0);
    expect(state.lots.map(({ id, kind, amount, location }) => [id, kind, amount, location.purposeId])).toEqual([
      ['fresh', 'principal', 5_000_000, 'other'],
      ['earn', 'earnings', 600_000, null],
      ['contribute', 'principal', 2_000_000, 'other'],
    ]);
  });

  it('keeps archived deposit origins distinct from cash when the deposit reference is removed', () => {
    const rows = [
      movement('cash', 1, 'contribution', 10_000_000, { toHoldingId: 'house' }),
      movement('deposit', 2, 'contribution', 5_000_000, { toHoldingId: 'old-deposit' }),
      movement('maturity', 3, 'move', 5_000_000, { fromHoldingId: 'old-deposit', toHoldingId: 'house' }),
    ];

    const state = replayReservations(rows.map(row => adaptReservationMovement(row, holdings)), day);
    expect(state.lots.map(({ id, amount }) => [id, amount])).toEqual([['cash', 10_000_000], ['deposit', 5_000_000]]);
    expect(state.lots.every(lot => lot.location.detachedDepositHoldingId === undefined)).toBe(true);
  });

  it.each(['missing', 'foreign'])('rejects a %s holding reference', (toHoldingId) => {
    expect(() => adaptReservationMovement(movement('fresh', 1, 'contribution', 1, { toHoldingId }), holdings)).toThrow(/holding/i);
  });
});

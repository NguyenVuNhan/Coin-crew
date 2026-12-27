import { getDb } from '@cc/api-db/client';
import { personalReservationHoldings, personalReservationMovements, personalTransactions } from '@cc/api-db/schema';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { seedUser } from './helpers';

const date = '2026-12-20';
const now = `${date}T00:00:00.000Z`;

function write(sql: string, ...values: (string | number | null)[]) {
  return env.DB.prepare(sql).bind(...values).run();
}

function holding(id: string, purpose: string | null, wallet: string, deposit: string | null) {
  return write(
    `INSERT INTO personal_reservation_holdings
     (id, user_id, reservation_id, wallet_id, kind, deposit_id, created_at)
     VALUES (?, 'a', ?, ?, ?, ?, ?)`,
    id, purpose, wallet, deposit ? 'deposit' : 'cash', deposit, now,
  );
}

type Movement = typeof personalReservationMovements.$inferInsert;

function movement(id: string, kind: Movement['kind'], fields: Partial<Movement> = {}) {
  return getDb(env).insert(personalReservationMovements).values({
    id, userId: 'a', kind, amount: 1000000, date, createdAt: now, ...fields,
  });
}

async function storedMovements() {
  const m = personalReservationMovements;
  const h = personalReservationHoldings;
  return getDb(env).select({
    id: m.id, kind: m.kind, date: m.date, amount: m.amount, origin: m.originMovementId,
    from: m.fromHoldingId, to: m.toHoldingId, reversal: m.reversesMovementId, transaction: m.transactionId,
    purpose: h.reservationId, wallet: h.walletId, deposit: h.depositId, released: h.releasedAt,
  }).from(m).leftJoin(h, eq(h.id, m.toHoldingId)).orderBy(m.sequence);
}

describe('loan and reservation schema (0053)', () => {
  beforeEach(async () => {
    for (const user of ['a', 'b']) {
      await seedUser(user, user);
      await write(
        `INSERT INTO personal_wallets (id, user_id, name, start_amount, start_date, created_at, updated_at)
         VALUES (?, ?, 'Savings', 0, ?, ?, ?)`,
        `wallet-${user}`, user, date, now, now,
      );
      await write(
        `INSERT INTO personal_term_deposits
         (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, deposit_tx_id, created_at, updated_at)
         VALUES (?, ?, ?, 1000000, 500, ?, '2027-06-20', ?, ?, ?)`,
        `deposit-${user}`, user, `wallet-${user}`, date, `deposit-tx-${user}`, now, now,
      );
      await write(
        `INSERT INTO personal_contract_loans (id, user_id, name, principal, start_date, end_date, interest_json, created_at, updated_at)
         VALUES (?, ?, 'Loan', 1000000, ?, '2027-06-20', '{}', ?, ?)`,
        `loan-${user}`, user, date, now, now,
      );
      await write(
        `INSERT INTO personal_transactions (id, user_id, wallet_id, type, amount, date, created_at, updated_at)
         VALUES (?, ?, ?, 'expense', 5000, ?, ?, ?)`,
        `tx-${user}`, user, `wallet-${user}`, date, now, now,
      );
    }
  });

  async function seedPurposes() {
    await write(
      `INSERT INTO personal_reservations (id, user_id, name, created_at, updated_at)
       VALUES ('house', 'a', 'House', ?, ?), ('car', 'a', 'Car', ?, ?), ('foreign', 'b', 'House', ?, ?)`,
      now, now, now, now, now, now,
    );
  }

  it('rejects duplicate assignments and cross-owner holdings', async () => {
    const tables = await env.DB.prepare('PRAGMA table_list').all<{ name: string }>();
    expect(tables.results.map(({ name }) => name)).toContain('personal_reservation_holdings');
    await seedPurposes();
    await holding('first', 'house', 'wallet-a', 'deposit-a');

    const duplicate = holding('duplicate', 'car', 'wallet-a', 'deposit-a');
    await expect(duplicate).rejects.toThrow(/UNIQUE constraint failed/);
    const foreignHolding = holding('foreign-cash', 'house', 'wallet-b', null);
    await expect(foreignHolding).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await expect(holding('foreign-purpose', 'foreign', 'wallet-a', null)).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await expect(holding('foreign-deposit', 'house', 'wallet-a', 'deposit-b')).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await expect(write("DELETE FROM personal_wallets WHERE id = 'wallet-a'")).rejects.toThrow(/FOREIGN KEY constraint failed/);

    await write("UPDATE personal_reservation_holdings SET released_at = ? WHERE id = 'first'", now);
    await holding('second', 'car', 'wallet-a', 'deposit-a');
  });

  it('stores the original contribution through release and reassignment of a locked deposit', async () => {
    await seedPurposes();
    await holding('locked-house', 'house', 'wallet-a', 'deposit-a');
    await movement('fresh', 'contribution', { toHoldingId: 'locked-house', reservationId: 'house' });
    const fresh = {
      id: 'fresh', kind: 'contribution', date, amount: 1000000, origin: null, from: null,
      to: 'locked-house', reversal: null, transaction: null, purpose: 'house', wallet: 'wallet-a',
      deposit: 'deposit-a', released: null,
    };
    expect(await storedMovements()).toEqual([fresh]);

    await write("UPDATE personal_reservation_holdings SET released_at = ? WHERE id = 'locked-house'", now);
    await holding('locked-unassigned', null, 'wallet-a', 'deposit-a');
    await movement('release', 'release', {
      fromHoldingId: 'locked-house', toHoldingId: 'locked-unassigned', originMovementId: 'fresh', reservationId: 'house',
    });
    await expect(holding('duplicate', 'car', 'wallet-a', 'deposit-a')).rejects.toThrow(/UNIQUE constraint failed/);
    const released = {
      ...fresh, id: 'release', kind: 'release', origin: 'fresh', from: 'locked-house',
      to: 'locked-unassigned', purpose: null,
    };
    expect(await storedMovements()).toEqual([{ ...fresh, released: now }, released]);

    await write("UPDATE personal_reservation_holdings SET released_at = ? WHERE id = 'locked-unassigned'", now);
    await holding('locked-car', 'car', 'wallet-a', 'deposit-a');
    await movement('reassign', 'move', {
      fromHoldingId: 'locked-unassigned', toHoldingId: 'locked-car', originMovementId: 'fresh',
      reservationId: 'car', date: '2027-01-01',
    });
    expect(await storedMovements()).toEqual([
      { ...fresh, released: now }, { ...released, released: now },
      { ...released, id: 'reassign', kind: 'move', date: '2027-01-01', from: 'locked-unassigned',
        to: 'locked-car', purpose: 'car' },
    ]);
  });

  it('permits two due types on a date and confines a payment to its loan and owner', async () => {
    const due = (id: string, loanId: string, userId: string, type: string, principal = 0) =>
      write(
        `INSERT INTO personal_loan_obligations
         (id, loan_id, user_id, type, date, principal, interest, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 5000, ?, ?)`,
        id, loanId, userId, type, date, principal, now, now,
      );
    await due('monthly', 'loan-a', 'a', 'monthly');
    await due('annual', 'loan-a', 'a', 'annual', 10000);
    await due('foreign', 'loan-b', 'b', 'annual');
    await expect(due('duplicate', 'loan-a', 'a', 'monthly')).rejects.toThrow(/UNIQUE constraint failed/);
    await expect(due('wrong-part', 'loan-a', 'a', 'monthly', 1)).rejects.toThrow(/CHECK constraint failed/);
    await expect(due('fractional', 'loan-a', 'a', 'annual', 0.5)).rejects.toThrow(/CHECK constraint failed/);
    await expect(due('negative', 'loan-a', 'a', 'annual', -1)).rejects.toThrow(/CHECK constraint failed/);
    await expect(due('unsafe', 'loan-a', 'a', 'annual', 9007199254740992)).rejects.toThrow(/CHECK constraint failed/);

    await write(
      `INSERT INTO personal_contract_loans (id, user_id, name, principal, start_date, end_date, interest_json, created_at, updated_at)
       VALUES ('loan-a2', 'a', 'Another loan', 1000000, ?, '2027-06-20', '{}', ?, ?)`,
      date, now, now,
    );
    await due('another-loan', 'loan-a2', 'a', 'annual');

    const payment = (id: string, tx: string | null, obligation: string | null, source = 'wallet') =>
      write(
        `INSERT INTO personal_loan_payment_allocations
         (id, loan_id, user_id, transaction_id, obligation_id, date, interest, source, created_at, updated_at)
         VALUES (?, 'loan-a', 'a', ?, ?, ?, 5000, ?, ?, ?)`,
        id, tx, obligation, date, source, now, now,
      );
    await expect(payment('bad-due', 'tx-a', 'foreign')).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await expect(payment('wrong-loan', 'tx-a', 'another-loan')).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await expect(payment('bad-tx', 'tx-b', 'monthly')).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await payment('valid', 'tx-a', 'monthly');
    await expect(payment('duplicate-tx', 'tx-a', 'annual')).rejects.toThrow(/UNIQUE constraint failed/);
    await payment('external', null, null, 'other');
  });

  it('retains a movement’s origin and accepts at most one reversal', async () => {
    await seedPurposes();
    await holding('cash', 'house', 'wallet-a', null);
    await holding('cash-car', 'car', 'wallet-a', null);
    const endpoints = { fromHoldingId: 'cash', toHoldingId: 'cash-car' };
    await movement('origin', 'contribution', { toHoldingId: 'cash' });
    await expect(movement('missing-lot', 'move', { ...endpoints, originMovementId: 'missing-origin' }))
      .rejects.toHaveProperty('cause.message', expect.stringMatching(/FOREIGN KEY constraint failed/));
    await movement('carried', 'move', { ...endpoints, originMovementId: 'origin' });
    await expect(write("DELETE FROM personal_reservation_movements WHERE id = 'origin'")).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await movement('reverse', 'reversal', { reversesMovementId: 'carried' });
    await expect(movement('reverse-again', 'reversal', { reversesMovementId: 'carried' }))
      .rejects.toHaveProperty('cause.message', expect.stringMatching(/UNIQUE constraint failed/));
    await expect(movement('missing', 'reversal', { reversesMovementId: 'missing-origin' }))
      .rejects.toHaveProperty('cause.message', expect.stringMatching(/FOREIGN KEY constraint failed/));
    const origin = {
      id: 'origin', kind: 'contribution', date, amount: 1000000, origin: null, from: null,
      to: 'cash', reversal: null, transaction: null, purpose: 'house', wallet: 'wallet-a',
      deposit: null, released: null,
    };
    expect(await storedMovements()).toEqual([
      origin,
      { ...origin, id: 'carried', kind: 'move', origin: 'origin', from: 'cash', to: 'cash-car', purpose: 'car' },
      { ...origin, id: 'reverse', kind: 'reversal', to: null, purpose: null, wallet: null, reversal: 'carried' },
    ]);
  });

  it('rejects movement shapes that cannot be replayed', async () => {
    await seedPurposes();
    await holding('cash', 'house', 'wallet-a', null);
    await movement('fresh', 'contribution', { toHoldingId: 'cash' });
    const shapeError = expect.stringMatching(/personal_reservation_movements_holding_check/);
    await expect(movement('no-source', 'move', { toHoldingId: 'cash' }))
      .rejects.toHaveProperty('cause.message', shapeError);
    await expect(movement('no-destination', 'release', { fromHoldingId: 'cash' }))
      .rejects.toHaveProperty('cause.message', shapeError);
    await expect(movement('earning-with-origin', 'earnings', { toHoldingId: 'cash', originMovementId: 'fresh' }))
      .rejects.toHaveProperty('cause.message', shapeError);
    await expect(movement('spend-with-destination', 'spend', { fromHoldingId: 'cash', toHoldingId: 'cash' }))
      .rejects.toHaveProperty('cause.message', shapeError);
  });

  it('detaches a deleted expense from its reservation history after reversal', async () => {
    await seedPurposes();
    await holding('cash', 'house', 'wallet-a', null);
    await movement('fresh', 'contribution', { toHoldingId: 'cash', amount: 5000 });
    await movement('paid', 'payment', {
      fromHoldingId: 'cash', originMovementId: 'fresh', amount: 5000, transactionId: 'tx-a',
    });
    const fresh = {
      id: 'fresh', kind: 'contribution', date, amount: 5000, origin: null, from: null,
      to: 'cash', reversal: null, transaction: null, purpose: 'house', wallet: 'wallet-a',
      deposit: null, released: null,
    };
    const paid = {
      ...fresh, id: 'paid', kind: 'payment', from: 'cash', to: null, origin: 'fresh',
      transaction: 'tx-a', purpose: null, wallet: null,
    };
    expect(await storedMovements()).toEqual([fresh, paid]);
    await expect(write("DELETE FROM personal_transactions WHERE id = 'tx-a'")).rejects.toThrow(/FOREIGN KEY constraint failed/);

    const db = getDb(env);
    await db.batch([
      movement('undone', 'reversal', { reversesMovementId: 'paid', amount: 5000 }),
      db.update(personalReservationMovements).set({ transactionId: null })
        .where(eq(personalReservationMovements.transactionId, 'tx-a')),
      db.delete(personalTransactions).where(eq(personalTransactions.id, 'tx-a')),
    ]);
    expect(await db.select().from(personalTransactions).where(eq(personalTransactions.id, 'tx-a'))).toEqual([]);
    const history = await db.select().from(personalReservationMovements).orderBy(personalReservationMovements.sequence);
    expect(history.map(({ id, transactionId, reversesMovementId, originMovementId }) => ({
      id, transactionId, reversesMovementId, originMovementId,
    }))).toEqual([
      { id: 'fresh', transactionId: null, reversesMovementId: null, originMovementId: null },
      { id: 'paid', transactionId: null, reversesMovementId: null, originMovementId: 'fresh' },
      { id: 'undone', transactionId: null, reversesMovementId: 'paid', originMovementId: null },
    ]);
    expect(await storedMovements()).toEqual([
      fresh, { ...paid, transaction: null },
      { ...fresh, id: 'undone', kind: 'reversal', to: null, purpose: null, wallet: null, reversal: 'paid' },
    ]);
  });

  it('allows one current baseline per loan and retains the figure a correction supersedes', async () => {
    const anchor = (id: string, kind: string, principal: number, supersedes: string | null = null) =>
      write(
        `INSERT INTO personal_loan_principal_anchors
         (id, user_id, loan_id, kind, date, principal, supersedes_anchor_id, created_at)
         VALUES (?, 'a', 'loan-a', ?, ?, ?, ?, ?)`,
        id, kind, date, principal, supersedes, now,
      );
    await anchor('baseline', 'cutover', 1000000);
    await expect(anchor('duplicate-baseline', 'cutover', 900000)).rejects.toThrow(/UNIQUE constraint failed/);
    await anchor('corrected', 'correction', 900000, 'baseline');
    await expect(anchor('negative', 'correction', -1, 'baseline')).rejects.toThrow(/CHECK constraint failed/);
    await expect(write("DELETE FROM personal_loan_principal_anchors WHERE id = 'baseline'")).rejects.toThrow(/FOREIGN KEY constraint failed/);
    const anchors = await env.DB.prepare('SELECT principal FROM personal_loan_principal_anchors ORDER BY principal').all();
    expect(anchors.results).toEqual([{ principal: 900000 }, { principal: 1000000 }]);
  });

  it('allows an unconfigured cutover and rejects a foreign reservation or invalid target', async () => {
    await seedPurposes();
    const settings = (reservation: string | null, target: number | null, cutoverVersion: number | null) =>
      write(
        `INSERT INTO personal_loan_settings
         (loan_id, user_id, reservation_id, monthly_target, cutover_date, cutover_version, created_at, updated_at)
         VALUES ('loan-a', 'a', ?, ?, ?, ?, ?, ?)`,
        reservation, target, date, cutoverVersion, now, now,
      );
    await expect(settings('foreign', 40000000, 1)).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await expect(settings('house', -1, 1)).rejects.toThrow(/CHECK constraint failed/);
    await expect(settings('house', null, null)).rejects.toThrow(/CHECK constraint failed/);
    await settings(null, null, 1);

    const stored = await env.DB.prepare(
      "SELECT reservation_id, monthly_target, cutover_version FROM personal_loan_settings WHERE loan_id = 'loan-a'",
    ).first();
    expect(stored).toEqual({ reservation_id: null, monthly_target: null, cutover_version: 1 });
  });

  it('can reapply the additive migration while preserving existing records', async () => {
    const migration = env.TEST_MIGRATIONS?.find(({ name }) => name === '0053_loan_reservations.sql');
    if (!migration) throw new Error('Missing loan reservation migration');
    await seedPurposes();
    await holding('first', 'house', 'wallet-a', 'deposit-a');
    await env.DB.batch(migration.queries.map((query) => env.DB.prepare(query)));

    const legacy = await env.DB.prepare("SELECT principal FROM personal_contract_loans WHERE id = 'loan-a'").first();
    expect(legacy).toEqual({ principal: 1000000 });
    const holdingRow = await env.DB.prepare("SELECT deposit_id FROM personal_reservation_holdings WHERE id = 'first'").first();
    expect(holdingRow).toEqual({ deposit_id: 'deposit-a' });
  });

  it('scopes request IDs by owner and preserves the first saved response', async () => {
    const receipt = (user: string, fingerprint: string, result: string) =>
      write(
        `INSERT INTO personal_write_receipts (user_id, request_id, fingerprint, result_json, created_at)
         VALUES (?, 'request-1', ?, ?, ?)`,
        user, fingerprint, result, now,
      );
    await receipt('a', 'first', '{"ok":true}');
    await expect(receipt('b', 'another-owner', 'invalid')).rejects.toThrow(/CHECK constraint failed/);
    await receipt('b', 'another-owner', '{"ok":true}');
    await expect(receipt('a', 'different', '{}')).rejects.toThrow(/UNIQUE constraint failed/);
    const saved = await env.DB.prepare(
      "SELECT fingerprint, result_json FROM personal_write_receipts WHERE user_id = 'a' AND request_id = 'request-1'",
    ).first();
    expect(saved).toEqual({ fingerprint: 'first', result_json: '{"ok":true}' });
  });
});

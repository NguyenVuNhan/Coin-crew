import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { buildDepositSeedSql, buildLoanSeedSql, buildPersonalSeedSql } from './seed-local.mjs';

const NOW = '2026-12-02T10:00:00.000Z';
const OWNER = { id: 'abcdef1234', name: 'Owner', google_sub: 'g-abcdef1234' };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATIONS_DIR = path.join(ROOT, 'apps', 'api', 'migrations');

/** Creates a temporary local SQLite DB with all D1 migrations applied and one signed-in user. */
function createMigratedDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-local-loans-'));
  const file = path.join(dir, 'local.sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const f of files) {
    const raw = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
    // Strip drizzle-kit breakpoints if present; DatabaseSync.exec handles multi-statement SQL.
    db.exec(raw.replaceAll('--> statement-breakpoint', ''));
  }
  db.prepare(
    'INSERT INTO users (id, google_sub, name, created_at) VALUES (?, ?, ?, ?)',
  ).run(OWNER.id, OWNER.google_sub, OWNER.name, NOW);
  return {
    db,
    cleanup() {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('seed creates three loans, one other-paid, and a loan-linked fund', () => {
  const { db, cleanup } = createMigratedDb();
  try {
    const sql = [...buildPersonalSeedSql([OWNER], NOW), ...buildLoanSeedSql([OWNER], NOW)];
    db.exec(sql.join('\n'));

    // Three loans: main (owner-paid, linked to Quỹ nhà), bonus (other-paid), car (fee tier, B9 Loại "Phí").
    const loans = db
      .prepare('SELECT * FROM personal_contract_loans WHERE user_id = ? ORDER BY name')
      .all(OWNER.id);
    assert.equal(loans.length, 3);
    const car = loans.find((l) => l.name === 'VPBank – Vay mua xe');
    assert.ok(car, 'missing VPBank – Vay mua xe');
    const carFees = db.prepare('SELECT * FROM personal_contract_loan_fees WHERE loan_id = ?').all(car.id);
    assert.equal(carFees.length, 1);

    const main = loans.find((l) => l.name === 'Techcombank – HĐ chính');
    const bonus = loans.find((l) => l.name === 'Techcombank – HĐ ưu đãi');
    assert.ok(main, 'missing Techcombank – HĐ chính');
    assert.ok(bonus, 'missing Techcombank – HĐ ưu đãi');

    // Main loan exact terms from brief.
    assert.equal(main.principal, 2800000000);
    assert.equal(main.start_date, '2024-03-15');
    assert.equal(main.end_date, '2046-03-15');
    assert.deepEqual(JSON.parse(main.interest_json), { kind: 'yearly', mmdd: '12-25' });
    assert.equal(main.principal_mode, 'free');
    assert.equal(main.min_principal_per_year, 100000000);
    assert.equal(main.paid_by, 'owner');
    assert.ok(main.fund_wallet_id, 'main loan must be linked to a fund wallet');

    // Main loan rate: 7,0% + 2,5% from start.
    const mainRates = db
      .prepare('SELECT * FROM personal_contract_loan_rates WHERE loan_id = ?')
      .all(main.id);
    assert.equal(mainRates.length, 1);
    assert.equal(mainRates[0].from_date, '2024-03-15');
    assert.equal(mainRates[0].part_a_micro, 70000);
    assert.equal(mainRates[0].part_b_micro, 25000);

    // Main loan payments: two principal + one yearly interest, each linked to a personal transaction.
    const payments = db
      .prepare('SELECT * FROM personal_contract_loan_payments WHERE loan_id = ? ORDER BY date, part')
      .all(main.id);
    const principalPayments = payments.filter((p) => p.part === 'principal');
    const interestPayments = payments.filter((p) => p.part === 'interest');
    assert.equal(principalPayments.length, 2);
    assert.equal(interestPayments.length, 1);
    for (const p of payments) {
      assert.equal(p.source, 'wallet');
      assert.ok(p.transaction_id, `payment ${p.id} must link to personal_transactions`);
      const tx = db
        .prepare('SELECT * FROM personal_transactions WHERE id = ?')
        .get(p.transaction_id);
      assert.ok(tx, `missing personal_transactions row for ${p.id}`);
      assert.equal(tx.wallet_id, main.fund_wallet_id);
      assert.equal(tx.type, 'expense');
      assert.equal(tx.amount, p.amount);
      assert.equal(tx.exclude_from_reports, p.part === 'principal' ? 1 : 0);
    }

    // Bonus loan: 1.200.000.000₫, paid_by = 'other'.
    assert.equal(bonus.principal, 1200000000);
    assert.equal(bonus.paid_by, 'other');
    assert.equal(bonus.fund_wallet_id, null);

    // Quỹ nhà wallet with ~310.000.000₫ balance and a #122 fund link.
    const fundWallet = db
      .prepare('SELECT * FROM personal_wallets WHERE id = ?')
      .get(main.fund_wallet_id);
    assert.ok(fundWallet);
    assert.equal(fundWallet.name, 'Quỹ nhà');
    const outflows = db
      .prepare(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM personal_transactions WHERE wallet_id = ? AND type IN ('expense', 'transfer_out', 'buy')",
      )
      .get(fundWallet.id).total;
    const inflows = db
      .prepare(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM personal_transactions WHERE wallet_id = ? AND type IN ('income', 'transfer_in', 'sell')",
      )
      .get(fundWallet.id).total;
    const balance = fundWallet.start_amount + inflows - outflows;
    assert.equal(balance, 310000000);

    const houseSettings = db
      .prepare('SELECT * FROM personal_wallet_settings WHERE wallet_id = ?')
      .get(fundWallet.id);
    assert.equal(houseSettings.kind, 'saving', 'Quỹ nhà must be kind saving');
    const houseGoal = db
      .prepare('SELECT * FROM personal_saving_goals WHERE wallet_id = ?')
      .get(fundWallet.id);
    assert.equal(houseGoal.target_amount, 300000000);
    assert.equal(houseGoal.target_date, null, 'Quỹ nhà has a goal without a date');

    // Finished goal: reached, then spent.
    const phoneGoal = db
      .prepare("SELECT g.* FROM personal_saving_goals g JOIN personal_wallets w ON w.id = g.wallet_id WHERE w.user_id = ? AND w.name = 'Điện thoại mới'")
      .get(OWNER.id);
    assert.ok(phoneGoal.reached_at, 'Điện thoại mới must be finished');

    // Target-goal saving wallet: Quỹ du lịch (30.000.000₫ by ~6 months from now).
    const travelWallet = db
      .prepare("SELECT * FROM personal_wallets WHERE user_id = ? AND name = 'Quỹ du lịch'")
      .get(OWNER.id);
    assert.ok(travelWallet, 'expected Quỹ du lịch saving wallet');
    const travelSettings = db
      .prepare('SELECT * FROM personal_wallet_settings WHERE wallet_id = ?')
      .get(travelWallet.id);
    assert.equal(travelSettings.kind, 'saving');
    const travelGoal = db
      .prepare('SELECT * FROM personal_saving_goals WHERE wallet_id = ?')
      .get(travelWallet.id);
    assert.ok(travelGoal, 'expected personal_saving_goals row for Quỹ du lịch');
    assert.equal(travelGoal.target_amount, 30000000);
    assert.equal(travelGoal.target_date, '2027-06-02');

    // Current distribution plan with a fixed day trigger.
    const currentPlan = db
      .prepare('SELECT * FROM personal_alloc_plans WHERE user_id = ? AND is_current = 1')
      .get(OWNER.id);
    assert.ok(currentPlan, 'expected a current distribution plan');
    assert.equal(currentPlan.name, 'Lương tháng');
    const dayTrigger = db
      .prepare('SELECT * FROM personal_alloc_plan_day_triggers WHERE plan_id = ?')
      .get(currentPlan.id);
    assert.ok(dayTrigger, 'current distribution plan must have a fixed-day trigger');
    assert.equal(dayTrigger.day, 26);

    const planLines = db
      .prepare('SELECT * FROM personal_alloc_plan_lines WHERE plan_id = ? ORDER BY sort_order')
      .all(currentPlan.id);
    assert.deepEqual(
      planLines.map((l) => l.bps),
      [4000, 3500, 2500],
    );
    const houseFundLines = db
      .prepare(
        "SELECT * FROM personal_alloc_plan_lines WHERE user_id = ? AND (target_id = ? OR wallet_id = ? OR line_type = 'fixed')",
      )
      .all(OWNER.id, fundWallet.id, fundWallet.id);
    assert.equal(houseFundLines.length, 0, 'no fixed line may target Quỹ nhà');

    // Plan loan line: current plan, owner's loan, fixed 35.000.000₫.
    const planLoan = db
      .prepare('SELECT * FROM personal_alloc_plan_loans WHERE plan_id = ? AND loan_id = ?')
      .get(currentPlan.id, main.id);
    assert.ok(planLoan, 'expected a personal_alloc_plan_loans row for main loan');
    assert.equal(planLoan.mode, 'fixed');
    assert.equal(planLoan.amount, 35000000);
    assert.equal(planLoan.bps, null);

    // One confirmed alloc_transfer (2 months ago, 3.000.000₫) with a loan-int part and real transfer pair.
    const confirmedTransfers = db
      .prepare(
        "SELECT * FROM personal_planned_items WHERE user_id = ? AND kind = 'alloc_transfer' AND status = 'confirmed'",
      )
      .all(OWNER.id);
    assert.equal(confirmedTransfers.length, 1);
    const confirmedItem = confirmedTransfers[0];
    assert.ok(confirmedItem.transaction_id, 'confirmed alloc_transfer must link to a transaction');
    const confirmedMeta = JSON.parse(confirmedItem.meta);
    assert.ok(
      confirmedMeta.parts.some(
        (p) => p.lineId === `loan-int:${main.id}` && p.amount === 3000000,
      ),
      'confirmed alloc_transfer must carry loan-int part of 3.000.000₫',
    );
    const confirmedTx = db
      .prepare('SELECT * FROM personal_transactions WHERE id = ?')
      .get(confirmedItem.transaction_id);
    assert.ok(confirmedTx, 'missing personal_transactions row for confirmed alloc_transfer');
    assert.equal(confirmedTx.type, 'transfer_in');
    assert.equal(confirmedTx.wallet_id, main.fund_wallet_id);
    assert.equal(confirmedTx.amount, 3000000);
    assert.equal(confirmedTx.date, '2026-10-02');
    assert.ok(confirmedTx.transfer_id, 'confirmed transfer must have a transfer_id');
    const transferPair = db
      .prepare('SELECT * FROM personal_transactions WHERE transfer_id = ? ORDER BY type')
      .all(confirmedTx.transfer_id);
    assert.equal(transferPair.length, 2);
    assert.deepEqual(
      transferPair.map((t) => t.type),
      ['transfer_in', 'transfer_out'],
    );

    // One waiting group of 3 alloc_transfer items (same meta.suggestionItemId, dueOn today).
    const waitingTransfers = db
      .prepare(
        "SELECT * FROM personal_planned_items WHERE user_id = ? AND kind = 'alloc_transfer' AND status = 'waiting' ORDER BY id",
      )
      .all(OWNER.id);
    assert.equal(waitingTransfers.length, 3);
    const suggestionIds = new Set(
      waitingTransfers.map((item) => JSON.parse(item.meta).suggestionItemId),
    );
    assert.equal(suggestionIds.size, 1, 'waiting group must share one meta.suggestionItemId');
    assert.ok([...suggestionIds][0], 'meta.suggestionItemId must be non-empty');
    for (const item of waitingTransfers) {
      assert.equal(item.due_on, '2026-12-02');
    }

    // 6 complete months of income/spending with one irregular month (net surplus drops noticeably).
    const monthly = db
      .prepare(`
        SELECT substr(t.date, 1, 7) AS month,
               SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END) AS income,
               SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END) AS spending
        FROM personal_transactions t
        LEFT JOIN personal_contract_loan_payments lp ON lp.transaction_id = t.id
        WHERE t.user_id = ?
          AND t.type IN ('income', 'expense')
          AND t.exclude_from_reports = 0
          AND t.date >= '2026-06-01' AND t.date < '2026-12-01'
          AND lp.id IS NULL
        GROUP BY substr(t.date, 1, 7)
        ORDER BY month
      `)
      .all(OWNER.id);
    assert.equal(monthly.length, 6);
    const spares = monthly.map((m) => m.income - m.spending);
    const maxSpare = Math.max(...spares);
    const minSpare = Math.min(...spares);
    assert.ok(
      maxSpare - minSpare >= 8000000,
      `expected one irregular month with >= 8M lower spare, got spares=${JSON.stringify(spares)}`,
    );

    // Idempotent on re-run: running the same SQL again changes no counts.
    db.exec(sql.join('\n'));
    assert.equal(
      db.prepare('SELECT count(*) AS c FROM personal_contract_loans WHERE user_id = ?').get(OWNER.id).c,
      3,
    );
    assert.equal(
      db.prepare('SELECT count(*) AS c FROM personal_contract_loan_payments WHERE loan_id = ?').get(main.id).c,
      3,
    );
    assert.equal(
      db.prepare('SELECT count(*) AS c FROM personal_alloc_plan_loans WHERE user_id = ?').get(OWNER.id).c,
      1,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS c FROM personal_planned_items WHERE user_id = ? AND kind = 'alloc_transfer'").get(OWNER.id).c,
      4,
    );
  } finally {
    cleanup();
  }
});

test('confirmedDate clamps day to target month length when 2 months back is shorter', () => {
  const { db, cleanup } = createMigratedDb();
  try {
    const april30 = '2026-04-30T10:00:00.000Z';
    const sql = [...buildPersonalSeedSql([OWNER], april30), ...buildLoanSeedSql([OWNER], april30)];
    db.exec(sql.join('\n'));
    const confirmedItem = db
      .prepare(
        "SELECT due_on FROM personal_planned_items WHERE user_id = ? AND kind = 'alloc_transfer' AND status = 'confirmed'",
      )
      .get(OWNER.id);
    assert.equal(confirmedItem.due_on, '2026-02-28');
  } finally {
    cleanup();
  }
});

test('seed adds three active deposits (one paid straight from Techcombank) and one returned deposit to Quỹ nhà', () => {
  const { db, cleanup } = createMigratedDb();
  try {
    const sql = [
      ...buildPersonalSeedSql([OWNER], NOW),
      ...buildLoanSeedSql([OWNER], NOW),
      ...buildDepositSeedSql([OWNER], NOW),
    ];
    db.exec(sql.join('\n'));

    const deposits = db
      .prepare('SELECT * FROM personal_term_deposits WHERE user_id = ? ORDER BY end_date')
      .all(OWNER.id);
    assert.equal(deposits.length, 4);
    assert.equal(deposits[3].status, 'active');
    const [matured, soon, afterBill] = deposits;
    // NOW is 2026-12-02 (VN): "soon" ends 5 days later, "after-bill" 5 days after the 25/12 bill.
    assert.equal(soon.end_date, '2026-12-07');
    assert.equal(soon.status, 'active');
    assert.equal(afterBill.end_date, '2026-12-30');
    assert.equal(matured.status, 'matured');
    assert.equal(matured.end_date, '2026-09-01');

    // Every deposit's rows exist and point at the fixed categories.
    const rowOf = (id) => db.prepare('SELECT * FROM personal_transactions WHERE id = ?').get(id);
    for (const d of deposits) {
      const out = rowOf(d.deposit_tx_id);
      assert.equal(out.type, 'expense');
      assert.equal(out.amount, d.amount);
      assert.equal(out.date, d.start_date);
      assert.equal(out.exclude_from_reports, 1);
      assert.equal(out.category_id, `${OWNER.id}:term-deposit`);
    }
    // 50.000.000₫ at 5% for 184 days (01/03 → 01/09) = 1.260.274₫.
    assert.equal(rowOf(matured.principal_tx_id).amount, 50000000);
    assert.equal(rowOf(matured.interest_tx_id).amount, 1260274);
    assert.equal(rowOf(matured.interest_tx_id).exclude_from_reports, 0);
  } finally {
    cleanup();
  }
});

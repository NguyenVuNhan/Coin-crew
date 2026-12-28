import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { buildDepositSeedSql, buildLoanSeedSql, buildManualLoanSeedSql, buildPersonalSeedSql } from './seed-local.mjs';

const dir = new URL('../apps/api/migrations/', import.meta.url);

test('seeds one payable current-format loan per owner, and only once', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(new URL(file, dir), 'utf8').replaceAll('--> statement-breakpoint', ''));
  }
  const now = '2026-12-02T10:00:00.000Z';
  db.prepare('INSERT INTO users (id, google_sub, name, created_at) VALUES (?, ?, ?, ?)').run('abcdef1234', 'g', 'Owner', now);
  const sql = buildManualLoanSeedSql([{ id: 'abcdef1234' }], now).join('\n');
  db.exec(sql);
  db.exec(sql);

  const loan = db.prepare(`SELECT l.name, s.reservation_id, s.needs_review, a.principal, a.kind
    FROM personal_contract_loans l JOIN personal_loan_settings s ON s.loan_id = l.id
    JOIN personal_loan_principal_anchors a ON a.loan_id = l.id`).all();
  assert.equal(loan.length, 1);
  assert.deepEqual({ ...loan[0] }, {
    name: 'BIDV – Vay sửa nhà', reservation_id: null, needs_review: 0,
    principal: 200000000, kind: 'opening',
  });
  assert.equal(db.prepare('SELECT count(*) AS n FROM personal_reservations').get().n, 0);
  const dues = db.prepare('SELECT type, date FROM personal_loan_obligations ORDER BY date').all();
  assert.deepEqual(dues.map((d) => ({ ...d })), [{ type: 'monthly', date: '2026-12-09' }, { type: 'annual', date: '2026-12-22' }]);
  const owners = [{ id: 'abcdef1234' }];
  const savings = [
    ...buildPersonalSeedSql(owners, now),
    ...buildLoanSeedSql(owners, now),
    ...buildDepositSeedSql(owners, now, { linkManualLoan: true }),
  ].join('\n');
  db.exec(savings);
  db.exec(savings);
  const linked = db.prepare(`SELECT d.status, d.end_date FROM personal_term_deposits d
    JOIN personal_contract_loans l ON l.id = d.loan_id AND l.user_id = d.user_id
    WHERE l.name = ? AND l.archived_at IS NULL ORDER BY d.end_date`).all(loan[0].name);
  assert.deepEqual(linked.map(row => ({ ...row })), [
    { status: 'matured', end_date: '2026-11-29' },
    { status: 'active', end_date: '2026-12-07' },
  ]);
  db.close();
});

test('seeds one saving shared by two loans, and only once', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(new URL(file, dir), 'utf8').replaceAll('--> statement-breakpoint', ''));
  }
  const now = '2026-12-02T10:00:00.000Z';
  db.prepare('INSERT INTO users (id, google_sub, name, created_at) VALUES (?, ?, ?, ?)').run('abcdef1234', 'g', 'Owner', now);
  const owners = [{ id: 'abcdef1234' }];
  const sql = [
    ...buildPersonalSeedSql(owners, now),
    ...buildLoanSeedSql(owners, now),
    ...buildManualLoanSeedSql(owners, now),
    ...buildDepositSeedSql(owners, now, { linkManualLoan: true, linkSharedLoan: true }),
  ].join('\n');
  db.exec(sql);
  db.exec(sql);
  const links = db.prepare(`SELECT l.name, x.typed_amount, x.final_amount, d.status, d.amount, d.loan_id = x.loan_id AS first
    FROM personal_deposit_loans x
    JOIN personal_term_deposits d ON d.id = x.deposit_id AND d.user_id = x.user_id
    JOIN personal_contract_loans l ON l.id = x.loan_id AND l.user_id = x.user_id
    ORDER BY x.sort_order`).all();
  const shared = { typed_amount: null, final_amount: null, status: 'active', amount: 40000000 };
  assert.deepEqual(links.map((row) => ({ ...row })), [
    { name: 'BIDV – Vay sửa nhà', ...shared, first: 1 },
    { name: 'VPBank – Vay học phí', ...shared, first: 0 },
  ]);
  db.close();
});

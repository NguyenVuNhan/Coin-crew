import * as schema from '@cc/api-db/schema';
import { buildReport, walletBalance } from '@cc/core';
import { drizzle } from 'drizzle-orm/d1';
import { loadLoanBundle } from '../../src/personal/contractLoans';
import { legacyLoanPrincipal } from '../../src/personal/loanMigration';
import { loadReportInput } from '../../src/personal/reports';

export const AS_OF = '2026-12-20';
export const LEGACY_LOANS = [['house', 'owner'], ['archived', 'other'], ['unconfigured', 'owner']] as const;
const start = '2026-01-01';
const now = `${AS_OF}T00:00:00.000Z`;

export async function seedLegacyLoans(d1: D1Database) {
  const statements: D1PreparedStatement[] = [];
  function insert(table: string, row: Record<string, string | number | null>) {
    const columns = Object.keys(row);
    statements.push(d1.prepare(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ).bind(...Object.values(row)));
  }
  const timestamps = { created_at: now, updated_at: now };
  for (const user of ['owner', 'other']) {
    insert('users', {
      id: user, google_sub: `google-${user}`, email: `${user}@example.test`,
      name: user, consent_at: now, created_at: now,
    });
  }
  insert('personal_wallets', {
    id: 'fund', user_id: 'owner', name: 'Shared loan savings', start_amount: 100_000_000,
    start_date: start, ...timestamps,
  });
  insert('personal_wallet_settings', { wallet_id: 'fund', user_id: 'owner', kind: 'savings', updated_at: now });
  insert('personal_loan_fund_settings', { wallet_id: 'fund', user_id: 'owner', updated_at: now });
  for (const [id, user, amount] of [
    ['house', 'owner', 600_000_000], ['archived', 'other', 50_000_000], ['unconfigured', 'owner', 12_000_000],
  ] as const) {
    insert('personal_contract_loans', {
      id, user_id: user, name: id, principal: amount, start_date: start, end_date: '2028-01-01',
      interest_json: '{"kind":"monthly","day":20}',
      paid_by: id === 'archived' ? 'other' : 'owner',
      fund_wallet_id: user === 'owner' ? 'fund' : null,
      archived_at: id === 'archived' ? now : null, ...timestamps,
    });
    if (id !== 'unconfigured') {
      insert('personal_contract_loan_rates', {
        id: `rate-${id}`, user_id: user, loan_id: id, from_date: start,
        part_a_micro: 100_000, part_b_micro: 0,
      });
    }
  }
  insert('personal_contract_loan_fees', { user_id: 'owner', loan_id: 'house', from_month: 1, fee_bps: 200 });
  insert('personal_contract_loan_part_defaults', {
    user_id: 'owner', loan_id: 'house', part: 'principal', exclude_from_reports: 1,
  });

  const entries = [
    { id: 'first-partial', date: '2026-11-20', amount: 30_000_000, part: 'principal' },
    { id: 'split-principal', date: AS_OF, amount: 5_000_000, part: 'principal' },
    { id: 'split-interest', date: AS_OF, amount: 3_000_000, part: 'interest' },
    { id: 'fee', date: AS_OF, amount: 1_000_000, part: 'fee' },
    { id: 'later-principal', date: '2026-12-22', amount: 1_000_000, part: 'principal' },
    { id: 'draw', date: '2026-12-19', amount: 20_000_000 },
    { id: 'later-draw', date: '2026-12-22', amount: 2_000_000 },
    { id: 'ordinary-expense', date: AS_OF, amount: 250_000, ordinary: true },
  ] as const;
  for (const entry of entries) {
    const { id, date, amount } = entry;
    const part = 'part' in entry ? entry.part : undefined;
    const isDraw = !part && !('ordinary' in entry);
    insert('personal_transactions', {
      id, user_id: 'owner', wallet_id: 'fund', type: isDraw ? 'income' : 'expense',
      amount, date, exclude_from_reports: isDraw || part === 'principal' ? 1 : 0, ...timestamps,
    });
    if (part) {
      insert('personal_contract_loan_payments', {
        id: `payment-${id}`, user_id: 'owner', loan_id: 'house', part, amount, date,
        transaction_id: id, created_at: now,
      });
    }
    if (isDraw) {
      insert('personal_contract_loan_disbursements', {
        id: `disbursement-${id}`, user_id: 'owner', loan_id: 'house', amount, date,
        transaction_id: id, created_at: now,
      });
    }
  }
  insert('personal_contract_loan_payments', {
    id: 'third-party-payment', user_id: 'other', loan_id: 'archived', part: 'principal',
    amount: 50_000_000, date: AS_OF, source: 'other', created_at: now,
  });
  insert('personal_contract_loan_figures', {
    id: 'bank-figure', user_id: 'owner', loan_id: 'house', date: AS_OF, principal_left: 588_000_000, interest_due: 6_000_000,
  });
  insert('personal_contract_loan_figures', {
    id: 'later-bank-figure', user_id: 'owner', loan_id: 'house', date: '2026-12-23',
    principal_left: 587_000_000, interest_due: 6_000_000,
  });
  insert('personal_alloc_plans', { id: 'monthly-plan', user_id: 'owner', name: 'Monthly budget', ...timestamps });
  insert('personal_alloc_plan_loans', {
    plan_id: 'monthly-plan', loan_id: 'house', user_id: 'owner', mode: 'fixed', amount: 10_000_000,
  });
  insert('personal_events', {
    id: 'event', user_id: 'owner', name: 'Unrelated event', start_date: start, counts_from: start, ...timestamps,
  });
  await d1.batch(statements);
}

export async function databaseSnapshot(d1: D1Database, omitCutover = false) {
  const tables = await d1.prepare(`SELECT name FROM sqlite_schema
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name`).all<{ name: string }>();
  const names = tables.results.map(({ name }) => name).filter((name) =>
    !omitCutover || !['personal_loan_principal_anchors', 'personal_loan_settings'].includes(name));
  const rows = await d1.batch(names.map((name) => d1.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`)));
  return Object.fromEntries(names.map((name, index) => [
    name, rows[index]!.results.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  ]));
}

export async function legacySnapshot(d1: D1Database, loans = LEGACY_LOANS as ReadonlyArray<readonly [string, string]>, asOf = AS_OF) {
  const db = drizzle(d1, { schema });
  const untouched = await databaseSnapshot(d1, true);
  const principals = await Promise.all(loans.map(async ([id, owner]) => {
    const bundle = (await loadLoanBundle(db, owner, id))!;
    const principal = legacyLoanPrincipal(bundle, asOf);
    return { id, principal };
  }));
  const books = await Promise.all([...new Set(loans.map(([, owner]) => owner))].map(async (owner) => {
    const input = await loadReportInput(db, owner);
    return {
      owner,
      balances: input.wallets.map((wallet) => ({ id: wallet.id, balance: walletBalance(wallet, input.entries) })),
      report: buildReport({ ...input, today: asOf, query: { mode: 'year', year: asOf.slice(0, 4), includeGroups: true } }),
    };
  }));
  return {
    untouched,
    principals,
    books,
  };
}

import * as schema from '@cc/api-db/schema';
import { drizzle } from 'drizzle-orm/d1';
import { loadLoanBundle } from '../../src/personal/contractLoans';
import { loadLoanHistory, loanHistoryView, requireLoanHistory } from '../../src/personal/loanHistory';
import { legacyLoanPrincipal, migrateLoan } from '../../src/personal/loanMigration';
import { requireDate } from '../../src/personal/validate';
import { AS_OF, databaseSnapshot, legacySnapshot, LEGACY_LOANS, seedLegacyLoans } from './loanMigration';

export default {
  async fetch(request: Request, { DB, CUTOVER_DATE }: { DB: D1Database; CUTOVER_DATE?: string }) {
    const db = drizzle(DB, { schema });
    const path = new URL(request.url).pathname;
    if (path === '/seed' && !CUTOVER_DATE) {
      await seedLegacyLoans(DB);
      return new Response(null, { status: 204 });
    }
    const date = CUTOVER_DATE === undefined ? AS_OF : requireDate(CUTOVER_DATE);
    const loans = CUTOVER_DATE ? (await DB.prepare(`SELECT loan.id, loan.user_id
      FROM personal_contract_loans loan
      WHERE NOT EXISTS (SELECT 1 FROM personal_loan_principal_anchors anchor
        WHERE anchor.user_id = loan.user_id AND anchor.loan_id = loan.id AND anchor.kind = 'opening')
      ORDER BY loan.user_id, loan.id`).all<{ id: string; user_id: string }>())
      .results.map(({ id, user_id }) => [id, user_id] as const) : LEGACY_LOANS;
    switch (path) {
      case '/snapshot':
        return Response.json({ legacy: await legacySnapshot(DB, loans, date), database: await databaseSnapshot(DB) });
      case '/dry-run':
      case '/cutover': {
        const reports = [];
        const dryRun = path === '/dry-run';
        for (const [loanId] of loans) reports.push(await migrateLoan(db, loanId, date, dryRun));
        return Response.json(reports);
      }
      case '/principal-comparison': {
        const comparisons = [];
        for (const [loanId, userId] of loans) {
          const bundle = (await loadLoanBundle(db, userId, loanId))!;
          const history = requireLoanHistory(await loadLoanHistory(db, userId, loanId));
          const baseline = history.settings.cutoverDate!;
          const dates = new Set([
            baseline,
            ...[...bundle.payments, ...bundle.figures, ...bundle.disbursements]
              .map((movement) => movement.date).filter((date) => date >= baseline),
          ]);
          for (const asOf of [...dates].sort()) {
            comparisons.push({
              loanId, date: asOf, expected: legacyLoanPrincipal(bundle, asOf),
              actual: loanHistoryView(history, asOf).principal,
            });
          }
        }
        return Response.json(comparisons);
      }
      default:
        return new Response(null, { status: 404 });
    }
  },
};

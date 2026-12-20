import * as schema from '@cc/api-db/schema';
import { drizzle } from 'drizzle-orm/d1';
import { loadLoanBundle, toLoanBase } from '../../src/personal/contractLoans';
import { loadLoanHistory, loanHistoryView, requireLoanHistory } from '../../src/personal/loanHistory';
import { migrateLoan } from '../../src/personal/loanMigration';
import { AS_OF, databaseSnapshot, legacySnapshot, LEGACY_LOANS, seedLegacyLoans } from './loanMigration';

const dates = [AS_OF, '2026-12-22', '2026-12-24'];

export default {
  async fetch(request: Request, { DB }: { DB: D1Database }) {
    const db = drizzle(DB, { schema });
    switch (new URL(request.url).pathname) {
      case '/seed':
        await seedLegacyLoans(DB);
        return new Response(null, { status: 204 });
      case '/snapshot':
        return Response.json({ legacy: await legacySnapshot(DB), database: await databaseSnapshot(DB) });
      case '/dry-run':
      case '/cutover': {
        const reports = [];
        const dryRun = new URL(request.url).pathname === '/dry-run';
        for (const [loanId] of LEGACY_LOANS) reports.push(await migrateLoan(db, loanId, AS_OF, dryRun));
        return Response.json(reports);
      }
      case '/principal-comparison': {
        const comparisons = [];
        for (const [loanId, userId] of LEGACY_LOANS) {
          const bundle = (await loadLoanBundle(db, userId, loanId))!;
          const { loan, rates, fees, payments, figures, disbursements } = bundle;
          const history = requireLoanHistory(await loadLoanHistory(db, userId, loanId));
          for (const date of dates) {
            const expected = loanId === 'unconfigured' ? loan.principal
              : toLoanBase(loan, rates, fees, payments, figures, date, disbursements).state.principalLeft;
            comparisons.push({ loanId, date, expected, actual: loanHistoryView(history, date).principal });
          }
        }
        return Response.json(comparisons);
      }
      default:
        return new Response(null, { status: 404 });
    }
  },
};

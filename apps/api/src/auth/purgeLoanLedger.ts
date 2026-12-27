import { inArray } from 'drizzle-orm';
import type { Db } from '@cc/api-db/client';
import {
  personalLoanObligations,
  personalLoanPaymentAllocations,
  personalLoanPrincipalAnchors,
  personalLoanSettings,
  personalReservationArchive,
  personalReservationHoldings,
  personalReservationMovements,
  personalReservations,
  personalWriteReceipts,
} from '@cc/api-db/schema';

/** Delete restricted children before deleting the Book's transactions, wallets, loans or user. */
export function purgeLoanLedgerStatements(db: Db, ownerIds: string[]) {
  return [
    personalLoanPaymentAllocations,
    personalLoanObligations,
    personalLoanPrincipalAnchors,
    personalLoanSettings,
    personalReservationArchive,
    personalReservationMovements,
    personalReservationHoldings,
    personalReservations,
    personalWriteReceipts,
  ].map((table) => db.delete(table).where(inArray(table.userId, ownerIds)));
}

import { sql } from 'drizzle-orm';
import { personalTransactions as tx } from '@cc/api-db/schema';

// Older restores lost the external reference. The owner's saving still identifies its interest.
export const transactionReference = sql<string | null>`coalesce(${tx.externalRef},
  CASE WHEN ${tx.type} = 'income' THEN (
    SELECT 'deposit:' || d.id || ':interest' FROM personal_term_deposits d
    WHERE d.user_id = personal_transactions.user_id AND d.interest_tx_id = personal_transactions.id
  ) END)`;

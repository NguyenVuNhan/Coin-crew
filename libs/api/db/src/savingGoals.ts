import { nowIso } from '@cc/api-util/ids';
import type { BatchItem } from 'drizzle-orm/batch';
import { and, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from './client';
import { personalSavingGoals } from './schema';

/**
 * Batch item that remembers which of the user's dated saving goals are full: wallet cash plus active
 * deposits. Put it last in a batch, because closing a deposit briefly holds its money twice.
 * Group money assigned to the wallet is not seen here.
 */
export function markReachedGoals(db: Db, userId: string): BatchItem<'sqlite'> {
  return db
    .update(personalSavingGoals)
    .set({ reachedAt: nowIso() })
    .where(
      and(
        eq(personalSavingGoals.userId, userId),
        isNotNull(personalSavingGoals.targetDate),
        isNull(personalSavingGoals.reachedAt),
        gt(personalSavingGoals.targetAmount, 0),
        sql`(SELECT w.start_amount FROM personal_wallets w WHERE w.id = personal_saving_goals.wallet_id)
          + coalesce((SELECT b.personal_net FROM personal_wallet_balances b WHERE b.wallet_id = personal_saving_goals.wallet_id), 0)
          + coalesce((SELECT sum(d.amount) FROM personal_term_deposits d
              WHERE d.user_id = ${userId} AND d.wallet_id = personal_saving_goals.wallet_id AND d.status = 'active'), 0)
          >= personal_saving_goals.target_amount`,
      ),
    ) as unknown as BatchItem<'sqlite'>;
}

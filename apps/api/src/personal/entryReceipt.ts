import type { Db } from '@cc/api-db/client';
import { personalVersionExpr } from '@cc/api-db/personalSync';
import { ApiError } from '@cc/api-util/errors';
import { sha256Hex } from '@cc/api-util/ids';
import type { BatchItem } from 'drizzle-orm/batch';
import type { SQL } from 'drizzle-orm';
import { isLoanRevisionConflict } from './loanHistory';
import { commitGuardedWrite, commitWithWriteReceipt } from './writeGuards';

type PreparedEntryResult<T> = { items: (version: SQL) => BatchItem<'sqlite'>[]; result: T };

export async function commitEntryResult<T>(
  db: Db, userId: string, requestId: string | undefined, command: unknown, now: string,
  prepare: () => Promise<PreparedEntryResult<T>>,
): Promise<T> {
  try {
    if (requestId) {
      const fingerprint = await sha256Hex(JSON.stringify(command));
      return await commitWithWriteReceipt(db, userId, requestId, fingerprint, now, async () => {
        const { items, result } = await prepare();
        return { items: items(personalVersionExpr(userId)), result };
      });
    }
    const { items, result } = await prepare();
    await commitGuardedWrite(db, userId, items);
    return result;
  } catch (err) {
    if (isLoanRevisionConflict(err)) throw new ApiError('CONFLICT', 409, 'Loan changed');
    throw err;
  }
}

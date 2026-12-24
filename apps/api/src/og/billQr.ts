import { and, eq } from 'drizzle-orm';
import type { ExpenseView } from '@cc/core';
import { buildVietQrPayload, buildTransferNote } from '@cc/api-domain';
import { equalBillShare, isFundPaid, isPlanningExpense } from '@cc/core';
import type { Db } from '@cc/api-db/client';
import { bankDetails, participants } from '@cc/api-db/schema';
import type { TripSnapshot } from '../trips/snapshot';

/**
 * The VietQR payload of the person who paid a sport bill, for the link preview. It asks for the amount when everyone
 * owes the same, and for no amount when the shares differ. Null when it is not a sport bill, the fund paid it, or the
 * payer has no approved bank details.
 */
export async function billQrPayload(db: Db, snapshot: TripSnapshot, expense: ExpenseView): Promise<string | null> {
  if (!expense.meta?.sport || isFundPaid(expense) || isPlanningExpense(expense)) return null;

  const payer = await db
    .select({ id: participants.id, userId: participants.userId })
    .from(participants)
    .where(and(eq(participants.id, expense.payerId), eq(participants.tripId, snapshot.trip.id)))
    .get();
  if (!payer) return null;

  const bank = await db
    .select({ bin: bankDetails.bin, accountNumber: bankDetails.accountNumber })
    .from(bankDetails)
    .where(
      and(
        payer.userId !== null ? eq(bankDetails.userId, payer.userId) : eq(bankDetails.participantId, payer.id),
        eq(bankDetails.status, 'approved'),
      ),
    )
    .get();
  if (!bank) return null;

  let amount = equalBillShare(expense) ?? 0;
  if (snapshot.trip.roundTransfers && amount > 0) {
    amount = amount <= 500 ? 0 : Math.round(amount / 1000) * 1000;
  }
  return buildVietQrPayload({
    bin: bank.bin,
    accountNumber: bank.accountNumber,
    amount,
    note: buildTransferNote({ group: snapshot.trip.name, purpose: expense.description }),
  });
}

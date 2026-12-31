import { and, eq, inArray, isNull } from 'drizzle-orm';
import { SHARING_TEXT_VERSION, type SharingAnswer, type SharingPurpose } from '@cc/core';
import { issuePermit, type SharingPermit } from '@cc/api-util/outgoing';
import type { Db } from './client';
import { personalCaptureConsent as consent, users } from './schema';

export function effectiveAnswer(
  purpose: SharingPurpose, choice: string | null, version: number | null,
): SharingAnswer {
  if (choice === 'no') return 'no';
  return choice === 'yes' && version === SHARING_TEXT_VERSION[purpose] ? 'yes' : null;
}

export interface StoredSharing {
  answers: Record<SharingPurpose, SharingAnswer>;
  outdated: SharingPurpose[];
}

function stored(row?: typeof consent.$inferSelect): StoredSharing {
  const outdated: SharingPurpose[] = [];
  function answer(purpose: SharingPurpose, choice: string | null = null, version: number | null = null) {
    const value = effectiveAnswer(purpose, choice, version);
    if (choice === 'yes' && !value) outdated.push(purpose);
    return value;
  }
  const answers = {
    messages: answer('messages', row?.choice, row?.messagesTextVersion),
    samples: answer('samples', row?.samplesChoice, row?.samplesTextVersion),
    bookingPictures: answer('bookingPictures', row?.bookingPicturesChoice, row?.bookingPicturesTextVersion),
  };
  return { answers, outdated };
}

export async function readSharing(db: Db, userId: string): Promise<StoredSharing> {
  return stored(await db.select().from(consent).where(eq(consent.userId, userId)).get());
}

export async function sharingPermit(
  db: Db, userId: string, purpose: SharingPurpose,
): Promise<SharingPermit | null> {
  return (await sharingPermits(db, [userId], purpose)).get(userId) ?? null;
}

export async function sharingPermits(
  db: Db, userIds: string[], purpose: SharingPurpose,
): Promise<Map<string, SharingPermit>> {
  const permits = new Map<string, SharingPermit>();
  if (!userIds.length || userIds.length > 50) return permits;
  try {
    const rows = await db.select({ consent }).from(consent)
      .innerJoin(users, eq(users.id, consent.userId))
      .where(and(inArray(consent.userId, userIds), isNull(users.deleteAfter)));
    for (const { consent: row } of rows) {
      if (stored(row).answers[purpose] === 'yes') {
        permits.set(row.userId, issuePermit(row.userId, purpose));
      }
    }
    return permits;
  } catch {
    return new Map();
  }
}

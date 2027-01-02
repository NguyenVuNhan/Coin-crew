import { and, asc, desc, eq, gt, inArray, isNull, notExists, or, sql } from 'drizzle-orm';
import type {
  AuthProvider,
  ClaimStatus,
  IncomingMergeRequest,
  JoiningMergeRequest,
  MeResponse,
  MeUserView,
  OutgoingMergeRequest,
} from '@cc/core';
import { isThemeId } from '@cc/core';
import type { Db } from '@cc/api-db/client';
import { alias } from 'drizzle-orm/sqlite-core';
import {
  accountMergeRequests,
  participants,
  personalTransactions,
  personalWallets,
  transactions,
  trips,
  users,
} from '@cc/api-db/schema';
import type { Env } from '@cc/api-db/env';
import { nowIso } from '@cc/api-util/ids';
import type { UserRow } from './session';
import { isPersonalAreaOn } from './personal';

export function zaloConfigured(env: Env): boolean {
  return Boolean(env.ZALO_APP_ID && env.ZALO_APP_SECRET);
}

export function providersOf(user: Pick<UserRow, 'googleSub' | 'zaloSub'>): AuthProvider[] {
  const providers: AuthProvider[] = [];
  if (user.googleSub != null) {
    providers.push('google');
  }
  if (user.zaloSub != null) {
    providers.push('zalo');
  }
  return providers;
}

export function toMeUserView(user: UserRow): MeUserView {
  return {
    id: user.id,
    email: user.email ?? null,
    name: user.name,
    gender: (user.gender as 'M' | 'F' | null) ?? null,
    avatarUrl: user.avatarUrl ?? null,
    theme: isThemeId(user.theme) ? user.theme : null,
    consentAt: user.consentAt ?? null,
    deleteAfter: user.deleteAfter ?? null,
    providers: providersOf(user),
    zaloName: user.zaloName ?? null,
  };
}

export function pictureImportFor(list: string | undefined, userId: string): Pick<MeResponse, 'pictureImport'> {
  const ids = (list ?? '').split(',').map((id) => id.trim());
  if (ids.includes(userId)) return { pictureImport: 'check' };
  return ids.includes('*') ? { pictureImport: 'on' } : {};
}

export async function buildMeResponse(
  db: Db,
  env: Env,
  user: UserRow | null,
): Promise<MeResponse> {
  const signIn = { zalo: zaloConfigured(env) };

  if (!user) {
    return {
      user: null,
      signIn,
      mergeRequests: { incoming: [], outgoing: [] },
    };
  }

  const now = nowIso();
  const survivorUser = alias(users, 'survivor_user');
  const mergedUser = alias(users, 'merged_user');
  const claimParticipant = alias(participants, 'claim_participant');

  const [mergeRows, personalAreaOn] = await Promise.all([
    db
      .select({
        id: accountMergeRequests.id,
        survivorUserId: accountMergeRequests.survivorUserId,
        mergedUserId: accountMergeRequests.mergedUserId,
        provider: accountMergeRequests.provider,
        status: accountMergeRequests.status,
        initiatedBy: accountMergeRequests.initiatedBy,
        expiresAt: accountMergeRequests.expiresAt,
        dismissedAt: accountMergeRequests.dismissedAt,
        otherName: accountMergeRequests.otherName,
        identityLabel: accountMergeRequests.identityLabel,
        claimTripId: accountMergeRequests.claimTripId,
        claimParticipantId: accountMergeRequests.claimParticipantId,
        createdAt: accountMergeRequests.createdAt,
        survivorId: survivorUser.id,
        survivorName: survivorUser.name,
        survivorAvatarUrl: survivorUser.avatarUrl,
        survivorEmail: survivorUser.email,
        survivorGoogleSub: survivorUser.googleSub,
        survivorZaloSub: survivorUser.zaloSub,
        mergedId: mergedUser.id,
        mergedName: mergedUser.name,
        mergedZaloName: mergedUser.zaloName,
        mergedAvatarUrl: mergedUser.avatarUrl,
        claimParticipantName: claimParticipant.name,
      })
      .from(accountMergeRequests)
      .leftJoin(survivorUser, eq(survivorUser.id, accountMergeRequests.survivorUserId))
      .leftJoin(mergedUser, eq(mergedUser.id, accountMergeRequests.mergedUserId))
      .leftJoin(claimParticipant, eq(claimParticipant.id, accountMergeRequests.claimParticipantId))
      .where(
        and(
          gt(accountMergeRequests.expiresAt, now),
          or(
            and(
              eq(accountMergeRequests.mergedUserId, user.id),
              eq(accountMergeRequests.status, 'pending'),
            ),
            and(
              eq(accountMergeRequests.survivorUserId, user.id),
              eq(accountMergeRequests.initiatedBy, 'survivor'),
              inArray(accountMergeRequests.status, ['pending', 'accepted', 'declined']),
              isNull(accountMergeRequests.dismissedAt),
            ),
            and(
              eq(accountMergeRequests.survivorUserId, user.id),
              eq(accountMergeRequests.initiatedBy, 'merged'),
              eq(accountMergeRequests.status, 'pending'),
            ),
          ),
        ),
      )
      .orderBy(desc(accountMergeRequests.createdAt)),

    isPersonalAreaOn(db, user.id),
  ]);

  const incomingRows: {
    id: string;
    provider: AuthProvider;
    expiresAt: string;
    survivorId: string;
    survivorName: string;
    survivorAvatarUrl: string | null;
    survivorEmail: string | null;
    survivorGoogleSub: string | null;
    survivorZaloSub: string | null;
  }[] = [];
  const outgoingRows: {
    id: string;
    provider: AuthProvider;
    status: 'pending' | 'accepted' | 'declined' | 'cancelled';
    expiresAt: string;
    otherName: string | null;
    identityLabel: string | null;
    mergedName: string | null;
    createdAt: string;
  }[] = [];
  const joiningRows: {
    id: string;
    expiresAt: string;
    mergedUserId: string;
    zaloName: string;
    zaloAccountName: string | null;
    zaloAvatarUrl: string | null;
  }[] = [];
  let claimRow:
    | {
        id: string;
        tripId: string | null;
        participantId: string | null;
        name: string | null;
        expiresAt: string;
      }
    | undefined;

  for (const r of mergeRows) {
    if (
      r.mergedUserId === user.id &&
      r.status === 'pending' &&
      r.initiatedBy === 'survivor' &&
      r.survivorId != null &&
      r.survivorName != null
    ) {
      incomingRows.push({
        id: r.id,
        provider: r.provider,
        expiresAt: r.expiresAt,
        survivorId: r.survivorId,
        survivorName: r.survivorName,
        survivorAvatarUrl: r.survivorAvatarUrl,
        survivorEmail: r.survivorEmail,
        survivorGoogleSub: r.survivorGoogleSub,
        survivorZaloSub: r.survivorZaloSub,
      });
    }
    if (
      r.survivorUserId === user.id &&
      (r.status === 'pending' || r.status === 'accepted' || r.status === 'declined') &&
      r.dismissedAt === null &&
      r.initiatedBy === 'survivor'
    ) {
      outgoingRows.push({
        id: r.id,
        provider: r.provider,
        status: r.status,
        expiresAt: r.expiresAt,
        otherName: r.otherName,
        identityLabel: r.identityLabel,
        mergedName: r.mergedName,
        createdAt: r.createdAt,
      });
    }
    if (
      r.survivorUserId === user.id &&
      r.status === 'pending' &&
      r.initiatedBy === 'merged' &&
      r.mergedId != null &&
      r.mergedName != null
    ) {
      joiningRows.push({
        id: r.id,
        expiresAt: r.expiresAt,
        mergedUserId: r.mergedUserId,
        zaloName: r.mergedName,
        zaloAccountName: r.mergedZaloName,
        zaloAvatarUrl: r.mergedAvatarUrl,
      });
    }
    if (
      !claimRow &&
      r.mergedUserId === user.id &&
      r.status === 'pending' &&
      r.initiatedBy === 'merged'
    ) {
      claimRow = {
        id: r.id,
        tripId: r.claimTripId,
        participantId: r.claimParticipantId,
        name: r.claimParticipantName,
        expiresAt: r.expiresAt,
      };
    }
  }

  const seenProviders = new Set<AuthProvider>();
  const outgoing: OutgoingMergeRequest[] = [];
  for (const r of outgoingRows) {
    if (seenProviders.has(r.provider)) {
      continue;
    }
    seenProviders.add(r.provider);
    const providerLabel = r.provider === 'google' ? 'Google' : 'Zalo';
    outgoing.push({
      id: r.id,
      provider: r.provider,
      status: r.status as 'pending' | 'accepted' | 'declined',
      expiresAt: r.expiresAt,
      otherName: r.otherName ?? r.mergedName ?? providerLabel,
      identityLabel: r.identityLabel ?? providerLabel,
    });
  }

  const claim: ClaimStatus | null =
    claimRow && claimRow.tripId && claimRow.participantId
      ? {
          id: claimRow.id,
          tripId: claimRow.tripId,
          participantId: claimRow.participantId,
          name: claimRow.name ?? '',
          expiresAt: claimRow.expiresAt,
        }
      : null;

  const incomingUserIds =
    incomingRows.length > 0
      ? Array.from(new Set([user.id, ...incomingRows.map((r) => r.survivorId)]))
      : [];

  const joiningUserIds =
    joiningRows.length > 0
      ? Array.from(new Set([user.id, ...joiningRows.map((r) => r.mergedUserId)]))
      : [];

  const toPerson = alias(participants, 'to_person');
  const toMember = alias(participants, 'to_member');
  const joiningIds = joiningRows.map((r) => r.id);

  const [groupCounts, personalDataRows, joiningParticipantRows, autoConfirmRows] = await Promise.all([
    incomingUserIds.length > 0
      ? db
          .select({
            userId: participants.userId,
            n: sql<number>`count(*)`,
          })
          .from(participants)
          .where(
            and(
              eq(participants.status, 'active'),
              inArray(participants.userId, incomingUserIds),
            ),
          )
          .groupBy(participants.userId)
      : Promise.resolve([]),

    incomingRows.length > 0
      ? db
          .select({
            hasData: sql<number>`CASE WHEN EXISTS (SELECT 1 FROM ${personalWallets} WHERE ${personalWallets.userId} = ${user.id}) OR EXISTS (SELECT 1 FROM ${personalTransactions} WHERE ${personalTransactions.userId} = ${user.id}) THEN 1 ELSE 0 END`,
          })
          .from(users)
          .where(eq(users.id, user.id))
          .limit(1)
      : Promise.resolve([]),

    joiningUserIds.length > 0
      ? db
          .select({
            userId: participants.userId,
            tripId: trips.id,
            tripName: trips.name,
            participantName: participants.name,
            sortOrder: participants.sortOrder,
          })
          .from(participants)
          .innerJoin(trips, eq(trips.id, participants.tripId))
          .where(
            and(
              eq(participants.status, 'active'),
              inArray(participants.userId, joiningUserIds),
            ),
          )
          .orderBy(asc(trips.name), asc(trips.id), asc(participants.sortOrder))
      : Promise.resolve([]),

    // The same rows `mergeUsers` confirms on accept: claim payments still waiting, to someone who isn't a member.
    joiningIds.length > 0
      ? db
          .select({
            requestId: transactions.claimRequestId,
            paymentId: transactions.id,
            amount: transactions.amount,
            tripName: trips.name,
            toName: toPerson.name,
          })
          .from(transactions)
          .innerJoin(trips, eq(trips.id, transactions.tripId))
          .innerJoin(toPerson, eq(toPerson.id, transactions.toId))
          .where(
            and(
              inArray(transactions.claimRequestId, joiningIds),
              eq(transactions.status, 'says_paid'),
              eq(transactions.isLatest, 1),
              notExists(
                db
                  .select({ id: toMember.id })
                  .from(toMember)
                  .where(
                    and(
                      eq(toMember.id, transactions.toId),
                      sql`${toMember.userId} IS NOT NULL`,
                      eq(toMember.status, 'active'),
                    ),
                  ),
              ),
            ),
          )
          .orderBy(asc(transactions.createdAt))
      : Promise.resolve([]),
  ]);

  const groupCountMap = new Map<string, number>();
  for (const row of groupCounts) {
    if (row.userId) {
      groupCountMap.set(row.userId, Number(row.n));
    }
  }

  const hasPersonalData = Boolean(personalDataRows[0]?.hasData);

  const incoming: IncomingMergeRequest[] = incomingRows.map((r) => {
    const P = r.provider;
    const Q: AuthProvider = P === 'google' ? 'zalo' : 'google';
    const survivorHasQ = Q === 'google' ? r.survivorGoogleSub != null : r.survivorZaloSub != null;
    const userHasQ = Q === 'google' ? user.googleSub != null : user.zaloSub != null;

    const released: IncomingMergeRequest['released'] =
      survivorHasQ && userHasQ
        ? [
            {
              provider: Q,
              email: Q === 'google' ? user.email ?? null : null,
            },
          ]
        : [];

    return {
      id: r.id,
      provider: r.provider,
      expiresAt: r.expiresAt,
      survivor: {
        name: r.survivorName,
        avatarUrl: r.survivorAvatarUrl ?? null,
        email: r.survivorEmail ?? null,
        providers: providersOf({
          googleSub: r.survivorGoogleSub,
          zaloSub: r.survivorZaloSub,
        }),
      },
      groups: {
        survivor: groupCountMap.get(r.survivorId) ?? 0,
        merged: groupCountMap.get(user.id) ?? 0,
      },
      released,
      hasPersonalData,
    };
  });

  const yourParticipantsByTrip = new Map<string, string>();
  for (const row of joiningParticipantRows) {
    if (row.userId === user.id && !yourParticipantsByTrip.has(row.tripId)) {
      yourParticipantsByTrip.set(row.tripId, row.participantName);
    }
  }

  const joining: JoiningMergeRequest[] = joiningRows.map((r) => {
    const zaloRows = joiningParticipantRows.filter((row) => row.userId === r.mergedUserId);
    const groups: { tripId: string; name: string }[] = [];
    const collapsing: { tripId: string; name: string; zaloPersonName: string; yourPersonName: string }[] = [];
    const seenGroupTripIds = new Set<string>();
    const seenCollapsingTripIds = new Set<string>();

    for (const row of zaloRows) {
      if (!seenGroupTripIds.has(row.tripId)) {
        seenGroupTripIds.add(row.tripId);
        groups.push({ tripId: row.tripId, name: row.tripName });
      }
      const yourPersonName = yourParticipantsByTrip.get(row.tripId);
      if (yourPersonName && !seenCollapsingTripIds.has(row.tripId)) {
        seenCollapsingTripIds.add(row.tripId);
        collapsing.push({
          tripId: row.tripId,
          name: row.tripName,
          zaloPersonName: row.participantName,
          yourPersonName,
        });
      }
    }

    return {
      id: r.id,
      expiresAt: r.expiresAt,
      zalo: {
        name: (r.zaloAccountName && r.zaloAccountName.trim()) || r.zaloName,
        avatarUrl: r.zaloAvatarUrl ?? null,
      },
      groups,
      collapsing,
      autoConfirm: autoConfirmRows
        .filter((a) => a.requestId === r.id)
        .map((a) => ({ paymentId: a.paymentId, tripName: a.tripName, toName: a.toName, amount: a.amount })),
    };
  });

  return {
    user: toMeUserView(user),
    signIn,
    mergeRequests: {
      incoming,
      outgoing,
      joining,
      claim,
    },
    ...(personalAreaOn ? { personalArea: true, ...pictureImportFor(env.PICTURE_IMPORT_USERS, user.id) } : {}),
  };
}

import { Hono } from 'hono';
import { and, eq, or } from 'drizzle-orm';
import { isThemeId } from '@cc/core';
import { type LinkResponse } from '@cc/core-groups';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import { participants, trips } from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { resolveGuestSlot } from '@cc/api-auth/actor';
import { ApiError } from '@cc/api-util/errors';

export function accessRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/links/:token', async (c) => {
    const token = c.req.param('token');
    const db = getDb(c.env);
    const trip = await db
      .select()
      .from(trips)
      .where(or(eq(trips.groupToken, token), eq(trips.viewToken, token)))
      .get();

    // A personal ledger's tokens are never shown and never open anything.
    if (!trip || trip.preset === 'direct') {
      throw new ApiError('LINK_DEAD', 410, 'This link no longer works. Ask the organiser for a new one.');
    }

    const access = trip.groupToken === token ? 'group' : 'view';
    const user = await getSessionUser(c);

    let me: NonNullable<LinkResponse['me']> | null = null;

    if (user) {
      const participant = await db
        .select({ id: participants.id })
        .from(participants)
        .where(
          and(
            eq(participants.tripId, trip.id),
            eq(participants.userId, user.id),
            eq(participants.status, 'active'),
          ),
        )
        .get();

      if (participant) {
        me = {
          kind: 'member',
          participantId: participant.id,
          participantPending: false,
        };
      }
    }

    if (!me && access === 'group') {
      const { participantId, participantPending } = await resolveGuestSlot(db, c.get('deviceHash'), trip.id, user?.id ?? null);

      me = {
        kind: 'guest',
        participantId,
        participantPending,
      };
    }

    if (!me) {
      me = {
        kind: 'viewer',
        participantId: null,
        participantPending: false,
      };
    }

    const body: LinkResponse = {
      tripId: trip.id,
      tripName: trip.name,
      access,
      theme: isThemeId(trip.theme) ? trip.theme : null,
      archived: trip.archivedAt !== null,
      me,
    };
    return c.json(body);
  });

  return app;
}

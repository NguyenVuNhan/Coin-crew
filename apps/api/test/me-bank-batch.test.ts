import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import type { MyBankResponse } from '@cc/core-groups';
import { call, json, memberSid } from './helpers';

describe('PUT /api/me/bank batching across many groups (ST-21)', () => {
  it('saves bank details for a user in 30 active groups + 2 archived groups, bumps active versions once, writes activity rows, and leaves archived groups untouched', async () => {
    const userId = 'u-bank-30';
    const sid = await memberSid(userId, 'Many Groups User');
    const headers = { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' };

    const activeTrips: { tripId: string; participantId: string }[] = [];
    for (let i = 0; i < 30; i++) {
      const tripId = `t-bank-active-${i}`;
      const participantId = `p-bank-active-${i}`;
      activeTrips.push({ tripId, participantId });

      await env.DB.prepare(
        'INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, 0, ?)',
      )
        .bind(
          tripId,
          `Active Group ${i}`,
          'VND',
          userId,
          `gtok-bank-a-${i}`,
          `vtok-bank-a-${i}`,
          '2026-10-12T00:00:00.000Z',
        )
        .run();

      await env.DB.prepare(
        "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 'active', 0, ?)",
      )
        .bind(participantId, tripId, 'Many Groups User', 'many groups user', userId, '2026-10-12T00:00:00.000Z')
        .run();
    }

    const archivedTrips: { tripId: string; participantId: string }[] = [];
    for (let i = 0; i < 2; i++) {
      const tripId = `t-bank-archived-${i}`;
      const participantId = `p-bank-archived-${i}`;
      archivedTrips.push({ tripId, participantId });

      await env.DB.prepare(
        'INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at, archived_at) VALUES (?, ?, ?, 1, ?, ?, ?, 5, ?, ?)',
      )
        .bind(
          tripId,
          `Archived Group ${i}`,
          'VND',
          userId,
          `gtok-bank-arch-${i}`,
          `vtok-bank-arch-${i}`,
          '2026-10-12T00:00:00.000Z',
          '2026-10-15T00:00:00.000Z',
        )
        .run();

      await env.DB.prepare(
        "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 'active', 0, ?)",
      )
        .bind(participantId, tripId, 'Many Groups User', 'many groups user', userId, '2026-10-12T00:00:00.000Z')
        .run();
    }

    const res = await call('/api/me/bank', {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        bin: '970436',
        accountNumber: '0123456789',
        holderName: 'NGUYEN VAN A',
        consent: true,
      }),
    });
    expect(res.status).toBe(204);

    // Bank details persisted
    const getRes = await call('/api/me/bank', { headers: { Cookie: `sid=${sid}` } });
    expect(getRes.status).toBe(200);
    expect(await json<MyBankResponse>(getRes)).toEqual({
      bin: '970436',
      accountNumber: '0123456789',
      holderName: 'NGUYEN VAN A',
    });

    // Every active group's version bumped once and has one bank_submitted activity row
    for (const { tripId, participantId } of activeTrips) {
      const tripRow = await env.DB.prepare('SELECT version FROM trips WHERE id = ?')
        .bind(tripId)
        .first<{ version: number }>();
      expect(tripRow?.version).toBe(1);

      const actRows = await env.DB.prepare(
        "SELECT actor_participant_id, actor_user_id, action, details_json FROM activity WHERE trip_id = ? AND action = 'bank_submitted'",
      )
        .bind(tripId)
        .all<{ actor_participant_id: string; actor_user_id: string; action: string; details_json: string }>();
      expect(actRows.results).toHaveLength(1);
      expect(actRows.results[0]).toEqual({
        actor_participant_id: participantId,
        actor_user_id: userId,
        action: 'bank_submitted',
        details_json: JSON.stringify({ member: true }),
      });
    }

    // Archived groups untouched
    for (const { tripId } of archivedTrips) {
      const tripRow = await env.DB.prepare('SELECT version FROM trips WHERE id = ?')
        .bind(tripId)
        .first<{ version: number }>();
      expect(tripRow?.version).toBe(5);

      const actRows = await env.DB.prepare(
        "SELECT id FROM activity WHERE trip_id = ? AND action = 'bank_submitted'",
      )
        .bind(tripId)
        .all<{ id: string }>();
      expect(actRows.results).toHaveLength(0);
    }
  });
});

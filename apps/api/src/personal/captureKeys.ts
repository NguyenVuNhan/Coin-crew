import { Hono } from 'hono';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import { personalCaptureKeys } from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, newToken, nowIso, sha256Hex } from '@cc/api-util/ids';
import type { CaptureKeyCreated, CaptureKeysResponse, CaptureKeyView } from '@cc/core-capture';
import { name1to40, parseJson } from './validate';

const MAX_ACTIVE_CAPTURE_KEYS = 10;

function toCaptureKeyView(row: {
  id: string;
  name: string;
  last4: string;
  createdAt: string;
  lastUsedAt: string | null;
}): CaptureKeyView {
  return {
    id: row.id,
    name: row.name,
    last4: row.last4,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}

/**
 * Query cost: 1. Authenticates a `Bearer cck_...` capture key against `personal_capture_keys`
 * with SHA-256 via `crypto.subtle` and no caching so revocations take effect immediately.
 */
export async function authenticateCaptureKey(
  db: Db,
  header: string | undefined,
): Promise<{ keyId: string; userId: string }> {
  const match = header?.match(/^Bearer\s+(\S+)$/i);
  const secret = match?.[1];
  if (!secret || !secret.startsWith('cck_')) {
    throw new ApiError('BAD_KEY', 401, 'Khoá không hợp lệ hoặc đã bị thu hồi.');
  }

  const keyHash = await sha256Hex(secret);
  const row = await db
    .select({
      id: personalCaptureKeys.id,
      userId: personalCaptureKeys.userId,
      revokedAt: personalCaptureKeys.revokedAt,
    })
    .from(personalCaptureKeys)
    .where(eq(personalCaptureKeys.keyHash, keyHash))
    .get();

  if (!row || row.revokedAt !== null) {
    throw new ApiError('BAD_KEY', 401, 'Khoá không hợp lệ hoặc đã bị thu hồi.');
  }

  return { keyId: row.id, userId: row.userId };
}

export function captureKeyRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // Query cost: 1
  app.get('/me/personal/capture/keys', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);

    const rows = await db
      .select({
        id: personalCaptureKeys.id,
        name: personalCaptureKeys.name,
        last4: personalCaptureKeys.last4,
        createdAt: personalCaptureKeys.createdAt,
        lastUsedAt: personalCaptureKeys.lastUsedAt,
      })
      .from(personalCaptureKeys)
      .where(and(eq(personalCaptureKeys.userId, user.id), isNull(personalCaptureKeys.revokedAt)))
      .orderBy(desc(personalCaptureKeys.createdAt))
      .all();

    const body: CaptureKeysResponse = {
      keys: rows.map(toCaptureKeyView),
    };
    return c.json(body, 200);
  });

  // Query cost: 2
  app.post('/me/personal/capture/keys', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const raw = await parseJson<Record<string, unknown>>(c);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    const name = name1to40(raw.name);

    const db = getDb(c.env);
    const active = await db
      .select({ id: personalCaptureKeys.id })
      .from(personalCaptureKeys)
      .where(and(eq(personalCaptureKeys.userId, user.id), isNull(personalCaptureKeys.revokedAt)))
      .all();

    if (active.length >= MAX_ACTIVE_CAPTURE_KEYS) {
      throw new ApiError(
        'TOO_MANY_KEYS',
        422,
        'Maximum 10 active capture keys',
      );
    }

    const secret = `cck_${newToken()}`;
    const last4 = secret.slice(-4);
    const keyHash = await sha256Hex(secret);
    const id = newId();
    const createdAt = nowIso();

    await db
      .insert(personalCaptureKeys)
      .values({
        id,
        userId: user.id,
        name,
        keyHash,
        last4,
        createdAt,
        lastUsedAt: null,
        revokedAt: null,
      })
      .run();

    const body: CaptureKeyCreated = {
      key: {
        id,
        name,
        last4,
        createdAt,
        lastUsedAt: null,
      },
      secret,
    };
    return c.json(body, 201);
  });

  // Query cost: 1
  app.post('/me/personal/capture/keys/:id/revoke', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);
    const now = nowIso();

    const updated = await db
      .update(personalCaptureKeys)
      .set({ revokedAt: now })
      .where(
        and(
          eq(personalCaptureKeys.id, id),
          eq(personalCaptureKeys.userId, user.id),
          isNull(personalCaptureKeys.revokedAt),
        ),
      )
      .returning({ id: personalCaptureKeys.id })
      .get();

    if (!updated) {
      throw new ApiError('NOT_FOUND', 404, 'Capture key not found');
    }

    return c.body(null, 204);
  });

  return app;
}

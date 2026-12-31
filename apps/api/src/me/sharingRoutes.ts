import { Hono } from 'hono';
import { and, eq, isNull, notExists } from 'drizzle-orm';
import { getSessionUser, requireUser } from '@cc/api-auth/session';
import { getDb, type Db } from '@cc/api-db/client';
import type { AppBindings, Env } from '@cc/api-db/env';
import { captureSamples, personalCaptureAiQueue, personalCaptureConsent as consent } from '@cc/api-db/schema';
import { readSharing } from '@cc/api-db/sharing';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import { geminiReady } from '@cc/api-util/outgoing';
import { SHARING_PURPOSES, SHARING_TEXT_VERSION, type SharingChange, type SharingView } from '@cc/core';

async function view(db: Db, userId: string, env: Env): Promise<SharingView> {
  const { answers, outdated } = await readSharing(db, userId);
  const available = {
    messages: geminiReady(env) || !!env.GROQ_API_KEY,
    bookingPictures: geminiReady(env),
    samples: !!env.CAPTURE_SAMPLES_WEBHOOK_URL,
  };
  return { answers, available, askAgain: outdated.filter((p) => available[p]) };
}

function parseChange(body: SharingChange | null): SharingChange {
  if (!body || !SHARING_PURPOSES.includes(body.purpose) ||
      (body.choice !== 'yes' && body.choice !== 'no') || !Number.isInteger(body.textVersion)) {
    throw new ApiError('VALIDATION', 422, 'Lựa chọn không hợp lệ.');
  }
  if (body.choice === 'yes' && body.textVersion !== SHARING_TEXT_VERSION[body.purpose]) {
    throw new ApiError('CONFLICT', 409, 'Vui lòng tải lại và chọn lại.');
  }
  return body;
}

export function deleteWaitingSamples(db: Db, userId: string) {
  return db.delete(captureSamples).where(
    and(eq(captureSamples.ownerUserId, userId), isNull(captureSamples.deliveredAt)),
  );
}

export function sharingRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  app.get('/me/sharing', requireUser, async (c) => {
    const user = (await getSessionUser(c))!;
    return c.json(await view(getDb(c.env), user.id, c.env));
  });

  app.patch('/me/sharing', requireUser, async (c) => {
    const user = (await getSessionUser(c))!;
    const { purpose, choice, textVersion } = parseChange(await c.req.json<SharingChange>().catch(() => null));
    const db = getDb(c.env);
    const version = choice === 'yes' ? textVersion : null;
    const now = nowIso();
    const fields = {
      messages: { choice, messagesTextVersion: version, decidedAt: now },
      samples: { samplesChoice: choice, samplesTextVersion: version, samplesDecidedAt: now },
      bookingPictures: {
        bookingPicturesChoice: choice, bookingPicturesTextVersion: version, bookingPicturesDecidedAt: now,
      },
    }[purpose];
    const save = db.insert(consent).values({ userId: user.id, ...fields })
      .onConflictDoUpdate({ target: consent.userId, set: fields });
    if (purpose === 'messages') {
      // Test the previous value inside the same transaction so repeated yes keeps the queue.
      const current = db.select({ id: consent.userId }).from(consent).where(and(
        eq(consent.userId, user.id), eq(consent.choice, 'yes'), eq(consent.messagesTextVersion, textVersion),
      ));
      await db.batch([
        db.delete(personalCaptureAiQueue).where(and(
          eq(personalCaptureAiQueue.userId, user.id), choice === 'yes' ? notExists(current) : undefined,
        )),
        save,
      ]);
    } else if (purpose === 'samples' && choice === 'no') {
      await db.batch([save, deleteWaitingSamples(db, user.id)]);
    } else {
      await save;
    }
    return c.json(await view(db, user.id, c.env));
  });
  return app;
}

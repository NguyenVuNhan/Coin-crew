import { Hono, type Context } from 'hono';
import { eq } from 'drizzle-orm';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import { personalCaptureAiQueue, personalCaptureConsent } from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import { ANDROID_CAPTURE_APPS, type CaptureSetupView } from '@cc/core';

/** Known packages, matched case-insensitively; the value is stored as sent. */
const KNOWN_APP_PACKAGES = new Set(ANDROID_CAPTURE_APPS.map((app) => app.pkg.toLowerCase()));
const MAX_APPS = 40;

type ConsentRow = {
  choice: 'yes' | 'no' | null;
  appsJson: string | null;
  lastTestAt: string | null;
};

function parseAppsJson(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function toSetupView(row: ConsentRow | undefined): CaptureSetupView {
  if (!row) {
    return { consent: null, apps: [], lastTestAt: null };
  }
  return {
    consent: row.choice === 'yes' || row.choice === 'no' ? row.choice : null,
    apps: parseAppsJson(row.appsJson),
    lastTestAt: row.lastTestAt ?? null,
  };
}

async function parseBodyObject(c: Context): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiError('BAD_INPUT', 400, 'Dữ liệu JSON không hợp lệ.');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('BAD_INPUT', 400, 'Dữ liệu gửi lên không hợp lệ.');
  }
  return raw as Record<string, unknown>;
}

/** Query cost: 1. Reads the account-level capture consent choice. */
export async function readConsent(db: Db, userId: string): Promise<'yes' | 'no' | null> {
  const row = await db
    .select({ choice: personalCaptureConsent.choice })
    .from(personalCaptureConsent)
    .where(eq(personalCaptureConsent.userId, userId))
    .get();
  if (!row || (row.choice !== 'yes' && row.choice !== 'no')) {
    return null;
  }
  return row.choice;
}

export function consentRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // Query cost: 1
  app.get('/me/personal/capture/setup', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);

    const row = await db
      .select({
        choice: personalCaptureConsent.choice,
        appsJson: personalCaptureConsent.appsJson,
        lastTestAt: personalCaptureConsent.lastTestAt,
      })
      .from(personalCaptureConsent)
      .where(eq(personalCaptureConsent.userId, user.id))
      .get();

    return c.json(toSetupView(row), 200);
  });

  // Query cost: 1 (yes) or 2 in 1 batch (no)
  app.put('/me/personal/capture/consent', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const raw = await parseBodyObject(c);
    if (raw.choice !== 'yes' && raw.choice !== 'no') {
      throw new ApiError('BAD_INPUT', 400, 'Lựa chọn phải là yes hoặc no.');
    }
    const choice = raw.choice;
    const now = nowIso();
    const db = getDb(c.env);

    const upsertStmt = db
      .insert(personalCaptureConsent)
      .values({
        userId: user.id,
        choice,
        decidedAt: now,
        appsJson: null,
        lastTestAt: null,
      })
      .onConflictDoUpdate({
        target: personalCaptureConsent.userId,
        set: {
          choice,
          decidedAt: now,
        },
      })
      .returning({
        choice: personalCaptureConsent.choice,
        appsJson: personalCaptureConsent.appsJson,
        lastTestAt: personalCaptureConsent.lastTestAt,
      });

    if (choice === 'no') {
      const [rows] = await db.batch([
        upsertStmt,
        db.delete(personalCaptureAiQueue).where(eq(personalCaptureAiQueue.userId, user.id)),
      ]);
      return c.json(toSetupView(rows[0]), 200);
    }

    const row = await upsertStmt.get();
    return c.json(toSetupView(row), 200);
  });

  // Query cost: 1
  app.put('/me/personal/capture/apps', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const raw = await parseBodyObject(c);
    if (!Array.isArray(raw.apps)) {
      throw new ApiError('BAD_INPUT', 400, 'Danh sách ứng dụng không hợp lệ.');
    }
    if (raw.apps.length > MAX_APPS) {
      throw new ApiError('BAD_INPUT', 400, 'Chọn tối đa 40 ứng dụng.');
    }

    const seen = new Set<string>();
    const apps: string[] = [];
    for (const entry of raw.apps) {
      if (typeof entry !== 'string' || !KNOWN_APP_PACKAGES.has(entry.toLowerCase())) {
        throw new ApiError('BAD_INPUT', 400, 'Tên gói ứng dụng không hợp lệ.');
      }
      if (!seen.has(entry)) {
        seen.add(entry);
        apps.push(entry);
      }
    }

    const db = getDb(c.env);
    const appsJson = JSON.stringify(apps);

    const row = await db
      .insert(personalCaptureConsent)
      .values({
        userId: user.id,
        choice: null,
        decidedAt: null,
        appsJson,
        lastTestAt: null,
      })
      .onConflictDoUpdate({
        target: personalCaptureConsent.userId,
        set: {
          appsJson,
        },
      })
      .returning({
        choice: personalCaptureConsent.choice,
        appsJson: personalCaptureConsent.appsJson,
        lastTestAt: personalCaptureConsent.lastTestAt,
      })
      .get();

    return c.json(toSetupView(row), 200);
  });

  return app;
}

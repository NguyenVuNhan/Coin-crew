import { Hono, type Context } from 'hono';
import { effectiveAnswer } from '@cc/api-db/sharing';
import { deleteWaitingSamples } from '../me/sharingRoutes';
import { eq } from 'drizzle-orm';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import { personalCaptureAiQueue, personalCaptureConsent } from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import { ANDROID_CAPTURE_APPS, type CaptureSetupView } from '@cc/core-capture';

/** Known packages, matched case-insensitively; the value is stored as sent. */
const KNOWN_APP_PACKAGES = new Set(ANDROID_CAPTURE_APPS.map((app) => app.pkg.toLowerCase()));
const MAX_APPS = 40;

type ConsentRow = {
  messagesTextVersion: number | null;
  samplesTextVersion: number | null;
  choice: 'yes' | 'no' | null;
  samplesChoice: 'yes' | 'no' | null;
  appsJson: string | null;
  lastTestAt: string | null;
};

function yesNo(value: unknown): 'yes' | 'no' | null {
  return value === 'yes' || value === 'no' ? value : null;
}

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

/**
 * True when `source` is a known Android app the owner did not pick in setup step 1.
 * The macro covers every supported app, so the app choice lives here and changing it never
 * needs a new macro file. Other sources (the test line, iPhone, JSON clients) and owners
 * with no saved list pass through. Query cost: 0 for other sources, else 1.
 */
export async function isUnpickedCaptureApp(db: Db, userId: string, source: string): Promise<boolean> {
  const pkg = source.trim().toLowerCase();
  if (!KNOWN_APP_PACKAGES.has(pkg)) return false;
  const row = await db
    .select({ appsJson: personalCaptureConsent.appsJson })
    .from(personalCaptureConsent)
    .where(eq(personalCaptureConsent.userId, userId))
    .get();
  const picked = parseAppsJson(row?.appsJson ?? null).map((app) => app.toLowerCase());
  return picked.length > 0 && !picked.includes(pkg);
}

function toSetupView(row: ConsentRow | undefined): CaptureSetupView {
  if (!row) {
    return { consent: null, samples: null, apps: [], lastTestAt: null };
  }
  return {
    consent: effectiveAnswer('messages', row.choice, row.messagesTextVersion),
    samples: effectiveAnswer('samples', row.samplesChoice, row.samplesTextVersion),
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

export function consentRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // Query cost: 1
  app.get('/me/personal/capture/setup', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);

    const row = await db
      .select({
        messagesTextVersion: personalCaptureConsent.messagesTextVersion,
        samplesTextVersion: personalCaptureConsent.samplesTextVersion,
        choice: personalCaptureConsent.choice,
        samplesChoice: personalCaptureConsent.samplesChoice,
        appsJson: personalCaptureConsent.appsJson,
        lastTestAt: personalCaptureConsent.lastTestAt,
      })
      .from(personalCaptureConsent)
      .where(eq(personalCaptureConsent.userId, user.id))
      .get();

    return c.json(toSetupView(row), 200);
  });

  // Legacy yes preserves the existing version. Only a current client can grant permission.
  app.put('/me/personal/capture/consent', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const raw = await parseBodyObject(c);
    // Two answers: { ai, samples }. The older { choice } answers both at once.
    const choice = yesNo(raw.ai ?? raw.choice);
    const samplesChoice = yesNo(raw.samples ?? raw.choice);
    if (choice === null || samplesChoice === null) {
      throw new ApiError('BAD_INPUT', 400, 'Lựa chọn phải là yes hoặc no.');
    }
    const now = nowIso();
    const db = getDb(c.env);

    const upsertStmt = db
      .insert(personalCaptureConsent)
      .values({
        userId: user.id,
        choice,
        samplesChoice,
        samplesDecidedAt: now,
        decidedAt: now,
        appsJson: null,
        lastTestAt: null,
      })
      .onConflictDoUpdate({
        target: personalCaptureConsent.userId,
        set: {
          choice,
          samplesChoice,
          samplesDecidedAt: now,
          ...(choice === 'no' && { messagesTextVersion: null }),
          ...(samplesChoice === 'no' && { samplesTextVersion: null }),
          decidedAt: now,
        },
      })
      .returning({
        messagesTextVersion: personalCaptureConsent.messagesTextVersion,
        samplesTextVersion: personalCaptureConsent.samplesTextVersion,
        choice: personalCaptureConsent.choice,
        samplesChoice: personalCaptureConsent.samplesChoice,
        appsJson: personalCaptureConsent.appsJson,
        lastTestAt: personalCaptureConsent.lastTestAt,
      });

    const [rows] = await db.batch([
      upsertStmt,
      ...(choice === 'no' ? [
        db.delete(personalCaptureAiQueue).where(eq(personalCaptureAiQueue.userId, user.id)),
      ] : []),
      ...(samplesChoice === 'no' ? [deleteWaitingSamples(db, user.id)] : []),
    ]);
    return c.json(toSetupView(rows[0]), 200);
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
        messagesTextVersion: personalCaptureConsent.messagesTextVersion,
        samplesTextVersion: personalCaptureConsent.samplesTextVersion,
        choice: personalCaptureConsent.choice,
        samplesChoice: personalCaptureConsent.samplesChoice,
        appsJson: personalCaptureConsent.appsJson,
        lastTestAt: personalCaptureConsent.lastTestAt,
      })
      .get();

    return c.json(toSetupView(row), 200);
  });

  return app;
}

import type { Context } from 'hono';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { decodeIdToken, generateCodeVerifier, generateState } from 'arctic';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { UpdateProfileInput } from '@cc/api-domain';
import { isThemeId, normalizeName } from '@cc/core';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import { deviceExpenseGrants, deviceParticipants, participants, sessions, trips, users } from '@cc/api-db/schema';
import { ApiError, validationError } from '@cc/api-util/errors';
import { nowIso, sha256Hex } from '@cc/api-util/ids';
import { requestOrigin } from '@cc/api-util/origin';
import { GOOGLE_SCOPES, googleClient } from '@cc/api-auth/google';
import { linkIdentity, requestClaim, upsertIdentity } from '@cc/api-auth/identity';
import { buildMeResponse, toMeUserView } from '@cc/api-auth/me';
import { createSession, getSessionUser, readSessionToken, requireUser, setSessionCookie } from '@cc/api-auth/session';
import { linkZaloSlots } from '@cc/api-auth/zaloSlots';
import {
  exchangeZaloCode,
  fetchZaloProfile,
  zaloAuthorizeUrl,
  zaloConfigured,
  zaloPkce,
  ZaloError,
} from '@cc/api-auth/zalo';

/** Only same-site paths: "/x" but not "//host" or "/\host" (browsers read a backslash as a slash). */
export function safeReturnTo(raw: string | undefined): string {
  if (!raw || !raw.startsWith('/') || /[\\\u0000-\u001f]/.test(raw)) return '/trips';
  const base = 'https://app.invalid';
  const url = new URL(raw, base);
  return url.origin === base ? url.pathname + url.search + url.hash : '/trips';
}

const MAX_AVATAR_URL_LENGTH = 150000;
const ALLOWED_AVATAR_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;
const ALLOWED_AVATAR_HOSTS = ['googleusercontent.com', 'zadn.vn', 'zdn.vn'] as const;

export function isAllowedAvatarUrl(raw: string, currentAvatarUrl: string | null): boolean {
  if (currentAvatarUrl !== null && raw === currentAvatarUrl) return true;
  if (raw.length > MAX_AVATAR_URL_LENGTH) return false;
  if (raw.startsWith('data:')) {
    return ALLOWED_AVATAR_DATA_URL.test(raw);
  }
  // Check the literal authority before URL parsing can strip controls or decode host escapes.
  if (/[\u0000-\u0020\u007f\\]/.test(raw)) return false;
  const match = /^https:\/\/([a-z0-9.-]+)(?::443)?(?:[/?#]|$)/i.exec(raw);
  if (!match?.[1]) return false;
  const host = match[1].toLowerCase();
  if (host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return false;
  return ALLOWED_AVATAR_HOSTS.some((allowed) => host === allowed || host.endsWith('.' + allowed));
}

export function withQuery(path: string, key: string, value: string): string {
  const hashIndex = path.indexOf('#');
  const base = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex);
  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}${key}=${encodeURIComponent(value)}${hash}`;
}

async function parseJson<T>(c: Context): Promise<T> {
  try {
    return await c.req.json<T>();
  } catch {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
}

/** Where this browser reached us, so OAuth returns to the same site (localhost or the tunnel). */
const originOf = (c: Context): string => requestOrigin(c.req.url, (name) => c.req.header(name));

function clearOauthCookies(c: Context, prefix: 'oauth' | 'zalo_oauth'): void {
  deleteCookie(c, `${prefix}_state`, { path: '/' });
  deleteCookie(c, `${prefix}_verifier`, { path: '/' });
  deleteCookie(c, `${prefix}_return`, { path: '/' });
  deleteCookie(c, `${prefix}_intent`, { path: '/' });
  if (prefix === 'zalo_oauth') {
    deleteCookie(c, 'zalo_oauth_claim', { path: '/' });
  }
}

export function authRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/auth/google/start', async (c) => {
    const rawReturnTo = c.req.query('returnTo');
    const returnTo =
      safeReturnTo(rawReturnTo);
    const user = await getSessionUser(c);
    const intent = c.req.query('intent') === 'link' && user ? 'link' : 'signin';

    const state = generateState();
    const verifier = generateCodeVerifier();

    const cookieOpts = {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
      path: '/',
      maxAge: 600,
    };
    setCookie(c, 'oauth_state', state, cookieOpts);
    setCookie(c, 'oauth_verifier', verifier, cookieOpts);
    setCookie(c, 'oauth_return', returnTo, cookieOpts);
    setCookie(c, 'oauth_intent', intent, cookieOpts);

    const url = googleClient(c.env, originOf(c)).createAuthorizationURL(state, verifier, GOOGLE_SCOPES);
    return c.redirect(url.toString(), 302);
  });

  app.get('/auth/google/callback', async (c) => {
    const code = c.req.query('code');
    const state = c.req.query('state');
    const oauthState = getCookie(c, 'oauth_state');
    const oauthVerifier = getCookie(c, 'oauth_verifier');

    if (!code || !state || !oauthVerifier || state !== oauthState) {
      if (getCookie(c, 'oauth_intent') === 'link') {
        const linkReturn = getCookie(c, 'oauth_return');
        clearOauthCookies(c, 'oauth');
        return c.redirect(
          withQuery(linkReturn ? safeReturnTo(linkReturn) : '/', 'auth', 'failed'),
          302,
        );
      }
      throw validationError('signInExpired', 'Sign-in expired. Please try again.', 400);
    }

    const tokens = await googleClient(c.env, originOf(c)).validateAuthorizationCode(code, oauthVerifier);
    const claims = decodeIdToken(tokens.idToken()) as {
      sub: string;
      email: string;
      name?: string;
      picture?: string;
    };

    const db = getDb(c.env);
    const oauthReturn = getCookie(c, 'oauth_return');
    const intent = getCookie(c, 'oauth_intent');

    if (intent === 'link') {
      const user = await getSessionUser(c);
      if (!user) {
        clearOauthCookies(c, 'oauth');
        return c.redirect(withQuery(safeReturnTo(oauthReturn), 'auth', 'failed'), 302);
      }
      const outcome = await linkIdentity(db, user.id, 'google', {
        sub: claims.sub,
        email: claims.email,
        name: claims.name ?? claims.email,
        avatarUrl: claims.picture ?? null,
      });
      clearOauthCookies(c, 'oauth');
      const target = safeReturnTo(oauthReturn);
      const destination =
        outcome.result === 'linked'
          ? withQuery(target, 'linked', 'google')
          : withQuery(withQuery(target, 'merge', 'requested'), 'provider', 'google');
      return c.redirect(destination, 302);
    }

    const userId = await upsertIdentity(db, 'google', {
      sub: claims.sub,
      email: claims.email,
      name: claims.name ?? claims.email,
      avatarUrl: claims.picture ?? null,
    });

    const token = await createSession(db, userId);
    setSessionCookie(c, token);

    const returnTo = safeReturnTo(oauthReturn);
    clearOauthCookies(c, 'oauth');

    return c.redirect(returnTo, 302);
  });

  app.get('/auth/zalo/start', async (c) => {
    if (!zaloConfigured(c.env)) {
      throw new ApiError('NOT_FOUND', 404);
    }
    const rawReturnTo = c.req.query('returnTo');
    const returnTo = safeReturnTo(rawReturnTo);
    const user = await getSessionUser(c);
    const rawIntent = c.req.query('intent');
    const tripId = c.req.query('trip');
    const participantId = c.req.query('pid');
    const isClaim = rawIntent === 'claim' && Boolean(tripId) && Boolean(participantId);
    const intent = rawIntent === 'link' && user ? 'link' : isClaim ? 'claim' : 'signin';

    const state = generateState();
    const { verifier, challenge } = await zaloPkce();

    const cookieOpts = {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
      path: '/',
      maxAge: 600,
    };
    setCookie(c, 'zalo_oauth_state', state, cookieOpts);
    setCookie(c, 'zalo_oauth_verifier', verifier, cookieOpts);
    setCookie(c, 'zalo_oauth_return', returnTo, cookieOpts);
    setCookie(c, 'zalo_oauth_intent', intent, cookieOpts);
    if (isClaim && tripId && participantId) {
      setCookie(c, 'zalo_oauth_claim', JSON.stringify({ tripId, participantId }), cookieOpts);
    }

    return c.redirect(zaloAuthorizeUrl(c.env, state, challenge, originOf(c)).toString(), 302);
  });

  app.get('/auth/zalo/callback', async (c) => {
    const oauthState = getCookie(c, 'zalo_oauth_state');
    const oauthVerifier = getCookie(c, 'zalo_oauth_verifier');
    const oauthReturn = getCookie(c, 'zalo_oauth_return');

    // Every failure ends in the same "auth=failed" toast, so the reason only shows in the Worker logs.
    const failure = (reason: string) => {
      console.warn(`Zalo sign-in failed: ${reason}`);
      clearOauthCookies(c, 'zalo_oauth');
      return c.redirect(
        withQuery(oauthReturn ? safeReturnTo(oauthReturn) : '/', 'auth', 'failed'),
        302,
      );
    };

    const error = c.req.query('error');
    const code = c.req.query('code');
    const state = c.req.query('state');

    if (error) {
      return failure(`Zalo returned error=${error}`);
    }
    if (!code || !state) {
      return failure('callback is missing code or state');
    }
    if (!oauthVerifier || !oauthState) {
      return failure('sign-in cookies are missing');
    }
    if (state !== oauthState) {
      return failure('state does not match the cookie');
    }

    let profile: Awaited<ReturnType<typeof fetchZaloProfile>>;
    try {
      const accessToken = await exchangeZaloCode(c.env, code, oauthVerifier);
      profile = await fetchZaloProfile(accessToken, c.env);
    } catch (e) {
      if (e instanceof ZaloError) {
        return failure(e.message);
      }
      clearOauthCookies(c, 'zalo_oauth');
      throw e;
    }

    const db = getDb(c.env);
    const intent = getCookie(c, 'zalo_oauth_intent');

    if (intent === 'link') {
      const user = await getSessionUser(c);
      if (!user) {
        return failure('linking Zalo without a signed-in session');
      }
      const outcome = await linkIdentity(db, user.id, 'zalo', profile);
      if (outcome.result === 'linked') {
        await linkZaloSlots(db, user.id, profile.sub);
      }
      clearOauthCookies(c, 'zalo_oauth');
      const target = safeReturnTo(oauthReturn);
      const destination =
        outcome.result === 'linked'
          ? withQuery(target, 'linked', 'zalo')
          : withQuery(withQuery(target, 'merge', 'requested'), 'provider', 'zalo');
      return c.redirect(destination, 302);
    }

    const userId = await upsertIdentity(db, 'zalo', profile);
    await linkZaloSlots(db, userId, profile.sub);
    const token = await createSession(db, userId);
    setSessionCookie(c, token);

    const claimCookie = getCookie(c, 'zalo_oauth_claim');
    clearOauthCookies(c, 'zalo_oauth');
    const target = safeReturnTo(oauthReturn);

    if (intent === 'claim') {
      let claim: { tripId: string; participantId: string } | null = null;
      if (claimCookie) {
        try {
          const parsed = JSON.parse(claimCookie) as { tripId?: unknown; participantId?: unknown };
          if (
            parsed &&
            typeof parsed === 'object' &&
            typeof parsed.tripId === 'string' &&
            typeof parsed.participantId === 'string'
          ) {
            claim = { tripId: parsed.tripId, participantId: parsed.participantId };
          }
        } catch {
          claim = null;
        }
      }
      const outcome = claim
        ? await requestClaim(db, userId, claim)
        : ({ result: 'invalid' } as const);
      if (claim && outcome.result !== 'invalid') {
        // They said who they are: the guest pick this device remembered (someone else) no longer applies.
        await db
          .delete(deviceParticipants)
          .where(
            and(
              eq(deviceParticipants.deviceHash, c.get('deviceHash')),
              eq(deviceParticipants.tripId, claim.tripId),
            ),
          );
      }
      return c.redirect(withQuery(target, 'claim', outcome.result), 302);
    }

    return c.redirect(target, 302);
  });

  app.post('/auth/logout', async (c) => {
    const db = getDb(c.env);
    const sid = readSessionToken(c);
    if (sid) {
      const idHash = await sha256Hex(sid);
      await db.delete(sessions).where(eq(sessions.idHash, idHash));
    }
    // Signing out means "forget me on this phone": a shared phone must not keep opening the person's groups as them.
    // The name this device picked in each group (as a guest, or by joining) and its bill passes go with the session.
    const deviceHash = c.get('deviceHash');
    await db.batch([
      db.delete(deviceParticipants).where(eq(deviceParticipants.deviceHash, deviceHash)),
      db.delete(deviceExpenseGrants).where(eq(deviceExpenseGrants.deviceHash, deviceHash)),
    ]);
    deleteCookie(c, 'sid', { path: '/' });
    return c.body(null, 204);
  });

  app.get('/me', async (c) => {
    const user = await getSessionUser(c);
    return c.json(await buildMeResponse(getDb(c.env), c.env, user));
  });

  app.patch('/me', requireUser, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<UpdateProfileInput>(c);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    let trimmedName: string | undefined;
    if (body.name !== undefined) {
      if (typeof body.name !== 'string') {
        throw new ApiError('VALIDATION', 422, 'Invalid request');
      }
      trimmedName = body.name.trim();
      if (trimmedName.length < 1 || trimmedName.length > 40) {
        throw validationError('nameLength', 'Name must be between 1 and 40 characters');
      }
    }

    if (body.gender !== undefined && body.gender !== null) {
      if (body.gender !== 'M' && body.gender !== 'F') {
        throw new ApiError('VALIDATION', 422, 'Invalid request');
      }
    }

    if (body.avatarUrl !== undefined && body.avatarUrl !== null) {
      if (typeof body.avatarUrl !== 'string' || !isAllowedAvatarUrl(body.avatarUrl, user.avatarUrl)) {
        if (typeof body.avatarUrl === 'string' && body.avatarUrl.length > MAX_AVATAR_URL_LENGTH) {
          throw validationError('imageTooLarge', 'Photo is too large');
        }
        throw validationError('avatarFormat', 'Use a JPEG, PNG or WebP photo');
      }
    }

    if (body.theme !== undefined && body.theme !== null && !isThemeId(body.theme)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const updates: Partial<typeof users.$inferInsert> = {};
    if (trimmedName !== undefined) {
      updates.name = trimmedName;
    }
    if (body.gender !== undefined) {
      updates.gender = body.gender;
    }
    if (body.avatarUrl !== undefined) {
      updates.avatarUrl = body.avatarUrl;
    }
    if (body.theme !== undefined) {
      updates.theme = body.theme;
    }
    if (body.name !== undefined || body.avatarUrl !== undefined) {
      updates.customProfile = 1;
    }

    if (Object.keys(updates).length > 0) {
      await db.update(users).set(updates).where(eq(users.id, user.id));
    }

    if (trimmedName !== undefined || body.gender !== undefined) {
      const pUpdates: Partial<typeof participants.$inferInsert> = {};
      if (trimmedName !== undefined) {
        pUpdates.name = trimmedName;
        pUpdates.normalizedName = normalizeName(trimmedName);
      }
      if (body.gender !== undefined) {
        pUpdates.gender = body.gender;
      }

      const userParticipants = await db
        .select({ id: participants.id, tripId: participants.tripId })
        .from(participants)
        .where(eq(participants.userId, user.id));

      if (userParticipants.length > 0) {
        await db
          .update(participants)
          .set(pUpdates)
          .where(eq(participants.userId, user.id));

        const affectedTripIds = Array.from(new Set(userParticipants.map((p) => p.tripId)));
        if (affectedTripIds.length > 0) {
          await db
            .update(trips)
            .set({ version: sql`${trips.version} + 1` })
            .where(inArray(trips.id, affectedTripIds));
        }
      }
    }

    const updatedUser = await db.select().from(users).where(eq(users.id, user.id)).get();
    c.set('user', updatedUser ?? null);

    const userView = toMeUserView(updatedUser!);

    return c.json({ user: userView }, 200);
  });

  app.post('/me/consent', requireUser, async (c) => {
    const user = await getSessionUser(c);
    if (!user) {
      throw new ApiError('UNAUTHENTICATED', 401);
    }
    const db = getDb(c.env);
    const now = nowIso();
    await db.update(users).set({ consentAt: now }).where(eq(users.id, user.id));
    user.consentAt = now;
    return c.body(null, 204);
  });

  return app;
}

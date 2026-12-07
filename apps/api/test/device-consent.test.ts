import { describe, it, expect, vi, afterEach } from 'vitest';
import type { MeResponse } from '@cc/core';
import { call, cookiesFrom, cookieHeader, json, newDevice, unsignedJwt } from './helpers';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

function mockGoogleToken(claims: Record<string, unknown>) {
  const real = globalThis.fetch;
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(GOOGLE_TOKEN_URL)) {
      return Response.json({
        access_token: 'at',
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: unsignedJwt(claims),
      });
    }
    return real(input, init);
  });
}

async function signInOnDevice(sub: string, email: string, name: string, deviceCookie: string) {
  const did = deviceCookie.replace(/^did=/, '');
  const start = await call('/api/auth/google/start?returnTo=/trips', {
    headers: { Cookie: deviceCookie },
  });
  const startCookies = cookiesFrom(start);
  const state = new URL(start.headers.get('Location')!).searchParams.get('state')!;
  mockGoogleToken({ sub, email, name, email_verified: true });
  const cb = await call(`/api/auth/google/callback?code=abc&state=${state}`, {
    headers: { Cookie: cookieHeader({ ...startCookies, did }) },
  });
  return cookiesFrom(cb).sid;
}

afterEach(() => vi.restoreAllMocks());

describe('per-device consent (/api/me, /api/me/consent, /api/auth/logout)', () => {
  it('tracks consent per (device, user) across devices, logout, and different users on the same device', async () => {
    const devA = await newDevice();
    const devB = await newDevice();

    // 1. Brand-new user on device A: consentAt is null and deviceConsented is false.
    const sidA1 = await signInOnDevice('g-dc-1', 'u1@example.com', 'User One', devA.cookie);
    const meA1 = await json<MeResponse>(
      call('/api/me', { headers: { Cookie: `${devA.cookie}; sid=${sidA1}` } }),
    );
    expect(meA1.user).not.toBeNull();
    expect(meA1.user!.consentAt).toBeNull();
    expect(meA1.deviceConsented).toBe(false);

    // 2. After POST /api/me/consent on device A: consentAt !== null and deviceConsented === true.
    const consentA = await call('/api/me/consent', {
      method: 'POST',
      headers: { Cookie: `${devA.cookie}; sid=${sidA1}` },
    });
    expect(consentA.status).toBe(204);

    const meA2 = await json<MeResponse>(
      call('/api/me', { headers: { Cookie: `${devA.cookie}; sid=${sidA1}` } }),
    );
    expect(meA2.user!.consentAt).not.toBeNull();
    expect(meA2.deviceConsented).toBe(true);
    const originalConsentAt = meA2.user!.consentAt;

    // 3. Same user on device B (different did cookie): consentAt !== null, deviceConsented === false;
    // after POST /api/me/consent on device B, deviceConsented === true.
    const sidB1 = await signInOnDevice('g-dc-1', 'u1@example.com', 'User One', devB.cookie);
    const meB1 = await json<MeResponse>(
      call('/api/me', { headers: { Cookie: `${devB.cookie}; sid=${sidB1}` } }),
    );
    expect(meB1.user!.consentAt).toBe(originalConsentAt);
    expect(meB1.deviceConsented).toBe(false);

    const consentB = await call('/api/me/consent', {
      method: 'POST',
      headers: { Cookie: `${devB.cookie}; sid=${sidB1}` },
    });
    expect(consentB.status).toBe(204);

    const meB2 = await json<MeResponse>(
      call('/api/me', { headers: { Cookie: `${devB.cookie}; sid=${sidB1}` } }),
    );
    expect(meB2.user!.consentAt).toBe(originalConsentAt);
    expect(meB2.deviceConsented).toBe(true);

    // 4. After POST /api/auth/logout and logging back in on device A:
    // deviceConsented is still true for user 1, while user 2 on device A sees deviceConsented === false.
    const logoutRes = await call('/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: `${devA.cookie}; sid=${sidA1}` },
    });
    expect(logoutRes.status).toBe(204);

    const sidA1Again = await signInOnDevice('g-dc-1', 'u1@example.com', 'User One', devA.cookie);
    const meA1Again = await json<MeResponse>(
      call('/api/me', { headers: { Cookie: `${devA.cookie}; sid=${sidA1Again}` } }),
    );
    expect(meA1Again.deviceConsented).toBe(true);

    const sidA2 = await signInOnDevice('g-dc-2', 'u2@example.com', 'User Two', devA.cookie);
    const meAUser2 = await json<MeResponse>(
      call('/api/me', { headers: { Cookie: `${devA.cookie}; sid=${sidA2}` } }),
    );
    expect(meAUser2.user!.consentAt).toBeNull();
    expect(meAUser2.deviceConsented).toBe(false);
  });
});

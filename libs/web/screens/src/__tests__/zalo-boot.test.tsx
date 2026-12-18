import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import { sessionStore } from '@cc/web-platform/session';
import { AppRoot, bootApp, queryClient } from '../AppRoot';
import { fakePlatform } from '../test/fakePlatform';
import { mockApi } from '../test/render';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const signedInMe = {
  user: {
    id: 'u-1',
    name: 'An',
    email: null,
    avatarUrl: null,
    gender: null,
    theme: 'jade',
    zaloName: 'An',
    hasGoogle: false,
    hasZalo: true,
    consentAt: '2026-01-01T00:00:00.000Z',
  },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [], joining: [], claim: null },
};

afterEach(() => {
  queryClient.clear();
  sessionStore.reset();
  window.history.replaceState({}, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Zalo Mini App cold start (AppRoot + bootApp)', () => {
  it('renders the loading skeleton before boot resolves and fires no non-boot API calls until boot finishes', async () => {
    setLang('en');
    window.history.replaceState({}, '', '/');

    const handshake = deferred<Response>();
    const authHeaders: Array<string | null> = [];
    const { calls } = mockApi({
      'POST /api/auth/zalo-mini': () => handshake.promise,
      'GET /api/me': (init: RequestInit | undefined) => {
        authHeaders.push(new Headers(init?.headers).get('Authorization'));
        return Response.json(signedInMe);
      },
      'GET /api/trips': { trips: [] },
      'GET /api/me/ledger': { tripId: 'ledger-1', people: [], totalOwedToMe: 0, totalIOwe: 0 },
      'GET /api/me/people': { people: [] },
    });

    const platform = fakePlatform();
    const boot = bootApp(platform);

    render(<AppRoot platform={platform} boot={boot} />);

    // Root renders the existing skeleton immediately while boot is still pending.
    expect(screen.getByTestId('app-boot-skeleton')).toBeInTheDocument();
    expect(screen.getByTestId('app-boot-skeleton').querySelector('.fsl-skeleton-list')).not.toBeNull();

    // Wait for boot's handshake request to start, and verify no other API call has fired.
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/auth/zalo-mini')).toBe(true);
    });
    expect(calls.every((c) => c.path === '/api/auth/zalo-mini')).toBe(true);

    // Resolve boot with a fresh session token.
    handshake.resolve(Response.json({ status: 'signed_in', sessionToken: 'fresh-zalo-token' }));
    await boot;

    await waitFor(() => {
      expect(screen.queryByTestId('app-boot-skeleton')).toBeNull();
    });

    // After boot finishes, /api/me runs authenticated with the token obtained during boot.
    await waitFor(() => {
      expect(authHeaders).toEqual(['Bearer fresh-zalo-token']);
    });
  });

  it('seeds query cache from zaloBoot so /api/me is not fetched twice when a stored token is valid', async () => {
    setLang('en');
    window.history.replaceState({}, '', '/');

    const bootMe = deferred<Response>();
    const { calls } = mockApi({
      'GET /api/me': () => bootMe.promise,
      'GET /api/trips': { trips: [] },
      'GET /api/me/ledger': { tripId: 'ledger-1', people: [], totalOwedToMe: 0, totalIOwe: 0 },
      'GET /api/me/people': { people: [] },
    });

    const platform = fakePlatform();
    platform.store.set('sessionToken', 'stored-zalo-token');

    const boot = bootApp(platform);
    render(<AppRoot platform={platform} boot={boot} />);

    expect(screen.getByTestId('app-boot-skeleton')).toBeInTheDocument();

    await waitFor(() => {
      expect(calls.filter((c) => c.path === '/api/me')).toHaveLength(1);
    });
    // No other API calls fire before boot resolves.
    expect(calls.every((c) => c.path === '/api/me')).toBe(true);

    bootMe.resolve(Response.json(signedInMe));
    await boot;

    // App mounts and Landing redirects signed-in user to /trips using the seeded ['me'] cache.
    await waitFor(() => {
      expect(screen.queryByTestId('app-boot-skeleton')).toBeNull();
      expect(window.location.pathname).toBe('/trips');
    });

    // /api/me must NOT be fetched a second time on mount.
    expect(calls.filter((c) => c.path === '/api/me')).toHaveLength(1);
  });

  it('mounts routes immediately without a boot skeleton when no boot promise is passed (web shell)', async () => {
    setLang('en');
    window.history.replaceState({}, '', '/');

    mockApi({
      'GET /api/me': {
        user: null,
        signIn: { zalo: true },
        mergeRequests: { incoming: [], outgoing: [], joining: [], claim: null },
      },
    });

    render(<AppRoot />);

    expect(screen.queryByTestId('app-boot-skeleton')).toBeNull();
    expect(await screen.findByText('Sign in with Google')).toBeInTheDocument();
  });
});

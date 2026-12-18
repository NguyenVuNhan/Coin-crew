import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { browserPlatform } from '@cc/web-platform';
import { readPersonalHint, writePersonalHint } from '../personalHint';
import { signOut } from '../signOut';

type Handler = (init: RequestInit | undefined, url: string) => Response | Promise<Response>;

function mockFetch(routes: Record<string, Handler | unknown>, events?: string[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;
    const method = (init?.method ?? 'GET').toUpperCase();
    events?.push(`${method} ${path}`);
    const handler = routes[`${method} ${path}`];
    if (handler === undefined) {
      return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
    }
    if (typeof handler === 'function') return (handler as Handler)(init, url);
    if (handler === null) return new Response(null, { status: 204 });
    return Response.json(handler);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function stubPushSubscription(events?: string[]) {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/dev-1';
  const unsubscribe = vi.fn(async () => {
    events?.push('browser.unsubscribe');
    return true;
  });
  const sub = {
    endpoint,
    toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe,
  };
  vi.stubGlobal('PushManager', function PushManager() {});
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission: vi.fn(async () => 'granted') });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      getRegistration: vi.fn(async () => ({
        pushManager: {
          getSubscription: vi.fn(async () => sub),
        },
      })),
    },
  });
  return { unsubscribe, endpoint };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('signOut state leaks (ON-11)', () => {
  it('clears personalHint after sign-out', async () => {
    writePersonalHint(true);
    expect(readPersonalHint()).toBe(true);

    mockFetch({
      'POST /api/auth/logout': null,
    });

    await signOut(browserPlatform, new QueryClient());

    expect(readPersonalHint()).toBe(false);
    expect(localStorage.getItem('personalArea')).toBeNull();
  });

  it('keeps browser push subscribed and surfaces the error when logout fails', async () => {
    writePersonalHint(true);
    const { unsubscribe } = stubPushSubscription();
    mockFetch({
      'DELETE /api/push/subscription': null,
      'POST /api/auth/logout': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'logout failed' } }, { status: 500 }),
    });

    await expect(signOut(browserPlatform, new QueryClient())).rejects.toThrow('logout failed');

    expect(unsubscribe).not.toHaveBeenCalled();
    expect(readPersonalHint()).toBe(true);
  });

  it('unsubscribes browser push only after POST /api/auth/logout succeeds', async () => {
    const events: string[] = [];
    const { unsubscribe } = stubPushSubscription(events);
    mockFetch(
      {
        'DELETE /api/push/subscription': null,
        'POST /api/auth/logout': null,
      },
      events,
    );

    await signOut(browserPlatform, new QueryClient());

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    const logoutIdx = events.indexOf('POST /api/auth/logout');
    const unsubIdx = events.indexOf('browser.unsubscribe');
    expect(logoutIdx).toBeGreaterThanOrEqual(0);
    expect(unsubIdx).toBeGreaterThan(logoutIdx);
  });
});

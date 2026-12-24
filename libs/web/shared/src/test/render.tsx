import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, Route, Routes, useLocation } from 'react-router';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { setLang } from '@cc/web-i18n';
import { NavHistoryProvider } from '../lib/navHistory';
import { browserPlatform, PlatformProvider, type PlatformBridge } from '@cc/web-platform';
import { deviceConsentKey } from '@cc/web-data-access/deviceConsent';

let activePlatform: PlatformBridge = browserPlatform;

/** Shows the current path so tests can assert navigation. */
function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

/** Render `ui` at `route` (matched by `path`) inside the app's providers, in English. */
export function renderAt(
  ui: ReactElement,
  {
    route = '/',
    path = '*',
    platform = browserPlatform,
  }: { route?: string; path?: string; platform?: PlatformBridge } = {},
) {
  setLang('en');
  activePlatform = platform;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{
    path: '*',
    element: (
      <NavHistoryProvider>
        <Routes>
          <Route path={path} element={ui} />
          <Route path="*" element={null} />
        </Routes>
        <LocationProbe />
      </NavHistoryProvider>
    ),
  }], { initialEntries: [route] });
  return render(
    <PlatformProvider platform={platform}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

type Handler = (init: RequestInit | undefined, url: string) => Response | Promise<Response>;

/** Stub fetch with handlers keyed by "METHOD /path" (query string ignored). Unknown routes return 404. */
export function mockApi(
  routes: Record<string, Handler | unknown>,
  opts: { seedDeviceConsent?: boolean } = {},
) {
  activePlatform = browserPlatform;
  const seedDeviceConsent = opts.seedDeviceConsent !== false;
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const handler = routes[`${method} ${path}`];
    let res: Response;
    if (handler === undefined) {
      res = Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
    } else if (typeof handler === 'function') {
      res = await (handler as Handler)(init, url);
    } else if (handler === null) {
      res = new Response(null, { status: 204 });
    } else {
      res = Response.json(handler);
    }

    if (seedDeviceConsent && method === 'GET' && path === '/api/me' && res.ok) {
      const body = (await res.clone().json().catch(() => null)) as { user?: { id?: string; consentAt?: string | null } | null } | null;
      const userId = body?.user?.id;
      if (userId && body?.user?.consentAt !== null) {
        const key = deviceConsentKey(userId);
        try {
          localStorage.setItem(key, '1');
        } catch {
          // ignore storage errors in tests with stubbed localStorage
        }
        if (activePlatform.kind === 'zmp') {
          await activePlatform.storage.set(key, '1');
        }
      }
    }

    return res;
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

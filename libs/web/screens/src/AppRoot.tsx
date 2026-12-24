import { useEffect, useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { DEFAULT_THEME, type MeResponse } from '@cc/core';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { applyTheme, readCachedTheme } from '@cc/web-ui/lib/theme';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { detectLang, setLang } from '@cc/web-i18n';
import { refetchOnWindowFocus } from '@cc/web-data-access/focus';
import { ApiClientError, apiFetch } from '@cc/web-data-access/client';
import { browserPlatform, PlatformProvider, type PlatformBridge } from '@cc/web-platform';
import { sessionStore } from '@cc/web-platform/session';
import { startInstallCapture } from '@cc/web-platform/install';
import { zaloHandshake } from '@cc/web-data-access/zaloSession';
import { SIGNED_OUT_KEY } from '@cc/web-data-access/signOut';
import { startKeepFocusedFieldVisible } from '@cc/web-util/keepFocusedFieldVisible';

/** One-time start-up shared by every shell (web, Zalo): the cached theme, language and focus refetch. */
export async function bootApp(platform: PlatformBridge = browserPlatform): Promise<void> {
  // First, before any await: a slow Zalo handshake must never delay the person's colours.
  applyTheme(readCachedTheme() ?? DEFAULT_THEME);
  // Keep the browser's install prompt before it fires; the Home screen sheet uses it later.
  if (platform.kind === 'web') startInstallCapture();
  await sessionStore.init(platform);
  if (platform.kind === 'zmp') {
    await zaloBoot(platform);
  }
  setLang(detectLang());
  refetchOnWindowFocus();
  // On phones: keep the field being typed into above the keyboard (Firefox Android leaves it hidden).
  startKeepFocusedFieldVisible();
}

/**
 * In Zalo: keep a stored token that still works, else recognise the Zalo user once.
 * At most one handshake per boot, and boot never fails because of it.
 */
async function zaloBoot(platform: PlatformBridge): Promise<void> {
  try {
    if (sessionStore.token() !== null) {
      try {
        const me = await apiFetch<Partial<MeResponse> | undefined>('/api/me');
        if (me?.user) {
          queryClient.setQueryData(['me'], me);
          return;
        }
        // The API answers a stale bearer with 200 and no user, not 401: treat it the same.
        await sessionStore.setToken(null);
      } catch (err) {
        // apiFetch already dropped the token on a 401; any other failure keeps it for later.
        if (!(err instanceof ApiClientError && err.status === 401)) return;
      }
    }
    // After "Sign out" the Mini App stays signed out until the person signs in with Zalo again.
    if ((await platform.storage.get(SIGNED_OUT_KEY)) === '1') return;
    await zaloHandshake(platform);
  } catch {
    // Boot goes on as a guest.
  }
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A 4xx (no access, not found…) answers the same the second time.
      retry: (failures, error) =>
        failures < 1 && !(error instanceof ApiClientError && error.status >= 400 && error.status < 500),
      refetchOnWindowFocus: true,
    },
  },
});

/** The whole app with its providers; each shell renders this inside its own root. */
export function AppRoot({
  platform = browserPlatform,
  basename,
  boot,
}: {
  platform?: PlatformBridge;
  basename?: string;
  boot?: Promise<void>;
} = {}) {
  const [bootReady, setBootReady] = useState(!boot);
  useEffect(() => {
    if (!boot) {
      setBootReady(true);
      return;
    }
    let cancelled = false;
    setBootReady(false);
    void boot.finally(() => {
      if (!cancelled) setBootReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [boot]);

  const [router, setRouter] = useState<ReturnType<typeof createBrowserRouter> | null>(null);
  useEffect(() => {
    if (!bootReady) return;
    const instance = createBrowserRouter([{
      path: '*',
      element: <NavHistoryProvider><App /></NavHistoryProvider>,
    }], { basename });
    setRouter(instance);
    return () => instance.dispose();
  }, [basename, bootReady]);

  return (
    <PlatformProvider platform={platform}>
      <QueryClientProvider client={queryClient}>
        {bootReady
          ? router && <RouterProvider router={router} />
          : (
            <div className="mx-auto max-w-[480px] p-4" data-testid="app-boot-skeleton">
              <SkeletonList rows={4} />
            </div>
          )}
      </QueryClientProvider>
    </PlatformProvider>
  );
}

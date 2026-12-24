import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, Route, RouterProvider, Routes } from 'react-router';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import * as clipboard from '@cc/web-util/clipboard';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { fakePlatform } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { CaptureKeysScreen } from '../CaptureKeysScreen';
import { IPHONE_SHORTCUT_URL, IphoneSetupScreen } from '../IphoneSetupScreen';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('IphoneSetupScreen', () => {
  it('renders all 4 setup steps, exact API fields, and the Apple Pay-only limit note', () => {
    renderAt(<IphoneSetupScreen />, {
      route: '/settings/capture/iphone',
      path: '/settings/capture/iphone',
    });

    expect(screen.getByTestId('iphone-setup-screen')).toBeInTheDocument();
    expect(IPHONE_SHORTCUT_URL).toBeNull();
    expect(screen.queryByTestId('iphone-add-shortcut')).not.toBeInTheDocument();

    expect(screen.getByTestId('iphone-step-key')).toBeInTheDocument();
    expect(screen.getByTestId('iphone-step-shortcut')).toBeInTheDocument();
    expect(screen.getByTestId('iphone-step-automation')).toBeInTheDocument();
    expect(screen.getByTestId('iphone-step-test')).toBeInTheDocument();

    expect(screen.getByTestId('iphone-method')).toHaveTextContent('POST');
    expect(screen.getByTestId('iphone-auth-header')).toHaveTextContent('Bearer cck_…');

    const jsonFields = screen.getByTestId('iphone-json-fields');
    expect(jsonFields).toHaveTextContent('source');
    expect(jsonFields).toHaveTextContent('apple_pay');
    expect(jsonFields).toHaveTextContent('amount');
    expect(jsonFields).toHaveTextContent('merchant');
    expect(jsonFields).toHaveTextContent('raw_text');

    expect(screen.getByTestId('iphone-open-inbox')).toHaveAttribute('href', '/inbox');
    expect(screen.getByTestId('iphone-limits')).toHaveTextContent(/Apple Pay/i);
  });

  it('copies the endpoint URL (using platform.apiBase when set) and Authorization header via copyText and shows a snackbar', async () => {
    const user = userEvent.setup();
    const copySpy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(true);
    const zmpPlatform = fakePlatform({ kind: 'zmp', apiBase: 'https://api.coincrew.test' });

    renderAt(<IphoneSetupScreen />, {
      route: '/settings/capture/iphone',
      path: '/settings/capture/iphone',
      platform: zmpPlatform,
    });

    const endpoint = screen.getByTestId('iphone-endpoint-url');
    expect(endpoint).toHaveTextContent('https://api.coincrew.test/api/capture/items');

    await user.click(screen.getByTestId('iphone-copy-endpoint'));
    await waitFor(() => {
      expect(copySpy).toHaveBeenCalledWith('https://api.coincrew.test/api/capture/items');
    });
    expect(await screen.findByText('Capture URL copied')).toBeInTheDocument();

    await user.click(screen.getByTestId('iphone-copy-header'));
    await waitFor(() => {
      expect(copySpy).toHaveBeenCalledWith('Bearer ');
    });
    expect(await screen.findByText('Authorization header copied')).toBeInTheDocument();
  });

  it('falls back to window.location.origin for the endpoint URL on web', async () => {
    const user = userEvent.setup();
    const copySpy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(true);
    const webPlatform = fakePlatform({ kind: 'web', apiBase: '' });

    renderAt(<IphoneSetupScreen />, {
      route: '/settings/capture/iphone',
      path: '/settings/capture/iphone',
      platform: webPlatform,
    });

    const expected = `${window.location.origin}/api/capture/items`;
    expect(screen.getByTestId('iphone-endpoint-url')).toHaveTextContent(expected);

    await user.click(screen.getByTestId('iphone-copy-endpoint'));
    await waitFor(() => {
      expect(copySpy).toHaveBeenCalledWith(expected);
    });
  });

  it('shows the Add shortcut button first when shortcutUrl is provided and handles blocked openExternal', async () => {
    const user = userEvent.setup();
    const copySpy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(true);
    const openExternal = vi.fn(async () => 'blocked' as const);
    const zmpPlatform = fakePlatform({ kind: 'zmp', openExternal });

    renderAt(<IphoneSetupScreen shortcutUrl="https://www.icloud.com/shortcuts/example" />, {
      route: '/settings/capture/iphone',
      path: '/settings/capture/iphone',
      platform: zmpPlatform,
    });

    const addBtn = screen.getByTestId('iphone-add-shortcut');
    expect(addBtn).toBeInTheDocument();
    await user.click(addBtn);

    await waitFor(() => {
      expect(openExternal).toHaveBeenCalledWith('https://www.icloud.com/shortcuts/example');
      expect(copySpy).toHaveBeenCalledWith('https://www.icloud.com/shortcuts/example');
    });
    expect(
      await screen.findByText(
        "Zalo can't open Shortcuts. Link copied: paste it into Safari to add the shortcut.",
      ),
    ).toBeInTheDocument();
  });

  it('opens IphoneSetupScreen when tapping the iPhone link on CaptureKeysScreen', async () => {
    const user = userEvent.setup();
    setLang('en');
    mockApi({
      'GET /api/me/personal/capture/keys': { keys: [] },
      'GET /api/me/personal/inbox/learned': { templates: [], accounts: [], merchants: [] },
      'GET /api/me/personal/wallets': { wallets: [] },
      'GET /api/me/personal/categories': { categories: [] },
      'GET /api/me/personal/capture/setup': { consent: null, apps: [], lastTestAt: null },
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const router = createMemoryRouter(
      [
        {
          path: '*',
          element: (
            <NavHistoryProvider>
              <Routes>
                <Route path="/settings/capture" element={<CaptureKeysScreen />} />
                <Route path="/settings/capture/iphone" element={<IphoneSetupScreen />} />
              </Routes>
            </NavHistoryProvider>
          ),
        },
      ],
      { initialEntries: ['/settings/capture'] },
    );

    render(
      <PlatformProvider platform={browserPlatform}>
        <QueryClientProvider client={client}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </PlatformProvider>,
    );

    const iphoneRow = await screen.findByTestId('capture-iphone-row');
    expect(iphoneRow).toHaveAttribute('href', '/settings/capture/iphone');

    await user.click(iphoneRow);

    expect(await screen.findByTestId('iphone-setup-screen')).toBeInTheDocument();
    expect(screen.getByTestId('iphone-step-shortcut')).toBeInTheDocument();
  });
});

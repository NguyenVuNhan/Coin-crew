import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LearnedResponse, MeResponse } from '@cc/core';
import { todayLocal } from '@cc/web-util/localDate';
import * as clipboard from '@cc/web-util/clipboard';
import { mockApi, renderAt } from '../../test/render';
import { fakePlatform } from '../../test/fakePlatform';
import { guestChiView } from '../../test/fixtures';
import { sportFundView } from '../../test/fundFixtures';
import { CaptureKeysScreen } from '@cc/web-capture/screens/CaptureKeysScreen';
import { AndroidSetupScreen } from '@cc/web-capture/screens/AndroidSetupScreen';
import { ImportScreen } from '@cc/web-capture/screens/ImportScreen';
import { RatingsScreen } from '@cc/web-groups/screens/RatingsScreen';
import { openStep } from './androidSetupTestUtils';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const EMPTY_LEARNED: LearnedResponse = {
  templates: [],
  accounts: [],
  merchants: [],
};

describe('CP-4: Zalo Mini App capture, import, and ratings fixes', () => {
  it('CaptureKeysScreen uses platform.apiBase in Zalo Mini App and falls back to window.location.origin on web', async () => {
    mockApi({
      'GET /api/me/personal/capture/keys': { keys: [] },
      'GET /api/me/personal/inbox/learned': EMPTY_LEARNED,
      'GET /api/me/personal/wallets': { wallets: [] },
      'GET /api/me/personal/categories': { categories: [] },
      'GET /api/me/personal/capture/setup': { consent: null, apps: [], lastTestAt: null },
    });

    const zmpPlatform = fakePlatform({ kind: 'zmp', apiBase: 'https://api.coincrew.test' });
    const { unmount } = renderAt(<CaptureKeysScreen />, {
      route: '/settings/capture',
      path: '/settings/capture',
      platform: zmpPlatform,
    });

    const zmpEndpoint = await screen.findByTestId('capture-keys-endpoint-url');
    expect(zmpEndpoint).toHaveTextContent('https://api.coincrew.test/api/capture/items');
    unmount();

    const webPlatform = fakePlatform({ kind: 'web', apiBase: '' });
    renderAt(<CaptureKeysScreen />, {
      route: '/settings/capture',
      path: '/settings/capture',
      platform: webPlatform,
    });

    const webEndpoint = await screen.findByTestId('capture-keys-endpoint-url');
    expect(webEndpoint).toHaveTextContent(`${window.location.origin}/api/capture/items`);
  });

  it('AndroidSetupScreen copies the MacroDroid link and shows a snackbar when openExternal returns blocked', async () => {
    const user = userEvent.setup();
    const copySpy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(true);
    const zmpPlatform = fakePlatform({
      kind: 'zmp',
      openExternal: async () => 'blocked',
    });

    mockApi({
      'GET /api/me/personal/capture/setup': { consent: 'yes', apps: ['com.VCB'], lastTestAt: null },
      'GET /api/me/personal/capture/keys': { keys: [] },
    });

    renderAt(<AndroidSetupScreen />, {
      route: '/settings/capture/android',
      path: '/settings/capture/android',
      platform: zmpPlatform,
    });

    await openStep('android-step-download', user);
    const installBtn = await screen.findByTestId('android-install-macrodroid');
    await user.click(installBtn);

    await waitFor(() => {
      expect(copySpy).toHaveBeenCalledWith(
        'https://play.google.com/store/apps/details?id=com.arlosoft.macrodroid',
      );
    });
    expect(
      await screen.findByText(
        "Zalo can't open Google Play. Link copied: paste it into Chrome to install MacroDroid.",
      ),
    ).toBeInTheDocument();
  });

  it('AndroidSetupScreen shows playBlocked copy when openExternal is blocked and clipboard copy fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(clipboard, 'copyText').mockResolvedValue(false);
    const zmpPlatform = fakePlatform({
      kind: 'zmp',
      openExternal: async () => 'blocked',
    });

    mockApi({
      'GET /api/me/personal/capture/setup': { consent: 'yes', apps: ['com.VCB'], lastTestAt: null },
      'GET /api/me/personal/capture/keys': { keys: [] },
    });

    renderAt(<AndroidSetupScreen />, {
      route: '/settings/capture/android',
      path: '/settings/capture/android',
      platform: zmpPlatform,
    });

    await openStep('android-step-download', user);
    await user.click(await screen.findByTestId('android-install-macrodroid'));

    expect(
      await screen.findByText(
        "Zalo can't open Google Play. Open Google Play and search for “MacroDroid”.",
      ),
    ).toBeInTheDocument();
  });

  it('ImportScreen uses @cc/web-util/clipboard copyText when copying Gemini instructions', async () => {
    const user = userEvent.setup();
    const copySpy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(true);

    mockApi({
      'GET /api/me/personal/imports': { imports: [] },
      'GET /api/me/personal/wallets': { wallets: [] },
      'GET /api/me/personal/categories': { categories: [] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderAt(<ImportScreen />, {
      route: '/inbox/import',
      path: '/inbox/import',
      platform: fakePlatform({ kind: 'zmp' }),
    });

    const copyBtn = await screen.findByTestId('import-copy-instruction');
    await user.click(copyBtn);

    await waitFor(() => {
      const today = todayLocal();
      const preview = screen.getByTestId('import-gemini-instruction');
      expect(preview).toHaveTextContent(`CoinCrew import ${today.slice(0, 8)}01 to ${today}`);
      expect(copySpy).toHaveBeenCalledWith(preview.textContent);
    });
    expect(await screen.findByText('Instruction copied')).toBeInTheDocument();
  });

  it('RatingsScreen gates Google OAuth in Zalo Mini App and Zalo WebView', async () => {
    const base = sportFundView();
    const guestRatingsView = {
      ...base,
      me: guestChiView().me,
      ratings: {
        enabled: true,
        totalStars: {},
        maxStars: 8,
        myAllocations: {},
      },
    };

    const zmpPlatform = fakePlatform({ kind: 'zmp' });
    const { container: zmpContainer, unmount } = renderAt(
      <RatingsScreen view={guestRatingsView} />,
      { platform: zmpPlatform },
    );
    expect(zmpContainer.querySelector('a[href*="/api/auth/google/start"]')).toBeNull();
    expect(zmpContainer.querySelector('.fsl-zalo-signin__button')).toBeInTheDocument();
    unmount();

    vi.stubGlobal('navigator', {
      ...navigator,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Zalo/24.0',
    });
    const meWithZalo: MeResponse = {
      user: null,
      signIn: { zalo: true },
      mergeRequests: { incoming: [], outgoing: [] },
    };
    mockApi({ 'GET /api/me': meWithZalo });

    const { container: zaloWebContainer } = renderAt(
      <RatingsScreen view={guestRatingsView} />,
      { platform: fakePlatform({ kind: 'web' }) },
    );

    expect(zaloWebContainer.querySelector('a[href*="/api/auth/google/start"]')).toBeNull();
    expect(
      screen.getByText(
        'Used Google before? Tap ⋯ → Open in browser to sign in with Google, then link Zalo in the account menu.',
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'Sign in with Zalo' }),
    ).toHaveAttribute('href', expect.stringContaining('/api/auth/zalo/start'));
  });
});

// @vitest-environment jsdom
import '../../test/setup';
import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderAt } from '../../test/render';
import { fakePlatform } from '../../test/fakePlatform';
import { NotificationSettingsModal } from '../NotificationSettingsModal';

const ZALO_UA =
  'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 Zalo/12.0';

let uaSpy: MockInstance | undefined;

beforeEach(() => {
  vi.stubGlobal('__APP_VERSION__', 'test-1.0.0');
  mockApi({
    'GET /api/me/notifications': {
      settings: {
        transactionCrud: true,
        loanReminders: true,
        monthlyNotice: true,
      },
    },
  });
});

afterEach(() => {
  uaSpy?.mockRestore();
  uaSpy = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('NotificationSettingsModal Zalo gating (ON-3)', () => {
  it('shows the Link Google button on regular web when user has no email', async () => {
    const webPlatform = fakePlatform({ kind: 'web', apiBase: 'https://app.coincrew.vn' });

    renderAt(
      <NotificationSettingsModal open={true} onClose={vi.fn()} user={{ name: 'An', email: null }} />,
      { platform: webPlatform },
    );

    const linkBtn = await screen.findByRole('link', { name: 'Link' });
    expect(linkBtn).toHaveAttribute('href', expect.stringContaining('google'));
  });

  it('hides the Link Google button and shows manage-on-web guidance when platform.kind === zmp', async () => {
    const zmpPlatform = fakePlatform({ kind: 'zmp', apiBase: 'https://app.coincrew.vn' });

    renderAt(
      <NotificationSettingsModal open={true} onClose={vi.fn()} user={{ name: 'An', email: null }} />,
      { platform: zmpPlatform },
    );

    await screen.findByText('Linking Google or another sign-in method works on the web app:');
    expect(screen.queryByRole('link', { name: 'Link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Link' })).toBeNull();

    const openWebBtn = screen.getByRole('button', { name: 'app.coincrew.vn' });
    expect(openWebBtn.querySelector('svg')).not.toBeNull();
    await userEvent.click(openWebBtn);
    expect(zmpPlatform.calls.openExternal).toEqual([['https://app.coincrew.vn/groups']]);
  });

  it('hides the Link Google button and shows open-in-browser guidance in Zalo WebView', async () => {
    uaSpy = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ZALO_UA);
    const webPlatform = fakePlatform({ kind: 'web', apiBase: 'https://app.coincrew.vn' });

    renderAt(
      <NotificationSettingsModal open={true} onClose={vi.fn()} user={{ name: 'An', email: null }} />,
      { platform: webPlatform },
    );

    await screen.findByText(
      'Zalo blocks linking Google here. Tap ⋯ then Open in browser, then link Google from the account menu.',
    );
    expect(screen.queryByRole('link', { name: 'Link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Link' })).toBeNull();
  });
});

import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaptureKeyView, CaptureSetupView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { fakePlatform, type FakePlatform } from '../../test/fakePlatform';
import { AndroidSetupScreen } from '@cc/web-capture/screens/AndroidSetupScreen';
import { openStep } from './androidSetupTestUtils';

afterEach(() => {
  vi.unstubAllGlobals();
});

const KEY: CaptureKeyView = {
  id: 'k-new1',
  name: 'MacroDroid · 01/12 08:00',
  last4: 'new1',
  createdAt: '2026-12-01T01:00:00.000Z',
  lastUsedAt: null,
};

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const WINDOWS_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function routes(setup: CaptureSetupView, keys: CaptureKeyView[] = []) {
  return {
    'GET /api/me/personal/capture/setup': setup,
    'GET /api/me/personal/capture/keys': { keys },
  };
}

function renderScreen(platform: FakePlatform = fakePlatform({ kind: 'web' })) {
  renderAt(<AndroidSetupScreen />, {
    route: '/settings/capture/android',
    path: '/settings/capture/android',
    platform,
  });
  act(() => {
    setLang('vi', false);
  });
}

describe('AndroidSetupScreen safe re-download and open on phone', () => {
  it('keeps first download primary on Android when no key exists', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgent: ANDROID_UA });
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    const download = await screen.findByTestId('android-download');
    expect(download).toHaveClass('bg-primary');
    expect(download).toHaveTextContent('Tải file CoinCrew.mdr');
    expect(screen.queryByTestId('android-open-on-phone')).not.toBeInTheDocument();
  });

  it('requires modal confirmation to redownload when a key already exists', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('navigator', { ...navigator, userAgent: ANDROID_UA });
    const { calls } = mockApi({
      ...routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]),
      'POST /api/me/personal/capture/keys': { key: KEY, secret: 'cc_secret_2' },
    });
    renderScreen();

    // A key exists, so the guide is on the phone steps and step 3 is a collapsed summary.
    await screen.findByTestId('android-step-download-summary');
    await openStep('android-step-download', user);
    const download = await screen.findByTestId('android-download');
    await waitFor(() => expect(download).toBeEnabled());
    expect(download).not.toHaveClass('bg-primary');
    expect(download).toHaveTextContent('Tải lại file (tạo khóa mới)');

    await user.click(download);
    expect(await screen.findByTestId('android-redownload-modal')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    await user.click(screen.getByTestId('android-redownload-cancel'));
    await waitFor(() =>
      expect(screen.queryByTestId('android-redownload-modal')).not.toBeInTheDocument(),
    );
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    await user.click(download);
    await user.click(await screen.findByTestId('android-redownload-confirm'));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/me/personal/capture/keys')).toHaveLength(1),
    );
  });

  it('makes open-on-phone primary and download secondary on non-Android browsers', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('navigator', { ...navigator, userAgent: WINDOWS_CHROME_UA });
    const platform = fakePlatform({
      kind: 'web',
      share: async () => 'copied',
    });
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen(platform);

    const openOnPhone = await screen.findByTestId('android-open-on-phone');
    const download = screen.getByTestId('android-download');
    expect(screen.getByTestId('android-not-android-hint')).toBeInTheDocument();
    // The QR code is the main way onto the phone now; both buttons are secondary.
    expect(openOnPhone).not.toHaveClass('bg-primary');
    expect(download).not.toHaveClass('bg-primary');
    expect(download).toHaveTextContent('Vẫn tải trên máy này');

    await user.click(openOnPhone);
    expect(platform.calls.share).toHaveLength(1);
    expect(await screen.findByText('Đã chép đường dẫn')).toHaveAttribute('role', 'status');
  });

  it('shows appsSavedNoReimport when editing apps with an existing key', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('navigator', { ...navigator, userAgent: ANDROID_UA });
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    await screen.findByTestId('android-step-download-summary');
    await openStep('android-step-apps', user);
    expect(await screen.findByText('Đã lưu. Không cần tải lại file.')).toBeInTheDocument();
  });
});

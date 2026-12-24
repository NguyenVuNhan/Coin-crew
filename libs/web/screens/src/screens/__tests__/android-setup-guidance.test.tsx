import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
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

function stubUa(userAgent: string) {
  vi.stubGlobal('navigator', { ...navigator, userAgent });
}

const EMPTY: CaptureSetupView = { consent: null, apps: [], lastTestAt: null };
const READY: CaptureSetupView = { consent: 'yes', apps: ['com.VCB'], lastTestAt: null };

describe('AndroidSetupScreen clearer guidance', () => {
  it('opens vivo for a vivo user agent', async () => {
    stubUa('Mozilla/5.0 (Linux; Android 13; V2250) Chrome/120.0');
    mockApi(routes(EMPTY));
    renderScreen();
    await openStep('android-step-permissions');
    await screen.findByTestId('android-battery-vivo');
    expect(screen.getByTestId('android-battery-vivo')).toHaveAttribute('open');
    expect(screen.getByTestId('android-battery-other')).not.toHaveAttribute('open');
    expect(screen.getByTestId('android-battery-samsung')).not.toHaveAttribute('open');
  });

  it('opens realme for a realme user agent', async () => {
    stubUa('Mozilla/5.0 (Linux; Android 13; RMX3630) Chrome/120.0');
    mockApi(routes(EMPTY));
    renderScreen();
    await openStep('android-step-permissions');
    expect(await screen.findByTestId('android-battery-realme')).toHaveAttribute('open');
  });

  it('opens "other" for an unknown user agent', async () => {
    stubUa('Mozilla/5.0 (Linux; Android 13; Nokia G50) Chrome/120.0');
    mockApi(routes(EMPTY));
    renderScreen();
    await openStep('android-step-permissions');
    await screen.findByTestId('android-battery-other');
    expect(screen.getByTestId('android-battery-other')).toHaveAttribute('open');
    expect(screen.getByTestId('android-battery-samsung')).not.toHaveAttribute('open');
  });

  it('opens Samsung only for a Samsung user agent', async () => {
    stubUa('Mozilla/5.0 (Linux; Android 13; SM-S918B) Chrome/120.0');
    mockApi(routes(EMPTY));
    renderScreen();
    await openStep('android-step-permissions');
    expect(await screen.findByTestId('android-battery-samsung')).toHaveAttribute('open');
  });

  it('draws the import choice with a screen-reader caption', async () => {
    mockApi(routes(EMPTY));
    renderScreen();
    await openStep('android-step-import');
    await openStep('android-step-download');
    const picture = await screen.findByTestId('android-import-picture');
    expect(picture).toHaveTextContent('Select items to import');
    expect(picture).toHaveTextContent('Clear Existing and Import All');
    expect(picture.querySelector('figcaption')).toHaveTextContent(
      'Trong MacroDroid, chọn Select items to import. Đừng chọn Clear Existing and Import All.',
    );
    expect(picture.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('shows the Chrome hint after saving only in an in-app browser', async () => {
    const user = userEvent.setup();
    stubUa('Mozilla/5.0 (Linux; Android 13; SM-S918B; wv) AppleWebKit/537.36 Chrome/120.0');
    mockApi({
      ...routes(READY),
      'POST /api/me/personal/capture/keys': { key: KEY, secret: 'cc_secret_1' },
    });
    renderScreen(fakePlatform({ kind: 'web', saveFile: async () => 'saved' }));
    await user.click(await screen.findByTestId('android-download'));
    const saved = await screen.findByTestId('android-download-saved');
    expect(saved).toHaveTextContent('Đã tải CoinCrew.mdr vào thư mục Tải xuống.');
    expect(saved).toHaveTextContent('Mở trang này bằng Chrome');
    // The import warning lives once, in step 4's drawing and note, not under the saved line.
    expect(within(saved).queryByText(/Clear Existing and Import All/)).not.toBeInTheDocument();
  });

  it('leaves the Chrome hint out in a normal browser', async () => {
    const user = userEvent.setup();
    stubUa('Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36');
    mockApi({
      ...routes(READY),
      'POST /api/me/personal/capture/keys': { key: KEY, secret: 'cc_secret_1' },
    });
    renderScreen(fakePlatform({ kind: 'web', saveFile: async () => 'saved' }));
    await user.click(await screen.findByTestId('android-download'));
    const saved = await screen.findByTestId('android-download-saved');
    expect(saved).toHaveTextContent('Đã tải CoinCrew.mdr vào thư mục Tải xuống.');
    expect(saved).not.toHaveTextContent('Mở trang này bằng Chrome');
  });

  it('puts key safety on its own line next to the download button', async () => {
    mockApi(routes(READY));
    renderScreen();
    const line = await screen.findByTestId('android-key-safety');
    expect(line).toHaveTextContent('Đừng gửi file cho người khác.');
    expect(line).toHaveClass('text-sm');
    expect(screen.getByText('MacroDroid là app tự động hóa miễn phí.')).toBeInTheDocument();
  });

  it('explains macros and the permissions in plain words', async () => {
    mockApi(routes(EMPTY));
    renderScreen();
    await openStep('android-step-download');
    await openStep('android-step-permissions');
    expect(screen.getByTestId('android-step-download')).toHaveTextContent('Macro là một quy tắc tự động');
    expect(screen.getByTestId('android-step-permissions')).toHaveTextContent('để đọc tin ngân hàng');
  });
});

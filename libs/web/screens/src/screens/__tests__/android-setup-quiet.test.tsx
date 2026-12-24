import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import type { CaptureKeyView, CaptureSetupView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { fakePlatform, type FakePlatform } from '../../test/fakePlatform';
import { AndroidSetupScreen } from '@cc/web-capture/screens/AndroidSetupScreen';
import { openStep } from './androidSetupTestUtils';

vi.mock('@cc/web-util/qr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cc/web-util/qr')>()),
  useQrSvg: (payload: string | null) => (payload ? '<svg xmlns="http://www.w3.org/2000/svg"></svg>' : ''),
}));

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

const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120.0 Mobile Safari/537.36';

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

describe('AndroidSetupScreen quieter warning, QR and test picture', () => {
  it('keeps the MacroDroid warning out of danger colours in steps 3 and 4', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    await openStep('android-step-download');
    await openStep('android-step-import');
    for (const id of ['android-step-download', 'android-step-import']) {
      const step = screen.getByTestId(id);
      expect(step.querySelector('.bg-danger-soft')).toBeNull();
      expect(step.querySelector('.text-danger')).toBeNull();
    }
  });

  it('still shows the import warning with its text, neutral', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    await openStep('android-step-import');
    const warning = screen.getByTestId('android-import-warning');
    expect(warning).toHaveAttribute('role', 'note');
    expect(warning).toHaveTextContent('Clear Existing and Import All');
    expect(warning).toHaveClass('bg-muted');
    expect(screen.getByTestId('android-import-picture')).toBeInTheDocument();
  });

  it('shows a QR code and a secondary open-on-phone button on a PC', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgent: WINDOWS_UA });
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    await openStep('android-step-download');
    const qr = await screen.findByTestId('android-open-qr');
    expect(qr).toHaveAttribute('alt', 'Mã QR mở trang cài đặt Android');
    expect(qr.getAttribute('src')).toContain('data:');
    expect(screen.getByText('Quét bằng camera điện thoại để mở trang này')).toBeInTheDocument();
    const button = screen.getByTestId('android-open-on-phone');
    expect(button).not.toHaveClass('bg-primary');
    expect(button).toHaveClass('bg-secondary');
  });

  it('shows no QR code on an Android phone', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgent: ANDROID_UA });
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    await openStep('android-step-download');
    await screen.findByTestId('android-download');
    expect(screen.queryByTestId('android-open-qr')).not.toBeInTheDocument();
    expect(screen.queryByTestId('android-open-on-phone')).not.toBeInTheDocument();
  });

  it('draws the Test actions menu with a caption', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    await openStep('android-step-test');
    const picture = screen.getByTestId('android-test-picture');
    expect(picture.querySelector('[aria-hidden="true"]')).toHaveTextContent('Test actions');
    expect(picture.querySelector('figcaption')).toHaveTextContent(
      'Trong MacroDroid, nhấn giữ macro CoinCrew rồi chọn Test actions.',
    );
  });
});

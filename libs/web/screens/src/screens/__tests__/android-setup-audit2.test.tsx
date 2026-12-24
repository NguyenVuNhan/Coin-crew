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

describe('AndroidSetupScreen second audit fixes', () => {
  it('keeps "I\'ve sent a test" quiet with a hint until the file is downloaded', async () => {
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    await openStep('android-step-test');
    const start = await screen.findByTestId('android-test-start');
    expect(start).toBeDisabled();
    expect(screen.getByTestId('android-test-needs-file')).toHaveTextContent(
      'Tải file và nhập vào MacroDroid trước',
    );
    expect(start).not.toHaveClass('bg-primary');
  });

  it('makes "I\'ve sent a test" the primary action once the file is downloaded', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    const start = await screen.findByTestId('android-test-start');
    await waitFor(() => expect(screen.queryByTestId('android-test-needs-file')).not.toBeInTheDocument());
    expect(start).toHaveClass('bg-primary');
  });

  it('says so when the page link cannot be copied', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen(fakePlatform({ kind: 'zmp' }));

    await user.click(await screen.findByTestId('android-download-copy-link'));
    expect(await screen.findByTestId('android-copy-link-failed')).toHaveTextContent('Không chép được');
  });

  it('shows a retry line when making the file throws for a reason other than the key', async () => {
    const user = userEvent.setup();
    const platform = fakePlatform({
      kind: 'web',
      saveFile: async () => {
        throw new Error('disk');
      },
    });
    mockApi({
      ...routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }),
      'POST /api/me/personal/capture/keys': { key: KEY, secret: 'cc_secret_1' },
    });
    renderScreen(platform);

    const button = await screen.findByTestId('android-download');
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(await screen.findByTestId('android-download-error')).toHaveTextContent('Không tạo được file');
  });
});

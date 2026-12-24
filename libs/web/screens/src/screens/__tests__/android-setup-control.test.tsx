import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaptureKeyView, CaptureSetupView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { fakePlatform } from '../../test/fakePlatform';
import { AndroidSetupScreen } from '@cc/web-capture/screens/AndroidSetupScreen';
import { openStep } from './androidSetupTestUtils';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (document as unknown as Record<string, unknown>).visibilityState;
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

function renderScreen() {
  renderAt(<AndroidSetupScreen />, {
    route: '/settings/capture/android',
    path: '/settings/capture/android',
    platform: fakePlatform({ kind: 'web' }),
  });
  act(() => {
    setLang('vi', false);
  });
}

function becomeVisible() {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

describe('AndroidSetupScreen control while testing', () => {
  it('uses icon buttons with labels for reviewing the apps and changing the consent', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    // Step 1 is done and collapsed: one chevron pattern for every finished step.
    const apps = await screen.findByTestId('android-step-apps-review');
    expect(apps).toHaveAttribute('aria-label', expect.stringContaining('Xem lại'));
    const consent = await screen.findByTestId('android-consent-open');
    expect(consent.tagName).toBe('BUTTON');
    expect(consent).toHaveAttribute('aria-label', 'Đổi');
  });

  it('keeps a text "Chọn" button while consent was never chosen', async () => {
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    await openStep('android-step-consent');
    const choose = await screen.findByTestId('android-consent-open');
    expect(choose).toHaveTextContent('Chọn');
  });

  it('cancels the wait and brings the start button back', async () => {
    const user = userEvent.setup();
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    await user.click(await screen.findByTestId('android-test-start'));
    expect(await screen.findByTestId('android-test-wait')).toBeInTheDocument();
    await user.click(screen.getByTestId('android-test-cancel'));
    expect(await screen.findByTestId('android-test-start')).toBeInTheDocument();
    expect(screen.queryByTestId('android-test-wait')).not.toBeInTheDocument();
  });

  it('starts listening when the page becomes visible and a key exists', async () => {
    // Auto-listen only follows a visit to step 6, so report it on screen.
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private cb: (entries: { isIntersecting: boolean }[]) => void) {}
        observe() {
          this.cb([{ isIntersecting: true }]);
        }
        disconnect() {}
      },
    );
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    await waitFor(() => expect(screen.getByTestId('android-test-start')).toHaveClass('bg-primary'));
    becomeVisible();
    expect(await screen.findByTestId('android-test-wait')).toBeInTheDocument();
  });

  it('does not start listening on visibilitychange without a key', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    await openStep('android-step-test');
    await screen.findByTestId('android-test-start');
    becomeVisible();
    expect(screen.queryByTestId('android-test-wait')).not.toBeInTheDocument();
    expect(screen.getByTestId('android-test-start')).toBeInTheDocument();
  });

  it('opens the detected brand battery list from the help item', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
    );
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    const start = await screen.findByTestId('android-test-start');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      fireEvent.click(start);
      act(() => {
        vi.advanceTimersByTime(61_000);
      });
    } finally {
      vi.useRealTimers();
    }

    const help = await screen.findByTestId('android-test-help-battery');
    const details = screen.getByTestId('android-battery-pixel') as HTMLDetailsElement;
    details.open = false;
    expect(details.open).toBe(false);
    await user.click(help);
    await waitFor(() => expect(details.open).toBe(true));
  });
});

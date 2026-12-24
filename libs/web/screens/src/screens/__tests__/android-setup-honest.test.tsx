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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (document as unknown as Record<string, unknown>).visibilityState;
});

const DAY = 24 * 3600 * 1000;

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

/** A stand-in IntersectionObserver whose callbacks the test fires by hand. */
function stubIntersectionObserver(): { intersect: () => void } {
  const observers: { cb: IntersectionObserverCallback; targets: Element[] }[] = [];
  class FakeObserver {
    private entry: { cb: IntersectionObserverCallback; targets: Element[] };
    constructor(cb: IntersectionObserverCallback) {
      this.entry = { cb, targets: [] };
      observers.push(this.entry);
    }
    observe(target: Element) {
      this.entry.targets.push(target);
    }
    unobserve() {}
    disconnect() {
      this.entry.targets = [];
    }
    takeRecords() {
      return [];
    }
  }
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  return {
    intersect: () => {
      act(() => {
        for (const o of observers) {
          if (o.targets.length === 0) continue;
          o.cb(
            o.targets.map((target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry),
            {} as IntersectionObserver,
          );
        }
      });
    },
  };
}

describe('AndroidSetupScreen honest status and test wording', () => {
  it('does not start listening on return to the tab until step 6 has been seen', async () => {
    const io = stubIntersectionObserver();
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    await waitFor(() => expect(screen.getByTestId('android-test-start')).toHaveClass('bg-primary'));
    becomeVisible();
    expect(screen.queryByTestId('android-test-wait')).not.toBeInTheDocument();

    io.intersect();
    becomeVisible();
    expect(await screen.findByTestId('android-test-wait')).toBeInTheDocument();
  });

  it('ends an auto-started wait quietly: back to idle, no help, no not-received title', async () => {
    const io = stubIntersectionObserver();
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    await waitFor(() => expect(screen.getByTestId('android-test-start')).toHaveClass('bg-primary'));
    io.intersect();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      becomeVisible();
      expect(screen.getByTestId('android-test-wait')).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(61_000);
      });
      expect(screen.queryByTestId('android-test-help')).not.toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
    } finally {
      vi.useRealTimers();
    }

    expect(await screen.findByTestId('android-test-start')).toBeInTheDocument();
    expect(screen.queryByTestId('android-test-wait')).not.toBeInTheDocument();
    expect(screen.queryByTestId('android-test-help')).not.toBeInTheDocument();
    expect(screen.queryByTestId('android-test-not-received')).not.toBeInTheDocument();
    expect(screen.queryByTestId('android-test-retry')).not.toBeInTheDocument();
  });

  it('says it is working when a message arrived within 3 days', async () => {
    const now = Date.now();
    mockApi(
      routes(
        { consent: 'yes', apps: ['com.VCB'], lastTestAt: new Date(now - 6 * DAY).toISOString() },
        [{ ...KEY, createdAt: new Date(now - 7 * DAY).toISOString(), lastUsedAt: new Date(now - DAY).toISOString() }],
      ),
    );
    renderScreen();

    const status = await screen.findByTestId('android-status');
    await waitFor(() => expect(status).toHaveTextContent('Đang hoạt động · tin gần nhất'));
    expect(status).toHaveClass('bg-secondary');
    expect(screen.queryByTestId('android-status-check')).not.toBeInTheDocument();
  });

  it('turns quiet after 3 days with no message and links to the battery step', async () => {
    const user = userEvent.setup();
    const now = Date.now();
    mockApi(
      routes(
        { consent: 'yes', apps: ['com.VCB'], lastTestAt: new Date(now - 6 * DAY).toISOString() },
        [{ ...KEY, createdAt: new Date(now - 7 * DAY).toISOString(), lastUsedAt: new Date(now - 5 * DAY).toISOString() }],
      ),
    );
    renderScreen();

    const check = await screen.findByTestId('android-status-check');
    const status = screen.getByTestId('android-status');
    expect(status).toHaveTextContent('Chưa nhận tin nào từ');
    expect(status).toHaveClass('bg-warning-soft');
    expect(check).toHaveTextContent('Kiểm tra pin');

    const review = screen.getByTestId('android-step-permissions-review');
    expect(review).toHaveAttribute('aria-expanded', 'false');
    await user.click(check);
    await waitFor(() => expect(review).toHaveAttribute('aria-expanded', 'true'));
  });

  it('after a tapped wait times out: timeout title, resend hint and the new retry label', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    const start = await screen.findByTestId('android-test-start');
    await waitFor(() => expect(start).toHaveClass('bg-primary'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      fireEvent.click(start);
      act(() => {
        vi.advanceTimersByTime(121_000);
      });
    } finally {
      vi.useRealTimers();
    }

    const title = await screen.findByTestId('android-test-not-received');
    expect(title).toHaveTextContent('Chưa nhận được tin thử. Kiểm tra:');
    expect(screen.getByTestId('android-test-help')).toContainElement(title);
    expect(screen.getByTestId('android-test-help')).not.toHaveTextContent('Chưa thấy gì sau 1 phút');
    expect(screen.getByTestId('android-test-resend-hint')).toHaveTextContent(
      'nhấn giữ macro "CoinCrew" › Test actions',
    );
    expect(screen.getByTestId('android-test-retry')).toHaveTextContent('Tôi đã gửi lại');
  });

  it('names the saved apps in the success note', async () => {
    const user = userEvent.setup();
    const now = Date.now();
    mockApi(
      routes(
        { consent: 'yes', apps: ['com.VCB', 'com.mbmobile'], lastTestAt: new Date(now - 10_000).toISOString() },
        [{ ...KEY, createdAt: new Date(now - DAY).toISOString() }],
      ),
    );
    renderScreen();

    await openStep('android-step-test', user);
    await user.click(await screen.findByTestId('android-test-start'));
    const ok = await screen.findByTestId('android-test-ok');
    expect(ok).toHaveTextContent('Xong! Từ giờ, mỗi khi VCB Digibank, MB Bank báo tin');
    expect(ok).toHaveTextContent('nhãn "Thử"');
  });
});

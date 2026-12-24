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
  vi.useRealTimers();
  vi.restoreAllMocks();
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

describe('AndroidSetupScreen status at a glance', () => {
  it('says "working" when every step is done, even with consent left at the default', async () => {
    // Test arrived 02/12 09:00 VN time, after the key made 01/12 08:00; "now" is that afternoon.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T08:00:00.000Z'));
    mockApi(routes({ consent: null, apps: ['com.VCB'], lastTestAt: '2026-12-02T02:00:00.000Z' }, [KEY]));
    renderScreen();

    const status = await screen.findByTestId('android-status');
    await waitFor(() =>
      expect(status).toHaveTextContent('Đang hoạt động · tin gần nhất 09:00 ngày 02/12'),
    );
    expect(screen.queryByTestId('android-status-next')).not.toBeInTheDocument();
    expect(screen.getByTestId('android-step-consent')).toHaveAttribute('data-done', 'true');
    await userEvent.setup().click(screen.getByTestId('android-step-consent-review'));
    expect(screen.getByTestId('android-consent-state')).toHaveTextContent('Không (mặc định)');
    expect(screen.queryByTestId('android-consent-skip')).not.toBeInTheDocument();
  });

  it('collapses finished steps behind review buttons that expand one step', async () => {
    const user = userEvent.setup();
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: '2026-12-02T02:00:00.000Z' }, [KEY]));
    renderScreen();

    const review = await screen.findByTestId('android-step-import-review');
    expect(review).toHaveAttribute('aria-expanded', 'false');
    expect(review).toHaveAccessibleName('Xem lại Mở file trong MacroDroid');
    for (const id of ['android-step-consent', 'android-step-download', 'android-step-permissions']) {
      expect(screen.getByTestId(`${id}-review`)).toBeInTheDocument();
    }
    expect(screen.queryByTestId('android-import-warning')).not.toBeInTheDocument();
    expect(screen.queryByTestId('android-consent-open')).not.toBeInTheDocument();

    await user.click(review);
    expect(review).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('android-import-warning')).toBeInTheDocument();
    // Only that one step opened.
    expect(screen.queryByTestId('android-consent-open')).not.toBeInTheDocument();
    expect(screen.queryByTestId('android-battery-samsung')).not.toBeInTheDocument();
  });

  it('counts six steps left on a fresh setup and jumps to the first one', async () => {
    const user = userEvent.setup();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    const status = await screen.findByTestId('android-status');
    expect(status).toHaveTextContent('Còn 6 bước');
    // Only the first phase is open; later steps wait behind their chevron.
    expect(screen.getByTestId('android-step-import-review')).toBeInTheDocument();
    expect(screen.queryByTestId('android-import-warning')).not.toBeInTheDocument();

    const next = within(status).getByTestId('android-status-next');
    const heading = screen.getByTestId('android-step-apps').querySelector('h2')!;
    expect(next).toHaveTextContent(heading.textContent ?? '');
    await user.click(next);
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'start' }));
    expect(heading).toHaveFocus();
  });

  it('labels an unchosen consent as the default "No" and keeps the skip note while not done', async () => {
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    await openStep('android-step-consent');
    await waitFor(() =>
      expect(screen.getByTestId('android-consent-state')).toHaveTextContent('Không (mặc định)'),
    );
    expect(screen.getByTestId('android-consent-skip')).toBeInTheDocument();
    expect(screen.getByTestId('android-step-consent')).toHaveAttribute('data-done', 'false');
  });

  it('fills done circles with the primary colour and leaves pending ones soft', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('android-step-apps')).toHaveAttribute('data-done', 'true'),
    );
    const doneCircle = screen.getByTestId('android-step-apps').querySelector('span[aria-hidden="true"]');
    expect(doneCircle).toHaveClass('bg-primary', 'text-primary-foreground');
    const pendingCircle = screen.getByTestId('android-step-test').querySelector('span[aria-hidden="true"]');
    expect(pendingCircle).toHaveClass('bg-secondary', 'text-secondary-foreground');
    expect(pendingCircle).toHaveTextContent('6');
  });
});

import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaptureKeyView, CaptureSetupView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { fakePlatform } from '@cc/web-shared/test/fakePlatform';
import { AndroidSetupScreen } from '../AndroidSetupScreen';
import { CaptureKeysScreen } from '../CaptureKeysScreen';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function key(id: string, name: string, createdAt: string): CaptureKeyView {
  return { id, name, last4: id.slice(-4).padStart(4, '0'), createdAt, lastUsedAt: null };
}

const NEW_KEY = key('k-new1', 'MacroDroid · 01/12 08:00', '2026-12-01T01:00:00.000Z');

function renderScreen() {
  const result = renderAt(<AndroidSetupScreen />, {
    route: '/settings/capture/android',
    path: '/settings/capture/android',
    platform: fakePlatform({ kind: 'web' }),
  });
  act(() => {
    setLang('vi', false);
  });
  return result;
}

describe('AndroidSetupScreen audit fixes', () => {
  it('keeps one always-mounted status region outside the inert wait button', async () => {
    const user = userEvent.setup();
    const setup: CaptureSetupView = { consent: 'yes', apps: ['com.VCB'], lastTestAt: null };
    mockApi({
      'GET /api/me/personal/capture/setup': setup,
      'GET /api/me/personal/capture/keys': { keys: [NEW_KEY] },
    });
    renderScreen();

    const status = await screen.findByTestId('android-test-status');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveTextContent('');

    await user.click(await screen.findByTestId('android-test-start'));
    const wait = await screen.findByTestId('android-test-wait');
    expect(screen.getByTestId('android-test-status')).toBe(status);
    expect(status).toHaveTextContent('Đang chờ tin thử đến…');
    expect(wait.contains(status)).toBe(false);
    expect(status.closest('button')).toBeNull();
    // The ticking m:ss counter is visible but silent.
    const counter = wait.querySelector('.tabular-nums');
    expect(counter).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('sends the pending app list when the screen unmounts inside the debounce window', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'GET /api/me/personal/capture/setup': { consent: null, apps: [], lastTestAt: null },
      'GET /api/me/personal/capture/keys': { keys: [] },
      'PUT /api/me/personal/capture/apps': { consent: null, apps: ['com.VCB'], lastTestAt: null },
    });
    const { unmount } = renderScreen();

    await user.click(await screen.findByTestId('android-app-vcb-digibank'));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    unmount();

    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT' && c.path === '/api/me/personal/capture/apps');
      expect(put).toBeDefined();
      expect((put!.body as { apps: string[] }).apps).toEqual(['com.VCB']);
    });
  });

  it('stops the 1 s elapsed timer once the test arrives', async () => {
    const user = userEvent.setup();
    let started = false;
    mockApi({
      'GET /api/me/personal/capture/setup': () =>
        Response.json({
          consent: 'yes',
          apps: ['com.VCB'],
          lastTestAt: started ? new Date().toISOString() : null,
        }),
      'GET /api/me/personal/capture/keys': { keys: [NEW_KEY] },
    });
    const setSpy = vi.spyOn(globalThis, 'setInterval');
    const clearSpy = vi.spyOn(globalThis, 'clearInterval');
    renderScreen();

    const start = await screen.findByTestId('android-test-start');
    started = true;
    await user.click(start);

    expect(await screen.findByTestId('android-test-ok')).toBeInTheDocument();
    const tickers = setSpy.mock.results
      .filter((_, i) => setSpy.mock.calls[i]![1] === 1000)
      .map((r) => r.value as unknown);
    expect(tickers.length).toBeGreaterThan(0);
    const cleared = clearSpy.mock.calls.map((c) => c[0] as unknown);
    for (const id of tickers) expect(cleared).toContain(id);
    expect(screen.getByTestId('android-test-status')).toHaveTextContent(/Đã nhận lúc/);
  });

  it('does not mark steps 4 and 5 done while no apps are saved', async () => {
    mockApi({
      'GET /api/me/personal/capture/setup': {
        consent: 'yes',
        apps: [],
        lastTestAt: '2026-12-02T00:00:00.000Z',
      },
      'GET /api/me/personal/capture/keys': { keys: [NEW_KEY] },
    });
    renderScreen();

    const test = await screen.findByTestId('android-step-test');
    await waitFor(() => expect(test).toHaveAttribute('data-done', 'true'));
    expect(screen.getByTestId('android-step-import')).toHaveAttribute('data-done', 'false');
    expect(screen.getByTestId('android-step-permissions')).toHaveAttribute('data-done', 'false');
  });
});

describe('CaptureKeysScreen setup nav', () => {
  it('has an accessible name', async () => {
    mockApi({
      'GET /api/me/personal/capture/keys': { keys: [] },
      'GET /api/me/personal/capture/setup': { consent: null, apps: [], lastTestAt: null },
      'GET /api/me/personal/inbox/learned': { templates: [], accounts: [], merchants: [] },
      'GET /api/me/personal/wallets': { wallets: [] },
      'GET /api/me/personal/categories': { categories: [] },
    });
    renderAt(<CaptureKeysScreen />, { route: '/settings/capture', path: '/settings/capture' });
    act(() => {
      setLang('vi', false);
    });

    const nav = await screen.findByTestId('capture-setup-rows');
    expect(nav).toHaveAccessibleName('Thiết lập nhập tự động');
    expect(screen.getByRole('navigation', { name: 'Thiết lập nhập tự động' })).toBe(nav);
  });
});

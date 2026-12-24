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

function key(
  id: string,
  name: string,
  createdAt: string,
  lastUsedAt: string | null = null,
): CaptureKeyView {
  return { id, name, last4: id.slice(-4).padStart(4, '0'), createdAt, lastUsedAt };
}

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

describe('AndroidSetupScreen critique fixes', () => {
  it('F1: in the Zalo Mini App there is no download button and no key is ever created', async () => {
    const platform = fakePlatform({ kind: 'zmp' });
    const { calls } = mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen(platform);

    expect(await screen.findByTestId('android-download-failed')).toHaveTextContent(
      'Mở CoinCrew bằng Chrome trên điện thoại Android để tải file',
    );
    expect(screen.getByTestId('android-download-copy-link')).toBeInTheDocument();
    expect(screen.queryByTestId('android-download')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(platform.calls.saveFile).toHaveLength(0);
  });

  it('F2: revoke is hidden until a test arrives after the newest key', async () => {
    mockApi(
      routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: '2026-12-05T00:00:00.000Z' }, [
        key('k-old1', 'MacroDroid · 01/12 08:00', '2026-12-01T01:00:00.000Z'),
        key('k-new1', 'MacroDroid · 08/12 08:00', '2026-12-08T01:00:00.000Z'),
      ]),
    );
    renderScreen();

    expect(await screen.findByText('Khóa "MacroDroid · 08/12 08:00" đã sẵn sàng.')).toBeInTheDocument();
    expect(screen.queryByTestId('android-revoke-old')).not.toBeInTheDocument();
  });

  it('F2: the confirm modal lists and revokes only the older keys', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: '2026-12-08T02:00:00.000Z' }, [
        key('k-old1', 'MacroDroid · 01/12 08:00', '2026-12-01T01:00:00.000Z', '2026-12-02T03:00:00.000Z'),
        key('k-old2', 'MacroDroid · 03/12 08:00', '2026-12-03T01:00:00.000Z'),
        key('k-new1', 'MacroDroid · 08/12 08:00', '2026-12-08T01:00:00.000Z'),
        key('k-other', 'Tasker', '2026-11-01T01:00:00.000Z'),
      ]),
      'POST /api/me/personal/capture/keys/k-old1/revoke': null,
      'POST /api/me/personal/capture/keys/k-old2/revoke': null,
    });
    renderScreen();

    await user.click(await screen.findByTestId('android-revoke-old'));
    const list = await screen.findByTestId('android-revoke-list');
    expect(list).toHaveTextContent('MacroDroid · 01/12 08:00');
    expect(list).toHaveTextContent('Dùng gần nhất 02/12 10:00');
    expect(list).toHaveTextContent('MacroDroid · 03/12 08:00');
    expect(list).not.toHaveTextContent('08/12');
    expect(calls.some((c) => c.path.endsWith('/revoke'))).toBe(false);

    await user.click(screen.getByTestId('android-revoke-confirm'));

    await waitFor(() => {
      const revokes = calls.filter((c) => c.method === 'POST' && c.path.endsWith('/revoke'));
      expect(revokes.map((c) => c.path).sort()).toEqual([
        '/api/me/personal/capture/keys/k-old1/revoke',
        '/api/me/personal/capture/keys/k-old2/revoke',
      ]);
    });
  });

  it('F4: step 6 is not done while waiting for a new test', async () => {
    const user = userEvent.setup();
    // An earlier test passed for this key, so step 6 starts done…
    mockApi(
      routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: '2026-12-02T00:00:00.000Z' }, [
        key('k-new1', 'MacroDroid · 01/12 08:00', '2026-12-01T01:00:00.000Z'),
      ]),
    );
    renderScreen();

    const step = await screen.findByTestId('android-step-test');
    await waitFor(() => expect(step).toHaveAttribute('data-done', 'true'));

    // …but once the user starts a new wait, it is not shown as done until a test arrives.
    await openStep('android-step-test', user);
    await user.click(screen.getByTestId('android-test-start'));
    expect(await screen.findByTestId('android-test-wait')).toBeDisabled();
    expect(screen.getByTestId('android-test-wait')).toHaveTextContent(/Đang chờ… 0:0\d/);
    expect(step).toHaveAttribute('data-done', 'false');
    expect(screen.queryByTestId('android-step-test-done')).not.toBeInTheDocument();
  });

  it('F4: step 6 is not done when the last test is older than the newest key', async () => {
    mockApi(
      routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: '2026-12-05T00:00:00.000Z' }, [
        key('k-new1', 'MacroDroid · 08/12 08:00', '2026-12-08T01:00:00.000Z'),
      ]),
    );
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('android-step-download')).toHaveAttribute('data-done', 'true'),
    );
    expect(screen.getByTestId('android-step-test')).toHaveAttribute('data-done', 'false');
    expect(screen.getByTestId('android-step-import')).toHaveAttribute('data-done', 'false');
    expect(screen.getByTestId('android-step-permissions')).toHaveAttribute('data-done', 'false');
  });

  it('F4: a test newer than the newest key marks steps 4, 5 and 6 done', async () => {
    mockApi(
      routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: '2026-12-08T02:00:00.000Z' }, [
        key('k-new1', 'MacroDroid · 08/12 08:00', '2026-12-08T01:00:00.000Z'),
      ]),
    );
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('android-step-test')).toHaveAttribute('data-done', 'true'),
    );
    expect(screen.getByTestId('android-step-import')).toHaveAttribute('data-done', 'true');
    expect(screen.getByTestId('android-step-permissions')).toHaveAttribute('data-done', 'true');
  });

  it('F4: step 3 needs both a saved app and a MacroDroid key', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [key('k-t', 'Tasker', '2026-12-01T01:00:00.000Z')]));
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('android-step-apps')).toHaveAttribute('data-done', 'true'),
    );
    expect(screen.getByTestId('android-step-download')).toHaveAttribute('data-done', 'false');
  });

  it('F5: the full app list (behind "Xem thêm") is grouped under bank, wallet and shopping headings', async () => {
    const user = userEvent.setup();
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    await user.click(await screen.findByTestId('android-apps-more'));
    const step = await screen.findByTestId('android-step-apps');
    const apps = within(step);
    expect(apps.getByText('Ngân hàng')).toBeInTheDocument();
    expect(apps.getByText('Ví điện tử')).toBeInTheDocument();
    expect(apps.getByText('Đi lại & mua sắm')).toBeInTheDocument();
    expect(within(screen.getByTestId('android-apps-wallet')).getByTestId('android-app-momo')).toBeInTheDocument();
  });

  it('F13: the new key name carries the VN date and time', async () => {
    const user = userEvent.setup();
    const platform = fakePlatform({ kind: 'web', saveFile: async () => 'saved' as const });
    const { calls } = mockApi({
      ...routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }),
      'POST /api/me/personal/capture/keys': {
        key: key('k-new9', 'MacroDroid · 09/12 08:00', '2026-12-09T01:00:00.000Z'),
        secret: 'cc_secret_9',
      },
    });
    renderScreen(platform);

    const button = await screen.findByTestId('android-download');
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);

    expect(await screen.findByTestId('android-download-saved')).toHaveTextContent(
      'Đã tải CoinCrew.mdr vào thư mục Tải xuống.',
    );
    const post = calls.find((c) => c.method === 'POST');
    expect((post!.body as { name: string }).name).toMatch(/^MacroDroid · \d{2}\/\d{2} \d{2}:\d{2}$/);
  });
});

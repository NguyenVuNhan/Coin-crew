import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaptureKeyView, CaptureSetupView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import type { PlatformBridge } from '@cc/web-platform';
import { mockApi, renderAt } from '../../test/render';
import { fakePlatform, type FakePlatform } from '../../test/fakePlatform';
import { AndroidSetupScreen } from '@cc/web-capture/screens/AndroidSetupScreen';
import { openStep } from './androidSetupTestUtils';

afterEach(() => {
  vi.unstubAllGlobals();
});

const VPBANK_PKGS = ['com.vpbank.neo', 'com.vnpay.vpbankonline', 'com.vpb.mbanking'];

function key(id: string, name: string, createdAt: string): CaptureKeyView {
  return { id, name, last4: id.slice(-4).padStart(4, '0'), createdAt, lastUsedAt: null };
}

function routes(setup: CaptureSetupView, keys: CaptureKeyView[] = []) {
  return {
    'GET /api/me/personal/capture/setup': setup,
    'GET /api/me/personal/capture/keys': { keys },
  };
}

function renderScreen(platform: FakePlatform | PlatformBridge = fakePlatform({ kind: 'web' })) {
  renderAt(<AndroidSetupScreen />, {
    route: '/settings/capture/android',
    path: '/settings/capture/android',
    platform,
  });
  act(() => {
    setLang('vi', false);
  });
}

async function blobText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe('AndroidSetupScreen', () => {
  it('renders all six steps with nothing ticked and download disabled', async () => {
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    expect(await screen.findByTestId('android-setup-screen')).toBeInTheDocument();
    for (const id of [
      'android-step-apps',
      'android-step-consent',
      'android-step-download',
      'android-step-import',
      'android-step-permissions',
      'android-step-test',
    ]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
    expect(screen.getByText('Cài cho Android')).toBeInTheDocument();
    expect(screen.getByTestId('android-limits')).toBeInTheDocument();

    const vpbank = await screen.findByTestId('android-app-vpbank-neo');
    expect(vpbank).toHaveAttribute('aria-checked', 'false');
    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).toHaveAttribute('aria-checked', 'false');
    }
    // Step 3 waits behind its chevron until step 1 is done; the download stays disabled.
    await openStep('android-step-download');
    expect(screen.getByTestId('android-download')).toBeDisabled();
  });

  it('ticking VPBank NEO saves all its packages', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...routes({ consent: null, apps: [], lastTestAt: null }),
      'PUT /api/me/personal/capture/apps': { consent: null, apps: VPBANK_PKGS, lastTestAt: null },
    });
    renderScreen();

    await user.click(await screen.findByTestId('android-app-vpbank-neo'));

    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT' && c.path === '/api/me/personal/capture/apps');
      expect(put).toBeDefined();
      expect((put!.body as { apps: string[] }).apps.sort()).toEqual([...VPBANK_PKGS].sort());
    });
    await waitFor(() => expect(screen.getByTestId('android-download')).toBeEnabled());
  });

  it('download creates a MacroDroid key and saves CoinCrew.mdr with the apps and secret', async () => {
    const user = userEvent.setup();
    const platform = fakePlatform({ kind: 'web' });
    const created = key('k-new1', 'MacroDroid · 09/12', '2026-12-09T01:00:00.000Z');
    const { calls } = mockApi({
      ...routes({ consent: 'yes', apps: ['com.VCB', 'com.mservice.momotransfer'], lastTestAt: null }),
      'POST /api/me/personal/capture/keys': { key: created, secret: 'cc_secret_123' },
    });
    renderScreen(platform);

    const button = await screen.findByTestId('android-download');
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);

    await waitFor(() => expect(platform.calls.saveFile).toHaveLength(1));
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/me/personal/capture/keys');
    expect((post!.body as { name: string }).name.startsWith('MacroDroid ·')).toBe(true);

    const [blob, fileName] = platform.calls.saveFile[0] as [Blob, string];
    expect(fileName).toBe('CoinCrew.mdr');
    const json = JSON.parse(await blobText(blob)) as {
      macroList: {
        m_triggerList: { m_packageNameList?: string[] }[];
        m_actionList: unknown[];
      }[];
    };
    const trigger = json.macroList[0]!.m_triggerList.find((tr) => tr.m_packageNameList);
    expect(trigger!.m_packageNameList).toEqual(
      expect.arrayContaining(['com.VCB', 'com.mservice.momotransfer']),
    );
    expect(JSON.stringify(json.macroList[0]!.m_actionList)).toContain(
      '"paramValue":"Bearer cc_secret_123"',
    );
    expect(screen.queryByTestId('android-download-failed')).not.toBeInTheDocument();
  });

  it('shows the Chrome note when saveFile returns failed', async () => {
    const user = userEvent.setup();
    const platform = fakePlatform({ kind: 'web', saveFile: async () => 'failed' as const });
    mockApi({
      ...routes({ consent: 'no', apps: ['com.VCB'], lastTestAt: null }),
      'POST /api/me/personal/capture/keys': {
        key: key('k-new2', 'MacroDroid · 09/12', '2026-12-09T01:00:00.000Z'),
        secret: 'cc_secret_456',
      },
    });
    renderScreen(platform);

    const button = await screen.findByTestId('android-download');
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);

    expect(await screen.findByTestId('android-download-failed')).toHaveTextContent(
      'Mở CoinCrew bằng Chrome trên điện thoại Android để tải file.',
    );
  });

  it('shows the Chrome note and a copy-link button, with no download button, when saveFile is missing', async () => {
    const platform: PlatformBridge = { ...fakePlatform({ kind: 'web' }), saveFile: undefined };
    mockApi(routes({ consent: 'no', apps: ['com.VCB'], lastTestAt: null }));
    renderScreen(platform);

    expect(await screen.findByTestId('android-download-failed')).toHaveTextContent(
      'Mở CoinCrew bằng Chrome trên điện thoại Android để tải file.',
    );
    expect(screen.getByTestId('android-download-copy-link')).toBeInTheDocument();
    expect(screen.queryByTestId('android-download')).not.toBeInTheDocument();
  });

  it('with two MacroDroid keys, revoking old keys revokes the older one', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: '2026-12-08T02:00:00.000Z' }, [
        key('k-old1', 'MacroDroid · 01/12', '2026-12-01T01:00:00.000Z'),
        key('k-new3', 'MacroDroid · 08/12', '2026-12-08T01:00:00.000Z'),
        key('k-other', 'Tasker', '2026-11-01T01:00:00.000Z'),
      ]),
      'POST /api/me/personal/capture/keys/k-old1/revoke': null,
    });
    renderScreen();

    await user.click(await screen.findByTestId('android-revoke-old'));
    await user.click(await screen.findByTestId('android-revoke-confirm'));

    await waitFor(() => {
      const revokes = calls.filter((c) => c.method === 'POST' && c.path.endsWith('/revoke'));
      expect(revokes.map((c) => c.path)).toEqual(['/api/me/personal/capture/keys/k-old1/revoke']);
    });
  });

  it('warns never to choose "Clear Existing and Import All"', async () => {
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    await openStep('android-step-import');
    expect(await screen.findByTestId('android-import-warning')).toHaveTextContent(
      'Clear Existing and Import All',
    );
  });

  it('test step shows success when a newer test arrives after tapping', async () => {
    const user = userEvent.setup();
    let tapped = false;
    // The test can only start once a MacroDroid file (key) exists.
    mockApi({
      'GET /api/me/personal/capture/keys': {
        keys: [key('k-made', 'MacroDroid · 01/12 08:00', '2026-12-01T01:00:00.000Z')],
      },
      'GET /api/me/personal/capture/setup': () =>
        Response.json({
          consent: 'yes',
          apps: ['com.VCB'],
          lastTestAt: tapped ? new Date(Date.now() + 1000).toISOString() : null,
        } satisfies CaptureSetupView),
    });
    renderScreen();

    const start = await screen.findByTestId('android-test-start');
    expect(screen.queryByTestId('android-test-ok')).not.toBeInTheDocument();
    tapped = true;
    await user.click(start);

    const ok = await screen.findByTestId('android-test-ok');
    expect(ok).toHaveTextContent(/Đã nhận lúc \d{2}:\d{2} từ MacroDroid/);
    expect(screen.getByTestId('android-test-inbox')).toHaveAttribute('href', '/inbox');
  });
});

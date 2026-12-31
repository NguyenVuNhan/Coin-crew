import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaptureSetupView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { CaptureKeysScreen } from '../CaptureKeysScreen';

afterEach(() => {
  vi.unstubAllGlobals();
});

function routes(setup: CaptureSetupView) {
  return {
    'GET /api/me/personal/capture/keys': { keys: [] },
    'GET /api/me/personal/inbox/learned': { templates: [], accounts: [], merchants: [] },
    'GET /api/me/personal/wallets': { wallets: [] },
    'GET /api/me/personal/categories': { categories: [] },
    'GET /api/me/personal/capture/setup': setup,
  };
}

function renderScreen() {
  renderAt(<CaptureKeysScreen />, { route: '/settings/capture', path: '/settings/capture' });
  act(() => {
    setLang('vi', false);
  });
}

describe('CaptureKeysScreen setup rows', () => {
  it('renders the Android row linking to the checklist, above the explainer', async () => {
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    const android = await screen.findByTestId('capture-android-row');
    expect(android).toHaveTextContent('Cài trên Android');
    expect(android).toHaveAttribute('href', '/settings/capture/android');

    const explainer = screen.getByTestId('capture-keys-explainer');
    expect(
      android.compareDocumentPosition(explainer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    [null, 'Chưa chọn'],
    ['yes', 'AI: Bật · Mẫu tin: Bật'],
    ['no', 'AI: Tắt · Mẫu tin: Tắt'],
  ] as const)('consent %s shows "%s"', async (consent, label) => {
    mockApi(routes({ consent, apps: [], lastTestAt: null }));
    renderScreen();

    const row = await screen.findByTestId('capture-consent-row');
    expect(row).toHaveTextContent('Chia sẻ dữ liệu');
    await waitFor(() => expect(screen.getByTestId('capture-consent-state')).toHaveTextContent(label));
  });

  it('tapping the consent row opens the sheet, and choosing updates the row', async () => {
    const user = userEvent.setup();
    const view = {
      answers: { messages: null, samples: null, bookingPictures: null },
      available: { messages: false, samples: false, bookingPictures: false },
      askAgain: [],
    };
    let consent: 'yes' | null = null;
    const api = mockApi({
      ...routes({ consent, apps: [], lastTestAt: null }),
      'GET /api/me/personal/capture/setup': () =>
        Response.json({ consent, samples: null, apps: [], lastTestAt: null }),
      'GET /api/me/sharing': view,
      'PATCH /api/me/sharing': () => {
        consent = 'yes';
        return Response.json({ ...view, answers: { ...view.answers, messages: 'yes' } });
      },
    });
    renderScreen();

    await waitFor(() =>
      expect(screen.getByTestId('capture-consent-state')).toHaveTextContent('Chưa chọn'),
    );
    await user.click(screen.getByTestId('capture-consent-row'));
    const toggle = await screen.findByTestId('sharing-messages');
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    await waitFor(() => expect(api.calls).toContainEqual({
      method: 'PATCH', path: '/api/me/sharing', body: { purpose: 'messages', choice: 'yes', textVersion: 1 },
    }));

    await waitFor(() =>
      expect(screen.getByTestId('capture-consent-state')).toHaveTextContent('AI: Bật · Mẫu tin: Tắt'),
    );
  });
});

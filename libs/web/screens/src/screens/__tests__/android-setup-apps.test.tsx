import { describe, it, expect } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaptureKeyView, CaptureSetupView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { fakePlatform } from '../../test/fakePlatform';
import { AndroidSetupScreen } from '@cc/web-capture/screens/AndroidSetupScreen';
import { openStep } from './androidSetupTestUtils';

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

describe('AndroidSetupScreen shorter app picker with logos', () => {
  it('shows 7 common tiles and "Xem thêm 14 app" on a fresh page', async () => {
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    const step = await screen.findByTestId('android-step-apps');
    const checkboxes = within(step).getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(7);

    expect(screen.getByTestId('android-app-vcb-digibank')).toBeInTheDocument();
    expect(screen.getByTestId('android-app-techcombank')).toBeInTheDocument();
    expect(screen.getByTestId('android-app-mb-bank')).toBeInTheDocument();
    expect(screen.getByTestId('android-app-bidv')).toBeInTheDocument();
    expect(screen.getByTestId('android-app-vpbank-neo')).toBeInTheDocument();
    expect(screen.getByTestId('android-app-momo')).toBeInTheDocument();
    expect(screen.getByTestId('android-app-zalopay')).toBeInTheDocument();

    expect(screen.getByTestId('android-apps-more')).toHaveTextContent('Xem thêm 14 app');
    expect(screen.queryByTestId('android-apps-bank')).not.toBeInTheDocument();
  });

  it('shows a saved non-common app as a tile without expanding', async () => {
    const user = userEvent.setup();
    mockApi(routes({ consent: 'yes', apps: ['com.vib.myvib2'], lastTestAt: null }));
    renderScreen();

    await screen.findByTestId('android-apps-summary');
    await openStep('android-step-apps', user);

    const step = screen.getByTestId('android-step-apps');
    expect(within(step).getAllByRole('checkbox')).toHaveLength(8);
    expect(screen.getByTestId('android-app-vib')).toBeChecked();
    expect(screen.getByTestId('android-apps-more')).toHaveTextContent('Xem thêm 13 app');
  });

  it('reveals all grouped sections and hides the more button when clicked', async () => {
    const user = userEvent.setup();
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    await user.click(await screen.findByTestId('android-apps-more'));

    expect(screen.queryByTestId('android-apps-more')).not.toBeInTheDocument();
    expect(screen.getByTestId('android-apps-bank')).toBeInTheDocument();
    expect(screen.getByTestId('android-apps-wallet')).toBeInTheDocument();
    expect(screen.getByTestId('android-apps-shop')).toBeInTheDocument();
    expect(within(screen.getByTestId('android-step-apps')).getAllByRole('checkbox')).toHaveLength(21);
  });

  it('renders a 24px logo for mapped banks and a letter square for apps without a logo', async () => {
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    const vcbLabel = (await screen.findByTestId('android-app-vcb-digibank')).closest('label')!;
    const img = vcbLabel.querySelector('img');
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('width', '24');
    expect(img).toHaveAttribute('height', '24');

    const momoLabel = screen.getByTestId('android-app-momo').closest('label')!;
    expect(momoLabel.querySelector('img')).toBeNull();
    expect(momoLabel).toHaveTextContent('MMoMo');
  });

  it('toggling a tile still saves via PUT /api/me/personal/capture/apps', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...routes({ consent: null, apps: [], lastTestAt: null }),
      'PUT /api/me/personal/capture/apps': { apps: ['com.VCB'] },
    });
    renderScreen();

    await user.click(await screen.findByTestId('android-app-vcb-digibank'));

    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT' && c.path === '/api/me/personal/capture/apps');
      expect(put).toBeDefined();
      expect(put?.body).toEqual({ apps: ['com.VCB'] });
    });
  });
});

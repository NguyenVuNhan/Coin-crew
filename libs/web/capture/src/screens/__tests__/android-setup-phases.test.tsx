import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaptureKeyView, CaptureSetupView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { fakePlatform } from '@cc/web-shared/test/fakePlatform';
import { AndroidSetupScreen } from '../AndroidSetupScreen';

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

const STEPS = [
  'android-step-apps',
  'android-step-consent',
  'android-step-download',
  'android-step-import',
  'android-step-permissions',
  'android-step-test',
] as const;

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

/** A step is collapsed when its review chevron says so. */
function isCollapsed(testId: string): boolean {
  const toggle = screen.queryByTestId(`${testId}-review`);
  return toggle !== null && toggle.getAttribute('aria-expanded') === 'false';
}

function isOpen(testId: string): boolean {
  const toggle = screen.queryByTestId(`${testId}-review`);
  return toggle === null || toggle.getAttribute('aria-expanded') === 'true';
}

describe('AndroidSetupScreen phases', () => {
  it('opens only step 1 on a fresh page', async () => {
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    await screen.findByTestId('android-status');
    expect(isOpen('android-step-apps')).toBe(true);
    for (const id of STEPS.slice(1)) expect(isCollapsed(id)).toBe(true);
    expect(screen.queryByTestId('android-download')).not.toBeInTheDocument();
    expect(screen.queryByTestId('android-import-warning')).not.toBeInTheDocument();
    expect(screen.queryByTestId('android-test-start')).not.toBeInTheDocument();
  });

  it('opens steps 2 and 3 once apps are saved, and summarises step 1', async () => {
    mockApi(routes({ consent: null, apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    expect(await screen.findByTestId('android-apps-summary')).toBeInTheDocument();
    expect(isCollapsed('android-step-apps')).toBe(true);
    expect(screen.getByTestId('android-step-apps-summary')).toHaveTextContent('1 app');
    expect(screen.queryByTestId('android-apps-edit')).not.toBeInTheDocument();
    expect(isOpen('android-step-consent')).toBe(true);
    expect(isOpen('android-step-download')).toBe(true);
    expect(screen.getByTestId('android-download')).toBeInTheDocument();
    for (const id of STEPS.slice(3)) expect(isCollapsed(id)).toBe(true);
  });

  it('opens steps 4 to 6 once a key exists', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: null }, [KEY]));
    renderScreen();

    expect(await screen.findByTestId('android-step-download-summary')).toHaveTextContent(KEY.name);
    expect(isCollapsed('android-step-download')).toBe(true);
    expect(isCollapsed('android-step-apps')).toBe(true);
    expect(isCollapsed('android-step-consent')).toBe(true);
    for (const id of STEPS.slice(3)) expect(isOpen(id)).toBe(true);
    expect(screen.getByTestId('android-import-warning')).toBeInTheDocument();
    expect(screen.getByTestId('android-test-start')).toBeEnabled();
  });

  it('collapses every step behind a chevron once everything works', async () => {
    mockApi(routes({ consent: 'yes', apps: ['com.VCB'], lastTestAt: '2026-12-02T01:00:00.000Z' }, [KEY]));
    renderScreen();

    await screen.findByTestId('android-step-apps-review');
    await waitFor(() => expect(isCollapsed('android-step-test')).toBe(true));
    for (const id of STEPS) {
      expect(screen.getByTestId(`${id}-review`)).toBeInTheDocument();
      expect(isCollapsed(id)).toBe(true);
    }
    expect(screen.getByTestId('android-step-consent-summary')).toBeInTheDocument();
    expect(screen.queryByTestId('android-step-import-summary')).not.toBeInTheDocument();
  });

  it('opens a collapsed step from its chevron', async () => {
    const user = userEvent.setup();
    mockApi(routes({ consent: null, apps: [], lastTestAt: null }));
    renderScreen();

    await user.click(await screen.findByTestId('android-step-import-review'));
    expect(isOpen('android-step-import')).toBe(true);
    expect(screen.getByTestId('android-import-warning')).toBeInTheDocument();
  });

  it('closes step 1 with "Xong" after it was reopened', async () => {
    const user = userEvent.setup();
    mockApi(routes({ consent: null, apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    await user.click(await screen.findByTestId('android-step-apps-review'));
    await user.click(await screen.findByTestId('android-apps-done'));
    expect(isCollapsed('android-step-apps')).toBe(true);
    expect(screen.getByTestId('android-apps-summary')).toBeInTheDocument();
  });

  it('keeps "I\'ve sent a test" disabled until the file is downloaded', async () => {
    const user = userEvent.setup();
    mockApi(routes({ consent: null, apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    await user.click(await screen.findByTestId('android-step-test-review'));
    expect(screen.getByTestId('android-test-needs-file')).toBeInTheDocument();
    expect(screen.getByTestId('android-test-start')).toBeDisabled();
  });

  it('marks a done step only once, with no visible "Đã xong" pill', async () => {
    mockApi(routes({ consent: null, apps: ['com.VCB'], lastTestAt: null }));
    renderScreen();

    const step = await screen.findByTestId('android-step-apps');
    await waitFor(() => expect(step).toHaveAttribute('data-done', 'true'));
    const mark = within(step).getByTestId('android-step-apps-done');
    expect(mark).toHaveClass('sr-only');
    expect(mark).toHaveTextContent('Đã xong');
  });
});

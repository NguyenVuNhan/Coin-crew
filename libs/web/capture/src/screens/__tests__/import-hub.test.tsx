import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CaptureKeyView, ImportView } from '@cc/core-capture';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { CaptureKeysScreen } from '../CaptureKeysScreen';
import { ImportHubScreen } from '../ImportHubScreen';

function key(id: string, lastUsedAt: string | null): CaptureKeyView {
  return { id, name: id, last4: 'abcd', createdAt: '2026-01-01T00:00:00.000Z', lastUsedAt };
}

function renderHub(keys: CaptureKeyView[] = [], imports: ImportView[] = []) {
  mockApi({
    'GET /api/me/personal/capture/keys': { keys },
    'GET /api/me/personal/imports': { imports },
  });
  renderAt(<ImportHubScreen />, { route: '/import', path: '/import' });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('ImportHubScreen', () => {
  it('is where the back button of the auto-import keys leads', () => {
    mockApi({});
    renderAt(<CaptureKeysScreen />, { route: '/settings/capture', path: '/settings/capture' });
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/import');
  });

  it('shows only the two available import methods', () => {
    renderHub();
    expect(screen.getByRole('heading', { name: 'Import transactions' })).toBeVisible();
    const main = within(screen.getByRole('main'));
    expect(main.getAllByRole('link')).toEqual([
      screen.getByTestId('import-hub-sheet'),
      screen.getByTestId('import-hub-auto'),
    ]);
    expect(main.getByText('Spreadsheet')).toBeVisible();
    expect(main.getByText('Automatic import')).toBeVisible();
  });

  it('links to spreadsheet import and automatic import settings', () => {
    renderHub();
    expect(screen.getByTestId('import-hub-sheet')).toHaveAttribute('href', '/inbox/import');
    expect(screen.getByTestId('import-hub-auto')).toHaveAttribute('href', '/settings/capture');
  });

  it.each([
    { keys: [], state: 'Off' },
    { keys: [key('unused', null)], state: 'On' },
    { keys: [key('old', '2026-12-29T14:00:00.000Z')], state: 'On. Last one arrived 29/12/2026' },
    // Just after midnight on the phone is still the day before in UTC (Vietnam is UTC+7).
    { keys: [key('night', new Date(2026, 11, 28, 0, 30).toISOString())], state: 'On. Last one arrived 28/12/2026' },
    {
      keys: [
        key('latest', new Date(2026, 11, 31, 8, 20).toISOString()),
        key('earlier', new Date(2026, 11, 31, 7, 30).toISOString()),
        key('unused', null),
      ],
      state: 'On. Last one arrived today, 08:20',
    },
  ])('shows the automatic import state $state', async ({ keys, state }) => {
    vi.setSystemTime(new Date(2026, 11, 31, 9));
    renderHub(keys);
    expect(await within(screen.getByTestId('import-hub-auto')).findByText(state)).toBeVisible();
  });

  it('keeps both methods available without reporting a state when loading keys fails', async () => {
    const failedKeys = vi.fn(() => Response.json({ error: 'Unavailable' }, { status: 500 }));
    mockApi({
      'GET /api/me/personal/capture/keys': failedKeys,
      'GET /api/me/personal/imports': { imports: [] },
    });
    renderAt(<ImportHubScreen />, { route: '/import', path: '/import' });
    expect(await screen.findByText('Spreadsheet')).toBeVisible();
    expect(failedKeys).toHaveBeenCalledOnce();
    expect(screen.getByTestId('import-hub-auto')).toHaveTextContent(/^Automatic import$/);
  });

  it('lists earlier imports and links a sending import to spreadsheet import', async () => {
    const done: ImportView = {
      id: 'done', provider: 'sheet', firstDate: null, lastDate: null, rowCount: 2, sentCount: 2,
      unreadableCount: 0, status: 'done', createdAt: '2026-12-29', waiting: 2, confirmed: 0,
    };
    renderHub([], [done, { ...done, id: 'sending', status: 'sending', sentCount: 1 }]);
    const user = userEvent.setup();
    await user.click(await screen.findByText(/previous imports/i));
    expect(screen.getByTestId('import-history-done')).toBeVisible();
    expect(screen.getByTestId('import-history-done')).toHaveAttribute('href', '/inbox?import=done');
    expect(screen.getByTestId('import-history-sending')).toBeVisible();
    expect(screen.getByTestId('import-resume-sending')).toHaveAttribute('href', '/inbox/import');
    // The file is picked on the next page, so the hint can't point at something above it.
    expect(screen.getByTestId('import-history-sending')).toHaveTextContent('Pick the same file again to continue sending');
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { PERSONAL_INBOX_KEY, PERSONAL_PLANNED_KEY } from '@cc/web-data-access/inbox';
import { CHECK_KEY } from '../../data/bankImports';
import type { ImportView } from '@cc/core-capture';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { ImportHistoryList } from '../../components/import/ImportHistoryList';
import { checkView, pictureFile, pictureText } from '../../test/pictures';
import { PictureImportScreen } from '../PictureImportScreen';

const BASE = '/api/me/personal/imports/bank';

function renderCheck(reading = fakeReading([pictureText()])) {
  const platform = fakePlatform({
    kind: 'web', apiBase: '', pictureReading: reading, pickFiles: async () => [pictureFile('a.png')],
  });
  renderAt(<PictureImportScreen />, { route: '/import/pictures/check-1', path: '/import/pictures/:id?', platform });
  return reading;
}

afterEach(() => vi.unstubAllGlobals());

describe('picture import: a check picked up later', () => {
  it('deleting from history clears cached bank words even if the next read is offline', async () => {
    mockApi({ [`DELETE ${BASE}/check-1/check`]: null });
    let client!: QueryClient;
    function History() {
      client = useQueryClient();
      return <ImportHistoryList imports={[checkView().import]} />;
    }
    renderAt(<History />, { route: '/import', path: '/import' });
    const keys = [CHECK_KEY('check-1'), PERSONAL_INBOX_KEY, PERSONAL_PLANNED_KEY, ['me', 'personal', 'to-update']];
    for (const key of keys) client.setQueryData(key, { bankWords: 'CANARY' });
    await userEvent.click(screen.getByText(/previous imports/i));
    await userEvent.click(screen.getByTestId('import-check-menu-check-1'));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete this check' }));
    await userEvent.click(await screen.findByTestId('delete-check-confirm'));
    await waitFor(() => expect(keys.map((key) => client.getQueryData(key))).toEqual(keys.map(() => undefined)));
  });

  it('shows the result without reading anything, with "until" and Delete', async () => {
    mockApi({ [`GET ${BASE}/check-1`]: checkView() });
    const reading = renderCheck();
    expect(await screen.findByTestId('pictures-result')).toHaveTextContent('2 items');
    expect(screen.getByTestId('pictures-kept')).toHaveTextContent('This check is kept until 30/11/2099');
    expect(screen.getByRole('button', { name: 'Delete this check' })).toBeVisible();
    expect(reading.calls.open).toBe(0);
  });

  it('after the lines were removed says so and offers no chooser', async () => {
    mockApi({ [`GET ${BASE}/check-1`]: checkView({ removed: true }) });
    renderCheck();
    expect(await screen.findByText('The bank lines were removed.')).toBeVisible();
    expect(screen.queryByTestId('pictures-choose')).toBeNull();
    expect(screen.queryByTestId('pictures-kept')).toBeNull();
  });

  it('sends complete: false when pictures are added, without lowering the unread count', async () => {
    const api = mockApi({
      [`GET ${BASE}/check-1`]: checkView({ unreadCards: 1 }),
      [`POST ${BASE}`]: { id: 'check-1' },
      [`PUT ${BASE}/check-1/lines`]: checkView({ unreadCards: 1 }),
    });
    renderCheck();
    await userEvent.click(await screen.findByRole('button', { name: 'Add pictures' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(api.calls.some((c) => c.method === 'POST')).toBe(false);
    expect(api.calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ complete: false, unreadCards: 1 });
  });

  it('asks before deleting, calls DELETE once and returns to the import page', async () => {
    const api = mockApi({
      [`GET ${BASE}/check-1`]: checkView(),
      [`DELETE ${BASE}/check-1/check`]: null,
    });
    renderCheck();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete this check' }));
    const sheet = await screen.findByRole('dialog');
    expect(sheet).toHaveTextContent('Transactions you saved stay.');
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false);
    await userEvent.click(within(sheet).getByTestId('delete-check-confirm'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/import$/));
    expect(api.calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
  });

  it('opens from the history with what is missing, and deletes from its menu', async () => {
    const api = mockApi({ [`DELETE ${BASE}/check-1/check`]: null });
    const imp = checkView().import;
    const imports: ImportView[] = [
      { ...imp, check: { ...imp.check!, missing: 3 } },
      { ...imp, id: 'gone', check: { ...imp.check!, read: 0, removed: true } },
    ];
    renderAt(<ImportHistoryList imports={imports} />, { route: '/import', path: '/import' });
    await userEvent.click(screen.getByText(/previous imports/i));
    const row = screen.getByTestId('import-history-check-1');
    expect(row).toHaveAttribute('href', '/import/pictures/check-1');
    expect(row).toHaveTextContent('3 still missing');
    expect(screen.getByTestId('import-history-gone')).toHaveTextContent('The bank lines were removed.');
    expect(screen.queryByTestId('import-check-menu-gone')).toBeNull();
    await userEvent.click(screen.getByTestId('import-check-menu-check-1'));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete this check' }));
    await userEvent.click(await screen.findByTestId('delete-check-confirm'));
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'DELETE')).toHaveLength(1));
  });

  it('keeps Undo import in the history menu when nothing is waiting any more, reusing the undo sheet', async () => {
    const imp = checkView().import;
    const confirmedOnly: ImportView = {
      ...imp,
      id: 'done-check',
      waiting: 0,
      confirmed: 2,
      sentCount: 2,
      check: { ...imp.check!, missing: 0, waiting: 2 },
    };
    const paidDeleted: ImportView = {
      ...imp,
      id: 'paid-only',
      waiting: 0,
      confirmed: 0,
      check: { ...imp.check!, read: 0, removed: true, openPayments: 1 },
    };
    const undone: ImportView = {
      ...imp,
      id: 'undone-check',
      status: 'undone',
      waiting: 0,
      confirmed: 0,
      check: { ...imp.check!, read: 0, removed: true },
    };
    const api = mockApi({
      'GET /api/me/personal/imports/done-check': {
        ...confirmedOnly,
        groupPayments: [],
        undoPreview: { confirmed: 2, waiting: 0, replaced: 0, oversellWarnings: [] },
      },
      'POST /api/me/personal/imports/done-check/undo': {
        done: true,
        removed: 2,
        import: { ...confirmedOnly, status: 'undone', confirmed: 0 },
      },
    });
    renderAt(<ImportHistoryList imports={[confirmedOnly, paidDeleted, undone]} />, { route: '/import', path: '/import' });
    await userEvent.click(screen.getByText(/previous imports/i));

    // Undone check shows the Undone pill and has no actions menu.
    expect(screen.getByTestId('import-history-undone-check')).toHaveTextContent('Undone');
    expect(screen.queryByTestId('import-check-menu-undone-check')).toBeNull();

    // Deleted check with an open group payment still offers Undo import, not Delete this check.
    await userEvent.click(screen.getByTestId('import-check-menu-paid-only'));
    expect(await screen.findByRole('menuitem', { name: 'Undo import' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Delete this check' })).toBeNull();
    await userEvent.keyboard('{Escape}');

    // Check with 0 waiting and 2 confirmed does not show a stale waiting pill, opens the existing UndoImportSheet, and completes undo.
    expect(screen.getByTestId('import-history-done-check')).not.toHaveTextContent('waiting in your inbox');
    await userEvent.click(screen.getByTestId('import-check-menu-done-check'));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Undo import' }));
    expect(await screen.findByTestId('undo-import-sheet')).toBeVisible();
    await userEvent.click(await screen.findByTestId('undo-import-confirm'));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.path.endsWith('/imports/done-check/undo'))).toBe(true));
    expect(await screen.findByText('Undone 2 items')).toBeVisible();
  });

  it('asks once for a check that is gone, however often the page renders again', async () => {
    const api = mockApi({
      [`GET ${BASE}/check-1`]: () => Response.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
    });
    let again!: () => void;
    function Host() {
      const [, set] = useState(0);
      again = () => set((n) => n + 1);
      return <PictureImportScreen />;
    }
    const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([]) });
    renderAt(<Host />, { route: '/import/pictures/check-1', path: '/import/pictures/:id?', platform });
    expect(await screen.findByRole('alert')).toBeVisible();
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        again();
        await new Promise((done) => setTimeout(done, 30));
      });
      expect(screen.getByRole('alert')).toBeVisible();
    }
    expect(api.calls.filter((c) => c.path === `${BASE}/check-1`)).toHaveLength(1);
  });
});

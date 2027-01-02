import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ImportView, ToUpdateItem } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { ImportHubScreen } from '../ImportHubScreen';
import { ToUpdateScreen } from '../ToUpdateScreen';

const item = (id: string, over: Partial<ToUpdateItem> = {}): ToUpdateItem => ({
  transactionId: id, type: 'expense', amount: 38_000, currency: 'VND', date: '2026-08-31', time: '10:55',
  walletId: 'w1', bankWords: `SHOP ${id}`, ...over,
});

const category = (id: string, systemKey: string, type: 'expense' | 'income') => ({
  id, systemKey, type, name: systemKey, icon: 'tag', color: null, parentId: null, hidden: false, sort: 0,
});

const imported = (check: Partial<NonNullable<ImportView['check']>>): ImportView => ({
  id: 'check-1', provider: 'sheet', kind: 'pictures', firstDate: '2026-08-31', lastDate: '2026-08-31', rowCount: 2,
  sentCount: 0, unreadableCount: 0, status: 'done', createdAt: '2026-09-01T00:00:00.000Z', waiting: 0, confirmed: 0,
  check: { read: 2, missing: 0, waiting: 0, keptUntil: '2026-11-30T05:00:00.000Z', removed: false, ...check },
});

const me = { user: { id: 'u1', consentAt: '2026-01-01' }, personalArea: true, pictureImport: 'on' };
const routes = (items: () => ToUpdateItem[], imports: ImportView[] = []) => ({
  'GET /api/me': me,
  'GET /api/me/personal/to-update': () => Response.json({ items: items() }),
  'GET /api/me/personal/categories': {
    categories: [category('g', 'general', 'expense'), category('o', 'other-income', 'income')],
  },
  'GET /api/me/personal/wallets': { wallets: [{ id: 'w1', name: 'Vietcombank', currency: 'VND' }] },
  'GET /api/me/personal/capture/keys': { keys: [] },
  'GET /api/me/personal/imports': { imports },
});

afterEach(() => vi.unstubAllGlobals());

describe('the to-update list', () => {
  const open = () => renderAt(<ToUpdateScreen />, { route: '/import/to-update', path: '/import/to-update' });

  it('redirects without loading bank words when the switch was turned off', async () => {
    const api = mockApi({ ...routes(() => [item('a')]), 'GET /api/me': { ...me, pictureImport: undefined } });
    open();
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/import$/));
    expect(api.calls.some((c) => c.path.endsWith('/to-update'))).toBe(false);
  });

  it('opens the entry to edit it, and shows no bank words once they are removed', async () => {
    mockApi(routes(() => [item('a'), item('b', { bankWords: null, type: 'income' })]));
    open();
    expect(await screen.findByRole('link', { name: /SHOP a/ })).toHaveAttribute('href', '/entries/a/edit');
    const second = screen.getByTestId('to-update-b');
    expect(await within(second).findByText('other-income')).toBeVisible();
    expect(second).not.toHaveTextContent('SHOP');
  });

  it('shows the same short transfer title as the check, and keeps the fallback once bank words are removed', async () => {
    mockApi(routes(() => [
      item('out-tx', { type: 'expense', bankWords: 'CT tu ··7890 NGUYEN VAN A toi ··4321 TRAN MINH', last4: '7890' }),
      item('in-tx', { type: 'income', bankWords: 'CT tu ··4321 TRAN MINH toi ··7890 NGUYEN VAN A', last4: '7890' }),
      item('removed-tx', { type: 'income', bankWords: null, last4: null }),
    ]));
    open();
    const outRow = await screen.findByTestId('to-update-out-tx');
    expect(outRow).toHaveTextContent('TRAN MINH');
    expect(outRow).not.toHaveTextContent('NGUYEN VAN A');
    const inRow = screen.getByTestId('to-update-in-tx');
    expect(inRow).toHaveTextContent('TRAN MINH');
    expect(inRow).not.toHaveTextContent('NGUYEN VAN A');
    expect(screen.getByTestId('to-update-removed-tx')).toHaveTextContent('other-income');
  });

  it('"Leave it as Other" takes the entry off the list', async () => {
    let items = [item('a'), item('b')];
    const api = mockApi({
      ...routes(() => items),
      'DELETE /api/me/personal/to-update/a': () => {
        items = [item('b')];
        return new Response(null, { status: 204 });
      },
    });
    open();
    await userEvent.click(within(await screen.findByTestId('to-update-a')).getByRole('button', { name: 'Leave it as Other' }));
    await waitFor(() => expect(screen.queryByTestId('to-update-a')).toBeNull());
    expect(screen.getByTestId('to-update-b')).toBeVisible();
    expect(api.calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
  });

  it('says so when nothing is left', async () => {
    mockApi(routes(() => []));
    open();
    expect(await screen.findByText('Nothing left to update')).toBeVisible();
  });
});

describe('the import page', () => {
  const open = () => renderAt(<ImportHubScreen />, { route: '/import', path: '/import' });

  it('hides earlier checks and delete controls when the switch was turned off', async () => {
    const sheet = { ...imported({}), id: 'sheet', kind: undefined, check: undefined };
    mockApi({ ...routes(() => [], [sheet, imported({})]), 'GET /api/me': { ...me, pictureImport: undefined } });
    open();
    await screen.findByTestId('import-history-sheet');
    expect(screen.queryByTestId('import-history-check-1')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete all checks' })).toBeNull();
  });

  it('has the quiet row with the count', async () => {
    mockApi(routes(() => [item('a'), item('b'), item('c')]));
    open();
    const row = await screen.findByRole('link', { name: 'Other, to update · 3' });
    expect(row).toHaveAttribute('href', '/import/to-update');
    act(() => setLang('vi'));
    expect(screen.getByRole('link', { name: 'Cần chọn lại danh mục · 3' })).toBeVisible();
  });

  it('asks before deleting all checks, then calls it once', async () => {
    const api = mockApi({
      ...routes(() => [], [imported({})]),
      'DELETE /api/me/personal/imports/bank/checks': { deleted: 1 },
    });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete all checks' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete all checks' });
    expect(dialog).toHaveTextContent('Transactions you saved stay.');
    const sent = () => api.calls.filter((c) => c.method === 'DELETE');
    expect(sent()).toHaveLength(0);
    await userEvent.click(within(dialog).getByTestId('delete-check-confirm'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent()).toHaveLength(1);
    expect(sent()[0]!.path).toBe('/api/me/personal/imports/bank/checks');
  });

  it('offers no deleting when no check is kept', async () => {
    mockApi(routes(() => [], [imported({ read: 0, removed: true })]));
    open();
    await screen.findByText(/Previous imports|Earlier imports|import/i, { selector: 'summary span' });
    expect(screen.queryByRole('button', { name: 'Delete all checks' })).toBeNull();
  });
});

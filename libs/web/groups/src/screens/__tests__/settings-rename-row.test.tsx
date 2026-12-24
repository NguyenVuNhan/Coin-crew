import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TripView } from '@cc/core';
import { Settings } from '../Settings';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { tripView } from '@cc/web-shared/test/fixtures';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const at = { route: '/t/t-1/settings', path: '/t/:tripId/settings' };

function withTrip(patch: Partial<TripView['trip']>, me?: Partial<TripView['me']>): TripView {
  const base = tripView();
  return { ...base, trip: { ...base.trip, ...patch }, me: { ...base.me, ...me } };
}

describe('Settings Group name row', () => {
  it('an admin sees the current name as the first row', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<Settings />, at);

    const row = await screen.findByRole('button', { name: /Group name/i });
    expect(row).toHaveClass('fsl-settings__name');
    expect(row).toHaveTextContent('Đà Lạt · Oct 2026');
    const list = row.closest('ul')!;
    expect(within(list).getAllByRole('listitem')[0]).toContainElement(row);
  });

  it('a plain member, an archived group and a direct ledger show no row', async () => {
    for (const view of [
      withTrip({}, { isOrganiser: false, isAdmin: false }),
      withTrip({ archived: true }),
      withTrip({ preset: 'direct' }),
    ]) {
      mockApi({ 'GET /api/trips/t-1': view });
      const { unmount } = renderAt(<Settings />, at);
      await screen.findByText('People');
      expect(screen.queryByRole('button', { name: /Group name/i })).toBeNull();
      unmount();
    }
  });

  it('saves a new trimmed name and closes the sheet', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({ 'GET /api/trips/t-1': tripView(), 'PATCH /api/trips/t-1': null });
    renderAt(<Settings />, at);

    await user.click(await screen.findByRole('button', { name: /Group name/i }));
    const input = await screen.findByTestId('group-name-input');
    expect(input).toHaveValue('Đà Lạt · Oct 2026');
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();

    await user.clear(input);
    await user.type(input, '   ');
    expect(save).toBeDisabled();

    await user.clear(input);
    await user.type(input, ' Đà Lạt 2026 ');
    expect(save).toBeEnabled();
    await user.type(input, '{Enter}');

    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH' && c.path === '/api/trips/t-1')?.body).toEqual({ name: 'Đà Lạt 2026' });
    });
    await waitFor(() => expect(screen.queryByTestId('group-name-input')).toBeNull());
  });

  it('keeps the sheet and the typed name when the save fails', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/trips/t-1': tripView(),
      'PATCH /api/trips/t-1': () =>
        Response.json({ error: { code: 'FORBIDDEN', message: 'Only admins can do this.' } }, { status: 403 }),
    });
    renderAt(<Settings />, at);

    await user.click(await screen.findByRole('button', { name: /Group name/i }));
    const input = await screen.findByTestId('group-name-input');
    await user.clear(input);
    await user.type(input, 'Đà Lạt 2026');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByTestId('group-name-input')).toHaveValue('Đà Lạt 2026');
  });

  it('selects the name only on the first focus and counts characters near the limit', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<Settings />, at);

    await user.click(await screen.findByRole('button', { name: /Group name/i }));
    const input = (await screen.findByTestId('group-name-input')) as HTMLInputElement;
    input.blur();
    input.setSelectionRange(0, 0);
    input.focus();
    expect(input.selectionStart).toBe(input.selectionEnd);

    expect(screen.queryByText(/\/60$/)).toBeNull();
    await user.clear(input);
    await user.type(input, 'a'.repeat(52));
    expect(screen.getByText('52/60')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-describedby');
  });

  it('treats the same name with separate Vietnamese marks as unchanged', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<Settings />, at);

    await user.click(await screen.findByRole('button', { name: /Group name/i }));
    const input = await screen.findByTestId('group-name-input');
    await user.clear(input);
    await user.paste('Đà Lạt · Oct 2026'.normalize('NFD'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

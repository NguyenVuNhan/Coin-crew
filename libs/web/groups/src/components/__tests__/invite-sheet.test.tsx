import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView } from '@cc/web-shared/test/fixtures';
import { InviteCard, InviteSheet } from '../InviteSheet';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('InviteSheet modal & clipboard fallback', () => {
  it('opens a Modal confirmation instead of window.confirm when regenerating a link', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { calls } = mockApi({
      'POST /api/trips/t-1/links/regenerate': { ok: true },
    });

    renderAt(<InviteSheet view={tripView()} open onClose={() => {}} />);

    const groupFieldset = screen.getByRole('group', { name: 'Group link' });
    await userEvent.click(within(groupFieldset).getByRole('button', { name: 'Make a new link' }));

    expect(confirmSpy).not.toHaveBeenCalled();
    const modal = await screen.findByRole('dialog', { name: 'Make a new link?' });
    expect(within(modal).getByText('The old link will stop working. Make a new one?')).toBeInTheDocument();

    await userEvent.click(within(modal).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Make a new link?' })).toBeNull());
    expect(calls.filter((c) => c.path === '/api/trips/t-1/links/regenerate')).toHaveLength(0);

    await userEvent.click(within(groupFieldset).getByRole('button', { name: 'Make a new link' }));
    const reopenedModal = await screen.findByRole('dialog', { name: 'Make a new link?' });
    await userEvent.click(within(reopenedModal).getByRole('button', { name: 'Make a new link' }));

    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/trips/t-1/links/regenerate')).toBe(true),
    );
    expect(calls.find((c) => c.path === '/api/trips/t-1/links/regenerate')?.body).toEqual({ which: 'group' });
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('shows copyFailed alert in InviteSheet when clipboard writeText rejects', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: vi.fn().mockRejectedValue(new Error('Clipboard denied')),
      },
    });

    renderAt(<InviteSheet view={tripView()} open onClose={() => {}} />);

    const groupFieldset = screen.getByRole('group', { name: 'Group link' });
    await userEvent.click(within(groupFieldset).getByRole('button', { name: 'Copy' }));

    const alert = await within(groupFieldset).findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't copy — select the link above to copy it.");
  });

  it('shows copyFailed alert in InviteCard when clipboard writeText rejects', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: vi.fn().mockRejectedValue(new Error('Clipboard denied')),
      },
    });

    renderAt(<InviteCard view={tripView()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't copy — select the link above to copy it.");
  });
});

import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TripView } from '@cc/core';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { People } from '../People';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const at = { route: '/t/t-1/people', path: '/t/:tripId/people' };
const rowOf = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) }).closest('li')!;

function groupThatGrows(name: string) {
  let added = false;
  const grown = (): TripView => {
    const v = tripView();
    return { ...v, people: [...v.people, { id: 'p-new', name, status: 'active', isMember: false, bank: 'none' }] };
  };
  return {
    'GET /api/trips/t-1': () => Response.json(added ? grown() : tripView()),
    'POST /api/trips/t-1/people': () => {
      added = true;
      return Response.json({ participantId: 'p-new' }, { status: 201 });
    },
  };
}

describe('People confirm modals', () => {
  it('confirms removing a person with Modal and never calls window.confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView(),
      [`DELETE /api/trips/t-1/people/${PIDS.B}`]: null,
    });

    renderAt(<People />, at);
    await screen.findByText('Bình');

    await userEvent.click(within(rowOf('Bình')).getByRole('button', { name: 'Remove' }));
    expect(confirmSpy).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove Bình from the group? Their past expenses and payments stay.')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await userEvent.click(within(rowOf('Bình')).getByRole('button', { name: 'Remove' }));
    const confirmDialog = await screen.findByRole('dialog');
    await userEvent.click(within(confirmDialog).getByTestId('people-confirm-action'));

    expect(confirmSpy).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'DELETE')?.path).toBe(`/api/trips/t-1/people/${PIDS.B}`),
    );
  });

  it('confirms merging from the target sheet with Modal and never calls window.confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView(),
      'POST /api/trips/t-1/people/merge': null,
    });

    renderAt(<People />, at);
    await screen.findByText('Chi');

    await userEvent.click(within(rowOf('Chi')).getByRole('button', { name: 'Merge' }));
    const mergeSheet = await screen.findByRole('dialog');
    await userEvent.click(within(mergeSheet).getByRole('button', { name: 'Bình' }));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(await screen.findByText('Move every expense and payment from Chi to Bình?')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByText('Move every expense and payment from Chi to Bình?')).not.toBeInTheDocument(),
    );
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/merge')).toBe(false);

    await userEvent.click(within(mergeSheet).getByRole('button', { name: 'Bình' }));
    await userEvent.click(await screen.findByTestId('people-confirm-action'));

    expect(confirmSpy).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/api/trips/t-1/people/merge')?.body).toEqual({
        fromId: PIDS.C,
        intoId: PIDS.B,
      }),
    );
  });

  it('confirms look-alike merge with Modal and never calls window.confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { calls } = mockApi({
      ...groupThatGrows('Bình Anh'),
      'POST /api/trips/t-1/people/merge': null,
    });

    renderAt(<People />, at);
    await userEvent.type(await screen.findByLabelText('Name to add'), 'Bình Anh{Enter}');
    const hintText = await screen.findByText('Like Bình?');
    const hint = hintText.closest('.fsl-people__like') as HTMLElement;

    await userEvent.click(within(hint).getByRole('button', { name: 'Merge' }));
    expect(confirmSpy).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Move every expense and payment from Bình Anh to Bình?')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/merge')).toBe(false);

    await userEvent.click(within(hint).getByRole('button', { name: 'Merge' }));
    await userEvent.click(await screen.findByTestId('people-confirm-action'));

    expect(confirmSpy).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/api/trips/t-1/people/merge')?.body).toEqual({
        fromId: 'p-new',
        intoId: PIDS.B,
      }),
    );
  });
});

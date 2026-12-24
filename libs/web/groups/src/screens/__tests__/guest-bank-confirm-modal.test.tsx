import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PersonView, TripView } from '@cc/core';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { GuestBank } from '../GuestBank';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const route = { route: `/t/t-1/people/${PIDS.C}/bank`, path: '/t/:tripId/people/:pid/bank' };
const account = { bankName: 'VPBank', accountNumberMasked: '0123 •••• 6789', holderName: 'TRAN THI CHI' };

function withChi(bank: PersonView['bank'], bankAccount?: PersonView['bankAccount']): TripView {
  const v = tripView();
  return {
    ...v,
    people: v.people.map((p) => (p.id === PIDS.C ? { ...p, bank, ...(bankAccount ? { bankAccount } : {}) } : p)),
  };
}

describe('GuestBank confirm modal', () => {
  it('opens an in-app Modal instead of window.confirm, cancels cleanly, and deletes on confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { calls } = mockApi({
      'GET /api/trips/t-1': withChi('approved', account),
      'DELETE /api/trips/t-1/people/p-chi/bank': null,
    });

    renderAt(<GuestBank />, route);
    const deleteTrigger = await screen.findByRole('button', { name: 'Delete' });
    await userEvent.click(deleteTrigger);

    expect(confirmSpy).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText("Delete Chi's bank details? Nobody can pay Chi by QR until new ones are added.")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(screen.getByText('VPBank · 0123 •••• 6789')).toBeInTheDocument();
    expect(deleteTrigger).toHaveFocus();

    await userEvent.click(deleteTrigger);
    const confirmDialog = await screen.findByRole('dialog');
    await userEvent.click(within(confirmDialog).getByTestId('guest-bank-delete-confirm'));

    expect(confirmSpy).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'DELETE')?.path).toBe('/api/trips/t-1/people/p-chi/bank'),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Deleted');
  });
});

import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { LoanScreen } from '../LoanScreen';

const detail = '/api/me/personal/loans/loan';
const unlinkNotice = 'Savings still running will be unlinked from this loan. They keep running as usual.';

function openLoan({ active = false, archived = false, review = false } = {}) {
  const api = mockApi({
    'GET /api/me': { user: { id: 'owner', consentAt: '2026-01-01T00:00:00Z' } },
    [`GET ${detail}`]: { loan: { id: 'loan', name: 'Loan', archivedAt: archived ? '2026-01-01' : null } },
    [`GET ${detail}/readiness`]: {
      outstandingPrincipal: 0, monthlyTarget: null, obligations: [], annualGaps: [], payoffShortfall: null,
      totalReserved: active ? 1 : 0, holdingsByWallet: active ? [{
        walletId: 'wallet', walletName: 'Wallet', holdings: [{ kind: 'deposit', depositId: 'saving', amount: 1 }],
      }] : [],
      returnedSavings: [{ walletId: 'wallet', walletName: 'Wallet', depositId: 'ended', amount: 1, returnedOn: '2026-01-01' }],
    },
    [`GET ${detail}/history`]: {
      principal: 0, revision: 1, anchors: [], draws: [], payments: [],
      needsReview: review, reviewReasons: review ? ['confirm-reservations'] : [],
    },
    [`POST ${detail}/settle`]: { loanId: 'loan', revision: 2 },
  });
  renderAt(<LoanScreen />, { route: '/loans/loan', path: '/loans/:id' });
  return api;
}

afterEach(() => vi.unstubAllGlobals());

it('settling asks only for confirmation', async () => {
  const api = openLoan();
  fireEvent.click(await screen.findByRole('button', { name: 'Settle loan' }));
  expect(screen.queryByText(unlinkNotice)).not.toBeInTheDocument();
  expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  const submit = screen.getByRole('button', { name: 'Confirm settlement' });
  expect(submit).toBeDisabled();
  fireEvent.click(screen.getByLabelText('I confirm this loan is settled'));
  fireEvent.click(submit);
  await waitFor(() => expect(api.calls.find(call => call.path === `${detail}/settle`)?.body).toEqual({
    revision: 1, confirmSettlement: true, cancelFutureDues: false, requestId: expect.any(String),
  }));
});

it('says running savings will be unlinked', async () => {
  openLoan({ active: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Settle loan' }));
  expect(screen.getByText(unlinkNotice)).toBeInTheDocument();
});

it('a loan with no linked saving shows loanSavings.empty', async () => {
  openLoan();
  expect(await screen.findByText('No savings yet. Choose this loan when you add a saving.')).toBeInTheDocument();
});

it('a settled loan hides the savings card', async () => {
  openLoan({ archived: true });
  expect(await screen.findByText('Archived')).toBeInTheDocument();
  expect(screen.queryByText('Reserved holdings')).not.toBeInTheDocument();
  expect(screen.queryByText('Savings for this loan')).not.toBeInTheDocument();
  expect(screen.queryByText('Saved so far')).not.toBeInTheDocument();
});

it('an old review reason is skipped', async () => {
  openLoan({ review: true });
  expect(await screen.findByText('Needs review')).toBeInTheDocument();
  expect(screen.queryByText('Confirm which savings are reserved for this loan.')).not.toBeInTheDocument();
});

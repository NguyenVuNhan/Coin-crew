import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { LoanObligationView, LoanOverview } from '@cc/core';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { LoanReadinessCards } from '../LoanReadinessCards';
import { LoanScreen } from '../../screens/LoanScreen';

const today = '2026-06-15';
const due: LoanObligationView = {
  id: 'june-annual',
  type: 'annual',
  date: '2026-06-20',
  principal: 120_000_000,
  interest: 0,
  paidPrincipal: 0,
  paidInterest: 0,
};

function makeOverview(over: Partial<LoanOverview> = {}): LoanOverview {
  return {
    outstandingPrincipal: 500_000_000,
    scheduledEndDate: '2035-06-20',
    monthlyTarget: 40_000_000,
    freshContributions: 20_000_000,
    totalReserved: 100_000_000,
    earnedInterest: 0,
    reservationId: null,
    holdingsByWallet: [
      {
        walletId: 'w-a',
        walletName: 'Vietcombank',
        holdings: [
          {
            kind: 'deposit',
            depositId: 'dep-1',
            amount: 60_000_000,
            maturityDate: '2026-06-18',
            availableOn: '2026-06-18',
            availableNow: false,
          },
        ],
      },
      {
        walletId: 'w-b',
        walletName: 'Techcombank',
        holdings: [
          {
            kind: 'deposit',
            depositId: 'dep-2',
            amount: 40_000_000,
            maturityDate: '2026-12-01',
            availableOn: '2026-12-01',
            availableNow: false,
          },
        ],
      },
    ],
    returnedSavings: [],
    obligations: [due],
    needsReview: false,
    futurePrincipalExceedsOutstanding: false,
    monthlyRemaining: 20_000_000,
    annualGaps: [
      {
        id: 'june-annual',
        date: '2026-06-20',
        outstanding: 120_000_000,
        covered: 120_000_000,
        shortfall: 0,
        cashNeededNow: 0,
      },
    ],
    latestMaturity: null,
    maxMonths: null,
    maxDays: null,
    scheduleIncomplete: false,
    readyOn: '2027-06-20',
    reason: null,
    projectionGap: null,
    payoffShortfall: null,
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LoanReadinessCards', () => {
  it('lists linked savings per wallet with end dates', () => {
    renderAt(
      <LoanReadinessCards
        overview={makeOverview({ earnedInterest: 5_000_000 })}
        today={today}
        archived={false}
        linked
      />,
    );

    expect(screen.getByRole('heading', { name: 'Savings for this loan' })).toBeInTheDocument();
    expect(screen.getByText('Saved so far')).toBeInTheDocument();
    expect(screen.getByText('100.000.000₫')).toBeInTheDocument();
    expect(screen.queryByText('Total reserved')).not.toBeInTheDocument();
    expect(screen.queryByText('Credited interest held')).not.toBeInTheDocument();

    const vcbHeading = screen.getByRole('heading', { name: 'Vietcombank' });
    const vcbBlock = vcbHeading.parentElement!;
    expect(within(vcbBlock).getByText('Locked deposit · Matures 18/06/2026')).toBeInTheDocument();
    expect(within(vcbBlock).getByText('60.000.000₫')).toBeInTheDocument();

    const tcbHeading = screen.getByRole('heading', { name: 'Techcombank' });
    const tcbBlock = tcbHeading.parentElement!;
    expect(within(tcbBlock).getByText('Locked deposit · Matures 01/12/2026')).toBeInTheDocument();
    expect(within(tcbBlock).getByText('40.000.000₫')).toBeInTheDocument();
  });

  it('says money came back and is ready', () => {
    renderAt(
      <LoanReadinessCards
        overview={makeOverview({
          returnedSavings: [
            {
              depositId: 'dep-ret-1',
              walletId: 'w-a',
              walletName: 'Vietcombank',
              amount: 103_000_000,
              returnedOn: '2026-06-10',
            },
            {
              depositId: 'dep-ret-2',
              walletId: 'w-b',
              walletName: 'Techcombank',
              amount: 20_500_000,
              returnedOn: '2026-06-12',
            },
          ],
        })}
        today={today}
        archived={false}
        linked
      />,
    );

    const first = screen.getByTestId('loan-returned-dep-ret-1');
    const second = screen.getByTestId('loan-returned-dep-ret-2');
    expect(first).toHaveTextContent(
      '103.000.000₫ came back to Vietcombank on 10/06/2026. It is ready for the next payment.',
    );
    expect(second).toHaveTextContent(
      '20.500.000₫ came back to Techcombank on 12/06/2026. It is ready for the next payment.',
    );

    // Appears directly under Annual coverage (before Projected readiness)
    const annualHeading = screen.getByRole('heading', { name: 'Annual coverage' });
    const projectionHeading = screen.getByRole('heading', { name: 'Projected readiness' });
    expect(annualHeading.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(first.compareDocumentPosition(projectionHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no such line when nothing came back or the field is missing', () => {
    const empty = renderAt(
      <LoanReadinessCards
        overview={makeOverview({ returnedSavings: [] })}
        today={today}
        archived={false}
        linked
      />,
    );
    expect(screen.queryByTestId(/^loan-returned-/)).not.toBeInTheDocument();
    expect(screen.queryByText(/came back to/)).not.toBeInTheDocument();
    empty.unmount();

    const withoutField = makeOverview();
    delete withoutField.returnedSavings;
    renderAt(
      <LoanReadinessCards
        overview={withoutField}
        today={today}
        archived={false}
        linked
      />,
    );
    expect(screen.queryByTestId(/^loan-returned-/)).not.toBeInTheDocument();
    expect(screen.queryByText(/came back to/)).not.toBeInTheDocument();
  });

  it('explains saved this month', () => {
    renderAt(
      <LoanReadinessCards
        overview={makeOverview()}
        today={today}
        archived={false}
        linked
      />,
    );

    const rule = screen.getByText(
      'Counts savings started this month. Money saved again after an earlier saving ended is left out.',
    );
    expect(rule).toBeInTheDocument();
    expect(rule).toHaveClass('text-xs', 'text-muted-foreground');
  });

  it('shows loanSavings.empty when nothing is linked', () => {
    renderAt(
      <LoanReadinessCards
        overview={makeOverview({ totalReserved: 0, holdingsByWallet: [] })}
        today={today}
        archived={false}
        linked
      />,
    );

    expect(
      screen.getByText('No savings yet. Choose this loan when you add a saving.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('No funds reserved yet.')).not.toBeInTheDocument();
  });

  it('a loan that still uses its reservation looks as before', () => {
    renderAt(
      <LoanReadinessCards
        overview={makeOverview({
          reservationId: 'purpose-1',
          earnedInterest: 2_500_000,
          holdingsByWallet: [],
          returnedSavings: [
            {
              depositId: 'dep-ret-1',
              walletId: 'w-a',
              walletName: 'Vietcombank',
              amount: 50_000_000,
              returnedOn: '2026-06-10',
            },
          ],
        })}
        today={today}
        archived={false}
        linked={false}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Reserved holdings' })).toBeInTheDocument();
    expect(screen.getByText('Total reserved')).toBeInTheDocument();
    expect(screen.getByText('Credited interest held')).toBeInTheDocument();
    expect(screen.getByText('2.500.000₫')).toBeInTheDocument();
    expect(screen.getByText('No funds reserved yet.')).toBeInTheDocument();

    expect(screen.queryByText('Savings for this loan')).not.toBeInTheDocument();
    expect(screen.queryByText('Saved so far')).not.toBeInTheDocument();
    expect(screen.queryByText(/Money saved again/)).not.toBeInTheDocument();
    expect(screen.queryByTestId(/^loan-returned-/)).not.toBeInTheDocument();
  });
});

describe('LoanScreen linked mode', () => {
  const detail = '/api/me/personal/loans/house';
  const loanResponse = {
    loan: {
      id: 'house',
      name: 'House loan',
      archivedAt: null,
      startDate: '2025-01-01',
      rates: [],
      interest: { kind: 'dates', dates: [] },
      minPrincipalPerYear: 0,
      state: { principalLeft: 500_000_000 },
    },
  };
  const historyResponse = {
    principal: 500_000_000,
    revision: 1,
    needsReview: false,
    anchors: [],
    draws: [],
    payments: [],
  };

  it('uses linked savings wording when a deposit is linked to the loan even with a reservationId', async () => {
    mockApi({
      'GET /api/me': { user: { id: 'owner', consentAt: '2026-01-01T00:00:00.000Z' } },
      [`GET ${detail}`]: loanResponse,
      [`GET ${detail}/readiness`]: {
        ...makeOverview({
          reservationId: 'purpose-1',
          returnedSavings: [
            {
              depositId: 'dep-ended',
              walletId: 'w-a',
              walletName: 'Vietcombank',
              amount: 103_000_000,
              returnedOn: '2026-06-10',
            },
          ],
        }),
        surplusSnapshotVersion: 1,
      },
      [`GET ${detail}/history`]: historyResponse,
      'GET /api/me/personal/deposits': {
        deposits: [
          {
            id: 'dep-ended',
            walletId: 'w-a',
            loanId: 'house',
            status: 'matured',
          },
        ],
      },
    });

    renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Savings for this loan' })).toBeInTheDocument(),
    );
    expect(screen.getByText('Saved so far')).toBeInTheDocument();
    expect(screen.getByTestId('loan-returned-dep-ended')).toBeInTheDocument();
  });

  it('uses linked savings wording when reservationId is null even with no deposits', async () => {
    mockApi({
      'GET /api/me': { user: { id: 'owner', consentAt: '2026-01-01T00:00:00.000Z' } },
      [`GET ${detail}`]: loanResponse,
      [`GET ${detail}/readiness`]: {
        ...makeOverview({ reservationId: null, totalReserved: 0, holdingsByWallet: [] }),
        surplusSnapshotVersion: 1,
      },
      [`GET ${detail}/history`]: historyResponse,
      'GET /api/me/personal/deposits': { deposits: [] },
    });

    renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });

    expect(await screen.findByRole('heading', { name: 'Savings for this loan' })).toBeInTheDocument();
    expect(
      screen.getByText('No savings yet. Choose this loan when you add a saving.'),
    ).toBeInTheDocument();
  });
});

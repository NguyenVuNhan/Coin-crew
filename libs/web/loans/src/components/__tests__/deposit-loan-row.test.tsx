import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { planReadiness } from '@cc/core-loans';
import type { ContractLoanBase, LoanOverview } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { DepositLoanRow } from '../DepositLoanRow';

const today = '2026-12-26';
const dueDate = '2027-06-20';
const walletId = 'w-sav';

function makeLoan(over: Partial<ContractLoanBase> = {}): ContractLoanBase {
  return {
    id: 'loan-1',
    name: 'House loan',
    lender: 'Bank',
    principal: 500_000_000,
    totalDisbursed: 500_000_000,
    startDate: '2026-01-01',
    endDate: '2036-01-01',
    interest: { kind: 'fixed', rateBps: 750, dueDay: 20, everyMonths: 1 },
    principalMode: 'annuity',
    graceEnd: null,
    shortenOnPrepay: false,
    dayCount: 'skip_first',
    feeFreePerYear: 0,
    minPrepay: 0,
    minPrincipalPerYear: 0,
    paidBy: 'self',
    fundWalletId: null,
    archivedAt: null,
    rates: [],
    fees: [],
    figures: [],
    state: 'active',
    createdAt: today,
    updatedAt: today,
    ...over,
  } as ContractLoanBase;
}

function makeOverview(over: Partial<LoanOverview> = {}): LoanOverview {
  const due = {
    id: 'due-annual',
    date: dueDate,
    kind: 'annual' as const,
    principalRemaining: 100_000_000,
    interestRemaining: 0,
  };
  const input = {
    today,
    outstandingPrincipal: 500_000_000,
    monthlyTarget: 0,
    freshContributions: 0,
  };
  return {
    ...input,
    ...planReadiness({ ...input, holdings: [], obligations: [due] }),
    scheduledEndDate: null,
    totalReserved: 0,
    earnedInterest: 0,
    reservationId: null,
    holdingsByWallet: [],
    returnedSavings: [],
    obligations: [
      {
        id: due.id,
        date: due.date,
        type: 'annual',
        principal: due.principalRemaining,
        interest: 0,
        paidPrincipal: 0,
        paidInterest: 0,
      },
    ],
    needsReview: false,
    futurePrincipalExceedsOutstanding: false,
    ...over,
  };
}

function mockMe(routes: Parameters<typeof mockApi>[0]) {
  return mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: '2026-01-01' } },
    ...routes,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 26, 10, 0, 0));
  setLang('en');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('DepositLoanRow', () => {
  it('shows nothing when there is no active loan and no value', async () => {
    const settled = makeLoan({ id: 'loan-settled', name: 'Old car', archivedAt: '2026-05-01' });
    mockMe({
      'GET /api/me/personal/loans': { loans: [settled] },
    });

    renderAt(
      <DepositLoanRow
        value={null}
        onChange={vi.fn()}
        walletId={walletId}
        startDate={today}
        endDate="2027-03-01"
        ownCashUsed={50_000_000}
      />,
    );

    await waitFor(() => expect(screen.queryByTestId('deposit-loan-row')).not.toBeInTheDocument());
  });

  it('one loan is chosen with one tap', async () => {
    const onChange = vi.fn();
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [
          makeLoan({ id: 'loan-1', name: 'House loan' }),
          makeLoan({ id: 'loan-settled', name: 'Old car', archivedAt: '2026-05-01' }),
        ],
      },
    });

    const user = userEvent.setup();
    renderAt(
      <DepositLoanRow
        value={null}
        onChange={onChange}
        walletId={walletId}
        startDate={today}
        endDate="2027-03-01"
        ownCashUsed={50_000_000}
      />,
    );

    const row = await screen.findByTestId('deposit-loan-row');
    expect(row).toHaveTextContent('Save for a loan');
    expect(row).toHaveTextContent('None');

    await user.click(row);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('loan-1');
  });

  it('several loans open a picker without settled ones', async () => {
    const onChange = vi.fn();
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [
          makeLoan({ id: 'loan-1', name: 'House loan' }),
          makeLoan({ id: 'loan-2', name: 'Studio loan' }),
          makeLoan({ id: 'loan-settled', name: 'Old car', archivedAt: '2026-05-01' }),
        ],
      },
    });

    const user = userEvent.setup();
    renderAt(
      <DepositLoanRow
        value={null}
        onChange={onChange}
        walletId={walletId}
        startDate={today}
        endDate="2027-03-01"
        ownCashUsed={50_000_000}
      />,
    );

    const row = await screen.findByTestId('deposit-loan-row');
    await user.click(row);

    expect(await screen.findByTestId('deposit-loan-option-loan-1')).toHaveTextContent('House loan');
    expect(screen.getByTestId('deposit-loan-option-loan-2')).toHaveTextContent('Studio loan');
    expect(screen.queryByTestId('deposit-loan-option-loan-settled')).not.toBeInTheDocument();
    expect(screen.queryByText('Old car')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('deposit-loan-option-loan-2'));
    expect(onChange).toHaveBeenCalledWith('loan-2');
  });

  it('the remove button clears it', async () => {
    const onChange = vi.fn();
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan({ id: 'loan-1', name: 'House loan' })],
      },
      'GET /api/me/personal/loans/loan-1/readiness': makeOverview(),
    });

    const user = userEvent.setup();
    renderAt(
      <DepositLoanRow
        value="loan-1"
        onChange={onChange}
        walletId={walletId}
        startDate={today}
        endDate="2027-03-01"
        ownCashUsed={50_000_000}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('House loan'));
    const removeBtn = screen.getByTestId('deposit-loan-remove');
    expect(removeBtn).toHaveAttribute('aria-label', 'Stop saving for House loan');
    expect(screen.getByText('Counts toward this loan until the saving ends. Then the money goes back to the wallet.')).toBeVisible();

    await user.click(removeBtn);
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('warns when the saving ends after an uncovered bill', async () => {
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan({ id: 'loan-1', name: 'House loan' })],
      },
      'GET /api/me/personal/loans/loan-1/readiness': makeOverview(),
    });

    renderAt(
      <DepositLoanRow
        value="loan-1"
        onChange={vi.fn()}
        walletId={walletId}
        startDate={today}
        endDate="2027-12-26"
        ownCashUsed={50_000_000}
      />,
    );

    const warning = await screen.findByTestId('deposit-loan-warning');
    expect(warning).toHaveAttribute('role', 'status');
    expect(warning).toHaveTextContent('20/06/2027');
    expect(warning).toHaveTextContent(
      'This saving ends after the loan payment due 20/06/2027, which needs this money. You can still save it.',
    );
  });

  it('no warning for an ended saving, or while the loan is loading or fails to load', async () => {
    // 1) Already ended saving
    const endedApi = mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan({ id: 'loan-1', name: 'House loan' })],
      },
      'GET /api/me/personal/loans/loan-1/readiness': makeOverview(),
    });
    const first = renderAt(
      <DepositLoanRow
        value="loan-1"
        onChange={vi.fn()}
        walletId={walletId}
        startDate="2026-06-01"
        endDate={today}
        ownCashUsed={50_000_000}
      />,
    );
    await screen.findByTestId('deposit-loan-remove');
    expect(screen.queryByTestId('deposit-loan-warning')).not.toBeInTheDocument();
    expect(endedApi.calls.some((c) => c.path.includes('/readiness'))).toBe(false);
    first.unmount();

    // 2) Readiness still loading
    let resolveReadiness!: (res: Response) => void;
    const pendingReadiness = new Promise<Response>((resolve) => {
      resolveReadiness = resolve;
    });
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan({ id: 'loan-1', name: 'House loan' })],
      },
      'GET /api/me/personal/loans/loan-1/readiness': () => pendingReadiness,
    });
    const second = renderAt(
      <DepositLoanRow
        value="loan-1"
        onChange={vi.fn()}
        walletId={walletId}
        startDate={today}
        endDate="2027-12-26"
        ownCashUsed={50_000_000}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('House loan'));
    expect(screen.queryByTestId('deposit-loan-warning')).not.toBeInTheDocument();
    resolveReadiness(Response.json(makeOverview()));
    expect(await screen.findByTestId('deposit-loan-warning')).toHaveTextContent('20/06/2027');
    second.unmount();

    // 3) Readiness fails to load
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan({ id: 'loan-1', name: 'House loan' })],
      },
      'GET /api/me/personal/loans/loan-1/readiness': () =>
        Response.json({ error: 'boom' }, { status: 500 }),
    });
    const third = renderAt(
      <DepositLoanRow
        value="loan-1"
        onChange={vi.fn()}
        walletId={walletId}
        startDate={today}
        endDate="2027-12-26"
        ownCashUsed={50_000_000}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('House loan'));
    expect(screen.queryByTestId('deposit-loan-warning')).not.toBeInTheDocument();
    third.unmount();

    // 4) Loans query fails to load
    mockMe({
      'GET /api/me/personal/loans': () => Response.json({ error: 'boom' }, { status: 500 }),
      'GET /api/me/personal/loans/loan-1/readiness': makeOverview(),
    });
    renderAt(
      <DepositLoanRow
        value="loan-1"
        onChange={vi.fn()}
        walletId={walletId}
        startDate={today}
        endDate="2027-12-26"
        ownCashUsed={50_000_000}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('deposit-loan-row')).toBeInTheDocument());
    expect(screen.queryByTestId('deposit-loan-warning')).not.toBeInTheDocument();
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LoanObligationView, LoanOverview, TermDepositView } from '@cc/core';
import type { LoanSavingsPlan } from '@cc/core-loans';
import { setLang } from '@cc/web-i18n';
import { hideUndo, UndoSnackbarHost } from '@cc/web-shared/components/UndoSnackbarHost';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { DepositList, DepositRow } from '../DepositList';
import { LoanReadinessCards } from '../LoanReadinessCards';
import { LoanScreen } from '../../screens/LoanScreen';

const today = '2026-12-28';

const due: LoanObligationView = {
  id: 'bill-h',
  type: 'annual',
  date: '2027-07-15',
  principal: 60_000_000,
  interest: 0,
  paidPrincipal: 0,
  paidInterest: 0,
};

function makeOverview(over: Partial<LoanOverview> = {}): LoanOverview {
  return {
    outstandingPrincipal: 500_000_000,
    scheduledEndDate: '2035-07-15',
    monthlyTarget: 10_000_000,
    freshContributions: 0,
    totalReserved: 60_000_000,
    earnedInterest: 0,
    reservationId: null,
    holdingsByWallet: [],
    returnedSavings: [],
    obligations: [due],
    needsReview: false,
    futurePrincipalExceedsOutstanding: false,
    monthlyRemaining: 10_000_000,
    annualGaps: [
      {
        id: 'bill-h',
        date: '2027-07-15',
        outstanding: 60_000_000,
        covered: 60_000_000,
        shortfall: 0,
        cashNeededNow: 0,
      },
    ],
    latestMaturity: null,
    maxMonths: null,
    maxDays: null,
    scheduleIncomplete: false,
    readyOn: '2027-07-15',
    reason: null,
    projectionGap: null,
    payoffShortfall: null,
    ...over,
  };
}

function makeDeposit(over: Partial<TermDepositView> = {}): TermDepositView {
  return {
    id: 'dep-1',
    walletId: 'w-vcb',
    cashWalletId: null,
    amount: 100_000_000,
    rateBps: 520,
    startDate: '2026-12-28',
    endDate: '2027-06-28',
    note: null,
    loanId: null,
    status: 'active',
    interest: 2_600_000,
    returnAmount: 102_600_000,
    depositTxId: 'tx-dep-1',
    principalTxId: null,
    interestTxId: null,
    closedAt: null,
    ...over,
  };
}

function mockLoanRoutes(
  loanId: string,
  loanName: string,
  overview: LoanOverview,
  plan?: LoanSavingsPlan,
) {
  const detail = `/api/me/personal/loans/${loanId}`;
  return mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: '2026-01-01T00:00:00.000Z' } },
    [`GET ${detail}`]: {
      loan: {
        id: loanId,
        name: loanName,
        archivedAt: null,
      },
    },
    [`GET ${detail}/readiness`]: { ...overview, surplusSnapshotVersion: 1 },
    [`GET ${detail}/history`]: {
      principal: overview.outstandingPrincipal,
      revision: 1,
      needsReview: false,
      anchors: [],
      draws: [],
      payments: [],
    },
    [`POST ${detail}/settle`]: { loanId, revision: 2 },
    ...(plan ? { 'GET /api/me/personal/loan-savings': plan } : {}),
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 28, 10, 0, 0));
  setLang('en');
});

afterEach(() => {
  hideUndo();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('LoanReadinessCards — shared savings', () => {
  it('shows shared holding texts in English and Vietnamese, and leaves single holdings unchanged', () => {
    const overview = makeOverview({
      totalReserved: 100_000_000,
      holdingsByWallet: [
        {
          walletId: 'w-vcb',
          walletName: 'Vietcombank',
          holdings: [
            {
              kind: 'deposit',
              depositId: 'dep-shared',
              amount: 60_000_000,
              maturityDate: '2027-06-28',
              availableOn: '2027-06-28',
              availableNow: false,
              savingAmount: 100_000_000,
              sharedWith: [{ id: 'loan-c', name: 'Car loan' }],
              needsDivision: true,
            },
            {
              kind: 'deposit',
              depositId: 'dep-single',
              amount: 40_000_000,
              maturityDate: '2027-07-01',
              availableOn: '2027-07-01',
              availableNow: false,
            },
          ],
        },
      ],
    });

    renderAt(<LoanReadinessCards overview={overview} today={today} archived={false} />);

    const vcbBlock = screen.getByRole('heading', { name: 'Vietcombank' }).parentElement!;
    expect(within(vcbBlock).getByText('Saving of 100.000.000₫')).toBeInTheDocument();
    expect(within(vcbBlock).getByText('ends 28/06/2027 · shared with Car loan')).toBeInTheDocument();
    expect(within(vcbBlock).getByText('60.000.000₫')).toBeInTheDocument();
    expect(
      within(vcbBlock).getByText('This saving is not fully divided. Open the wallet to divide it.'),
    ).toBeInTheDocument();
    expect(within(vcbBlock).getByText('Locked deposit · Matures 01/07/2027')).toBeInTheDocument();
    expect(within(vcbBlock).getByText('40.000.000₫')).toBeInTheDocument();

    act(() => {
      setLang('vi');
    });

    expect(within(vcbBlock).getByText('Khoản gửi 100.000.000₫')).toBeInTheDocument();
    expect(within(vcbBlock).getByText('đáo hạn 28/06/2027 · dùng chung với Car loan')).toBeInTheDocument();
    expect(
      within(vcbBlock).getByText('Khoản gửi này chưa chia hết. Mở ví để chia lại.'),
    ).toBeInTheDocument();
    expect(within(vcbBlock).getByText('Tiền gửi có kỳ hạn · Đáo hạn 01/07/2027')).toBeInTheDocument();
  });

  it('lists a shared holding with a share of 0 and joins three other loan names', () => {
    const overview = makeOverview({
      totalReserved: 0,
      holdingsByWallet: [
        {
          walletId: 'w-vcb',
          walletName: 'Vietcombank',
          holdings: [
            {
              kind: 'deposit',
              depositId: 'dep-zero',
              amount: 0,
              maturityDate: '2027-08-20',
              availableOn: '2027-08-20',
              availableNow: false,
              savingAmount: 30_000_000,
              sharedWith: [
                { id: 'loan-c', name: 'Car loan' },
                { id: 'loan-s', name: 'Study loan' },
                { id: 'loan-r', name: 'Repair loan' },
              ],
            },
          ],
        },
      ],
    });

    renderAt(<LoanReadinessCards overview={overview} today={today} archived={false} />);

    const vcbBlock = screen.getByRole('heading', { name: 'Vietcombank' }).parentElement!;
    expect(within(vcbBlock).getByText('Saving of 30.000.000₫')).toBeInTheDocument();
    expect(
      within(vcbBlock).getByText('ends 20/08/2027 · shared with Car loan, Study loan and Repair loan'),
    ).toBeInTheDocument();
    expect(within(vcbBlock).getAllByText('0₫').length).toBeGreaterThanOrEqual(1);

    act(() => {
      setLang('vi');
    });

    expect(
      within(vcbBlock).getByText('đáo hạn 20/08/2027 · dùng chung với Car loan, Study loan và Repair loan'),
    ).toBeInTheDocument();
  });

  it('shows returnedPart and saveAgainAll in both languages, and falls back to saveAgain when only one loan is active', async () => {
    mockApi({
      'GET /api/me/personal/loans': {
        loans: [
          { id: 'loan-h', name: 'House loan', archivedAt: null },
          { id: 'loan-c', name: 'Car loan', archivedAt: null },
          { id: 'loan-s', name: 'Study loan', archivedAt: null },
          { id: 'loan-old', name: 'Old loan', archivedAt: '2026-12-01' },
        ],
      },
    });

    const overview = makeOverview({
      returnedSavings: [
        {
          depositId: 'dep-ret-3',
          walletId: 'w-vcb',
          walletName: 'Vietcombank',
          amount: 61_560_000,
          returnedOn: '2027-06-27',
          savingAmount: 102_600_000,
          sharedWith: [
            { id: 'loan-c', name: 'Car loan' },
            { id: 'loan-s', name: 'Study loan' },
          ],
        },
        {
          depositId: 'dep-ret-1left',
          walletId: 'w-vcb',
          walletName: 'Vietcombank',
          amount: 41_040_000,
          returnedOn: '2027-06-27',
          savingAmount: 102_600_000,
          sharedWith: [{ id: 'loan-old', name: 'Old loan' }],
        },
        {
          depositId: 'dep-ret-single',
          walletId: 'w-tcb',
          walletName: 'Techcombank',
          amount: 20_000_000,
          returnedOn: '2027-06-20',
        },
      ],
    });

    renderAt(<LoanReadinessCards overview={overview} today={today} archived={false} />);

    const sharedItem = screen.getByTestId('loan-returned-dep-ret-3');
    expect(sharedItem).toHaveTextContent(
      '61.560.000₫ of 102.600.000₫ came back to Vietcombank on 27/06/2027. It is ready for the next payment. Shared with Car loan and Study loan.',
    );
    await waitFor(() =>
      expect(screen.getByTestId('loan-save-again-dep-ret-3')).toHaveTextContent(
        'Save again for 3 loans',
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId('loan-save-again-dep-ret-1left')).toHaveTextContent('Save again'),
    );
    expect(screen.getByTestId('loan-returned-dep-ret-single')).toHaveTextContent(
      '20.000.000₫ came back to Techcombank on 20/06/2027. It is ready for the next payment.',
    );
    expect(screen.getByTestId('loan-save-again-dep-ret-single')).toHaveTextContent('Save again');

    act(() => {
      setLang('vi');
    });

    expect(sharedItem).toHaveTextContent(
      '61.560.000₫ trong 102.600.000₫ đã về ví Vietcombank ngày 27/06/2027, sẵn sàng cho kỳ trả tới. Dùng chung với Car loan và Study loan.',
    );
    expect(screen.getByTestId('loan-save-again-dep-ret-3')).toHaveTextContent(
      'Gửi lại cho cả 3 khoản vay',
    );
    expect(screen.getByTestId('loan-save-again-dep-ret-1left')).toHaveTextContent('Gửi lại');
    expect(screen.getByTestId('loan-returned-dep-ret-single')).toHaveTextContent(
      '20.000.000₫ đã về ví Techcombank ngày 20/06/2027, sẵn sàng cho kỳ trả tới.',
    );
  });
});

describe('LoanSettlementSheet — shared savings', () => {
  it('D9 typed saving with 2+ loans left shows settleMoves and settleDivide (without settleUnlinks) and shows settledMoved snackbar in EN and VI', async () => {
    const plan: LoanSavingsPlan = {
      today,
      loans: [
        { id: 'loan-h', name: 'House loan', outstandingPrincipal: 500_000_000, bills: [] },
        { id: 'loan-x', name: 'Extra loan', outstandingPrincipal: 0, bills: [] },
        { id: 'loan-c', name: 'Car loan', outstandingPrincipal: 300_000_000, bills: [] },
        { id: 'loan-s', name: 'Study loan', outstandingPrincipal: 200_000_000, bills: [] },
      ],
      savings: [
        {
          id: 'dep-shared',
          walletId: 'w-vcb',
          amount: 100_000_000,
          endDate: '2027-06-28',
          createdAt: '2026-12-01T00:00:00.000Z',
          links: [
            { loanId: 'loan-h', typedAmount: 30_000_000 },
            { loanId: 'loan-x', typedAmount: 30_000_000 },
            { loanId: 'loan-c', typedAmount: 20_000_000 },
            { loanId: 'loan-s', typedAmount: 20_000_000 },
          ],
        },
      ],
      returned: [],
    };
    const overview = makeOverview({
      outstandingPrincipal: 0,
      obligations: [],
      annualGaps: [],
      totalReserved: 30_000_000,
      holdingsByWallet: [
        {
          walletId: 'w-vcb',
          walletName: 'Vietcombank',
          holdings: [
            {
              kind: 'deposit',
              depositId: 'dep-shared',
              amount: 30_000_000,
              maturityDate: '2027-06-28',
              availableOn: '2027-06-28',
              availableNow: false,
              savingAmount: 100_000_000,
              sharedWith: [
                { id: 'loan-h', name: 'House loan' },
                { id: 'loan-c', name: 'Car loan' },
                { id: 'loan-s', name: 'Study loan' },
              ],
            },
          ],
        },
      ],
    });

    mockLoanRoutes('loan-x', 'Extra loan', overview, plan);
    const user = userEvent.setup();
    renderAt(
      <>
        <LoanScreen />
        <UndoSnackbarHost />
      </>,
      { route: '/loans/loan-x', path: '/loans/:id' },
    );

    await user.click(await screen.findByRole('button', { name: 'Settle loan' }));

    expect(
      await screen.findByText(
        'Its 30.000.000₫ share of shared savings will move to House loan, Car loan and Study loan.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'You typed the amounts, so you need to divide the shared saving again after settling.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        'Savings still running will be unlinked from this loan. They keep running as usual.',
      ),
    ).not.toBeInTheDocument();

    act(() => {
      setLang('vi');
    });

    expect(
      screen.getByText(
        'Phần 30.000.000₫ trong khoản gửi dùng chung sẽ chuyển sang House loan, Car loan và Study loan.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Bạn đã tự nhập số tiền, nên cần chia lại khoản gửi dùng chung sau khi tất toán.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByLabelText('Tôi xác nhận khoản vay đã tất toán'));
    await user.click(screen.getByRole('button', { name: 'Xác nhận tất toán' }));

    expect(
      await screen.findByText(
        'Extra loan đã trả xong. Phần 30.000.000₫ chuyển sang House loan, Car loan và Study loan.',
      ),
    ).toBeInTheDocument();
  });

  it('D10 typed saving with 1 loan left hides settleDivide and shows settledMoved in English', async () => {
    const plan: LoanSavingsPlan = {
      today,
      loans: [
        { id: 'loan-h', name: 'House loan', outstandingPrincipal: 500_000_000, bills: [] },
        { id: 'loan-x', name: 'Extra loan', outstandingPrincipal: 0, bills: [] },
      ],
      savings: [
        {
          id: 'dep-shared',
          walletId: 'w-vcb',
          amount: 100_000_000,
          endDate: '2027-06-28',
          createdAt: '2026-12-01T00:00:00.000Z',
          links: [
            { loanId: 'loan-h', typedAmount: 50_000_000 },
            { loanId: 'loan-x', typedAmount: 50_000_000 },
          ],
        },
      ],
      returned: [],
    };
    const overview = makeOverview({
      outstandingPrincipal: 0,
      obligations: [],
      annualGaps: [],
      totalReserved: 50_000_000,
      holdingsByWallet: [
        {
          walletId: 'w-vcb',
          walletName: 'Vietcombank',
          holdings: [
            {
              kind: 'deposit',
              depositId: 'dep-shared',
              amount: 50_000_000,
              maturityDate: '2027-06-28',
              availableOn: '2027-06-28',
              availableNow: false,
              savingAmount: 100_000_000,
              sharedWith: [{ id: 'loan-h', name: 'House loan' }],
            },
          ],
        },
      ],
    });

    mockLoanRoutes('loan-x', 'Extra loan', overview, plan);
    const user = userEvent.setup();
    renderAt(
      <>
        <LoanScreen />
        <UndoSnackbarHost />
      </>,
      { route: '/loans/loan-x', path: '/loans/:id' },
    );

    await user.click(await screen.findByRole('button', { name: 'Settle loan' }));

    expect(
      await screen.findByText('Its 50.000.000₫ share of shared savings will move to House loan.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        'You typed the amounts, so you need to divide the shared saving again after settling.',
      ),
    ).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('I confirm this loan is settled'));
    await user.click(screen.getByRole('button', { name: 'Confirm settlement' }));

    expect(
      await screen.findByText('Extra loan is paid off. Its 50.000.000₫ share moved to House loan.'),
    ).toBeInTheDocument();
  });

  it('shows both settleUnlinks and settleMoves when the loan has its own saving and a shared saving', async () => {
    const plan: LoanSavingsPlan = {
      today,
      loans: [
        { id: 'loan-h', name: 'House loan', outstandingPrincipal: 500_000_000, bills: [{ id: 'b-h', date: '2027-07-15', amount: 60_000_000 }] },
        { id: 'loan-c', name: 'Car loan', outstandingPrincipal: 300_000_000, bills: [{ id: 'b-c', date: '2027-09-01', amount: 85_000_000 }] },
      ],
      savings: [
        {
          id: 'dep-shared',
          walletId: 'w-vcb',
          amount: 100_000_000,
          endDate: '2027-06-28',
          createdAt: '2026-12-01T00:00:00.000Z',
          links: [
            { loanId: 'loan-h', typedAmount: null },
            { loanId: 'loan-c', typedAmount: null },
          ],
        },
      ],
      returned: [],
    };
    const overview = makeOverview({
      outstandingPrincipal: 0,
      obligations: [],
      annualGaps: [],
      totalReserved: 80_000_000,
      holdingsByWallet: [
        {
          walletId: 'w-vcb',
          walletName: 'Vietcombank',
          holdings: [
            {
              kind: 'deposit',
              depositId: 'dep-own',
              amount: 20_000_000,
              maturityDate: '2027-06-28',
              availableOn: '2027-06-28',
              availableNow: false,
            },
            {
              kind: 'deposit',
              depositId: 'dep-shared',
              amount: 60_000_000,
              maturityDate: '2027-06-28',
              availableOn: '2027-06-28',
              availableNow: false,
              savingAmount: 100_000_000,
              sharedWith: [{ id: 'loan-c', name: 'Car loan' }],
            },
          ],
        },
      ],
    });

    mockLoanRoutes('loan-h', 'House loan', overview, plan);
    const user = userEvent.setup();
    renderAt(<LoanScreen />, { route: '/loans/loan-h', path: '/loans/:id' });

    await user.click(await screen.findByRole('button', { name: 'Settle loan' }));

    expect(
      screen.getByText(
        'Savings still running will be unlinked from this loan. They keep running as usual.',
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Its 60.000.000₫ share of shared savings will move to Car loan.'),
    ).toBeInTheDocument();
  });
});

describe('DepositRow and DepositList — shared savings pills', () => {
  it('shows count pill and needsDivision warning pill for active incomplete shared savings only', () => {
    mockApi({});
    const single = makeDeposit({
      id: 'd-single',
      loanId: 'loan-h',
      loanLinks: [{ loanId: 'loan-h', typedAmount: null, finalAmount: null }],
    });
    const sharedAuto = makeDeposit({
      id: 'd-auto',
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: null, finalAmount: null },
        { loanId: 'loan-c', typedAmount: null, finalAmount: null },
      ],
    });
    const sharedIncomplete = makeDeposit({
      id: 'd-d8',
      amount: 80_000_000,
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: 30_000_000, finalAmount: null },
        { loanId: 'loan-c', typedAmount: 70_000_000, finalAmount: null },
      ],
    });
    const endedIncomplete = makeDeposit({
      id: 'd-ended',
      status: 'matured',
      amount: 80_000_000,
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: 30_000_000, finalAmount: 30_000_000 },
        { loanId: 'loan-c', typedAmount: 70_000_000, finalAmount: 50_000_000 },
      ],
    });

    renderAt(
      <>
        <DepositList
          walletId="w-vcb"
          deposits={[single, sharedAuto, sharedIncomplete]}
          loans={[{ id: 'loan-h', name: 'House loan' }]}
          onOpen={vi.fn()}
        />
        <DepositRow
          deposit={endedIncomplete}
          reminderDays={7}
          loanCount={3}
          onOpen={vi.fn()}
        />
      </>,
    );

    const singleRow = screen.getByTestId('deposit-row-d-single');
    expect(within(singleRow).getByTestId('deposit-loan-pill')).toHaveTextContent('House loan');
    expect(within(singleRow).queryByTestId('deposit-loan-needs-division')).not.toBeInTheDocument();

    const autoRow = screen.getByTestId('deposit-row-d-auto');
    expect(within(autoRow).getByTestId('deposit-loan-pill')).toHaveTextContent('2 loans');
    expect(within(autoRow).queryByTestId('deposit-loan-needs-division')).not.toBeInTheDocument();

    const incompleteRow = screen.getByTestId('deposit-row-d-d8');
    expect(within(incompleteRow).getByTestId('deposit-loan-pill')).toHaveTextContent('2 loans');
    expect(within(incompleteRow).getByTestId('deposit-loan-needs-division')).toHaveTextContent(
      'Needs dividing',
    );

    const endedRow = screen.getByTestId('deposit-row-d-ended');
    expect(within(endedRow).getByTestId('deposit-loan-pill')).toHaveTextContent('3 loans');
    expect(within(endedRow).queryByTestId('deposit-loan-needs-division')).not.toBeInTheDocument();

    act(() => {
      setLang('vi');
    });

    expect(within(autoRow).getByTestId('deposit-loan-pill')).toHaveTextContent('2 khoản vay');
    expect(within(incompleteRow).getByTestId('deposit-loan-needs-division')).toHaveTextContent(
      'Cần chia lại',
    );
    expect(within(endedRow).getByTestId('deposit-loan-pill')).toHaveTextContent('3 khoản vay');
  });
});

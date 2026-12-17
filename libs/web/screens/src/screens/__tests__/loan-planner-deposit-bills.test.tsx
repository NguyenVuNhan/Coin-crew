import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import type {
  ContractLoanPlannerLoanView,
  ContractLoanPlannerResponse,
  DepositBill,
  DepositPairing,
  DepositReturnView,
  PlannerResult,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';

beforeEach(() => {
  localStorage.clear();
  setLang('vi');
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const meOn = {
  user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

const houseWallet: WalletDetailView = {
  id: 'w-house',
  name: 'Tiết kiệm nhà',
  currency: 'VND',
  balance: 0,
  isDefault: false,
  kind: 'saving',
  startAmount: 0,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 0,
  icon: 'house',
  sortOrder: 0,
  archived: false,
  entryCount: 0,
  excludeFromReports: false,
};

const otherWallet: WalletDetailView = {
  ...houseWallet,
  id: 'w-other',
  name: 'Tiết kiệm du lịch',
  sortOrder: 1,
};

const plannerResult: PlannerResult = {
  monthlyAmount: 10_000_000,
  loans: [
    {
      loanId: 'loan-car',
      forDate: '2026-12-15',
      billEstimate: 6_000_000,
      interestSaving: 6_000_000,
      depositBefore: '2026-12-10',
      requiredPrincipal: 0,
      principal: 4_000_000,
    },
  ],
  interestShort: 0,
  requiredShort: 0,
  endDate: '2030-06-26',
  contractEndDate: '2031-12-15',
  totalInterest: 42_000_000,
  contractTotalInterest: 60_000_000,
  bills: [
    { loanId: 'loan-car', date: '2026-12-15', estimate: 6_000_000 },
    { loanId: 'loan-car', date: '2027-01-15', estimate: 6_000_000 },
  ],
};

const loanInPlan: ContractLoanPlannerLoanView = {
  id: 'loan-car',
  name: 'Vay mua xe',
  rateMicro: 85_000,
  principalLeft: 300_000_000,
  minPrincipalPerYear: 0,
  fundWalletId: 'w-house',
  saved: 0,
  lockedAfterNextBill: { amount: 51_253_425, endDate: '2026-12-20' },
  planLine: {
    planId: 'plan-1',
    planName: 'Lương 26',
    mode: 'fixed',
    amount: 10_000_000,
    bps: null,
    perPayday: 10_000_000,
  },
  result: plannerResult,
  nextInterestBill: { date: '2026-12-15', estimate: 6_000_000 },
};

const upcomingReturns: DepositReturnView[] = [
  { depositId: 'd-1', walletId: 'w-house', endDate: '2026-12-20', returnAmount: 51_253_425, termMonths: 6 },
  { depositId: 'd-2', walletId: 'w-other', endDate: '2027-01-05', returnAmount: 10_000_000, termMonths: null },
];

async function renderPlanner(extras?: {
  depositPairings?: DepositPairing[];
  depositBills?: DepositBill[];
  loan?: Partial<ContractLoanPlannerLoanView>;
}) {
  const { loan, ...rest } = extras ?? {};
  const response: ContractLoanPlannerResponse = {
    incomeEstimate: { amount: 58_400_000, months: ['2026-09', '2026-10', '2026-11'] },
    paydayDay: 26,
    loans: [{ ...loanInPlan, ...loan }],
    upcomingReturns,
    ...rest,
  };
  mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/loans/planner': () => Response.json(response),
    'GET /api/me/personal/wallets': () => Response.json({ wallets: [houseWallet, otherWallet] }),
  });
  renderAt(<App />, { route: '/loans/plans' });
  act(() => {
    setLang('vi');
  });
  return screen.findByTestId('planner-loan-card-loan-car');
}

describe('LoanPlannerScreen deposit bills and pairings', () => {
  it('shows which bill locked deposits, later bills, and upcoming returns pay into', async () => {
    const card = await renderPlanner({
      depositPairings: [
        {
          depositId: 'd-1',
          bill: {
            loanId: 'loan-car',
            loanName: 'Vay mua xe',
            date: '2027-01-15',
            estimate: 6_000_000,
            amount: 6_000_000,
            covered: true,
          },
          reason: null,
        },
        {
          depositId: 'd-2',
          bill: null,
          reason: 'no_loan',
        },
      ],
      depositBills: [
        {
          loanId: 'loan-car',
          loanName: 'Vay mua xe',
          walletId: 'w-house',
          date: '2027-01-15',
          estimate: 6_000_000,
          deposits: [{ depositId: 'd-1', endDate: '2026-12-20', amount: 6_000_000 }],
          total: 6_000_000,
          short: 0,
        },
      ],
    });

    const lockedFor = within(card).getByTestId('planner-locked-for-loan-car');
    expect(lockedFor).toHaveTextContent('Dùng cho kỳ 15/01/2027.');

    const billBox = within(card).getByTestId('planner-bill-deposit-loan-car-2027-01-15');
    expect(billBox).toHaveTextContent('Tiết kiệm về 20/12/2026: +6.000.000₫');
    expect(billBox).toHaveTextContent('Đủ');

    const section = screen.getByTestId('planner-upcoming-returns');
    const firstReturnBill = within(section).getByTestId('planner-return-bill-d-1');
    expect(firstReturnBill).toHaveTextContent('Kỳ lãi 15/01/2027 · Vay mua xe · đủ');

    const secondReturnBill = within(section).getByTestId('planner-return-bill-d-2');
    expect(secondReturnBill).toHaveTextContent('Ví này không trả khoản vay nào');
  });

  it('shows remaining shortfall when deposit total does not cover the later bill', async () => {
    const card = await renderPlanner({
      depositPairings: [],
      depositBills: [
        {
          loanId: 'loan-car',
          loanName: 'Vay mua xe',
          walletId: 'w-house',
          date: '2027-01-15',
          estimate: 6_000_000,
          deposits: [{ depositId: 'd-1', endDate: '2026-12-20', amount: 4_000_000 }],
          total: 4_000_000,
          short: 2_000_000,
        },
      ],
    });

    const billBox = within(card).getByTestId('planner-bill-deposit-loan-car-2027-01-15');
    expect(billBox).toHaveTextContent('Tiết kiệm về 20/12/2026: +4.000.000₫');
    expect(billBox).toHaveTextContent('còn thiếu 2.000.000₫');
  });

  it('renders cleanly with no new testids when depositPairings and depositBills are missing', async () => {
    const card = await renderPlanner();

    expect(within(card).getByTestId('planner-locked-note-loan-car')).toBeInTheDocument();
    expect(within(card).queryByTestId('planner-locked-for-loan-car')).toBeNull();
    expect(within(card).queryByTestId('planner-bill-deposit-loan-car-2027-01-15')).toBeNull();

    const section = screen.getByTestId('planner-upcoming-returns');
    expect(within(section).queryByTestId('planner-return-bill-d-1')).toBeNull();
    expect(within(section).queryByTestId('planner-return-bill-d-2')).toBeNull();
  });

  it('shows còn thiếu (not đủ) when deposit pairs with the next bill and loan.saved < estimate', async () => {
    await renderPlanner({
      loan: { saved: 2_000_000 },
      depositPairings: [
        {
          depositId: 'd-1',
          bill: {
            loanId: 'loan-car',
            loanName: 'Vay mua xe',
            date: '2026-12-15',
            estimate: 6_000_000,
            amount: 6_000_000,
            covered: true,
          },
          reason: null,
        },
      ],
      depositBills: [],
    });

    const section = screen.getByTestId('planner-upcoming-returns');
    const returnBill = within(section).getByTestId('planner-return-bill-d-1');
    expect(returnBill).toHaveTextContent('Kỳ lãi 15/12/2026 · Vay mua xe · còn thiếu 4.000.000₫');
    expect(returnBill).not.toHaveTextContent('đủ');
  });

  it('shows đủ when deposit pairs with the next bill and loan.saved >= estimate', async () => {
    await renderPlanner({
      loan: { saved: 6_000_000 },
      depositPairings: [
        {
          depositId: 'd-1',
          bill: {
            loanId: 'loan-car',
            loanName: 'Vay mua xe',
            date: '2026-12-15',
            estimate: 6_000_000,
            amount: 2_000_000,
            covered: false,
          },
          reason: null,
        },
      ],
      depositBills: [],
    });

    const section = screen.getByTestId('planner-upcoming-returns');
    const returnBill = within(section).getByTestId('planner-return-bill-d-1');
    expect(returnBill).toHaveTextContent('Kỳ lãi 15/12/2026 · Vay mua xe · đủ');
  });

  it('appends +1 kỳ sau when a deposit covers more than one bill in depositBills', async () => {
    await renderPlanner({
      depositPairings: [
        {
          depositId: 'd-1',
          bill: {
            loanId: 'loan-car',
            loanName: 'Vay mua xe',
            date: '2027-01-15',
            estimate: 6_000_000,
            amount: 6_000_000,
            covered: true,
          },
          reason: null,
        },
      ],
      depositBills: [
        {
          loanId: 'loan-car',
          loanName: 'Vay mua xe',
          walletId: 'w-house',
          date: '2027-01-15',
          estimate: 6_000_000,
          deposits: [{ depositId: 'd-1', endDate: '2026-12-20', amount: 6_000_000 }],
          total: 6_000_000,
          short: 0,
        },
        {
          loanId: 'loan-car',
          loanName: 'Vay mua xe',
          walletId: 'w-house',
          date: '2027-02-15',
          estimate: 6_000_000,
          deposits: [{ depositId: 'd-1', endDate: '2026-12-20', amount: 6_000_000 }],
          total: 6_000_000,
          short: 0,
        },
      ],
    });

    const section = screen.getByTestId('planner-upcoming-returns');
    const returnBill = within(section).getByTestId('planner-return-bill-d-1');
    expect(returnBill).toHaveTextContent('Kỳ lãi 15/01/2027 · Vay mua xe · đủ · +1 kỳ sau');
  });
});

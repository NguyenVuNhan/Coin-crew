import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import type {
  ContractLoanPlannerLoanView,
  ContractLoanPlannerResponse,
  DepositReturnView,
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

const loan: ContractLoanPlannerLoanView = {
  id: 'loan-car',
  name: 'Vay mua xe',
  rateMicro: 85_000,
  principalLeft: 300_000_000,
  minPrincipalPerYear: 0,
  fundWalletId: 'w-house',
  saved: 0,
  planLine: null,
  result: null,
  nextInterestBill: { date: '2026-12-15', estimate: 60_000_000 },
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

async function renderPlanner(
  loanView: ContractLoanPlannerLoanView,
  upcomingReturns: DepositReturnView[],
) {
  const response: ContractLoanPlannerResponse = {
    incomeEstimate: { amount: 58_400_000, months: ['2026-09', '2026-10', '2026-11'] },
    paydayDay: 26,
    loans: [loanView],
    upcomingReturns,
  };
  mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/loans/planner': () => Response.json(response),
    'GET /api/me/personal/wallets': () => Response.json({ wallets: [houseWallet] }),
  });
  renderAt(<App />, { route: '/loans/plans' });
  act(() => {
    setLang('vi');
  });
  return screen.findByTestId('planner-loan-card-loan-car');
}

describe('LoanPlannerScreen deposits', () => {
  it('notes the money still locked past the next bill', async () => {
    const card = await renderPlanner(
      { ...loan, lockedAfterNextBill: { amount: 51_253_425, endDate: '2026-12-20' } },
      [],
    );
    const note = within(card).getByTestId('planner-locked-note-loan-car');
    expect(note).toHaveTextContent('Khoản 51.253.425₫ đáo hạn 20/12, sau kỳ này nên chưa tính.');
    expect(note.querySelector('svg')).not.toBeNull();
  });

  it('lists the savings coming back with wallet, term and return amount', async () => {
    await renderPlanner(loan, [
      { depositId: 'd-1', walletId: 'w-house', endDate: '2026-12-20', returnAmount: 51_253_425, termMonths: 6 },
      { depositId: 'd-2', walletId: 'w-house', endDate: '2027-01-05', returnAmount: 10_000_000, termMonths: null },
    ]);
    const section = screen.getByTestId('planner-upcoming-returns');
    expect(within(section).getByText('Tiền tiết kiệm sắp về')).toBeInTheDocument();
    expect(
      within(section).getByText('Gốc + lãi ước tính, về lại ví vào ngày đáo hạn.'),
    ).toBeInTheDocument();

    const first = within(section).getByTestId('planner-return-d-1');
    expect(first).toHaveTextContent('20');
    expect(first).toHaveTextContent('Th12');
    expect(await within(first).findByText('Tiết kiệm nhà · 6 tháng')).toBeInTheDocument();
    expect(first).toHaveTextContent('51.253.425₫');

    const second = within(section).getByTestId('planner-return-d-2');
    expect(within(second).getByText('Tiết kiệm nhà')).toBeInTheDocument();
    expect(second).toHaveTextContent('10.000.000₫');
  });

  it('shows neither when nothing is locked or coming back', async () => {
    const card = await renderPlanner({ ...loan, lockedAfterNextBill: null }, []);
    expect(within(card).queryByTestId('planner-locked-note-loan-car')).toBeNull();
    expect(screen.queryByTestId('planner-upcoming-returns')).toBeNull();
  });
});

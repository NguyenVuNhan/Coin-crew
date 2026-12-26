import { createElement } from 'react';
import { screen, within, fireEvent } from '@testing-library/react';
import type { LoanHistoryView, LoanObligationView } from '@cc/core';
import type { LoanReadinessResponse } from '@cc/web-data-access/contractLoans';
import { useMe } from '@cc/web-data-access/hooks';
import { mockApi, renderAt } from '../../test/render';
import { LoanFormScreen } from '@cc/web-loans/screens/LoanFormScreen';
import { LoanScreen } from '@cc/web-loans/screens/LoanScreen';

export const loansPath = '/api/me/personal/loans';
export const housePath = `${loansPath}/house`;
export const owner = {
  user: { id: 'owner', email: 'owner@example.com', name: 'Owner', consentAt: '2026-01-01T00:00:00Z' },
  personalArea: true,
};
export const loan = {
  id: 'house', name: 'House loan', startDate: '2026-01-01', archivedAt: null,
  rates: [], interest: { kind: 'dates', dates: [] }, minPrincipalPerYear: 0,
  state: { principalLeft: 580_000_000 },
};
export const annual: LoanObligationView = {
  id: 'june', type: 'annual', date: '2030-06-20',
  principal: 110_000_000, interest: 10_000_000, paidPrincipal: 0, paidInterest: 0,
};
export const readiness: LoanReadinessResponse = {
  outstandingPrincipal: 580_000_000, scheduledEndDate: '2045-04-30', monthlyTarget: 40_000_000,
  freshContributions: 30_000_000, totalReserved: 100_000_000, earnedInterest: 0, reservationId: 'house-reserves',
  holdingsByWallet: [], obligations: [annual], needsReview: false, futurePrincipalExceedsOutstanding: false,
  monthlyRemaining: 10_000_000,
  annualGaps: [{ id: annual.id, date: annual.date, outstanding: 120_000_000, covered: 100_000_000, shortfall: 20_000_000, cashNeededNow: 0 }],
  latestMaturity: annual.date, maxMonths: 6, maxDays: null, scheduleIncomplete: false,
  readyOn: null, reason: 'unfunded-annual-bill',
  projectionGap: { id: annual.id, date: annual.date, shortfall: 20_000_000 }, payoffShortfall: null,
  surplusSnapshotVersion: 1,
};
export const history: LoanHistoryView = {
  principal: 580_000_000, revision: 7, needsReview: false, draws: [], payments: [],
  anchors: [{ id: 'opening', date: '2026-01-01', principal: 580_000_000, kind: 'opening', createdAt: '2026-01-01T00:00:00Z' }],
};
export const cash = { id: 'cash', name: 'House savings', currency: 'VND', archived: false };
export const drawDate = '2026-12-19';
export const draw = { id: 'draw-1', date: drawDate, amount: 200_000_000, transactionId: 'draw-income', createdAt: '2026-12-19T00:00:00Z' };

export function loanApi(routes: Record<string, unknown> = {}) {
  return mockApi({
    'GET /api/me': owner,
    [`GET ${loansPath}`]: { loans: [loan] },
    [`GET ${housePath}`]: { loan },
    [`GET ${housePath}/readiness`]: readiness,
    [`GET ${housePath}/history`]: history,
    'GET /api/me/personal/wallets': { wallets: [cash] },
    ...routes,
  });
}

function SignedInLoanForm() {
  const me = useMe();
  return me.data ? createElement(LoanFormScreen) : null;
}

export function renderLoanForm(route: string, path?: string) {
  return renderAt(createElement(SignedInLoanForm), { route, ...(path ? { path } : {}) });
}

export function renderLoan() {
  return renderAt(createElement(LoanScreen), { route: '/loans/house', path: '/loans/:id' });
}

export function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
}

export function section(title: string) {
  return within(screen.getByRole('heading', { name: title }).closest('section')!);
}

export async function openDraw() {
  fireEvent.click(await screen.findByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: 'Additional disbursement' }));
  await screen.findByRole('combobox', { name: 'Receiving wallet' });
  return within(screen.getByRole('dialog', { name: 'Additional disbursement' }));
}

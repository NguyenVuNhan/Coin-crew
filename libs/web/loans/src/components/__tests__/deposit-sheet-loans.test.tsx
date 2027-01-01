import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import type { ContractLoanBase, TermDepositView, WalletDetailView } from '@cc/core';
import type { LoanSavingsPlan } from '@cc/core-loans';
import { setLang } from '@cc/web-i18n';
import { mockApi as mockUnauthenticatedApi, renderAt } from '@cc/web-shared/test/render';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { DepositSheet } from '../DepositSheet';

const today = '2026-12-28';

const savingWallet: WalletDetailView = {
  id: 'w-sav',
  name: 'Savings',
  currency: 'VND',
  balance: 100_000_000,
  isDefault: false,
  kind: 'saving',
  startAmount: 100_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 100_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 1,
};

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Bank',
  currency: 'VND',
  balance: 50_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 50_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 50_000_000,
  icon: null,
  sortOrder: 1,
  archived: false,
  entryCount: 1,
};

function makeLoan(id: string, name: string, over: Partial<ContractLoanBase> = {}): ContractLoanBase {
  return {
    id,
    name,
    lender: 'Bank',
    principal: 500_000_000,
    totalDisbursed: 500_000_000,
    startDate: '2026-01-01',
    endDate: '2036-01-01',
    interest: { kind: 'fixed', rateBps: 750, dueDay: 15, everyMonths: 1 },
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

const houseLoan = makeLoan('loan-h', 'House loan');
const carLoan = makeLoan('loan-c', 'Car loan');
const studyLoan = makeLoan('loan-s', 'Study loan');

function makeD1Plan(over: Partial<LoanSavingsPlan> = {}): LoanSavingsPlan {
  return {
    today,
    loans: [
      {
        id: 'loan-h',
        name: 'House loan',
        outstandingPrincipal: 500_000_000,
        bills: [{ id: 'b-h', date: '2027-07-15', amount: 60_000_000 }],
      },
      {
        id: 'loan-c',
        name: 'Car loan',
        outstandingPrincipal: 300_000_000,
        bills: [{ id: 'b-c', date: '2027-09-01', amount: 85_000_000 }],
      },
    ],
    savings: [
      {
        id: 'd-1',
        walletId: 'w-sav',
        amount: 100_000_000,
        endDate: '2027-06-28',
        createdAt: '2026-12-28T00:00:00.000Z',
        links: [
          { loanId: 'loan-h', typedAmount: null },
          { loanId: 'loan-c', typedAmount: null },
        ],
      },
    ],
    returned: [],
    ...over,
  };
}

function makeDeposit(over: Partial<TermDepositView> = {}): TermDepositView {
  return {
    id: 'd-1',
    walletId: 'w-sav',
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

function mockApi(routes: Parameters<typeof mockUnauthenticatedApi>[0]) {
  return mockUnauthenticatedApi({
    'GET /api/me': {
      user: { id: 'owner', name: 'Owner', consentAt: '2026-01-01' },
      personalArea: true,
    },
    'GET /api/me/personal/wallets': { wallets: [bankWallet, savingWallet] },
    'GET /api/me/personal/loans': { loans: [houseLoan, carLoan] },
    'GET /api/me/personal/loan-savings': makeD1Plan(),
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/notifications': { settings: { depositReminderDays: 5 } },
    ...routes,
  });
}

function renderSheet(
  deposit: TermDepositView,
  extra: Parameters<typeof mockUnauthenticatedApi>[0] = {},
) {
  const onClose = vi.fn();
  const api = mockApi(extra);
  const { unmount } = renderAt(
    <>
      <Routes>
        <Route
          path="/wallets/:id"
          element={
            <DepositSheet
              deposit={deposit}
              open={true}
              onClose={onClose}
              walletBalance={savingWallet.balance}
            />
          }
        />
        <Route path="/loans/:id" element={<div data-testid="loan-page">Loan detail</div>} />
      </Routes>
      <UndoSnackbarHost />
    </>,
    { route: '/wallets/w-sav', path: '*' },
  );
  return { ...api, onClose, unmount };
}

function patchBodies(calls: { method: string; body?: unknown }[]) {
  return calls
    .filter((c) => c.method === 'PATCH')
    .map((c) => c.body as Record<string, unknown>);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 28, 10, 0, 0));
  localStorage.clear();
  hideUndo();
  setLang('en');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

describe('DepositSheet — several loans', () => {
  it('lists one linked row per loan with live shares for an active shared saving', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: null, finalAmount: null },
        { loanId: 'loan-c', typedAmount: null, finalAmount: null },
      ],
    });
    renderSheet(dep);

    const houseLink = await screen.findByRole('link', { name: /House loan/ });
    const carLink = screen.getByRole('link', { name: /Car loan/ });
    expect(houseLink).toHaveAttribute('href', '/loans/loan-h');
    expect(carLink).toHaveAttribute('href', '/loans/loan-c');

    await waitFor(() => expect(houseLink).toHaveTextContent('60.000.000₫'));
    expect(carLink).toHaveTextContent('40.000.000₫');

    await user.click(carLink);
    expect(await screen.findByTestId('loan-page')).toBeInTheDocument();
  });

  it('shows fixed parts with interest (61.560.000 and 41.040.000) and Save again for N loans on an ended saving', async () => {
    const ended = makeDeposit({
      status: 'matured',
      startDate: '2026-06-28',
      endDate: '2026-12-27',
      amount: 100_000_000,
      interest: 2_600_000,
      returnAmount: 102_600_000,
      principalTxId: 'tx-ret-1',
      interestTxId: 'tx-int-1',
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: null, finalAmount: 60_000_000 },
        { loanId: 'loan-c', typedAmount: null, finalAmount: 40_000_000 },
      ],
    });

    const first = renderSheet(ended);
    const houseLink = await screen.findByRole('link', { name: /House loan/ });
    const carLink = screen.getByRole('link', { name: /Car loan/ });
    expect(houseLink).toHaveTextContent('61.560.000₫');
    expect(carLink).toHaveTextContent('41.040.000₫');
    expect(screen.getByTestId('deposit-save-again')).toHaveTextContent('Save again for 2 loans');
    // Ended saving does not fetch the live savings plan
    expect(first.calls.some((c) => c.path.includes('/loan-savings'))).toBe(false);
    first.unmount();

    // When one loan is already settled, Save again says "Save again" (only 1 active loan left)
    renderSheet(ended, {
      'GET /api/me/personal/loans': {
        loans: [
          makeLoan('loan-h', 'House loan', { archivedAt: '2026-12-27T12:00:00.000Z' }),
          carLoan,
        ],
      },
    });
    expect(await screen.findByRole('link', { name: /House loan/ })).toHaveTextContent('61.560.000₫');
    expect(screen.getByRole('link', { name: /Car loan/ })).toHaveTextContent('41.040.000₫');
    expect(screen.getByTestId('deposit-save-again')).toHaveTextContent('Save again');
    expect(screen.getByTestId('deposit-save-again')).not.toHaveTextContent('2 loans');
  });

  it('close early and delete modals name all linked loans in English and Vietnamese', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: null, finalAmount: null },
        { loanId: 'loan-c', typedAmount: null, finalAmount: null },
        { loanId: 'loan-s', typedAmount: null, finalAmount: null },
      ],
    });
    const first = renderSheet(dep, {
      'GET /api/me/personal/loans': { loans: [houseLoan, carLoan, studyLoan] },
    });

    await screen.findByRole('link', { name: /House loan/ });

    await user.click(screen.getByTestId('deposit-close-early'));
    expect(await screen.findByTestId('deposit-close-body')).toHaveTextContent(
      'It will no longer count as saved for House loan, Car loan and Study loan.',
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByTestId('deposit-delete'));
    expect(await screen.findByTestId('deposit-delete-body')).toHaveTextContent(
      'It will no longer count as saved for House loan, Car loan and Study loan.',
    );
    first.unmount();

    // Vietnamese conjunction ("và")
    renderSheet(dep, {
      'GET /api/me/personal/loans': {
        loans: [
          makeLoan('loan-h', 'Vay nhà'),
          makeLoan('loan-c', 'Vay xe'),
          makeLoan('loan-s', 'Vay học'),
        ],
      },
    });
    // renderAt resets the language to English.
    act(() => setLang('vi'));
    await screen.findByRole('link', { name: /Vay nhà/ });
    await user.click(screen.getByTestId('deposit-close-early'));
    expect(await screen.findByTestId('deposit-close-body')).toHaveTextContent(
      'Khoản này sẽ không còn tính là tiền để dành cho Vay nhà, Vay xe và Vay học.',
    );
  });

  it('editing only the note sends neither loanId nor loans', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: 30_000_000, finalAmount: null },
        { loanId: 'loan-c', typedAmount: 70_000_000, finalAmount: null },
      ],
    });
    const { calls } = renderSheet(dep, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: dep },
    });

    await screen.findByRole('link', { name: /House loan/ });
    await user.click(screen.getByTestId('deposit-edit'));
    await user.type(screen.getByTestId('deposit-edit-note'), 'Bank A');
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(patchBodies(calls)).toHaveLength(1));
    const body = patchBodies(calls)[0]!;
    expect(body).toEqual({
      amount: 100_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      note: 'Bank A',
      requestId: expect.any(String),
    });
    expect(body).not.toHaveProperty('loanId');
    expect(body).not.toHaveProperty('loans');
  });

  it('sends exact PATCH bodies for automatic, typed, one, and none', async () => {
    const user = userEvent.setup();

    // 1) None -> automatic (2 loans)
    const unlinked = makeDeposit({ loanId: null, loanLinks: [] });
    const first = renderSheet(unlinked, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: unlinked },
    });
    await screen.findByTestId('deposit-sheet');
    await user.click(screen.getByTestId('deposit-edit'));
    await user.click(await screen.findByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loan-option-loan-h'));
    await user.click(screen.getByTestId('deposit-loan-option-loan-c'));
    await user.click(screen.getByTestId('deposit-loans-done'));
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(patchBodies(first.calls)).toHaveLength(1));
    expect(patchBodies(first.calls)[0]).toEqual({
      amount: 100_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      note: null,
      loanId: 'loan-h',
      loans: [{ loanId: 'loan-h' }, { loanId: 'loan-c' }],
      requestId: expect.any(String),
    });
    first.unmount();

    // 2) Automatic -> typed (30M + 70M)
    const autoDep = makeDeposit({
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: null, finalAmount: null },
        { loanId: 'loan-c', typedAmount: null, finalAmount: null },
      ],
    });
    const second = renderSheet(autoDep, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: autoDep },
    });
    await screen.findByRole('link', { name: /House loan/ });
    await user.click(screen.getByTestId('deposit-edit'));
    await user.click(await screen.findByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loans-mode-typed'));
    const houseInput = await screen.findByTestId('deposit-loans-amount-loan-h');
    const carInput = screen.getByTestId('deposit-loans-amount-loan-c');
    await user.clear(houseInput);
    await user.type(houseInput, '30000000');
    await user.clear(carInput);
    await user.type(carInput, '70000000');
    await user.click(screen.getByTestId('deposit-loans-done'));
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(patchBodies(second.calls)).toHaveLength(1));
    expect(patchBodies(second.calls)[0]).toEqual({
      amount: 100_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      note: null,
      loanId: 'loan-h',
      loans: [
        { loanId: 'loan-h', amount: 30_000_000 },
        { loanId: 'loan-c', amount: 70_000_000 },
      ],
      requestId: expect.any(String),
    });
    second.unmount();

    // 3) Shared -> one loan (Car loan only)
    const third = renderSheet(autoDep, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: autoDep },
    });
    await screen.findByRole('link', { name: /House loan/ });
    await user.click(screen.getByTestId('deposit-edit'));
    await user.click(await screen.findByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loan-option-loan-h'));
    await user.click(screen.getByTestId('deposit-loans-done'));
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(patchBodies(third.calls)).toHaveLength(1));
    expect(patchBodies(third.calls)[0]).toEqual({
      amount: 100_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      note: null,
      loanId: 'loan-c',
      loans: [{ loanId: 'loan-c' }],
      requestId: expect.any(String),
    });
    third.unmount();

    // 4) Shared -> none (remove all)
    const fourth = renderSheet(autoDep, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: autoDep },
    });
    await screen.findByRole('link', { name: /House loan/ });
    await user.click(screen.getByTestId('deposit-edit'));
    await user.click(await screen.findByTestId('deposit-loan-remove'));
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(patchBodies(fourth.calls)).toHaveLength(1));
    expect(patchBodies(fourth.calls)[0]).toEqual({
      amount: 100_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      note: null,
      loanId: null,
      loans: [],
      requestId: expect.any(String),
    });
  });

  it('shows mismatch and disables Save with aria-describedby when amount changes on a typed saving', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: 30_000_000, finalAmount: null },
        { loanId: 'loan-c', typedAmount: 70_000_000, finalAmount: null },
      ],
    });
    const { calls } = renderSheet(dep, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: dep },
    });

    await screen.findByRole('link', { name: /House loan/ });
    await user.click(screen.getByTestId('deposit-edit'));

    const amountInput = screen.getByTestId('deposit-edit-amount-input');
    await user.clear(amountInput);
    await user.type(amountInput, '120000000');

    const mismatch = await screen.findByTestId('deposit-loans-mismatch');
    expect(mismatch).toHaveTextContent(
      'You divided 100.000.000₫, but the saving is 120.000.000₫. Divide it again before saving.',
    );
    expect(mismatch.id).not.toBe('');

    const saveBtn = screen.getByTestId('deposit-edit-save');
    expect(saveBtn).toBeDisabled();
    expect(saveBtn).toHaveAttribute('aria-describedby', mismatch.id);

    // Divide again opens picker; fix Car loan to 90M and save
    await user.click(within(mismatch).getByRole('button', { name: 'Divide again' }));
    const carInput = await screen.findByTestId('deposit-loans-amount-loan-c');
    await user.clear(carInput);
    await user.type(carInput, '90000000');
    await user.click(screen.getByTestId('deposit-loans-done'));

    expect(screen.queryByTestId('deposit-loans-mismatch')).not.toBeInTheDocument();
    expect(saveBtn).toBeEnabled();
    expect(saveBtn).not.toHaveAttribute('aria-describedby');

    await user.click(saveBtn);
    await waitFor(() => expect(patchBodies(calls)).toHaveLength(1));
    expect(patchBodies(calls)[0]).toEqual({
      amount: 120_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      note: null,
      loanId: 'loan-h',
      loans: [
        { loanId: 'loan-h', amount: 30_000_000 },
        { loanId: 'loan-c', amount: 90_000_000 },
      ],
      requestId: expect.any(String),
    });
  });

  it('sends loans when amount changes to match existing typed shares, but omits them when amount changes on automatic shares', async () => {
    const user = userEvent.setup();

    // 1) Incomplete typed saving (50M + 20M = 70M on a 100M saving): lowering amount to 70M sends loans
    const incompleteTyped = makeDeposit({
      amount: 100_000_000,
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: 50_000_000, finalAmount: null },
        { loanId: 'loan-c', typedAmount: 20_000_000, finalAmount: null },
      ],
    });
    const first = renderSheet(incompleteTyped, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: incompleteTyped },
    });
    await screen.findByRole('link', { name: /House loan/ });
    await user.click(screen.getByTestId('deposit-edit'));
    expect(screen.getByTestId('deposit-edit-save')).toBeDisabled();

    const amountInput = screen.getByTestId('deposit-edit-amount-input');
    await user.clear(amountInput);
    await user.type(amountInput, '70000000');
    expect(screen.getByTestId('deposit-edit-save')).toBeEnabled();

    await user.click(screen.getByTestId('deposit-edit-save'));
    await waitFor(() => expect(patchBodies(first.calls)).toHaveLength(1));
    expect(patchBodies(first.calls)[0]).toEqual({
      amount: 70_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      note: null,
      loanId: 'loan-h',
      loans: [
        { loanId: 'loan-h', amount: 50_000_000 },
        { loanId: 'loan-c', amount: 20_000_000 },
      ],
      requestId: expect.any(String),
    });
    first.unmount();

    // 2) Automatic saving: changing amount alone does not resend loans
    const autoDep = makeDeposit({
      amount: 100_000_000,
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: null, finalAmount: null },
        { loanId: 'loan-c', typedAmount: null, finalAmount: null },
      ],
    });
    const second = renderSheet(autoDep, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: autoDep },
    });
    await screen.findByRole('link', { name: /House loan/ });
    await user.click(screen.getByTestId('deposit-edit'));

    const amountInput2 = screen.getByTestId('deposit-edit-amount-input');
    await user.clear(amountInput2);
    await user.type(amountInput2, '120000000');
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(patchBodies(second.calls)).toHaveLength(1));
    const body = patchBodies(second.calls)[0]!;
    expect(body).toEqual({
      amount: 120_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      note: null,
      requestId: expect.any(String),
    });
    expect(body).not.toHaveProperty('loanId');
    expect(body).not.toHaveProperty('loans');
  });
});

it('keeps the original finished split in the form and previews the corrected return per loan', async () => {
  const user = userEvent.setup();
  const d = makeDeposit({
    status: 'matured', startDate: '2026-12-01', endDate: '2026-12-11', amount: 3_650_000,
    rateBps: 1000, interest: 10_000, returnAmount: 3_660_000, principalTxId: 'p', interestTxId: 'i',
    loanLinks: [
      { loanId: 'loan-h', typedAmount: null, finalAmount: 730_000 },
      { loanId: 'loan-c', typedAmount: null, finalAmount: 2_920_000 },
    ],
  });
  const { calls } = renderSheet(d, { 'PATCH /api/me/personal/deposits/d-1': { deposit: d } });
  await user.click(await screen.findByTestId('deposit-edit'));
  expect(await screen.findByTestId('deposit-loans-share-loan-h')).toHaveTextContent('730.000₫');
  fireEvent.change(screen.getByTestId('deposit-rate'), { target: { value: '5' } });
  expect(screen.getByTestId('deposit-loans-card')).toHaveTextContent('731.000₫');
  expect(screen.getByTestId('deposit-loans-card')).toHaveTextContent('2.924.000₫');
  await user.click(screen.getByTestId('deposit-edit-save'));
  await waitFor(() => expect(patchBodies(calls)[0]).toMatchObject({ rateBps: 500 }));
  expect(patchBodies(calls)[0]).not.toHaveProperty('loans');
});

it('scales the finished split when a loan was archived since', async () => {
  const user = userEvent.setup();
  renderSheet(makeDeposit({
    status: 'matured', startDate: '2026-12-01', endDate: '2026-12-11', rateBps: 0,
    interest: 0, returnAmount: 100_000_000, principalTxId: 'p',
    loanLinks: [
      { loanId: 'loan-h', typedAmount: null, finalAmount: 55_000_000 },
      { loanId: 'loan-c', typedAmount: null, finalAmount: 45_000_000 },
    ],
  }), { 'GET /api/me/personal/loans': { loans: [houseLoan, { ...carLoan, archivedAt: today }] } });
  await user.click(await screen.findByTestId('deposit-edit'));
  await screen.findByTestId('deposit-loans-share-loan-c');
  fireEvent.change(screen.getByTestId('deposit-edit-amount-input'), { target: { value: '50000000' } });
  expect(screen.getByTestId('deposit-loans-share-loan-h')).toHaveTextContent('27.500.000₫');
  expect(screen.getByTestId('deposit-loans-share-loan-c')).toHaveTextContent('22.500.000₫');
});

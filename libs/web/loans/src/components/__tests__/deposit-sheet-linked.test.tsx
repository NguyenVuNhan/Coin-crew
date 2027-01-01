import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TermDepositView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi as mockUnauthenticatedApi, renderAt } from '@cc/web-shared/test/render';
import { DepositSheet } from '../DepositSheet';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

function mockApi(routes: Parameters<typeof mockUnauthenticatedApi>[0]) {
  return mockUnauthenticatedApi({
    'GET /api/me': {
      user: { id: 'deposit-owner', name: 'Owner', consentAt: '2026-01-01' },
      personalArea: true,
    },
    ...routes,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 11, 10, 0, 0));
  localStorage.clear();
  hideUndo();
  setLang('vi');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Techcombank',
  currency: 'VND',
  balance: 10_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 10_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 10_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 1,
};

const momoWallet: WalletDetailView = {
  id: 'w-momo',
  name: 'MoMo',
  currency: 'VND',
  balance: 5_000_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 5_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 5_000_000,
  icon: null,
  sortOrder: 1,
  archived: false,
  entryCount: 0,
};

const archivedBankWallet: WalletDetailView = {
  id: 'w-old-bank',
  name: 'VPBank cũ',
  currency: 'VND',
  balance: 0,
  isDefault: false,
  kind: 'everyday',
  startAmount: 0,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 0,
  icon: null,
  sortOrder: 2,
  archived: true,
  entryCount: 1,
};

const savingWallet: WalletDetailView = {
  id: 'w-sav',
  name: 'Tiết kiệm',
  currency: 'VND',
  balance: 10_000_000,
  isDefault: false,
  kind: 'saving',
  startAmount: 10_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 10_000_000,
  icon: null,
  sortOrder: 3,
  archived: false,
  entryCount: 1,
};

function makeDeposit(over: Partial<TermDepositView> = {}): TermDepositView {
  return {
    id: 'd-1',
    walletId: 'w-sav',
    cashWalletId: 'w-bank',
    amount: 20_000_000,
    rateBps: 520,
    startDate: '2026-12-01',
    endDate: '2027-06-01',
    note: null,
    status: 'active',
    interest: 518_575,
    returnAmount: 20_518_575,
    depositTxId: 'tx-dep-1',
    principalTxId: null,
    interestTxId: null,
    closedAt: null,
    ...over,
  };
}

function renderSheet(
  deposit: TermDepositView,
  wallets: WalletDetailView[] = [bankWallet, momoWallet, archivedBankWallet, savingWallet],
  extra: Record<string, unknown> = {},
) {
  const onClose = vi.fn();
  const api = mockApi({
    'GET /api/me/personal/wallets': { wallets },
    ...extra,
  });
  const rendered = renderAt(
    <>
      <DepositSheet
        deposit={deposit}
        open={true}
        onClose={onClose}
        walletBalance={savingWallet.balance}
      />
      <UndoSnackbarHost />
    </>,
    { route: '/wallets/w-sav', path: '/wallets/:id' },
  );
  setLang('vi');
  return { ...rendered, ...api, onClose };
}

const returned = (over: Partial<TermDepositView> = {}) => makeDeposit({
  status: 'matured', startDate: '2026-06-02', endDate: '2026-12-09', returnedOn: '2026-12-09',
  interest: 518_575, returnAmount: 20_518_575, principalTxId: 'pr', interestTxId: 'int', ...over,
});

describe('DepositSheet — Giao dịch', () => {
  it('separates foreign interest from the original return', async () => {
    renderSheet(returned({ returnChanged: true, returnParts: {
      principal: { walletId: 'w-sav', date: '2026-12-09', currency: 'VND', amount: 20_000_000 },
      interest: { walletId: 'w-bank', date: '2026-12-08', currency: 'USD', amount: 518_575 },
    } }));
    await waitFor(() => expect(screen.getByTestId('deposit-tx-interest')).toHaveTextContent('Techcombank'));
    expect(screen.getByTestId('deposit-tx-interest')).not.toHaveTextContent('₫');
    expect(screen.getByTestId('deposit-tx-return')).not.toHaveTextContent('518.575');
  });

  it('lists the return and the first payment, each opening its detail', async () => {
    renderSheet(returned());
    const back = await screen.findByTestId('deposit-tx-return');
    expect(back.querySelector('[data-slot="item"]')).toBeTruthy();
    expect(back).toHaveTextContent('Tiết kiệm về ví');
    expect(back).toHaveTextContent('+20.000.000₫');
    expect(back).toHaveTextContent('+518.575₫ lãi');
    expect(back).toHaveAttribute('href', '/entries/pr');
    const first = screen.getByTestId('deposit-tx-opening');
    expect(first).toHaveTextContent('Gửi tiết kiệm');
    expect(first).toHaveTextContent('−20.000.000₫');
    await waitFor(() => expect(first).toHaveTextContent('Techcombank → Tiết kiệm'));
    expect(first).toHaveAttribute('href', '/entries/tx-dep-1');
  });

  it('lists only the first payment while the saving runs', async () => {
    renderSheet(makeDeposit());
    expect(await screen.findByTestId('deposit-tx-opening')).toBeInTheDocument();
    expect(screen.queryByTestId('deposit-tx-return')).toBeNull();
  });

  it('keeps a corrected interest until amount, rate or dates change, and says so before saving', async () => {
    const user = userEvent.setup();
    const corrected = returned({ interest: 600_000, returnAmount: 20_600_000 });
    const { calls } = renderSheet(corrected, undefined, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: corrected },
    });
    await user.click(await screen.findByTestId('deposit-edit'));
    expect(screen.getByTestId('deposit-interest-note')).toHaveTextContent('600.000₫');
    await user.type(screen.getByTestId('deposit-edit-note'), 'x');
    expect(screen.getByTestId('deposit-interest-note')).not.toHaveTextContent('tính lại');
    expect(screen.queryByTestId('deposit-impact')).toBeNull();
    fireEvent.change(screen.getByTestId('deposit-rate'), { target: { value: '6' } });
    // 20,000,000 at 6% for 190 days.
    expect(screen.getByTestId('deposit-interest-note')).toHaveTextContent('tính lại thành 624.658₫');
    await user.click(screen.getByTestId('deposit-edit-save'));
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toMatchObject({ expectedInterest: 600_000 }));
  });
});

it('says once why a return changed by hand locks the saving, naming the fields', async () => {
  const user = userEvent.setup();
  renderSheet(returned({ returnChanged: true }));
  await user.click(await screen.findByTestId('deposit-edit'));
  expect(screen.getAllByText(/Giao dịch về ví đã sửa hoặc xóa/)).toHaveLength(1);
  expect(screen.getByText(/Giao dịch về ví đã sửa hoặc xóa/)).toHaveTextContent('ví tiết kiệm, tiền gốc, lãi suất và ngày');
});

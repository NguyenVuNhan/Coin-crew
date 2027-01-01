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

describe('DepositSheet — Trả từ', () => {
  it('shows "Trả từ: Techcombank" in view mode, also for archived payers, and omits it when missing or null', async () => {
    renderSheet(makeDeposit({ cashWalletId: 'w-bank' }));
    const sheet = await screen.findByTestId('deposit-sheet');
    await waitFor(() => expect(sheet).toHaveTextContent('Trả từ'));
    expect(sheet).toHaveTextContent('Techcombank');
  });

  it('shows archived payer name in view and edit modes', async () => {
    const user = userEvent.setup();
    renderSheet(makeDeposit({ cashWalletId: 'w-old-bank' }));
    const sheet = await screen.findByTestId('deposit-sheet');
    await waitFor(() => expect(sheet).toHaveTextContent('VPBank cũ'));

    await user.click(screen.getByTestId('deposit-edit'));
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('VPBank cũ');
  });

  it('leaves Trả từ out when wallets are missing rather than showing an id', async () => {
    renderSheet(makeDeposit({ cashWalletId: 'w-bank' }), []);
    const sheet = await screen.findByTestId('deposit-sheet');
    expect(sheet).not.toHaveTextContent('w-bank');
    expect(sheet).not.toHaveTextContent('Trả từ');
  });

  it('sends cashWalletId on edit only when changed (null for own cash)', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({ cashWalletId: 'w-bank', amount: 20_000_000 });
    const { calls } = renderSheet(dep, undefined, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: dep },
    });

    await waitFor(() => expect(screen.getByTestId('deposit-sheet')).toHaveTextContent('Techcombank'));
    await user.click(screen.getByTestId('deposit-edit'));

    // Edit note without changing payer: PATCH must omit cashWalletId.
    await user.type(screen.getByTestId('deposit-edit-note'), 'Kỳ 1');
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1),
    );
    const firstBody = calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>;
    expect(firstBody).not.toHaveProperty('cashWalletId');
  });

  it('sends cashWalletId: null when switching from everyday payer to own cash', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({ cashWalletId: 'w-bank', amount: 8_000_000 });
    const { calls } = renderSheet(dep, undefined, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: { ...dep, cashWalletId: null } },
    });

    await waitFor(() => expect(screen.getByTestId('deposit-sheet')).toHaveTextContent('Techcombank'));
    await user.click(screen.getByTestId('deposit-edit'));
    await user.click(screen.getByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-own'));
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    const body = calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>;
    expect(body.cashWalletId).toBeNull();
  });

  it('checks edit balance matching server rules for same payer, another payer, and own cash after everyday payer', async () => {
    const user = userEvent.setup();
    // Deposit 20M paid from w-bank (10M available -> 30M max when unchanged payer).
    // w-momo has 5M available. w-sav has 10M available.
    renderSheet(makeDeposit({ cashWalletId: 'w-bank', amount: 20_000_000 }));
    await waitFor(() => expect(screen.getByTestId('deposit-sheet')).toHaveTextContent('Techcombank'));
    await user.click(screen.getByTestId('deposit-edit'));

    // 1) Same payer, unchanged amount: allowed.
    expect(screen.getByTestId('deposit-edit-save')).not.toBeDisabled();

    // 2) Same payer, 35M (> 10M + 20M = 30M): blocked with Techcombank's 30M.
    const amountInput = screen.getByTestId('deposit-edit-amount-input');
    fireEvent.change(amountInput, { target: { value: '35000000' } });
    expect(screen.getByTestId('deposit-edit-save')).toBeDisabled();
    expect(screen.getByText('Techcombank chỉ còn 30.000.000₫.')).toBeInTheDocument();

    // Even if end date is already ended, everyday payer still blocks.
    fireEvent.change(screen.getByTestId('deposit-start-date-input'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2026-06-01' } });
    expect(screen.getByTestId('deposit-edit-save')).toBeDisabled();

    // Restore future end date and 20M.
    fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2027-06-01' } });
    fireEvent.change(amountInput, { target: { value: '20000000' } });

    // 3) Another everyday payer (MoMo, 5M available): 20M blocked with MoMo's 5M.
    await user.click(screen.getByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-w-momo'));
    expect(screen.getByTestId('deposit-edit-save')).toBeDisabled();
    expect(screen.getByText('MoMo chỉ còn 5.000.000₫.')).toBeInTheDocument();

    // 4) Own cash after everyday payer (Tiết kiệm, 10M available without deposit's 20M): 20M blocked.
    await user.click(screen.getByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-own'));
    expect(screen.getByTestId('deposit-edit-save')).toBeDisabled();
    expect(screen.getByText('Ví chỉ còn 10.000.000₫.')).toBeInTheDocument();

    // Own cash skips check when ended already.
    fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2026-06-01' } });
    expect(screen.getByTestId('deposit-edit-save')).not.toBeDisabled();
  });

  it('never blocks same everyday payer when amount is unchanged even if availableMinor is 0', async () => {
    const user = userEvent.setup();
    const zeroBank: WalletDetailView = { ...bankWallet, balance: -5_000_000 };
    renderSheet(makeDeposit({ cashWalletId: 'w-bank', amount: 20_000_000 }), [
      zeroBank,
      savingWallet,
    ]);
    await waitFor(() => expect(screen.getByTestId('deposit-sheet')).toHaveTextContent('Techcombank'));
    await user.click(screen.getByTestId('deposit-edit'));

    // Amount unchanged (20M) -> still allowed.
    expect(screen.getByTestId('deposit-edit-save')).not.toBeDisabled();
  });

  it('resets picked payer when edit is cancelled', async () => {
    const user = userEvent.setup();
    renderSheet(makeDeposit({ cashWalletId: 'w-bank', amount: 20_000_000 }));
    await waitFor(() => expect(screen.getByTestId('deposit-sheet')).toHaveTextContent('Techcombank'));

    await user.click(screen.getByTestId('deposit-edit'));
    await user.click(screen.getByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-w-momo'));
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('MoMo');

    await user.click(screen.getByRole('button', { name: 'Hủy' }));
    await user.click(screen.getByTestId('deposit-edit'));
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Techcombank');
  });

  it('names the paying wallet in the delete dialog of an active deposit', async () => {
    const user = userEvent.setup();
    renderSheet(makeDeposit({ cashWalletId: 'w-bank', amount: 20_000_000 }));
    await waitFor(() => expect(screen.getByTestId('deposit-sheet')).toHaveTextContent('Techcombank'));

    await user.click(screen.getByTestId('deposit-delete'));
    expect(await screen.findByTestId('deposit-delete-body')).toHaveTextContent(
      'Khoản gửi và giao dịch gửi tiền sẽ bị xóa; 20.000.000₫ trả lại Techcombank.',
    );
  });
});

describe('DepositSheet — tags', () => {
  const patches = (calls: { method: string; body?: unknown }[]) =>
    calls.filter((c) => c.method === 'PATCH').map((c) => c.body as Record<string, unknown>);

  it('shows tags, and does not send them when only the note changes', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({ tags: ['Car'] });
    const { calls } = renderSheet(dep, undefined, {
      'GET /api/me/personal/tags': { tags: [] },
      'PATCH /api/me/personal/deposits/d-1': { deposit: dep },
    });

    expect(await screen.findByTestId('deposit-tags')).toHaveTextContent('#Car');
    await user.click(screen.getByTestId('deposit-edit'));
    expect(screen.getByTestId('tag-chip-Car')).toBeInTheDocument();
    await user.type(screen.getByTestId('deposit-edit-note'), 'ACB');
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(patches(calls)[0]).not.toHaveProperty('tags');
  });

  it('sends the new list when a tag is removed and another added', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({ tags: ['Car'] });
    const { calls } = renderSheet(dep, undefined, {
      'GET /api/me/personal/tags': { tags: [] },
      'PATCH /api/me/personal/deposits/d-1': { deposit: dep },
    });

    await screen.findByTestId('deposit-tags');
    await user.click(screen.getByTestId('deposit-edit'));
    await user.click(screen.getByRole('button', { name: /Car/ }));
    await user.type(screen.getByTestId('tag-input-field'), 'House{Enter}');
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(patches(calls)[0]).toMatchObject({ tags: ['House'] });
  });
});

it('prefills a completed deposit and reopens it with the resulting negative balance shown', async () => {
  const user = userEvent.setup();
  const dep = makeDeposit({
    status: 'matured', cashWalletId: null, endDate: '2026-12-11', note: 'Reserve',
    interest: 28_493, returnAmount: 20_028_493, principalTxId: 'pr', interestTxId: 'int',
  });
  const { calls } = renderSheet(dep, undefined, { 'PATCH /api/me/personal/deposits/d-1': { deposit: dep } });
  await user.click(await screen.findByTestId('deposit-edit'));
  expect(screen.getByTestId('deposit-edit-note')).toHaveValue('Reserve');
  expect(screen.getByTestId('deposit-end-date-input')).toHaveValue('2026-12-11');
  expect(screen.getByTestId('deposit-rate')).toHaveValue('5,2');
  expect(await screen.findByTestId('deposit-wallet')).toHaveTextContent('Tiết kiệm');
  fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2027-01-02' } });
  expect(screen.getByTestId('deposit-impact')).toHaveTextContent('10.028.493');
  await user.click(screen.getByTestId('deposit-edit-save'));
  await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toMatchObject({ endDate: '2027-01-02' }));
});

it('asks before a running deposit ends today in Vietnam', async () => {
  vi.setSystemTime(new Date('2026-12-10T17:01Z'));
  const user = userEvent.setup();
  const dep = makeDeposit({ endDate: '2027-06-02' });
  const { calls } = renderSheet(dep, undefined, { 'PATCH /api/me/personal/deposits/d-1': { deposit: dep } });
  await user.click(await screen.findByTestId('deposit-edit'));
  fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2026-12-11' } });
  await user.click(screen.getByTestId('deposit-edit-save'));
  expect(await screen.findByTestId('deposit-confirm-body')).toHaveTextContent('28.493₫');
  expect(calls.filter(c => c.method === 'PATCH')).toHaveLength(0);
  await user.click(screen.getByTestId('deposit-save-anyway'));
  await waitFor(() => expect(calls.filter(c => c.method === 'PATCH')).toHaveLength(1));
});

it('keeps unrelated fields editable when return amounts are protected', async () => {
  const user = userEvent.setup();
  renderSheet(makeDeposit({ status: 'matured', endDate: '2026-12-09', returnChanged: true }));
  await user.click(await screen.findByTestId('deposit-edit'));
  expect(screen.getByTestId('deposit-rate')).toBeDisabled();
  expect(screen.getByTestId('deposit-end-date')).toBeDisabled();
  expect(screen.getByTestId('deposit-edit-note')).toBeEnabled();
  expect(screen.getByTestId('deposit-edit-save')).toBeEnabled();
});

it('can correct the rate without erasing an annotated return and explains an unsafe zero rate', async () => {
  const user = userEvent.setup();
  renderSheet(makeDeposit({ status: 'matured', endDate: '2026-12-09', returnAnnotated: true }));
  await user.click(await screen.findByTestId('deposit-edit'));
  const rate = screen.getByTestId('deposit-rate');
  fireEvent.change(rate, { target: { value: '0' } });
  expect(screen.getByTestId('deposit-edit-save')).toBeDisabled();
  expect(screen.getByTestId('deposit-annotated-warning')).toBeVisible();
  fireEvent.change(rate, { target: { value: '6' } });
  expect(screen.getByTestId('deposit-edit-save')).toBeEnabled();
});

it('keeps amber for a balance that would go negative', async () => {
  const user = userEvent.setup();
  renderSheet(makeDeposit({
    status: 'matured', cashWalletId: null, startDate: '2026-06-02', endDate: '2026-12-09',
    principalTxId: 'pr', interestTxId: 'int',
  }));
  await user.click(await screen.findByTestId('deposit-edit'));
  await screen.findByTestId('deposit-wallet');
  fireEvent.change(screen.getByTestId('deposit-rate'), { target: { value: '5,3' } });
  expect(screen.getByTestId('deposit-impact')).not.toHaveClass('bg-warning-soft');
  fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2027-01-02' } });
  expect(screen.getByTestId('deposit-impact')).toHaveClass('bg-warning-soft');
});

it('does not fund a larger reopened deposit with the return it takes back', async () => {
  const user = userEvent.setup();
  renderSheet(makeDeposit({
    status: 'matured', cashWalletId: null, startDate: '2026-06-02', endDate: '2026-12-09',
    interest: 0, returnAmount: 20_000_000, rateBps: 0, principalTxId: 'pr',
  }));
  await user.click(await screen.findByTestId('deposit-edit'));
  await screen.findByTestId('deposit-wallet');
  fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2027-01-02' } });
  expect(screen.getByTestId('deposit-edit-save')).toBeEnabled();
  fireEvent.change(screen.getByTestId('deposit-edit-amount-input'), { target: { value: '20000001' } });
  expect(screen.getByTestId('deposit-edit-save')).toBeDisabled();
});

it('closes early on the Vietnam day, whatever the phone says', async () => {
  vi.stubEnv('TZ', 'America/New_York');
  onTestFinished(() => { vi.unstubAllEnvs(); });
  vi.setSystemTime(new Date('2026-12-10T17:30Z'));
  const user = userEvent.setup();
  renderSheet(makeDeposit({ endDate: '2027-06-02' }));
  await user.click(await screen.findByTestId('deposit-close-early'));
  expect(await screen.findByTestId('deposit-close-date')).toHaveValue('2026-12-11');
});

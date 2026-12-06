import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ContractLoanView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { hideUndo } from '../../components/UndoSnackbarHost';

function renderVi(route: string) {
  const res = renderAt(<App />, { route });
  act(() => {
    setLang('vi');
  });
  return res;
}

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

const meOn = {
  user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

function wallet(
  id: string,
  name: string,
  kind: WalletDetailView['kind'],
): WalletDetailView {
  return {
    id,
    name,
    currency: 'VND',
    balance: 10_000_000,
    isDefault: false,
    kind,
    startAmount: 10_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 10_000_000,
    icon: 'wallet',
    sortOrder: 0,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  };
}

const wallets: WalletDetailView[] = [
  wallet('w-bank', 'Ví ngân hàng', 'everyday'),
  wallet('w-save', 'Tiết kiệm nhà', 'saving'),
];

const loan: ContractLoanView = {
  id: 'loan-main',
  name: 'Vay mua nhà',
  lender: 'Techcombank',
  principal: 2_800_000_000,
  startDate: '2024-03-15',
  endDate: '2046-12-15',
  interest: { kind: 'yearly', mmdd: '12-25' },
  principalMode: 'equal',
  graceEnd: null,
  shortenOnPrepay: false,
  dayCount: 'skip_last',
  feeFreePerYear: 0,
  minPrepay: 0,
  minPrincipalPerYear: 120_000_000,
  paidBy: 'owner',
  fundWalletId: 'w-save',
  archivedAt: null,
  rates: [{ id: 'r-1', fromDate: '2024-03-15', partAMicro: 70_000, partBMicro: 25_000 }],
  fees: [],
  figures: [],
  state: {
    principalLeft: 2_600_000_000,
    interestAccrued: 0,
    interestOverdue: 0,
    lastInterestDate: '2025-12-25',
    nextInterestDate: '2026-12-25',
    nextInterestEstimate: 247_000_000,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  upcoming: [],
  schedule: [],
  payments: [],
  endLump: null,
};

function setup(opts?: { onCreate?: (b: unknown) => void; onUpdate?: (b: unknown) => void }) {
  return mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    'GET /api/me/personal/loans': () => Response.json({ loans: [loan] }),
    'GET /api/me/personal/loans/loan-main': () => Response.json({ loan }),
    'GET /api/me/personal/loans/planner': () =>
      Response.json({ incomeEstimate: { amount: 0, months: [] }, paydayDay: 1, loans: [] }),
    'GET /api/me/personal/loans/funds/w-save': () =>
      Response.json({ coverMonths: 12, stressMicro: 20_000, cover: 0, target: 0, have: 0, nextBill: null }),
    'GET /api/me/personal/tags': () => Response.json({ tags: [] }),
    'POST /api/me/personal/loans': (init?: RequestInit) => {
      opts?.onCreate?.(JSON.parse(String(init?.body ?? '{}')));
      return Response.json({ loan }, { status: 201 });
    },
    'PUT /api/me/personal/loans/loan-main': (init?: RequestInit) => {
      opts?.onUpdate?.(JSON.parse(String(init?.body ?? '{}')));
      return Response.json({ loan });
    },
  });
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByTestId('loan-form-name'), 'Vay mua nhà');
  const principalInput = within(screen.getByTestId('loan-form-principal')).getByRole('textbox');
  await user.type(principalInput, '1500000000');
  const startInput = screen.getByTestId('loan-form-start-date');
  await user.clear(startInput);
  await user.type(startInput, '2026-01-15');
  await user.type(screen.getByTestId('loan-form-end-date'), '2036-01-15');
  await user.type(screen.getByLabelText('Ngày trả lãi hằng tháng (1–31)'), '15');
  await user.type(screen.getByTestId('loan-form-rate-a'), '7.0');
  await user.type(screen.getByTestId('loan-form-rate-b'), '2.5');
}

describe('LoanFormScreen v4 (spec §18.5)', () => {
  it('principal mode is a dropdown, shorten and day count are gone, min principal per year is sent', async () => {
    const user = userEvent.setup();
    const created: unknown[] = [];
    setup({ onCreate: (b) => created.push(b) });
    renderVi('/loans/new');

    await fillRequired(user);

    const mode = screen.getByTestId('loan-form-principal-mode');
    expect(mode.tagName).toBe('SELECT');
    expect(screen.getByLabelText('Trả gốc')).toBe(mode);
    expect(screen.queryByRole('radiogroup', { name: 'Trả gốc' })).toBeNull();
    await user.selectOptions(mode, 'annuity');

    const minPrincipal = within(screen.getByTestId('loan-form-min-principal')).getByRole('textbox');
    expect(screen.getByText('Gốc tối thiểu mỗi năm')).toBeInTheDocument();
    await user.type(minPrincipal, '120000000');

    await user.click(screen.getByRole('button', { name: /Nâng cao/ }));
    expect(screen.queryByText('Rút ngắn thời hạn khi trả trước')).toBeNull();
    expect(screen.queryByText('Cách tính ngày')).toBeNull();
    expect(screen.queryByTestId('loan-day-count-group')).toBeNull();

    await user.click(screen.getByTestId('loan-form-save'));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({
      principalMode: 'annuity',
      minPrincipalPerYear: 120_000_000,
      shortenOnPrepay: true,
      dayCount: 'skip_first',
    });
  });

  it('edit hydrates the dropdown and the minimum, and keeps the stored shorten and day count', async () => {
    const user = userEvent.setup();
    const updated: unknown[] = [];
    setup({ onUpdate: (b) => updated.push(b) });
    renderVi('/loans/loan-main/edit');

    await waitFor(() => expect(screen.getByTestId('loan-form-name')).toHaveValue('Vay mua nhà'));
    expect(screen.getByTestId('loan-form-principal-mode')).toHaveValue('equal');
    const minInput = within(screen.getByTestId('loan-form-min-principal')).getByRole(
      'textbox',
    ) as HTMLInputElement;
    expect(minInput.value.replace(/\D/g, '')).toBe('120000000');

    await user.click(screen.getByTestId('loan-form-save'));
    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]).toMatchObject({
      principalMode: 'equal',
      minPrincipalPerYear: 120_000_000,
      shortenOnPrepay: false,
      dayCount: 'skip_last',
      fundWalletId: 'w-save',
    });
  });

  it('the fund picker lists only saving wallets', async () => {
    const user = userEvent.setup();
    setup();
    renderVi('/loans/new');

    await user.click(await screen.findByTestId('loan-form-fund-wallet'));
    const list = await screen.findByTestId('wallet-picker-list');
    expect(within(list).getByTestId('wallet-option-w-save')).toHaveTextContent('Tiết kiệm nhà');
    expect(within(list).queryByTestId('wallet-option-w-bank')).toBeNull();
    await user.click(within(list).getByTestId('wallet-option-w-save'));
    expect(screen.getByTestId('loan-form-fund-wallet')).toHaveTextContent('Tiết kiệm nhà');
  });

  it('"Tạo ví tiết kiệm" opens the wallet form with the saving kind picked', async () => {
    const user = userEvent.setup();
    setup();
    renderVi('/loans/new');

    const link = await screen.findByTestId('loan-form-create-saving-wallet');
    expect(link).toHaveTextContent('Tạo ví tiết kiệm');
    await user.click(link);
    const kind = await screen.findByTestId('wallet-form-kind-saving');
    expect(kind).toHaveAttribute('aria-pressed', 'true');
  });
});

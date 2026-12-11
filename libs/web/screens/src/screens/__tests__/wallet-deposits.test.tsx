import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  vnDate,
  type CategoryView,
  type EntryView,
  type TermDepositView,
  type WalletDetailView,
} from '@cc/core';
import { mockApi, renderAt } from '../../test/render';
import { App } from '../../App';
import { WalletScreen } from '../WalletScreen';
import { TransactionDetailContent } from '../TransactionDetail';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** VN-local today plus `n` days, as `YYYY-MM-DD`. */
function inDays(n: number): string {
  const today = vnDate(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function ddmmyyyy(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

function savingWallet(over: Partial<WalletDetailView> = {}): WalletDetailView {
  return {
    id: 'w-save',
    name: 'Quỹ nhà',
    currency: 'VND',
    balance: 20_000_000,
    isDefault: false,
    kind: 'saving',
    startAmount: 0,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'bg-avatar-2',
    sortOrder: 0,
    archived: false,
    entryCount: 0,
    savingGoal: null,
    ...over,
  };
}

function deposit(over: Partial<TermDepositView>): TermDepositView {
  return {
    id: 'd-1',
    walletId: 'w-save',
    amount: 50_000_000,
    rateBps: 520,
    startDate: '2026-06-11',
    endDate: inDays(9),
    note: null,
    status: 'active',
    interest: 1_296_438,
    returnAmount: 51_296_438,
    depositTxId: 'tx-dep-1',
    principalTxId: null,
    interestTxId: null,
    closedAt: null,
    ...over,
  };
}

const soon = deposit({ id: 'd-soon', endDate: inDays(9) });
const later = deposit({
  id: 'd-later',
  amount: 30_000_000,
  interest: 600_000,
  returnAmount: 30_600_000,
  startDate: '2026-12-01',
  endDate: inDays(120),
  depositTxId: 'tx-dep-2',
});

function renderWallet(deposits: TermDepositView[], extra: Record<string, unknown> = {}) {
  const api = mockApi({
    'GET /api/me/personal/wallets': { wallets: [savingWallet()] },
    'GET /api/me/personal/transactions': { rows: [], totals: [] },
    'GET /api/me/personal/loans': { loans: [] },
    'GET /api/me/personal/deposits': { deposits },
    'GET /api/me/notifications': { settings: { depositReminderDays: 5 } },
    ...extra,
  });
  renderAt(<WalletScreen />, { route: '/wallets/w-save', path: '/wallets/:id' });
  return api;
}

describe('WalletScreen — term deposits', () => {
  it('lists active deposits by end date with the locked line and days-left pill', async () => {
    // Out of order on purpose: the screen sorts by end date.
    renderWallet([later, soon]);

    const section = await screen.findByTestId('wallet-deposits');
    expect(section).toHaveTextContent('In deposits · 2');
    expect(screen.getByTestId('wallet-locked-line')).toHaveTextContent(
      '80.000.000₫ in deposits, not counted',
    );

    const rows = within(section).getAllByTestId(/^deposit-row-/);
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual([
      'deposit-row-d-soon',
      'deposit-row-d-later',
    ]);
    const first = rows[0]!;
    expect(first.tagName).toBe('BUTTON');
    expect(first).toHaveTextContent(`Ends ${ddmmyyyy(soon.endDate)}`);
    expect(first).toHaveTextContent('50.000.000₫');
    expect(first).toHaveTextContent('+1.296.438₫ interest');
    expect(first).toHaveTextContent('5.2%/year');
    const pill = within(first).getByTestId('deposit-days-left');
    expect(pill).toHaveTextContent('9 days left');
    // 9 days is outside the 5-day reminder window: neutral.
    expect(pill).toHaveClass('fsl-pill--neutral');
  });

  it('a deposit inside the reminder window gets the accent pill', async () => {
    renderWallet([deposit({ id: 'd-near', endDate: inDays(3) })]);
    const pill = await screen.findByTestId('deposit-days-left');
    expect(pill).toHaveTextContent('3 days left');
    expect(pill).toHaveClass('fsl-pill--accent');
  });

  it('no active deposits: no section and no locked line', async () => {
    renderWallet([]);
    await screen.findByTestId('wallet-quick-add');
    await waitFor(() => expect(screen.queryByTestId('wallet-deposits')).not.toBeInTheDocument());
    expect(screen.queryByTestId('wallet-locked-line')).not.toBeInTheDocument();
  });

  it('close early asks first, then posts to the close endpoint', async () => {
    const user = userEvent.setup();
    const { calls } = renderWallet([soon], {
      'POST /api/me/personal/deposits/d-soon/close': {
        deposit: { ...soon, status: 'closed_early' },
      },
    });

    await user.click(await screen.findByTestId('deposit-row-d-soon'));
    await user.click(await screen.findByTestId('deposit-close-early'));
    expect(
      await screen.findByText('The principal comes back today, with no interest.'),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.path.endsWith('/close'))).toBe(false);

    await user.click(screen.getByTestId('deposit-close-confirm'));
    await waitFor(() =>
      expect(
        calls.find(
          (c) => c.method === 'POST' && c.path === '/api/me/personal/deposits/d-soon/close',
        ),
      ).toBeTruthy(),
    );
  });

  it('delete asks first, then deletes the deposit', async () => {
    const user = userEvent.setup();
    const { calls } = renderWallet([soon], {
      'DELETE /api/me/personal/deposits/d-soon': null,
    });

    await user.click(await screen.findByTestId('deposit-row-d-soon'));
    await user.click(await screen.findByTestId('deposit-delete'));
    await user.click(await screen.findByTestId('deposit-delete-confirm'));
    await waitFor(() =>
      expect(
        calls.find((c) => c.method === 'DELETE' && c.path === '/api/me/personal/deposits/d-soon'),
      ).toBeTruthy(),
    );
  });

  it('edit saves the new rate through the deposit endpoint', async () => {
    const user = userEvent.setup();
    const { calls } = renderWallet([soon], {
      'PATCH /api/me/personal/deposits/d-soon': { deposit: { ...soon, rateBps: 600 } },
    });

    await user.click(await screen.findByTestId('deposit-row-d-soon'));
    await user.click(await screen.findByTestId('deposit-edit'));
    const rate = await screen.findByTestId('deposit-rate');
    await user.clear(rate);
    await user.type(rate, '6');
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => {
      const patch = calls.find(
        (c) => c.method === 'PATCH' && c.path === '/api/me/personal/deposits/d-soon',
      );
      expect(patch?.body).toMatchObject({
        amount: 50_000_000,
        rateBps: 600,
        startDate: soon.startDate,
        endDate: soon.endDate,
      });
    });
  });

  it('delete of an active deposit says the money goes back into the balance', async () => {
    const user = userEvent.setup();
    renderWallet([soon]);
    await user.click(await screen.findByTestId('deposit-row-d-soon'));
    await user.click(await screen.findByTestId('deposit-delete'));
    expect(await screen.findByTestId('deposit-delete-body')).toHaveTextContent(
      'The deposit and its deposit transaction will be deleted; 50.000.000₫ goes back into the wallet balance.',
    );
  });

  it('no active deposits: one row opens the new entry on this wallet', async () => {
    const user = userEvent.setup();
    renderWallet([]);
    const start = await screen.findByTestId('deposit-start-row');
    expect(start).toHaveTextContent('Open a term deposit');
    await user.click(start);
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/entries/new'),
    );
  });

  it('shows a skeleton while deposits load and a retry when they fail', async () => {
    const user = userEvent.setup();
    let fail = true;
    let release: () => void = () => {};
    const gate = new Promise<void>((res) => {
      release = res;
    });
    renderWallet([], {
      'GET /api/me/personal/deposits': async () => {
        await gate;
        if (fail) {
          fail = false;
          return Response.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 });
        }
        return Response.json({ deposits: [soon] });
      },
    });
    expect(await screen.findByTestId('wallet-deposits-loading')).toBeInTheDocument();
    release();
    const error = await screen.findByTestId('wallet-deposits-error');
    await user.click(within(error).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('deposit-row-d-soon')).toBeInTheDocument();
  });
});

describe('DepositSheet — finished deposits', () => {
  it('a matured deposit can be deleted, with its own confirm text', async () => {
    const user = userEvent.setup();
    const matured = deposit({
      id: 'd-old',
      status: 'matured',
      startDate: '2026-03-01',
      endDate: '2026-09-01',
      note: 'Quỹ du lịch',
      principalTxId: 'tx-prin-old',
      interestTxId: 'tx-int-old',
    });
    const { calls } = mockApi({
      'GET /api/me/personal/deposits': { deposits: [matured] },
      'DELETE /api/me/personal/deposits/d-old': null,
    });
    renderAt(
      <TransactionDetailContent
        entry={entry({ id: 'tx-prin-old', type: 'income', categoryId: 'cat-dep-ret' })}
        wallets={[savingWallet()]}
        categories={depositCats}
        onDone={() => {}}
      />,
    );
    await user.click(await screen.findByTestId('deposit-row-d-old'));
    expect(await screen.findByTestId('deposit-note')).toHaveTextContent('Quỹ du lịch');
    expect(screen.getByText('Interest')).toBeInTheDocument();
    await user.click(screen.getByTestId('deposit-delete'));
    expect(await screen.findByTestId('deposit-delete-body')).toHaveTextContent(
      'The deposit and its deposit, return and interest transactions will be deleted.',
    );
    await user.click(screen.getByTestId('deposit-delete-confirm'));
    await waitFor(() =>
      expect(
        calls.find((c) => c.method === 'DELETE' && c.path === '/api/me/personal/deposits/d-old'),
      ).toBeTruthy(),
    );
  });
});

const depositCats: CategoryView[] = [
  {
    id: 'cat-dep',
    type: 'expense',
    name: 'Gửi tiết kiệm có kỳ hạn',
    icon: 'piggy-bank',
    parentId: null,
    sortOrder: 0,
    hidden: false,
    systemKey: 'term-deposit',
  },
  {
    id: 'cat-dep-ret',
    type: 'income',
    name: 'Tiết kiệm đáo hạn',
    icon: 'piggy-bank',
    parentId: null,
    sortOrder: 1,
    hidden: false,
    systemKey: 'term-deposit-return',
  },
];

function entry(over: Partial<EntryView>): EntryView {
  return {
    id: 'tx-dep-1',
    walletId: 'w-save',
    type: 'expense',
    amount: 50_000_000,
    currency: 'VND',
    categoryId: null,
    transferId: null,
    counterpartWalletId: null,
    date: '2026-06-11',
    time: null,
    note: null,
    tags: [],
    excludeFromReports: true,
    source: 'manual',
    beforeStart: false,
    createdAt: '2026-06-11T00:00:00Z',
    ...over,
  };
}

describe('TransactionDetail — rows linked to a deposit', () => {
  it('a deposit row has no edit/delete and opens the deposit sheet', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'GET /api/me/personal/deposits': { deposits: [soon] },
    });
    renderAt(
      <TransactionDetailContent
        entry={entry({ id: 'tx-dep-1', categoryId: 'cat-dep' })}
        wallets={[savingWallet()]}
        categories={depositCats}
        onDone={() => {}}
      />,
    );

    const link = await screen.findByTestId('deposit-row-d-soon');
    expect(screen.queryByTestId('tx-detail-delete')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tx-detail-edit')).not.toBeInTheDocument();
    // Linked rows look up past deposits too.
    expect(
      calls.some((c) => c.path === '/api/me/personal/deposits'),
    ).toBe(true);

    await user.click(link);
    expect(await screen.findByTestId('deposit-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('deposit-close-early')).toBeInTheDocument();
  });

  it('the principal row of a matured deposit opens its details with Delete only', async () => {
    const user = userEvent.setup();
    const matured = deposit({
      id: 'd-old',
      status: 'matured',
      startDate: '2026-03-01',
      endDate: '2026-09-01',
      depositTxId: 'tx-dep-old',
      principalTxId: 'tx-prin-old',
      interestTxId: 'tx-int-old',
    });
    mockApi({
      'GET /api/me/personal/deposits': (_init: RequestInit | undefined, url: string) =>
        Response.json({ deposits: url.includes('status=all') ? [matured] : [] }),
    });
    renderAt(
      <TransactionDetailContent
        entry={entry({
          id: 'tx-prin-old',
          type: 'income',
          date: '2026-09-01',
          categoryId: 'cat-dep-ret',
        })}
        wallets={[savingWallet()]}
        categories={depositCats}
        onDone={() => {}}
      />,
    );

    await user.click(await screen.findByTestId('deposit-row-d-old'));
    expect(await screen.findByTestId('deposit-sheet')).toBeInTheDocument();
    expect(screen.queryByTestId('deposit-edit')).not.toBeInTheDocument();
    expect(screen.queryByTestId('deposit-close-early')).not.toBeInTheDocument();
    expect(screen.getByTestId('deposit-delete')).toBeInTheDocument();
    expect(screen.getByTestId('deposit-status')).toHaveTextContent('Back in the wallet 01/09');
  });

  it('an excluded row in another category never looks up deposits', async () => {
    const { calls } = mockApi({ 'GET /api/me/personal/deposits': { deposits: [soon] } });
    renderAt(
      <TransactionDetailContent
        entry={entry({ id: 'tx-dep-1', categoryId: 'cat-other' })}
        wallets={[savingWallet()]}
        categories={[...depositCats, { ...depositCats[0]!, id: 'cat-other', systemKey: 'food' }]}
        onDone={() => {}}
      />,
    );
    expect(await screen.findByTestId('tx-detail-delete')).toBeEnabled();
    expect(calls.some((c) => c.path === '/api/me/personal/deposits')).toBe(false);
  });

  it('an ordinary row keeps edit and delete', async () => {
    mockApi({ 'GET /api/me/personal/deposits': { deposits: [soon] } });
    renderAt(
      <TransactionDetailContent
        entry={entry({ id: 'tx-other', excludeFromReports: false })}
        wallets={[savingWallet()]}
        categories={[]}
        onDone={() => {}}
      />,
    );
    expect(await screen.findByTestId('tx-detail-delete')).toBeInTheDocument();
    expect(screen.queryByTestId(/^deposit-row-/)).not.toBeInTheDocument();
  });
});

describe('Overview — locked line', () => {
  const me = {
    user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
    signIn: { zalo: true },
    mergeRequests: { incoming: [], outgoing: [] },
    personalArea: true,
  };

  function mockBook(deposits: TermDepositView[]) {
    mockApi({
      'GET /api/me': me,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/people/summary': { people: [], incomplete: false },
      'GET /api/me/personal/wallets': { wallets: [savingWallet()] },
      'GET /api/me/personal/transactions': { rows: [], totals: [] },
      'GET /api/me/personal/deposits': { deposits },
    });
  }

  it('shows the total in active deposits under Total', async () => {
    mockBook([soon, later]);
    renderAt(<App />, { route: '/trips' });
    const total = await screen.findByTestId('book-total');
    await waitFor(() =>
      expect(within(total).getByTestId('book-locked-line')).toHaveTextContent(
        '+ 80.000.000₫ in term deposits',
      ),
    );
  });

  it('no active deposits: no locked line', async () => {
    mockBook([]);
    renderAt(<App />, { route: '/trips' });
    const total = await screen.findByTestId('book-total');
    expect(within(total).queryByTestId('book-locked-line')).not.toBeInTheDocument();
  });
});

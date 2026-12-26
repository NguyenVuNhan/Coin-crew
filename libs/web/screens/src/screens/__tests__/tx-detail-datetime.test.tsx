import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AssetView, CategoryView, EntryInput, EntryView, WalletDetailView } from '@cc/core';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { TransactionDetailContent } from '../TransactionDetail';

function renderVi(route: string) {
  renderAt(<App />, { route });
  act(() => setLang('vi'));
}

beforeEach(() => {
  localStorage.clear();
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

const wallets: WalletDetailView[] = [
  {
    id: 'w-bank',
    name: 'Ví ngân hàng',
    currency: 'VND',
    balance: 20_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 20_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'bank',
    sortOrder: 0,
    archived: false,
    entryCount: 5,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  { id: 'cat-food', parentId: null, type: 'expense', name: 'Ăn uống', icon: 'utensils', hidden: false, sortOrder: 0 },
];

const btcAsset: AssetView = {
  id: 'asset-btc',
  name: 'Bitcoin',
  unit: 'BTC',
  groupName: 'Crypto',
  decimals: 4,
  icon: 'crypto:btc',
  hidden: false,
  sortOrder: 0,
  entryCount: 1,
};

const baseEntry: EntryView = {
  id: 'tx-dt-1',
  walletId: 'w-bank',
  type: 'expense',
  amount: 150_000,
  currency: 'VND',
  categoryId: 'cat-food',
  assetId: null,
  quantity: null,
  transferId: null,
  counterpartWalletId: null,
  date: '2026-11-16',
  time: '12:30',
  note: 'Bữa trưa',
  tags: ['an'],
  excludeFromReports: false,
  source: 'manual',
  beforeStart: false,
  createdAt: '2026-11-16T05:30:00.000Z',
};

describe('TransactionDetail datetime editing', () => {
  it('opens picker directly and updates date and time for a standard entry', async () => {
    const patches: Array<Extract<EntryInput, { type: 'expense' | 'income' }>> = [];

    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/transactions': {
        rows: [{ kind: 'entry', entry: baseEntry }],
        totals: [],
      },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': { categories, recentIds: ['cat-food'] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/recurring/rules': { rules: [] },
      'PATCH /api/me/personal/transactions/tx-dt-1': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body)) as Extract<
          EntryInput,
          { type: 'expense' | 'income' }
        >;
        patches.push(body);
        return Response.json({
          entries: [{ ...baseEntry, date: body.date, time: body.time ?? null }],
        });
      },
    });

    renderVi('/entries/tx-dt-1');

    const row = await screen.findByTestId('entry-row-field-datetime');
    expect(row).toHaveTextContent('16/11/2026 · 12:30');

    await userEvent.click(row);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByText('10', { selector: '[role="gridcell"]' }));
    fireEvent.click(screen.getByRole('button', { name: /^Xong/ }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]!.date).toBe('2026-11-10');
    expect(patches[0]!.time).toBe('12:30');
    expect(row).toHaveTextContent('10/11/2026 · 12:30');

    await userEvent.click(row);
    fireEvent.change(screen.getByRole('textbox', { name: 'Giờ' }), {
      target: { value: '18:45' },
    });
    expect(patches).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Xong/ }));
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]!.date).toBe('2026-11-10');
    expect(patches[1]!.time).toBe('18:45');
    expect(row).toHaveTextContent('10/11/2026 · 18:45');
  });

  it('returns to the details sheet without saving a timeAuto-only change, then allows adding a time', async () => {
    let patchedBody: Extract<EntryInput, { type: 'expense' | 'income' }> | null = null;
    const noTimeEntry: EntryView = { ...baseEntry, id: 'tx-dt-null', time: null };

    mockApi({
      'PATCH /api/me/personal/transactions/tx-dt-null': (init: RequestInit | undefined) => {
        patchedBody = JSON.parse(String(init?.body)) as Extract<
          EntryInput,
          { type: 'expense' | 'income' }
        >;
        return Response.json({
          entries: [{ ...noTimeEntry, date: patchedBody.date, time: patchedBody.time ?? null }],
        });
      },
    });

    renderAt(
      <Sheet open title="Chi tiết" onClose={vi.fn()}>
        <TransactionDetailContent
          entry={noTimeEntry}
          wallets={wallets}
          categories={categories}
          onDone={vi.fn()}
        />
      </Sheet>,
    );
    act(() => setLang('vi'));

    const row = screen.getByTestId('entry-row-field-datetime');
    expect(row).toHaveTextContent('16/11/2026');

    await userEvent.click(row);
    expect(screen.getByRole('textbox', { name: 'Giờ' })).toHaveValue('');
    fireEvent.click(screen.getByRole('radio', { name: 'Không ghi giờ' }));
    fireEvent.click(screen.getByRole('button', { name: /^Xong/ }));
    expect(screen.getByRole('dialog', { name: 'Chi tiết' })).toBeInTheDocument();
    expect(patchedBody).toBeNull();

    await userEvent.click(row);
    fireEvent.change(screen.getByRole('textbox', { name: 'Giờ' }), {
      target: { value: '09:15' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Xong/ }));

    await waitFor(() => expect(patchedBody).not.toBeNull());
    expect(patchedBody!.date).toBe('2026-11-16');
    expect(patchedBody!.time).toBe('09:15');
  });

  it('allows editing datetime on trade entries', async () => {
    let patchedBody: Extract<EntryInput, { type: 'buy' | 'sell' }> | null = null;
    const tradeEntry: EntryView = {
      ...baseEntry,
      id: 'tx-trade-1',
      type: 'buy',
      categoryId: null,
      assetId: 'asset-btc',
      quantity: 100,
      amount: 20_000_000,
    };

    mockApi({
      'PATCH /api/me/personal/transactions/tx-trade-1': (init: RequestInit | undefined) => {
        patchedBody = JSON.parse(String(init?.body)) as Extract<
          EntryInput,
          { type: 'buy' | 'sell' }
        >;
        return Response.json({
          entries: [{ ...tradeEntry, date: patchedBody.date, time: patchedBody.time ?? null }],
        });
      },
    });

    renderAt(
      <TransactionDetailContent
        entry={tradeEntry}
        wallets={wallets}
        categories={categories}
        assets={[btcAsset]}
        onDone={vi.fn()}
      />,
    );
    act(() => setLang('vi'));

    const row = screen.getByTestId('entry-row-field-datetime');
    await userEvent.click(row);
    fireEvent.click(screen.getByText('12', { selector: '[role="gridcell"]' }));
    fireEvent.click(screen.getByRole('button', { name: /^Xong/ }));

    await waitFor(() => expect(patchedBody).not.toBeNull());
    expect(patchedBody!.type).toBe('buy');
    expect(patchedBody!.date).toBe('2026-11-12');
    expect(patchedBody!.time).toBe('12:30');
  });
});

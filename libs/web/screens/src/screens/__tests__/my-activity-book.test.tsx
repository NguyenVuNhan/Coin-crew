import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, Route, Routes } from 'react-router';
import type { BookActivityItem, MyActivityPage } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { renderAt, mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { MyActivity } from '../MyActivity';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

const ME_BOOK_ON = {
  user: {
    id: 'u-me',
    name: 'Me',
    email: 'me@example.com',
    consentAt: '2026-10-12T00:00:00.000Z',
    providers: ['google'],
  },
  signIn: { zalo: false },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

const ME_BOOK_OFF = {
  user: {
    id: 'u-me',
    name: 'Me',
    email: 'me@example.com',
    consentAt: '2026-10-12T00:00:00.000Z',
    providers: ['google'],
  },
  signIn: { zalo: false },
  mergeRequests: { incoming: [], outgoing: [] },
};

const baseEntry = {
  type: 'expense' as const,
  amount: 55000,
  currency: 'VND' as const,
  note: 'Cà phê',
  date: '2026-12-23',
  time: '09:00',
  walletName: 'Tiền mặt',
  counterpartWalletName: null,
  categoryName: 'Ăn uống',
  tags: [],
  assetName: null,
  quantity: null,
};

/** Like renderAt, but exposes search params so filter URL assertions work in-process. */
function renderWithSearch(route = '/activity') {
  setLang('vi');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  function SearchProbe() {
    const location = useLocation();
    return <div data-testid="search-probe">{location.pathname}{location.search}</div>;
  }
  const router = createMemoryRouter([{
    path: '*',
    element: (
      <NavHistoryProvider>
        <Routes>
          <Route path="*" element={<MyActivity />} />
        </Routes>
        <SearchProbe />
      </NavHistoryProvider>
    ),
  }], { initialEntries: [route] });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

describe('MyActivity (Book)', () => {
  it('shows filter chips and refetches with the chosen filter', async () => {
    mockMedia({ wide: false });
    const api = mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [], next: null } satisfies MyActivityPage,
    });

    renderWithSearch('/activity');

    const bookChip = await screen.findByTestId('activity-filter-book');
    expect(screen.getByTestId('activity-filter-all')).toBeInTheDocument();
    expect(screen.getByTestId('activity-filter-group')).toBeInTheDocument();
    expect(screen.getByTestId('activity-filter-mine')).toBeInTheDocument();

    await userEvent.click(bookChip);

    expect(screen.getByTestId('search-probe')).toHaveTextContent('/activity?filter=book');
    expect(
      api.fetchMock.mock.calls.some(([input]) => String(input).includes('filter=book')),
    ).toBe(true);
  });

  it('hides chips when the Book is off', async () => {
    mockMedia({ wide: false });
    mockApi({
      'GET /api/me': ME_BOOK_OFF,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [], next: null } satisfies MyActivityPage,
    });

    renderAt(<MyActivity />, { route: '/activity' });
    await screen.findByText(/Nothing has happened yet/i);

    expect(screen.queryByTestId('activity-filter-all')).not.toBeInTheDocument();
    expect(screen.queryByTestId('activity-filter-book')).not.toBeInTheDocument();
  });

  it('renders an edit row with its changes', async () => {
    mockMedia({ wide: false });
    const editItem: BookActivityItem = {
      id: 'b-edit',
      kind: 'book',
      action: 'entry_edited',
      origin: 'manual',
      transactionId: 'tx-1',
      batchRef: null,
      details: {
        entry: { ...baseEntry, amount: 50000 },
        changes: [
          { field: 'amount', from: '55.000₫', to: '50.000₫' },
        ],
      },
      deviceShort: null,
      createdAt: '2026-12-23T09:05:00.000Z',
      exists: true,
    };

    mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [editItem], next: null } satisfies MyActivityPage,
    });

    renderWithSearch('/activity');

    const change = await screen.findByText(/Số tiền/);
    const changeRow = change.closest('.fsl-activity__change')!;
    expect(changeRow.querySelector('s')?.textContent).toBe('55.000₫');
    expect(changeRow.textContent).toContain('50.000₫');
  });

  it('a deleted row is not a link and shows Đã xóa', async () => {
    mockMedia({ wide: false });
    const deletedItem: BookActivityItem = {
      id: 'b-del',
      kind: 'book',
      action: 'entry_deleted',
      origin: 'manual',
      transactionId: 'tx-del',
      batchRef: null,
      details: { entry: baseEntry },
      deviceShort: null,
      createdAt: '2026-12-23T09:10:00.000Z',
      exists: false,
    };

    mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [deletedItem], next: null } satisfies MyActivityPage,
    });

    renderWithSearch('/activity');

    const line = await screen.findByText(/Cà phê/);
    const row = line.closest('.fsl-activity__row')!;
    expect(row.querySelector('a')).toBeNull();
    expect(within(row as HTMLElement).getByText('Đã xóa')).toBeInTheDocument();
  });

  it('an add row links to its entry only when it still exists', async () => {
    mockMedia({ wide: false });
    const liveItem: BookActivityItem = {
      id: 'b-add-live',
      kind: 'book',
      action: 'entry_added',
      origin: 'manual',
      transactionId: 'tx-live',
      batchRef: null,
      details: { entry: { ...baseEntry, note: 'Phở sáng' } },
      deviceShort: null,
      createdAt: '2026-12-23T09:20:00.000Z',
      exists: true,
    };
    const goneItem: BookActivityItem = {
      id: 'b-add-gone',
      kind: 'book',
      action: 'entry_added',
      origin: 'manual',
      transactionId: 'tx-gone',
      batchRef: null,
      details: { entry: { ...baseEntry, note: 'Bún bò' } },
      deviceShort: null,
      createdAt: '2026-12-23T09:15:00.000Z',
      exists: false,
    };

    mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [liveItem, goneItem], next: null } satisfies MyActivityPage,
    });

    renderWithSearch('/activity');

    const liveLine = await screen.findByText(/Phở sáng/);
    const liveLink = liveLine.closest('a');
    expect(liveLink).not.toBeNull();
    expect(liveLink).toHaveAttribute('href', '/entries/tx-live');

    const goneLine = screen.getByText(/Bún bò/);
    expect(goneLine.closest('a')).toBeNull();
  });

  it('a batch row expands to show its entries', async () => {
    mockMedia({ wide: false });
    const batchItem: BookActivityItem = {
      id: 'b-import',
      kind: 'book',
      action: 'batch_added',
      origin: 'import',
      transactionId: null,
      batchRef: 'import:imp-1',
      details: {
        batch: {
          count: 4,
          totals: [{ currency: 'VND', amount: 250000 }],
          preview: [
            { transactionId: 'tx-p1', note: 'Grab sáng', amount: 50000, currency: 'VND' },
            { transactionId: 'tx-p2', note: 'Cơm trưa', amount: 60000, currency: 'VND' },
            { transactionId: 'tx-p3', note: 'Trà chiều', amount: 40000, currency: 'VND' },
            { transactionId: 'tx-p4', note: 'Ăn tối', amount: 100000, currency: 'VND' },
          ],
          label: 'sao-ke.xlsx',
        },
      },
      deviceShort: null,
      createdAt: '2026-12-23T09:30:00.000Z',
      exists: false,
    };

    mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [batchItem], next: null } satisfies MyActivityPage,
    });

    renderWithSearch('/activity');

    const line = await screen.findByText(/Bạn đã nhập 4 mục/);
    const row = line.closest('.fsl-activity__row') as HTMLElement;
    const expandBtn = within(row).getByRole('button', { expanded: false });
    expect(screen.queryByText('Grab sáng')).not.toBeInTheDocument();

    await userEvent.click(expandBtn);

    expect(expandBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Grab sáng')).toBeInTheDocument();
    expect(screen.getByText('Cơm trưa')).toBeInTheDocument();
    expect(screen.getByText('Trà chiều')).toBeInTheDocument();
    expect(screen.queryByText('Ăn tối')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /4/ })).toHaveAttribute('href', '/transactions');
  });

  it('an automatic row shows Tự động', async () => {
    mockMedia({ wide: false });
    const autoItem: BookActivityItem = {
      id: 'b-auto',
      kind: 'book',
      action: 'entry_auto_added',
      origin: 'recurring',
      transactionId: 'tx-auto',
      batchRef: null,
      details: { entry: { ...baseEntry, note: 'Tiền nhà' } },
      deviceShort: null,
      createdAt: '2026-12-23T08:00:00.000Z',
      exists: true,
    };

    mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [autoItem], next: null } satisfies MyActivityPage,
    });

    renderWithSearch('/activity');

    const line = await screen.findByText(/Tiền nhà/);
    const row = line.closest('.fsl-activity__row')!;
    expect(within(row as HTMLElement).getByText('Tự động')).toBeInTheDocument();
  });

  it('shows the Book empty line under the Book filter', async () => {
    mockMedia({ wide: false });
    mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [], next: null } satisfies MyActivityPage,
    });

    renderWithSearch('/activity?filter=book');

    expect(
      await screen.findByText('Những gì bạn thêm, sửa hay xóa trong Sổ chi tiêu từ nay sẽ hiện ở đây.'),
    ).toBeInTheDocument();
  });

  it('does not show a device code on Book rows', async () => {
    mockMedia({ wide: false });
    const itemWithDevice: BookActivityItem = {
      id: 'b-device',
      kind: 'book',
      action: 'entry_added',
      origin: 'manual',
      transactionId: 'tx-dev',
      batchRef: null,
      details: { entry: { ...baseEntry, note: 'Trà sữa' } },
      deviceShort: 'abc123',
      createdAt: '2026-12-23T09:00:00.000Z',
      exists: true,
    };

    mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [itemWithDevice], next: null } satisfies MyActivityPage,
    });

    renderWithSearch('/activity');

    const line = await screen.findByText(/Trà sữa/);
    const row = line.closest('.fsl-activity__row')!;
    expect(row.textContent).not.toContain('abc123');
    expect(row.querySelector('.fsl-activity__device')).toBeNull();
  });

  it('shows a trailing chevron only on link rows', async () => {
    mockMedia({ wide: false });
    const liveItem: BookActivityItem = {
      id: 'b-chev-live',
      kind: 'book',
      action: 'entry_added',
      origin: 'manual',
      transactionId: 'tx-live',
      batchRef: null,
      details: { entry: { ...baseEntry, note: 'Phở bò' } },
      deviceShort: null,
      createdAt: '2026-12-23T09:20:00.000Z',
      exists: true,
    };
    const deletedItem: BookActivityItem = {
      id: 'b-chev-del',
      kind: 'book',
      action: 'entry_deleted',
      origin: 'manual',
      transactionId: 'tx-del',
      batchRef: null,
      details: { entry: { ...baseEntry, note: 'Bún riêu' } },
      deviceShort: null,
      createdAt: '2026-12-23T09:10:00.000Z',
      exists: false,
    };

    mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': { items: [liveItem, deletedItem], next: null } satisfies MyActivityPage,
    });

    renderWithSearch('/activity');

    const liveRow = (await screen.findByText(/Phở bò/)).closest('.fsl-activity__row')!;
    const delRow = screen.getByText(/Bún riêu/).closest('.fsl-activity__row')!;

    expect(liveRow.querySelector('svg.lucide-chevron-right')).not.toBeNull();
    expect(delRow.querySelector('svg.lucide-chevron-right')).toBeNull();
  });

  it('keeps loaded items visible when loading the next page fails', async () => {
    mockMedia({ wide: false });
    const page1Item: BookActivityItem = {
      id: 'b-p1',
      kind: 'book',
      action: 'entry_added',
      origin: 'manual',
      transactionId: 'tx-p1',
      batchRef: null,
      details: { entry: { ...baseEntry, note: 'Cà phê sáng' } },
      deviceShort: null,
      createdAt: '2026-12-23T09:00:00.000Z',
      exists: true,
    };

    let page2Attempts = 0;
    mockApi({
      'GET /api/me': ME_BOOK_ON,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/activity': (_init: RequestInit | undefined, url: string) => {
        if (url.includes('before=c1')) {
          page2Attempts += 1;
          return Response.json({ error: 'Boom' }, { status: 500 });
        }
        return Response.json({
          items: [page1Item],
          next: 'c1',
        } satisfies MyActivityPage);
      },
    });

    renderWithSearch('/activity');

    expect(await screen.findByText(/Cà phê sáng/)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('activity-load-more'));

    const alert = await screen.findByRole('alert');
    expect(alert).toBeInTheDocument();
    expect(screen.getByText(/Cà phê sáng/)).toBeInTheDocument();
    expect(page2Attempts).toBe(1);

    await userEvent.click(within(alert).getByRole('button'));
    expect(page2Attempts).toBe(2);
  });
});

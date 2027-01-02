import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, CategoryView, EntryView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { pickEntryDate } from '../../test/pickEntryDate';
import { finishAmount } from '../../test/entry';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { EntryPage } from '../EntryPage';
import { getHeldDateTime, releaseHeldDateTime } from '../entry/heldDate';

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
  mockMedia();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 17, 8, 20));
});

afterEach(() => {
  vi.useRealTimers();
  releaseHeldDateTime();
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

const vndCash: WalletDetailView = {
  id: 'w-vnd',
  name: 'Tiền mặt',
  currency: 'VND',
  balance: 1_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 1_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 1_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

const foodCat: CategoryView = {
  id: 'cat-food',
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat],
  recentIds: ['cat-food'],
};

function makeEntry(overrides: Partial<EntryView> = {}): EntryView {
  return {
    id: 'e-created-1',
    type: 'expense',
    walletId: 'w-vnd',
    currency: 'VND',
    amount: 85_000,
    categoryId: 'cat-food',
    date: '2026-11-17',
    time: '09:00',
    note: null,
    tags: [],
    excludeFromReports: false,
    transferId: null,
    counterpartWalletId: null,
    source: 'manual',
    beforeStart: false,
    createdAt: '2026-11-17T02:00:00Z',
    ...overrides,
  };
}

function setupApi() {
  return mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets: [vndCash] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/inbox': {
      days: [{ date: '2026-11-16', items: [{
        id: 'capture', kind: 'capture', status: 'waiting', dueOn: '2026-11-16',
        capture: { draft: { ...makeEntry(), occurredAt: null }, flags: [], meta: { source: 'VCB' } },
      }] }],
      notPayment: [], dismissed: [],
    },
    'GET /api/me/personal/planned': { items: [{
      id: 'plan', kind: 'recurring_occurrence', status: 'waiting', dueOn: '2026-11-16',
      draft: makeEntry(),
    }] },
    'PATCH /api/me/personal/transactions/e-created-1': { entries: [makeEntry({ time: null })] },
    'GET /api/me/personal/assets': { assets: [] },
  });
}

function renderEntryPage(route = '/entries/new?type=expense', state?: unknown) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const [pathname, search = ''] = route.split('?');
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={['/trips', { pathname, search: search ? `?${search}` : '', state }]}
          initialIndex={1}
        >
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/entries/:id/edit" element={<EntryPage />} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

describe('EntryPage optional time', () => {
  it.each(['expense', 'income'])('prefills a manual picture %s without holding its time for later entries', async (type) => {
    setupApi();
    renderEntryPage(`/entries/new?type=${type}`, {
      fromPicture: true,
      pictureTime: '10:50',
      addCarry: { date: '2026-11-16', amountText: '45600', currency: null, note: '' },
    });
    await waitFor(() => expect(screen.getByTestId('amount-display')).toHaveTextContent('45.600'));
    await finishAmount(userEvent.setup(), '');
    expect(screen.getByTestId('entry-date-value')).toHaveTextContent('Hôm qua · 10:50');
    expect(getHeldDateTime()).toBeNull();
  });

  it('holds yesterday without the automatic clock time', async () => {
    setupApi();
    renderEntryPage();
    await finishAmount(userEvent.setup(), '50000');
    pickEntryDate('2026-11-16');
    expect(getHeldDateTime()).toBe('2026-11-16');
    expect(screen.getByTestId('entry-date-value')).toHaveAccessibleName('Ngày: Hôm qua');
  });

  it('keeps a chosen time through a change of day and a new entry', async () => {
    setupApi();
    const first = renderEntryPage();
    await finishAmount(userEvent.setup(), '50000');
    pickEntryDate('2026-11-16', '12:00');
    pickEntryDate('2026-11-15');
    expect(getHeldDateTime()).toBe('2026-11-15T12:00');
    first.unmount();
    renderEntryPage();
    await finishAmount(userEvent.setup(), '50000');
    pickEntryDate('2026-11-17');
    expect(screen.getByTestId('entry-date-value')).toHaveTextContent('Hôm nay · 12:00');
  });

  it('saves an untimed edit moved to today without inventing midnight', async () => {
    const { calls } = setupApi();
    renderEntryPage('/entries/e-created-1/edit', { entry: makeEntry({ date: '2026-11-16', time: null }) });
    await screen.findByTestId('entry-date-value');
    pickEntryDate('2026-11-17');
    await userEvent.setup().click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body)
      .toMatchObject({ date: '2026-11-17', time: null }));
  });

  it('keeps a bank message without a timestamp untimed even on moving to today', async () => {
    setupApi();
    renderEntryPage('/entries/new?planned=capture');
    expect(await screen.findByTestId('entry-date-value')).toHaveAccessibleName('Ngày: Hôm qua');
    pickEntryDate('2026-11-17');
    expect(screen.getByTestId('entry-date-value')).toHaveAccessibleName('Ngày: Hôm nay');
  });

  it.each(['planned=plan', 'date=2026-11-16'])('starts %s without a time', async query => {
    setupApi();
    renderEntryPage('/entries/new?type=expense&' + query);
    if (query.startsWith('date=')) await finishAmount(userEvent.setup(), '50000');
    expect(await screen.findByTestId('entry-date-value')).toHaveAccessibleName('Ngày: Hôm qua');
  });

  it.each([true, false, undefined])('resumes a draft with timeAuto %s', async timeAuto => {
    setupApi();
    localStorage.setItem('entry-draft:expense', JSON.stringify({
      savedAt: Date.now(), primaryExpr: '50000', walletId: 'w-vnd', categoryId: 'cat-food',
      dateTime: '2026-11-17T09:30', timeAuto,
    }));
    renderEntryPage();
    await userEvent.setup().click(await screen.findByTestId('entry-draft-continue'));
    await screen.findByTestId('entry-date-value');
    pickEntryDate('2026-11-16');
    expect(getHeldDateTime()).toBe(timeAuto ? '2026-11-16' : '2026-11-16T09:30');
    await waitFor(() => expect(JSON.parse(localStorage.getItem('entry-draft:expense')!))
      .toMatchObject({ dateTime: getHeldDateTime(), timeAuto: timeAuto ?? false }));
  });
});

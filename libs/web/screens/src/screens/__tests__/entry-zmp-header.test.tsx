import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderAt, mockApi } from '../../test/render';
import { fakePlatform } from '../../test/fakePlatform';
import { EntryPage } from '../EntryPage';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubEntryApis() {
  mockApi({
    'GET /api/me': {
      user: { id: 'u-1', name: 'Minh', email: 'minh@example.com' },
      personalArea: true,
    },
    'GET /api/me/personal/wallets': {
      wallets: [
        {
          id: 'w-cash',
          name: 'Tiền mặt',
          currency: 'VND',
          balance: 1_000_000,
          isDefault: true,
          kind: 'everyday',
          startAmount: 1_000_000,
          startDate: '2026-01-01',
          startCostVnd: null,
          vndValue: 1_000_000,
          icon: 'cash',
          sortOrder: 0,
          archived: false,
          entryCount: 0,
          excludeFromReports: false,
        },
      ],
    },
    'GET /api/me/personal/categories': { categories: [] },
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/planned': { items: [] },
    'GET /api/me/personal/recurring/rules': { rules: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
    'GET /api/trips/t-led': {
      trip: {
        id: 't-led',
        name: 'Quick expenses',
        currency: 'VND',
        fewestTransfers: true,
        archived: false,
        version: 1,
        total: 0,
      },
      me: { kind: 'member', participantId: 'p-me', participantPending: false, isOrganiser: true },
      people: [{ id: 'p-me', name: 'Minh', status: 'active', isMember: true, bank: 'approved' }],
      expenses: [],
      payments: [],
    },
    'GET /api/trips': { trips: [] },
  });
}

describe('EntryPage Zalo Mini App header insets', () => {
  it('web: omits fsl-screen--zmp while keeping shared header classes', async () => {
    stubEntryApis();

    const { container } = renderAt(<EntryPage />, {
      route: '/entries/new?type=expense',
      path: '/entries/new',
    });

    await screen.findByTestId('entry-back');

    const root = container.querySelector('.fsl-entry-page')!;
    expect(root).not.toHaveClass('fsl-screen--zmp');

    const header = root.querySelector('.fsl-screen__header');
    expect(header).toBeInTheDocument();
    expect(header?.querySelector('.fsl-screen__header-inner')).toBeInTheDocument();
  });

  it('zmp: applies fsl-screen--zmp and shared header inset classes', async () => {
    stubEntryApis();

    const { container } = renderAt(<EntryPage />, {
      route: '/entries/new?type=expense',
      path: '/entries/new',
      platform: fakePlatform(),
    });

    await screen.findByTestId('entry-back');

    const root = container.querySelector('.fsl-entry-page')!;
    expect(root).toHaveClass('fsl-screen--zmp');

    const header = root.querySelector('.fsl-screen__header');
    expect(header).toBeInTheDocument();
    expect(header?.querySelector('.fsl-screen__header-inner')).toBeInTheDocument();
  });
});

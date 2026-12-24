import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import type { WalletDetailView } from '@cc/core';
import { renderAt, mockApi } from '../../test/render';
import { Home } from '@cc/web-groups/screens/Home';
import { WalletsScreen } from '../WalletsScreen';
import { WalletScreen } from '../WalletScreen';
import { TagsScreen } from '../TagsScreen';
import { AssetsScreen } from '../AssetsScreen';

afterEach(() => {
  vi.unstubAllGlobals();
});

const mePersonal = {
  user: {
    id: 'u-me',
    email: 'me@example.com',
    name: 'Me',
    consentAt: '2026-10-12T00:00:00.000Z',
  },
  personalArea: true,
};

const sampleWallet: WalletDetailView = {
  id: 'w-cash',
  name: 'Cash',
  currency: 'VND',
  balance: 500_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 500_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 500_000,
  icon: 'wallet',
  sortOrder: 0,
  archived: false,
  entryCount: 0,
  excludeFromReports: false,
};

describe('Personal screens render bottom nav without waiting on ledger (PM-3)', () => {
  it('Spending Book Home (book=true) renders bottom nav immediately and never calls /api/me/ledger or /api/trips/', async () => {
    const { calls } = mockApi({
      'GET /api/me': mePersonal,
    });

    renderAt(<Home book summary={<div>Summary</div>} />, { route: '/trips' });

    const nav = screen.getByTestId('app-nav');
    expect(nav).toBeInTheDocument();
    expect(screen.getByTestId('app-nav-bar')).toBeInTheDocument();

    await waitFor(() => {
      expect(calls.some((c) => c.path === '/api/me')).toBe(true);
    });

    const addLinks = screen.getAllByTestId('nav-add');
    expect(addLinks.length).toBeGreaterThan(0);
    // The Book flag arrives with /api/me; until then + points at /add, which redirects to the same page.
    await waitFor(() => expect(screen.getAllByTestId('nav-add')[0]).toHaveAttribute('href', '/entries/new?type=expense'));

    expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(false);
    expect(calls.some((c) => c.path.startsWith('/api/trips/'))).toBe(false);
  });

  it('WalletsScreen renders bottom nav without calling /api/me/ledger or /api/trips/', async () => {
    const { calls } = mockApi({
      'GET /api/me': mePersonal,
      'GET /api/me/personal/wallets': { wallets: [sampleWallet] },
      'GET /api/me/personal/summary': { totalVnd: 500_000, cashVnd: 500_000, approximate: false },
    });

    renderAt(<WalletsScreen />, { route: '/wallets' });

    expect(screen.getByTestId('app-nav')).toBeInTheDocument();
    expect(screen.getByTestId('app-nav-bar')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Cash')).toBeInTheDocument();
    });

    expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(false);
    expect(calls.some((c) => c.path.startsWith('/api/trips/'))).toBe(false);
  });

  it('WalletScreen renders bottom nav without calling /api/me/ledger or /api/trips/', async () => {
    const { calls } = mockApi({
      'GET /api/me': mePersonal,
      'GET /api/me/personal/wallets': { wallets: [sampleWallet] },
      'GET /api/me/personal/categories': { categories: [] },
      'GET /api/me/personal/list': { rows: [], groupRows: [] },
      'GET /api/me/personal/group-settings': { settings: { showInPersonal: true } },
    });

    renderAt(<WalletScreen />, { route: '/wallets/w-cash', path: '/wallets/:id' });

    expect(screen.getByTestId('app-nav')).toBeInTheDocument();
    expect(screen.getByTestId('app-nav-bar')).toBeInTheDocument();

    await waitFor(() => {
      expect(calls.some((c) => c.path === '/api/me/personal/wallets')).toBe(true);
    });

    expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(false);
    expect(calls.some((c) => c.path.startsWith('/api/trips/'))).toBe(false);
  });

  it('TagsScreen renders bottom nav without calling /api/me/ledger or /api/trips/', async () => {
    const { calls } = mockApi({
      'GET /api/me': mePersonal,
      'GET /api/me/personal/tags': { tags: [] },
    });

    renderAt(<TagsScreen />, { route: '/personal/tags' });

    expect(screen.getByTestId('app-nav')).toBeInTheDocument();
    expect(screen.getByTestId('app-nav-bar')).toBeInTheDocument();

    await waitFor(() => {
      expect(calls.some((c) => c.path === '/api/me/personal/tags')).toBe(true);
    });

    expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(false);
    expect(calls.some((c) => c.path.startsWith('/api/trips/'))).toBe(false);
  });

  it('AssetsScreen renders bottom nav without calling /api/me/ledger or /api/trips/', async () => {
    const { calls } = mockApi({
      'GET /api/me': mePersonal,
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderAt(<AssetsScreen />, { route: '/personal/assets' });

    expect(screen.getByTestId('app-nav')).toBeInTheDocument();
    expect(screen.getByTestId('app-nav-bar')).toBeInTheDocument();

    await waitFor(() => {
      expect(calls.some((c) => c.path === '/api/me/personal/assets')).toBe(true);
    });

    expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(false);
    expect(calls.some((c) => c.path.startsWith('/api/trips/'))).toBe(false);
  });
});

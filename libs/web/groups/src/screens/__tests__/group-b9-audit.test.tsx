import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WalletDetailView } from '@cc/core';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { mockMedia } from '@cc/web-shared/test/media';
import { tripView, guestChiView } from '@cc/web-shared/test/fixtures';
import { ExpenseForm } from '../ExpenseForm';

let mockBookOn = true;

vi.mock('@cc/web-data-access/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-data-access/hooks')>();
  return {
    ...actual,
    usePersonalArea: () => mockBookOn,
  };
});

const newRoute = { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' };

const WALLETS: WalletDetailView[] = [
  {
    id: 'w-cash',
    name: 'Tiền mặt',
    currency: 'VND',
    balance: 1_500_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 1_500_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 1_500_000,
    icon: null,
    sortOrder: 0,
    archived: false,
    entryCount: 3,
  },
];

beforeEach(() => {
  localStorage.clear();
  mockMedia();
  mockBookOn = true;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('ExpenseForm — B9 audit fixes', () => {
  it('sets dialog popup semantics on group-cho-ai-group and includes wallet word in group-wallet-chip accessible name', async () => {
    const user = userEvent.setup();
    mockMedia({ mouse: true });
    mockApi({
      'GET /api/trips/t-1': tripView(),
      'GET /api/me': { user: { id: 'u-1', name: 'Minh' } },
      'GET /api/me/personal/wallets/details': { wallets: WALLETS },
      'GET /api/me/groups': { items: [] },
    });

    renderAt(<ExpenseForm />, newRoute);

    const choAiBtn = await screen.findByTestId('group-cho-ai-group');
    expect(choAiBtn).toHaveAttribute('aria-haspopup', 'dialog');
    expect(choAiBtn).toHaveAttribute('aria-expanded', 'false');

    const walletChip = await screen.findByTestId('group-wallet-chip');
    expect(walletChip).toHaveAccessibleName(/^Wallet: /);

    await user.click(choAiBtn);
    expect(choAiBtn).toHaveAttribute('aria-expanded', 'true');
  });

  it('makes no /api/me/personal/ request when viewed by a guest', async () => {
    mockBookOn = false;
    mockMedia({ mouse: true });
    const fetchCalls: string[] = [];
    mockApi({
      'GET /api/trips/t-1': guestChiView(),
    });
    const origFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      fetchCalls.push(url);
      return origFetch(input, init);
    });

    renderAt(<ExpenseForm />, newRoute);

    await screen.findByTestId('shared-title-input');
    expect(fetchCalls.some((u) => u.includes('/api/me/personal/'))).toBe(false);
  });
});

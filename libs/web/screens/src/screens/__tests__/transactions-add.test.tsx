import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderAt, mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { App } from '../../App';
import { AppNav } from '@cc/web-shared/components/AppNav';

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

function setupMock() {
  mockApi({
    'GET /api/me': meOn,
    'GET /api/me/personal/wallets': { wallets: [] },
    'GET /api/me/personal/categories': { categories: [] },
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
    'GET /api/me/people/summary': { people: [], incomplete: false },
    'GET /api/me/personal/transactions': { rows: [], totals: [] },
  });
}

function addLinks(): HTMLElement[] {
  return [
    within(screen.getByTestId('app-nav-bar')).getByTestId('nav-add'),
    within(screen.getByTestId('app-nav-side')).getByTestId('nav-add'),
  ];
}

describe('AppNav + with the Book on', () => {
  it('keeps a /entries/new address that carries a date', () => {
    localStorage.setItem('personalArea', '1');
    renderAt(<AppNav section="home" addHref="/entries/new?type=expense&date=2026-11-14" />);
    for (const link of addLinks()) {
      expect(link).toHaveAttribute('href', '/entries/new?type=expense&date=2026-11-14');
    }
  });

  it('still opens a new expense when the address is not an entry form', () => {
    localStorage.setItem('personalArea', '1');
    renderAt(<AppNav section="groups" addHref="/t/t-1/expenses/new" />);
    for (const link of addLinks()) {
      expect(link).toHaveAttribute('href', '/entries/new?type=expense');
    }
  });
});

describe('Transactions: the big + is on the page', () => {
  it('opens a new expense on today when no single day is chosen', async () => {
    mockMedia();
    setupMock();
    renderAt(<App />, { route: '/transactions?month=2026-11' });
    await screen.findByTestId('app-nav-bar', {}, { timeout: 5000 });
    for (const link of addLinks()) {
      expect(link).toHaveAttribute('href', '/entries/new?type=expense');
    }
  });

  it('fills in the day being looked at when the list is narrowed to one day', async () => {
    mockMedia();
    setupMock();
    renderAt(<App />, { route: '/transactions?from=2026-11-14&to=2026-11-14' });
    await screen.findByTestId('app-nav-bar', {}, { timeout: 5000 });
    for (const link of addLinks()) {
      expect(link).toHaveAttribute('href', '/entries/new?type=expense&date=2026-11-14');
    }
  });

  it('a range of several days fills in no date', async () => {
    mockMedia();
    setupMock();
    renderAt(<App />, { route: '/transactions?from=2026-11-10&to=2026-11-14' });
    await screen.findByTestId('app-nav-bar', {}, { timeout: 5000 });
    for (const link of addLinks()) {
      expect(link).toHaveAttribute('href', '/entries/new?type=expense');
    }
  });
});

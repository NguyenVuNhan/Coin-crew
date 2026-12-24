import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { PeopleOwed } from '../../screens/PeopleOwed';
import { PEOPLE_VIEW_STORAGE_KEY } from '../PeopleSummary';

const me = {
  user: {
    id: 'u-me',
    email: 'me@example.com',
    name: 'Minh',
    consentAt: '2026-10-12T00:00:00.000Z',
  },
};

const ledger = { tripId: 't-ledger', ownerPid: 'p-me' };

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('People page By group / By person', () => {
  it('defaults to By group and remembers switching to By person across remount', async () => {
    mockApi({
      'GET /api/me': me,
      'GET /api/me/ledger': ledger,
      'GET /api/me/people/summary': {
        people: [
          {
            key: 'u:u-an',
            name: 'An',
            nickname: null,
            userId: 'u-an',
            groupLabel: 'Badminton',
            total: -75000,
            items: [
              {
                tripId: 't-badminton',
                tripName: 'Badminton',
                kind: 'group',
                amount: -75000,
                oldestOpenAt: '2026-12-01T00:00:00.000Z',
              },
            ],
            waiting: [],
            linked: [],
          },
        ],
        incomplete: false,
      },
    });

    const { unmount } = renderAt(<PeopleOwed />, { route: '/people' });

    const groupTab = await screen.findByTestId('people-view-group');
    const personTab = screen.getByTestId('people-view-person');
    expect(groupTab).toHaveAttribute('aria-selected', 'true');
    expect(personTab).toHaveAttribute('aria-selected', 'false');
    expect(await screen.findByTestId('people-group-t-badminton')).toBeInTheDocument();

    await userEvent.click(personTab);
    expect(personTab).toHaveAttribute('aria-selected', 'true');
    expect(window.localStorage.getItem(PEOPLE_VIEW_STORAGE_KEY)).toBe('person');
    expect(screen.queryByTestId('people-group-t-badminton')).not.toBeInTheDocument();
    expect(screen.getByTestId('person-row-u:u-an')).toBeInTheDocument();

    unmount();

    renderAt(<PeopleOwed />, { route: '/people' });
    const remountedPersonTab = await screen.findByTestId('people-view-person');
    expect(remountedPersonTab).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('person-row-u:u-an')).toBeInTheDocument();
    expect(screen.queryByTestId('people-group-t-badminton')).not.toBeInTheDocument();
  });

  it('orders groups owe-first (larger amount first), hides settled groups, and shows the settled line', async () => {
    mockApi({
      'GET /api/me': me,
      'GET /api/me/ledger': ledger,
      'GET /api/me/people/summary': {
        people: [
          {
            key: 'u:u-an',
            name: 'An',
            nickname: null,
            userId: 'u-an',
            groupLabel: '3 groups',
            total: 100000,
            items: [
              {
                tripId: 't-owed-small',
                tripName: 'Coffee',
                kind: 'group',
                amount: 50000,
                oldestOpenAt: '2026-12-01T00:00:00.000Z',
              },
              {
                tripId: 't-owed-big',
                tripName: 'Dalat',
                kind: 'group',
                amount: 250000,
                oldestOpenAt: '2026-12-01T00:00:00.000Z',
              },
              {
                tripId: 't-owe-big',
                tripName: 'Badminton',
                kind: 'group',
                amount: -200000,
                oldestOpenAt: '2026-12-01T00:00:00.000Z',
              },
              {
                tripId: 't-settled',
                tripName: 'Old Trip',
                kind: 'group',
                amount: 0,
                oldestOpenAt: '2026-12-01T00:00:00.000Z',
              },
            ],
            waiting: [],
            linked: [],
          },
          {
            key: 'u:u-binh',
            name: 'Bình',
            nickname: null,
            userId: 'u-binh',
            groupLabel: 'Pickleball',
            total: -80000,
            items: [
              {
                tripId: 't-owe-small',
                tripName: 'Pickleball',
                kind: 'group',
                amount: -80000,
                oldestOpenAt: '2026-12-01T00:00:00.000Z',
              },
            ],
            waiting: [],
            linked: [],
          },
        ],
        incomplete: false,
      },
    });

    renderAt(<PeopleOwed />, { route: '/people' });

    const oweBig = await screen.findByTestId('people-group-t-owe-big');
    const oweSmall = screen.getByTestId('people-group-t-owe-small');
    const owedBig = screen.getByTestId('people-group-t-owed-big');
    const owedSmall = screen.getByTestId('people-group-t-owed-small');

    // Order: owe big (-200k) -> owe small (-80k) -> owed big (+250k) -> owed small (+50k)
    expect(oweBig.compareDocumentPosition(oweSmall) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(oweSmall.compareDocumentPosition(owedBig) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(owedBig.compareDocumentPosition(owedSmall) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Settled group hidden + settled note shown
    expect(screen.queryByTestId('people-group-t-settled')).not.toBeInTheDocument();
    expect(screen.queryByText('Old Trip')).not.toBeInTheDocument();
    expect(screen.getByTestId('people-settled-hidden')).toHaveTextContent(
      "Groups that are all paid up aren't shown.",
    );

    // Group row links to /t/<tripId> with accessible label and net wording
    expect(oweBig).toHaveAttribute('href', '/t/t-owe-big');
    expect(oweBig).toHaveAttribute('aria-label', 'Open Badminton · You owe 200.000₫');
    expect(within(oweBig).getByText('You owe')).toBeInTheDocument();
    expect(within(oweBig).getByText('200.000₫')).toBeInTheDocument();

    expect(owedBig).toHaveAttribute('href', '/t/t-owed-big');
    expect(within(owedBig).getByText('Owed to you')).toBeInTheDocument();
    expect(within(owedBig).getByText('250.000₫')).toBeInTheDocument();

    // A person in multiple groups appears in each with that group's amount
    const anRows = screen.getAllByTestId('person-row-u:u-an');
    expect(anRows).toHaveLength(3);
  });

  it('groups direct items into a Quick expenses section linking to the ledger and shows waiting status', async () => {
    mockApi({
      'GET /api/me': me,
      'GET /api/me/ledger': ledger,
      'GET /api/me/people/summary': {
        people: [
          {
            key: 'u:u-linh',
            name: 'Linh',
            nickname: null,
            userId: 'u-linh',
            groupLabel: null,
            total: -120000,
            items: [
              {
                tripId: 't-other-ledger',
                tripName: 'Quick expenses',
                kind: 'direct',
                amount: -120000,
                oldestOpenAt: '2026-12-01T00:00:00.000Z',
              },
            ],
            waiting: [{ settlementId: 's-1', amount: 120000, direction: 'toOwner' }],
            linked: [],
          },
          {
            key: 'u:u-nam',
            name: 'Nam',
            nickname: null,
            userId: 'u-nam',
            groupLabel: 'Dalat',
            total: 90000,
            items: [
              {
                tripId: 't-dalat',
                tripName: 'Dalat',
                kind: 'group',
                amount: 90000,
                oldestOpenAt: '2026-12-01T00:00:00.000Z',
              },
            ],
            waiting: [],
            linked: [],
          },
        ],
        incomplete: false,
      },
    });

    renderAt(<PeopleOwed />, { route: '/people' });

    const ledgerRow = await screen.findByTestId('people-group-t-ledger');
    const dalatRow = screen.getByTestId('people-group-t-dalat');

    expect(ledgerRow).toHaveAttribute('href', '/t/t-ledger');
    // The label carries the net too, so a screen reader hears it.
    expect(ledgerRow.getAttribute('aria-label')).toMatch(/^Open Quick expenses · /);
    expect(within(ledgerRow).getByText('Quick expenses')).toBeInTheDocument();
    expect(within(ledgerRow).getByText('You owe')).toBeInTheDocument();
    expect(within(ledgerRow).getByText('120.000₫')).toBeInTheDocument();

    // Direct section (-120k) sorts before Dalat (+90k)
    expect(ledgerRow.compareDocumentPosition(dalatRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Waiting status shown on Linh's row
    const linhRow = screen.getByTestId('person-row-u:u-linh');
    expect(within(linhRow).getByText('Waiting for you to confirm')).toBeInTheDocument();
    expect(linhRow).toHaveAttribute('href', '/people/u%3Au-linh');
  });
});

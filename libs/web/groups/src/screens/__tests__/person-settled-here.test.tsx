import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PersonSummary } from '@cc/core-groups';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { PersonScreen } from '../PersonScreen';

const me = {
  user: { id: 'u-owner', email: 'owner@example.com', name: 'Owner', consentAt: '2026-10-12T00:00:00.000Z' },
};

const minh: PersonSummary = {
  key: 'u:u-minh',
  name: 'Minh',
  nickname: null,
  userId: 'u-minh',
  groupLabel: null,
  total: -120000,
  items: [
    {
      tripId: 't-bad',
      tripName: 'Badminton',
      kind: 'group',
      amount: -120000,
      oldestOpenAt: '2026-10-02T00:00:00.000Z',
      ownerPid: 'b-o',
      otherPid: 'b-m',
    },
  ],
  waiting: [],
  linked: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PersonScreen settled-here state (ST-2)', () => {
  it('shows settled card with person name and Back button after settling removes person from summary', async () => {
    let settled = false;
    mockApi({
      'GET /api/me': me,
      'GET /api/me/people/summary': () => Response.json({ incomplete: false, people: settled ? [] : [minh] }),
      'GET /api/me/people/u%3Au-minh/history': {
        key: 'u:u-minh',
        name: 'Minh',
        mode: 'all',
        total: -120000,
        places: [
          { tripId: 't-bad', tripName: 'Badminton', kind: 'group', source: 'group', amount: -120000, history: null },
        ],
      },
      'GET /api/me/people/u%3Au-minh/pay': {
        amount: 120000,
        payload: null,
        bank: null,
      },
      'POST /api/me/people/u%3Au-minh/settle': () => {
        settled = true;
        return Response.json({ settlementId: 's-1', status: 'confirmed' });
      },
    });

    renderAt(<PersonScreen />, {
      route: '/people/u%3Au-minh',
      path: '/people/:key',
    });

    const settleBtn = await screen.findByTestId('person-settle');
    await userEvent.click(settleBtn);

    const paidBtn = await screen.findByTestId('person-paid-them');
    await userEvent.click(paidBtn);

    const card = await screen.findByTestId('person-settled-here');
    expect(within(card).getByText('All settled with Minh')).toBeInTheDocument();
    expect(within(card).getByText('Nothing is open between you now.')).toBeInTheDocument();
    expect(screen.queryByText('Nothing open with this person.')).not.toBeInTheDocument();

    const backLink = within(card).getByRole('link', { name: 'Back' });
    await userEvent.click(backLink);
    expect(screen.getByTestId('location')).toHaveTextContent('/trips');
  });

  it('shows Person not found when visiting an unknown key directly', async () => {
    mockApi({
      'GET /api/me': me,
      'GET /api/me/people/summary': { incomplete: false, people: [minh] },
    });

    renderAt(<PersonScreen />, {
      route: '/people/u%3Au-unknown',
      path: '/people/:key',
    });

    expect(await screen.findByText('Nothing open with this person.')).toBeInTheDocument();
    expect(screen.queryByTestId('person-settled-here')).not.toBeInTheDocument();
  });
});

import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { picker, PIDS } from '@cc/web-shared/test/fixtures';
import { TripBaseProvider } from '@cc/web-shared/lib/tripBase';
import { WhoAreYou } from '../WhoAreYou';

afterEach(() => {
  vi.unstubAllGlobals();
});

const nextUrl = '/j/gtok-1/expenses/e-1/pay';

const billRoute = {
  route: `/j/gtok-1/who?expense=e-1&next=${encodeURIComponent(nextUrl)}`,
  path: '/j/:token/who',
};

const groupRoute = {
  route: '/j/gtok-1/who',
  path: '/j/:token/who',
};

function renderWho(route = billRoute) {
  return renderAt(
    <TripBaseProvider tripId="t-1" token="gtok-1">
      <WhoAreYou />
    </TripBaseProvider>,
    route,
  );
}

describe('WhoAreYou bill link and guest behavior', () => {
  it('bill link: no guest box, just the list', async () => {
    mockApi({
      'GET /api/trips/t-1/people/picker': picker({ account: null, myPick: null }),
    });

    renderWho(billRoute);

    expect(await screen.findByRole('radiogroup')).toBeInTheDocument();
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.queryByText(/Viewing as a guest:/i)).toBeNull();
  });

  it('group link: the guest explanation is one quiet line under the list', async () => {
    mockApi({
      'GET /api/trips/t-1/people/picker': picker({ account: null, myPick: null }),
    });

    renderWho(groupRoute);

    const radioGroup = await screen.findByRole('radiogroup');
    const guestLine = screen.getByText('Viewing as a guest: you can see and pay what you owe. Log in to see the group.');
    expect(guestLine).toBeInTheDocument();
    expect(screen.queryByRole('note')).toBeNull();
    expect(radioGroup.compareDocumentPosition(guestLine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // One "Log in" like the pay pages (owner, 2026-11-13); Google and Zalo are in its sheet.
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument();
  });

  it('bill link: a signed-in newcomer can join', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': picker({
        myPick: null,
        account: { name: 'Hoa', needsGender: false },
        myLeftName: null,
      }),
      'POST /api/trips/t-1/people/check-name': { matches: [] },
      'POST /api/trips/t-1/join': { participantId: 'p-hoa', rejoined: false },
    });

    renderWho(billRoute);

    const joinBtn = await screen.findByRole('button', { name: 'Not on the list? Join as Hoa' });
    expect(joinBtn).toBeInTheDocument();

    // No gender step is needed, so the row joins straight away: no separate confirm button.
    await userEvent.click(joinBtn);
    expect(screen.queryByRole('button', { name: 'Join as Hoa' })).toBeNull();

    await waitFor(() => {
      expect(calls.some((c) => c.path === '/api/trips/t-1/join')).toBe(true);
    });
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/j/gtok-1/expenses/e-1/pay');
    });
  });

  it('bill link, sport group: joining asks the gender first', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': picker({
        myPick: null,
        account: { name: 'Hoa', needsGender: true },
        myLeftName: null,
      }),
      'POST /api/trips/t-1/people/check-name': { matches: [] },
      'POST /api/trips/t-1/join': { participantId: 'p-hoa', rejoined: false },
    });

    renderWho(billRoute);

    const joinBtn = await screen.findByRole('button', { name: 'Not on the list? Join as Hoa' });
    await userEvent.click(joinBtn);

    expect(document.querySelector('.fsl-who__join-gender')).toBeInTheDocument();
    expect(joinBtn).toHaveAttribute('aria-expanded', 'true');
    expect(calls.some((c) => c.path === '/api/trips/t-1/join')).toBe(false);
  });

  it('group link Log in preserves returnTo with /who?next=...', async () => {
    mockApi({
      'GET /api/trips/t-1/people/picker': picker({ account: null, myPick: null }),
    });

    renderWho(groupRoute);

    await userEvent.click(await screen.findByRole('button', { name: 'Log in' }));
    const sheet = await screen.findByRole('dialog');
    const google = within(sheet).getByRole('link', { name: /Google/ });
    expect(google.getAttribute('href')).toBe(
      `/api/auth/google/start?returnTo=${encodeURIComponent('/j/gtok-1/who?next=%2Fj%2Fgtok-1')}`,
    );
  });

  it('bill link: signed-in guest pick calls people/pick (not membership) and goes to expense pay', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': picker({
        myPick: null,
        account: { name: 'Hoa', needsGender: false },
        myLeftName: null,
      }),
      'POST /api/trips/t-1/people/pick': null,
    });

    renderWho(billRoute);

    await userEvent.click(await screen.findByRole('radio', { name: /^Chi/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue as Chi' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/j/gtok-1/expenses/e-1/pay');
    });
    expect(calls.find((c) => c.path === '/api/trips/t-1/people/pick')?.body).toEqual({ participantId: PIDS.C });
    expect(calls.some((c) => c.path === '/api/trips/t-1/membership')).toBe(false);
  });
});

import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ExpenseView, TripView } from '@cc/core';
import { Route, Routes } from 'react-router';
import { renderAt, mockApi } from '../../test/render';
import { guestChiView, picker, viewerView, tripView, PIDS } from '../../test/fixtures';
import { App } from '../../App';
import { Join } from '@cc/web-groups/screens/Join';
import { WhoAreYou } from '@cc/web-groups/screens/WhoAreYou';
import { TripRoute } from '@cc/web-groups/screens/TripRoute';
import { ThemeController } from '../../components/ThemeController';
import { GroupThemeScope } from '@cc/web-groups/lib/groupTheme';
import { TripBaseProvider } from '@cc/web-shared/lib/tripBase';
import { linkTokens } from '@cc/web-util/linkTokens';

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme');
});

describe('Join', () => {
  const pickedView = () => ({ ...guestChiView(), links: null });

  it('stores the group link and, before a name is picked, goes to "Who are you?" under the link', async () => {
    mockApi({
      'GET /api/links/gtok-1': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'group' },
      'GET /api/trips/t-1': { ...guestChiView(), me: { kind: 'guest', participantId: null, participantPending: false, isOrganiser: false } },
      'GET /api/trips/t-1/version': { version: 3 },
      'GET /api/trips/t-1/people/picker': picker(),
    });
    renderAt(<App />, { route: '/j/gtok-1' });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/j/gtok-1/who'));
    expect(linkTokens.get('t-1')).toBe('gtok-1');
  });

  it('a view-only link shows the trip under the link', async () => {
    mockApi({
      'GET /api/links/vtok-1': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'view' },
      'GET /api/trips/t-1': viewerView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });
    renderAt(<App />, { route: '/j/vtok-1' });
    expect(await screen.findAllByText('Đà Lạt · Oct 2026')).not.toHaveLength(0);
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/vtok-1$/);
  });

  it('a dead link says so', async () => {
    mockApi({ 'GET /api/links/old': () => Response.json({ error: { code: 'LINK_DEAD', message: 'gone' } }, { status: 410 }) });
    renderAt(<App />, { route: '/j/old' });
    expect(await screen.findByText('This link no longer works. Ask the organiser for a new one.')).toBeInTheDocument();
  });

  it("opens in a browser that has never seen the link (Zalo handing the page to the phone's browser)", async () => {
    const { fetchMock } = mockApi({
      'GET /api/links/gtok-1': { tripId: 't-1', tripName: 'x', access: 'group' },
      'GET /api/trips/t-1': (init: RequestInit | undefined) =>
        new Headers(init?.headers).get('X-Link-Token') === 'gtok-1'
          ? Response.json(pickedView())
          : Response.json({ error: { code: 'FORBIDDEN', message: 'no' } }, { status: 403 }),
      'GET /api/trips/t-1/version': { version: 3 },
    });
    expect(linkTokens.get('t-1')).toBeNull();
    // Owner, 2026-11-12: a guest only reaches their pay pages, so this opens what they owe.
    renderAt(<App />, { route: '/j/gtok-1/owe' });
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/api/trips/t-1'))).toBe(true));
    expect(screen.queryByText("You don't have access to this group")).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/gtok-1\//);
  });

  it("a guest's links stay under the link", async () => {
    mockApi({
      'GET /api/links/gtok-1': { tripId: 't-1', tripName: 'x', access: 'group' },
      'GET /api/trips/t-1': pickedView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });
    renderAt(<App />, { route: '/j/gtok-1' });
    // Owner, 2026-11-12: a guest only reaches their pay pages; those links stay under the link.
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/gtok-1\/(owe|pay\/)/));
    for (const a of document.querySelectorAll('a[href^="/"]')) expect(a.getAttribute('href')).toMatch(/^\/(j\/gtok-1\/|privacy)/);
  });

  it("a signed-in member who opens the link is moved to the trip's own address", async () => {
    mockApi({
      'GET /api/links/gtok-1': { tripId: 't-1', tripName: 'x', access: 'group' },
      'GET /api/trips/t-1': tripView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });
    renderAt(<App />, { route: '/j/gtok-1/expenses/e-2?x=1' });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1\/expenses\/e-2$/));
  });

  it("a guest on the trip's own address with the link saved here is moved under the link", async () => {
    linkTokens.set('t-1', 'gtok-1');
    mockApi({
      'GET /api/links/gtok-1': { tripId: 't-1', tripName: 'x', access: 'group' },
      'GET /api/trips/t-1': pickedView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });
    renderAt(<App />, { route: '/t/t-1' });
    // Owner, 2026-11-12: under the link, a guest lands on what they owe.
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/gtok-1\/(owe|pay\/)/));
  });

  it('the old expense address of reminders and shared bills opens the expense under the link', async () => {
    mockApi({
      'GET /api/links/gtok-1': { tripId: 't-1', tripName: 'x', access: 'group' },
      'GET /api/trips/t-1': pickedView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });
    renderAt(<App />, { route: '/j/gtok-1/e/e-2' });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/j/gtok-1/expenses/e-2'));
    expect(linkTokens.get('t-1')).toBe('gtok-1');
  });

  it('applies group theme from link metadata on direct visit to /j/:token/who without trip cache', async () => {
    mockApi({
      'GET /api/me': { user: null },
      'GET /api/links/gtok-1': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'group', theme: 'pink' },
      'GET /api/trips/t-1/people/picker': picker(),
    });
    renderAt(
      <>
        <ThemeController />
        <Routes>
          <Route path="/j/:token" element={<Join />}>
            <Route path="who" element={<WhoAreYou />} />
          </Route>
        </Routes>
      </>,
      { route: '/j/gtok-1/who' },
    );
    await screen.findByRole('radiogroup', { name: 'Who are you?' });
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('pink'));
  });

  it('applies group theme from picker cache when trip view is not cached (including expense picker)', async () => {
    mockApi({
      'GET /api/me': { user: null },
      'GET /api/trips/t-1/people/picker': picker({ tripTheme: 'pink' }),
    });
    renderAt(
      <>
        <ThemeController />
        <GroupThemeScope>
          <WhoAreYou />
        </GroupThemeScope>
      </>,
      { route: '/t/t-1/who?expense=e-1', path: '/t/:tripId/who' },
    );
    await screen.findByRole('radiogroup', { name: 'Who are you?' });
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('pink'));
  });
});

describe('WhoAreYou', () => {
  const route = { route: '/t/t-1/who', path: '/t/:tripId/who' };

  it('pre-selects the name picked on this phone and continues with it', async () => {
    const { calls } = mockApi({ 'GET /api/trips/t-1/people/picker': picker(), 'POST /api/trips/t-1/people/pick': null });
    renderAt(<WhoAreYou />, route);
    expect(await screen.findByText('You picked this on this phone last time')).toBeInTheDocument();
    expect(screen.getByText('Active on another phone · 2 h ago')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue as Chi' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ participantId: PIDS.C });
  });

  it('tells guests in one quiet line under the list, with a way to sign in', async () => {
    mockApi({ 'GET /api/trips/t-1/people/picker': picker() });
    renderAt(<WhoAreYou />, route);
    const list = await screen.findByRole('radiogroup', { name: 'Who are you?' });
    // No warning box (rewrite spec §4.3): one line in muted text, after the names.
    expect(screen.queryByRole('note')).toBeNull();
    const line = screen.getByText('Viewing as a guest: you can see and pay what you owe. Log in to see the group.');
    expect(line).toHaveClass('text-muted-foreground');
    expect(list.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The same one "Log in" as the pay pages (owner, 2026-11-13); Google and Zalo are in its sheet.
    expect(screen.queryByRole('link', { name: 'Sign in with Google for full access' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    const sheet = await screen.findByRole('dialog');
    const google = within(sheet).getByRole('link', { name: /Google/ });
    expect(google.getAttribute('href')).toBe(
      `/api/auth/google/start?returnTo=${encodeURIComponent('/t/t-1/who?next=%2Ft%2Ft-1')}`,
    );
  });

  it('LogInRow preserves /who?next= when opened at /j/gtok-1/who?next=%2Fj%2Fgtok-1%2Fowe', async () => {
    mockApi({ 'GET /api/trips/t-1/people/picker': picker({ myPick: null }) });
    renderAt(
      <TripBaseProvider tripId="t-1" token="gtok-1">
        <WhoAreYou />
      </TripBaseProvider>,
      { route: `/j/gtok-1/who?next=${encodeURIComponent('/j/gtok-1/owe')}`, path: '/j/:token/who' },
    );
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    const sheet = await screen.findByRole('dialog');
    const google = within(sheet).getByRole('link', { name: /Google/ });
    expect(google.getAttribute('href')).toBe(
      `/api/auth/google/start?returnTo=${encodeURIComponent('/j/gtok-1/who?next=%2Fj%2Fgtok-1%2Fowe')}`,
    );
  });

  it('join() from /j/gtok-1/who?next=%2Fj%2Fgtok-1%2Fowe navigates to /j/gtok-1 instead of /owe', async () => {
    mockApi({
      'GET /api/trips/t-1/people/picker': picker({
        myPick: null,
        account: { name: 'Dũng', needsGender: false },
        myLeftName: null,
      }),
      'POST /api/trips/t-1/people/check-name': { matches: [] },
      'POST /api/trips/t-1/join': { participantId: 'p-dung', rejoined: false },
    });
    renderAt(
      <TripBaseProvider tripId="t-1" token="gtok-1">
        <WhoAreYou />
      </TripBaseProvider>,
      { route: `/j/gtok-1/who?next=${encodeURIComponent('/j/gtok-1/owe')}`, path: '/j/:token/who' },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Dũng' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/gtok-1$/));
  });

  it('join() from bill pay next still navigates to /expenses/:id/pay', async () => {
    mockApi({
      'GET /api/trips/t-1/people/picker': picker({
        myPick: null,
        account: { name: 'Dũng', needsGender: false },
        myLeftName: null,
      }),
      'POST /api/trips/t-1/people/check-name': { matches: [] },
      'POST /api/trips/t-1/join': { participantId: 'p-dung', rejoined: false },
    });
    renderAt(
      <TripBaseProvider tripId="t-1" token="gtok-1">
        <WhoAreYou />
      </TripBaseProvider>,
      {
        route: `/j/gtok-1/who?expense=e-1&next=${encodeURIComponent('/j/gtok-1/expenses/e-1/pay')}`,
        path: '/j/:token/who',
      },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Dũng' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/gtok-1\/expenses\/e-1\/pay$/));
  });

  it('already-member auto-redirect preserves target (/owe or base)', async () => {
    mockApi({
      'GET /api/me': {
        user: { id: 'u-minh', email: 'minh@example.com', name: 'Minh', consentAt: '2026-10-12T00:00:00.000Z', providers: ['google'] },
        signIn: { zalo: false },
      },
      'GET /api/trips/t-1/people/picker': picker({ myPick: PIDS.M, account: null }),
    });
    const first = renderAt(
      <TripBaseProvider tripId="t-1" token="gtok-1">
        <WhoAreYou />
      </TripBaseProvider>,
      { route: `/j/gtok-1/who?next=${encodeURIComponent('/j/gtok-1/owe')}`, path: '/j/:token/who' },
    );
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/gtok-1\/owe$/));
    first.unmount();

    renderAt(
      <TripBaseProvider tripId="t-1" token="gtok-1">
        <WhoAreYou />
      </TripBaseProvider>,
      { route: `/j/gtok-1/who?next=${encodeURIComponent('/j/gtok-1')}`, path: '/j/:token/who' },
    );
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/gtok-1$/));
  });

  it('a member name sends you to Google sign-in', async () => {
    mockApi({ 'GET /api/trips/t-1/people/picker': picker() });
    renderAt(<WhoAreYou />, route);
    const minh = await screen.findByRole('link', { name: /Minh/ });
    expect(minh.getAttribute('href')).toMatch(/^\/api\/auth\/google\/start\?returnTo=/);
  });

  it('guest radios use roving tabIndex and ArrowDown/ArrowUp move selection and focus while skipping member rows', async () => {
    mockApi({ 'GET /api/trips/t-1/people/picker': picker() });
    renderAt(<WhoAreYou />, route);
    const radiogroup = await screen.findByRole('radiogroup', { name: 'Who are you?' });
    expect(within(radiogroup).queryByText('Minh')).toBeNull();
    const an = within(radiogroup).getByRole('radio', { name: /An/ });
    const binh = within(radiogroup).getByRole('radio', { name: 'Bình' });
    const chi = within(radiogroup).getByRole('radio', { name: /Chi/ });

    expect(chi).toHaveAttribute('tabindex', '0');
    expect(an).toHaveAttribute('tabindex', '-1');
    expect(binh).toHaveAttribute('tabindex', '-1');

    chi.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(an).toHaveAttribute('aria-checked', 'true');
    expect(an).toHaveAttribute('tabindex', '0');
    expect(an).toHaveFocus();
    expect(chi).toHaveAttribute('tabindex', '-1');

    await userEvent.keyboard('{ArrowDown}');
    expect(binh).toHaveAttribute('aria-checked', 'true');
    expect(binh).toHaveFocus();

    await userEvent.keyboard('{ArrowUp}');
    expect(an).toHaveAttribute('aria-checked', 'true');
    expect(an).toHaveFocus();

    await userEvent.keyboard('{ArrowUp}');
    expect(chi).toHaveAttribute('aria-checked', 'true');
    expect(chi).toHaveFocus();
  });
});

describe('WhoAreYou search', () => {
  const route = { route: '/t/t-1/who', path: '/t/:tripId/who' };
  const names = ['Minh', 'An', 'Bình', 'Chi', 'Thảo', 'Thảo Vy', 'Dũng', 'Hà', 'Khoa', 'Lan', 'Mai', 'Nam', 'Oanh', 'Phúc'];
  function crowd(count: number) {
    return picker({
      myPick: null,
      people: names.slice(0, count).map((name, i) => ({
        id: `p-${i}`, name, status: 'active' as const, isMember: i === 0, lastUsedHere: false, activeElsewhere: null,
      })),
    });
  }

  it('big groups get a search with placeholder "Search names" that ignores accents and keeps arrow navigation scoped to visible guest matches', async () => {
    mockApi({ 'GET /api/trips/t-1/people/picker': crowd(14) });
    renderAt(<WhoAreYou />, route);
    expect(await screen.findByText('14 of 14 people')).toBeInTheDocument();
    const search = screen.getByRole('searchbox', { name: 'Search names' });
    expect(search).toHaveAttribute('placeholder', 'Search names');
    await userEvent.type(search, 'thao');
    expect(screen.getByText('2 of 14 people')).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    const thao = screen.getByRole('radio', { name: 'Thảo' });
    const thaoVy = screen.getByRole('radio', { name: 'Thảo Vy' });
    expect(thao).toBeInTheDocument();
    expect(thaoVy).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Chi' })).toBeNull();

    expect(thao).toHaveAttribute('tabindex', '0');
    expect(thaoVy).toHaveAttribute('tabindex', '-1');
    thao.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(thaoVy).toHaveAttribute('aria-checked', 'true');
    expect(thaoVy).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(thao).toHaveAttribute('aria-checked', 'true');
    expect(thao).toHaveFocus();

    // Filtering down to 0 guest matches (matching only member Minh, or matching nobody) safely leaves no radios and does not throw on arrow keys.
    await userEvent.clear(search);
    await userEvent.type(search, 'Minh');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    await userEvent.keyboard('{ArrowDown}{ArrowUp}');

    // Case does not matter either, and clearing brings everyone back.
    await userEvent.clear(search);
    await userEvent.type(search, 'DUNG');
    expect(screen.getByText('1 of 14 people')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('14 of 14 people')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search names' })).toHaveValue('');
  });

  it('a pre-selected name hidden by the search is not offered in the bottom bar', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': { ...crowd(14), myPick: 'p-3' },
      'POST /api/trips/t-1/people/pick': null,
    });
    renderAt(<WhoAreYou />, route);
    expect(await screen.findByRole('button', { name: 'Continue as Chi' })).toBeEnabled();
    const search = screen.getByRole('searchbox', { name: 'Search names' });
    await userEvent.type(search, 'zed');
    expect(screen.queryByRole('button', { name: 'Continue as Chi' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    // A search that shows other people does not offer Chi either.
    await userEvent.clear(search);
    await userEvent.type(search, 'thao');
    expect(screen.queryByRole('button', { name: 'Continue as Chi' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    // Clearing the search brings Chi back, still chosen.
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('radio', { name: 'Chi' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Continue as Chi' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ participantId: 'p-3' }));
  });

  it('10 people or fewer: no search', async () => {
    mockApi({ 'GET /api/trips/t-1/people/picker': crowd(10) });
    renderAt(<WhoAreYou />, route);
    expect(await screen.findByRole('radio', { name: 'An' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByText(/of 10 people/)).toBeNull();
  });

  it('member names say they have an account', async () => {
    mockApi({ 'GET /api/trips/t-1/people/picker': picker() });
    renderAt(<WhoAreYou />, route);
    const minh = await screen.findByRole('link', { name: /Minh/ });
    expect(within(minh).getByText('Has an account · tap to sign in')).toBeInTheDocument();
    expect(screen.queryByText(/Signed in/)).toBeNull();
    // Only members get the line.
    expect(screen.getAllByText('Has an account · tap to sign in')).toHaveLength(1);
  });
});

describe('WhoAreYou errors', () => {
  it('shows an inline error when picking fails and never applies max-lg:pb-24', async () => {
    mockApi({
      'GET /api/trips/t-1/people/picker': picker(),
      'POST /api/trips/t-1/people/pick': () => Response.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 }),
    });
    renderAt(<WhoAreYou />, { route: '/t/t-1/who', path: '/t/:tripId/who' });
    await userEvent.click(await screen.findByRole('button', { name: 'Continue as Chi' }));
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
    expect(document.querySelector('.fsl-who')).not.toHaveClass('max-lg:pb-24');
  });
});

describe('TripRoute', () => {
  const route = { route: '/t/t-1', path: '/t/:tripId' };

  it('guest view: what I owe, what would change, and pay', async () => {
    mockApi({ 'GET /api/trips/t-1': guestChiView(), 'GET /api/trips/t-1/version': { version: 3 } });
    renderAt(<TripRoute />, route);
    expect(await screen.findByText('Viewing as Chi')).toBeInTheDocument();
    expect(screen.getByText('You owe Minh')).toBeInTheDocument();
    expect(screen.getAllByText('1.245.000₫').length).toBeGreaterThan(0);
    expect(screen.getByText("If your expenses are approved, you'll owe 1.110.000₫")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pay with VietQR' })).toHaveAttribute('href', `/t/t-1/pay/${PIDS.M}`);
    expect(screen.getByText('Waiting')).toBeInTheDocument();
  });

  it('the add button steps back while there is something to pay', async () => {
    mockApi({ 'GET /api/trips/t-1': guestChiView(), 'GET /api/trips/t-1/version': { version: 3 } });
    const owing = renderAt(<TripRoute />, route);
    expect(await screen.findByRole('link', { name: 'Pay with VietQR' })).toHaveClass('fsl-button--primary');
    // The page's only teal button is Pay; Add is the outline one.
    expect(screen.getByRole('link', { name: '+ Add expense' })).toHaveClass('fsl-button--secondary');
    owing.unmount();

    // Nothing to pay: Add is the primary button again.
    const settled: TripView = { ...guestChiView(), suggestions: [], balances: {}, myBalance: { now: 0, beforePayments: 0, ifPendingApproved: null, waitingConfirm: 0 } };
    mockApi({ 'GET /api/trips/t-1': settled, 'GET /api/trips/t-1/version': { version: 3 } });
    renderAt(<TripRoute />, route);
    expect(await screen.findByText("You're all settled")).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Pay with VietQR' })).toBeNull();
    expect(screen.getByRole('link', { name: '+ Add expense' })).toHaveClass('fsl-button--primary');
  });

  it('a guest only gets Edit on expenses they added', async () => {
    // Chi added e-5 (pending). She also paid for e-6, which Minh added: that one is not hers to edit.
    const view = guestChiView();
    const paidForByChi: ExpenseView = { ...view.expenses[1]!, id: 'e-6', description: 'Taxi to the market', payerId: PIDS.C, status: 'pending' };
    mockApi({ 'GET /api/trips/t-1': { ...view, expenses: [...view.expenses, paidForByChi] }, 'GET /api/trips/t-1/version': { version: 3 } });
    renderAt(<TripRoute />, route);
    const list = await screen.findByRole('region', { name: 'Your expenses' });
    const edits = within(list).getAllByRole('button', { name: 'Edit' });
    expect(edits).toHaveLength(1);
    expect(edits[0]!.closest('li')).toHaveTextContent('Bánh tráng nướng, chợ đêm');
    const taxi = within(list).getByRole('button', { name: /^Taxi to the market/ }).closest('li') as HTMLElement;
    expect(within(taxi).queryByRole('button', { name: 'Edit' })).toBeNull();
    // Nothing else is offered to a guest.
    expect(within(list).queryByRole('button', { name: /^(Disable|Approve|Reject)$/ })).toBeNull();
  });

  it('a guest without a name goes to "Who are you?"', async () => {
    mockApi({ 'GET /api/trips/t-1': { ...guestChiView(), me: { kind: 'guest', participantId: null, participantPending: false, isOrganiser: false }, myBalance: null } });
    renderAt(<TripRoute />, route);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/t/t-1/who'));
  });

  it('view-only: no actions apart from the language switch', async () => {
    mockApi({ 'GET /api/trips/t-1': viewerView(), 'GET /api/trips/t-1/version': { version: 3 } });
    renderAt(<TripRoute />, route);
    expect(await screen.findByText('View only')).toBeInTheDocument();
    expect(screen.getByText('Homestay Bloom · 2 nights')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch to Tiếng Việt' })).toBeInTheDocument();
    // The only other buttons are the expense rows, which open read-only details: no Edit, no ticks, no Pay.
    const rows = within(screen.getByRole('region', { name: 'Expenses' })).getAllByRole('button');
    expect(rows).toHaveLength(4);
    const others = screen.queryAllByRole('button').filter((b) => b.getAttribute('aria-label') !== 'Switch to Tiếng Việt' && !rows.includes(b));
    expect(others).toHaveLength(0);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('a dead link on the trip page says so', async () => {
    mockApi({ 'GET /api/trips/t-1': () => Response.json({ error: { code: 'LINK_DEAD', message: 'gone' } }, { status: 410 }) });
    renderAt(<TripRoute />, route);
    expect(await screen.findByText('This link no longer works. Ask the organiser for a new one.')).toBeInTheDocument();
  });

  it('members get the member page (placeholder until Task 20)', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView(), 'GET /api/trips/t-1/version': { version: 3 } });
    renderAt(<TripRoute />, route);
    await waitFor(() => expect(screen.queryByText('Viewing as Chi')).not.toBeInTheDocument());
  });
});

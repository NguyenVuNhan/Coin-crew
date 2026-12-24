import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PickerView, TripView } from '@cc/core';
import { renderAt, mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { guestChiView, picker, PIDS } from '../../test/fixtures';
import { App } from '../../App';
import { WhoAreYou } from '@cc/web-groups/screens/WhoAreYou';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const route = { route: '/t/t-1/who', path: '/t/:tripId/who' };

/** A signed-in user (Dũng by default) who is not in the group yet and has picked no name on this phone. */
function signedIn(overrides: Partial<PickerView> = {}): PickerView {
  return picker({
    myPick: null,
    account: { name: 'Dũng', needsGender: false },
    myLeftName: null,
    people: picker().people.map((p) => ({ ...p, lastUsedHere: false })),
    ...overrides,
  });
}

describe('WhoAreYou: joining without approval', () => {
  it('signed-out guests see no Join or Rejoin, and keep the guest note', async () => {
    mockApi({ 'GET /api/trips/t-1/people/picker': picker() });
    renderAt(<WhoAreYou />, route);
    await screen.findByRole('radiogroup');
    expect(screen.queryByText(/Join as/)).toBeNull();
    expect(screen.queryByText(/Rejoin as/)).toBeNull();
    expect(screen.getByText('Viewing as a guest: you can see and pay what you owe. Log in to see the group.')).toBeInTheDocument();
  });

  it('a signed-in user not on the list joins with their account name', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': signedIn(),
      'POST /api/trips/t-1/people/check-name': { matches: [] },
      'POST /api/trips/t-1/join': { participantId: 'p-dung', rejoined: false },
    });
    renderAt(<WhoAreYou />, route);
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Dũng' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    expect(calls.find((c) => c.path === '/api/trips/t-1/people/check-name')?.body).toEqual({ name: 'Dũng' });
    expect(calls.find((c) => c.path === '/api/trips/t-1/join')?.body).toEqual({});
    expect(screen.queryByText(/Viewing as a guest:/)).toBeNull();
  });

  it('a look-alike name asks first; "Yes" sends the claim directly for an admin to approve (no people/pick)', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': signedIn({ account: { name: 'Binh', needsGender: false } }),
      'POST /api/trips/t-1/people/check-name': { matches: [{ id: PIDS.B, name: 'Bình', reason: 'same' }] },
      'POST /api/trips/t-1/membership': { requestId: 'mr-1' },
    });
    renderAt(<WhoAreYou />, route);
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Binh' }));
    expect(await screen.findByText('"Binh" looks like "Bình", who\'s already in this trip.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: "Yes, I'm Bình" }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    expect(calls.find((c) => c.path === '/api/trips/t-1/membership')?.body).toEqual({ participantId: PIDS.B });
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/pick')).toBe(false);
    expect(calls.some((c) => c.path === '/api/trips/t-1/join')).toBe(false);
  });

  it('"Yes" agrees to a claim someone already made for this name and picks when proposal is still waiting', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': signedIn({ account: { name: 'Binh', needsGender: false } }),
      'POST /api/trips/t-1/people/check-name': { matches: [{ id: PIDS.B, name: 'Bình', reason: 'same' }] },
      'POST /api/trips/t-1/people/pick': null,
      'POST /api/trips/t-1/membership': () =>
        Response.json(
          { error: { code: 'PROPOSAL_PENDING', message: 'Someone already said this is you.', proposalId: 'pr-5', requestedByName: 'Minh' } },
          { status: 409 },
        ),
      'POST /api/me/proposals/pr-5/accept': { status: 'waiting' },
    });
    renderAt(<WhoAreYou />, route);
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Binh' }));
    await userEvent.click(await screen.findByRole('button', { name: "Yes, I'm Bình" }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    expect(calls.some((c) => c.path === '/api/me/proposals/pr-5/accept')).toBe(true);
    expect(calls.find((c) => c.path === '/api/trips/t-1/people/pick')?.body).toEqual({ participantId: PIDS.B });
  });

  it('"Yes" agrees to a pending proposal that approves immediately without calling people/pick', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': signedIn({ account: { name: 'Binh', needsGender: false } }),
      'POST /api/trips/t-1/people/check-name': { matches: [{ id: PIDS.B, name: 'Bình', reason: 'same' }] },
      'POST /api/trips/t-1/membership': () =>
        Response.json(
          { error: { code: 'PROPOSAL_PENDING', message: 'Someone already said this is you.', proposalId: 'pr-6', requestedByName: 'Minh' } },
          { status: 409 },
        ),
      'POST /api/me/proposals/pr-6/accept': { status: 'approved' },
    });
    renderAt(<WhoAreYou />, route);
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Binh' }));
    await userEvent.click(await screen.findByRole('button', { name: "Yes, I'm Bình" }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    expect(calls.some((c) => c.path === '/api/me/proposals/pr-6/accept')).toBe(true);
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/pick')).toBe(false);
  });

  it('"Yes" on a name someone else already claimed says so and stays on the picker', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': signedIn({ account: { name: 'Binh', needsGender: false } }),
      'POST /api/trips/t-1/people/check-name': { matches: [{ id: PIDS.B, name: 'Bình', reason: 'same' }] },
      'POST /api/trips/t-1/membership': () =>
        Response.json({ error: { code: 'ALREADY_CLAIMED', message: 'Someone already claimed this person, ask the owner' } }, { status: 409 }),
    });
    renderAt(<WhoAreYou />, route);
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Binh' }));
    await userEvent.click(await screen.findByRole('button', { name: "Yes, I'm Bình" }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else already asked to be this person. Ask a group admin.');
    expect(screen.getByTestId('location')).toHaveTextContent('/t/t-1/who');
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/pick')).toBe(false);
  });

  it('"No, add me" joins as someone new', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': signedIn({ account: { name: 'Binh', needsGender: false } }),
      'POST /api/trips/t-1/people/check-name': { matches: [{ id: PIDS.B, name: 'Bình', reason: 'same' }] },
      'POST /api/trips/t-1/join': { participantId: 'p-binh-2', rejoined: false },
    });
    renderAt(<WhoAreYou />, route);
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Binh' }));
    await userEvent.click(await screen.findByRole('button', { name: 'No, add me' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/api/trips/t-1/join')?.body).toEqual({ confirmNew: true }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
  });

  it('asks "You play as" first when the group needs a gender, updates aria-expanded, scrolls into view, and switches with ArrowRight/ArrowLeft', async () => {
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': signedIn({ account: { name: 'Dũng', needsGender: true } }),
      'POST /api/trips/t-1/people/check-name': { matches: [] },
      'POST /api/trips/t-1/join': { participantId: 'p-dung', rejoined: false },
    });
    renderAt(<WhoAreYou />, route);
    const joinToggle = await screen.findByRole('button', { name: 'Not on the list? Join as Dũng' });
    expect(joinToggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(joinToggle);
    expect(joinToggle).toHaveAttribute('aria-expanded', 'true');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    expect(calls.some((c) => c.path === '/api/trips/t-1/join')).toBe(false);
    expect(screen.getByRole('button', { name: 'Join as Dũng' })).toBeDisabled();
    const playAs = screen.getByRole('radiogroup', { name: 'You play as' });
    expect(screen.getByText('Used to split court costs. You can change it later.')).toBeInTheDocument();
    const male = within(playAs).getByRole('radio', { name: 'Male' });
    const female = within(playAs).getByRole('radio', { name: 'Female' });
    expect(male).toHaveAttribute('tabindex', '0');
    expect(female).toHaveAttribute('tabindex', '-1');

    male.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(female).toHaveAttribute('aria-checked', 'true');
    expect(female).toHaveAttribute('tabindex', '0');
    expect(female).toHaveFocus();
    expect(male).toHaveAttribute('tabindex', '-1');

    await userEvent.keyboard('{ArrowLeft}');
    expect(male).toHaveAttribute('aria-checked', 'true');
    expect(male).toHaveAttribute('tabindex', '0');
    expect(male).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'Join as Dũng' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/api/trips/t-1/join')?.body).toEqual({ gender: 'M' }));
  });

  it('offers Rejoin first, preselected', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1/people/picker': signedIn({
        account: { name: 'An', needsGender: false },
        myLeftName: { id: PIDS.A, name: 'An' },
        people: picker().people.filter((p) => p.id !== PIDS.A).map((p) => ({ ...p, lastUsedHere: false })),
      }),
      'POST /api/trips/t-1/join': { participantId: PIDS.A, rejoined: true },
    });
    renderAt(<WhoAreYou />, route);
    expect(await screen.findByText('You left this group · your past expenses are still here')).toBeInTheDocument();
    expect(screen.queryByText(/Not on the list\? Join as/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Rejoin as An' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    expect(calls.find((c) => c.path === '/api/trips/t-1/join')?.body).toEqual({});
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/check-name')).toBe(false);
  });

  it('a failed join shows the error in the bottom bar without max-lg:pb-24', async () => {
    mockApi({
      'GET /api/trips/t-1/people/picker': signedIn(),
      'POST /api/trips/t-1/people/check-name': { matches: [] },
      'POST /api/trips/t-1/join': () => Response.json({ error: { code: 'VALIDATION', message: 'Gender required', reason: 'genderRequired' } }, { status: 422 }),
    });
    renderAt(<WhoAreYou />, route);
    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Dũng' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose male or female to join this group.');
    expect(screen.getByTestId('location')).toHaveTextContent('/t/t-1/who');
    expect(document.querySelector('.fsl-who')).not.toHaveClass('max-lg:pb-24');
  });

  it('direct claim on auto-matched guest row (Bình) calls POST /membership without POST /people/pick', async () => {
    const { calls } = mockApi({
      'GET /api/me': {
        user: { id: 'u-binh', email: 'binh@example.com', name: 'Bình', consentAt: '2026-10-12T00:00:00.000Z', providers: ['google'] },
        signIn: { zalo: false },
      },
      'GET /api/trips/t-1/people/picker': signedIn({ account: { name: 'Bình', needsGender: false } }),
      'POST /api/trips/t-1/membership': { requestId: 'mr-binh' },
    });
    renderAt(<WhoAreYou />, route);
    const continueBtn = await screen.findByRole('button', { name: 'Continue as Bình' });
    await userEvent.click(continueBtn);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    expect(calls.find((c) => c.path === '/api/trips/t-1/membership')?.body).toEqual({ participantId: PIDS.B });
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/pick')).toBe(false);
  });

  it('direct claim on non-matching guest row (Chi) calls POST /membership without POST /people/pick and lands on /j/tok-1/owe', async () => {
    mockMedia({ wide: false });
    vi.stubGlobal('scrollTo', vi.fn());
    let pick: string | null = null;
    let claimed = false;
    const { calls } = mockApi({
      'GET /api/me': {
        user: { id: 'u-dung', email: 'dung@example.com', name: 'Dũng', consentAt: '2026-10-12T00:00:00.000Z', providers: ['google'] },
        signIn: { zalo: false },
      },
      'GET /api/links/tok-1': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'group' },
      'GET /api/trips/t-1': () =>
        Response.json({
          ...guestChiView(),
          suggestions: [],
          payments: [],
          me: { kind: 'guest', participantId: pick, participantPending: false, isOrganiser: false, hasPendingMembershipRequest: claimed },
        } satisfies Partial<TripView>),
      'GET /api/trips/t-1/version': { version: 3 },
      'GET /api/me/bank': null,
      'GET /api/trips/t-1/people/picker': signedIn({ account: { name: 'Dũng', needsGender: false } }),
      'POST /api/trips/t-1/membership': (init: RequestInit | undefined) => {
        pick = JSON.parse(String(init?.body)).participantId;
        claimed = true;
        return Response.json({ requestId: 'mr-chi' }, { status: 201 });
      },
    });
    renderAt(<App />, { route: '/j/tok-1', path: '*' });

    await userEvent.click(await screen.findByRole('radio', { name: 'Chi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue as Chi' }));

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/tok-1\/owe$/));
    expect(await screen.findByText('You asked to claim Chi. A member will approve it.')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/api/trips/t-1/membership')?.body).toEqual({ participantId: PIDS.C });
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/pick')).toBe(false);
  });

  it('direct claim PROPOSAL_PENDING handles waiting (calls pick) vs approved (skips pick)', async () => {
    const waitingCalls = mockApi({
      'GET /api/me': {
        user: { id: 'u-dung', email: null, name: 'Dũng', consentAt: null, providers: ['zalo'] },
        signIn: { zalo: true },
      },
      'GET /api/trips/t-1/people/picker': signedIn(),
      'POST /api/trips/t-1/membership': () =>
        Response.json(
          { error: { code: 'PROPOSAL_PENDING', message: 'Someone already said this is you.', proposalId: 'pr-7', requestedByName: 'Minh' } },
          { status: 409 },
        ),
      'POST /api/me/proposals/pr-7/accept': { status: 'waiting' },
      'POST /api/trips/t-1/people/pick': null,
    });
    const first = renderAt(<WhoAreYou />, route);
    await userEvent.click(await screen.findByRole('radio', { name: 'Chi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue as Chi' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    expect(waitingCalls.calls.find((c) => c.path === '/api/trips/t-1/people/pick')?.body).toEqual({ participantId: PIDS.C });
    first.unmount();

    const approvedCalls = mockApi({
      'GET /api/me': {
        user: { id: 'u-dung', email: null, name: 'Dũng', consentAt: null, providers: ['zalo'] },
        signIn: { zalo: true },
      },
      'GET /api/trips/t-1/people/picker': signedIn(),
      'POST /api/trips/t-1/membership': () =>
        Response.json(
          { error: { code: 'PROPOSAL_PENDING', message: 'Someone already said this is you.', proposalId: 'pr-8', requestedByName: 'Minh' } },
          { status: 409 },
        ),
      'POST /api/me/proposals/pr-8/accept': { status: 'approved' },
    });
    renderAt(<WhoAreYou />, route);
    await userEvent.click(await screen.findByRole('radio', { name: 'Chi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue as Chi' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    expect(approvedCalls.calls.some((c) => c.path === '/api/me/proposals/pr-8/accept')).toBe(true);
    expect(approvedCalls.calls.some((c) => c.path === '/api/trips/t-1/people/pick')).toBe(false);
  });

  it('when signed in, member row is outside radiogroup, non-interactive, shows "Has an account", and does not open SignInSheet', async () => {
    mockApi({
      'GET /api/me': {
        user: { id: 'u-dung', email: null, name: 'Dũng', consentAt: null, providers: ['zalo'] },
        signIn: { zalo: true },
      },
      'GET /api/trips/t-1/people/picker': signedIn(),
    });
    renderAt(<WhoAreYou />, route);
    const radiogroup = await screen.findByRole('radiogroup', { name: 'Who are you?' });
    expect(within(radiogroup).queryByText('Minh')).toBeNull();
    expect(screen.queryByRole('link', { name: /Minh/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Minh/ })).toBeNull();
    const minh = screen.getByText('Minh');
    const row = minh.closest('.fsl-who__row--member') as HTMLElement;
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(within(row).getByText('Has an account')).toBeInTheDocument();
    await userEvent.click(minh);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('rejoin + guest radios support ArrowDown / ArrowUp roving tabIndex and wrap around skipping member rows', async () => {
    mockApi({
      'GET /api/me': {
        user: { id: 'u-an', email: null, name: 'An', consentAt: null, providers: ['zalo'] },
        signIn: { zalo: true },
      },
      'GET /api/trips/t-1/people/picker': signedIn({
        account: { name: 'An', needsGender: false },
        myLeftName: { id: PIDS.A, name: 'An' },
        people: picker().people.filter((p) => p.id !== PIDS.A).map((p) => ({ ...p, lastUsedHere: false })),
      }),
    });
    renderAt(<WhoAreYou />, route);
    const radiogroup = await screen.findByRole('radiogroup', { name: 'Who are you?' });
    const radios = within(radiogroup).getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual([
      expect.stringContaining('An'),
      expect.stringContaining('Bình'),
      expect.stringContaining('Chi'),
    ]);
    const [rejoinRadio, binhRadio, chiRadio] = radios as [HTMLElement, HTMLElement, HTMLElement];
    expect(rejoinRadio).toHaveAttribute('tabindex', '0');
    expect(binhRadio).toHaveAttribute('tabindex', '-1');
    expect(chiRadio).toHaveAttribute('tabindex', '-1');

    rejoinRadio.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(binhRadio).toHaveAttribute('aria-checked', 'true');
    expect(binhRadio).toHaveAttribute('tabindex', '0');
    expect(binhRadio).toHaveFocus();

    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    expect(chiRadio).toHaveAttribute('aria-checked', 'true');
    expect(chiRadio).toHaveFocus();
  });
});

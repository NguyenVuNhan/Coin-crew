import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PersonSummary } from '@cc/core-groups';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { PersonScreen } from '../PersonScreen';

const me = () => ({
  user: { id: 'u-owner', email: 'owner@example.com', name: 'Owner', consentAt: '2026-10-12T00:00:00.000Z' },
});

const guestMinh: PersonSummary = {
  key: 'p:p-minh',
  name: 'Minh',
  nickname: null,
  userId: null,
  groupLabel: 'Đà Lạt',
  total: 50000,
  items: [
    {
      tripId: 't-dl',
      tripName: 'Đà Lạt',
      kind: 'group',
      amount: 50000,
      oldestOpenAt: '2026-10-01T00:00:00.000Z',
      ownerPid: 'dl-o',
      otherPid: 'dl-m',
    },
  ],
  waiting: [],
  linked: [],
};

const candidateMinhN: PersonSummary = {
  key: 'p:p-minhn',
  name: 'Minh N',
  nickname: null,
  userId: null,
  groupLabel: 'Đà Lạt',
  total: 20000,
  items: [
    {
      tripId: 't-dl',
      tripName: 'Đà Lạt',
      kind: 'group',
      amount: 20000,
      oldestOpenAt: '2026-10-01T00:00:00.000Z',
      ownerPid: 'dl-o',
      otherPid: 'dl-mn',
    },
  ],
  waiting: [],
  linked: [],
};

const candidateLinh: PersonSummary = {
  key: 'p:p-linh',
  name: 'Linh',
  nickname: null,
  userId: null,
  groupLabel: 'Đà Lạt',
  total: 10000,
  items: [
    {
      tripId: 't-dl',
      tripName: 'Đà Lạt',
      kind: 'group',
      amount: 10000,
      oldestOpenAt: '2026-10-01T00:00:00.000Z',
      ownerPid: 'dl-o',
      otherPid: 'dl-l',
    },
  ],
  waiting: [],
  linked: [],
};

const mergeOptions = {
  person: { key: 'p:p-minh', groups: [{ tripId: 't-dl', tripName: 'Đà Lạt', kind: 'group', participantId: 'dl-m', name: 'Minh', canRename: true }] },
  candidates: [
    {
      key: 'p:p-minhn', name: 'Minh N', nickname: null, avatarUrl: null, signIn: null,
      groups: [{ tripId: 't-dl', tripName: 'Đà Lạt', kind: 'group' }], similar: true,
      plan: { ok: true, tag: 'merge', steps: [{ kind: 'merge', tripId: 't-dl', tripName: 'Đà Lạt', fromPid: 'dl-mn', intoPid: 'dl-m' }] },
    },
    {
      key: 'p:p-linh', name: 'Linh', nickname: null, avatarUrl: null, signIn: null,
      groups: [{ tripId: 't-dl', tripName: 'Đà Lạt', kind: 'group' }], similar: false,
      plan: { ok: true, tag: 'merge', steps: [{ kind: 'merge', tripId: 't-dl', tripName: 'Đà Lạt', fromPid: 'dl-l', intoPid: 'dl-m' }] },
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PersonScreen merge & unmerge', () => {
  // The old bare-name sheet was replaced by MergePicker (person-merge-picker spec): candidates and
  // their plans come from merge-options, and a pick is confirmed before POST /api/me/people/merge.
  it('merge picker lists similar names first, confirms, then navigates', async () => {
    const { calls } = mockApi({
      'GET /api/me': me(),
      'GET /api/me/people/summary': { incomplete: false, people: [guestMinh, candidateLinh, candidateMinhN] },
      'GET /api/me/people/p%3Ap-minh/merge-options': mergeOptions,
      'POST /api/me/people/merge': { key: 'p:p-merged', proposals: [] },
    });

    renderAt(<PersonScreen />, { route: '/people/p%3Ap-minh', path: '/people/:key' });

    await userEvent.click(await screen.findByTestId('person-merge'));
    const pickMinhN = await screen.findByTestId('merge-pick-p:p-minhn');
    const pickIds = screen.getAllByTestId(/^merge-pick-/).map((el) => el.getAttribute('data-testid'));
    expect(pickIds.indexOf('merge-pick-p:p-minhn')).toBeLessThan(pickIds.indexOf('merge-pick-p:p-linh'));

    await userEvent.click(pickMinhN);
    await userEvent.click(await screen.findByTestId('merge-confirm'));

    await waitFor(() => {
      expect(calls).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ method: 'POST', path: '/api/me/people/merge', body: { keys: ['p:p-minh', 'p:p-minhn'] } }),
        ]),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/people/p%3Ap-merged');
    });
  });

  it('signed-in candidates are disabled when this person is signed in', async () => {
    const signedInPerson: PersonSummary = {
      key: 'u:u-minh',
      name: 'Minh',
      nickname: null,
      userId: 'u-minh',
      groupLabel: null,
      total: 50000,
      items: [],
      waiting: [],
      linked: [],
    };

    mockApi({
      'GET /api/me': me(),
      'GET /api/me/people/summary': {
        incomplete: false,
        people: [signedInPerson, candidateMinhN],
      },
    });

    renderAt(<PersonScreen />, {
      route: '/people/u%3Au-minh',
      path: '/people/:key',
    });

    expect(await screen.findByRole('heading', { level: 2, name: 'Minh' })).toBeInTheDocument();

    // for a u: person, the person-merge button is absent
    expect(screen.queryByTestId('person-merge')).not.toBeInTheDocument();
  });

  it('linked entries can be split off', async () => {
    const personWithLinked: PersonSummary = {
      ...guestMinh,
      linked: [
        {
          participantId: 'g-minh',
          name: 'Minh',
          tripName: 'Đà Lạt',
          kind: 'group',
        },
      ],
    };

    const { calls } = mockApi({
      'GET /api/me': me(),
      'GET /api/me/people/summary': {
        incomplete: false,
        people: [personWithLinked],
      },
      'DELETE /api/me/people/link/g-minh': null,
    });

    renderAt(<PersonScreen />, {
      route: '/people/p%3Ap-minh',
      path: '/people/:key',
    });

    expect(await screen.findByText('Merged here')).toBeInTheDocument();
    expect(screen.getByText('Minh · Đà Lạt')).toBeInTheDocument();

    const unmergeBtn = screen.getByTestId('unmerge-g-minh');
    expect(unmergeBtn).toHaveTextContent('Split Minh off');

    await userEvent.click(unmergeBtn);

    await waitFor(() => {
      expect(calls).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            method: 'DELETE',
            path: '/api/me/people/link/g-minh',
          }),
        ]),
      );
    });
  });
});

describe('PersonScreen merge & unmerge feedback', () => {
  const withLinked: PersonSummary = {
    ...guestMinh,
    linked: [{ participantId: 'g-minh', name: 'Minh', tripName: 'Đà Lạt', kind: 'group' }],
  };
  const failure = () => Response.json({ error: { code: 'VALIDATION', message: 'Not a merge' } }, { status: 422 });

  it('a failed merge shows the error in the sheet and keeps it open', async () => {
    mockApi({
      'GET /api/me': me(),
      'GET /api/me/people/summary': { incomplete: false, people: [guestMinh, candidateMinhN] },
      'GET /api/me/people/p%3Ap-minh/merge-options': mergeOptions,
      'POST /api/me/people/merge': failure,
    });
    renderAt(<PersonScreen />, { route: '/people/p%3Ap-minh', path: '/people/:key' });
    await userEvent.click(await screen.findByTestId('person-merge'));
    await userEvent.click(await screen.findByTestId('merge-pick-p:p-minhn'));
    await userEvent.click(await screen.findByTestId('merge-confirm'));
    expect(await screen.findByText("Something here isn't right. Check it and try again.")).toBeInTheDocument();
    expect(screen.getByTestId('merge-confirm')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/people/p%3Ap-minh');
  });

  it('a merge shows a snackbar; a request shows "Request sent"', async () => {
    mockApi({
      'GET /api/me': me(),
      'GET /api/me/people/summary': { incomplete: false, people: [guestMinh, candidateMinhN] },
      'GET /api/me/people/p%3Ap-minh/merge-options': mergeOptions,
      'POST /api/me/people/merge': { key: 'p:p-minh', proposals: [] },
    });
    renderAt(<PersonScreen />, { route: '/people/p%3Ap-minh', path: '/people/:key' });
    await userEvent.click(await screen.findByTestId('person-merge'));
    await userEvent.click(await screen.findByTestId('merge-pick-p:p-minhn'));
    await userEvent.click(await screen.findByTestId('merge-confirm'));
    expect(await screen.findByRole('status')).toHaveTextContent('Merged');
  });

  it('unmerge disables the row while sending, then shows a snackbar', async () => {
    let answer: (r: Response) => void = () => {};
    const { calls } = mockApi({
      'GET /api/me': me(),
      'GET /api/me/people/summary': { incomplete: false, people: [withLinked] },
      'DELETE /api/me/people/link/g-minh': () => new Promise<Response>((resolve) => { answer = resolve; }),
    });
    renderAt(<PersonScreen />, { route: '/people/p%3Ap-minh', path: '/people/:key' });
    const btn = await screen.findByTestId('unmerge-g-minh');
    await userEvent.click(btn);
    await waitFor(() => expect(screen.getByTestId('unmerge-g-minh')).toBeDisabled());
    await userEvent.click(screen.getByTestId('unmerge-g-minh'));
    expect(calls.filter((c) => c.method === 'DELETE').length).toBe(1);
    answer(new Response(null, { status: 204 }));
    expect(await screen.findByRole('status')).toHaveTextContent('Minh split off');
  });

  it('a failed unmerge shows the error under its row', async () => {
    mockApi({
      'GET /api/me': me(),
      'GET /api/me/people/summary': { incomplete: false, people: [withLinked] },
      'DELETE /api/me/people/link/g-minh': failure,
    });
    renderAt(<PersonScreen />, { route: '/people/p%3Ap-minh', path: '/people/:key' });
    await userEvent.click(await screen.findByTestId('unmerge-g-minh'));
    expect(await screen.findByText("Something here isn't right. Check it and try again.")).toBeInTheDocument();
    expect(screen.getByTestId('unmerge-g-minh')).not.toBeDisabled();
  });
});

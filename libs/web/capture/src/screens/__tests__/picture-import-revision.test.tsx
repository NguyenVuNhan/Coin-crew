import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BankLinesInput } from '@cc/core-capture';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { checkView, pictureFile, pictureText } from '../../test/pictures';
import { baseRoutes } from '../../test/resultApi';
import { PictureImportScreen } from '../PictureImportScreen';

const BASE = '/api/me/personal/imports/bank';

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

/** One payment a minute, newest first, each balance following from the one below it. */
const cards = (count: number) =>
  Array.from({ length: count }, (_, i) => {
    const minute = 1_200 - i;
    const time = [Math.floor(minute / 60), minute % 60, 5].map((n) => String(n).padStart(2, '0')).join(':');
    const balance = (500_000 + i * 1_000).toLocaleString('en-US');
    return `So du TK VCB 1234567890 -1,000 VND luc 31-08-2026 ${time}. So du ${balance} VND. Ref MBVCB.${1_000 + i}.ABC.CT tu 1234567890 NGUYEN VAN A toi CONG TY B`;
  });

it('a check of more than 200 lines can still replace its gaps, in the last part only', async () => {
  const many = pictureText(cards(201));
  const api = mockApi({
    ...baseRoutes(checkView()),
    [`POST ${BASE}`]: { id: 'check-1' },
    [`PUT ${BASE}/check-1/lines`]: (init: RequestInit | undefined) => {
      const body = JSON.parse(String(init?.body)) as BankLinesInput;
      if (!body.last) return new Response(null, { status: 204 });
      return Response.json(checkView({ revision: 'r1', gaps: body.gaps.map((g) => ({ ...g, accepted: false })) }));
    },
    [`GET ${BASE}/check-1`]: checkView({ revision: 'r1' }),
  });
  const platform = fakePlatform({
    kind: 'web', apiBase: '', pictureReading: fakeReading([many, pictureText()]),
    pickFiles: async () => [pictureFile('a.png')],
  });
  renderAt(<PictureImportScreen />, { route: '/import/pictures', path: '/import/pictures/:id?', platform });
  const puts = () => api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/lines')).map((c) => c.body as BankLinesInput);

  await userEvent.click(await screen.findByTestId('pictures-choose'));
  await waitFor(() => expect(puts()).toHaveLength(2));
  expect(puts().map(({ complete, last }) => ({ complete, last }))).toEqual([
    { complete: false, last: false }, { complete: true, last: true },
  ]);

  await screen.findByTestId('pictures-result');
  await userEvent.click(screen.getByTestId('pictures-choose'));
  await waitFor(() => expect(puts()).toHaveLength(4));
  expect(puts().slice(2).map(({ complete, last, baseRevision }) => ({ complete, last, baseRevision }))).toEqual([
    { complete: false, last: false, baseRevision: 'r1' }, { complete: true, last: true, baseRevision: 'r1' },
  ]);
}, 20_000);

it.each(['cancel', 'other phone'])('keeps gaps and unread counts after an incomplete local history (%s)', async (reason) => {
  const puts: BankLinesInput[] = [];
  const view = checkView({ revision: 'r1' });
  mockApi({
    ...baseRoutes(view),
    [`POST ${BASE}`]: { id: 'check-1' },
    [`GET ${BASE}/check-1`]: view,
    [`PUT ${BASE}/check-1/lines`]: (init: RequestInit | undefined) => {
      const body = JSON.parse(String(init?.body)) as BankLinesInput;
      puts.push(body);
      if (!body.last) return new Response(null, { status: 204 });
      if (puts.length === 1) return Response.json(view);
      if (reason === 'cancel') throw new Error('connection lost');
      return Response.json({ ...view, revision: 'r2', unreadCards: 2 });
    },
  });
  const platform = fakePlatform({
    kind: 'web', apiBase: '',
    pictureReading: fakeReading([pictureText(), reason === 'cancel' ? pictureText(cards(201)) : pictureText(), pictureText()]),
    pickFiles: async () => [pictureFile('a.png')],
  });
  renderAt(<PictureImportScreen />, { route: '/import/pictures', path: '/import/pictures/:id?', platform });
  const choose = async () => userEvent.click(await screen.findByTestId('pictures-choose'));
  await choose();
  await screen.findByTestId('pictures-result');
  await choose();
  if (reason === 'cancel') {
    await userEvent.click(await screen.findByRole('button', { name: /Cancel|Hủy/ }));
    expect(puts.map((p) => p.last)).toEqual([true, false, true]);
  }
  await choose();
  await waitFor(() => expect(puts).toHaveLength(reason === 'cancel' ? 4 : 3));
  expect(puts.at(-1)?.complete).toBe(false);
});

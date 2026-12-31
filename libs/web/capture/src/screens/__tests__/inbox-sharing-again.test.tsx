import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { InboxScreen } from '../InboxScreen';

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const fresh = {
  answers: { messages: null, bookingPictures: null, samples: null },
  available: { messages: true, bookingPictures: true, samples: false },
  askAgain: [],
};

function setup(askAgain: string[], withItem = false) {
  const date = '2026-12-09';
  const item = { id: 'c', kind: 'capture', dueOn: date, status: 'waiting', waitingDays: 1,
    capture: { draft: { amount: 100, currency: 'VND', type: 'expense', tags: [], occurredAt: date },
      meta: { source: 'Test' }, flags: [], looksFine: true } };
  const api = mockApi({
    'GET /api/me/personal/inbox': {
      days: withItem ? [{ date, items: [item], fineCount: 1 }] : [],
      dismissed: [], notPayment: [], oldestWaitingDays: 0,
    },
    'GET /api/me/personal/wallets': { wallets: [] },
    'GET /api/me/personal/categories': { categories: [], recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/sharing': { ...fresh, askAgain },
    'PATCH /api/me/sharing': () => {
      askAgain = askAgain.slice(1);
      return Response.json({ ...fresh, askAgain });
    },
  });
  renderAt(<InboxScreen />, { route: '/inbox' });
  act(() => setLang('vi', false));
  return api;
}

it.each([true, false])('opens choices above inbox content, with item %s', async (withItem) => {
  setup(['messages'], withItem);
  const card = await screen.findByTestId('inbox-sharing-again');
  const content = await screen.findByTestId(withItem ? 'inbox-day-2026-12-09' : 'inbox-empty-settings');
  expect(card.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByText('Xem lựa chọn'));
  expect(await screen.findByTestId('data-sharing-sheet')).toBeVisible();
});

it('turns off each outdated choice in order and removes the card', async () => {
  const api = setup(['messages', 'bookingPictures']);
  fireEvent.click(await screen.findByText('Để tắt'));
  await waitFor(() => expect(screen.queryByTestId('inbox-sharing-again')).toBeNull());
  expect(api.calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([
    { purpose: 'messages', choice: 'no', textVersion: 1 },
    { purpose: 'bookingPictures', choice: 'no', textVersion: 1 },
  ]);
});

it('shows no card when none need reconfirming', async () => {
  setup([]);
  await screen.findByTestId('inbox-empty-settings');
  expect(screen.queryByTestId('inbox-sharing-again')).toBeNull();
});

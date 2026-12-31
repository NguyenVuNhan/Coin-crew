import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { mockMedia } from '../../test/media';
import { AccountMenu } from '../AccountMenu';

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const fresh = {
  answers: { messages: null, bookingPictures: null, samples: null },
  available: { messages: true, bookingPictures: true, samples: false },
  askAgain: [],
};
const failed = () => Response.json({ error: { code: 'INTERNAL' } }, { status: 500 });

async function open(data: unknown) {
  mockMedia({ wide: true });
  const api = mockApi({
    'GET /api/me': { user: { id: 'u', name: 'Test', providers: ['google'] },
      signIn: { zalo: false }, mergeRequests: { incoming: [], outgoing: [] } },
    'GET /api/me/sharing': data,
  });
  renderAt(<AccountMenu />);
  act(() => setLang('vi', false));
  const button = await screen.findByRole('button', { name: 'Tài khoản' });
  expect(api.calls.some((c) => c.path === '/api/me/sharing')).toBe(false);
  fireEvent.click(button);
  return screen.findByTestId('account-data-sharing');
}

it('appears just before privacy, opens sharing and restores focus', async () => {
  const row = await open(fresh);
  await waitFor(() => expect(row).toHaveTextContent('Đang tắt'));
  expect(row.nextElementSibling).toHaveAttribute('href', '/privacy');
  fireEvent.click(row);
  await screen.findByTestId('data-sharing-sheet');
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.getByTestId('account-data-sharing')).toHaveFocus());
});

it('counts enabled choices', async () => {
  const row = await open({ ...fresh, answers: { messages: 'yes', samples: 'yes', bookingPictures: 'no' } });
  await waitFor(() => expect(row).toHaveTextContent('Đang bật 2'));
});

it('omits the status if answers could not be loaded', async () => {
  const row = await open(failed);
  expect(row).toHaveTextContent(/^Chia sẻ dữ liệu$/);
});

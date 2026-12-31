import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { DataSharingSheet } from '../DataSharingSheet';

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const fresh = {
  answers: { messages: null, bookingPictures: null, samples: null },
  available: { messages: true, bookingPictures: true, samples: false },
  askAgain: [],
};
const failed = () => Response.json({ error: { code: 'INTERNAL' } }, { status: 500 });

function setup(get: unknown = fresh, patch: unknown = failed) {
  const api = mockApi({ 'GET /api/me/sharing': get, 'PATCH /api/me/sharing': patch });
  renderAt(<DataSharingSheet open onClose={() => {}} />);
  act(() => setLang('vi', false));
  return api;
}
const pictures = () => screen.getByTestId('sharing-booking-pictures');

it('starts with all three off, explains unavailable uses, limits and exclusions', async () => {
  setup();
  await waitFor(() => expect(pictures()).toBeEnabled());
  expect(screen.getAllByRole('switch')).toHaveLength(3);
  for (const toggle of screen.getAllByRole('switch')) {
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toBeEnabled();
  }
  expect(screen.getByText(/Ảnh tin ngân hàng, hóa đơn/)).toBeVisible();
  expect(screen.getByText(/Không gồm:/)).toBeVisible();
  expect(screen.getByText('Hiện chưa dùng, nên chưa gửi gì đi.')).toBeVisible();
});

it('sends a single versioned PATCH and ignores a second tap while saving', async () => {
  let finish!: (r: Response) => void;
  const api = setup(fresh, () => new Promise<Response>((resolve) => { finish = resolve; }));
  await waitFor(() => expect(pictures()).toBeEnabled());
  fireEvent.click(pictures());
  await waitFor(() => expect(pictures()).toBeDisabled());
  fireEvent.click(screen.getByTestId('sharing-samples'));
  expect(api.calls.filter((c) => c.method === 'PATCH')).toEqual([{
    path: '/api/me/sharing', method: 'PATCH', body: { purpose: 'bookingPictures', choice: 'yes', textVersion: 1 },
  }]);
  finish(Response.json({ ...fresh, answers: { ...fresh.answers, bookingPictures: 'yes' } }));
  await waitFor(() => expect(pictures()).toBeEnabled());
  expect(pictures()).toHaveAttribute('aria-checked', 'true');
});

it('rolls back and reports a failed save', async () => {
  setup();
  await waitFor(() => expect(pictures()).toBeEnabled());
  fireEvent.click(pictures());
  await screen.findByRole('alert');
  expect(pictures()).toHaveAttribute('aria-checked', 'false');
});

it('disables all switches during loading and on failure and offers retry', async () => {
  let finish!: (r: Response) => void;
  setup(() => new Promise<Response>((resolve) => { finish = resolve; }));
  for (const toggle of screen.getAllByRole('switch')) expect(toggle).toBeDisabled();
  finish(failed());
  expect(await screen.findByText('Thử lại')).toBeVisible();
  for (const toggle of screen.getAllByRole('switch')) expect(toggle).toBeDisabled();
});

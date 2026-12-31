// @vitest-environment jsdom
import '@cc/web-shared/test/setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import * as qrUtil from '@cc/web-util/qr';
import type { TripView } from '@cc/core';
import { ExpenseForm } from '../screens/ExpenseForm';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

const view: TripView = {
  trip: { id: 't-1', name: 'Test club', currency: 'VND', preset: 'sport', fewestTransfers: true, archived: false, version: 1, total: 0 },
  me: { kind: 'member', participantId: 'p-1', participantPending: false, isOrganiser: true, isAdmin: true },
  people: [{ id: 'p-1', name: 'An', status: 'active', isMember: true, isOrganiser: true, bank: 'approved', gender: 'F' }],
  expenses: [],
  payments: [],
  balances: { 'p-1': 0 },
  suggestions: [],
  myBalance: null,
  approvals: [],
  links: { group: 'g', view: 'v' },
  locations: [],
  aiBookingExtract: false,
  aiBookingAsk: true,
};

const sharing = {
  answers: { messages: null, bookingPictures: null, samples: null },
  available: { messages: true, bookingPictures: true, samples: false },
  askAgain: [],
};
const failed = () => Response.json({ error: { code: 'INTERNAL' } }, { status: 500 });
const extracted = () => Response.json({ extracted: { clubName: 'New club', bookingCode: 'BK-1' } });

async function setup({
  trip = view,
  patch = sharing,
  extract = extracted,
}: { trip?: TripView; patch?: unknown; extract?: () => Response } = {}) {
  vi.spyOn(qrUtil, 'compressBookingImage').mockResolvedValue('data:image/webp;base64,AAAA');
  const api = mockApi({
    'GET /api/trips/t-1': trip,
    'PATCH /api/me/sharing': patch,
    'POST /api/trips/t-1/sport-booking/extract': extract,
  });
  const { container } = renderAt(<ExpenseForm />, {
    route: '/t/t-1/expenses/new?mode=planning',
    path: '/t/:tripId/expenses/new',
  });
  const title = (await screen.findByLabelText(/What for/i)) as HTMLInputElement;
  fireEvent.change(title, { target: { value: 'Tuesday game' } });
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['i'], 'booking.png', { type: 'image/png' })] } });
  return { api, title };
}

type Api = Awaited<ReturnType<typeof setup>>['api'];
const sent = (api: Api) => api.calls.filter((c) => c.path.endsWith('/extract'));
const stored = (api: Api) => api.calls.filter((c) => c.method === 'PATCH').map((c) => c.body);
const attached = () => screen.queryByRole('button', { name: /^Cancel$/ });
const code = () => (screen.getByLabelText(/Booking code/i) as HTMLInputElement).value;
const question = () => screen.queryByTestId('booking-picture-ask');
const closed = () => waitFor(() => expect(question()).toBeNull());

describe('booking picture question', () => {
  it('asks: the picture is attached and nothing is sent yet', async () => {
    const { api } = await setup();
    await screen.findByTestId('booking-picture-ask');
    expect(sent(api)).toHaveLength(0);
    expect(stored(api)).toHaveLength(0);
  });

  it('allow: stores yes, then sends the picture once and fills the form', async () => {
    const { api } = await setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Allow reading pictures' }));
    await waitFor(() => expect(code()).toBe('BK-1'));
    expect(stored(api)).toEqual([{ purpose: 'bookingPictures', choice: 'yes', textVersion: 1 }]);
    expect(sent(api)).toHaveLength(1);
    await closed();
  });

  it('attach only: stores no, keeps the picture and never sends it', async () => {
    const { api } = await setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Only attach the picture' }));
    await closed();
    expect(stored(api)).toEqual([{ purpose: 'bookingPictures', choice: 'no', textVersion: 1 }]);
    expect(sent(api)).toHaveLength(0);
    expect(attached()).not.toBeNull();
  });

  it('closing: stores nothing and keeps the picture and the typed fields', async () => {
    const { api, title } = await setup();
    await screen.findByTestId('booking-picture-ask');
    fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
    await closed();
    expect(stored(api)).toHaveLength(0);
    expect(sent(api)).toHaveLength(0);
    expect(attached()).not.toBeNull();
    expect(title.value).toBe('Tuesday game');
  });

  it('a failed yes keeps the question open with the error and sends nothing', async () => {
    const { api } = await setup({ patch: failed });
    fireEvent.click(await screen.findByRole('button', { name: 'Allow reading pictures' }));
    await screen.findByRole('alert');
    expect(question()).not.toBeNull();
    expect(sent(api)).toHaveLength(0);
  });

  it('a 403 SHARING_OFF from reading keeps everything and shows no error', async () => {
    const { api, title } = await setup({
      trip: { ...view, aiBookingExtract: true, aiBookingAsk: false },
      extract: () => Response.json({ error: { code: 'SHARING_OFF', message: 'off' } }, { status: 403 }),
    });
    await waitFor(() => expect(sent(api)).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /Auto-fill/i })).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(attached()).not.toBeNull();
    expect(title.value).toBe('Tuesday game');
  });

  it('allowed already: no question, the picture is sent at once', async () => {
    const { api } = await setup({ trip: { ...view, aiBookingExtract: true, aiBookingAsk: false } });
    await waitFor(() => expect(code()).toBe('BK-1'));
    expect(question()).toBeNull();
    expect(sent(api)).toHaveLength(1);
  });

  it('neither: the picture is only attached', async () => {
    const { api } = await setup({ trip: { ...view, aiBookingAsk: false } });
    await waitFor(() => expect(attached()).not.toBeNull());
    expect(question()).toBeNull();
    expect(sent(api)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Auto-fill/i })).toBeNull();
  });
});

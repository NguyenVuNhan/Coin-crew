import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { ImportDetailView, ImportGroupPayment, ImportUndoResult } from '@cc/core-capture';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { UndoImportSheet } from '../UndoImportSheet';

afterEach(() => {
  vi.unstubAllGlobals();
});

const payment = (n: number, personName: string, tripName: string, open = true): ImportGroupPayment => ({
  tripId: 't' + n,
  paymentId: 'p' + n,
  personName,
  amount: 240000,
  open,
  tripName,
});

const detail: ImportDetailView = {
  id: 'imp',
  provider: 'sheet',
  firstDate: '2026-11-01',
  lastDate: '2026-11-30',
  rowCount: 0,
  sentCount: 0,
  unreadableCount: 0,
  status: 'done',
  createdAt: '2026-11-30T00:00:00.000Z',
  waiting: 0,
  confirmed: 0,
  undoPreview: { confirmed: 0, waiting: 0, replaced: 0, oversellWarnings: [] },
  groupPayments: [
    payment(1, 'Minh', 'Badminton Tuesday'),
    payment(2, 'An', 'Dinner'),
    payment(3, 'Binh', 'Old trip', false),
  ],
};

describe('UndoImportSheet with group payments', () => {
  it('undo revises each payment first, names the one that failed, and still finishes', async () => {
    const calls: string[] = [];
    mockApi({
      'GET /api/me/personal/imports/imp': detail,
      'POST /api/trips/t1/payments/p1/revise': () => {
        calls.push('p1');
        return Response.json({ error: { code: 'FORBIDDEN', message: 'No' } }, { status: 403 });
      },
      'POST /api/trips/t2/payments/p2/revise': () => {
        calls.push('p2');
        return new Response(null, { status: 204 });
      },
      'POST /api/me/personal/imports/imp/undo': () => {
        calls.push('undo');
        return Response.json({ done: true, removed: 0, import: { ...detail, status: 'undone' } } satisfies ImportUndoResult);
      },
    });
    const onClose = vi.fn();
    const onUndone = vi.fn();
    renderAt(<UndoImportSheet importId="imp" onClose={onClose} onUndone={onUndone} />);

    const list = await screen.findByTestId('undo-import-payments');
    expect(list).toHaveTextContent('Minh, 240.000₫, Badminton Tuesday');
    expect(list).toHaveTextContent('An, 240.000₫, Dinner');
    expect(list).not.toHaveTextContent('Binh');
    fireEvent.click(screen.getByTestId('undo-import-confirm'));

    const refused = await screen.findByTestId('undo-import-refused');
    expect(refused).toHaveTextContent('Minh, 240.000₫, Badminton Tuesday');
    expect(refused).not.toHaveTextContent('Dinner');
    expect(calls).toEqual(['p1', 'p2', 'undo']);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('undo-import-close'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onUndone).toHaveBeenCalledWith(0, 1);
  });
});

it('checks a lost payment response before completing undo', async () => {
  let revised = false;
  const onUndone = vi.fn();
  mockApi({
    'GET /api/me/personal/imports/imp': () => Response.json({
      ...detail, groupPayments: [payment(1, 'Minh', 'Dinner', !revised)],
    }),
    'POST /api/trips/t1/payments/p1/revise': () => {
      revised = true;
      throw new Error('Response lost');
    },
    'POST /api/me/personal/imports/imp/undo': { done: true, removed: 0, import: detail },
  });
  renderAt(<UndoImportSheet importId="imp" onClose={vi.fn()} onUndone={onUndone} />);
  fireEvent.click(await screen.findByTestId('undo-import-confirm'));
  await waitFor(() => expect(onUndone).toHaveBeenCalledTimes(1));
  expect(screen.queryByTestId('undo-import-refused')).toBeNull();
});

it('identifies screenshots in the undo sheet', async () => {
  mockApi({ 'GET /api/me/personal/imports/imp': { ...detail, kind: 'pictures' } });
  renderAt(<UndoImportSheet importId="imp" onClose={vi.fn()} onUndone={vi.fn()} />);
  expect(await screen.findByTestId('undo-import-sheet')).toBeInTheDocument();
  await screen.findByTestId('undo-import-payments');
  expect(screen.getByTestId('undo-import-sheet')).toHaveTextContent('Screenshots');
});

it('keeps undo retryable when a payment never reached the server', async () => {
  let attempts = 0;
  const onUndone = vi.fn();
  const undo = vi.fn(() => Response.json({ done: true, removed: 0, import: detail }));
  mockApi({
    'GET /api/me/personal/imports/imp': detail,
    'POST /api/trips/t1/payments/p1/revise': null,
    'POST /api/trips/t2/payments/p2/revise': () => {
      if (++attempts === 1) throw new Error('Offline');
      return new Response(null, { status: 204 });
    },
    'POST /api/me/personal/imports/imp/undo': undo,
  });
  renderAt(<UndoImportSheet importId="imp" onClose={vi.fn()} onUndone={onUndone} />);
  fireEvent.click(await screen.findByTestId('undo-import-confirm'));
  await screen.findByRole('alert');
  expect(undo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('undo-import-confirm'));
  await waitFor(() => expect(onUndone).toHaveBeenCalledTimes(1));
  expect(undo).toHaveBeenCalledTimes(1);
});

it('explains that undo deletes the bank check', async () => {
  mockApi({ 'GET /api/me/personal/imports/imp': { ...detail, kind: 'pictures' } });
  renderAt(<UndoImportSheet importId="imp" onClose={vi.fn()} onUndone={vi.fn()} />);
  expect(await screen.findByText('Undo also deletes this bank check.')).toBeInTheDocument();
});

it('counts only successful reversals separately from personal entries', async () => {
  const onUndone = vi.fn();
  mockApi({
    'GET /api/me/personal/imports/imp': detail,
    'POST /api/trips/t1/payments/p1/revise': null,
    'POST /api/trips/t2/payments/p2/revise': null,
    'POST /api/me/personal/imports/imp/undo': { done: true, removed: 0, import: detail },
  });
  renderAt(<UndoImportSheet importId="imp" onClose={vi.fn()} onUndone={onUndone} />);
  fireEvent.click(await screen.findByTestId('undo-import-confirm'));
  await waitFor(() => expect(onUndone).toHaveBeenCalledWith(0, 2));
});

it('refreshes new payments and waits for another confirmation', async () => {
  let changed = false;
  const onUndone = vi.fn();
  mockApi({
    'GET /api/me/personal/imports/imp': () => Response.json({
      ...detail, groupPayments: changed ? [payment(4, 'Mai', 'Lunch')] : [],
    }),
    'POST /api/trips/t4/payments/p4/revise': null,
    'POST /api/me/personal/imports/imp/undo': () => {
      if (changed) return Response.json({ done: true, removed: 0, import: detail });
      changed = true;
      return Response.json({ error: { code: 'CONFLICT', paymentsChanged: true } }, { status: 409 });
    },
  });
  renderAt(<UndoImportSheet importId="imp" onClose={vi.fn()} onUndone={onUndone} />);
  fireEvent.click(await screen.findByTestId('undo-import-confirm'));
  expect(await screen.findByTestId('undo-import-payments')).toHaveTextContent('Mai');
  expect(onUndone).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('undo-import-confirm'));
  await waitFor(() => expect(onUndone).toHaveBeenCalledWith(0, 1));
});

it('names entries kept by an earlier undo step when the last step finishes', async () => {
  let step = 0;
  mockApi({
    'GET /api/me/personal/imports/imp': { ...detail, groupPayments: [] },
    'POST /api/me/personal/imports/imp/undo': () => Response.json(++step === 1
      ? { done: false, kept: ['Lunch'], removed: 1, import: detail }
      : { done: true, removed: 0, import: detail }),
  });
  const onUndone = vi.fn();
  renderAt(<UndoImportSheet importId="imp" onClose={vi.fn()} onUndone={onUndone} />);
  fireEvent.click(await screen.findByTestId('undo-import-confirm'));
  expect(await screen.findByText(/later check changed.*Lunch/)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('undo-import-close'));
  expect(onUndone).toHaveBeenCalledWith(1);
});

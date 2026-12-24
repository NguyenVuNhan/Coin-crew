import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import type { EventView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { EventForm } from '../../components/EventForm';

vi.mock('@cc/web-util/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-util/localDate')>();
  return { ...actual, todayLocal: () => '2026-11-29' };
});

const wallet: WalletDetailView = {
  id: 'w-vnd', name: 'Tiền mặt', currency: 'VND', balance: 0, isDefault: true, kind: 'everyday',
  startAmount: 0, startDate: '2026-01-01', startCostVnd: null, vndValue: 0, icon: 'wallet',
  sortOrder: 0, archived: false, entryCount: 0, excludeFromReports: false,
};

const base: EventView = {
  id: 'ev-1', name: 'Da Lat', tagId: 'tag-1', tagName: 'dalat-281126', start: '2026-11-28', end: null,
  countsFrom: '2026-11-28', stoppedAt: null, groupIds: [], budgetId: null, createdAt: '2026-11-28T00:00:00.000Z',
};

beforeEach(() => {
  setLang('vi', false);
  mockApi({
    'GET /api/trips': [],
    'GET /api/me/personal/wallets': { wallets: [wallet] },
    'GET /api/me/personal/budgets': { budgets: [] },
  });
});

describe('Event edit form', () => {
  it('a stopped event keeps the phone date field hidden and says why the end is locked', async () => {
    const stopped = { ...base, end: '2026-11-29', stoppedAt: '2026-11-29T03:00:00.000Z' };
    renderAt(<EventForm open event={stopped} onClose={() => {}} onSaved={() => {}} />);
    const endInput = await screen.findByTestId('event-form-end');
    expect(endInput).toBeDisabled();
    expect(endInput.className).toContain('disabled:opacity-0');
    const hint = screen.getByTestId('event-form-stopped-hint');
    expect(hint).toHaveTextContent(/Tiếp tục|Resume/);
    expect(endInput).toHaveAttribute('aria-describedby', hint.id);
  });

  it('a running event has no stopped hint', async () => {
    renderAt(<EventForm open event={base} onClose={() => {}} onSaved={() => {}} />);
    await screen.findByTestId('event-form-end');
    expect(screen.queryByTestId('event-form-stopped-hint')).toBeNull();
  });

  it('a started event cannot clear its start date', async () => {
    renderAt(<EventForm open event={base} onClose={() => {}} onSaved={() => {}} />);
    await screen.findByTestId('event-form-start');
    expect(screen.queryByTestId('event-form-start-clear')).toBeNull();
  });

  it('an upcoming event can still clear its start date', async () => {
    renderAt(<EventForm open event={{ ...base, start: '2026-12-20', countsFrom: '2026-12-20' }} onClose={() => {}} onSaved={() => {}} />);
    expect(await screen.findByTestId('event-form-start-clear')).toBeInTheDocument();
  });
});

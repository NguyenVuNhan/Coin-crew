import { useState } from 'react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { EventMatch, EventView, ReportData, ReportPeriodWindow, ReportQuery, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { EventForm } from '@cc/web-events/components/EventForm';
import { EventDateRow } from '@cc/web-events/components/EventDateRow';
import { EntryEventRow } from '@cc/web-events/components/EntryEventRow';
import { TagBarsCard } from '@cc/web-reports/components/TagBarsCard';

vi.mock('@cc/web-util/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-util/localDate')>();
  return {
    ...actual,
    todayLocal: () => '2026-11-05',
  };
});

beforeEach(() => {
  localStorage.clear();
  setLang('vi', false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  setLang('vi', false);
});

const vndWallet: WalletDetailView = {
  id: 'w-vnd',
  name: 'Tiền mặt',
  currency: 'VND',
  balance: 5_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 5_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 5_000_000,
  icon: 'wallet',
  sortOrder: 0,
  archived: false,
  entryCount: 10,
  excludeFromReports: false,
};

const usdWallet: WalletDetailView = {
  ...vndWallet,
  id: 'w-usd',
  name: 'USD',
  currency: 'USD',
  isDefault: false,
};

function mockFormApi(wallets: WalletDetailView[] = [vndWallet]) {
  mockApi({
    'GET /api/trips': [],
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/budgets': { budgets: [] },
  });
}

describe('Events & tag report accessibility', () => {
  it('1. pre-event date input has aria-label from toggle text and toggle sets aria-controls when open', async () => {
    const user = userEvent.setup();
    mockFormApi();
    renderAt(<EventForm open onClose={() => {}} onSaved={() => {}} />);

    const startInput = await screen.findByTestId('event-form-start');
    fireEvent.change(startInput, { target: { value: '2026-11-20' } });

    const toggle = screen.getByTestId('event-form-counts-from-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).not.toHaveAttribute('aria-controls');

    await user.click(toggle);

    const countsFromInput = screen.getByTestId('event-form-counts-from');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', countsFromInput.id);
    expect(countsFromInput).toHaveAttribute('aria-label', toggle.textContent?.trim());
  });

  it('2a. EntryEventRow keeps focus when toggling on and off', async () => {
    const user = userEvent.setup();
    const ev: EventView = {
      id: 'ev-1',
      name: 'Đà Lạt',
      tagId: 'tag-1',
      tagName: 'Đà Lạt',
      start: '2026-11-05',
      end: '2026-11-10',
      countsFrom: '2026-11-01',
      stoppedAt: null,
      groupIds: [],
      budgetId: null,
      createdAt: '2026-11-01T00:00:00.000Z',
    };
    const match: EventMatch = { event: ev, mode: 'leadup' };

    function Harness() {
      const [on, setOn] = useState(false);
      return <EntryEventRow match={match} on={on} onToggle={setOn} />;
    }

    render(<Harness />);

    const addBtn = screen.getByRole('button', { name: /Đà Lạt/ });
    await user.click(addBtn);

    const removeBtn = screen.getByRole('button', { name: 'Bỏ khỏi Đà Lạt' });
    await waitFor(() => expect(removeBtn).toHaveFocus());

    await user.click(removeBtn);

    const addBtnAgain = screen.getByRole('button', { name: /Đà Lạt/ });
    await waitFor(() => expect(addBtnAgain).toHaveFocus());
  });

  it('2b, 3, 4. EventDateRow focuses input after clear, puts clear after input in DOM, and names clear per row', async () => {
    const user = userEvent.setup();

    function Harness() {
      const [value, setValue] = useState('2026-11-20');
      return (
        <EventDateRow
          id="date-start"
          label="Bắt đầu"
          value={value}
          emptyLabel="Hôm nay"
          testId="date-start"
          allowClear
          onChange={setValue}
        />
      );
    }

    render(<Harness />);

    const input = screen.getByTestId('date-start');
    const clearBtn = screen.getByTestId('date-start-clear');

    expect(clearBtn).toHaveAttribute('aria-label', 'Bỏ ngày Bắt đầu');
    expect(input.compareDocumentPosition(clearBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input.className).toContain('sm:opacity-100');
    expect(input.className).toContain('sm:static');

    await user.click(clearBtn);

    expect(screen.queryByTestId('date-start-clear')).not.toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it('5. EventForm associates range error, limit error, and group/currency containers', async () => {
    mockFormApi([vndWallet, usdWallet]);
    renderAt(<EventForm open onClose={() => {}} onSaved={() => {}} />);

    const startInput = await screen.findByTestId('event-form-start');
    const endInput = screen.getByTestId('event-form-end');

    // Groups container has role="group" labelled by its Label
    const groupsGroup = screen.getByRole('group', { name: 'With groups' });
    expect(groupsGroup).toBeInTheDocument();

    // Trigger range error (start > end)
    fireEvent.change(startInput, { target: { value: '2026-11-20' } });
    fireEvent.change(endInput, { target: { value: '2026-11-10' } });

    const rangeError = screen.getByTestId('event-form-range-error');
    expect(endInput).toHaveAttribute('aria-invalid', 'true');
    expect(endInput).toHaveAttribute('aria-describedby', rangeError.id);

    // Clear range error by picking valid end date
    fireEvent.change(endInput, { target: { value: '2026-11-25' } });
    expect(endInput).not.toHaveAttribute('aria-invalid');
    expect(endInput).not.toHaveAttribute('aria-describedby');

    // Limit input gets aria-invalid when invalid text is entered
    const limitInput = screen.getByTestId('event-form-limit');
    fireEvent.change(limitInput, { target: { value: 'abc' } });
    expect(limitInput).toHaveAttribute('aria-invalid', 'true');

    // Currency container has role="group" labelled by its Label
    const currencyGroup = await screen.findByRole('group', { name: 'Currency' });
    expect(currencyGroup).toBeInTheDocument();
  });

  it('6. TagBarsCard tabs have non-dangling aria-controls and >= 44px hit targets', async () => {
    const user = userEvent.setup();
    const tags: ReportData['tags'] = {
      expense: [{ tagId: 't1', name: 'Ăn uống', amount: 300_000, percent: 100, entryCount: 3 }],
      income: [{ tagId: 't2', name: 'Thưởng', amount: 500_000, percent: 100, entryCount: 1 }],
      hasMultiTagOverlap: false,
    };
    const period: ReportPeriodWindow = {
      mode: 'month',
      from: '2026-11-01',
      to: '2026-11-30',
      effectiveTo: '2026-11-05',
      inProgress: true,
      granularity: 'day',
      previous: { from: '2026-10-01', to: '2026-10-31', effectiveTo: '2026-10-05' },
      baselines: [],
    };
    const query: ReportQuery = {
      mode: 'month',
      month: '2026-11',
      includeGroups: true,
    };

    render(
      <MemoryRouter>
        <TagBarsCard
          tags={tags}
          period={period}
          query={query}
          currency="VND"
          approximate={false}
          events={[]}
        />
      </MemoryRouter>,
    );

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    for (const tab of tabs) {
      const controlsId = tab.getAttribute('aria-controls');
      expect(controlsId).toBeTruthy();
      expect(document.getElementById(controlsId!)).not.toBeNull();
      expect(tab.className).toContain('min-h-11');
      expect(tab.className).toContain('min-w-11');
    }

    await user.click(screen.getByRole('tab', { name: 'Thu nhập' }));
    expect(screen.getByText('#Thưởng')).toBeInTheDocument();
    expect(screen.queryByText('#Ăn uống')).not.toBeInTheDocument();
  });

  it('10. EventForm explains why Save is disabled when name is empty and links it via aria-describedby', async () => {
    const user = userEvent.setup();
    mockFormApi();
    renderAt(<EventForm open onClose={() => {}} onSaved={() => {}} />);

    const submitBtn = await screen.findByTestId('event-form-submit');
    const hint = screen.getByTestId('event-form-name-needed');
    expect(submitBtn).toBeDisabled();
    expect(hint).toHaveTextContent('Name it to save');
    expect(submitBtn).toHaveAttribute('aria-describedby', hint.id);

    await user.type(screen.getByTestId('event-form-name'), 'Đà Lạt');

    expect(submitBtn).not.toBeDisabled();
    expect(screen.queryByTestId('event-form-name-needed')).not.toBeInTheDocument();
    expect(submitBtn).not.toHaveAttribute('aria-describedby');
  });
});

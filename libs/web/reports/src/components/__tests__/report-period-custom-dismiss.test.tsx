import { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { setLang } from '@cc/web-i18n';
import type { ReportQuery } from '@cc/core';
import { ReportPeriodBar } from '../ReportPeriodBar';
import { buildReportSearch, parseReportQueryFromSearch } from '../reportUrl';

function setWide(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: /min-width:\s*640px/.test(query) ? wide : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

const TODAY = '2026-11-25';

function Harness({
  initialRoute,
  onQueryChange,
}: {
  initialRoute: string;
  onQueryChange?: (next: ReportQuery) => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const query = parseReportQueryFromSearch(location.search, TODAY);
  const [changeCount, setChangeCount] = useState(0);

  return (
    <div>
      <ReportPeriodBar
        query={query}
        today={TODAY}
        onChange={(next) => {
          setChangeCount((c) => c + 1);
          onQueryChange?.(next);
          navigate(`/reports${buildReportSearch(next)}`, { replace: true });
        }}
      />
      <div data-testid="loc-search">{location.search}</div>
      <div data-testid="change-count">{changeCount}</div>
    </div>
  );
}

function renderHarness(initialRoute = '/reports?mode=month&month=2026-11') {
  const onQueryChange = vi.fn();
  const result = render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <Harness initialRoute={initialRoute} onQueryChange={onQueryChange} />
    </MemoryRouter>,
  );
  return { ...result, onQueryChange };
}

beforeEach(() => {
  setLang('en', false);
  setWide(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  setLang('en', false);
});

describe('ReportPeriodBar Custom date range dismissal', () => {
  it('closes via Escape, does not reopen, restores focus, and keeps previous preset', async () => {
    const user = userEvent.setup();
    const { onQueryChange } = renderHarness('/reports?mode=month&month=2026-11');

    const customTab = screen.getByRole('tab', { name: 'Custom' });
    const monthTab = screen.getByRole('tab', { name: 'Month' });
    expect(monthTab).toHaveAttribute('aria-selected', 'true');

    await user.click(customTab);
    const dialog = await screen.findByRole('dialog', { name: 'Custom' });
    expect(dialog).toBeInTheDocument();

    // Edit unsaved draft dates
    const fromInput = document.getElementById('report-custom-from') as HTMLInputElement;
    const toInput = document.getElementById('report-custom-to') as HTMLInputElement;
    await user.clear(fromInput);
    await user.type(fromInput, '2026-10-01');
    await user.clear(toInput);
    await user.type(toInput, '2026-10-15');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull());

    // Ensure it stays closed and did not change preset or URL
    await waitFor(() => expect(customTab).toHaveFocus());
    expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull();
    expect(monthTab).toHaveAttribute('aria-selected', 'true');
    expect(customTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('loc-search')).toHaveTextContent('?mode=month&month=2026-11');
    expect(onQueryChange).not.toHaveBeenCalled();

    // Reopening discards unsaved dates
    await user.click(customTab);
    await screen.findByRole('dialog', { name: 'Custom' });
    expect(document.getElementById('report-custom-from')).toHaveValue('2026-11-01');
    expect(document.getElementById('report-custom-to')).toHaveValue(TODAY);
  });

  it('closes via the close button (X), does not reopen, restores focus, and keeps previous preset', async () => {
    const user = userEvent.setup();
    const { onQueryChange } = renderHarness('/reports?mode=week&week=2026-11-25');

    const customTab = screen.getByRole('tab', { name: 'Custom' });
    const weekTab = screen.getByRole('tab', { name: 'Week' });
    expect(weekTab).toHaveAttribute('aria-selected', 'true');

    await user.click(customTab);
    await screen.findByRole('dialog', { name: 'Custom' });

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull());
    await waitFor(() => expect(customTab).toHaveFocus());

    expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull();
    expect(weekTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('loc-search')).toHaveTextContent('?mode=week&week=2026-11-25');
    expect(onQueryChange).not.toHaveBeenCalled();
  });

  it('closes via clicking outside the dialog overlay, does not reopen, and keeps previous preset', async () => {
    const user = userEvent.setup();
    const { onQueryChange } = renderHarness('/reports?mode=year&year=2026');

    const customTab = screen.getByRole('tab', { name: 'Custom' });
    const yearTab = screen.getByRole('tab', { name: 'Year' });
    expect(yearTab).toHaveAttribute('aria-selected', 'true');

    await user.click(customTab);
    await screen.findByRole('dialog', { name: 'Custom' });

    const overlay = document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement;
    expect(overlay).toBeTruthy();
    await user.click(overlay);

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull());
    await waitFor(() => expect(customTab).toHaveFocus());
    expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull();
    expect(yearTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('loc-search')).toHaveTextContent('?mode=year&year=2026');
    expect(onQueryChange).not.toHaveBeenCalled();
  });

  it('closes on phone width (Drawer) via close button without reopening', async () => {
    setWide(false);
    const user = userEvent.setup();
    const { onQueryChange } = renderHarness('/reports?mode=month&month=2026-11');

    const customTab = screen.getByRole('tab', { name: 'Custom' });
    const monthTab = screen.getByRole('tab', { name: 'Month' });

    await user.click(customTab);
    const drawer = await screen.findByRole('dialog', { name: 'Custom' });
    expect(drawer).toHaveAttribute('data-slot', 'drawer-content');

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull());
    await waitFor(() => expect(customTab).toHaveFocus());
    expect(monthTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('loc-search')).toHaveTextContent('?mode=month&month=2026-11');
    expect(onQueryChange).not.toHaveBeenCalled();
  });

  it('returns to earlier applied custom range and discards unsaved edits when closed', async () => {
    const user = userEvent.setup();
    const { onQueryChange } = renderHarness(
      '/reports?mode=custom&from=2026-11-01&to=2026-11-10',
    );

    const customTab = screen.getByRole('tab', { name: 'Custom' });
    expect(customTab).toHaveAttribute('aria-selected', 'true');

    // Open via the period heading date button
    const headingBtn = screen.getByRole('button', { name: '01/11/2026 – 10/11/2026' });
    await user.click(headingBtn);
    await screen.findByRole('dialog', { name: 'Custom' });

    const fromInput = document.getElementById('report-custom-from') as HTMLInputElement;
    const toInput = document.getElementById('report-custom-to') as HTMLInputElement;
    expect(fromInput).toHaveValue('2026-11-01');
    expect(toInput).toHaveValue('2026-11-10');

    await user.clear(fromInput);
    await user.type(fromInput, '2026-10-05');
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull());
    await waitFor(() => expect(headingBtn).toHaveFocus());
    expect(customTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: '01/11/2026 – 10/11/2026' })).toBeInTheDocument();
    expect(screen.getByTestId('loc-search')).toHaveTextContent(
      '?mode=custom&from=2026-11-01&to=2026-11-10',
    );
    expect(onQueryChange).not.toHaveBeenCalled();

    // Reopening from the Custom tab restores the applied dates, not the discarded draft
    await user.click(customTab);
    await screen.findByRole('dialog', { name: 'Custom' });
    expect(document.getElementById('report-custom-from')).toHaveValue('2026-11-01');
    expect(document.getElementById('report-custom-to')).toHaveValue('2026-11-10');
  });

  it('applies a valid custom range and closes cleanly', async () => {
    const user = userEvent.setup();
    const { onQueryChange } = renderHarness('/reports?mode=month&month=2026-11');

    const customTab = screen.getByRole('tab', { name: 'Custom' });
    await user.click(customTab);
    await screen.findByRole('dialog', { name: 'Custom' });

    const fromInput = document.getElementById('report-custom-from') as HTMLInputElement;
    const toInput = document.getElementById('report-custom-to') as HTMLInputElement;
    await user.clear(fromInput);
    await user.type(fromInput, '2026-11-05');
    await user.clear(toInput);
    await user.type(toInput, '2026-11-15');
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull());
    expect(customTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('loc-search')).toHaveTextContent(
      '?mode=custom&from=2026-11-05&to=2026-11-15',
    );
    expect(onQueryChange).toHaveBeenCalledWith({
      mode: 'custom',
      month: '2026-11',
      from: '2026-11-05',
      to: '2026-11-15',
      includeGroups: true,
    });
  });

  it('does not auto-open Custom when moving focus with arrow keys; opens on Enter', async () => {
    const user = userEvent.setup();
    renderHarness('/reports?mode=year&year=2026');

    const yearTab = screen.getByRole('tab', { name: 'Year' });
    const customTab = screen.getByRole('tab', { name: 'Custom' });
    yearTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(customTab).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: 'Custom' })).toBeNull();

    await user.keyboard('{Enter}');
    await screen.findByRole('dialog', { name: 'Custom' });
  });
});

describe('parseReportQueryFromSearch custom fallback', () => {
  it.each([
    ['?mode=custom'],
    ['?mode=custom&from=2026-11-01'],
    ['?mode=custom&to=2026-11-10'],
    ['?mode=custom&from=bad&to=2026-11-10'],
    ['?mode=custom&from=2026-02-31&to=2026-03-05'],
    ['?mode=custom&from=2026-11-20&to=2026-11-10'],
    ['?mode=custom&from=2024-01-01&to=2026-01-01'],
  ])('falls back to current month default for invalid custom URL %s', (search) => {
    expect(parseReportQueryFromSearch(search, TODAY)).toEqual({
      mode: 'month',
      month: '2026-11',
      includeGroups: true,
    });
  });

  it('preserves walletId, tagId, and groups=hide when falling back from invalid custom URL', () => {
    expect(
      parseReportQueryFromSearch('?mode=custom&walletId=w-1&tagId=t-2&groups=hide', TODAY),
    ).toEqual({
      mode: 'month',
      month: '2026-11',
      walletId: 'w-1',
      tagId: 't-2',
      includeGroups: false,
    });
  });

  it('keeps valid custom URLs including leap/366-day boundary', () => {
    expect(
      parseReportQueryFromSearch('?mode=custom&from=2025-01-01&to=2026-01-01', TODAY),
    ).toEqual({
      mode: 'custom',
      from: '2025-01-01',
      to: '2026-01-01',
      includeGroups: true,
    });
  });
});

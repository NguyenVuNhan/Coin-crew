import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { BookRow, EntryView, WalletDetailView } from '@cc/core';
import { setLang, useT } from '@cc/web-i18n';
import { renderHook } from '@testing-library/react';
import { TransactionRow } from '../TransactionRow';
import { groupRows } from '../groupRows';

beforeEach(() => {
  act(() => setLang('vi'));
});

const wallet = {
  id: 'w-sav', name: 'Quỹ du lịch', currency: 'VND', balance: 0, isDefault: true, kind: 'saving', startAmount: 0,
  startDate: '2026-01-01', startCostVnd: null, vndValue: 0, icon: 'piggy-bank', sortOrder: 0, archived: false,
  entryCount: 3, excludeFromReports: false,
} as WalletDetailView;

const entry = (id: string, extra: Partial<EntryView>): EntryView => ({
  id, walletId: 'w-sav', type: 'income', amount: 20_000_000, currency: 'VND', categoryId: null, transferId: null,
  counterpartWalletId: null, date: '2026-12-18', time: null, note: null, tags: [], excludeFromReports: false,
  source: 'manual', beforeStart: false, createdAt: '2026-12-18T00:00:00Z', ...extra,
});
const principal = entry('p', {
  note: 'Tiết kiệm đáo hạn · tiền gốc', excludeFromReports: true, deposit: { part: 'principal', id: 'd' },
});
const interest = entry('i', { amount: 561_534, note: 'Lãi tiết kiệm', deposit: { part: 'interest', id: 'd' } });
const opening = entry('o', {
  type: 'expense', amount: 10_000_000, excludeFromReports: true, deposit: { part: 'opening' },
});

const show = (row: BookRow) => render(
  <MemoryRouter><TransactionRow row={row} wallets={[wallet]} /></MemoryRouter>,
);
const amounts = (el: HTMLElement) => [...el.querySelectorAll('.fsl-tx-row__amount')];

describe('savings rows', () => {
  it('shows a returned saving as one row: principal black, interest green under it', () => {
    show({ kind: 'entry', entry: principal, interest });
    const row = screen.getByTestId('tx-row-p');
    expect(row).toHaveTextContent('Tiết kiệm về ví');
    expect(row).toHaveTextContent('Gốc + lãi');
    expect(row).not.toHaveTextContent('Tiết kiệm đáo hạn');
    const [main] = amounts(row);
    expect(main).toHaveTextContent('+20.000.000');
    expect(main!.className).toContain('text-foreground');
    const green = screen.getByTestId('tx-row-interest');
    expect(green).toHaveTextContent('+561.534₫ lãi');
    expect(green.className).toContain('text-success');
    expect(row.getAttribute('aria-label')).toContain('561.534');
  });

  it('has no interest line without interest', () => {
    show({ kind: 'entry', entry: principal });
    expect(screen.queryByTestId('tx-row-interest')).toBeNull();
    expect(screen.getByTestId('tx-row-p')).not.toHaveTextContent('Gốc + lãi');
  });

  it('keeps the note of an early close', () => {
    show({ kind: 'entry', entry: { ...principal, note: 'Tất toán trước hạn' } });
    expect(screen.getByTestId('tx-row-p')).toHaveTextContent('Tất toán trước hạn');
  });

  it('shows the first payment in black', () => {
    show({ kind: 'entry', entry: opening });
    const [main] = amounts(screen.getByTestId('tx-row-o'));
    expect(main).toHaveTextContent('−10.000.000');
    expect(main!.className).toContain('text-foreground');
  });
});

describe('savings in day and category groups', () => {
  const t = () => renderHook(() => useT()).result.current;
  const rows: BookRow[] = [{ kind: 'entry', entry: principal, interest }, { kind: 'entry', entry: opening }];

  it('counts only the interest in the day total', () => {
    const [day] = groupRows(rows, 'day', [], 'vi', t(), 2026);
    expect(day!.nets).toEqual([{ currency: 'VND', net: 561_534 }]);
    expect(day!.hasExcludedMovements).toBe(true);
  });

  it('puts each part under its own category', () => {
    const groups = groupRows([{ kind: 'entry', entry: { ...principal, categoryId: 'back' }, interest: { ...interest, categoryId: 'int' } }],
      'category', [], 'vi', t(), 2026);
    expect(groups.map((g) => [g.id, g.rows.length, g.nets])).toEqual([
      ['cat:back', 1, []],
      ['cat:int', 1, [{ currency: 'VND', net: 561_534 }]],
    ]);
  });
});

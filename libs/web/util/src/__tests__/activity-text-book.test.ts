import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatMoneyCode, type BatchSnapshot, type BookActivityItem, type EntrySnapshot } from '@cc/core';
import { getLang, setLang, t } from '@cc/web-i18n';
import { bookActivityLine, bookActivityMeta, bookChangeLines, timeOf } from '../activityText';

const baseEntry = (overrides: Partial<EntrySnapshot> = {}): EntrySnapshot => ({
  type: 'expense',
  amount: 55000,
  currency: 'VND',
  note: 'Cà phê',
  date: '2026-12-23',
  time: '09:00',
  walletName: 'Tiền mặt',
  counterpartWalletName: null,
  categoryName: 'Ăn uống',
  tags: [],
  assetName: null,
  quantity: null,
  ...overrides,
});

const baseBatch = (overrides: Partial<BatchSnapshot> = {}): BatchSnapshot => ({
  count: 120,
  totals: [{ currency: 'VND', amount: 12500000 }],
  preview: [],
  label: 'sao-ke.csv',
  ...overrides,
});

const bookItem = (overrides: Partial<BookActivityItem> = {}): BookActivityItem => ({
  id: 'b1',
  kind: 'book',
  action: 'entry_added',
  origin: 'manual',
  transactionId: 't1',
  batchRef: null,
  details: { entry: baseEntry() },
  deviceShort: null,
  createdAt: '2026-12-23T02:30:00.000Z',
  exists: true,
  ...overrides,
});

describe('bookActivityLine and helpers', () => {
  let prevLang: 'vi' | 'en';

  beforeEach(() => {
    prevLang = getLang();
    setLang('vi', false);
  });

  afterEach(() => {
    setLang(prevLang, false);
  });

  it('formats an added entry', () => {
    const item = bookItem({ action: 'entry_added', details: { entry: baseEntry() } });
    expect(bookActivityLine(item, t)).toBe(`Bạn đã thêm Cà phê · ${formatMoneyCode(55000, 'VND')}`);
  });

  it('formats an edited entry and its change lines', () => {
    const item = bookItem({
      action: 'entry_edited',
      details: {
        entry: baseEntry({ amount: 50000, walletName: 'Techcombank' }),
        changes: [
          { field: 'amount', from: formatMoneyCode(55000, 'VND'), to: formatMoneyCode(50000, 'VND') },
          { field: 'wallet', from: 'Tiền mặt', to: 'Techcombank' },
          { field: 'type', from: 'expense', to: 'income' },
          { field: 'note', from: 'Cũ', to: null },
        ],
      },
    });
    expect(bookActivityLine(item, t)).toBe(`Bạn đã sửa Cà phê · ${formatMoneyCode(50000, 'VND')}`);
    expect(bookChangeLines(item, t)).toEqual([
      { label: 'Số tiền', from: formatMoneyCode(55000, 'VND'), to: formatMoneyCode(50000, 'VND') },
      { label: 'Ví', from: 'Tiền mặt', to: 'Techcombank' },
      { label: 'Loại', from: 'Khoản chi', to: 'Khoản thu' },
      { label: 'Ghi chú', from: 'Cũ', to: null },
    ]);
  });

  it('formats a deleted entry', () => {
    const item = bookItem({ action: 'entry_deleted', details: { entry: baseEntry() }, exists: false });
    expect(bookActivityLine(item, t)).toBe(`Bạn đã xóa Cà phê · ${formatMoneyCode(55000, 'VND')}`);
  });

  it('formats a deleted batch without a single entry as deletedMany', () => {
    const item = bookItem({
      action: 'entry_deleted',
      origin: 'loan',
      transactionId: null,
      details: {
        batch: baseBatch({ count: 3, totals: [{ currency: 'VND', amount: 300000 }], label: null }),
      },
      exists: false,
    });
    expect(bookActivityLine(item, t)).toBe(`Bạn đã xóa 3 mục · ${formatMoneyCode(300000, 'VND')}`);
  });

  it('formats a restored entry', () => {
    const item = bookItem({ action: 'entry_restored', details: { entry: baseEntry() } });
    expect(bookActivityLine(item, t)).toBe('Bạn đã khôi phục Cà phê');
  });

  it('formats an import batch', () => {
    const item = bookItem({
      action: 'batch_added',
      origin: 'import',
      transactionId: null,
      batchRef: 'import:1',
      details: { batch: baseBatch() },
      exists: false,
    });
    expect(bookActivityLine(item, t)).toBe(`Bạn đã nhập 120 mục · ${formatMoneyCode(12500000, 'VND')}`);
  });

  it('formats a non-import batch as batchAdded', () => {
    const item = bookItem({
      action: 'batch_added',
      origin: 'inbox',
      transactionId: null,
      batchRef: 'inbox:1',
      details: { batch: baseBatch({ count: 4, totals: [{ currency: 'VND', amount: 200000 }], label: null }) },
      exists: false,
    });
    expect(bookActivityLine(item, t)).toBe(`Bạn đã thêm 4 mục · ${formatMoneyCode(200000, 'VND')}`);
  });

  it('formats an undone import batch', () => {
    const item = bookItem({
      action: 'batch_undone',
      origin: 'import',
      transactionId: null,
      batchRef: 'import:1',
      details: { batch: baseBatch({ count: 120, totals: [] }) },
      exists: false,
    });
    expect(bookActivityLine(item, t)).toBe('Bạn đã hoàn tác nhập 120 mục');
  });

  it('formats an automatic entry', () => {
    const item = bookItem({
      action: 'entry_auto_added',
      origin: 'recurring',
      details: { entry: baseEntry({ note: 'Tiền nhà', amount: 5000000 }) },
    });
    expect(bookActivityLine(item, t)).toBe(`Tiền nhà · ${formatMoneyCode(5000000, 'VND')}`);
  });

  it('falls back to category then type when there is no note', () => {
    const withCategory = bookItem({
      details: { entry: baseEntry({ note: null, categoryName: 'Ăn uống', type: 'expense' }) },
    });
    expect(bookActivityLine(withCategory, t)).toBe(`Bạn đã thêm Ăn uống · ${formatMoneyCode(55000, 'VND')}`);

    const expenseNoCat = bookItem({
      details: { entry: baseEntry({ note: '  ', categoryName: null, type: 'expense' }) },
    });
    expect(bookActivityLine(expenseNoCat, t)).toBe(`Bạn đã thêm Khoản chi · ${formatMoneyCode(55000, 'VND')}`);

    const incomeNoCat = bookItem({
      details: { entry: baseEntry({ note: null, categoryName: null, type: 'income' }) },
    });
    expect(bookActivityLine(incomeNoCat, t)).toBe(`Bạn đã thêm Khoản thu · +${formatMoneyCode(55000, 'VND')}`);

    const transferNoCat = bookItem({
      details: { entry: baseEntry({ note: null, categoryName: null, type: 'transfer_out' }) },
    });
    expect(bookActivityLine(transferNoCat, t)).toBe(`Bạn đã thêm Chuyển tiền · ${formatMoneyCode(55000, 'VND')}`);
  });

  it('adds the entry date when it differs from the action day', () => {
    const createdAt = '2026-12-23T02:30:00.000Z';
    const time = timeOf(createdAt);

    const diffDay = bookItem({
      createdAt,
      details: { entry: baseEntry({ date: '2026-12-21', walletName: 'Tiền mặt' }) },
    });
    expect(bookActivityMeta(diffDay, t, '2026-12-23')).toBe(`Sổ chi tiêu · Tiền mặt · ${time} · ngày 21/12`);

    const sameDay = bookItem({
      createdAt,
      details: { entry: baseEntry({ date: '2026-12-23', walletName: 'Tiền mặt' }) },
    });
    expect(bookActivityMeta(sameDay, t, '2026-12-23')).toBe(`Sổ chi tiêu · Tiền mặt · ${time}`);

    const batchWithLabel = bookItem({
      action: 'batch_added',
      origin: 'import',
      transactionId: null,
      createdAt,
      details: { batch: baseBatch({ label: 'sao-ke.csv' }) },
    });
    expect(bookActivityMeta(batchWithLabel, t, '2026-12-23')).toBe(`Sổ chi tiêu · sao-ke.csv · ${time}`);

    const batchNoLabel = bookItem({
      action: 'batch_added',
      origin: 'inbox',
      transactionId: null,
      createdAt,
      details: { batch: baseBatch({ label: null }) },
    });
    expect(bookActivityMeta(batchNoLabel, t, '2026-12-23')).toBe(`Sổ chi tiêu · ${time}`);
  });

  it('prefixes income and transfer_in amounts with + while leaving expenses unsigned', () => {
    const income = bookItem({
      action: 'entry_added',
      details: { entry: baseEntry({ type: 'income', note: 'Lương', amount: 15000000 }) },
    });
    expect(bookActivityLine(income, t)).toBe(`Bạn đã thêm Lương · +${formatMoneyCode(15000000, 'VND')}`);

    const transferIn = bookItem({
      action: 'entry_edited',
      details: { entry: baseEntry({ type: 'transfer_in', note: 'Chuyển vào', amount: 2000000 }) },
    });
    expect(bookActivityLine(transferIn, t)).toBe(`Bạn đã sửa Chuyển vào · +${formatMoneyCode(2000000, 'VND')}`);

    const expense = bookItem({
      action: 'entry_added',
      details: { entry: baseEntry({ type: 'expense', note: 'Cơm', amount: 45000 }) },
    });
    expect(bookActivityLine(expense, t)).toBe(`Bạn đã thêm Cơm · ${formatMoneyCode(45000, 'VND')}`);
  });

  it('shows both wallets in meta for transfers', () => {
    const createdAt = '2026-12-23T02:30:00.000Z';
    const time = timeOf(createdAt);

    const transfer = bookItem({
      createdAt,
      details: {
        entry: baseEntry({
          type: 'transfer_out',
          walletName: 'Techcombank',
          counterpartWalletName: 'Tiền mặt',
        }),
      },
    });
    expect(bookActivityMeta(transfer, t, '2026-12-23')).toBe(`Sổ chi tiêu · Techcombank → Tiền mặt · ${time}`);
  });

  it('joins totals in several currencies', () => {
    const item = bookItem({
      action: 'batch_added',
      origin: 'import',
      transactionId: null,
      details: {
        batch: baseBatch({
          count: 5,
          totals: [
            { currency: 'VND', amount: 500000 },
            { currency: 'USD', amount: 2500 },
          ],
        }),
      },
    });
    expect(bookActivityLine(item, t)).toBe(
      `Bạn đã nhập 5 mục · ${formatMoneyCode(500000, 'VND')} + ${formatMoneyCode(2500, 'USD')}`,
    );
  });
});

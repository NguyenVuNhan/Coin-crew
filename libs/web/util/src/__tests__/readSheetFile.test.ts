import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ImportRow } from '@cc/core';
import { readSheetFile, rowsHash, SheetReadError } from '../readSheetFile';

const readXlsxMock = vi.fn();

vi.mock('read-excel-file/browser', () => ({
  default: (...args: unknown[]) => readXlsxMock(...args),
}));

afterEach(() => {
  readXlsxMock.mockReset();
});

describe('readSheetFile', () => {
  it('reads the gemini-sheet.csv fixture into 69 rows', async () => {
    const csvPath = resolve(
      process.cwd(),
      '../../shared/core/src/import/__fixtures__/gemini-sheet.csv',
    );
    const csv = readFileSync(csvPath, 'utf8');
    const file = new File([csv], 'gemini-sheet.csv', { type: 'text/csv' });

    const result = await readSheetFile(file);
    expect(result.sheetName).toBeNull();
    expect(result.grid).toHaveLength(69);
    expect(result.grid[0]?.[0]).toBe('date');
  });

  it('picks the transactions tab (case-insensitive) over unsure in an xlsx file', async () => {
    const txDate = new Date('2026-11-16T00:00:00Z');
    readXlsxMock.mockResolvedValue([
      { sheet: 'unsure', data: [['ignore']] },
      {
        sheet: 'transactions',
        data: [
          ['date', 'amount', 'description'],
          [txDate, 120000, 'Cơm trưa'],
        ],
      },
    ]);

    const file = new File([new Uint8Array([1, 2, 3])], 'export.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const result = await readSheetFile(file);
    expect(readXlsxMock).toHaveBeenCalledWith(file);
    expect(result.sheetName).toBe('transactions');
    expect(result.grid).toEqual([
      ['date', 'amount', 'description'],
      [txDate, 120000, 'Cơm trưa'],
    ]);
  });

  it('falls back to the first tab when no transactions tab exists', async () => {
    readXlsxMock.mockResolvedValue([
      {
        sheet: 'Sheet1',
        data: [['date', 'amount'], ['2026-11-16', 50000]],
      },
    ]);

    const file = new File([new Uint8Array([1, 2, 3])], 'bank.xlsx');
    const result = await readSheetFile(file);
    expect(result.sheetName).toBe('Sheet1');
    expect(result.grid).toHaveLength(2);
  });

  it('throws SheetReadError("empty") for an empty CSV file', async () => {
    const file = new File(['   \n\n'], 'empty.csv', { type: 'text/csv' });
    await expect(readSheetFile(file)).rejects.toMatchObject({
      name: 'SheetReadError',
      reason: 'empty',
    });
  });

  it('throws SheetReadError("empty") when xlsx has no rows', async () => {
    readXlsxMock.mockResolvedValue([{ sheet: 'transactions', data: [[null, null]] }]);
    const file = new File([new Uint8Array([1, 2, 3])], 'empty.xlsx');
    await expect(readSheetFile(file)).rejects.toBeInstanceOf(SheetReadError);
    await expect(readSheetFile(file)).rejects.toMatchObject({ reason: 'empty' });
  });

  it('throws SheetReadError("unreadable") when xlsx parser rejects', async () => {
    readXlsxMock.mockRejectedValue(new Error('corrupt zip'));
    const file = new File([new Uint8Array([1, 2, 3])], 'bad.xlsx');
    await expect(readSheetFile(file)).rejects.toMatchObject({
      name: 'SheetReadError',
      reason: 'unreadable',
    });
  });
});

describe('rowsHash', () => {
  it('returns a deterministic 64-char sha256 hex string', async () => {
    const rows: ImportRow[] = [
      {
        line: 2,
        date: '2026-11-16',
        time: '19:24',
        type: 'expense',
        amount: 120000,
        currency: 'VND',
        wallet: 'VCB 1111',
        toWallet: null,
        category: null,
        description: 'Cơm',
        asset: null,
        quantity: null,
        reference: '40309535656',
        warnings: [],
      },
    ];

    const h1 = await rowsHash(rows);
    const h2 = await rowsHash(rows);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
  });
});

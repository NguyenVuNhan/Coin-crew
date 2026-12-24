import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guessMapping, headerFingerprint, readRows, templateMapping } from '@cc/core-capture';
import { parseDelimited } from '@cc/core';
import { importRefSeed } from '../src/import/refKey';

const messyCsv = readFileSync(new URL('../../../shared/capture/src/import/__fixtures__/messy.csv', import.meta.url), 'utf8');


describe('mapping and readRows', () => {
  it('guesses in_out mapping and reads messy.csv with expected rows and unreadable reasons', () => {
    const text = messyCsv;
    const grid = parseDelimited(text);
    const header = grid[0]!;
    const sample = grid.slice(1);

    const mapping = guessMapping(header, sample);
    expect(mapping.amountStyle).toBe('in_out');
    expect(mapping.columns.date).toBe(0);
    expect(mapping.columns.description).toBe(1);
    expect(mapping.outColumn).toBe(2);
    expect(mapping.inColumn).toBe(3);
    expect(mapping.columns.reference).toBe(4);
    expect(mapping.dateOrder).toBe('dmy');
    expect(mapping.numberStyle).toBe('vi');

    const { rows, unreadable } = readRows(grid, mapping, { headerRow: 0 });

    expect(rows).toHaveLength(3);
    expect(unreadable).toHaveLength(3);

    expect(unreadable.map((u) => ({ line: u.line, reason: u.reason }))).toEqual([
      { line: 2, reason: 'bad_date' },
      { line: 3, reason: 'no_amount' },
      { line: 4, reason: 'bad_amount' },
    ]);

    // Good debit with quoted comma in description
    expect(rows[0]).toMatchObject({
      line: 5,
      date: '2026-11-18',
      type: 'expense',
      amount: 1245000,
      currency: 'VND',
      description: 'Coffee, cake & snacks',
      reference: '40309535656',
      warnings: [],
    });

    // Good credit
    expect(rows[1]).toMatchObject({
      line: 6,
      date: '2026-11-19',
      type: 'income',
      amount: 126547,
      currency: 'VND',
      description: 'VCB cashback',
      reference: 'REF005',
      warnings: [],
    });

    // Mangled scientific-notation reference
    expect(rows[2]).toMatchObject({
      line: 7,
      date: '2026-11-20',
      type: 'expense',
      amount: 85000,
      currency: 'VND',
      reference: '1.70762E+10',
      warnings: ['reference_mangled'],
    });

    // Mangled reference falls back to hashSeed instead of refKey
    expect(importRefSeed(rows[0]!)).toHaveProperty('refKey', 'sheet::40309535656');
    expect(importRefSeed(rows[2]!)).toHaveProperty('hashSeed');
  });

  it('handles .xlsx cell types (number amount, Date cell, numeric reference)', () => {
    const grid: (string | number | Date)[][] = [
      [
        'date',
        'time',
        'type',
        'amount',
        'currency',
        'wallet',
        'to_wallet',
        'category',
        'description',
        'asset',
        'quantity',
        'reference',
      ],
      [
        new Date('2026-11-16T17:30:00Z'),
        0.5,
        'expense',
        1245000,
        'VND',
        'Vietcombank 1111',
        '',
        'Food',
        'Lunch',
        '',
        '',
        17076202323,
      ],
    ];

    const { rows, unreadable } = readRows(grid, templateMapping(), {
      headerRow: 0,
    });
    expect(unreadable).toHaveLength(0);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      line: 2,
      date: '2026-11-17',
      time: '12:00',
      type: 'expense',
      amount: 1245000,
      currency: 'VND',
      wallet: 'Vietcombank 1111',
      reference: '17076202323',
      warnings: [],
    });
    expect(importRefSeed(rows[0]!)).toEqual({
      refKey: 'sheet:VCB 1111:17076202323',
    });
  });

  it('computes normalised headerFingerprint', () => {
    expect(headerFingerprint([' Ngày Giao Dịch ', 'Số Tiền', 'Ghi chú'])).toBe(
      'ngay giao dich|so tien|ghi chu',
    );
  });

  it('allows buy/sell rows with empty asset or quantity so they can be filled in Inbox, while rejecting invalid quantity', () => {
    const grid: (string | number)[][] = [
      [
        'date',
        'time',
        'type',
        'amount',
        'currency',
        'wallet',
        'to_wallet',
        'category',
        'description',
        'asset',
        'quantity',
        'reference',
      ],
      ['2026-11-20', '09:30', 'buy', 10_000_000, 'VND', 'SSI', '', '', 'Mua cổ phiếu', '', '', 'REF-1'],
      ['2026-11-21', '10:00', 'sell', 5_000_000, 'VND', 'SSI', '', '', 'Bán VCB', 'VCB', '', 'REF-2'],
      ['2026-11-22', '11:00', 'buy', 2_000_000, 'VND', 'SSI', '', '', 'Lỗi SL', 'VCB', 'abc', 'REF-3'],
    ];

    const { rows, unreadable } = readRows(grid, templateMapping(), { headerRow: 0 });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ type: 'buy', asset: null, quantity: null });
    expect(rows[1]).toMatchObject({ type: 'sell', asset: 'VCB', quantity: null });
    expect(unreadable).toEqual([
      expect.objectContaining({ line: 4, reason: 'no_quantity', value: 'abc' }),
    ]);
  });
});

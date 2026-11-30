import geminiCsv from '../src/import/__fixtures__/gemini-sheet.csv?raw';
import { describe, expect, it } from 'vitest';
import { readRows, templateMapping } from '../src/import/mapping';
import { parseDelimited } from '../src/import/table';
import { isTemplateHeader } from '../src/import/template';


describe('gemini-sheet fixture', () => {
  it('parses all 68 rows cleanly with templateMapping', () => {
    const text = geminiCsv;
    const grid = parseDelimited(text);

    expect(grid).toHaveLength(69);
    expect(isTemplateHeader(grid[0]!)).toBe(true);

    const { rows, unreadable } = readRows(grid, templateMapping(), {
      headerRow: 0,
    });

    expect(rows).toHaveLength(68);
    expect(unreadable).toHaveLength(0);

    const refRow = rows.find((r) => r.reference === '40309535656');
    expect(refRow).toMatchObject({
      date: '2026-11-16',
      time: '19:24',
      type: 'expense',
      amount: 120000,
      currency: 'VND',
      wallet: 'VCB 1111',
    });

    const usdRow = rows.find((r) => r.currency === 'USD');
    expect(usdRow?.amount).toBe(500);

    const ssiscaRow = rows.find((r) => r.asset === 'SSISCA');
    expect(ssiscaRow).toMatchObject({
      type: 'buy',
      asset: 'SSISCA',
      quantity: '25.3',
      amount: 1000000,
    });

    const infinaRows = rows.filter(
      (r) => r.wallet === 'Infina' && r.toWallet === null,
    );
    expect(infinaRows).toHaveLength(6);

    const noWalletRows = rows.filter((r) => r.wallet === null);
    expect(noWalletRows).toHaveLength(5);
  });
});

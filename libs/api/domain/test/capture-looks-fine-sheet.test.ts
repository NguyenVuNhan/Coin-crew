import { describe, expect, it } from 'vitest';
import { looksFine } from '../src/capture/match';

describe('looksFine — sheet imports', () => {
  const sheetBase = {
    trusted: false,
    explicitFields: false,
    source: 'sheet',
    walletId: 'w-vcb',
    categoryId: null,
    flagged: false,
    currency: 'VND',
    walletCurrency: 'VND',
    amount: 2000000,
  };

  it('treats a sheet transfer with both wallets and no flags as fine', () => {
    expect(looksFine({ ...sheetBase, type: 'transfer', toWalletId: 'w-tikop' })).toBe(true);
    expect(looksFine({ ...sheetBase, type: 'transfer', toWalletId: null })).toBe(false);
  });

  it('needs an asset and quantity for a sheet buy', () => {
    expect(
      looksFine({ ...sheetBase, type: 'buy', assetId: null, quantity: 253 }),
    ).toBe(false);
    expect(
      looksFine({ ...sheetBase, type: 'buy', assetId: 'a-ssisca', quantity: 253 }),
    ).toBe(true);
    expect(
      looksFine({ ...sheetBase, type: 'sell', assetId: 'a-ssisca', quantity: null }),
    ).toBe(false);
  });

  it('needs a category for a sheet expense and is never fine with warnings', () => {
    expect(looksFine({ ...sheetBase, type: 'expense' })).toBe(false);
    expect(
      looksFine({ ...sheetBase, type: 'expense', categoryId: 'cat-food' }),
    ).toBe(true);
    expect(
      looksFine({
        ...sheetBase,
        type: 'expense',
        categoryId: 'cat-food',
        warnings: ['reference_mangled'],
      }),
    ).toBe(false);
  });

  it('is never fine when flagged', () => {
    expect(
      looksFine({ ...sheetBase, type: 'transfer', toWalletId: 'w-tikop', flagged: true }),
    ).toBe(false);
  });
});

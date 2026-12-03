import { describe, expect, it } from 'vitest';
import type {
  AssetView,
  CategoryView,
  ImportRow,
  WalletDetailView,
} from '@cc/core';
import {
  importRowToEntryView,
  type ImportPreviewContext,
} from '../importPreview';

const vcbWallet: WalletDetailView = {
  id: 'w-vcb',
  name: 'Thẻ VCB',
  currency: 'VND',
  balance: 10_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 10_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 10_000_000,
  icon: 'bank',
  sortOrder: 0,
  archived: false,
  entryCount: 5,
  excludeFromReports: false,
};

const tikopWallet: WalletDetailView = {
  ...vcbWallet,
  id: 'w-tikop',
  name: 'Tikop',
  isDefault: false,
  kind: 'investment',
};

const foodCategory: CategoryView = {
  id: 'cat-food',
  parentId: null,
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  hidden: false,
  sortOrder: 0,
};

const salaryCategory: CategoryView = {
  id: 'cat-salary',
  parentId: null,
  type: 'income',
  name: 'Lương',
  icon: 'banknote',
  hidden: false,
  sortOrder: 1,
};

const ssiscaAsset: AssetView = {
  id: 'asset-ssisca',
  name: 'SSISCA',
  unit: 'ccq',
  groupName: 'ETF',
  decimals: 2,
  hidden: false,
  sortOrder: 0,
  entryCount: 0,
};

function baseCtx(overrides: Partial<ImportPreviewContext> = {}): ImportPreviewContext {
  return {
    walletIdByNameKey: { 'VCB 1111': 'w-vcb', TIKOP: 'w-tikop' },
    noWalletId: null,
    toWalletIdByFromKey: {},
    categoryIdByKey: {
      'expense:FOOD': 'cat-food',
      'income:SALARY': 'cat-salary',
    },
    assetIdByName: { SSISCA: 'asset-ssisca' },
    wallets: [vcbWallet, tikopWallet],
    categories: [foodCategory, salaryCategory],
    assets: [ssiscaAsset],
    ...overrides,
  };
}

function makeRow(overrides: Partial<ImportRow> = {}): ImportRow {
  return {
    line: 2,
    date: '2026-11-18',
    time: '09:30',
    type: 'expense',
    amount: 55_000,
    currency: 'VND',
    wallet: 'VCB 1111',
    toWallet: null,
    category: 'Food',
    description: 'Bún bò sáng',
    asset: null,
    quantity: null,
    reference: 'REF-001',
    warnings: [],
    ...overrides,
  };
}

describe('importRowToEntryView', () => {
  it('maps an expense row with resolved wallet, category, and import tags', () => {
    const entry = importRowToEntryView(
      makeRow(),
      baseCtx({ provider: 'gemini' }),
      0,
    );

    expect(entry).toMatchObject({
      id: 'preview-2',
      type: 'expense',
      amount: 55_000,
      currency: 'VND',
      walletId: 'w-vcb',
      categoryId: 'cat-food',
      date: '2026-11-18',
      time: '09:30',
      note: 'Bún bò sáng',
      tags: ['import', 'gemini'],
      source: 'import_sheet',
      transferId: null,
      counterpartWalletId: null,
      assetId: null,
      quantity: null,
    });
  });

  it('maps an income row with sheet provider tag only', () => {
    const entry = importRowToEntryView(
      makeRow({
        line: 3,
        type: 'income',
        amount: 25_000_000,
        category: 'Salary',
        description: 'Lương tháng 11',
      }),
      baseCtx({ provider: 'sheet' }),
      1,
    );

    expect(entry).toMatchObject({
      id: 'preview-3',
      type: 'income',
      amount: 25_000_000,
      walletId: 'w-vcb',
      categoryId: 'cat-salary',
      note: 'Lương tháng 11',
      tags: ['import'],
      source: 'import_sheet',
    });
  });

  it('maps a transfer row as transfer_out with counterpart wallet', () => {
    const entry = importRowToEntryView(
      makeRow({
        line: 4,
        type: 'transfer',
        amount: 2_000_000,
        wallet: 'VCB 1111',
        toWallet: 'Tikop',
        category: null,
        description: 'Nạp Tikop',
      }),
      baseCtx(),
      2,
    );

    expect(entry).toMatchObject({
      id: 'preview-4',
      type: 'transfer_out',
      amount: 2_000_000,
      walletId: 'w-vcb',
      counterpartWalletId: 'w-tikop',
      transferId: 'preview-tr-4',
      categoryId: null,
    });
  });

  it('uses toWalletIdByFromKey when transfer has no toWallet in the sheet', () => {
    const entry = importRowToEntryView(
      makeRow({
        line: 5,
        type: 'transfer',
        amount: 1_000_000,
        wallet: 'Tikop',
        toWallet: null,
        category: null,
      }),
      baseCtx({ toWalletIdByFromKey: { TIKOP: 'w-vcb' } }),
      3,
    );

    expect(entry.walletId).toBe('w-tikop');
    expect(entry.counterpartWalletId).toBe('w-vcb');
  });

  it('maps a buy row with fractional quantity scaled to smallest unit (25.3 with decimals 2 -> 2530)', () => {
    const entry = importRowToEntryView(
      makeRow({
        line: 6,
        type: 'buy',
        amount: 1_000_000,
        wallet: 'Tikop',
        category: null,
        asset: 'SSISCA',
        quantity: '25.3',
        description: 'Mua SSISCA',
      }),
      baseCtx(),
      4,
    );

    expect(entry).toMatchObject({
      id: 'preview-6',
      type: 'buy',
      amount: 1_000_000,
      walletId: 'w-tikop',
      categoryId: null,
      assetId: 'asset-ssisca',
      quantity: 2530,
    });
  });

  it('falls back to empty walletId and null categoryId when unknown', () => {
    const entry = importRowToEntryView(
      makeRow({
        line: 7,
        wallet: 'ACB 9999',
        category: 'UnknownCat',
      }),
      baseCtx(),
      5,
    );

    expect(entry.walletId).toBe('');
    expect(entry.categoryId).toBeNull();
  });
});

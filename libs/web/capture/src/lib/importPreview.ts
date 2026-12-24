import {
  isCurrencyCode,
  type AssetView,
  type CategoryView,
  type CurrencyCode,
  type EntryView,
  type ImportRow,
  type PersonalEntryType,
  type WalletDetailView,
} from '@cc/core';
import { nameKey } from '@cc/core-capture';

export interface ImportPreviewContext {
  walletIdByNameKey: Record<string, string>;
  noWalletId: string | null;
  toWalletIdByFromKey: Record<string, string>;
  categoryIdByKey: Record<string, string>;
  assetIdByName: Record<string, string>;
  wallets: WalletDetailView[];
  categories: CategoryView[];
  assets: AssetView[];
  provider?: 'gemini' | 'sheet';
}

function resolveWalletId(
  rawName: string | null,
  ctx: ImportPreviewContext,
): string {
  const trimmed = rawName?.trim() ?? '';
  if (!trimmed) return '';
  const key = nameKey(trimmed);
  if (key) {
    const mapped = ctx.walletIdByNameKey[key];
    if (mapped && mapped !== '__create__') return mapped;
    const direct = ctx.wallets.find((w) => !w.archived && nameKey(w.name) === key);
    if (direct) return direct.id;
  }
  return '';
}

function resolveCategoryId(
  type: 'expense' | 'income',
  rawName: string | null,
  ctx: ImportPreviewContext,
): string | null {
  const trimmed = rawName?.trim() ?? '';
  if (!trimmed) return null;
  const key = nameKey(trimmed);
  if (key) {
    const mapped = ctx.categoryIdByKey[`${type}:${key}`];
    if (mapped && mapped !== '__create__') return mapped;
    const direct = ctx.categories.find(
      (c) => c.type === type && !c.hidden && nameKey(c.name) === key,
    );
    if (direct) return direct.id;
  }
  return null;
}

function resolveAsset(
  rawName: string | null,
  ctx: ImportPreviewContext,
): { id: string | null; decimals: number } {
  const trimmed = rawName?.trim() ?? '';
  if (!trimmed) return { id: null, decimals: 2 };
  const mappedId = ctx.assetIdByName[trimmed];
  if (mappedId && mappedId !== '__create__') {
    const found = ctx.assets.find((a) => a.id === mappedId);
    return { id: mappedId, decimals: found?.decimals ?? 2 };
  }
  const lower = trimmed.toLowerCase();
  const direct = ctx.assets.find(
    (a) => !a.hidden && a.name.trim().toLowerCase() === lower,
  );
  if (direct) {
    return { id: direct.id, decimals: direct.decimals };
  }
  return { id: trimmed, decimals: 2 };
}

function parseQuantityToSmallestUnit(
  raw: string | null,
  decimals: number,
): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  const scaled = Math.round(num * 10 ** decimals);
  return Number.isSafeInteger(scaled) && scaled > 0 ? scaled : null;
}

export function importRowToEntryView(
  row: ImportRow,
  ctx: ImportPreviewContext,
  index: number,
): EntryView {
  const entryType: PersonalEntryType =
    row.type === 'transfer' ? 'transfer_out' : row.type;

  const walletId = row.wallet?.trim()
    ? resolveWalletId(row.wallet, ctx)
    : (ctx.noWalletId ?? '');

  let counterpartWalletId: string | null = null;
  if (row.type === 'transfer') {
    if (row.toWallet?.trim()) {
      counterpartWalletId = resolveWalletId(row.toWallet, ctx) || null;
    } else if (row.wallet?.trim()) {
      const fromKey = nameKey(row.wallet);
      const dest = fromKey ? ctx.toWalletIdByFromKey[fromKey] : undefined;
      counterpartWalletId = dest && dest !== '__create__' ? dest : null;
    }
  }

  const categoryId =
    row.type === 'expense' || row.type === 'income'
      ? resolveCategoryId(row.type, row.category, ctx)
      : null;

  let assetId: string | null = null;
  let quantity: number | null = null;
  if (row.type === 'buy' || row.type === 'sell') {
    const resolved = resolveAsset(row.asset, ctx);
    assetId = resolved.id;
    quantity = parseQuantityToSmallestUnit(row.quantity, resolved.decimals);
  }

  const upperCurrency = row.currency.trim().toUpperCase();
  const currency: CurrencyCode = isCurrencyCode(upperCurrency)
    ? upperCurrency
    : 'VND';

  const tags = ctx.provider === 'gemini' ? ['import', 'gemini'] : ['import'];
  const secs = String(index % 60).padStart(2, '0');

  return {
    id: `preview-${row.line}`,
    walletId,
    type: entryType,
    amount: Math.abs(row.amount),
    currency,
    categoryId,
    assetId,
    quantity,
    transferId: row.type === 'transfer' ? `preview-tr-${row.line}` : null,
    counterpartWalletId,
    date: row.date,
    time: row.time ?? null,
    note: row.description ?? null,
    tags,
    excludeFromReports: false,
    source: 'import_sheet',
    beforeStart: false,
    createdAt: `${row.date}T${row.time ?? '00:00'}:${secs}Z`,
  };
}

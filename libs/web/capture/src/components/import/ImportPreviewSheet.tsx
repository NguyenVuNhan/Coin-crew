import type { JSX } from 'react';
import {
  assetQuantityLabel,
  type AssetView,
  type CategoryView,
  type EntryView,
  type ImportRow,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Amount } from '@cc/web-ui/components/Amount';
import { Icon } from '@cc/web-ui/components/icons';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { cn } from '@cc/web-ui/lib/utils';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { formatFullCalendarDate } from '@cc/web-shared/lib/rowHelpers';

export interface PreviewDetailItem {
  row: ImportRow;
  entry: EntryView;
  fallbackWalletName?: string;
  fallbackCounterpartName?: string;
  fallbackCategoryName?: string;
  isDuplicate?: boolean;
}

export interface ImportPreviewSheetProps {
  item: PreviewDetailItem | null;
  wallets: WalletDetailView[];
  categories: CategoryView[];
  assets: AssetView[];
  onClose: () => void;
}

export function ImportPreviewSheet({
  item,
  wallets,
  categories,
  assets,
  onClose,
}: ImportPreviewSheetProps): JSX.Element {
  const t = useT();

  const entry = item?.entry ?? null;
  const row = item?.row ?? null;

  const isTransfer = entry?.type === 'transfer_in' || entry?.type === 'transfer_out';
  const isTrade = entry?.type === 'buy' || entry?.type === 'sell';
  const isBuy = entry?.type === 'buy';
  const isExpense = entry?.type === 'expense';
  const isIncome = entry?.type === 'income';
  const isStandard = isExpense || isIncome;

  const walletById = new Map(wallets.map((w) => [w.id, w.name]));
  const category = entry?.categoryId
    ? categories.find((c) => c.id === entry.categoryId)
    : undefined;
  const asset = entry?.assetId
    ? assets.find((a) => a.id === entry.assetId)
    : undefined;
  const assetName = asset?.name ?? row?.asset?.trim() ?? entry?.assetId ?? '';

  const amountTone: 'neutral' | 'danger' | 'success' =
    isTransfer || isTrade ? 'neutral' : isExpense ? 'danger' : 'success';
  const signClass =
    amountTone === 'danger'
      ? 'text-danger'
      : amountTone === 'success'
        ? 'text-success'
        : 'text-foreground';
  const signPrefix = isTransfer
    ? ''
    : isTrade
      ? isBuy
        ? '\u2212'
        : '+'
      : isExpense
        ? '\u2212'
        : '+';

  const typeLabel = entry
    ? isTransfer
      ? t('import.transferLabel')
      : isBuy
        ? t('import.buyLabel')
        : entry.type === 'sell'
          ? t('import.sellLabel')
          : isExpense
            ? t('import.expenseLabel')
            : t('import.incomeLabel')
    : '';

  const resolvedWalletName = entry?.walletId ? walletById.get(entry.walletId) : undefined;
  const fromWalletDisplay = resolvedWalletName ?? item?.fallbackWalletName ?? '';
  const resolvedCounterpartName = entry?.counterpartWalletId
    ? walletById.get(entry.counterpartWalletId)
    : undefined;
  const toWalletDisplay = resolvedCounterpartName ?? item?.fallbackCounterpartName ?? '';

  const walletMissing = !fromWalletDisplay;
  const walletText = isTransfer
    ? toWalletDisplay
      ? `${fromWalletDisplay || t('import.previewNoWallet')} \u2192 ${toWalletDisplay}`
      : fromWalletDisplay
        ? `${fromWalletDisplay} \u2192 ${t('import.previewNoWallet')}`
        : t('import.previewNoWallet')
    : fromWalletDisplay || t('import.previewNoWallet');

  const quantityText =
    isTrade && entry
      ? asset && entry.quantity != null
        ? assetQuantityLabel(entry.quantity, asset)
        : (row?.quantity ?? (entry.quantity != null ? String(entry.quantity) : ''))
      : '';

  return (
    <Sheet
      open={item !== null}
      onClose={onClose}
      title={t('transactions.detailTitle')}
    >
      {item && entry && row && (
        <div
          data-testid="import-preview-sheet"
          className="fsl-import-preview-sheet flex flex-col gap-3 pb-2"
        >
          <div className="flex flex-col items-start gap-1.5 px-1 py-1">
            <span
              data-testid="import-preview-sheet-amount"
              className={cn(
                'inline-flex items-baseline text-2xl font-bold tabular-nums',
                signClass,
              )}
            >
              {signPrefix && <span>{signPrefix}</span>}
              <Amount
                value={Math.abs(entry.amount)}
                currency={entry.currency}
                tone={amountTone}
                size="xl"
              />
            </span>
            {item.isDuplicate && (
              <Pill tone="warning">{t('import.countDuplicate')}</Pill>
            )}
          </div>

          <GroupedList bordered>
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">{t('import.field.type')}</span>
              <span className="font-medium text-foreground text-right">{typeLabel}</span>
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">{t('personalEntry.wallet')}</span>
              <span
                className={cn(
                  'font-medium text-right break-words',
                  walletMissing ? 'text-muted-foreground' : 'text-foreground',
                )}
              >
                {walletText}
              </span>
            </div>

            {isStandard && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="text-muted-foreground">
                  {t('transactions.categoryLabel')}
                </span>
                {category ? (
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                    <Icon
                      name={categoryIconName(
                        category.icon,
                        isExpense ? 'expense' : 'income',
                      )}
                      size={16}
                      className="shrink-0 text-secondary-foreground"
                    />
                    <span className="truncate">{category.name}</span>
                  </span>
                ) : item.fallbackCategoryName ? (
                  <span className="font-medium text-foreground text-right truncate">
                    {item.fallbackCategoryName}
                  </span>
                ) : (
                  <span className="text-muted-foreground text-right">
                    {t('import.previewNoCategory')}
                  </span>
                )}
              </div>
            )}

            {isTrade && assetName && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="text-muted-foreground">{t('personalEntry.asset')}</span>
                <span className="font-medium text-foreground text-right">
                  {assetName}
                </span>
              </div>
            )}

            {isTrade && quantityText && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="text-muted-foreground">
                  {t('personalEntry.quantity')}
                </span>
                <span className="font-medium text-foreground tabular-nums text-right">
                  {quantityText}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">{t('personalEntry.date')}</span>
              <span className="font-medium text-foreground tabular-nums text-right">
                {entry.time
                  ? `${formatFullCalendarDate(entry.date)} · ${entry.time}`
                  : formatFullCalendarDate(entry.date)}
              </span>
            </div>

            {entry.note && (
              <div className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                <span className="text-muted-foreground shrink-0">
                  {t('personalEntry.note')}
                </span>
                <span className="font-medium text-foreground text-right break-words">
                  {entry.note}
                </span>
              </div>
            )}

            {entry.tags.length > 0 && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="text-muted-foreground shrink-0">
                  {t('personalEntry.tags')}
                </span>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {entry.tags.map((tag) => (
                    <Pill key={tag} tone="accent" className="text-xs">
                      #{tag}
                    </Pill>
                  ))}
                </div>
              </div>
            )}

            {row.reference && (
              <div className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                <span className="text-muted-foreground shrink-0">
                  {t('import.field.reference')}
                </span>
                <span className="font-medium text-foreground tabular-nums text-right break-all">
                  {row.reference}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                {t('import.previewSourceLabel')}
              </span>
              <span className="font-medium text-foreground tabular-nums text-right">
                {t('import.previewLineInSheet', { line: row.line })}
              </span>
            </div>
          </GroupedList>

          <p className="m-0 px-1 text-center text-xs text-muted-foreground">
            {t('import.previewUnsavedNote')}
          </p>
        </div>
      )}
    </Sheet>
  );
}

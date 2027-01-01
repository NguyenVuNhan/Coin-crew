import type { JSX, ReactNode } from 'react';
import { Link } from 'react-router';
import {
  assetQuantityLabel,
  DEPOSIT_PRINCIPAL_NOTE,
  formatMoney,
  formatMoneyCode,
  isOwnSavings,
  type AssetView,
  type BookRow,
  type CategoryView,
  type EntryView,
  type GroupRow,
  type GroupSettingsView,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Amount } from '@cc/web-ui/components/Amount';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';
import { ledgerDetailsPath } from '../lib/detailsNav';

import { AssetIcon } from './AssetIcon';
import { categoryIconName } from '../lib/categoryIcon';
import { GroupTxRow } from './GroupTxRow';
import { formatCompactRowDate, shouldShowWalletName } from '../lib/rowHelpers';

export { categoryIconName as resolveCategoryIcon };

export interface TransactionRowProps {
  row: BookRow;
  categories?: CategoryView[];
  wallets?: WalletDetailView[];
  assets?: AssetView[];
  settings?: GroupSettingsView;
  showDate?: boolean;
  showBeforeStartCue?: boolean;
  hideWalletName?: boolean;
  alwaysShowWallet?: boolean;
  fallbackWalletName?: string;
  fallbackCounterpartName?: string;
  fallbackCategoryName?: string;
  missingCategoryLabel?: string;
  badge?: ReactNode;
  title?: string;
  testId?: string;
  titleMode?: 'category' | 'detail';
  onOpenEntry?: (entry: EntryView) => void;
  onOpenGroup?: (row: GroupRow) => void;
}

export const ROW_BASE_CLASS =
  'fsl-tx-row w-full text-left flex items-center gap-3 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none cursor-pointer bg-transparent border-0';

export function TransactionRow({
  row,
  categories = [],
  wallets = [],
  assets = [],
  settings,
  showDate = false,
  showBeforeStartCue = true,
  hideWalletName = false,
  alwaysShowWallet = false,
  fallbackWalletName,
  fallbackCounterpartName,
  fallbackCategoryName,
  missingCategoryLabel,
  badge,
  title: titleOverride,
  testId,
  titleMode = 'category',
  onOpenEntry,
  onOpenGroup,
}: TransactionRowProps): JSX.Element {
  const t = useT();
  if (row.kind === 'group') {
    return (
      <GroupTxRow
        row={row}
        wallets={wallets}
        categories={categories}
        settings={settings}
        showDate={showDate}
        showBeforeStartCue={showBeforeStartCue}
        hideWalletName={hideWalletName}
        onOpen={onOpenGroup}
      />
    );
  }
  const walletById = new Map(wallets.map((w) => [w.id, w]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const assetMap = new Map(assets.map((a) => [a.id, a]));

  if (row.kind === 'person') {
    const personWallet = walletById.get(row.walletId);
    const walletName = personWallet?.name ?? '';
    const showWallet = Boolean(
      walletName && shouldShowWalletName(wallets, personWallet, hideWalletName),
    );
    const beforeStart =
      personWallet !== undefined && row.date < personWallet.startDate;
    const metaParts = [
      showDate ? formatCompactRowDate(row.date, t) : '',
      row.note,
      showWallet ? walletName : '',
      beforeStart && showBeforeStartCue ? t('wallet.beforeStart') : '',
    ].filter(Boolean);
    const title = t('transactions.withPeople', {
      names: row.people.join(', '),
    });
    const href = ledgerDetailsPath(row.tripId, 'expense', row.id);
    const amountText = `\u2212${formatMoney(Math.abs(row.share), row.currency)}`;
    const ariaLabel = [
      title,
      amountText,
      t('transactions.yourShare'),
      ...metaParts,
    ]
      .filter(Boolean)
      .join('. ');

    return (
      <Link
        to={href}
        data-testid={`tx-row-${row.id}`}
        aria-label={ariaLabel}
        className={cn(ROW_BASE_CLASS, 'no-underline')}
      >
        <span
          aria-hidden="true"
          className="size-10 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
        >
          <Icon name="users" size={18} />
        </span>
        <div className="min-w-0 flex-1 overflow-hidden flex flex-col gap-0.5">
          <span className="text-sm font-semibold text-foreground truncate">{title}</span>
          {metaParts.length > 0 && (
            <span className="text-xs text-muted-foreground truncate">
              {metaParts.join(' · ')}
            </span>
          )}
        </div>
        <div className="flex flex-col items-end gap-0.5 shrink-0">
          <span className="fsl-tx-row__amount text-sm font-semibold tabular-nums whitespace-nowrap text-danger">
            {`\u2212${formatMoney(Math.abs(row.share), row.currency)}`}
          </span>
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {t('transactions.yourShare')}
          </span>
        </div>
      </Link>
    );
  }

  const entry = row.entry;
  // A term deposit's own rows: the first payment and the principal coming back are the user's money moving.
  const isReturn = entry.deposit?.part === 'principal';
  const ownSavings = isOwnSavings(entry);
  const interest = row.interest;
  const linked = entry.linkedEntry;
  const isLeg = Boolean(linked);
  const isTransfer = entry.type === 'transfer_in' || entry.type === 'transfer_out';
  const isTransferOut = entry.type === 'transfer_out';
  const isTrade = entry.type === 'buy' || entry.type === 'sell';
  const isBuy = entry.type === 'buy';
  const isExpense = entry.type === 'expense';
  const category = entry.categoryId ? categoryMap.get(entry.categoryId) : undefined;
  const asset = entry.assetId ? assetMap.get(entry.assetId) : undefined;
  const assetName = asset?.name ?? entry.assetId ?? '';
  const linkedAsset = linked?.assetId ? assetMap.get(linked.assetId) : undefined;
  const linkedAssetName = linkedAsset?.name ?? linked?.assetId ?? '';
  const entryWallet = walletById.get(entry.walletId);
  const walletName = entryWallet?.name ?? fallbackWalletName ?? '';
  const cashWalletName = entry.cashWalletId
    ? walletById.get(entry.cashWalletId)?.name
    : undefined;
  const hasCashWalletPair = Boolean(entry.cashWalletId && cashWalletName && walletName);
  const walletLabel = hasCashWalletPair
    ? entry.type === 'sell'
      ? `${walletName} \u2192 ${cashWalletName}`
      : `${cashWalletName} \u2192 ${walletName}`
    : walletName;
  const showWallet = Boolean(
    walletLabel &&
      !hideWalletName &&
      (alwaysShowWallet ||
        hasCashWalletPair ||
        Boolean(!entryWallet && fallbackWalletName) ||
        shouldShowWalletName(wallets, entryWallet, hideWalletName)),
  );
  const counterpartName =
    (entry.counterpartWalletId
      ? walletById.get(entry.counterpartWalletId)?.name
      : undefined) ??
    fallbackCounterpartName ??
    '';

  const trimmedNote = entry.note?.trim() ?? '';
  const genericEntryLabel = isExpense ? t('personalEntry.expense') : t('personalEntry.income');
  const isDetailStandard = titleMode === 'detail' && !isTransfer && !isTrade;
  const noteUsedAsTitle = isDetailStandard && Boolean(trimmedNote);
  const walletUsedAsTitle = isDetailStandard && !trimmedNote && Boolean(walletName);

  const isMissingCategory =
    !isTransfer && !isTrade && !isDetailStandard && !category && !fallbackCategoryName && Boolean(missingCategoryLabel);

  const computedTitle = isReturn
    ? t('savings.returned')
    : linked
    ? linked.type === 'deposit'
      ? t('personalEntry.depositTab')
      : linked.type === 'buy'
        ? t('transactions.buyAssetTitle', { asset: linkedAssetName })
        : t('transactions.sellAssetTitle', { asset: linkedAssetName })
    : isTransfer
      ? t('personalEntry.transfer')
      : isTrade
        ? isBuy
          ? t('transactions.buyAssetTitle', { asset: assetName })
          : t('transactions.sellAssetTitle', { asset: assetName })
        : isDetailStandard
          ? trimmedNote || walletName || genericEntryLabel
          : (category?.name ?? fallbackCategoryName ?? missingCategoryLabel ?? genericEntryLabel);
  const title = titleOverride ?? computedTitle;

  const iconName: IconName = isReturn
    ? 'piggy-bank'
    : linked
    ? linked.type === 'deposit'
      ? 'piggy-bank'
      : 'trending-up'
    : isTransfer
      ? 'swap'
      : isTrade
        ? 'trending-up'
        : categoryIconName(category?.icon, isExpense ? 'expense' : 'income');

  const datePart = showDate ? formatCompactRowDate(entry.date, t) : '';
  const beforeStartPart =
    entry.beforeStart && showBeforeStartCue ? t('wallet.beforeStart') : '';
  const tags = [...new Set([...entry.tags, ...(interest?.tags ?? [])])];
  const tagText = tags.map((tag) => `#${tag}`).join(' ');
  const qtyPart =
    isTrade && asset && entry.quantity != null
      ? assetQuantityLabel(entry.quantity, asset)
      : '';
  const metaParts = isTrade
    ? [
        datePart,
        qtyPart,
        showWallet ? walletLabel : '',
        entry.note ?? '',
        tagText,
        beforeStartPart,
      ].filter(Boolean)
    : [
        datePart,
        // A direct deposit's automatic note only repeats its title.
        isReturn && interest ? t('savings.principalAndInterest') : '',
        noteUsedAsTitle || (hasCashWalletPair && trimmedNote === title) || (isReturn && trimmedNote === DEPOSIT_PRINCIPAL_NOTE)
          ? ''
          : (entry.note ?? ''),
        showWallet && !walletUsedAsTitle ? walletLabel : '',
        tagText,
        beforeStartPart,
      ].filter(Boolean);

  const formattedAmount = formatMoney(Math.abs(entry.amount), entry.currency);
  const signedText = isLeg
    ? `${isTransferOut ? '\u2212' : '+'}${formattedAmount}`
    : isTransfer
      ? formattedAmount
      : isExpense
        ? `\u2212${formattedAmount}`
        : `+${formattedAmount}`;

  const interestText = interest
    ? t('savings.plusInterest', { amount: formatMoney(interest.amount, interest.currency) })
    : '';
  const fx = !isTrade ? entry.fx : undefined;
  const amountTone: 'neutral' | 'danger' | 'success' = isTransfer || ownSavings
    ? 'neutral'
    : isExpense
      ? 'danger'
      : 'success';
  const amountToneClass = isTransfer || ownSavings
    ? 'text-foreground'
    : isExpense
      ? 'text-danger'
      : 'text-success';

  const directionText =
    isTransfer && counterpartName
      ? entry.type === 'transfer_in'
        ? t('transactions.directionFrom', { wallet: counterpartName })
        : t('transactions.directionTo', { wallet: counterpartName })
      : '';
  const isRecurring = entry.source === 'recurring';
  const ariaAmountText = isTrade
    ? `${isBuy ? '\u2212' : '+'}${formattedAmount}`
    : fx
      ? `${isLeg ? (isTransferOut ? '\u2212' : '+') : isTransfer ? '' : isExpense ? '\u2212' : '+'}${formatMoneyCode(Math.abs(fx.amount), fx.currency)}, ${fx.rateMode === 'total' ? '=' : '≈'} ${formattedAmount}`
      : signedText;
  const ariaLabel = [
    title,
    ariaAmountText,
    interestText,
    directionText,
    ...metaParts,
    isRecurring ? t('recurring.markLabel') : '',
  ]
    .filter(Boolean)
    .join('. ');

  const content = (
    <>
      {isTrade ? (
        <span aria-hidden="true" className="relative size-10 shrink-0">
          <AssetIcon
            asset={asset ?? { id: entry.assetId ?? entry.id, name: assetName }}
            size="md"
          />
          <span
            data-testid={isBuy ? 'trade-direction-buy' : 'trade-direction-sell'}
            className="absolute -bottom-0.5 -right-0.5 size-4 rounded-full bg-card ring-2 ring-card grid place-items-center text-foreground"
          >
            <Icon name={isBuy ? 'arrow-down-left' : 'arrow-up-right'} size={12} />
          </span>
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="size-10 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
        >
          <Icon name={iconName} size={18} />
        </span>
      )}
      <div className="min-w-0 flex-1 overflow-hidden flex flex-col gap-0.5">
        <span
          className={cn(
            'text-sm truncate',
            isMissingCategory
              ? 'font-medium text-muted-foreground'
              : 'font-semibold text-foreground',
          )}
        >
          {title}
        </span>
        {(metaParts.length > 0 || isRecurring) && (
          <span className="text-xs text-muted-foreground truncate flex items-center gap-1">
            {metaParts.length > 0 && (
              // Both wallets of a direct buy, sale or deposit must stay readable on a phone.
              <span className={hasCashWalletPair && showWallet ? 'whitespace-normal line-clamp-2' : 'truncate'}>
                {metaParts.join(' · ')}
              </span>
            )}
            {metaParts.length > 0 && isRecurring && <span aria-hidden="true">·</span>}
            {isRecurring && (
              <span
                data-testid="tx-row-recurring-mark"
                className="inline-flex items-center gap-1 shrink-0"
              >
                <Icon name="repeat" size={12} />
                <span>{t('recurring.markLabel')}</span>
              </span>
            )}
          </span>
        )}
      </div>
      <div className="flex flex-col items-end gap-0.5 shrink-0">
        {isTrade ? (
          <span className="fsl-tx-row__amount inline-flex items-baseline text-sm font-semibold tabular-nums whitespace-nowrap text-foreground">
            <span>{isBuy ? '\u2212' : '+'}</span>
            <Amount value={Math.abs(entry.amount)} currency={entry.currency} tone="neutral" size="sm" />
          </span>
        ) : fx ? (
          <div className="fsl-tx-row__fx flex flex-col items-end">
            <span
              className={cn(
                'fsl-tx-row__amount inline-flex items-baseline text-sm font-semibold tabular-nums whitespace-nowrap',
                amountToneClass,
              )}
            >
              {(isLeg || !isTransfer) && (
                <span>{(isLeg ? isTransferOut : isExpense) ? '\u2212' : '+'}</span>
              )}
              <Amount
                value={Math.abs(fx.amount)}
                currency={fx.currency}
                currencyDisplay="code"
                tone={amountTone}
                size="sm"
              />
            </span>
            <Amount
              value={Math.abs(entry.amount)}
              currency={entry.currency}
              approximate={fx.rateMode !== 'total'}
              size="sm"
              className="fsl-tx-row__wallet text-xs font-normal text-muted-foreground"
            />
          </div>
        ) : (
          <span
            className={cn(
              'fsl-tx-row__amount text-sm font-semibold tabular-nums whitespace-nowrap',
              amountToneClass,
            )}
          >
            {signedText}
          </span>
        )}
        {interestText && (
          <span data-testid="tx-row-interest" className="text-xs font-semibold tabular-nums whitespace-nowrap text-success">
            {interestText}
          </span>
        )}
        {directionText && (
          <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap max-w-28 truncate">
            {directionText}
          </span>
        )}
        {badge}
      </div>
    </>
  );

  const resolvedTestId = testId ?? `tx-row-${entry.id}`;

  if (onOpenEntry) {
    return (
      <button
        type="button"
        data-testid={resolvedTestId}
        aria-label={ariaLabel}
        onClick={() => onOpenEntry(entry)}
        className={ROW_BASE_CLASS}
      >
        {content}
      </button>
    );
  }

  return (
    <Link
      to={`/entries/${encodeURIComponent(entry.id)}`}
      state={{ entry }}
      data-testid={resolvedTestId}
      aria-label={ariaLabel}
      className={cn(ROW_BASE_CLASS, 'no-underline')}
    >
      {content}
    </Link>
  );
}

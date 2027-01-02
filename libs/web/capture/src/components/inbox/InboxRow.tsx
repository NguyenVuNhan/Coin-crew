import type { JSX } from 'react';
import { ANDROID_CAPTURE_APPS, CAPTURE_TEST_SOURCE } from '@cc/core-capture';
import {
  BANKS,
  formatMoney,
  vnDate,
  type AssetView,
  type CategoryView,
  type CurrencyCode,
  type InboxFlagView,
  type InboxImportGroup,
  type InboxItemView,
  type RecurringRuleView,
  type WalletDetailView,
} from '@cc/core';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { useT } from '../../copy';
import { isDeadlinePassed } from '../../lib/bankDeadline';
import { otherParty } from '../../lib/transferTitle';
import { ActionRow, type RowAction } from '@cc/web-ui/components/ActionRow';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { Pill } from '@cc/web-ui/components/Pill';
import { cn } from '@cc/web-ui/lib/utils';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { draftCurrency, draftIcon, draftTitle } from '@cc/web-shared/components/PlannedItemCard';
import { isoToVnDateTime } from './CaptureClue';
import { plannedReviewHeading } from './plannedReview';
import { canQuickConfirm } from './quickConfirm';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export function formatInboxVnTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const vn = new Date(ms + VN_OFFSET_MS);
  return `${String(vn.getUTCHours()).padStart(2, '0')}:${String(vn.getUTCMinutes()).padStart(2, '0')}`;
}

/** "VCB" → "Vietcombank"; falls back to the code when unknown. */
export function bankNameForCode(code: string | null | undefined): string | null {
  const trimmed = code?.trim();
  if (!trimmed) return null;
  const up = trimmed.toUpperCase();
  const bank = BANKS.find((b) => b.code.toUpperCase() === up);
  return bank ? bank.shortName : trimmed;
}

/** Label for an inbox import group: picture imports name the kind and bank; spreadsheets stay Sheet / Gemini. */
export function formatImportGroupLabel(
  group: Pick<InboxImportGroup, 'provider' | 'kind' | 'bank'>,
  t: ReturnType<typeof useT>,
): string {
  if (group.kind) {
    return [t('pictures.row'), bankNameForCode(group.bank)].filter(Boolean).join(' · ');
  }
  return group.provider === 'gemini' ? t('import.source.gemini') : t('import.source.sheet');
}

/** The check's title for a picture-import capture item (other party for a transfer, else the bank words). */
export function captureBankTitle(capture: NonNullable<InboxItemView['capture']>): string | null {
  if (isDeadlinePassed(capture.meta.bankWordsUntil)) return null;
  const bankWords = capture.meta.bankWords?.trim();
  if (!bankWords) return null;
  const isTransfer = capture.draft.type === 'transfer';
  const isIncome = capture.draft.type === 'income' || capture.draft.type === 'sell';
  return (
    otherParty(bankWords, isIncome ? 'in' : isTransfer ? null : 'out', capture.meta.accountLast4 ?? null) ??
    bankWords
  );
}

/** "com.VCB" → "Vietcombank", "com.mbmobile" → "MBBank"; else the last package segment. */
function androidSourceLabel(pkg: string): string {
  const segs = pkg.split('.').filter((s) => s && !['com', 'vn', 'android', 'app', 'mobile'].includes(s.toLowerCase()));
  for (const seg of segs) {
    const up = seg.toUpperCase();
    const bank = BANKS.find((b) => b.code.length >= 2 && (up === b.code.toUpperCase() || up.startsWith(b.code.toUpperCase())));
    if (bank) return bank.shortName;
  }
  return segs[segs.length - 1] ?? pkg;
}

export function formatInboxSource(
  source: string | null | undefined,
  recurringLabel: string,
  tags?: readonly string[] | null,
  sheetLabel = 'Sheet',
  testLabel = 'MacroDroid · thử',
  picturesLabel = 'Screenshots',
): string {
  if (!source) return recurringLabel;
  if (source.startsWith('picture:')) {
    const bank = bankNameForCode(source.slice('picture:'.length));
    return bank ? `${picturesLabel} · ${bank}` : picturesLabel;
  }
  const pkg = source.startsWith('android:') ? source.slice('android:'.length) : source;
  if (pkg === CAPTURE_TEST_SOURCE) return testLabel;
  switch (source) {
    case 'apple_pay':
      return 'Apple Pay';
    case 'google_wallet':
      return 'Google Wallet';
    case 'sheet':
      return tags?.includes('gemini') ? 'Gemini' : sheetLabel;
    case 'shortcut':
      return 'Shortcut';
    default:
      return source.startsWith('android:') ? androidSourceLabel(pkg) : source;
  }
}

/** Like formatInboxSource, but Android packages show their app name ("com.VCB" → "VCB Digibank"). */
export function formatInboxAppSource(
  source: string | null | undefined,
  recurringLabel: string,
  tags?: readonly string[] | null,
  sheetLabel = 'Sheet',
  testLabel = 'MacroDroid · thử',
  picturesLabel = 'Screenshots',
): string {
  const pkg = source?.startsWith('android:') ? source.slice('android:'.length) : source;
  const app = pkg ? ANDROID_CAPTURE_APPS.find((a) => a.pkg === pkg) : undefined;
  return app ? app.name : formatInboxSource(source, recurringLabel, tags, sheetLabel, testLabel, picturesLabel);
}

export function itemAgeDays(item: InboxItemView, todayYmd: string): number {
  const refYmd =
    item.capture?.meta.source === 'sheet'
      ? item.createdOn
      : item.capture
        ? isoToVnDateTime(item.capture.draft.occurredAt, item.dueOn).date
        : item.dueOn;
  const [ty, tm, td] = todayYmd.split('-').map(Number);
  const [xy, xm, xd] = refYmd.split('-').map(Number);
  if (!ty || !tm || !td || !xy || !xm || !xd) return item.waitingDays;
  const todayMs = Date.UTC(ty, tm - 1, td);
  const refMs = Date.UTC(xy, xm - 1, xd);
  return Math.max(0, Math.round((todayMs - refMs) / 86_400_000));
}

export function isInboxItemFine(item: InboxItemView): boolean {
  if (item.capture) {
    return item.capture.looksFine;
  }
  return (
    item.kind === 'recurring_occurrence' &&
    Boolean(item.draft) &&
    item.draft?.type !== 'buy'
  );
}

export interface InboxRowProps {
  item: InboxItemView;
  walletsById: Map<string, WalletDetailView>;
  categoriesById: Map<string, CategoryView>;
  assetsById: Map<string, AssetView>;
  rule?: RecurringRuleView;
  selected?: boolean;
  selectMode?: boolean;
  checked?: boolean;
  onToggleCheck?: (id: string) => void;
  onOpen: (item: InboxItemView) => void;
  onConfirm: (item: InboxItemView) => void;
  onDismiss: (item: InboxItemView) => void;
  onOpenFlag: (item: InboxItemView, flag: InboxFlagView) => void;
  onFocus?: (item: InboxItemView) => void;
  hintable?: boolean;
  todayYmd?: string;
}

export function InboxRow({
  item,
  walletsById,
  categoriesById,
  assetsById,
  rule,
  selected = false,
  selectMode = false,
  checked = false,
  onToggleCheck,
  onOpen,
  onConfirm,
  onDismiss,
  onOpenFlag,
  onFocus,
  hintable = false,
  todayYmd,
}: InboxRowProps): JSX.Element {
  const t = useT();
  const capture = item.capture;
  const fine = isInboxItemFine(item);
  const plannedHeading = plannedReviewHeading(item, { rule, categoriesById, assetsById, walletsById }, t);
  const selecting = selectMode && !plannedHeading;
  const openDisabled = selectMode && Boolean(plannedHeading);
  const isSelected = selected && !openDisabled;

  let title: string;
  let icon: IconName;
  let amount: number | null;
  let currency: CurrencyCode;
  let isIncome: boolean;
  let isTransfer = false;
  let subLine: string;

  if (capture) {
    const wallet = capture.draft.walletId
      ? walletsById.get(capture.draft.walletId)
      : undefined;
    const toWallet = capture.draft.toWalletId
      ? walletsById.get(capture.draft.toWalletId)
      : undefined;
    const category = capture.draft.categoryId
      ? categoriesById.get(capture.draft.categoryId)
      : undefined;
    const asset = capture.draft.assetId
      ? assetsById.get(capture.draft.assetId)
      : undefined;
    isTransfer = capture.draft.type === 'transfer';
    const isTrade = capture.draft.type === 'buy' || capture.draft.type === 'sell';
    isIncome = capture.draft.type === 'income' || capture.draft.type === 'sell';
    const time = formatInboxVnTime(capture.draft.occurredAt);
    const src = formatInboxAppSource(
      capture.meta.source,
      t('inbox.sourceRecurring'),
      capture.draft.tags,
      t('import.source.sheet'),
      t('inbox.sourceTest'),
      t('pictures.row'),
    );
    amount = capture.draft.amount;
    currency = (capture.draft.currency ?? wallet?.currency ?? 'VND') as CurrencyCode;

    const bankTitle = captureBankTitle(capture);

    if (isTransfer) {
      icon = 'swap';
      const pairLabel =
        wallet && toWallet ? `${wallet.name} → ${toWallet.name}` : wallet?.name;
      title =
        capture.draft.merchant?.trim() || bankTitle || pairLabel || t('import.transferLabel');
      subLine = [time, src, pairLabel || t('import.transferBetweenWallets')]
        .filter(Boolean)
        .join(' · ');
    } else if (isTrade) {
      icon = 'trending-up';
      const tradeLabel =
        capture.draft.type === 'buy' ? t('import.buyLabel') : t('import.sellLabel');
      title =
        capture.draft.merchant?.trim() ||
        (asset ? `${tradeLabel} ${asset.name}` : tradeLabel);
      subLine = [time, src, wallet?.name, asset?.name].filter(Boolean).join(' · ');
    } else {
      title =
        capture.draft.merchant?.trim() ||
        bankTitle ||
        category?.name ||
        t('inbox.unknownMerchant');
      icon = categoryIconName(category?.icon, isIncome ? 'income' : 'expense');
      subLine = [time, src, wallet?.name, category?.name].filter(Boolean).join(' · ');
    }
  } else if (plannedHeading) {
    ({ title, icon } = plannedHeading);
    amount = item.kind === 'alloc_transfer' ? (item.draft?.amount ?? null) : null;
    currency = draftCurrency(item.draft, walletsById);
    isIncome = false;
    isTransfer = item.kind === 'alloc_transfer';
    subLine = openDisabled ? t('inbox.needsOwnDecision') : '';
  } else {
    title = draftTitle(item.draft, categoriesById, assetsById, t);
    icon = draftIcon(item.draft, categoriesById);
    amount = item.draft?.amount ?? null;
    currency = draftCurrency(item.draft, walletsById);
    isIncome = item.draft?.type === 'income';
    const walletName = item.draft?.walletId
      ? walletsById.get(item.draft.walletId)?.name
      : undefined;
    const categoryName = item.draft?.categoryId
      ? categoriesById.get(item.draft.categoryId)?.name
      : undefined;
    subLine = [t('inbox.sourceRecurring'), walletName, categoryName]
      .filter(Boolean)
      .join(' · ');
  }

  const walletCurrency = capture?.draft.walletId
    ? walletsById.get(capture.draft.walletId)?.currency
    : undefined;
  const isForeign = Boolean(
    capture?.draft.currency &&
      ((walletCurrency && capture.draft.currency !== walletCurrency) ||
        (!walletCurrency && capture.draft.currency !== 'VND')),
  );
  const isTest = Boolean(capture?.meta.test);
  const needsAmount = Boolean(
    capture && !isTest && (capture.meta.needsAmount || capture.draft.amount === null),
  );
  const isUnfamiliar = Boolean(
    capture && !isTest && !capture.meta.trusted && !capture.meta.explicitFields,
  );
  const flags = capture?.flags ?? [];
  const ageDays = itemAgeDays(item, todayYmd ?? vnDate(new Date()));
  const hasWarningState = !isTest && (flags.length > 0 || isForeign || needsAmount);

  const quickConfirmable = canQuickConfirm(item, walletsById);
  const actions: RowAction[] = selectMode || plannedHeading
    ? []
    : [
        ...(quickConfirmable && !capture?.meta.test
          ? [
              {
                id: 'confirm',
                label: t('inbox.confirmOne'),
                icon: 'check' as const,
                tone: 'success' as const,
                testId: `inbox-row-confirm-${item.id}`,
                onSelect: () => onConfirm(item),
              },
            ]
          : []),
        {
          id: 'dismiss',
          label: t('inbox.dismiss'),
          icon: 'x' as const,
          tone: 'danger' as const,
          testId: `inbox-row-dismiss-${item.id}`,
          onSelect: () => onDismiss(item),
        },
      ];

  const amountText =
    amount !== null
      ? isTransfer
        ? formatMoney(amount, currency)
        : `${isIncome ? '+' : '\u2212'}${formatMoney(amount, currency)}`
      : '—';

  const hasFlagBar =
    isTest || flags.length > 0 || isForeign || needsAmount || isUnfamiliar || ageDays > 3;

  const leadingCheck = selecting ? (
    <span className="size-11 -ml-2 grid place-items-center shrink-0">
      <Checkbox
        checked={checked}
        aria-label={title}
        data-testid={`inbox-row-check-${item.id}`}
        onCheckedChange={() => onToggleCheck?.(item.id)}
        className="rounded-full"
      />
    </span>
  ) : undefined;

  return (
    <div
      data-testid={`inbox-row-${item.id}`}
      onFocus={openDisabled ? undefined : () => onFocus?.(item)}
      className={cn(
        'fsl-inbox-row flex flex-col [content-visibility:auto] [contain-intrinsic-size:auto_72px]',
        isSelected && 'fsl-inbox-row--selected bg-accent',
        openDisabled && 'opacity-60',
      )}
    >
      <ActionRow
        label={openDisabled ? `${title}. ${subLine}` : title}
        actions={actions}
        selected={isSelected}
        leading={leadingCheck}
        openTestId={`inbox-row-open-${item.id}`}
        openDisabled={openDisabled}
        hintable={hintable}
        onOpen={() => {
          if (selecting) {
            onToggleCheck?.(item.id);
          } else {
            onOpen(item);
          }
        }}
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-9 rounded-full grid place-items-center shrink-0',
            hasWarningState
              ? 'bg-warning-soft text-warning-foreground'
              : 'bg-secondary text-secondary-foreground',
          )}
        >
          <Icon name={icon} size={18} />
        </span>

        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-foreground truncate">{title}</div>
          {subLine && (
            <div className="text-xs text-muted-foreground truncate tabular-nums">
              {subLine}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(!plannedHeading || amount !== null) && (
            <span
              className={cn(
                'text-sm font-semibold tabular-nums whitespace-nowrap',
                amount === null
                  ? 'text-muted-foreground'
                  : isTransfer
                    ? 'text-foreground'
                    : isIncome
                      ? 'text-success'
                      : 'text-danger',
              )}
            >
              {amountText}
            </span>
          )}
          {fine && !selectMode && (
            <span
              data-testid={`inbox-row-tick-${item.id}`}
              role="img"
              aria-label={t('inbox.looksFine')}
              title={t('inbox.looksFine')}
              className="fsl-inbox-row__tick text-success shrink-0 inline-flex items-center"
            >
              <Icon name="circleCheck" size={16} />
            </span>
          )}
          {!selectMode && (
            <Icon
              name="chevronRight"
              size={16}
              aria-hidden="true"
              className="text-muted-foreground shrink-0 lg:hidden"
            />
          )}
        </div>
      </ActionRow>

      {hasFlagBar && (
        <div className="fsl-inbox-row__flags flex flex-wrap items-center gap-1.5 pl-16 pr-4 pb-2.5 -mt-1">
          {isTest && (
            <Pill tone="accent" data-testid="inbox-test-pill">
              {t('inbox.testPill')}
            </Pill>
          )}
          {flags.map((flag) => {
            const isGroup =
              flag.kind === 'group_expense' || flag.kind === 'group_payment';
            return (
              <button
                key={`${flag.kind}:${flag.id}`}
                type="button"
                data-testid={`inbox-flag-${item.id}`}
                onClick={() => onOpenFlag(item, flag)}
                className="fsl-inbox-row__flag-btn inline-flex items-center min-h-11 -my-2 bg-transparent border-0 p-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
              >
                <Pill tone="warning">
                  {flag.conflict
                    ? t('import.conflictPill')
                    : isGroup
                      ? t('inbox.flagGroupDup')
                      : t('inbox.flagDup')}
                </Pill>
              </button>
            );
          })}
          {isForeign && <Pill tone="warning">{t('inbox.flagForeign')}</Pill>}
          {needsAmount && <Pill tone="warning">{t('inbox.flagNeedsAmount')}</Pill>}
          {isUnfamiliar && <Pill tone="neutral">{t('inbox.flagUnfamiliar')}</Pill>}
          {ageDays > 3 && (
            <Pill tone="neutral" data-testid={`inbox-row-age-${item.id}`}>
              {t('inbox.waitingDays', { days: ageDays })}
            </Pill>
          )}
        </div>
      )}
    </div>
  );
}

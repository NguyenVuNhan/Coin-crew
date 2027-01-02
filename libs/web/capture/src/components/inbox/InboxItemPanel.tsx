import { useEffect, useId, useMemo, useState, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  CURRENCIES,
  assetUnitText,
  formatMoney,
  formatQuantity,
  type AssetView,
  type CategoryView,
  type CurrencyCode,
  type EntryInput,
  type InboxItemView,
  type RecurringRuleView,
  type WalletDetailView,
} from '@cc/core';
import { nameKey, parseQuantity, quantityInputDecimals } from '@cc/core-capture';
import { useT } from '../../copy';
import {
  PERSONAL_INBOX_KEY,
  useDismissInboxItem,
  useInbox,
  useResolveDuplicate,
} from '@cc/web-data-access/inbox';
import { useAssignImportName } from '../../data/imports';
import {
  useAssets,
  useCategories,
  usePersonalList,
  useWalletDetails,
} from '@cc/web-data-access/personalMoney';
import { useConfirmPlanned } from '@cc/web-data-access/recurring';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import {
  evaluateAmountExpression,
  formatKeypadValue,
  sanitizeAmountInput,
} from '@cc/web-shared/components/AmountField';
import { AssetIcon } from '@cc/web-shared/components/AssetIcon';
import { AssetPicker } from '@cc/web-shared/components/AssetPicker';
import { CategoryPicker } from '@cc/web-shared/components/CategoryPicker';
import { PlannedItemCard } from '@cc/web-shared/components/PlannedItemCard';
import { allocGroupKey } from '@cc/web-shared/lib/allocTransferGroups';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { WalletIcon } from '@cc/web-shared/components/WalletIcon';
import { WalletPickerSheet } from '@cc/web-shared/components/WalletPickerSheet';
import { formatImportCount } from '../../lib/importFormat';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import {
  CaptureClue,
  CaptureRawSheet,
  appendForeignNote,
  estimateForeignToWallet,
  formatForeignOriginal,
  isoToVnDateTime,
} from './CaptureClue';
import { DuplicateCompare } from './DuplicateCompare';
import { captureBankTitle, formatInboxAppSource, formatInboxVnTime } from './InboxRow';
import { needsPlannedReview } from './plannedReview';

export interface InboxItemPanelProps {
  item: InboxItemView;
  rule?: RecurringRuleView;
  variant?: 'panel' | 'card';
  waitingItems?: InboxItemView[];
  onDone?: () => void;
  onConfirmed?: () => void;
  onPlannedResolved?: (message: string) => void;
  onDismiss?: () => void;
  onLater?: () => void;
  onOpenDuplicate?: () => void;
  onDuplicateResolved?: (same: boolean) => void;
}

type DraftMode = 'expense' | 'income' | 'transfer' | 'buy' | 'sell';

function resolveInitialDraftType(item: InboxItemView): DraftMode {
  const raw = item.capture ? item.capture.draft.type : item.draft?.type;
  if (raw === 'income' || raw === 'transfer' || raw === 'buy' || raw === 'sell') {
    return raw;
  }
  return 'expense';
}

interface PendingAssignPrompt {
  importId: string;
  kind: 'wallet' | 'to_wallet' | 'category' | 'asset';
  sheetName: string;
  nameKey: string;
  targetId: string;
  targetLabel: string;
  count: number;
}

function InboxPlannedItemPanel({ item, rule, onPlannedResolved, onLater }: InboxItemPanelProps): JSX.Element {
  const t = useT();
  const queryClient = useQueryClient();
  const wallets = useWalletDetails().data?.wallets;
  const categories = useCategories().data?.categories;
  const assets = useAssets().data?.assets;
  const walletsById = useMemo(
    () => new Map(wallets?.map((wallet) => [wallet.id, wallet])),
    [wallets],
  );
  const categoriesById = useMemo(
    () => new Map(categories?.map((category) => [category.id, category])),
    [categories],
  );
  const assetsById = useMemo(
    () => new Map(assets?.map((asset) => [asset.id, asset])),
    [assets],
  );
  const batchHref = item.kind === 'alloc_transfer'
    ? `/allocation/confirm/${encodeURIComponent(allocGroupKey(item))}`
    : undefined;

  return (
    <>
      <PlannedItemCard
        item={item}
        rule={rule}
        categoriesById={categoriesById}
        walletsById={walletsById}
        assetsById={assetsById}
        transferBatchHref={batchHref}
        onFeedback={(message) => {
          void queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY });
          onPlannedResolved?.(message);
        }}
      />
      {onLater && (
        <Button variant="ghost" block onClick={onLater} className="min-h-11">
          {t('inbox.later')}
        </Button>
      )}
    </>
  );
}

export function InboxItemPanel(props: InboxItemPanelProps): JSX.Element {
  return needsPlannedReview(props.item) ? (
    <InboxPlannedItemPanel key={props.item.id} {...props} />
  ) : (
    <InboxEntryPanel {...props} />
  );
}

function InboxEntryPanel({
  item,
  variant = 'panel',
  waitingItems,
  onDone,
  onConfirmed,
  onDismiss,
  onLater,
  onDuplicateResolved,
}: InboxItemPanelProps): JSX.Element {
  const t = useT();
  const queryClient = useQueryClient();
  const confirmPlanned = useConfirmPlanned();
  const dismissItem = useDismissInboxItem();
  const resolveDuplicate = useResolveDuplicate();
  const assignImportName = useAssignImportName();
  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const assetsQuery = useAssets();
  const inboxQuery = useInbox();

  const allWallets = useMemo(
    () => walletsQuery.data?.wallets ?? [],
    [walletsQuery.data?.wallets],
  );
  const activeWallets = useMemo(
    () => allWallets.filter((w) => !w.archived),
    [allWallets],
  );
  const categories = useMemo(
    () => categoriesQuery.data?.categories ?? [],
    [categoriesQuery.data?.categories],
  );
  const recentIds = useMemo(
    () => categoriesQuery.data?.recentIds ?? [],
    [categoriesQuery.data?.recentIds],
  );
  const assets = useMemo(
    () => assetsQuery.data?.assets ?? [],
    [assetsQuery.data?.assets],
  );

  const capture = item.capture;
  const initialDraftType = resolveInitialDraftType(item);
  const initialWalletId = capture
    ? (capture.draft.walletId ?? '')
    : (item.draft?.walletId ?? '');
  const initialToWalletId = capture
    ? (capture.draft.toWalletId ?? '')
    : (item.draft?.toWalletId ?? '');
  const initialCategoryId = capture
    ? capture.draft.categoryId
    : (item.draft?.categoryId ?? null);
  const initialAssetId = capture
    ? (capture.draft.assetId ?? null)
    : (item.draft?.assetId ?? null);

  const amountInputId = useId();
  const quantityInputId = useId();
  const [draftType, setDraftType] = useState<DraftMode>(initialDraftType);
  const [walletId, setWalletId] = useState<string>(initialWalletId);
  const [toWalletId, setToWalletId] = useState<string>(initialToWalletId);
  const [categoryId, setCategoryId] = useState<string | null>(initialCategoryId);
  const [assetId, setAssetId] = useState<string | null>(initialAssetId);
  const [pickedAsset, setPickedAsset] = useState<AssetView | null>(null);
  const [quantityText, setQuantityText] = useState<string>(
    capture?.meta.sheet?.quantity ?? '',
  );
  const [quantityTouched, setQuantityTouched] = useState<boolean>(false);
  const [amountExpr, setAmountExpr] = useState<string>('');
  const [amountTouched, setAmountTouched] = useState<boolean>(false);
  const [amountFocused, setAmountFocused] = useState<boolean>(false);
  const [walletSheetOpen, setWalletSheetOpen] = useState(false);
  const [toWalletSheetOpen, setToWalletSheetOpen] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [assetSheetOpen, setAssetSheetOpen] = useState(false);
  const [rawOpen, setRawOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [assignPrompt, setAssignPrompt] = useState<PendingAssignPrompt | null>(null);

  const isTransfer = draftType === 'transfer';
  const isTrade = draftType === 'buy' || draftType === 'sell';
  const isIncome = draftType === 'income' || draftType === 'sell';
  const entryType: 'expense' | 'income' = isIncome ? 'income' : 'expense';

  const selectedWallet = useMemo(
    () =>
      walletId
        ? allWallets.find((w) => w.id === walletId)
        : capture
          ? undefined
          : (activeWallets.find((w) => w.isDefault) ?? activeWallets[0]),
    [allWallets, activeWallets, walletId, capture],
  );
  const selectedToWallet = useMemo(
    () => (toWalletId ? allWallets.find((w) => w.id === toWalletId) : undefined),
    [allWallets, toWalletId],
  );
  const isInvestmentWallet = selectedWallet?.kind === 'investment';
  const selectedAsset = useMemo(
    () =>
      (assetId ? assets.find((a) => a.id === assetId) : undefined) ??
      (pickedAsset && pickedAsset.id === assetId ? pickedAsset : undefined),
    [assets, assetId, pickedAsset],
  );

  const walletCurrency: CurrencyCode = selectedWallet?.currency ?? 'VND';
  const draftCurrencyRaw = capture?.draft.currency ?? null;
  const isForeignToWallet = Boolean(
    capture && draftCurrencyRaw && draftCurrencyRaw !== walletCurrency,
  );

  const fxHistoryQuery = usePersonalList(
    { walletId: selectedWallet?.id, recent: 20 },
    { enabled: isForeignToWallet && Boolean(selectedWallet?.id) },
  );

  const fxEstimate = useMemo(() => {
    if (!isForeignToWallet || !capture || !selectedWallet) return null;
    return estimateForeignToWallet({
      foreignMinor: capture.draft.amount,
      fromCurrency: capture.draft.currency,
      toCurrency: selectedWallet.currency,
      recentRows: fxHistoryQuery.data?.rows,
      wallets: allWallets,
    });
  }, [isForeignToWallet, capture, selectedWallet, fxHistoryQuery.data?.rows, allWallets]);

  // Reset local form state whenever a different item is shown in the panel.
  useEffect(() => {
    const cap = item.capture;
    const nextType = resolveInitialDraftType(item);
    const nextWalletId = cap ? (cap.draft.walletId ?? '') : (item.draft?.walletId ?? '');
    const nextToWalletId = cap
      ? (cap.draft.toWalletId ?? '')
      : (item.draft?.toWalletId ?? '');
    const nextCategoryId = cap ? cap.draft.categoryId : (item.draft?.categoryId ?? null);
    const nextAssetId = cap ? (cap.draft.assetId ?? null) : (item.draft?.assetId ?? null);
    const rawQty = cap ? (cap.draft.quantity ?? null) : null;
    const matchedAsset = nextAssetId
      ? assets.find((a) => a.id === nextAssetId)
      : undefined;

    setDraftType(nextType);
    setWalletId(nextWalletId);
    setToWalletId(nextToWalletId);
    setCategoryId(nextCategoryId);
    setAssetId(nextAssetId);
    setPickedAsset(null);
    if (rawQty !== null && rawQty > 0 && matchedAsset) {
      setQuantityText(formatQuantity(rawQty, quantityInputDecimals(matchedAsset)));
    } else if (cap?.meta.sheet?.quantity) {
      setQuantityText(cap.meta.sheet.quantity.replace(/\./g, ','));
    } else {
      setQuantityText('');
    }
    setQuantityTouched(false);
    setAmountTouched(false);
    setAmountFocused(false);
    setError(null);
    setWalletSheetOpen(false);
    setToWalletSheetOpen(false);
    setCategorySheetOpen(false);
    setAssetSheetOpen(false);
    setRawOpen(false);
    setAssignPrompt(null);

    const w = nextWalletId
      ? allWallets.find((itemW) => itemW.id === nextWalletId)
      : cap
        ? undefined
        : (activeWallets.find((itemW) => itemW.isDefault) ?? activeWallets[0]);
    const wCur: CurrencyCode = w?.currency ?? 'VND';
    const rawAmt = cap ? cap.draft.amount : (item.draft?.amount ?? null);
    const foreign = Boolean(cap?.draft.currency && cap.draft.currency !== wCur);

    if (foreign) {
      setAmountExpr('');
    } else if (rawAmt !== null && rawAmt > 0) {
      setAmountExpr(formatKeypadValue(rawAmt, wCur));
    } else {
      setAmountExpr('');
    }
  }, [item.id, walletsQuery.isPending]);

  // Populate formatted quantity once assets load for an existing trade draft.
  useEffect(() => {
    if (quantityTouched || quantityText !== '' || !isTrade || !selectedAsset) return;
    const rawQty = capture?.draft.quantity ?? null;
    if (rawQty !== null && rawQty > 0) {
      setQuantityText(formatQuantity(rawQty, quantityInputDecimals(selectedAsset)));
    }
  }, [quantityTouched, quantityText, isTrade, selectedAsset, capture?.draft.quantity]);

  // Apply estimated VND amount once recent history loads for a foreign-currency item.
  useEffect(() => {
    if (!isForeignToWallet || amountTouched || !fxEstimate) return;
    if (amountExpr !== '') return;
    setAmountExpr(formatKeypadValue(fxEstimate.estimatedMinor, walletCurrency));
  }, [isForeignToWallet, amountTouched, fxEstimate, amountExpr, walletCurrency]);

  const evaluatedAmount = evaluateAmountExpression(amountExpr, walletCurrency);
  const parsedQuantity = useMemo(
    () =>
      isTrade && selectedAsset
        ? parseQuantity(quantityText, quantityInputDecimals(selectedAsset))
        : null,
    [isTrade, selectedAsset, quantityText],
  );
  const selectedCategory = useMemo(
    () => (categoryId ? categories.find((c) => c.id === categoryId) : undefined),
    [categories, categoryId],
  );

  const bankTitle = capture ? captureBankTitle(capture) : null;
  const title = capture
    ? capture.draft.merchant?.trim() ||
      bankTitle ||
      (isTransfer
        ? selectedWallet && selectedToWallet
          ? `${selectedWallet.name} → ${selectedToWallet.name}`
          : selectedWallet?.name || t('import.transferLabel')
        : isTrade
          ? selectedAsset
            ? `${draftType === 'buy' ? t('import.buyLabel') : t('import.sellLabel')} ${selectedAsset.name}`
            : draftType === 'buy'
              ? t('import.buyLabel')
              : t('import.sellLabel')
          : selectedCategory?.name || t('inbox.unknownMerchant'))
    : item.draft?.note?.trim() || t('inbox.sourceRecurring');
  const time = capture ? formatInboxVnTime(capture.draft.occurredAt) : null;
  const src = capture
    ? formatInboxAppSource(
        capture.meta.source,
        t('inbox.sourceRecurring'),
        capture.draft.tags,
        t('import.source.sheet'),
        t('inbox.sourceTest'),
        t('pictures.row'),
      )
    : t('inbox.sourceRecurring');
  const dateLabel = formatDayMonth(item.dueOn);
  const metaLine = [time, dateLabel, src].filter(Boolean).join(' · ');

  const primaryFlag = capture?.flags[0] ?? null;
  const hasDuplicateFlag = Boolean(primaryFlag);
  const editHref = `/entries/new?planned=${encodeURIComponent(item.id)}`;

  const foreignOriginal =
    isForeignToWallet && capture?.draft.amount && capture.draft.currency
      ? formatForeignOriginal(capture.draft.amount, capture.draft.currency)
      : null;

  const recentCategories = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const result: CategoryView[] = [];
    for (const id of recentIds) {
      const cat = byId.get(id);
      if (!cat || cat.hidden || cat.type !== entryType) continue;
      result.push(cat);
      if (result.length >= 4) break;
    }
    return result;
  }, [categories, recentIds, entryType]);

  const effectiveWalletId = selectedWallet?.id ?? '';
  const isSameWalletTransfer =
    isTransfer && Boolean(effectiveWalletId && toWalletId && effectiveWalletId === toWalletId);
  const isCrossCurrencyTransfer =
    isTransfer &&
    Boolean(
      selectedWallet &&
        selectedToWallet &&
        selectedWallet.currency !== selectedToWallet.currency,
    );
  const canConfirm = capture
    ? evaluatedAmount !== null &&
      evaluatedAmount > 0 &&
      Boolean(effectiveWalletId) &&
      (isTransfer
        ? Boolean(toWalletId) && !isSameWalletTransfer && !isCrossCurrencyTransfer
        : isTrade
          ? isInvestmentWallet &&
            Boolean(assetId) &&
            parsedQuantity !== null &&
            parsedQuantity > 0
          : Boolean(categoryId))
    : evaluatedAmount !== null && evaluatedAmount > 0;

  let confirmBlockReason: string | null = null;
  if (hasDuplicateFlag) {
    confirmBlockReason = t('inbox.reasonCheckDuplicate');
  } else if (!canConfirm) {
    if (capture && !effectiveWalletId) {
      confirmBlockReason = t('inbox.reasonNeedWallet');
    } else if (capture && isTrade && !isInvestmentWallet) {
      confirmBlockReason = t('inbox.reasonNeedInvestmentWallet');
    } else if (capture && isTransfer && !toWalletId) {
      confirmBlockReason = t('inbox.reasonNeedToWallet');
    } else if (capture && isSameWalletTransfer) {
      confirmBlockReason = t('inbox.reasonSameWallet');
    } else if (capture && isCrossCurrencyTransfer) {
      confirmBlockReason = t('inbox.reasonCrossCurrencyTransfer');
    } else if (evaluatedAmount === null || evaluatedAmount <= 0) {
      confirmBlockReason = isForeignToWallet
        ? t('inbox.reasonNeedForeignAmount', { currency: walletCurrency })
        : t('inbox.reasonNeedAmount');
    } else if (capture && isTrade && !assetId) {
      confirmBlockReason = t('inbox.reasonNeedAsset');
    } else if (capture && isTrade && (parsedQuantity === null || parsedQuantity <= 0)) {
      confirmBlockReason = t('inbox.reasonNeedQuantity');
    } else if (capture && !isTransfer && !isTrade && !categoryId) {
      confirmBlockReason = t('inbox.reasonNeedCategory');
    }
  }

  const handleConfirm = async () => {
    if (!canConfirm || evaluatedAmount === null || capture?.meta.test) return;
    setError(null);
    try {
      if (capture) {
        const { date, time: vnTime } = isoToVnDateTime(capture.draft.occurredAt, item.dueOn);
        const baseNote = capture.draft.note ?? capture.draft.merchant ?? '';
        const finalNote = foreignOriginal
          ? appendForeignNote(baseNote, foreignOriginal)
          : baseNote.trim();
        let entry: EntryInput;
        if (draftType === 'transfer') {
          entry = {
            type: 'transfer',
            fromWalletId: effectiveWalletId,
            toWalletId,
            amountSent: evaluatedAmount,
            date,
            time: vnTime,
            note: finalNote || null,
            tags: capture.draft.tags ?? [],
          };
        } else if (draftType === 'buy' || draftType === 'sell') {
          entry = {
            type: draftType,
            walletId: effectiveWalletId,
            assetId: assetId!,
            quantity: parsedQuantity!,
            amount: evaluatedAmount,
            date,
            time: vnTime,
            note: finalNote || null,
            tags: capture.draft.tags ?? [],
          };
        } else {
          entry = {
            type: draftType,
            walletId: effectiveWalletId,
            categoryId: categoryId!,
            amount: evaluatedAmount,
            date,
            time: vnTime,
            note: finalNote || null,
            tags: capture.draft.tags ?? [],
          };
        }
        await confirmPlanned.mutateAsync({ id: item.id, input: { entry } });
      } else {
        await confirmPlanned.mutateAsync({ id: item.id });
      }
      await queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY });
      onConfirmed?.();
      onDone?.();
    } catch (err) {
      setError(err);
    }
  };

  const handleDismiss = async () => {
    // A test arrival (#121) is dismissed straight away: no reason sheet, so it can never teach a layout.
    if (onDismiss && !capture?.meta.test) {
      onDismiss();
      return;
    }
    if (!capture) return;
    setError(null);
    try {
      await dismissItem.mutateAsync({ id: item.id });
      onDone?.();
    } catch (err) {
      setError(err);
    }
  };

  const handleResolveDuplicate = async (same: boolean) => {
    if (!primaryFlag) return;
    setError(null);
    try {
      await resolveDuplicate.mutateAsync({
        id: item.id,
        matchKind: primaryFlag.kind,
        matchId: primaryFlag.id,
        same,
      });
      onDuplicateResolved?.(same);
      onDone?.();
    } catch (err) {
      setError(err);
    }
  };

  const walletsById = useMemo(() => {
    const map = new Map<string, WalletDetailView>();
    for (const w of allWallets) map.set(w.id, w);
    return map;
  }, [allWallets]);

  const waitingPool = useMemo(() => {
    if (waitingItems) return waitingItems;
    return (inboxQuery.data?.days ?? []).flatMap((d) => d.items);
  }, [waitingItems, inboxQuery.data?.days]);

  const maybePromptWalletAssign = (pickedWalletId: string) => {
    const importId = capture?.meta.importId;
    const sheetWallet = capture?.meta.sheet?.wallet?.trim();
    if (!importId || !sheetWallet) {
      setAssignPrompt(null);
      return;
    }
    const targetWallet = allWallets.find((w) => w.id === pickedWalletId);
    if (!targetWallet) {
      setAssignPrompt(null);
      return;
    }
    const key = nameKey(sheetWallet);
    if (!key) {
      setAssignPrompt(null);
      return;
    }
    let count = 0;
    for (const it of waitingPool) {
      if (it.id === item.id) continue;
      if (it.capture?.meta.importId !== importId) continue;
      const otherSheetWallet = it.capture.meta.sheet?.wallet?.trim();
      if (!otherSheetWallet || nameKey(otherSheetWallet) !== key) continue;
      if (it.capture.draft.walletId === pickedWalletId) continue;
      count++;
    }
    if (count > 0) {
      setAssignPrompt({
        importId,
        kind: 'wallet',
        sheetName: sheetWallet,
        nameKey: key,
        targetId: pickedWalletId,
        targetLabel: targetWallet.name,
        count,
      });
    } else {
      setAssignPrompt(null);
    }
  };

  const maybePromptToWalletAssign = (pickedWalletId: string) => {
    const importId = capture?.meta.importId;
    const sheetToWallet = capture?.meta.sheet?.toWallet?.trim();
    if (!importId || !sheetToWallet) {
      setAssignPrompt(null);
      return;
    }
    const targetWallet = allWallets.find((w) => w.id === pickedWalletId);
    if (!targetWallet) {
      setAssignPrompt(null);
      return;
    }
    const key = nameKey(sheetToWallet);
    if (!key) {
      setAssignPrompt(null);
      return;
    }
    let count = 0;
    for (const it of waitingPool) {
      if (it.id === item.id) continue;
      if (it.capture?.meta.importId !== importId) continue;
      if (it.capture.draft.type !== 'transfer') continue;
      const otherSheetTo = it.capture.meta.sheet?.toWallet?.trim();
      if (!otherSheetTo || nameKey(otherSheetTo) !== key) continue;
      if (it.capture.draft.toWalletId === pickedWalletId) continue;
      count++;
    }
    if (count > 0) {
      setAssignPrompt({
        importId,
        kind: 'to_wallet',
        sheetName: sheetToWallet,
        nameKey: key,
        targetId: pickedWalletId,
        targetLabel: targetWallet.name,
        count,
      });
    } else {
      setAssignPrompt(null);
    }
  };

  const maybePromptAssetAssign = (picked: AssetView) => {
    const importId = capture?.meta.importId;
    const sheetAsset = capture?.meta.sheet?.asset?.trim();
    if (!importId || !sheetAsset) {
      setAssignPrompt(null);
      return;
    }
    const key = nameKey(sheetAsset);
    if (!key) {
      setAssignPrompt(null);
      return;
    }
    let count = 0;
    for (const it of waitingPool) {
      if (it.id === item.id) continue;
      if (it.capture?.meta.importId !== importId) continue;
      if (it.capture.draft.type !== 'buy' && it.capture.draft.type !== 'sell') continue;
      const otherSheetAsset = it.capture.meta.sheet?.asset?.trim();
      if (!otherSheetAsset || nameKey(otherSheetAsset) !== key) continue;
      if (it.capture.draft.assetId === picked.id) continue;
      count++;
    }
    if (count > 0) {
      setAssignPrompt({
        importId,
        kind: 'asset',
        sheetName: sheetAsset,
        nameKey: key,
        targetId: picked.id,
        targetLabel: picked.name,
        count,
      });
    } else {
      setAssignPrompt(null);
    }
  };

  const maybePromptCategoryAssign = (pickedCategoryId: string) => {
    const importId = capture?.meta.importId;
    const sheetCategory = capture?.meta.sheet?.category?.trim();
    if (!importId || !sheetCategory) {
      setAssignPrompt(null);
      return;
    }
    const targetCat = categories.find((c) => c.id === pickedCategoryId);
    if (!targetCat) {
      setAssignPrompt(null);
      return;
    }
    const key = nameKey(sheetCategory);
    if (!key) {
      setAssignPrompt(null);
      return;
    }
    let count = 0;
    for (const it of waitingPool) {
      if (it.id === item.id) continue;
      if (it.capture?.meta.importId !== importId) continue;
      if (it.capture.draft.type !== entryType) continue;
      const otherSheetCat = it.capture.meta.sheet?.category?.trim();
      if (!otherSheetCat || nameKey(otherSheetCat) !== key) continue;
      if (it.capture.draft.categoryId === pickedCategoryId) continue;
      count++;
    }
    if (count > 0) {
      setAssignPrompt({
        importId,
        kind: 'category',
        sheetName: sheetCategory,
        nameKey: `${entryType}:${key}`,
        targetId: pickedCategoryId,
        targetLabel: targetCat.name,
        count,
      });
    } else {
      setAssignPrompt(null);
    }
  };

  const handleApplyAssign = async () => {
    if (!assignPrompt) return;
    setError(null);
    try {
      await assignImportName.mutateAsync({
        importId: assignPrompt.importId,
        kind: assignPrompt.kind,
        nameKey: assignPrompt.nameKey,
        targetId: assignPrompt.targetId,
      });
      setAssignPrompt(null);
    } catch (err) {
      setError(err);
    }
  };

  const allItemsById = useMemo(() => {
    const map = new Map<string, InboxItemView>();
    for (const d of inboxQuery.data?.days ?? []) {
      for (const it of d.items) map.set(it.id, it);
    }
    for (const it of inboxQuery.data?.notPayment ?? []) map.set(it.id, it);
    for (const it of inboxQuery.data?.dismissed ?? []) map.set(it.id, it);
    return map;
  }, [inboxQuery.data]);

  const isCard = variant === 'card';
  const amountInvalid = amountExpr.length > 0 && evaluatedAmount === null;
  const quantityInvalid =
    isTrade && Boolean(selectedAsset) && quantityText.trim().length > 0 && parsedQuantity === null;
  const amountToneClass = isTransfer
    ? 'text-foreground'
    : isIncome
      ? 'text-success'
      : 'text-danger';
  const isForeignEmptyVnd =
    isForeignToWallet && walletCurrency === 'VND' && amountExpr === '';
  const showGroupedOverlay = !amountFocused && evaluatedAmount !== null;

  const amountBox = (
    <div
      data-testid="inbox-panel-amount"
      className={cn(
        'w-full rounded-xl bg-card border border-transparent px-4 py-3 flex items-center justify-between gap-3 min-h-16 transition-colors',
        'focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
        amountInvalid &&
          'border-destructive ring-[3px] ring-destructive/20 focus-within:border-destructive focus-within:ring-destructive/20',
      )}
    >
      <Label
        htmlFor={amountInputId}
        className="text-sm font-medium text-muted-foreground shrink-0 cursor-pointer"
      >
        {t('personalEntry.amountBoxLabel')}
      </Label>
      <div className="relative flex items-baseline justify-end gap-1 flex-1 min-w-0">
        <Input
          id={amountInputId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={t('personalEntry.amountBoxLabel')}
          aria-invalid={amountInvalid || undefined}
          data-testid="inbox-panel-amount-input"
          value={amountExpr}
          placeholder={
            isForeignEmptyVnd ? t('inbox.foreignAmountPlaceholder') : '0'
          }
          onFocus={() => setAmountFocused(true)}
          onBlur={() => {
            setAmountFocused(false);
            if (evaluatedAmount !== null) {
              const formatted = formatKeypadValue(evaluatedAmount, walletCurrency);
              if (formatted !== amountExpr) {
                setAmountExpr(formatted);
              }
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (evaluatedAmount !== null) {
                const formatted = formatKeypadValue(evaluatedAmount, walletCurrency);
                if (formatted !== amountExpr) {
                  setAmountExpr(formatted);
                }
              }
            }
          }}
          onChange={(e) => {
            const next = sanitizeAmountInput(e.target.value, walletCurrency);
            if (next !== amountExpr) {
              setAmountExpr(next);
              setAmountTouched(true);
              setError(null);
            }
          }}
          className={cn(
            'h-11 min-h-11 border-0 shadow-none bg-transparent px-0 py-0 text-right text-2xl font-bold tabular-nums focus-visible:ring-0 focus-visible:border-transparent aria-invalid:ring-0 aria-invalid:border-transparent placeholder:text-muted-foreground placeholder:font-medium',
            isForeignEmptyVnd && 'placeholder:text-base',
            showGroupedOverlay
              ? 'text-transparent caret-foreground selection:bg-transparent'
              : amountExpr
                ? amountToneClass
                : 'text-foreground',
          )}
        />
        {showGroupedOverlay && evaluatedAmount !== null && (
          <span
            data-testid="inbox-panel-amount-display"
            aria-hidden="true"
            className={cn(
              'pointer-events-none select-none absolute inset-y-0 right-0 flex items-center text-2xl font-bold tabular-nums',
              amountToneClass,
            )}
          >
            {formatMoney(evaluatedAmount, walletCurrency)}
          </span>
        )}
        {!showGroupedOverlay && !isForeignEmptyVnd && (
          <span
            aria-hidden="true"
            className={cn(
              'text-2xl font-bold tabular-nums shrink-0 select-none',
              amountExpr ? amountToneClass : 'text-muted-foreground font-medium',
            )}
          >
            {CURRENCIES[walletCurrency].symbol}
          </span>
        )}
      </div>
    </div>
  );

  const recentChipsRow =
    recentCategories.length > 0 ? (
      <div
        data-testid="inbox-recent-categories"
        className="fsl-inbox-panel__recent-cats flex flex-wrap items-center gap-2"
      >
        {recentCategories.map((cat) => {
          const active = categoryId === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              data-testid={`inbox-recent-cat-${cat.id}`}
              aria-pressed={active}
              onClick={() => {
                setCategoryId(cat.id);
                setError(null);
                maybePromptCategoryAssign(cat.id);
              }}
              className={cn(
                'min-h-11 px-3 rounded-full text-sm font-medium inline-flex items-center gap-1.5 border cursor-pointer transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active
                  ? 'bg-secondary text-secondary-foreground border-primary/30 font-semibold'
                  : 'bg-card text-foreground border-border hover:bg-muted',
              )}
            >
              <Icon
                name={categoryIconName(cat.icon, entryType)}
                size={15}
                className={cn(
                  'shrink-0',
                  active ? 'text-secondary-foreground' : 'text-muted-foreground',
                )}
              />
              <span className="truncate max-w-[140px]">{cat.name}</span>
            </button>
          );
        })}
      </div>
    ) : null;

  // Test arrivals (#121) can only be dismissed: no confirm, no edit-and-save, no pickers.
  const isTestItem = Boolean(capture?.meta.test);
  const testPill = isTestItem ? (
    <Pill tone="accent" data-testid="inbox-panel-test-pill" className="shrink-0">
      {t('inbox.testPill')}
    </Pill>
  ) : null;
  const testNote = isTestItem ? (
    <p
      data-testid="inbox-panel-test-note"
      className="m-0 text-sm text-muted-foreground leading-relaxed text-pretty"
    >
      {t('inbox.testNote')}
    </p>
  ) : null;

  const mainBody =
    hasDuplicateFlag && primaryFlag ? (
      <div className="flex flex-col gap-3">
        {confirmBlockReason && (
          <p
            data-testid="inbox-panel-confirm-reason"
            className="m-0 text-xs font-medium text-warning-foreground"
          >
            {confirmBlockReason}
          </p>
        )}
        <DuplicateCompare
          item={item}
          flag={primaryFlag}
          walletsById={walletsById}
          allItemsById={allItemsById}
          pending={resolveDuplicate.isPending}
          error={error}
          onResolve={(same) => void handleResolveDuplicate(same)}
          containerTestId="inbox-panel-duplicate-cards"
          sameTestId="inbox-panel-dup-same"
          differentTestId="inbox-panel-dup-different"
        />
      </div>
    ) : (
      <>
        {isCard ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              {metaLine && (
                <div className="text-xs text-muted-foreground tabular-nums">{metaLine}</div>
              )}
              <div className="flex items-start gap-2">
                <div
                  data-testid="inbox-card-title"
                  className="text-lg font-semibold text-foreground leading-snug break-words text-balance min-w-0 flex-1"
                >
                  {title}
                </div>
                {testPill}
              </div>
            </div>
            {testNote}
            {!isTestItem && amountBox}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {!isTestItem && amountBox}
            <div className="px-1 flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <div className="text-base font-semibold text-foreground truncate min-w-0 flex-1">
                  {title}
                </div>
                {testPill}
              </div>
              {metaLine && (
                <div className="text-sm text-muted-foreground tabular-nums">{metaLine}</div>
              )}
            </div>
            {testNote}
          </div>
        )}

        {isForeignToWallet && foreignOriginal && (
          <div
            data-testid="capture-fx-estimate"
            className="fsl-capture-fx rounded-xl bg-warning-soft text-warning-foreground px-3.5 py-2.5 text-sm flex flex-col gap-1"
          >
            {fxEstimate ? (
              <span className="flex flex-wrap items-center gap-1.5">
                <span>{t('inbox.fxEstimate', { original: foreignOriginal })}:</span>
                <Amount
                  value={fxEstimate.estimatedMinor}
                  currency={walletCurrency}
                  size="sm"
                  tone="neutral"
                  className="text-warning-foreground"
                />
              </span>
            ) : (
              <span>
                {t('inbox.fxNoRate', {
                  original: foreignOriginal,
                  currency: walletCurrency,
                })}
              </span>
            )}
          </div>
        )}

        {capture && (
          <CaptureClue
            clue={capture.meta.clue}
            merchantKey={capture.meta.merchantKey}
            occurredAt={capture.draft.occurredAt}
            categories={categories}
          />
        )}

        {!isTestItem && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="inbox-panel-wallet-chip"
              onClick={() => setWalletSheetOpen(true)}
              className={cn(
                'min-h-11 px-3.5 rounded-full text-sm inline-flex items-center gap-2 border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selectedWallet
                  ? 'bg-muted text-foreground font-medium hover:bg-accent'
                  : 'bg-warning-soft text-warning-foreground font-semibold hover:bg-warning-soft/80',
              )}
            >
              {selectedWallet ? (
                <WalletIcon icon={selectedWallet.icon} size="xs" />
              ) : (
                <Icon name="wallet" size={16} className="text-warning-foreground shrink-0" />
              )}
              <span className="truncate max-w-[160px]">
                {selectedWallet ? selectedWallet.name : t('inbox.pickWallet')}
              </span>
              <Icon
                name="chevronDown"
                size={16}
                className={cn(
                  'shrink-0',
                  selectedWallet ? 'text-muted-foreground' : 'text-warning-foreground',
                )}
              />
            </button>

            {isTransfer ? (
              <>
                <Icon
                  name="chevronRight"
                  size={16}
                  aria-hidden="true"
                  className="text-muted-foreground shrink-0"
                />
                <button
                  type="button"
                  data-testid="inbox-panel-to-wallet-chip"
                  onClick={() => setToWalletSheetOpen(true)}
                  className={cn(
                    'min-h-11 px-3.5 rounded-full text-sm inline-flex items-center gap-2 border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selectedToWallet
                      ? 'bg-muted text-foreground font-medium hover:bg-accent'
                      : 'bg-warning-soft text-warning-foreground font-semibold hover:bg-warning-soft/80',
                  )}
                >
                  {selectedToWallet ? (
                    <WalletIcon icon={selectedToWallet.icon} size="xs" />
                  ) : (
                    <Icon name="wallet" size={16} className="text-warning-foreground shrink-0" />
                  )}
                  <span className="truncate max-w-[160px]">
                    {selectedToWallet ? selectedToWallet.name : t('personalEntry.toWallet')}
                  </span>
                  <Icon
                    name="chevronDown"
                    size={16}
                    className={cn(
                      'shrink-0',
                      selectedToWallet ? 'text-muted-foreground' : 'text-warning-foreground',
                    )}
                  />
                </button>
              </>
            ) : isTrade ? (
              <button
                type="button"
                data-testid="inbox-panel-asset-chip"
                onClick={() => setAssetSheetOpen(true)}
                className={cn(
                  'min-h-11 px-3.5 rounded-full text-sm inline-flex items-center gap-2 border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selectedAsset
                    ? 'bg-muted text-foreground font-medium hover:bg-accent'
                    : 'bg-warning-soft text-warning-foreground font-semibold hover:bg-warning-soft/80',
                )}
              >
                {selectedAsset ? (
                  <AssetIcon asset={selectedAsset} size="xs" />
                ) : (
                  <Icon name="coins" size={16} className="text-warning-foreground shrink-0" />
                )}
                <span className="truncate max-w-[160px]">
                  {selectedAsset ? selectedAsset.name : t('personalEntry.pickAsset')}
                </span>
                <Icon
                  name="chevronDown"
                  size={16}
                  className={cn(
                    'shrink-0',
                    selectedAsset ? 'text-muted-foreground' : 'text-warning-foreground',
                  )}
                />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="inbox-panel-category-chip"
                  onClick={() => setCategorySheetOpen(true)}
                  className={cn(
                    'min-h-11 px-3.5 rounded-full bg-muted text-foreground text-sm font-medium inline-flex items-center gap-2 border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    !selectedCategory && 'text-muted-foreground',
                  )}
                >
                  <Icon
                    name={
                      selectedCategory
                        ? categoryIconName(selectedCategory.icon, entryType)
                        : 'tag'
                    }
                    size={16}
                    className="text-muted-foreground shrink-0"
                  />
                  <span className="truncate max-w-[160px]">
                    {selectedCategory ? selectedCategory.name : t('inbox.pickCategory')}
                  </span>
                  <Icon name="chevronDown" size={16} className="text-muted-foreground shrink-0" />
                </button>

                {isInvestmentWallet && (
                  <button
                    type="button"
                    data-testid="inbox-panel-asset-chip"
                    onClick={() => setAssetSheetOpen(true)}
                    className="min-h-11 px-3.5 rounded-full bg-muted text-muted-foreground text-sm font-medium inline-flex items-center gap-2 border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon name="coins" size={16} className="text-muted-foreground shrink-0" />
                    <span className="truncate max-w-[160px]">
                      {t('personalEntry.pickAsset')}
                    </span>
                    <Icon name="chevronDown" size={16} className="text-muted-foreground shrink-0" />
                  </button>
                )}
              </>
            )}
          </div>

          {isTrade && (
            <div
              data-testid="inbox-panel-quantity"
              className={cn(
                'w-full rounded-xl bg-muted/60 border border-transparent px-3.5 py-2 flex items-center justify-between gap-3 min-h-12 transition-colors',
                'focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
                quantityInvalid &&
                  'border-destructive ring-[3px] ring-destructive/20 focus-within:border-destructive focus-within:ring-destructive/20',
              )}
            >
              <Label
                htmlFor={quantityInputId}
                className="text-sm font-medium text-muted-foreground shrink-0 cursor-pointer"
              >
                {t('personalEntry.quantity')}
              </Label>
              <div className="flex items-baseline justify-end gap-1.5 flex-1 min-w-0">
                <Input
                  id={quantityInputId}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={t('personalEntry.quantity')}
                  aria-invalid={quantityInvalid || undefined}
                  data-testid="inbox-panel-quantity-input"
                  value={quantityText}
                  placeholder="0"
                  onChange={(e) => {
                    const raw = e.target.value;
                    const next =
                      selectedAsset && quantityInputDecimals(selectedAsset) > 0
                        ? raw.replace(/\./g, ',')
                        : raw;
                    setQuantityText(next);
                    setQuantityTouched(true);
                    setError(null);
                  }}
                  className="h-11 min-h-11 border-0 shadow-none bg-transparent px-0 py-0 text-right text-base font-semibold tabular-nums text-foreground focus-visible:ring-0 focus-visible:border-transparent aria-invalid:ring-0 aria-invalid:border-transparent placeholder:text-muted-foreground"
                />
                {selectedAsset && assetUnitText(selectedAsset) && (
                  <span className="text-sm font-medium text-muted-foreground shrink-0 select-none">
                    {assetUnitText(selectedAsset)}
                  </span>
                )}
              </div>
            </div>
          )}

          {capture?.meta.sheet?.wallet && (
            <p
              data-testid="inbox-sheet-wallet-hint"
              className="m-0 px-1 text-xs text-muted-foreground"
            >
              {t('import.inSheetHint', { name: capture.meta.sheet.wallet })}
            </p>
          )}
          {isTransfer && capture?.meta.sheet?.toWallet && (
            <p
              data-testid="inbox-sheet-to-wallet-hint"
              className="m-0 px-1 text-xs text-muted-foreground"
            >
              {t('import.inSheetHint', { name: capture.meta.sheet.toWallet })}
            </p>
          )}
          {(isTrade || isInvestmentWallet) && capture?.meta.sheet?.asset && (
            <p
              data-testid="inbox-sheet-asset-hint"
              className="m-0 px-1 text-xs text-muted-foreground"
            >
              {t('import.inSheetHint', { name: capture.meta.sheet.asset })}
            </p>
          )}

          {assignPrompt !== null && (
            <div
              data-testid="inbox-assign-prompt"
              className="rounded-xl bg-secondary text-secondary-foreground px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium"
            >
              <span className="min-w-0 flex-1">
                {t('import.assignPrompt', {
                  target: assignPrompt.targetLabel,
                  count: formatImportCount(assignPrompt.count),
                  name: assignPrompt.sheetName,
                })}
              </span>
              <Button
                variant="primary"
                data-testid="inbox-assign-apply"
                disabled={assignImportName.isPending}
                loading={assignImportName.isPending}
                onClick={() => void handleApplyAssign()}
                className="min-h-11 px-3 text-xs shrink-0"
              >
                {t('import.assignApply')}
              </Button>
            </div>
          )}
        </div>
        )}

        {!isTestItem && !isTransfer && !isTrade && recentChipsRow}

        {error !== null && <InlineError error={error} />}
      </>
    );

  const confirmActionBlock = isTestItem ? (
    <Button
      variant="primary"
      block
      data-testid="inbox-panel-dismiss"
      disabled={dismissItem.isPending}
      loading={dismissItem.isPending}
      onClick={() => void handleDismiss()}
    >
      {t('inbox.dismiss')}
    </Button>
  ) : !hasDuplicateFlag ? (
    <div className="flex flex-col gap-1.5">
      {confirmBlockReason && (
        <p
          data-testid="inbox-panel-confirm-reason"
          className="m-0 text-xs text-muted-foreground text-center"
        >
          {confirmBlockReason}
        </p>
      )}
      <Button
        variant="primary"
        block
        data-testid="inbox-panel-confirm"
        disabled={!canConfirm || confirmPlanned.isPending}
        loading={confirmPlanned.isPending}
        onClick={() => void handleConfirm()}
      >
        {t('inbox.confirmOne')}
      </Button>
    </div>
  ) : null;

  const secondaryLinks = (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2 pt-1',
        isCard ? 'justify-center' : 'justify-between',
      )}
    >
      {isCard && !isTestItem && (onDismiss || capture) && (
        <Button
          variant="ghost"
          data-testid="inbox-panel-dismiss"
          disabled={dismissItem.isPending}
          className="min-h-11 px-3 text-muted-foreground"
          onClick={() => void handleDismiss()}
        >
          {t('inbox.dismiss')}
        </Button>
      )}

      {!isTestItem && (
        <Button
          variant="ghost"
          href={editHref}
          data-testid="inbox-panel-edit"
          className="min-h-11 px-3 text-primary"
        >
          {t('inbox.editMore')}
        </Button>
      )}

      {capture?.hasRaw && (
        <Button
          variant="ghost"
          data-testid="capture-raw-link"
          className="min-h-11 px-3 text-muted-foreground"
          onClick={() => setRawOpen(true)}
        >
          {t('inbox.viewRaw')}
        </Button>
      )}

      {!isCard && !isTestItem && (onDismiss || capture) && (
        <Button
          variant="ghost"
          data-testid="inbox-panel-dismiss"
          disabled={dismissItem.isPending}
          className="min-h-11 px-3 text-muted-foreground"
          onClick={() => void handleDismiss()}
        >
          {t('inbox.dismiss')}
        </Button>
      )}
    </div>
  );

  return (
    <div
      data-testid={`inbox-panel-${item.id}`}
      className="fsl-inbox-panel flex flex-col gap-4"
    >
      {isCard ? (
        <>
          <div
            data-testid={`inbox-card-${item.id}`}
            className="fsl-inbox-card__surface rounded-xl bg-card border border-border p-5 flex flex-col gap-4"
          >
            {mainBody}
          </div>

          <div className="fsl-inbox-card__actions flex flex-col gap-2.5">
            {confirmActionBlock}
            {onLater && !isTestItem && (
              <Button
                variant="secondary"
                block
                data-testid="inbox-card-later"
                onClick={onLater}
              >
                {t('inbox.later')}
              </Button>
            )}
            {secondaryLinks}
          </div>
        </>
      ) : (
        <>
          {mainBody}
          {confirmActionBlock}
          {secondaryLinks}
        </>
      )}

      {/* Wallet picker Sheet (same pattern as EntryPage) */}
      <WalletPickerSheet
        open={walletSheetOpen}
        onClose={() => setWalletSheetOpen(false)}
        wallets={activeWallets}
        selectedId={selectedWallet?.id ?? null}
        onPick={(id) => {
          setWalletId(id);
          setWalletSheetOpen(false);
          const picked = activeWallets.find((w) => w.id === id);
          if (
            picked &&
            picked.kind !== 'investment' &&
            isTrade &&
            initialDraftType !== 'buy' &&
            initialDraftType !== 'sell'
          ) {
            setDraftType(draftType === 'sell' ? 'income' : 'expense');
            setAssetId(null);
            setPickedAsset(null);
            setQuantityText('');
          }
          maybePromptWalletAssign(id);
        }}
      />

      {/* Destination wallet picker Sheet for transfers */}
      <WalletPickerSheet
        open={toWalletSheetOpen}
        onClose={() => setToWalletSheetOpen(false)}
        wallets={activeWallets}
        selectedId={selectedToWallet?.id ?? null}
        onPick={(id) => {
          setToWalletId(id);
          setToWalletSheetOpen(false);
          maybePromptToWalletAssign(id);
        }}
      />

      {/* Category picker Sheet (reusing EntryPage's CategoryPicker) */}
      <Sheet
        open={categorySheetOpen}
        onClose={() => setCategorySheetOpen(false)}
        title={t('personalEntry.pickCategory')}
      >
        <CategoryPicker
          type={entryType}
          categories={categories}
          recentIds={recentIds}
          wallet={
            selectedWallet
              ? { id: selectedWallet.id, kind: selectedWallet.kind }
              : undefined
          }
          showTrade={isInvestmentWallet}
          tradeSelected={isTrade}
          onTradeSelect={
            isInvestmentWallet
              ? () => {
                  setDraftType(entryType === 'income' ? 'sell' : 'buy');
                  setCategoryId(null);
                  setCategorySheetOpen(false);
                  setAssetSheetOpen(true);
                }
              : undefined
          }
          value={categoryId}
          onChange={(cid) => {
            setCategoryId(cid);
            setCategorySheetOpen(false);
            maybePromptCategoryAssign(cid);
          }}
        />
      </Sheet>

      {/* Asset picker Sheet for buy/sell on investment wallets */}
      <AssetPicker
        open={assetSheetOpen}
        onClose={() => setAssetSheetOpen(false)}
        assets={assets}
        value={assetId}
        walletId={selectedWallet?.id}
        onSelect={(asset) => {
          if (!isTrade) {
            setDraftType(entryType === 'income' ? 'sell' : 'buy');
            setCategoryId(null);
          }
          setAssetId(asset.id);
          setPickedAsset(asset);
          setError(null);
          maybePromptAssetAssign(asset);
        }}
      />

      <CaptureRawSheet
        itemId={item.id}
        open={rawOpen}
        onClose={() => setRawOpen(false)}
      />
    </div>
  );
}

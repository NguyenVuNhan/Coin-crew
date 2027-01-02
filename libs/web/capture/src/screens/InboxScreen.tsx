import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  formatMoney,
  vnDate,
  type AssetView,
  type CategoryView,
  type CurrencyCode,
  type InboxFlagView,
  type InboxItemView,
  type WalletDetailView,
} from '@cc/core';
import { useSharing, useSetSharing } from '@cc/web-data-access/sharing';
import { DataSharingSheet } from '@cc/web-shared/components/DataSharingSheet';
import { useT } from '../copy';
import { useIsWide } from '@cc/web-util/media';
import {
  useAssets,
  useCategories,
  useWalletDetails,
} from '@cc/web-data-access/personalMoney';
import { useMe } from '@cc/web-data-access/hooks';
import {
  PERSONAL_INBOX_KEY,
  useConfirmBatch,
  useDismissInboxBatch,
  useDismissInboxItem,
  useInbox,
  useRestoreInboxItem,
  type DismissInboxReason,
} from '@cc/web-data-access/inbox';
import { useConfirmPlanned, useRecurringRules, useSkipPlanned } from '@cc/web-data-access/recurring';
import { ActionSheet } from '@cc/web-ui/components/ActionSheet';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Screen } from '@cc/web-shared/components/Screen';
import { UndoImportSheet } from '../components/import/UndoImportSheet';
import { DuplicateSheet } from '../components/inbox/DuplicateSheet';
import { ImportGroupHeader } from '../components/inbox/ImportGroupHeader';
import { InboxCardReview } from '../components/inbox/InboxCardReview';
import { InboxItemPanel } from '../components/inbox/InboxItemPanel';
import { InboxItemSheet } from '../components/inbox/InboxItemSheet';
import {
  InboxRow,
  captureBankTitle,
  formatInboxSource,
  formatInboxVnTime,
  isInboxItemFine,
  itemAgeDays,
} from '../components/inbox/InboxRow';
import { needsPlannedReview } from '../components/inbox/plannedReview';
import { canQuickConfirm } from '../components/inbox/quickConfirm';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { clearPictureCaches } from '../data/bankImports';
import { sanitizeInboxResponse, useDeadlineNow } from '../lib/bankDeadline';

const INTERACTIVE_OR_DIALOG_SELECTOR =
  'button, a, input, textarea, select, [role="option"], [role="menuitem"], [contenteditable]:not([contenteditable="false"]), [role="dialog"], [data-slot="dialog-content"], [data-slot="drawer-content"], [data-slot="sheet-content"]';

const OPEN_DIALOG_SELECTOR =
  '[role="dialog"], [data-slot="dialog-content"], [data-slot="drawer-content"], [data-slot="sheet-content"]';

const INBOX_VIEW_STORAGE_KEY = 'cc.inbox.view';
type InboxPhoneView = 'card' | 'list';

function readSavedPhoneView(): InboxPhoneView | null {
  try {
    const val = window.localStorage.getItem(INBOX_VIEW_STORAGE_KEY);
    return val === 'card' || val === 'list' ? val : null;
  } catch {
    return null;
  }
}

function savePhoneView(view: InboxPhoneView): void {
  try {
    window.localStorage.setItem(INBOX_VIEW_STORAGE_KEY, view);
  } catch {
    // ignore storage errors
  }
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function InboxScreen(): JSX.Element {
  const t = useT();
  const isWide = useIsWide();
  const hasMatchMedia =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function';
  const isPhone = hasMatchMedia && !isWide;
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const importId = searchParams.get('import')?.trim() || null;

  const sharing = useSharing();
  const saveSharing = useSetSharing();
  const [sharingOpen, setSharingOpen] = useState(false);
  const askAgain = sharing.data?.askAgain ?? [];
  async function keepOff() {
    for (const purpose of askAgain) {
      try {
        await saveSharing.mutateAsync({ purpose, choice: 'no' });
      } catch {
        return; // InlineError shows the failed save. The remaining choices stay on the card.
      }
    }
  }
  const me = useMe();
  const hasPictureAccess = !(me.data?.user && !me.data.pictureImport);
  const inboxQuery = useInbox(importId ? { importId } : undefined);
  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const assetsQuery = useAssets();

  const confirmBatch = useConfirmBatch();
  const dismissBatch = useDismissInboxBatch();
  const confirmPlanned = useConfirmPlanned();
  const skipPlanned = useSkipPlanned();
  const dismissItem = useDismissInboxItem();
  const restoreItem = useRestoreInboxItem();

  const [savedPhoneView, setSavedPhoneView] = useState<InboxPhoneView | null>(
    readSavedPhoneView,
  );
  const [hadWaitingThisSession, setHadWaitingThisSession] = useState(false);
  const [sessionConfirmed, setSessionConfirmed] = useState(0);
  const [skippedIds, setSkippedIds] = useState<Set<string>>(() => new Set());
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(() => new Set());
  const [passCompleted, setPassCompleted] = useState(0);
  const [sheetCompleted, setSheetCompleted] = useState(0);

  const [toast, setToast] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [confirmingDay, setConfirmingDay] = useState<string | null>(null);
  const [confirmingImportId, setConfirmingImportId] = useState<string | null>(null);
  const [skippingImportId, setSkippingImportId] = useState<string | null>(null);
  const [undoImportId, setUndoImportId] = useState<string | null>(null);

  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  const [dismissTarget, setDismissTarget] = useState<InboxItemView | null>(null);
  const [dupTarget, setDupTarget] = useState<{
    item: InboxItemView;
    flag: InboxFlagView;
  } | null>(null);

  const [notPaymentOpen, setNotPaymentOpen] = useState(false);
  const [dismissedOpen, setDismissedOpen] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [dismissingId, setDismissingId] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const today = vnDate(new Date());
  const yesterday = shiftYmd(today, -1);

  const rawInbox = inboxQuery.data;
  const bankDeadlines = useMemo(() => {
    if (!rawInbox) return [];
    return [
      ...rawInbox.days.flatMap((d) => d.items),
      ...rawInbox.notPayment,
      ...rawInbox.dismissed,
    ].map((item) => item.capture?.meta.bankWordsUntil);
  }, [rawInbox]);
  const deadlineNow = useDeadlineNow(bankDeadlines);
  useEffect(() => {
    if (!hasPictureAccess) clearPictureCaches(queryClient);
  }, [hasPictureAccess, queryClient]);
  const inboxData = useMemo(
    () => (rawInbox ? sanitizeInboxResponse(rawInbox, hasPictureAccess, deadlineNow) : undefined),
    [rawInbox, hasPictureAccess, deadlineNow],
  );
  const days = inboxData?.days ?? [];
  const notPayment = inboxData?.notPayment ?? [];
  const dismissed = inboxData?.dismissed ?? [];
  const imports = inboxData?.imports ?? [];
  const activeImportGroup = importId
    ? (imports.find((g) => g.id === importId) ?? imports[0] ?? null)
    : null;

  const waitingFlat = useMemo(
    () => days.flatMap((d) => d.items),
    [days],
  );
  const selectableItems = useMemo(
    () => waitingFlat.filter((item) => !needsPlannedReview(item)),
    [waitingFlat],
  );
  const rulesQuery = useRecurringRules({
    enabled: waitingFlat.some((item) => item.kind === 'recurring_checkin' && Boolean(item.ruleId)),
  });
  const rulesById = useMemo(
    () => new Map(rulesQuery.data?.rules.map((rule) => [rule.id, rule])),
    [rulesQuery.data?.rules],
  );

  const oldestWaitingDays = useMemo(
    () => waitingFlat.reduce((max, it) => Math.max(max, itemAgeDays(it, today)), 0),
    [waitingFlat, today],
  );

  const allItemsById = useMemo(() => {
    const map = new Map<string, InboxItemView>();
    for (const it of waitingFlat) map.set(it.id, it);
    for (const it of notPayment) map.set(it.id, it);
    for (const it of dismissed) map.set(it.id, it);
    return map;
  }, [waitingFlat, notPayment, dismissed]);

  const walletsById = useMemo(() => {
    const map = new Map<string, WalletDetailView>();
    for (const w of walletsQuery.data?.wallets ?? []) map.set(w.id, w);
    return map;
  }, [walletsQuery.data?.wallets]);

  const categoriesById = useMemo(() => {
    const map = new Map<string, CategoryView>();
    for (const c of categoriesQuery.data?.categories ?? []) map.set(c.id, c);
    return map;
  }, [categoriesQuery.data?.categories]);

  const assetsById = useMemo(() => {
    const map = new Map<string, AssetView>();
    for (const a of assetsQuery.data?.assets ?? []) map.set(a.id, a);
    return map;
  }, [assetsQuery.data?.assets]);

  const selectedPanelItem = useMemo(() => {
    if (!isWide) return null;
    if (activeItemId) {
      const found = allItemsById.get(activeItemId);
      if (found) return found;
    }
    return waitingFlat[0] ?? null;
  }, [isWide, activeItemId, allItemsById, waitingFlat]);

  const sheetItem = useMemo(
    () => (!isWide && sheetItemId ? (allItemsById.get(sheetItemId) ?? null) : null),
    [isWide, sheetItemId, allItemsById],
  );

  const nextWaitingIdAfter = useCallback(
    (resolvedId: string): string | null => {
      const idx = waitingFlat.findIndex((it) => it.id === resolvedId);
      if (idx === -1) return waitingFlat[0]?.id ?? null;
      const next = waitingFlat[idx + 1] ?? waitingFlat[idx - 1] ?? null;
      return next ? next.id : null;
    },
    [waitingFlat],
  );

  const advanceSelectionAfter = useCallback(
    (resolvedId: string) => {
      const nextId = nextWaitingIdAfter(resolvedId);
      setActiveItemId(nextId);
    },
    [nextWaitingIdAfter],
  );

  const effectivePhoneView: InboxPhoneView =
    savedPhoneView ?? (isPhone ? 'card' : 'list');

  useEffect(() => {
    if (waitingFlat.length > 0 && !hadWaitingThisSession) {
      setHadWaitingThisSession(true);
    }
  }, [waitingFlat.length, hadWaitingThisSession]);

  const cardActiveQueue = useMemo(
    () =>
      [...waitingFlat]
        .reverse()
        .filter((it) => !resolvedIds.has(it.id) && !skippedIds.has(it.id)),
    [waitingFlat, resolvedIds, skippedIds],
  );

  const showCardMode =
    !isWide &&
    effectivePhoneView === 'card' &&
    (waitingFlat.length > 0 || hadWaitingThisSession);

  const handleSwitchPhoneView = (next: InboxPhoneView) => {
    setSavedPhoneView(next);
    savePhoneView(next);
    if (next === 'card') {
      setSelectMode(false);
      setSelectedIds(new Set());
      setSheetItemId(null);
      setSheetCompleted(0);
    }
  };

  const handleConfirmSingle = useCallback(
    async (item: InboxItemView) => {
      setActionError(null);
      try {
        await confirmPlanned.mutateAsync({ id: item.id });
        await queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY });
        setSessionConfirmed((n) => n + 1);
        setResolvedIds((prev) => new Set(prev).add(item.id));
        advanceSelectionAfter(item.id);
        setToast(t('inbox.toastConfirmed'));
      } catch (err) {
        setActionError(err);
      }
    },
    [confirmPlanned, queryClient, advanceSelectionAfter, t],
  );

  // Computer >=1024px keyboard navigation: ArrowUp / ArrowDown / Enter
  useEffect(() => {
    if (!isWide || selectMode || dupTarget || dismissTarget || sheetItem) return;
    if (waitingFlat.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(INTERACTIVE_OR_DIALOG_SELECTOR)) return;
      if (document.querySelector(OPEN_DIALOG_SELECTOR)) return;

      const currentId = selectedPanelItem?.id ?? waitingFlat[0]?.id ?? null;
      const idx = currentId ? waitingFlat.findIndex((it) => it.id === currentId) : -1;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = idx < 0 ? 0 : Math.min(waitingFlat.length - 1, idx + 1);
        const next = waitingFlat[nextIdx];
        if (next) setActiveItemId(next.id);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIdx = idx < 0 ? 0 : Math.max(0, idx - 1);
        const prev = waitingFlat[prevIdx];
        if (prev) setActiveItemId(prev.id);
      } else if (e.key === 'Enter' && selectedPanelItem) {
        if (canQuickConfirm(selectedPanelItem, walletsById) && !confirmPlanned.isPending) {
          e.preventDefault();
          void handleConfirmSingle(selectedPanelItem);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isWide,
    selectMode,
    dupTarget,
    dismissTarget,
    sheetItem,
    waitingFlat,
    selectedPanelItem,
    walletsById,
    confirmPlanned.isPending,
    handleConfirmSingle,
  ]);

  const handleConfirmDay = async (day: InboxResponseDay) => {
    const fineIds = day.items.filter(isInboxItemFine).map((it) => it.id);
    if (fineIds.length === 0) return;
    setActionError(null);
    setConfirmingDay(day.date);
    try {
      const res = await confirmBatch.mutateAsync({ ids: fineIds });
      const okIds = res.results.filter((r) => r.ok).map((r) => r.id);
      const ok = okIds.length;
      const fail = res.results.length - ok;
      if (ok > 0) {
        setSessionConfirmed((n) => n + ok);
        setResolvedIds((prev) => {
          const next = new Set(prev);
          for (const id of okIds) next.add(id);
          return next;
        });
      }
      setToast(
        fail > 0
          ? t(ok === 1 ? 'inbox.toastBatchPartial_one' : 'inbox.toastBatchPartial', {
              ok,
              fail,
            })
          : t(ok === 1 ? 'inbox.toastBatchOk_one' : 'inbox.toastBatchOk', { ok }),
      );
    } catch (err) {
      setActionError(err);
    } finally {
      setConfirmingDay(null);
    }
  };

  const handleConfirmFineBatch = async (fineIds: string[]) => {
    if (fineIds.length === 0) return;
    setActionError(null);
    try {
      const res = await confirmBatch.mutateAsync({ ids: fineIds });
      const okIds = res.results.filter((r) => r.ok).map((r) => r.id);
      const ok = okIds.length;
      const fail = res.results.length - ok;
      if (ok > 0) {
        setSessionConfirmed((n) => n + ok);
        setPassCompleted((n) => n + ok);
        setResolvedIds((prev) => {
          const next = new Set(prev);
          for (const id of okIds) next.add(id);
          return next;
        });
      }
      setToast(
        fail > 0
          ? t(ok === 1 ? 'inbox.toastBatchPartial_one' : 'inbox.toastBatchPartial', {
              ok,
              fail,
            })
          : t(ok === 1 ? 'inbox.toastBatchOk_one' : 'inbox.toastBatchOk', { ok }),
      );
    } catch (err) {
      setActionError(err);
    }
  };

  const handleConfirmImportFine = async (groupId: string, fineIds: string[]) => {
    if (fineIds.length === 0) return;
    setActionError(null);
    setConfirmingImportId(groupId);
    try {
      const res = await confirmBatch.mutateAsync({ ids: fineIds });
      const okIds = res.results.filter((r) => r.ok).map((r) => r.id);
      const ok = okIds.length;
      const fail = res.results.length - ok;
      if (ok > 0) {
        setSessionConfirmed((n) => n + ok);
        setResolvedIds((prev) => {
          const next = new Set(prev);
          for (const id of okIds) next.add(id);
          return next;
        });
      }
      setToast(
        fail > 0
          ? t(ok === 1 ? 'inbox.toastBatchPartial_one' : 'inbox.toastBatchPartial', {
              ok,
              fail,
            })
          : t(ok === 1 ? 'inbox.toastBatchOk_one' : 'inbox.toastBatchOk', { ok }),
      );
    } catch (err) {
      setActionError(err);
    } finally {
      setConfirmingImportId(null);
    }
  };

  const handleSkipImportDuplicates = async (groupId: string, duplicateIds: string[]) => {
    if (duplicateIds.length === 0) return;
    setActionError(null);
    setSkippingImportId(groupId);
    try {
      const res = await dismissBatch.mutateAsync({ ids: duplicateIds, reason: 'duplicate' });
      if (res.dismissed.length > 0) {
        setResolvedIds((prev) => {
          const next = new Set(prev);
          for (const id of res.dismissed) next.add(id);
          return next;
        });
        setToast(t('import.toastSkippedDuplicates', { count: res.dismissed.length }));
      }
      if (res.failed.length > 0) {
        setActionError(
          ownError(t('import.toastSkippedDuplicatesFailed', { failed: res.failed.length })),
        );
      }
    } catch (err) {
      setActionError(err);
    } finally {
      setSkippingImportId(null);
    }
  };

  const handleConfirmSelected = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const confirmableIds = ids.filter((id) => {
      const item = allItemsById.get(id);
      return item ? canQuickConfirm(item, walletsById) : false;
    });
    const skipped = ids.length - confirmableIds.length;
    if (confirmableIds.length === 0) {
      setToast(t('inbox.toastBatchSkipped', { ok: 0, skipped }));
      setSelectMode(false);
      setSelectedIds(new Set());
      return;
    }
    setActionError(null);
    try {
      const res = await confirmBatch.mutateAsync({ ids: confirmableIds });
      const okIds = res.results.filter((r) => r.ok).map((r) => r.id);
      const ok = okIds.length;
      const fail = res.results.length - ok;
      if (ok > 0) {
        setSessionConfirmed((n) => n + ok);
        setResolvedIds((prev) => {
          const next = new Set(prev);
          for (const id of okIds) next.add(id);
          return next;
        });
      }
      const needLook = skipped + fail;
      setToast(
        skipped > 0
          ? t('inbox.toastBatchSkipped', { ok, skipped: needLook })
          : fail > 0
            ? t(ok === 1 ? 'inbox.toastBatchPartial_one' : 'inbox.toastBatchPartial', {
                ok,
                fail,
              })
            : t(ok === 1 ? 'inbox.toastBatchOk_one' : 'inbox.toastBatchOk', { ok }),
      );
      setSelectMode(false);
      setSelectedIds(new Set());
    } catch (err) {
      setActionError(err);
    }
  };

  const handleRequestDismiss = (item: InboxItemView) => {
    if (item.capture) {
      setDismissTarget(item);
      return;
    }
    setActionError(null);
    void (async () => {
      try {
        await skipPlanned.mutateAsync(item.id);
        await queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY });
        setResolvedIds((prev) => new Set(prev).add(item.id));
        if (showCardMode) {
          setPassCompleted((n) => n + 1);
        }
        if (sheetItemId === item.id) {
          setSheetCompleted((n) => n + 1);
          setSheetItemId(nextWaitingIdAfter(item.id));
        }
        advanceSelectionAfter(item.id);
        setToast(t('inbox.toastDismissed'));
      } catch (err) {
        setActionError(err);
      }
    })();
  };

  const handleDismissWithReason = async (
    item: InboxItemView,
    reason?: DismissInboxReason,
  ) => {
    setActionError(null);
    setDismissingId(item.id);
    try {
      await dismissItem.mutateAsync({ id: item.id, reason });
      setResolvedIds((prev) => new Set(prev).add(item.id));
      if (showCardMode) {
        setPassCompleted((n) => n + 1);
      }
      if (sheetItemId === item.id) {
        setSheetCompleted((n) => n + 1);
        setSheetItemId(nextWaitingIdAfter(item.id));
      }
      advanceSelectionAfter(item.id);
      setToast(t('inbox.toastDismissed'));
    } catch (err) {
      setActionError(err);
    } finally {
      setDismissingId(null);
    }
  };

  const handleRestore = async (id: string) => {
    setActionError(null);
    setRestoringId(id);
    try {
      await restoreItem.mutateAsync(id);
      setResolvedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setSkippedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setToast(t('inbox.toastRestored'));
    } catch (err) {
      setActionError(err);
    } finally {
      setRestoringId(null);
    }
  };

  const toggleSelectMode = () => {
    setSelectMode((prev) => {
      if (prev) setSelectedIds(new Set());
      return !prev;
    });
  };

  const toggleCheck = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      if (selectableItems.every((item) => prev.has(item.id))) return new Set();
      return new Set(selectableItems.map((item) => item.id));
    });
  };

  const totalWaiting = waitingFlat.length;
  const isClearedThisSession =
    !inboxQuery.isPending &&
    !inboxQuery.error &&
    totalWaiting === 0 &&
    hadWaitingThisSession;
  const isEmpty =
    !inboxQuery.isPending &&
    !inboxQuery.error &&
    totalWaiting === 0 &&
    !hadWaitingThisSession &&
    notPayment.length === 0 &&
    dismissed.length === 0;

  const clearedCard = isClearedThisSession ? (
    <div
      data-testid="inbox-cleared-state"
      className="fsl-inbox-cleared rounded-xl bg-card border border-border p-5 flex flex-col gap-4"
    >
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="size-12 rounded-2xl bg-success-soft text-success grid place-items-center shrink-0"
        >
          <Icon name="circleCheck" size={24} />
        </span>
        <div className="flex flex-col gap-1 min-w-0">
          <h2 className="m-0 text-base font-semibold text-foreground">
            {t('inbox.doneTitle')}
          </h2>
          <p className="m-0 text-sm text-muted-foreground tabular-nums">
            {sessionConfirmed > 0
              ? t(
                  sessionConfirmed === 1
                    ? 'inbox.doneConfirmed_one'
                    : 'inbox.doneConfirmed',
                  { count: sessionConfirmed },
                )
              : t('inbox.doneBody')}
          </p>
        </div>
      </div>
      <Button
        variant="primary"
        block
        href="/"
        data-testid="inbox-done-home"
      >
        {t('inbox.backToBook')}
      </Button>
    </div>
  ) : null;

  const sheetProgress = useMemo(() => {
    if (isWide || !sheetItem) return null;
    if (!waitingFlat.some((it) => it.id === sheetItem.id)) return null;
    return {
      current: sheetCompleted + 1,
      total: sheetCompleted + waitingFlat.length,
    };
  }, [isWide, sheetItem, waitingFlat, sheetCompleted]);

  const formatDayLabel = (ymd: string): string => {
    const dm = formatDayMonth(ymd);
    if (ymd === today) return `${t('inbox.today')} · ${dm}`;
    if (ymd === yesterday) return `${t('inbox.yesterday')} · ${dm}`;
    return dm;
  };

  const summaryLine =
    oldestWaitingDays > 0
      ? t(
          totalWaiting === 1
            ? 'inbox.summaryCountOldest_one'
            : 'inbox.summaryCountOldest',
          { count: totalWaiting, days: oldestWaitingDays },
        )
      : t(totalWaiting === 1 ? 'inbox.summaryCount_one' : 'inbox.summaryCount', {
          count: totalWaiting,
        });

  const selectBottomBar =
    selectMode && selectableItems.length > 0 ? (
      <div className="flex items-center justify-between gap-2 w-full">
        <Button
          variant="ghost"
          data-testid="inbox-select-all"
          className="min-h-11 px-3 shrink-0"
          onClick={toggleSelectAll}
        >
          {t('inbox.selectAll')}
        </Button>
        <Button
          variant="primary"
          data-testid="inbox-select-confirm"
          disabled={selectedIds.size === 0 || confirmBatch.isPending}
          loading={confirmBatch.isPending}
          onClick={handleConfirmSelected}
          className="flex-1 min-h-11"
        >
          {t(
            selectedIds.size === 1
              ? 'inbox.confirmSelected_one'
              : 'inbox.confirmSelected',
            { count: selectedIds.size },
          )}
        </Button>
      </div>
    ) : undefined;

  const listColumn = (
    <div className="flex flex-col gap-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <span
          data-testid="inbox-summary"
          className="text-sm text-muted-foreground tabular-nums"
        >
          {summaryLine}
        </span>
        <div className="flex items-center gap-1 -my-2 -mr-2">
          <Link
            to="/import"
            data-testid="inbox-import-link"
            className="inline-flex min-h-11 items-center gap-0.5 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-2 no-underline"
          >
            <span>{t('import.entryAction')}</span>
          </Link>
          <Link
            to="/recurring"
            data-testid="inbox-recurring-link"
            className="inline-flex min-h-11 items-center gap-0.5 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-2 no-underline"
          >
            <span>{t('inbox.recurringLink')}</span>
            <Icon name="chevronRight" size={16} />
          </Link>
        </div>
      </div>

      {actionError !== null && <InlineError error={actionError} />}

      {clearedCard}

      {imports.map((group) => {
        const groupItems = waitingFlat.filter(
          (it) => it.capture?.meta.importId === group.id,
        );
        const fineIds = groupItems.filter(isInboxItemFine).map((it) => it.id);
        const duplicateIds = groupItems
          .filter(
            (it) =>
              (it.capture?.flags.length ?? 0) > 0 &&
              !(it.capture?.flags ?? []).some((f) => f.conflict),
          )
          .map((it) => it.id);
        return (
          <ImportGroupHeader
            key={group.id}
            group={group}
            fineIds={fineIds}
            duplicateIds={duplicateIds}
            confirming={confirmingImportId === group.id}
            skipping={skippingImportId === group.id}
            disabled={confirmBatch.isPending || dismissItem.isPending || dismissBatch.isPending}
            onConfirmFine={(ids) => void handleConfirmImportFine(group.id, ids)}
            onSkipDuplicates={(ids) => void handleSkipImportDuplicates(group.id, ids)}
            onUndo={(id) => setUndoImportId(id)}
          />
        );
      })}

      {days.map((day, dayIndex) => {
        const showTrustHint =
          day.fineCount === 0 &&
          !selectMode &&
          // Test arrivals (#121) never teach a layout, so they don't earn the hint.
          day.items.some((it) => Boolean(it.capture && !it.capture.meta.trusted && !it.capture.meta.test));

        return (
          <section
            key={day.date}
            data-testid={`inbox-day-${day.date}`}
            className="fsl-inbox__day flex flex-col gap-2"
          >
            <div className="flex flex-col gap-0.5 px-1">
              <div className="flex items-center justify-between gap-2 min-h-11">
                <h2 className="m-0 text-sm font-semibold text-muted-foreground tabular-nums">
                  {t(day.items.length === 1 ? 'inbox.dayHeader_one' : 'inbox.dayHeader', {
                    label: formatDayLabel(day.date),
                    count: day.items.length,
                  })}
                </h2>
                {day.fineCount > 0 && !selectMode && (
                  <Button
                    variant="primary"
                    data-testid={`inbox-day-confirm-${day.date}`}
                    disabled={confirmBatch.isPending}
                    loading={confirmingDay === day.date}
                    onClick={() => handleConfirmDay(day)}
                    className="min-h-11 px-4 text-xs shrink-0"
                  >
                    {t('inbox.confirmFineCount', { count: day.fineCount })}
                  </Button>
                )}
              </div>
              {showTrustHint && (
                <p
                  data-testid={`inbox-day-trust-hint-${day.date}`}
                  className="m-0 text-xs text-muted-foreground"
                >
                  {t('inbox.dayTrustHint')}
                </p>
              )}
            </div>

            <GroupedList>
              {day.items.map((item, rowIndex) => (
                <InboxRow
                  key={item.id}
                  item={item}
                  walletsById={walletsById}
                  categoriesById={categoriesById}
                  assetsById={assetsById}
                  rule={item.ruleId ? rulesById.get(item.ruleId) : undefined}
                  selected={isWide && selectedPanelItem?.id === item.id}
                  selectMode={selectMode}
                  checked={selectedIds.has(item.id)}
                  onToggleCheck={toggleCheck}
                  onOpen={(target) => {
                    if (isWide) {
                      setActiveItemId(target.id);
                    } else {
                      setSheetCompleted(0);
                      setSheetItemId(target.id);
                    }
                  }}
                  onConfirm={handleConfirmSingle}
                  onDismiss={handleRequestDismiss}
                  onOpenFlag={(target, flag) => setDupTarget({ item: target, flag })}
                  onFocus={isWide ? (target) => setActiveItemId(target.id) : undefined}
                  hintable={dayIndex === 0 && rowIndex === 0}
                  todayYmd={today}
                />
              ))}
            </GroupedList>
          </section>
        );
      })}

      {notPayment.length > 0 && (
        <section
          data-testid="inbox-not-payment"
          className="fsl-inbox__not-payment flex flex-col gap-2"
        >
          <button
            type="button"
            data-testid="inbox-not-payment-toggle"
            aria-expanded={notPaymentOpen}
            onClick={() => setNotPaymentOpen((prev) => !prev)}
            className="flex items-center justify-between gap-2 min-h-11 px-1 w-full bg-transparent border-0 text-left cursor-pointer text-sm font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          >
            <span>{t('inbox.notPaymentHeading', { count: notPayment.length })}</span>
            <Icon name={notPaymentOpen ? 'chevronUp' : 'chevronDown'} size={18} />
          </button>
          {notPaymentOpen && (
            <GroupedList>
              {notPayment.map((item) => {
                const capture = item.capture;
                const amount = capture ? capture.draft.amount : (item.draft?.amount ?? null);
                const currency = (capture?.draft.currency ?? 'VND') as CurrencyCode;
                const isTransfer = capture?.draft.type === 'transfer';
                const isIncome = capture
                  ? capture.draft.type === 'income' || capture.draft.type === 'sell'
                  : item.draft?.type === 'income';
                const title = capture
                  ? capture.draft.merchant?.trim() || captureBankTitle(capture) || t('inbox.unknownMerchant')
                  : item.draft?.note?.trim() || t('inbox.sourceRecurring');
                const time = capture ? formatInboxVnTime(capture.draft.occurredAt) : null;
                const src = capture
                  ? formatInboxSource(
                      capture.meta.source,
                      t('inbox.sourceRecurring'),
                      capture.draft.tags,
                      t('import.source.sheet'),
                      t('inbox.sourceTest'),
                      t('pictures.row'),
                    )
                  : t('inbox.sourceRecurring');
                const meta = [time, formatDayMonth(item.dueOn), src]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <div
                    key={item.id}
                    data-testid={`inbox-not-payment-row-${item.id}`}
                    className="fsl-inbox__not-payment-row flex flex-wrap items-center justify-between gap-2 min-h-14 px-4 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isWide) {
                          setActiveItemId(item.id);
                        } else {
                          setSheetItemId(item.id);
                        }
                      }}
                      className="flex-1 min-w-[160px] text-left bg-transparent border-0 p-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                    >
                      <div className="text-sm font-semibold text-foreground truncate">
                        {title}
                      </div>
                      <div className="text-xs text-muted-foreground truncate tabular-nums">
                        {meta}
                        {amount !== null
                          ? ` · ${isTransfer ? '' : isIncome ? '+' : '\u2212'}${formatMoney(amount, currency)}`
                          : ''}
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="ghost"
                        data-testid={`inbox-not-payment-confirm-${item.id}`}
                        disabled={dismissItem.isPending || restoreItem.isPending}
                        loading={dismissingId === item.id}
                        onClick={() => void handleDismissWithReason(item, 'not_payment')}
                        className="min-h-11 px-3 text-xs shrink-0"
                      >
                        {t('inbox.confirmNotPayment')}
                      </Button>
                      <Button
                        variant="secondary"
                        data-testid={`inbox-not-payment-restore-${item.id}`}
                        disabled={dismissItem.isPending || restoreItem.isPending}
                        loading={restoringId === item.id}
                        onClick={() => void handleRestore(item.id)}
                        className="min-h-11 px-3 text-xs shrink-0"
                      >
                        {t('inbox.restore')}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </GroupedList>
          )}
        </section>
      )}

      {dismissed.length > 0 && (
        <section
          data-testid="inbox-dismissed"
          className="fsl-inbox__dismissed flex flex-col gap-2"
        >
          <button
            type="button"
            data-testid="inbox-dismissed-toggle"
            aria-expanded={dismissedOpen}
            onClick={() => setDismissedOpen((prev) => !prev)}
            className="flex items-center justify-between gap-2 min-h-11 px-1 w-full bg-transparent border-0 text-left cursor-pointer text-sm font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          >
            <span>{t('inbox.dismissedHeading', { count: dismissed.length })}</span>
            <Icon name={dismissedOpen ? 'chevronUp' : 'chevronDown'} size={18} />
          </button>
          {dismissedOpen && (
            <GroupedList>
              {dismissed.map((item) => {
                const capture = item.capture;
                const amount = capture ? capture.draft.amount : (item.draft?.amount ?? null);
                const currency = (capture?.draft.currency ?? 'VND') as CurrencyCode;
                const isTransfer = capture?.draft.type === 'transfer';
                const isIncome = capture
                  ? capture.draft.type === 'income' || capture.draft.type === 'sell'
                  : item.draft?.type === 'income';
                const title = capture
                  ? capture.draft.merchant?.trim() || captureBankTitle(capture) || t('inbox.unknownMerchant')
                  : item.draft?.note?.trim() || t('inbox.sourceRecurring');
                const time = capture ? formatInboxVnTime(capture.draft.occurredAt) : null;
                const src = capture
                  ? formatInboxSource(
                      capture.meta.source,
                      t('inbox.sourceRecurring'),
                      capture.draft.tags,
                      t('import.source.sheet'),
                      t('inbox.sourceTest'),
                      t('pictures.row'),
                    )
                  : t('inbox.sourceRecurring');
                const meta = [time, formatDayMonth(item.dueOn), src]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <div
                    key={item.id}
                    data-testid={`inbox-dismissed-row-${item.id}`}
                    className="fsl-inbox__dismissed-row flex items-center gap-3 min-h-14 px-4 py-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-foreground truncate">
                        {title}
                      </div>
                      <div className="text-xs text-muted-foreground truncate tabular-nums">
                        {meta}
                        {amount !== null
                          ? ` · ${isTransfer ? '' : isIncome ? '+' : '\u2212'}${formatMoney(amount, currency)}`
                          : ''}
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      data-testid={`inbox-restore-${item.id}`}
                      disabled={restoreItem.isPending}
                      loading={restoringId === item.id}
                      onClick={() => handleRestore(item.id)}
                      className="min-h-11 px-3 text-xs shrink-0"
                    >
                      {t('inbox.restore')}
                    </Button>
                  </div>
                );
              })}
            </GroupedList>
          )}
        </section>
      )}
    </div>
  );

  const cardCurrent = cardActiveQueue.length > 0 ? passCompleted + 1 : 0;
  const cardTotal = passCompleted + cardActiveQueue.length;
  const screenTitle =
    showCardMode && cardActiveQueue.length > 0
      ? t('inbox.cardHeader', { current: cardCurrent, total: cardTotal })
      : t('inbox.title');

  const headerRight = showCardMode ? (
    <Button
      variant="ghost"
      data-testid="inbox-view-toggle"
      aria-label={t('inbox.viewList')}
      title={t('inbox.viewList')}
      onClick={() => handleSwitchPhoneView('list')}
      className="min-h-11 min-w-11 px-0 text-primary"
    >
      <Icon name="list" size={20} />
    </Button>
  ) : totalWaiting > 0 ? (
    !isWide && !selectMode ? (
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          data-testid="inbox-view-toggle"
          aria-label={t('inbox.viewCards')}
          title={t('inbox.viewCards')}
          onClick={() => handleSwitchPhoneView('card')}
          className="min-h-11 min-w-11 px-0 text-primary"
        >
          <Icon name="cards" size={20} />
        </Button>
        <Button
          variant="ghost"
          data-testid="inbox-select-toggle"
          onClick={toggleSelectMode}
          disabled={selectableItems.length === 0}
          className="min-h-11 px-2 text-primary text-sm whitespace-nowrap"
        >
          {t('inbox.select')}
        </Button>
      </div>
    ) : (
      <Button
        variant="ghost"
        data-testid="inbox-select-toggle"
        onClick={toggleSelectMode}
        disabled={!selectMode && selectableItems.length === 0}
        className="min-h-11 px-3 text-primary"
      >
        {selectMode ? t('inbox.cancelSelect') : t('inbox.select')}
      </Button>
    )
  ) : undefined;

  return (
    <Screen
      title={screenTitle}
      back="/"
      wide
      right={headerRight}
      bottomBar={showCardMode ? undefined : selectBottomBar}
    >
      <div className="fsl-inbox flex flex-col gap-5" data-testid="inbox-screen">
        {askAgain.length > 0 && (
          <section data-testid="inbox-sharing-again" className="rounded-xl border bg-card p-4 space-y-2">
            <h2 className="font-semibold">{t('dataSharing.againTitle')}</h2>
            <p className="text-sm text-muted-foreground">{t('dataSharing.againBody')}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={saveSharing.isPending} onClick={() => setSharingOpen(true)}>
                {t('dataSharing.againOpen')}
              </Button>
              <Button variant="ghost" disabled={saveSharing.isPending} onClick={() => void keepOff()}>
                {t('dataSharing.againKeepOff')}
              </Button>
            </div>
            {saveSharing.error && <InlineError error={saveSharing.error} />}
          </section>
        )}
        <DataSharingSheet open={sharingOpen} onClose={() => setSharingOpen(false)} />
        {inboxQuery.isPending ? (
          <SkeletonList rows={4} />
        ) : inboxQuery.error ? (
          <InlineError
            error={inboxQuery.error}
            onRetry={() => void inboxQuery.refetch()}
          />
        ) : isEmpty ? (
          <EmptyState
            icon="receipt"
            title={t('inbox.emptyTitle')}
            body={t('inbox.emptyBody')}
            action={
              <div className="flex flex-col gap-2 w-full">
                <Button
                  variant="primary"
                  block
                  href="/settings/capture"
                  data-testid="inbox-empty-settings"
                >
                  {t('inbox.emptyAction')}
                </Button>
                <Button
                  variant="secondary"
                  block
                  href="/import"
                  data-testid="inbox-import-link"
                >
                  {t('import.entryAction')}
                </Button>
                <Button
                  variant="ghost"
                  block
                  href="/settings/capture/android"
                  data-testid="inbox-android-setup-link"
                  className="min-h-11 text-primary"
                >
                  <Icon name="smartphone" size={16} />
                  <span>{t('inbox.androidSetupLink')}</span>
                </Button>
              </div>
            }
          />
        ) : showCardMode ? (
          <>
            {actionError !== null && <InlineError error={actionError} />}
            <InboxCardReview
              waitingItems={waitingFlat}
              walletsById={walletsById}
              rulesById={rulesById}
              importGroup={activeImportGroup}
              sessionConfirmed={sessionConfirmed}
              skippedIds={skippedIds}
              resolvedIds={resolvedIds}
              passCompleted={passCompleted}
              batchPending={confirmBatch.isPending}
              onViewList={() => handleSwitchPhoneView('list')}
              onConfirmedItem={(item) => {
                setSessionConfirmed((n) => n + 1);
                setPassCompleted((n) => n + 1);
                setResolvedIds((prev) => new Set(prev).add(item.id));
                setToast(t('inbox.toastConfirmed'));
              }}
              onLaterItem={(item) => {
                setSkippedIds((prev) => new Set(prev).add(item.id));
                setPassCompleted((n) => n + 1);
              }}
              onPlannedResolved={(item, message) => {
                setPassCompleted((n) => n + 1);
                setResolvedIds((prev) => new Set(prev).add(item.id));
                setToast(message);
              }}
              onDismissItem={handleRequestDismiss}
              onDuplicateResolved={(item, same, replaced) => {
                if (same) {
                  setPassCompleted((n) => n + 1);
                  setResolvedIds((prev) => new Set(prev).add(item.id));
                }
                setToast(
                  replaced
                    ? t('import.toastConflictReplaced')
                    : same
                      ? t('inbox.toastDupSame')
                      : t('inbox.toastDupDifferent'),
                );
              }}
              onConfirmFineBatch={handleConfirmFineBatch}
              onReviewSkipped={() => {
                setSkippedIds(new Set());
                setPassCompleted(0);
              }}
            />
          </>
        ) : isWide ? (
          <div className="grid grid-cols-[minmax(0,440px)_minmax(0,1fr)] gap-6 items-start">
            {listColumn}
            <aside
              data-testid="inbox-side-panel"
              className="fsl-inbox__panel sticky top-20 rounded-xl bg-card border border-border p-5"
            >
              {selectedPanelItem ? (
                <InboxItemPanel
                  item={selectedPanelItem}
                  rule={selectedPanelItem.ruleId ? rulesById.get(selectedPanelItem.ruleId) : undefined}
                  onPlannedResolved={(message) => {
                    advanceSelectionAfter(selectedPanelItem.id);
                    setToast(message);
                  }}
                  onConfirmed={() => {
                    setSessionConfirmed((n) => n + 1);
                    setResolvedIds((prev) => new Set(prev).add(selectedPanelItem.id));
                    advanceSelectionAfter(selectedPanelItem.id);
                    setToast(t('inbox.toastConfirmed'));
                  }}
                  onDismiss={
                    selectedPanelItem.capture
                      ? () => handleRequestDismiss(selectedPanelItem)
                      : undefined
                  }
                  onOpenDuplicate={
                    selectedPanelItem.capture && selectedPanelItem.capture.flags[0]
                      ? () =>
                          setDupTarget({
                            item: selectedPanelItem,
                            flag: selectedPanelItem.capture!.flags[0]!,
                          })
                      : undefined
                  }
                />
              ) : (
                <p className="m-0 text-sm text-muted-foreground">
                  {t('inbox.panelEmpty')}
                </p>
              )}
            </aside>
          </div>
        ) : (
          listColumn
        )}
      </div>

      <InboxItemSheet
        item={sheetItem}
        rule={sheetItem?.ruleId ? rulesById.get(sheetItem.ruleId) : undefined}
        walletsById={walletsById}
        progress={sheetProgress}
        onClose={() => {
          setSheetItemId(null);
          setSheetCompleted(0);
        }}
        onConfirmed={() => {
          if (sheetItem) {
            setSessionConfirmed((n) => n + 1);
            setResolvedIds((prev) => new Set(prev).add(sheetItem.id));
            setSheetCompleted((n) => n + 1);
            setSheetItemId(nextWaitingIdAfter(sheetItem.id));
          }
          setToast(t('inbox.toastConfirmed'));
        }}
        onPlannedResolved={(message) => {
          if (sheetItem) {
            setSheetCompleted((n) => n + 1);
            setSheetItemId(nextWaitingIdAfter(sheetItem.id));
          }
          setToast(message);
        }}
        onDismiss={
          sheetItem ? () => handleRequestDismiss(sheetItem) : undefined
        }
        onDuplicateResolved={(same) => {
          if (sheetItem && same) {
            setResolvedIds((prev) => new Set(prev).add(sheetItem.id));
            setSheetCompleted((n) => n + 1);
            setSheetItemId(nextWaitingIdAfter(sheetItem.id));
          }
          setToast(same ? t('inbox.toastDupSame') : t('inbox.toastDupDifferent'));
        }}
        onOpenDuplicate={
          sheetItem?.capture && sheetItem.capture.flags[0]
            ? () =>
                setDupTarget({
                  item: sheetItem,
                  flag: sheetItem.capture!.flags[0]!,
                })
            : undefined
        }
      />

      <DuplicateSheet
        item={dupTarget?.item ?? null}
        flag={dupTarget?.flag ?? null}
        walletsById={walletsById}
        allItemsById={allItemsById}
        onClose={() => setDupTarget(null)}
        onResolved={(same, replaced) => {
          if (dupTarget && same) {
            setResolvedIds((prev) => new Set(prev).add(dupTarget.item.id));
            advanceSelectionAfter(dupTarget.item.id);
          }
          setToast(
            replaced
              ? t('import.toastConflictReplaced')
              : same
                ? t('inbox.toastDupSame')
                : t('inbox.toastDupDifferent'),
          );
        }}
      />

      <UndoImportSheet
        importId={undoImportId}
        onClose={() => setUndoImportId(null)}
        onUndone={(removed, reversed = 0) => {
          setToast(t('import.undoDone', { count: removed + reversed }));
          if (importId && importId === undoImportId) {
            setSearchParams({}, { replace: true });
          }
        }}
      />

      <ActionSheet
        open={Boolean(dismissTarget)}
        onClose={() => setDismissTarget(null)}
        title={t('inbox.dismissSheetTitle')}
        actions={
          dismissTarget
            ? [
                {
                  id: 'not_payment',
                  label: t('inbox.dismissNotPayment'),
                  icon: 'ban',
                  testId: 'inbox-dismiss-not-payment',
                  onSelect: () =>
                    void handleDismissWithReason(dismissTarget, 'not_payment'),
                },
                {
                  id: 'duplicate',
                  label: t('inbox.dismissDuplicate'),
                  icon: 'copy',
                  testId: 'inbox-dismiss-duplicate',
                  onSelect: () =>
                    void handleDismissWithReason(dismissTarget, 'duplicate'),
                },
                {
                  id: 'plain',
                  label: t('inbox.dismissPlain'),
                  icon: 'x',
                  testId: 'inbox-dismiss-plain',
                  onSelect: () => void handleDismissWithReason(dismissTarget),
                },
              ]
            : []
        }
      />

      {toast && <Snackbar message={toast} />}
    </Screen>
  );
}

interface InboxResponseDay {
  date: string;
  items: InboxItemView[];
  fineCount: number;
}

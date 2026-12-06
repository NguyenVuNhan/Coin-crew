import { useMemo, useState, type JSX } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  formatMoney,
  type BookRow,
  type ContractLoanBase,
  type EntryView,
  type PlannedItemView,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useLoans } from '@cc/web-data-access/contractLoans';
import {
  useAssets,
  useCategories,
  useWalletDetails,
} from '@cc/web-data-access/personalMoney';
import {
  useConfirmPlanned,
  usePlannedItems,
  useSkipPlanned,
} from '@cc/web-data-access/recurring';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { cn } from '@cc/web-ui/lib/utils';
import { groupAllocTransfers } from '../components/allocation/allocTransferGroups';
import { Screen } from '../components/Screen';
import { TransactionRow } from '../components/TransactionRow';
import { showUndo } from '../components/UndoSnackbarHost';
import { formatDayMonth } from '../lib/scheduleWords';

interface MetaPart {
  kindId?: string | null;
  amount?: number;
  lineId?: string | null;
  reason?: string | null;
}

interface SummaryBuckets {
  interest: Array<{ loanId: string; amount: number }>;
  principal: Array<{ loanId: string; amount: number }>;
  cover: Array<{ walletId: string; amount: number }>;
  assets: number;
}

function addAmount(map: Map<string, number>, key: string, amount: number): void {
  if (amount <= 0) return;
  map.set(key, (map.get(key) ?? 0) + amount);
}

function summarizeGroupParts(items: PlannedItemView[]): SummaryBuckets {
  const interestMap = new Map<string, number>();
  const principalMap = new Map<string, number>();
  const coverMap = new Map<string, number>();
  let assets = 0;

  for (const item of items) {
    const rawParts = Array.isArray(item.meta?.parts) ? (item.meta.parts as MetaPart[]) : [];
    if (rawParts.length === 0) {
      assets += item.draft?.amount ?? 0;
      continue;
    }

    for (const part of rawParts) {
      const amount = typeof part.amount === 'number' && Number.isFinite(part.amount) ? part.amount : 0;
      if (amount <= 0) continue;

      const lineId = typeof part.lineId === 'string' ? part.lineId : '';
      const reason = typeof part.reason === 'string' ? part.reason : '';

      if (reason === 'loan_interest' || lineId.startsWith('loan-int:')) {
        const loanId = lineId.startsWith('loan-int:') ? lineId.slice('loan-int:'.length) : 'unknown';
        addAmount(interestMap, loanId, amount);
      } else if (reason === 'loan_principal' || lineId.startsWith('loan-prin:')) {
        const loanId = lineId.startsWith('loan-prin:') ? lineId.slice('loan-prin:'.length) : 'unknown';
        addAmount(principalMap, loanId, amount);
      } else if (reason === 'loan_cover' || lineId.startsWith('loan-cover:')) {
        const walletId = lineId.startsWith('loan-cover:')
          ? lineId.slice('loan-cover:'.length)
          : (item.draft?.toWalletId ?? 'fund');
        addAmount(coverMap, walletId, amount);
      } else {
        assets += amount;
      }
    }
  }

  return {
    interest: [...interestMap.entries()].map(([loanId, amount]) => ({ loanId, amount })),
    principal: [...principalMap.entries()].map(([loanId, amount]) => ({ loanId, amount })),
    cover: [...coverMap.entries()].map(([walletId, amount]) => ({ walletId, amount })),
    assets,
  };
}

function buildSyntheticTransferRow(
  item: PlannedItemView,
  walletsById: Map<string, WalletDetailView>,
): BookRow {
  const draft = item.draft;
  const walletId = draft?.walletId ?? '';
  const fromWallet = walletId ? walletsById.get(walletId) : undefined;
  const entry: EntryView = {
    id: item.id,
    walletId,
    type: 'transfer_out',
    amount: draft?.amount ?? 0,
    currency: fromWallet?.currency ?? 'VND',
    categoryId: null,
    transferId: null,
    counterpartWalletId: draft?.toWalletId ?? null,
    date: item.dueOn,
    time: null,
    note: draft?.note ?? null,
    tags: draft?.tags ?? [],
    excludeFromReports: draft?.excludeFromReports ?? true,
    source: 'allocation',
    beforeStart: false,
    createdAt: `${item.createdOn}T00:00:00.000Z`,
  };
  return { kind: 'entry', entry };
}

export function AllocConfirmScreen(): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
  const { groupKey } = useParams<{ groupKey: string }>();

  const plannedQuery = usePlannedItems();
  const loansQuery = useLoans();
  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const assetsQuery = useAssets();
  const confirmPlanned = useConfirmPlanned();
  const skipPlanned = useSkipPlanned();

  const [uncheckedIds, setUncheckedIds] = useState<Set<string>>(() => new Set());
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [frozenGroup, setFrozenGroup] = useState<ReturnType<typeof groupAllocTransfers>[number] | null>(
    null,
  );
  const [runError, setRunError] = useState<unknown>(null);

  const wallets = walletsQuery.data?.wallets ?? [];
  const categories = categoriesQuery.data?.categories ?? [];
  const assets = assetsQuery.data?.assets ?? [];
  const loans = loansQuery.data?.loans ?? [];

  const walletsById = useMemo(() => {
    const map = new Map<string, WalletDetailView>();
    for (const w of wallets) map.set(w.id, w);
    return map;
  }, [wallets]);

  const loansById = useMemo(() => {
    const map = new Map<string, ContractLoanBase>();
    for (const l of loans) map.set(l.id, l);
    return map;
  }, [loans]);

  const liveGroup = useMemo(() => {
    const groups = groupAllocTransfers(plannedQuery.data?.items ?? []);
    if (!groupKey) return null;
    return groups.find((g) => g.key === groupKey) ?? null;
  }, [plannedQuery.data?.items, groupKey]);

  const group = liveGroup ?? (running || done ? frozenGroup : null);

  const summaryBuckets = useMemo(
    () => (group ? summarizeGroupParts(group.items) : null),
    [group],
  );

  const checkedItems = useMemo(
    () => (group ? group.items.filter((item) => !uncheckedIds.has(item.id)) : []),
    [group, uncheckedIds],
  );

  const uncheckedItems = useMemo(
    () => (group ? group.items.filter((item) => uncheckedIds.has(item.id)) : []),
    [group, uncheckedIds],
  );

  const checkedTotal = useMemo(
    () => checkedItems.reduce((sum, item) => sum + (item.draft?.amount ?? 0), 0),
    [checkedItems],
  );

  const handleToggle = (id: string, nextChecked: boolean) => {
    setUncheckedIds((prev) => {
      const next = new Set(prev);
      if (nextChecked) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSubmit = async () => {
    if (!group || group.items.length === 0 || running) return;
    setFrozenGroup(group);
    setRunning(true);
    setRunError(null);
    const toConfirm = [...checkedItems];
    const toSkip = [...uncheckedItems];
    try {
      for (const item of toConfirm) {
        await confirmPlanned.mutateAsync({ id: item.id });
      }
      for (const item of toSkip) {
        await skipPlanned.mutateAsync(item.id);
      }
      setDone(true);
      showUndo({
        message:
          toConfirm.length > 0
            ? t('alloc.confirmDoneToast', { count: toConfirm.length })
            : t('alloc.confirmSkippedToast', { count: toSkip.length }),
        actionLabel: t('common.close'),
        onAction: () => {},
      });
      navigate('/recurring', { replace: true });
    } catch (err) {
      setFrozenGroup(null);
      setRunError(err);
      void plannedQuery.refetch();
    } finally {
      setRunning(false);
    }
  };

  const isSkipAll = Boolean(group && group.items.length > 0 && checkedItems.length === 0);

  const title = group
    ? t('alloc.confirmGroupTitle', { date: formatDayMonth(group.dueOn) })
    : t('alloc.suggestTitle');

  const bottomBar =
    group && group.items.length > 0 ? (
      <>
        {runError !== null && <InlineError error={runError} />}
        <Button
          variant={isSkipAll ? 'secondary' : 'primary'}
          block
          data-testid="alloc-confirm-submit"
          disabled={running || done}
          loading={running}
          onClick={() => {
            void handleSubmit();
          }}
        >
          {isSkipAll
            ? t('alloc.confirmSkipAll', { count: group.items.length })
            : t('alloc.confirmSubmit', {
                count: checkedItems.length,
                total: formatMoney(checkedTotal, 'VND'),
              })}
        </Button>
      </>
    ) : undefined;

  return (
    <Screen title={title} back="/recurring" bottomBar={bottomBar}>
      <div className="fsl-alloc-confirm flex flex-col gap-4">
        {plannedQuery.isPending ? (
          <SkeletonList rows={4} />
        ) : plannedQuery.error && !plannedQuery.data ? (
          <InlineError error={plannedQuery.error} onRetry={() => void plannedQuery.refetch()} />
        ) : !group || group.items.length === 0 ? (
          <EmptyState
            icon="check"
            title={t('alloc.confirmEmptyTitle')}
            action={
              <Button variant="primary" block href="/recurring">
                {t('alloc.confirmBackRecurring')}
              </Button>
            }
          />
        ) : (
          <>
            <section
              data-testid="alloc-confirm-summary"
              className="rounded-xl bg-card border border-border p-4 flex flex-col gap-2"
            >
              <div className="text-sm font-medium text-muted-foreground">
                {t('alloc.confirmSummaryTotal')}
              </div>
              <div className="text-xl font-bold tabular-nums text-foreground">
                {formatMoney(group.total, 'VND')}
              </div>
              {summaryBuckets && (
                <ul className="m-0 pl-5 list-disc flex flex-col gap-1.5 text-sm text-foreground leading-relaxed tabular-nums">
                  {summaryBuckets.interest.map((entry) => (
                    <li key={`interest:${entry.loanId}`}>
                      {t('alloc.loanSummary.paydayInterest', {
                        amount: formatMoney(entry.amount, 'VND'),
                        loan: loansById.get(entry.loanId)?.name ?? t('alloc.loanSummary.unknownLoan'),
                      })}
                    </li>
                  ))}
                  {summaryBuckets.principal.map((entry) => (
                    <li key={`principal:${entry.loanId}`}>
                      {t('alloc.loanSummary.paydayPrincipal', {
                        amount: formatMoney(entry.amount, 'VND'),
                        loan: loansById.get(entry.loanId)?.name ?? t('alloc.loanSummary.unknownLoan'),
                      })}
                    </li>
                  ))}
                  {summaryBuckets.cover.map((entry) => (
                    <li key={`cover:${entry.walletId}`}>
                      {t('alloc.confirmSummaryCover', {
                        wallet: walletsById.get(entry.walletId)?.name ?? entry.walletId,
                        amount: formatMoney(entry.amount, 'VND'),
                      })}
                    </li>
                  ))}
                  {summaryBuckets.assets > 0 && (
                    <li key="assets">
                      {t('alloc.loanSummary.paydayAssets', {
                        amount: formatMoney(summaryBuckets.assets, 'VND'),
                      })}
                    </li>
                  )}
                </ul>
              )}
            </section>

            <section className="flex flex-col gap-2">
              <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground tabular-nums">
                {t('alloc.confirmSelectedCount', {
                  total: group.items.length,
                  selected: checkedItems.length,
                })}
              </h2>
              <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                {group.items.map((item) => {
                  const checked = !uncheckedIds.has(item.id);
                  const syntheticRow = buildSyntheticTransferRow(item, walletsById);
                  const toWalletName = item.draft?.toWalletId
                    ? walletsById.get(item.draft.toWalletId)?.name
                    : undefined;
                  const rowAriaLabel =
                    item.draft?.note?.trim() ||
                    (toWalletName
                      ? `${t('personalEntry.transfer')} → ${toWalletName}`
                      : t('personalEntry.transfer'));

                  return (
                    <div
                      key={item.id}
                      data-testid={`alloc-confirm-row-${item.id}`}
                      className={cn(
                        'flex items-center pl-4 transition-opacity motion-reduce:transition-none',
                        !checked && 'opacity-50',
                      )}
                    >
                      <div className="min-h-11 min-w-11 flex items-center justify-center shrink-0">
                        <Checkbox
                          data-testid={`alloc-confirm-check-${item.id}`}
                          checked={checked}
                          disabled={running}
                          aria-label={rowAriaLabel}
                          onCheckedChange={(val) => handleToggle(item.id, val === true)}
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <TransactionRow
                          row={syntheticRow}
                          wallets={wallets}
                          categories={categories}
                          assets={assets}
                          showDate
                          alwaysShowWallet
                          onOpenEntry={() =>
                            navigate(`/entries/new?planned=${encodeURIComponent(item.id)}`)
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="m-0 px-1 text-xs text-muted-foreground leading-relaxed">
                {t('alloc.confirmRowHint')}
              </p>
            </section>
          </>
        )}
      </div>
    </Screen>
  );
}

import { useEffect, useMemo, useState, type JSX } from 'react';
import { Link } from 'react-router';
import {
  formatMoney,
  reviewCount,
  type AllocPlanView,
  type AssetView,
  type CategoryView,
  type RecurringRuleView,
  type UpcomingItem,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useAllocPlans } from '@cc/web-data-access/allocation';
import {
  useAssets,
  useCategories,
  useWalletDetails,
} from '@cc/web-data-access/personalMoney';
import {
  usePlannedItems,
  useRecurringRules,
  useResumeRule,
  useUpcoming,
  type UpcomingCurrencyTotal,
} from '@cc/web-data-access/recurring';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { Popover, PopoverContent, PopoverTrigger } from '@cc/web-ui/components/ui/popover';
import { Screen } from '../components/Screen';
import { groupAllocTransfers } from '../components/allocation/allocTransferGroups';
import { LoansSection } from '../components/loans/LoansSection';
import {
  draftCurrency,
  draftIcon,
  draftTitle,
  isKnownPlannedKind,
  pausedReasonLabel,
  PlannedItemCard,
  signedMoneyParts,
} from '../components/PlannedItemCard';
import {
  formatDayMonth,
  formatWeekdayDayMonth,
  scheduleInWords,
  type TranslateFn,
} from '../lib/scheduleWords';

function formatUpcomingTotals(totals: UpcomingCurrencyTotal[], t: TranslateFn): string {
  const sorted = [...totals].sort((a, b) => {
    if (a.currency === 'VND' && b.currency !== 'VND') return -1;
    if (b.currency === 'VND' && a.currency !== 'VND') return 1;
    return a.currency.localeCompare(b.currency);
  });

  const parts: string[] = [];
  for (const row of sorted) {
    const hasOut = row.out > 0;
    const hasIn = row.in > 0;
    if (hasOut && hasIn) {
      parts.push(
        t('recurring.upcomingTotalBoth', {
          out: formatMoney(row.out, row.currency),
          in: formatMoney(row.in, row.currency),
        }),
      );
    } else if (hasOut) {
      parts.push(
        t('recurring.upcomingTotalOut', {
          out: formatMoney(row.out, row.currency),
        }),
      );
    } else if (hasIn) {
      parts.push(
        t('recurring.upcomingTotalIn', {
          in: formatMoney(row.in, row.currency),
        }),
      );
    }
  }
  return parts.join(' · ');
}

function groupByDate(items: UpcomingItem[]): Array<{ date: string; items: UpcomingItem[] }> {
  const groups: Array<{ date: string; items: UpcomingItem[] }> = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.date === item.date) {
      last.items.push(item);
    } else {
      groups.push({ date: item.date, items: [item] });
    }
  }
  return groups;
}

function planTriggerMeta(
  plan: AllocPlanView,
  categoriesById: Map<string, CategoryView>,
  walletsById: Map<string, WalletDetailView>,
  rulesById: Map<string, RecurringRuleView>,
  t: TranslateFn,
): string | null {
  if (plan.trigger.dayOfMonth !== null) {
    return t('alloc.triggerDayDesc', { day: String(plan.trigger.dayOfMonth) });
  }
  if (plan.trigger.categoryId && plan.trigger.walletId) {
    const category = categoriesById.get(plan.trigger.categoryId)?.name ?? plan.trigger.categoryId;
    const wallet = walletsById.get(plan.trigger.walletId)?.name ?? plan.trigger.walletId;
    return t('alloc.triggerDesc', { category, wallet });
  }
  if (plan.trigger.ruleId) {
    const rule = rulesById.get(plan.trigger.ruleId);
    return rule?.draft.note || t('recurring.typeIncome');
  }
  return null;
}

const FROM_RECURRING = { from: '/recurring' } as const;

export function RecurringScreen(): JSX.Element {
  const t = useT();
  const rulesQuery = useRecurringRules();
  const plannedQuery = usePlannedItems();
  const plansQuery = useAllocPlans();
  const upcoming = useUpcoming(30);
  const walletsQuery = useWalletDetails();
  const hasInvestmentWallet =
    walletsQuery.data?.wallets.some((w) => w.kind === 'investment') ?? false;
  const hasAssetRef =
    (rulesQuery.data?.rules.some((r) => Boolean(r.draft.assetId)) ?? false) ||
    (plannedQuery.data?.items.some((i) => Boolean(i.draft?.assetId)) ?? false);
  const categoriesQuery = useCategories();
  const assetsQuery = useAssets({ enabled: hasInvestmentWallet || hasAssetRef });
  const resumeRule = useResumeRule();

  const [toast, setToast] = useState<string | null>(null);
  const [resumingId, setResumingId] = useState<string | null>(null);
  const [resumeErrors, setResumeErrors] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const rules = rulesQuery.data?.rules ?? [];
  const plannedItems = plannedQuery.data?.items ?? [];
  const plans = plansQuery.data?.plans ?? [];
  // Check-ins, rule suggestions, paused notices and payday batches need this page's own actions: /inbox can't do them.
  const allocTransferGroups = useMemo(
    () => groupAllocTransfers(plannedItems),
    [plannedItems],
  );
  const otherWaitingItems = useMemo(
    () =>
      plannedItems.filter(
        (item) => isKnownPlannedKind(item.kind) && item.kind !== 'alloc_transfer',
      ),
    [plannedItems],
  );
  // Same rule as the home's review row and /inbox's main list (not-a-payment captures don't count).
  const captureWaitingCount = useMemo(() => reviewCount(plannedItems).captures, [plannedItems]);
  const waitingDisplayCount =
    otherWaitingItems.length + allocTransferGroups.length + captureWaitingCount;

  const rulesById = useMemo(() => {
    const map = new Map<string, RecurringRuleView>();
    for (const r of rules) map.set(r.id, r);
    return map;
  }, [rules]);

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

  const upcomingGroups = useMemo(() => groupByDate(upcoming.items), [upcoming.items]);
  const upcomingTotalLine = useMemo(
    () => formatUpcomingTotals(upcoming.totals, t),
    [upcoming.totals, t],
  );

  const isLoading = rulesQuery.isPending && plannedQuery.isPending;
  const loadError = rulesQuery.error ?? plannedQuery.error;

  const handleResume = async (rule: RecurringRuleView) => {
    setResumingId(rule.id);
    setResumeErrors((prev) => {
      const next = { ...prev };
      delete next[rule.id];
      return next;
    });
    try {
      await resumeRule.mutateAsync(rule.id);
      const name = draftTitle(rule.draft, categoriesById, assetsById, t);
      setToast(t('recurring.toastResumed', { name }));
    } catch (err) {
      setResumeErrors((prev) => ({ ...prev, [rule.id]: err }));
    } finally {
      setResumingId(null);
    }
  };

  return (
    <Screen
      title={t('recurring.title')}
      back="/trips"
      right={
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-testid="recurring-add"
              aria-label={t('recurring.addMenu')}
              title={t('recurring.addMenu')}
              className="size-11 inline-flex items-center justify-center rounded-full text-primary bg-transparent hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0 transition-colors motion-reduce:transition-none cursor-pointer border-0 p-0"
            >
              <Icon name="plus" size={22} />
            </button>
          </PopoverTrigger>
          <PopoverContent
            aria-label={t('recurring.addMenu')}
            align="end"
            side="bottom"
            sideOffset={8}
            className="w-72 p-1.5 gap-1 rounded-2xl"
          >
            <Link
              to="/entries/new?repeat=1"
              data-testid="recurring-add-rule"
              className="min-h-11 rounded-xl flex items-start gap-3 px-3 py-2.5 text-foreground hover:bg-secondary hover:text-secondary-foreground transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="repeat" size={18} className="shrink-0 mt-0.5" />
              <span className="flex flex-col min-w-0">
                <span className="text-sm font-semibold leading-snug">
                  {t('recurring.addNewRule')}
                </span>
                <span className="text-xs text-muted-foreground leading-snug">
                  {t('recurring.addNewRuleHint')}
                </span>
              </span>
            </Link>
            <Link
              to="/allocation/plans?plan=new"
                    state={FROM_RECURRING}
              data-testid="recurring-add-plan"
              className="min-h-11 rounded-xl flex items-start gap-3 px-3 py-2.5 text-foreground hover:bg-secondary hover:text-secondary-foreground transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="pie-chart" size={18} className="shrink-0 mt-0.5" />
              <span className="flex flex-col min-w-0">
                <span className="text-sm font-semibold leading-snug">
                  {t('recurring.addNewPlan')}
                </span>
                <span className="text-xs text-muted-foreground leading-snug">
                  {t('recurring.addNewPlanHint')}
                </span>
              </span>
            </Link>
            <Link
              to="/loans/new"
              data-testid="recurring-add-loan"
              className="min-h-11 rounded-xl flex items-start gap-3 px-3 py-2.5 text-foreground hover:bg-secondary hover:text-secondary-foreground transition-colors no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="house" size={18} className="shrink-0 mt-0.5" />
              <span className="flex flex-col min-w-0">
                <span className="text-sm font-semibold leading-snug">
                  {t('recurring.addNewLoan')}
                </span>
                <span className="text-xs text-muted-foreground leading-snug">
                  {t('recurring.addNewLoanHint')}
                </span>
              </span>
            </Link>
          </PopoverContent>
        </Popover>
      }
    >
      <div className="fsl-recurring flex flex-col gap-5">
        {isLoading ? (
          <SkeletonList rows={3} />
        ) : loadError && rules.length === 0 && waitingDisplayCount === 0 ? (
          <InlineError
            error={loadError}
            onRetry={() => {
              void rulesQuery.refetch();
              void plannedQuery.refetch();
            }}
          />
        ) : (
          <>
            {waitingDisplayCount > 0 && (
              <section
                data-testid="recurring-waiting"
                className="fsl-recurring__waiting flex flex-col gap-2"
              >
                <div className="flex items-baseline justify-between gap-2 px-1">
                  <h2 className="m-0 text-sm font-semibold text-muted-foreground">
                    {t('recurring.waitingHeading', {
                      // Counted like the home's review row (each payday transfer counts), not by rows shown here.
                      count:
                        otherWaitingItems.length +
                        allocTransferGroups.reduce((sum, group) => sum + group.items.length, 0) +
                        captureWaitingCount,
                    })}
                  </h2>
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('recurring.notCountedNote')}
                  </span>
                </div>
                <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                  {captureWaitingCount > 0 && (
                    <Link
                      to="/inbox"
                      data-testid="recurring-open-inbox"
                      className="fsl-recurring__inbox-link flex items-center gap-3 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
                    >
                      <span
                        aria-hidden="true"
                        className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
                      >
                        <Icon name="receipt" size={18} />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-foreground truncate">
                          {t('inbox.openInbox')}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">
                          {t('inbox.captureWaitingCount', { count: captureWaitingCount })}
                        </div>
                      </div>
                      <Icon name="chevronRight" className="text-muted-foreground shrink-0" />
                    </Link>
                  )}
                  {allocTransferGroups.map((group) =>
                    group.items.length === 1 ? (
                      <PlannedItemCard
                        key={group.items[0]!.id}
                        item={group.items[0]!}
                        rule={
                          group.items[0]!.ruleId
                            ? rulesById.get(group.items[0]!.ruleId)
                            : undefined
                        }
                        categoriesById={categoriesById}
                        walletsById={walletsById}
                        assetsById={assetsById}
                        onFeedback={setToast}
                      />
                    ) : (
                      <Link
                        key={group.key}
                        to={`/allocation/confirm/${encodeURIComponent(group.key)}`}
                        data-testid="alloc-confirm-group"
                        className="fsl-recurring__alloc-group flex items-center gap-3 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
                      >
                        <span
                          aria-hidden="true"
                          className="size-9 rounded-full bg-warning-soft text-warning-foreground grid place-items-center shrink-0"
                        >
                          <Icon name="swap" size={18} />
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold text-foreground truncate">
                            {t('alloc.confirmGroupTitle', {
                              date: formatDayMonth(group.dueOn),
                            })}
                          </div>
                          <div className="text-xs text-muted-foreground truncate tabular-nums">
                            {t('alloc.confirmGroupMeta', {
                              count: group.items.length,
                              total: formatMoney(group.total, 'VND'),
                            })}
                          </div>
                        </div>
                        <Icon name="chevronRight" className="text-muted-foreground shrink-0" />
                      </Link>
                    ),
                  )}
                  {otherWaitingItems.map((item) => (
                    <PlannedItemCard
                      key={item.id}
                      item={item}
                      rule={item.ruleId ? rulesById.get(item.ruleId) : undefined}
                      categoriesById={categoriesById}
                      walletsById={walletsById}
                      assetsById={assetsById}
                      onFeedback={setToast}
                    />
                  ))}
                </div>
              </section>
            )}

            <section
              data-testid="recurring-upcoming"
              className="fsl-recurring__upcoming flex flex-col gap-2"
            >
              <div className="flex items-baseline justify-between gap-2 px-1">
                <h2 className="m-0 text-sm font-semibold text-muted-foreground">
                  {t('recurring.upcomingHeading')}
                </h2>
                {upcomingTotalLine && (
                  <span
                    data-testid="recurring-upcoming-total"
                    className="text-xs font-medium text-muted-foreground tabular-nums text-right"
                  >
                    {upcomingTotalLine}
                  </span>
                )}
              </div>
              {upcomingGroups.length === 0 ? (
                <div className="rounded-xl bg-card px-4 py-4 text-sm text-muted-foreground">
                  {t('recurring.upcomingEmpty')}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {upcomingGroups.map((group) => (
                    <div key={group.date} className="flex flex-col gap-1.5">
                      <div className="px-1 text-xs font-semibold text-muted-foreground">
                        {formatWeekdayDayMonth(group.date, t)}
                      </div>
                      <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                        {group.items.map((occ) => {
                          const name = draftTitle(
                            occ.draft,
                            categoriesById,
                            assetsById,
                            t,
                          );
                          const icon = draftIcon(occ.draft, categoriesById);
                          const currency = draftCurrency(occ.draft, walletsById);
                          const money = signedMoneyParts(occ.draft, currency, occ.approximate);
                          const fromWallet = walletsById.get(occ.draft.walletId)?.name ?? '';
                          const toWallet = occ.draft.toWalletId
                            ? walletsById.get(occ.draft.toWalletId)?.name
                            : undefined;
                          const subLine =
                            occ.draft.type === 'transfer' && fromWallet && toWallet
                              ? `${fromWallet} → ${toWallet}`
                              : fromWallet;

                          return (
                            <Link
                              key={`${occ.ruleId}:${occ.date}`}
                              to={`/recurring/${encodeURIComponent(occ.ruleId)}`}
                              className="fsl-recurring__upcoming-row flex items-center gap-3 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
                            >
                              <span
                                aria-hidden="true"
                                className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
                              >
                                <Icon name={icon} size={18} />
                              </span>
                              <div className="flex-1 min-w-0">
                                <div className="text-sm font-semibold text-foreground truncate">
                                  {name}
                                </div>
                                {subLine && (
                                  <div className="text-xs text-muted-foreground truncate">
                                    {subLine}
                                  </div>
                                )}
                              </div>
                              <span
                                className={`text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 ${money.className}`}
                              >
                                {money.text}
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section
              data-testid="recurring-rules"
              className="fsl-recurring__rules flex flex-col gap-2"
            >
              <div className="flex items-baseline justify-between gap-2 px-1">
                <h2 className="m-0 text-sm font-semibold text-muted-foreground">
                  {t('recurring.rulesTitle')}
                </h2>
              </div>
              {rules.length === 0 ? (
                <div className="rounded-xl bg-card px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground">{t('recurring.emptyBody')}</span>
                  <Link
                    to="/entries/new?repeat=1"
                    data-testid="recurring-empty-add"
                    className="inline-flex items-center min-h-11 px-1 text-sm font-semibold text-primary no-underline hover:underline shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                  >
                    {t('recurring.addRule')}
                  </Link>
                </div>
              ) : (
                <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                  {rules.map((rule) => {
                    const name = draftTitle(rule.draft, categoriesById, assetsById, t);
                    const icon = draftIcon(rule.draft, categoriesById);
                    const currency = draftCurrency(rule.draft, walletsById);
                    const money = signedMoneyParts(rule.draft, currency, false);
                    const isPaused = rule.status === 'paused';
                    const scheduleText = scheduleInWords(rule.schedule, t);
                    const activeMeta = rule.askMe
                      ? `${scheduleText} · ${t('recurring.alwaysAsk')}`
                      : rule.nextDueOn
                        ? `${scheduleText} · ${t('recurring.nextDue', { date: formatDayMonth(rule.nextDueOn) })}`
                        : rule.status === 'ended'
                          ? `${scheduleText} · ${t('recurring.ended')}`
                          : scheduleText;
                    const ruleError = resumeErrors[rule.id];

                    return (
                      <div
                        key={rule.id}
                        data-testid={`rule-row-${rule.id}`}
                        className="fsl-recurring__rule flex flex-col"
                      >
                        <div className="flex items-center gap-2 pr-3">
                          <Link
                            to={`/recurring/${encodeURIComponent(rule.id)}`}
                            className="flex-1 min-w-0 flex items-center gap-3 min-h-14 pl-4 pr-1 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
                          >
                            <span
                              aria-hidden="true"
                              className={`size-9 rounded-full grid place-items-center shrink-0 ${
                                isPaused || rule.status === 'ended'
                                  ? 'bg-muted text-muted-foreground'
                                  : 'bg-secondary text-secondary-foreground'
                              }`}
                            >
                              <Icon name={icon} size={18} />
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-semibold text-foreground truncate">
                                {name}
                              </div>
                              {isPaused ? (
                                <div className="text-xs text-warning-foreground leading-snug line-clamp-2">
                                  {t('recurring.rulePausedMeta', {
                                    reason: pausedReasonLabel(rule.pausedReason, t),
                                  })}
                                </div>
                              ) : (
                                <div className="text-xs text-muted-foreground leading-snug line-clamp-2">
                                  {activeMeta}
                                </div>
                              )}
                            </div>
                            {!isPaused && (
                              <span
                                className={`text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 ${money.className}`}
                              >
                                {money.text}
                              </span>
                            )}
                          </Link>
                          {isPaused && (
                            <Button
                              variant="secondary"
                              data-testid={`rule-resume-${rule.id}`}
                              disabled={resumingId === rule.id}
                              loading={resumingId === rule.id}
                              onClick={() => {
                                void handleResume(rule);
                              }}
                              className="min-h-11 px-3 shrink-0"
                            >
                              {t('recurring.resume')}
                            </Button>
                          )}
                          <Link
                            to={`/recurring/${encodeURIComponent(rule.id)}`}
                            aria-label={name}
                            className="text-muted-foreground shrink-0 grid place-items-center size-8 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Icon name="chevronRight" size={16} />
                          </Link>
                        </div>
                        {ruleError !== undefined && (
                          <div className="px-4 pb-3">
                            <InlineError error={ruleError} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section
              data-testid="recurring-plans"
              className="fsl-recurring__plans flex flex-col gap-2"
            >
              <div className="flex items-center gap-2 px-1">
                <h2 className="m-0 text-sm font-semibold text-muted-foreground">
                  {t('recurring.plansTitle')}
                </h2>
                <Pill tone="neutral">{t('recurring.advanced')}</Pill>
              </div>
              {plansQuery.isPending ? (
                <SkeletonList rows={2} />
              ) : plansQuery.error ? (
                <InlineError
                  error={plansQuery.error}
                  onRetry={() => {
                    void plansQuery.refetch();
                  }}
                />
              ) : plans.length === 0 ? (
                <div className="rounded-xl bg-card px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground">
                    {t('recurring.plansEmpty')}
                  </span>
                  <Link
                    to="/allocation/plans?plan=new"
                    state={FROM_RECURRING}
                    data-testid="recurring-plans-create"
                    className="inline-flex items-center min-h-11 px-1 text-sm font-semibold text-primary no-underline hover:underline shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                  >
                    {t('recurring.plansCreate')}
                  </Link>
                </div>
              ) : (
                <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                  {plans.map((plan) => {
                    const meta = planTriggerMeta(
                      plan,
                      categoriesById,
                      walletsById,
                      rulesById,
                      t,
                    );
                    return (
                      <Link
                        key={plan.id}
                        to={`/allocation/plans?plan=${encodeURIComponent(plan.id)}`}
                        state={FROM_RECURRING}
                        data-testid={`recurring-plan-row-${plan.id}`}
                        className="fsl-recurring__plan-row flex items-center gap-3 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
                      >
                        <span
                          aria-hidden="true"
                          className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
                        >
                          <Icon name="pie-chart" size={18} />
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-semibold text-foreground truncate">
                              {plan.name}
                            </span>
                            {plan.isCurrent && (
                              <Pill tone="accent" className="shrink-0">
                                {t('alloc.inUse')}
                              </Pill>
                            )}
                          </div>
                          {meta && (
                            <div className="text-xs text-muted-foreground truncate">
                              {meta}
                            </div>
                          )}
                        </div>
                        <Icon
                          name="chevronRight"
                          size={16}
                          className="text-muted-foreground shrink-0"
                        />
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            <div data-testid="recurring-loans" className="fsl-recurring__loans">
              <LoansSection title={t('recurring.loansTitle')} alwaysShowTitle />
            </div>
          </>
        )}
      </div>
      {toast && <Snackbar message={toast} />}
    </Screen>
  );
}

import { useEffect, useId, useMemo, useRef, useState, type JSX } from 'react';
import { Link } from 'react-router';
import {
  formatMoney,
  nextDueDate,
  occurrencesBetween,
  parseMoney,
  yearlyFundNeed,
  type AllocWalletFundView,
  type CurrencyCode,
  type ReportQuery,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { currentMonthLocal, todayLocal } from '@cc/web-util/localDate';
import {
  useAllocPlans,
  useAllocWallets,
  useSaveAllocWallet,
} from '@cc/web-data-access/allocation';
import { useLoans } from '@cc/web-data-access/contractLoans';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { useRecurringRules } from '@cc/web-data-access/recurring';
import { usePersonalReport } from '@cc/web-data-access/reports';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@cc/web-ui/components/ui/tabs';

export interface WalletAllocSectionProps {
  walletId: string;
}

const DEFAULT_DUE_MMDD = '12-20';

function estimateMonthlyPaydaysLeft(today: string, dueDate: string): number {
  const [ty, tm, td] = today.split('-').map(Number);
  const [dy, dm, dd] = dueDate.split('-').map(Number);
  const months = ((dy ?? 1970) - (ty ?? 1970)) * 12 + ((dm ?? 1) - (tm ?? 1));
  return Math.max(1, months + ((dd ?? 1) >= (td ?? 1) ? 1 : 0));
}

function formatMmddDisplay(mmdd: string): string {
  const [mm, dd] = mmdd.split('-').map(Number);
  return `${dd ?? 20}/${mm ?? 12}`;
}

export function WalletAllocSection({ walletId }: WalletAllocSectionProps): JSX.Element {
  const t = useT();
  const isFundId = useId();
  const targetId = useId();
  const priorityId = useId();
  const today = todayLocal();

  const allocWalletsQuery = useAllocWallets();
  const plansQuery = useAllocPlans();
  const walletsQuery = useWalletDetails();
  const rulesQuery = useRecurringRules();
  const loansQuery = useLoans();
  const saveAllocWallet = useSaveAllocWallet();

  const linkedLoan = useMemo(
    () =>
      (loansQuery.data?.loans ?? []).find(
        (l) =>
          l.fundWalletId === walletId &&
          l.paidBy === 'owner' &&
          !l.archivedAt &&
          !l.state.paidOff,
      ) ?? null,
    [loansQuery.data?.loans, walletId],
  );

  const existingAlloc = useMemo(
    () => (allocWalletsQuery.data?.wallets ?? []).find((w) => w.walletId === walletId) ?? null,
    [allocWalletsQuery.data?.wallets, walletId],
  );
  const wallet = useMemo(
    () => (walletsQuery.data?.wallets ?? []).find((w) => w.id === walletId) ?? null,
    [walletsQuery.data?.wallets, walletId],
  );
  const currentPlan = useMemo(() => {
    const list = plansQuery.data?.plans ?? [];
    return list.find((p) => p.isCurrent) ?? list[0] ?? null;
  }, [plansQuery.data?.plans]);

  const [isFund, setIsFund] = useState(false);
  const [targetText, setTargetText] = useState('');
  const [hasYearlyDue, setHasYearlyDue] = useState(false);
  const [dueMmdd, setDueMmdd] = useState(DEFAULT_DUE_MMDD);
  const [priority, setPriority] = useState(false);
  const [dueSheetOpen, setDueSheetOpen] = useState(false);

  const hydratedRef = useRef<string | null>(null);

  useEffect(() => {
    if (hydratedRef.current === walletId) return;
    if (allocWalletsQuery.isPending && !existingAlloc) return;
    hydratedRef.current = walletId;

    if (existingAlloc?.fund) {
      setIsFund(true);
      setTargetText(String(existingAlloc.fund.target));
      setHasYearlyDue(existingAlloc.fund.dueMmdd !== null);
      setDueMmdd(existingAlloc.fund.dueMmdd ?? DEFAULT_DUE_MMDD);
      setPriority(existingAlloc.fund.priority);
    } else {
      setIsFund(false);
      setTargetText('');
      setHasYearlyDue(false);
      setDueMmdd(DEFAULT_DUE_MMDD);
      setPriority(false);
    }
  }, [walletId, allocWalletsQuery.isPending, existingAlloc]);

  const reportQuery = useMemo<ReportQuery>(
    () => ({
      mode: 'month',
      month: currentMonthLocal(),
      includeGroups: true,
    }),
    [],
  );

  const monthlyReport = usePersonalReport(reportQuery, {
    enabled: isFund && !hasYearlyDue,
    retryOnFallback: false,
    skipWalletsIfCached: true,
  });

  const targetCurrency: CurrencyCode =
    existingAlloc?.fund?.targetCurrency ?? wallet?.currency ?? 'VND';
  const roundStep = currentPlan?.roundStep ?? 10_000;

  const parsedTarget = useMemo(() => {
    const trimmed = targetText.trim();
    if (!trimmed) return null;
    const parsed = parseMoney(trimmed, targetCurrency);
    if (parsed === null || parsed <= 0) return null;
    return parsed;
  }, [targetText, targetCurrency]);

  const avgMonthlySpending = useMemo(() => {
    const r = monthlyReport.data;
    if (!r) return 0;
    if (r.baseline3m && r.baseline3m.previousSpent > 0) return r.baseline3m.previousSpent;
    if (r.previousDelta && r.previousDelta.previousSpent > 0) return r.previousDelta.previousSpent;
    return r.totals.spent > 0 ? r.totals.spent : 0;
  }, [monthlyReport.data]);

  const sixMonthsOffer = useMemo(() => {
    if (avgMonthlySpending <= 0) return 0;
    const raw = avgMonthlySpending * 6;
    const step = Math.max(1, roundStep);
    return Math.round(raw / step) * step;
  }, [avgMonthlySpending, roundStep]);

  const triggerRule = useMemo(() => {
    const ruleId = currentPlan?.trigger.ruleId;
    if (!ruleId) return null;
    return (
      (rulesQuery.data?.rules ?? []).find((r) => r.id === ruleId && r.status === 'active') ?? null
    );
  }, [currentPlan?.trigger.ruleId, rulesQuery.data?.rules]);

  const yearlyLine = useMemo(() => {
    if (!isFund || !hasYearlyDue || parsedTarget === null) return null;
    const dueDate = nextDueDate(dueMmdd, today);
    const paydaysLeft = triggerRule
      ? Math.max(1, occurrencesBetween(triggerRule.schedule, today, dueDate).length)
      : estimateMonthlyPaydaysLeft(today, dueDate);
    const saved = Math.max(
      0,
      wallet?.vndValue ?? (wallet?.currency === 'VND' ? wallet.balance : 0),
    );
    const need = yearlyFundNeed({
      target: parsedTarget,
      saved,
      dueMmdd,
      today,
      paydaysLeft,
      step: roundStep,
    });
    return t('alloc.fundPaydayLine', {
      saved: formatMoney(saved, 'VND'),
      count: String(paydaysLeft),
      need: formatMoney(need, 'VND'),
    });
  }, [isFund, hasYearlyDue, parsedTarget, dueMmdd, today, triggerRule, wallet, roundStep, t]);

  const persist = (next: {
    isFund: boolean;
    target: number | null;
    hasYearlyDue: boolean;
    dueMmdd: string;
    priority: boolean;
  }) => {
    let fund: AllocWalletFundView | null = null;
    if (next.isFund) {
      if (next.target === null || next.target <= 0) return;
      fund = {
        target: next.target,
        targetCurrency,
        dueMmdd: next.hasYearlyDue ? next.dueMmdd : null,
        priority: next.hasYearlyDue ? false : next.priority,
      };
    }
    saveAllocWallet.mutate({
      walletId,
      fund,
    });
  };

  const handleToggleFund = (checked: boolean) => {
    setIsFund(checked);
    if (!checked) {
      persist({
        isFund: false,
        target: null,
        hasYearlyDue: false,
        dueMmdd,
        priority: false,
      });
    } else if (parsedTarget !== null && parsedTarget > 0) {
      persist({
        isFund: true,
        target: parsedTarget,
        hasYearlyDue,
        dueMmdd,
        priority,
      });
    }
  };

  const handleDueModeChange = (mode: string) => {
    const yearly = mode === 'yearly';
    setHasYearlyDue(yearly);
    persist({
      isFund,
      target: parsedTarget,
      hasYearlyDue: yearly,
      dueMmdd,
      priority: yearly ? false : priority,
    });
  };

  const handleTogglePriority = (checked: boolean) => {
    setPriority(checked);
    persist({
      isFund,
      target: parsedTarget,
      hasYearlyDue: false,
      dueMmdd,
      priority: checked,
    });
  };

  const handleApplySixMonths = () => {
    if (sixMonthsOffer <= 0) return;
    setTargetText(String(sixMonthsOffer));
    persist({
      isFund: true,
      target: sixMonthsOffer,
      hasYearlyDue: false,
      dueMmdd,
      priority,
    });
  };

  const [dueMonth, dueDay] = useMemo(() => {
    const [m, d] = dueMmdd.split('-').map(Number);
    return [m ?? 12, d ?? 20];
  }, [dueMmdd]);

  const handleDueChange = (nextMonth: number, nextDay: number) => {
    const maxDay = new Date(Date.UTC(2024, nextMonth, 0)).getUTCDate();
    const clampedDay = Math.min(nextDay, maxDay);
    const nextMmdd = `${String(nextMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
    setDueMmdd(nextMmdd);
    persist({
      isFund,
      target: parsedTarget,
      hasYearlyDue: true,
      dueMmdd: nextMmdd,
      priority: false,
    });
  };

  if (linkedLoan) {
    return (
      <div data-testid="wallet-alloc-section" className="mt-4 flex flex-col gap-3">
        <div className="px-1 text-sm font-semibold text-muted-foreground">
          {t('alloc.walletSectionTitle')}
        </div>
        <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
          <div
            data-testid="wallet-alloc-loan-target"
            className="px-3.5 py-3 flex items-center justify-between gap-3 min-h-12"
          >
            <span className="text-sm text-muted-foreground">{t('alloc.fundTargetLabel')}</span>
            <span className="text-sm font-semibold text-foreground">
              {t('alloc.fundTargetFromLoan')}
            </span>
          </div>
          <Link
            to={`/loans/funds/${encodeURIComponent(walletId)}`}
            data-testid="wallet-alloc-loan-link"
            className="px-3.5 py-3 flex items-center justify-between gap-3 min-h-12 text-foreground no-underline hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="text-sm font-semibold truncate">{linkedLoan.name}</span>
            <span className="inline-flex items-center gap-1 text-sm font-semibold text-primary shrink-0">
              <span>{t('alloc.fundOpenLoanFund')}</span>
              <Icon name="chevronRight" size={16} />
            </span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="wallet-alloc-section" className="mt-4 flex flex-col gap-3">
      <div className="px-1 text-sm font-semibold text-muted-foreground">
        {t('alloc.walletSectionTitle')}
      </div>

      {/* Is a fund */}
      <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
        <div className="px-3.5 py-3 flex items-center justify-between gap-3 min-h-12">
          <Label htmlFor={isFundId} className="text-sm font-semibold text-foreground cursor-pointer">
            {t('alloc.walletIsFundLabel')}
          </Label>
          <Switch
            id={isFundId}
            data-testid="wallet-alloc-is-fund"
            checked={isFund}
            onCheckedChange={handleToggleFund}
          />
        </div>
      </div>

      {/* Fund configuration block */}
      {isFund && (
        <div
          data-testid="wallet-alloc-fund-block"
          className="rounded-xl border border-border bg-card p-3.5 flex flex-col gap-3"
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={targetId}>{t('alloc.fundTargetLabel')}</Label>
            <Input
              id={targetId}
              data-testid="wallet-alloc-target"
              type="text"
              inputMode="decimal"
              value={targetText}
              onChange={(e) => setTargetText(e.target.value)}
              onBlur={() =>
                persist({
                  isFund: true,
                  target: parsedTarget,
                  hasYearlyDue,
                  dueMmdd,
                  priority,
                })
              }
              className="text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
            />
            {parsedTarget !== null && (
              <div className="text-xs font-semibold tabular-nums text-muted-foreground text-right">
                {formatMoney(parsedTarget, targetCurrency)}
              </div>
            )}
            <p className="m-0 text-xs text-muted-foreground leading-relaxed">
              {t('alloc.fundTargetHint')}
            </p>
          </div>

          <Tabs
            value={hasYearlyDue ? 'yearly' : 'none'}
            onValueChange={handleDueModeChange}
            className="w-full"
          >
            <TabsList
              data-testid="wallet-alloc-due-tabs"
              className="grid w-full grid-cols-2 group-data-horizontal/tabs:h-auto min-h-11 p-1"
            >
              <TabsTrigger
                value="none"
                data-testid="wallet-alloc-due-none"
                className="min-h-11 text-sm"
              >
                {t('alloc.fundNoDue')}
              </TabsTrigger>
              <TabsTrigger
                value="yearly"
                data-testid="wallet-alloc-due-yearly"
                className="min-h-11 text-sm"
              >
                {t('alloc.fundYearlyDue')}
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {!hasYearlyDue ? (
            <>
              {sixMonthsOffer > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  block
                  data-testid="wallet-alloc-six-months"
                  onClick={handleApplySixMonths}
                  className="tabular-nums"
                >
                  {`${t('alloc.emergencySixMonths')} · ${formatMoney(sixMonthsOffer, 'VND')}`}
                </Button>
              )}

              <div className="flex items-center justify-between gap-3 min-h-11">
                <Label
                  htmlFor={priorityId}
                  className="text-sm font-medium text-foreground cursor-pointer"
                >
                  {t('alloc.fundPriorityLabel')}
                </Label>
                <Switch
                  id={priorityId}
                  data-testid="wallet-alloc-priority"
                  checked={priority}
                  onCheckedChange={handleTogglePriority}
                />
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="wallet-alloc-due-row"
                onClick={() => setDueSheetOpen(true)}
                className="flex items-center justify-between gap-3 w-full min-h-11 px-1 text-left bg-transparent border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
              >
                <span className="text-sm text-muted-foreground">
                  {t('alloc.fundDueRangeLabel')}
                </span>
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-foreground tabular-nums">
                  <span>{t('alloc.fundDueYearly', { date: formatMmddDisplay(dueMmdd) })}</span>
                  <Icon name="chevronRight" size={16} className="text-muted-foreground" />
                </span>
              </button>

              {yearlyLine && (
                <div
                  data-testid="wallet-alloc-payday-line"
                  className="rounded-xl bg-background px-3 py-2.5 text-xs text-foreground leading-relaxed tabular-nums"
                >
                  {yearlyLine}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {saveAllocWallet.error && <InlineError error={saveAllocWallet.error} />}

      {/* Yearly due date picker sheet */}
      <Sheet
        open={dueSheetOpen}
        onClose={() => setDueSheetOpen(false)}
        title={t('alloc.fundDueRangeLabel')}
      >
        <div data-testid="wallet-alloc-due-sheet" className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wallet-alloc-due-day">{t('recurring.unitCapDay')}</Label>
              <NativeSelect
                id="wallet-alloc-due-day"
                data-testid="wallet-alloc-due-day"
                value={String(dueDay)}
                onChange={(e) => handleDueChange(dueMonth, Number(e.target.value))}
              >
                {Array.from(
                  { length: new Date(Date.UTC(2024, dueMonth, 0)).getUTCDate() },
                  (_, i) => i + 1,
                ).map((d) => (
                  <NativeSelectOption key={d} value={String(d)}>
                    {String(d)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wallet-alloc-due-month">{t('recurring.unitCapMonth')}</Label>
              <NativeSelect
                id="wallet-alloc-due-month"
                data-testid="wallet-alloc-due-month"
                value={String(dueMonth)}
                onChange={(e) => handleDueChange(Number(e.target.value), dueDay)}
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <NativeSelectOption key={m} value={String(m)}>
                    {String(m)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          </div>
          <Button type="button" variant="primary" block onClick={() => setDueSheetOpen(false)}>
            {t('recurring.done')}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

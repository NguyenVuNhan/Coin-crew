import { useEffect, useMemo, useState, type JSX, type KeyboardEvent } from 'react';
import {
  formatMoney,
  parseVnd,
  planLoanMonthly,
  vnDate,
  type AlreadySaved,
  type ContractLoanBase,
  type PlannerLoan,
  type PlannerMode,
  type PlannerResult,
  type PlannerSetting,
} from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import {
  useLoanPlanner,
  useLoans,
  useSaveLoanPlanner,
} from '@cc/web-data-access/contractLoans';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Screen } from '../components/Screen';
import { formatLoanMonthYear } from '../components/loans/LoansSection';
import {
  formatCompactVnd,
  formatLoanRatePct,
  formatVndDots,
} from '../components/loans/loanRates';
import { LoanQuickCalcSheet } from '../components/loans/LoanQuickCalcSheet';
import { SegmentedRadioGroup } from '../components/loans/SegmentedRadioGroup';

function formatFullDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

function toPlannerLoan(loan: ContractLoanBase, saved: AlreadySaved | null): PlannerLoan {
  return {
    id: loan.id,
    name: loan.name,
    terms: {
      principal: loan.principal,
      startDate: loan.startDate,
      endDate: loan.endDate,
      interest: loan.interest,
      principalMode: loan.principalMode,
      graceEnd: loan.graceEnd,
      shortenOnPrepay: loan.shortenOnPrepay,
      dayCount: loan.dayCount,
      rates: loan.rates,
      fees: loan.fees,
      feeFreePerYear: loan.feeFreePerYear,
      minPrepay: loan.minPrepay,
    },
    state: loan.state,
    alreadySaved: saved,
  };
}

export function LoanPlannerScreen(): JSX.Element {
  const t = useT();
  const [lang] = useLang();

  const plannerQuery = useLoanPlanner();
  const loansQuery = useLoans();
  const savePlanner = useSaveLoanPlanner();

  const planner = plannerQuery.data;

  const [mode, setMode] = useState<PlannerMode>('fixed');
  const [amountText, setAmountText] = useState('');
  const [percentText, setPercentText] = useState('');
  const [alreadySavedText, setAlreadySavedText] = useState<Record<string, string>>({});
  const [dirtySetting, setDirtySetting] = useState(false);
  const [dirtySaved, setDirtySaved] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [quickCalcOpen, setQuickCalcOpen] = useState(false);

  useEffect(() => {
    if (!planner) return;
    if (!hydrated || !dirtySetting) {
      const nextMode: PlannerMode = planner.setting?.mode ?? 'fixed';
      setMode(nextMode);
      setAmountText(
        planner.setting && planner.setting.amount > 0
          ? formatVndDots(planner.setting.amount)
          : '',
      );
      setPercentText(
        planner.setting && planner.setting.percent > 0 ? String(planner.setting.percent) : '',
      );
    }
    if (!hydrated || !dirtySaved) {
      const nextSaved: Record<string, string> = {};
      for (const [loanId, entry] of Object.entries(planner.alreadySaved)) {
        if (entry.amount > 0) {
          nextSaved[loanId] = formatVndDots(entry.amount);
        }
      }
      setAlreadySavedText(nextSaved);
    }
    if (!hydrated) setHydrated(true);
  }, [planner, hydrated, dirtySetting, dirtySaved]);

  const activeOwnerLoans = useMemo(
    () =>
      (loansQuery.data?.loans ?? []).filter(
        (l) => l.paidBy === 'owner' && !l.archivedAt && !l.state.paidOff,
      ),
    [loansQuery.data?.loans],
  );

  const loanNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of planner?.loans ?? []) {
      map.set(l.id, l.name);
    }
    for (const l of activeOwnerLoans) {
      if (!map.has(l.id)) map.set(l.id, l.name);
    }
    return map;
  }, [planner?.loans, activeOwnerLoans]);

  const parsedAmount = useMemo(() => {
    const trimmed = amountText.trim();
    if (!trimmed) return 0;
    const n = parseVnd(trimmed);
    return n !== null && n >= 0 ? n : null;
  }, [amountText]);

  const parsedPercent = useMemo(() => {
    const trimmed = percentText.trim();
    if (!trimmed) return 0;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 0 || n > 100) return null;
    return n;
  }, [percentText]);

  const liveSetting: PlannerSetting | null = useMemo(() => {
    if (mode === 'fixed') {
      if (parsedAmount === null) return null;
      return { mode: 'fixed', amount: parsedAmount, percent: parsedPercent ?? 0 };
    }
    if (parsedPercent === null) return null;
    return { mode: 'percent', amount: parsedAmount ?? 0, percent: parsedPercent };
  }, [mode, parsedAmount, parsedPercent]);

  const displayResult: PlannerResult | null = useMemo(() => {
    if (!planner) return null;
    const isDirty = dirtySetting || dirtySaved;
    if (!isDirty) return planner.result;
    if (!liveSetting || activeOwnerLoans.length === 0) return planner.result;

    const hasInput =
      liveSetting.mode === 'fixed' ? liveSetting.amount > 0 : liveSetting.percent > 0;
    if (!hasInput) return null;

    const today = vnDate(new Date());
    const forDateByLoan = new Map<string, string>();
    for (const lm of planner.result?.loans ?? []) {
      forDateByLoan.set(lm.loanId, lm.forDate);
    }

    const plannerLoans: PlannerLoan[] = activeOwnerLoans.map((loan) => {
      const raw = alreadySavedText[loan.id]?.trim() ?? '';
      const serverEntry = planner.alreadySaved[loan.id] ?? null;
      let saved: AlreadySaved | null = serverEntry;
      if (dirtySaved) {
        const parsed = raw === '' ? 0 : parseVnd(raw);
        const forDate =
          forDateByLoan.get(loan.id) ??
          serverEntry?.forDate ??
          loan.state.nextInterestDate ??
          '';
        if (parsed !== null && parsed > 0 && forDate) {
          saved = { amount: parsed, forDate };
        } else if (parsed === 0) {
          saved = null;
        }
      }
      return toPlannerLoan(loan, saved);
    });

    return planLoanMonthly({
      loans: plannerLoans,
      today,
      paydayDay: planner.paydayDay,
      setting: liveSetting,
      income: planner.incomeEstimate.amount,
    });
  }, [planner, dirtySetting, dirtySaved, liveSetting, activeOwnerLoans, alreadySavedText]);

  const commitSetting = () => {
    if (!planner || !liveSetting || savePlanner.isPending) return;
    if (liveSetting.mode === 'fixed') {
      if (parsedAmount === null) return;
      const unchanged =
        planner.setting?.mode === 'fixed' && planner.setting.amount === parsedAmount;
      if (unchanged) {
        setDirtySetting(false);
        return;
      }
      savePlanner.mutate(
        { mode: 'fixed', amount: parsedAmount },
        {
          onSuccess: () => setDirtySetting(false),
        },
      );
    } else {
      if (parsedPercent === null) return;
      const unchanged =
        planner.setting?.mode === 'percent' && planner.setting.percent === parsedPercent;
      if (unchanged) {
        setDirtySetting(false);
        return;
      }
      savePlanner.mutate(
        { mode: 'percent', percent: parsedPercent },
        {
          onSuccess: () => setDirtySetting(false),
        },
      );
    }
  };

  const commitAlreadySaved = (loanId: string, forDate: string) => {
    if (!planner || savePlanner.isPending) return;
    const raw = (alreadySavedText[loanId] ?? '').trim();
    const parsed = raw === '' ? 0 : parseVnd(raw);
    if (parsed === null || parsed < 0) return;

    const existing = planner.alreadySaved[loanId];
    const existingAmt = existing && existing.forDate === forDate ? existing.amount : 0;
    if (parsed === existingAmt) {
      setDirtySaved(false);
      return;
    }

    savePlanner.mutate(
      {
        alreadySaved: {
          [loanId]: parsed > 0 ? { amount: parsed, forDate } : null,
        },
      },
      {
        onSuccess: () => setDirtySaved(false),
      },
    );
  };

  const handleEnterKey = (onCommit: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onCommit();
    }
  };

  const firstLoan = planner?.loans[0] ?? null;
  const backHref = firstLoan ? `/loans/${encodeURIComponent(firstLoan.id)}` : '/allocation/plans';

  if (plannerQuery.isPending) {
    return (
      <Screen title={t('loans.planner.title')} back={backHref}>
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (plannerQuery.error || !planner) {
    return (
      <Screen title={t('loans.planner.title')} back={backHref}>
        <InlineError error={plannerQuery.error} onRetry={plannerQuery.refetch} />
      </Screen>
    );
  }

  const multipleLoans = planner.loans.length > 1;
  const primaryRateMicro = planner.loans[0]?.rateMicro ?? 0;
  const estimatedFromPct = Math.round(
    (planner.incomeEstimate.amount * (parsedPercent ?? 0)) / 100,
  );

  // Track which bill index is the first bill for each loan
  const seenBillLoans = new Set<string>();

  return (
    <Screen title={t('loans.planner.title')} back={backHref}>
      <div className="flex flex-col gap-4 w-full pb-6">
        {planner.loans.length === 0 ? (
          <EmptyState title={t('loans.planner.noActiveLoans')} />
        ) : (
          <>
            {/* Card 1: Monthly loan budget */}
            <div className="rounded-xl bg-card p-4 flex flex-col gap-3">
              <span
                id="planner-budget-label"
                className="text-sm font-medium text-muted-foreground"
              >
                {t('loans.planner.monthlyBudget')}
              </span>

              <SegmentedRadioGroup
                ariaLabelledBy="planner-budget-label"
                testId="planner-mode-group"
                value={mode}
                onChange={(nextMode) => {
                  setMode(nextMode);
                  setDirtySetting(true);
                }}
                options={[
                  { value: 'fixed', label: t('loans.planner.modeFixed') },
                  { value: 'percent', label: t('loans.planner.modePercent') },
                ]}
              />

              {mode === 'fixed' ? (
                <div className="relative flex items-center">
                  <Input
                    id="planner-amount-input"
                    data-testid="planner-amount-input"
                    aria-label={t('loans.planner.monthlyBudget')}
                    type="text"
                    inputMode="numeric"
                    placeholder="35.000.000"
                    value={amountText}
                    onChange={(e) => {
                      setAmountText(e.target.value);
                      setDirtySetting(true);
                    }}
                    onBlur={commitSetting}
                    onKeyDown={handleEnterKey(commitSetting)}
                    className="text-base font-semibold tabular-nums text-right min-h-12 pr-8 rounded-xl"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 text-base font-semibold text-muted-foreground"
                  >
                    ₫
                  </span>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="relative flex items-center">
                    <Input
                      id="planner-percent-input"
                      data-testid="planner-percent-input"
                      aria-label={t('loans.planner.modePercent')}
                      type="text"
                      inputMode="numeric"
                      placeholder="60"
                      value={percentText}
                      onChange={(e) => {
                        setPercentText(e.target.value);
                        setDirtySetting(true);
                      }}
                      onBlur={commitSetting}
                      onKeyDown={handleEnterKey(commitSetting)}
                      className="text-base font-semibold tabular-nums text-right min-h-12 pr-8 rounded-xl"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 text-base font-semibold text-muted-foreground"
                    >
                      %
                    </span>
                  </div>
                  <p
                    data-testid="planner-income-line"
                    className="m-0 text-xs text-muted-foreground tabular-nums"
                  >
                    {t('loans.planner.incomeLine', {
                      income: formatMoney(planner.incomeEstimate.amount, 'VND'),
                      percent: String(parsedPercent ?? 0),
                      amount: formatMoney(estimatedFromPct, 'VND'),
                    })}
                  </p>
                </div>
              )}

              <p className="m-0 text-xs text-subtle-foreground">
                {t('loans.planner.budgetHint')}
              </p>

              {savePlanner.error && <InlineError error={savePlanner.error} />}
            </div>

            {displayResult && displayResult.loans.length > 0 && (
              <>
                {/* Warnings */}
                {displayResult.interestShort > 0 && (
                  <div
                    role="status"
                    data-testid="planner-short-interest"
                    className="rounded-xl bg-warning-soft text-warning-foreground border border-warning-border px-4 py-3 text-sm font-medium tabular-nums"
                  >
                    {t('loans.planner.shortInterest', {
                      amount: formatMoney(displayResult.interestShort, 'VND'),
                    })}
                  </div>
                )}

                {displayResult.interestShort === 0 && displayResult.requiredShort > 0 && (
                  <div
                    role="status"
                    data-testid="planner-short-required"
                    className="rounded-xl bg-warning-soft text-warning-foreground border border-warning-border px-4 py-3 text-sm font-medium tabular-nums"
                  >
                    {t('loans.planner.shortRequiredPrincipal', {
                      amount: formatMoney(displayResult.requiredShort, 'VND'),
                    })}
                  </div>
                )}

                {/* Section 2: This month's split */}
                <section className="flex flex-col gap-2">
                  <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
                    {t('loans.planner.thisMonthSplit')}
                  </h2>
                  <div className="rounded-xl bg-card p-4 flex flex-col gap-3">
                    {displayResult.loans.map((lm, idx) => {
                      const loanName = loanNameById.get(lm.loanId) ?? '';
                      const savedInputId = `planner-already-saved-${lm.loanId}`;
                      return (
                        <div
                          key={lm.loanId}
                          className={
                            idx > 0
                              ? 'flex flex-col gap-3 pt-3 border-t border-border'
                              : 'flex flex-col gap-3'
                          }
                        >
                          <div className="flex items-baseline justify-between gap-3 text-sm">
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground">
                                {multipleLoans && loanName
                                  ? `${t('loans.planner.saveInterest')} · ${loanName}`
                                  : t('loans.planner.saveInterest')}
                              </div>
                              <div className="text-xs text-subtle-foreground tabular-nums">
                                {t('loans.planner.forBill', {
                                  date: formatFullDate(lm.forDate),
                                  amount: formatMoney(lm.billEstimate, 'VND'),
                                })}
                              </div>
                            </div>
                            <span
                              data-testid={`planner-interest-saving-${lm.loanId}`}
                              className="font-semibold text-foreground tabular-nums shrink-0"
                            >
                              {formatMoney(lm.interestSaving, 'VND')}
                            </span>
                          </div>

                          <div className="rounded-xl bg-secondary text-secondary-foreground px-3 py-2.5 text-xs leading-relaxed tabular-nums">
                            {t('loans.planner.depositHint', {
                              date: formatFullDate(lm.forDate),
                              example: formatFullDate(lm.depositBefore),
                            })}
                          </div>

                          <div className="flex items-center justify-between gap-3">
                            <Label
                              htmlFor={savedInputId}
                              className="text-xs font-medium text-muted-foreground shrink-0"
                            >
                              {t('loans.planner.alreadySaved')}
                            </Label>
                            <div className="relative flex items-center w-40">
                              <Input
                                id={savedInputId}
                                data-testid={savedInputId}
                                type="text"
                                inputMode="numeric"
                                placeholder="0"
                                value={alreadySavedText[lm.loanId] ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setAlreadySavedText((prev) => ({ ...prev, [lm.loanId]: val }));
                                  setDirtySaved(true);
                                }}
                                onBlur={() => commitAlreadySaved(lm.loanId, lm.forDate)}
                                onKeyDown={handleEnterKey(() =>
                                  commitAlreadySaved(lm.loanId, lm.forDate),
                                )}
                                className="text-base font-semibold tabular-nums text-right min-h-11 pr-7 rounded-xl"
                              />
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute right-2.5 text-sm font-semibold text-muted-foreground"
                              >
                                ₫
                              </span>
                            </div>
                          </div>

                          <div className="flex items-baseline justify-between gap-3 pt-2.5 border-t border-border text-sm">
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground">
                                {multipleLoans && loanName
                                  ? `${t('loans.planner.payPrincipal')} · ${loanName}`
                                  : t('loans.planner.payPrincipal')}
                              </div>
                              <div className="text-xs text-subtle-foreground">
                                {t('loans.planner.principalRest')}
                              </div>
                            </div>
                            <span
                              data-testid={`planner-principal-${lm.loanId}`}
                              className="font-semibold text-foreground tabular-nums shrink-0"
                            >
                              {formatMoney(lm.principal, 'VND')}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Card 3: Projected payoff */}
                <div className="rounded-xl bg-card p-4 flex flex-col gap-1">
                  <span className="text-sm font-medium text-muted-foreground">
                    {t('loans.planner.projectedEnd')}
                  </span>

                  {displayResult.endDate ? (
                    <>
                      <div
                        data-testid="planner-projected-end"
                        className="text-xl font-bold text-foreground tabular-nums"
                      >
                        {formatLoanMonthYear(displayResult.endDate)}
                      </div>
                      <p className="m-0 text-xs text-subtle-foreground tabular-nums">
                        {t('loans.planner.projectedEndSub', {
                          rate: formatLoanRatePct(primaryRateMicro, lang),
                        })}
                      </p>
                    </>
                  ) : (
                    <div className="text-xl font-bold text-muted-foreground tabular-nums">—</div>
                  )}

                  <div className="divide-y divide-border text-sm mt-2">
                    <div className="flex items-baseline justify-between gap-2 py-2.5">
                      <span className="text-muted-foreground">{t('loans.planner.byContract')}</span>
                      <span
                        data-testid="planner-contract-end"
                        className="text-foreground tabular-nums"
                      >
                        {formatLoanMonthYear(displayResult.contractEndDate)}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 py-2.5 last:pb-0">
                      <span className="text-muted-foreground">
                        {t('loans.planner.totalRemainingInterest')}
                      </span>
                      <span
                        className="text-foreground tabular-nums text-right"
                        aria-label={`${formatMoney(displayResult.totalInterest, 'VND')} (${formatMoney(displayResult.contractTotalInterest, 'VND')})`}
                      >
                        {formatCompactVnd(displayResult.totalInterest, lang)}{' '}
                        <span className="text-xs text-subtle-foreground">
                          {t('loans.planner.contractInterestSub', {
                            amount: formatCompactVnd(displayResult.contractTotalInterest, lang),
                          })}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Section 4: Upcoming interest bills */}
                {displayResult.bills.length > 0 && (
                  <section className="flex flex-col gap-2">
                    <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
                      {t('loans.planner.upcomingInterest')}
                    </h2>
                    <div
                      data-testid="planner-upcoming-bills"
                      className="rounded-xl bg-card divide-y divide-border overflow-hidden"
                    >
                      {displayResult.bills.map((bill, idx) => {
                        const isFirstForLoan = !seenBillLoans.has(bill.loanId);
                        seenBillLoans.add(bill.loanId);
                        const loanName = loanNameById.get(bill.loanId) ?? '';
                        return (
                          <div
                            key={`${bill.loanId}-${bill.date}-${idx}`}
                            className="flex items-baseline justify-between gap-3 px-4 py-3 text-sm"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground tabular-nums">
                                {multipleLoans && loanName
                                  ? `${formatFullDate(bill.date)} · ${loanName}`
                                  : formatFullDate(bill.date)}
                              </div>
                              <div className="text-xs text-subtle-foreground">
                                {isFirstForLoan
                                  ? t('loans.planner.billFirstSub')
                                  : t('loans.planner.billPlannedSub')}
                              </div>
                            </div>
                            <span className="font-semibold text-foreground tabular-nums shrink-0">
                              {`≈ ${formatMoney(bill.estimate, 'VND')}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </>
            )}

            {/* Card 5: Quick calculator */}
            <button
              type="button"
              data-testid="planner-open-quick-calc"
              onClick={() => setQuickCalcOpen(true)}
              className="rounded-xl bg-card p-4 w-full text-left border-0 cursor-pointer hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring flex flex-col gap-1"
            >
              <div className="flex items-center justify-between gap-2 text-sm font-semibold text-primary">
                <span>{t('loans.planner.quickCalcTitle')}</span>
                <Icon name="chevronRight" size={16} className="shrink-0" />
              </div>
              <span className="text-xs text-subtle-foreground">
                {t('loans.planner.quickCalcNote')}
              </span>
            </button>
          </>
        )}

        <p className="m-0 px-1 text-xs text-muted-foreground">{t('loans.disclaimer')}</p>
      </div>

      <LoanQuickCalcSheet
        open={quickCalcOpen}
        onClose={() => setQuickCalcOpen(false)}
        defaultLoanRateMicro={primaryRateMicro}
      />
    </Screen>
  );
}

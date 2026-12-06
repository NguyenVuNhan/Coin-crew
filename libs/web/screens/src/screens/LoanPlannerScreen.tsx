import { useCallback, useEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import {
  formatMoney,
  parseVnd,
  type AlreadySaved,
  type ContractLoanPlannerLoanView,
} from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import {
  useLoanPlanner,
  useSaveLoanPlanner,
} from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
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

function formatFullDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

function formatBpsPct(bps: number, lang: string): string {
  const pct = bps / 100;
  const raw = Number.isInteger(pct)
    ? String(pct)
    : pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return lang === 'vi' ? raw.replace('.', ',') : raw;
}

function savedEquals(a: AlreadySaved | null | undefined, b: AlreadySaved | null | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.amount === b.amount && a.forDate === b.forDate;
}

export function LoanPlannerScreen(): JSX.Element {
  const t = useT();
  const [lang] = useLang();

  const plannerQuery = useLoanPlanner();
  const savePlanner = useSaveLoanPlanner();

  const planner = plannerQuery.data;

  const [alreadySavedText, setAlreadySavedText] = useState<Record<string, string>>({});
  const [dirtySavedIds, setDirtySavedIds] = useState<Set<string>>(() => new Set());
  const [expandedCountedIds, setExpandedCountedIds] = useState<Set<string>>(() => new Set());
  const [hydrated, setHydrated] = useState(false);
  const [quickCalcOpen, setQuickCalcOpen] = useState(false);

  const inFlightRef = useRef(false);
  const queuedSavesRef = useRef<Map<string, AlreadySaved | null>>(new Map());
  const lastSentRef = useRef<Map<string, AlreadySaved | null>>(new Map());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!planner) return;
    setAlreadySavedText((prev) => {
      const next: Record<string, string> = {};
      for (const l of planner.loans) {
        if (hydrated && dirtySavedIds.has(l.id)) {
          next[l.id] = prev[l.id] ?? '';
        } else if (l.typed && l.typed.amount > 0) {
          next[l.id] = formatVndDots(l.typed.amount);
        }
      }
      return next;
    });
    if (!hydrated) setHydrated(true);
  }, [planner, hydrated, dirtySavedIds]);

  const sendSave = useCallback(
    (payload: Record<string, AlreadySaved | null>) => {
      inFlightRef.current = true;
      for (const [loanId, val] of Object.entries(payload)) {
        lastSentRef.current.set(loanId, val);
      }

      savePlanner.mutate(
        { alreadySaved: payload },
        {
          onSuccess: () => {
            if (!mountedRef.current) return;
            setDirtySavedIds((prev) => {
              let changed = false;
              const next = new Set(prev);
              for (const loanId of Object.keys(payload)) {
                if (!queuedSavesRef.current.has(loanId) && next.delete(loanId)) {
                  changed = true;
                }
              }
              return changed ? next : prev;
            });
          },
          onError: () => {
            for (const loanId of Object.keys(payload)) {
              lastSentRef.current.delete(loanId);
            }
          },
          onSettled: () => {
            inFlightRef.current = false;
            if (!mountedRef.current || queuedSavesRef.current.size === 0) return;
            const nextPayload: Record<string, AlreadySaved | null> = {};
            for (const [loanId, val] of queuedSavesRef.current.entries()) {
              nextPayload[loanId] = val;
            }
            queuedSavesRef.current.clear();
            sendSave(nextPayload);
          },
        },
      );
    },
    [savePlanner],
  );

  const commitAlreadySaved = useCallback(
    (loan: ContractLoanPlannerLoanView, forDate: string) => {
      if (!planner || !forDate) return;
      const raw = (alreadySavedText[loan.id] ?? '').trim();
      const parsed = raw === '' ? 0 : parseVnd(raw);
      if (parsed === null || parsed < 0) return;

      const nextVal: AlreadySaved | null = parsed > 0 ? { amount: parsed, forDate } : null;
      const baseline = lastSentRef.current.has(loan.id)
        ? lastSentRef.current.get(loan.id)
        : loan.typed && loan.typed.forDate === forDate
          ? loan.typed
          : null;

      if (savedEquals(nextVal, baseline) && !queuedSavesRef.current.has(loan.id)) {
        setDirtySavedIds((prev) => {
          if (!prev.has(loan.id)) return prev;
          const next = new Set(prev);
          next.delete(loan.id);
          return next;
        });
        return;
      }

      if (inFlightRef.current) {
        queuedSavesRef.current.set(loan.id, nextVal);
        return;
      }

      sendSave({ [loan.id]: nextVal });
    },
    [planner, alreadySavedText, sendSave],
  );

  const handleEnterKey =
    (onCommit: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onCommit();
      }
    };

  const toggleCountedList = (loanId: string) => {
    setExpandedCountedIds((prev) => {
      const next = new Set(prev);
      if (next.has(loanId)) next.delete(loanId);
      else next.add(loanId);
      return next;
    });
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

  const primaryRateMicro = planner.loans[0]?.rateMicro ?? 0;

  return (
    <Screen title={t('loans.planner.title')} back={backHref}>
      <div className="flex flex-col gap-4 w-full pb-6">
        {planner.loans.length === 0 ? (
          <EmptyState title={t('loans.planner.noActiveLoans')} />
        ) : (
          <>
            {savePlanner.error && <InlineError error={savePlanner.error} />}

            {planner.loans.map((loan) => {
              if (!loan.planLine) {
                return (
                  <section
                    key={loan.id}
                    data-testid={`planner-loan-card-${loan.id}`}
                    className="rounded-xl bg-muted/60 border border-border p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="m-0 text-base font-semibold text-muted-foreground min-w-0">
                        {loan.name}
                      </h2>
                      <Pill tone="neutral" className="shrink-0">
                        {t('loans.planner.notInPlanPill')}
                      </Pill>
                    </div>
                    <p className="m-0 text-sm text-muted-foreground">
                      {t('loans.planner.notInPlanHint')}
                    </p>
                    <Button variant="secondary" block href="/allocation/plans">
                      {t('loans.planner.addToPlan')}
                    </Button>
                  </section>
                );
              }

              const { planLine, result, counted } = loan;
              const lm = result?.loans[0] ?? null;
              const forDate = lm?.forDate ?? counted.forDate ?? loan.typed?.forDate ?? '';

              const rawTyped = (alreadySavedText[loan.id] ?? '').trim();
              const parsedTyped = rawTyped === '' ? 0 : parseVnd(rawTyped);
              const serverTypedAmount =
                loan.typed && (!forDate || loan.typed.forDate === forDate) ? loan.typed.amount : 0;
              const typedAmount =
                dirtySavedIds.has(loan.id) && parsedTyped !== null && parsedTyped >= 0
                  ? parsedTyped
                  : serverTypedAmount;

              const savedTotal = counted.total + typedAmount;
              const billEstimate = lm?.billEstimate ?? 0;
              const progressPct =
                billEstimate > 0
                  ? Math.min(100, Math.max(0, Math.round((savedTotal / billEstimate) * 100)))
                  : 0;

              const perPaydayText =
                planLine.mode === 'fixed'
                  ? t('loans.planner.perPaydayFixed', {
                      amount: formatMoney(planLine.perPayday, 'VND'),
                    })
                  : t('loans.planner.perPaydayPercent', {
                      pct: formatBpsPct(planLine.bps ?? 0, lang),
                      amount: formatMoney(planLine.perPayday, 'VND'),
                    });

              const savedInputId = `planner-already-saved-${loan.id}`;
              const isCountedExpanded = expandedCountedIds.has(loan.id);

              return (
                <section
                  key={loan.id}
                  data-testid={`planner-loan-card-${loan.id}`}
                  className="rounded-xl bg-card p-4 flex flex-col gap-3"
                >
                  {/* Header: loan name + in-plan pill */}
                  <div className="flex flex-col items-start gap-1.5">
                    <h2 className="m-0 text-base font-semibold text-foreground">
                      {loan.name}
                    </h2>
                    <Pill tone="accent">
                      {t('loans.planner.inPlanPill', { plan: planLine.planName })}
                    </Pill>
                  </div>

                  {/* Per-payday line + edit link */}
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
                    <span className="text-muted-foreground tabular-nums">{perPaydayText}</span>
                    <Link
                      to="/allocation/plans"
                      className="inline-flex items-center gap-0.5 min-h-11 text-sm font-semibold text-primary no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg px-1"
                    >
                      <span>{t('loans.planner.editInPlan')}</span>
                      <Icon name="chevronRight" size={16} className="shrink-0" />
                    </Link>
                  </div>

                  {/* Shortfall warnings */}
                  {result && result.interestShort > 0 && (
                    <div
                      role="status"
                      data-testid={`planner-short-interest-${loan.id}`}
                      className="rounded-xl bg-warning-soft text-warning-foreground border border-warning-border px-4 py-3 text-sm font-medium tabular-nums"
                    >
                      {t('loans.planner.shortInterest', {
                        amount: formatMoney(result.interestShort, 'VND'),
                      })}
                    </div>
                  )}

                  {result && result.interestShort === 0 && result.requiredShort > 0 && (
                    <div
                      role="status"
                      data-testid={`planner-short-required-${loan.id}`}
                      className="rounded-xl bg-warning-soft text-warning-foreground border border-warning-border px-4 py-3 text-sm font-medium tabular-nums"
                    >
                      {t('loans.planner.shortRequiredPrincipal', {
                        amount: formatMoney(result.requiredShort, 'VND'),
                      })}
                    </div>
                  )}

                  {/* End date + contract summary rows */}
                  {result && (
                    <div className="divide-y divide-border border-t border-border text-sm">
                      <div className="flex items-baseline justify-between gap-2 py-2.5">
                        <span className="text-muted-foreground">
                          {t('loans.planner.projectedEnd')}
                        </span>
                        <span
                          data-testid={`planner-projected-end-${loan.id}`}
                          className="font-semibold text-foreground tabular-nums"
                        >
                          {result.endDate ? formatLoanMonthYear(result.endDate) : '—'}
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-2 py-2.5">
                        <span className="text-muted-foreground">
                          {t('loans.planner.byContract')}
                        </span>
                        <span
                          data-testid={`planner-contract-end-${loan.id}`}
                          className="text-foreground tabular-nums"
                        >
                          {formatLoanMonthYear(result.contractEndDate)}
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-2 py-2.5">
                        <span className="text-muted-foreground">
                          {t('loans.planner.totalRemainingInterest')}
                        </span>
                        <span
                          className="text-foreground tabular-nums text-right"
                          aria-label={`${formatMoney(result.totalInterest, 'VND')} (${formatMoney(result.contractTotalInterest, 'VND')})`}
                        >
                          {formatCompactVnd(result.totalInterest, lang)}{' '}
                          <span className="text-xs text-subtle-foreground">
                            {t('loans.planner.contractInterestSub', {
                              amount: formatCompactVnd(result.contractTotalInterest, lang),
                            })}
                          </span>
                        </span>
                      </div>

                      {/* Next interest bill + progress bar + breakdown */}
                      {lm && (
                        <div className="flex flex-col gap-2 py-2.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-muted-foreground tabular-nums">
                              {t('loans.planner.nextBillLabel', {
                                date: formatFullDate(lm.forDate),
                              })}
                            </span>
                            <span className="font-semibold text-foreground tabular-nums shrink-0">
                              {formatMoney(lm.billEstimate, 'VND')}
                            </span>
                          </div>

                          <div
                            role="progressbar"
                            aria-label={t('loans.planner.nextBillLabel', {
                              date: formatFullDate(lm.forDate),
                            })}
                            aria-valuenow={savedTotal}
                            aria-valuemin={0}
                            aria-valuemax={lm.billEstimate}
                            aria-valuetext={`${formatMoney(savedTotal, 'VND')} / ${formatMoney(lm.billEstimate, 'VND')}`}
                            className="h-2.5 w-full rounded-full bg-muted overflow-hidden"
                          >
                            <div
                              className="h-full rounded-full bg-primary transition-all motion-reduce:transition-none"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>

                          <p className="m-0 text-xs text-subtle-foreground tabular-nums">
                            {typedAmount === 0
                              ? t('loans.planner.savedBreakdownCountedOnly', {
                                  total: formatMoney(savedTotal, 'VND'),
                                  n: String(counted.transfers.length),
                                })
                              : counted.total === 0
                                ? t('loans.planner.savedBreakdownTypedOnly', {
                                    total: formatMoney(savedTotal, 'VND'),
                                  })
                                : t('loans.planner.savedBreakdown', {
                                    total: formatMoney(savedTotal, 'VND'),
                                    counted: formatMoney(counted.total, 'VND'),
                                    n: String(counted.transfers.length),
                                    typed: formatMoney(typedAmount, 'VND'),
                                  })}
                          </p>

                          {counted.transfers.length > 0 && (
                            <div className="flex flex-col gap-1">
                              <Button
                                variant="ghost"
                                data-testid={`planner-counted-toggle-${loan.id}`}
                                aria-expanded={isCountedExpanded}
                                onClick={() => toggleCountedList(loan.id)}
                                className="w-full justify-between min-h-11 rounded-lg px-2 text-xs font-semibold text-primary"
                              >
                                <span>
                                  {t('loans.planner.countedTransfersToggle', {
                                    n: String(counted.transfers.length),
                                  })}
                                </span>
                                <Icon
                                  name={isCountedExpanded ? 'chevronUp' : 'chevronDown'}
                                  size={16}
                                  className="shrink-0"
                                />
                              </Button>

                              {isCountedExpanded && (
                                <ul
                                  data-testid={`planner-counted-list-${loan.id}`}
                                  className="m-0 p-0 list-none divide-y divide-border rounded-xl bg-muted/40 px-3"
                                >
                                  {counted.transfers.map((tr) => (
                                    <li
                                      key={tr.plannedItemId}
                                      className="flex items-baseline justify-between gap-2 py-2 text-xs tabular-nums"
                                    >
                                      <span className="text-muted-foreground">
                                        {formatFullDate(tr.date)}
                                      </span>
                                      <span className="font-semibold text-foreground">
                                        {formatMoney(tr.amount, 'VND')}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Per-payday saving, principal & deposit hint */}
                  {lm && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-baseline justify-between gap-3 text-sm pt-2 border-t border-border">
                        <span className="font-semibold text-foreground">
                          {t('loans.planner.saveInterest')}
                        </span>
                        <span
                          data-testid={`planner-interest-saving-${loan.id}`}
                          className="font-semibold text-foreground tabular-nums shrink-0"
                        >
                          {formatMoney(lm.interestSaving, 'VND')}
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-semibold text-foreground">
                          {t('loans.planner.payPrincipal')}
                        </span>
                        <span
                          data-testid={`planner-principal-${loan.id}`}
                          className="font-semibold text-foreground tabular-nums shrink-0"
                        >
                          {formatMoney(lm.principal, 'VND')}
                        </span>
                      </div>

                      <div className="rounded-xl bg-secondary text-secondary-foreground px-3 py-2.5 text-xs leading-relaxed tabular-nums">
                        {t('loans.planner.depositHint', {
                          date: formatFullDate(lm.forDate),
                          example: formatFullDate(lm.depositBefore),
                        })}
                      </div>
                    </div>
                  )}

                  {/* Typed extra (outside app) field */}
                  {forDate && (
                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-border">
                      <Label
                        htmlFor={savedInputId}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        {t('loans.planner.typedExtraLabel')}
                      </Label>
                      <div className="relative flex items-center w-40 shrink-0">
                        <Input
                          id={savedInputId}
                          data-testid={savedInputId}
                          type="text"
                          inputMode="numeric"
                          placeholder="0"
                          value={alreadySavedText[loan.id] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAlreadySavedText((prev) => ({ ...prev, [loan.id]: val }));
                            setDirtySavedIds((prev) => {
                              if (prev.has(loan.id)) return prev;
                              const next = new Set(prev);
                              next.add(loan.id);
                              return next;
                            });
                          }}
                          onBlur={() => commitAlreadySaved(loan, forDate)}
                          onKeyDown={handleEnterKey(() => commitAlreadySaved(loan, forDate))}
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
                  )}

                  {/* Upcoming interest bills */}
                  {result && result.bills.length > 0 && (
                    <div
                      data-testid={`planner-upcoming-bills-${loan.id}`}
                      className="flex flex-col gap-1 pt-2 border-t border-border"
                    >
                      <h3 className="m-0 text-xs font-semibold text-muted-foreground">
                        {t('loans.planner.upcomingInterest')}
                      </h3>
                      <div className="divide-y divide-border">
                        {result.bills.map((bill, idx) => (
                          <div
                            key={`${bill.loanId}-${bill.date}-${idx}`}
                            className="flex items-baseline justify-between gap-3 py-2 text-sm last:pb-0"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground tabular-nums">
                                {formatFullDate(bill.date)}
                              </div>
                              <div className="text-xs text-subtle-foreground">
                                {idx === 0
                                  ? t('loans.planner.billFirstSub')
                                  : t('loans.planner.billPlannedSub')}
                              </div>
                            </div>
                            <span className="font-semibold text-foreground tabular-nums shrink-0">
                              {`≈ ${formatMoney(bill.estimate, 'VND')}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {result?.endDate && (
                    <p className="m-0 text-xs text-subtle-foreground tabular-nums">
                      {t('loans.planner.projectedEndSub', {
                        rate: formatLoanRatePct(loan.rateMicro, lang),
                      })}
                    </p>
                  )}
                </section>
              );
            })}

            {/* Quick calculator */}
            <button
              type="button"
              data-testid="planner-open-quick-calc"
              onClick={() => setQuickCalcOpen(true)}
              className="rounded-xl bg-card p-4 w-full text-left border-0 cursor-pointer hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring flex flex-col gap-1 min-h-11"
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

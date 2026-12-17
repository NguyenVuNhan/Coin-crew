import { useEffect, useRef, useState, type JSX } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  formatMoney,
  type DepositBill,
  type DepositPairing,
  type DepositReturnView,
  type WalletDetailView,
} from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { LOANS_KEY, useLoanPlanner } from '@cc/web-data-access/contractLoans';
import { useUpdateWallet, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { formatDayMonth, formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { AmountField, evaluateAmountExpression } from '../components/AmountField';
import { daysUntil } from '../components/SavingGoalCard';
import { Screen } from '../components/Screen';
import { formatLoanMonthYear } from '../components/loans/LoansSection';
import {
  formatCompactVnd,
  formatLoanRatePct,
} from '../components/loans/loanRates';
import { LoanQuickCalcSheet } from '../components/loans/LoanQuickCalcSheet';
import { depositMonthsLabel } from '../components/deposits/DepositFields';


/** The savings deposits coming back: day + month block, wallet · term, principal + interest. */
function UpcomingReturns({
  returns,
  pairings,
  depositBills,
  firstBillByLoan,
  walletById,
}: {
  returns: DepositReturnView[];
  pairings: DepositPairing[];
  depositBills: DepositBill[];
  firstBillByLoan: Map<string, { date: string; covered: boolean; short: number }>;
  walletById: Map<string, WalletDetailView>;
}): JSX.Element {
  const t = useT();
  const pairingByDepositId = new Map(pairings.map((p) => [p.depositId, p]));
  const billCountByDepositId = new Map<string, number>();
  for (const bill of depositBills) {
    const seen = new Set<string>();
    for (const d of bill.deposits) {
      if (!seen.has(d.depositId)) {
        seen.add(d.depositId);
        billCountByDepositId.set(d.depositId, (billCountByDepositId.get(d.depositId) ?? 0) + 1);
      }
    }
  }
  const enMonth = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
  // ICU's Vietnamese short month differs between engines ("thg 12" / "Tháng 12"), so the label is our own copy.
  const monthLabel = (ymd: string) =>
    t('loans.planner.monthShort', {
      m: Number(ymd.slice(5, 7)),
      mon: enMonth.format(new Date(`${ymd}T00:00:00Z`)),
    });
  return (
    <section data-testid="planner-upcoming-returns" className="flex flex-col gap-2">
      <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
        {t('loans.planner.upcomingTitle')}
      </h2>
      <ul className="m-0 list-none p-0 bg-card rounded-xl divide-y divide-border">
        {returns.map((r) => {
          const pairing = pairingByDepositId.get(r.depositId);
          return (
            <li
              key={r.depositId}
              data-testid={`planner-return-${r.depositId}`}
              className="flex min-h-11 items-center gap-3 px-4 py-3"
            >
              <span
                role="img"
                aria-label={formatDayMonthYear(r.endDate)}
                className="flex w-12 shrink-0 flex-col items-center leading-tight tabular-nums"
              >
                <span aria-hidden="true" className="text-base font-semibold text-foreground">
                  {r.endDate.slice(8, 10)}
                </span>
                <span aria-hidden="true" className="text-xs text-muted-foreground">
                  {monthLabel(r.endDate)}
                </span>
              </span>
              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                <span className="text-sm font-medium text-foreground break-words">
                  {[
                    walletById.get(r.walletId)?.name,
                    r.termMonths === null ? null : depositMonthsLabel(r.termMonths, t),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {pairing?.bill ? (() => {
                  const firstBill = firstBillByLoan.get(pairing.bill.loanId);
                  const isFirstBill = Boolean(firstBill && firstBill.date === pairing.bill.date);
                  const isCovered = isFirstBill ? firstBill!.covered : pairing.bill.covered;
                  const statusText = isFirstBill
                    ? firstBill!.covered
                      ? t('loans.planner.returnEnough')
                      : t('loans.planner.depositBillShort', {
                          amount: formatMoney(firstBill!.short, 'VND'),
                        })
                    : pairing.bill.covered
                      ? t('loans.planner.returnEnough')
                      : t('loans.planner.returnPart', {
                          amount: formatMoney(pairing.bill.amount, 'VND'),
                          total: formatMoney(pairing.bill.estimate, 'VND'),
                        });
                  const billCount = billCountByDepositId.get(r.depositId) ?? 0;
                  return (
                    <span
                      data-testid={`planner-return-bill-${r.depositId}`}
                      className="flex items-start gap-1 text-xs text-muted-foreground tabular-nums"
                    >
                      <span className="min-w-0">
                        {t('loans.planner.returnFor', {
                          date: formatDayMonthYear(pairing.bill.date),
                          loan: pairing.bill.loanName,
                        })}
                        {' · '}
                        {isCovered ? (
                          <span className="font-semibold text-foreground">{statusText}</span>
                        ) : (
                          statusText
                        )}
                        {billCount > 1 && (
                          <>
                            {' · '}
                            {t('loans.planner.returnMore', { n: billCount - 1 })}
                          </>
                        )}
                      </span>
                    </span>
                  );
                })() : pairing?.reason === 'no_loan' ? (
                  <span
                    data-testid={`planner-return-bill-${r.depositId}`}
                    className="text-xs text-muted-foreground"
                  >
                    {t('loans.planner.returnNoLoan')}
                  </span>
                ) : pairing?.reason === 'no_bill' ? (
                  <span
                    data-testid={`planner-return-bill-${r.depositId}`}
                    className="text-xs text-muted-foreground"
                  >
                    {t('loans.planner.returnNoBill')}
                  </span>
                ) : null}
              </div>
              <span className="shrink-0 text-sm font-semibold text-foreground tabular-nums">
                {formatMoney(r.returnAmount, 'VND')}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="m-0 px-1 text-xs text-muted-foreground">{t('loans.planner.upcomingFoot')}</p>
    </section>
  );
}

function formatBpsPct(bps: number, lang: string): string {
  const pct = bps / 100;
  const raw = Number.isInteger(pct)
    ? String(pct)
    : pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return lang === 'vi' ? raw.replace('.', ',') : raw;
}

function parseStartingAmount(value: string): number | null {
  return value.trim() === '0' ? 0 : evaluateAmountExpression(value.trim(), 'VND');
}

/** Sets a saving wallet's starting amount: money saved before the app (spec §18.2). */
function SavedBeforeSheet({
  wallet,
  onClose,
}: {
  wallet: WalletDetailView | null;
  onClose: () => void;
}): JSX.Element {
  const t = useT();
  const queryClient = useQueryClient();
  const updateWallet = useUpdateWallet();
  const [amountText, setAmountText] = useState('');
  const [startDate, setStartDate] = useState('');
  const prevWalletIdRef = useRef<string | null>(null);

  useEffect(() => {
    const nextId = wallet?.id ?? null;
    if (nextId && nextId !== prevWalletIdRef.current) {
      setAmountText(wallet ? String(wallet.startAmount) : '');
      setStartDate(wallet?.startDate ?? '');
      updateWallet.reset();
    }
    prevWalletIdRef.current = nextId;
  }, [wallet, updateWallet]);

  const amount = parseStartingAmount(amountText);
  const canSave = wallet !== null && amount !== null && amount >= 0 && Boolean(startDate);

  const handleSave = () => {
    if (!wallet || !canSave || amount === null || updateWallet.isPending) return;
    updateWallet.mutate(
      { id: wallet.id, input: { startAmount: amount, startDate } },
      {
        onSuccess: async () => {
          await queryClient.invalidateQueries({ queryKey: LOANS_KEY });
          onClose();
        },
      },
    );
  };

  return (
    <Sheet open={wallet !== null} onClose={onClose} title={t('loans.planner.recordSavedBefore')}>
      <div data-testid="planner-saved-before-sheet" className="flex flex-col gap-4">
        {wallet && (
          <>
            <AmountField
              label={t('loans.planner.recordSavedBeforeAmount', { wallet: wallet.name })}
              testId="planner-saved-before-amount"
              currency="VND"
              value={amountText}
              parseValue={parseStartingAmount}
              onChange={setAmountText}
            />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="planner-saved-before-date">{t('loans.formStartDate')}</Label>
              <Input
                id="planner-saved-before-date"
                data-testid="planner-saved-before-date"
                type="date"
                required
                aria-invalid={!startDate || undefined}
                aria-describedby={!startDate ? 'planner-saved-before-date-error' : undefined}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="text-base min-h-11 rounded-xl"
              />
              <span id="planner-saved-before-date-error" role="status" className={startDate ? 'sr-only' : 'text-xs text-danger'}>
                {!startDate && t('loans.planner.startDateRequired')}
              </span>
            </div>
            <p className="m-0 text-xs text-muted-foreground">
              {t('loans.planner.recordSavedBeforeHint')}
            </p>
            {updateWallet.error && <InlineError error={updateWallet.error} />}
            <Button
              type="button"
              variant="primary"
              block
              data-testid="planner-saved-before-save"
              loading={updateWallet.isPending}
              disabled={!canSave || updateWallet.isPending}
              onClick={handleSave}
            >
              {t('loans.formSave')}
            </Button>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** "Chưa chọn ví tiết kiệm" with a link to pick one on the loan's edit page. */
function NoFundWallet({ loanId }: { loanId: string }): JSX.Element {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-xl bg-warning-soft text-warning-foreground border border-warning-border px-4 py-2 text-sm">
      <span className="font-medium">{t('loans.planner.noFundWallet')}</span>
      <Link
        to={`/loans/${encodeURIComponent(loanId)}/edit`}
        data-testid={`planner-pick-fund-${loanId}`}
        className="inline-flex items-center gap-0.5 min-h-11 font-semibold text-primary no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg px-1"
      >
        <span>{t('loans.planner.pickFundWallet')}</span>
        <Icon name="chevronRight" size={16} className="shrink-0" />
      </Link>
    </div>
  );
}

export function LoanPlannerScreen(): JSX.Element {
  const t = useT();
  const [lang] = useLang();

  const plannerQuery = useLoanPlanner();
  const planner = plannerQuery.data;
  const [quickCalcOpen, setQuickCalcOpen] = useState(false);
  const walletsQuery = useWalletDetails();
  const walletById = new Map((walletsQuery.data?.wallets ?? []).map((w) => [w.id, w]));
  const [savedBeforeWalletId, setSavedBeforeWalletId] = useState<string | null>(null);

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



  const upcomingReturns = planner.upcomingReturns ?? [];
  const depositPairings = planner.depositPairings ?? [];
  const depositBills = planner.depositBills ?? [];
  const pairingByDepositId = new Map(depositPairings.map((p) => [p.depositId, p]));
  const depositBillByKey = new Map(depositBills.map((b) => [`${b.loanId}|${b.date}`, b]));
  const firstBillByLoan = new Map<string, { date: string; covered: boolean; short: number }>();
  for (const loan of planner.loans) {
    const firstBill = loan.result?.bills[0] ?? loan.nextInterestBill;
    if (firstBill) {
      firstBillByLoan.set(loan.id, {
        date: firstBill.date,
        covered: loan.saved >= firstBill.estimate,
        short: Math.max(0, firstBill.estimate - loan.saved),
      });
    }
  }

  return (
    <Screen title={t('loans.planner.title')} back={backHref}>
      <div className="flex flex-col gap-4 w-full min-w-0 [overflow-wrap:anywhere] pb-6">
        {planner.loans.length === 0 ? (
          <EmptyState title={t('loans.planner.noActiveLoans')} />
        ) : (
          <>
            {planner.loans.map((loan, index) => {
              const { result } = loan;
              const firstBill = result?.bills[0] ?? loan.nextInterestBill;
              const firstBillCovered = Boolean(firstBill && loan.saved >= firstBill.estimate);
              const lockedDeposit = loan.lockedAfterNextBill
                ? upcomingReturns.find(
                    (r) =>
                      r.walletId === loan.fundWalletId &&
                      r.endDate === loan.lockedAfterNextBill!.endDate &&
                      r.returnAmount === loan.lockedAfterNextBill!.amount,
                  )
                : undefined;
              const lockedBill = lockedDeposit
                ? pairingByDepositId.get(lockedDeposit.depositId)?.bill ?? null
                : null;
              const billSummary = (
                <div data-testid={`planner-upcoming-bills-${loan.id}`} className="border-y border-border py-3">
                  <h3 className="m-0 text-sm font-semibold">{t('loans.planner.nextBill')}</h3>
                  {firstBill ? (
                    <>
                      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 font-semibold tabular-nums">
                        <span>{formatDayMonthYear(firstBill.date)}</span>
                        <span>≈ {formatMoney(firstBill.estimate, 'VND')}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <Pill className="max-w-full whitespace-normal" tone={firstBillCovered ? 'success' : 'neutral'}>
                          {firstBillCovered ? t('loans.planner.billReached') : t('loans.planner.stillNeeded', {
                            amount: formatMoney(firstBill.estimate - loan.saved, 'VND'),
                          })}
                        </Pill>
                        <span className="text-xs text-muted-foreground">{t('loans.planner.billFirstSub')}</span>
                      </div>
                    </>
                  ) : <p className="m-0 text-sm text-muted-foreground">{t('loans.planner.billUnknown')}</p>}
                  {loan.lockedAfterNextBill && (
                    <p
                      data-testid={`planner-locked-note-${loan.id}`}
                      className="m-0 mt-2 flex items-start gap-1.5 text-xs text-muted-foreground tabular-nums"
                    >
                      <Icon name="lock" size={14} className="mt-0.5 shrink-0" />
                      <span>
                        {t('loans.planner.lockedNote', {
                          amount: formatMoney(loan.lockedAfterNextBill.amount, 'VND'),
                          date: formatDayMonth(loan.lockedAfterNextBill.endDate),
                        })}
                        {lockedBill && (
                          <>
                            {' '}
                            <span data-testid={`planner-locked-for-${loan.id}`}>
                              {lockedBill.loanId === loan.id
                                ? t('loans.planner.lockedFor', {
                                    date: formatDayMonthYear(lockedBill.date),
                                  })
                                : t('loans.planner.lockedForOther', {
                                    date: formatDayMonthYear(lockedBill.date),
                                    loan: lockedBill.loanName,
                                  })}
                            </span>
                          </>
                        )}
                      </span>
                    </p>
                  )}
                </div>
              );
              const calculatorShortcut = index === 0 && (
                <button
                  type="button"
                  data-testid="planner-open-quick-calc"
                  aria-haspopup="dialog"
                  onClick={() => setQuickCalcOpen(true)}
                  className="inline-flex min-h-11 items-center gap-1 self-start rounded-lg px-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('loans.planner.quickCalcShortcut')}
                  <Icon name="chevronRight" size={16} />
                </button>
              );
              if (!loan.planLine) {
                return (
                  <section
                    key={loan.id}
                    data-testid={`planner-loan-card-${loan.id}`}
                    className="rounded-xl bg-muted/60 border border-border p-4 flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h2 className="m-0 text-base font-semibold text-muted-foreground min-w-0">
                        {loan.name}
                      </h2>
                      <Pill tone="neutral" className="max-w-full whitespace-normal">
                        {t('loans.planner.notInPlanPill')}
                      </Pill>
                    </div>
                    {billSummary}
                    {calculatorShortcut}
                    <p className="m-0 text-sm text-muted-foreground">
                      {t('loans.planner.notInPlanHint')}
                    </p>
                    {!loan.fundWalletId && <NoFundWallet loanId={loan.id} />}
                    <Button variant="secondary" block href="/allocation/plans">
                      {t('loans.planner.addToPlan')}
                    </Button>
                  </section>
                );
              }

              const planLine = loan.planLine;
              const lm = result?.loans[0] ?? null;
              const fundWallet = loan.fundWalletId ? walletById.get(loan.fundWalletId) : undefined;
              const editHref = `/allocation/plans?${new URLSearchParams({ plan: planLine.planId, loan: loan.id })}`;
              const nextBillDate =
                firstBill && lm
                  ? lm.forDate !== firstBill.date
                    ? lm.forDate
                    : (result?.bills[1]?.date ?? lm.forDate)
                  : null;
              const showCoveredThenNext = Boolean(
                firstBillCovered && firstBill && nextBillDate && nextBillDate !== firstBill.date,
              );
              const showDepositHint = Boolean(lm && daysUntil(todayLocal(), lm.forDate) >= 30);

              const missingIncome = planLine.mode === 'percent' && planner.incomeEstimate.amount === 0;
              const perPaydayText =
                planLine.mode === 'fixed'
                  ? t('loans.planner.perPaydayFixed', {
                      amount: formatMoney(planLine.perPayday, 'VND'),
                    })
                  : t('loans.planner.perPaydayPercent', {
                      pct: formatBpsPct(planLine.bps ?? 0, lang),
                      amount: formatMoney(planLine.perPayday, 'VND'),
                    });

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
                    <Pill tone="accent" className="max-w-full whitespace-normal">
                      {t('loans.planner.inPlanPill', { plan: planLine.planName })}
                    </Pill>
                  </div>

                  {billSummary}
                  {calculatorShortcut}

                  {/* Per-payday line + edit link */}
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
                    <span className="text-muted-foreground tabular-nums">{perPaydayText}</span>
                    <Link
                      to={editHref}
                      className="inline-flex items-center gap-0.5 min-h-11 text-sm font-semibold text-primary no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg px-1"
                    >
                      <span>{t('loans.planner.editInPlan')}</span>
                      <Icon name="chevronRight" size={16} className="shrink-0" />
                    </Link>
                  </div>

                  {!result && (
                    <p role="status" className="m-0 text-sm text-muted-foreground">
                      {missingIncome
                        ? t('loans.planner.noIncomeForecast')
                        : planLine.perPayday === 0 ? t('loans.planner.zeroForecast') : t('loans.planner.noForecast')}
                      {missingIncome && (
                        <Link className="inline-flex min-h-11 items-center px-1 font-semibold text-primary underline" to="/entries/new?type=income">
                          {t('addMenu.income')}
                        </Link>
                      )}
                    </p>
                  )}
                  {loan.minPrincipalPerYear > 0 && (
                    <p
                      data-testid={`planner-min-principal-${loan.id}`}
                      className="m-0 text-sm text-muted-foreground tabular-nums"
                    >
                      {t('loans.planner.minPrincipal', {
                        amount: formatMoney(loan.minPrincipalPerYear, 'VND'),
                      })}
                    </p>
                  )}

                  {!loan.fundWalletId && <NoFundWallet loanId={loan.id} />}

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

                  {/* Per-payday saving, principal & deposit hint */}
                  {lm && (
                    <div className="flex flex-col gap-2">
                      {fundWallet && (
                        <div
                          data-testid={`planner-saved-now-${loan.id}`}
                          className="flex flex-wrap items-baseline justify-between gap-3 text-sm pt-2 border-t border-border"
                        >
                          <Link
                            to={`/wallets/${encodeURIComponent(fundWallet.id)}`}
                            className="inline-flex items-center min-h-11 text-primary font-medium no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                          >
                            {t('loans.planner.savedNow', { wallet: fundWallet.name })}
                          </Link>
                          <span className="max-w-full font-semibold text-foreground tabular-nums">
                            {formatMoney(loan.saved, 'VND')}
                          </span>
                        </div>
                      )}

                      <div
                        className={`flex flex-wrap items-baseline justify-between gap-3 text-sm${loan.fundWalletId ? '' : ' pt-2 border-t border-border'}`}
                      >
                        <span className="font-semibold text-foreground">
                          {t('loans.planner.saveInterest')}
                        </span>
                        <span
                          data-testid={`planner-interest-saving-${loan.id}`}
                          className="max-w-full font-semibold text-foreground tabular-nums"
                        >
                          {formatMoney(lm.interestSaving, 'VND')}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-baseline justify-between gap-3 text-sm">
                        <span className="font-semibold text-foreground">
                          {t('loans.planner.payPrincipal')}
                        </span>
                        <span
                          data-testid={`planner-principal-${loan.id}`}
                          className="max-w-full font-semibold text-foreground tabular-nums"
                        >
                          {formatMoney(lm.principal, 'VND')}
                        </span>
                      </div>

                      {(showCoveredThenNext || showDepositHint) && (
                        <div className="rounded-xl bg-secondary text-secondary-foreground px-3 py-2.5 text-xs leading-relaxed tabular-nums flex flex-col gap-1">
                          {showCoveredThenNext && nextBillDate && (
                            <p
                              data-testid={`planner-covered-next-${loan.id}`}
                              className="m-0 font-medium"
                            >
                              {t('loans.planner.coveredThenNext', {
                                next: formatDayMonthYear(nextBillDate),
                              })}
                            </p>
                          )}
                          {showDepositHint && (
                            <p className="m-0">
                              {t('loans.planner.depositMaturity', {
                                example: formatDayMonthYear(lm.depositBefore),
                              })}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* End date + contract summary rows */}
                  {result && (
                    <div className="divide-y divide-border border-t border-border text-sm">
                      <div className="py-2.5 flex flex-col gap-0.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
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
                        {result.endDate && (
                          <p className="m-0 text-xs text-subtle-foreground tabular-nums">
                            {t('loans.planner.projectedEndSub', {
                              rate: formatLoanRatePct(loan.rateMicro, lang),
                            })}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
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

                      <div className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
                        <span className="text-muted-foreground">
                          {t('loans.planner.totalRemainingInterest')}
                        </span>
                        <span
                          className="text-foreground tabular-nums text-right"
                          aria-label={`${formatMoney(result.totalInterest, 'VND')} ${t('loans.planner.contractInterestSub', { amount: formatMoney(result.contractTotalInterest, 'VND') })}`}
                        >
                          {formatCompactVnd(result.totalInterest, lang)}{' '}
                          <span className="text-xs text-subtle-foreground">
                            {t('loans.planner.contractInterestSub', {
                              amount: formatCompactVnd(result.contractTotalInterest, lang),
                            })}
                          </span>
                        </span>
                      </div>
                    </div>
                  )}

                  {loan.fundWalletId && (
                    <Button
                      type="button"
                      variant="ghost"
                      block
                      data-testid={`planner-record-saved-${loan.id}`}
                      disabled={!walletById.has(loan.fundWalletId)}
                      onClick={() => setSavedBeforeWalletId(loan.fundWalletId)}
                    >
                      {t('loans.planner.recordSavedBefore')}
                    </Button>
                  )}

                  {loan.fundWalletId && !fundWallet && !walletsQuery.isPending && (
                    <div role="status" className="flex items-center justify-between gap-2 text-sm">
                      <span>{t('loans.planner.walletUnavailable')}</span>
                      <Button variant="secondary" onClick={() => walletsQuery.refetch()} loading={walletsQuery.isFetching}>
                        {t('common.retry')}
                      </Button>
                    </div>
                  )}

                  {/* Later interest bills */}
                  {result && result.bills.length > 1 && (
                    <div
                      className="flex flex-col gap-1 pt-2 border-t border-border"
                    >
                      <h3 className="m-0 text-xs font-semibold text-muted-foreground">
                        {t('loans.planner.upcomingInterest')}
                      </h3>
                      <div className="divide-y divide-border">
                        {result.bills.slice(1).map((bill, idx) => {
                          const depositBill = depositBillByKey.get(`${loan.id}|${bill.date}`);
                          const latestEndDate =
                            depositBill && depositBill.deposits.length > 0
                              ? depositBill.deposits.reduce(
                                  (max, d) => (d.endDate > max ? d.endDate : max),
                                  depositBill.deposits[0]!.endDate,
                                )
                              : null;
                          return (
                            <div
                              key={`${bill.loanId}-${bill.date}-${idx}`}
                              className="flex flex-col py-2 text-sm last:pb-0"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 font-semibold text-foreground tabular-nums">
                                    <span>{formatDayMonthYear(bill.date)}</span>
                                  </div>
                                  <div className="text-xs text-subtle-foreground">
                                    {t('loans.planner.billPlannedSub')}
                                  </div>
                                </div>
                                <span className="max-w-full font-semibold text-foreground tabular-nums">
                                  {`≈ ${formatMoney(bill.estimate, 'VND')}`}
                                </span>
                              </div>
                              {depositBill && latestEndDate && (
                                <div
                                  data-testid={`planner-bill-deposit-${loan.id}-${bill.date}`}
                                  className="mt-1.5 flex flex-wrap items-center gap-2 rounded-xl bg-secondary text-secondary-foreground px-2.5 py-1.5 text-xs tabular-nums"
                                >
                                  <Icon name="piggyBank" size={14} className="shrink-0" />
                                  <span className="min-w-0 flex-1">
                                    {t('loans.planner.depositBillIn', {
                                      date: formatDayMonthYear(latestEndDate),
                                      amount: formatMoney(depositBill.total, 'VND'),
                                    })}
                                  </span>
                                  {depositBill.short === 0 ? (
                                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold">
                                      <Icon name="check" size={12} />
                                      {t('loans.planner.depositBillEnough')}
                                    </span>
                                  ) : (
                                    <span className="shrink-0 whitespace-nowrap font-medium">
                                      {t('loans.planner.depositBillShort', {
                                        amount: formatMoney(depositBill.short, 'VND'),
                                      })}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              );
            })}

          </>
        )}

        {upcomingReturns.length > 0 && (
          <UpcomingReturns
            returns={upcomingReturns}
            pairings={depositPairings}
            depositBills={depositBills}
            firstBillByLoan={firstBillByLoan}
            walletById={walletById}
          />
        )}

        <p className="m-0 px-1 text-xs text-muted-foreground">{t('loans.disclaimer')}</p>
      </div>

      <SavedBeforeSheet
        wallet={savedBeforeWalletId ? (walletById.get(savedBeforeWalletId) ?? null) : null}
        onClose={() => setSavedBeforeWalletId(null)}
      />

      <LoanQuickCalcSheet
        open={quickCalcOpen}
        onClose={() => setQuickCalcOpen(false)}
        loans={planner.loans}
      />
    </Screen>
  );
}

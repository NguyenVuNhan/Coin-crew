import { formatLoanDate } from '../components/loans/loanDate';
import { useRef, useState, type JSX } from 'react';
import { Link, useParams } from 'react-router';
import { formatMoney, type ContractLoanDisbursementView, type LoanChange } from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import {
  useDeleteLoanDisbursement,
  useLoan,
  useLoanFund,
  useLoanPartDefaults,
  useLoanPlanner,
  useLoans,
} from '@cc/web-data-access/contractLoans';
import { usePersonalEntry, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { buttonVariants } from '@cc/web-ui/components/ui/button';
import { cn } from '@cc/web-ui/lib/utils';
import { GoalProgress, percent } from '../components/SavingGoalCard';
import { Screen } from '../components/Screen';
import {
  formatLoanDayMonthSmart,
  formatLoanMonthYear,
} from '../components/loans/LoansSection';
import { formatLoanRatePct, latestLoanRate } from '../components/loans/loanRates';
import { LoanRateSheet } from '../components/loans/LoanRateSheet';
import { BankFigureSheet } from '../components/loans/BankFigureSheet';
import { LoanDisbursementSheet } from '../components/loans/LoanDisbursementSheet';

function formatFullDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

export function LoanScreen(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  const [lang] = useLang();

  const loanQuery = useLoan(id);
  const loan = loanQuery.data?.loan;
  const isOwnerActive = Boolean(loan && loan.paidBy === 'owner' && !loan.state.paidOff);

  const [paymentSheetOpen, setPaymentSheetOpen] = useState(false);
  const [disburseSheetOpen, setDisburseSheetOpen] = useState(false);
  const [pendingDeleteDisbursement, setPendingDeleteDisbursement] =
    useState<ContractLoanDisbursementView | null>(null);
  const [rateSheetOpen, setRateSheetOpen] = useState(false);
  const [bankSheetOpen, setBankSheetOpen] = useState(false);
  const lastPaymentRef = useRef<HTMLDivElement>(null);
  const cancelDeleteDisbursementRef = useRef<HTMLButtonElement | null>(null);
  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [lastChange, setLastChange] = useState<LoanChange | null>(null);

  const fundQuery = useLoanFund(loan?.fundWalletId, {
    enabled: Boolean(isOwnerActive && loan?.fundWalletId),
  });
  const plannerQuery = useLoanPlanner({ enabled: isOwnerActive });
  const loansQuery = useLoans({ enabled: Boolean(isOwnerActive && loan?.fundWalletId) });
  const walletsQuery = useWalletDetails({
    enabled: Boolean(isOwnerActive && loan?.fundWalletId) || pendingDeleteDisbursement !== null,
  });
  const pendingDeleteEntryQuery = usePersonalEntry(
    pendingDeleteDisbursement?.transactionId ?? undefined,
    { enabled: Boolean(pendingDeleteDisbursement?.transactionId) },
  );
  const partDefaultsQuery = useLoanPartDefaults(loan?.id ?? null);
  const paidTagId = partDefaultsQuery.data?.contractTagId ?? null;

  const deleteDisbursement = useDeleteLoanDisbursement(id ?? '');

  if (loanQuery.isPending) {
    return (
      <Screen title={t('loans.sectionTitle')} back="/recurring">
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (loanQuery.error || !loan) {
    return (
      <Screen title={t('loans.sectionTitle')} back="/recurring">
        <InlineError error={loanQuery.error} onRetry={loanQuery.refetch} />
      </Screen>
    );
  }

  const latestRate = latestLoanRate(loan.rates);
  const totalRateMicro = latestRate ? latestRate.partAMicro + latestRate.partBMicro : 0;
  const fund = fundQuery.data;
  const coverShort = fund ? Math.max(0, fund.target - fund.have) : 0;
  const fundWallet = loan.fundWalletId
    ? ((walletsQuery.data?.wallets ?? []).find((w) => w.id === loan.fundWalletId) ?? null)
    : null;

  const planner = plannerQuery.data;
  const loanPlanEntry = planner?.loans.find((l) => l.id === loan.id) ?? null;
  const plannerResult = loanPlanEntry?.result ?? null;
  const plannerBill =
    plannerResult?.bills.find((b) => b.loanId === loan.id) ?? plannerResult?.bills[0] ?? null;
  const ownNextBill =
    isOwnerActive && loan.fundWalletId
      ? plannerBill
        ? { date: plannerBill.date, amount: plannerBill.estimate }
        : loan.state.nextInterestDate && loan.state.nextInterestEstimate > 0
          ? { date: loan.state.nextInterestDate, amount: loan.state.nextInterestEstimate }
          : loan.upcoming[0]
            ? { date: loan.upcoming[0].date, amount: loan.upcoming[0].amount }
            : null
      : null;
  const sameWalletLoans = loan.fundWalletId
    ? (loansQuery.data?.loans ?? []).filter(
        (l) =>
          l.paidBy === 'owner' &&
          !l.archivedAt &&
          !l.state.paidOff &&
          l.fundWalletId === loan.fundWalletId,
      )
    : [];
  const walletServesOnlyThisLoan =
    loansQuery.isSuccess &&
    sameWalletLoans.length <= 1 &&
    sameWalletLoans.every((l) => l.id === loan.id);
  const billSaved: number | null =
    loanPlanEntry !== null
      ? loanPlanEntry.saved
      : !plannerQuery.isPending && walletServesOnlyThisLoan && fund
        ? fund.have
        : null;
  const billReached = Boolean(ownNextBill && billSaved !== null && billSaved >= ownNextBill.amount);
  const nextAfterCoveredDate =
    billReached && ownNextBill
      ? (plannerResult?.bills.find((b) => b.date > ownNextBill.date)?.date ??
          (plannerResult?.loans[0]?.forDate && plannerResult.loans[0].forDate > ownNextBill.date
            ? plannerResult.loans[0].forDate
            : null))
      : null;
  const lumpAtMaturity = loan.endLump?.date === loan.endDate;
  const contractMaturity = t('loans.contractMaturity', { end: formatLoanMonthYear(loan.endDate) });
  let planRowText = t('loans.planner.rowUnset');
  if (!planner) {
    planRowText = plannerQuery.isError ? t('loans.planUnavailable') : t('common.loading');
  } else if (loanPlanEntry?.planLine) {
    const amount = formatMoney(plannerResult?.monthlyAmount ?? loanPlanEntry.planLine.perPayday, 'VND');
    planRowText = plannerResult?.endDate
      ? t('loans.planner.rowCurrent', { amount, end: formatLoanMonthYear(plannerResult.endDate) })
      : t('loans.planner.rowCurrentNoEnd', { amount });
  }

  const entryBase = `/entries/new?loan=${encodeURIComponent(loan.id)}`;

  const displayedBillDate = ownNextBill && billSaved !== null ? ownNextBill.date : null;
  const remainingUpcoming = loan.upcoming.filter((item) => item.date !== displayedBillDate);
  function recordInterest(date: string) {
    return (
      <Button
        variant="secondary"
        href={`${entryBase}&part=interest`}
        aria-label={t('loans.recordInterestFor', { date: formatLoanDayMonthSmart(date) })}
        className="min-h-11 px-3 text-xs shrink-0"
      >
        {t('loans.recordInterest')}
      </Button>
    );
  }

  return (
    <Screen
      title={loan.name}
      className="fsl-loan-detail"
      back="/recurring"
      right={
        <Link
          to={`/loans/${encodeURIComponent(loan.id)}/edit`}
          data-testid="loan-edit-link"
          aria-label={t('loans.formEditTitle')}
          title={t('loans.formEditTitle')}
          className="inline-flex items-center justify-center size-11 rounded-full text-muted-foreground hover:bg-muted no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="edit" size={18} />
        </Link>
      }
      bottomBar={
        !loan.state.paidOff ? (
          <Button
            variant="primary"
            block
            type="button"
            aria-haspopup="dialog"
            onClick={() => setPaymentSheetOpen(true)}
            data-testid="loan-record-payment"
          >
            {t('loans.recordPayment')}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4 w-full pb-4">
        {/* Hero summary card: principal left + end date */}
        <div className="rounded-xl bg-card p-5 border border-border flex flex-col gap-1.5">
          {loan.state.paidOff ? (
            <>
              <div className="flex items-center gap-2 text-lg font-semibold text-success">
                <Icon name="circleCheck" size={20} />
                <span>{t('loans.paidOff')}</span>
              </div>
              <div
                data-testid="loan-principal-left"
                className="text-sm text-muted-foreground tabular-nums"
              >
                {`${t('loans.principalLeftLabel')}: ${formatMoney(0, 'VND')}`}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-muted-foreground">
                  {t('loans.principalLeftLabel')}
                </span>
                {loan.paidBy === 'other' && (
                  <Pill tone="neutral">{t('loans.otherPayerBadge')}</Pill>
                )}
              </div>
              <div
                data-testid="loan-principal-left"
                className="text-3xl font-bold leading-tight tabular-nums text-foreground"
              >
                {formatMoney(loan.state.principalLeft, 'VND')}
              </div>
              <div
                className="flex flex-col gap-1 text-xs text-muted-foreground tabular-nums"
                data-testid="loan-end-date"
              >
                {loan.paidBy === 'other' && <div>{t('loans.otherPayerHeroMeta')}</div>}
                {isOwnerActive && plannerResult?.endDate && (
                  <div>{t('loans.planForecast', {
                    amount: formatMoney(plannerResult.monthlyAmount, 'VND'),
                    end: formatLoanMonthYear(plannerResult.endDate),
                  })}</div>
                )}
                {isOwnerActive && !lumpAtMaturity && <div>{contractMaturity}</div>}
                {loan.endLump && (
                  <div data-testid="loan-end-lump">
                    {plannerResult?.endDate && plannerResult.endDate < loan.endLump.date
                      ? t('loans.endLumpContractMeta', { date: formatFullDate(loan.endLump.date) })
                      : t(lumpAtMaturity ? 'loans.maturityLump' : 'loans.endLumpMeta', {
                          date: formatFullDate(loan.endLump.date),
                          amount: formatMoney(loan.endLump.amount, 'VND'),
                        })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Jade Mist change note after a rate or bank-figure update (always-mounted live status region) */}
        <div role="status" aria-live="polite" className={lastChange ? undefined : 'sr-only'}>
          {lastChange && (
            <div
              data-testid="loan-change-note"
              className="rounded-xl bg-secondary text-secondary-foreground px-4 py-3 text-sm tabular-nums"
            >
              {t('loans.changeSummary', {
                beforeInterest: formatMoney(lastChange.nextInterest[0], 'VND'),
                afterInterest: formatMoney(lastChange.nextInterest[1], 'VND'),
                beforeEnd: formatLoanMonthYear(lastChange.endDate[0]),
                afterEnd: formatLoanMonthYear(lastChange.endDate[1]),
              })}
              {lastChange.coverShort[1] > 0 &&
                t('loans.changeCoverShort', {
                  short: formatMoney(lastChange.coverShort[1], 'VND'),
                })}
            </div>
          )}
        </div>

        {/* Bank figure diff note */}
        {loan.state.figureDiff && loan.state.figureDiff.bank !== loan.state.figureDiff.app && (
          <div
            data-testid="loan-figure-diff"
            className="rounded-xl bg-secondary text-secondary-foreground px-4 py-3 text-xs tabular-nums"
          >
            {t('loans.bankSheetDiff', {
              bank: formatMoney(loan.state.figureDiff.bank, 'VND'),
              app: formatMoney(loan.state.figureDiff.app, 'VND'),
              diff: formatMoney(
                Math.abs(loan.state.figureDiff.bank - loan.state.figureDiff.app),
                'VND',
              ),
            })}
          </div>
        )}

        {/* Next interest bill against this loan's saved share (spec §18.4) */}
        {ownNextBill && billSaved !== null && (() => {
          const billLabel = t('loans.planner.nextBillLabel', {
            date: formatFullDate(ownNextBill.date),
          });
          const savedText = formatMoney(billSaved, 'VND');
          const billText = formatMoney(ownNextBill.amount, 'VND');
          const savedOfText = t('loans.planner.billSavedOf', {
            saved: savedText,
            bill: billText,
          });
          const [savedBefore, savedAfter] = t('loans.planner.billSavedOf', {
            saved: '__SAVED__',
            bill: billText,
          }).split('__SAVED__');
          return (
            <section
              data-testid="loan-next-bill"
              className="rounded-xl bg-card p-4 flex flex-col gap-2.5"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="m-0 text-sm font-semibold text-foreground tabular-nums">
                  {billLabel}
                </h2>
                {billReached && <Pill tone="success">{t('loans.billFullySaved')}</Pill>}
              </div>
              <span className="text-xs text-muted-foreground">{t('loans.upcomingInterestMeta')}</span>
              <GoalProgress
                pct={percent(billSaved, ownNextBill.amount)}
                reached={billReached}
                label={billLabel}
                valueText={savedOfText}
              />
              <p className="m-0 text-sm text-muted-foreground tabular-nums">
                {savedBefore}
                <span className="font-semibold text-foreground">{savedText}</span>
                {savedAfter}
              </p>
              {billReached && nextAfterCoveredDate && (
                <p
                  data-testid="loan-next-bill-after"
                  className="m-0 text-xs text-muted-foreground tabular-nums"
                >
                  {t('loans.planner.billReachedNext', {
                    next: formatFullDate(nextAfterCoveredDate),
                  })}
                </p>
              )}
              {recordInterest(ownNextBill.date)}
            </section>
          );
        })()}

        {/* Sắp tới */}
        {!loan.state.paidOff && remainingUpcoming.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
              {t('loans.upcomingTitle')}
            </h2>
            <div
              data-testid="loan-upcoming"
              className="rounded-xl bg-card divide-y divide-border overflow-hidden"
            >
              {remainingUpcoming.map((item, idx) => {
                const formattedDate = formatLoanDayMonthSmart(item.date);
                return (
                  <div
                    key={`${item.kind}-${item.date}-${idx}`}
                    className="flex items-center gap-3 px-4 py-3 min-h-14 text-foreground"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm text-foreground truncate">
                        {t('loans.upcomingInterest', { date: formattedDate })}
                      </div>
                      <div className="text-xs text-muted-foreground leading-snug">
                        {t('loans.upcomingInterestMeta')}
                      </div>
                    </div>
                    <Amount
                      value={item.amount}
                      approximate
                      size="sm"
                      tone="neutral"
                    />
                    {recordInterest(item.date)}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Fund cover, interest rate, and repayment plan rows */}
        <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
          {isOwnerActive && loan.fundWalletId && (
            <Link
              to={`/loans/funds/${encodeURIComponent(loan.fundWalletId)}`}
              data-testid="loan-fund-row"
              className="flex items-center gap-3 px-4 py-3 min-h-14 text-foreground no-underline hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
                <Icon name="piggyBank" size={18} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-foreground truncate">
                  {fundWallet?.name ?? t('loans.houseFund')}
                </div>
                {fund && (
                  <div className="text-xs text-muted-foreground leading-snug tabular-nums">
                    {t('loans.coverSub', {
                      months: String(fund.coverMonths),
                      stress: formatLoanRatePct(fund.stressMicro, lang),
                    })}
                  </div>
                )}
              </div>
              {fund && (
                <Pill
                  tone={coverShort > 0 ? 'warning' : 'success'}
                  data-testid="loan-cover-status"
                >
                  {coverShort > 0
                    ? t('loans.coverShort', { amount: formatMoney(coverShort, 'VND') })
                    : t('loans.coverOk')}
                </Pill>
              )}
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
            </Link>
          )}

          <button
            type="button"
            data-testid="loan-rate-row"
            onClick={() => setRateSheetOpen(true)}
            className="flex items-center gap-3 w-full px-4 py-3 min-h-14 text-left bg-transparent border-0 hover:bg-accent cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
              <Icon name="badge-percent" size={18} />
            </span>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-sm text-foreground">{t('loans.rateTitle')}</div>
              {latestRate && (
                <div className="text-xs text-muted-foreground truncate tabular-nums">
                  {t('loans.rateSummary', {
                    total: formatLoanRatePct(totalRateMicro, lang),
                    partA: formatLoanRatePct(latestRate.partAMicro, lang),
                    partB: formatLoanRatePct(latestRate.partBMicro, lang),
                    date: formatLoanMonthYear(latestRate.fromDate),
                  })}
                </div>
              )}
            </div>
            <Icon name="edit" size={16} className="text-muted-foreground shrink-0" />
          </button>

          {isOwnerActive && (
            <Link
              to="/loans/plans"
              data-testid="loan-plan-row"
              className="flex items-center gap-3 px-4 py-3 min-h-14 text-foreground no-underline hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
                <Icon name="sliders" size={18} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-foreground">
                  {t('loans.planRowTitle')}
                </div>
                <div className="text-xs text-muted-foreground truncate tabular-nums">
                  {planRowText}
                </div>
              </div>
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
            </Link>
          )}
          {isOwnerActive && plannerQuery.isError && (
            <Button variant="ghost" onClick={() => void plannerQuery.refetch()}>
              {t('common.retry')}
            </Button>
          )}
        </div>

        {/* Disbursement history */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="m-0 text-sm font-semibold text-muted-foreground">
              {t('loans.disbursementsTitle')}
            </h2>
            {!loan.archivedAt && (
              <button
                type="button"
                aria-haspopup="dialog"
                data-testid="loan-disburse-more"
                onClick={() => setDisburseSheetOpen(true)}
                className="inline-flex items-center gap-1 min-h-11 px-2 -mr-2 rounded-full bg-transparent border-0 text-sm font-semibold text-primary hover:bg-muted cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="plus" size={16} />
                <span>{t('loans.disburseMore')}</span>
              </button>
            )}
          </div>
          <div
            data-testid="loan-disbursements"
            className="rounded-xl bg-card divide-y divide-border overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 min-h-14">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-foreground">
                  {t('loans.disbursementOriginal')}
                </div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  {t('loans.disbursementOriginalMeta', { date: formatFullDate(loan.startDate) })}
                </div>
              </div>
              <span className="text-sm font-semibold text-foreground tabular-nums shrink-0">
                {formatMoney(loan.principal, 'VND')}
              </span>
            </div>

            {loan.disbursements.map((item, idx) => {
              const formattedDate = formatFullDate(item.date);
              const formattedAmount = formatMoney(item.amount, 'VND');
              const deleteLabel = t('loans.disbursementDeleteLabel', {
                amount: formattedAmount,
                date: formattedDate,
              });
              const rowBody = (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-foreground">
                      {t('loans.disbursementOrdinal', { n: idx + 2 })}
                    </div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      {formattedDate}
                    </div>
                  </div>
                  <span className="text-sm font-semibold text-foreground tabular-nums shrink-0">
                    {`+${formattedAmount}`}
                  </span>
                </>
              );
              return (
                <div
                  key={item.id}
                  data-testid={`loan-disbursement-item-${item.id}`}
                  className="flex items-center gap-1 min-h-14"
                >
                  {item.transactionId ? (
                    <Link
                      to={`/entries/${encodeURIComponent(item.transactionId)}`}
                      className="flex-1 min-w-0 flex items-center justify-between gap-3 pl-4 pr-2 py-3 min-h-14 text-foreground no-underline hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      {rowBody}
                    </Link>
                  ) : (
                    <div className="flex-1 min-w-0 flex items-center justify-between gap-3 pl-4 pr-2 py-3 min-h-14">
                      {rowBody}
                    </div>
                  )}
                  <button
                    type="button"
                    data-testid={`loan-disbursement-delete-${item.id}`}
                    aria-label={deleteLabel}
                    title={deleteLabel}
                    onClick={() => {
                      deleteDisbursement.reset();
                      setPendingDeleteDisbursement(item);
                    }}
                    className="size-11 mr-1.5 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-danger hover:bg-danger-soft bg-transparent border-0 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              );
            })}

            {loan.disbursements.length > 0 && (
              <div className="px-4 py-3 text-xs font-medium text-muted-foreground tabular-nums bg-muted">
                {t('loans.disbursedTotal', {
                  amount: formatMoney(loan.totalDisbursed, 'VND'),
                })}
              </div>
            )}
          </div>
        </section>

        {/* Paid list lives in Giao dịch, filtered by the loan's tag (spec §18.4) */}
        {paidTagId && (
          <Link
            to={`/transactions?tag=${encodeURIComponent(paidTagId)}`}
            data-testid="loan-paid-link"
            className="flex items-center gap-3 rounded-xl bg-card px-4 py-3 min-h-14 text-foreground no-underline hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
              <Icon name="receipt" size={18} />
            </span>
            <span className="flex-1 min-w-0 font-semibold text-sm text-foreground">
              {t('loans.viewPaid')}
            </span>
            <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
          </Link>
        )}

        {/* Ghost actions */}
        <div className="flex flex-col gap-1">
          <Button
            type="button"
            variant="ghost"
            block
            data-testid="loan-open-bank-figure"
            onClick={() => setBankSheetOpen(true)}
          >
            {t('loans.enterBankFigure')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            block
            data-testid="loan-open-schedule"
            onClick={() => setScheduleSheetOpen(true)}
          >
            {t('loans.contractSchedule')}
          </Button>
        </div>

        <p className="m-0 px-1 text-xs text-muted-foreground">{t('loans.disclaimer')}</p>
      </div>

      <Sheet
        open={paymentSheetOpen}
        onClose={() => setPaymentSheetOpen(false)}
        title={t('loans.recordPayment')}
      >
        <div className="flex flex-col gap-2">
          <Button variant="secondary" block href={`${entryBase}&part=principal`}>
            {t('loans.recordPrincipal')}
          </Button>
          <Button variant="secondary" block href={`${entryBase}&part=interest`}>
            {t('loans.recordInterest')}
          </Button>
        </div>
      </Sheet>

      <LoanDisbursementSheet
        open={disburseSheetOpen}
        onClose={() => setDisburseSheetOpen(false)}
        loan={loan}
      />

      <Modal
        open={pendingDeleteDisbursement !== null}
        onClose={() => setPendingDeleteDisbursement(null)}
        title={
          pendingDeleteDisbursement
            ? t('loans.disbursementDeleteTitle', {
                amount: formatMoney(pendingDeleteDisbursement.amount, 'VND'),
                date: formatFullDate(pendingDeleteDisbursement.date),
              })
            : t('transactions.delete')
        }
        describedBy="loan-disbursement-delete-desc"
        initialFocusRef={cancelDeleteDisbursementRef}
      >
        <div data-testid="loan-disbursement-delete-modal" className="flex flex-col gap-4">
          <p
            id="loan-disbursement-delete-desc"
            className="m-0 text-sm text-muted-foreground tabular-nums"
          >
            {(() => {
              const after = formatMoney(
                Math.max(
                  0,
                  loan.state.principalLeft - (pendingDeleteDisbursement?.amount ?? 0),
                ),
                'VND',
              );
              const entryWalletId = pendingDeleteEntryQuery.data?.entry.walletId ?? null;
              const walletName =
                (entryWalletId
                  ? (walletsQuery.data?.wallets ?? []).find((w) => w.id === entryWalletId)?.name
                  : null) ??
                fundWallet?.name ??
                null;
              return walletName
                ? t('loans.disbursementDeleteConfirmDetail', { after, wallet: walletName })
                : t('loans.disbursementDeleteConfirmNoWallet', { after });
            })()}
          </p>
          {deleteDisbursement.error && <InlineError error={deleteDisbursement.error} />}
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="danger"
              block
              data-testid="loan-disbursement-delete-confirm"
              loading={deleteDisbursement.isPending}
              onClick={() => {
                if (!pendingDeleteDisbursement || deleteDisbursement.isPending) return;
                deleteDisbursement.mutate(pendingDeleteDisbursement.id, {
                  onSuccess: () => setPendingDeleteDisbursement(null),
                });
              }}
            >
              {t('transactions.delete')}
            </Button>
            <button
              ref={cancelDeleteDisbursementRef}
              type="button"
              data-testid="loan-disbursement-delete-cancel"
              onClick={() => setPendingDeleteDisbursement(null)}
              className={cn(
                buttonVariants({ variant: 'ghost' }),
                'fsl-button fsl-button--ghost fsl-button--block w-full h-auto min-h-11 whitespace-normal py-2 text-center',
              )}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      </Modal>

      <LoanRateSheet
        open={rateSheetOpen}
        onClose={() => setRateSheetOpen(false)}
        loanId={loan.id}
        currentRate={
          latestRate
            ? { partAMicro: latestRate.partAMicro, partBMicro: latestRate.partBMicro }
            : null
        }
        onSaved={(res) => setLastChange(res.change)}
      />

      <BankFigureSheet
        open={bankSheetOpen}
        onClose={() => setBankSheetOpen(false)}
        loanId={loan.id}
        appPrincipalLeft={loan.state.principalLeft}
        figures={loan.figures}
        onSaved={(res) => setLastChange(res.change)}
        onDeleted={(res) => setLastChange(res.change)}
      />

      <Sheet
        open={scheduleSheetOpen}
        onClose={() => setScheduleSheetOpen(false)}
        title={t('loans.contractSchedule')}
      >
        <div data-testid="loan-schedule-sheet" className="flex flex-col gap-2">
          {loan.schedule.length > 1 && (
            <Button variant="secondary" onClick={() => {
              lastPaymentRef.current?.focus({ preventScroll: true });
              lastPaymentRef.current?.scrollIntoView({ block: 'nearest' });
            }}>
              {t('loans.jumpToFinal')}
            </Button>
          )}
          {loan.schedule.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t('loans.scheduleEmpty')}</p>
          ) : (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              {loan.schedule.map((row, index) => (
                <div
                  key={row.date}
                  ref={index === loan.schedule.length - 1 ? lastPaymentRef : undefined}
                  tabIndex={index === loan.schedule.length - 1 ? -1 : undefined}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground tabular-nums">
                      <time dateTime={row.date}>{formatLoanDate(row.date, lang)}</time>
                    </div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      {t('loans.planRowDetail', {
                        interest: formatMoney(row.interest, 'VND'),
                        principal: formatMoney(row.principal, 'VND'),
                      })}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <Amount value={row.payment} size="sm" tone="neutral" />
                    <div className="text-xs text-muted-foreground tabular-nums">
                      {t('loans.scheduleBalanceAfter', {
                        amount: formatMoney(row.balanceAfter, 'VND'),
                      })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Sheet>
    </Screen>
  );
}

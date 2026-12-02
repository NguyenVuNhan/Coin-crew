import { useMemo, useState, type JSX } from 'react';
import { Link, useParams } from 'react-router';
import {
  formatMoney,
  type ContractLoanPaymentPart,
  type ContractLoanPaymentView,
  type LoanChange,
  type LoanPlanKey,
} from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import {
  useDeleteLoanPayment,
  useLoan,
  useLoanFund,
  useLoanPlanner,
} from '@cc/web-data-access/contractLoans';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Screen } from '../components/Screen';
import {
  formatLoanDayMonth,
  formatLoanDayMonthSmart,
  formatLoanMonthYear,
} from '../components/loans/LoansSection';
import { formatLoanRatePct, latestLoanRate } from '../components/loans/loanRates';
import { LoanRateSheet } from '../components/loans/LoanRateSheet';
import { BankFigureSheet } from '../components/loans/BankFigureSheet';

function planName(key: LoanPlanKey, t: ReturnType<typeof useT>): string {
  switch (key) {
    case 'contract':
      return t('loans.plan.contract');
    case 'comfortable':
      return t('loans.plan.comfortable');
    case 'fastest':
      return t('loans.plan.fastest');
    case 'custom':
      return t('loans.plan.custom');
  }
}

function paymentPartLabel(part: ContractLoanPaymentPart, t: ReturnType<typeof useT>): string {
  switch (part) {
    case 'principal':
      return t('loans.partPrincipal');
    case 'interest':
      return t('loans.partInterest');
    case 'fee':
      return t('loans.partFee');
  }
}

export function LoanScreen(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  const [lang] = useLang();

  const loanQuery = useLoan(id);
  const loan = loanQuery.data?.loan;
  const isOwnerActive = Boolean(loan && loan.paidBy === 'owner' && !loan.state.paidOff);

  const fundQuery = useLoanFund(loan?.fundWalletId, {
    enabled: Boolean(isOwnerActive && loan?.fundWalletId),
  });
  const plannerQuery = useLoanPlanner({ enabled: isOwnerActive });
  const deletePayment = useDeleteLoanPayment(id ?? '');

  const [rateSheetOpen, setRateSheetOpen] = useState(false);
  const [bankSheetOpen, setBankSheetOpen] = useState(false);
  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [lastChange, setLastChange] = useState<LoanChange | null>(null);
  const [pendingDeletePayment, setPendingDeletePayment] =
    useState<ContractLoanPaymentView | null>(null);

  const adoptedPlan = useMemo(() => {
    const data = plannerQuery.data;
    if (!data?.adopted) return null;
    return data.plans.find((p) => p.key === data.adopted) ?? null;
  }, [plannerQuery.data]);

  const sortedPayments = useMemo(() => {
    if (!loan) return [];
    return [...loan.payments].sort((a, b) => b.date.localeCompare(a.date));
  }, [loan]);

  if (loanQuery.isPending) {
    return (
      <Screen title={t('loans.sectionTitle')} back="/allocation/plans">
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (loanQuery.error || !loan) {
    return (
      <Screen title={t('loans.sectionTitle')} back="/allocation/plans">
        <InlineError error={loanQuery.error} onRetry={loanQuery.refetch} />
      </Screen>
    );
  }

  const latestRate = latestLoanRate(loan.rates);
  const totalRateMicro = latestRate ? latestRate.partAMicro + latestRate.partBMicro : 0;
  const fund = fundQuery.data;
  const coverShort = fund ? Math.max(0, fund.target - fund.have) : 0;

  const endDateLine =
    loan.paidBy === 'other'
      ? t('loans.otherPayerHeroMeta')
      : adoptedPlan
        ? t('loans.endByPlan', {
            end: formatLoanMonthYear(adoptedPlan.endDate),
            plan: planName(adoptedPlan.key, t),
          })
        : t('loans.endByContract', { end: formatLoanMonthYear(loan.endDate) });

  const entryBase = `/entries/new?loan=${encodeURIComponent(loan.id)}`;

  return (
    <Screen
      title={loan.name}
      back="/allocation/plans"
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
            href={`${entryBase}&part=principal`}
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
                data-testid="loan-end-date"
                className="text-xs text-muted-foreground tabular-nums"
              >
                {endDateLine}
              </div>
              {loan.endLump && (
                <div
                  data-testid="loan-end-lump"
                  className="text-xs text-muted-foreground tabular-nums"
                >
                  {t('loans.endLumpMeta', {
                    date: formatLoanDayMonthSmart(loan.endLump.date),
                    amount: formatMoney(loan.endLump.amount, 'VND'),
                  })}
                </div>
              )}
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

        {/* Sắp tới */}
        {!loan.state.paidOff && loan.upcoming.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
              {t('loans.upcomingTitle')}
            </h2>
            <div
              data-testid="loan-upcoming"
              className="rounded-xl bg-card divide-y divide-border overflow-hidden"
            >
              {loan.upcoming.map((item, idx) => {
                const part = item.kind === 'interest' ? 'interest' : 'principal';
                const formattedDate = formatLoanDayMonthSmart(item.date);
                return (
                  <div
                    key={`${item.kind}-${item.date}-${idx}`}
                    className="flex items-center gap-3 px-4 py-3 min-h-14 text-foreground"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm text-foreground truncate">
                        {item.kind === 'interest'
                          ? t('loans.upcomingInterest', { date: formattedDate })
                          : t('loans.upcomingExtraPrincipal')}
                      </div>
                      <div className="text-xs text-muted-foreground leading-snug">
                        {item.kind === 'interest'
                          ? t('loans.upcomingInterestMeta', { date: formattedDate })
                          : adoptedPlan
                            ? t('loans.upcomingPlanMeta', { plan: planName(adoptedPlan.key, t) })
                            : formattedDate}
                      </div>
                    </div>
                    <Amount
                      value={item.amount}
                      approximate={item.kind === 'interest'}
                      size="sm"
                      tone="neutral"
                    />
                    <Button
                      variant="secondary"
                      href={`${entryBase}&part=${part}`}
                      className="min-h-11 px-3 text-xs gap-1 shrink-0"
                    >
                      <Icon name="plus" size={14} />
                      {t('loans.recordShort')}
                    </Button>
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
                <div className="font-semibold text-sm text-foreground">{t('loans.houseFund')}</div>
                {fund && (
                  <div className="text-xs text-muted-foreground truncate tabular-nums">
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
                  {adoptedPlan
                    ? t('loans.planRowCurrent', {
                        plan: planName(adoptedPlan.key, t),
                        amount: formatMoney(
                          plannerQuery.data?.adoptedLineAmount ?? adoptedPlan.monthlyExtra,
                          'VND',
                        ),
                      })
                    : t('loans.planRowNone')}
                </div>
              </div>
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" />
            </Link>
          )}
        </div>

        {/* Đã trả */}
        <section className="flex flex-col gap-2">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('loans.paidTitle')}
          </h2>
          <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
            {sortedPayments.length === 0 ? (
              <div className="px-4 py-3 text-sm text-muted-foreground">
                {t('loans.noPayments')}
              </div>
            ) : (
              sortedPayments.map((payment) => (
                <button
                  key={payment.id}
                  type="button"
                  data-testid={`loan-payment-row-${payment.id}`}
                  onClick={() => {
                    deletePayment.reset();
                    setPendingDeletePayment(payment);
                  }}
                  className="flex items-center justify-between gap-3 w-full px-4 py-3 min-h-12 text-left bg-transparent border-0 hover:bg-accent cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-foreground tabular-nums">
                      {`${formatLoanDayMonthSmart(payment.date)} · ${paymentPartLabel(payment.part, t)}`}
                    </div>
                    {payment.source === 'other' && (
                      <Pill tone="neutral" className="mt-1">
                        {t('loans.otherPayerBadge')}
                      </Pill>
                    )}
                  </div>
                  <Amount value={payment.amount} size="sm" tone="neutral" />
                </button>
              ))
            )}
          </div>
        </section>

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

      <Modal
        open={pendingDeletePayment !== null}
        onClose={() => setPendingDeletePayment(null)}
        title={t('loans.deletePaymentTitle')}
        describedBy="loan-payment-delete-desc"
      >
        <div data-testid="loan-payment-delete-modal" className="flex flex-col gap-4">
          {pendingDeletePayment && (
            <p id="loan-payment-delete-desc" className="m-0 text-sm text-muted-foreground tabular-nums">
              {t('loans.deletePaymentConfirm', {
                part: paymentPartLabel(pendingDeletePayment.part, t),
                amount: formatMoney(pendingDeletePayment.amount, 'VND'),
                date: formatLoanDayMonthSmart(pendingDeletePayment.date),
              })}
            </p>
          )}
          {deletePayment.error && <InlineError error={deletePayment.error} />}
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="danger"
              block
              data-testid="loan-payment-delete-confirm"
              loading={deletePayment.isPending}
              onClick={() => {
                if (!pendingDeletePayment || deletePayment.isPending) return;
                deletePayment.mutate(pendingDeletePayment.id, {
                  onSuccess: () => setPendingDeletePayment(null),
                });
              }}
            >
              {t('loans.deletePaymentCta')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              block
              data-testid="loan-payment-delete-cancel"
              onClick={() => setPendingDeletePayment(null)}
            >
              {t('loans.adoptConfirmCancel')}
            </Button>
          </div>
        </div>
      </Modal>

      <Sheet
        open={scheduleSheetOpen}
        onClose={() => setScheduleSheetOpen(false)}
        title={t('loans.contractSchedule')}
      >
        <div data-testid="loan-schedule-sheet" className="flex flex-col gap-2">
          {loan.schedule.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t('loans.scheduleEmpty')}</p>
          ) : (
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              {loan.schedule.map((row) => (
                <div
                  key={row.date}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground tabular-nums">
                      {formatLoanDayMonth(row.date)}/{row.date.slice(0, 4)}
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

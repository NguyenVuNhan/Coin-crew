import { useEffect, useId, useRef, useState } from 'react';
import {
  formatMoney,
  principalAt,
  type ContractLoanBase,
  type EntryReservationInput,
  type EntryView,
  type LoanExpenseAllocation,
  type LoanHistoryView,
  type LoanObligationView,
  type LoanOverview,
  type ReservationLot,
} from '@cc/core';
import { useLoanHistory, useLoanReadiness } from '@cc/web-data-access/contractLoans';
import { useT } from '@cc/web-i18n';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { AmountField } from '@cc/web-shared/components/AmountField';
import { cashLots } from '../ReservationFunding';
import { loanBaseline, parseLoanAmount } from './ManualLoanFields';
import { loanDateLabel } from './LoanReadinessCards';

const EXTRA = 'extra-principal';
const FEE = 'fee';
const INTEREST = 'unscheduled-interest';

const partLabels = {
  principal: 'loanManual.principal',
  interest: 'loanManual.interest',
  extraPrincipal: 'loanManual.extraPrincipal',
  fee: 'loanManual.fee',
} as const;
type Part = keyof typeof partLabels;
type PartText = Partial<Record<Part, string>>;

function remainingDue(due: LoanObligationView, original: EntryView['loanAllocation']) {
  return {
    principal: due.principal - due.paidPrincipal + (original?.dueId === due.id ? original.principal : 0),
    interest: due.interest - due.paidInterest + (original?.dueId === due.id ? original.interest : 0),
  };
}

function principalBeforePayment(history: LoanHistoryView, date: string, allocationId?: string) {
  return principalAt({
    anchors: history.anchors,
    draws: history.draws,
    payments: history.payments.filter(({ id }) => id !== allocationId)
      .map((payment) => ({ date: payment.date, amount: payment.principal + payment.extraPrincipal })),
  }, date);
}

function formatPartDefault(n: number): string {
  return n > 0 ? String(n) : '';
}

export function useEntryLoan({
  enabled, loans, entry, initialLoanId, initialDueId, initialPart, amount, date, walletId, fx, editing, reservationLots,
}: {
  enabled: boolean;
  loans: ContractLoanBase[];
  entry: (EntryView & EntryReservationInput) | null;
  initialLoanId: string | null;
  initialDueId: string | null;
  initialPart: string | null;
  amount: number | null;
  date: string;
  walletId: string | undefined;
  fx: boolean;
  editing: boolean;
  reservationLots?: readonly ReservationLot[];
}) {
  const original = entry?.loanAllocation;
  const [chosenLoan, setChosenLoan] = useState<string | null>();
  const loanId = chosenLoan === undefined ? original?.loanId ?? initialLoanId : chosenLoan;
  const loan = loans.find(({ id }) => id === loanId) ?? null;
  const [chosenPurpose, setPurpose] = useState<string>();
  const [parts, setParts] = useState<PartText>({});
  const [reserve, setReserve] = useState<{ walletId: string; value: string }>();
  const readiness = useLoanReadiness(enabled && loan && !loan.archivedAt ? loan.id : null);
  const history = useLoanHistory(enabled && loan && !loan.archivedAt ? loan.id : null);
  const changingLoan = Boolean(original && loanId !== original.loanId);
  const previousHistory = useLoanHistory(changingLoan ? original?.loanId : null);
  const sameLoan = loanId === original?.loanId ? original : undefined;
  const purpose = chosenPurpose ?? (sameLoan
    ? sameLoan.dueId ?? (sameLoan.fee && !sameLoan.extraPrincipal && !sameLoan.interest ? FEE : sameLoan.interest && !sameLoan.extraPrincipal ? INTEREST : EXTRA)
    : initialDueId ?? (initialPart === 'fee' ? FEE : initialPart === 'interest' ? INTEREST : initialPart === 'principal' ? EXTRA : ''));
  const dues = readiness.data?.obligations ?? [];
  const due = dues.find(({ id }) => id === purpose);
  const limits = due ? remainingDue(due, sameLoan) : null;
  const preservesParts = chosenPurpose === undefined && Boolean(sameLoan);
  const displayedParts: Part[] = due
    ? due.type === 'annual' ? ['principal', 'interest', 'extraPrincipal', 'fee'] : ['interest']
    : [
        ...(purpose === EXTRA ? ['extraPrincipal' as const] : []),
        ...(purpose === FEE || (preservesParts && sameLoan?.fee) ? ['fee' as const] : []),
        ...(purpose === INTEREST || (preservesParts && sameLoan?.interest) ? ['interest' as const] : []),
      ];
  const isSinglePart = displayedParts.length === 1;
  const defaults = {
    principal: limits?.principal ?? 0,
    interest: due ? limits?.interest ?? 0 : amount ?? 0,
    extraPrincipal: due ? 0 : amount ?? 0,
    fee: due ? 0 : amount ?? 0,
  };
  const values = Object.fromEntries(displayedParts.map((key) => {
    if (isSinglePart) {
      return [key, formatPartDefault(amount ?? 0)];
    }
    const raw = parts[key];
    if (raw !== undefined) return [key, raw];
    return [key, formatPartDefault(preservesParts ? sameLoan?.[key] ?? 0 : defaults[key])];
  })) as PartText;
  const parsed = {
    principal: displayedParts.includes('principal') ? parseLoanAmount(values.principal || '0') : 0,
    interest: displayedParts.includes('interest') ? parseLoanAmount(values.interest || '0') : 0,
    extraPrincipal: displayedParts.includes('extraPrincipal') ? parseLoanAmount(values.extraPrincipal || '0') : 0,
    fee: displayedParts.includes('fee') ? parseLoanAmount(values.fee || '0') : 0,
  };
  const principal = parsed.principal ?? 0;
  const interest = parsed.interest ?? 0;
  const extraPrincipal = parsed.extraPrincipal ?? 0;
  const fee = parsed.fee ?? 0;
  const total = principal + interest + extraPrincipal + fee;
  const baseline = history.data && loanBaseline(history.data);
  const countsPriorPrincipal = Boolean(sameLoan && (sameLoan.principal || sameLoan.extraPrincipal));
  const affectsPrincipal = Boolean(principal || extraPrincipal || countsPriorPrincipal);
  const strictBackdate = Boolean(baseline && affectsPrincipal && (
    date < baseline.date || (countsPriorPrincipal && entry && entry.date < baseline.date)
  ));
  const sameDayBaseline = Boolean(baseline && affectsPrincipal && !strictBackdate && (
    date === baseline.date || (countsPriorPrincipal && entry && entry.date === baseline.date)
  ));
  const oldBaseline = previousHistory.data && loanBaseline(previousHistory.data);
  const previousBackdate = Boolean(changingLoan && original && (original.principal || original.extraPrincipal) &&
    oldBaseline && entry && entry.date < oldBaseline.date);
  const previousSameDay = Boolean(changingLoan && original && (original.principal || original.extraPrincipal) &&
    oldBaseline && entry && entry.date === oldBaseline.date);
  const availablePrincipal = history.data
    ? principalBeforePayment(history.data, date, sameLoan?.id)
    : readiness.data?.outstandingPrincipal ?? 0;
  const baselinePrincipal = sameDayBaseline
    ? Math.max(0, availablePrincipal - principal - extraPrincipal)
    : undefined;
  const previousBaselinePrincipal = previousSameDay && oldBaseline && previousHistory.data
    ? principalBeforePayment(previousHistory.data, oldBaseline.date, original?.id)
    : undefined;

  const originalReserve = entry?.reservationPayments?.[0];
  const originalReleases = entry?.reservationReleases ?? [];
  const originalDebitUnchanged = entry?.walletId === walletId && entry?.date === date && entry?.amount === amount;
  const existingReleaseAmount = originalReleases.reduce((sum, release) => sum + release.amount, 0);
  const canUseReserve = Boolean(readiness.data?.reservationId && (due?.type === 'annual' || extraPrincipal));
  const holdsCash = (wallet: LoanOverview['holdingsByWallet'][number]) => wallet.holdings
    .filter((holding) => holding.kind === 'cash' && holding.availableNow)
    .reduce((sum, holding) => sum + holding.amount, 0);
  const wallets = readiness.data?.holdingsByWallet ?? [];
  const matching = reservationLots
    ? cashLots(reservationLots, walletId, date)
      .filter(({ location }) => location.purposeId === readiness.data?.reservationId)
      .reduce((sum, lot) => sum + lot.amount, 0)
    : wallets.filter((wallet) => wallet.walletId === walletId).reduce((sum, wallet) => sum + holdsCash(wallet), 0);
  const matchingElsewhere = wallets.some((wallet) => wallet.walletId !== walletId && holdsCash(wallet) > 0);
  const previousInThisWallet = sameLoan && walletId === entry?.walletId ? originalReserve?.amount ?? 0 : 0;
  const maxReserve = canUseReserve ? Math.min(matching + previousInThisWallet, Math.max(0, total - existingReleaseAmount)) : 0;
  const reserveText = reserve?.walletId === walletId && reserve ? reserve.value
    : formatPartDefault(editing ? previousInThisWallet : maxReserve);
  const reservedAmount = canUseReserve ? parseLoanAmount(reserveText || '0') : 0;
  const preservesReserve = editing && reserve === undefined && (
    !originalReserve || (sameLoan && canUseReserve && previousInThisWallet === originalReserve.amount)
  );
  const previousLoanRevision = changingLoan ? previousHistory.data?.revision : undefined;
  const loadError = readiness.isError || history.isError || previousHistory.isError;
  const loanReady = Boolean(loan && readiness.data && history.data && !loadError);
  const overPrincipal = principal + extraPrincipal > availablePrincipal;
  const overDue = Boolean(due && limits && (principal > limits.principal || interest > limits.interest || principal + interest <= 0));
  const mismatch = amount !== null && total > 0 && total !== amount;
  const overReserve = canUseReserve && (reservedAmount === null || reservedAmount > maxReserve);
  const validParts = displayedParts.length > 0 && !Object.values(parsed).includes(null) &&
    Number.isSafeInteger(total) && total > 0 && total === amount &&
    !overPrincipal && !overDue;
  const canSave = enabled && !fx && loanReady && validParts && !strictBackdate && !previousBackdate && !overReserve;
  const allocation: LoanExpenseAllocation | null = loan && history.data && canSave ? {
    loanId: loan.id, dueId: due?.id ?? null, principal, extraPrincipal, interest, fee,
    revision: history.data.revision,
    ...(baselinePrincipal === undefined ? {} : { baselinePrincipal }),
    ...(preservesReserve || reservedAmount === null ? {} : { reservedAmount }),
  } : null;

  const selectLoan = (id: string | null) => {
    setChosenLoan(id);
    setPurpose(id === original?.loanId ? undefined : '');
    setParts({});
    setReserve(undefined);
  };

  const retry = () => {
    if (readiness.isError) void readiness.refetch();
    if (history.isError) void history.refetch();
    if (previousHistory.isError) void previousHistory.refetch();
  };

  return {
    loanId, loan, original, purpose, dues, due, limits, values, parsed, displayedParts, isSinglePart,
    selectLoan, isOther: false,
    ready: loanReady, loadError, loadErrorObject: readiness.error ?? history.error ?? previousHistory.error,
    retry, validParts, total, amount,
    overPrincipal, overDue, mismatch, overReserve,
    strictBackdate: strictBackdate ? baseline : undefined,
    previousBackdate: previousBackdate ? oldBaseline : undefined,
    refreshing: readiness.isFetching || history.isFetching || previousHistory.isFetching,
    selectPurpose: (value: string) => { setPurpose(value); setParts({}); setReserve(undefined); },
    setPart: (key: Part, value: string) => setParts((current) => ({ ...current, [key]: value })),
    allocation,
    blocked: Boolean(
      ((enabled && loanId) && !allocation) ||
      (original && (!enabled || fx || (changingLoan && previousLoanRevision === undefined))) ||
      previousBackdate
    ),
    previousLoanRevision,
    previousBaselinePrincipal,
    undoBaselinePrincipal: sameDayBaseline && baseline && history.data
      ? principalBeforePayment(history.data, baseline.date, sameLoan?.id) : undefined,
    undoPreviousBaselinePrincipal: previousSameDay && oldBaseline && previousHistory.data
      ? principalBeforePayment(previousHistory.data, oldBaseline.date, original?.id) : undefined,
    canUseReserve, maxReserve, reserveText, reservedAmount: reservedAmount ?? 0, matchingElsewhere,
    setReserve: (value: string) => setReserve({ walletId: walletId ?? '', value }),
    fundingReturns: Boolean(originalReserve && changingLoan && (loanId || !originalDebitUnchanged)),
    usedMatchingCash: Boolean(originalReserve),
    unlinkReleases: originalReserve && originalDebitUnchanged ? [...originalReleases, originalReserve] : undefined,
    funding: [...originalReleases, ...(entry?.reservationPayments ?? [])],
    availablePrincipal,
  };
}

export interface EntryLoanRowProps {
  loans: ContractLoanBase[];
  payment: ReturnType<typeof useEntryLoan>;
  editing: boolean;
  eligible: boolean;
  reservationNames: ReadonlyMap<string, string>;
  onUseTotal(amount: number): void;
  fundingShortfall: number;
  reconfirm?: () => void;
}

export function EntryLoanRow({
  loans, payment, editing, eligible, reservationNames, onUseTotal, fundingShortfall, reconfirm,
}: EntryLoanRowProps) {
  const t = useT();
  const errorId = useId();
  const reserveHintId = useId();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [purposeOpen, setPurposeOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [showExtraFields, setShowExtraFields] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const purposeRef = useRef<HTMLButtonElement>(null);
  const focusPurpose = useRef(false);
  const { loan, original, selectLoan, values, dues, strictBackdate, previousBackdate } = payment;
  const vnd = (amount: number) => formatMoney(amount, 'VND');
  const activeLoans = loans.filter((item) => !item.archivedAt);
  const canSwitchLoan = !loan || activeLoans.length > 1;
  const showExtras = showExtraFields || Boolean(payment.parsed.extraPrincipal || payment.parsed.fee);

  useEffect(() => {
    if (focusPurpose.current && payment.ready && purposeRef.current) {
      focusPurpose.current = false;
      purposeRef.current.focus();
    }
  }, [payment.ready]);

  if (!loans.length && !original && !payment.loanId) return null;

  const chooseLoan = (id: string) => {
    if (id === loan?.id) {
      setPickerOpen(false);
      return;
    }
    focusPurpose.current = true;
    setShowExtraFields(false);
    selectLoan(id);
    setPickerOpen(false);
  };

  const choosePurpose = (value: string) => {
    payment.selectPurpose(value);
    setShowExtraFields(false);
    setPurposeOpen(false);
    const due = dues.find(({ id }) => id === value);
    if (!editing && payment.amount === null && due) {
      const limits = remainingDue(due, loan?.id === original?.loanId ? original : undefined);
      onUseTotal(limits.principal + limits.interest);
    }
  };

  const purposeSummary = payment.due
    ? `${t(payment.due.type === 'annual' ? 'loanManual.annual' : 'loanManual.monthly')} · ${loanDateLabel(payment.due.date)}`
    : payment.purpose === EXTRA ? t('loanManual.extraPrincipal')
      : payment.purpose === FEE ? t('loanManual.fee')
        : payment.purpose === INTEREST ? t('loanManual.interest')
          : null;

  const clearLoan = () => {
    focusPurpose.current = false;
    setShowExtraFields(false);
    selectLoan(null);
    setUnlinkOpen(false);
  };

  const unpaidDues = dues.filter((due) => {
    const limits = remainingDue(due, loan?.id === original?.loanId ? original : undefined);
    return due.id === payment.purpose || limits.principal > 0 || limits.interest > 0;
  });

  const errorMessage = (() => {
    if (strictBackdate) return t('loanExpense.errBackdate', { date: loanDateLabel(strictBackdate.date) });
    if (previousBackdate) return t('loanExpense.errBackdate', { date: loanDateLabel(previousBackdate.date) });
    if (fundingShortfall > 0) return t('loanExpense.shortfall', { amount: vnd(fundingShortfall) });
    if (payment.overReserve) return t('loanExpense.errOverReserve', { limit: vnd(payment.maxReserve) });
    if (!payment.purpose) return null;
    if (payment.overPrincipal) return t('loanExpense.errOverPrincipal', { limit: vnd(payment.availablePrincipal) });
    if (payment.overDue) return t('loanExpense.errOverDue');
    if (payment.mismatch && payment.amount !== null) {
      return t('loanExpense.errMismatch', { total: vnd(payment.total), expense: vnd(payment.amount) });
    }
    if (!payment.validParts && payment.amount !== null) return t('loanExpense.checkAmounts');
    return null;
  })();

  const remainingAfter = Math.max(
    0,
    payment.availablePrincipal - (payment.parsed.principal ?? 0) - (payment.parsed.extraPrincipal ?? 0),
  );
  const annualParts: Part[] = payment.due?.type === 'annual'
    ? (showExtras ? ['principal', 'interest', 'extraPrincipal', 'fee'] : ['principal', 'interest'])
    : [];

  return (
    <div>
      {!loan && !payment.loanId ? (
        <button
          ref={triggerRef}
          type="button"
          data-testid="entry-loan-row"
          aria-haspopup={activeLoans.length > 1 ? 'dialog' : undefined}
          aria-expanded={activeLoans.length > 1 ? pickerOpen : undefined}
          onClick={() => {
            if (activeLoans.length === 1) chooseLoan(activeLoans[0]!.id);
            else setPickerOpen(true);
          }}
          className="flex w-full min-h-11 items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none cursor-pointer bg-transparent border-0"
        >
          <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground shrink-0">
            <Icon name="house" size={18} className="text-muted-foreground shrink-0" />
            <span>{t('loans.entrySection')}</span>
          </span>
          <span className="flex min-w-0 items-center gap-1 text-base font-medium text-muted-foreground">
            <span className="truncate">{t('loanExpense.none')}</span>
            <Icon name="chevronRight" size={18} className="shrink-0" />
          </span>
        </button>
      ) : (
        <>
          <div className="flex min-h-11 items-center justify-between gap-2 px-4 py-2">
            {canSwitchLoan ? (
              <button
                ref={triggerRef}
                type="button"
                data-testid="entry-loan-row"
                aria-haspopup="dialog"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen(true)}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg border-0 bg-transparent px-0 text-left text-sm font-semibold text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Icon name="house" size={16} />
                </span>
                <span className="min-w-0 flex-1 break-words">{loan?.name ?? t('loans.entrySection')}</span>
                <Icon name="chevronDown" size={18} className="shrink-0 text-muted-foreground" />
              </button>
            ) : (
              <div data-testid="entry-loan-row" className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-sm font-semibold text-foreground">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Icon name="house" size={16} />
                </span>
                <span className="min-w-0 flex-1 break-words">{loan?.name ?? t('loans.entrySection')}</span>
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              aria-label={t('loanExpense.removeLoan')}
              onClick={() => original ? setUnlinkOpen(true) : clearLoan()}
            >
              <Icon name="x" size={18} />
            </Button>
          </div>

          <div className="grid gap-3 border-t border-border px-4 py-3">
            {payment.funding.map(({ reservationId, amount }, index) => (
              <p key={`${reservationId}:${index}`} className="m-0 text-xs tabular-nums text-muted-foreground">
                {t('loanExpense.priorFunding', { amount: vnd(amount), purpose: reservationNames.get(reservationId) ?? t('reservation.reservedFunds') })}
              </p>
            ))}
            {payment.fundingReturns && (
              <p className="m-0 text-xs text-muted-foreground">{t('loanExpense.relinkFunding')}</p>
            )}
            {reconfirm && (
              <div className="space-y-2 rounded-lg bg-warning-soft p-3 text-sm text-warning-foreground" role="alert">
                <p className="m-0">{t('loanExpense.reconfirmHint')}</p>
                <Button type="button" variant="secondary" disabled={payment.refreshing} onClick={reconfirm}>
                  {t('loanExpense.confirmUpdated')}
                </Button>
              </div>
            )}
            {payment.loanId && !payment.ready && (
              !eligible ? (
                <p className="m-0 text-sm text-muted-foreground" role="status">{t('loanExpense.vndOnly')}</p>
              ) : loan?.archivedAt ? (
                <p className="m-0 text-sm text-danger" role="alert">{t('loanExpense.archivedLoan')}</p>
              ) : payment.loadError ? (
                <InlineError error={payment.loadErrorObject ?? new Error(t('loanExpense.readyError'))} onRetry={payment.retry} />
              ) : (
                <div className="space-y-2" role="status" aria-label={t('common.loading')}>
                  <Skeleton className="h-11 w-full rounded-lg" />
                  <Skeleton className="h-4 w-2/3 rounded" />
                </div>
              )
            )}
            {payment.ready && (
              <>
                <button
                  ref={purposeRef}
                  type="button"
                  data-testid="entry-loan-purpose-row"
                  aria-haspopup="dialog"
                  aria-expanded={purposeOpen}
                  onClick={() => setPurposeOpen(true)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-input bg-background px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  <span className="text-sm font-medium text-muted-foreground shrink-0">
                    {t('loanExpense.purpose')}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                    <span className={purposeSummary ? 'truncate text-foreground' : 'truncate font-normal text-muted-foreground'}>
                      {purposeSummary ?? t('loanExpense.choosePurpose')}
                    </span>
                    <Icon name="chevronRight" size={18} className="shrink-0 text-muted-foreground" />
                  </span>
                </button>

                {payment.due?.type === 'annual' && (
                  <div className="grid gap-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      {annualParts.map((part) => (
                        <AmountField
                          key={part}
                          stacked
                          currency="VND"
                          label={t(partLabels[part])}
                          value={values[part] ?? ''}
                          onChange={(next) => payment.setPart(part, next)}
                          parseValue={parseLoanAmount}
                          errorId={errorMessage ? errorId : undefined}
                        />
                      ))}
                    </div>
                    {!showExtras && (
                      <div className="flex justify-start">
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-9 px-2 text-xs text-primary"
                          onClick={() => setShowExtraFields(true)}
                        >
                          <Icon name="plus" size={14} />
                          {t('loanExpense.addExtraOrFee')}
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {payment.limits && (
                  <p className="m-0 text-xs tabular-nums text-muted-foreground">
                    {payment.due?.type === 'annual' && `${t('loanManual.principal')} ${vnd(payment.limits.principal)} · `}
                    {t('loanManual.interest')} {vnd(payment.limits.interest)} · {t('loanManual.remaining')}
                  </p>
                )}

                {!payment.isSinglePart && payment.due?.type === 'annual' && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold tabular-nums">
                      {t('loanExpense.paymentTotal', { amount: vnd(payment.total) })}
                    </span>
                    {payment.total > 0 && payment.total !== payment.amount && (
                      <Button type="button" variant="secondary" onClick={() => onUseTotal(payment.total)}>
                        {t('loanExpense.useTotal', { amount: vnd(payment.total) })}
                      </Button>
                    )}
                  </div>
                )}

                <div
                  data-testid="entry-loan-remaining"
                  className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm"
                >
                  <span className="text-muted-foreground">
                    {t('loans.remainingAfter', { amount: '' }).replace(/[:\s]+$/, '')}
                  </span>
                  <Amount value={remainingAfter} size="sm" />
                </div>

                {payment.canUseReserve && (payment.maxReserve > 0 || payment.reservedAmount > 0 || payment.matchingElsewhere) && (
                  <div className="grid gap-1.5 border-t border-border pt-3">
                    <AmountField
                      stacked
                      currency="VND"
                      label={t('loanExpense.useReserved')}
                      value={payment.reserveText}
                      onChange={(next) => payment.setReserve(next)}
                      parseValue={parseLoanAmount}
                      describedBy={reserveHintId}
                      errorId={payment.overReserve ? errorId : undefined}
                    />
                    <p id={reserveHintId} className="m-0 text-xs tabular-nums text-muted-foreground">
                      {t('loanExpense.fundingLimit', { amount: vnd(payment.maxReserve) })}
                    </p>
                    {payment.matchingElsewhere && (
                      <p className="m-0 text-xs text-muted-foreground">{t('loanExpense.otherWallet')}</p>
                    )}
                  </div>
                )}

                {errorMessage && (
                  <div id={errorId} role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                    <span>{errorMessage}</span>
                    {(strictBackdate || previousBackdate) && loan && (
                      <Button variant="ghost" href={`/loans/${encodeURIComponent(loan.id)}`} className="h-8 px-2 text-xs">
                        {t('loanExpense.openLoan')}
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {purposeOpen && (
        <Sheet open onClose={() => setPurposeOpen(false)} title={t('loanExpense.purpose')} finalFocusRef={purposeRef}>
          <div className="space-y-4">
            {unpaidDues.length > 0 && (
              <div className="space-y-1.5">
                <p className="m-0 px-1 text-xs font-semibold text-muted-foreground">{t('loanExpense.scheduledGroup')}</p>
                <div className="divide-y divide-border rounded-xl bg-card">
                  {unpaidDues.map((due) => {
                    const lim = remainingDue(due, loan?.id === original?.loanId ? original : undefined);
                    const dueTotal = lim.principal + lim.interest;
                    const selected = due.id === payment.purpose;
                    return (
                      <button
                        key={due.id}
                        type="button"
                        data-testid={`entry-loan-purpose-option-${due.id}`}
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => choosePurpose(due.id)}
                        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border-0 bg-transparent px-4 py-2.5 text-left hover:bg-accent cursor-pointer"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-foreground">
                            {t(due.type === 'annual' ? 'loanManual.annual' : 'loanManual.monthly')}
                          </span>
                          <span className="block text-xs tabular-nums text-muted-foreground">
                            {loanDateLabel(due.date)}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <Amount value={dueTotal} size="sm" />
                          {selected && <Icon name="check" size={18} className="shrink-0 text-primary" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <p className="m-0 px-1 text-xs font-semibold text-muted-foreground">{t('loanExpense.otherGroup')}</p>
              <div className="divide-y divide-border rounded-xl bg-card">
                {[
                  { value: EXTRA, label: t('loanManual.extraPrincipal') },
                  { value: FEE, label: t('loanManual.fee') },
                  { value: INTEREST, label: t('loanManual.interest') },
                ].map((option) => {
                  const selected = option.value === payment.purpose;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      data-testid={`entry-loan-purpose-option-${option.value}`}
                      aria-current={selected ? 'true' : undefined}
                      onClick={() => choosePurpose(option.value)}
                      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border-0 bg-transparent px-4 py-2.5 text-left text-sm font-semibold text-foreground hover:bg-accent cursor-pointer"
                    >
                      <span>{option.label}</span>
                      {selected && <Icon name="check" size={18} className="shrink-0 text-primary" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Sheet>
      )}

      {pickerOpen && (
        <Sheet open onClose={() => setPickerOpen(false)} title={t('loans.entrySection')} finalFocusRef={triggerRef}>
          <div className="divide-y divide-border rounded-xl bg-card">
            {activeLoans.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`entry-loan-option-${item.id}`}
                onClick={() => chooseLoan(item.id)}
                aria-current={item.id === loan?.id ? 'true' : undefined}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-4 py-2 text-left text-sm font-semibold hover:bg-accent"
              >
                <span className="min-w-0 break-words">{item.name}</span>
                {item.id === loan?.id && <Icon name="check" size={18} className="shrink-0 text-primary" />}
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {unlinkOpen && (
        <Modal open onClose={() => setUnlinkOpen(false)} title={t('loanExpense.unlinkTitle')}>
          <p className="text-sm text-muted-foreground">
            {t(payment.usedMatchingCash ? 'loanExpense.unlinkRelease' : 'loanExpense.unlinkBody')}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setUnlinkOpen(false)}>{t('common.cancel')}</Button>
            <Button type="button" variant="danger" onClick={clearLoan}>{t('loanExpense.unlink')}</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

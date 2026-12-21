import { useEffect, useRef, useState } from 'react';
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
  type ReservationFunding,
  type ReservationLot,
} from '@cc/core';
import { useLoanHistory, useLoanReadiness } from '@cc/web-data-access/contractLoans';
import { useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { BaselineField, loanBaseline, parseLoanAmount } from './ManualLoanFields';
import { loanDateLabel } from './LoanReadinessCards';
import { cashLots } from '../ReservationFunding';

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
  const [source, setSource] = useState<'wallet' | 'other'>('wallet');
  const [reserve, setReserve] = useState<{ walletId: string; value: string }>();
  const [baselineText, setBaselineText] = useState('');
  const [previousBaselineText, setPreviousBaselineText] = useState('');
  const isOther = !editing && enabled && Boolean(loan) && source === 'other';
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
  const defaults = {
    principal: limits?.principal ?? 0,
    interest: due ? limits?.interest ?? 0 : amount ?? 0,
    extraPrincipal: due ? 0 : amount ?? 0,
    fee: due ? 0 : amount ?? 0,
  };
  const values = Object.fromEntries(displayedParts.map((key) => [
    key, parts[key] ?? String(preservesParts ? sameLoan?.[key] ?? 0 : defaults[key]),
  ])) as PartText;
  const parsed = {
    principal: parseLoanAmount(values.principal || '0'),
    interest: parseLoanAmount(values.interest || '0'),
    extraPrincipal: parseLoanAmount(values.extraPrincipal || '0'),
    fee: parseLoanAmount(values.fee || '0'),
  };
  const principal = parsed.principal ?? 0;
  const interest = parsed.interest ?? 0;
  const extraPrincipal = parsed.extraPrincipal ?? 0;
  const fee = parsed.fee ?? 0;
  const total = principal + interest + extraPrincipal + fee;
  const baseline = history.data && loanBaseline(history.data);
  const countsPriorPrincipal = Boolean(sameLoan && (sameLoan.principal || sameLoan.extraPrincipal));
  const needsBaseline = Boolean(baseline && (
    ((principal || extraPrincipal || countsPriorPrincipal) && date <= baseline.date) ||
    (countsPriorPrincipal && entry && entry.date <= baseline.date)
  ));
  const oldBaseline = previousHistory.data && loanBaseline(previousHistory.data);
  const needsOldBaseline = Boolean(changingLoan && original && (original.principal || original.extraPrincipal) &&
    oldBaseline && entry && entry.date <= oldBaseline.date);
  const baselinePrincipal = needsBaseline ? parseLoanAmount(baselineText) : undefined;
  const previousBaselinePrincipal = needsOldBaseline ? parseLoanAmount(previousBaselineText) : undefined;
  const availablePrincipal = history.data
    ? principalBeforePayment(history.data, date, sameLoan?.id)
    : readiness.data?.outstandingPrincipal ?? 0;
  const originalReserve = entry?.reservationPayments?.[0];
  const originalReleases = entry?.reservationReleases ?? [];
  const originalDebitUnchanged = entry?.walletId === walletId && entry?.date === date && entry?.amount === amount;
  const existingReleaseAmount = originalReleases.reduce((sum, release) => sum + release.amount, 0);
  const canUseReserve = Boolean(!isOther && readiness.data?.reservationId && (due?.type === 'annual' || extraPrincipal));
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
    : String(editing ? previousInThisWallet : maxReserve);
  const reservedAmount = canUseReserve ? parseLoanAmount(reserveText || '0') : 0;
  const preservesReserve = editing && reserve === undefined && (
    !originalReserve || (sameLoan && canUseReserve && previousInThisWallet === originalReserve.amount)
  );
  const previousLoanRevision = changingLoan ? previousHistory.data?.revision : undefined;
  const loadError = readiness.isError || history.isError || previousHistory.isError;
  const loanReady = Boolean(loan && readiness.data && history.data && !loadError);
  const principalLimit = baselinePrincipal ?? availablePrincipal;
  const validParts = displayedParts.length > 0 && !Object.values(parsed).includes(null) &&
    Number.isSafeInteger(total) && total > 0 && (isOther || total === amount) &&
    (principal + extraPrincipal <= principalLimit || (needsBaseline && baselinePrincipal !== null)) &&
    (!due || (principal + interest > 0 && limits && principal <= limits.principal && interest <= limits.interest));
  const canSave = enabled && !fx && loanReady && validParts && baselinePrincipal !== null &&
    reservedAmount !== null && reservedAmount <= maxReserve;
  const allocation: LoanExpenseAllocation | null = loan && history.data && canSave ? {
    loanId: loan.id, dueId: due?.id ?? null, principal, extraPrincipal, interest, fee,
    revision: history.data.revision,
    ...(baselinePrincipal === undefined || baselinePrincipal === null ? {} : { baselinePrincipal }),
    ...(isOther || preservesReserve || reservedAmount === null ? {} : { reservedAmount }),
  } : null;

  const selectLoan = (id: string | null) => {
    setChosenLoan(id);
    setPurpose(id === original?.loanId ? undefined : '');
    setParts({});
    setReserve(undefined);
    setSource('wallet');
    setBaselineText('');
  };

  return {
    loanId, loan, original, purpose, dues, due, limits, values, parsed, selectLoan, isOther, setSource,
    ready: loanReady, loadError, validParts, total, amount,
    refreshing: readiness.isFetching || history.isFetching || previousHistory.isFetching,
    selectPurpose: (value: string) => { setPurpose(value); setParts({}); setReserve(undefined); },
    setPart: (key: Part, value: string) => setParts((current) => ({ ...current, [key]: value })),
    allocation,
    blocked: Boolean(
      ((enabled && loanId) && !allocation) ||
      (original && (!enabled || fx || (changingLoan && previousLoanRevision === undefined))) ||
      previousBaselinePrincipal === null
    ),
    previousLoanRevision,
    previousBaselinePrincipal,
    baseline: needsBaseline ? baseline : undefined,
    previousBaseline: needsOldBaseline ? oldBaseline : undefined,
    baselineText, setBaselineText, previousBaselineText, setPreviousBaselineText,
    undoBaselinePrincipal: needsBaseline && baseline && history.data
      ? principalBeforePayment(history.data, baseline.date) : undefined,
    undoPreviousBaselinePrincipal: needsOldBaseline && oldBaseline && previousHistory.data
      ? principalBeforePayment(previousHistory.data, oldBaseline.date) : undefined,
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const purposeRef = useRef<HTMLSelectElement>(null);
  const focusPurpose = useRef(false);
  const { loan, original, selectLoan, values, dues, baseline, previousBaseline } = payment;
  const vnd = (amount: number) => formatMoney(amount, 'VND');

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
    selectLoan(id);
    setPickerOpen(false);
  };
  const choosePurpose = (value: string) => {
    payment.selectPurpose(value);
    const due = dues.find(({ id }) => id === value);
    if (!editing && payment.amount === null && due) {
      const limits = remainingDue(due, loan?.id === original?.loanId ? original : undefined);
      onUseTotal(limits.principal + limits.interest);
    }
  };
  const clearLoan = () => {
    focusPurpose.current = false;
    selectLoan(null);
    setUnlinkOpen(false);
  };

  return (
    <section className="rounded-xl bg-card">
      <div className="flex min-h-11 items-center justify-between gap-2 px-3">
        <button
          ref={triggerRef}
          type="button"
          data-testid="entry-loan-row"
          onClick={() => {
            if (!loan && loans.length === 1 && !loans[0]?.archivedAt) chooseLoan(loans[0]!.id);
            else setPickerOpen(true);
          }}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg border-0 bg-transparent px-1 text-left text-sm font-semibold text-primary focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="house" size={18} className="shrink-0" />
          <span className="min-w-0 flex-1 break-words">{loan?.name ?? t('loans.entrySection')}</span>
          <Icon name={loan ? 'chevronDown' : 'plus'} size={18} className="shrink-0" />
        </button>
        {payment.loanId && <Button type="button" variant="ghost" aria-label={t('loanExpense.removeLoan')}
          onClick={() => original ? setUnlinkOpen(true) : clearLoan()}>
          <Icon name="x" size={18} />
        </Button>}
      </div>

      {(loan || payment.loanId || original || previousBaseline) && (
        <div className="grid gap-3 border-t border-border px-4 py-3">
          {payment.funding.map(({ reservationId, amount }, index) => (
            <p key={`${reservationId}:${index}`} className="m-0 text-sm text-muted-foreground">
              {t('loanExpense.priorFunding', { amount: vnd(amount), purpose: reservationNames.get(reservationId) ?? t('reservation.reservedFunds') })}
            </p>
          ))}
          {payment.fundingReturns && <p className="m-0 text-sm">{t('loanExpense.relinkFunding')}</p>}
          {previousBaseline && (
            <BaselineField date={previousBaseline.date} value={payment.previousBaselineText} onChange={payment.setPreviousBaselineText} />
          )}
          {reconfirm && (
            <Button type="button" variant="secondary" disabled={payment.refreshing} onClick={reconfirm}>
              {t('loanExpense.confirmUpdated')}
            </Button>
          )}
          {payment.loanId && !payment.ready && (
            <p className="m-0 text-sm text-muted-foreground" role="status">
              {!eligible ? t('loanExpense.vndOnly')
                : payment.loadError || !loan || loan.archivedAt ? t('loanExpense.readyError') : t('common.loading')}
            </p>
          )}
          {payment.ready && (
            <>
              <Label className="grid gap-1 text-sm font-semibold">
                {t('loanExpense.purpose')}
                <NativeSelect ref={purposeRef} value={payment.purpose} onChange={(event) => choosePurpose(event.target.value)}
                  className="w-full min-h-11">
                  <NativeSelectOption value="">{t('loanExpense.choosePurpose')}</NativeSelectOption>
                  {dues.filter((due) => {
                    const limits = remainingDue(due, loan?.id === original?.loanId ? original : undefined);
                    return due.id === payment.purpose || limits.principal > 0 || limits.interest > 0;
                  }).map((due) => (
                    <NativeSelectOption key={due.id} value={due.id}>
                      {t(due.type === 'annual' ? 'loanManual.annual' : 'loanManual.monthly')} · {loanDateLabel(due.date)}
                    </NativeSelectOption>
                  ))}
                  <NativeSelectOption value={EXTRA}>{t('loanManual.extraPrincipal')}</NativeSelectOption>
                  <NativeSelectOption value={FEE}>{t('loanManual.fee')}</NativeSelectOption>
                  <NativeSelectOption value={INTEREST}>{t('loanManual.interest')}</NativeSelectOption>
                </NativeSelect>
              </Label>
              <div className="grid gap-3 sm:grid-cols-2">
                {(Object.keys(values) as Part[]).map((part) => (
                  <Label key={part} className="grid min-w-0 gap-1 text-sm font-semibold">
                    {t(partLabels[part])}
                    <Input inputMode="numeric" value={values[part]} onChange={(event) => payment.setPart(part, event.target.value)} />
                  </Label>
                ))}
              </div>
              {payment.limits && (
                <p className="m-0 text-sm text-muted-foreground">
                  {payment.due?.type === 'annual' && `${t('loanManual.principal')} ${vnd(payment.limits.principal)} · `}
                  {t('loanManual.interest')} {vnd(payment.limits.interest)} · {t('loanManual.remaining')}
                </p>
              )}
              {Object.keys(values).length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="m-0 text-sm font-semibold">{t('loanExpense.paymentTotal', { amount: vnd(payment.total) })}</p>
                  {!payment.isOther && !payment.validParts && payment.total > 0 && (
                    <Button type="button" variant="ghost" onClick={() => onUseTotal(payment.total)}>{t('loanExpense.useTotal')}</Button>
                  )}
                </div>
              )}
              <p className="m-0 text-sm text-muted-foreground" data-testid="entry-loan-remaining">
                {t('loans.remainingAfter', { amount: vnd(Math.max(0, payment.availablePrincipal - (payment.parsed.principal ?? 0) - (payment.parsed.extraPrincipal ?? 0))) })}
              </p>
              {baseline && <BaselineField date={baseline.date} value={payment.baselineText} onChange={payment.setBaselineText} />}
              {payment.canUseReserve && (payment.maxReserve > 0 || payment.reservedAmount > 0 || payment.matchingElsewhere) && (
                <div className="grid gap-1 border-t border-border pt-2">
                  <Label className="grid gap-1 text-sm font-semibold">
                    {t('loanExpense.useReserved')}
                    <Input inputMode="numeric" value={payment.reserveText} onChange={(event) => payment.setReserve(event.target.value)} />
                  </Label>
                  <p className="m-0 text-xs text-muted-foreground">{t('loanExpense.fundingLimit', { amount: vnd(payment.maxReserve) })}</p>
                  {editing && <p className="m-0 text-xs text-muted-foreground">{t('loanExpense.fundingPreserved')}</p>}
                  {payment.matchingElsewhere && <p className="m-0 text-xs text-muted-foreground">{t('loanExpense.otherWallet')}</p>}
                </div>
              )}
              {(fundingShortfall > 0 || (payment.purpose && !payment.validParts)) && (
                <p role="status" className="m-0 text-sm text-muted-foreground">
                  {fundingShortfall > 0
                    ? t('loanExpense.shortfall', { amount: vnd(fundingShortfall) })
                    : t('loanExpense.checkAmounts')}
                </p>
              )}
              {!editing && (
                <Label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">
                  {t('loanExpense.payOther')}
                  <Switch aria-label={t('loanExpense.payOther')} checked={payment.isOther}
                    onCheckedChange={(checked) => payment.setSource(checked ? 'other' : 'wallet')} />
                </Label>
              )}
            </>
          )}
        </div>
      )}
      {pickerOpen && (
        <Sheet open onClose={() => setPickerOpen(false)} title={t('loans.entrySection')} finalFocusRef={triggerRef}>
          <div className="divide-y divide-border rounded-xl bg-card">
            {loans.filter((item) => !item.archivedAt).map((item) => (
              <button key={item.id} type="button" data-testid={`entry-loan-option-${item.id}`}
                onClick={() => chooseLoan(item.id)} aria-current={item.id === loan?.id ? 'true' : undefined}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-4 py-2 text-left text-sm font-semibold hover:bg-accent">
                <span className="min-w-0 break-words">{item.name}</span>
                {item.id === loan?.id && <Icon name="check" size={18} className="shrink-0" />}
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
            <Button type="button" onClick={clearLoan}>{t('loanExpense.unlink')}</Button>
          </div>
        </Modal>
      )}
    </section>
  );
}

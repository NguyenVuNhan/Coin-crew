import { useId, useMemo, useState, type FormEvent, type RefObject } from 'react';
import { formatMoney, vnDate, type LoanHistoryView, type LoanObligationView, type LoanOverviewHolding } from '@cc/core';
import { divideSavings } from '@cc/core-loans';
import { useLang } from '@cc/web-i18n';
import { useT } from '../copy';
import { useSavingsPlan } from '../data/savingsPlan';
import {
  useLoanHistory, useRecordManualLoanPayment, useSettleManualLoan,
} from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Label } from '@cc/web-ui/components/ui/label';
import { FormSelect, FormSelectOption } from '@cc/web-ui/components/FormSelect';
import { AmountField } from '@cc/web-shared/components/AmountField';
import { showUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { joinNames } from './depositLoans';
import { formatLoanDayMonthSmart } from './LoansSection';
import { BaselineField, LoanActionDate, LoanReconfirmation, loanBaseline, parseLoanAmount, useLoanReconfirmation } from './ManualLoanFields';

interface SheetProps {
  loanId: string;
  onClose: () => void;
}

export function OtherLoanPaymentSheet({ loanId, onClose, history, dues, finalFocusRef, refreshing }: SheetProps & {
  history: LoanHistoryView;
  dues: readonly LoanObligationView[];
  finalFocusRef: RefObject<HTMLElement | null>;
  refreshing: boolean;
}) {
  const t = useT();
  const form = useId();
  const save = useRecordManualLoanPayment(loanId);
  const [today] = useState(() => vnDate(new Date()));
  const revision = history.revision;
  const review = useLoanReconfirmation(revision, save.error);
  const [date, setDate] = useState(today);
  const [dueId, setDue] = useState('');
  const [principalText, setPrincipal] = useState('');
  const [interestText, setInterest] = useState('');
  const [feeText, setFee] = useState('');
  const [baselineText, setBaseline] = useState('');
  const historical = useLoanHistory(date && date !== today ? loanId : null, { asOf: date });
  const balance = (date === today ? history : historical.data)?.principal;
  const outstandingDues = dues.filter((due) => due.principal > due.paidPrincipal || due.interest > due.paidInterest);
  const due = outstandingDues.find((row) => row.id === dueId);
  const principal = parseLoanAmount(principalText || '0');
  const interest = parseLoanAmount(interestText || '0');
  const fee = parseLoanAmount(feeText || '0');
  const baseline = loanBaseline(history);
  const reconfirm = baseline && date <= baseline.date && Boolean(principal);
  const baselinePrincipal = reconfirm ? parseLoanAmount(baselineText) : null;
  const total = (principal ?? 0) + (interest ?? 0) + (fee ?? 0);
  const availablePrincipal = balance ?? 0;
  const valid = !refreshing && (!review.required || review.confirmed) && !historical.error && !historical.isFetching &&
    date && date <= today && total > 0 && Number.isSafeInteger(total) &&
    principal !== null && principal <= availablePrincipal && interest !== null && fee !== null &&
    (!dueId || (due && principal <= due.principal - due.paidPrincipal && interest <= due.interest - due.paidInterest && principal + interest > 0)) &&
    (!reconfirm || baselinePrincipal !== null);

  function selectDue(id: string) {
    const next = outstandingDues.find((row) => row.id === id);
    setDue(id);
    setPrincipal(next?.type === 'annual' ? String(next.principal - next.paidPrincipal) : '');
    setInterest(next ? String(next.interest - next.paidInterest) : '');
    if (next?.type === 'monthly') setFee('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || principal === null || interest === null || fee === null || save.isPending) return;
    save.mutate({ date, revision, source: 'other', obligationId: due?.id ?? null, principal: due ? principal : 0,
      extraPrincipal: due ? 0 : principal, interest, fee,
      ...(baselinePrincipal === null ? {} : { baselinePrincipal }) }, { onSuccess: onClose });
  }

  return (
    <Sheet open onClose={onClose} title={t('loanManual.other')} finalFocusRef={finalFocusRef}
      footer={<Button type="submit" form={form} block loading={save.isPending} disabled={!valid || save.isPending}>{t('loanManual.savePayment')}</Button>}>
      <form id={form} onSubmit={submit} className="grid gap-4">
        <LoanActionDate value={date} onChange={setDate} />
        <div className="grid min-w-0 gap-1">
          <Label htmlFor={form + '-select'} className="text-sm font-semibold">{t('loanManual.selectDue')}</Label>
          <FormSelect id={form + '-select'} value={dueId} onValueChange={selectDue}>
            <FormSelectOption value="">{t('loanManual.noDue')}</FormSelectOption>
            {outstandingDues.map((row) => <FormSelectOption key={row.id} value={row.id}>
              {t(row.type === 'monthly' ? 'loanManual.monthly' : 'loanManual.annual')} · {formatLoanDayMonthSmart(row.date, '')}
            </FormSelectOption>)}
          </FormSelect>
        </div>
        {due?.type !== 'monthly' && <AmountField stacked currency="VND"
          label={t(due ? 'loanManual.principal' : 'loanManual.extraPrincipal')}
          value={principalText} onChange={setPrincipal} parseValue={parseLoanAmount} />}
        <AmountField stacked currency="VND" label={t('loanManual.interest')} value={interestText} onChange={setInterest} parseValue={parseLoanAmount} />
        {due?.type !== 'monthly' && <AmountField stacked currency="VND" label={t('loanManual.fee')} value={feeText} onChange={setFee} parseValue={parseLoanAmount} />}
        {reconfirm && <BaselineField date={baseline.date} value={baselineText} onChange={setBaseline} />}
        {Boolean(total && !valid) && <p role="alert" className="text-sm text-danger">{t('loanManual.checkPayment')}</p>}
        {save.error && <InlineError error={save.error} />}
        {historical.error && <InlineError error={historical.error} onRetry={historical.refetch} />}
        <LoanReconfirmation review={review} disabled={refreshing || historical.isFetching || save.isPending} />
      </form>
    </Sheet>
  );
}

export function LoanSettlementSheet({ loanId, loanName, onClose, revision, hasActiveSavings, sharedSavings, futureDues, eligible, refreshing }: SheetProps & {
  loanName?: string;
  revision: number;
  hasActiveSavings: boolean;
  sharedSavings?: readonly LoanOverviewHolding[];
  futureDues: boolean;
  eligible: boolean;
  refreshing: boolean;
}) {
  const t = useT();
  const [lang] = useLang();
  const baseId = useId();
  const save = useSettleManualLoan(loanId);
  const snapshot = String(revision);
  const review = useLoanReconfirmation(snapshot, save.error);
  const [cancel, setCancel] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const hasSharedSavings = (sharedSavings?.length ?? 0) > 0;
  const planQuery = useSavingsPlan({ enabled: hasSharedSavings });
  const plan = planQuery.data;

  const settleSummary = useMemo(() => {
    if (!hasSharedSavings || !plan) return null;
    const activeIds = new Set(plan.loans.map((item) => item.id));
    const nameById = new Map<string, string>();
    for (const holding of sharedSavings ?? []) {
      for (const other of holding.sharedWith ?? []) nameById.set(other.id, other.name);
    }
    for (const item of plan.loans) nameById.set(item.id, item.name);

    const divided = divideSavings(plan);
    let moved = 0n;
    let needsDivide = false;
    const remainingOrder: string[] = [];
    const seenRemaining = new Set<string>();

    for (const saving of plan.savings) {
      const activeLinks = saving.links.filter((link) => activeIds.has(link.loanId));
      if (activeLinks.length < 2) continue;
      if (!activeLinks.some((link) => link.loanId === loanId)) continue;

      const remaining = activeLinks.filter((link) => link.loanId !== loanId);
      const isTyped = saving.links.some((link) => link.typedAmount !== null);
      if (isTyped && remaining.length >= 2) needsDivide = true;

      for (const link of remaining) {
        if (!seenRemaining.has(link.loanId)) {
          seenRemaining.add(link.loanId);
          remainingOrder.push(link.loanId);
        }
      }

      const shares = divided.get(saving.id)?.shares ?? [];
      const myShare = shares.find((share) => share.loanId === loanId);
      if (myShare) moved += BigInt(myShare.amount);
    }

    const remainingNames = remainingOrder
      .map((id) => nameById.get(id))
      .filter((name): name is string => Boolean(name));

    return {
      movedAmount: Number(moved),
      remainingNames,
      needsDivide,
    };
  }, [hasSharedSavings, plan, sharedSavings, loanId]);

  const valid = eligible && !refreshing && confirmed &&
    (!futureDues || cancel) && (!review.required || review.confirmed);

  const showMoves = Boolean(settleSummary && settleSummary.movedAmount > 0 && settleSummary.remainingNames.length > 0);
  const joinedNames = showMoves ? joinNames(settleSummary!.remainingNames, lang) : '';

  return (
    <Sheet open onClose={onClose} title={t('loanManual.settlement')} footer={
      <Button block loading={save.isPending} disabled={!valid || save.isPending}
        onClick={() => {
          if (valid) {
            const input = { revision, cancelFutureDues: cancel, confirmSettlement: true as const };
            save.mutate(input, {
              onSuccess: () => {
                if (showMoves && loanName) {
                  showUndo({
                    message: t('loanSavings.settledMoved', {
                      name: loanName,
                      amount: formatMoney(settleSummary!.movedAmount, 'VND'),
                      names: joinedNames,
                    }),
                  });
                }
                onClose();
              },
            });
          }
        }}>
        {t('loanManual.confirmSettlement')}
      </Button>
    }>
      <div className="space-y-2">
        {hasActiveSavings && <p className="text-sm">{t('loanSavings.settleUnlinks')}</p>}
        {hasSharedSavings && planQuery.isPending && (
          <Skeleton width="85%" height="1rem" />
        )}
        {hasSharedSavings && planQuery.isError && (
          <InlineError error={planQuery.error} onRetry={() => void planQuery.refetch()} />
        )}
        {showMoves && (
          <p className="m-0 break-words text-sm tabular-nums">
            {t('loanSavings.settleMoves', {
              amount: formatMoney(settleSummary!.movedAmount, 'VND'),
              names: joinedNames,
            })}
          </p>
        )}
        {settleSummary?.needsDivide && (
          <p className="m-0 break-words rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-foreground">
            {t('loanSavings.settleDivide')}
          </p>
        )}
        {futureDues && <Label htmlFor={`${baseId}-cancel`} className="flex min-h-11 items-center gap-2 text-sm font-normal">
          <Checkbox id={`${baseId}-cancel`} checked={cancel} onCheckedChange={(checked) => setCancel(checked === true)} />
          {t('loanManual.cancelFuture')}
        </Label>}
        <Label htmlFor={`${baseId}-confirm`} className="flex min-h-11 items-center gap-2 text-sm font-normal">
          <Checkbox id={`${baseId}-confirm`} checked={confirmed} onCheckedChange={(checked) => setConfirmed(checked === true)} />
          {t('loanManual.confirmSettled')}
        </Label>
        {save.error && <InlineError error={save.error} />}
        {!eligible && <p className="text-sm text-danger">{t('loanManual.settlementUnavailable')}</p>}
        <LoanReconfirmation review={review} disabled={save.isPending || refreshing || !eligible} />
      </div>
    </Sheet>
  );
}

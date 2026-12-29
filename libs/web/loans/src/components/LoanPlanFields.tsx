import { useEffect, useId, useRef, useState } from 'react';
import { formatMoney } from '@cc/core';
import { isValidYmd, minimumMonthlyTarget, planReadiness, type ReadinessInput } from '@cc/core-loans';
import { formatVndGroups } from '@cc/web-shared/components/AmountField';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@cc/web-ui/components/ui/input-group';
import { Label } from '@cc/web-ui/components/ui/label';
import { FormSelect, FormSelectOption } from '@cc/web-ui/components/FormSelect';
import { useT } from '../copy';
import { loanDateLabel } from './LoanReadinessCards';
import type { LoanInterestPeriod, LoanTermsError, LoanTermsText } from './loanTermsForm';
import { parseLoanAmount } from './ManualLoanFields';

const PERIOD_OPTIONS: readonly LoanInterestPeriod[] = [
  '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'end',
];

/** A VND amount that looks like the form's other fields. `AmountField` is its own card and gets lost inside one. */
export function LoanMoneyField({ label, value, onChange, required }: {
  label: string; value: string; onChange: (next: string) => void; required?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-1">
      <Label htmlFor={id} className="text-sm font-semibold">{label}</Label>
      <InputGroup>
        <InputGroupInput id={id} inputMode="numeric" className="font-semibold tabular-nums" placeholder="0" required={required}
          aria-invalid={(value !== '' && parseLoanAmount(value) === null) || undefined}
          value={formatVndGroups(value)} onChange={(event) => onChange(event.target.value.replace(/\./g, ''))} />
        <InputGroupAddon align="inline-end"><InputGroupText>₫</InputGroupText></InputGroupAddon>
      </InputGroup>
    </div>
  );
}

export function LoanTermsFields({
  value, onChange, onPeriodChange, onAnchorDateChange, isEdit, error, nextInterests, unlinkedInterestWarning,
}: {
  value: LoanTermsText;
  onChange: (next: LoanTermsText) => void;
  onPeriodChange: (next: LoanInterestPeriod) => void;
  onAnchorDateChange: (next: string) => void;
  isEdit: boolean;
  error: LoanTermsError | null;
  /** Upcoming interest payment dates calculated by the same planner used for saving. */
  nextInterests: readonly string[];
  unlinkedInterestWarning?: boolean;
}) {
  const t = useT();
  const intervalId = useId();
  const set = (change: Partial<LoanTermsText>) => onChange({ ...value, ...change });
  const isAtMaturity = value.every === 'end';
  const showDueDayInput = isEdit && value.every === '1';

  const errorMessage = error
    ? error.kind === 'afterSettled'
      ? t('loanManual.interestDateAfterSettled', { date: loanDateLabel(error.date) })
      : error.kind === 'dateRange'
        ? t('loanManual.interestDateRange')
        : t('loanManual.termsIncomplete')
    : null;

  // A wrong date is explained right below its field, where a phone still shows it above the Save bar.
  const errorByDate = !isAtMaturity && error !== null && error.kind !== 'incomplete';

  const previewLine = !isAtMaturity && nextInterests.length > 0
    ? nextInterests.length >= 2
      ? t('loanManual.nextTwoPayments', { first: loanDateLabel(nextInterests[0]!), second: loanDateLabel(nextInterests[1]!) })
      : t('loanManual.nextOnePayment', { first: loanDateLabel(nextInterests[0]!) })
    : null;

  function periodLabel(period: LoanInterestPeriod): string {
    if (period === '1') return t('loanManual.everyMonth');
    if (period === '12') return t('loanManual.everyYear');
    if (period === 'end') return t('loanManual.atMaturity');
    return t('loanManual.everyMonths', { count: Number(period) });
  }

  return (
    <>
      <Label className="grid min-w-0 gap-1 text-sm font-semibold">
        {t('loanManual.bankEnd')}
        <Input type="date" value={value.endDate} onChange={(event) => set({ endDate: event.target.value })} />
      </Label>
      <Label className="grid min-w-0 gap-1 text-sm font-semibold">
        {t('loanManual.rate')}
        <Input inputMode="decimal" className="tabular-nums" value={value.rate} onChange={(event) => set({ rate: event.target.value })} />
      </Label>
      <div className="grid min-w-0 gap-1">
        <Label htmlFor={intervalId} className="text-sm font-semibold">{t('loanManual.interestEvery')}</Label>
        <FormSelect id={intervalId} value={value.every} onValueChange={(next) => onPeriodChange(next as LoanInterestPeriod)}>
          {PERIOD_OPTIONS.map((period) => (
            <FormSelectOption key={period} value={period}>
              {periodLabel(period)}
            </FormSelectOption>
          ))}
        </FormSelect>
      </div>
      {isAtMaturity ? (
        isValidYmd(value.endDate) && (
          <p className="m-0 text-xs tabular-nums text-muted-foreground">
            {t('loanManual.maturityDate', { date: loanDateLabel(value.endDate) })}
          </p>
        )
      ) : (
        <div className="grid min-w-0 gap-1">
          {showDueDayInput ? (
            <Label className="grid min-w-0 gap-1 text-sm font-semibold">
              {t('loanManual.dueDay')}
              <Input
                inputMode="numeric"
                className="tabular-nums"
                placeholder="1–31"
                maxLength={2}
                value={value.dueDay}
                onChange={(event) => set({ dueDay: event.target.value, anchorDate: '', preservedDay: undefined })}
              />
            </Label>
          ) : (
            <Label className="grid min-w-0 gap-1 text-sm font-semibold">
              {t('loanManual.nextInterestDate')}
              <Input
                type="date"
                value={value.anchorDate}
                onChange={(event) => onAnchorDateChange(event.target.value)}
              />
            </Label>
          )}
          {previewLine && (
            <p className="m-0 text-xs tabular-nums text-muted-foreground">{previewLine}</p>
          )}
          {errorMessage && errorByDate && <InlineError error={ownError(errorMessage)} />}
        </div>
      )}
      <LoanMoneyField label={t('loanManual.minAnnualPrincipal')} value={value.minPrincipal}
        onChange={(minPrincipal) => set({ minPrincipal })} />
      {unlinkedInterestWarning && (
        <p role="status" className="m-0 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-foreground">
          {t('loanManual.unlinkedInterestReview')}
        </p>
      )}
      {errorMessage && !errorByDate && <InlineError error={ownError(errorMessage)} />}
    </>
  );
}

/** The monthly saving: a suggested minimum, the owner's own figure, and when that figure clears the loan. */
export function LoanTargetFields({ value, onChange, readiness }: {
  value: string; onChange: (next: string) => void;
  /** Null until there is a schedule to work from. */
  readiness: Omit<ReadinessInput, 'monthlyTarget'> | null;
}) {
  const t = useT();
  const [estimatedFor, setEstimatedFor] = useState<string>();
  const target = parseLoanAmount(value);
  const minimum = readiness && minimumMonthlyTarget(readiness);
  const input = readiness && target !== null && target >= 0 ? { ...readiness, monthlyTarget: target } : null;
  // An estimate only stands for the figures it was asked for.
  const key = JSON.stringify(input);
  const result = input && estimatedFor === key ? planReadiness(input) : null;
  const resultRef = useRef<HTMLDivElement>(null);
  const shown = result !== null;
  // The result opens below the button, often behind the Save bar on a phone.
  useEffect(() => {
    if (shown) resultRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [shown]);
  const gap = (date: string, shortfall: number) =>
    t('loanManual.projectedGap', { date: loanDateLabel(date), amount: formatMoney(shortfall, 'VND') });

  return (
    <section className="grid gap-4 rounded-xl bg-card p-4">
      {minimum ? (
        <div data-testid="loan-suggested-target" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          <p className="m-0 min-w-0 text-sm text-muted-foreground">
            {t('loanManual.suggestedTarget')}
            <span className="block text-base font-semibold tabular-nums text-foreground">{formatMoney(minimum.amount, 'VND')}</span>
          </p>
          <Button type="button" variant="secondary" onClick={() => onChange(String(minimum.amount))}>{t('loanManual.useSuggested')}</Button>
          {minimum.gap && <p className="col-span-2 m-0 text-sm text-warning-foreground">{gap(minimum.gap.date, minimum.gap.shortfall)}</p>}
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{t('loanManual.suggestedNeedsTerms')}</p>
      )}
      <LoanMoneyField label={t('loanManual.target')} value={value} onChange={onChange} required />
      <Button type="button" variant="secondary" block disabled={!input} onClick={() => setEstimatedFor(key)}>
        {t('loanManual.estimate')}
      </Button>
      <div ref={resultRef} role="status" data-testid="loan-estimate" className="grid scroll-mb-28 gap-1 empty:hidden">
        {result && (
          <>
            <p className="m-0 text-base font-semibold tabular-nums">
              {result.readyOn
                ? t('loanManual.paidOffAround', { month: `${result.readyOn.slice(5, 7)}/${result.readyOn.slice(0, 4)}` })
                : result.projectionGap
                  ? gap(result.projectionGap.date, result.projectionGap.shortfall)
                  : result.payoffShortfall !== null
                    ? t('loanManual.payoffGap', { amount: formatMoney(result.payoffShortfall, 'VND') })
                    : t('loanManual.projectionReason')}
            </p>
            <p className="m-0 text-xs text-muted-foreground">{t('loanManual.projectionAssumptions')}</p>
          </>
        )}
      </div>
    </section>
  );
}

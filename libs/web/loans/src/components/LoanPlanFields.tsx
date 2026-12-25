import { useEffect, useId, useRef, useState } from 'react';
import { formatMoney } from '@cc/core';
import { minimumMonthlyTarget, planReadiness, type ReadinessInput } from '@cc/core-loans';
import { formatVndGroups } from '@cc/web-shared/components/AmountField';
import { Button } from '@cc/web-ui/components/Button';
import { Input } from '@cc/web-ui/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@cc/web-ui/components/ui/input-group';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { useT } from '../copy';
import { loanDateLabel } from './LoanReadinessCards';
import type { LoanTermsText } from './loanTermsForm';
import { parseLoanAmount } from './ManualLoanFields';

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

export function LoanTermsFields({ value, onChange, incomplete, nextInterest }: {
  value: LoanTermsText; onChange: (next: LoanTermsText) => void; incomplete: boolean;
  /** The next interest date these details give, so the interval can be checked against the bank's. */
  nextInterest: string | null;
}) {
  const t = useT();
  const set = (change: Partial<LoanTermsText>) => onChange({ ...value, ...change });
  return (
    <>
      <Label className="grid min-w-0 gap-1 text-sm font-semibold">
        {t('loanManual.bankEnd')}
        <Input type="date" value={value.endDate} onChange={(event) => set({ endDate: event.target.value })} />
      </Label>
      <div className="grid grid-cols-2 items-end gap-3">
        <Label className="grid min-w-0 gap-1 text-sm font-semibold">
          {t('loanManual.rate')}
          <Input inputMode="decimal" className="tabular-nums" value={value.rate} onChange={(event) => set({ rate: event.target.value })} />
        </Label>
        <Label className="grid min-w-0 gap-1 text-sm font-semibold">
          {t('loanManual.dueDay')}
          <Input inputMode="numeric" className="tabular-nums" placeholder="1–31" maxLength={2} value={value.dueDay}
            onChange={(event) => set({ dueDay: event.target.value })} />
        </Label>
      </div>
      <div className="grid gap-1">
        <Label className="grid min-w-0 gap-1 text-sm font-semibold">
          {t('loanManual.interestEvery')}
          <NativeSelect value={value.every} onChange={(event) => set({ every: event.target.value })}>
            {Array.from({ length: 12 }, (_, index) => index + 1).map((months) => (
              <NativeSelectOption key={months} value={String(months)}>
                {months === 1 ? t('loanManual.everyMonth') : t('loanManual.everyMonths', { count: months })}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Label>
        {nextInterest && (
          <p className="m-0 text-xs tabular-nums text-muted-foreground">{t('loanManual.nextMonthly')}: {loanDateLabel(nextInterest)}</p>
        )}
      </div>
      <LoanMoneyField label={t('loanManual.minAnnualPrincipal')} value={value.minPrincipal}
        onChange={(minPrincipal) => set({ minPrincipal })} />
      {incomplete && <p role="status" className="m-0 text-sm text-muted-foreground">{t('loanManual.termsIncomplete')}</p>}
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

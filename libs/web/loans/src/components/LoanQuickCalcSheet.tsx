import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { useEffect, useRef, useState, type JSX } from 'react';
import { formatMoney, parseVnd } from '@cc/core';
import { useLang } from '@cc/web-i18n';
import { useT } from '../copy';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { formatVndDots, microToInput, parsePctToMicro } from './loanRates';

export interface LoanQuickCalcSheetProps {
  open: boolean;
  onClose: () => void;
  loans: ReadonlyArray<{ id: string; name: string; rateMicro: number }>;
}

export function LoanQuickCalcSheet({
  open,
  onClose,
  loans,
}: LoanQuickCalcSheetProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();

  const [amountText, setAmountText] = useState(() => formatVndDots(100_000_000));
  const [savingsRateText, setSavingsRateText] = useState(() => microToInput(55_000, lang));
  const [termText, setTermText] = useState('12');
  const [loanId, setLoanId] = useState(loans[0]?.id);
  const selectedLoan = loans.find((loan) => loan.id === loanId) ?? loans[0];
  const defaultLoanRateMicro = selectedLoan?.rateMicro ?? 0;
  const [loanRateText, setLoanRateText] = useState(() =>
    microToInput(defaultLoanRateMicro, lang),
  );
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setLoanRateText(microToInput(defaultLoanRateMicro, lang));
    }
    wasOpenRef.current = open;
  }, [open, defaultLoanRateMicro, lang]);

  const parsedAmount = parseVnd(amountText.trim());
  const savingsMicro = parsePctToMicro(savingsRateText);
  const loanMicro = parsePctToMicro(loanRateText);
  const parsedMonths = (() => {
    const n = Number(termText.trim().replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0 || n > 600) return null;
    return n;
  })();

  const days = parsedMonths !== null ? Math.round((parsedMonths * 365) / 12) : null;
  const amountError = parsedAmount === null || parsedAmount <= 0;
  const termError = days === null || days < 1;
  const canCompute =
    parsedAmount !== null &&
    parsedAmount > 0 &&
    savingsMicro !== null &&
    loanMicro !== null &&
    days !== null &&
    days > 0;

  const savingsInterest = canCompute
    ? Math.round((parsedAmount * (savingsMicro / 1_000_000) * days) / 365)
    : null;
  const loanInterestSaved = canCompute
    ? Math.round((parsedAmount * (loanMicro / 1_000_000) * days) / 365)
    : null;
  const resultSummary = savingsInterest !== null && loanInterestSaved !== null
    ? `${t('loans.planner.quickCalcSavingsResult')}: ${formatMoney(savingsInterest, 'VND')}. ${t('loans.planner.quickCalcLoanResult')}: ${formatMoney(loanInterestSaved, 'VND')}.`
    : '';
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    if (!open || !resultSummary) {
      setAnnouncement('');
      return;
    }
    const timer = window.setTimeout(() => setAnnouncement(resultSummary), 600);
    return () => window.clearTimeout(timer);
  }, [open, resultSummary]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('loans.planner.quickCalcTitle')}
      initialFocusRef={amountInputRef}
    >
      <div data-testid="loan-quick-calc-sheet" className="flex flex-col gap-4">
        <span className="sr-only" role="status" aria-atomic="true">{announcement}</span>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="quick-calc-amount">{t('loans.planner.quickCalcAmount')}</Label>
          <Input
            ref={amountInputRef}
            aria-invalid={amountError || undefined}
            aria-describedby={amountError ? 'quick-calc-amount-hint' : undefined}
            id="quick-calc-amount"
            data-testid="quick-calc-amount"
            type="text"
            inputMode="numeric"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            className="text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
          />
          {amountError && (
            <span id="quick-calc-amount-hint" role="status" className="text-xs text-danger">{t('loans.planner.calcAmountError')}</span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quick-calc-savings-rate">
              {t('loans.planner.quickCalcSavingsRate')}
            </Label>
            <Input
              aria-invalid={savingsMicro === null || undefined}
              aria-describedby={savingsMicro === null ? 'quick-calc-savings-rate-hint' : undefined}
              id="quick-calc-savings-rate"
              data-testid="quick-calc-savings-rate"
              type="text"
              inputMode="decimal"
              value={savingsRateText}
              onChange={(e) => setSavingsRateText(e.target.value)}
              className="text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
            />
            {savingsMicro === null && (
              <span id="quick-calc-savings-rate-hint" role="status" className="text-xs text-danger">{t('loans.planner.calcRateError')}</span>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quick-calc-term">{t('loans.planner.quickCalcTerm')}</Label>
            <Input
              aria-invalid={termError || undefined}
              aria-describedby="quick-calc-term-hint"
              id="quick-calc-term"
              data-testid="quick-calc-term"
              type="text"
              inputMode="decimal"
              value={termText}
              onChange={(e) => setTermText(e.target.value)}
              className="text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
            />
            <span id="quick-calc-term-hint" aria-live="polite" className={termError ? 'text-xs text-danger' : 'text-xs text-muted-foreground'}>
              {t(termError ? 'loans.planner.calcTermError' : 'loans.planner.calcTermHint')}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="quick-calc-loan">{t('loans.planner.rateSource')}</Label>
          <NativeSelect id="quick-calc-loan" value={selectedLoan?.id ?? ''}
            onChange={(event) => {
              const loan = loans.find((item) => item.id === event.target.value);
              if (loan) {
                setLoanId(loan.id);
                setLoanRateText(microToInput(loan.rateMicro, lang));
              }
            }}>
            {loans.map((loan) => <NativeSelectOption key={loan.id} value={loan.id}>{loan.name}</NativeSelectOption>)}
          </NativeSelect>
          <Label htmlFor="quick-calc-loan-rate">{t('loans.planner.quickCalcLoanRate')}</Label>
          <Input
            aria-invalid={loanMicro === null || undefined}
            aria-describedby={loanMicro === null ? 'quick-calc-loan-rate-hint' : undefined}
            id="quick-calc-loan-rate"
            data-testid="quick-calc-loan-rate"
            type="text"
            inputMode="decimal"
            value={loanRateText}
            onChange={(e) => setLoanRateText(e.target.value)}
            className="text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
          />
          {loanMicro === null && (
            <span id="quick-calc-loan-rate-hint" role="status" className="text-xs text-danger">{t('loans.planner.calcRateError')}</span>
          )}
        </div>

        {canCompute && savingsInterest !== null && loanInterestSaved !== null && (
          <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
            <div className="flex items-baseline justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                {t('loans.planner.quickCalcSavingsResult')}
              </span>
              <span
                data-testid="quick-calc-savings-result"
                className="font-semibold text-foreground tabular-nums"
              >
                {formatMoney(savingsInterest, 'VND')}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                {t('loans.planner.quickCalcLoanResult')}
              </span>
              <span
                data-testid="quick-calc-loan-result"
                className="font-semibold text-foreground tabular-nums"
              >
                {formatMoney(loanInterestSaved, 'VND')}
              </span>
            </div>
          </div>
        )}

        {days !== null && parsedMonths !== null && (
          <p className="m-0 text-xs text-muted-foreground tabular-nums">
            {t('loans.planner.quickCalcDaysNote', {
              days: String(days),
              months: String(parsedMonths),
            })}
          </p>
        )}

        <p className="m-0 text-xs text-muted-foreground">{t('loans.planner.quickCalcNote')}</p>
      </div>
    </Sheet>
  );
}

import { formatLoanDate } from './loanDate';
import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react';
import { vnDate, type ContractLoanRateResponse } from '@cc/core';
import { useLang } from '@cc/web-i18n';
import { useT } from '../copy';
import { useAddLoanRate } from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { formatLoanRatePct, microToInput, parsePctToMicro } from './loanRates';

export interface LoanRateSheetProps {
  open: boolean;
  onClose: () => void;
  loanId: string;
  currentRate: { partAMicro: number; partBMicro: number } | null;
  onSaved: (res: ContractLoanRateResponse) => void;
}

export function LoanRateSheet({
  open,
  onClose,
  loanId,
  currentRate,
  onSaved,
}: LoanRateSheetProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const addRate = useAddLoanRate(loanId);

  const [fromDate, setFromDate] = useState(() => vnDate(new Date()));
  const [partAText, setPartAText] = useState(() => microToInput(0, lang));
  const [partBText, setPartBText] = useState(() => microToInput(0, lang));
  const wasOpenRef = useRef(false);
  const fromDateInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setFromDate(vnDate(new Date()));
      setPartAText(currentRate ? microToInput(currentRate.partAMicro, lang) : microToInput(0, lang));
      setPartBText(currentRate ? microToInput(currentRate.partBMicro, lang) : microToInput(0, lang));
      addRate.reset();
    }
    wasOpenRef.current = open;
  }, [open, currentRate, addRate, lang]);

  const partAMicro = parsePctToMicro(partAText);
  const partBMicro = parsePctToMicro(partBText);
  const writtenDate = formatLoanDate(fromDate, lang);
  const valid =
    Boolean(fromDate) && partAMicro !== null && partBMicro !== null && partAMicro + partBMicro >= 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid || partAMicro === null || partBMicro === null || addRate.isPending) return;
    addRate.mutate(
      { fromDate, partAMicro, partBMicro },
      {
        onSuccess: (res) => {
          onSaved(res);
          onClose();
        },
      },
    );
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('loans.rateSheetTitle')}
      initialFocusRef={fromDateInputRef}
    >
      <form
        data-testid="loan-rate-sheet"
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
      >
        <p className="m-0 text-sm text-muted-foreground">{t('loans.rateSheetSub')}</p>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="loan-rate-from-date">{t('loans.rateSheetFromDate')}</Label>
          <Input
            ref={fromDateInputRef}
            id="loan-rate-from-date"
            data-testid="loan-rate-from-date"
            type="date"
            aria-describedby={writtenDate ? 'loan-rate-date-hint' : undefined}
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="text-base min-h-11 rounded-xl"
            required
          />
          {writtenDate && (
            <time id="loan-rate-date-hint" dateTime={fromDate} className="text-sm text-muted-foreground">
              {writtenDate}
            </time>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium leading-none text-foreground">
            {t('loans.rateSheetParts')}
          </span>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="loan-rate-part-a" className="text-xs text-muted-foreground">
                {t('loans.formRatePartA')}
              </Label>
              <Input
                id="loan-rate-part-a"
                data-testid="loan-rate-part-a"
                type="text"
                inputMode="decimal"
                aria-invalid={partAMicro === null}
                aria-describedby={partAMicro === null ? 'loan-rate-part-a-error' : undefined}
                value={partAText}
                onChange={(e) => setPartAText(e.target.value)}
                className="text-base min-h-11 rounded-xl tabular-nums"
              />
              {partAMicro === null && (
                <p id="loan-rate-part-a-error" role="status" className="m-0 text-xs text-destructive">
                  {t('loans.rateSheetInvalid')}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="loan-rate-part-b" className="text-xs text-muted-foreground">
                {t('loans.formRatePartB')}
              </Label>
              <Input
                id="loan-rate-part-b"
                data-testid="loan-rate-part-b"
                type="text"
                inputMode="decimal"
                aria-invalid={partBMicro === null}
                aria-describedby={partBMicro === null ? 'loan-rate-part-b-error' : undefined}
                value={partBText}
                onChange={(e) => setPartBText(e.target.value)}
                className="text-base min-h-11 rounded-xl tabular-nums"
              />
              {partBMicro === null && (
                <p id="loan-rate-part-b-error" role="status" className="m-0 text-xs text-destructive">
                  {t('loans.rateSheetInvalid')}
                </p>
              )}
            </div>
          </div>
          {partAMicro !== null && partBMicro !== null && (
            <p className="m-0 text-xs text-muted-foreground tabular-nums">
              {t('loans.rateSheetTotal', {
                total: formatLoanRatePct(partAMicro + partBMicro, lang),
              })}
            </p>
          )}
        </div>

        {addRate.error && <InlineError error={addRate.error} />}

        <Button
          type="submit"
          variant="primary"
          block
          data-testid="loan-rate-save"
          loading={addRate.isPending}
          disabled={!valid || addRate.isPending}
        >
          {t('loans.rateSheetSave')}
        </Button>
      </form>
    </Sheet>
  );
}

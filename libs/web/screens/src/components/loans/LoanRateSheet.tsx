import { useEffect, useState, type FormEvent, type JSX } from 'react';
import type { ContractLoanRateResponse } from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { useAddLoanRate } from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { formatLoanRatePct } from './LoansSection';

export interface LoanRateSheetProps {
  open: boolean;
  onClose: () => void;
  loanId: string;
  currentRate: { partAMicro: number; partBMicro: number } | null;
  onSaved: (res: ContractLoanRateResponse) => void;
}

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function parsePctToMicro(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 10_000);
}

function microToInput(micro: number): string {
  const pct = micro / 10_000;
  return Math.round(pct * 100) % 10 !== 0 ? pct.toFixed(2) : pct.toFixed(1);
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

  const [fromDate, setFromDate] = useState(todayYmd);
  const [partAText, setPartAText] = useState('0.0');
  const [partBText, setPartBText] = useState('0.0');

  useEffect(() => {
    if (!open) return;
    setFromDate(todayYmd());
    setPartAText(currentRate ? microToInput(currentRate.partAMicro) : '0.0');
    setPartBText(currentRate ? microToInput(currentRate.partBMicro) : '0.0');
    addRate.reset();
  }, [open, currentRate]);

  const partAMicro = parsePctToMicro(partAText);
  const partBMicro = parsePctToMicro(partBText);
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
    <Sheet open={open} onClose={onClose} title={t('loans.rateSheetTitle')}>
      <form
        data-testid="loan-rate-sheet"
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
      >
        <p className="m-0 text-sm text-muted-foreground">{t('loans.rateSheetSub')}</p>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="loan-rate-from-date">{t('loans.rateSheetFromDate')}</Label>
          <Input
            id="loan-rate-from-date"
            data-testid="loan-rate-from-date"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="text-base min-h-11 rounded-xl"
            required
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>{t('loans.rateSheetParts')}</Label>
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
                value={partAText}
                onChange={(e) => setPartAText(e.target.value)}
                className="text-base min-h-11 rounded-xl tabular-nums"
              />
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
                value={partBText}
                onChange={(e) => setPartBText(e.target.value)}
                className="text-base min-h-11 rounded-xl tabular-nums"
              />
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

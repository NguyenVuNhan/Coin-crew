import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react';
import { formatMoney, vnDate, type ContractLoanFigureResponse } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useAddBankFigure } from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { AmountField, evaluateAmountExpression } from '../AmountField';
import { formatVndDots } from './loanRates';

function sanitizeDotVnd(raw: string): string {
  return raw.replace(/[^0-9.+\-\u2212]/g, '');
}

function parseDotVnd(raw: string): number | null {
  const cleaned = raw.trim().replace(/\./g, '');
  if (!cleaned) return null;
  if (/^\d+$/.test(cleaned)) {
    const n = Number(cleaned);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  return evaluateAmountExpression(cleaned, 'VND');
}

export interface BankFigureSheetProps {
  open: boolean;
  onClose: () => void;
  loanId: string;
  appPrincipalLeft: number;
  onSaved: (res: ContractLoanFigureResponse) => void;
}

export function BankFigureSheet({
  open,
  onClose,
  loanId,
  appPrincipalLeft,
  onSaved,
}: BankFigureSheetProps): JSX.Element {
  const t = useT();
  const addFigure = useAddBankFigure(loanId);

  const [date, setDate] = useState(() => vnDate(new Date()));
  const [principalText, setPrincipalText] = useState('');
  const [interestText, setInterestText] = useState('');
  const wasOpenRef = useRef(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDate(vnDate(new Date()));
      setPrincipalText(formatVndDots(appPrincipalLeft));
      setInterestText('');
      addFigure.reset();
    }
    wasOpenRef.current = open;
  }, [open, appPrincipalLeft, addFigure]);

  const parsedPrincipal = parseDotVnd(principalText);
  const parsedInterest = interestText.trim() ? parseDotVnd(interestText) : null;
  const principalDiff =
    parsedPrincipal !== null ? parsedPrincipal - appPrincipalLeft : 0;

  const valid =
    Boolean(date) &&
    parsedPrincipal !== null &&
    parsedPrincipal >= 0 &&
    (interestText.trim() === '' || (parsedInterest !== null && parsedInterest >= 0));

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid || parsedPrincipal === null || addFigure.isPending) return;
    addFigure.mutate(
      {
        date,
        principalLeft: parsedPrincipal,
        interestDue: parsedInterest,
      },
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
      title={t('loans.bankSheetTitle')}
      initialFocusRef={dateInputRef}
    >
      <form
        data-testid="bank-figure-sheet"
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
      >
        <p className="m-0 text-sm text-muted-foreground">{t('loans.bankSheetSub')}</p>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="bank-figure-date">{t('loans.bankSheetDate')}</Label>
          <Input
            ref={dateInputRef}
            id="bank-figure-date"
            data-testid="bank-figure-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="text-base min-h-11 rounded-xl"
            required
          />
        </div>

        <AmountField
          label={t('loans.bankSheetPrincipalLeft')}
          testId="bank-figure-principal"
          currency="VND"
          value={principalText}
          onChange={setPrincipalText}
          parseValue={parseDotVnd}
          sanitizeValue={sanitizeDotVnd}
        />

        <AmountField
          label={t('loans.bankSheetInterestDue')}
          testId="bank-figure-interest"
          currency="VND"
          value={interestText}
          onChange={setInterestText}
          parseValue={parseDotVnd}
          sanitizeValue={sanitizeDotVnd}
        />

        {parsedPrincipal !== null && principalDiff !== 0 && (
          <div
            data-testid="bank-figure-diff"
            className="rounded-xl bg-warning-soft text-warning-foreground border border-warning-border px-3.5 py-3 text-xs tabular-nums"
          >
            {t('loans.bankSheetDiff', {
              bank: formatMoney(parsedPrincipal, 'VND'),
              app: formatMoney(appPrincipalLeft, 'VND'),
              diff: formatMoney(Math.abs(principalDiff), 'VND'),
            })}
          </div>
        )}

        {addFigure.error && <InlineError error={addFigure.error} />}

        <Button
          type="submit"
          variant="primary"
          block
          data-testid="bank-figure-save"
          loading={addFigure.isPending}
          disabled={!valid || addFigure.isPending}
        >
          {t('loans.bankSheetSave')}
        </Button>
      </form>
    </Sheet>
  );
}

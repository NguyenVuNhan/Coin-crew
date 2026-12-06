import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import {
  formatMoney,
  vnDate,
  type ContractLoanFigureDeleteResponse,
  type ContractLoanFigureResponse,
  type ContractLoanFigureView,
} from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import {
  useAddBankFigure,
  useDeleteBankFigure,
} from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { AmountField, evaluateAmountExpression } from '../AmountField';
import { formatLoanDayMonthSmart } from './LoansSection';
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
  figures?: ContractLoanFigureView[];
  onSaved: (res: ContractLoanFigureResponse) => void;
  onDeleted?: (res: ContractLoanFigureDeleteResponse) => void;
}

export function BankFigureSheet({
  open,
  onClose,
  loanId,
  appPrincipalLeft,
  figures = [],
  onSaved,
  onDeleted,
}: BankFigureSheetProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const dateHintId = useId();
  const addFigure = useAddBankFigure(loanId);
  const deleteFigure = useDeleteBankFigure(loanId);

  const [date, setDate] = useState(() => vnDate(new Date()));
  const [principalText, setPrincipalText] = useState('');
  const [principalTouched, setPrincipalTouched] = useState(false);
  const principalErrorId = useId();
  const formId = useId();
  const [interestText, setInterestText] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ContractLoanFigureView | null>(null);
  const wasOpenRef = useRef(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const sortedFigures = useMemo(
    () => [...figures].sort((a, b) => b.date.localeCompare(a.date)),
    [figures],
  );

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDate(vnDate(new Date()));
      setPrincipalTouched(false);
      setPrincipalText(formatVndDots(appPrincipalLeft));
      setInterestText('');
      addFigure.reset();
    }
    wasOpenRef.current = open;
  }, [open, appPrincipalLeft, addFigure]);

  const statementDay = Date.parse(date);
  const writtenDate = Number.isFinite(statementDay)
    ? new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(statementDay)
    : '';

  const parsedPrincipal = parseDotVnd(principalText);
  const parsedInterest = interestText.trim() ? parseDotVnd(interestText) : null;
  const showPrincipalError = principalTouched && (parsedPrincipal === null || parsedPrincipal < 0);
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
      footer={(
        <Button
          type="submit"
          form={formId}
          variant="primary"
          block
          data-testid="bank-figure-save"
          loading={addFigure.isPending}
          disabled={!valid || addFigure.isPending}
        >
          {t('loans.bankSheetSave')}
        </Button>
      )}
    >
      <form
        data-testid="bank-figure-sheet"
        id={formId}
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
            aria-describedby={writtenDate ? dateHintId : undefined}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="text-base min-h-11 rounded-xl"
            required
          />
          {writtenDate && (
            <time id={dateHintId} dateTime={date} className="text-sm text-muted-foreground">
              {writtenDate}
            </time>
          )}
        </div>

        <AmountField
          stacked
          label={t('loans.bankSheetPrincipalLeft')}
          required
          onBlur={() => setPrincipalTouched(true)}
          errorId={showPrincipalError ? principalErrorId : undefined}
          testId="bank-figure-principal"
          currency="VND"
          value={principalText}
          onChange={setPrincipalText}
          parseValue={parseDotVnd}
          sanitizeValue={sanitizeDotVnd}
        />

        {showPrincipalError && (
          <p id={principalErrorId} role="alert" className="m-0 text-sm text-danger">
            {t('loans.bankPrincipalHelp')}
          </p>
        )}

        <AmountField
          stacked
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


      </form>

      {sortedFigures.length > 0 && (
        <div
          data-testid="bank-figure-list"
          className="mt-5 pt-4 border-t border-border flex flex-col gap-2"
        >
          <div className="text-xs font-semibold text-muted-foreground">
            {t('loans.bankSheetSavedTitle')}
          </div>
          <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
            {sortedFigures.map((fig) => (
              <div
                key={fig.id}
                data-testid={`bank-figure-item-${fig.id}`}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 min-h-12"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground tabular-nums">
                    {formatLoanDayMonthSmart(fig.date)}
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {formatMoney(fig.principalLeft, 'VND')}
                    {fig.interestDue !== null
                      ? ` · ${formatMoney(fig.interestDue, 'VND')}`
                      : ''}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid={`bank-figure-delete-${fig.id}`}
                  aria-label={t('loans.bankSheetDeleteAria', {
                    date: formatLoanDayMonthSmart(fig.date),
                  })}
                  onClick={() => {
                    deleteFigure.reset();
                    setPendingDelete(fig);
                  }}
                  className="size-11 -mr-1 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-danger hover:bg-danger-soft bg-transparent border-0 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={t('loans.bankSheetDeleteTitle')}
        describedBy="bank-figure-delete-desc"
      >
        <div data-testid="bank-figure-delete-modal" className="flex flex-col gap-4">
          {pendingDelete && (
            <p
              id="bank-figure-delete-desc"
              className="m-0 text-sm text-muted-foreground tabular-nums"
            >
              {t('loans.bankSheetDeleteConfirm', {
                date: formatLoanDayMonthSmart(pendingDelete.date),
                principal: formatMoney(pendingDelete.principalLeft, 'VND'),
              })}
            </p>
          )}
          {deleteFigure.error && <InlineError error={deleteFigure.error} />}
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="danger"
              block
              data-testid="bank-figure-delete-confirm"
              loading={deleteFigure.isPending}
              onClick={() => {
                if (!pendingDelete || deleteFigure.isPending) return;
                deleteFigure.mutate(pendingDelete.id, {
                  onSuccess: (res) => {
                    setPendingDelete(null);
                    onDeleted?.(res);
                  },
                });
              }}
            >
              {t('loans.bankSheetDeleteCta')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              block
              data-testid="bank-figure-delete-cancel"
              onClick={() => setPendingDelete(null)}
            >
              {t('loans.adoptConfirmCancel')}
            </Button>
          </div>
        </div>
      </Modal>
    </Sheet>
  );
}

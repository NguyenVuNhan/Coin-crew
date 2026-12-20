import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import {
  formatMoney,
  parseVnd,
  type ContractLoanBase,
  type ContractLoanDisbursementResponse,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import {
  useDeleteLoanDisbursement,
  useRecordLoanDisbursement,
} from '@cc/web-data-access/contractLoans';
import { readLastWallet, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { todayLocal } from '@cc/web-util/localDate';
import { AmountField, evaluateAmountExpression } from '../AmountField';
import { EntryDateRow } from '../EntryDateRow';
import { showUndo } from '../UndoSnackbarHost';
import { WalletIcon } from '../WalletIcon';
import { WalletPickerSheet } from '../WalletPickerSheet';

const MIN_DISBURSEMENT_AMOUNT = 1_000;

function parseDisbursementAmount(text: string): number | null {
  return parseVnd(text) ?? evaluateAmountExpression(text, 'VND');
}

function sanitizeDisbursementAmount(raw: string): string {
  return raw.replace(/[^0-9.,+\-\u2212 kKtTrR]/g, '');
}

function formatFullDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

export interface LoanDisbursementSheetProps {
  open: boolean;
  onClose: () => void;
  loan: ContractLoanBase;
  initial?: {
    amount?: number;
    date?: string;
    walletId?: string;
  };
  onSaved?: (res: ContractLoanDisbursementResponse) => void;
}

export function LoanDisbursementSheet({
  open,
  onClose,
  loan,
  initial,
  onSaved,
}: LoanDisbursementSheetProps): JSX.Element {
  const t = useT();
  const formId = useId();
  const noteInputId = useId();
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  const walletsQuery = useWalletDetails({ enabled: open });
  const recordDisbursement = useRecordLoanDisbursement(loan.id);
  const deleteDisbursement = useDeleteLoanDisbursement(loan.id);

  const activeVndWallets = useMemo(
    () => (walletsQuery.data?.wallets ?? []).filter((w) => !w.archived && w.currency === 'VND'),
    [walletsQuery.data?.wallets],
  );

  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(() => todayLocal());
  const [walletId, setWalletId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [walletPickerOpen, setWalletPickerOpen] = useState(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setAmountText(
        initial?.amount && initial.amount > 0 ? String(Math.trunc(initial.amount)) : '',
      );
      setDate(initial?.date ?? todayLocal());
      setWalletId(initial?.walletId ?? null);
      setNote('');
      setWalletPickerOpen(false);
      recordDisbursement.reset();
    }
    wasOpenRef.current = open;
  }, [open, initial?.amount, initial?.date, initial?.walletId, recordDisbursement]);

  const selectedWallet = useMemo(() => {
    if (walletId) {
      const explicit = activeVndWallets.find((w) => w.id === walletId);
      if (explicit) return explicit;
    }
    const nonSavingVnd = activeVndWallets.filter((w) => w.kind !== 'saving');
    const lastId = readLastWallet();
    if (lastId) {
      const last = nonSavingVnd.find((w) => w.id === lastId);
      if (last) return last;
    }
    if (nonSavingVnd[0]) return nonSavingVnd[0];
    if (loan.fundWalletId) {
      const fund = activeVndWallets.find((w) => w.id === loan.fundWalletId);
      if (fund) return fund;
    }
    return activeVndWallets[0] ?? null;
  }, [activeVndWallets, walletId, loan.fundWalletId]);

  const parsedAmount = parseDisbursementAmount(amountText);
  const isInvalidAmount = amountText.trim().length > 0 && parsedAmount === null;
  const isTooSmall = parsedAmount !== null && parsedAmount < MIN_DISBURSEMENT_AMOUNT;
  const hasValidAmount = parsedAmount !== null && parsedAmount >= MIN_DISBURSEMENT_AMOUNT;

  const isBeforeStart = Boolean(date && loan.startDate && date < loan.startDate);
  const isAfterEnd = Boolean(date && loan.endDate && date > loan.endDate);

  const canSave =
    hasValidAmount &&
    Boolean(date) &&
    !isBeforeStart &&
    Boolean(selectedWallet) &&
    !recordDisbursement.isPending;

  const principalBefore = loan.state.principalLeft;
  const principalAfter = hasValidAmount ? principalBefore + parsedAmount : principalBefore;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSave || parsedAmount === null || !selectedWallet) return;
    recordDisbursement.mutate(
      {
        date,
        amount: parsedAmount,
        walletId: selectedWallet.id,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: (res) => {
          const savedId = res.disbursement.id;
          const savedAmount = res.disbursement.amount;
          const savedAfter = res.loan.state.principalLeft;
          onSaved?.(res);
          onClose();
          showUndo({
            message: t('loans.disbursementSavedDetail', {
              amount: formatMoney(savedAmount, 'VND'),
              after: formatMoney(savedAfter, 'VND'),
            }),
            actionLabel: t('common.undo'),
            onAction: () => {
              deleteDisbursement.mutate({ loanId: loan.id, disbursementId: savedId });
            },
          });
        },
      },
    );
  };

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={t('loans.disburseMore')}
        initialFocusRef={amountInputRef}
        footer={
          <div className="flex flex-col gap-2">
            {hasValidAmount && selectedWallet && (
              <p
                data-testid="loan-disburse-preview"
                className="m-0 text-xs text-muted-foreground tabular-nums text-center"
              >
                {t('loans.disbursePreview', {
                  before: formatMoney(principalBefore, 'VND'),
                  after: formatMoney(principalAfter, 'VND'),
                  wallet: selectedWallet.name,
                  amount: formatMoney(parsedAmount, 'VND'),
                })}
              </p>
            )}
            <Button
              type="submit"
              form={formId}
              variant="primary"
              block
              data-testid="loan-disburse-save"
              loading={recordDisbursement.isPending}
              disabled={!canSave}
            >
              {hasValidAmount && selectedWallet
                ? t('loans.disburseSaveTo', {
                    amount: formatMoney(parsedAmount, 'VND'),
                    wallet: selectedWallet.name,
                  })
                : t('loans.disburseSave')}
            </Button>
          </div>
        }
      >
        <form
          id={formId}
          data-testid="loan-disburse-sheet"
          onSubmit={handleSubmit}
          className="flex flex-col gap-4"
        >
          <p
            data-testid="loan-disburse-subtitle"
            className="m-0 -mt-2 text-sm text-muted-foreground truncate"
          >
            {loan.name}
          </p>

          <div className="flex flex-col gap-1">
            <AmountField
              stacked
              required
              label={t('personalEntry.amountBoxLabel')}
              currency="VND"
              value={amountText}
              onChange={setAmountText}
              parseValue={parseDisbursementAmount}
              sanitizeValue={sanitizeDisbursementAmount}
              inputRef={amountInputRef}
              testId="loan-disburse-amount"
            />
            {isInvalidAmount && (
              <p role="alert" className="m-0 px-1 text-sm text-danger">
                {t('personalEntry.amountInvalid')}
              </p>
            )}
            {isTooSmall && (
              <p
                data-testid="loan-disburse-amount-min"
                className="m-0 px-1 text-xs text-muted-foreground tabular-nums"
              >
                {t('loans.disburseAmountMin', {
                  min: formatMoney(MIN_DISBURSEMENT_AMOUNT, 'VND'),
                })}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
              <EntryDateRow
                date={date}
                time={null}
                showTime={false}
                onChange={(next) => setDate(next.date)}
              />

              <button
                type="button"
                data-testid="loan-disburse-wallet"
                onClick={() => setWalletPickerOpen(true)}
                className="w-full min-h-11 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="text-sm font-medium text-muted-foreground shrink-0">
                  {t('personalEntry.wallet')}
                </span>
                <span className="flex items-center gap-2 min-w-0 text-base font-medium text-foreground">
                  {selectedWallet && <WalletIcon icon={selectedWallet.icon} size="xs" />}
                  <span className="truncate">
                    {selectedWallet ? selectedWallet.name : '—'}
                  </span>
                  <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
                </span>
              </button>
            </div>
            {isBeforeStart && (
              <p
                role="alert"
                data-testid="loan-disburse-date-error"
                className="m-0 px-1 text-sm text-danger tabular-nums"
              >
                {t('loans.disburseDateBeforeStart', {
                  date: formatFullDate(loan.startDate),
                })}
              </p>
            )}
            {!isBeforeStart && isAfterEnd && (
              <p
                data-testid="loan-disburse-date-warning"
                className="m-0 px-1 text-xs text-muted-foreground tabular-nums"
              >
                {t('loans.disburseDateAfterEnd', {
                  date: formatFullDate(loan.endDate),
                })}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={noteInputId}>{t('personalEntry.note')}</Label>
            <Input
              id={noteInputId}
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('personalEntry.notePlaceholder')}
              maxLength={200}
              className="text-base min-h-11 rounded-xl"
            />
          </div>

          {recordDisbursement.error && <InlineError error={recordDisbursement.error} />}
        </form>
      </Sheet>

      <WalletPickerSheet
        open={walletPickerOpen}
        onClose={() => setWalletPickerOpen(false)}
        wallets={activeVndWallets}
        selectedId={selectedWallet?.id ?? null}
        onPick={(id) => {
          setWalletId(id);
          setWalletPickerOpen(false);
        }}
      />
    </>
  );
}

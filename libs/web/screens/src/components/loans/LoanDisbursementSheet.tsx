import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import type { ContractLoanBase, ContractLoanDisbursementResponse } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useRecordLoanDisbursement } from '@cc/web-data-access/contractLoans';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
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
      setWalletId(initial?.walletId ?? loan.fundWalletId ?? null);
      setNote('');
      setWalletPickerOpen(false);
      recordDisbursement.reset();
    }
    wasOpenRef.current = open;
  }, [open, initial?.amount, initial?.date, initial?.walletId, loan.fundWalletId, recordDisbursement]);

  const selectedWallet = useMemo(
    () =>
      (walletId ? activeVndWallets.find((w) => w.id === walletId) : undefined) ??
      (loan.fundWalletId ? activeVndWallets.find((w) => w.id === loan.fundWalletId) : undefined) ??
      activeVndWallets[0] ??
      null,
    [activeVndWallets, walletId, loan.fundWalletId],
  );

  const parsedAmount = evaluateAmountExpression(amountText, 'VND');
  const canSave =
    parsedAmount !== null &&
    parsedAmount > 0 &&
    Boolean(date) &&
    Boolean(selectedWallet) &&
    !recordDisbursement.isPending;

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
          onSaved?.(res);
          onClose();
          showUndo({ message: t('loans.disbursementSaved') });
        },
      },
    );
  };

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={t('loans.disburseMoreTitle', { loan: loan.name })}
        initialFocusRef={amountInputRef}
        footer={
          <Button
            type="submit"
            form={formId}
            variant="primary"
            block
            data-testid="loan-disburse-save"
            loading={recordDisbursement.isPending}
            disabled={!canSave}
          >
            {t('loans.disburseSave')}
          </Button>
        }
      >
        <form
          id={formId}
          data-testid="loan-disburse-sheet"
          onSubmit={handleSubmit}
          className="flex flex-col gap-4"
        >
          <AmountField
            stacked
            required
            label={t('personalEntry.amountBoxLabel')}
            currency="VND"
            value={amountText}
            onChange={setAmountText}
            inputRef={amountInputRef}
            testId="loan-disburse-amount"
          />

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

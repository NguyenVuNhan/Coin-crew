import { useEffect, useId, useRef, useState, type JSX } from 'react';
import { formatVnd, type TermDepositView } from '@cc/core';
import {
  useCloseDeposit,
  useDeleteDeposit,
  useUpdateDeposit,
} from '@cc/web-data-access/termDeposits';
import { useLang, useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownError, validationReason } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { AmountField, evaluateAmountExpression } from '../AmountField';
import { DepositFields, formatDepositDate, parseRateBps } from './DepositFields';
import { depositDaysLeft, depositRateText, depositTermLabel } from './DepositList';

export interface DepositSheetProps {
  deposit: TermDepositView | null;
  open: boolean;
  onClose(): void;
  /** Today's wallet balance (the deposit's own amount is already out of it). */
  walletBalance: number;
  /** Called after the deposit is deleted (its outgoing row is gone too). */
  onRemoved?(): void;
}

type Mode = 'view' | 'edit';

/** A deposit's details and Delete; while active also Edit and Close early. */
export function DepositSheet({
  deposit: depositProp,
  open,
  onClose,
  walletBalance,
  onRemoved,
}: DepositSheetProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  // Keep the last deposit while the sheet animates out after the caller clears it.
  const lastDeposit = useRef<TermDepositView | null>(depositProp);
  if (depositProp) lastDeposit.current = depositProp;
  const deposit = depositProp ?? lastDeposit.current;
  const noteId = useId();
  const updateDeposit = useUpdateDeposit();
  const closeDeposit = useCloseDeposit();
  const deleteDeposit = useDeleteDeposit();

  const [mode, setMode] = useState<Mode>('view');
  const [confirm, setConfirm] = useState<'close' | 'delete' | null>(null);
  const [amountText, setAmountText] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState<string | null>(null);
  const [rateText, setRateText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setMode('view');
      setConfirm(null);
      setEditError(null);
    }
  }, [open]);

  const startEdit = (d: TermDepositView) => {
    setAmountText(String(d.amount));
    setStartDate(d.startDate);
    setEndDate(d.endDate);
    setRateText(depositRateText(d.rateBps, lang));
    setNoteText(d.note ?? '');
    setEditError(null);
    updateDeposit.reset();
    setMode('edit');
  };

  const active = deposit?.status === 'active';
  const amount = evaluateAmountExpression(amountText, 'VND') ?? 0;
  // Editing frees the deposit's own amount first.
  const editBalance = walletBalance + (deposit?.amount ?? 0);
  const rateBps = parseRateBps(rateText);
  const canSave =
    amount > 0 &&
    amount <= editBalance &&
    rateBps !== null &&
    endDate !== null &&
    endDate > startDate;

  const save = () => {
    if (!deposit || !canSave || endDate === null || rateBps === null) return;
    const note = noteText.trim();
    updateDeposit.mutate(
      {
        id: deposit.id,
        input: { amount, rateBps, startDate, endDate, note: note === '' ? null : note },
      },
      {
        onSuccess: () => {
          setMode('view');
          onClose();
        },
        onError: (err) =>
          setEditError(
            validationReason(err) === 'depositExceedsBalance'
              ? t('deposit.onlyHave', { balance: formatVnd(editBalance) })
              : null,
          ),
      },
    );
  };

  const exceedsText =
    amount > editBalance ? t('deposit.onlyHave', { balance: formatVnd(editBalance) }) : editError;
  const daysLeft = deposit ? depositDaysLeft(deposit.endDate) : 0;
  const statusPill = !deposit ? null : deposit.status === 'active' ? (
    <Pill data-testid="deposit-status" tone="accent" className="tabular-nums">
      {daysLeft <= 0 ? t('wallet.endsToday') : t('wallet.daysLeft', { n: daysLeft })}
    </Pill>
  ) : deposit.status === 'matured' ? (
    <Pill data-testid="deposit-status" tone="success" className="tabular-nums">
      {t('deposit.statusMatured', { date: formatDepositDate(deposit.endDate).slice(0, 5) })}
    </Pill>
  ) : (
    <Pill data-testid="deposit-status" tone="neutral">
      {t('deposit.statusClosed')}
    </Pill>
  );

  const title = deposit
    ? t('wallet.depositEnds', { date: formatDepositDate(deposit.endDate) })
    : '';

  return (
    <>
      <Sheet open={open && deposit !== null} onClose={onClose} title={title}>
        {deposit && mode === 'view' && (
          <div data-testid="deposit-sheet" className="flex flex-col gap-3 pb-2">
            <div className="flex">{statusPill}</div>
            <dl className="m-0 rounded-xl bg-card border border-border divide-y divide-border overflow-hidden">
              <DetailRow label={t('deposit.principal')} value={formatVnd(deposit.amount)} />
              {deposit.status !== 'closed_early' && (
                <DetailRow
                  label={
                    deposit.status === 'matured' ? t('deposit.interest') : t('deposit.interestEstimate')
                  }
                  value={`+${formatVnd(deposit.interest)}`}
                  valueClassName="text-success"
                />
              )}
              <DetailRow
                label={t('deposit.rate')}
                value={t('deposit.ratePerYear', { rate: depositRateText(deposit.rateBps, lang) })}
              />
              <DetailRow label={t('deposit.term')} value={depositTermLabel(deposit, t)} />
              <DetailRow label={t('deposit.startDate')} value={formatDepositDate(deposit.startDate)} />
              <DetailRow label={t('deposit.endDate')} value={formatDepositDate(deposit.endDate)} />
              {deposit.note && (
                <div className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                  <dt className="text-muted-foreground shrink-0">{t('deposit.note')}</dt>
                  <dd
                    data-testid="deposit-note"
                    className="m-0 font-medium text-foreground text-right break-words min-w-0"
                  >
                    {deposit.note}
                  </dd>
                </div>
              )}
            </dl>

            {active && (
              <p className="m-0 rounded-xl bg-secondary text-secondary-foreground px-4 py-3 text-sm">
                {t('deposit.notCounted')}
              </p>
            )}

            {closeDeposit.error && <InlineError error={closeDeposit.error} />}
            {deleteDeposit.error && <InlineError error={deleteDeposit.error} />}

            <div className="flex flex-col gap-2 pt-1">
              {active && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    block
                    data-testid="deposit-edit"
                    onClick={() => startEdit(deposit)}
                  >
                    <Icon name="edit" size={16} />
                    {t('deposit.edit')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    block
                    data-testid="deposit-close-early"
                    onClick={() => setConfirm('close')}
                  >
                    {t('deposit.closeEarly')}
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="ghost"
                block
                data-testid="deposit-delete"
                onClick={() => setConfirm('delete')}
                className="text-danger border border-danger/30 hover:bg-danger-soft/50 hover:text-danger"
              >
                <Icon name="trash" size={16} />
                {t('deposit.delete')}
              </Button>
            </div>
          </div>
        )}

        {deposit && mode === 'edit' && (
          <div data-testid="deposit-edit-form" className="flex flex-col gap-3 pb-2">
            <AmountField
              label={t('deposit.principal')}
              value={amountText}
              currency="VND"
              onChange={(v) => {
                setAmountText(v);
                setEditError(null);
              }}
              testId="deposit-edit-amount"
              inputTestId="deposit-edit-amount-input"
            />
            {exceedsText && (
              <InlineError error={ownError(exceedsText)} className="-mt-1" />
            )}
            <DepositFields
              amount={amount}
              startDate={startDate}
              onStartDate={setStartDate}
              endDate={endDate}
              onEndDate={setEndDate}
              rateText={rateText}
              onRateText={setRateText}
              error={null}
            />
            <div className="rounded-xl bg-card flex flex-col gap-1 px-4 py-2">
              <Label htmlFor={noteId} className="text-sm font-medium text-muted-foreground">
                {t('deposit.note')}
              </Label>
              <Input
                id={noteId}
                data-testid="deposit-edit-note"
                value={noteText}
                maxLength={200}
                onChange={(e) => setNoteText(e.target.value)}
                className="text-base min-h-11 border-0 shadow-none px-0 focus-visible:ring-0"
              />
            </div>
            {updateDeposit.error && editError === null && <InlineError error={updateDeposit.error} />}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" className="flex-1" onClick={() => setMode('view')}>
                {t('common.cancel')}
              </Button>
              <Button
                type="button"
                variant="primary"
                className="flex-1"
                data-testid="deposit-edit-save"
                disabled={!canSave}
                loading={updateDeposit.isPending}
                onClick={save}
              >
                {t('deposit.save')}
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      <Modal
        open={open && confirm === 'close'}
        onClose={() => setConfirm(null)}
        title={t('deposit.closeEarly')}
      >
        <div className="flex flex-col gap-4">
          <p className="m-0 text-sm text-muted-foreground">{t('deposit.closeEarlyBody')}</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setConfirm(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              data-testid="deposit-close-confirm"
              loading={closeDeposit.isPending}
              onClick={() => {
                if (!deposit) return;
                closeDeposit.mutate(deposit.id, {
                  onSuccess: () => {
                    setConfirm(null);
                    onClose();
                  },
                  onError: () => setConfirm(null),
                });
              }}
            >
              {t('deposit.closeEarly')}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={open && confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title={t('deposit.delete')}
      >
        <div className="flex flex-col gap-4">
          {deposit && (
            <>
              <p className="m-0 text-sm font-medium text-foreground tabular-nums">
                {t('wallet.depositEnds', { date: formatDepositDate(deposit.endDate) })} ·{' '}
                {formatVnd(deposit.amount)}
              </p>
              <p data-testid="deposit-delete-body" className="m-0 text-sm text-muted-foreground">
                {deposit.status === 'active'
                  ? t('deposit.deleteBodyActive', { amount: formatVnd(deposit.amount) })
                  : t('deposit.deleteBodyDone')}
              </p>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setConfirm(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              data-testid="deposit-delete-confirm"
              loading={deleteDeposit.isPending}
              onClick={() => {
                if (!deposit) return;
                deleteDeposit.mutate(deposit.id, {
                  onSuccess: () => {
                    setConfirm(null);
                    onClose();
                    onRemoved?.();
                  },
                  onError: () => setConfirm(null),
                });
              }}
            >
              {t('deposit.delete')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

function DetailRow({
  label,
  value,
  valueClassName = 'text-foreground',
}: {
  label: string;
  value: string;
  valueClassName?: string;
}): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`m-0 font-medium tabular-nums text-right ${valueClassName}`}>{value}</dd>
    </div>
  );
}

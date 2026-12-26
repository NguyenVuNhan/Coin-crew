import { useEffect, useId, useRef, useState, type JSX } from 'react';
import { Link } from 'react-router';
import { formatVnd, type TermDepositView } from '@cc/core';
import { useLoans } from '@cc/web-data-access/contractLoans';
import {
  useAssignDeposit,
  useCloseDeposit,
  useDeleteDeposit,
  useUpdateDeposit,
} from '../data/termDeposits';
import { useReservations } from '../data/reservations';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { useLang } from '@cc/web-i18n';
import { useT } from '../copy';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownError, validationReason } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { addDaysToDate, formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { AmountField, evaluateAmountExpression } from '@cc/web-shared/components/AmountField';
import { CashWalletRow } from '@cc/web-shared/components/CashWalletRow';
import { useCashWallet } from '@cc/web-shared/lib/useCashWallet';
import { TagInput } from '@cc/web-shared/components/TagInput';
import { showUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { DepositFields, depositAlreadyEnded, parseRateBps } from './DepositFields';
import { DepositLoanRow } from './DepositLoanRow';
import { DepositStatusPill, depositRateText, depositTermLabel } from './DepositList';
import { DepositReservation } from './DepositReservation';

export interface DepositSheetProps {
  deposit: TermDepositView | null;
  open: boolean;
  onClose(): void;
  /** Today's wallet balance (the deposit's own amount is already out of it). */
  walletBalance: number;
  canAssignReservation?: boolean;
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
  canAssignReservation = true,
  onRemoved,
}: DepositSheetProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  // Keep the last deposit while the sheet animates out after the caller clears it.
  const lastDeposit = useRef<TermDepositView | null>(depositProp);
  if (depositProp) lastDeposit.current = depositProp;
  const deposit = depositProp ?? lastDeposit.current;
  const noteId = useId();
  const editButtonId = useId();
  const closeDateId = useId();
  const updateDeposit = useUpdateDeposit();
  const closeDeposit = useCloseDeposit();
  const deleteDeposit = useDeleteDeposit();
  const assignDeposit = useAssignDeposit();
  const reservations = useReservations({ enabled: open && deposit !== null });
  const loansQuery = useLoans({ enabled: open && deposit !== null });
  const walletsQuery = useWalletDetails({ enabled: open && deposit !== null });
  const { reset: resetUpdate } = updateDeposit;
  const { reset: resetClose } = closeDeposit;
  const { reset: resetDelete } = deleteDeposit;
  const amountInputRef = useRef<HTMLInputElement>(null);
  /** Where focus goes once the form is drawn: the amount on entering edit, the Edit button on leaving it. */
  const focusNext = useRef<'amount' | 'edit' | null>(null);

  const [mode, setMode] = useState<Mode>('view');
  const [confirm, setConfirm] = useState<'close' | 'delete' | 'assign' | null>(null);
  const [assignPurpose, setAssignPurpose] = useState<string | null>(null);
  const [amountText, setAmountText] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState<string | null>(null);
  const [rateText, setRateText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [loanId, setLoanId] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [closeDate, setCloseDate] = useState(() => todayLocal());

  const active = deposit?.status === 'active';
  const depositPurpose = deposit?.reservationId ?? null;
  const reservationName = reservations.data?.reservations.find(({ id }) => id === depositPurpose)?.name;
  const savedLoanId = deposit?.loanId ?? null;
  const savedLoan = savedLoanId
    ? (loansQuery.data?.loans.find((l) => l.id === savedLoanId) ?? null)
    : null;
  const amount = evaluateAmountExpression(amountText, 'VND') ?? 0;

  const allWallets = walletsQuery.data?.wallets ?? [];
  const ownWallet = deposit ? allWallets.find((w) => w.id === deposit.walletId) : undefined;
  const savedCashWalletId = deposit?.cashWalletId ?? null;
  const savedPayerWallet = savedCashWalletId
    ? (allWallets.find((w) => w.id === savedCashWalletId) ?? null)
    : null;
  const everydayOptions = allWallets
    .filter(
      (w) =>
        !w.archived &&
        w.kind === 'everyday' &&
        w.currency === 'VND' &&
        w.id !== deposit?.walletId,
    )
    .map((wallet) => ({
      wallet,
      available:
        reservations.data?.wallets.find((rw) => rw.walletId === wallet.id)?.availableMinor ??
        wallet.balance,
    }));

  const ownResWallet = reservations.data?.wallets.find(({ walletId }) => walletId === deposit?.walletId);
  const availableCash = ownResWallet?.availableMinor ?? walletBalance;
  const ownCashForRow = ownResWallet
    ? ownResWallet.availableMinor + ownResWallet.reservedMinor
    : walletBalance;

  const cashWallet = useCashWallet({
    direction: 'from',
    ownWallet,
    ownCash: ownCashForRow,
    everyday: everydayOptions.map((o) => ({ id: o.wallet.id, isDefault: o.wallet.isDefault })),
    lastUsedId: null,
    amount,
    resetKey: `${deposit?.id ?? ''}:${mode}`,
    fixed: true,
    initialValue: savedCashWalletId,
  });
  const { reset: resetCashWallet } = cashWallet;

  useEffect(() => {
    if (!open) {
      setMode('view');
      setConfirm(null);
      setLoanId(null);
      setEditError(null);
      resetCashWallet();
      // Errors belong to the deposit they were about, not the next one opened.
      resetUpdate();
      resetClose();
      resetDelete();
    }
  }, [open, resetCashWallet, resetUpdate, resetClose, resetDelete]);

  useEffect(() => {
    resetCashWallet();
  }, [deposit?.id, resetCashWallet]);

  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    if (target === 'amount') amountInputRef.current?.focus();
    else document.getElementById(editButtonId)?.focus();
  }, [mode, editButtonId]);

  const cancelEdit = () => {
    resetCashWallet();
    focusNext.current = 'edit';
    setMode('view');
  };

  const startEdit = (d: TermDepositView) => {
    setAmountText(String(d.amount));
    setStartDate(d.startDate);
    setEndDate(d.endDate);
    setRateText(depositRateText(d.rateBps, lang));
    setNoteText(d.note ?? '');
    setTags(d.tags ?? []);
    setLoanId(d.loanId ?? null);
    setEditError(null);
    resetCashWallet();
    updateDeposit.reset();
    focusNext.current = 'amount';
    setMode('edit');
  };

  // Close early: any day from the start up to today, and before the end date.
  const closeMin = deposit?.startDate ?? '';
  const closeMax = deposit
    ? [todayLocal(), addDaysToDate(deposit.endDate, -1)].sort()[0]!
    : todayLocal();
  const openClose = () => {
    setCloseDate(closeMax < closeMin ? closeMin : closeMax);
    closeDeposit.reset();
    setConfirm('close');
  };

  const nextCashWalletId = cashWallet.value;
  const nextPayerEntry = nextCashWalletId
    ? everydayOptions.find((o) => o.wallet.id === nextCashWalletId)
    : undefined;
  const nextPayerWallet =
    nextPayerEntry?.wallet ??
    (savedPayerWallet?.id === nextCashWalletId ? savedPayerWallet : null);
  const nextPayerAvailable = nextCashWalletId
    ? (reservations.data?.wallets.find(({ walletId }) => walletId === nextCashWalletId)
        ?.availableMinor ??
      nextPayerWallet?.balance ??
      0)
    : availableCash;

  const sameEverydayPayer =
    nextCashWalletId !== null && nextCashWalletId === savedCashWalletId;
  const ownAfterEveryday = nextCashWalletId === null && savedCashWalletId !== null;
  const loanOwnCashUsed =
    nextCashWalletId !== null
      ? 0
      : savedCashWalletId === null
        ? Math.max(0, amount - (deposit?.amount ?? 0))
        : amount;
  const editBalance = sameEverydayPayer
    ? nextPayerAvailable + (deposit?.amount ?? 0)
    : nextCashWalletId !== null
      ? nextPayerAvailable
      : ownAfterEveryday
        ? availableCash
        : availableCash + (deposit?.amount ?? 0);
  const rateBps = parseRateBps(rateText);
  // Only own cash skips the check for already-ended deposits; unchanged amount on same everyday payer never blocks.
  const overBalance = sameEverydayPayer
    ? amount !== (deposit?.amount ?? 0) && amount > editBalance
    : nextCashWalletId !== null
      ? amount > editBalance
      : amount > editBalance && !depositAlreadyEnded(endDate);
  const datesBad = endDate !== null && endDate <= startDate;
  const canSave =
    amount > 0 &&
    !overBalance &&
    rateBps !== null &&
    endDate !== null &&
    endDate > startDate;

  const formatExceedsMessage = () =>
    nextCashWalletId !== null && nextPayerWallet
      ? t('deposit.payerOnlyHave', {
          wallet: nextPayerWallet.name,
          balance: formatVnd(editBalance),
        })
      : t('deposit.onlyHave', { balance: formatVnd(editBalance) });

  const save = () => {
    if (!deposit || !canSave || endDate === null || rateBps === null) return;
    const note = noteText.trim();
    const payerChanged = nextCashWalletId !== savedCashWalletId;
    const loanChanged = loanId !== savedLoanId;
    const savedTags = deposit.tags ?? [];
    // Sent only when changed, so saving other fields never rewrites them.
    const tagsChanged = tags.length !== savedTags.length || tags.some((tag, i) => tag !== savedTags[i]);
    updateDeposit.mutate(
      {
        id: deposit.id,
        input: {
          amount,
          rateBps,
          startDate,
          endDate,
          note: note === '' ? null : note,
          ...(payerChanged ? { cashWalletId: nextCashWalletId } : {}),
          ...(loanChanged ? { loanId } : {}),
          ...(tagsChanged ? { tags } : {}),
        },
      },
      {
        onSuccess: () => {
          setMode('view');
          onClose();
        },
        onError: (err) => {
          setEditError(
            validationReason(err) === 'depositExceedsBalance' ? formatExceedsMessage() : null,
          );
          // Save was busy while it ran; put focus back on it so the error is read from there.
          requestAnimationFrame(() =>
            document.querySelector<HTMLElement>('[data-testid="deposit-edit-save"]')?.focus(),
          );
        },
      },
    );
  };

  const exceedsText = overBalance ? formatExceedsMessage() : editError;
  const statusPill = deposit ? <DepositStatusPill deposit={deposit} /> : null;

  const title = deposit
    ? t('wallet.depositEnds', { date: formatDayMonthYear(deposit.endDate) })
    : '';

  return (
    <>
      <Sheet
        open={open && deposit !== null}
        onClose={onClose}
        title={title}
        footer={
          deposit && mode === 'edit' ? (
            <div className="flex gap-2">
              <Button type="button" variant="ghost" className="flex-1" onClick={cancelEdit}>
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
          ) : undefined
        }
      >
        {deposit && mode === 'view' && (
          <div data-testid="deposit-sheet" className="flex flex-col gap-3 pb-2">
            <div className="flex">{statusPill}</div>
            <dl className="m-0 rounded-xl bg-card border border-border divide-y divide-border overflow-hidden">
              <DetailRow label={t('deposit.principal')} value={formatVnd(deposit.amount)} />
              {deposit.cashWalletId && savedPayerWallet && (
                <DetailRow label={t('personalEntry.paidFrom')} value={savedPayerWallet.name} />
              )}
              {savedLoan && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <dt className="text-muted-foreground">{t('depositLoan.label')}</dt>
                  <dd className="m-0 font-medium text-right">
                    <Link
                      to={`/loans/${encodeURIComponent(savedLoan.id)}`}
                      data-testid="deposit-loan-link"
                      onClick={onClose}
                      className="inline-flex min-h-11 items-center gap-1 -my-2.5 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                    >
                      <span>{savedLoan.name}</span>
                      <Icon name="chevronRight" size={16} className="shrink-0" />
                    </Link>
                  </dd>
                </div>
              )}
              {reservationName && <DetailRow label={t('reservation.reserveFor')} value={reservationName} />}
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
              <DetailRow label={t('deposit.term')} value={depositTermLabel(deposit)} />
              <DetailRow label={t('deposit.startDate')} value={formatDayMonthYear(deposit.startDate)} />
              <DetailRow label={t('deposit.endDate')} value={formatDayMonthYear(deposit.endDate)} />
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
              {deposit.tags && deposit.tags.length > 0 && (
                <div className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                  <dt className="text-muted-foreground shrink-0">{t('personalEntry.tags')}</dt>
                  <dd
                    data-testid="deposit-tags"
                    className="m-0 font-medium text-foreground text-right break-words min-w-0"
                  >
                    {deposit.tags.map((tag) => `#${tag}`).join(' ')}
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
              {!active && (
                <Button
                  variant="secondary"
                  block
                  href={`/entries/new?type=expense&wallet=${encodeURIComponent(deposit.walletId)}&saveAgain=${encodeURIComponent(deposit.id)}`}
                  data-testid="deposit-save-again"
                  onClick={onClose}
                >
                  {t('loanSavings.saveAgain')}
                </Button>
              )}
              {active && (
                <>
                  {canAssignReservation && depositPurpose && reservations.data && (
                    <Button type="button" variant="secondary" block onClick={() => {
                      setAssignPurpose(depositPurpose);
                      assignDeposit.reset();
                      setConfirm('assign');
                    }}>
                      {t('reservation.assignDeposit')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    block
                    id={editButtonId}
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
                    onClick={openClose}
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
              inputRef={amountInputRef}
            />
            {exceedsText && (
              <InlineError error={ownError(exceedsText)} className="-mt-1" />
            )}
            {active && ownWallet && (everydayOptions.length > 0 || Boolean(deposit.cashWalletId)) && (
              <div className="rounded-xl bg-card border border-border overflow-hidden">
                <CashWalletRow
                  direction="from"
                  ownWallet={ownWallet}
                  ownCash={ownCashForRow}
                  wallets={everydayOptions}
                  value={cashWallet.value}
                  onPick={(next) => {
                    cashWallet.pick(next);
                    setEditError(null);
                  }}
                  reason={null}
                  savedWallet={savedPayerWallet}
                />
              </div>
            )}
            {active && (
              <div className="empty:hidden [&>div>div:first-child]:border [&>div>div:first-child]:border-border">
                <DepositLoanRow
                  value={loanId}
                  onChange={setLoanId}
                  walletId={deposit.walletId}
                  startDate={startDate}
                  endDate={endDate}
                  ownCashUsed={loanOwnCashUsed}
                  replacesDepositId={deposit.id}
                />
              </div>
            )}
            <DepositFields
              amount={amount}
              startDate={startDate}
              onStartDate={setStartDate}
              endDate={endDate}
              onEndDate={setEndDate}
              rateText={rateText}
              onRateText={setRateText}
              error={datesBad ? t('deposit.endAfterStart') : null}
              bordered
            />
            <div className="rounded-xl bg-card border border-border flex flex-col gap-1 px-4 py-2">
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
            <div className="rounded-xl bg-card border border-border flex flex-col gap-2 px-4 py-3">
              <span className="text-sm font-medium text-muted-foreground">{t('personalEntry.tags')}</span>
              <TagInput value={tags} onChange={setTags} />
            </div>
            {updateDeposit.error && editError === null && <InlineError error={updateDeposit.error} />}
          </div>
        )}
      </Sheet>

      {deposit && confirm === 'assign' && (
        <Modal
          open={open}
          onClose={() => { if (!assignDeposit.isPending) setConfirm(null); }}
          title={t('reservation.assignDeposit')}
        >
          <div className="flex flex-col gap-3">
            <DepositReservation value={assignPurpose} onChange={setAssignPurpose} startDate={todayLocal()} endDate={deposit.endDate} />
            {depositPurpose && !assignPurpose && <p className="m-0 text-sm text-muted-foreground">{t('reservation.depositRelease')}</p>}
            {assignDeposit.error && <InlineError error={assignDeposit.error} />}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" disabled={assignDeposit.isPending} onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
              <Button
                type="button"
                disabled={assignPurpose === depositPurpose}
                loading={assignDeposit.isPending}
                onClick={() => assignDeposit.mutate({ id: deposit.id, reservationId: assignPurpose }, {
                  onSuccess: () => { setConfirm(null); onClose(); },
                })}
              >
                {t(assignPurpose ? 'reservation.assignConfirm' : 'reservation.confirmRelease')}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      <Modal
        open={open && confirm === 'close'}
        onClose={() => setConfirm(null)}
        title={t('deposit.closeEarly')}
      >
        <div className="flex flex-col gap-4">
          <div className="rounded-xl bg-card border border-border px-4 py-2 min-h-11 flex items-center justify-between gap-3">
            <Label htmlFor={closeDateId} className="text-sm font-medium text-muted-foreground shrink-0">
              {t('deposit.closeDate')}
            </Label>
            <Input
              id={closeDateId}
              type="date"
              data-testid="deposit-close-date"
              min={closeMin}
              max={closeMax}
              value={closeDate}
              onChange={(e) => {
                if (e.target.value) setCloseDate(e.target.value);
              }}
              className="text-base tabular-nums min-h-11 w-auto border-0 shadow-none px-0 text-right focus-visible:ring-0"
            />
          </div>
          {deposit && (
            <p data-testid="deposit-close-body" className="m-0 text-sm text-muted-foreground tabular-nums">
              {t('deposit.closeEarlyBody', {
                amount: formatVnd(deposit.amount),
                date: formatDayMonthYear(closeDate),
                interest: formatVnd(deposit.interest),
              })}
              {active && savedLoan && ` ${t('depositLoan.stopsCounting', { name: savedLoan.name })}`}
            </p>
          )}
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
                const date = closeDate < closeMin || closeDate > closeMax ? closeMax : closeDate;
                closeDeposit.mutate(
                  { id: deposit.id, date },
                  {
                    onSuccess: () => {
                      setConfirm(null);
                      onClose();
                      showUndo({
                        message: t('deposit.closedSnack', {
                          amount: formatVnd(deposit.amount),
                          date: formatDayMonthYear(date),
                        }),
                      });
                    },
                    onError: () => setConfirm(null),
                  },
                );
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
                {t('wallet.depositEnds', { date: formatDayMonthYear(deposit.endDate) })} ·{' '}
                {formatVnd(deposit.amount)}
              </p>
              <p data-testid="deposit-delete-body" className="m-0 text-sm text-muted-foreground">
                {deposit.status === 'active'
                  ? deposit.cashWalletId && savedPayerWallet
                    ? t('deposit.deleteBodyActivePaidFrom', {
                        amount: formatVnd(deposit.amount),
                        wallet: savedPayerWallet.name,
                      })
                    : t('deposit.deleteBodyActive', { amount: formatVnd(deposit.amount) })
                  : t('deposit.deleteBodyDone')}
                {active && savedLoan && ` ${t('depositLoan.stopsCounting', { name: savedLoan.name })}`}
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
                    showUndo({ message: t('deposit.deletedSnack') });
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

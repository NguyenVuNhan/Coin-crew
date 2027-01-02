import { Item, ItemContent, ItemTitle, ItemDescription, ItemActions } from '@cc/web-ui/components/ui/item';
import { useEffect, useId, useMemo, useRef, useState, type JSX } from 'react';
import { Link } from 'react-router';
import { depositInterest, formatMoney, formatVnd, vnDate, type TermDepositView } from '@cc/core';
import { depositLinks, divideSavings, splitByShares } from '@cc/core-loans';
import { useLoans } from '@cc/web-data-access/contractLoans';
import { useSavingsPlan } from '../data/savingsPlan';
import {
  useCloseDeposit,
  useDeleteDeposit,
  useUpdateDeposit,
} from '../data/termDeposits';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { useLang } from '@cc/web-i18n';
import { useT } from '../copy';
import { FormSelect, FormSelectOption } from '@cc/web-ui/components/FormSelect';
import { Button } from '@cc/web-ui/components/Button';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownError, validationReason } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { cn } from '@cc/web-ui/lib/utils';
import { addDaysToDate, formatDayMonthYear } from '@cc/web-util/localDate';
import { AmountField, evaluateAmountExpression } from '@cc/web-shared/components/AmountField';
import { CashWalletRow } from '@cc/web-shared/components/CashWalletRow';
import { useCashWallet } from '@cc/web-shared/lib/useCashWallet';
import { TagInput } from '@cc/web-shared/components/TagInput';
import { showUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { DepositFields, depositAlreadyEnded, parseRateBps } from './DepositFields';
import { DepositLoanRow } from './DepositLoanRow';
import {
  joinNames,
  loansAddUp,
  loansForSaveAgain,
  loansFromDeposit,
  loansInput,
  NO_LOANS,
  sameLoans,
  type DepositLoans,
} from './depositLoans';
import { DepositStatusPill, depositRateText, depositTermLabel } from './DepositList';

export interface DepositSheetProps {
  deposit: TermDepositView | null;
  open: boolean;
  onClose(): void;
  /** Today's wallet balance (the deposit's own amount is already out of it). */
  walletBalance: number;
  /** Called after the deposit is deleted (its outgoing row is gone too). */
  onRemoved?(): void;
  /** A transaction detail page may have been showing the principal that just disappeared. */
  onReopened?(): void;
}

type Mode = 'view' | 'edit';

/** Details, edit and delete for any deposit. Only running deposits can close early. */
export function DepositSheet({
  deposit: depositProp,
  open,
  onClose,
  walletBalance,
  onRemoved,
  onReopened,
}: DepositSheetProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  // Keep the last deposit while the sheet animates out after the caller clears it.
  const lastDeposit = useRef<TermDepositView | null>(depositProp);
  if (depositProp) lastDeposit.current = depositProp;
  // Freeze the version the form was filled from, even if a background refresh sees another device's edit.
  const [editing, setEditing] = useState<TermDepositView | null>(null);
  const deposit = editing ?? depositProp ?? lastDeposit.current;
  const [walletId, setWalletId] = useState('');
  const submitting = useRef(false);
  const noteId = useId();
  const editButtonId = useId();
  const closeDateId = useId();
  const loansMismatchId = useId();
  const updateDeposit = useUpdateDeposit();
  const closeDeposit = useCloseDeposit();
  const deleteDeposit = useDeleteDeposit();
  const loansQuery = useLoans({ enabled: open && deposit !== null });
  const walletsQuery = useWalletDetails({ enabled: open && deposit !== null });
  const { reset: resetUpdate } = updateDeposit;
  const { reset: resetClose } = closeDeposit;
  const { reset: resetDelete } = deleteDeposit;
  const amountInputRef = useRef<HTMLInputElement>(null);
  /** Where focus goes once the form is drawn: the amount on entering edit, the Edit button on leaving it. */
  const focusNext = useRef<'amount' | 'edit' | null>(null);

  const [mode, setMode] = useState<Mode>('view');
  const [confirm, setConfirm] = useState<'close' | 'delete' | 'return' | null>(null);
  const [amountText, setAmountText] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState<string | null>(null);
  const [rateText, setRateText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [depositLoans, setDepositLoans] = useState<DepositLoans>(NO_LOANS);
  const [editError, setEditError] = useState<string | null>(null);
  const [closeDate, setCloseDate] = useState(() => vnDate(new Date()));

  const active = deposit?.status === 'active';
  const links = useMemo(() => (deposit ? depositLinks(deposit) : []), [deposit]);
  const savedLoans = useMemo(() => (deposit ? loansFromDeposit(deposit) : NO_LOANS), [deposit]);
  const allLoans = useMemo(() => loansQuery.data?.loans ?? [], [loansQuery.data?.loans]);
  const loanById = useMemo(() => new Map(allLoans.map((l) => [l.id, l])), [allLoans]);
  const linkedLoans = useMemo(
    () =>
      links
        .map((link) => {
          const loan = loanById.get(link.loanId);
          return loan ? { link, loan } : null;
        })
        .filter(
          (item): item is { link: (typeof links)[number]; loan: (typeof allLoans)[number] } =>
            item !== null,
        ),
    [links, loanById],
  );
  const activeLinkedCount = useMemo(
    () => linkedLoans.filter(({ loan }) => !loan.archivedAt).length,
    [linkedLoans],
  );
  const planQuery = useSavingsPlan({
    enabled: open && mode === 'view' && active && links.length >= 2,
  });
  const viewShareByLoan = useMemo(() => {
    const map = new Map<string, number>();
    if (!deposit || links.length < 2) return map;
    if (active) {
      if (!planQuery.data) return map;
      const divided = divideSavings(planQuery.data).get(deposit.id);
      if (!divided) return map;
      for (const share of divided.shares) {
        map.set(share.loanId, share.amount);
      }
      return map;
    }
    if (!Number.isSafeInteger(deposit.amount) || deposit.amount <= 0) return map;
    if (!Number.isSafeInteger(deposit.returnAmount) || deposit.returnAmount < 0) return map;
    const hasAnyFinal = links.some((link) => link.finalAmount !== null);
    const finalShares = hasAnyFinal
      ? links.map((link) =>
          link.finalAmount !== null &&
          Number.isSafeInteger(link.finalAmount) &&
          link.finalAmount >= 0
            ? link.finalAmount
            : 0,
        )
      : links.map((_, index) => (index === 0 ? deposit.amount : 0));
    const parts = splitByShares(deposit.returnAmount, finalShares, deposit.amount);
    links.forEach((link, index) => {
      map.set(link.loanId, parts[index]!);
    });
    return map;
  }, [deposit, links, active, planQuery.data]);
  const stopsCountingText =
    active && linkedLoans.length > 0
      ? linkedLoans.length === 1
        ? t('depositLoan.stopsCounting', { name: linkedLoans[0]!.loan.name })
        : t('depositLoans.stopsCounting', {
            names: joinNames(
              linkedLoans.map(({ loan }) => loan.name),
              lang,
            ),
          })
      : null;
  const amount = evaluateAmountExpression(amountText, 'VND') ?? 0;

  const allWallets = walletsQuery.data?.wallets ?? [];
  const savingId = mode === 'edit' ? walletId : deposit?.walletId;
  const ownWallet = allWallets.find((w) => w.id === savingId);
  const ownBalance = ownWallet?.balance ?? walletBalance;
  const savingOptions = allWallets.filter(w => w.id === deposit?.walletId ||
    (!w.archived && w.kind === 'saving' && w.currency === 'VND'));
  const early = deposit?.status === 'closed_early';
  const parts = deposit?.returnParts;
  const principal = parts?.principal;
  const interest = parts?.interest;
  const joined = !parts || (principal && interest && principal.walletId === interest.walletId &&
    principal.date === interest.date && principal.currency === interest.currency);
  const interestText = formatMoney(deposit?.interest ?? 0, interest?.currency ?? 'VND');
  const locked = !!deposit?.returnChanged;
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
    .map((wallet) => ({ wallet, available: wallet.balance }));

  const cashWallet = useCashWallet({
    direction: 'from',
    ownWallet,
    ownCash: ownBalance,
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
      setEditing(null);
      submitting.current = false;
      setMode('view');
      setConfirm(null);
      setDepositLoans(NO_LOANS);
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
    setEditing(null);
    focusNext.current = 'edit';
    setMode('view');
  };

  const startEdit = (d: TermDepositView) => {
    setEditing(d);
    setWalletId(d.walletId);
    setAmountText(String(d.amount));
    setStartDate(d.startDate);
    setEndDate(d.endDate);
    setRateText(depositRateText(d.rateBps, lang));
    setNoteText(d.note ?? '');
    setTags(d.tags ?? []);
    setDepositLoans(loansFromDeposit(d));
    setEditError(null);
    resetCashWallet();
    updateDeposit.reset();
    focusNext.current = 'amount';
    setMode('edit');
  };

  // Close early: any day from the start up to today, and before the end date.
  const closeMin = deposit?.startDate ?? '';
  const closeMax = deposit
    ? [vnDate(new Date()), addDaysToDate(deposit.endDate, -1)].sort()[0]!
    : vnDate(new Date());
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
  const nextPayerAvailable = nextCashWalletId ? (nextPayerWallet?.balance ?? 0) : ownBalance;
  const payerId = nextCashWalletId ?? walletId;
  const oldPayerId = savedCashWalletId ?? deposit?.walletId;
  const alreadyFunded = payerId === oldPayerId ? deposit?.amount ?? 0 : 0;
  const loanOwnCashUsed = nextCashWalletId ? 0 : Math.max(0, amount - alreadyFunded);
  const rateBps = parseRateBps(rateText);
  const ended = early || depositAlreadyEnded(endDate);
  const reopening = !active && !ended;
  // The old return is still in the wallet's balance, but reopening or moving the deposit takes it out again.
  const leaving = deposit && !active && payerId === deposit.walletId && (reopening || walletId !== deposit.walletId)
    ? deposit.returnAmount : 0;
  const editBalance = nextPayerAvailable + alreadyFunded - leaving;
  const overBalance = (!!nextCashWalletId || !ended) && amount > alreadyFunded && amount > editBalance;
  const datesBad = endDate !== null && endDate <= startDate;
  const closedOn = early ? deposit?.returnedOn : null;
  const closeInvalid = !!closedOn && (startDate > closedOn || !endDate || endDate <= closedOn);
  const dropsArchived = reopening && sameLoans(depositLoans, savedLoans) && depositLoans.loans.some(l => loanById.get(l.loanId)?.archivedAt);
  const nextLoans = dropsArchived && deposit
    ? loansForSaveAgain(deposit, new Set(allLoans.filter(l => !l.archivedAt).map(l => l.id)), amount)
    : depositLoans;
  const keepShares = !active && ended && deposit?.amount === amount && sameLoans(nextLoans, savedLoans);
  const finalShares = links.map((link, index) =>
    link.finalAmount ?? (index === 0 && links.every(l => l.finalAmount === null) ? deposit!.amount : 0));
  // The server scales the finished split when a loan was archived since; the plan no longer knows that loan.
  const scaleShares = !active && ended && amount > 0 && Number.isSafeInteger(amount) && nextLoans.mode !== 'typed' &&
    sameLoans(nextLoans, savedLoans) && links.some(link => loanById.get(link.loanId)?.archivedAt);
  const shownShares = scaleShares ? splitByShares(amount, finalShares, deposit!.amount) : finalShares;
  const frozenShares = (keepShares || scaleShares) && links.length >= 2
    ? links.map((link, index) => ({ loanId: link.loanId, amount: shownShares[index]!, billDate: null })) : undefined;
  const loansMismatch = !keepShares && !loansAddUp(nextLoans, amount);
  // The server books a finished saving's interest again only for new terms, so a corrected one stays otherwise.
  const termsChanged = !!deposit && (amount !== deposit.amount || rateBps !== deposit.rateBps ||
    startDate !== deposit.startDate || endDate !== deposit.endDate);
  const corrected = !!deposit && !active && !early && !locked &&
    deposit.interest !== depositInterest(deposit.amount, deposit.rateBps, deposit.startDate, deposit.endDate);
  const keepInterest = early || locked || (!active && !termsChanged);
  const returnAmount = ended && deposit && endDate && !datesBad && rateBps !== null
    ? locked ? deposit.returnAmount : amount + (keepInterest ? deposit.interest : depositInterest(amount, rateBps, startDate, endDate))
    : undefined;
  const removesAnnotation = deposit?.returnAnnotated && !locked && !early && (reopening || returnAmount === amount);
  const deltas = new Map<string, number>();
  const addDelta = (id: string, delta: number) => deltas.set(id, (deltas.get(id) ?? 0) + delta);
  if (deposit && mode === 'edit' && amount > 0 && endDate && !datesBad && rateBps !== null) {
    // Undo the old opening and return, then apply the corrected pair. A direct payer funds
    // the opening while the return always goes into the saving wallet.
    addDelta(savedCashWalletId ?? deposit.walletId, deposit.amount);
    if (!active) addDelta(deposit.walletId, -deposit.returnAmount);
    addDelta(payerId, -amount);
    if (returnAmount !== undefined) addDelta(walletId, returnAmount);
  }
  const impacts = allWallets.filter(w => deltas.get(w.id));
  const goesNegative = impacts.some(w => w.balance + deltas.get(w.id)! < 0);
  const canSave =
    amount > 0 &&
    (returnAmount === undefined || Number.isSafeInteger(returnAmount)) &&
    !removesAnnotation &&
    !closeInvalid &&
    !overBalance &&
    !loansMismatch &&
    rateBps !== null &&
    endDate !== null &&
    endDate > startDate;

  const formatExceedsMessage = () =>
    nextCashWalletId !== null && nextPayerWallet
      ? t('deposit.payerOnlyHave', {
          wallet: nextPayerWallet.name,
          balance: formatVnd(Math.max(0, editBalance)),
        })
      : t('deposit.onlyHave', { balance: formatVnd(Math.max(0, editBalance)) });

  const save = () => {
    if (submitting.current || !deposit || !canSave || endDate === null || rateBps === null) return;
    submitting.current = true;
    setConfirm(null);
    const note = noteText.trim();
    const payerChanged = nextCashWalletId !== savedCashWalletId;
    const loansChanged = !sameLoans(nextLoans, savedLoans);
    const amountChanged = amount !== deposit.amount;
    const hasTypedLoans = nextLoans.mode === 'typed' && nextLoans.loans.length >= 2;
    const sendLoans = loansChanged || (hasTypedLoans && amountChanged);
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
          ...(sendLoans ? loansInput(nextLoans) : {}),
          ...(walletId !== deposit.walletId ? { walletId } : {}),
          ...(corrected && termsChanged ? { expectedInterest: deposit.interest } : {}),
          ...(deposit.updatedAt ? { expectedUpdatedAt: deposit.updatedAt } : {}),
          ...(tagsChanged ? { tags } : {}),
        },
      },
      {
        onSettled: () => { submitting.current = false; },
        onSuccess: () => {
          setEditing(null);
          setMode('view');
          onClose();
          if (reopening) onReopened?.();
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
    ? t('wallet.depositEnds', { date: formatDayMonthYear(editing && endDate ? endDate : deposit.endDate) })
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
                aria-describedby={loansMismatch ? loansMismatchId : undefined}
                loading={updateDeposit.isPending}
                onClick={() => active && depositAlreadyEnded(endDate) ? setConfirm('return') : save()}
              >
                {t('deposit.save')}
              </Button>
            </div>
          ) : undefined
        }
      >
        {deposit && mode === 'view' && (
          <div data-testid="deposit-sheet" className="flex flex-col gap-3 pb-2">
            <div className="flex items-center justify-between gap-2">
              {statusPill}
              <Button type="button" variant="ghost" id={editButtonId} data-testid="deposit-edit"
                className="min-h-11 text-primary" onClick={() => startEdit(deposit)}>
                <Icon name="edit" size={16} />
                {t('deposit.edit')}
              </Button>
            </div>
            <dl className="m-0 rounded-xl bg-card border border-border divide-y divide-border overflow-hidden">
              <DetailRow label={t('deposit.principal')} value={formatVnd(deposit.amount)} />
              {deposit.cashWalletId && savedPayerWallet && (
                <DetailRow label={t('personalEntry.paidFrom')} value={savedPayerWallet.name} />
              )}
              {links.length === 1 && linkedLoans.length === 1 && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <dt className="text-muted-foreground">{t('depositLoan.label')}</dt>
                  <dd className="m-0 font-medium text-right">
                    <Link
                      to={`/loans/${encodeURIComponent(linkedLoans[0]!.loan.id)}`}
                      data-testid="deposit-loan-link"
                      onClick={onClose}
                      className="inline-flex min-h-11 items-center gap-1 -my-2.5 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                    >
                      <span>{linkedLoans[0]!.loan.name}</span>
                      <Icon name="chevronRight" size={16} className="shrink-0" />
                    </Link>
                  </dd>
                </div>
              )}
              {links.length >= 2 && linkedLoans.length > 0 && (
                <div className="flex flex-col">
                  <dt className="px-4 pt-3 pb-1 text-sm text-muted-foreground">
                    {t('depositLoans.title', { count: linkedLoans.length })}
                  </dt>
                  <dd className="m-0 flex flex-col divide-y divide-border">
                    {linkedLoans.map(({ loan }, index) => {
                      const share = viewShareByLoan.get(loan.id);
                      return (
                        <Link
                          key={loan.id}
                          to={`/loans/${encodeURIComponent(loan.id)}`}
                          data-testid={
                            index === 0 ? 'deposit-loan-link' : `deposit-loan-link-${loan.id}`
                          }
                          onClick={onClose}
                          className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none"
                        >
                          <span className="min-w-0 flex-1 break-words text-primary">
                            {loan.name}
                          </span>
                          <span className="ml-auto flex shrink-0 items-center gap-1 tabular-nums text-foreground">
                            {active && planQuery.isPending && share === undefined ? (
                              <Skeleton width={72} height={16} radius="sm" />
                            ) : share !== undefined ? (
                              <span>{formatVnd(share)}</span>
                            ) : null}
                            <Icon
                              name="chevronRight"
                              size={16}
                              className="shrink-0 text-muted-foreground"
                            />
                          </span>
                        </Link>
                      );
                    })}
                  </dd>
                </div>
              )}
              {deposit.status !== 'closed_early' && (
                <DetailRow
                  label={
                    deposit.status === 'matured' ? t('deposit.interest') : t('deposit.interestEstimate')
                  }
                  value={`+${interestText}`}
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

            <section className="flex flex-col gap-1.5" data-testid="deposit-transactions">
              <h3 className="m-0 px-1 text-sm font-semibold text-muted-foreground">{t('deposit.transactions')}</h3>
              <GroupedList bordered>
                {!active && deposit.principalTxId && (!parts || principal) && (
                  <TxLink
                    to={deposit.principalTxId}
                    testId="deposit-tx-return"
                    onClick={onClose}
                    title={t('savings.returned')}
                    meta={principal
                      ? [formatDayMonthYear(principal.date), allWallets.find(w => w.id === principal.walletId)?.name]
                      : [deposit.returnedOn ? formatDayMonthYear(deposit.returnedOn) : '', ownWallet?.name]}
                    amount={`+${principal ? formatMoney(principal.amount, principal.currency) : formatVnd(deposit.amount)}`}
                    interest={joined && deposit.interestTxId && deposit.interest > 0
                      ? t('savings.plusInterest', { amount: interestText }) : undefined}
                  />
                )}
                {!joined && interest && deposit.interestTxId && (
                  <TxLink
                    to={deposit.interestTxId}
                    testId="deposit-tx-interest"
                    onClick={onClose}
                    title={t('deposit.interest')}
                    meta={[formatDayMonthYear(interest.date), allWallets.find(w => w.id === interest.walletId)?.name]}
                    amount={`+${interestText}`}
                  />
                )}
                <TxLink
                  to={deposit.depositTxId}
                  testId="deposit-tx-opening"
                  onClick={onClose}
                  title={t('personalEntry.depositTab')}
                  meta={[
                    formatDayMonthYear(deposit.startDate),
                    savedPayerWallet && ownWallet ? `${savedPayerWallet.name} \u2192 ${ownWallet.name}` : ownWallet?.name,
                  ]}
                  amount={`\u2212${formatVnd(deposit.amount)}`}
                />
              </GroupedList>
            </section>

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
                  {activeLinkedCount >= 2
                    ? t('loanSavings.saveAgainAll', { count: activeLinkedCount })
                    : t('loanSavings.saveAgain')}
                </Button>
              )}
              {active && (
                <Button type="button" variant="secondary" block data-testid="deposit-close-early" onClick={openClose}>
                  {t('deposit.closeEarly')}
                </Button>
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
            {locked && <p className="m-0 text-sm text-muted-foreground">{t('deposit.returnChanged')}</p>}
            <AmountField
              disabled={locked}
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
            {ownWallet && (
              <fieldset disabled={locked} className="m-0 min-w-0 p-0">
                <FormSelect
                  required
                  aria-label={t('deposit.savingWallet')}
                  data-testid="deposit-wallet"
                  value={walletId}
                  triggerLabel={ownWallet.name}
                  onValueChange={(id) => { setWalletId(id); setEditError(null); }}
                >
                  {savingOptions.map(w => (
                    <FormSelectOption key={w.id} value={w.id} disabled={w.archived}>{w.name}</FormSelectOption>
                  ))}
                </FormSelect>
              </fieldset>
            )}
            {overBalance && (nextPayerWallet || ownWallet) && (
              <p className="m-0 text-sm text-danger tabular-nums">
                {t('deposit.shortfall', {
                  wallet: (nextPayerWallet ?? ownWallet)!.name, amount: formatVnd(amount - editBalance),
                })}
              </p>
            )}
            {ownWallet && (everydayOptions.length > 0 || Boolean(deposit.cashWalletId)) && (
              <div className="rounded-xl bg-card border border-border overflow-hidden">
                <CashWalletRow
                  direction="from"
                  ownWallet={ownWallet}
                  ownCash={ownBalance}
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
            {dropsArchived && <p className="m-0 text-sm text-muted-foreground">{t('deposit.archivedLinks')}</p>}
            {closedOn && (
              <p className="m-0 text-sm text-muted-foreground tabular-nums">
                {t('deposit.earlyReturn', { date: formatDayMonthYear(closedOn), interest: interestText })}
              </p>
            )}
            <DepositFields
              amount={amount}
              startDate={startDate}
              onStartDate={setStartDate}
              endDate={endDate}
              onEndDate={setEndDate}
              rateText={rateText}
              onRateText={setRateText}
              completed={!active}
              hideSummary={early || locked || (corrected && !termsChanged)}
              locked={locked}
              confirm={confirm === 'return' ? {
                wallet: ownWallet?.name ?? t('deposit.savingWallet'), onCancel: () => setConfirm(null), onSave: save,
              } : undefined}
              error={datesBad ? t('deposit.endAfterStart') : closeInvalid && closedOn
                ? t('deposit.earlyDate', { date: formatDayMonthYear(closedOn) }) : null}
              bordered
            />
            {corrected && amount > 0 && rateBps !== null && endDate && !datesBad && (
              <p data-testid="deposit-interest-note" role="status" className="m-0 text-sm text-muted-foreground tabular-nums">
                {termsChanged
                  ? t('deposit.interestRecalculated', {
                      old: interestText,
                      next: formatVnd(depositInterest(amount, rateBps, startDate, endDate)),
                    })
                  : t('deposit.interestKept', { interest: interestText })}
              </p>
            )}
            {removesAnnotation && (
              <div data-testid="deposit-annotated-warning">
                <InlineError error={ownError(t('deposit.removesAnnotation'))} />
              </div>
            )}
            {!overBalance && !removesAnnotation && impacts.length > 0 && (
              <div data-testid="deposit-impact" role="status"
                className={cn('flex flex-col gap-1 rounded-xl px-4 py-3 text-sm tabular-nums',
                  goesNegative ? 'bg-warning-soft text-warning-foreground' : 'bg-muted text-foreground')}>
                {reopening && <span>{t('deposit.reopening', { amount: formatVnd(deposit.returnAmount) })}</span>}
                {impacts.map(w => <span key={w.id}>{t('deposit.balanceAfter', {
                  wallet: w.name, balance: formatVnd(w.balance + deltas.get(w.id)!),
                })}</span>)}
              </div>
            )}
            <div className="empty:hidden [&>div>div:first-child]:border [&>div>div:first-child]:border-border">
              <DepositLoanRow
                value={nextLoans}
                onChange={setDepositLoans}
                amount={amount}
                walletId={walletId}
                startDate={startDate}
                endDate={endDate}
                ownCashUsed={loanOwnCashUsed}
                replacesDepositId={deposit.id}
                frozenShares={frozenShares}
                returnAmount={returnAmount}
                mismatchId={loansMismatchId}
              />
            </div>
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
                interest: interestText,
              })}
              {stopsCountingText && ` ${stopsCountingText}`}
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
                {stopsCountingText && ` ${stopsCountingText}`}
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

/** One of the saving's transactions; opens its detail. */
function TxLink({
  to, testId, onClick, title, meta, amount, interest,
}: {
  to: string;
  testId: string;
  onClick(): void;
  title: string;
  meta: (string | undefined)[];
  amount: string;
  interest?: string;
}): JSX.Element {
  return (
    <Link
      to={`/entries/${encodeURIComponent(to)}`}
      data-testid={testId}
      onClick={onClick}
      className="block text-sm text-foreground no-underline transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none"
    >
      <Item className="min-h-14 flex-nowrap gap-3 rounded-none border-0 px-4 py-2.5">
        <ItemContent className="min-w-0 gap-0">
          <ItemTitle className="font-semibold">{title}</ItemTitle>
          <ItemDescription className="text-xs">{meta.filter(Boolean).join(' · ')}</ItemDescription>
        </ItemContent>
        <ItemActions className="shrink-0 flex-col items-end gap-0 tabular-nums">
          <span className="font-semibold">{amount}</span>
          {interest && <span className="text-xs font-semibold text-success">{interest}</span>}
        </ItemActions>
        <Icon name="chevronRight" size={16} className="shrink-0 text-muted-foreground" />
      </Item>
    </Link>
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

import { useMemo, useRef, useState, type JSX } from 'react';
import { formatMoney } from '@cc/core';
import { previewSaving, type SavingShare } from '@cc/core-loans';
import { useLoans } from '@cc/web-data-access/contractLoans';
import { useLang } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { formatDayMonthYear } from '@cc/web-util/localDate';
import { useT } from '../copy';
import { useSavingsPlan } from '../data/savingsPlan';
import { depositAlreadyEnded } from './DepositFields';
import { DepositLoansCard } from './DepositLoansCard';
import { DepositLoansSheet } from './DepositLoansSheet';
import {
  joinNames,
  loansAddUp,
  NO_LOANS,
  toSavingLinks,
  typedLoansSum,
  type DepositLoans,
} from './depositLoans';

export type { DepositLoans };

export interface DepositLoanRowProps {
  value: DepositLoans;
  onChange(next: DepositLoans): void;
  amount: number;
  walletId: string;
  startDate: string;
  endDate: string | null;
  ownCashUsed: number;
  replacesDepositId?: string;
  frozenShares?: readonly SavingShare[];
  returnAmount?: number;
  /** Optional id for the typed-mismatch notice so a parent Save button can link aria-describedby. */
  mismatchId?: string;
}

export function DepositLoanRow({
  value,
  onChange,
  amount,
  walletId,
  endDate,
  ownCashUsed,
  replacesDepositId,
  frozenShares,
  returnAmount,
  mismatchId,
}: DepositLoanRowProps): JSX.Element | null {
  const t = useT();
  const [lang] = useLang();
  const [pickerOpen, setPickerOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const loans = useLoans();
  const allLoans = loans.data?.loans ?? [];
  const activeLoans = useMemo(() => allLoans.filter((item) => !item.archivedAt), [allLoans]);
  const archivedLoanIds = useMemo(
    () => new Set(allLoans.filter((item) => Boolean(item.archivedAt)).map((item) => item.id)),
    [allLoans],
  );

  const alreadyEnded = depositAlreadyEnded(endDate);
  const selectedCount = value.loans.length;
  const needPlan = pickerOpen || (!frozenShares && selectedCount >= 2) || (selectedCount === 1 && !alreadyEnded);
  const planQuery = useSavingsPlan({ enabled: needPlan });

  const loanNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const loan of planQuery.data?.loans ?? []) map.set(loan.id, loan.name);
    for (const loan of allLoans) map.set(loan.id, loan.name);
    return map;
  }, [allLoans, planQuery.data?.loans]);

  const cleanAmount = Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
  const cleanOwnCash = Number.isSafeInteger(ownCashUsed) && ownCashUsed > 0 ? ownCashUsed : 0;

  // A reopened deposit no longer contributes its previous return to available loan money.
  const plan = useMemo(() => {
    const data = planQuery.data;
    if (!data || !replacesDepositId) return data;
    return { ...data, returned: data.returned.filter(r => r.depositId !== replacesDepositId) };
  }, [planQuery.data, replacesDepositId]);

  const preview = useMemo(() => {
    if (!plan || selectedCount === 0) return null;
    return previewSaving(plan, {
      amount: cleanAmount,
      endDate,
      walletId,
      links: toSavingLinks(value),
      ownCashUsed: cleanOwnCash,
      replacesDepositId,
    });
  }, [plan, selectedCount, cleanAmount, endDate, walletId, value, cleanOwnCash, replacesDepositId]);

  if (selectedCount === 0 && activeLoans.length === 0) return null;

  const singleLoanId = selectedCount === 1 ? value.loans[0]!.loanId : null;
  const singleLoan = singleLoanId ? allLoans.find((item) => item.id === singleLoanId) ?? null : null;
  const singleLabel = singleLoan?.name ?? t('depositLoan.label');
  const canSwitchSingle =
    activeLoans.length > 1 || (activeLoans.length === 1 && activeLoans[0]!.id !== singleLoanId);

  const hasMismatch = !frozenShares && selectedCount >= 2 && value.mode === 'typed' && !loansAddUp(value, cleanAmount);
  const sharedSum = hasMismatch ? typedLoansSum(value) : 0;

  const lateWarnings =
    !alreadyEnded &&
    !loans.isPending &&
    !loans.isError &&
    !planQuery.isPending &&
    !planQuery.isError &&
    preview
      ? preview.late
      : [];

  const lateIds = new Set(lateWarnings.map((item) => item.loanId));
  const onTimeNames =
    selectedCount >= 2 && lateWarnings.length > 0
      ? value.loans
          .filter((item) => !lateIds.has(item.loanId))
          .map((item) => loanNameMap.get(item.loanId) ?? t('depositLoan.label'))
      : [];
  const othersSuffix =
    onTimeNames.length > 0
      ? ` ${t('depositLoans.lateOthers', { names: joinNames(onTimeNames, lang) })}`
      : '';

  return (
    <div className="flex flex-col gap-2">
      {selectedCount === 0 ? (
        <div className="rounded-xl bg-card">
          <button
            ref={triggerRef}
            type="button"
            data-testid="deposit-loan-row"
            aria-haspopup={activeLoans.length > 1 ? 'dialog' : undefined}
            aria-expanded={activeLoans.length > 1 ? pickerOpen : undefined}
            onClick={() => {
              if (activeLoans.length === 1) {
                onChange({
                  mode: 'auto',
                  loans: [{ loanId: activeLoans[0]!.id, amountText: '' }],
                });
              } else {
                setPickerOpen(true);
              }
            }}
            className="flex w-full min-h-11 items-center justify-between gap-3 rounded-xl border-0 bg-transparent px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none cursor-pointer"
          >
            <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-muted-foreground">
              <Icon name="house" size={18} className="text-muted-foreground shrink-0" />
              <span className="break-words">{t('depositLoan.label')}</span>
            </span>
            <span className="flex min-w-0 shrink-0 items-center gap-1 text-base font-medium text-muted-foreground">
              <span className="truncate">{t('depositLoan.none')}</span>
              <Icon name="chevronRight" size={18} className="shrink-0" />
            </span>
          </button>
        </div>
      ) : selectedCount === 1 ? (
        <div className="rounded-xl bg-card">
          <div className="flex min-h-11 items-center justify-between gap-2 px-4 py-2">
            {canSwitchSingle ? (
              <button
                ref={triggerRef}
                type="button"
                data-testid="deposit-loan-row"
                aria-haspopup="dialog"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen(true)}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg border-0 bg-transparent px-0 text-left text-sm font-semibold text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Icon name="house" size={16} />
                </span>
                <span className="min-w-0 flex-1 break-words">{singleLabel}</span>
                <Icon name="chevronDown" size={18} className="shrink-0 text-muted-foreground" />
              </button>
            ) : (
              <div
                data-testid="deposit-loan-row"
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-sm font-semibold text-foreground"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Icon name="house" size={16} />
                </span>
                <span className="min-w-0 flex-1 break-words">{singleLabel}</span>
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              data-testid="deposit-loan-remove"
              aria-label={t('depositLoan.remove', { name: singleLabel })}
              onClick={() => onChange(NO_LOANS)}
              className="size-11 shrink-0 px-0"
            >
              <Icon name="x" size={18} />
            </Button>
          </div>
          <div className="border-t border-border px-4 py-3">
            <p className="m-0 text-xs text-muted-foreground">{t('depositLoan.hint')}</p>
          </div>
        </div>
      ) : (
        <DepositLoansCard
          value={value}
          amount={cleanAmount}
          loanNames={loanNameMap}
          shares={frozenShares ?? preview?.shares ?? null}
          returnAmount={returnAmount}
          loading={!frozenShares && planQuery.isPending}
          error={!frozenShares && planQuery.isError}
          pickerOpen={pickerOpen}
          triggerRef={triggerRef}
          onEdit={() => setPickerOpen(true)}
          onRemoveAll={() => onChange(NO_LOANS)}
        />
      )}

      {hasMismatch && (
        <div
          id={mismatchId}
          role="status"
          data-testid="deposit-loans-mismatch"
          className="flex flex-col items-start gap-2 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning-foreground"
        >
          <p className="m-0 tabular-nums">
            {t('depositLoans.mismatch', {
              shared: formatMoney(sharedSum, 'VND'),
              amount: formatMoney(cleanAmount, 'VND'),
            })}
          </p>
          <Button type="button" variant="secondary" onClick={() => setPickerOpen(true)}>
            {t('depositLoans.divideAgain')}
          </Button>
        </div>
      )}

      {selectedCount === 1 && lateWarnings.length > 0 && (
        <p
          role="status"
          data-testid="deposit-loan-warning"
          className="m-0 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning-foreground"
        >
          {t('depositLoan.endsAfterBill', { date: formatDayMonthYear(lateWarnings[0]!.date) })}
        </p>
      )}

      {selectedCount >= 2 &&
        lateWarnings.map((warning, index) => {
          const name = loanNameMap.get(warning.loanId) ?? t('depositLoan.label');
          const isLast = index === lateWarnings.length - 1;
          return (
            <p
              key={warning.loanId}
              role="status"
              data-testid={index === 0 ? 'deposit-loan-warning' : undefined}
              className="m-0 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning-foreground"
            >
              {t('depositLoans.late', {
                name,
                date: formatDayMonthYear(warning.date),
              })}
              {isLast ? othersSuffix : ''}
            </p>
          );
        })}

      <DepositLoansSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        value={value}
        onApply={onChange}
        activeLoans={activeLoans}
        archivedLoanIds={archivedLoanIds}
        amount={cleanAmount}
        walletId={walletId}
        endDate={endDate}
        ownCashUsed={cleanOwnCash}
        replacesDepositId={replacesDepositId}
        plan={plan}
        planLoading={planQuery.isPending}
        triggerRef={triggerRef}
      />
    </div>
  );
}

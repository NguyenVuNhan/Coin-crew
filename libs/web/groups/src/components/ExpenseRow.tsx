import { Link } from 'react-router';
import { fixedCategory, formatMoneyCode, formatVnd, isFundPaid, isPlanningExpense, roundToThousand, type ExpenseView, type TripView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { nameOf, splitText } from '@cc/web-util/tripText';
import { cn } from '@cc/web-ui/lib/utils';
import { Amount } from '@cc/web-ui/components/Amount';
import { Icon } from '@cc/web-ui/components/icons';
import { Pill } from '@cc/web-ui/components/Pill';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';

export function rowAmount(expense: ExpenseView, view: TripView): number {
  const me = view.me.participantId;
  if (me === null || isFundPaid(expense)) {
    return expense.amount;
  }
  return expense.shares.find((s) => s.participantId === me)?.amount ?? 0;
}

export interface ExpenseRowProps {
  expense: ExpenseView;
  view: TripView;
  href?: string;
  className?: string;
}

export function ExpenseRow({
  expense,
  view,
  href,
  className = '',
}: ExpenseRowProps) {
  const t = useT();

  const me = view.me.participantId;
  const amount = rowAmount(expense, view);
  const finalAmount = view.trip.roundTransfers ? roundToThousand(amount) : amount;
  const isMe = me !== null && expense.payerId === me;
  // A foreign expense leads with the paid currency; the VND (rounded only when the group rounds) sits under it.
  const fx = isPlanningExpense(expense) || isFundPaid(expense) ? undefined : expense.meta?.fx;
  const fxAmount = fx
    ? me === null
      ? fx.amount
      : (fx.shares.find((s) => s.participantId === me)?.amount ?? 0)
    : 0;
  // A VND total typed from the bank is exact; one converted at a rate (or rounded) is an estimate.
  const fxExact = fx?.rateMode === 'total';
  const totalText = fx
    ? `${formatMoneyCode(fx.amount, fx.currency)} (${fxExact ? '' : '≈ '}${formatVnd(expense.amount)})`
    : formatVnd(expense.amount);
  const payerText =
    me !== null
      ? isMe
        ? t('expense.youPaidTotal', { amount: totalText })
        : t('expense.personPaidTotal', {
            name: nameOf(view, expense.payerId),
            amount: totalText,
          })
      : isMe
        ? t('expense.youPaid')
        : t('expense.personPaid', { name: nameOf(view, expense.payerId) });

  const isPlanning = isPlanningExpense(expense);
  const sport = expense.meta?.sport;
  const totalSlots = sport?.entries?.reduce((acc, entry) => acc + (entry.femaleSlots || 0) + (entry.maleSlots || 0), 0) ?? 0;
  const slotsLabel = t('sport.slotsCount', { count: totalSlots });
  const courtSummary = sport?.courtSlots?.length
    ? sport.courtSlots.map((c) => `${c.courtName} (${c.timeRange})`).join(', ')
    : null;
  const planningSubline = sport?.location?.name
    ? [sport.location.name, courtSummary, slotsLabel].filter(Boolean).join(' · ')
    : [nameOf(view, expense.payerId), courtSummary, slotsLabel].filter(Boolean).join(' · ');

  const subline = isPlanning
    ? planningSubline
    : isFundPaid(expense)
      ? t('fund.rowPaid')
      : `${payerText} · ${splitText(expense, t)}`;

  const isDisabled = expense.status === 'disabled';
  const isPending = expense.status === 'pending';
  const isRejected = expense.status === 'rejected';
  const fixedCat = expense.categoryKey ? fixedCategory(expense.categoryKey) : undefined;
  const rowIcon = isPlanning
    ? 'calendar'
    : fixedCat
      ? categoryIconName(fixedCat.icon, 'expense')
      : 'receipt';

  const rowClasses = cn(
    'fsl-expense-row flex-1 min-w-0 flex items-center gap-3 text-foreground',
    href && 'fsl-expense-row--interactive px-4 py-3 min-h-11 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    isDisabled && 'fsl-expense-row--disabled text-muted-foreground',
    className,
  );

  const content = (
    <>
      <div
        className={cn(
          'size-[38px] rounded-xl flex items-center justify-center shrink-0',
          isDisabled ? 'bg-muted text-muted-foreground' : 'bg-secondary text-secondary-foreground',
        )}
        aria-hidden="true"
      >
        <Icon name={rowIcon} size={20} />
      </div>

      <div className="fsl-expense-row__info min-w-0 flex-1 flex flex-col gap-0.5">
        <div
          className={cn(
            'fsl-expense-row__desc truncate font-semibold text-base',
            isDisabled && 'line-through text-muted-foreground',
          )}
          style={isDisabled ? { textDecoration: 'line-through' } : undefined}
        >
          {expense.description}
        </div>
        <div className="fsl-expense-row__sub text-sm text-muted-foreground">{subline}</div>
        {isRejected && expense.rejectReason && (
          <div className="fsl-expense-row__extra fsl-expense-row__extra--danger text-xs text-danger">
            {t('expense.rejectedBecause', { reason: expense.rejectReason })}
          </div>
        )}
        {isDisabled && expense.disabledByName && (
          <div className="fsl-expense-row__extra text-xs text-muted-foreground">
            {t('expenses.disabledBy', { name: expense.disabledByName })}
          </div>
        )}
      </div>

      <div className="fsl-expense-row__right shrink-0 text-right flex flex-col items-end gap-1">
        {isPlanning ? (
          <>
            <span
              style={isDisabled ? { textDecoration: 'line-through' } : undefined}
              className={cn(
                'text-sm font-semibold tabular-nums text-muted-foreground whitespace-nowrap',
                isDisabled && 'line-through',
              )}
            >
              {slotsLabel}
            </span>
            <div className="fsl-expense-row__status flex justify-end">
              {isDisabled ? (
                <Pill tone="neutral">{t('status.disabled')}</Pill>
              ) : (
                <Pill tone="accent">{t('sport.planningBadge')}</Pill>
              )}
            </div>
          </>
        ) : (
          <>
            {fx ? (
              <div className="fsl-expense-row__fx flex flex-col items-end">
                <Amount
                  value={fxAmount}
                  currency={fx.currency}
                  currencyDisplay="code"
                  style={isDisabled ? { textDecoration: 'line-through' } : undefined}
                  className={cn(
                    isDisabled && 'fsl-expense-row__amount--disabled line-through text-muted-foreground',
                    fxAmount === 0 && 'fsl-expense-row__amount--none text-muted-foreground',
                  )}
                />
                {finalAmount > 0 && (
                  <Amount
                    value={finalAmount}
                    approximate={!fxExact || finalAmount !== amount}
                    size="sm"
                    className="fsl-expense-row__vnd text-xs font-normal text-muted-foreground"
                  />
                )}
              </div>
            ) : (
              <Amount
                value={finalAmount}
                style={isDisabled ? { textDecoration: 'line-through' } : undefined}
                className={cn(
                  isDisabled && 'fsl-expense-row__amount--disabled line-through text-muted-foreground',
                  isFundPaid(expense) && 'fsl-expense-row__amount--fund text-muted-foreground',
                  finalAmount === 0 && 'fsl-expense-row__amount--none text-muted-foreground',
                )}
              />
            )}
            {isPending && (
              <div className="fsl-expense-row__status flex justify-end">
                <Pill tone="warning">{t('status.waiting')}</Pill>
              </div>
            )}
            {isRejected && (
              <div className="fsl-expense-row__status flex justify-end">
                <Pill tone="danger">{t('status.rejected')}</Pill>
              </div>
            )}
            {isDisabled && (
              <div className="fsl-expense-row__status flex justify-end">
                <Pill tone="neutral">{t('status.disabled')}</Pill>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );

  if (href) {
    return (
      <Link to={href} className={rowClasses}>
        {content}
      </Link>
    );
  }

  return <div className={rowClasses}>{content}</div>;
}

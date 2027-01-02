import type { JSX } from 'react';
import { useNavigate } from 'react-router';
import {
  addMonthsClamped,
  depositDays,
  formatMoney,
  formatVnd,
  vnDate,
  type TermDepositView,
} from '@cc/core';
import { depositLinks } from '@cc/core-loans';
import { useDepositReminderDays } from '@cc/web-data-access/notifications';
import { useLoans } from '@cc/web-data-access/contractLoans';
import { useLang } from '@cc/web-i18n';
import { t as translate, useT } from '../copy';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownLoadError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { cn } from '@cc/web-ui/lib/utils';
import { formatDayMonth, formatDayMonthYear } from '@cc/web-util/localDate';
import { depositMonthsLabel } from './DepositFields';

/** Calendar days from today (VN local) to the end date; 0 once it has arrived. */
export function depositDaysLeft(endDate: string, now: Date = new Date()): number {
  return depositDays(vnDate(now), endDate);
}

/** "6 tháng" for a whole number of months, else "{n} ngày". */
export function depositTermLabel(
  d: Pick<TermDepositView, 'startDate' | 'endDate'>,
): string {
  const [sy, sm] = d.startDate.split('-').map(Number);
  const [ey, em] = d.endDate.split('-').map(Number);
  const months = (ey! - sy!) * 12 + (em! - sm!);
  if (months > 0 && addMonthsClamped(d.startDate, months) === d.endDate) {
    return depositMonthsLabel(months, translate);
  }
  const days = depositDays(d.startDate, d.endDate);
  return days === 1 ? translate('deposit.days_one') : translate('deposit.days', { n: days });
}

/** "còn 1 ngày" / "còn {n} ngày", or "Hôm nay đáo hạn" once it has arrived. */
export function depositDaysLeftLabel(daysLeft: number, t: ReturnType<typeof useT>): string {
  if (daysLeft <= 0) return t('wallet.endsToday');
  return daysLeft === 1 ? t('wallet.daysLeft_one') : t('wallet.daysLeft', { n: daysLeft });
}

/** 520 bps → "5,2" (vi) / "5.2" (en). */
export function depositRateText(rateBps: number, lang: 'vi' | 'en'): string {
  const text = String(rateBps / 100);
  return lang === 'vi' ? text.replace('.', ',') : text;
}

export function activeDepositsTotal(deposits: TermDepositView[]): number {
  return deposits.reduce((sum, d) => (d.status === 'active' ? sum + d.amount : sum), 0);
}

/** Where a deposit stands: days left, back in the wallet on a day, or closed early. */
export function DepositStatusPill({
  deposit,
  testId = 'deposit-status',
}: {
  deposit: TermDepositView;
  testId?: string;
}): JSX.Element {
  const t = useT();
  if (deposit.status === 'active') {
    return (
      <Pill data-testid={testId} tone="accent" className="gap-1 tabular-nums">
        <Icon name="clock" size={12} className="shrink-0" />
        {depositDaysLeftLabel(depositDaysLeft(deposit.endDate), t)}
      </Pill>
    );
  }
  if (deposit.status === 'matured') {
    return (
      <Pill data-testid={testId} tone="success" className="tabular-nums">
        {t('deposit.statusMatured', { date: formatDayMonth(deposit.endDate) })}
      </Pill>
    );
  }
  return (
    <Pill data-testid={testId} tone="neutral">
      {t('deposit.statusClosed')}
    </Pill>
  );
}

function depositNeedsDivision(deposit: TermDepositView): boolean {
  if (deposit.status !== 'active') return false;
  const links = depositLinks(deposit);
  if (links.length < 2) return false;
  const isTyped = links.some((link) => link.typedAmount !== null);
  if (!isTyped) return false;
  let sum = 0n;
  for (const link of links) {
    if (link.typedAmount === null || !Number.isSafeInteger(link.typedAmount) || link.typedAmount < 1) {
      return true;
    }
    sum += BigInt(link.typedAmount);
  }
  return !Number.isSafeInteger(deposit.amount) || sum !== BigInt(deposit.amount);
}

export interface DepositRowProps {
  deposit: TermDepositView;
  reminderDays: number;
  onOpen(deposit: TermDepositView): void;
  /** Leave out the days-left pill (when a status pill already sits beside the row). */
  hideDaysLeft?: boolean;
  loanName?: string;
  loanCount?: number;
  /** Only the way to the deposit: a chevron in place of the amounts, where they are already shown. */
  asLink?: boolean;
}

/** One deposit: end date and terms on the left; amount, interest and days left on the right. */
export function DepositRow({
  deposit,
  reminderDays,
  onOpen,
  hideDaysLeft = false,
  loanName,
  loanCount,
  asLink = false,
}: DepositRowProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const active = deposit.status === 'active';
  const daysLeft = depositDaysLeft(deposit.endDate);
  const inWindow = daysLeft <= reminderDays;
  const title = t('wallet.depositEnds', { date: formatDayMonthYear(deposit.endDate) });
  const meta = t('wallet.depositMeta', {
    term: depositTermLabel(deposit),
    rate: depositRateText(deposit.rateBps, lang),
    start: formatDayMonthYear(deposit.startDate),
  });
  const resolvedLoanCount = loanCount ?? depositLinks(deposit).length;
  const showSharedPill = resolvedLoanCount >= 2;
  const showSinglePill = !showSharedPill && Boolean(loanName);
  const needsDivision = depositNeedsDivision(deposit);

  return (
    <button
      type="button"
      data-testid={`deposit-row-${deposit.id}`}
      onClick={() => onOpen(deposit)}
      className="fsl-deposit-row flex flex-wrap sm:flex-nowrap w-full min-h-11 items-center gap-x-3 gap-y-1 px-4 py-3 text-left bg-transparent border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none"
    >
      <span className="flex min-w-0 basis-40 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold text-foreground tabular-nums break-words">{title}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{meta}</span>
        {(showSharedPill || showSinglePill || needsDivision) && (
          <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {(showSharedPill || showSinglePill) && (
              <Pill
                data-testid="deposit-loan-pill"
                tone="neutral"
                className="self-start max-w-full whitespace-normal break-words text-xs"
              >
                {showSharedPill ? t('depositLoans.pill', { count: resolvedLoanCount }) : loanName}
              </Pill>
            )}
            {needsDivision && (
              <Pill
                data-testid="deposit-loan-needs-division"
                tone="warning"
                className="self-start max-w-full whitespace-normal break-words text-xs"
              >
                {t('depositLoans.needsDivision')}
              </Pill>
            )}
          </span>
        )}
      </span>
      {asLink ? (
        <Icon name="chevronRight" size={16} className="ml-auto shrink-0 text-muted-foreground" />
      ) : (
      <span className="ml-auto flex shrink-0 flex-col items-end gap-1">
        <span className="text-sm font-semibold text-foreground tabular-nums">
          {formatVnd(deposit.amount)}
        </span>
        {deposit.interest > 0 && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-success tabular-nums">
            {active && <Icon name="leaf" size={12} className="shrink-0" />}
            {active
              ? t('wallet.interestEstimateLine', { amount: formatVnd(deposit.interest) })
              : t('wallet.interestLine', { amount: formatMoney(deposit.interest, deposit.returnParts?.interest?.currency ?? 'VND') })}
          </span>
        )}
        {active && !hideDaysLeft && (
          <Pill
            data-testid="deposit-days-left"
            tone={inWindow ? 'accent' : 'neutral'}
            className={cn('text-xs tabular-nums', inWindow && 'gap-1')}
          >
            {inWindow && <Icon name="bell" size={12} className="shrink-0" />}
            {depositDaysLeftLabel(daysLeft, t)}
          </Pill>
        )}
      </span>
      )}
    </button>
  );
}

export interface DepositListProps {
  walletId: string;
  deposits: TermDepositView[];
  loading?: boolean;
  error?: unknown;
  onRetry?(): void;
  /** Offer the "open a term deposit" row when nothing is in deposits (not for an archived wallet). */
  canStart?: boolean;
  loans?: readonly { id: string; name: string }[];
  onOpen(deposit: TermDepositView): void;
}

/** "Đang gửi · {n} khoản": active deposits by end date in one white grouped list. */
export function DepositList({
  walletId,
  deposits,
  loading = false,
  error = null,
  onRetry,
  canStart = true,
  loans,
  onOpen,
}: DepositListProps): JSX.Element | null {
  const t = useT();
  const navigate = useNavigate();
  const active = deposits
    .filter((d) => d.status === 'active')
    .sort((a, b) => a.endDate.localeCompare(b.endDate) || a.id.localeCompare(b.id));
  const reminderDays = useDepositReminderDays(active.length > 0);
  const hasSingleLinkedLoan = active.some((d) => depositLinks(d).length === 1);
  const loansQuery = useLoans({ enabled: loans === undefined && hasSingleLinkedLoan });
  const loanList = loans ?? loansQuery.data?.loans;

  if (loading) {
    return (
      <section data-testid="wallet-deposits-loading" aria-busy="true" className="flex flex-col gap-2">
        <div className="bg-card rounded-xl px-4 py-3 flex items-center gap-3 min-h-11">
          <span className="flex flex-1 flex-col gap-1.5">
            <Skeleton width="55%" height="0.875rem" />
            <Skeleton width="75%" height="0.75rem" />
          </span>
          <Skeleton width="4.5rem" height="0.875rem" />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section data-testid="wallet-deposits-error" className="flex flex-col gap-2">
        <InlineError error={ownLoadError(t('deposit.loadError'))} onRetry={onRetry} />
      </section>
    );
  }

  if (active.length === 0) {
    if (!canStart) return null;
    return (
      <div className="bg-card rounded-xl overflow-hidden">
        <button
          type="button"
          data-testid="deposit-start-row"
          onClick={() =>
            navigate(`/entries/new?type=expense&wallet=${encodeURIComponent(walletId)}`)
          }
          className="flex w-full min-h-11 items-center gap-3 px-4 py-3 text-left bg-transparent border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none"
        >
          <Icon name="piggyBank" size={20} className="shrink-0 text-primary" />
          <span className="flex-1 min-w-0 text-sm font-semibold text-foreground">
            {t('deposit.startWay')}
          </span>
          <Icon name="chevronRight" size={16} className="shrink-0 text-muted-foreground" />
        </button>
      </div>
    );
  }

  return (
    <section data-testid="wallet-deposits" className="flex flex-col gap-2">
      <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
        {t('wallet.depositsTitle', { n: active.length })}
      </h2>
      <GroupedList>
        {active.map((d) => {
          const links = depositLinks(d);
          const loanCount = links.length;
          const loanName =
            loanCount === 1 ? loanList?.find(({ id }) => id === links[0]!.loanId)?.name : undefined;
          return (
            <DepositRow
              key={d.id}
              deposit={d}
              reminderDays={reminderDays}
              onOpen={onOpen}
              loanName={loanName}
              loanCount={loanCount > 0 ? loanCount : undefined}
            />
          );
        })}
      </GroupedList>
    </section>
  );
}

/** Lock-icon line under the balance hero: money in deposits isn't in the balance. */
export function DepositLockedLine({ total }: { total: number }): JSX.Element | null {
  const t = useT();
  if (total <= 0) return null;
  return (
    <p
      data-testid="wallet-locked-line"
      className="m-0 -mt-2 px-1 flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums"
    >
      <Icon name="lock" size={16} className="shrink-0" />
      <span>{t('wallet.lockedLine', { amount: formatVnd(total) })}</span>
    </p>
  );
}

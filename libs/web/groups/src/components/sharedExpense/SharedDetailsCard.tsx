import type { JSX, ReactNode } from 'react';
import { useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { EntryDateRow } from '@cc/web-shared/components/EntryDateRow';

export interface SharedDetailsCardProps {
  payerName?: string;
  onOpenPayer?(): void;
  /** Replaces the tap-to-open payer row, e.g. the group form's labelled select. */
  payerControl?: ReactNode;
  date: string;
  onDateChange(d: string): void;
  hideDate?: boolean;
  walletRow?: ReactNode;
}

export function SharedDetailsCard({
  payerName,
  onOpenPayer,
  payerControl,
  date,
  onDateChange,
  hideDate = false,
  walletRow,
}: SharedDetailsCardProps): JSX.Element {
  const t = useT();

  return (
    <GroupedList
      data-testid="shared-details-card"
    >
      {payerControl ?? (
      <button
        type="button"
        data-testid="shared-payer-row"
        onClick={onOpenPayer}
        className="w-full min-h-11 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="text-sm font-medium text-muted-foreground shrink-0">
          {t('sharedExpense.payer')}
        </span>
        <span className="flex items-center gap-1 min-w-0 text-base font-medium text-foreground">
          <span className="truncate">{payerName}</span>
          <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
        </span>
      </button>
      )}
      {!hideDate && (
        <EntryDateRow
          date={date}
          time={null}
          onChange={(next) => onDateChange(next.date)}
          showTime={false}
        />
      )}
      {walletRow}
    </GroupedList>
  );
}

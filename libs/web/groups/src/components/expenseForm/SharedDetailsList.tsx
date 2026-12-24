import type { Dispatch, JSX, SetStateAction } from 'react';
import { formatVnd, type PersonView, type TripView } from '@cc/core';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Icon } from '@cc/web-ui/components/icons';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { fromEntryValue } from '@cc/web-util/splitInput';
import { useT } from '../../copy';
import { FUND_PAYER } from '../../lib/fundPayer';

export interface SharedDetailsListProps {
  canSwitchGroup: boolean;
  choAiOpen: boolean;
  setChoAiOpen: Dispatch<SetStateAction<boolean>>;
  view: TripView;
  payer: string;
  sportSelected: boolean;
  sportTotal: number;
  setAmountText: Dispatch<SetStateAction<string>>;
  setPayerId: Dispatch<SetStateAction<string>>;
  offerFund: boolean;
  available: number;
  formPeople: PersonView[];
  me: string | null;
}

/** The group the expense belongs to and who paid. */
export function SharedDetailsList({
  canSwitchGroup,
  choAiOpen,
  setChoAiOpen,
  view,
  payer,
  sportSelected,
  sportTotal,
  setAmountText,
  setPayerId,
  offerFund,
  available,
  formPeople,
  me,
}: SharedDetailsListProps): JSX.Element {
  const t = useT();
  return (
    <GroupedList
      data-testid="shared-details-card"
    >
      {canSwitchGroup ? (
        <button
          type="button"
          data-testid="group-cho-ai-group"
          aria-haspopup="dialog"
          aria-expanded={choAiOpen}
          onClick={() => setChoAiOpen(true)}
          className="w-full min-h-11 px-4 flex items-center justify-between gap-3 text-left bg-transparent border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="text-sm font-medium text-muted-foreground shrink-0">
            {t('entry.groupRow')}
          </span>
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="text-base font-semibold text-foreground truncate">
              {view.trip.name}
            </span>
            <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
          </span>
        </button>
      ) : (
        <div
          data-testid="group-cho-ai-group"
          className="min-h-11 px-4 flex items-center justify-between gap-3"
        >
          <span className="text-sm font-medium text-muted-foreground shrink-0">
            {t('entry.groupRow')}
          </span>
          <span className="text-base font-semibold text-foreground truncate">
            {view.trip.name}
          </span>
        </div>
      )}
      <div className="min-h-11 px-4 flex items-center justify-between gap-3">
        <Label htmlFor="expense-paid-by" className="fsl-field-label text-sm font-medium text-muted-foreground shrink-0">
          {t('expenseForm.paidBy')}
        </Label>
        <div className="relative flex items-center min-w-0">
          <NativeSelect
            id="expense-paid-by"
            data-testid="shared-payer-row"
            className="fsl-select w-auto min-w-0 [&>select]:border-0 [&>select]:bg-transparent [&>select]:text-right [&>select]:font-semibold [&>select]:pl-0 [&>select]:pr-6 [&>[data-slot=native-select-icon]]:hidden"
            value={payer}
            onChange={(e) => {
              const next = e.target.value;
              // The sport cost card turns into the plain Amount field: a total typed there carries over.
              if (next === FUND_PAYER && sportSelected && sportTotal > 0) {
                setAmountText(fromEntryValue('amounts', sportTotal));
              }
              setPayerId(next);
            }}
          >
            {payer === '' && (
              <NativeSelectOption value="" disabled>
                {t('expenseForm.choosePayer')}
              </NativeSelectOption>
            )}
            {offerFund && (
              <NativeSelectOption value={FUND_PAYER}>{t('fund.payerOption', { amount: formatVnd(available) })}</NativeSelectOption>
            )}
            {formPeople.map((person) => (
              <NativeSelectOption key={person.id} value={person.id}>
                {person.id === me ? t('expenseForm.me', { name: person.name }) : person.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Icon name="chevronRight" size={18} className="pointer-events-none absolute right-0 text-muted-foreground shrink-0" />
        </div>
      </div>
    </GroupedList>
  );
}

import type { JSX, RefObject } from 'react';
import type { ReservationFunding } from '@cc/core';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';

export interface EntrySaveButtonsProps {
  groupSaveLabel: string | null;
  isSaving: boolean;
  addAnotherRef: RefObject<boolean>;
  saveDisabled: boolean;
  saveDescribedBy: string | undefined;
  activeMinor: number | null;
  isContractLoanOtherPayer: boolean;
  handleSave: (doneMinor: number, confirmedOverride?: { target: 'primary' | 'secondary'; minor: number }, confirmedFunding?: ReservationFunding[]) => Promise<void>;
  saveLabel: string;
  canSaveAndAdd: boolean;
}

/** Save, and save then add another. */
export function EntrySaveButtons({
  groupSaveLabel,
  isSaving,
  addAnotherRef,
  saveDisabled,
  saveDescribedBy,
  activeMinor,
  isContractLoanOtherPayer,
  handleSave,
  saveLabel,
  canSaveAndAdd,
}: EntrySaveButtonsProps): JSX.Element {
  const t = useT();
  return (
    <div className="flex items-stretch gap-2">
      <Button
        type="button"
        variant="primary"
        block
        className={cn('min-w-0 flex-1', groupSaveLabel && 'whitespace-nowrap')}
        loading={isSaving && !addAnotherRef.current}
        disabled={saveDisabled}
        data-testid="entry-save-btn"
        aria-describedby={saveDescribedBy}
        onClick={() => {
          addAnotherRef.current = false;
          if (activeMinor !== null || isContractLoanOtherPayer) void handleSave(activeMinor ?? 0);
        }}
      >
        {groupSaveLabel ? (
          <span className="truncate max-w-full">{saveLabel}</span>
        ) : (
          saveLabel
        )}
      </Button>
      {canSaveAndAdd && (
        <Button
          type="button"
          variant="secondary"
          className="fsl-entry-save-add h-auto min-h-11 shrink-0"
          loading={isSaving && addAnotherRef.current}
          disabled={saveDisabled}
          data-testid="entry-save-add-btn"
          title={t('personalEntry.saveAndAddHint')}
          onClick={() => {
            addAnotherRef.current = true;
            if (activeMinor !== null || isContractLoanOtherPayer) void handleSave(activeMinor ?? 0);
          }}
        >
          <Icon name="plus" size={18} />
          {t('personalEntry.saveAndAdd')}
        </Button>
      )}
    </div>
  );
}

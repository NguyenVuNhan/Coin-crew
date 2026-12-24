import type { JSX, RefObject } from 'react';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Icon } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';

export interface ExpenseSaveActionsProps {
  submitError: unknown;
  formatSubmitError: (err: unknown) => unknown;
  goneNames: string[];
  showSaveTitleReason: boolean;
  saveReasonId: string;
  isSubmitting: boolean;
  addAnotherRef: RefObject<boolean>;
  blockedByMessage: boolean;
  submitText: string;
  canSaveAndAdd: boolean;
  saveAndAddHintId: string;
  submitExpense: (options?: { overrideAmount?: number; skipSmallAmountCheck?: boolean }) => Promise<void>;
}

/** The save buttons, with the reason when saving is not possible yet. */
export function ExpenseSaveActions({
  submitError,
  formatSubmitError,
  goneNames,
  showSaveTitleReason,
  saveReasonId,
  isSubmitting,
  addAnotherRef,
  blockedByMessage,
  submitText,
  canSaveAndAdd,
  saveAndAddHintId,
  submitExpense,
}: ExpenseSaveActionsProps): JSX.Element {
  const t = useT();
  return (
    <>
      {submitError ? <InlineError error={formatSubmitError(submitError)} /> : null}
      {goneNames.length > 0 && (
        <p className={cn('fsl-expense-form__gone m-0 mb-2 text-center text-sm leading-snug text-muted-foreground')} role="status">
          {t('expenseForm.peopleLeft', { names: goneNames.join(', ') })}
        </p>
      )}
      {showSaveTitleReason && (
        <p
          id={saveReasonId}
          data-testid="group-save-reason"
          className="m-0 mb-2 text-center text-sm leading-snug text-muted-foreground"
        >
          {t('entry.groupNoteRequired')}
        </p>
      )}
      <div className="flex items-stretch gap-2">
        <Button
          type="submit"
          form="expense-form"
          variant="primary"
          block
          className="min-w-0 flex-1"
          loading={isSubmitting && !addAnotherRef.current}
          disabled={isSubmitting || blockedByMessage}
          aria-describedby={showSaveTitleReason ? saveReasonId : undefined}
          onClick={() => {
            addAnotherRef.current = false;
          }}
        >
          {submitText}
        </Button>
        {canSaveAndAdd && (
          <>
            <Button
              type="button"
              variant="secondary"
              className="h-auto min-h-11 shrink-0"
              loading={isSubmitting && addAnotherRef.current}
              disabled={isSubmitting || blockedByMessage}
              data-testid="expense-save-and-add"
              title={t('expense.saveAndAddHint')}
              aria-describedby={saveAndAddHintId}
              onClick={() => {
                addAnotherRef.current = true;
                void submitExpense();
              }}
            >
              <Icon name="plus" size={18} />
              {t('expense.saveAndAdd')}
            </Button>
            <span id={saveAndAddHintId} className="sr-only">
              {t('expense.saveAndAddHint')}
            </span>
          </>
        )}
      </div>
    </>
  );
}

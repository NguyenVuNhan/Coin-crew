import type { Dispatch, JSX, SetStateAction } from 'react';
import type { InboxItemView } from '@cc/core';
import type { useRestoreInboxItem } from '@cc/web-data-access/inbox';
import { showUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { useT } from '../../copy';

export interface DismissedMatchNoteProps {
  dismissedMatchItem: InboxItemView;
  restoreInboxItem: ReturnType<typeof useRestoreInboxItem>;
  setRestoredDismissedId: Dispatch<SetStateAction<string | null>>;
  setValidationError: Dispatch<unknown>;
}

/** A dismissed inbox item that looks like this entry, with a way to bring it back. */
export function DismissedMatchNote({
  dismissedMatchItem,
  restoreInboxItem,
  setRestoredDismissedId,
  setValidationError,
}: DismissedMatchNoteProps): JSX.Element {
  const t = useT();
  return (
    <div
      data-testid="entry-dismissed-match"
      className="fsl-entry-dismissed-match rounded-xl bg-secondary text-secondary-foreground px-3.5 py-2 text-sm flex flex-wrap items-center justify-between gap-2"
    >
      <span>
        {t('inbox.dismissedMatchHint', {
          date: formatDayMonth(dismissedMatchItem.dueOn),
        })}
      </span>
      <button
        type="button"
        data-testid="entry-dismissed-match-restore"
        disabled={restoreInboxItem.isPending}
        onClick={async () => {
          try {
            await restoreInboxItem.mutateAsync(dismissedMatchItem.id);
            setRestoredDismissedId(dismissedMatchItem.id);
            showUndo({
              message: t('inbox.toastRestored'),
              actionLabel: t('common.close'),
              onAction: () => {},
            });
          } catch (err) {
            setValidationError(err);
          }
        }}
        className="min-h-11 px-2 -my-1.5 font-semibold text-primary underline bg-transparent border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
      >
        {t('inbox.dismissedMatchRestore')}
      </button>
    </div>
  );
}
